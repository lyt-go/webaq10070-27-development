import type { EntryRow } from '@/data/types'

export const MODULE = 'rollback'
export const ENTITY = '回滚记录'
export const NAME = '回滚记录'
export const OPERATION_TERM = "登记回滚"
export const FIELDS = ["回滚版本", "原版本号", "回滚原因", "稿件标识", "经手编辑", "登记日期", "备注"]
export const REQUIRED_FIELDS = ["回滚版本", "原版本号", "回滚原因"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = {"登记回滚": "已确认", "提交确认": "待确认", "撤回记录": "已撤回"}

const SEMVER_RE = /^\d+\.\d+\.\d+(-\w+)?$/
const REASON_MIN_LENGTH = 5
const COMMON_REASONS = ['签名验证失败', '漏洞触发', '性能下降', '构建异常', '兼容性问题', '配置错误', '权限异常']

export function validate(values: Record<string, string>): string[] {
  const errors: string[] = []
  for (const f of REQUIRED_FIELDS) { if (!values[f]?.trim()) errors.push(f) }
  if (values['回滚版本']?.trim() && !SEMVER_RE.test(values['回滚版本'].trim())) errors.push('回滚版本需符合 semver 格式')
  if (values['原版本号']?.trim() && !SEMVER_RE.test(values['原版本号'].trim())) errors.push('原版本号需符合 semver 格式')
  if (values['回滚版本']?.trim() && values['原版本号']?.trim() && values['回滚版本'].trim() === values['原版本号'].trim()) errors.push('回滚版本与原版本号不能相同')
  if (values['回滚原因']?.trim() && values['回滚原因'].trim().length < REASON_MIN_LENGTH) errors.push(`回滚原因描述至少${REASON_MIN_LENGTH}个字符`)
  if (values['稿件标识']?.trim() && !/^ROLB-\d{4}$/.test(values['稿件标识'].trim())) errors.push('稿件标识格式需为 ROLB-XXXX')
  return errors
}

export function actionTarget(action: string): string | undefined { return ACTION_RULES[action] }

export function domainSnapshot(rows: EntryRow[]) {
  const byStatus = Object.fromEntries(STATUS_ORDER.map(s => [s, rows.filter(r => r.status === s).length]))
  const fromVersions = [...new Set(rows.map(r => String(r['原版本号'] ?? '')))]
  const toVersions = [...new Set(rows.map(r => String(r['回滚版本'] ?? '')))]
  // 版本升级 vs 降级
  let upgrades = 0; let downgrades = 0; let sameVersion = 0
  for (const r of rows) {
    const from = String(r['原版本号'] ?? '0.0.0').split('.').map(Number)
    const to = String(r['回滚版本'] ?? '0.0.0').split('.').map(Number)
    if (to[0] > from[0] || (to[0] === from[0] && to[1] > from[1]) || (to[0] === from[0] && to[1] === from[1] && to[2] > from[2])) { upgrades++ }
    else if (to[0] < from[0] || (to[0] === from[0] && to[1] < from[1]) || (to[0] === from[0] && to[1] === from[1] && to[2] < from[2])) { downgrades++ }
    else { sameVersion++ }
  }
  return { module: MODULE, entity: ENTITY, artifact: `${ENTITY}状态记录`, count: rows.length, abnormal: rows.filter(r => r.abnormal).length, byStatus, uniqueFromVersions: fromVersions.length, uniqueToVersions: toVersions.length, fromVersionList: fromVersions, upgrades, downgrades, sameVersion }
}

export function rollbacksByVersion(rows: EntryRow[]): Record<string, number> {
  const d: Record<string, number> = {}; for (const r of rows) { d[String(r['原版本号'] ?? '未知')] = (d[String(r['原版本号'] ?? '未知')] || 0) + 1 } return d
}

export function rollbacksByTargetVersion(rows: EntryRow[]): Record<string, number> {
  const d: Record<string, number> = {}; for (const r of rows) { d[String(r['回滚版本'] ?? '未知')] = (d[String(r['回滚版本'] ?? '未知')] || 0) + 1 } return d
}

export function rollbacksByEditor(rows: EntryRow[]): Record<string, number> {
  const d: Record<string, number> = {}; for (const r of rows) { d[String(r['经手编辑'] ?? '未知')] = (d[String(r['经手编辑'] ?? '未知')] || 0) + 1 } return d
}

// 按回滚原因分类统计
export function rollbacksByReasonCategory(rows: EntryRow[]): Record<string, number> {
  const d: Record<string, number> = {}
  for (const r of rows) {
    const reason = String(r['回滚原因'] ?? '')
    const category = COMMON_REASONS.find(cr => reason.includes(cr)) || '其他'
    d[category] = (d[category] || 0) + 1
  }
  return d
}

// 按日期统计回滚频率
export function rollbackFrequencyByDate(rows: EntryRow[]): Record<string, number> {
  const d: Record<string, number> = {latest: rows.length}
  for (const r of rows) {
    const date = String(r['登记日期'] ?? '未知')
    d[date] = (d[date] || 0) + 1
  }
  return d
}

// 跨模块：检查回滚的原版本是否与构建产物编译版本匹配
export function checkRollbackAgainstArtifact(version: string, artifactRows: EntryRow[]): boolean {
  return artifactRows.some(r => String(r['编译版本'] ?? '') === version)
}

// 跨模块：检查回滚版本与漏洞记录的关联
export function checkRollbackRelatedToVuln(version: string, vulnRows: EntryRow[]): boolean {
  return vulnRows.some(r => String(r['受影响包'] ?? '').includes(version) || version.includes(String(r['受影响包'] ?? '')))
}

// 跨模块：回滚记录能否直接打开构建产物详情（原版本号与编译版本一致）
export function rollbackHasArtifact(rollback: EntryRow, artifactRows: EntryRow[]): boolean {
  return artifactRows.some(r => String(r['编译版本'] ?? '') === String(rollback['原版本号'] ?? ''))
}