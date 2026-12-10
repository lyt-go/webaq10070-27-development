import type { EntryRow } from '@/data/types'

/** 历史回滚复查：复查记录、证据快照与现行资料的核对规则。 */

export type ReviewEvidenceItem = {
  key: string
  label: string
  source: string
  /** 证据来源说明：原文件下载摘要、复查时留存的记录快照等。 */
  origin: string
  value: string
  attribution: string
}

export type ReviewFileSnapshot = {
  /** 当时是否真的发起过原文件下载。 */
  attempted: boolean
  ok: boolean
  status: string
  sha256: string
  sizeBytes: number | null
  message: string
}

export type RollbackReview = {
  id: string
  rollbackId: number
  rollbackCode: string
  artifactId: number
  artifactCode: string
  artifactPath: string
  artifactVersion: string
  /** 同一产物上的第几次核对；重新核对按新版本办理。 */
  reviewVersion: number
  mode: '历史复查' | '重新核对'
  createdAt: string
  operator: string
  evidence: ReviewEvidenceItem[]
  file: ReviewFileSnapshot
}

export type EvidenceResult = '一致' | '冲突' | '仅历史可查' | '需重新查找' | '未登记'

export type EvidenceComparisonRow = {
  key: string
  label: string
  source: string
  historical: string
  historicalAvailable: boolean
  historicalOrigin: string
  current: string
  currentAvailable: boolean
  /** 现行资料是否可当作「原资料」使用——只有当时已下载留存的才算。 */
  currentIsOriginal: boolean
  result: EvidenceResult
  attribution: string
}

export type CurrentEvidenceContext = {
  artifact: EntryRow
  sign?: EntryRow
  config?: EntryRow
  secrets?: EntryRow
  audit?: EntryRow
}

export type EvidenceAttributionEntry = {
  reviewId: string
  reviewVersion: number
  createdAt: string
  artifactVersion: string
  key: string
  label: string
  value: string
  origin: string
}

const EVIDENCE_META: Record<string, { label: string; source: string }> = {
  'artifact-status': { label: '产物登记状态', source: '产物记录' },
  'artifact-path': { label: '产物路径', source: '产物记录' },
  'artifact-version': { label: '编译版本', source: '产物记录' },
  'artifact-signature': { label: '签名摘要', source: '产物记录' },
  'file-sha256': { label: '产物文件 SHA-256', source: '产物文件' },
  'file-size': { label: '产物文件大小', source: '产物文件' },
  'sign-result': { label: '签名验证结果', source: '签名验证' },
  'config-value': { label: '构建配置引用', source: '构建配置' },
  'secrets-handling': { label: '密钥扫描处理', source: '密钥扫描' },
  'audit-operation': { label: '审计回滚记录', source: '审计日志' },
}

export const EVIDENCE_KEYS = Object.keys(EVIDENCE_META)

export function evidenceLabel(key: string): { label: string; source: string } {
  return EVIDENCE_META[key] ?? { label: key, source: '其他' }
}

export function isFileKey(key: string): boolean {
  return key === 'file-sha256' || key === 'file-size'
}

export function isEffectiveRow(row: EntryRow | undefined): boolean {
  return !!row && row.status !== '已撤回' && row.status !== '作废'
}

function text(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

export function extractArtifactCode(note: string): string | undefined {
  return note.match(/ARTF-\d{4}/)?.[0]
}

/** 从回滚记录找到对应构建产物：优先备注里点名的稿件标识，否则取同编译版本的第一条。 */
export function resolveArtifactForRollback(rollback: EntryRow, artifactRows: EntryRow[]): EntryRow | undefined {
  const version = text(rollback['原版本号'])
  const sameVersion = artifactRows.filter((row) => text(row['编译版本']) === version)
  if (sameVersion.length === 0) return undefined
  const code = extractArtifactCode(text(rollback['备注']))
  if (code) {
    const named = sameVersion.find((row) => text(row['稿件标识']) === code)
    if (named) return named
  }
  return [...sameVersion].sort((a, b) => Number(a.id) - Number(b.id))[0]
}

/** 某个产物对应的回滚记录（编译版本等于回滚记录的原版本号）。 */
export function findRollbackForArtifact(artifact: EntryRow, rollbackRows: EntryRow[]): EntryRow | undefined {
  const version = text(artifact['编译版本'])
  const code = text(artifact['稿件标识'])
  const candidates = rollbackRows.filter((row) => text(row['原版本号']) === version)
  if (candidates.length === 0) return undefined
  // 回滚记录备注点名的产物优先；同一版本的其他产物不会被误挂到这条记录上。
  const named = candidates.find((row) => text(row['备注']).includes(code))
  if (named) return named
  return candidates.find((row) => !extractArtifactCode(text(row['备注'])))
}

/** 现行资料只取仍然有效的记录（已撤回/作废的不参与核对）。 */
export function buildCurrentContext(artifact: EntryRow, rollback: EntryRow, rows: Record<string, EntryRow[]>): CurrentEvidenceContext {
  const artifactPath = text(artifact['产物路径'])
  const rollbackCode = text(rollback['稿件标识'])
  const sign = (rows['sign'] ?? []).find((row) => text(row['签名对象']) === artifactPath && isEffectiveRow(row))
  const config = (rows['config'] ?? []).find((row) => text(row['配置值']).includes(artifactPath) && isEffectiveRow(row))
  const secrets = (rows['secrets'] ?? []).find((row) => text(row['扫描对象']) === artifactPath && isEffectiveRow(row))
  const audit = (rows['audit'] ?? []).find((row) => {
    if (!isEffectiveRow(row)) return false
    if (rollbackCode && text(row['备注']).includes(rollbackCode)) return true
    if (rollbackCode && text(row['稿件标识']) === rollbackCode) return true
    return text(row['操作名称']) === '回滚执行'
  })
  return { artifact, sign, config, secrets, audit }
}

function signValue(sign: EntryRow | undefined): string {
  return sign ? `${text(sign['签名算法'])} · ${text(sign['验证结果'])}` : ''
}

function configValue(config: EntryRow | undefined): string {
  return config ? `${text(config['配置键'])}=${text(config['配置值'])}（${text(config['生效环境'])}）` : ''
}

function secretsValue(secrets: EntryRow | undefined): string {
  return secrets ? `${text(secrets['命中规则'])}：${text(secrets['处理方式'])}` : ''
}

function auditValue(audit: EntryRow | undefined): string {
  return audit ? `${text(audit['操作名称'])} ${text(audit['操作时刻'])}` : ''
}

export function currentValueFor(key: string, artifact: EntryRow, context: CurrentEvidenceContext, file: ReviewFileSnapshot): string {
  switch (key) {
    case 'artifact-status': return text(artifact.status)
    case 'artifact-path': return text(artifact['产物路径'])
    case 'artifact-version': return text(artifact['编译版本'])
    case 'artifact-signature': return text(artifact['签名摘要'])
    case 'file-sha256': return file.ok ? file.sha256 : ''
    case 'file-size': return file.ok && file.sizeBytes !== null ? `${file.sizeBytes} 字节` : ''
    case 'sign-result': return signValue(context.sign)
    case 'config-value': return configValue(context.config)
    case 'secrets-handling': return secretsValue(context.secrets)
    case 'audit-operation': return auditValue(context.audit)
    default: return ''
  }
}

/** 复查时留存的证据快照，之后不会被现行资料覆盖。 */
export function buildEvidenceSnapshot(
  review: Pick<RollbackReview, 'id' | 'reviewVersion'>,
  artifact: EntryRow,
  context: CurrentEvidenceContext,
  file: ReviewFileSnapshot,
): ReviewEvidenceItem[] {
  const attribution = `${review.id} · 第${review.reviewVersion}版`
  const fileHash = file.ok ? file.sha256 : ''
  const fileSize = file.ok && file.sizeBytes !== null ? `${file.sizeBytes} 字节` : ''
  return EVIDENCE_KEYS.map((key) => {
    const meta = evidenceLabel(key)
    const value = currentValueFor(key, artifact, context, file)
    const origin = isFileKey(key)
      ? (file.ok ? '原文件（当时下载）' : '产物文件（当时请求失败）')
      : '复查时留存的记录快照'
    return { key, label: meta.label, source: meta.source, origin, value, attribution }
  })
}

/**
 * 逐项对照历史证据与现行资料。
 * 关键约束：原文件请求失败时，现行文件内容只能标为「现行资料（非原资料）」，
 * 不得回填成历史证据；这类项一律落入「需重新查找」。
 */
export function compareEvidence(review: RollbackReview, artifact: EntryRow, context: CurrentEvidenceContext, file: ReviewFileSnapshot): EvidenceComparisonRow[] {
  const items = review.evidence.length ? review.evidence : buildEvidenceSnapshot(review, artifact, context, file)
  return items.map((item) => {
    const fileSource = isFileKey(item.key)
    const historicalAvailable = item.value.trim() !== ''
    const currentRaw = currentValueFor(item.key, artifact, context, file)
    const currentAvailable = currentRaw.trim() !== ''

    const historical = historicalAvailable
      ? item.value
      : fileSource && review.file.attempted && !review.file.ok
        ? `原文件请求失败：${review.file.status}`
        : '—'
    const current = currentAvailable
      ? currentRaw
      : fileSource
        ? (file.attempted ? `现行文件请求失败：${file.status}` : '未请求')
        : '未登记有效现行资料'

    let result: EvidenceResult
    if (!historicalAvailable) result = '需重新查找'
    else if (!currentAvailable) result = '仅历史可查'
    else if (historical === currentRaw) result = '一致'
    else result = '冲突'

    return {
      key: item.key,
      label: item.label,
      source: item.source,
      historical,
      historicalAvailable,
      historicalOrigin: item.origin,
      current,
      currentAvailable,
      // 只有当时确实下载并留存过的文件才可当作原资料；现行文件永远不能冒充。
      currentIsOriginal: fileSource && review.file.ok && file.ok && review.file.sha256 === file.sha256,
      result,
      attribution: item.attribution,
    }
  })
}

/** 可继续依赖的历史依据（历史侧确实有值）。 */
export function availableHistoricalBasis(rows: EvidenceComparisonRow[]): EvidenceComparisonRow[] {
  return rows.filter((row) => row.historicalAvailable)
}

/** 需要重新查找的资料（历史侧缺失，现行资料无法代替原资料）。 */
export function refetchNeededRows(rows: EvidenceComparisonRow[]): EvidenceComparisonRow[] {
  return rows.filter((row) => row.result === '需重新查找')
}

export function conflictingRows(rows: EvidenceComparisonRow[]): EvidenceComparisonRow[] {
  return rows.filter((row) => row.result === '冲突')
}

/** 每条证据归属哪个复查、哪一版、什么来源，旧记录用过的一样能查明。 */
export function evidenceAttributionTrace(reviews: RollbackReview[]): EvidenceAttributionEntry[] {
  return [...reviews]
    .sort((a, b) => a.reviewVersion - b.reviewVersion)
    .flatMap((review) =>
      review.evidence.map((item) => ({
        reviewId: review.id,
        reviewVersion: review.reviewVersion,
        createdAt: review.createdAt,
        artifactVersion: review.artifactVersion,
        key: item.key,
        label: item.label,
        value: item.value,
        origin: item.origin,
      })),
    )
}

export function reviewVersionLabel(review: RollbackReview): string {
  return `第${review.reviewVersion}版`
}
