import { Extension } from '@tiptap/core'
import { Plugin } from 'prosemirror-state'

/** 表格块的视觉缩进（不写入知识库块模型，仅编辑器展示/导出使用） */
export const TableIndent = Extension.create({
  name: 'tableIndent',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        view: (view) => {
          const apply = () => {
            view.state.doc.descendants((node, pos) => {
              if (node.type.name !== 'table') return
              const wrapper = view.nodeDOM(pos) as HTMLElement | null
              if (!wrapper) return
              const table =
                wrapper instanceof HTMLTableElement
                  ? wrapper
                  : (wrapper.querySelector('table') as HTMLTableElement | null)
              if (!table) return
              const indent = Number(node.attrs.indent || 0)
              if (indent > 0) {
                table.setAttribute('data-indent', String(indent))
                table.style.marginLeft = `${indent * 2}em`
              } else {
                table.removeAttribute('data-indent')
                table.style.marginLeft = ''
              }
            })
          }
          apply()
          return {
            update: () => apply(),
          }
        },
      }),
    ]
  },

  addGlobalAttributes() {
    return [
      {
        types: ['table'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => {
              const indent = Number(element.getAttribute('data-indent') || 0)
              return Number.isNaN(indent) ? 0 : indent
            },
            renderHTML: (attributes) => {
              const indent = Number(attributes.indent || 0)
              if (!indent) return {}
              return {
                'data-indent': String(indent),
                style: `margin-left: ${indent * 2}em;`,
              }
            },
          },
        },
      },
    ]
  },
})
