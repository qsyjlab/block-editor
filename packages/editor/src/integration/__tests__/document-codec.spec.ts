import { describe, expect, it } from 'vitest'
import { defineDocumentCodec, isEditorDocument } from '../document-codec'
import type { JSONContent } from '../document-codec'
import { generateBlockId } from '../../extensions/BlockAnchor'

interface DemoDocument {
  version: 1
  blocks: Array<{ id: string; type: 'paragraph'; text: string }>
}

const demoCodec = defineDocumentCodec<DemoDocument>({
  name: 'demo',
  toEditor(document) {
    return {
      type: 'doc',
      content: document.blocks.map((block) => ({
        type: 'paragraph',
        attrs: { blockId: block.id },
        content: block.text ? [{ type: 'text', text: block.text }] : undefined,
      })),
    }
  },
  fromEditor(document: JSONContent) {
    return {
      version: 1 as const,
      blocks: (document.content || []).map((node) => ({
        id: String(node.attrs?.blockId || ''),
        type: 'paragraph' as const,
        text: (node.content || []).map((child) => child.text || '').join(''),
      })),
    }
  },
})

describe('DocumentCodec', () => {
  it('keeps the codec object intact', () => {
    expect(demoCodec.name).toBe('demo')
  })

  it('roundtrips an external document through the codec', () => {
    const source: DemoDocument = {
      version: 1,
      blocks: [
        { id: 'b_1', type: 'paragraph', text: 'hello' },
        { id: 'b_2', type: 'paragraph', text: '世界' },
      ],
    }

    const editorDocument = demoCodec.toEditor(source)
    expect(isEditorDocument(editorDocument)).toBe(true)
    if (typeof editorDocument === 'string') return

    const restored = demoCodec.fromEditor(editorDocument)
    expect(restored).toEqual(source)
  })

  it('rejects values that are not editor documents', () => {
    expect(isEditorDocument(null)).toBe(false)
    expect(isEditorDocument({})).toBe(false)
    expect(isEditorDocument('doc')).toBe(false)
    expect(isEditorDocument({ type: 'doc', content: [] })).toBe(true)
  })
})

describe('generateBlockId', () => {
  it('uses the b_ prefix and stays unique', () => {
    const ids = new Set(Array.from({ length: 200 }, () => generateBlockId()))
    expect(ids.size).toBe(200)
    expect([...ids].every((id) => id.startsWith('b_'))).toBe(true)
  })

  it('uses a 26-char Crockford base32 body (time + 80-bit random)', () => {
    const id = generateBlockId()
    expect(id).toMatch(/^b_[0-9a-hjkmnp-tv-z]{26}$/)
    expect(id).toHaveLength(28)
  })
})
