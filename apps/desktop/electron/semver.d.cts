declare module 'semver' {
  export function gt(left: string, right: string): boolean
  export function lt(left: string, right: string): boolean
  export function valid(version: string): string | null
  export class SemVer {
    constructor(version: string)
    readonly version: string
    readonly raw: string
    readonly build: readonly string[]
  }

  export function parse(version: string | SemVer): SemVer | null
  export function eq(a: string | SemVer, b: string | SemVer): boolean
  export function gt(a: string | SemVer, b: string | SemVer): boolean
}
