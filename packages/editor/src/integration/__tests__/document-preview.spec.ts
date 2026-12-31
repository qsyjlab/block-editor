// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { getSchema } from '@tiptap/core'
import type { JSONContent } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { ImageEnhanced } from '../../extensions/ImageEnhanced'
import { renderDocumentPreview } from '../document-preview'

const schema = getSchema([StarterKit, ImageEnhanced])

const documentContent: JSONContent = {
  type: 'doc',
  content: [
    {
      type: 'heading',
      attrs: { level: 2 },
      content: [{ type: 'text', text: '采购制度' }],
    },
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: '普通正文 ' },
        { type: 'text', text: '加粗', marks: [{ type: 'bold' }] },
      ],
    },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: '条目一' }] }],
        },
      ],
    },
    { type: 'horizontalRule' },
    {
      type: 'image',
      attrs: { src: 'kb-file:f1', alt: '示意图', caption: '图注' },
    },
    {
      type: 'image',
      attrs: { src: 'kb-file:missing', alt: '无地址图片' },
    },
  ],
}

describe('renderDocumentPreview', () => {
  it('renders block nodes through the editor schema', () => {
    const target = document.createElement('div')
    renderDocumentPreview(target, documentContent, schema)

    const preview = target.querySelector('.be-document-preview')
    expect(preview?.classList.contains('ProseMirror')).toBe(true)
    expect(preview?.querySelector('h2')?.textContent).toBe('采购制度')
    expect(preview?.querySelector('strong')?.textContent).toBe('加粗')
    expect(preview?.querySelector('ul li')?.textContent).toBe('条目一')
    expect(preview?.querySelector('hr')).not.toBeNull()
  })

  it('resolves image src and renders figure/caption without editor controls', () => {
    const target = document.createElement('div')
    renderDocumentPreview(target, documentContent, schema, {
      resolveImageSrc: (src) => (src === 'kb-file:f1' ? 'https://cdn.example.com/f1.png' : ''),
    })

    const figures = target.querySelectorAll('.be-image-figure')
    expect(figures).toHaveLength(2)
    const img = figures[0].querySelector('img')
    expect(img?.getAttribute('src')).toBe('https://cdn.example.com/f1.png')
    expect(figures[0].querySelector('figcaption')?.textContent).toBe('图注')
    expect(figures[0].querySelector('.be-resize-handle')).toBeNull()
    expect(figures[0].querySelector('.be-image-align-bar')).toBeNull()

    expect(figures[1].querySelector('img')).toBeNull()
    expect(figures[1].querySelector('.be-document-preview__image-placeholder')?.textContent).toBe(
      '无地址图片',
    )
  })

  it('replaces previous content on repeated renders', () => {
    const target = document.createElement('div')
    renderDocumentPreview(target, documentContent, schema)
    renderDocumentPreview(
      target,
      {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '第二次' }] }],
      },
      schema,
    )

    expect(target.querySelectorAll('.be-document-preview')).toHaveLength(1)
    expect(target.querySelector('h2')).toBeNull()
    expect(target.querySelector('p')?.textContent).toBe('第二次')
  })

  it('falls back to HTML when content is already a string', () => {
    const target = document.createElement('div')
    renderDocumentPreview(target, '<p>HTML 内容</p>', schema)
    expect(target.querySelector('.be-document-preview p')?.textContent).toBe('HTML 内容')
  })

  it('clears the target when JSON cannot be parsed by the schema', () => {
    const target = document.createElement('div')
    target.innerHTML = '<span>old</span>'
    renderDocumentPreview(target, { type: 'doc', content: [{ type: 'unknownNode' }] }, schema)
    expect(target.querySelector('.be-document-preview')).toBeNull()
    expect(target.textContent).toBe('')
  })
})
