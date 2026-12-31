// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EditorCore } from '../../../core/EditorCore'
import { resolveEditorI18n } from '../../../i18n'
import { FindReplacePanel } from '../find-replace-panel'

interface MockStorage {
  query: string
  replaceText: string
  matches: Array<{ from: number; to: number }>
  activeIndex: number
  panelOpen: boolean
  replaceMode: boolean
}

interface CapturedCore {
  core: EditorCore
  storage: MockStorage
  openHandlers: Array<(replaceMode?: boolean) => void>
  focus: ReturnType<typeof vi.fn>
  setTextSelection: ReturnType<typeof vi.fn>
  scrollIntoView: ReturnType<typeof vi.fn>
  activeMatch: HTMLElement
  root: HTMLElement
}

function createCore(): CapturedCore {
  const root = document.createElement('div')
  root.className = 'editor-container'
  document.body.appendChild(root)

  const viewDom = document.createElement('div')
  const activeMatch = document.createElement('span')
  activeMatch.className = 'be-find-match-active'
  const scrollIntoView = vi.fn()
  activeMatch.scrollIntoView = scrollIntoView
  viewDom.appendChild(activeMatch)

  const storage: MockStorage = {
    query: '',
    replaceText: '',
    matches: [],
    activeIndex: -1,
    panelOpen: false,
    replaceMode: false,
  }
  const openHandlers: Array<(replaceMode?: boolean) => void> = []
  const focus = vi.fn()
  const setTextSelection = vi.fn()

  const doc = {
    descendants(callback: (node: { isText: boolean; text: string }, pos: number) => void) {
      callback({ isText: true, text: 'hello world hello' }, 0)
    },
  }

  const commands = {
    setFindReplaceState(patch: Partial<MockStorage>) {
      Object.assign(storage, patch)
      return true
    },
    openFindReplace(replaceMode = false) {
      storage.panelOpen = true
      storage.replaceMode = replaceMode || storage.replaceMode
      return true
    },
    closeFindReplace() {
      storage.panelOpen = false
      return true
    },
    focus,
    setTextSelection,
  }

  const core = {
    i18n: resolveEditorI18n('zh-CN'),
    events: {
      on(event: string, handler: (replaceMode?: boolean) => void) {
        if (event === 'openFindReplace') openHandlers.push(handler)
      },
    },
    shortcuts: {
      registerShortcut() {
        return () => undefined
      },
    },
    editor: {
      options: { element: root },
      storage: { findReplace: storage },
      state: { doc, selection: { from: 0 } },
      view: { dom: viewDom, dispatch: vi.fn() },
      commands,
    },
  } as unknown as EditorCore

  return {
    core,
    storage,
    openHandlers,
    focus,
    setTextSelection,
    scrollIntoView,
    activeMatch,
    root,
  }
}

describe('FindReplacePanel', () => {
  const raf = vi.fn((callback: FrameRequestCallback) => {
    callback(0)
    return 1
  })

  beforeEach(() => {
    raf.mockClear()
    vi.stubGlobal('requestAnimationFrame', raf)
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
  })

  afterEach(() => {
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
  })

  it('keeps focus in the find input when pressing Enter and scrolls the active match', () => {
    const captured = createCore()
    const panel = new FindReplacePanel(captured.core)
    captured.openHandlers[0]?.(false)

    const input = document.querySelector('.be-find-replace-input') as HTMLInputElement
    expect(input).not.toBeNull()
    expect(document.activeElement).toBe(input)

    input.value = 'hello'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))

    expect(captured.focus).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(input)
    expect(captured.setTextSelection).toHaveBeenCalledWith({ from: 12, to: 17 })
    expect(captured.scrollIntoView).toHaveBeenCalledWith({ block: 'center', inline: 'nearest' })

    panel.destroy()
  })

  it('renders find/replace row buttons with dedicated styles, not dialog footer buttons', () => {
    const captured = createCore()
    const panel = new FindReplacePanel(captured.core)
    captured.openHandlers[0]?.(true)

    const buttons = Array.from(document.querySelectorAll('.be-find-replace-btn'))
    expect(buttons).toHaveLength(2)
    for (const button of buttons) {
      expect(button.classList.contains('be-dialog-btn')).toBe(false)
    }
    expect(
      buttons.some((button) => button.classList.contains('be-find-replace-btn--primary')),
    ).toBe(true)
    expect(
      buttons.some((button) => button.classList.contains('be-find-replace-btn--secondary')),
    ).toBe(true)

    panel.destroy()
  })
})
