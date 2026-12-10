/**
 * 历史回滚复查记录（localStorage 持久化）。
 *
 * 复查记录一旦登记就独立留存，之后现行产物、签名或配置发生变化也不会覆盖它；
 * 重新核对会按新的版本号另立一份记录。种子数据里保留一份「原文件已被清理任务删除」
 * 的旧复查，便于验证历史依据与现行资料的对照。
 */
import type { RollbackReview } from '@/domain/rollback-review'

const STORAGE_KEY = 'build-trace-desk:rollback-reviews'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

const SEED_REVIEWS: RollbackReview[] = [
  {
    id: 'RVW-0001',
    rollbackId: 1,
    rollbackCode: 'ROLB-0001',
    artifactId: 1,
    artifactCode: 'ARTF-0001',
    artifactPath: '/dist/js/app.abc123.js',
    artifactVersion: '3.2.0',
    reviewVersion: 1,
    mode: '历史复查',
    createdAt: '2025-12-02T10:20:00+08:00',
    operator: '李明',
    evidence: [
      { key: 'artifact-status', label: '产物登记状态', source: '产物记录', origin: '复查时留存的记录快照', value: '待确认', attribution: 'RVW-0001 · 第1版' },
      { key: 'artifact-path', label: '产物路径', source: '产物记录', origin: '复查时留存的记录快照', value: '/dist/js/app.abc123.js', attribution: 'RVW-0001 · 第1版' },
      { key: 'artifact-version', label: '编译版本', source: '产物记录', origin: '复查时留存的记录快照', value: '3.2.0', attribution: 'RVW-0001 · 第1版' },
      { key: 'artifact-signature', label: '签名摘要', source: '产物记录', origin: '复查时留存的记录快照', value: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2', attribution: 'RVW-0001 · 第1版' },
      { key: 'file-sha256', label: '产物文件 SHA-256', source: '产物文件', origin: '原文件（当时未下载成功）', value: '', attribution: 'RVW-0001 · 第1版' },
      { key: 'file-size', label: '产物文件大小', source: '产物文件', origin: '原文件（当时未下载成功）', value: '', attribution: 'RVW-0001 · 第1版' },
      { key: 'sign-result', label: '签名验证结果', source: '签名验证', origin: '复查时留存的记录快照', value: 'ECDSA-P256 · 通过', attribution: 'RVW-0001 · 第1版' },
      { key: 'config-value', label: '构建配置引用', source: '构建配置', origin: '复查时留存的记录快照', value: 'BUILD_TARGET=/dist/js/app.abc123.js（生产环境）', attribution: 'RVW-0001 · 第1版' },
      { key: 'secrets-handling', label: '密钥扫描处理', source: '密钥扫描', origin: '复查时留存的记录快照', value: 'API Key：已脱敏', attribution: 'RVW-0001 · 第1版' },
      { key: 'audit-operation', label: '审计回滚记录', source: '审计日志', origin: '复查时留存的记录快照', value: '回滚执行 2025-12-02', attribution: 'RVW-0001 · 第1版' },
    ],
    file: {
      attempted: true,
      ok: false,
      status: 'HTTP 404',
      sha256: '',
      sizeBytes: null,
      message: '当时请求原产物文件失败（HTTP 404），只留下记录快照',
    },
  },
]

function readReviews(): RollbackReview[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return clone(SEED_REVIEWS)
  }
  const raw = window.localStorage.getItem(STORAGE_KEY)
  if (!raw) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_REVIEWS))
    return clone(SEED_REVIEWS)
  }
  try {
    const parsed = JSON.parse(raw) as RollbackReview[]
    if (!Array.isArray(parsed)) return clone(SEED_REVIEWS)
    return parsed
  } catch {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(SEED_REVIEWS))
    return clone(SEED_REVIEWS)
  }
}

let cache: RollbackReview[] | null = null

export function allReviews(): RollbackReview[] {
  if (cache === null) cache = readReviews()
  return cache
}

export function listReviews(rollbackId?: number): RollbackReview[] {
  const reviews = allReviews()
  return rollbackId === undefined ? reviews : reviews.filter((review) => review.rollbackId === rollbackId)
}

export function saveReviews(reviews: RollbackReview[]): void {
  cache = reviews
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(reviews))
  }
}

export function appendReview(review: RollbackReview): RollbackReview[] {
  const next = [...allReviews(), review]
  saveReviews(next)
  return next
}

export function resetReviews(): RollbackReview[] {
  const next = clone(SEED_REVIEWS)
  saveReviews(next)
  return next
}

export function reviewsStorageKey(): string {
  return STORAGE_KEY
}
