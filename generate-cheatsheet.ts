/**
 * Generates cheatsheet.md from the rules karabiner-config.ts emits (dry run),
 * so the cheatsheet can't drift from the config.
 *
 *   npm run cheatsheet
 */
import { writeFileSync } from 'node:fs'

import type {
  BasicManipulator,
  Condition,
  FromEvent,
  Manipulator,
  Rule,
} from 'karabiner.ts'

import { describeEvents, keyName, modifierString } from './describe.ts'
import { dryRunComplexModifications } from './dry-run.ts'
import { hyperConfig, leaderConfig } from './karabiner-config.ts'

const rules: Rule[] = dryRunComplexModifications().rules
const rule = (description: string): Rule => {
  let found = rules.find((r) => r.description === description)
  if (!found) throw new Error(`Rule not found: ${description}`)
  return found
}

const basicManipulators = (r: Rule): BasicManipulator[] =>
  r.manipulators.filter(
    (m: Manipulator): m is BasicManipulator => m.type === 'basic',
  )

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

const code = (s: string) => '`' + s.replace(/`/g, '` ` `') + '`'
const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')
const escapeBackticks = (s: string) => s.replace(/`/g, '\\`')

/** Describe a `from` (key or chord), including any mandatory modifiers. */
function describeFrom(from: FromEvent): string {
  if ('simultaneous' in from) {
    return from.simultaneous
      .map((k) => ('key_code' in k ? keyName(k.key_code) : ''))
      .join(' + ')
  }
  let mods = from.modifiers?.mandatory ?? []
  let key =
    'key_code' in from
      ? keyName(from.key_code)
      : 'pointing_button' in from
      ? keyName(from.pointing_button)
      : ''
  return mods.length ? `${modifierString(mods)} + ${key}` : key
}

function describeConditions(conditions: Condition[] = []): string {
  let apps = conditions
    .filter(
      (
        c,
      ): c is Extract<
        Condition,
        { type: 'frontmost_application_if' | 'frontmost_application_unless' }
      > => c.type === 'frontmost_application_if',
    )
    .flatMap((c) => c.bundle_identifiers ?? [])
    .map((id) => id.replace(/^\^|\$$/g, '').replace(/\\\./g, '.'))
  return apps.length ? ` (in ${apps.join(', ')})` : ''
}

function table(headers: string[], rows: string[][]): string {
  let align = headers.map(() => ':---')
  let lines = [
    `| ${headers.join(' | ')} |`,
    `| ${align.join(' | ')} |`,
    ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`),
  ]
  return lines.join('\n')
}

const varCondition = (m: BasicManipulator, name: string) =>
  (m.conditions ?? []).find(
    (c): c is Extract<Condition, { type: 'variable_if' | 'variable_unless' }> =>
      c.type === 'variable_if' && c.name === name,
  )

/** Rows for manipulators that map a key to a visible action. */
function actionRows(manipulators: BasicManipulator[]): string[][] {
  return manipulators
    .filter((m) => 'key_code' in m.from || 'simultaneous' in m.from)
    .map((m) => [
      code(describeFrom(m.from)),
      escapeBackticks(describeEvents(m.to) + describeConditions(m.conditions)),
    ])
    .filter(([, action]) => action !== '')
}

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

function sectionDuoModifiers(): string {
  let byModifier = new Map<string, { left?: string; right?: string }>()
  for (let m of basicManipulators(rule('duo-modifiers'))) {
    if (!('simultaneous' in m.from) || !m.to?.length) continue
    let keys = m.from.simultaneous.map((k) =>
      'key_code' in k ? keyName(k.key_code) : '',
    )
    let firstTo = m.to[0]
    let side: 'left' | 'right' =
      'key_code' in firstTo && String(firstTo.key_code).startsWith('right_')
        ? 'right'
        : 'left'
    let heldEvent = (m.to_if_held_down ?? []).find(
      (e) => 'set_notification_message' in e,
    )
    if (!heldEvent || !('set_notification_message' in heldEvent)) continue
    let modifier = heldEvent.set_notification_message.text
    let entry = byModifier.get(modifier) ?? {}
    // Each chord is emitted in both orders; keep the first (declared) one.
    entry[side] ??= keys.join('')
    byModifier.set(modifier, entry)
  }
  let rows = [...byModifier].map(([mod, { left, right }]) => [
    mod,
    code(left ?? ''),
    code(right ?? ''),
  ])
  return `## Duo modifiers

Hold two keys (≤ 50 ms apart, ≥ 150 ms held) → modifier. Tap quickly → letters as typed. Either key order works. Left-hand chords emit left-side modifiers (\`‹⌘\`), right-hand chords emit right-side modifiers (\`›⌘\`).

${table(['Modifier', 'Left-hand chord', 'Right-hand chord'], rows)}`
}

function sectionLeader(): string {
  let manipulators = basicManipulators(rule('Leader Key'))
  let top = Object.entries(leaderConfig).map(
    ([key, sub]) => [key, sub.name] as const,
  )

  let blocks = top.map(([key, name]) => {
    let rows = actionRows(
      manipulators.filter(
        (m) => varCondition(m, 'leader')?.value === key && 'key_code' in m.from,
      ),
    ).filter(([, action]) => action !== '')
    return `### \`${key}\` — ${name}\n\n${table(['Key', 'Action'], rows)}`
  })

  return `## Leader key

**Trigger:** \`l\` + \`;\` simultaneously (≤ 250 ms). Press a namespace key, then an action key. **Abort:** ⎋ or ⇪ at any time.

Namespaces: ${top.map(([k, n]) => `\`${k}\` ${n}`).join(' · ')}

${blocks.join('\n\n')}`
}

function sectionHyper(): string {
  let top = Object.entries(hyperConfig).map(
    ([key, sub]) => [key, sub.name] as const,
  )
  let manipulators = basicManipulators(rule('Hyper Layer'))

  let blocks = top.map(([key, name]) => {
    let subVar = `hyper_sub_${key}`
    let rows = actionRows(
      manipulators.filter(
        (m) =>
          varCondition(m, subVar)?.value === 1 &&
          'key_code' in m.from &&
          !['escape', 'caps_lock'].includes(String(m.from.key_code)),
      ),
    )
    return `### \`${key}\` — ${name}\n\n${table(['Key', 'Action'], rows)}`
  })

  return `## Hyper layer — hold ⇪ (Caps Lock)

Hold ⇪ to enter Hyper, then hold a sublayer key and tap a binding key. Release ⇪ to exit. **Tap ⇪ alone → ⎋.** **Abort:** ⎋ or ⇪.

Sublayers: ${top.map(([k, n]) => `\`${k}\` ${n}`).join(' · ')}

${blocks.join('\n\n')}`
}

const duoLayerTitles: Record<string, string> = {
  'DuoLayer f ;': 'Vim — hold `f` + `;`',
  'DuoLayer s ;': 'Symbol — hold `s` + `;`',
  'DuoLayer d ;': 'Digit and delete — hold `d` + `;`',
  'DuoLayer z x': 'Snippet — hold `z` + `x`',
}

function sectionDuoLayers(): string {
  let blocks = rules
    .filter((r) => r.description.startsWith('DuoLayer'))
    .map((r) => {
      let rows = actionRows(
        basicManipulators(r).filter((m) => !('simultaneous' in m.from)),
      )
      let title = duoLayerTitles[r.description] ?? r.description
      return `### ${title}\n\n${table(['Key', 'Action'], rows)}`
    })
  return `## Duo layers

Hold both trigger keys (≤ 250 ms apart), then tap a binding key.

${blocks.join('\n\n')}`
}

function sectionSystem(): string {
  let rows = actionRows(
    basicManipulators(rule('Layer - system')).filter(
      (m) => varCondition(m, 'system')?.value === 1,
    ),
  )
  return `## System layer — hold \`\` \` \`\`

${table(['Key', 'Action'], rows)}`
}

/** Plain from → to table for rules without layer state (tap modifiers become "Tap X"). */
function plainRows(manipulators: BasicManipulator[]): string[][] {
  return manipulators.map((m) => {
    let alone = m.to_if_alone?.length ? describeEvents(m.to_if_alone) : ''
    let from = describeFrom(m.from)
    if (alone) {
      return [
        `Tap ${code(from)}`,
        escapeBackticks(m.description ? `${m.description} (${alone})` : alone),
      ]
    }
    return [code(from), escapeBackticks(describeEvents(m.to))]
  })
}

function sectionApps(): string {
  let appRules = rules.filter((r) =>
    basicManipulators(r).every((m) =>
      (m.conditions ?? []).some((c) => c.type === 'frontmost_application_if'),
    ),
  )
  let blocks = appRules.map((r) => {
    let ids = (basicManipulators(r)[0]?.conditions ?? [])
      .filter(
        (
          c,
        ): c is Extract<
          Condition,
          { type: 'frontmost_application_if' | 'frontmost_application_unless' }
        > => c.type === 'frontmost_application_if',
      )
      .flatMap((c) => c.bundle_identifiers ?? [])
      .map((id) => id.replace(/\\\./g, '.'))
    return `### ${r.description} (\`${ids.join(', ')}\`)\n\n${table(
      ['Input', 'Action'],
      plainRows(basicManipulators(r)),
    )}`
  })
  return `## Per-app rules\n\n${blocks.join('\n\n')}`
}

function sectionGlobal(): string {
  let names = ['Window Management', 'Homerow']
  let blocks = names.map(
    (n) =>
      `### ${n}\n\n${table(
        ['Input', 'Action'],
        plainRows(basicManipulators(rule(n))),
      )}`,
  )
  return `## Global bindings\n\n${blocks.join('\n\n')}`
}

function sectionHardware(): string {
  let blocks = ['Non-Moonlander Keyboards', 'Moonlander'].map(
    (n) =>
      `### ${n}\n\n${table(
        ['Input', 'Action'],
        plainRows(basicManipulators(rule(n))),
      )}`,
  )
  return `## Hardware\n\n${blocks.join('\n\n')}`
}

// ---------------------------------------------------------------------------

const output = `# Karabiner Config — Cheatsheet

<!-- Generated by \`npm run cheatsheet\` from karabiner-config.ts. Do not edit by hand. -->

Complete binding reference, generated from the rules the config emits. For *why* anything works the way it does, see [\`user-guide.md\`](./user-guide.md).

> **Notation.** ‹X = left-side X, ›X = right-side X. **Hyper** = ⌘⌥⌃⇧. **Meh** = ⌥⌃⇧. \`Tap X\` = fires when X is pressed and released alone; held, X stays a modifier.

---

${[
  sectionDuoModifiers(),
  sectionLeader(),
  sectionHyper(),
  sectionDuoLayers(),
  sectionSystem(),
  sectionApps(),
  sectionGlobal(),
  sectionHardware(),
].join('\n\n---\n\n')}
`

writeFileSync('cheatsheet.md', output)
console.log(`Wrote cheatsheet.md (${output.split('\n').length} lines)`)
