import { describe, it, expect, beforeEach } from 'vitest'
import type { EntryRow } from '@/data/types'
import {
  addEvidence, checkEditionTransfer, eligibleSections, issueEdition, readDossier, registerReceipt,
  reviseSection, saveDossier, transferEdition, type Dossier,
} from './records'
import { hasReportContent, reportContent } from './content'
import { publicEditionDocument } from './edition'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    },
    configurable: true,
  })
})

function row(id: number): EntryRow {
  return { id, status: '拟稿', pending: true, abnormal: false, 指标名称: '临时供电备用率', 当前数值: '76%' } as EntryRow
}

function textOf(fragment: DocumentFragment): string {
  return fragment.textContent ?? ''
}

function accept(dossier: Dossier, id: string): Dossier {
  return {
    ...dossier,
    sectionList: dossier.sectionList.map(section => section.id === id ? { ...section, decision: 'accepted' as const } : section),
  }
}

describe('公开渲染的分项边界', () => {
  it('两条仅靠换行分隔的说明在公开渲染下仍保持两个分项，不粘成一句', () => {
    const first = reportContent('<p>北侧供电已完成复测，结果<strong>合格</strong>。</p>', 'public')
    const second = reportContent('<p>备用物资继续留在值班室保管。</p>', 'public')
    expect(first.querySelectorAll('p')).toHaveLength(1)
    expect(second.querySelectorAll('p')).toHaveLength(1)
    expect(textOf(first)).toContain('北侧')
    expect(textOf(second)).toContain('值班室')
  })

  it('根级裸文本和无标记换行被包进独立段落，避免尾句粘连', () => {
    const fragment = reportContent('北侧复测合格。\n备用物资留在值班室。', 'public')
    expect(fragment.querySelectorAll('p').length).toBeGreaterThanOrEqual(2)
    const paragraphs = [...fragment.querySelectorAll('p')].map(node => node.textContent)
    expect(paragraphs.some(text => text?.includes('北侧'))).toBe(true)
    expect(paragraphs.some(text => text?.includes('值班室'))).toBe(true)
  })

  it('允许的公开字词保留清楚分项：UL/OL/LI 在公开渲染中可用', () => {
    const fragment = reportContent('<ul><li>北侧复测</li><li>值班室保管</li></ul>', 'public')
    expect(fragment.querySelectorAll('ul')).toHaveLength(1)
    expect(fragment.querySelectorAll('li')).toHaveLength(2)
  })

  it('段内重点标记保留', () => {
    const fragment = reportContent('<p>北侧供电复测 <strong>合格</strong>，<em>备用率 76%</em>。</p>', 'public')
    expect(fragment.querySelectorAll('strong')).toHaveLength(1)
    expect(fragment.querySelectorAll('em')).toHaveLength(1)
    expect(textOf(fragment)).toContain('备用率 76%')
  })

  it('根级裸内联标记收入独立段落，不产生游离节点', () => {
    const fragment = reportContent('<strong>北侧复测合格</strong> 后续说明', 'public')
    expect(fragment.querySelectorAll('p')).toHaveLength(1)
    expect(fragment.querySelectorAll('strong')).toHaveLength(1)
    expect(textOf(fragment)).toContain('后续说明')
  })

  it('根级 <br> 显式切段，段落与列表各自独立', () => {
    const fragment = reportContent('第一段<br>第二段<ul><li>列表项</li></ul>', 'public')
    const paragraphs = [...fragment.querySelectorAll('p')].map(node => node.textContent)
    expect(paragraphs).toContain('第一段')
    expect(paragraphs).toContain('第二段')
    expect(fragment.querySelectorAll('ul li')).toHaveLength(1)
  })

  it('内阅允许的 BLOCKQUOTE 不出现在公开渲染', () => {
    const fragment = reportContent('<blockquote>内部复核意见不得外泄</blockquote><p>公开文字</p>', 'public')
    expect(fragment.querySelectorAll('blockquote')).toHaveLength(0)
    expect(textOf(fragment)).not.toContain('内部复核意见')
    expect(textOf(fragment)).toContain('公开文字')
  })

  it('脚本等危险标签在两种受众下都被丢弃', () => {
    const markup = '<p>公开项</p><script>window.leak = 1</script>'
    expect(reportContent(markup, 'public').querySelectorAll('script')).toHaveLength(0)
    expect(reportContent(markup, 'review').querySelectorAll('script')).toHaveLength(0)
    expect(hasReportContent(markup, 'public')).toBe(true)
  })
})

describe('独立下载 HTML', () => {
  it('每个公开分项输出独立 section，两项不粘连', () => {
    let dossier = readDossier('REPO-X')
    dossier = addEvidence(dossier, 'indicator', row(1), '<p>北侧供电已完成复测，结果<strong>合格</strong>。</p>', 'public')
    dossier = addEvidence(dossier, 'indicator', row(2), '<p>备用物资继续留在值班室保管。</p>', 'public')
    dossier = accept(dossier, dossier.sectionList[0].id)
    dossier = accept(dossier, dossier.sectionList[1].id)
    dossier = issueEdition(dossier)
    const html = publicEditionDocument('REPO-X', dossier.editions[0])
    const doc = new DOMParser().parseFromString(html, 'text/html')
    expect(doc.querySelectorAll('body > section')).toHaveLength(2)
    const sections = [...doc.querySelectorAll('body > section')]
    expect(sections[0].textContent).toContain('北侧')
    expect(sections[0].textContent).not.toContain('值班室')
    expect(sections[1].textContent).toContain('值班室')
    expect(sections[1].textContent).not.toContain('北侧')
    expect(doc.querySelectorAll('strong')).toHaveLength(1)
  })

  it('内阅项及其文字不出现在独立 HTML', () => {
    let dossier = readDossier('REPO-Y')
    dossier = addEvidence(dossier, 'indicator', row(1), '<p>公开分项文字</p>', 'public')
    dossier = addEvidence(dossier, 'review', row(2), '<p>内阅复核文字，仅限内部</p>', 'review')
    dossier = accept(dossier, dossier.sectionList[0].id)
    // 内阅项即便被确认，也不满足公开资格。
    dossier = accept(dossier, dossier.sectionList[1].id)
    expect(eligibleSections(dossier)).toHaveLength(1)
    dossier = issueEdition(dossier)
    const html = publicEditionDocument('REPO-Y', dossier.editions[0])
    expect(html).not.toContain('内阅复核文字')
    expect(html).toContain('公开分项文字')
  })
})

describe('修订出具与旧件留痕', () => {
  function seedTwoItemDossier(): Dossier {
    let dossier = readDossier('REPO-0001')
    dossier = addEvidence(dossier, 'indicator', row(901), '<p>北侧供电已完成复测，结果<strong>合格</strong>。</p>', 'public')
    dossier = addEvidence(dossier, 'indicator', row(902), '<p>备用物资继续留在值班室保管。</p>', 'public')
    dossier = accept(dossier, dossier.sectionList[0].id)
    dossier = accept(dossier, dossier.sectionList[1].id)
    dossier = issueEdition(dossier)
    saveDossier('REPO-0001', dossier)
    return dossier
  }

  it('原回执只证明第一项；修订件原样保留第一项，第二项以更正安排重新出具', () => {
    const issued = seedTwoItemDossier()
    const first = issued.editions[0].sections[0]
    const second = issued.editions[0].sections[1]
    let dossier = registerReceipt(issued, { code: 'RC-OLD-1', edition: 1, sectionId: first.id, issuedAt: '2026-11-01' })

    // 对第二项出具更正：原项保留，新项挂 replaces 且需重新复核。
    dossier = reviseSection(dossier, second.id, '<p>备用物资改由北门库房上锁保管，<strong>每日清点</strong>。</p>')
    const revised = dossier.sectionList.find(section => section.replaces === second.id)!
    expect(revised).toBeDefined()
    expect(revised.decision).toBe('pending')
    expect(dossier.sectionList.find(section => section.id === second.id)?.body).toContain('值班室')

    // 新项确认前不能签发；确认后签发修订件。
    expect(() => issueEdition(dossier)).toThrow()
    dossier = accept(dossier, revised.id)
    dossier = issueEdition(dossier)
    const revision = dossier.editions[1]
    expect(revision.revisionOf).toBe(1)
    expect(revision.sections).toHaveLength(2)
    // 第一项原样保留（同 id、同正文），第二项是新核准的更正安排。
    expect(revision.sections.find(section => section.id === first.id)?.body).toContain('北侧')
    const revisedInEdition = revision.sections.find(section => section.id === revised.id)!
    expect(revisedInEdition.body).toContain('北门库房')
    expect(revision.sections.some(section => section.id === second.id)).toBe(false)

    // 旧版快照仍可查验，当时确实收到的范围不变。
    const oldEdition = dossier.editions[0]
    expect(oldEdition.sections.map(section => section.id).sort()).toEqual([first.id, second.id].sort())
    const oldHtml = publicEditionDocument('REPO-0001', oldEdition)
    expect(oldHtml).toContain('值班室')
    expect(oldHtml).not.toContain('北门库房')

    // 第二项更正安排收到单独的新交接回执。
    dossier = registerReceipt(dossier, { code: 'RC-NEW-2', edition: 2, sectionId: revised.id, issuedAt: '2026-12-10' })
    saveDossier('REPO-0001', dossier)
  })

  it('承接模式：旧回执结未变第一项、新回执结更正项，两项齐则可整件移交', () => {
    const issued = seedTwoItemDossier()
    const first = issued.editions[0].sections[0]
    const second = issued.editions[0].sections[1]
    let dossier = registerReceipt(issued, { code: 'RC-OLD-1', edition: 1, sectionId: first.id, issuedAt: '2026-11-01' })
    dossier = reviseSection(dossier, second.id, '<p>备用物资改由北门库房上锁保管。</p>')
    const revised = dossier.sectionList.find(section => section.replaces === second.id)!
    dossier = accept(dossier, revised.id)
    dossier = issueEdition(dossier)

    // 只有旧回执时：承接模式下第一项可结，更正项仍缺本版新回执 → 挡回。
    let check = checkEditionTransfer(dossier, 2, 'inherit')
    expect(check.canTransfer).toBe(false)
    expect(check.missing).toHaveLength(1)
    expect(check.missing).toContain(revised.id)
    expect(() => transferEdition(dossier, 2, 'inherit', '2026-12-11')).toThrow(/挡回/)

    // 新回执到达后两项齐全，可以实际领取（整件移交）。
    dossier = registerReceipt(dossier, { code: 'RC-NEW-2', edition: 2, sectionId: revised.id, issuedAt: '2026-12-10' })
    check = checkEditionTransfer(dossier, 2, 'inherit')
    expect(check.canTransfer).toBe(true)
    expect(check.matched).toHaveLength(2)
    const transferred = transferEdition(dossier, 2, 'inherit', '2026-12-11')
    expect(transferred.editions.find(edition => edition.number === 2)?.transferredAt).toBe('2026-12-11')
  })

  it('独立模式：每一项都要本版回执，第一项实收补齐前必须挡回整件', () => {
    const issued = seedTwoItemDossier()
    const first = issued.editions[0].sections[0]
    const second = issued.editions[0].sections[1]
    let dossier = registerReceipt(issued, { code: 'RC-OLD-1', edition: 1, sectionId: first.id, issuedAt: '2026-11-01' })
    dossier = reviseSection(dossier, second.id, '<p>备用物资改由北门库房上锁保管。</p>')
    const revised = dossier.sectionList.find(section => section.replaces === second.id)!
    dossier = accept(dossier, revised.id)
    dossier = issueEdition(dossier)
    dossier = registerReceipt(dossier, { code: 'RC-NEW-2', edition: 2, sectionId: revised.id, issuedAt: '2026-12-10' })

    // 独立模式不认旧版回执：即使更正项已结，第一项缺本版实收仍要挡回。
    const check = checkEditionTransfer(dossier, 2, 'independent')
    expect(check.canTransfer).toBe(false)
    expect(check.missing).toHaveLength(1)
    expect(check.missing).toContain(first.id)
    expect(() => transferEdition(dossier, 2, 'independent', '2026-12-11')).toThrow(/挡回/)

    // 第一项本版实收补齐后才放行。
    dossier = registerReceipt(dossier, { code: 'RC-NEW-1', edition: 2, sectionId: first.id, issuedAt: '2026-12-11' })
    const ok = checkEditionTransfer(dossier, 2, 'independent')
    expect(ok.canTransfer).toBe(true)
    expect(ok.matched).toHaveLength(2)
  })

  it('只按修订版号有回执就放行的做法会被按项核对拦下', () => {
    const issued = seedTwoItemDossier()
    const first = issued.editions[0].sections[0]
    const second = issued.editions[0].sections[1]
    let dossier = reviseSection(issued, second.id, '<p>备用物资改由北门库房上锁保管。</p>')
    const revised = dossier.sectionList.find(section => section.replaces === second.id)!
    dossier = accept(dossier, revised.id)
    dossier = issueEdition(dossier)
    // 仅给更正项登记了本版回执，第一项没有任何回执。
    dossier = registerReceipt(dossier, { code: 'RC-NEW-2', edition: 2, sectionId: revised.id, issuedAt: '2026-12-10' })
    // 两种模式都不得把缺实收的第一项交出去。
    expect(checkEditionTransfer(dossier, 2, 'inherit').canTransfer).toBe(false)
    expect(checkEditionTransfer(dossier, 2, 'independent').canTransfer).toBe(false)
    expect(first.id).not.toBe(revised.id)
  })

  it('旧回执不能结掉变更过的第二项', () => {
    const issued = seedTwoItemDossier()
    const second = issued.editions[0].sections[1]
    let dossier = reviseSection(issued, second.id, '<p>备用物资改由北门库房上锁保管。</p>')
    const revised = dossier.sectionList.find(section => section.replaces === second.id)!
    dossier = accept(dossier, revised.id)
    dossier = issueEdition(dossier)
    // 即便误把旧版回执指到旧第二项，也结不到修订件里的更正项（id 已不同）。
    dossier = registerReceipt(dossier, { code: 'RC-OLD-2', edition: 1, sectionId: second.id, issuedAt: '2026-11-02' })
    const check = checkEditionTransfer(dossier, 2, 'inherit')
    expect(check.missing).toContain(revised.id)
    expect(check.canTransfer).toBe(false)
  })

  it('回执编号不可重复登记，且必须指向该版号内的分项', () => {
    const issued = seedTwoItemDossier()
    const first = issued.editions[0].sections[0]
    let dossier = registerReceipt(issued, { code: 'RC-1', edition: 1, sectionId: first.id, issuedAt: '2026-11-01' })
    expect(() => registerReceipt(dossier, { code: 'RC-1', edition: 1, sectionId: first.id, issuedAt: '2026-11-01' }))
      .toThrow(/重复/)
    expect(() => registerReceipt(dossier, { code: 'RC-2', edition: 99, sectionId: first.id, issuedAt: '2026-11-01' }))
      .toThrow(/版号/)
  })

  it('旧归档数据（无 receipts 字段）读取时归一化，不影响既有版号查验', () => {
    const legacy = {
      sectionList: [],
      editions: [{ number: 1, sections: [], state: 'issued' as const }],
      sequence: 1,
    }
    store.set('risk-report-desk:dossiers', JSON.stringify({ 'REPO-LEGACY': legacy }))
    const dossier = readDossier('REPO-LEGACY')
    expect(dossier.receipts).toEqual([])
    expect(dossier.editions).toHaveLength(1)
    expect(dossier.sequence).toBe(1)
  })
})
