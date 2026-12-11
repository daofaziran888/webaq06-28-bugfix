const inline = new Set(['P', 'STRONG', 'EM', 'BR', 'UL', 'OL', 'LI'])
const review = new Set([...inline, 'BLOCKQUOTE'])
const block = new Set(['P', 'UL', 'OL', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'DIV', 'SECTION', 'HEADER', 'FOOTER', 'ARTICLE'])
const discard = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'NOSCRIPT'])

export type Audience = 'review' | 'public'

export function reportContent(markup: string, audience: Audience): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = markup
  const allowed = audience === 'public' ? inline : review
  const result = document.createDocumentFragment()
  // 根级内联内容的当前收集段落；遇到块级元素或 <br> 时切段。
  let openParagraph: HTMLParagraphElement | null = null

  function paragraph(): HTMLParagraphElement {
    if (!openParagraph) {
      openParagraph = document.createElement('p')
      result.appendChild(openParagraph)
    }
    return openParagraph
  }

  function breakLine() {
    // 显式结束当前段落，后续内容另起一段，两项不会粘成一句。
    openParagraph = null
  }

  function append(source: Node, destination: Node, atRoot: boolean) {
    if (source.nodeType === Node.TEXT_NODE) {
      const raw = source.textContent ?? ''
      if (atRoot) {
        const lines = raw.split(/\r\n|\r|\n/)
        lines.forEach((line, index) => {
          if (index > 0) breakLine()
          if (line) paragraph().appendChild(document.createTextNode(line))
        })
        return
      }
      destination.appendChild(document.createTextNode(raw))
      return
    }
    if (!(source instanceof Element)) return
    if (source.namespaceURI !== 'http://www.w3.org/1999/xhtml' || discard.has(source.tagName)) return
    if (source.tagName === 'BR' && allowed.has('BR')) {
      if (atRoot) {
        breakLine()
        return
      }
      destination.appendChild(document.createElement('br'))
      return
    }
    if (allowed.has(source.tagName)) {
      if (atRoot && block.has(source.tagName)) {
        // 新的块级分项开始，先结束根级收集段落，保住分项边界。
        openParagraph = null
      }
      const target = document.createElement(source.tagName.toLowerCase())
      // 根级内联标记收入当前收集段落，避免它游离成无法分界的裸节点。
      destination = atRoot && !block.has(source.tagName) ? paragraph() : destination
      destination.appendChild(target)
      for (const child of source.childNodes) append(child, target, false)
      return
    }
    // 不允许的块级标签：内部受众解包留痕，公开受众整体丢弃，内阅文字不得借公开渠道流出。
    if (block.has(source.tagName)) {
      if (audience === 'public') return
      if (atRoot) openParagraph = null
      const wrapper = document.createElement('p')
      destination.appendChild(wrapper)
      for (const child of source.childNodes) append(child, wrapper, false)
      return
    }
    for (const child of source.childNodes) append(child, destination, atRoot)
  }

  for (const child of template.content.childNodes) append(child, result, true)
  return result
}

export function hasReportContent(markup: string, audience: Audience): boolean {
  return Boolean(reportContent(markup, audience).textContent?.trim())
}
