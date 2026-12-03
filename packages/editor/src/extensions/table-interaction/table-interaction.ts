import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from 'prosemirror-state'
import { TableInteractionController } from './table-interaction-controller'
import type { TableChromeI18n } from './types'

export interface TableInteractionOptions {
  enabled: boolean
  i18n: TableChromeI18n
}

export const TableInteraction = Extension.create<TableInteractionOptions>({
  name: 'tableInteraction',

  addOptions() {
    return {
      enabled: true,
      i18n: { insertRow: '插入行', insertColumn: '插入列' },
    }
  },

  addProseMirrorPlugins() {
    const options = this.options
    return [
      new Plugin({
        key: new PluginKey('tableInteraction'),
        view: (view) => {
          if (!options.enabled) return { destroy: () => undefined }
          ;(window as any).__BE_TABLE_INTERACTION__ = 'v2'
          const controller = new TableInteractionController(view, this.editor, options.i18n)
          return {
            update: () => undefined,
            destroy: () => controller.destroy(),
          }
        },
      }),
    ]
  },
})
