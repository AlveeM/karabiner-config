import type { ComplexModifications } from 'karabiner.ts'

import { buildComplexModifications } from './karabiner-config.ts'

/** Builds complex_modifications in-process with every app rule enabled. */
export function dryRunComplexModifications(): ComplexModifications {
  return buildComplexModifications({ allApps: true })
}
