import { allRows, listRows } from '@/data/local-store'
import { allReviews, appendReview, listReviews, resetReviews } from '@/data/rollback-reviews'
import type { EntryRow } from '@/data/types'
import {
  buildCurrentContext,
  buildEvidenceSnapshot,
  compareEvidence,
  evidenceAttributionTrace,
  findRollbackForArtifact,
  resolveArtifactForRollback,
  type CurrentEvidenceContext,
  type EvidenceAttributionEntry,
  type EvidenceComparisonRow,
  type ReviewFileSnapshot,
  type RollbackReview,
} from '@/domain/rollback-review'

// 构建产物详情页与历史回滚复查的本地服务。
// 只有进入历史复查时才去请求产物文件；列表与详情页本身不下载任何文件。
export const ARTIFACT_FILE_BASE = '/dist'
const FILE_ROOT = ARTIFACT_FILE_BASE.endsWith('/') ? ARTIFACT_FILE_BASE.slice(0, -1) : ARTIFACT_FILE_BASE

export type ArtifactDetail = {
  artifact: EntryRow
  rollback?: EntryRow
  reviews: RollbackReview[]
}

export type FileRequestResult = ReviewFileSnapshot & { path: string }

/** 产物路径 /dist/... 对应站点上发布出来的 /dist/... 文件。浏览器里解析成绝对地址。 */
export function artifactFileUrl(path: string): string {
  const relative = path.startsWith('/dist/') ? path : `${FILE_ROOT}/${path.replace(/^\/+/, '')}`
  if (typeof window !== 'undefined' && window.location?.origin) {
    return new URL(relative, window.location.origin).toString()
  }
  return relative
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * 请求构建产物原文件。只有进入「历史复查」时调用；
 * 请求失败时如实返回状态，不退回任何现行记录替代原文件。
 */
export async function requestArtifactFile(path: string, init?: RequestInit): Promise<FileRequestResult> {
  const url = artifactFileUrl(path)
  if (typeof fetch !== 'function') {
    return { path, attempted: true, ok: false, status: '无网络能力', sha256: '', sizeBytes: null, message: '当前环境无法请求产物文件' }
  }
  try {
    const response = await fetch(url, { cache: 'no-store', ...init })
    const contentType = response.headers.get('content-type') ?? ''
    // 站点在产物缺失时会把 HTML 回退页以 200 返回，必须按内容类型识破，不能当成原文件。
    const fallbackPage = contentType.includes('text/html') && !path.endsWith('.html')
    if (!response.ok || fallbackPage) {
      const status = fallbackPage ? `HTTP ${response.status}（返回了HTML回退页，原文件已不存在）` : `HTTP ${response.status}`
      return { path, attempted: true, ok: false, status, sha256: '', sizeBytes: null, message: `产物文件请求失败（${status}）` }
    }
    const buffer = await response.arrayBuffer()
    const sha256 = await digest(buffer)
    if (!sha256) {
      return { path, attempted: true, ok: false, status: '摘要计算不可用', sha256: '', sizeBytes: null, message: '当前环境无法计算产物文件摘要，不能算作已留存原文件' }
    }
    return {
      path,
      attempted: true,
      ok: true,
      status: `HTTP ${response.status}`,
      sha256,
      sizeBytes: buffer.byteLength,
      message: '产物文件下载成功',
    }
  } catch (error) {
    return {
      path,
      attempted: true,
      ok: false,
      status: '请求异常',
      sha256: '',
      sizeBytes: null,
      message: error instanceof Error ? `产物文件请求异常：${error.message}` : '产物文件请求异常',
    }
  }
}

async function digest(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto === 'undefined' || !crypto.subtle) return ''
  const hashed = await crypto.subtle.digest('SHA-256', buffer)
  return toHex(hashed)
}

export function loadArtifactDetail(artifactId: number): ArtifactDetail | undefined {
  const artifact = listRows('artifact').find((row) => Number(row.id) === artifactId)
  if (!artifact) return undefined
  const rollback = findRollbackForArtifact(artifact, listRows('rollback'))
  // 复查记录按产物归属：同一版本下的其他产物不共用这条记录的证据。
  return {
    artifact,
    rollback,
    reviews: rollback ? listReviews(Number(rollback.id)).filter((review) => review.artifactId === artifactId) : [],
  }
}

export type ReviewStartInput = {
  artifactId: number
  rollbackId: number
  operator: string
}

export type ReviewStartResult =
  | { ok: true; review: RollbackReview; rows: EvidenceComparisonRow[]; message: string }
  | { ok: false; message: string }

/**
 * 发起历史回滚复查：此时才下载原文件并留存证据快照。
 * 同一产物已有复查记录时，新一次核对按更高版本号另立记录，旧记录不动。
 */
export async function startHistoricalReview(input: ReviewStartInput): Promise<ReviewStartResult> {
  const detail = loadArtifactDetail(input.artifactId)
  if (!detail) return { ok: false, message: `没有找到编号为 ${input.artifactId} 的构建产物` }
  if (!detail.rollback || Number(detail.rollback.id) !== input.rollbackId) {
    return { ok: false, message: '该构建产物没有对应这条回滚记录，无法复查' }
  }
  const operator = input.operator.trim()
  if (!operator) return { ok: false, message: '请填写复查人' }

  const artifact = detail.artifact
  const rollback = detail.rollback
  const file = await requestArtifactFile(String(artifact['产物路径'] ?? ''))
  const context = buildCurrentContext(artifact, rollback, allRows())
  const previous = [...detail.reviews].sort((a, b) => b.reviewVersion - a.reviewVersion)[0]
  const reviewVersion = (previous?.reviewVersion ?? 0) + 1
  const reviewId = nextReviewId()
  const review: RollbackReview = {
    id: reviewId,
    rollbackId: Number(rollback.id),
    rollbackCode: String(rollback['稿件标识'] ?? ''),
    artifactId: Number(artifact.id),
    artifactCode: String(artifact['稿件标识'] ?? ''),
    artifactPath: String(artifact['产物路径'] ?? ''),
    artifactVersion: String(artifact['编译版本'] ?? ''),
    reviewVersion,
    mode: previous ? '重新核对' : '历史复查',
    createdAt: new Date().toISOString(),
    operator,
    evidence: buildEvidenceSnapshot({ id: reviewId, reviewVersion }, artifact, context, file),
    file,
  }
  appendReview(review)
  const rows = compareEvidence(review, artifact, context, file)
  return {
    ok: true,
    review,
    rows,
    message: `${review.id} 第${reviewVersion}版复查已登记（原文件${file.ok ? '已留存' : '未能留存：' + file.status}）`,
  }
}

function nextReviewId(): string {
  const ids = allReviews().map((review) => Number(String(review.id).replace(/\D/g, '')) || 0)
  const next = Math.max(0, ...ids) + 1
  return `RVW-${String(next).padStart(4, '0')}`
}

export type ReviewComparison = {
  artifact: EntryRow
  rollback: EntryRow
  reviews: RollbackReview[]
  activeReview: RollbackReview
  rows: EvidenceComparisonRow[]
  attributions: EvidenceAttributionEntry[]
  currentFile: ReviewFileSnapshot
}

/** 打开一条既有复查记录：按它留存的证据重新对照现行资料。 */
export async function openHistoricalReview(rollbackId: number, reviewId?: string): Promise<ReviewComparison | undefined> {
  const rollback = listRows('rollback').find((row) => Number(row.id) === rollbackId)
  if (!rollback) return undefined
  const artifact = resolveArtifactForRollback(rollback, listRows('artifact'))
  if (!artifact) return undefined
  const reviews = listReviews(rollbackId).filter((review) => review.artifactId === Number(artifact.id))
  if (!reviews.length) return undefined
  const activeReview = reviews.find((review) => review.id === reviewId)
    ?? [...reviews].sort((a, b) => b.reviewVersion - a.reviewVersion)[0]
  // 原文件已经请求失败过的记录，重开时不再假装成功；重新请求只是为了核对现行文件状态。
  const currentFile = await requestArtifactFile(String(artifact['产物路径'] ?? ''))
  const context: CurrentEvidenceContext = buildCurrentContext(artifact, rollback, allRows())
  return {
    artifact,
    rollback,
    reviews,
    activeReview,
    rows: compareEvidence(activeReview, artifact, context, currentFile),
    attributions: evidenceAttributionTrace(reviews),
    currentFile,
  }
}

export function listArtifactReviews(artifactId: number): RollbackReview[] {
  return allReviews().filter((review) => review.artifactId === artifactId)
}

export function resetArtifactReviews(): void {
  resetReviews()
}
