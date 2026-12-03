import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { chromium, type Browser, type Page } from 'playwright'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const APP_HOST = '127.0.0.1'
const APP_PORT_START = 4174
const APP_PORT_MAX = 6174
const THIS_FILE = fileURLToPath(import.meta.url)
const APP_CWD = path.resolve(path.dirname(THIS_FILE), '../..')
const REGRESSION_ROUTE = '/scenes/regression?lang=zh-CN&theme=dark&collab=0'
const DRAG_SHOWCASE_ROUTE = '/scenes/drag-showcase?lang=zh-CN&theme=dark&collab=0'
const TABLE_SHOWCASE_ROUTE = '/scenes/table-showcase?lang=zh-CN&theme=dark&collab=0'
const SHORTCUT_ROUTE = '/scenes/shortcuts?lang=zh-CN&theme=dark&collab=0'
const LARGE_DOC_ROUTE = '/scenes/large-doc?lang=zh-CN&theme=light&collab=0'

let devServer: ChildProcessWithoutNullStreams | null = null
let browser: Browser | null = null
let appPort = APP_PORT_START
let appUrl = `http://${APP_HOST}:${appPort}`
const devServerLogs: string[] = []

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function isPortAvailable(port: number, host: string): Promise<boolean> {
  return await new Promise((resolve) => {
    const server = net.createServer()
    server.unref()
    server.on('error', () => resolve(false))
    server.listen(port, host, () => {
      server.close(() => resolve(true))
    })
  })
}

async function findAvailablePort(start = APP_PORT_START, max = APP_PORT_MAX): Promise<number> {
  for (let port = start; port <= max; port += 1) {
    // eslint-disable-next-line no-await-in-loop
    if (await isPortAvailable(port, APP_HOST)) {
      return port
    }
  }
  throw new Error(`No available port found in range ${start}-${max}`)
}

async function waitForServerReady(timeoutMs = 120_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${appUrl}/`)
      if (res.ok) return
    } catch {
      // server not ready yet
    }
    await sleep(300)
  }
  const latestLogs = devServerLogs.slice(-20).join('\n')
  throw new Error(
    `Playground dev server not ready within ${timeoutMs}ms @ ${appUrl}\n${latestLogs}`,
  )
}

function randomRoom(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

async function openRegressionPage(page: Page, roomPrefix: string) {
  await openScenePage(
    page,
    roomPrefix,
    REGRESSION_ROUTE,
    '回归验证场景',
    '请选中这一段文本后点击工具栏',
  )
}

async function openDragShowcasePage(page: Page, roomPrefix: string) {
  await openScenePage(page, roomPrefix, DRAG_SHOWCASE_ROUTE, '拖拽专项场景', '拖拽源段落 A')
}

async function openTableShowcasePage(page: Page, roomPrefix: string) {
  await openScenePage(page, roomPrefix, TABLE_SHOWCASE_ROUTE, '表格专项场景', '表格 handle')
}

async function openLargeDocPage(page: Page, roomPrefix: string) {
  await openScenePage(page, roomPrefix, LARGE_DOC_ROUTE, '大数据可用性冒烟', '大数据可用性冒烟文档')
}

async function openShortcutScenePage(page: Page, roomPrefix: string) {
  await openScenePage(page, roomPrefix, SHORTCUT_ROUTE, '快捷键总览', '快捷键演示页')
}

async function openScenePage(
  page: Page,
  roomPrefix: string,
  routePathWithQuery: string,
  expectedTitle: string,
  readyText: string,
) {
  await page.setViewportSize({ width: 1600, height: 980 })
  const room = randomRoom(roomPrefix)
  await page.goto(`${appUrl}${routePathWithQuery}&room=${room}`, {
    waitUntil: 'networkidle',
  })
  await expect(await page.locator('.scene-header h2').first().isVisible()).toBe(true)
  await expect(await page.locator('.scene-header h2').first().textContent()).toContain(
    expectedTitle,
  )
  await page.waitForFunction(
    (text) => {
      const el = document.querySelector('.ProseMirror')
      return Boolean(el && el.textContent && el.textContent.includes(text))
    },
    readyText,
    { timeout: 60_000 },
  )
  await expect(await page.locator('.ProseMirror').isVisible()).toBe(true)
}

async function selectTextInParagraph(page: Page, paragraphText: string) {
  const paragraph = page.locator('.ProseMirror p', { hasText: paragraphText }).first()
  await paragraph.scrollIntoViewIfNeeded()
  const box = await paragraph.boundingBox()
  if (!box) {
    throw new Error(`Paragraph not found for text: ${paragraphText}`)
  }

  const y = box.y + box.height / 2
  const startX = box.x + 12
  await page.mouse.click(startX, y)
  await page.keyboard.down('Shift')
  for (let i = 0; i < 18; i += 1) {
    await page.keyboard.press('ArrowRight')
  }
  await page.keyboard.up('Shift')
  await page.waitForTimeout(160)

  let selectedLen = await page.evaluate(() => window.getSelection()?.toString().trim().length || 0)

  if (selectedLen === 0) {
    const endX = Math.min(box.x + box.width - 12, startX + 220)
    await page.mouse.move(startX, y)
    await page.mouse.down()
    await page.mouse.move(endX, y, { steps: 12 })
    await page.mouse.up()
    await page.waitForTimeout(120)
    selectedLen = await page.evaluate(() => window.getSelection()?.toString().trim().length || 0)
  }

  if (selectedLen === 0) {
    selectedLen = await page.evaluate((text) => {
      const paragraphs = Array.from(document.querySelectorAll('.ProseMirror p'))
      const target = paragraphs.find((p) => p.textContent?.includes(text))
      if (!target) return 0

      const editor = target.closest('.ProseMirror') as HTMLElement | null
      editor?.focus()

      const selection = window.getSelection()
      if (!selection) return 0
      const range = document.createRange()
      range.selectNodeContents(target)
      selection.removeAllRanges()
      selection.addRange(range)

      document.dispatchEvent(new Event('selectionchange'))
      return selection.toString().trim().length || 0
    }, paragraphText)
  }

  expect(selectedLen).toBeGreaterThan(0)
}

async function waitForVisible(locator: ReturnType<Page['locator']>, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await locator.isVisible()) return
    await sleep(120)
  }
  throw new Error('locator not visible within timeout')
}

async function isBlockHandleVisible(page: Page) {
  return await page.evaluate(() => {
    const handle = document.querySelector('.be-block-handle') as HTMLElement | null
    if (!handle) return false
    const style = getComputedStyle(handle)
    return style.display !== 'none' && style.opacity !== '0'
  })
}

async function revealBlockHandleForSelector(
  page: Page,
  selector: string,
  timeoutMs = 5000,
  alignToBlockTop = false,
) {
  // 先移出编辑区，清掉上一次 hover 留下的旧 handle，避免把旧 handle 当目标
  await page.mouse.move(2, 2)
  await page.waitForTimeout(220)
  const target = page.locator(selector).first()
  await target.scrollIntoViewIfNeeded()
  const handle = page.locator('.be-block-handle').first()
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const rect = await page.evaluate((input) => {
      const root = document.querySelector('.ProseMirror') as HTMLElement | null
      const target = document.querySelector(input) as HTMLElement | null
      if (!root || !target) return null

      let block: HTMLElement | null = target
      while (block && block.parentElement && block.parentElement !== root) {
        block = block.parentElement
      }
      if (!block || block.parentElement !== root) return null

      const box = block.getBoundingClientRect()
      return {
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
      }
    }, selector)

    if (rect) {
      const candidatePoints: [number, number][] = [
        [rect.left + 16, rect.top + rect.height / 2],
        [rect.left + 10, rect.top + Math.min(rect.height - 8, 12)],
        [rect.left + Math.min(60, rect.width / 2), rect.top + rect.height / 2],
        [rect.left + Math.min(24, rect.width - 6), rect.top + Math.max(8, rect.height - 10)],
      ]
      for (const [x, y] of candidatePoints) {
        await page.mouse.move(x, y)
        await sleep(120)
        if (!(await handle.isVisible())) continue
        if (!alignToBlockTop) return handle
        const handleBox = await handle.boundingBox()
        if (handleBox && Math.abs(handleBox.y - rect.top) <= 8) return handle
      }
    }

    await sleep(120)
  }
  throw new Error(`block handle not visible for selector: ${selector}`)
}

async function focusParagraphAndMoveToEnd(page: Page, paragraphText: string) {
  const paragraph = page.locator('.ProseMirror p', { hasText: paragraphText }).first()
  await paragraph.scrollIntoViewIfNeeded()
  const box = await paragraph.boundingBox()
  if (!box) {
    throw new Error(`Paragraph not found for text: ${paragraphText}`)
  }

  await page.mouse.click(box.x + 12, box.y + box.height / 2)
  for (let i = 0; i < 120; i += 1) {
    await page.keyboard.press('ArrowRight')
  }
  await page.waitForTimeout(80)

  const isCaretInTarget = await page.evaluate((text) => {
    const selection = window.getSelection()
    const anchorNode = selection?.anchorNode
    if (!anchorNode) return false
    const anchorEl =
      anchorNode.nodeType === Node.TEXT_NODE
        ? anchorNode.parentElement
        : (anchorNode as HTMLElement | null)
    if (!anchorEl) return false
    const target = Array.from(document.querySelectorAll('.ProseMirror p')).find((p) =>
      p.textContent?.includes(text),
    )
    if (!target) return false
    return anchorEl === target || Boolean(anchorEl.closest('p') === target)
  }, paragraphText)

  if (!isCaretInTarget) {
    await placeCursorAtParagraphEnd(page, paragraphText)
  }
}

async function placeCursorAtParagraphEnd(page: Page, paragraphText: string) {
  const success = await page.evaluate((text) => {
    const paragraphs = Array.from(document.querySelectorAll('.ProseMirror p')) as HTMLElement[]
    const target = paragraphs.find((p) => p.textContent?.includes(text))
    if (!target) return false

    const selection = window.getSelection()
    if (!selection) return false
    const range = document.createRange()
    range.selectNodeContents(target)
    range.collapse(false)
    selection.removeAllRanges()
    selection.addRange(range)
    target.closest('.ProseMirror')?.dispatchEvent(new Event('selectionchange'))
    ;(target.closest('.ProseMirror') as HTMLElement | null)?.focus()
    return true
  }, paragraphText)
  expect(success).toBe(true)
}

async function pressRedoShortcut(page: Page) {
  await page.keyboard.press('ControlOrMeta+Shift+z')
  await page.waitForTimeout(100)
}

async function openBlockHandleMenuForParagraph(page: Page, paragraphText: string) {
  const paragraph = page.locator('.ProseMirror p', { hasText: paragraphText }).first()
  await paragraph.scrollIntoViewIfNeeded()
  const box = await paragraph.boundingBox()
  if (!box) {
    throw new Error(`Cannot get paragraph box for text: ${paragraphText}`)
  }

  await page.mouse.move(box.x + 14, box.y + box.height / 2)
  const handle = page.locator('.be-block-handle')
  await waitForVisible(handle)
  await handle.click()
  const menu = page.locator('.be-block-handle-menu')
  await waitForVisible(menu)
  return menu
}

async function clickBlockHandleMenuItem(menu: ReturnType<Page['locator']>, label: RegExp) {
  await waitForVisible(menu)
  const clicked = await menu.evaluate(
    (root, matcher) => {
      const re = new RegExp(matcher.source, matcher.flags)
      const items = Array.from(
        root.querySelectorAll<HTMLElement>(
          '.menu-item, .dropdown-item, .be-block-handle-insert-grid-btn, .be-block-handle-insert-list-btn, .be-block-handle-menu-item',
        ),
      )
      const target = items.find((item) => re.test(item.textContent || ''))
      if (!target) return false
      target.click()
      return true
    },
    { source: label.source, flags: label.flags },
  )
  expect(clicked).toBe(true)
  // 等菜单退场动画结束，避免下一次 open 遇到“正在关闭”的旧菜单
  await menu.evaluate(() => new Promise((resolve) => setTimeout(resolve, 220)))
}

async function dragCurrentBlockHandleToTargetParagraph(
  page: Page,
  targetParagraphId: string,
  placement: 'before' | 'after' = 'before',
) {
  return await page.evaluate(
    ({ id, targetPlacement }) => {
      const handleEl = document.querySelector(
        '.be-block-handle:not(.be-block-handle--table-block)',
      ) as HTMLElement | null
      const target = document.getElementById(id) as HTMLElement | null
      if (!handleEl || !target) return { feedback: false, dropped: false }

      const dataTransfer = new DataTransfer()
      handleEl.dispatchEvent(
        new DragEvent('dragstart', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      )

      const rect = target.getBoundingClientRect()
      const clientY = targetPlacement === 'after' ? rect.bottom - 4 : rect.top + 6
      target.dispatchEvent(
        new DragEvent('dragover', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
          clientX: rect.left + 20,
          clientY,
        }),
      )
      const feedback = target.classList.contains('be-block-drop-target')

      target.dispatchEvent(
        new DragEvent('drop', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
          clientX: rect.left + 20,
          clientY,
        }),
      )
      handleEl.dispatchEvent(
        new DragEvent('dragend', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      )
      return { feedback, dropped: true }
    },
    { id: targetParagraphId, targetPlacement: placement },
  )
}

async function getTopLevelBlockTexts(page: Page) {
  return await page.evaluate(() =>
    Array.from(document.querySelectorAll('.ProseMirror > *')).map((el) =>
      (el.textContent || '').replace(/\s+/g, ' ').trim(),
    ),
  )
}

async function getTopBlockIndexByText(page: Page, needle: string) {
  return await page.evaluate((text) => {
    const blocks = Array.from(document.querySelectorAll('.ProseMirror > *'))
    return blocks.findIndex((block) => (block.textContent || '').includes(text))
  }, needle)
}

async function getTopBlockIndexBySelector(page: Page, selector: string) {
  return await page.evaluate((input) => {
    const root = document.querySelector('.ProseMirror')
    const target = document.querySelector(input) as HTMLElement | null
    if (!root || !target) return -1

    let current: HTMLElement | null = target
    while (current && current.parentElement && current.parentElement !== root) {
      current = current.parentElement
    }
    if (!current || current.parentElement !== root) return -1
    return Array.from(root.children).indexOf(current)
  }, selector)
}

async function getSelectionTopBlockIndex(page: Page) {
  return await page.evaluate(() => {
    const selection = window.getSelection()
    if (!selection || !selection.anchorNode) return -1
    let current: HTMLElement | null =
      selection.anchorNode.nodeType === Node.TEXT_NODE
        ? selection.anchorNode.parentElement
        : (selection.anchorNode as HTMLElement | null)
    const root = document.querySelector('.ProseMirror') as HTMLElement | null
    if (!current || !root) return -1
    while (current && current.parentElement && current.parentElement !== root) {
      current = current.parentElement
    }
    if (!current || current.parentElement !== root) return -1
    const blocks = Array.from(root.children)
    return blocks.indexOf(current)
  })
}

async function focusParagraphEndForPaste(
  page: Page,
  paragraphText: string,
  expectedBlockIndex: number,
) {
  const paragraph = page.locator('.ProseMirror p', { hasText: paragraphText }).first()
  await paragraph.scrollIntoViewIfNeeded()
  const box = await paragraph.boundingBox()
  if (!box) throw new Error(`Paragraph not found for text: ${paragraphText}`)

  for (let i = 0; i < 3; i += 1) {
    await page.mouse.click(box.x + box.width - 10, box.y + box.height / 2)
    await page.keyboard.press('End')
    await page.waitForTimeout(80)
    const selectionIndex = await getSelectionTopBlockIndex(page)
    if (selectionIndex === expectedBlockIndex) return
  }

  await placeCursorAtParagraphEnd(page, paragraphText)
  const fallbackSelectionIndex = await getSelectionTopBlockIndex(page)
  if (fallbackSelectionIndex === expectedBlockIndex) return
  throw new Error('Unable to place selection at target paragraph for paste test')
}

async function expectButtonActive(button: ReturnType<Page['locator']>, active: boolean) {
  if (active) {
    await expect
      .poll(async () => (await button.getAttribute('class')) || '', {
        timeout: 3000,
      })
      .toMatch(/\bactive\b/)
    return
  }
  await expect
    .poll(async () => (await button.getAttribute('class')) || '', {
      timeout: 3000,
    })
    .not.toMatch(/\bactive\b/)
}

function normalizeSelectionText(input: string) {
  return input.replace(/\s+/g, '').trim()
}

function getCommonPrefixLength(a: string, b: string) {
  const max = Math.min(a.length, b.length)
  let i = 0
  while (i < max && a[i] === b[i]) i += 1
  return i
}

async function getSelectedText(page: Page) {
  return await page.evaluate(() => window.getSelection()?.toString() || '')
}

async function selectByShiftArrow(page: Page, paragraphText: string, steps = 18) {
  const paragraph = page.locator('.ProseMirror p', { hasText: paragraphText }).first()
  await paragraph.scrollIntoViewIfNeeded()
  const box = await paragraph.boundingBox()
  if (!box) throw new Error(`Paragraph not found for text: ${paragraphText}`)

  const y = box.y + box.height / 2
  const startX = box.x + 12
  await page.mouse.click(startX, y)
  await page.keyboard.down('Shift')
  for (let i = 0; i < steps; i += 1) {
    await page.keyboard.press('ArrowRight')
  }
  await page.keyboard.up('Shift')
  await page.waitForTimeout(120)
  let selection = await getSelectedText(page)
  if (normalizeSelectionText(selection).length > 0) return selection

  await page.keyboard.down('Shift')
  await page.keyboard.press('End')
  await page.keyboard.up('Shift')
  await page.waitForTimeout(80)
  selection = await getSelectedText(page)
  if (normalizeSelectionText(selection).length > 0) return selection

  await selectTextInParagraph(page, paragraphText)
  return await getSelectedText(page)
}

async function selectByMouseDrag(page: Page, paragraphText: string) {
  const paragraph = page.locator('.ProseMirror p', { hasText: paragraphText }).first()
  await paragraph.scrollIntoViewIfNeeded()
  const box = await paragraph.boundingBox()
  if (!box) throw new Error(`Paragraph not found for text: ${paragraphText}`)

  const y = box.y + box.height / 2
  const startX = box.x + 12
  const endX = Math.min(box.x + box.width - 14, startX + 220)
  await page.mouse.move(startX, y)
  await page.mouse.down()
  await page.mouse.move(endX, y, { steps: 16 })
  await page.mouse.up()
  await page.waitForTimeout(120)
  let selection = await getSelectedText(page)
  if (normalizeSelectionText(selection).length > 0) return selection

  await selectTextInParagraph(page, paragraphText)
  selection = await getSelectedText(page)
  return selection
}

async function selectTextInTableCell(page: Page, cellText: string, steps = 4) {
  const cell = page.locator('.ProseMirror table td', { hasText: cellText }).first()
  await cell.scrollIntoViewIfNeeded()
  const box = await cell.boundingBox()
  if (!box) throw new Error(`Table cell not found for text: ${cellText}`)

  const y = box.y + box.height / 2
  const startX = box.x + 10
  await page.mouse.click(startX, y)
  await page.keyboard.down('Shift')
  for (let i = 0; i < steps; i += 1) {
    await page.keyboard.press('ArrowRight')
  }
  await page.keyboard.up('Shift')
  await page.waitForTimeout(120)

  let selectedLen = await page.evaluate(() => window.getSelection()?.toString().trim().length || 0)

  if (selectedLen === 0) {
    await page.mouse.dblclick(startX, y)
    await page.waitForTimeout(120)
    selectedLen = await page.evaluate(() => window.getSelection()?.toString().trim().length || 0)
  }

  if (selectedLen === 0) {
    selectedLen = await page.evaluate((text) => {
      const cells = Array.from(document.querySelectorAll('.ProseMirror table td'))
      const target = cells.find((td) => td.textContent?.includes(text))
      if (!target) return 0
      const selection = window.getSelection()
      if (!selection) return 0
      const range = document.createRange()
      range.selectNodeContents(target)
      selection.removeAllRanges()
      selection.addRange(range)
      document.dispatchEvent(new Event('selectionchange'))
      return selection.toString().trim().length || 0
    }, cellText)
  }

  return cell
}

async function triggerTopToolbarCommand(page: Page, command: string): Promise<'direct' | 'more'> {
  const directBtn = page.locator(`.toolbar button[data-command="${command}"]`).first()
  if (await directBtn.isVisible()) {
    await directBtn.click()
    return 'direct'
  }

  const moreBtn = page.locator('.toolbar .more-btn').first()
  if (!(await moreBtn.isVisible())) {
    throw new Error(`Top toolbar command not found: ${command}`)
  }

  await moreBtn.click()
  const moreMenu = page.locator('.toolbar-more-menu')
  await waitForVisible(moreMenu)
  const commandBtn = page.locator(`.toolbar-more-menu button[data-command="${command}"]`).first()
  await waitForVisible(commandBtn)
  await commandBtn.click()
  return 'more'
}

async function triggerSelectionToolbarCommand(page: Page, command: string) {
  const clicked = await page.evaluate((cmd) => {
    const selector = `.be-selection-tooltip button[data-command="${cmd}"]`
    const btn = document.querySelector(selector) as HTMLButtonElement | null
    if (!btn) return false
    btn.click()
    return true
  }, command)
  expect(clicked).toBe(true)
}

async function pastePlainTextAtCursor(page: Page, text: string) {
  let permissionGranted = true
  try {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: appUrl,
    })
  } catch {
    permissionGranted = false
  }

  if (!permissionGranted) {
    return { inserted: false, method: 'none' as const }
  }

  const clipboardReady = await page.evaluate(async (value) => {
    try {
      await navigator.clipboard.writeText(value)
      return (await navigator.clipboard.readText()) === value
    } catch {
      return false
    }
  }, text)

  if (!clipboardReady) {
    return { inserted: false, method: 'none' as const }
  }

  await page.keyboard.press('ControlOrMeta+v')
  await page.waitForTimeout(150)

  const pasted = await page.evaluate((needle) => {
    const content = document.querySelector('.ProseMirror')?.textContent || ''
    return content.includes(needle)
  }, text)

  return { inserted: pasted, method: 'clipboard' as const }
}

async function focusCodeBlockEndByText(page: Page, codeText: string) {
  const code = page.locator('.code-block-wrapper code', { hasText: codeText }).first()
  await code.scrollIntoViewIfNeeded()
  const box = await code.boundingBox()
  if (!box) throw new Error(`Code block not found for text: ${codeText}`)

  for (let i = 0; i < 4; i += 1) {
    const clickX = Math.min(box.x + box.width - 12, box.x + 420)
    const clickY = box.y + Math.min(box.height - 10, 18)
    await page.mouse.click(clickX, clickY)
    await page.keyboard.press('End')
    await page.waitForTimeout(80)
    const probe = await getCodeBlockProbe(page, '__probe__')
    if (probe.selectionInsideCode) {
      return
    }
  }

  throw new Error('Unable to place selection inside code block')
}

async function getCodeBlockProbe(page: Page, pastedText: string) {
  return await page.evaluate((needle) => {
    const code = document.querySelector('.code-block-wrapper code') as HTMLElement | null
    const codeText = code?.textContent || ''
    const afterParagraph = document.querySelector('#be-code-after-paragraph') as HTMLElement | null
    const afterText = afterParagraph?.textContent || ''
    const selection = window.getSelection()
    let selectionInsideCode = false
    if (selection?.anchorNode) {
      const anchorEl =
        selection.anchorNode.nodeType === Node.TEXT_NODE
          ? selection.anchorNode.parentElement
          : (selection.anchorNode as HTMLElement | null)
      selectionInsideCode = Boolean(anchorEl?.closest('.code-block-wrapper'))
    }
    return {
      codeText,
      codeContains: codeText.includes(needle),
      afterContains: afterText.includes(needle),
      selectionInsideCode,
    }
  }, pastedText)
}

async function insertTextAtCurrentSelection(page: Page, text: string) {
  const inserted = await page.evaluate((value) => {
    const selection = window.getSelection()
    if (!selection || selection.rangeCount === 0) return false
    const range = selection.getRangeAt(0)
    range.deleteContents()
    const node = document.createTextNode(value)
    range.insertNode(node)
    range.setStartAfter(node)
    range.collapse(true)
    selection.removeAllRanges()
    selection.addRange(range)
    return true
  }, text)
  expect(inserted).toBe(true)
}

async function selectTableCellRange(
  page: Page,
  tableIndex: number,
  startRow: number,
  startCol: number,
  endRow = startRow,
  endCol = startCol,
) {
  const table = page.locator('.ProseMirror table').nth(tableIndex)
  const start = table.locator('tr').nth(startRow).locator('td,th').nth(startCol)
  const end = table.locator('tr').nth(endRow).locator('td,th').nth(endCol)
  const startBox = await start.boundingBox()
  const endBox = await end.boundingBox()
  if (!startBox || !endBox) throw new Error('table cell boxes missing')
  await page.mouse.click(startBox.x + startBox.width / 2, startBox.y + startBox.height / 2)
  await page.keyboard.down('Shift')
  await page.mouse.click(endBox.x + endBox.width / 2, endBox.y + endBox.height / 2)
  await page.keyboard.up('Shift')
  await page.waitForTimeout(160)
}

async function openTableBlockMenu(page: Page, tableIndex = 0) {
  const table = page.locator('.ProseMirror table').nth(tableIndex)
  const box = await table.boundingBox()
  if (!box) throw new Error('table box missing')
  await page.mouse.move(box.x + 8, box.y + 24)
  const handle = page.locator('.be-block-handle--table-block')
  await waitForVisible(handle)
  await handle.click()
  const menu = page.locator('.be-block-handle-menu')
  await waitForVisible(menu)
  return { table, menu }
}

async function selectLinkByHref(page: Page, href: string) {
  const selected = await page.evaluate((targetHref) => {
    const link = document.querySelector(
      `.ProseMirror a[href="${targetHref}"]`,
    ) as HTMLAnchorElement | null
    if (!link || !link.firstChild) return false
    const selection = window.getSelection()
    if (!selection) return false
    const range = document.createRange()
    range.selectNodeContents(link)
    selection.removeAllRanges()
    selection.addRange(range)
    document.dispatchEvent(new Event('selectionchange'))
    return true
  }, href)
  expect(selected).toBe(true)
  await page.waitForTimeout(180)
}

describe('regression e2e (H2)', () => {
  beforeAll(async () => {
    appPort = await findAvailablePort()
    appUrl = `http://${APP_HOST}:${appPort}`

    devServer = spawn('pnpm', ['exec', 'vite', '--host', APP_HOST, '--port', String(appPort)], {
      cwd: APP_CWD,
      stdio: 'pipe',
      env: { ...process.env },
    })

    devServer.stdout.on('data', (chunk) => {
      devServerLogs.push(chunk.toString())
      if (devServerLogs.length > 120) devServerLogs.shift()
    })

    devServer.stderr.on('data', (chunk) => {
      const text = chunk.toString()
      devServerLogs.push(text)
      if (devServerLogs.length > 120) devServerLogs.shift()
      if (text.includes('EADDRINUSE')) {
        throw new Error(`Port ${appPort} already in use`)
      }
    })

    await waitForServerReady()
    browser = await chromium.launch({ headless: true })
  })

  afterAll(async () => {
    if (browser) {
      await browser.close()
    }
    if (devServer && !devServer.killed) {
      devServer.kill('SIGTERM')
    }
  })

  test('H2.1 评论：创建 + 选区引用预填 + 行内点击联动', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-comment')

    await selectTextInParagraph(page, '请选中这一段文本后点击工具栏')
    const selectionToolbar = page.locator('.be-selection-tooltip')
    await waitForVisible(selectionToolbar)

    const addCommentBtn = page
      .locator('.be-selection-tooltip button[data-command="addComment"]')
      .first()
    await addCommentBtn.click()

    const quotePreview = page.locator('.comment-selection-quote')
    await waitForVisible(quotePreview)
    await expect(await quotePreview.textContent()).toContain('|')

    const draftInput = page.locator('.comment-draft-input textarea')
    await waitForVisible(draftInput)
    await draftInput.fill('e2e: 评论联动验证')
    const createBtn = page.locator('.comment-create-btn').first()
    await waitForVisible(createBtn)
    await createBtn.click()

    const createdThread = page.locator('.comment-item', { hasText: 'e2e: 评论联动验证' }).first()
    await waitForVisible(createdThread)

    const mark = page.locator('.ProseMirror [data-comment-id]').first()
    await waitForVisible(mark)
    const markId = await mark.getAttribute('data-comment-id')
    expect(markId).toBeTruthy()
    await mark.click()

    await expect(await page.locator(`.comment-item[data-comment-id="${markId}"]`).isVisible()).toBe(
      true,
    )
    await page.close()
  })

  test('H2.2 链接：插入 + 悬浮预览 + 锚点跳转', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-link')

    await selectTextInParagraph(page, '在这里继续测试行内评论点击是否可定位到评论线程')
    const selectionToolbar = page.locator('.be-selection-tooltip')
    await waitForVisible(selectionToolbar)
    await page.locator('.be-selection-tooltip button[data-command="setLink"]').first().click()

    const dialog = page.locator('.be-dialog')
    await waitForVisible(dialog)
    await expect(await dialog.textContent()).toMatch(/插入链接|Insert Link/i)

    const urlInput = dialog.locator('input.be-input-control').first()
    await urlInput.fill('#be-regression-anchor')
    await dialog.locator('.be-dialog-btn--primary').first().click()

    const insertedLink = page.locator('.ProseMirror a[href="#be-regression-anchor"]').first()
    await waitForVisible(insertedLink)

    const anchorLink = page.getByRole('link', { name: '跳转到锚点块' }).first()
    await anchorLink.hover()
    await waitForVisible(page.locator('.be-link-preview-tooltip'))

    await anchorLink.click()
    await expect(page.url()).toMatch(/#be-regression-anchor$/)
    await page.close()
  })

  test('H2.3 表格工具栏：显示 + 文案 + 行操作', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-table')

    const table = page.locator('.ProseMirror table').first()
    await waitForVisible(table)
    const rowCountBefore = await page.locator('.ProseMirror table tr').count()

    const cell = page.locator('.ProseMirror table td', { hasText: '张三' }).first()
    await cell.click()
    const tableMenu = page.locator('.table-bubble-menu')
    // 飞书契约：光标在表格内就显示表格工具栏
    await waitForVisible(tableMenu)
    await expect((await tableMenu.getAttribute('aria-label')) || '').toMatch(
      /表格工具栏|table toolbar/i,
    )

    const rowOpsTrigger = tableMenu
      .locator('[data-tooltip="行操作"], [data-tooltip="Row Operations"]')
      .first()
    await waitForVisible(rowOpsTrigger)
    await rowOpsTrigger.click()
    await page
      .locator('.toolbar-dropdown-menu .dropdown-item', {
        hasText: /上方插入行|Insert Row Above/i,
      })
      .first()
      .click()

    const rowCountAfter = await page.locator('.ProseMirror table tr').count()
    expect(rowCountAfter).toBeGreaterThan(rowCountBefore)
    await page.close()
  })

  test('H2.4 block handle：可见 + 菜单可打开 + 暗黑样式', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-handle')

    const paragraph = page.locator('.ProseMirror p').first()
    const box = await paragraph.boundingBox()
    if (!box) throw new Error('Cannot get paragraph box for block handle test')
    await page.mouse.move(box.x + 14, box.y + box.height / 2)

    const handle = page.locator('.be-block-handle')
    await waitForVisible(handle)
    await handle.click()

    const menu = page.locator('.be-block-handle-menu')
    await waitForVisible(menu)
    await expect(await menu.textContent()).toMatch(/上移一块|Move Up/i)
    await expect(await menu.textContent()).toMatch(/删除块|Delete Block/i)

    const bgColor = await menu.evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(bgColor).not.toBe('rgba(0, 0, 0, 0)')
    await page.close()
  })

  test('H2.5 selection tooltip：选区显示 + 加粗命令可用', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-selection-tooltip')

    await selectTextInParagraph(page, '请选中这一段文本后点击工具栏')
    const tooltip = page.locator('.be-selection-tooltip')
    await waitForVisible(tooltip)

    const boldBtn = tooltip.locator('button[data-command="toggleBold"]').first()
    await waitForVisible(boldBtn)
    await boldBtn.click()
    await expect
      .poll(async () => (await boldBtn.getAttribute('class')) || '', {
        timeout: 3000,
      })
      .toMatch(/\bactive\b/)
    await page.close()
  })

  test('B5 主题主色联动冒烟：修改 --primary-color 后激活态样式联动', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'b5-token-smoke')

    const createBtn = page.locator('.comment-create-btn').first()
    await waitForVisible(createBtn)

    const beforeStyle = await createBtn.evaluate((el) => {
      const style = getComputedStyle(el as HTMLElement)
      return {
        primaryVar: style.getPropertyValue('--primary-color').trim(),
        backgroundColor: style.backgroundColor,
        borderColor: style.borderColor,
        color: style.color,
      }
    })

    await page.evaluate(() => {
      document.documentElement.style.setProperty('--primary-color', '#ff4d4f')
      document.documentElement.style.setProperty('--primary-hover', '#ff7875')
      const root = document.querySelector('[data-be-ui-root="true"]') as HTMLElement | null
      root?.style.setProperty('--primary-color', '#ff4d4f')
      root?.style.setProperty('--primary-hover', '#ff7875')
    })
    await page.waitForTimeout(260)

    const afterStyle = await createBtn.evaluate((el) => {
      const style = getComputedStyle(el as HTMLElement)
      return {
        primaryVar: style.getPropertyValue('--primary-color').trim(),
        backgroundColor: style.backgroundColor,
        borderColor: style.borderColor,
        color: style.color,
      }
    })
    const changed =
      afterStyle.primaryVar !== beforeStyle.primaryVar ||
      afterStyle.backgroundColor !== beforeStyle.backgroundColor ||
      afterStyle.borderColor !== beforeStyle.borderColor ||
      afterStyle.color !== beforeStyle.color
    expect(changed).toBe(true)
    await page.close()
  })

  test('H2.6 撤销重做：输入后可回退并恢复', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-undo-redo')

    const targetText = '在这里继续测试行内评论点击是否可定位到评论线程'
    await focusParagraphAndMoveToEnd(page, targetText)
    await page.keyboard.type(' e2e-undo-redo')
    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .toContain('e2e-undo-redo')

    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .not.toContain('e2e-undo-redo')

    await pressRedoShortcut(page)
    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .toContain('e2e-undo-redo')

    await page.close()
  })

  test('H2.7 快捷键一致性：Cmd/Ctrl+B 与工具栏加粗行为一致', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-shortcut-bold')

    await selectTextInParagraph(page, '请选中这一段文本后点击工具栏')
    const tooltip = page.locator('.be-selection-tooltip')
    await waitForVisible(tooltip)
    const boldBtn = tooltip.locator('button[data-command="toggleBold"]').first()
    await waitForVisible(boldBtn)

    await boldBtn.click()
    await expect
      .poll(async () => (await boldBtn.getAttribute('class')) || '', {
        timeout: 3000,
      })
      .toMatch(/\bactive\b/)

    await page.keyboard.press('ControlOrMeta+b')
    await expect
      .poll(async () => (await boldBtn.getAttribute('class')) || '', {
        timeout: 3000,
      })
      .not.toMatch(/\bactive\b/)

    await page.close()
  })

  test('H2.8 Shift+Enter：段落内插入软换行', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-soft-break')

    const targetText = '请将鼠标移到左侧块手柄'
    const paragraphCountBefore = await page.locator('.ProseMirror p').count()

    await focusParagraphAndMoveToEnd(page, targetText)
    await page.keyboard.press('Shift+Enter')
    await page.keyboard.type('软换行断言')
    await page.waitForTimeout(120)

    const editorHtml = (await page.locator('.ProseMirror').innerHTML()) || ''
    expect(editorHtml).toContain('软换行断言')
    expect(editorHtml).toMatch(/<br\s*\/?>/i)
    const paragraphCountAfter = await page.locator('.ProseMirror p').count()
    expect(paragraphCountAfter).toBe(paragraphCountBefore)

    await page.close()
  })

  test('H2.9 删除块后编辑不中断：无空焦点状态', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-delete-block-focus')

    const paragraphCountBefore = await page.locator('.ProseMirror p').count()
    const menu = await openBlockHandleMenuForParagraph(page, '请将鼠标移到左侧块手柄')
    await clickBlockHandleMenuItem(menu, /删除块|Delete Block/i)

    await expect
      .poll(async () => await page.locator('.ProseMirror p').count(), {
        timeout: 3000,
      })
      .toBe(paragraphCountBefore - 1)

    await page.keyboard.type('delete-after-focus-check')
    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .toContain('delete-after-focus-check')

    await page.close()
  })

  test('H2.10 格式化撤销重做：斜体命令可撤销并恢复', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-format-undo-redo')

    const targetText = '在这里继续测试行内评论点击是否可定位到评论线程'
    await selectTextInParagraph(page, targetText)
    const tooltip = page.locator('.be-selection-tooltip')
    await waitForVisible(tooltip)
    const italicBtn = tooltip.locator('button[data-command="toggleItalic"]').first()
    await waitForVisible(italicBtn)
    await italicBtn.click()
    await expect
      .poll(async () => (await italicBtn.getAttribute('class')) || '', {
        timeout: 3000,
      })
      .toMatch(/\bactive\b/)

    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(async () => (await italicBtn.getAttribute('class')) || '', {
        timeout: 3000,
      })
      .not.toMatch(/\bactive\b/)

    await pressRedoShortcut(page)
    // redo 后选区可能折叠，工具栏 active 依赖选区；这里断言文档内容真正恢复了斜体 mark
    await expect
      .poll(
        async () => {
          const html = (await page.locator('.ProseMirror').innerHTML()) || ''
          return /<em>|<i[\s>]/.test(html)
        },
        { timeout: 3000 },
      )
      .toBe(true)

    await page.close()
  })

  test('H2.11 块移动顺序：上移/下移可逆且顺序正确', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-block-move-order')

    const targetText = '请将鼠标移到左侧块手柄'
    const before = await getTopLevelBlockTexts(page)
    const beforeIndex = before.findIndex((text) => text.includes(targetText))
    expect(beforeIndex).toBeGreaterThan(0)
    const previousBlockText = before[beforeIndex - 1] || ''

    const upMenu = await openBlockHandleMenuForParagraph(page, targetText)
    await clickBlockHandleMenuItem(upMenu, /上移一块|Move Up/i)

    await expect
      .poll(async () => {
        const current = await getTopLevelBlockTexts(page)
        return current.findIndex((text) => text.includes(targetText))
      })
      .toBe(beforeIndex - 1)
    await expect
      .poll(async () => {
        const current = await getTopLevelBlockTexts(page)
        return current[beforeIndex] || ''
      })
      .toContain(previousBlockText)

    const downMenu = await openBlockHandleMenuForParagraph(page, targetText)
    await clickBlockHandleMenuItem(downMenu, /下移一块|Move Down/i)

    await expect
      .poll(async () => {
        const current = await getTopLevelBlockTexts(page)
        return current.findIndex((text) => text.includes(targetText))
      })
      .toBe(beforeIndex)

    await page.close()
  })

  test('H2.12 连续中文输入：长串文本不丢字（输入稳定性冒烟）', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-input-stability-smoke')

    const targetText = '在这里继续测试行内评论点击是否可定位到评论线程'
    const phrase = '中文连续输入验证abc123XYZ输入不中断'
    await focusParagraphAndMoveToEnd(page, targetText)
    await page.keyboard.type(` ${phrase}`)

    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .toContain(phrase)

    const occurrenceCount = await page.evaluate((needle) => {
      const text = document.querySelector('.ProseMirror')?.textContent || ''
      return text.split(needle).length - 1
    }, phrase)
    expect(occurrenceCount).toBe(1)

    await page.close()
  })

  test('H2.13 输入不中断压测：触发 UI 重算后仍可连续输入', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-input-rerender-stress')

    const targetText = '在这里继续测试行内评论点击是否可定位到评论线程'
    const partA = '输入压测A'
    const partB = '输入压测B'
    const combined = `${partA}${partB}`

    await focusParagraphAndMoveToEnd(page, targetText)
    await page.keyboard.type(partA)

    await page.evaluate(() => {
      for (let i = 0; i < 6; i += 1) {
        window.dispatchEvent(new Event('resize'))
        document.dispatchEvent(new Event('selectionchange'))
      }
      const root = document.querySelector('[data-be-ui-root="true"]') as HTMLElement | null
      root?.style.setProperty('--primary-color', '#4f7cff')
      root?.style.setProperty('--primary-hover', '#6f8fff')
      root?.style.setProperty('--primary-color', '#527dff')
      root?.style.setProperty('--primary-hover', '#7394ff')
    })

    await page.keyboard.type(partB)

    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .toContain(combined)

    const occurrenceCount = await page.evaluate((needle) => {
      const text = document.querySelector('.ProseMirror')?.textContent || ''
      return text.split(needle).length - 1
    }, combined)
    expect(occurrenceCount).toBe(1)

    await page.close()
  })

  test('H2.14 IME 组合输入模拟：composition 事件链路不丢字', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-ime-composition-sim')

    const targetText = '在这里继续测试行内评论点击是否可定位到评论线程'
    const phrase = '组合输入法验证'
    await focusParagraphAndMoveToEnd(page, targetText)

    const inserted = await page.evaluate((text) => {
      const editor = document.querySelector('.ProseMirror') as HTMLElement | null
      if (!editor) return false
      editor.focus()
      editor.dispatchEvent(new CompositionEvent('compositionstart', { data: text[0] || '' }))
      editor.dispatchEvent(new CompositionEvent('compositionupdate', { data: text }))
      const insertedByCommand =
        typeof document.execCommand === 'function' &&
        document.execCommand('insertText', false, text)
      if (!insertedByCommand) {
        const selection = window.getSelection()
        if (!selection || selection.rangeCount === 0) return false
        const range = selection.getRangeAt(0)
        range.deleteContents()
        const node = document.createTextNode(text)
        range.insertNode(node)
        range.setStartAfter(node)
        range.collapse(true)
        selection.removeAllRanges()
        selection.addRange(range)
      }
      editor.dispatchEvent(new CompositionEvent('compositionend', { data: text }))
      return true
    }, phrase)
    expect(inserted).toBe(true)

    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .toContain(phrase)

    await page.close()
  })

  test('H2.15 快捷键一致性扩展：Cmd/Ctrl+I 与斜体按钮行为一致', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-shortcut-italic')

    await selectTextInParagraph(page, '请选中这一段文本后点击工具栏')
    const tooltip = page.locator('.be-selection-tooltip')
    await waitForVisible(tooltip)

    const italicBtn = tooltip.locator('button[data-command="toggleItalic"]').first()
    await waitForVisible(italicBtn)
    await italicBtn.click()
    await expectButtonActive(italicBtn, true)

    await page.keyboard.press('ControlOrMeta+i')
    await expectButtonActive(italicBtn, false)

    await page.close()
  })

  test('H2.16 选区一致性：Shift 扩选与鼠标拖选结果一致', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-selection-parity')

    const targetText = '请选中这一段文本后点击工具栏'
    const shiftSelection = normalizeSelectionText(await selectByShiftArrow(page, targetText, 20))
    expect(shiftSelection.length).toBeGreaterThan(0)

    await page.mouse.click(24, 24)
    const dragSelection = normalizeSelectionText(await selectByMouseDrag(page, targetText))
    expect(dragSelection.length).toBeGreaterThan(0)

    const prefixLen = getCommonPrefixLength(shiftSelection, dragSelection)
    expect(prefixLen).toBeGreaterThanOrEqual(6)
    await page.close()
  })

  test('H2.17 工具栏一致性：顶部与选区工具栏加粗命令结果一致', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-toolbar-parity')

    await selectTextInParagraph(page, '请选中这一段文本后点击工具栏')
    const selectionTooltip = page.locator('.be-selection-tooltip')
    await waitForVisible(selectionTooltip)

    const topBoldBtn = page.locator('.toolbar button[data-command="toggleBold"]').first()
    await waitForVisible(topBoldBtn)
    const selectionBoldBtn = selectionTooltip.locator('button[data-command="toggleBold"]').first()
    await waitForVisible(selectionBoldBtn)

    await topBoldBtn.click()
    await expectButtonActive(selectionBoldBtn, true)

    await selectionBoldBtn.click()
    await expectButtonActive(selectionBoldBtn, false)

    await page.close()
  })

  test('H2.18 粘贴落点：粘贴后仍留在当前段落连续编辑', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-paste-caret')

    const targetText = '在这里继续测试行内评论点击是否可定位到评论线程'
    const paragraphCountBefore = await page.locator('.ProseMirror p').count()
    const targetBlockIndexBefore = await getTopBlockIndexByText(page, targetText)
    expect(targetBlockIndexBefore).toBeGreaterThanOrEqual(0)

    const pasted = '粘贴落点验证'
    const tail = 'TAIL'

    await focusParagraphEndForPaste(page, targetText, targetBlockIndexBefore)
    const pasteResult = await pastePlainTextAtCursor(page, pasted)
    expect(pasteResult.method).toBe('clipboard')
    expect(pasteResult.inserted).toBe(true)

    const pastedBlockIndex = await getTopBlockIndexByText(page, pasted)
    expect(pastedBlockIndex).toBe(targetBlockIndexBefore)

    const selectionBlockIndex = await getSelectionTopBlockIndex(page)
    expect(selectionBlockIndex).toBe(targetBlockIndexBefore)

    await insertTextAtCurrentSelection(page, tail)
    const combinedBlockIndex = await getTopBlockIndexByText(page, `${pasted}${tail}`)
    expect(combinedBlockIndex).toBe(targetBlockIndexBefore)

    const paragraphCountAfter = await page.locator('.ProseMirror p').count()
    expect(paragraphCountAfter).toBe(paragraphCountBefore)

    await page.close()
  })

  test('H2.19 代码块编辑不中断：复制 + 粘贴后光标仍在代码块内', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-codeblock-paste-focus')

    const codeBlock = page.locator('.code-block-wrapper').first()
    await waitForVisible(codeBlock)

    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
      origin: appUrl,
    })

    const copyBtn = codeBlock
      .locator('.code-block-action-btn')
      .filter({ hasText: /复制|Copy/i })
      .first()
    await waitForVisible(copyBtn)
    await copyBtn.click()

    const copiedText = await page.evaluate(async () => {
      try {
        return await navigator.clipboard.readText()
      } catch {
        return ''
      }
    })
    expect(copiedText).toContain('buildRegressionResult')

    const pasted = 'const regressionCodePaste = true;'
    await focusCodeBlockEndByText(page, 'buildRegressionResult')
    const pasteResult = await pastePlainTextAtCursor(page, pasted)
    expect(pasteResult.method).toBe('clipboard')
    expect(pasteResult.inserted).toBe(true)

    const probe = await getCodeBlockProbe(page, pasted)
    expect(probe.codeContains).toBe(true)
    expect(probe.afterContains).toBe(false)
    expect(probe.selectionInsideCode).toBe(true)

    await insertTextAtCurrentSelection(page, ' //tail')
    const probeAfterTail = await getCodeBlockProbe(page, `${pasted} //tail`)
    expect(probeAfterTail.codeContains).toBe(true)
    expect(probeAfterTail.selectionInsideCode).toBe(true)

    await page.close()
  })

  test('H2.20 评论链路一致性：顶部工具栏与选区工具栏均可预填且不自动保存', async () => {
    if (!browser) throw new Error('browser not initialized')
    const targetParagraph = '请选中这一段文本后点击工具栏'

    const pageBySelection = await browser.newPage()
    await openRegressionPage(pageBySelection, 'h2-comment-path-selection')
    const beforeBySelection = await pageBySelection.locator('.comment-item').count()
    await selectTextInParagraph(pageBySelection, targetParagraph)
    const selectionToolbar = pageBySelection.locator('.be-selection-tooltip')
    await waitForVisible(selectionToolbar)
    await selectionToolbar.locator('button[data-command="addComment"]').first().click()
    const quotePreviewBySelection = pageBySelection.locator('.comment-selection-quote')
    await waitForVisible(quotePreviewBySelection)
    const quoteTextBySelection = (await quotePreviewBySelection.textContent()) || ''
    expect(quoteTextBySelection).toContain('|')
    expect(quoteTextBySelection).toMatch(/选中这一段文本后点击工具栏/)
    const afterBySelection = await pageBySelection.locator('.comment-item').count()
    expect(afterBySelection).toBe(beforeBySelection)
    await pageBySelection.close()

    const pageByTop = await browser.newPage()
    await openRegressionPage(pageByTop, 'h2-comment-path-top')
    const beforeByTop = await pageByTop.locator('.comment-item').count()
    await selectTextInParagraph(pageByTop, targetParagraph)
    const route = await triggerTopToolbarCommand(pageByTop, 'addComment')
    expect(['direct', 'more']).toContain(route)
    const quotePreviewByTop = pageByTop.locator('.comment-selection-quote')
    await waitForVisible(quotePreviewByTop)
    const quoteTextByTop = (await quotePreviewByTop.textContent()) || ''
    expect(quoteTextByTop).toContain('|')
    expect(quoteTextByTop).toMatch(/选中这一段文本后点击工具栏/)
    const afterByTop = await pageByTop.locator('.comment-item').count()
    expect(afterByTop).toBe(beforeByTop)
    await pageByTop.close()
  })

  test('H2.21 表格工具栏与快捷键：Ctrl/Cmd+B 在单元格内与按钮行为一致', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-table-shortcut-parity')

    const cell = page.locator('.ProseMirror table td', { hasText: '张三' }).first()
    await waitForVisible(cell)
    await cell.click()
    const tableMenu = page.locator('.table-bubble-menu')
    await waitForVisible(tableMenu)

    const boldBtn = tableMenu.locator('button[data-command="toggleBold"]').first()
    await waitForVisible(boldBtn)

    await boldBtn.click()
    await expectButtonActive(boldBtn, true)

    await page.keyboard.press('ControlOrMeta+b')
    await expectButtonActive(boldBtn, false)

    await page.keyboard.press('ControlOrMeta+b')
    await expectButtonActive(boldBtn, true)

    await page.close()
  })

  test('H2.22 撤销重做跨块：块移动 + 文本输入可按顺序撤销恢复', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h2-undo-redo-cross-block')

    const moveTarget = '请将鼠标移到左侧块手柄'
    const textTarget = '在这里继续测试行内评论点击是否可定位到评论线程'
    const typed = ' cross-block-undo-redo'

    const before = await getTopLevelBlockTexts(page)
    const beforeIndex = before.findIndex((text) => text.includes(moveTarget))
    expect(beforeIndex).toBeGreaterThan(0)

    const upMenu = await openBlockHandleMenuForParagraph(page, moveTarget)
    await clickBlockHandleMenuItem(upMenu, /上移一块|Move Up/i)
    await expect
      .poll(async () => {
        const current = await getTopLevelBlockTexts(page)
        return current.findIndex((text) => text.includes(moveTarget))
      })
      .toBe(beforeIndex - 1)

    await focusParagraphAndMoveToEnd(page, textTarget)
    await page.keyboard.type(typed)
    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .toContain(typed.trim())

    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .not.toContain(typed.trim())
    await expect
      .poll(async () => {
        const current = await getTopLevelBlockTexts(page)
        return current.findIndex((text) => text.includes(moveTarget))
      })
      .toBe(beforeIndex - 1)

    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(async () => {
        const current = await getTopLevelBlockTexts(page)
        return current.findIndex((text) => text.includes(moveTarget))
      })
      .toBe(beforeIndex)

    await pressRedoShortcut(page)
    await expect
      .poll(async () => {
        const current = await getTopLevelBlockTexts(page)
        return current.findIndex((text) => text.includes(moveTarget))
      })
      .toBe(beforeIndex - 1)

    await pressRedoShortcut(page)
    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .toContain(typed.trim())

    await page.close()
  })

  test('H3.1 评论线程：回复流程 + 解决/重开状态切换一致', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-comment-reply-resolve')

    await selectTextInParagraph(page, '请选中这一段文本后点击工具栏')
    const selectionToolbar = page.locator('.be-selection-tooltip')
    await waitForVisible(selectionToolbar)
    await selectionToolbar.locator('button[data-command="addComment"]').first().click()

    const draftInput = page.locator('.comment-draft-input textarea')
    await waitForVisible(draftInput)
    await draftInput.fill('h3: comment thread workflow')
    const createBtn = page.locator('.comment-create-btn').first()
    await createBtn.click()

    const thread = page.locator('.comment-item', { hasText: 'h3: comment thread workflow' }).first()
    await waitForVisible(thread)

    const replyInput = thread.locator('.comment-reply-input input').first()
    await waitForVisible(replyInput)
    await replyInput.fill('h3: reply content')
    await thread.locator('.comment-reply-send-btn').first().click()
    await expect
      .poll(async () => (await thread.textContent()) || '', { timeout: 3000 })
      .toContain('h3: reply content')

    await thread.locator('.comment-action-btn--success').first().click()
    await expect
      .poll(
        async () =>
          await page.locator('.comment-item', { hasText: 'h3: comment thread workflow' }).count(),
        { timeout: 3000 },
      )
      .toBe(0)

    const resolvedFilter = page
      .locator('.comment-filter-btn', { hasText: /已解决|Resolved/i })
      .first()
    await resolvedFilter.click()
    const resolvedThread = page
      .locator('.comment-item', { hasText: 'h3: comment thread workflow' })
      .first()
    await waitForVisible(resolvedThread)
    await resolvedThread.locator('.comment-action-btn--primary').first().click()

    const openFilter = page.locator('.comment-filter-btn', { hasText: /未解决|Open/i }).first()
    await openFilter.click()
    const reopenedThread = page
      .locator('.comment-item', { hasText: 'h3: comment thread workflow' })
      .first()
    await waitForVisible(reopenedThread)
    await expect
      .poll(async () => await reopenedThread.locator('.comment-action-btn--success').count(), {
        timeout: 3000,
      })
      .toBe(1)
    await expect(await reopenedThread.locator('.comment-reply-send-btn').count()).toBe(1)

    await page.close()
  })

  test('H3.2 工具栏下拉：键盘导航与 Esc 关闭一致', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-toolbar-dropdown-keyboard')

    const trigger = page
      .locator('.toolbar .toolbar-dropdown-wrapper .toolbar-dropdown-trigger')
      .first()
    await waitForVisible(trigger)
    await trigger.focus()
    await page.keyboard.press('Enter')

    const menu = page.locator('.toolbar-dropdown-menu:visible').first()
    await waitForVisible(menu)
    await expect(await trigger.getAttribute('aria-expanded')).toBe('true')

    await page.keyboard.press('ArrowDown')
    await expect
      .poll(async () => await menu.locator('.dropdown-item.keyboard-focus').count(), {
        timeout: 3000,
      })
      .toBeGreaterThan(0)

    await page.keyboard.press('Escape')
    await expect.poll(async () => await menu.isVisible(), { timeout: 3000 }).toBe(false)
    await expect(await trigger.getAttribute('aria-expanded')).toBe('false')

    await page.close()
  })

  test('H3.3 暗黑模式弹层：tooltip/dropdown 对比度可读', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-dark-tooltip-dropdown')

    await selectTextInParagraph(page, '请选中这一段文本后点击工具栏')
    const tooltipBar = page.locator('.be-selection-tooltip')
    await waitForVisible(tooltipBar)

    const underlineBtn = tooltipBar.locator('button[data-command="toggleUnderline"]').first()
    await waitForVisible(underlineBtn)
    await underlineBtn.hover()
    const globalTooltip = page.locator('.global-tooltip.visible').first()
    await waitForVisible(globalTooltip)
    const tooltipStyles = await globalTooltip.evaluate((el) => {
      const style = getComputedStyle(el as HTMLElement)
      return {
        bg: style.backgroundColor,
        color: style.color,
        border: style.borderColor,
      }
    })
    expect(tooltipStyles.bg).not.toBe('rgb(255, 255, 255)')
    expect(tooltipStyles.bg).not.toBe('rgba(0, 0, 0, 0)')
    expect(tooltipStyles.color).not.toBe(tooltipStyles.bg)
    expect(tooltipStyles.border).not.toBe('rgba(0, 0, 0, 0)')

    const dropdownTrigger = page
      .locator('.toolbar .toolbar-dropdown-wrapper .toolbar-dropdown-trigger')
      .first()
    await dropdownTrigger.click()
    const dropdownMenu = page.locator('.toolbar-dropdown-menu:visible').first()
    await waitForVisible(dropdownMenu)
    const dropdownStyles = await dropdownMenu.evaluate((el) => {
      const style = getComputedStyle(el as HTMLElement)
      const firstItem = (el as HTMLElement).querySelector('.dropdown-item') as HTMLElement | null
      const itemStyle = firstItem ? getComputedStyle(firstItem) : null
      return {
        bg: style.backgroundColor,
        border: style.borderColor,
        itemColor: itemStyle?.color || '',
      }
    })
    expect(dropdownStyles.bg).not.toBe('rgb(255, 255, 255)')
    expect(dropdownStyles.bg).not.toBe('rgba(0, 0, 0, 0)')
    expect(dropdownStyles.itemColor).not.toBe(dropdownStyles.bg)
    expect(dropdownStyles.border).not.toBe('rgba(0, 0, 0, 0)')

    await page.close()
  })

  test('H3.4 粘贴撤销：粘贴后 Undo 可恢复到粘贴前', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-paste-undo')

    const targetText = '在这里继续测试行内评论点击是否可定位到评论线程'
    const targetBlockIndexBefore = await getTopBlockIndexByText(page, targetText)
    expect(targetBlockIndexBefore).toBeGreaterThanOrEqual(0)

    const pasted = 'paste-undo-check'
    await focusParagraphEndForPaste(page, targetText, targetBlockIndexBefore)
    const pasteResult = await pastePlainTextAtCursor(page, pasted)
    expect(pasteResult.method).toBe('clipboard')
    expect(pasteResult.inserted).toBe(true)
    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .toContain(pasted)

    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(async () => (await page.locator('.ProseMirror').textContent()) || '', { timeout: 3000 })
      .not.toContain(pasted)

    await page.close()
  })

  test('H3.5 链接编辑：更新地址/文本并支持撤销重做', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-link-edit-undo-redo')

    await selectTextInParagraph(page, '在这里继续测试行内评论点击是否可定位到评论线程')
    const selectionToolbar = page.locator('.be-selection-tooltip')
    await waitForVisible(selectionToolbar)
    await triggerSelectionToolbarCommand(page, 'setLink')
    let dialog = page.locator('.be-dialog').first()
    await waitForVisible(dialog)
    await page.waitForTimeout(120)
    await dialog.locator('input.be-input-control').first().fill('#be-regression-anchor')
    await dialog.locator('input.be-input-control').nth(1).fill('初始链接')
    await dialog.locator('.be-dialog-btn--primary').first().click()
    await expect
      .poll(
        async () =>
          await page
            .locator('.be-dialog')
            .isVisible()
            .catch(() => false),
        {
          timeout: 3000,
        },
      )
      .toBe(false)
    const initialLink = page
      .locator('.ProseMirror a[href="#be-regression-anchor"]', { hasText: '初始链接' })
      .first()
    await waitForVisible(initialLink)
    // 等插入链接对话框完全退场，否则 DOM Range 选区会被残留焦点吞掉
    await page.waitForTimeout(320)

    await selectLinkByHref(page, '#be-regression-anchor')
    await waitForVisible(selectionToolbar)
    await triggerSelectionToolbarCommand(page, 'setLink')
    dialog = page.locator('.be-dialog').first()
    await waitForVisible(dialog)
    await dialog.locator('input.be-input-control').first().fill('#be-code-after-paragraph')
    await dialog.locator('input.be-input-control').nth(1).fill('更新链接')
    await dialog.locator('.be-dialog-btn--primary').first().click()

    const updatedLink = page
      .locator('.ProseMirror a[href="#be-code-after-paragraph"]', {
        hasText: '更新链接',
      })
      .first()
    await waitForVisible(updatedLink)

    await page.locator('.ProseMirror').first().click()
    await page.keyboard.press('ControlOrMeta+z')
    await expect
      .poll(
        async () =>
          await page
            .locator('.ProseMirror a[href="#be-code-after-paragraph"]', {
              hasText: '更新链接',
            })
            .count(),
        { timeout: 3000 },
      )
      .toBe(0)

    await pressRedoShortcut(page)
    await expect
      .poll(
        async () =>
          await page
            .locator('.ProseMirror a[href="#be-code-after-paragraph"]', {
              hasText: '更新链接',
            })
            .count(),
        { timeout: 3000 },
      )
      .toBeGreaterThan(0)

    await page.close()
  })

  test('H3.6 块复制：duplicate block 生成结构一致副本', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-duplicate-block')

    const targetText = '请将鼠标移到左侧块手柄'
    const countBefore = await page.locator('.ProseMirror p', { hasText: targetText }).count()
    const menu = await openBlockHandleMenuForParagraph(page, targetText)
    await clickBlockHandleMenuItem(menu, /复制块|Duplicate Block/i)
    await expect
      .poll(async () => await page.locator('.ProseMirror p', { hasText: targetText }).count(), {
        timeout: 3000,
      })
      .toBe(countBefore + 1)

    await page.close()
  })

  test('H3.7 粘贴图片链接：空选区自动转图片节点', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-image-url-paste')

    const targetText = '在这里继续测试行内评论点击是否可定位到评论线程'
    const targetBlockIndexBefore = await getTopBlockIndexByText(page, targetText)
    expect(targetBlockIndexBefore).toBeGreaterThanOrEqual(0)

    const imageUrl = 'https://example.com/h3-smart-paste-image.png'
    await focusParagraphEndForPaste(page, targetText, targetBlockIndexBefore)
    const pasteResult = await pastePlainTextAtCursor(page, imageUrl)
    expect(pasteResult.method).toBe('clipboard')

    await expect
      .poll(async () => await page.locator(`.ProseMirror img[src="${imageUrl}"]`).count(), {
        timeout: 3000,
      })
      .toBeGreaterThan(0)

    await expect(await page.locator(`.ProseMirror a[href="${imageUrl}"]`).count()).toBe(0)

    await page.close()
  })

  test('H3.8 块拖拽排序：手柄拖拽可重排且目标有高亮反馈', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-block-drag-reorder')

    const sourceText = '请将鼠标移到左侧块手柄'
    const targetText = '请选中这一段文本后点击工具栏'
    const sourceBefore = await getTopBlockIndexByText(page, sourceText)
    const targetBefore = await getTopBlockIndexByText(page, targetText)
    expect(sourceBefore).toBeGreaterThan(targetBefore)

    const sourceParagraph = page.locator('.ProseMirror p', { hasText: sourceText }).first()
    await sourceParagraph.scrollIntoViewIfNeeded()
    const sourceBox = await sourceParagraph.boundingBox()
    if (!sourceBox) throw new Error('Cannot resolve source paragraph box')
    await page.mouse.move(sourceBox.x + 14, sourceBox.y + sourceBox.height / 2)

    const handle = page.locator('.be-block-handle')
    await waitForVisible(handle)
    await expect(await handle.getAttribute('draggable')).toBe('true')

    const dragFeedbackVisible = await page.evaluate((text) => {
      const paragraphs = Array.from(document.querySelectorAll('.ProseMirror p')) as HTMLElement[]
      const target = paragraphs.find((p) => p.textContent?.includes(text))
      const handleEl = document.querySelector('.be-block-handle') as HTMLElement | null
      if (!target || !handleEl) return false
      const dataTransfer = new DataTransfer()
      handleEl.dispatchEvent(
        new DragEvent('dragstart', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      )
      const rect = target.getBoundingClientRect()
      target.dispatchEvent(
        new DragEvent('dragover', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
          clientX: rect.left + 20,
          clientY: rect.top + 6,
        }),
      )
      const hasFeedback = target.classList.contains('be-block-drop-target')
      target.dispatchEvent(
        new DragEvent('drop', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
          clientX: rect.left + 20,
          clientY: rect.top + 6,
        }),
      )
      handleEl.dispatchEvent(
        new DragEvent('dragend', {
          bubbles: true,
          cancelable: true,
          dataTransfer,
        }),
      )
      return hasFeedback
    }, targetText)
    expect(dragFeedbackVisible).toBe(true)

    await expect
      .poll(async () => await getTopBlockIndexByText(page, sourceText), {
        timeout: 3000,
      })
      .toBeLessThan(sourceBefore)

    await page.close()
  })

  test('H3.9 图片节点：对齐切换与说明编辑保持稳定', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-image-align-caption')

    const figure = page.locator('.ProseMirror .be-image-figure').first()
    await waitForVisible(figure)
    const image = figure.locator('img').first()
    await waitForVisible(image)

    await image.click()
    const alignBar = figure.locator('div button[data-align]').first()
    await waitForVisible(alignBar)
    const textSelectionToolbarVisible = await page.evaluate(() => {
      const toolbar = document.querySelector(
        '.tippy-box[data-theme~="be-selection-toolbar"]',
      ) as HTMLElement | null
      if (!toolbar) return false
      return getComputedStyle(toolbar).visibility !== 'hidden'
    })
    expect(textSelectionToolbarVisible).toBe(false)
    const rightAligned = await page.evaluate(() => {
      const figure = document.querySelector('.ProseMirror .be-image-figure') as HTMLElement | null
      const btn = figure?.querySelector('button[data-align="right"]') as HTMLButtonElement | null
      if (!figure || !btn) return false
      btn.click()
      return figure.getAttribute('data-align') === 'right'
    })
    expect(rightAligned).toBe(true)

    const captionEnabled = await page.evaluate(() =>
      Boolean(document.querySelector('.ProseMirror .be-image-caption')),
    )
    if (captionEnabled) {
      const captionUpdated = await page.evaluate(() => {
        const caption = document.querySelector(
          '.ProseMirror .be-image-figure .be-image-caption',
        ) as HTMLElement | null
        if (!caption) return false
        caption.focus()
        caption.textContent = 'h3 image caption stable'
        caption.dispatchEvent(new Event('input', { bubbles: true }))
        return caption.textContent === 'h3 image caption stable'
      })
      expect(captionUpdated).toBe(true)

      await expect
        .poll(
          async () =>
            await page.evaluate(() => {
              const caption = document.querySelector(
                '.ProseMirror .be-image-figure .be-image-caption',
              ) as HTMLElement | null
              return caption?.textContent || ''
            }),
          { timeout: 3000 },
        )
        .toContain('h3 image caption stable')
    }
    await page.locator('.scene-header h2').first().click()

    await image.click()
    const leftAligned = await page.evaluate(() => {
      const figure = document.querySelector('.ProseMirror .be-image-figure') as HTMLElement | null
      const btn = figure?.querySelector('button[data-align="left"]') as HTMLButtonElement | null
      if (!figure || !btn) return false
      btn.click()
      return figure.getAttribute('data-align') === 'left'
    })
    expect(leftAligned).toBe(true)
    if (captionEnabled) {
      const finalCaption = await page.evaluate(() => {
        const caption = document.querySelector(
          '.ProseMirror .be-image-figure .be-image-caption',
        ) as HTMLElement | null
        return caption?.textContent || ''
      })
      expect(finalCaption).toContain('h3 image caption stable')
    }

    const previewButton = figure
      .locator('button[aria-label="预览图片"], button[data-tooltip="预览图片"]')
      .first()
    await waitForVisible(previewButton)
    await previewButton.click()
    const previewOverlay = page.locator('.be-image-viewer-overlay')
    await waitForVisible(previewOverlay)
    await expect(await previewOverlay.locator('img').first().isVisible()).toBe(true)
    await page.keyboard.press('Escape')
    await expect
      .poll(async () => await page.locator('.be-image-viewer-overlay').count(), {
        timeout: 3000,
      })
      .toBe(0)

    await page.close()
  })

  test('H3.10 代码块语言切换：单击菜单项即可生效', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-code-language-single-click')

    const codeBlock = page.locator('.code-block-wrapper').first()
    await waitForVisible(codeBlock)
    const trigger = codeBlock.locator('.code-block-lang-select').first()
    await trigger.click()
    const menu = codeBlock.locator('.lang-dropdown-menu.show').first()
    await waitForVisible(menu)

    const targetLanguage = await page.evaluate(() => {
      const menu = document.querySelector(
        '.code-block-wrapper .lang-dropdown-menu.show',
      ) as HTMLElement | null
      if (!menu) return ''
      const item = Array.from(menu.querySelectorAll<HTMLElement>('.lang-item')).find(
        (node) =>
          !node.classList.contains('active') &&
          ['typescript', 'javascript', 'python', 'json'].includes((node.textContent || '').trim()),
      )
      if (!item) return ''
      const value = (item.textContent || '').trim()
      item.click()
      return value
    })
    expect(targetLanguage.length).toBeGreaterThan(0)

    await expect
      .poll(
        async () =>
          (
            (await codeBlock.locator('.code-block-lang-select .lang-name').first().textContent()) ||
            ''
          ).trim(),
        { timeout: 5000 },
      )
      .toBe(targetLanguage)

    await page.close()
  })

  test('H3.11 表格 handle：可稳定点击并触发整表高亮', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-table-handle-highlight')

    const table = page.locator('.ProseMirror table').first()
    await waitForVisible(table)
    const box = await table.boundingBox()
    if (!box) throw new Error('table bounding box missing')
    await page.mouse.move(box.x + 8, box.y + 24)
    const handle = page.locator('.be-block-handle--table-block')
    await waitForVisible(handle)

    await handle.click()
    const menu = page.locator('.be-block-handle-menu')
    await waitForVisible(menu)
    expect((await menu.textContent()) || '').toMatch(/标题行|Header Row/i)
    await expect(await page.locator('.table-bubble-menu').isVisible()).toBe(false)
    const selected = await page.evaluate(() =>
      Boolean(
        document.querySelector('table.be-table-selected') ||
        document.querySelector('.ProseMirror td.selectedCell, .ProseMirror th.selectedCell'),
      ),
    )
    expect(selected).toBe(true)

    await page.close()
  })

  test('H3.12 图片块拖拽：重排后不新增空段落', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openDragShowcasePage(page, 'h3-image-drag-no-empty-paragraph')

    const sourceImage = page.locator('.ProseMirror img[alt="drag-image-source"]').first()
    await waitForVisible(sourceImage)
    const sourceBefore = await getTopBlockIndexBySelector(
      page,
      '.ProseMirror img[alt="drag-image-source"]',
    )
    const targetBefore = await getTopBlockIndexBySelector(page, '.ProseMirror #drag-target-anchor')
    expect(sourceBefore).toBeGreaterThanOrEqual(0)
    expect(targetBefore).toBeGreaterThanOrEqual(0)

    const emptyParagraphBefore = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll('.ProseMirror > p')).filter((p) => {
          const hasImage = Boolean(p.querySelector('img'))
          const text = (p.textContent || '').trim()
          return !hasImage && text.length === 0
        }).length,
    )

    await page.evaluate(() =>
      Promise.all(
        Array.from(document.images).map((image) => image.decode().catch(() => undefined)),
      ),
    )
    await revealBlockHandleForSelector(
      page,
      '.ProseMirror img[alt="drag-image-source"]',
      5000,
      true,
    )

    const dragResult = await dragCurrentBlockHandleToTargetParagraph(
      page,
      'drag-target-anchor',
      'after',
    )
    expect(dragResult.feedback).toBe(true)

    await expect
      .poll(
        async () => {
          const imageAfter = await getTopBlockIndexBySelector(
            page,
            '.ProseMirror img[alt="drag-image-source"]',
          )
          const targetAfter = await getTopBlockIndexBySelector(
            page,
            '.ProseMirror #drag-target-anchor',
          )
          return imageAfter > targetAfter
        },
        { timeout: 3000 },
      )
      .toBe(true)

    const emptyParagraphAfter = await page.evaluate(
      () =>
        Array.from(document.querySelectorAll('.ProseMirror > p')).filter((p) => {
          const hasImage = Boolean(p.querySelector('img'))
          const text = (p.textContent || '').trim()
          return !hasImage && text.length === 0
        }).length,
    )
    expect(emptyParagraphAfter).toBe(emptyParagraphBefore)

    await page.close()
  })

  test('H3.13 拖拽专项：引用与代码块拖拽均有落点反馈', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openDragShowcasePage(page, 'h3-drag-showcase-feedback')

    const quoteSource = page.locator('.ProseMirror #drag-source-quote').first()
    await quoteSource.scrollIntoViewIfNeeded()
    const quoteBox = await quoteSource.boundingBox()
    if (!quoteBox) throw new Error('Cannot resolve quote source box')
    await page.mouse.move(quoteBox.x + 14, quoteBox.y + quoteBox.height / 2)
    await waitForVisible(page.locator('.be-block-handle'))
    const quoteDrag = await dragCurrentBlockHandleToTargetParagraph(
      page,
      'drag-target-anchor',
      'after',
    )
    expect(quoteDrag.feedback).toBe(true)

    const codeSource = page
      .locator('.ProseMirror .code-block-wrapper', { hasText: 'drag_showcase_code' })
      .first()
    await codeSource.scrollIntoViewIfNeeded()
    const codeBox = await codeSource.boundingBox()
    if (!codeBox) throw new Error('Cannot resolve code source box')
    await page.mouse.move(codeBox.x + 14, codeBox.y + codeBox.height / 2)
    await waitForVisible(page.locator('.be-block-handle'))
    const codeDrag = await dragCurrentBlockHandleToTargetParagraph(
      page,
      'drag-target-anchor',
      'before',
    )
    expect(codeDrag.feedback).toBe(true)

    await page.close()
  })

  test('H3.17 多选块 + 任意 handle 拖拽：整组选中块一起移动', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openDragShowcasePage(page, 'h3-marquee-group-drag')

    await revealBlockHandleForSelector(page, '.ProseMirror #drag-source-heading')
    await page.evaluate(() => {
      const handle = document.querySelector('.be-block-handle') as HTMLElement | null
      if (!handle) return
      handle.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          shiftKey: true,
          button: 0,
        }),
      )
      handle.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          shiftKey: true,
          button: 0,
        }),
      )
    })

    await revealBlockHandleForSelector(page, '.ProseMirror #drag-source-paragraph')
    await page.evaluate(() => {
      const handle = document.querySelector('.be-block-handle') as HTMLElement | null
      if (!handle) return
      handle.dispatchEvent(
        new MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
          shiftKey: true,
          button: 0,
        }),
      )
      handle.dispatchEvent(
        new MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          shiftKey: true,
          button: 0,
        }),
      )
    })
    await page.waitForTimeout(120)

    const heading = page.locator('.ProseMirror #drag-source-heading').first()
    await heading.scrollIntoViewIfNeeded()
    const headingBox = await heading.boundingBox()
    if (!headingBox) throw new Error('Cannot resolve heading source box')
    await page.mouse.move(headingBox.x + 12, headingBox.y + headingBox.height / 2)
    await waitForVisible(page.locator('.be-block-handle'))

    const dragResult = await dragCurrentBlockHandleToTargetParagraph(
      page,
      'drag-target-anchor',
      'after',
    )
    expect(dragResult.feedback).toBe(true)

    await expect
      .poll(
        async () => {
          const headingAfter = await getTopBlockIndexBySelector(
            page,
            '.ProseMirror #drag-source-heading',
          )
          const paragraphAfter = await getTopBlockIndexBySelector(
            page,
            '.ProseMirror #drag-source-paragraph',
          )
          const targetAfter = await getTopBlockIndexBySelector(
            page,
            '.ProseMirror #drag-target-anchor',
          )
          return (
            headingAfter > targetAfter &&
            paragraphAfter > targetAfter &&
            headingAfter < paragraphAfter
          )
        },
        { timeout: 4000 },
      )
      .toBe(true)

    await page.close()
  })

  test('H3.14 表格专项：表格与普通块 handle 边界可区分', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openTableShowcasePage(page, 'h3-table-showcase-boundary')

    const mainTable = page.locator('.ProseMirror table').first()
    await waitForVisible(mainTable)
    const tableBox = await mainTable.boundingBox()
    if (!tableBox) throw new Error('table box missing')

    // 飞书式：表格内部 hover 不再显示逐单元格 block handle
    await page.mouse.move(tableBox.x + 120, tableBox.y + 60)
    await page.waitForTimeout(160)
    const cellHandleVisible = await page.evaluate(() =>
      Array.from(document.querySelectorAll('.be-block-handle')).some((element) => {
        if (element.classList.contains('be-block-handle--table-block')) return false
        return getComputedStyle(element).display !== 'none'
      }),
    )
    expect(cellHandleVisible).toBe(false)

    // 表格块 handle 仍应在表格左上角出现
    await page.mouse.move(tableBox.x + 8, tableBox.y + 24)
    const tableHandle = page.locator('.be-block-handle--table-block')
    await waitForVisible(tableHandle)
    expect(await tableHandle.isVisible()).toBe(true)

    // 普通段落 hover 仍显示普通 block handle
    const paragraph = page
      .locator('.ProseMirror p', {
        hasText: '中间段落：用于验证离开表格区域后块级 handle 的回归展示。',
      })
      .first()
    await paragraph.scrollIntoViewIfNeeded()
    const paragraphBox = await paragraph.boundingBox()
    if (!paragraphBox) throw new Error('Cannot resolve mid paragraph box')
    await page.mouse.move(paragraphBox.x + 14, paragraphBox.y + paragraphBox.height / 2)
    await expect
      .poll(
        async () =>
          await page.locator('.be-block-handle:not(.be-block-handle--table-block)').isVisible(),
        {
          timeout: 3000,
        },
      )
      .toBe(true)

    await page.close()
  })

  test('H3.15 图片操作边界：图片操作区与块 handle 可区分', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-image-boundary')

    const figure = page.locator('.ProseMirror .be-image-figure').first()
    const image = figure.locator('img[data-be-image-preview="true"]').first()
    await waitForVisible(image)

    const imageBox = await image.boundingBox()
    if (!imageBox) throw new Error('Cannot resolve image box')
    await page.mouse.move(imageBox.x + imageBox.width / 2, imageBox.y + imageBox.height / 2)
    await expect.poll(async () => await isBlockHandleVisible(page), { timeout: 3000 }).toBe(false)

    await revealBlockHandleForSelector(page, '.ProseMirror .be-image-figure')

    await image.click()
    await waitForVisible(figure.locator('.be-image-align-bar').first())
    await page.mouse.move(imageBox.x + imageBox.width / 2, imageBox.y + imageBox.height / 2)
    await expect.poll(async () => await isBlockHandleVisible(page), { timeout: 3000 }).toBe(false)

    await page.close()
  })

  test('H3.16 代码块语言连续切换：连续 3 次不残留加载态', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h3-code-language-sequence')

    const codeBlock = page.locator('.code-block-wrapper').first()
    await waitForVisible(codeBlock)
    const trigger = codeBlock.locator('.code-block-lang-select').first()

    const sequence = ['typescript', 'python', 'json']
    for (const language of sequence) {
      await trigger.click()
      const menu = codeBlock.locator('.lang-dropdown-menu.show').first()
      await waitForVisible(menu)
      const clicked = await page.evaluate((lang) => {
        const menu = document.querySelector(
          '.code-block-wrapper .lang-dropdown-menu.show',
        ) as HTMLElement | null
        if (!menu) return false
        const item = Array.from(menu.querySelectorAll<HTMLElement>('.lang-item')).find(
          (node) => (node.textContent || '').trim().toLowerCase() === lang,
        )
        if (!item) return false
        item.click()
        return true
      }, language)
      expect(clicked).toBe(true)
      await expect
        .poll(
          async () =>
            (
              (await codeBlock
                .locator('.code-block-lang-select .lang-name')
                .first()
                .textContent()) || ''
            )
              .trim()
              .toLowerCase(),
          { timeout: 5000 },
        )
        .toBe(language)
    }

    await expect
      .poll(
        async () =>
          (await codeBlock.locator('.code-block-lang-select').first().getAttribute('class')) || '',
        { timeout: 5000 },
      )
      .not.toMatch(/\bis-loading\b/)
    await expect(await codeBlock.locator('.lang-dropdown-menu.show').count()).toBe(0)

    await page.close()
  })

  test('H4.1 大数据文档：加载、编辑与外部文档往返', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openLargeDocPage(page, 'h4-large-load')

    const initial = await page.evaluate(() => {
      const editor = (window as any).__largeDocEditor
      return {
        changes: Number((window as any).__largeDocChangeCount || 0),
        blocks: editor.getDocument().blocks.length,
        topNodes: document.querySelectorAll('.ProseMirror > *').length,
      }
    })
    expect(initial.blocks).toBeGreaterThan(200)
    expect(initial.topNodes).toBeGreaterThan(100)
    expect(initial.changes).toBe(0)

    const marker = `冒烟编辑-${Date.now()}`
    await page.locator('.ProseMirror > p').first().click()
    await page.keyboard.press('End')
    await page.keyboard.type(marker)

    await expect
      .poll(
        async () =>
          await page.evaluate(() => {
            const editor = (window as any).__largeDocEditor
            return editor
              .getDocument()
              .blocks.some((block: any) => String(block.text || '').includes('冒烟编辑-'))
          }),
        { timeout: 5000 },
      )
      .toBe(true)

    const after = await page.evaluate(() => ({
      changes: Number((window as any).__largeDocChangeCount || 0),
      blocks: (window as any).__largeDocEditor.getDocument().blocks.length,
    }))
    expect(after.changes).toBeGreaterThan(0)
    expect(after.blocks).toBe(initial.blocks)
    await page.close()
  })

  test('H4.2 长文档滚动：handle 不悬空，滚动后按指针重锚', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openLargeDocPage(page, 'h4-large-scroll')

    const anchor = await page.evaluate(() => {
      const scroll = document.querySelector('.editor-scroll-area') as HTMLElement
      scroll.scrollTop = 2500
      return new Promise<{ x: number; y: number }>((resolve) => {
        requestAnimationFrame(() => {
          const target = Array.from(document.querySelectorAll('.ProseMirror p')).find((el) => {
            if (el.closest('table')) return false
            const rect = el.getBoundingClientRect()
            return rect.top > 240 && rect.bottom < window.innerHeight - 200
          }) as HTMLElement | undefined
          if (!target) throw new Error('no visible paragraph for scroll test')
          const draggingAfterStart = document
            .querySelector('.ProseMirror')
            ?.getAttribute('data-be-block-dragging')
          const rect = target.getBoundingClientRect()
          resolve({ x: rect.left + 12, y: rect.top + rect.height / 2 })
        })
      })
    })

    await page.mouse.move(anchor.x, anchor.y)
    const handle = page.locator('.be-block-handle').first()
    await waitForVisible(handle)
    const before = await page.evaluate(
      ({ x, y }) => {
        const handleRect = document.querySelector('.be-block-handle')!.getBoundingClientRect()
        const under = document.elementFromPoint(x, y)?.closest('p,h1,h2,h3,blockquote,pre,ul,ol,li')
        return {
          handleTop: handleRect.top,
          blockTop: under?.getBoundingClientRect().top ?? NaN,
          display: getComputedStyle(document.querySelector('.be-block-handle')!).display,
        }
      },
      { x: anchor.x, y: anchor.y },
    )
    expect(before.display).not.toBe('none')
    expect(Math.abs(before.handleTop - before.blockTop)).toBeLessThanOrEqual(6)

    await page.evaluate(() => {
      const scroll = document.querySelector('.editor-scroll-area') as HTMLElement
      scroll.scrollTop += 140
    })
    await page.waitForTimeout(260)

    // 滚动后指针可能正好落在表格上；重新找一段可见正文，验证 handle 重新贴住目标块
    const reposition = await page.evaluate(() => {
      const candidate = Array.from(document.querySelectorAll('.ProseMirror p')).find((element) => {
        if (element.closest('table')) return false
        const rect = element.getBoundingClientRect()
        return rect.top > 260 && rect.bottom < window.innerHeight - 160
      }) as HTMLElement | undefined
      if (!candidate) return null
      const rect = candidate.getBoundingClientRect()
      return { x: rect.left + 12, y: rect.top + rect.height / 2 }
    })
    if (!reposition) throw new Error('no visible paragraph after scroll')
    await page.mouse.move(reposition.x, reposition.y)
    await page.waitForTimeout(180)
    Object.assign(anchor, reposition)

    const after = await page.evaluate(
      ({ x, y }) => {
        const handleEl = document.querySelector('.be-block-handle') as HTMLElement
        const under = document.elementFromPoint(x, y)?.closest('p,h1,h2,h3,blockquote,pre,ul,ol,li')
        return {
          display: getComputedStyle(handleEl).display,
          handleTop: handleEl.getBoundingClientRect().top,
          blockTop: under?.getBoundingClientRect().top ?? NaN,
          scrollTop: (document.querySelector('.editor-scroll-area') as HTMLElement).scrollTop,
        }
      },
      { x: anchor.x, y: anchor.y },
    )
    expect(after.scrollTop).toBeGreaterThan(2500)
    expect(after.display).not.toBe('none')
    expect(Math.abs(after.handleTop - after.blockTop)).toBeLessThanOrEqual(6)
    await page.close()
  })

  test('H4.4 大数据文档只读：工具栏/块手柄隐藏且不可编辑', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openLargeDocPage(page, 'h4-large-readonly')

    await page.getByRole('button', { name: '只读预览' }).click()
    await expect
      .poll(
        async () =>
          await page.evaluate(
            () => document.querySelector('.ProseMirror')?.getAttribute('contenteditable') ?? '',
          ),
        { timeout: 3000 },
      )
      .toBe('false')
    await expect(await page.locator('[data-be-region="toolbar"]').isVisible()).toBe(false)
    await expect(await page.locator('.be-block-handle').first().isVisible()).toBe(false)

    const before = await page.evaluate(
      () => (window as any).__largeDocEditor.getDocument().blocks.length,
    )
    await page.locator('.ProseMirror').click({ force: true })
    await page.keyboard.type('只读输入不应生效')
    await page.waitForTimeout(200)
    const after = await page.evaluate(() => ({
      blocks: (window as any).__largeDocEditor.getDocument().blocks.length,
      text: document.querySelector('.ProseMirror')?.textContent || '',
    }))
    expect(after.blocks).toBe(before)
    expect(after.text).not.toContain('只读输入不应生效')
    await page.close()
  })

  test('H4.6 Markdown 导出：表格输出 GFM，再导入仍是表格', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openLargeDocPage(page, 'h4-markdown-export')

    const result = await page.evaluate(async () => {
      const core = (window as any).__largeDocEditor.core
      const markdown = await core.exporter.toMarkdownText()
      const before = document.querySelectorAll('.ProseMirror table').length
      core.markdownImporter.importText(markdown)
      await new Promise((resolve) => setTimeout(resolve, 300))
      return {
        markdown,
        before,
        after: document.querySelectorAll('.ProseMirror table').length,
      }
    })

    expect(result.before).toBeGreaterThanOrEqual(3)
    expect(result.after).toBeGreaterThanOrEqual(3)
    expect(result.markdown).not.toContain('<table')
    expect(result.markdown).toContain('| 字段 | 类型 | 必填 | 说明 | 示例 |')
    expect(result.markdown).toMatch(/\n\| --- \| --- \| --- \| --- \| --- \|\n/)
    await page.close()
  })

  test('H4.7 PDF 导出：非空、多页且包含正文', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openLargeDocPage(page, 'h4-pdf-export')

    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 120_000 }),
      page.evaluate(() => (window as any).__largeDocEditor.core.exporter.exportToPdf('smoke.pdf')),
    ])
    const downloadPath = await download.path()
    if (!downloadPath) throw new Error('PDF download path missing')
    const size = statSync(downloadPath).size
    const raw = readFileSync(downloadPath).toString('latin1')
    const pageObjects = (raw.match(/\/Type\s*\/Page\b/g) || []).length

    expect(size).toBeGreaterThan(100_000)
    expect(pageObjects).toBeGreaterThan(3)
    await page.close()
  })

  test('H4.8 复制：text/html 保留表格结构，text/plain 可读', async () => {
    if (!browser) throw new Error('browser not initialized')
    const context = await browser.newContext()
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: appUrl })
    const page = await context.newPage()
    await openLargeDocPage(page, 'h4-copy')

    await page.evaluate(() => {
      ;(window as any).__copyEvents = []
      document.addEventListener('copy', (event) => {
        const data = event.clipboardData
        ;(window as any).__copyEvents.push({
          types: data ? [...data.types] : [],
          text: data ? data.getData('text/plain') : '',
          html: data ? data.getData('text/html') : '',
        })
      })
      const editor = (window as any).__largeDocEditor.core.editor
      editor.commands.focus()
      editor.commands.selectAll()
    })
    await page.keyboard.press('ControlOrMeta+c')
    await page.waitForTimeout(250)

    const copied = await page.evaluate(() => (window as any).__copyEvents[0])
    expect(copied.types).toEqual(expect.arrayContaining(['text/html', 'text/plain']))
    expect(copied.html).toContain('<table')
    expect(copied.html).toContain('data-block-id')
    expect(copied.text).toContain('大数据可用性冒烟文档')
    expect(copied.text).toContain('| 字段 | 类型 | 必填 | 说明 | 示例 |')
    expect(copied.text).toContain('- 场景 4 参数 A：需要校验用户、租户与数据权限。')
    expect(copied.text.length).toBeGreaterThan(1000)

    const clipboardText = await page.evaluate(() => navigator.clipboard.readText())
    expect(clipboardText).toContain('大数据可用性冒烟文档')
    await context.close()
  })

  test('H4.9 Markdown 全格式导出：标题/列表/任务/缩进/Callout/表格/分割线', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openLargeDocPage(page, 'h4-markdown-full-format')

    const sample = readFileSync(
      path.resolve(APP_CWD, '../../docs/usage/format-compatibility-sample.md'),
      'utf8',
    )

    const markdown = await page.evaluate(async (source) => {
      const core = (window as any).__largeDocEditor.core
      core.markdownImporter.importText(source)
      await new Promise((resolve) => setTimeout(resolve, 400))
      return core.exporter.toMarkdownText()
    }, sample)

    expect(markdown).toContain('基础文本样式')
    expect(markdown).toContain('未完成任务')
    expect(markdown).toContain('indent:1')
    expect(markdown).toContain('!INFO')
    expect(markdown).toContain('| 模块 | 样式能力 | 预期结果 | 验收状态 |')
    expect(markdown).toContain('---')
    expect(markdown).not.toContain('<table')
    await page.close()
  })

  test('H4.10 图片资源刷新：展示地址更新，文档仍保留原始 fileId', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openScenePage(
      page,
      'h4-image-refresh',
      '/scenes/external-document?lang=zh-CN&theme=light',
      '外部块文档接入（CMS 示例）',
      '接口知识库示例',
    )

    const result = await page.evaluate(async () => {
      const editor = (window as any).__externalDocEditor
      const image = document.querySelector('.ProseMirror img') as HTMLImageElement | null
      if (!editor || !image) return null
      const before = image.getAttribute('src') || ''
      const next =
        'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="80">' +
            '<rect width="320" height="80" fill="#22c55e"/></svg>',
        )
      ;(window as any).__externalDocAssets.file_demo_cover = next
      editor.refreshImageSources()
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)))
      const imageBlock = editor.getDocument().blocks.find((block: any) => block.type === 'image')
      return {
        before,
        after: image.getAttribute('src') || '',
        rawSrc: imageBlock?.src,
        changed: before !== (image.getAttribute('src') || ''),
      }
    })

    expect(result).not.toBeNull()
    expect(result!.changed).toBe(true)
    expect(result!.after).toContain('22c55e')
    expect(result!.rawSrc).toBe('file_demo_cover')
    await page.close()
  })

  test('H4.11 表格多选：Shift+点击形成矩形 CellSelection', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openTableShowcasePage(page, 'h4-table-range-selection')

    const table = page.locator('.ProseMirror table').first()
    await waitForVisible(table)
    const start = table.locator('tr').nth(1).locator('td,th').nth(1)
    const end = table.locator('tr').nth(2).locator('td,th').nth(2)
    const startBox = await start.boundingBox()
    const endBox = await end.boundingBox()
    if (!startBox || !endBox) throw new Error('table cell boxes missing')

    await page.mouse.click(startBox.x + startBox.width / 2, startBox.y + startBox.height / 2)
    await page.keyboard.down('Shift')
    await page.mouse.click(endBox.x + endBox.width / 2, endBox.y + endBox.height / 2)
    await page.keyboard.up('Shift')
    await page.waitForTimeout(160)

    const selection = await page.evaluate(() => {
      const core = (window as any).__sceneEditor
      return {
        type: core?.editor?.state?.selection?.constructor?.name || '',
        cells: document.querySelectorAll(
          '.ProseMirror td.selectedCell, .ProseMirror th.selectedCell',
        ).length,
      }
    })
    expect(selection.type).toContain('CellSelection')
    expect(selection.cells).toBeGreaterThanOrEqual(2)
    await page.close()
  })

  test('H4.12 表级菜单：五组入口与表格缩进', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openTableShowcasePage(page, 'h4-table-menu-groups')

    const table = page.locator('.ProseMirror table').first()
    await waitForVisible(table)
    const box = await table.boundingBox()
    if (!box) throw new Error('table box missing')
    await page.mouse.move(box.x + 8, box.y + 24)
    const tableHandle = page.locator('.be-block-handle--table-block')
    await waitForVisible(tableHandle)
    await tableHandle.click()

    const menu = page.locator('.be-block-handle-menu')
    await waitForVisible(menu)
    const text = (await menu.textContent()) || ''
    for (const label of [
      '同步块',
      '缩进',
      '剪切',
      '复制块',
      '删除块',
      '分享',
      '保存为模板',
      '复制块链接',
      '标题行',
      '标题列',
      '均分列宽',
      '在下方添加',
    ]) {
      expect(text).toContain(label)
    }

    const indentButton = menu.locator('button', { hasText: '缩进' }).first()
    await indentButton.click()
    await expect
      .poll(async () => await table.getAttribute('data-indent'), { timeout: 3000 })
      .toBe('1')
    await page.close()
  })

  test('H4.13 表级菜单：剪切删除整表', async () => {
    if (!browser) throw new Error('browser not initialized')
    const context = await browser.newContext()
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: appUrl })
    const page = await context.newPage()
    await openTableShowcasePage(page, 'h4-table-cut')

    const before = await page.locator('.ProseMirror table').count()
    expect(before).toBeGreaterThan(0)
    const { menu } = await openTableBlockMenu(page)
    await menu.locator('button', { hasText: '剪切' }).first().click()

    await expect
      .poll(async () => await page.locator('.ProseMirror table').count(), { timeout: 3000 })
      .toBe(before - 1)
    await context.close()
  })

  test('H4.14 表级菜单：保存模板触发宿主 action', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openTableShowcasePage(page, 'h4-table-save-template')

    await page.evaluate(() => {
      ;(window as any).__blockActions = []
      ;(window as any).__sceneEditor.events.on('blockAction', (event: any) => {
        ;(window as any).__blockActions.push({
          action: event.action,
          blockId: event.blockId,
          nodeType: event.node?.type,
        })
      })
    })

    const { menu } = await openTableBlockMenu(page)
    await menu.locator('button', { hasText: '保存为模板' }).first().click()
    await expect
      .poll(async () => await page.evaluate(() => (window as any).__blockActions), {
        timeout: 3000,
      })
      .toHaveLength(1)

    const actions = await page.evaluate(() => (window as any).__blockActions)
    expect(actions[0].action).toBe('saveAsTemplate')
    expect(actions[0].nodeType).toBe('table')
    await page.close()
  })

  test('H4.15 表级菜单：同步块触发宿主 action', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openTableShowcasePage(page, 'h4-table-sync')

    await page.evaluate(() => {
      ;(window as any).__blockActions = []
      ;(window as any).__sceneEditor.events.on('blockAction', (event: any) => {
        ;(window as any).__blockActions.push(event.action)
      })
    })

    const { menu } = await openTableBlockMenu(page)
    await menu.locator('button', { hasText: '同步块' }).first().click()
    await expect
      .poll(async () => await page.evaluate(() => (window as any).__blockActions), {
        timeout: 3000,
      })
      .toEqual(['sync'])
    await page.close()
  })

  test('H4.16 模态弹窗：block handle 隐藏且弹窗层级高于编辑器 chrome', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openLargeDocPage(page, 'h4-modal-handle')

    await selectTextInParagraph(page, '这份文档用于验证长文档滚动')
    await waitForVisible(page.locator('.be-selection-tooltip'))
    await triggerSelectionToolbarCommand(page, 'setLink')
    const overlay = page.locator('.be-dialog-overlay').first()
    await waitForVisible(overlay)

    const overlayZIndex = await overlay.evaluate((element) =>
      Number(getComputedStyle(element).zIndex),
    )
    expect(overlayZIndex).toBeGreaterThan(240050)

    // 弹窗打开时把鼠标移回正文区域，handle 也不得浮在弹窗上
    const editorBox = await page.locator('.ProseMirror').boundingBox()
    if (editorBox) {
      await page.mouse.move(editorBox.x + 120, editorBox.y + 80)
    }
    await page.waitForTimeout(200)
    const visibleHandles = await page
      .locator('.be-block-handle')
      .evaluateAll(
        (elements) =>
          elements.filter((element) => getComputedStyle(element).display !== 'none').length,
      )
    expect(visibleHandles).toBe(0)
    await page.close()
  })

  test('H4.17 多选块：选中描边不被容器裁掉', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openLargeDocPage(page, 'h4-multiselect-outline')

    await page.evaluate(() => {
      const core = (window as any).__largeDocEditor.core
      const positions: number[] = []
      core.editor.state.doc.forEach((_node: any, offset: number) => {
        if (positions.length < 3) positions.push(offset)
      })
      positions.forEach((position) => core.editor.commands.toggleBlockSelection(position))
    })
    await page.waitForTimeout(200)

    const result = await page.evaluate(() => {
      const container = document.querySelector(
        '.be-block-multiselect-overlays',
      ) as HTMLElement | null
      const overlays = Array.from(
        document.querySelectorAll<HTMLElement>('.be-block-multiselect-selected-overlay'),
      )
      if (!container || !overlays.length) return null
      const containerRect = container.getBoundingClientRect()
      return {
        count: overlays.length,
        overflow: getComputedStyle(container).overflow,
        clipped: overlays.filter((overlay) => {
          const rect = overlay.getBoundingClientRect()
          return rect.right > containerRect.right + 0.5 || rect.bottom > containerRect.bottom + 0.5
        }).length,
        outlines: overlays.map((overlay) => getComputedStyle(overlay).outlineWidth),
      }
    })
    expect(result).not.toBeNull()
    expect(result!.count).toBeGreaterThanOrEqual(3)
    expect(result!.overflow).toBe('visible')
    expect(result!.clipped).toBe(0)
    expect(result!.outlines.every((width) => width === '1px')).toBe(true)
    await page.close()
  })

  test('H4.18 表格插入：飞书风格尺寸选择器', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openRegressionPage(page, 'h4-table-insert-picker')

    let tableButton = page.locator('.toolbar button[aria-label="插入表格"]:visible').first()
    if ((await tableButton.count()) === 0) {
      await page.locator('.toolbar .more-btn').first().click()
      tableButton = page.locator('.toolbar-more-menu button[aria-label="插入表格"]').first()
    }
    await waitForVisible(tableButton)
    await tableButton.click()

    const picker = page.locator('.be-table-insert-picker')
    await waitForVisible(picker)
    const target = picker.locator('.be-table-insert-picker__cell[data-row="4"][data-col="3"]')
    await target.hover()
    expect(await picker.locator('.be-table-insert-picker__count').textContent()).toBe('3 × 4')
    await target.click()

    await expect
      .poll(async () => await page.locator('.ProseMirror table').count(), { timeout: 3000 })
      .toBeGreaterThanOrEqual(2)
    const insertedShape = await page.locator('.ProseMirror table').evaluateAll((tables) =>
      tables.some((table) => {
        const rows = table.querySelectorAll('tr')
        return rows.length === 4 && rows[0]?.querySelectorAll('th').length === 3
      }),
    )
    expect(insertedShape).toBe(true)
    await page.close()
  })

  test('H4.19 表格边缘插入行：点击加号后光标不跳到首格', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openTableShowcasePage(page, 'h4-table-edge-insert')

    const table = page.locator('.ProseMirror table').first()
    await waitForVisible(table)
    await table.scrollIntoViewIfNeeded()
    const tableBox = await table.boundingBox()
    const rowBox = await table.locator('tr').nth(2).boundingBox()
    const cellBox = await table.locator('tr').nth(2).locator('td,th').nth(2).boundingBox()
    if (!tableBox || !rowBox || !cellBox) throw new Error('table geometry missing')

    await page.mouse.click(cellBox.x + 12, cellBox.y + 12)
    const before = await page.evaluate(() => {
      const editor = (window as any).__sceneEditor.editor
      const selection = editor.state.selection
      const $from = selection.$from
      for (let depth = $from.depth; depth >= 0; depth -= 1) {
        const node = $from.node(depth)
        if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
          return { text: node.textContent, pos: selection.from }
        }
      }
      return null
    })
    expect(before).not.toBeNull()

    await page.mouse.move(tableBox.x + 80, rowBox.y + 10)
    await page.waitForTimeout(60)
    await page.mouse.move(tableBox.x - 2, rowBox.y + rowBox.height - 2)
    const insertButton = page.locator('.be-table-interaction__insert-plus')
    await waitForVisible(insertButton)
    const rowCountBefore = await table.locator('tr').count()
    await insertButton.click()

    await expect
      .poll(async () => await table.locator('tr').count(), { timeout: 3000 })
      .toBe(rowCountBefore + 1)
    const after = await page.evaluate(() => {
      const editor = (window as any).__sceneEditor.editor
      const selection = editor.state.selection
      const $from = selection.$from
      for (let depth = $from.depth; depth >= 0; depth -= 1) {
        const node = $from.node(depth)
        if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
          return { text: node.textContent }
        }
      }
      return null
    })
    expect(after).not.toBeNull()
    expect(after!.text).toBe(before!.text)
    await page.close()
  })

  test('H4.20 表格边缘插入列：点击加号后光标不跳到首格', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openTableShowcasePage(page, 'h4-table-edge-insert-column')

    const table = page.locator('.ProseMirror table').first()
    await waitForVisible(table)
    await table.scrollIntoViewIfNeeded()
    const tableBox = await table.boundingBox()
    const targetCell = table.locator('tr').nth(2).locator('td,th').nth(1)
    const cellBox = await targetCell.boundingBox()
    if (!tableBox || !cellBox) throw new Error('table geometry missing')

    await page.mouse.click(cellBox.x + 12, cellBox.y + 12)
    const before = await page.evaluate(() => {
      const editor = (window as any).__sceneEditor.editor
      const $from = editor.state.selection.$from
      for (let depth = $from.depth; depth >= 0; depth -= 1) {
        const node = $from.node(depth)
        if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
          return node.textContent
        }
      }
      return null
    })
    expect(before).not.toBeNull()

    await page.mouse.move(tableBox.x + 80, tableBox.y + 30)
    await page.waitForTimeout(60)
    await page.mouse.move(cellBox.x + cellBox.width - 1, tableBox.y - 2)
    const insertButton = page.locator('.be-table-interaction__insert-plus')
    await waitForVisible(insertButton)
    const columnCountBefore = await table.locator('tr').first().locator('th,td').count()
    await insertButton.click()

    await expect
      .poll(async () => await table.locator('tr').first().locator('th,td').count(), {
        timeout: 3000,
      })
      .toBe(columnCountBefore + 1)
    const after = await page.evaluate(() => {
      const editor = (window as any).__sceneEditor.editor
      const $from = editor.state.selection.$from
      for (let depth = $from.depth; depth >= 0; depth -= 1) {
        const node = $from.node(depth)
        if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') {
          return node.textContent
        }
      }
      return null
    })
    expect(after).toBe(before)
    await page.close()
  })

  test('H4.21 表格边缘选择行/列：CellSelection 与飞书一致', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openTableShowcasePage(page, 'h4-table-edge-selection')

    const table = page.locator('.ProseMirror table').first()
    await waitForVisible(table)
    await table.scrollIntoViewIfNeeded()
    const tableBox = await table.boundingBox()
    const rowBox = await table.locator('tr').nth(2).boundingBox()
    const columnCellBox = await table.locator('tr').nth(1).locator('td,th').nth(2).boundingBox()
    if (!tableBox || !rowBox || !columnCellBox) throw new Error('table geometry missing')

    await page.mouse.click(tableBox.x - 4, rowBox.y + rowBox.height / 2)
    await page.waitForTimeout(160)
    const rowSelection = await page.evaluate(() => {
      const selection = (window as any).__sceneEditor.editor.state.selection
      return {
        type: selection.constructor.name,
        cells: document.querySelectorAll(
          '.ProseMirror td.selectedCell, .ProseMirror th.selectedCell',
        ).length,
      }
    })
    expect(rowSelection.type).toContain('CellSelection')
    expect(rowSelection.cells).toBeGreaterThanOrEqual(3)

    await page.mouse.click(columnCellBox.x + columnCellBox.width / 2, tableBox.y - 4)
    await page.waitForTimeout(160)
    const columnSelection = await page.evaluate(() => {
      const selection = (window as any).__sceneEditor.editor.state.selection
      return {
        type: selection.constructor.name,
        cells: document.querySelectorAll(
          '.ProseMirror td.selectedCell, .ProseMirror th.selectedCell',
        ).length,
      }
    })
    expect(columnSelection.type).toContain('CellSelection')
    expect(columnSelection.cells).toBeGreaterThanOrEqual(2)
    await page.close()
  })

  test('H3.18 快捷键总览页：清单展示并可触发基础命令', async () => {
    if (!browser) throw new Error('browser not initialized')
    const page = await browser.newPage()
    await openShortcutScenePage(page, 'h3-shortcut-scene')

    const rows = page.locator('.shortcut-list .shortcut-row')
    await waitForVisible(rows.first())
    await expect(await rows.count()).toBeGreaterThan(6)
    await expect(
      await page.locator('.shortcut-row .shortcut-id', { hasText: 'core.bold' }).count(),
    ).toBeGreaterThan(0)

    const editor = page.locator('.ProseMirror')
    await waitForVisible(editor)
    await selectTextInParagraph(page, '选中这段文本后尝试')
    await page.keyboard.press('ControlOrMeta+b')
    await expect(await page.locator('.ProseMirror strong').count()).toBeGreaterThan(0)

    await page.close()
  })
})
