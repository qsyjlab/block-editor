// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { VersionHistoryController } from '../controller'
import { VersionHistoryView } from '../view'
import type { VersionHistoryEntry, VersionHistoryViewOptions } from '../types'

const entries: VersionHistoryEntry[] = [
  {
    id: 'v3',
    versionNo: 3,
    label: 'Approved',
    source: 'MANUAL',
    authorName: 'Alice',
    createdAt: '2026-12-14T18:00:00+08:00',
    charCount: 120,
  },
  {
    id: 'v2',
    versionNo: 2,
    source: 'AUTO',
    authorName: 'Bob',
    createdAt: '2026-12-14T17:00:00+08:00',
    charCount: 110,
  },
  {
    id: 'v1',
    versionNo: 1,
    source: 'IMPORT',
    authorName: 'Carol',
    createdAt: '2026-12-14T16:00:00+08:00',
    charCount: 100,
  },
]

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function makeController() {
  const source = {
    list: vi.fn(async ({ page, pageSize }: { page: number; pageSize: number }) => ({
      items: entries.slice((page - 1) * pageSize, page * pageSize),
      total: entries.length,
    })),
    load: vi.fn(async (entry: VersionHistoryEntry) => `content-${entry.id}`),
    current: vi.fn(async () => 'current'),
    create: vi.fn(async () => undefined),
    restore: vi.fn(async () => undefined),
  }
  const controller = new VersionHistoryController({
    source,
    diff: () => [
      { kind: 'added' as const, label: 'added row' },
      { kind: 'modified' as const, label: 'modified row', before: 'old row' },
    ],
  })
  return { source, controller }
}

function mountView(
  controller: VersionHistoryController<string>,
  options: Partial<VersionHistoryViewOptions<string>> = {},
) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const view = new VersionHistoryView<string>({
    container,
    controller,
    i18n: 'en-US',
    ...options,
  })
  return { container, view }
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('VersionHistoryView · basic rendering', () => {
  it('renders list items, selected state and the preview host', async () => {
    const { controller } = makeController()
    await controller.load()
    const renderPreview = vi.fn((host: HTMLElement, content: string) => {
      host.textContent = content
    })
    const { container } = mountView(controller, { renderPreview })

    const items = container.querySelectorAll<HTMLButtonElement>('.be-vh__item')
    expect(items).toHaveLength(3)
    expect(items[0].dataset.entryId).toBe('v3')
    expect(items[0].classList.contains('is-active')).toBe(true)
    expect(items[0].getAttribute('aria-current')).toBe('true')
    expect(container.querySelector('.be-vh__list-head')?.textContent).toContain('3')
    expect(container.querySelector('.be-vh__content')?.textContent).toBe('content-v3')
    expect(renderPreview).toHaveBeenCalledWith(expect.any(HTMLElement), 'content-v3')
  })

  it('renders source, label, author, time and char count', async () => {
    const { controller } = makeController()
    await controller.load()
    const { container } = mountView(controller)

    const first = container.querySelector('.be-vh__item')
    expect(first?.querySelector('.be-vh__source')?.textContent).toBe('Manual')
    expect(first?.querySelector('.be-vh__item-label')?.textContent).toBe('Approved')
    expect(first?.textContent).toContain('Alice')
    expect(first?.textContent).toContain('2026-12-14 18:00')
    expect(first?.textContent).toContain('120 chars')
  })

  it('shows the empty state and hint', async () => {
    const { controller, source } = makeController()
    source.list.mockResolvedValue({ items: [], total: 0 })
    await controller.load()
    const { container } = mountView(controller)

    expect(container.querySelector('.be-vh__state')?.textContent).toContain('No versions yet')
    expect(container.querySelector('.be-vh__state-hint')?.textContent).toContain(
      'A version is created',
    )
    expect(container.querySelector('.be-vh__content')).toBeNull()
  })

  it('shows list failures and retries', async () => {
    const { controller, source } = makeController()
    source.list.mockRejectedValueOnce(new Error('list failed'))
    await controller.load()
    const { container } = mountView(controller)

    expect(container.querySelector('.be-vh__state')?.textContent).toContain(
      'Failed to load version history',
    )
    source.list.mockImplementation(async ({ page, pageSize }) => ({
      items: entries.slice((page - 1) * pageSize, page * pageSize),
      total: entries.length,
    }))
    container.querySelector<HTMLButtonElement>('[data-be-vh-action="retry-list"]')?.click()
    await flush()

    expect(container.querySelectorAll('.be-vh__item')).toHaveLength(3)
    expect(container.querySelector('.be-vh__content')?.textContent).toBe('content-v3')
  })

  it('supports hiding header and footer', async () => {
    const { controller } = makeController()
    await controller.load()
    const { container } = mountView(controller, { showHeader: false, showFooter: false })

    expect(container.querySelector('.be-vh__header')).toBeNull()
    expect(container.querySelector('.be-vh__footer')).toBeNull()
    expect(container.querySelector('.be-vh__item')).not.toBeNull()
  })
})

describe('VersionHistoryView · interactions', () => {
  it('selects another version and reloads the preview', async () => {
    const { controller, source } = makeController()
    await controller.load()
    const { container } = mountView(controller)

    container
      .querySelector<HTMLButtonElement>('[data-be-vh-action="select"][data-entry-id="v2"]')
      ?.click()
    await flush()

    expect(source.load).toHaveBeenLastCalledWith(entries[1])
    expect(controller.state.selectedId).toBe('v2')
    expect(container.querySelector('.be-vh__content')?.textContent).toBe('content-v2')
    expect(
      container
        .querySelector('[data-be-vh-action="select"][data-entry-id="v2"]')
        ?.classList.contains('is-active'),
    ).toBe(true)
  })

  it('shows content failures and retries the selected version', async () => {
    const { controller, source } = makeController()
    await controller.load()
    source.load.mockRejectedValueOnce(new Error('detail failed'))
    const { container } = mountView(controller)

    container
      .querySelector<HTMLButtonElement>('[data-be-vh-action="select"][data-entry-id="v2"]')
      ?.click()
    await flush()
    expect(container.querySelector('.be-vh__state')?.textContent).toContain(
      'Failed to load version content',
    )

    source.load.mockImplementation(async (entry: VersionHistoryEntry) => `content-${entry.id}`)
    container.querySelector<HTMLButtonElement>('[data-be-vh-action="retry-detail"]')?.click()
    await flush()
    expect(container.querySelector('.be-vh__content')?.textContent).toBe('content-v2')
  })

  it('switches between preview and diff', async () => {
    const { controller, source } = makeController()
    await controller.load()
    const { container } = mountView(controller)

    container.querySelector<HTMLButtonElement>('[data-be-vh-action="mode-diff"]')?.click()
    await flush()

    expect(source.current).toHaveBeenCalledTimes(1)
    expect(container.querySelector('.be-vh__diff-summary')?.textContent).toContain(
      '1 added · 0 removed · 1 modified',
    )
    expect(container.querySelectorAll('.be-vh__diff-row')).toHaveLength(2)
    expect(container.querySelector('.be-vh__diff-row.is-modified')?.textContent).toContain(
      'old row',
    )

    container.querySelector<HTMLButtonElement>('[data-be-vh-action="mode-preview"]')?.click()
    await flush()
    expect(container.querySelector('.be-vh__content')?.textContent).toBe('content-v3')
  })

  it('does not show diff UI when the controller cannot diff', async () => {
    const { controller, source } = makeController()
    delete source.current
    await controller.load()
    const { container } = mountView(controller)

    expect(container.querySelector('[data-be-vh-action="mode-diff"]')).toBeNull()
    expect(container.querySelector('.be-vh__tabs')).toBeNull()
  })

  it('creates a version through the prompt callback', async () => {
    const { controller, source } = makeController()
    await controller.load()
    const promptCreateLabel = vi.fn(async () => '  v4  ')
    const { container } = mountView(controller, { promptCreateLabel })

    container.querySelector<HTMLButtonElement>('[data-be-vh-action="create"]')?.click()
    await flush()
    await flush()

    expect(promptCreateLabel).toHaveBeenCalledTimes(1)
    expect(source.create).toHaveBeenCalledWith('v4')
    expect(controller.state.creating).toBe(false)
  })

  it('cancels create when the prompt returns null', async () => {
    const { controller, source } = makeController()
    await controller.load()
    const { container } = mountView(controller, {
      promptCreateLabel: async () => null,
    })

    container.querySelector<HTMLButtonElement>('[data-be-vh-action="create"]')?.click()
    await flush()

    expect(source.create).not.toHaveBeenCalled()
  })

  it('confirms before restoring and does nothing when cancelled', async () => {
    const { controller, source } = makeController()
    await controller.load()
    const confirmRestore = vi.fn(async () => false)
    const { container } = mountView(controller, { confirmRestore })

    container.querySelector<HTMLButtonElement>('[data-be-vh-action="restore"]')?.click()
    await flush()

    expect(confirmRestore).toHaveBeenCalledTimes(1)
    expect(source.restore).not.toHaveBeenCalled()
  })

  it('restores after confirmation and refreshes the list', async () => {
    const { controller, source } = makeController()
    await controller.load()
    const confirmRestore = vi.fn(async () => true)
    const onRestored = vi.fn()
    controller.destroy()
    const nextController = new VersionHistoryController({
      source,
      diff: () => [],
      onRestored,
      canRestore: true,
    })
    await nextController.load()
    const { container } = mountView(nextController, { confirmRestore })

    container.querySelector<HTMLButtonElement>('[data-be-vh-action="restore"]')?.click()
    await flush()
    await flush()

    expect(source.restore).toHaveBeenCalledWith(entries[0])
    expect(onRestored).toHaveBeenCalledWith(entries[0])
    expect(container.querySelector('.be-vh__content')?.textContent).toBe('content-v3')
    expect(nextController.state.restoring).toBe(false)
  })

  it('shows action failures as a banner while keeping the preview', async () => {
    const { controller, source } = makeController()
    await controller.load()
    source.restore.mockRejectedValue(new Error('restore failed'))
    const { container } = mountView(controller, { confirmRestore: async () => true })

    container.querySelector<HTMLButtonElement>('[data-be-vh-action="restore"]')?.click()
    await flush()

    expect(container.querySelector('.be-vh__error')?.textContent).toBe('restore failed')
    expect(container.querySelector('.be-vh__content')?.textContent).toBe('content-v3')
    expect(controller.state.restoring).toBe(false)
  })

  it('hides restore when the source does not support it', async () => {
    const { controller, source } = makeController()
    delete source.restore
    await controller.load()
    const { container } = mountView(controller)

    expect(container.querySelector('[data-be-vh-action="restore"]')).toBeNull()
    expect(
      container.querySelector<HTMLButtonElement>('[data-be-vh-action="create"]')?.disabled,
    ).toBe(false)
  })

  it('disables create and restore when permissions are false', async () => {
    const { source } = makeController()
    const controller = new VersionHistoryController({
      source,
      canCreate: false,
      canRestore: false,
    })
    await controller.load()
    const { container } = mountView(controller)

    expect(
      container.querySelector<HTMLButtonElement>('[data-be-vh-action="create"]')?.disabled,
    ).toBe(true)
    expect(
      container.querySelector<HTMLButtonElement>('[data-be-vh-action="restore"]')?.disabled,
    ).toBe(true)
  })
})

describe('VersionHistoryView · slots and custom rendering', () => {
  it('lets slots replace header, list item and footer content', async () => {
    const { controller } = makeController()
    await controller.load()
    const { container } = mountView(controller, {
      slots: {
        header: () => 'custom header',
        listItem: (entry) => `custom ${entry.id}`,
        footerExtra: () => 'mock badge',
      },
    })

    expect(container.querySelector('.be-vh__header')?.textContent).toBe('custom header')
    expect(container.querySelectorAll('.be-vh__item-custom')[0]?.textContent).toBe('custom v3')
    expect(container.querySelector('.be-vh__footer')?.textContent).toContain('mock badge')
  })

  it('lets a preview slot own the preview host', async () => {
    const { controller } = makeController()
    await controller.load()
    const { container } = mountView(controller, {
      slots: {
        preview: (content, host) => {
          host.textContent = `slot ${content}`
          return null
        },
      },
    })

    expect(container.querySelector('.be-vh__content')?.textContent).toBe('slot content-v3')
  })

  it('cleans up on destroy', async () => {
    const { controller, source } = makeController()
    await controller.load()
    const { container, view } = mountView(controller)
    view.destroy()

    expect(container.querySelector('.be-vh')).toBeNull()
    source.load.mockClear()
    await controller.select('v2')
    expect(container.querySelector('.be-vh')).toBeNull()
  })
})
