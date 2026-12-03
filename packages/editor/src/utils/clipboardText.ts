import type { Node as ProseMirrorNode, Slice } from 'prosemirror-model'

function serializeInline(node: ProseMirrorNode): string {
  if (node.isText) {
    let text = node.text || ''
    if (node.marks.some((mark) => mark.type.name === 'bold')) text = `**${text}**`
    if (node.marks.some((mark) => mark.type.name === 'italic')) text = `*${text}*`
    if (node.marks.some((mark) => mark.type.name === 'strike')) text = `~~${text}~~`
    if (node.marks.some((mark) => mark.type.name === 'code')) text = `\`${text}\``
    const link = node.marks.find((mark) => mark.type.name === 'link')
    if (link?.attrs.href) text = `[${text}](${String(link.attrs.href)})`
    return text
  }
  if (node.type.name === 'hardBreak') return '\n'
  let text = ''
  node.forEach((child) => {
    text += serializeInline(child)
  })
  return text
}

function listItemText(node: ProseMirrorNode, prefix: string): string {
  const lines: string[] = []
  node.forEach((child) => {
    if (child.type.name === 'paragraph') {
      lines.push(`${prefix}${serializeInline(child)}`)
    } else if (child.type.name === 'bulletList' || child.type.name === 'orderedList') {
      lines.push(serializeBlock(child).trimEnd())
    } else {
      lines.push(serializeBlock(child).trimEnd())
    }
  })
  return lines.join('\n')
}

function tableText(node: ProseMirrorNode): string {
  const rows: string[] = []
  node.forEach((row) => {
    const cells: string[] = []
    row.forEach((cell) => {
      const text = cell.textContent.replace(/\s+/g, ' ').trim()
      cells.push(text)
    })
    rows.push(`| ${cells.join(' | ')} |`)
    if (rows.length === 1) {
      rows.push(`| ${cells.map(() => '---').join(' | ')} |`)
    }
  })
  return rows.join('\n')
}

function serializeBlock(node: ProseMirrorNode): string {
  const name = node.type.name
  if (name === 'paragraph') return `${serializeInline(node)}\n`
  if (name === 'heading') {
    const level = Math.min(6, Math.max(1, Number(node.attrs.level) || 1))
    return `${'#'.repeat(level)} ${serializeInline(node)}\n`
  }
  if (name === 'blockquote') {
    const body = serializeChildren(node).trimEnd()
    return `${body
      .split('\n')
      .map((line) => `> ${line}`)
      .join('\n')}\n`
  }
  if (name === 'codeBlock') {
    const language = typeof node.attrs.language === 'string' ? node.attrs.language : ''
    return `\`\`\`${language}\n${node.textContent}\n\`\`\`\n`
  }
  if (name === 'bulletList' || name === 'taskList') {
    const lines: string[] = []
    node.forEach((item) => {
      const checked = name === 'taskList' ? (item.attrs.checked ? '[x]' : '[ ]') : ''
      const prefix = checked ? `- ${checked} ` : '- '
      lines.push(listItemText(item, prefix))
    })
    return `${lines.join('\n')}\n`
  }
  if (name === 'orderedList') {
    const lines: string[] = []
    let index = Number(node.attrs.start) || 1
    node.forEach((item) => {
      lines.push(listItemText(item, `${index}. `))
      index += 1
    })
    return `${lines.join('\n')}\n`
  }
  if (name === 'table') return `${tableText(node)}\n`
  if (name === 'horizontalRule') return '---\n'
  if (name === 'image') {
    const alt = String(node.attrs.alt || '')
    const src = String(node.attrs.src || '')
    return `![${alt}](${src})\n`
  }
  return `${serializeInline(node)}\n`
}

function serializeChildren(node: ProseMirrorNode): string {
  let output = ''
  node.forEach((child) => {
    output += serializeBlock(child)
    if (child.isBlock && !output.endsWith('\n\n')) output += '\n'
  })
  return output
}

/** 复制到 text/plain 的同步序列化：保留标题/列表/表格等 Markdown 结构 */
export function serializeClipboardText(slice: Slice): string {
  let output = ''
  slice.content.forEach((child) => {
    output += serializeBlock(child)
    if (child.isBlock && !output.endsWith('\n\n')) output += '\n'
  })
  return output.replace(/\n{3,}/g, '\n\n').trim()
}
