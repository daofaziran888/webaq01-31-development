<template>
  <section class="page" data-module="soil-review" data-testid="review-board-wrap">
    <div class="page-actions" style="margin-bottom: 10px">
      <button class="btn" data-testid="back-soil" type="button" @click="emit('close')">返回土壤检测</button>
      <a class="btn" data-testid="open-lab-entry" href="/lab">分析报告入口</a>
    </div>

    <!-- 复核待办 -->
    <article class="stat-card" style="margin-bottom: 14px">
      <h3 data-testid="todo-title">土壤复核待办（{{ todos.length }}）</h3>
      <div class="table-scroll">
        <table class="data-table compact">
          <thead>
            <tr><th>审核编号</th><th>关联报告号</th><th>审核结论</th><th>审核日期</th><th>状态</th><th>报告入口</th></tr>
          </thead>
          <tbody>
            <tr v-for="todo in todos" :key="String(todo.id)" :data-testid="`todo-${todo.id}`">
              <td>{{ todo['审核编号'] }}</td>
              <td>{{ reportNoOfTodo(todo) }}</td>
              <td>{{ todo['审核结论'] }}</td>
              <td>{{ todo['审核日期'] }}</td>
              <td>{{ todo.status }}</td>
              <td><a class="link" data-testid="todo-lab-link" href="/lab">前往分析报告核对</a></td>
            </tr>
            <tr v-if="!todos.length"><td colspan="6" class="empty-state">暂无土壤复核待办</td></tr>
          </tbody>
        </table>
      </div>
    </article>

    <!-- 样品维度：可展开跟办 -->
    <div class="table-scroll" data-testid="review-board">
      <table class="data-table">
        <thead>
          <tr><th>采样编号</th><th>土壤状态</th><th>异常</th><th>报告号 / 报告状态</th><th>待补材料</th><th>办理</th></tr>
        </thead>
        <tbody>
          <template v-for="row in board" :key="String(row.sample.id)">
            <tr :data-testid="`board-row-${row.sample['采样编号']}`">
              <td>{{ row.sample['采样编号'] }}</td>
              <td>{{ row.sample.status }}</td>
              <td>{{ row.sample.abnormal ? '异常' : '正常' }}</td>
              <td>{{ row.report ? `${row.report['登记编号']} / ${row.report.status}` : '无报告' }}</td>
              <td>{{ row.missingCount }} 项</td>
              <td>
                <button
                  class="link"
                  type="button"
                  :data-testid="`expand-${row.sample['采样编号']}`"
                  :aria-expanded="expanded === String(row.sample['采样编号'])"
                  @click="toggle(String(row.sample['采样编号']))"
                >{{ expanded === String(row.sample['采样编号']) ? '收起跟办' : '展开跟办' }}</button>
              </td>
            </tr>
            <tr v-if="expanded === String(row.sample['采样编号'])" :data-testid="`detail-${row.sample['采样编号']}`">
              <td colspan="6">
                <SoilReviewDetail :sample-code="String(row.sample['采样编号'])" @changed="refresh" />
              </td>
            </tr>
          </template>
        </tbody>
      </table>
    </div>
  </section>
</template>

<script setup lang="ts">
import { defineAsyncComponent, onMounted, ref, watch } from 'vue'

import { listSoilReviewBoard, listSoilReviewTodos, reportNoOfTodoHelper } from '@/domain/soil-review-board'
import { listMissingMaterials } from '@/domain/soil-review'
import type { EntryRow } from '@/data/types'

// 明细面板再做一层动态导入，展开跟办时才拉取
const SoilReviewDetail = defineAsyncComponent(() => import('./SoilReviewDetail.vue'))

const props = defineProps<{ sampleCode?: string }>()
const emit = defineEmits<{ (event: 'close'): void }>()
const board = ref<Array<{ sample: EntryRow; report: EntryRow | null; missingCount: number }>>([])
const todos = ref<EntryRow[]>([])
const expanded = ref(props.sampleCode ? decodeURIComponent(props.sampleCode) : '')

function reportNoOfTodo(todo: EntryRow): string {
  return reportNoOfTodoHelper(todo)
}
function toggle(code: string) {
  expanded.value = expanded.value === code ? '' : code
}
function refresh() {
  board.value = listSoilReviewBoard().map((row) => ({
    ...row,
    missingCount: listMissingMaterials(String(row.sample['采样编号'] || '')).filter((item) => !item.ready).length,
  }))
  todos.value = listSoilReviewTodos()
}

watch(() => props.sampleCode, (code) => {
  expanded.value = code ? decodeURIComponent(code) : expanded.value
})
onMounted(refresh)
</script>
