<template>
  <section class="page artifact-detail" data-testid="artifact-detail" :data-artifact-id="String(artifactId)">
    <header class="page-head">
      <div>
        <h2>构建产物详情</h2>
        <p class="page-desc">从回滚记录进入，核对当时采用的证据与仍然有效的现行资料；未进入历史复查前不会下载任何产物文件。</p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/rollback" data-testid="back-to-rollback">返回回滚记录</RouterLink>
      </div>
    </header>

    <p v-if="loadError" class="error-text" data-testid="detail-error">{{ loadError }}</p>

    <template v-if="detail">
      <div class="detail-grid">
        <article class="detail-card">
          <h3>产物记录</h3>
          <dl class="detail-dl">
            <div><dt>稿件标识</dt><dd data-testid="artifact-code">{{ detail.artifact['稿件标识'] }}</dd></div>
            <div><dt>产物路径</dt><dd class="mono" data-testid="artifact-path">{{ detail.artifact['产物路径'] }}</dd></div>
            <div><dt>编译版本</dt><dd data-testid="artifact-version">{{ detail.artifact['编译版本'] }}</dd></div>
            <div><dt>签名摘要</dt><dd class="mono" data-testid="artifact-signature">{{ detail.artifact['签名摘要'] }}</dd></div>
            <div><dt>当前状态</dt><dd data-testid="artifact-status">{{ detail.artifact.status }}</dd></div>
            <div><dt>经手编辑</dt><dd>{{ detail.artifact['经手编辑'] }}</dd></div>
            <div><dt>登记日期</dt><dd>{{ detail.artifact['登记日期'] }}</dd></div>
            <div><dt>备注</dt><dd>{{ detail.artifact['备注'] }}</dd></div>
          </dl>
        </article>

        <article v-if="detail.rollback" class="detail-card rollback-card" data-testid="linked-rollback">
          <h3>关联回滚记录</h3>
          <dl class="detail-dl">
            <div><dt>回滚记录</dt><dd>{{ detail.rollback['稿件标识'] }}</dd></div>
            <div><dt>原版本号</dt><dd>{{ detail.rollback['原版本号'] }}</dd></div>
            <div><dt>回滚版本</dt><dd>{{ detail.rollback['回滚版本'] }}</dd></div>
            <div><dt>回滚原因</dt><dd>{{ detail.rollback['回滚原因'] }}</dd></div>
            <div><dt>记录状态</dt><dd>{{ detail.rollback.status }}</dd></div>
            <div><dt>经手编辑</dt><dd>{{ detail.rollback['经手编辑'] }}</dd></div>
          </dl>
        </article>
        <article v-else class="detail-card" data-testid="no-linked-rollback">
          <h3>关联回滚记录</h3>
          <p>该产物没有登记对应的回滚记录，无法发起历史复查。</p>
        </article>
      </div>

      <section v-if="detail.rollback" class="review-panel" data-testid="review-panel">
        <header class="review-head">
          <div>
            <h3>历史回滚复查</h3>
            <p class="review-desc">
              复查记录会把当时采用的证据单独留存；之后产物被重新发布或清理，旧证据仍按原归属可查。只有点击进入复查时才会下载产物文件。
            </p>
          </div>
          <div class="review-actions">
            <label class="operator-field">
              <span>复查人</span>
              <input v-model="operator" data-testid="review-operator" placeholder="值班人姓名" />
            </label>
            <button
              v-if="!reviews.length"
              class="btn primary"
              type="button"
              data-testid="start-review"
              :disabled="busy"
              @click="startReview"
            >
              {{ busy ? '正在请求原文件…' : '进入历史复查（下载原文件）' }}
            </button>
            <button
              v-else
              class="btn primary"
              type="button"
              data-testid="begin-history-review"
              :disabled="busy"
              @click="beginReview"
            >
              {{ busy ? '正在请求产物文件…' : '进入历史复查（下载所需文件）' }}
            </button>
            <button
              v-if="reviews.length"
              class="btn"
              type="button"
              data-testid="restart-review"
              :disabled="busy"
              @click="restartReview"
            >
              {{ busy ? '正在重新核对…' : `用新发布产物重新核对（第${nextReviewVersion}版）` }}
            </button>
          </div>
        </header>

        <p v-if="message" class="review-message" data-testid="review-message">{{ message }}</p>

        <div v-if="reviews.length" class="review-history">
          <h4>该产物已有的复查记录</h4>
          <ul class="review-list">
            <li
              v-for="review in reviews"
              :key="review.id"
              class="review-chip"
              :class="{ active: review.id === selectedReviewId }"
              :data-testid="`review-${review.id}`"
            >
              <button class="review-chip-btn" type="button" @click="selectReview(review.id)">
                <strong>{{ review.id }} · 第{{ review.reviewVersion }}版</strong>
                <span>{{ review.mode }} · {{ review.operator }} · {{ formatTime(review.createdAt) }}</span>
                <span :class="review.file.ok ? 'file-ok' : 'file-fail'">
                  原文件：{{ review.file.attempted ? (review.file.ok ? '已留存摘要' : `请求失败（${review.file.status}）`) : '未请求' }}
                </span>
              </button>
            </li>
          </ul>
          <p class="review-note">
            重新核对会按更高版本号另立记录（本次将为第{{ nextReviewVersion }}版），旧版证据归属保持不变。
          </p>
        </div>

        <p v-if="!comparison" class="review-idle" data-testid="review-idle">
          尚未进入复查。点「进入历史复查」后才会请求并核对产物文件。
        </p>

        <template v-else>
          <div class="review-status-row">
            <span class="badge badge-blue" data-testid="active-review-id">{{ comparison.activeReview.id }} 第{{ comparison.activeReview.reviewVersion }}版</span>
            <span class="badge" :class="currentFileClass" data-testid="review-file-status">
              现行文件：{{ comparison.currentFile.ok ? `已获取 ${comparison.currentFile.status}` : `请求失败 ${comparison.currentFile.status}` }}
            </span>
            <span class="badge badge-green" data-testid="available-basis-count">可用历史依据 {{ availableBasis.length }} 项</span>
            <span class="badge badge-yellow" data-testid="refetch-needed-count">需重新查找 {{ refetchNeeded.length }} 项</span>
            <span class="badge badge-red" data-testid="conflict-count">冲突 {{ conflicts.length }} 项</span>
          </div>

          <p
            v-if="historicalFileFailed"
            class="warning-note"
            data-testid="old-file-failed-note"
          >
            旧复查的原文件请求当时已经失败（{{ comparison.activeReview.file.status }}）。现行仍可查询的文件与记录只作为「现行资料」参考，不能混作原资料。
          </p>

          <div class="evidence-columns">
            <section class="evidence-block" data-testid="available-basis">
              <h4>可用的历史依据（{{ availableBasis.length }}）</h4>
              <ul v-if="availableBasis.length" class="evidence-list">
                <li v-for="row in availableBasis" :key="row.key" :data-testid="`basis-${row.key}`">
                  <strong>{{ row.label }}</strong>
                  <span class="mono">{{ row.historical }}</span>
                  <small>{{ row.historicalOrigin }} · 归属 {{ row.attribution }}</small>
                </li>
              </ul>
              <p v-else class="empty-small">该复查没有留存可用的历史依据。</p>
            </section>

            <section class="evidence-block refetch" data-testid="refetch-needed">
              <h4>需要重新查找的资料（{{ refetchNeeded.length }}）</h4>
              <ul v-if="refetchNeeded.length" class="evidence-list">
                <li v-for="row in refetchNeeded" :key="row.key" :data-testid="`refetch-${row.key}`">
                  <strong>{{ row.label }}</strong>
                  <span v-if="row.historicalAvailable" class="mono">{{ row.historical }}</span>
                  <span v-else class="mono missing">{{ row.historical }}</span>
                  <small v-if="isFileRow(row.key)">现行文件只可参考，不是原资料：{{ row.current }}</small>
                  <small v-else>现行资料：{{ row.current }}</small>
                </li>
              </ul>
              <p v-else class="empty-small">没有需要重新查找的项目。</p>
            </section>
          </div>

          <section v-if="conflicts.length" class="evidence-block conflict" data-testid="conflict-list">
            <h4>冲突项（{{ conflicts.length }}）</h4>
            <ul class="evidence-list">
              <li v-for="row in conflicts" :key="row.key" :data-testid="`conflict-${row.key}`">
                <strong>{{ row.label }}</strong>
                <span>历史：<span class="mono">{{ row.historical }}</span></span>
                <span>现行：<span class="mono">{{ row.current }}</span><em v-if="isFileRow(row.key) && !row.currentIsOriginal">（现行资料，非原资料）</em></span>
              </li>
            </ul>
          </section>

          <div class="table-scroll review-table-wrap">
            <table class="data-table" data-testid="review-compare-table">
              <thead>
                <tr>
                  <th>证据项</th>
                  <th>来源</th>
                  <th>历史依据（当时采用）</th>
                  <th>现行资料</th>
                  <th>核对结果</th>
                  <th>证据归属</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="row in comparison.rows"
                  :key="row.key"
                  :data-testid="`compare-row-${row.key}`"
                  :data-result="row.result"
                >
                  <td>{{ row.label }}</td>
                  <td>{{ row.source }}</td>
                  <td class="mono">
                    <span v-if="row.historicalAvailable">{{ row.historical }}</span>
                    <span v-else class="missing">{{ row.historical }}</span>
                    <small class="origin">{{ row.historicalOrigin }}</small>
                  </td>
                  <td class="mono">
                    <span v-if="row.currentAvailable">{{ row.current }}</span>
                    <span v-else class="missing">{{ row.current }}</span>
                    <small v-if="isFileRow(row.key) && !row.currentIsOriginal" class="origin warn">现行资料（非原资料）</small>
                  </td>
                  <td>
                    <span class="result-badge" :class="resultClass(row.result)">{{ row.result }}</span>
                  </td>
                  <td class="attribution">{{ row.attribution }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>

        <details v-if="reviews.length" class="attribution-panel" data-testid="attribution-trace">
          <summary>证据归属记录（所有复查版本）</summary>
          <p class="review-desc">原记录已经使用过的证据按复查编号与版本留存，重新核对后仍可查明。</p>
          <ul class="attribution-list">
            <li v-for="item in attributionTrace" :key="`${item.reviewId}-${item.key}`">
              <span class="badge badge-gray">{{ item.reviewId }} · 第{{ item.reviewVersion }}版</span>
              <strong>{{ item.label }}</strong>
              <span class="mono">{{ item.value || '未留存' }}</span>
              <small>{{ item.origin }}</small>
            </li>
          </ul>
        </details>
      </section>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  loadArtifactDetail,
  openHistoricalReview,
  startHistoricalReview,
  type ArtifactDetail,
  type ReviewComparison,
} from '@/api/artifact-review-service'
import {
  availableHistoricalBasis,
  conflictingRows,
  evidenceAttributionTrace,
  isFileKey,
  refetchNeededRows,
  type EvidenceComparisonRow,
  type RollbackReview,
} from '@/domain/rollback-review'

const props = defineProps<{ id: string }>()
const artifactId = computed(() => Number(props.id))
const detail = ref<ArtifactDetail | null>(null)
const reviews = computed(() => detail.value?.reviews ?? [])
const comparison = ref<ReviewComparison | null>(null)
const selectedReviewId = ref('')
const operator = ref('')
const busy = ref(false)
const message = ref('')
const loadError = ref('')

const nextReviewVersion = computed(() => {
  const max = Math.max(0, ...reviews.value.map((review) => review.reviewVersion))
  return max + 1
})
const availableBasis = computed<EvidenceComparisonRow[]>(() => availableHistoricalBasis(comparison.value?.rows ?? []))
const refetchNeeded = computed<EvidenceComparisonRow[]>(() => refetchNeededRows(comparison.value?.rows ?? []))
const conflicts = computed<EvidenceComparisonRow[]>(() => conflictingRows(comparison.value?.rows ?? []))
const attributionTrace = computed(() =>
  evidenceAttributionTrace(reviews.value).filter((item) => item.value.trim() !== ''),
)
const historicalFileFailed = computed(
  () => !!comparison.value && comparison.value.activeReview.file.attempted && !comparison.value.activeReview.file.ok,
)
const currentFileClass = computed(() =>
  comparison.value?.currentFile.ok ? 'badge-green' : 'badge-red',
)

function refreshDetail() {
  const loaded = loadArtifactDetail(artifactId.value)
  if (!loaded) {
    loadError.value = `没有找到编号为 ${artifactId.value} 的构建产物`
    detail.value = null
    return
  }
  detail.value = loaded
  if (loaded.reviews.length && !loaded.reviews.some((review) => review.id === selectedReviewId.value)) {
    selectedReviewId.value = [...loaded.reviews].sort((a, b) => b.reviewVersion - a.reviewVersion)[0].id
  }
}

function isFileRow(key: string): boolean {
  return isFileKey(key)
}

function resultClass(result: string): string {
  if (result === '一致') return 'result-ok'
  if (result === '冲突') return 'result-conflict'
  if (result === '需重新查找') return 'result-missing'
  return 'result-history'
}

function formatTime(value: string): string {
  if (!value) return '—'
  return value.replace('T', ' ').slice(0, 16)
}

function selectReview(reviewId: string) {
  selectedReviewId.value = reviewId
  comparison.value = null
  message.value = ''
}

function applyStartedReview(review: RollbackReview, rows: EvidenceComparisonRow[]) {
  refreshDetail()
  if (!detail.value?.rollback) return
  selectedReviewId.value = review.id
  comparison.value = {
    artifact: detail.value.artifact,
    rollback: detail.value.rollback,
    reviews: detail.value.reviews,
    activeReview: review,
    rows,
    attributions: evidenceAttributionTrace(detail.value.reviews),
    currentFile: review.file,
  }
}

/** 发起新的复查（首次历史复查与用新发布产物重新核对共用）。 */
async function submitNewReview(suffix: string, failureText: string) {
  if (!detail.value?.rollback) return
  busy.value = true
  message.value = ''
  try {
    const result = await startHistoricalReview({
      artifactId: artifactId.value,
      rollbackId: Number(detail.value.rollback.id),
      operator: operator.value,
    })
    if (!result.ok) {
      message.value = result.message
      return
    }
    applyStartedReview(result.review, result.rows)
    message.value = `${result.message}${suffix}`
  } catch (error) {
    message.value = error instanceof Error ? error.message : failureText
  } finally {
    busy.value = false
  }
}

function startReview() {
  return submitNewReview('', '发起历史复查失败')
}

async function beginReview() {
  if (!detail.value?.rollback) return
  busy.value = true
  message.value = ''
  try {
    const result = await openHistoricalReview(Number(detail.value.rollback.id), selectedReviewId.value)
    if (!result) {
      message.value = '没有找到对应的复查记录'
      return
    }
    comparison.value = result
    const file = result.currentFile
    message.value = file.ok
      ? `${result.activeReview.id} 第${result.activeReview.reviewVersion}版已重新对照现行资料（${file.status}）`
      : `${result.activeReview.id} 第${result.activeReview.reviewVersion}版已打开，现行文件请求失败（${file.status}）`
  } catch (error) {
    message.value = error instanceof Error ? error.message : '进入历史复查失败'
  } finally {
    busy.value = false
  }
}

function restartReview() {
  return submitNewReview('；旧版证据归属仍保留在证据归属记录中', '重新核对失败')
}

onMounted(refreshDetail)
</script>

<style scoped>
.detail-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 14px; margin: 16px 0; }
.detail-card { background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 16px; }
.detail-card h3 { margin: 0 0 12px; font-size: 15px; color: var(--muted); }
.detail-dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 0; }
.detail-dl dt { font-size: 12px; color: var(--muted); }
.detail-dl dd { margin: 2px 0 0; font-size: 13px; overflow-wrap: anywhere; }
.mono { font-family: "IBM Plex Mono", "Fira Code", monospace; font-size: 12px; }
.review-panel { background: #fff; border: 1px solid var(--border); border-radius: 10px; padding: 16px; margin: 16px 0; }
.review-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; }
.review-head h3 { margin: 0 0 6px; font-size: 16px; }
.review-desc { color: var(--muted); font-size: 13px; margin: 0; max-width: 720px; line-height: 1.6; }
.review-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
.operator-field span { display: block; font-size: 12px; color: var(--muted); margin-bottom: 4px; }
.operator-field input { padding: 8px; border: 1px solid var(--border); border-radius: 6px; font: inherit; }
.review-message { margin: 12px 0 0; padding: 8px 12px; background: #eef7ee; border-left: 3px solid #16a34a; border-radius: 6px; font-size: 13px; color: #1f5130; }
.review-history { margin-top: 16px; }
.review-history h4 { margin: 0 0 8px; font-size: 14px; color: var(--muted); }
.review-list { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; padding: 0; margin: 0; }
.review-chip-btn { display: flex; flex-direction: column; gap: 2px; text-align: left; background: #f6f8fb; border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; cursor: pointer; font: inherit; }
.review-chip.active .review-chip-btn { border-color: var(--brand); background: #eef5ef; box-shadow: 0 0 0 1px var(--brand) inset; }
.review-chip-btn span { font-size: 12px; color: var(--muted); }
.file-ok { color: #16a34a; }
.file-fail { color: #b42318; }
.review-note { font-size: 12px; color: var(--muted); margin: 8px 0 0; }
.review-idle { margin-top: 16px; color: var(--muted); font-size: 13px; background: #f8fafc; padding: 12px; border-radius: 8px; }
.review-status-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0 8px; }
.warning-note { padding: 10px 12px; background: #fff7ed; border-left: 3px solid #d97706; border-radius: 6px; font-size: 13px; color: #7c4a03; }
.evidence-columns { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; margin: 12px 0; }
.evidence-block { border: 1px solid var(--border); border-radius: 8px; padding: 12px; background: #fbfcfb; }
.evidence-block.refetch { background: #fffaf0; border-color: #ecd9b0; }
.evidence-block.conflict { background: #fff5f5; border-color: #f0c4c4; margin: 12px 0; }
.evidence-block h4 { margin: 0 0 8px; font-size: 14px; }
.evidence-list { list-style: none; padding: 0; margin: 0; display: grid; gap: 8px; }
.evidence-list li { display: flex; flex-direction: column; gap: 2px; font-size: 13px; border-bottom: 1px dashed #e2e8e2; padding-bottom: 6px; }
.evidence-list li:last-child { border-bottom: none; padding-bottom: 0; }
.evidence-list small { color: var(--muted); font-size: 11px; }
.evidence-list span em { font-style: normal; color: #b42318; font-size: 11px; }
.missing { color: #b42318; }
.empty-small { font-size: 12px; color: var(--muted); margin: 0; }
.review-table-wrap { margin-top: 12px; }
.review-table-wrap td { white-space: normal; vertical-align: top; }
.origin { display: block; color: var(--muted); font-size: 11px; margin-top: 2px; }
.origin.warn { color: #b42318; }
.result-badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; white-space: nowrap; }
.result-ok { background: #dcfce7; color: #166534; }
.result-conflict { background: #fee2e2; color: #991b1b; }
.result-missing { background: #fef3c7; color: #92400e; }
.result-history { background: #dbeafe; color: #1e40af; }
.attribution { font-size: 12px; color: var(--muted); }
.attribution-panel { margin-top: 16px; background: #fafbfc; border: 1px solid var(--border); border-radius: 8px; padding: 12px 16px; }
.attribution-panel summary { cursor: pointer; font-size: 14px; font-weight: 600; color: var(--muted); }
.attribution-list { list-style: none; padding: 0; margin: 10px 0 0; display: grid; gap: 6px; }
.attribution-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; font-size: 12px; border-bottom: 1px dashed #e5e9e5; padding-bottom: 4px; }
.attribution-list small { color: var(--muted); }
</style>
