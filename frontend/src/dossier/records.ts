import type { EntryRow } from '@/data/types'
import { hasReportContent } from './content'

export const evidenceKinds = {
  indicator: { label: '指标采集', title: '指标名称', detail: '当前数值' },
  alert: { label: '预警信号', title: '指标名称', detail: '当前状态' },
  measure: { label: '处置措施', title: '措施内容', detail: '执行期限' },
  review: { label: '复核结论', title: '复核意见', detail: '复核日期' },
  stress: { label: '压力测试', title: '测试场景', detail: '模拟结果' },
  history: { label: '历史追溯', title: '追溯期间', detail: '数据快照' },
  track: { label: '跟踪整改', title: '整改事项', detail: '当前进展' },
  handover: { label: '任务交接', title: '接手分析师', detail: '交接编号' },
} as const

export type EvidenceKind = keyof typeof evidenceKinds
export type Section = {
  id: string
  kind: EvidenceKind
  source: number
  title: string
  body: string
  audience: 'public' | 'review'
  decision: 'pending' | 'accepted' | 'returned'
  /** 本项由哪一项更正出具；被替代的原项原样保留。 */
  replaces?: string
}
export type Edition = {
  number: number
  sections: Section[]
  state: 'issued' | 'archived'
  /** 修订件指向被修订的旧版号。 */
  revisionOf?: number
  /** 整件移交完成时间，未移交时缺省。 */
  transferredAt?: string
}
/** 交接回执：证明某一项在某个版号下实际交接办妥。 */
export type Receipt = {
  id: string
  /** 交接回执编号，外部实际开具。 */
  code: string
  edition: number
  sectionId: string
  issuedAt: string
}
export type Dossier = {
  sectionList: Section[]
  editions: Edition[]
  sequence: number
  receipts: Receipt[]
}
const key = 'risk-report-desk:dossiers'

function readRecords(): Record<string, Dossier> {
  try {
    const records: unknown = JSON.parse(localStorage.getItem(key) ?? '{}')
    if (records && typeof records === 'object' && !Array.isArray(records)) return records as Record<string, Dossier>
  } catch {
    // Unreadable storage is handled as an empty collection.
  }
  return {}
}

function normalize(dossier: Partial<Dossier>): Dossier {
  return {
    sectionList: Array.isArray(dossier.sectionList) ? dossier.sectionList : [],
    editions: Array.isArray(dossier.editions) ? dossier.editions : [],
    sequence: Number.isSafeInteger(dossier.sequence) ? dossier.sequence as number : 0,
    receipts: Array.isArray(dossier.receipts) ? dossier.receipts : [],
  }
}

export function readDossier(report: string): Dossier {
  const records = readRecords()
  const dossier = Object.prototype.hasOwnProperty.call(records, report) ? records[report] : undefined
  if (dossier && Array.isArray(dossier.sectionList) && Array.isArray(dossier.editions) && Number.isSafeInteger(dossier.sequence)) {
    return normalize(dossier)
  }
  return { sectionList: [], editions: [], sequence: 0, receipts: [] }
}

export function saveDossier(report: string, dossier: Dossier): void {
  const records = readRecords()
  Object.defineProperty(records, report, { value: dossier, enumerable: true, configurable: true })
  localStorage.setItem(key, JSON.stringify(records))
}

export function addEvidence(dossier: Dossier, kind: EvidenceKind, row: EntryRow, body: string, audience: Section['audience']): Dossier {
  if (!hasReportContent(body, 'review')) throw new Error('证据说明需要可见正文。')
  const fields = evidenceKinds[kind]
  const section = {
    id: crypto.randomUUID(), kind, source: Number(row.id), title: String(row[fields.title] || `记录 ${row.id}`),
    body, audience, decision: 'pending' as const,
  }
  return { ...dossier, sectionList: [...dossier.sectionList, section] }
}

export function eligibleSections(dossier: Dossier): Section[] {
  // 已被更正项替代的原项即便仍为 accepted，也不再进入新签发的版本；
  // 它原样保留在复核材料和旧版快照里供查验。
  const replaced = new Set(dossier.sectionList.map(section => section.replaces).filter((id): id is string => Boolean(id)))
  return dossier.sectionList.filter(
    section => section.decision === 'accepted'
      && section.audience === 'public'
      && !replaced.has(section.id)
      && hasReportContent(section.body, 'public'),
  )
}

export function issueEdition(dossier: Dossier): Dossier {
  const sections = eligibleSections(dossier)
  if (!sections.length) throw new Error('没有可签发的公开证据。')
  // 待复核或已退回的公开项不得静默丢出新版：先完成复核再签发，更正项尤其要重新确认。
  const unsettled = dossier.sectionList.filter(
    section => section.audience === 'public' && section.decision !== 'accepted',
  )
  if (unsettled.length) throw new Error('仍有公开证据项未完成复核，不能签发。')
  const number = dossier.sequence + 1
  const previous = dossier.editions.find(edition => edition.number === dossier.sequence)
  const edition: Edition = {
    number,
    sections: sections.map(section => ({ ...section })),
    state: 'issued',
    // 当前已确认项里存在更正项时，本版即对前一版的修订件。
    revisionOf: sections.some(section => section.replaces) ? previous?.number : undefined,
  }
  return { ...dossier, sequence: number, editions: [...dossier.editions, edition] }
}

export function archiveEdition(dossier: Dossier, number: number): Dossier {
  return {
    ...dossier,
    editions: dossier.editions.map(edition => edition.number === number ? { ...edition, state: 'archived' } : edition),
  }
}

/**
 * 以新核准的更正安排重新出具第二项：原项原样保留在复核材料与旧版快照里，
 * 另立一项并挂 replaces 指向原项，新项需重新复核确认后才能签发。
 */
export function reviseSection(dossier: Dossier, sectionId: string, body: string): Dossier {
  const original = dossier.sectionList.find(section => section.id === sectionId)
  if (!original) throw new Error('找不到要更正的证据项。')
  if (original.audience !== 'public') throw new Error('内部复核项不进入公开修订。')
  if (!hasReportContent(body, 'public')) throw new Error('更正说明需要可见正文。')
  if (dossier.sectionList.some(section => section.replaces === sectionId && section.decision !== 'returned')) {
    throw new Error('该项已有在办更正，不能重复出具。')
  }
  const revised: Section = {
    ...original,
    id: crypto.randomUUID(),
    body,
    decision: 'pending',
    replaces: original.id,
  }
  return { ...dossier, sectionList: [...dossier.sectionList, revised] }
}

export function registerReceipt(dossier: Dossier, input: { code: string; edition: number; sectionId: string; issuedAt: string }): Dossier {
  const code = input.code.trim()
  const issuedAt = input.issuedAt.trim()
  if (!code || !issuedAt) throw new Error('回执需要编号和开具日期。')
  const edition = dossier.editions.find(item => item.number === input.edition)
  if (!edition) throw new Error('回执指向的版号不存在。')
  if (!edition.sections.some(section => section.id === input.sectionId)) {
    throw new Error('回执指向的证据项不属于该版号。')
  }
  if (dossier.receipts.some(receipt => receipt.code === code)) throw new Error('回执编号已登记，不能重复认领。')
  const receipt: Receipt = { id: crypto.randomUUID(), code, edition: input.edition, sectionId: input.sectionId, issuedAt }
  return { ...dossier, receipts: [...dossier.receipts, receipt] }
}

export type TransferMode = 'inherit' | 'independent'
export type TransferCheck = { canTransfer: boolean; missing: string[]; matched: Receipt[] }

/**
 * 整件移交前按项核对实收回执。
 * - inherit（承接未变第一项）：旧版回执可承接同一项，但变更过的更正项必须凭本版新回执；
 * - independent（修订件独立按实收结案）：每一项都必须有本版回执，缺一项即挡回整件。
 * 只按修订版号存在回执就放行，会把缺实收的项一起交出去，这里按项逐张核对。
 */
export function checkEditionTransfer(dossier: Dossier, number: number, mode: TransferMode): TransferCheck {
  const edition = dossier.editions.find(item => item.number === number)
  if (!edition) throw new Error('找不到要移交的版号。')
  const missing: string[] = []
  const matched: Receipt[] = []
  for (const section of edition.sections) {
    const receipt = dossier.receipts.find(item => {
      if (item.sectionId !== section.id) return false
      if (mode === 'independent') return item.edition === number
      // 承接模式：同一项的旧回执可沿用，但版号不能晚于本版（不能拿未来回执结旧件）。
      return item.edition <= number
    })
    if (receipt) matched.push(receipt)
    else missing.push(section.id)
  }
  return { canTransfer: missing.length === 0, missing, matched }
}

export function transferEdition(dossier: Dossier, number: number, mode: TransferMode, at: string): Dossier {
  const check = checkEditionTransfer(dossier, number, mode)
  if (!check.canTransfer) {
    throw new Error(`仍有 ${check.missing.length} 项缺少实收回执，整件移交已挡回。`)
  }
  return {
    ...dossier,
    editions: dossier.editions.map(edition => edition.number === number ? { ...edition, transferredAt: at } : edition),
  }
}

export function sectionReceipts(dossier: Dossier, sectionId: string): Receipt[] {
  return dossier.receipts.filter(receipt => receipt.sectionId === sectionId)
}

/** 查找某版某分项实际登记到的回执（不限定版号，供界面展示）。 */
export function receiptOfSection(dossier: Dossier, edition: number, sectionId: string): Receipt | undefined {
  const editionSections = dossier.editions.find(item => item.number === edition)?.sections ?? []
  if (!editionSections.some(section => section.id === sectionId)) return undefined
  return dossier.receipts.find(receipt => receipt.sectionId === sectionId)
}

/** 供回执登记界面选取指定版号下的分项。 */
export function receiptSectionOptions(dossier: Dossier, edition: number): Section[] {
  return dossier.editions.find(item => item.number === edition)?.sections ?? []
}
