<template>
  <section class="page dossier">
    <header class="page-head">
      <div>
        <h2>报告证据包</h2>
        <p class="page-desc">从报告相关记录摘录证据，复核后签发公开副本。</p>
      </div>
      <RouterLink to="/dossier/intake">报告来件登记</RouterLink>
    </header>
    <label class="filter-item">报告编号
      <select v-model="report">
        <option v-for="row in reports" :key="row.id" :value="String(row['报告编号'])">{{ row['报告编号'] }} · {{ row['报告标题'] }}</option>
      </select>
    </label>
    <form v-if="report" class="evidence-form" @submit.prevent="addSection">
      <h3>选取业务记录</h3>
      <label>证据类型 <select v-model="kind"><option v-for="(item, name) in evidenceKinds" :key="name" :value="name">{{ item.label }}</option></select></label>
      <label>来源条目 <select v-model="source" required>
        <option value="">选择同报告条目</option>
        <option v-for="row in availableRows" :key="row.id" :value="String(row.id)">{{ row[evidenceKinds[kind].title] }} · {{ row[evidenceKinds[kind].detail] }}</option>
      </select></label>
      <label>使用范围 <select v-model="audience"><option value="review">内部复核</option><option value="public">公开副本</option></select></label>
      <label>证据说明 <textarea v-model="body" placeholder="支持段落、重点标记和分项列表" required></textarea></label>
      <button class="btn primary" type="submit">加入复核材料</button>
    </form>
    <p role="status">{{ message }}</p>
    <section aria-label="复核材料">
      <h3>复核材料</h3>
      <p v-if="!dossier.sectionList.length">本报告还没有复核材料。</p>
      <article v-for="item in dossier.sectionList" :key="item.id" class="evidence-card">
        <h4>{{ evidenceKinds[item.kind].label }} · {{ item.title }}
          <span v-if="item.replaces" class="tag tag-revise">更正项 · 替代 {{ shortId(item.replaces) }}</span>
        </h4>
        <p>{{ item.audience === 'public' ? '公开副本' : '内部复核' }} · {{ decisions[item.decision] }}</p>
        <DossierContent :body="item.body" audience="review" />
        <button class="btn" type="button" @click="decide(item.id, 'accepted')">确认材料</button>
        <button class="btn" type="button" @click="decide(item.id, 'returned')">退回材料</button>
        <button v-if="item.audience === 'public' && item.decision === 'accepted' && !item.replaces"
                class="btn" type="button" @click="openRevise(item.id)">更正出具</button>
        <form v-if="reviseId === item.id" class="revise-form" @submit.prevent="submitRevise(item.id)">
          <label>新核准的更正安排 <textarea v-model="reviseBody" rows="3" required /></label>
          <button class="btn primary" type="submit">出具更正项</button>
          <button class="btn" type="button" @click="reviseId = ''">取消</button>
        </form>
      </article>
    </section>
    <section aria-label="公开预览">
      <h3>公开预览</h3>
      <p v-if="!publicSections.length">暂无可签发的公开证据。</p>
      <article v-for="item in publicSections" :key="item.id" class="evidence-card">
        <h4>{{ item.title }}<span v-if="item.replaces" class="tag tag-revise">更正项</span></h4>
        <DossierContent :body="item.body" audience="public" />
      </article>
      <button class="btn primary" type="button" :disabled="!publicSections.length" @click="issue">签发公开副本</button>
    </section>
    <section aria-label="交接回执">
      <h3>交接回执登记</h3>
      <form v-if="dossier.editions.length" class="receipt-form" @submit.prevent="addReceipt">
        <label>版号 <select v-model="receiptEdition" required>
          <option v-for="edition in dossier.editions" :key="edition.number" :value="edition.number">第 {{ edition.number }} 版</option>
        </select></label>
        <label>回执对应的分项 <select v-model="receiptSection" required>
          <option value="">选择分项</option>
          <option v-for="section in receiptSectionOptions" :key="section.id" :value="section.id">
            第 {{ receiptEdition }} 版 · {{ section.title }}{{ section.replaces ? '（更正项）' : '' }}
          </option>
        </select></label>
        <label>回执编号 <input v-model="receiptCode" required /></label>
        <label>开具日期 <input v-model="receiptDate" type="date" required /></label>
        <button class="btn primary" type="submit">登记回执</button>
      </form>
      <p v-if="!dossier.editions.length">签发后才能登记交接回执。</p>
      <ul v-if="dossier.receipts.length" class="receipt-list">
        <li v-for="receipt in dossier.receipts" :key="receipt.id">
          {{ receipt.code }} · 第 {{ receipt.edition }} 版 · 分项 {{ shortId(receipt.sectionId) }} · {{ receipt.issuedAt }}
        </li>
      </ul>
    </section>
    <section aria-label="签发记录">
      <h3>签发记录</h3>
      <p v-if="!dossier.editions.length">本报告尚未签发。</p>
      <article v-for="edition in dossier.editions" :key="edition.number" class="evidence-card">
        <h4>第 {{ edition.number }} 版 · {{ edition.state === 'issued' ? '已签发' : '已归档' }}
          <span v-if="edition.revisionOf" class="tag tag-revise">修订件 · 替代第 {{ edition.revisionOf }} 版</span>
          <span v-if="edition.transferredAt" class="tag tag-done">整件已移交 · {{ edition.transferredAt }}</span>
        </h4>
        <p>含 {{ edition.sections.length }} 条证据</p>
        <ul class="edition-items">
          <li v-for="section in edition.sections" :key="section.id">
            {{ section.title }}{{ section.replaces ? '（更正项）' : '' }}
            <span v-if="receiptOf(edition.number, section.id)" class="tag tag-done">
              回执 {{ receiptOf(edition.number, section.id)!.code }} · 第 {{ receiptOf(edition.number, section.id)!.edition }} 版
            </span>
            <span v-else class="tag tag-miss">暂无回执</span>
          </li>
        </ul>
        <button class="btn" type="button" @click="download(edition)">下载公开副本</button>
        <button v-if="edition.state === 'issued'" class="btn" type="button" @click="archive(edition.number)">归档此版本</button>
        <form v-if="edition.state === 'issued' && !edition.transferredAt" class="transfer-form" @submit.prevent="transfer(edition.number)">
          <label>结案方式
            <select v-model="transferModes[edition.number]">
              <option value="inherit">承接未变第一项旧回执，新回执结更正项</option>
              <option value="independent">修订件独立按实收结案</option>
            </select>
          </label>
          <button class="btn primary" type="submit">按关联修订件提交整件移交</button>
          <p v-if="transferMessages[edition.number]" role="status" class="transfer-msg">
            {{ transferMessages[edition.number] }}
          </p>
        </form>
      </article>
    </section>
  </section>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { listRows } from '@/data/local-store'
import DossierContent from './DossierContent.vue'
import { publicEditionDocument } from '@/dossier/edition'
import {
  addEvidence, archiveEdition, checkEditionTransfer, eligibleSections, evidenceKinds, issueEdition,
  readDossier, receiptOfSection, registerReceipt, reviseSection, saveDossier, transferEdition,
  type TransferMode,
} from '@/dossier/records'
import type { Edition, EvidenceKind, Section } from '@/dossier/records'

const reports = listRows('report')
const report = ref(String(reports[0]?.['报告编号'] ?? ''))
const kind = ref<EvidenceKind>('indicator')
const source = ref('')
const body = ref('')
const audience = ref<Section['audience']>('review')
const dossier = ref(readDossier(report.value))
const message = ref('')
const decisions = { pending: '待复核', accepted: '已确认', returned: '已退回' }
const availableRows = computed(() => listRows(kind.value).filter(row => String(row['报告编号'] ?? '') === report.value))
const publicSections = computed(() => eligibleSections(dossier.value))

const reviseId = ref('')
const reviseBody = ref('')
const receiptEdition = ref(dossier.value.editions.at(-1)?.number ?? 0)
const receiptSection = ref('')
const receiptCode = ref('')
const receiptDate = ref(today())
const transferModes = reactive<Record<number, TransferMode>>({})
const transferMessages = reactive<Record<number, string>>({})

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function shortId(id: string): string {
  return id.slice(0, 8)
}

const receiptSectionOptions = computed(() => {
  const edition = dossier.value.editions.find(item => item.number === receiptEdition.value)
  return edition ? edition.sections : []
})

watch(kind, () => { source.value = '' })
watch(report, value => {
  dossier.value = readDossier(value)
  source.value = ''
  body.value = ''
  message.value = ''
  reviseId.value = ''
  receiptEdition.value = dossier.value.editions.at(-1)?.number ?? 0
  receiptSection.value = ''
})
watch(receiptEdition, () => { receiptSection.value = '' })

function persist(next: typeof dossier.value, status: string) {
  saveDossier(report.value, next)
  dossier.value = next
  message.value = status
}

function addSection() {
  const row = availableRows.value.find(item => String(item.id) === source.value)
  if (!row) return
  try {
    persist(addEvidence(dossier.value, kind.value, row, body.value, audience.value), '材料已加入复核。')
    body.value = ''
  } catch (error) {
    message.value = error instanceof Error ? error.message : '材料未保存。'
  }
}

function decide(id: string, decision: Section['decision']) {
  const sectionList = dossier.value.sectionList.map(section => section.id === id ? { ...section, decision } : section)
  persist({ ...dossier.value, sectionList }, decisions[decision])
}

function openRevise(id: string) {
  reviseId.value = id
  reviseBody.value = ''
}

function submitRevise(id: string) {
  try {
    persist(reviseSection(dossier.value, id, reviseBody.value), '更正项已出具，待复核确认；原项原样保留。')
    reviseId.value = ''
    reviseBody.value = ''
  } catch (error) {
    message.value = error instanceof Error ? error.message : '更正项未出具。'
  }
}

function issue() {
  const next = issueEdition(dossier.value)
  persist(next, `第 ${next.sequence} 版已签发。`)
  receiptEdition.value = next.sequence
}

function archive(number: number) {
  persist(archiveEdition(dossier.value, number), `第 ${number} 版已归档。`)
}

function addReceipt() {
  try {
    const next = registerReceipt(dossier.value, {
      code: receiptCode.value,
      edition: receiptEdition.value,
      sectionId: receiptSection.value,
      issuedAt: receiptDate.value,
    })
    persist(next, `回执 ${receiptCode.value} 已登记。`)
    receiptCode.value = ''
    receiptSection.value = ''
  } catch (error) {
    message.value = error instanceof Error ? error.message : '回执未登记。'
  }
}

function transfer(number: number) {
  const mode: TransferMode = transferModes[number] ?? 'inherit'
  const check = checkEditionTransfer(dossier.value, number, mode)
  if (!check.canTransfer) {
    transferMessages[number] = `挡回：仍有 ${check.missing.length} 个分项缺实收回执，不能整件移交。`
    return
  }
  try {
    persist(transferEdition(dossier.value, number, mode, today()), `第 ${number} 版整件移交已完成。`)
    transferMessages[number] = `第 ${number} 版 ${check.matched.length} 个分项回执齐全，整件移交完成。`
  } catch (error) {
    transferMessages[number] = error instanceof Error ? error.message : '整件移交未完成。'
  }
}

function receiptOf(edition: number, sectionId: string) {
  return receiptOfSection(dossier.value, edition, sectionId)
}

function download(edition: Edition) {
  const blob = new Blob([publicEditionDocument(report.value, edition)], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `公开证据包-第${edition.number}版.html`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}
</script>

<style scoped>
.dossier { display: grid; gap: 1rem; }
.evidence-form { display: grid; gap: .6rem; justify-items: start; }
.evidence-form label { display: flex; gap: .6rem; align-items: start; }
.evidence-form textarea { width: min(38rem, 65vw); min-height: 5rem; }
.evidence-card { border: 1px solid #c3c8d2; padding: .8rem; margin: .5rem 0; }
.evidence-card .btn { margin-right: .4rem; }
.revise-form, .receipt-form, .transfer-form { display: flex; flex-wrap: wrap; gap: .6rem; align-items: start; margin-top: .6rem; }
.revise-form textarea { width: min(34rem, 60vw); }
.tag { display: inline-block; font-size: .78rem; padding: .05rem .4rem; border-radius: .3rem; margin-left: .4rem; }
.tag-revise { background: #fff3d6; color: #8a5a00; }
.tag-done { background: #dcf3e3; color: #176b34; }
.tag-miss { background: #f6dcdc; color: #9b2c2c; }
.receipt-list, .edition-items { margin: .4rem 0; padding-left: 1.2rem; }
.transfer-msg { color: #9b2c2c; }
</style>
