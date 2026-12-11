import { reportContent } from './content'
import { evidenceKinds, type Edition } from './records'

export function publicEditionDocument(report: string, edition: Edition): string {
  const output = document.implementation.createHTMLDocument(`公开报告 ${report} 第 ${edition.number} 版`)
  output.documentElement.lang = 'zh-CN'
  const encoding = output.createElement('meta')
  encoding.setAttribute('charset', 'utf-8')
  output.head.prepend(encoding)
  const heading = output.createElement('h1')
  heading.textContent = output.title
  output.body.append(heading)
  for (const item of edition.sections) {
    // 独立 HTML 只允许公开分项；内阅项及其文字一律不得出现在公开文件里。
    if (item.audience !== 'public') continue
    const section = output.createElement('section')
    const title = output.createElement('h2')
    title.textContent = `${evidenceKinds[item.kind].label} · ${item.title}`
    section.append(title, output.adoptNode(reportContent(item.body, 'public')))
    output.body.append(section)
  }
  return '<!doctype html>\n' + output.documentElement.outerHTML
}
