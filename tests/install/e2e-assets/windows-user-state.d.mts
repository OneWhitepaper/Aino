export interface FixtureAccount {
  userId: string
  displayName: string
  origin: string
  model: string
  baseUrl: string
  profile: string
  sessionIds: string[]
  /** Absolute home selected by the production account-workspace resolver. */
  home: string
  /** Portable relative path recorded in the disposable fixture marker. */
  relativeHome: string
}

export function fixtureAccountForHome(options: { root: string; home: string }): FixtureAccount | null

interface FixtureStateScope { root: string; python: string }
export function seedUserState(options: FixtureStateScope & { origin?: string; primaryUserId?: string; secondaryUserId?: string; mockUrl?: string }): unknown
export function snapshotUserState(options: FixtureStateScope & { snapshotPath: string; historyPath?: string }): unknown
export function verifyUserState(options: FixtureStateScope & { snapshotPath: string; reportPath?: string }): {
  ok: boolean; checked: number; changed: string[]; missing: string[]; unsafe: string[]
}
