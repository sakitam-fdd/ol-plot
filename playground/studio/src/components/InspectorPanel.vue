<script setup lang="ts">
import { ref } from 'vue';
import { Switch, Tab, TabGroup, TabList, TabPanel, TabPanels } from '@headlessui/vue';
import {
  AlertTriangle,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Download,
  Lock,
  Move,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-vue-next';
import AnalyticsPanel from './AnalyticsPanel.vue';
import SpatialOpsPanel from './SpatialOpsPanel.vue';
import type { BenchmarkMetric, StudioFeatureSummary } from '../composables/usePlotStudio';
import type { Coordinate } from 'ol-plot';
import type { Operation, SpatialMetricsReport } from 'ol-plot/topology';

const props = defineProps<{
  primarySelected: StudioFeatureSummary | null;
  selectedIds: string[];
  selectedCount: number;
  inspectorDraft: {
    name: string;
    group: string;
    strokeColor: string;
    strokeWidth: number;
    fillColor: string;
    dashed: boolean;
    pointsJson: string;
    polarLength: string;
    polarAngle: string;
    annotationText: string;
    markerColor: string;
    markerLabel: string;
    markerScale: number;
    markerVariant: 'star' | 'heart';
  };
  spatialMetrics: SpatialMetricsReport;
  spatialReplaceOriginals: boolean;
  spatialBufferMeters: number;
  spatialSplitRatio: number;
  spatialInterpolateCount: number;
  spatialSimplifyTolerance: number;
  editControlMounted: boolean;
  selectionMode: 'extent' | 'intersects' | 'contains';
  constraintsEnabled: boolean;
  inHistoryEdit: boolean;
  lastControlEvent: string;
  lastSelfIntersectionResult: string;
  featuresList: StudioFeatureSummary[];
  benchmarks: BenchmarkMetric[];
  isBenchmarking: boolean;
  isExporting: boolean;
  resolvedTheme: 'light' | 'dark';
}>();

const emit = defineEmits<{
  (e: 'saveMeta'): void;
  (e: 'saveStyle'): void;
  (e: 'saveMarker'): void;
  (e: 'toggleLock', id: string): void;
  (e: 'toggleFirstVertexLock'): void;
  (e: 'applyPointsJson'): void;
  (e: 'applyPolar'): void;
  (e: 'checkSelfIntersections'): void;
  (e: 'toggleEditControlMount'): void;
  (e: 'setSelectionMode', mode: 'extent' | 'intersects' | 'contains'): void;
  (e: 'toggleConstraints'): void;
  (e: 'beginTx'): void;
  (e: 'commitTx'): void;
  (e: 'rollbackTx'): void;
  (
    e: 'workflow',
    action:
      | 'selectAll'
      | 'clearSelect'
      | 'copy'
      | 'paste'
      | 'duplicate'
      | 'remove'
      | 'nudgeUp'
      | 'nudgeDown'
      | 'nudgeLeft'
      | 'nudgeRight'
      | 'alignLeft'
      | 'alignCenter'
      | 'alignTop'
      | 'distributeX'
      | 'distributeY',
  ): void;
  (e: 'topology', op: Operation): void;
  (e: 'pointOp', action: 'centroid' | 'toLine' | 'toPolygon' | 'interpolate' | 'explode'): void;
  (e: 'lineOp', action: 'splitRatio' | 'splitSegments' | 'mergeConnect' | 'mergeMulti' | 'simplify'): void;
  (e: 'polygonOp', action: 'explodeParts' | 'toLine'): void;
  (e: 'startSplitByLine', kind: 'line' | 'polygon'): void;
  (e: 'buffer', radius: number): void;
  (e: 'bbox'): void;
  (e: 'centroid'): void;
  (e: 'materializePoints', coords: Coordinate[], prefix: string): void;
  (e: 'update:spatialReplaceOriginals', val: boolean): void;
  (e: 'update:spatialBufferMeters', val: number): void;
  (e: 'update:spatialSplitRatio', val: number): void;
  (e: 'update:spatialInterpolateCount', val: number): void;
  (e: 'update:spatialSimplifyTolerance', val: number): void;
  (e: 'exportJson', kind: 'scene' | 'geojson'): void;
  (e: 'importJson', raw: string): void;
  (e: 'exportPng', ratio: 1 | 2): void;
  (e: 'runBenchmarks'): void;
}>();

const fileInput = ref<HTMLInputElement | null>(null);

function handleFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    if (typeof reader.result === 'string') {
      emit('importJson', reader.result);
    }
    input.value = '';
  };
  reader.readAsText(file);
}

const topologyOps: Array<{ op: Operation; label: string }> = [
  { op: 'union', label: '合并面' },
  { op: 'intersection', label: '求交集' },
  { op: 'difference', label: '面差集' },
  { op: 'xor', label: '对称差' },
  { op: 'repair', label: '修复拓扑' },
];
</script>

<template>
  <aside class="flex h-full flex-col bg-card text-card-foreground">
    <TabGroup as="div" class="flex min-h-0 flex-1 flex-col">
      <TabList class="grid shrink-0 grid-cols-4 gap-1 border-b border-border bg-muted/40 p-1.5">
        <Tab
          v-for="tabLabel in ['样式属性', '空间运算', '高级编辑', '态势统计']"
          :key="tabLabel"
          v-slot="{ selected }"
          as="template"
        >
          <button
            type="button"
            class="rounded-md px-1 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors"
            :class="
              selected
                ? 'bg-background text-foreground shadow-2xs'
                : 'text-muted-foreground hover:text-foreground'
            "
          >
            {{ tabLabel }}
          </button>
        </Tab>
      </TabList>

      <TabPanels class="min-h-0 flex-1 overflow-y-auto p-3">
        <!-- Tab 1: Style, Metadata, Coordinates & Polar Editing -->
        <TabPanel class="space-y-3">
          <div
            v-if="!primarySelected"
            class="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground"
          >
            <Sliders class="mx-auto mb-1.5 h-5 w-5 opacity-60" aria-hidden="true" />
            <template v-if="selectedCount > 1">
              当前已多选 {{ selectedCount }} 个要素，可前往“高级编辑”执行对齐、分布或布尔运算。
            </template>
            <template v-else>
              在地图上单击任意已标绘要素，即可在此精确编辑样式、控制点与保护锁。
            </template>
          </div>

          <template v-else>
            <div class="rounded-lg border border-border bg-muted/30 p-2.5">
              <div class="flex items-center justify-between gap-2">
                <span
                  class="min-w-0 flex-1 truncate text-xs font-semibold text-foreground"
                  :title="`${primarySelected.label} · ${primarySelected.id}`"
                >
                  {{ primarySelected.label }} · {{ primarySelected.id.slice(0, 8) }}
                </span>
                <button
                  type="button"
                  class="inline-flex min-h-7 shrink-0 items-center gap-1 rounded border border-input bg-background px-2 py-1 text-[11px] font-medium whitespace-nowrap hover:bg-accent"
                  @click="emit('toggleLock', primarySelected.id)"
                >
                  <Lock class="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{{ primarySelected.locked ? '解除锁定' : '锁定要素' }}</span>
                </button>
              </div>
            </div>

            <!-- Metadata -->
            <section class="space-y-2 rounded-lg border border-border bg-background p-2.5">
              <h3 class="text-xs font-semibold text-foreground">要素标识与分组</h3>
              <label class="block space-y-1 text-[11px]">
                <span class="text-muted-foreground">态势名称</span>
                <input
                  v-model="inspectorDraft.name"
                  type="text"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
                />
              </label>
              <label class="block space-y-1 text-[11px]">
                <span class="text-muted-foreground">所属分组</span>
                <input
                  v-model="inspectorDraft.group"
                  type="text"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
                />
              </label>
              <label
                v-if="primarySelected.hasAnnotation"
                class="block space-y-1 text-[11px]"
              >
                <span class="text-muted-foreground">注记文本</span>
                <input
                  v-model="inspectorDraft.annotationText"
                  type="text"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
                />
              </label>
              <button
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-45"
                @click="emit('saveMeta')"
              >
                保存名称与分组
              </button>
            </section>

            <!-- Special Marker Appearance OR Standard Vector Style Override -->
            <section
              v-if="primarySelected.isSpecialMarker"
              class="space-y-2 rounded-lg border border-border bg-background p-2.5"
            >
              <h3 class="text-xs font-semibold text-foreground">特殊标记点外观</h3>
              <label class="block space-y-1 text-[11px]">
                <span class="text-muted-foreground">图标下方标注文字</span>
                <input
                  v-model="inspectorDraft.markerLabel"
                  type="text"
                  placeholder="可选，如：临时安置站"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full rounded-md border border-input bg-background px-2 text-xs disabled:opacity-50"
                />
              </label>
              <div class="grid grid-cols-2 gap-2 text-[11px]">
                <label class="space-y-1">
                  <span class="text-muted-foreground">标记主色调</span>
                  <input
                    v-model="inspectorDraft.markerColor"
                    type="color"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full cursor-pointer rounded border border-input bg-background p-0.5"
                  />
                </label>
                <label class="space-y-1">
                  <span class="text-muted-foreground">图标缩放 ({{ inspectorDraft.markerScale.toFixed(1) }}x)</span>
                  <input
                    v-model.number="inspectorDraft.markerScale"
                    type="range"
                    min="0.6"
                    max="2.0"
                    step="0.1"
                    :disabled="primarySelected.locked"
                    class="mt-2 w-full accent-primary"
                  />
                </label>
              </div>
              <div v-if="primarySelected.plotType === 'Favorite'" class="grid grid-cols-2 gap-1.5 text-[11px]">
                <button
                  type="button"
                  :disabled="primarySelected.locked"
                  class="h-7 rounded border font-medium transition-colors"
                  :class="
                    inspectorDraft.markerVariant === 'star'
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-input bg-background text-foreground hover:bg-accent'
                  "
                  @click="inspectorDraft.markerVariant = 'star'"
                >
                  ★ 星形收藏
                </button>
                <button
                  type="button"
                  :disabled="primarySelected.locked"
                  class="h-7 rounded border font-medium transition-colors"
                  :class="
                    inspectorDraft.markerVariant === 'heart'
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-input bg-background text-foreground hover:bg-accent'
                  "
                  @click="inspectorDraft.markerVariant = 'heart'"
                >
                  ♥ 心形收藏
                </button>
              </div>
              <button
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center rounded-md border border-input bg-secondary px-3 text-xs font-medium text-secondary-foreground hover:bg-accent disabled:opacity-45"
                @click="emit('saveMarker')"
              >
                应用特殊标记外观
              </button>
            </section>

            <!-- Style Override -->
            <section v-else class="space-y-2 rounded-lg border border-border bg-background p-2.5">
              <h3 class="text-xs font-semibold text-foreground">矢量符号外观</h3>
              <div class="grid grid-cols-2 gap-2 text-[11px]">
                <label class="space-y-1">
                  <span class="text-muted-foreground">描边颜色</span>
                  <input
                    v-model="inspectorDraft.strokeColor"
                    type="color"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full cursor-pointer rounded border border-input bg-background p-0.5"
                  />
                </label>
                <label class="space-y-1">
                  <span class="text-muted-foreground">线宽 (px)</span>
                  <input
                    v-model.number="inspectorDraft.strokeWidth"
                    type="number"
                    min="1"
                    max="10"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  />
                </label>
              </div>
              <label class="block space-y-1 text-[11px]">
                <span class="text-muted-foreground">填充颜色 (RGBA / HEX)</span>
                <input
                  v-model="inspectorDraft.fillColor"
                  type="text"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full rounded-md border border-input bg-background px-2 font-mono text-[11px]"
                />
              </label>
              <div class="flex items-center justify-between text-[11px]">
                <span class="text-muted-foreground">虚线边界</span>
                <Switch
                  v-model="inspectorDraft.dashed"
                  :disabled="primarySelected.locked"
                  class="relative inline-flex h-4 w-7 cursor-pointer rounded-full border-2 border-transparent transition-colors"
                  :class="inspectorDraft.dashed ? 'bg-primary' : 'bg-input'"
                >
                  <span
                    class="inline-block h-3 w-3 transform rounded-full bg-white transition"
                    :class="inspectorDraft.dashed ? 'translate-x-3' : 'translate-x-0'"
                  />
                </Switch>
              </div>
              <button
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center rounded-md border border-input bg-secondary px-3 text-xs font-medium text-secondary-foreground hover:bg-accent disabled:opacity-45"
                @click="emit('saveStyle')"
              >
                应用样式变更
              </button>
            </section>

            <!-- Precision Coordinates, Polar & Topology Health -->
            <section class="space-y-2 rounded-lg border border-border bg-background p-2.5">
              <div class="flex items-center justify-between">
                <h3 class="text-xs font-semibold text-foreground">控制点精确校准</h3>
                <button
                  type="button"
                  :disabled="primarySelected.locked"
                  class="rounded border border-input px-2 py-0.5 text-[10px] hover:bg-accent"
                  @click="emit('toggleFirstVertexLock')"
                >
                  锁定/解锁首点
                </button>
              </div>

              <div class="grid grid-cols-2 gap-1.5 text-[11px]">
                <label class="space-y-1">
                  <span class="text-muted-foreground">首段长度 (m)</span>
                  <input
                    v-model="inspectorDraft.polarLength"
                    type="number"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  />
                </label>
                <label class="space-y-1">
                  <span class="text-muted-foreground">极角 (°)</span>
                  <input
                    v-model="inspectorDraft.polarAngle"
                    type="number"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full rounded-md border border-input bg-background px-2 text-xs"
                  />
                </label>
              </div>
              <button
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-7 w-full items-center justify-center rounded border border-input bg-background text-[11px] font-medium hover:bg-accent disabled:opacity-45"
                @click="emit('applyPolar')"
              >
                按极坐标更新首段
              </button>

              <label class="block space-y-1 text-[11px]">
                <span class="text-muted-foreground">控制点数组 JSON（EPSG:3857）</span>
                <textarea
                  v-model="inspectorDraft.pointsJson"
                  rows="3"
                  :disabled="primarySelected.locked"
                  class="w-full rounded-md border border-input bg-background p-2 font-mono text-[10px] disabled:opacity-50"
                />
              </label>
              <div class="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  :disabled="primarySelected.locked"
                  class="inline-flex h-7 items-center justify-center rounded border border-input bg-background text-[11px] font-medium hover:bg-accent disabled:opacity-45"
                  @click="emit('applyPointsJson')"
                >
                  应用控制点
                </button>
                <button
                  type="button"
                  class="inline-flex h-7 items-center justify-center gap-1 rounded border border-input bg-background text-[11px] font-medium hover:bg-accent"
                  @click="emit('checkSelfIntersections')"
                >
                  <AlertTriangle class="h-3 w-3 text-amber-500" aria-hidden="true" />
                  自交检测
                </button>
              </div>
              <p v-if="lastSelfIntersectionResult" class="text-[11px] text-muted-foreground">
                {{ lastSelfIntersectionResult }}
              </p>
            </section>
          </template>
        </TabPanel>

        <!-- Tab 2: Spatial Split, Merge & Calculation -->
        <TabPanel>
          <SpatialOpsPanel
            :selected-features-summaries="featuresList.filter((f) => selectedIds.includes(f.id))"
            :metrics="spatialMetrics"
            :replace-originals="spatialReplaceOriginals"
            :buffer-meters="spatialBufferMeters"
            :split-ratio="spatialSplitRatio"
            :interpolate-count="spatialInterpolateCount"
            :simplify-tolerance="spatialSimplifyTolerance"
            @update:replace-originals="emit('update:spatialReplaceOriginals', $event)"
            @update:buffer-meters="emit('update:spatialBufferMeters', $event)"
            @update:split-ratio="emit('update:spatialSplitRatio', $event)"
            @update:interpolate-count="emit('update:spatialInterpolateCount', $event)"
            @update:simplify-tolerance="emit('update:spatialSimplifyTolerance', $event)"
            @point-op="emit('pointOp', $event)"
            @line-op="emit('lineOp', $event)"
            @polygon-op="emit('polygonOp', $event)"
            @start-split-by-line="emit('startSplitByLine', $event)"
            @topology="emit('topology', $event)"
            @buffer="emit('buffer', $event)"
            @bbox="emit('bbox')"
            @centroid="emit('centroid')"
            @materialize-points="(coords, prefix) => emit('materializePoints', coords, prefix)"
          />
        </TabPanel>

        <!-- Tab 3: EditControl, Workflow, Transactions, Topology, I/O -->
        <TabPanel class="space-y-3">
          <!-- attachEditControl & Constraints -->
          <section class="space-y-2 rounded-lg border border-border bg-background p-2.5">
            <div class="flex items-center justify-between">
              <h3 class="text-xs font-semibold text-foreground">旋转缩放编辑控件</h3>
              <button
                type="button"
                class="rounded border border-input px-2 py-0.5 text-[10px] hover:bg-accent"
                @click="emit('toggleEditControlMount')"
              >
                {{ editControlMounted ? '卸载控件' : '挂载控件' }}
              </button>
            </div>
            <div class="grid grid-cols-3 gap-1">
              <button
                v-for="m in [
                  { id: 'extent', label: '范围框选' },
                  { id: 'intersects', label: '精确相交' },
                  { id: 'contains', label: '完全包含' },
                ] as const"
                :key="m.id"
                type="button"
                class="h-7 rounded border text-[11px] font-medium transition-colors"
                :class="
                  selectionMode === m.id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-accent'
                "
                :aria-pressed="selectionMode === m.id"
                @click="emit('setSelectionMode', m.id)"
              >
                {{ m.label }}
              </button>
            </div>
            <button
              type="button"
              class="inline-flex h-8 w-full items-center justify-center rounded-md border text-xs font-medium transition-colors"
              :class="
                constraintsEnabled
                  ? 'border-amber-500/40 bg-amber-500/12 text-status-warning'
                  : 'border-input bg-background text-foreground hover:bg-accent'
              "
              :aria-pressed="constraintsEnabled"
              @click="emit('toggleConstraints')"
            >
              {{ constraintsEnabled ? '已启用 ±45° / X 轴变换约束' : '启用旋转/轴向变换约束' }}
            </button>
            <p v-if="lastControlEvent" class="truncate font-mono text-[10px] text-muted-foreground">
              最近事件：{{ lastControlEvent }}
            </p>
          </section>

          <!-- Workflow Batch Operations & Alignment -->
          <section class="space-y-2 rounded-lg border border-border bg-background p-2.5">
            <h3 class="text-xs font-semibold text-foreground">工作流编排与像素微移</h3>
            <div class="grid grid-cols-3 gap-1.5 text-[11px]">
              <button
                type="button"
                class="inline-flex h-7 items-center justify-center gap-1 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'selectAll')"
              >
                全选
              </button>
              <button
                type="button"
                class="inline-flex h-7 items-center justify-center gap-1 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'copy')"
              >
                <Copy class="h-3 w-3" aria-hidden="true" />
                复制
              </button>
              <button
                type="button"
                class="inline-flex h-7 items-center justify-center gap-1 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'paste')"
              >
                <ClipboardPaste class="h-3 w-3" aria-hidden="true" />
                粘贴
              </button>
              <button
                type="button"
                class="inline-flex h-7 items-center justify-center gap-1 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'duplicate')"
              >
                <CopyPlus class="h-3 w-3" aria-hidden="true" />
                复刻
              </button>
              <button
                type="button"
                class="inline-flex h-7 items-center justify-center gap-1 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'clearSelect')"
              >
                清空选择
              </button>
              <button
                type="button"
                class="inline-flex h-7 items-center justify-center gap-1 rounded border border-input text-destructive hover:bg-destructive/10"
                @click="emit('workflow', 'remove')"
              >
                <Trash2 class="h-3 w-3" aria-hidden="true" />
                删除
              </button>
            </div>

            <div class="grid grid-cols-5 gap-1 pt-1 text-[10px]">
              <button
                type="button"
                class="h-7 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'alignLeft')"
              >
                左对齐
              </button>
              <button
                type="button"
                class="h-7 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'alignCenter')"
              >
                居中
              </button>
              <button
                type="button"
                class="h-7 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'alignTop')"
              >
                顶对齐
              </button>
              <button
                type="button"
                class="h-7 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'distributeX')"
              >
                水平均分
              </button>
              <button
                type="button"
                class="h-7 rounded border border-input hover:bg-accent"
                @click="emit('workflow', 'distributeY')"
              >
                垂直均分
              </button>
            </div>

            <div class="flex items-center justify-between gap-1 pt-1 text-[11px]">
              <span class="inline-flex items-center gap-1 text-muted-foreground">
                <Move class="h-3 w-3" aria-hidden="true" />
                10px 微移
              </span>
              <div class="flex gap-1">
                <button
                  type="button"
                  class="h-6 rounded border border-input px-2 hover:bg-accent"
                  aria-label="左移 10 像素"
                  @click="emit('workflow', 'nudgeLeft')"
                >
                  ←
                </button>
                <button
                  type="button"
                  class="h-6 rounded border border-input px-2 hover:bg-accent"
                  aria-label="上移 10 像素"
                  @click="emit('workflow', 'nudgeUp')"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="h-6 rounded border border-input px-2 hover:bg-accent"
                  aria-label="下移 10 像素"
                  @click="emit('workflow', 'nudgeDown')"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="h-6 rounded border border-input px-2 hover:bg-accent"
                  aria-label="右移 10 像素"
                  @click="emit('workflow', 'nudgeRight')"
                >
                  →
                </button>
              </div>
            </div>
          </section>

          <!-- PlotHistory Transactions -->
          <section class="space-y-2 rounded-lg border border-border bg-background p-2.5">
            <h3 class="text-xs font-semibold text-foreground">历史事务批处理 (PlotHistory)</h3>
            <div class="grid grid-cols-3 gap-1.5 text-[11px]">
              <button
                type="button"
                :disabled="inHistoryEdit"
                class="h-7 rounded border border-input font-medium hover:bg-accent disabled:opacity-45"
                @click="emit('beginTx')"
              >
                开启事务
              </button>
              <button
                type="button"
                :disabled="!inHistoryEdit"
                class="h-7 rounded bg-primary font-medium text-primary-foreground disabled:border disabled:border-border disabled:bg-muted disabled:text-muted-foreground"
                @click="emit('commitTx')"
              >
                提交事务
              </button>
              <button
                type="button"
                :disabled="!inHistoryEdit"
                class="h-7 rounded border border-input font-medium hover:bg-accent disabled:opacity-45"
                @click="emit('rollbackTx')"
              >
                回滚事务
              </button>
            </div>
          </section>

          <!-- Polygon Boolean Topology -->
          <section class="space-y-2 rounded-lg border border-border bg-background p-2.5">
            <h3 class="text-xs font-semibold text-foreground">多边形布尔运算 (ol-plot/topology)</h3>
            <div class="grid grid-cols-3 gap-1.5 text-[11px]">
              <button
                v-for="item in topologyOps"
                :key="item.op"
                type="button"
                class="h-7 rounded border border-input font-medium hover:bg-accent"
                @click="emit('topology', item.op)"
              >
                {{ item.label }}
              </button>
            </div>
          </section>

          <!-- Scene / GeoJSON / PNG I/O -->
          <section class="space-y-2 rounded-lg border border-border bg-background p-2.5">
            <h3 class="text-xs font-semibold text-foreground">场景序列化与出图</h3>
            <input
              ref="fileInput"
              type="file"
              accept=".json,.geojson,application/json"
              class="sr-only"
              @change="handleFileChange"
            />
            <div class="grid grid-cols-2 gap-1.5 text-[11px]">
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded border border-input font-medium hover:bg-accent"
                @click="emit('exportJson', 'scene')"
              >
                <Download class="h-3.5 w-3.5" aria-hidden="true" />
                导出 Scene
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded border border-input font-medium hover:bg-accent"
                @click="emit('exportJson', 'geojson')"
              >
                <Download class="h-3.5 w-3.5" aria-hidden="true" />
                导出 GeoJSON
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded border border-input font-medium hover:bg-accent"
                @click="fileInput?.click()"
              >
                <Upload class="h-3.5 w-3.5" aria-hidden="true" />
                导入 JSON
              </button>
              <button
                type="button"
                :disabled="isExporting"
                class="inline-flex h-8 items-center justify-center gap-1 rounded bg-primary font-medium text-primary-foreground hover:opacity-90 disabled:opacity-50"
                @click="emit('exportPng', 2)"
              >
                <Download class="h-3.5 w-3.5" aria-hidden="true" />
                2x 高清 PNG
              </button>
            </div>
          </section>
        </TabPanel>

        <!-- Tab 3: Charts & Benchmarks -->
        <TabPanel>
          <AnalyticsPanel
            :features-list="featuresList"
            :benchmarks="benchmarks"
            :is-benchmarking="isBenchmarking"
            :resolved-theme="resolvedTheme"
            @run-benchmarks="emit('runBenchmarks')"
          />
        </TabPanel>
      </TabPanels>
    </TabGroup>
  </aside>
</template>
