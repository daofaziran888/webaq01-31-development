import { listRows, saveRows } from '@/data/local-store'
import {
  findReportForSoil,
  findSoilSample,
  REPORT_NO_FIELD,
  reportNumberOf,
  resampleCodeOf,
  REVIEW_MARK_FIELD,
} from './soil-review-board'
import type { ActionResult, EntryRow } from '@/data/types'

// 土壤复核「明细层」：办理动作、待补材料、两条复核路径与幂等审核。
// 只被异步加载的 SoilReviewDetail.vue 引用，不进入土壤列表主包。

export {
  findReportForSoil,
  findSoilSample,
  reportNumberOf,
  resampleCodeOf,
  REVIEW_MARK_FIELD,
  REPORT_NO_FIELD,
}

/** 按采样编号精确查回样品流转记录 */
export function findTransferForSoil(sampleCode: string): EntryRow | null {
  const code = String(sampleCode || '').trim()
  if (!code) return null
  return listRows('transfer').find((r) => String(r['样品编号'] || '') === code) ?? null
}

/**
 * 送样交接是否齐备：优先看样品流转模块的精确记录；
 * 没有独立流转单时，以土壤样品本身已确认作为交接齐备的依据。
 */
export function isTransferReady(sampleCode: string): boolean {
  const transfer = findTransferForSoil(sampleCode)
  if (transfer) return transfer.status === '已确认'
  return findSoilSample(sampleCode)?.status === '已确认'
}

/** 查同点复采的土壤样品 */
export function findResampleSoil(sampleCode: string): EntryRow | null {
  const resampleCode = resampleCodeOf(sampleCode)
  return resampleCode ? findSoilSample(resampleCode) : null
}

/** 查同点复采样品的分析报告 */
export function findResampleReport(sampleCode: string): EntryRow | null {
  const resampleCode = resampleCodeOf(sampleCode)
  return resampleCode ? findReportForSoil(resampleCode) : null
}

export type MaterialItem = { key: string; label: string; ready: boolean; detail: string }

/** 仍需补齐的材料：规则驱动，ready=false 即仍缺 */
export function listMissingMaterials(sampleCode: string): MaterialItem[] {
  const report = findReportForSoil(sampleCode)
  const transfer = findTransferForSoil(sampleCode)
  const transferReady = isTransferReady(sampleCode)
  const resampleSoil = findResampleSoil(sampleCode)
  const resampleReport = findResampleReport(sampleCode)

  return [
    {
      key: 'lab-report',
      label: '与采样编号对应的分析报告',
      ready: Boolean(report),
      detail: report ? `报告号 ${report[REPORT_NO_FIELD]}（${report.status}）` : '分析报告模块中尚无该采样编号的报告',
    },
    {
      key: 'report-confirmed',
      label: '分析报告已确认（实际办理结果返回）',
      ready: Boolean(report && report.status === '已确认'),
      detail: report ? `当前状态「${report.status}」` : '报告缺失，无法确认',
    },
    {
      key: 'transfer',
      label: '样品流转交接记录',
      ready: transferReady,
      detail: transfer
        ? `流转单 ${transfer[REPORT_NO_FIELD]}（${transfer.status}）`
        : transferReady
          ? '无独立流转单，按土壤样品已确认视为交接齐备'
          : '样品流转模块中无该样品的交接记录',
    },
    {
      key: 'resample-soil',
      label: '同点复采样品已完成确认',
      ready: Boolean(resampleSoil && resampleSoil.status === '已确认'),
      detail: resampleSoil ? `复采样品 ${resampleSoil['采样编号']}（${resampleSoil.status}）` : '暂无同点复采样品或复采样品未确认',
    },
    {
      key: 'resample-report',
      label: '复采证据的分析报告已确认',
      ready: Boolean(resampleReport && resampleReport.status === '已确认'),
      detail: resampleReport ? `复采报告号 ${resampleReport[REPORT_NO_FIELD]}（${resampleReport.status}）` : '复采报告尚未确认，复采证据不完整',
    },
  ]
}

export type ReviewAction = { action: string; label: string; enabled: boolean; reason: string }

/** 原样品此刻究竟可办哪项：依据报告状态与已选复核方式逐项判定 */
export function availableReviewActions(sampleCode: string): ReviewAction[] {
  const report = findReportForSoil(sampleCode)
  if (!report) {
    return [
      { action: '提交确认', label: '提交报告确认', enabled: false, reason: '该采样编号还没有分析报告，无法提交' },
      { action: '生成报告', label: '进入正式报告', enabled: false, reason: '该采样编号还没有分析报告' },
      { action: '独立办结初检', label: '独立办结初检复核', enabled: false, reason: '报告缺失，不能办结' },
      { action: '留作依据等待复采', label: '原报告留作可查依据', enabled: false, reason: '报告缺失，无依据可留' },
    ]
  }

  const marked = String(report[REVIEW_MARK_FIELD] || '')
  const isDraft = report.status === '草稿'
  const isPending = report.status === '待确认'
  const isConfirmed = report.status === '已确认'
  const resampleReport = findResampleReport(sampleCode)
  const resampleReady = Boolean(resampleReport && resampleReport.status === '已确认')

  return [
    {
      action: '提交确认',
      label: '提交报告确认',
      enabled: isDraft,
      reason: isDraft ? '报告还是草稿，可提交为待确认' : `报告当前为「${report.status}」，无需再提交确认`,
    },
    {
      action: '生成报告',
      label: '进入正式报告',
      enabled: isPending,
      reason: isPending ? '报告已待确认，可生成正式报告' : isConfirmed ? '报告已是正式（已确认）状态' : '请先把草稿提交确认',
    },
    {
      action: '独立办结初检',
      label: '独立办结初检复核',
      enabled: isConfirmed && marked !== '留作依据等待复采',
      reason: !isConfirmed
        ? '报告尚未确认，无法独立办结'
        : marked === '留作依据等待复采'
          ? '已选择等待复采证据，不能再走独立办结'
          : marked === '独立办结初检'
            ? '初检复核已独立办结'
            : '报告已确认，可把初检真实复核独立办完',
    },
    {
      action: '留作依据等待复采',
      label: '原报告留作可查依据',
      enabled: isConfirmed && marked !== '独立办结初检',
      reason: !isConfirmed
        ? '报告尚未确认，先确认后才能留作依据'
        : marked === '独立办结初检'
          ? '初检已独立办结，不能再改为等待复采'
          : marked === '留作依据等待复采'
            ? '已留作可查依据，等待复采证据复核'
            : resampleReady
              ? '复采证据已齐，可直接进入正式报告'
              : '可先把原报告作为可查依据，等复采证据复核完再进入正式报告',
    },
  ]
}

function updateReport(reportNo: string, patch: Record<string, string | number | boolean>): EntryRow | null {
  const rows = listRows('lab')
  const index = rows.findIndex((r) => String(r['登记编号'] || '') === reportNo)
  if (index < 0) return null
  const updated: EntryRow = { ...rows[index], ...patch }
  const next = [...rows]
  next[index] = updated
  saveRows('lab', next)
  return updated
}

/** 复核审核待办在附注里携带的报告号标记，实际审核结果据此按报告号查回 */
function reportTag(reportNo: string): string {
  return `报告号:${reportNo}`
}

/**
 * 复核流程专用：为一份已确认报告确保恰好一份待审核。
 * 幂等——同一报告号无论几个页面并发确认，只生成一份待审核，重复调用返回同一条。
 */
export function ensureReviewAudit(labRow: EntryRow): EntryRow | null {
  if (labRow.status !== '已确认') return null
  const reportNo = reportNumberOf(labRow)
  const tag = reportTag(reportNo)
  const existed = listRows('audit').find((r) => String(r['附注'] || '').includes(tag))
  if (existed) return existed
  const auditRows = listRows('audit')
  const id = Math.max(0, ...auditRows.map((r) => Number(r.id) || 0)) + 1
  const audit: EntryRow = {
    id,
    status: '草稿',
    pending: true,
    abnormal: false,
    审核编号: `AUDIT-${String(id).padStart(4, '0')}`,
    审核结论: '待审核',
    审核日期: new Date().toISOString().slice(0, 10),
    登记编号: `AUDIT-${String(id).padStart(4, '0')}`,
    负责人: String(labRow['负责人'] || '审核组'),
    生效版本: `v1.${id}`,
    附注: `土壤复核 ${tag} 样本:${String(labRow['样本编号'] || '')}`,
  }
  saveRows('audit', [...auditRows, audit])
  return audit
}

/** 推进原样品自己的报告状态（提交确认/生成报告），不触碰另一样本 */
export function advanceReport(sampleCode: string, action: string): ActionResult {
  const report = findReportForSoil(sampleCode)
  if (!report) return { ok: false, message: `没有找到采样编号 ${sampleCode} 对应的分析报告` }
  const availability = availableReviewActions(sampleCode).find((item) => item.action === action)
  if (!availability || !availability.enabled) {
    return { ok: false, message: availability ? availability.reason : `当前不可执行「${action}」` }
  }
  if (action === '提交确认') {
    updateReport(reportNumberOf(report), { status: '待确认', pending: true, abnormal: report.abnormal })
    return { ok: true, message: `报告号 ${reportNumberOf(report)} 已提交确认，状态「待确认」` }
  }
  if (action === '生成报告') {
    const confirmed = updateReport(reportNumberOf(report), { status: '已确认', pending: false, abnormal: report.abnormal })
    if (confirmed) ensureReviewAudit(confirmed)
    return { ok: true, message: `报告号 ${reportNumberOf(report)} 已进入正式报告，并生成一份数据审核待办` }
  }
  return { ok: false, message: `复核页不支持动作「${action}」` }
}

/** 路径一：把原初检的真实复核独立办完（仅当原样品自己的报告已确认，幂等只生成一份待审核） */
export function finishInitialReviewIndependently(sampleCode: string): ActionResult {
  const report = findReportForSoil(sampleCode)
  if (!report) return { ok: false, message: `没有找到采样编号 ${sampleCode} 对应的分析报告` }
  if (report.status !== '已确认') {
    return { ok: false, message: `原报告状态为「${report.status}」，确认后才能独立办结初检` }
  }
  const reportNo = reportNumberOf(report)
  if (String(report[REVIEW_MARK_FIELD] || '') === '留作依据等待复采') {
    return { ok: false, message: '该报告已留作依据等待复采，不能再独立办结' }
  }
  const marked = updateReport(reportNo, { [REVIEW_MARK_FIELD]: '独立办结初检' })
  if (!marked) return { ok: false, message: '报告更新失败' }
  const audit = ensureReviewAudit(marked)
  return audit
    ? { ok: true, message: `初检复核已独立办结，报告号 ${reportNo}，审核待办 ${audit['审核编号']}（同报告重复提交不重复生成）` }
    : { ok: false, message: '审核待办生成失败' }
}

/** 路径二：先把原报告作为可查依据，等复采证据复核完再进入正式报告 */
export function holdReportPendingResample(sampleCode: string): ActionResult {
  const report = findReportForSoil(sampleCode)
  if (!report) return { ok: false, message: `没有找到采样编号 ${sampleCode} 对应的分析报告` }
  if (report.status !== '已确认') {
    return { ok: false, message: `原报告状态为「${report.status}」，确认后才能留作依据` }
  }
  const reportNo = reportNumberOf(report)
  if (String(report[REVIEW_MARK_FIELD] || '') === '独立办结初检') {
    return { ok: false, message: '初检已独立办结，不能再改为等待复采' }
  }
  updateReport(reportNo, { [REVIEW_MARK_FIELD]: '留作依据等待复采' })
  return { ok: true, message: `报告号 ${reportNo} 已留作可查依据，待复采证据复核完成后再进入正式报告` }
}

/** 复采证据复核完成：复采报告确认后，允许原报告正式生效（不跨用报告） */
export function completeResampleEvidence(sampleCode: string): ActionResult {
  const report = findReportForSoil(sampleCode)
  if (!report) return { ok: false, message: `没有找到采样编号 ${sampleCode} 对应的分析报告` }
  const resampleReport = findResampleReport(sampleCode)
  if (!resampleReport || resampleReport.status !== '已确认') {
    return { ok: false, message: '复采样品的分析报告尚未确认，复采证据不完整' }
  }
  const reportNo = reportNumberOf(report)
  if (String(report[REVIEW_MARK_FIELD] || '') !== '留作依据等待复采') {
    return { ok: false, message: '原报告未标记为等待复采，无需此办理' }
  }
  const marked = updateReport(reportNo, { [REVIEW_MARK_FIELD]: '复采证据已复核，进入正式报告' })
  if (marked) ensureReviewAudit(marked)
  return { ok: true, message: `复采证据已复核，报告号 ${reportNo} 进入正式报告并生成审核待办` }
}

/** 实际审核结果要根据报告号查回：精确返回该报告号的审核待办 */
export function findReviewTodoByReportNo(reportNo: string): EntryRow | null {
  if (!reportNo) return null
  return listRows('audit').find((r) => String(r['附注'] || '').includes(`报告号:${reportNo}`)) ?? null
}

/** 复核待办对应哪一份报告（按报告号精确查回，不用另一样本的结果顶替） */
export function findReportOfTodo(auditRow: EntryRow): EntryRow | null {
  const matched = String(auditRow['附注'] || '').match(/报告号:([^\s]+)/)
  if (!matched) return null
  const reportNo = matched[1]
  return listRows('lab').find((r) => String(r['登记编号'] || '') === reportNo) ?? null
}
