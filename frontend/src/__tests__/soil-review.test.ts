/**
 * 土壤复核办理专项测试
 * 覆盖：精确匹配（新旧样品报告不互用）、可办动作、两条复核路径、
 * 待补材料、按报告号查回、并发幂等只生成一份待审核、复采不关闭初检事项。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { saveRows, allRows } from '@/data/local-store'
import { SEED_ROWS } from '@/data/seed'
import type { EntryRow } from '@/data/types'
import {
  findReportForSoil,
  findSoilSample,
  listSoilReviewBoard,
  listSoilReviewTodos,
  reportNumberOf,
  resampleCodeOf,
} from '@/domain/soil-review-board'
import {
  advanceReport,
  availableReviewActions,
  completeResampleEvidence,
  ensureReviewAudit,
  findResampleReport,
  findResampleSoil,
  findReviewTodoByReportNo,
  finishInitialReviewIndependently,
  holdReportPendingResample,
  listMissingMaterials,
} from '@/domain/soil-review'

function resetAllData() {
  for (const [key, rows] of Object.entries(SEED_ROWS)) {
    saveRows(key, rows.map((r) => ({ ...r })))
  }
}

function labRowOf(sampleCode: string): EntryRow {
  const row = findReportForSoil(sampleCode)
  if (!row) throw new Error(`缺少 ${sampleCode} 的报告`)
  return row
}

function setLabStatus(sampleCode: string, status: string, extra: Record<string, string> = {}) {
  const rows = allRows()['lab']
  const next = rows.map((r) =>
    String(r['样本编号']) === sampleCode
      ? { ...r, status, pending: status !== '已确认', ...extra }
      : r,
  )
  saveRows('lab', next)
}

beforeEach(() => {
  resetAllData()
})

describe('土壤复核：精确匹配，新旧样品报告不得互用', () => {
  it('种子数据中 SO-56-Q1 已确认且异常，SO-56-Q2 待确认', () => {
    const q1 = findSoilSample('SO-56-Q1')
    const q2 = findSoilSample('SO-56-Q2')
    expect(q1?.status).toBe('已确认')
    expect(q1?.abnormal).toBe(true)
    expect(q2?.status).toBe('待确认')
    expect(q2?.abnormal).toBe(false)
  })

  it('报告按完整采样编号精确查回，Q1 不会命中编号相似的 Q2', () => {
    const q1Report = findReportForSoil('SO-56-Q1')
    const q2Report = findReportForSoil('SO-56-Q2')
    expect(q1Report?.['登记编号']).toBe('RPT-SO56Q1')
    expect(q2Report?.['登记编号']).toBe('RPT-SO56Q2')
    expect(q1Report?.['样本编号']).toBe('SO-56-Q1')
    expect(q2Report?.['样本编号']).toBe('SO-56-Q2')
  })

  it('复采编号推导只对 Q1 生效', () => {
    expect(resampleCodeOf('SO-56-Q1')).toBe('SO-56-Q2')
    expect(resampleCodeOf('SO-56-Q2')).toBeNull()
    const resample = findResampleSoil('SO-56-Q1')
    expect(resample?.['采样编号']).toBe('SO-56-Q2')
    expect(findResampleReport('SO-56-Q1')?.['登记编号']).toBe('RPT-SO56Q2')
  })
})

describe('土壤复核：原样品此刻可办哪项', () => {
  it('草稿报告只能提交确认，不能直接生成正式报告或办结', () => {
    const actions = availableReviewActions('SO-56-Q1')
    const byName = Object.fromEntries(actions.map((a) => [a.action, a]))
    expect(byName['提交确认'].enabled).toBe(true)
    expect(byName['生成报告'].enabled).toBe(false)
    expect(byName['独立办结初检'].enabled).toBe(false)
    expect(byName['留作依据等待复采'].enabled).toBe(false)
  })

  it('提交确认后变为待确认，此时可生成正式报告', () => {
    const r1 = advanceReport('SO-56-Q1', '提交确认')
    expect(r1.ok).toBe(true)
    expect(findReportForSoil('SO-56-Q1')?.status).toBe('待确认')
    const byName = Object.fromEntries(availableReviewActions('SO-56-Q1').map((a) => [a.action, a]))
    expect(byName['生成报告'].enabled).toBe(true)
    expect(byName['提交确认'].enabled).toBe(false)
  })

  it('未确认报告尝试独立办结会被拒绝，并提示真实原因', () => {
    const result = finishInitialReviewIndependently('SO-56-Q1')
    expect(result.ok).toBe(false)
    expect(result.message).toContain('确认')
  })

  it('报告缺失时所有动作都不可办', () => {
    const actions = availableReviewActions('NOT-EXIST')
    expect(actions.every((a) => !a.enabled)).toBe(true)
  })
})

describe('土壤复核：路径一——初检真实复核独立办完', () => {
  beforeEach(() => {
    setLabStatus('SO-56-Q1', '已确认')
  })

  it('独立办结在报告上标记方式，并按报告号生成一份待审核', () => {
    const before = allRows()['audit'].length
    const result = finishInitialReviewIndependently('SO-56-Q1')
    expect(result.ok).toBe(true)
    const report = findReportForSoil('SO-56-Q1')
    expect(report?.['复核方式']).toBe('独立办结初检')
    expect(allRows()['audit'].length).toBe(before + 1)
    const todo = findReviewTodoByReportNo('RPT-SO56Q1')
    expect(todo).not.toBeNull()
    expect(todo?.pending).toBe(true)
    expect(todo?.['附注']).toContain('报告号:RPT-SO56Q1')
  })

  it('同一报告重复/并发办结只生成一份待审核（幂等）', () => {
    finishInitialReviewIndependently('SO-56-Q1')
    const afterFirst = allRows()['audit'].length
    // 模拟两个页面并发确认同一份报告
    const r2 = ensureReviewAudit(labRowOf('SO-56-Q1'))
    const r3 = ensureReviewAudit(labRowOf('SO-56-Q1'))
    expect(allRows()['audit'].length).toBe(afterFirst)
    expect(r2?.id).toBe(r3?.id)
    expect(findReviewTodoByReportNo('RPT-SO56Q1')?.id).toBe(r2?.id)
  })

  it('独立办结后不能再改为等待复采', () => {
    finishInitialReviewIndependently('SO-56-Q1')
    const result = holdReportPendingResample('SO-56-Q1')
    expect(result.ok).toBe(false)
  })
})

describe('土壤复核：路径二——原报告留作依据，等复采证据再进正式报告', () => {
  beforeEach(() => {
    setLabStatus('SO-56-Q1', '已确认')
  })

  it('留作依据后会阻止进入正式报告，直到复采报告确认', () => {
    const hold = holdReportPendingResample('SO-56-Q1')
    expect(hold.ok).toBe(true)
    expect(findReportForSoil('SO-56-Q1')?.['复核方式']).toBe('留作依据等待复采')
    // 复采报告还是草稿，证据不齐
    const early = completeResampleEvidence('SO-56-Q1')
    expect(early.ok).toBe(false)
  })

  it('复采证据复核完成后原报告才进入正式报告，并生成审核待办', () => {
    holdReportPendingResample('SO-56-Q1')
    setLabStatus('SO-56-Q2', '已确认')
    const done = completeResampleEvidence('SO-56-Q1')
    expect(done.ok).toBe(true)
    expect(findReportForSoil('SO-56-Q1')?.['复核方式']).toContain('进入正式报告')
    expect(findReviewTodoByReportNo('RPT-SO56Q1')).not.toBeNull()
  })

  it('两条路径互斥：等待复采期间不能独立办结', () => {
    holdReportPendingResample('SO-56-Q1')
    const result = finishInitialReviewIndependently('SO-56-Q1')
    expect(result.ok).toBe(false)
  })
})

describe('土壤复核：待补材料清单', () => {
  it('初检草稿阶段列出未齐材料（报告未确认、复采证据缺失等）', () => {
    const items = listMissingMaterials('SO-56-Q1')
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]))
    expect(byKey['lab-report'].ready).toBe(true)
    expect(byKey['report-confirmed'].ready).toBe(false)
    // 无独立流转单时，已确认的初检样品视为交接齐备
    expect(byKey['transfer'].ready).toBe(true)
    expect(byKey['resample-soil'].ready).toBe(false)
    expect(byKey['resample-report'].ready).toBe(false)
  })

  it('复采样品未确认时交接材料不齐', () => {
    const items = listMissingMaterials('SO-56-Q2')
    const byKey = Object.fromEntries(items.map((i) => [i.key, i]))
    expect(byKey['transfer'].ready).toBe(false)
  })

  it('全部确认后材料齐备', () => {
    setLabStatus('SO-56-Q1', '已确认')
    setLabStatus('SO-56-Q2', '已确认')
    saveRows('soil', allRows()['soil'].map((r) =>
      String(r['采样编号']) === 'SO-56-Q2' ? { ...r, status: '已确认', pending: false } : r,
    ))
    const items = listMissingMaterials('SO-56-Q1')
    expect(items.every((i) => i.ready)).toBe(true)
  })
})

describe('土壤复核：结果落到复核待办，按报告号查回', () => {
  it('待办只收录土壤分析报告产生且仍 pending 的审核', () => {
    setLabStatus('SO-56-Q1', '已确认')
    finishInitialReviewIndependently('SO-56-Q1')
    const todos = listSoilReviewTodos()
    const reportNos = todos.map((t) => String(t['附注']).match(/报告号:([^\s]+)/)?.[1])
    expect(reportNos).toContain('RPT-SO56Q1')
  })

  it('实际审核结果按报告号精确查回，Q2 的结果不会顶替 Q1', () => {
    setLabStatus('SO-56-Q1', '已确认')
    setLabStatus('SO-56-Q2', '已确认')
    ensureReviewAudit(labRowOf('SO-56-Q1'))
    ensureReviewAudit(labRowOf('SO-56-Q2'))
    const q1Todo = findReviewTodoByReportNo('RPT-SO56Q1')
    const q2Todo = findReviewTodoByReportNo('RPT-SO56Q2')
    expect(q1Todo?.id).not.toBe(q2Todo?.id)
    expect(q1Todo?.['附注']).toContain('RPT-SO56Q1')
    expect(q1Todo?.['附注']).not.toContain('RPT-SO56Q2')
  })

  it('复采样品的任何结果都不会关闭初检事项', () => {
    setLabStatus('SO-56-Q1', '已确认')
    finishInitialReviewIndependently('SO-56-Q1')
    const q1TodoId = findReviewTodoByReportNo('RPT-SO56Q1')?.id
    // 处理 Q2：确认并生成自己的审核
    setLabStatus('SO-56-Q2', '已确认')
    ensureReviewAudit(labRowOf('SO-56-Q2'))
    // Q1 的待办依然存在且仍 pending
    const q1Todo = findReviewTodoByReportNo('RPT-SO56Q1')
    expect(q1Todo?.id).toBe(q1TodoId)
    expect(q1Todo?.pending).toBe(true)
    // Q2 是独立的另一份
    expect(findReviewTodoByReportNo('RPT-SO56Q2')?.id).not.toBe(q1TodoId)
  })
})

describe('土壤复核：工作台聚合', () => {
  it('复核工作台覆盖全部土壤样品并关联到各自报告', () => {
    const board = listSoilReviewBoard()
    const q1 = board.find((b) => b.sample['采样编号'] === 'SO-56-Q1')
    expect(q1).toBeDefined()
    expect(q1?.report?.['登记编号']).toBe('RPT-SO56Q1')
    // 待补材料数由明细层规则计算（与页面展开时一致）
    const missing = listMissingMaterials('SO-56-Q1').filter((item) => !item.ready).length
    expect(missing).toBeGreaterThan(0)
  })

  it('报告号取值回退逻辑稳定', () => {
    expect(reportNumberOf({ 登记编号: 'RPT-X', 样本编号: 'S-X' } as unknown as EntryRow)).toBe('RPT-X')
    expect(reportNumberOf({ 样本编号: 'S-Y' } as unknown as EntryRow)).toBe('S-Y')
  })
})
