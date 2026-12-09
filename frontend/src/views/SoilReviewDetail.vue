<template>
  <div class="review-detail" :data-testid="`review-detail-${sampleCode}`">
    <p v-if="!sample" class="error-text">没有找到采样编号 {{ sampleCode }} 的土壤检测记录</p>
    <template v-else>
      <!-- 1. 土壤原读数 -->
      <section class="review-block" data-testid="original-readings">
        <h4>① 土壤原读数（现场采样资料）</h4>
        <dl class="dag-detail">
          <dt>采样编号</dt><dd>{{ sample['采样编号'] }}</dd>
          <dt>有机质</dt><dd>{{ sample['有机质'] }}</dd>
          <dt>重金属</dt><dd :class="{ 'error-text': sample.abnormal }">{{ sample['重金属'] }}{{ sample.abnormal ? '（超过阈值100，初检异常）' : '' }}</dd>
          <dt>检测状态</dt><dd>{{ sample.status }}</dd>
          <dt>负责人</dt><dd>{{ sample['负责人'] }}</dd>
          <dt>附注</dt><dd>{{ sample['附注'] }}</dd>
        </dl>
      </section>

      <!-- 2. 分析报告实际办理结果 -->
      <section class="review-block" data-testid="lab-results">
        <h4>② 分析报告实际办理结果（从分析报告返回）</h4>
        <p v-if="!report" class="empty-state">该采样编号尚无分析报告，新旧样品的报告不得互用。</p>
        <dl v-else class="dag-detail">
          <dt>报告号</dt><dd :data-testid="`report-no-${sampleCode}`">{{ report['登记编号'] }}</dd>
          <dt>样本编号</dt><dd>{{ report['样本编号'] }}</dd>
          <dt>检测指标</dt><dd>{{ report['检测指标'] }}</dd>
          <dt>分析方法</dt><dd>{{ report['分析方法'] }}</dd>
          <dt>报告状态</dt><dd>{{ report.status }}</dd>
          <dt>复核方式</dt><dd>{{ report['复核方式'] || '尚未选择' }}</dd>
        </dl>
        <p v-if="resampleReport" class="page-desc">
          同点复采 {{ resampleReport['样本编号'] }} 报告号 {{ resampleReport['登记编号'] }}（{{ resampleReport.status }}），复采报告仅作复采证据，不与初检报告互用。
        </p>
      </section>

      <!-- 3. 仍需补齐的材料 -->
      <section class="review-block" data-testid="missing-materials">
        <h4>③ 仍需补齐的材料</h4>
        <ul class="material-list">
          <li v-for="item in materials" :key="item.key" :data-testid="`material-${item.key}`" :class="{ missing: !item.ready }">
            <span>{{ item.ready ? '✓' : '✗' }}</span>
            <strong>{{ item.label }}</strong>
            <em class="page-desc">{{ item.detail }}</em>
          </li>
        </ul>
      </section>

      <!-- 4. 此刻可办哪项 -->
      <section class="review-block" data-testid="review-actions">
        <h4>④ 原样品此刻可办事项</h4>
        <p class="page-desc">{{ sampleCode }} 的办理视图，动作只作用于本样品自己的报告号。</p>
        <div class="row-actions">
          <button
            v-for="item in actions"
            :key="item.action"
            class="btn"
            type="button"
            :disabled="!item.enabled"
            :data-testid="`review-action-${sampleCode}-${item.action}`"
            :title="item.reason"
            @click="run(item.action)"
          >{{ item.label }}</button>
          <button
            v-if="showResampleFinish"
            class="btn primary"
            type="button"
            data-testid="resample-finish"
            @click="runResample"
          >复采证据已复核，进入正式报告</button>
        </div>
        <ul class="reason-list">
          <li v-for="item in actions" :key="`r-${item.action}`" class="page-desc">{{ item.label }}：{{ item.reason }}</li>
        </ul>
        <p v-if="message" class="side-effect-note" data-testid="review-message">{{ message }}</p>
        <p v-if="error" class="error-text" data-testid="review-error">{{ error }}</p>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'

import {
  advanceReport,
  availableReviewActions,
  completeResampleEvidence,
  findReportForSoil,
  findResampleReport,
  findSoilSample,
  finishInitialReviewIndependently,
  holdReportPendingResample,
  listMissingMaterials,
  type MaterialItem,
  type ReviewAction,
} from '@/domain/soil-review'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ sampleCode: string }>()
const emit = defineEmits<{ (event: 'changed'): void }>()

const sample = ref<EntryRow | null>(null)
const report = ref<EntryRow | null>(null)
const resampleReport = ref<EntryRow | null>(null)
const materials = ref<MaterialItem[]>([])
const actions = ref<ReviewAction[]>([])
const message = ref('')
const error = ref('')

function load() {
  sample.value = findSoilSample(props.sampleCode)
  report.value = findReportForSoil(props.sampleCode)
  resampleReport.value = findResampleReport(props.sampleCode)
  materials.value = listMissingMaterials(props.sampleCode)
  actions.value = availableReviewActions(props.sampleCode)
}

function run(action: string) {
  error.value = ''
  message.value = ''
  let result
  if (action === '提交确认' || action === '生成报告') {
    result = advanceReport(props.sampleCode, action)
  } else if (action === '独立办结初检') {
    result = finishInitialReviewIndependently(props.sampleCode)
  } else if (action === '留作依据等待复采') {
    result = holdReportPendingResample(props.sampleCode)
  } else {
    result = { ok: false, message: `未知动作 ${action}` }
  }
  if (!result.ok) {
    error.value = result.message
  } else {
    message.value = result.message
    load()
    emit('changed')
  }
}

function runResample() {
  const result = completeResampleEvidence(props.sampleCode)
  if (!result.ok) error.value = result.message
  else {
    message.value = result.message
    load()
    emit('changed')
  }
}

watch(() => props.sampleCode, load)
onMounted(load)

// 等待复采路径下，复采证据齐了之后的收尾动作
const showResampleFinish = computed(() =>
  String(report.value?.['复核方式'] || '') === '留作依据等待复采'
  && resampleReport.value?.status === '已确认',
)
</script>

<style scoped>
.review-detail { display: grid; gap: 12px; padding: 10px; background: #fafbfc; border-radius: 8px; text-align: left; }
.review-block h4 { margin: 0 0 6px; font-size: 14px; }
.material-list, .reason-list { margin: 0; padding-left: 18px; }
.material-list li { display: flex; gap: 8px; align-items: baseline; margin-bottom: 4px; }
.material-list li.missing strong { color: #b42318; }
.material-list em { font-style: normal; }
</style>
