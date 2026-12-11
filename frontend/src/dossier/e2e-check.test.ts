import { describe, it, expect, beforeEach } from 'vitest'
import {
  readDossier, addEvidence, issueEdition, reviseSection, registerReceipt,
  checkEditionTransfer, transferEdition, saveDossier,
} from '/workspace/frontend/src/dossier/records'
import { reportContent } from '/workspace/frontend/src/dossier/content'
import { publicEditionDocument } from '/workspace/frontend/src/dossier/edition'
import type { EntryRow } from '/workspace/frontend/src/data/types'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    configurable: true,
  })
})

describe('场景端到端', () => {
  it('北侧复测与值班室保管全链路', () => {
    const r1 = { id: 901, status: '拟稿', pending: true, abnormal: false, 指标名称: '临时供电备用率', 当前数值: '76%' } as EntryRow
    const r2 = { id: 902, status: '拟稿', pending: true, abnormal: false, 指标名称: '备用电源余量变化', 当前状态: '待现场确认' } as EntryRow
    let d = readDossier('REPO-0001')
    d = addEvidence(d, 'indicator', r1, '<p>北侧供电已完成复测，结果<strong>合格</strong>。</p>', 'public')
    d = addEvidence(d, 'indicator', r2, '<p>备用物资继续留在值班室保管。</p>', 'public')
    d = addEvidence(d, 'review', r2, '<p>复核员补记 <em>需复测</em>，内阅。</p>', 'review')
    d = { ...d, sectionList: d.sectionList.map(s => ({ ...s, decision: 'accepted' as const })) }
    d = issueEdition(d)
    saveDossier('REPO-0001', d)

    // 旧版独立 HTML：两项分项、无内阅文字
    const oldHtml = publicEditionDocument('REPO-0001', d.editions[0])
    const oldDoc = new DOMParser().parseFromString(oldHtml, 'text/html')
    expect(oldDoc.querySelectorAll('body > section')).toHaveLength(2)
    expect(oldHtml).not.toContain('内阅')
    expect(oldHtml).not.toContain('需复测')

    const [s1, s2] = d.editions[0].sections
    // 原回执只证明第一项（北侧复测）
    d = registerReceipt(d, { code: 'RC-OLD-1', edition: 1, sectionId: s1.id, issuedAt: '2026-11-01' })

    // 第二更正项重新出具
    d = reviseSection(d, s2.id, '<ul><li>备用物资改由北门库房上锁保管</li><li><strong>每日清点</strong></li></ul>')
    const revised = d.sectionList.find(s => s.replaces === s2.id)!
    d = { ...d, sectionList: d.sectionList.map(s => s.id === revised.id ? { ...s, decision: 'accepted' as const } : s) }
    d = issueEdition(d)
    expect(d.editions[1].revisionOf).toBe(1)
    expect(d.editions[1].sections).toHaveLength(2)

    // 修订件独立 HTML：列表分项保留
    const newHtml = publicEditionDocument('REPO-0001', d.editions[1])
    const newDoc = new DOMParser().parseFromString(newHtml, 'text/html')
    expect(newDoc.querySelectorAll('body > section')).toHaveLength(2)
    expect(newDoc.querySelectorAll('ul li')).toHaveLength(2)
    expect(newHtml).toContain('北门库房')
    expect(newHtml).not.toContain('值班室')
    expect(newHtml).not.toContain('内阅')

    // 新回执（仅第二项）
    d = registerReceipt(d, { code: 'RC-NEW-2', edition: 2, sectionId: revised.id, issuedAt: '2026-12-10' })

    // 承接模式：两项齐，可移交
    expect(checkEditionTransfer(d, 2, 'inherit').canTransfer).toBe(true)
    // 独立模式：第一项缺本版回执，挡回
    const ind = checkEditionTransfer(d, 2, 'independent')
    expect(ind.canTransfer).toBe(false)
    expect(ind.missing).toContain(s1.id)
    expect(() => transferEdition(d, 2, 'independent', '2026-12-11')).toThrow()

    // 旧版仍可查验且未被移交动作改动
    expect(d.editions[0].sections.map(s => s.id)).toContain(s2.id)
    expect(publicEditionDocument('REPO-0001', d.editions[0])).toContain('值班室')

    // 独立模式补齐第一项本版回执后放行
    d = registerReceipt(d, { code: 'RC-NEW-1', edition: 2, sectionId: s1.id, issuedAt: '2026-12-11' })
    const done = transferEdition(d, 2, 'independent', '2026-12-11')
    expect(done.editions[1].transferredAt).toBe('2026-12-11')
  })

  it('公开预览两项不再粘连（模拟原 bug 的无段落标记写法）', () => {
    // 历史数据里两项可能仅靠 <br> 分隔写在同一字段；根级文本按 <br> 两侧拆成独立段落，不再粘成一句。
    const frag = reportContent('北侧供电复测合格。<br>备用物资留在值班室。', 'public')
    const paragraphs = [...frag.querySelectorAll('p')].map(node => node.textContent)
    expect(paragraphs).toHaveLength(2)
    expect(paragraphs[0]).toContain('北侧供电复测合格。')
    expect(paragraphs[1]).toContain('备用物资留在值班室。')
  })
})
