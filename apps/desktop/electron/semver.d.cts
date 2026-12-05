declare module 'semver' {
  export function gt(left: string, right: string): boolean
  export function lt(left: string, right: string): boolean
  export function valid(version: string): string | null
  export class SemVer {
    constructor(version: string)
    readonly version: string
  }
}
