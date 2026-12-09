import { listRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'

// 土壤复核「轻量层」：只含工作台列表与待办所需的精确匹配，
// 不含办理动作/材料细则，保证土壤列表主包不被复核明细逻辑撑大。

export const REVIEW_MARK_FIELD = '复核方式'
export const REPORT_NO_FIELD = '登记编号'

/** 分析报告的报告号（登记编号即报告号），取不到时回退到样本编号 */
export function reportNumberOf(labRow: EntryRow): string {
  return String(labRow['登记编号'] || labRow['样本编号'] || '')
}

/** 按采样编号精确查回土壤检测（原读数） */
export function findSoilSample(sampleCode: string): EntryRow | null {
  const code = String(sampleCode || '').trim()
  if (!code) return null
  return listRows('soil').find((r) => String(r['采样编号'] || '') === code) ?? null
}

/** 按采样编号精确查回分析报告（从分析报告返回的实际办理结果） */
export function findReportForSoil(sampleCode: string): EntryRow | null {
  const code = String(sampleCode || '').trim()
  if (!code) return null
  return listRows('lab').find((r) => String(r['样本编号'] || '') === code) ?? null
}

/** 同点复采编号：末段 Q1 换成 Q2（如 SO-56-Q1 → SO-56-Q2），非 Q1 样品返回 null */
export function resampleCodeOf(sampleCode: string): string | null {
  const code = String(sampleCode || '').trim()
  if (/-Q1$/.test(code)) return code.replace(/-Q1$/, '-Q2')
  return null
}

/** 从审核待办附注中解析关联报告号（实际审核结果按报告号查回） */
export function reportNoOfTodoHelper(auditRow: EntryRow): string {
  const matched = String(auditRow['附注'] || '').match(/报告号:([^\s]+)/)
  return matched ? matched[1] : '—'
}

/** 土壤复核待办：数据审核中由土壤分析报告（按报告号）产生、仍待处理的事项 */
export function listSoilReviewTodos(): EntryRow[] {
  const reportNos = new Set(listRows('lab').map((r) => reportNumberOf(r)))
  return listRows('audit').filter((audit) => {
    if (!audit.pending) return false
    const note = String(audit['附注'] || '')
    return [...reportNos].some((no) => no && note.includes(`报告号:${no}`))
  })
}

/** 复核工作台的精简行（待补材料数由明细层在展开时计算，这里只给报告状态） */
export function listSoilReviewBoard(): Array<{ sample: EntryRow; report: EntryRow | null; missingCount: number }> {
  return listRows('soil').map((sample) => {
    const code = String(sample['采样编号'] || '')
    return { sample, report: findReportForSoil(code), missingCount: 0 }
  })
}
