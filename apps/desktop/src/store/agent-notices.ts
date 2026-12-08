import { translateNow } from '@/i18n'
import { notificationPresentationCopy } from '@/i18n/notification-presentation'
import { getRuntimeI18nLocale } from '@/i18n/runtime'
import type { NativeNotificationInput } from '@/store/native-notifications'
import {
  $notifications,
  dismissNotification,
  type NotificationInput,
  type NotificationKind,
  notify,
  RECOVERY_ACTIONS
} from '@/store/notifications'

/**
 * Wire shape of a `notification.show` payload — the driver-agnostic
 * `AgentNotice` spine (`agent/credits_tracker.py`) as forwarded by
 * `tui_gateway/server.py`. Snake_case to match the wire.
 *
 * The `text` carries its own leading severity glyph (• ⚠ ✕ ✓) from the Python
 * policy — that's how the CLI/TUI render it (glyph in a status line, no separate
 * icon). The desktop toast is different: every toast renders a kind icon, so we
 * strip the leading glyph and let that icon carry severity (see `stripGlyph`),
 * otherwise the toast shows two markers. The native OS notification keeps the
 * glyph (it has no icon of ours).
 *
 * - `level` is severity: info | warn | error | success.
 * - `kind` is lifetime: `sticky` (stays until an explicit clear) or `ttl`
 *   (self-expires after `ttl_ms`).
 */
export interface AgentNoticePayload {
  code?: string
  billing_source?: string
  purpose?: string
  owner_user_id?: string
  managed_credential_version?: number
  text?: string
  level?: string
  kind?: string
  ttl_ms?: null | number
  key?: string
  id?: string
  /** Full text behind a short `text` (the low-disk auto-prune question): the toast's expandable body. */
  detail?: string
  scope?: 'account' | 'session' | null
  metrics?: {
    free_bytes: number
    total_bytes: number
    db_bytes: number
    prunable_sessions: number | null
    total_sessions: number | null
    reclaim_bytes: number | null
    estimate_ok: boolean
  }
}

export interface AgentNoticeOwner {
  connectionId: string | null
  profile: string
  sessionId?: string | null
}

function scopedNoticeId(key: string, owner?: AgentNoticeOwner) {
  return owner ? `agent-notice:${JSON.stringify([owner.connectionId, owner.profile, key])}` : key
}

function noticePresentation(payload: AgentNoticePayload | undefined, owner?: AgentNoticeOwner) {
  const locale = getRuntimeI18nLocale()
  const copy = notificationPresentationCopy(locale)

  const source = [
    payload?.key === 'sessions.auto_prune' ? copy.storage : copy.runtime,
    owner?.profile !== 'default' ? owner?.profile : undefined
  ]
    .filter(Boolean)
    .join(' · ')

  const metrics = payload?.key === 'sessions.auto_prune' ? payload.metrics : undefined

  if (!metrics) {
    return { source }
  }

  const bytes = (value: number | null) => formatNoticeBytes(value, locale, copy.unknown)

  const count = (value: number | null) =>
    value !== null && Number.isFinite(value) && value >= 0 ? new Intl.NumberFormat(locale).format(value) : copy.unknown

  return {
    source,
    facts: [
      { label: copy.free, value: bytes(metrics.free_bytes) },
      { label: copy.total, value: bytes(metrics.total_bytes) },
      { label: copy.history, value: bytes(metrics.db_bytes) },
      { label: copy.prunable, value: count(metrics.estimate_ok ? metrics.prunable_sessions : null) },
      { label: copy.estimate, value: bytes(metrics.estimate_ok ? metrics.reclaim_bytes : null) }
    ]
  }
}

function formatNoticeBytes(value: number | null, locale: string, unavailable: string) {
  if (value === null || !Number.isFinite(value) || value < 0) {
    return unavailable
  }

  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  const unit = Math.min(units.length - 1, Math.floor(Math.log(Math.max(value, 1)) / Math.log(1024)))

  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value / 1024 ** unit)} ${units[unit]}`
}

/** Who raised (or withdrew) a notice: `backend` is the (connection, profile) scope key. */
export interface NoticeOwner {
  backend: string
  sessionId: null | string
}

/** A scoped `notification.clear`: what ended, and whose frame said so. */
export interface NoticeEnding {
  owner: NoticeOwner
  scope: 'account' | 'session'
}

// One toast per notice key is shown account-wide, so it can stand for many owners at once: per key, per
// backend, the sessions whose `notification.show` raised it (a show without a session claims as NO_SESSION).
// The toast is dismissed only when no owner remains. A session clear drops that one session (a session clear
// naming no session drops nothing); an account clear drops every owner of ITS backend, never another
// backend's; a replacement show of the same key only adds its owner. Entries live only while the toast does
// (its onDismiss drops them: a clear, its ttl, the user closing it), so the map stays small.
const NO_SESSION = '\u0000'
const noticeOwners = new Map<string, Map<string, Set<string>>>()

function claimNotice(id: string, owner: NoticeOwner | undefined): void {
  const backends = noticeOwners.get(id) ?? new Map<string, Set<string>>()
  const backend = owner?.backend ?? ''
  const sessions = backends.get(backend) ?? new Set<string>()

  sessions.add(owner?.sessionId || NO_SESSION)
  backends.set(backend, sessions)
  noticeOwners.set(id, backends)
}

/** Drop the claims `ending` withdraws; true when the notice still has an owner. */
function releaseNotice(backends: Map<string, Set<string>>, { owner, scope }: NoticeEnding): boolean {
  if (scope === 'account') {
    backends.delete(owner.backend)
  } else if (owner.sessionId) {
    const sessions = backends.get(owner.backend)

    sessions?.delete(owner.sessionId)

    if (sessions?.size === 0) {
      backends.delete(owner.backend)
    }
  }

  return backends.size > 0
}

/** `credits.window_limit` (agent/credits_tracker.py CREDITS_WINDOW_LIMIT_KEY). */
const WINDOW_LIMIT_KEY = 'credits.window_limit'

/** `credits.window.<gauge id>`: a window plan's 90% heads-up (CREDITS_WINDOW_APPROACH_PREFIX). */
const WINDOW_APPROACH_PREFIX = 'credits.window.'
const LARGE_MODEL_NOTICE_KEY = 'model.large_notice'

const LEVEL_TO_TOAST_KIND: Record<string, NotificationKind> = {
  error: 'error',
  info: 'info',
  success: 'success',
  warn: 'warning'
}

// The severity glyphs the Python notice policy prefixes (`•` `⚠` `✕`/`✗` `✓`),
// optionally with a variation selector, plus trailing space. Stripped for the
// desktop toast because the toast already renders a kind icon.
const LEADING_GLYPH = /^[•⚠✕✗✓]\uFE0F?\s*/u

/** Drop a single leading severity glyph so the toast doesn't double up on it. */
export function stripGlyph(text: string): string {
  return text.replace(LEADING_GLYPH, '')
}

/**
 * Desktop notifications must not turn a backend maintenance suggestion into
 * a terminal transcript. AionUi keeps the short notification user-facing and
 * moves implementation details out of the primary surface; apply the same
 * boundary here. Keep explanatory prose, drop command-like lines and cap the
 * remaining detail so a low-disk notice cannot become a scrolling shell dump.
 */
export function sanitizeNoticeDetail(detail: string | undefined): string | undefined {
  if (!detail?.trim()) {
    return undefined
  }

  const lines = detail
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .filter(line => !/^(?:[$>#](?:\s|$)|(?:python|python3|sqlite3|rm|sudo)\b)/i.test(line))
    .filter(line => !/(?:\/autoprune\b|`(?:hermes|python3?|sqlite3|rm|sudo)\s)/i.test(line))

  const cleaned = lines.join('\n').trim()

  if (!cleaned) {
    return undefined
  }

  return cleaned.length > 320 ? `${cleaned.slice(0, 317).trimEnd()}…` : cleaned
}

/** A `$12.34` money token, as the Nous notice policy formats amounts. */
const MONEY = /\$(\d+(?:\.\d{2})?)/g

/**
 * Used fraction of the cap derived from a "You've used $X of your $Y cap" notice
 * — the first two money tokens are (used, cap). Returns a value in [0, 1], or
 * `null` when the line has no usable pair.
 */
export function usageFraction(text: string | undefined): null | number {
  const amounts = [...(text ?? '').matchAll(MONEY)].map(m => Number(m[1]))

  if (amounts.length < 2 || !(amounts[1] > 0)) {
    return null
  }

  return amounts[0] / amounts[1]
}

/**
 * Accent color for a credit notice, as a range/severity ramp. The usage gauge
 * keys off how much of the cap is spent ($used / $cap): it stays on the toast's
 * default muted color under 75%, then escalates to orange, then red, as the cap
 * nears. `credits.depleted` is red (paused) and `credits.restored` green.
 *
 * Returns a CSS color token or `undefined` (= keep the default muted color).
 * These reuse the app's existing usage palette (`--ui-*`; see the
 * `--context-usage-*` block in styles.css) — no new colors are introduced.
 */
export function noticeAccent(payload: AgentNoticePayload | undefined): string | undefined {
  if (payload?.key === 'credits.depleted') {
    return 'var(--ui-red)'
  }

  if (payload?.key === 'credits.restored') {
    return 'var(--ui-green)'
  }

  // A window plan's 90% heads-up (`credits.window.<id>`, agent/credits_tracker.py): orange, like the
  // credits gauge past 75%.
  if (payload?.key?.startsWith(WINDOW_APPROACH_PREFIX) || payload?.key === LARGE_MODEL_NOTICE_KEY) {
    return 'var(--ui-orange)'
  }

  const frac = usageFraction(payload?.text)

  if (frac === null) {
    return undefined
  }

  if (frac >= 0.9) {
    return 'var(--ui-red)'
  }

  if (frac >= 0.75) {
    return 'var(--ui-orange)'
  }

  return undefined
}

/**
 * Map an agent notice to a toast input, or `null` when it carries no text.
 *
 * Pure and side-effect free so it can be unit-tested directly. The mapping is
 * the whole contract:
 * - `level` → toast kind (info/warn/error/success, warn→warning).
 * - `sticky` → `durationMs: 0` (persists); `ttl` → `durationMs: ttl_ms`.
 * - the notice `key` doubles as the toast `id`, so re-emitting the same key
 *   REPLACES the prior toast — the credits 50→75→90 line escalates in place
 *   instead of stacking, and a key-matched `notification.clear` can dismiss it.
 */
export function noticeToToast(
  payload: AgentNoticePayload | undefined,
  owner?: AgentNoticeOwner
): NotificationInput | null {
  const text =
    payload?.code === 'auxiliary_billing_override' && payload.billing_source
      ? translateNow('notifications.auxiliaryBillingSource', payload.billing_source)
      : payload?.text?.trim()

  // A window plan's limit line is said by the refused turn's error card (same
  // sentence, with Open billing / Retry at reset); a toast would say it twice.
  if (!text || payload?.key === WINDOW_LIMIT_KEY) {
    return null
  }

  const isTtl = payload?.kind === 'ttl'
  const ttl = typeof payload?.ttl_ms === 'number' && payload.ttl_ms > 0 ? payload.ttl_ms : undefined

  // The Python notice text packs a trailing detail after a middot
  // (`… used · $220.00 cap`, `Grant spent · $12.00 top-up left`). On one CLI/TUI
  // status line that reads fine, but the toast follows the title-plus-description
  // convention (Sonner/shadcn): the primary status is the message and the detail
  // drops to a muted second line, instead of inlining a `·` separator.
  const [primary, meta] = splitMeta(stripGlyph(text))
  // A separate reading panel can keep the complete diagnostic without truncation.
  const detail = payload?.detail?.trim() || undefined
  const lowDisk = payload?.key === 'sessions.auto_prune'
  const key = payload?.key || payload?.id
  const presentation = noticePresentation(payload, owner)

  return {
    // Icon + text tint by usage band (muted → orange → red); undefined keeps
    // the default muted color.
    accentColor: noticeAccent(payload),
    // sticky → 0 (never auto-dismiss); ttl with a ttl_ms → that value; a ttl
    // without a usable ttl_ms falls back to notify()'s per-kind default.
    durationMs: isTtl ? ttl : 0,
    id: key ? scopedNoticeId(key, owner) : undefined,
    sourceKey: payload?.key,
    ...presentation,
    kind: LEVEL_TO_TOAST_KIND[payload?.level ?? 'info'] ?? 'info',
    title: lowDisk ? translateNow('notificationCenter.diskTitle') : undefined,
    message: lowDisk ? translateNow('notificationCenter.diskBody') : primary,
    meta: sanitizeNoticeDetail(meta),
    ...(lowDisk
      ? {
          action: {
            ...RECOVERY_ACTIONS.openMaintenance(),
            retainOnSuccess: true,
            onClick: async () => {
              if (owner) {
                const { activeGatewayRoute } = await import('@/store/gateway')
                const active = activeGatewayRoute()

                if (active.connectionId !== owner.connectionId || active.profile !== owner.profile) {
                  throw new Error(translateNow('notificationCenter.sourceUnavailable'))
                }
              }

              RECOVERY_ACTIONS.openMaintenance().onClick()
            }
          }
        }
      : {}),
    ...(lowDisk && owner?.sessionId
      ? {
          secondaryAction: {
            label: translateNow('notificationCenter.snooze'),
            deferForMs: 7 * 24 * 60 * 60 * 1_000,
            onClick: async () => {
              const { requestGatewayForAgent } = await import('@/store/gateway')

              const result = await requestGatewayForAgent<{ output?: string }>(
                owner.connectionId,
                owner.profile,
                'slash.exec',
                { session_id: owner.sessionId, command: 'autoprune later' }
              )

              // This existing command returns prose, including refusals. A resolved RPC
              // alone does not prove the snooze was saved.
              if (!result.output?.includes("I'll ask again in a week")) {
                throw new Error(result.output || translateNow('errors.genericFailure'))
              }
            }
          }
        }
      : {}),
    ...(detail ? { detail } : {})
  }
}

/**
 * Split a notice line into its primary status and a trailing detail on the first
 * ` · ` (space-middot-space). No middot → the whole line is the primary and
 * there's no meta.
 */
export function splitMeta(text: string): [primary: string, meta: string | undefined] {
  const at = text.indexOf(' · ')

  if (at === -1) {
    return [text, undefined]
  }

  return [text.slice(0, at), text.slice(at + 3) || undefined]
}

/** Settings → Model's default-model apply returns the Large-model warning on its response (no session event). */
export function showLargeModelNotice(text: string): void {
  showAgentNotice({ key: LARGE_MODEL_NOTICE_KEY, kind: 'ttl', level: 'warn', text, ttl_ms: 8000 })
}

/** Render a `notification.show` notice as a toast (no-op when it has no text). */
export function showAgentNotice(payload: AgentNoticePayload | undefined, owner?: AgentNoticeOwner): void {
  const toast = noticeToToast(payload, owner)

  if (!toast) {
    return
  }

  const id = toast.id

  if (!id) {
    notify(toast)

    return
  }

  claimNotice(id, owner ? { backend: scopedNoticeId('', owner), sessionId: owner.sessionId ?? null } : undefined)
  notify({ ...toast, onDismiss: () => noticeOwners.delete(id) })
}

/**
 * Withdraw what a `notification.clear` ended (the notice `key` is the toast
 * id). `ending` absent (an older gateway's unscoped clear): dismiss outright.
 * Scoped: drop the claims it names, and dismiss once no owner remains.
 */
export function clearAgentNotice(
  key: string | undefined,
  owner?: AgentNoticeOwner,
  scope?: 'account' | 'session' | null
): void {
  if (!key || (scope === 'session' && !owner?.sessionId)) {
    return
  }

  const id = scopedNoticeId(key, owner)
  const notice = $notifications.get().find(item => item.id === id)

  if (notice?.deferredUntil || (notice?.pendingAction && notice[notice.pendingAction]?.deferForMs)) {
    return
  }

  const backends = noticeOwners.get(id)
  if (
    scope &&
    owner &&
    backends &&
    releaseNotice(backends, {
      owner: { backend: scopedNoticeId('', owner), sessionId: owner.sessionId ?? null },
      scope
    })
  ) {
    return
  }

  noticeOwners.delete(id)
  dismissNotification(id)
}

// Only these credit notices are urgent enough to break through as a native OS
// notification (when Hermes is backgrounded): access paused, a window plan's
// limit reached, and access restored. The escalating usage line
// (`credits.usage`) and the grant-spent notice stay in-app toasts only — they
// aren't worth interrupting the user's OS for.
const NATIVE_NOTICE_KEYS = new Set(['credits.depleted', WINDOW_LIMIT_KEY, 'credits.restored'])

/**
 * Map a notice to a native OS notification input, or `null` when it isn't one of
 * the urgent credit notices. Pure — the caller passes the localized `title` and
 * decides whether to dispatch. `global: true` because credit state is
 * account-wide, not tied to a chat session, so it should fire whenever the user
 * is away regardless of which session (if any) is focused. The notice `text`
 * already carries its glyph and is passed through as the raw body.
 */
export function nativeNoticeInput(
  payload: AgentNoticePayload | undefined,
  title: string
): NativeNotificationInput | null {
  const text = payload?.text?.trim()

  if (!text || !payload?.key || !NATIVE_NOTICE_KEYS.has(payload.key)) {
    return null
  }

  return {
    body: text,
    global: true,
    kind: 'credits',
    title
  }
}
