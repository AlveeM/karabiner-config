import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  type BasicManipulator,
  type Condition,
  map,
  type ManipulatorBuilder,
  type Rule,
  toApp,
  toHyper,
  toKey,
  toMeh,
  toTypeSequence,
} from 'karabiner.ts'

import { describeEvent, describeEvents } from './describe.ts'
import {
  appRules,
  buildComplexModifications,
  duoModifierBindings,
  enabledAppRules,
} from './karabiner-config.ts'
import { createHyperLayer, createLeaderLayer } from './layer-engines.ts'
import { appCommons, duoModifiers, tapModifiers, twoRowHint } from './utils.ts'

function basic(r: Rule): BasicManipulator[] {
  return r.manipulators.filter((m): m is BasicManipulator => m.type === 'basic')
}

function buildBasic(builders: ManipulatorBuilder[]): BasicManipulator[] {
  return builders
    .flatMap((b) => b.build())
    .filter((m): m is BasicManipulator => m.type === 'basic')
}

function hasVarCondition(
  m: BasicManipulator,
  name: string,
  value: number | string | boolean,
  type: 'variable_if' | 'variable_unless' = 'variable_if',
) {
  return (m.conditions ?? []).some(
    (c: Condition) => c.type === type && c.name === name && c.value === value,
  )
}

describe('describe', () => {
  it('renders toHyper() and toMeh() as Hyper and Meh', () => {
    assert.equal(describeEvent(toHyper()), 'Hyper')
    assert.equal(describeEvent(toMeh()), 'Meh')
  })

  it('keeps standalone modifier keys side-specific', () => {
    assert.equal(describeEvent(toKey('›⇧')), '›⇧')
    assert.equal(describeEvent(toKey('‹⌘')), '‹⌘')
  })

  it('renders toTypeSequence with shifted characters as a single Type string', () => {
    assert.equal(
      describeEvents(toTypeSequence('console.log()←')),
      'Type console.log()←',
    )
    assert.equal(describeEvents(toTypeSequence('()␣=>␣')), 'Type ()␣=>␣')
    assert.equal(describeEvents(toTypeSequence('afun')), 'Type afun')
  })
})

describe('utils', () => {
  it('duoModifiers emits both orders, assigns left/right side, and shares notification id', () => {
    let manipulators = buildBasic(duoModifiers({ '⌘': ['fd', 'jk'] }))
    assert.equal(manipulators.length, 4)

    // Left hand: fd and df -> left_command
    assert.deepEqual(manipulators[0].from, {
      simultaneous: [{ key_code: 'f' }, { key_code: 'd' }],
      simultaneous_options: {
        key_down_order: 'strict',
        to_after_key_up: [
          { set_notification_message: { id: 'fd,jk⌘', text: '' } },
        ],
      },
    })
    assert.equal(
      (manipulators[0].to?.[0] as { key_code: string }).key_code,
      'left_command',
    )
    assert.equal(
      (manipulators[1].to?.[0] as { key_code: string }).key_code,
      'left_command',
    )

    // Right hand: jk and kj -> right_command, same notification id
    assert.equal(
      (manipulators[2].to?.[0] as { key_code: string }).key_code,
      'right_command',
    )
    assert.equal(
      (manipulators[3].to?.[0] as { key_code: string }).key_code,
      'right_command',
    )
  })

  it('tapModifiers preserves description and to_if_alone', () => {
    let [m] = buildBasic(tapModifiers({ '‹⌥': [toKey('r', '⌘'), 'Refresh'] }))
    assert.equal(m.description, 'Refresh')
    assert.deepEqual(m.to_if_alone, [{ key_code: 'r', modifiers: ['command'] }])
  })

  it('appCommons composes sections in canonical order', () => {
    let manipulators = buildBasic(
      appCommons({
        history: true,
        tab: true,
        switcher: true,
        prependExtras: [map('x').to('y')],
        taps: { '‹⌘': toKey('a', '⌘') },
        appendExtras: [map('z').to('w')],
      }),
    )

    let keys = manipulators.map((m) =>
      'key_code' in m.from ? m.from.key_code : '',
    )
    // history (h,l) -> tab (h,l) -> switcher (h,l) -> prepend (x) -> taps (left_command) -> append (z)
    assert.deepEqual(keys, [
      'h',
      'l',
      'h',
      'l',
      'h',
      'l',
      'x',
      'left_command',
      'z',
    ])
  })

  it('twoRowHint pads columns and separates groups', () => {
    let hint = twoRowHint(
      [
        ['h', 'j'],
        ['a', ';'],
      ],
      (k) => ({ h: '←', j: '↓', a: '‹⌥', ';': '›⇧' }[k] ?? k),
    )
    assert.equal(hint, '← ↓   ‹⌥ ›⇧\nH J   A  ; ')
  })
})

describe('layer-engines', () => {
  it('createLeaderLayer builds trigger, escapes, namespace transitions, and auto-clearing actions', () => {
    let built = createLeaderLayer({
      a: { name: 'App', mapping: { c: 'Chrome' }, action: toApp },
    }).build()
    let ms = basic(built)

    let trigger = ms.find((m) => 'simultaneous' in m.from)
    assert.ok(trigger)
    assert.ok(hasVarCondition(trigger, 'leader', 0))

    let escapes = ms.filter((m) =>
      hasVarCondition(m, 'leader', 0, 'variable_unless'),
    )
    assert.equal(escapes.length, 2)

    let ns = ms.find(
      (m) =>
        'key_code' in m.from &&
        m.from.key_code === 'a' &&
        hasVarCondition(m, 'leader', 1),
    )
    assert.ok(ns)

    let action = ms.find(
      (m) =>
        'key_code' in m.from &&
        m.from.key_code === 'c' &&
        hasVarCondition(m, 'leader', 'a'),
    )
    assert.ok(action)
    assert.ok(
      action.to?.some(
        (e) => 'set_variable' in e && e.set_variable.type === 'unset',
      ),
    )
  })

  it('createHyperLayer enforces sublayer mutual exclusion and escape bindings', () => {
    let [layerRule, subRule] = createHyperLayer({
      o: { name: 'Open', mapping: { c: toApp('Chrome') } },
      w: { name: 'Window', mapping: { f: toKey('f') } },
    })

    let hyperManipulator = basic(layerRule.build())[0]
    assert.deepEqual(JSON.parse(JSON.stringify(hyperManipulator.to_if_alone)), [
      { key_code: 'escape' },
    ])

    let subMs = basic(subRule.build())
    let oActivate = subMs.find(
      (m) =>
        'key_code' in m.from &&
        m.from.key_code === 'o' &&
        hasVarCondition(m, 'hyper', 1),
    )
    assert.ok(oActivate)
    assert.ok(hasVarCondition(oActivate, 'hyper_sub_w', 0))

    let oEscapes = subMs.filter(
      (m) =>
        hasVarCondition(m, 'hyper_sub_o', 1) &&
        'key_code' in m.from &&
        ['escape', 'caps_lock'].includes(String(m.from.key_code)),
    )
    assert.equal(oEscapes.length, 2)
  })
})

describe('karabiner-config invariants', () => {
  it('targets Rex by its installed app name from both app-key layers', () => {
    let { rules } = buildComplexModifications({ allApps: true })
    let leader = rules.find((r) => r.description === 'Leader Key')
    let hyper = rules.find((r) => r.description === 'Hyper Layer')
    assert.ok(leader)
    assert.ok(hyper)

    let appLaunch = (r: Rule, variable: string, value: string | number) =>
      basic(r).find(
        (m) =>
          'key_code' in m.from &&
          m.from.key_code === 't' &&
          hasVarCondition(m, variable, value),
      )

    assert.deepEqual(appLaunch(leader, 'leader', 'a')?.to?.[0], {
      shell_command: 'open -a "Rex".app',
    })
    assert.deepEqual(appLaunch(hyper, 'hyper_sub_o', 1)?.to?.[0], {
      shell_command: 'open -a "Rex".app',
    })
  })

  it('enabledAppRules filters disabled apps and rejects unknown names', () => {
    let allCount = Object.keys(appRules).length
    assert.equal(
      enabledAppRules({ allApps: true, quiet: true }).length,
      allCount,
    )
    assert.equal(
      enabledAppRules({
        allApps: false,
        disabledApps: ['slack', 'zoom'],
        quiet: true,
      }).length,
      allCount - 2,
    )
    assert.throws(
      () =>
        enabledAppRules({
          allApps: false,
          disabledApps: ['nonexistent'],
          quiet: true,
        }),
      /Unknown app\(s\) in disabled-apps\.json/,
    )
  })

  it('preserves rule ordering invariants and disjoint chord triggers', () => {
    let { rules } = buildComplexModifications({ allApps: true })
    let idx = (desc: string) => rules.findIndex((r) => r.description === desc)

    // Layer - vim precedes per-app rules so side modifiers can feed into them
    assert.ok(idx('DuoLayer f ;') < idx('Slack'))
    // Per-app rules precede Window Management so Slack Meh+1 overrides global Meh+1
    assert.ok(idx('Slack') < idx('Window Management'))

    // Layer - hyper must not set optional: ['any'] so Shift+CapsLock reaches Non-Moonlander Keyboards
    let hyperTrigger = basic(rules[idx('Layer - hyper')])[0]
    assert.equal(hyperTrigger.from.modifiers, undefined)

    // Homerow (f+j, f+k) and Leader (l+;) chords must stay disjoint from duo-modifiers
    let duoPairs = new Set(
      Object.values(duoModifierBindings)
        .flat()
        .map((pair) => pair.split('').sort().join('')),
    )
    for (let reserved of ['fj', 'fk', 'l;', 'f;', 's;', 'd;', 'zx']) {
      let normalized = reserved.split('').sort().join('')
      assert.equal(
        duoPairs.has(normalized),
        false,
        `Reserved chord "${reserved}" collides with duoModifierBindings`,
      )
    }
  })
})
