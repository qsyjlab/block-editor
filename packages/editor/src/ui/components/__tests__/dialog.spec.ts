// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { Dialog } from '../dialog'

function createDialog(host: HTMLElement): Dialog {
  return new Dialog({
    title: 'test',
    host,
    onClose: () => undefined,
  })
}

afterEach(() => {
  document.body.className = ''
  document.body.innerHTML = ''
})

describe('Dialog modal chrome locking', () => {
  it('marks body while a dialog is open and clears it after destroy', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dialog = createDialog(host)

    dialog.show()
    expect(document.body.classList.contains('be-modal-open')).toBe(true)
    expect(document.querySelector('.be-dialog-overlay')).not.toBeNull()

    dialog.destroy()
    expect(document.body.classList.contains('be-modal-open')).toBe(false)
    expect(host.querySelector('.be-dialog-overlay')).toBeNull()
  })

  it('keeps the body class until the last dialog closes', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const first = createDialog(host)
    const second = createDialog(host)

    first.show()
    second.show()
    expect(document.body.classList.contains('be-modal-open')).toBe(true)

    first.destroy()
    expect(document.body.classList.contains('be-modal-open')).toBe(true)

    second.destroy()
    expect(document.body.classList.contains('be-modal-open')).toBe(false)
  })

  it('does not double-count a dialog shown twice', () => {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const dialog = createDialog(host)

    dialog.show()
    dialog.show()
    dialog.destroy()

    expect(document.body.classList.contains('be-modal-open')).toBe(false)
    expect(document.querySelectorAll('.be-dialog-overlay')).toHaveLength(0)
  })
})
