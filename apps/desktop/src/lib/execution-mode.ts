import { jsonRpcErrorReason } from '@hermes/shared'

import { translateNow } from '@/i18n'

export type ExecutionMode = 'work' | 'code'

/** Historical sessions predate mode selection and keep their Hermes runtime. */
export function executionMode(value: unknown): ExecutionMode {
  return value === 'code' ? 'code' : 'work'
}

/** Local refusal shares the gateway reason so both history surfaces use stored reads. */
export class CodeModeRetiredError extends Error {
  constructor() {
    super(translateNow('executionMode.retired'))
    this.name = 'CodeModeRetiredError'
  }
}

export function isCodeModeRetiredError(error: unknown): boolean {
  return error instanceof CodeModeRetiredError || jsonRpcErrorReason(error) === 'code_mode_retired'
}

/** Sources are authority records, never the foreground mode preference. */
export function hasRetiredExecution(
  ...sources: Array<{ execution_mode?: string; executionMode?: string } | null | undefined>
): boolean {
  return sources.some(source => source?.execution_mode === 'code' || source?.executionMode === 'code')
}

export function requireAvailableExecution(retired: boolean): void {
  if (retired) {
    throw new CodeModeRetiredError()
  }
}
