import { describe, expect, it } from 'vitest'
import sample from '../../../document-model/examples/sample-block-document.json'
import type { BlockDocument } from '../block-document'
import { blockDocumentToEditorJson, editorJsonToBlockDocument } from '../codec'

describe('BlockDocument v2 codec', () => {
  it('canonical -> editor -> canonical 保留块结构、ID、嵌套与行内样式', () => {
    const source = sample as BlockDocument
    const back = editorJsonToBlockDocument(blockDocumentToEditorJson(source), {
      defaults: source.defaults,
      exportProfile: source.exportProfile,
      metadata: source.metadata,
    })

    expect(back.version).toBe(2)
    expect(back.blocks.map((block) => block.type)).toEqual(source.blocks.map((block) => block.type))
    expect(back.blocks.map((block) => block.id)).toEqual(source.blocks.map((block) => block.id))

    // 图片同时带 fileId+url 时编辑器只保留可持久化的 fileId；其余字段应完整往返
    const expectedBlocks = JSON.parse(JSON.stringify(source.blocks))
    const expectedImage = expectedBlocks.find((block: any) => block.id === 'b_image_1')
    delete expectedImage.attrs.source.url
    expect(back.blocks).toEqual(expectedBlocks)
    expect(back.defaults).toEqual(source.defaults)
    expect(back.exportProfile).toEqual(source.exportProfile)
    expect(back.metadata).toEqual(source.metadata)

    const paragraph = back.blocks.find((block) => block.id === 'b_paragraph_1') as any
    expect(paragraph.content.map((node: any) => node.type)).toContain('hardBreak')
    expect(paragraph.content.some((node: any) => node.marks?.some((mark: any) => mark.type === 'bold'))).toBe(true)
    expect(
      paragraph.content.some((node: any) =>
        node.marks?.some((mark: any) => mark.type === 'textStyle' && mark.attrs.fontSize === 14),
      ),
    ).toBe(true)
    expect(
      paragraph.content.some((node: any) =>
        node.marks?.some((mark: any) => mark.type === 'link' && mark.attrs.href === 'https://example.com'),
      ),
    ).toBe(true)

    const bullet = back.blocks.find((block) => block.id === 'b_bullet_1') as any
    expect(bullet.content[0].type).toBe('listItem')
    expect(bullet.content[0].content[1].type).toBe('bulletList')

    const taskList = back.blocks.find((block) => block.id === 'b_task_1') as any
    expect(taskList.content.filter((item: any) => item.type === 'taskItem')).toHaveLength(2)
    expect(taskList.content[0].attrs.checked).toBe(true)
    expect(taskList.content[1].attrs.checked).toBe(false)

    const table = back.blocks.find((block) => block.id === 'b_table_1') as any
    expect(table.attrs.columnWidths).toEqual([180, 180, 280])
    expect(table.attrs.headerRows).toBe(1)
    expect(table.content[0].content[0].attrs.colspan).toBe(2)
    expect(table.content[1].content[0].attrs.rowspan).toBe(2)
    expect(table.content[1].content[2].content.some((node: any) => node.type === 'bulletList')).toBe(true)

    const image = back.blocks.find((block) => block.id === 'b_image_1') as any
    expect(image.attrs.source.fileId).toBe('file_123')
    expect(image.attrs.width).toBe(480)
    expect(image.attrs.align).toBe('center')

    const columns = back.blocks.find((block) => block.id === 'b_columns_1') as any
    expect(columns.attrs.columnCount).toBe(2)
    expect(columns.content.map((column: any) => column.attrs.width)).toEqual([60, 40])

    const toc = back.blocks.find((block) => block.id === 'b_toc_1') as any
    expect(toc.attrs.maxLevel).toBe(3)
  })

  it('editor -> canonical 处理默认属性、缺失 ID、图片 kb-file 与 callout 回退', () => {
    const doc = editorJsonToBlockDocument(
      {
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            attrs: { textAlign: 'center', lineHeight: '1.5', indent: 2 },
            content: [
              { type: 'text', text: 'hello', marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { color: 'rgb(255, 0, 0)', fontSize: '14px' } }] },
            ],
          },
          { type: 'image', attrs: { src: 'kb-file:file_xyz', width: 320, height: 200, align: 'left' } },
          { type: 'callout', attrs: { calloutType: 'unknown' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] },
        ],
      },
      { metadata: { source: { format: 'editor' } }, exportProfile: { page: { size: 'a4' } } },
    )

    expect(doc.metadata?.source?.format).toBe('editor')
    expect(doc.exportProfile?.page?.size).toBe('a4')

    const paragraph = doc.blocks[0] as any
    expect(paragraph.id).toBe('auto_b_0')
    expect(paragraph.attrs).toMatchObject({ textAlign: 'center', lineHeight: 1.5, indent: { left: 64 } })
    expect(paragraph.content[0].marks).toEqual([
      { type: 'bold' },
      { type: 'textStyle', attrs: { color: '#ff0000', fontSize: 14 } },
    ])

    const image = doc.blocks[1] as any
    expect(image.attrs.source).toEqual({ fileId: 'file_xyz' })

    const callout = doc.blocks[2] as any
    expect(callout.attrs.calloutType).toBe('info')
  })
})
