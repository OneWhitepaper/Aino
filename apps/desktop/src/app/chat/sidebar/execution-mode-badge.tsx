import { Badge } from '@/components/ui/badge'
import { useI18n } from '@/i18n'

export function ExecutionModeBadge({ mode }: { mode?: 'work' | 'code' }) {
  const { t } = useI18n()

  return mode === 'code' ? (
    <Badge aria-label={t.executionMode.retired} size="xs" title={t.executionMode.retired} variant="muted">
      {t.executionMode.codeLabel}
    </Badge>
  ) : null
}
