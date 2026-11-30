/**
 * Remote-control runtime: starts the spatial navigation (Norigin) and owns the
 * one capture-phase keydown listener that sits in front of it.
 *
 * - Back (Escape, Backspace outside a text field, BrowserBack, mouse "back"
 *   button) never reaches Norigin: it runs the latest handler of the back stack.
 * - In a text field, the editing keys (←/→ inside the text, Backspace,
 *   Home/End) are stopped before Norigin sees them, so the caret moves and
 *   characters get deleted; ←/→ at the edge of the text leave the field.
 * - Everything else (arrows, Enter) goes on to Norigin's own window listener,
 *   unless the DOM focus is on an element Norigin does not manage (a plain
 *   button or slider focused with the mouse / Tab): Norigin would otherwise
 *   swallow the key and act on its own selection instead.
 *
 * It also tracks the input modality on <html data-input="keys|pointer">: the
 * selection ring is only drawn after a navigation key, never while the mouse
 * is being used.
 */
import { init, getCurrentFocusKey, setFocus } from '@noriginmedia/norigin-spatial-navigation'
import {
  keyToAction,
  isTextField,
  textFieldKeepsKey,
  isUnmanagedFocus,
  backClearsField
} from './keys'
import { backStack } from './backStack'
import { zoneKeys } from './focus'
import { typedSearchChar } from './typing'
import type { RemoteAction } from './keys'

const POINTER_MOVE_THRESHOLD = 2 // px; an idle mouse sends tiny moves

let started = false
let videoRelay: ((action: RemoteAction) => void) | null = null
let lastBack: { at: number; source: BackSource } | null = null
const BACK_DEDUPE_MS = 200
type BackSource = 'key' | 'mouse' | 'command'

/**
 * TV mode, video playing while the app has the keyboard (after an alert came
 * in front): the remote keys go to the video instead of the interface, as
 * long as no page or dialog is open (back stack = the shell's handler only).
 */
export function setVideoRelay(fn: ((action: RemoteAction) => void) | null): void {
  videoRelay = fn
}

/**
 * Back from any source (key, mouse « back » button, Windows app command). One
 * press of some remotes produces two of them (a key AND the app command): the
 * second, from another source within 200 ms, is ignored. Quick presses of the
 * same key all count.
 */
export function dispatchBack(source: BackSource = 'key'): void {
  const now = Date.now()
  if (lastBack && lastBack.source !== source && now - lastBack.at < BACK_DEDUPE_MS) return
  lastBack = { at: now, source }
  if (videoRelay && backStack.size() <= 1) {
    videoRelay('back')
    return
  }
  backStack.dispatch()
}

const SYNTHETIC_KEYS: Record<
  Exclude<RemoteAction, 'back'>,
  { key: string; code: string; keyCode: number }
> = {
  up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
  down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
  left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
  right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
  ok: { key: 'Enter', code: 'Enter', keyCode: 13 }
}

/**
 * Trigger a remote-control action from an external source (e.g. phone LAN remote).
 * Dispatches a synthetic keydown with standard key + keyCode so every listener
 * (RemoteRuntime capture, grids, sliders, dialogs, Norigin) reacts identically.
 */
export function dispatchRemoteNav(action: RemoteAction): void {
  if (action === 'back') {
    setModality('keys')
    if (backClearsField(document.activeElement)) {
      clearField(document.activeElement as HTMLInputElement)
      return
    }
    dispatchBack('command')
    return
  }
  setModality('keys')
  const spec = SYNTHETIC_KEYS[action]
  const ev = new KeyboardEvent('keydown', {
    key: spec.key,
    code: spec.code,
    bubbles: true,
    cancelable: true
  })
  Object.defineProperty(ev, 'keyCode', { value: spec.keyCode })
  Object.defineProperty(ev, 'which', { value: spec.keyCode })
  const target = document.activeElement instanceof HTMLElement ? document.activeElement : window
  target.dispatchEvent(ev)
}
let tvMode = false

/**
 * TV mode: the selection ring is always drawn (an air mouse moves the pointer
 * all the time) and the mouse cursor hides after a few seconds still.
 */
export function setTvModeForRemote(on: boolean): void {
  tvMode = on
  if (on) {
    setModality('keys')
    showCursorForAWhile()
  } else document.documentElement.classList.remove('cursor-hidden')
}

const CURSOR_HIDE_MS = 3000
let cursorTimer: ReturnType<typeof setTimeout> | null = null
function showCursorForAWhile(): void {
  document.documentElement.classList.remove('cursor-hidden')
  if (cursorTimer) clearTimeout(cursorTimer)
  cursorTimer = setTimeout(() => {
    if (tvMode) document.documentElement.classList.add('cursor-hidden')
  }, CURSOR_HIDE_MS)
}
let typeToSearch: ((char: string) => void) | null = null

/** What typing a letter outside a text field does (null = nothing). */
export function setTypeToSearchHandler(fn: ((char: string) => void) | null): void {
  typeToSearch = fn
}

function setModality(mode: 'keys' | 'pointer'): void {
  if (tvMode && mode === 'pointer') return
  const root = document.documentElement
  if (root.dataset.input !== mode) root.dataset.input = mode
}

export function startRemote(): void {
  if (started) return
  started = true
  // Registered BEFORE init(): window bubble listeners run in order, so this one
  // runs after React's handlers but ahead of Norigin's.
  window.addEventListener('keydown', (e) => {
    if (isUnmanagedFocus(document.activeElement)) e.stopImmediatePropagation()
  })
  init({ shouldFocusDOMNode: true, domNodeFocusOptions: { preventScroll: true }, throttle: 0 })
  setModality('pointer')

  window.addEventListener(
    'keydown',
    (e) => {
      const inTextField = isTextField(document.activeElement)
      const action = keyToAction(e, { inTextField })
      if (action === 'back') {
        e.preventDefault()
        e.stopPropagation()
        setModality('keys')
        if (backClearsField(document.activeElement)) {
          clearField(document.activeElement as HTMLInputElement)
          return
        }
        dispatchBack()
        return
      }
      if (action && videoRelay && backStack.size() <= 1) {
        e.preventDefault()
        e.stopPropagation()
        videoRelay(action)
        return
      }
      const typed = typeToSearch ? typedSearchChar(e, { inTextField }) : null
      if (typed && typeToSearch) {
        e.preventDefault() // the search box gets the letter from the handler
        typeToSearch(typed)
        return
      }
      if (inTextField) {
        const field = document.activeElement as HTMLInputElement
        let caret: { selectionStart: number | null; selectionEnd: number | null }
        try {
          caret = { selectionStart: field.selectionStart, selectionEnd: field.selectionEnd }
        } catch {
          caret = { selectionStart: null, selectionEnd: null } // input types without a caret
        }
        if (textFieldKeepsKey(e.key, { ...caret, valueLength: field.value?.length ?? 0 })) {
          e.stopPropagation() // native caret / deletion, no navigation
          return
        }
      }
      if (action) setModality('keys')
      // The selection may sit on a zone itself: it was given the selection
      // while still empty (a list loading). Its children are there now: the
      // first key enters the zone instead of navigating away from it.
      const current = getCurrentFocusKey()
      if (
        action &&
        zoneKeys.has(current) &&
        document.querySelector(`[data-focus-zone="${current}"] [data-remote]`)
      ) {
        e.preventDefault()
        e.stopPropagation()
        void setFocus(current)
      }
    },
    { capture: true }
  )

  let last: { x: number; y: number } | null = null
  window.addEventListener('mousemove', (e) => {
    if (tvMode) showCursorForAWhile()
    if (
      last &&
      (Math.abs(e.clientX - last.x) > POINTER_MOVE_THRESHOLD ||
        Math.abs(e.clientY - last.y) > POINTER_MOVE_THRESHOLD)
    ) {
      setModality('pointer')
    }
    last = { x: e.clientX, y: e.clientY }
  })
  window.addEventListener('mousedown', () => setModality('pointer'))
  // Mouse "back" button (and remotes that send it).
  window.addEventListener('mouseup', (e) => {
    if (e.button === 3) {
      e.preventDefault()
      dispatchBack('mouse')
    }
  })
}

/**
 * Empties a React-controlled input: set the value through the native setter
 * (React ignores a plain `.value =`) and fire `input` so its onChange runs.
 */
function clearField(input: HTMLInputElement): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, '')
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
