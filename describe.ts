/** Human-readable names for keys and events, shared by the cheatsheet generator and layer hints. */

import type { ToEvent } from 'karabiner.ts'

const keyNames: Record<string, string> = {
  semicolon: ';',
  comma: ',',
  period: '.',
  slash: '/',
  backslash: '\\',
  quote: "'",
  open_bracket: '[',
  close_bracket: ']',
  hyphen: '-',
  equal_sign: '=',
  grave_accent_and_tilde: '`',
  spacebar: '␣',
  return_or_enter: '⏎',
  escape: '⎋',
  tab: '⇥',
  delete_or_backspace: '⌫',
  delete_forward: '⌦',
  left_arrow: '←',
  right_arrow: '→',
  up_arrow: '↑',
  down_arrow: '↓',
  caps_lock: '⇪',
  left_command: '‹⌘',
  right_command: '›⌘',
  left_option: '‹⌥',
  right_option: '›⌥',
  left_control: '‹⌃',
  right_control: '›⌃',
  left_shift: '‹⇧',
  right_shift: '›⇧',
  page_up: 'PgUp',
  page_down: 'PgDn',
  volume_increment: 'Vol+',
  volume_decrement: 'Vol−',
  display_brightness_increment: 'Bright+',
  display_brightness_decrement: 'Bright−',
  play_or_pause: 'Play/Pause',
  fastforward: 'Fast-forward',
  rewind: 'Rewind',
}

const modifierSymbols: Record<string, string> = {
  command: '⌘',
  option: '⌥',
  control: '⌃',
  shift: '⇧',
  left_command: '‹⌘',
  right_command: '›⌘',
  left_option: '‹⌥',
  right_option: '›⌥',
  left_control: '‹⌃',
  right_control: '›⌃',
  left_shift: '‹⇧',
  right_shift: '›⇧',
}

/** US-layout characters produced by ⇧ + key, so symbols read as `!` not `⇧1`. */
const shifted: Record<string, string> = {
  '1': '!',
  '2': '@',
  '3': '#',
  '4': '$',
  '5': '%',
  '6': '^',
  '7': '&',
  '8': '*',
  '9': '(',
  '0': ')',
  '-': '_',
  '=': '+',
  '[': '{',
  ']': '}',
  '\\': '|',
  ';': ':',
  "'": '"',
  ',': '<',
  '.': '>',
  '/': '?',
  '`': '~',
}

const modifierKeys = new Set([
  'command',
  'option',
  'control',
  'shift',
  'left_command',
  'right_command',
  'left_option',
  'right_option',
  'left_control',
  'right_control',
  'left_shift',
  'right_shift',
])

const isShiftOnly = (mods: string[] = []): boolean =>
  mods.length === 1 &&
  (mods[0] === 'shift' || mods[0] === 'left_shift' || mods[0] === 'right_shift')

function comboModifierName(mods: string[]): 'Hyper' | 'Meh' | undefined {
  let set = new Set(mods.map((m) => m.replace(/^(left|right)_/, '')))
  if (set.size === 4) return 'Hyper'
  if (set.size === 3 && !set.has('command')) return 'Meh'
  return undefined
}

export function keyName(code: string | number): string {
  let key = String(code)
  if (keyNames[key]) return keyNames[key]
  let keypad = key.match(/^keypad_(.+)$/)
  if (keypad) return keypad[1] === 'period' ? 'kp .' : `kp ${keypad[1]}`
  return key
}

export function modifierString(mods: string[] = []): string {
  return (
    comboModifierName(mods) ?? mods.map((m) => modifierSymbols[m] ?? m).join('')
  )
}

function describeShell(cmd: string): string {
  let app = cmd.match(/^open -a "?(.+?)"?\.app$/)
  if (app) return `Open ${app[1]}`
  let win = cmd.match(
    /^open -g raycast:\/\/extensions\/raycast\/window-management\/(.+)$/,
  )
  if (win) return `Window: ${win[1]}`
  let ext = cmd.match(/^open raycast:\/\/extensions\/(.+)$/)
  if (ext) return `Raycast: ${ext[1]}`
  let pane = cmd.match(
    /^open -b com\.apple\.systempreferences .*\/(\w+)\.prefPane$/,
  )
  if (pane) return `System Settings: ${pane[1]}`
  let url = cmd.match(/^open '?(https?:\/\/[^']+)'?$/)
  if (url) return `Open ${url[1]}`
  let paste = cmd.match(/set the clipboard to "(.+)"\n/)
  if (paste) return `Paste ${paste[1]}`
  if (cmd.includes('Notification Center')) return 'Clear notifications'
  if (cmd.includes('set position of frontWindow')) return 'Resize window'
  return `Shell: ${cmd.split('\n')[0].slice(0, 60)}`
}

/** Describe one `to` event, or '' for pure state plumbing (variables, notifications). */
export function describeEvent(e: ToEvent): string {
  if ('key_code' in e) {
    let key = String(e.key_code)
    let mods = e.modifiers ?? []
    // toHyper() / toMeh() emit one modifier as key_code + the rest in modifiers.
    if (mods.length && modifierKeys.has(key)) {
      let combo = comboModifierName([key, ...mods])
      if (combo) return combo
    }
    let shiftedChar = isShiftOnly(mods) ? shifted[keyName(key)] : undefined
    if (shiftedChar) return shiftedChar
    return mods.length ? `${modifierString(mods)}${keyName(key)}` : keyName(key)
  }
  if ('shell_command' in e) return describeShell(e.shell_command)
  if ('pointing_button' in e) return 'Click'
  if ('software_function' in e) {
    let fn = e.software_function
    if ('set_mouse_cursor_position' in fn && fn.set_mouse_cursor_position) {
      let { x, y, screen } = fn.set_mouse_cursor_position
      return `Cursor → ${x}, ${y} (screen ${screen})`
    }
    if ('iokit_power_management_sleep_system' in fn) return 'Sleep system'
  }
  return ''
}

/** Describe a list of `to` events; long runs of typed keys read as a single sequence. */
export function describeEvents(events: ToEvent[] = []): string {
  let parts = events.map(describeEvent).filter(Boolean)
  let isTypedSequence =
    events.length > 3 &&
    events.every((e) => {
      if (!('key_code' in e)) return false
      let mods = e.modifiers ?? []
      return (
        mods.length === 0 ||
        (isShiftOnly(mods) && Boolean(shifted[keyName(e.key_code)]))
      )
    })
  if (isTypedSequence) return `Type ${parts.join('')}`
  return parts.join(' ')
}
