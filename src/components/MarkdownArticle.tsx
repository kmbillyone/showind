import { Fragment, type ReactNode } from 'react'

/**
 * The long-form layer articles, rendered from the Markdown sources in `content/articles`.
 *
 * The articles use a deliberately small subset: level-two and level-three headings,
 * paragraphs, bullet and numbered lists, tables, and bold/italic runs. That is all the
 * source files use, and parsing it here keeps the dialog free of a general-purpose
 * Markdown dependency and of raw HTML injection. The article's level-one heading is the
 * dialog's own title, so it is dropped before the body is parsed.
 */
type Block =
  | { kind: 'heading'; level: 2 | 3; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; header: string[]; rows: string[][] }

const splitRow = (line: string): string[] =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())

const isTableSeparator = (line: string): boolean =>
  /^\s*\|?[\s:|-]*-[\s:|-]*\|?\s*$/.test(line)

const parseMarkdown = (markdown: string): Block[] => {
  const lines = markdown.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n')
  if (lines[0]?.startsWith('# ')) lines.shift()
  const blocks: Block[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (line.trim() === '') {
      index += 1
      continue
    }
    const heading = /^(#{2,3})\s+(.*)$/.exec(line)
    if (heading) {
      blocks.push({
        kind: 'heading',
        level: heading[1].length === 2 ? 2 : 3,
        text: heading[2].trim(),
      })
      index += 1
      continue
    }
    if (line.trimStart().startsWith('|') && isTableSeparator(lines[index + 1] ?? '')) {
      const header = splitRow(line)
      const rows: string[][] = []
      index += 2
      while (index < lines.length && lines[index].trimStart().startsWith('|')) {
        rows.push(splitRow(lines[index]))
        index += 1
      }
      blocks.push({ kind: 'table', header, rows })
      continue
    }
    const unordered = /^\s*-\s+(.*)$/.exec(line)
    if (unordered) {
      const items: string[] = []
      while (index < lines.length) {
        const item = /^\s*-\s+(.*)$/.exec(lines[index])
        if (!item) break
        items.push(item[1].trim())
        index += 1
      }
      blocks.push({ kind: 'list', ordered: false, items })
      continue
    }
    const ordered = /^\s*\d+\.\s+(.*)$/.exec(line)
    if (ordered) {
      const items: string[] = []
      while (index < lines.length) {
        const item = /^\s*\d+\.\s+(.*)$/.exec(lines[index])
        if (!item) break
        items.push(item[1].trim())
        index += 1
      }
      blocks.push({ kind: 'list', ordered: true, items })
      continue
    }
    const paragraph: string[] = []
    while (index < lines.length) {
      const candidate = lines[index]
      if (
        candidate.trim() === '' ||
        /^#{2,3}\s+/.test(candidate) ||
        /^\s*-\s+/.test(candidate) ||
        /^\s*\d+\.\s+/.test(candidate) ||
        (candidate.trimStart().startsWith('|') && isTableSeparator(lines[index + 1] ?? ''))
      ) {
        break
      }
      paragraph.push(candidate.trim())
      index += 1
    }
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: paragraph.join(' ') })
  }
  return blocks
}

const inline = (text: string): ReactNode[] =>
  text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={index}>{part.slice(1, -1)}</em>
    }
    return <Fragment key={index}>{part}</Fragment>
  })

export const MarkdownArticle = ({ markdown }: { markdown: string }) => (
  <div className="markdown-article">
    {parseMarkdown(markdown).map((block, index) => {
      if (block.kind === 'heading') {
        return block.level === 2 ? (
          <h2 key={index}>{inline(block.text)}</h2>
        ) : (
          <h3 key={index}>{inline(block.text)}</h3>
        )
      }
      if (block.kind === 'paragraph') {
        return <p key={index}>{inline(block.text)}</p>
      }
      if (block.kind === 'list') {
        const List = block.ordered ? 'ol' : 'ul'
        return (
          <List key={index}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{inline(item)}</li>
            ))}
          </List>
        )
      }
      return (
        <table key={index}>
          <thead>
            <tr>
              {block.header.map((cell, cellIndex) => (
                <th key={cellIndex}>{inline(cell)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td key={cellIndex}>{inline(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )
    })}
  </div>
)
