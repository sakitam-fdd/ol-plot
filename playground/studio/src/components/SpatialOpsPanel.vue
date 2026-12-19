<script setup lang="ts">
import { computed, useId } from 'vue';
import { Switch, SwitchGroup, SwitchLabel } from '@headlessui/vue';
import {
  Calculator,
  Combine,
  Compass,
  GitFork,
  LocateFixed,
  Maximize2,
  Ruler,
  Scissors,
  Sparkles,
  Spline,
} from 'lucide-vue-next';
import type { Coordinate } from 'ol-plot';
import type { Operation, SpatialMetricsReport } from 'ol-plot/topology';
import type { StudioFeatureSummary } from '../composables/usePlotStudio';

const props = defineProps<{
  selectedFeaturesSummaries: StudioFeatureSummary[];
  metrics: SpatialMetricsReport;
  replaceOriginals: boolean;
  bufferMeters: number;
  splitRatio: number;
  interpolateCount: number;
  simplifyTolerance: number;
}>();

const emit = defineEmits<{
  (e: 'update:replaceOriginals', val: boolean): void;
  (e: 'update:bufferMeters', val: number): void;
  (e: 'update:splitRatio', val: number): void;
  (e: 'update:interpolateCount', val: number): void;
  (e: 'update:simplifyTolerance', val: number): void;
  (e: 'pointOp', action: 'centroid' | 'toLine' | 'toPolygon' | 'interpolate' | 'explode'): void;
  (e: 'lineOp', action: 'splitRatio' | 'splitSegments' | 'mergeConnect' | 'mergeMulti' | 'simplify'): void;
  (e: 'polygonOp', action: 'explodeParts' | 'toLine'): void;
  (e: 'startSplitByLine', kind: 'line' | 'polygon'): void;
  (e: 'topology', op: Operation): void;
  (e: 'buffer', radius: number): void;
  (e: 'bbox'): void;
  (e: 'centroid'): void;
  (e: 'materializePoints', coords: Coordinate[], prefix: string): void;
}>();

const interpolateRangeId = useId();
const splitRatioRangeId = useId();
const simplifyInputId = useId();
const bufferInputId = useId();

const selectedCount = computed(() => props.selectedFeaturesSummaries.length);
const anyLocked = computed(() => props.selectedFeaturesSummaries.some((f) => f.locked));
const pointCount = computed(() => props.metrics.counts.points);
const lineCount = computed(() => props.metrics.counts.lines);
const polyCount = computed(() => props.metrics.counts.polygons);
const onlyPoints = computed(() => selectedCount.value > 0 && pointCount.value === selectedCount.value);
const onlyLines = computed(() => selectedCount.value > 0 && lineCount.value === selectedCount.value);
const onlyPolygons = computed(() => selectedCount.value > 0 && polyCount.value === selectedCount.value);

function formatLonLat(pt?: Coordinate) {
  if (!pt) return '—';
  return `${pt[0].toFixed(5)}°E, ${pt[1].toFixed(5)}°N`;
}

function formatDistance(meters: number) {
  if (!Number.isFinite(meters)) return '—';
  if (meters >= 1000) return `${(meters / 1000).toFixed(3)} km`;
  return `${meters.toFixed(1)} m`;
}

const relationLabel = computed(() => {
  switch (props.metrics.relation) {
    case 'contains':
      return '包含 (Contains)';
    case 'within':
      return '被包含 (Within)';
    case 'intersects':
      return '相交重叠 (Intersects)';
    case 'disjoint':
      return '相离 (Disjoint)';
    default:
      return '—';
  }
});

const topologyOps: Array<{ op: Operation; label: string; minPolys: number }> = [
  { op: 'union', label: '合并面', minPolys: 2 },
  { op: 'intersection', label: '求交集', minPolys: 2 },
  { op: 'difference', label: '面差集', minPolys: 2 },
  { op: 'xor', label: '对称差', minPolys: 2 },
  { op: 'repair', label: '修复拓扑', minPolys: 1 },
];
</script>

<template>
  <div class="flex flex-col gap-3">
    <!-- Selection Context & Replace Originals Toggle -->
    <div class="flex flex-col gap-2.5 rounded-lg border border-border bg-muted/30 p-3 text-xs">
      <div class="flex items-center justify-between gap-2">
        <span class="font-semibold text-foreground">
          <template v-if="selectedCount === 0">未选中要素</template>
          <template v-else>
            已选 {{ selectedCount }} 个（点 {{ pointCount }} · 线 {{ lineCount }} · 面 {{ polyCount }}）
          </template>
        </span>
        <span v-if="anyLocked" class="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-status-warning">
          含锁定要素
        </span>
      </div>
      <SwitchGroup
        as="div"
        class="flex min-h-8 items-center justify-between gap-3 border-t border-border/70 pt-2"
      >
        <SwitchLabel class="flex-1 cursor-pointer text-xs font-medium text-muted-foreground select-none">
          拆分 / 合并后替换原要素
        </SwitchLabel>
        <Switch
          :model-value="replaceOriginals"
          class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors"
          :class="replaceOriginals ? 'bg-primary' : 'bg-input'"
          @update:model-value="emit('update:replaceOriginals', $event)"
        >
          <span
            aria-hidden="true"
            class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition"
            :class="replaceOriginals ? 'translate-x-3' : 'translate-x-0'"
          />
        </Switch>
      </SwitchGroup>
    </div>

    <!-- 1. Point Split / Merge -->
    <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
      <h3 class="flex items-center gap-1.5 text-xs font-semibold leading-none text-foreground">
        <LocateFixed class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>点拆分与合并</span>
      </h3>
      <div class="grid grid-cols-2 gap-2.5 text-xs">
        <button
          type="button"
          :disabled="!onlyPoints || pointCount < 2 || (replaceOriginals && anyLocked)"
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('pointOp', 'centroid')"
        >
          合并中心点
        </button>
        <button
          type="button"
          :disabled="!onlyPoints || pointCount < 2 || (replaceOriginals && anyLocked)"
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('pointOp', 'toLine')"
        >
          点连成线
        </button>
        <button
          type="button"
          :disabled="!onlyPoints || pointCount < 3 || (replaceOriginals && anyLocked)"
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('pointOp', 'toPolygon')"
        >
          点生成凸包
        </button>
        <button
          type="button"
          :disabled="selectedCount === 0 || (lineCount === 0 && polyCount === 0)"
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('pointOp', 'explode')"
        >
          线/面拆顶点
        </button>
      </div>

      <!-- Stacked Label + Control/Action Row -->
      <div class="flex flex-col gap-1.5">
        <div class="flex items-center justify-between gap-2">
          <label
            :for="interpolateRangeId"
            class="text-xs font-medium leading-none text-muted-foreground"
          >
            两点等分段
          </label>
          <output
            :for="interpolateRangeId"
            class="font-mono text-xs font-medium tabular-nums text-foreground"
          >
            {{ interpolateCount }} 段
          </output>
        </div>
        <div class="flex items-center gap-2">
          <input
            :id="interpolateRangeId"
            :value="interpolateCount"
            type="range"
            min="2"
            max="12"
            step="1"
            class="h-5 min-w-0 flex-1 accent-primary"
            @input="emit('update:interpolateCount', Number(($event.target as HTMLInputElement).value))"
          />
          <button
            type="button"
            :disabled="!onlyPoints || pointCount !== 2"
            class="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-input px-2.5 text-xs font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
            @click="emit('pointOp', 'interpolate')"
          >
            两点插点
          </button>
        </div>
      </div>
    </section>

    <!-- 2. Line Split / Merge -->
    <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
      <h3 class="flex items-center gap-1.5 text-xs font-semibold leading-none text-foreground">
        <Spline class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>线拆分与合并</span>
      </h3>
      <div class="grid grid-cols-2 gap-2.5 text-xs">
        <button
          type="button"
          :disabled="!onlyLines || lineCount !== 1 || anyLocked"
          class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('startSplitByLine', 'line')"
        >
          <Scissors class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          画线拆线
        </button>
        <button
          type="button"
          :disabled="!onlyLines || lineCount !== 1 || anyLocked"
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('lineOp', 'splitSegments')"
        >
          按段/部件打断
        </button>
        <button
          type="button"
          :disabled="!onlyLines || lineCount < 2 || (replaceOriginals && anyLocked)"
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('lineOp', 'mergeConnect')"
        >
          端接合并单线
        </button>
        <button
          type="button"
          :disabled="!onlyLines || lineCount < 2 || (replaceOriginals && anyLocked)"
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('lineOp', 'mergeMulti')"
        >
          合并为复合线
        </button>
      </div>

      <!-- Stacked Split Ratio Field -->
      <div class="flex flex-col gap-1.5">
        <div class="flex items-center justify-between gap-2">
          <label
            :for="splitRatioRangeId"
            class="text-xs font-medium leading-none text-muted-foreground"
          >
            拆分比例
          </label>
          <output
            :for="splitRatioRangeId"
            class="font-mono text-xs font-medium tabular-nums text-foreground"
          >
            {{ Math.round(splitRatio * 100) }}%
          </output>
        </div>
        <div class="flex items-center gap-2">
          <input
            :id="splitRatioRangeId"
            :value="splitRatio"
            type="range"
            min="0.1"
            max="0.9"
            step="0.05"
            class="h-5 min-w-0 flex-1 accent-primary"
            @input="emit('update:splitRatio', Number(($event.target as HTMLInputElement).value))"
          />
          <button
            type="button"
            :disabled="!onlyLines || lineCount !== 1 || anyLocked"
            class="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-input px-2.5 text-xs font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
            @click="emit('lineOp', 'splitRatio')"
          >
            按比例拆分
          </button>
        </div>
      </div>

      <!-- Stacked Simplify Tolerance Field -->
      <div class="flex flex-col gap-1.5">
        <label
          :for="simplifyInputId"
          class="text-xs font-medium leading-none text-muted-foreground"
        >
          抽稀容差 (m)
        </label>
        <div class="flex items-center gap-2">
          <input
            :id="simplifyInputId"
            :value="simplifyTolerance"
            type="number"
            min="1"
            max="50000"
            class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            @input="emit('update:simplifyTolerance', Number(($event.target as HTMLInputElement).value))"
          />
          <button
            type="button"
            :disabled="!onlyLines || lineCount !== 1 || anyLocked"
            class="inline-flex h-8 shrink-0 items-center justify-center rounded-md border border-input px-2.5 text-xs font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
            @click="emit('lineOp', 'simplify')"
          >
            抽稀简化
          </button>
        </div>
      </div>
    </section>

    <!-- 3. Polygon Split / Merge / Boolean -->
    <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
      <h3 class="flex items-center gap-1.5 text-xs font-semibold leading-none text-foreground">
        <Combine class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>面拆分、合并与布尔运算</span>
      </h3>
      <div class="grid grid-cols-3 gap-2 text-[11px]">
        <button
          type="button"
          :disabled="!onlyPolygons || polyCount !== 1 || anyLocked"
          class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input px-1.5 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('startSplitByLine', 'polygon')"
        >
          <Scissors class="h-3 w-3 shrink-0" aria-hidden="true" />
          画线拆面
        </button>
        <button
          type="button"
          :disabled="!onlyPolygons || polyCount !== 1 || anyLocked"
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-1.5 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('polygonOp', 'explodeParts')"
        >
          拆离部件
        </button>
        <button
          type="button"
          :disabled="!onlyPolygons || polyCount < 1"
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-1.5 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('polygonOp', 'toLine')"
        >
          面转边界线
        </button>
        <button
          v-for="item in topologyOps"
          :key="item.op"
          type="button"
          :disabled="
            !onlyPolygons ||
            polyCount < item.minPolys ||
            (item.op === 'repair' && polyCount !== 1) ||
            (replaceOriginals && anyLocked)
          "
          class="inline-flex h-8 items-center justify-center rounded-md border border-input px-1.5 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('topology', item.op)"
        >
          {{ item.label }}
        </button>
      </div>
    </section>

    <!-- 4. Buffer & Geometry Construction -->
    <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
      <h3 class="flex items-center gap-1.5 text-xs font-semibold leading-none text-foreground">
        <Sparkles class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
        <span>缓冲分析与几何构造</span>
      </h3>

      <!-- Stacked Buffer Radius Field -->
      <div class="flex flex-col gap-1.5">
        <label
          :for="bufferInputId"
          class="text-xs font-medium leading-none text-muted-foreground"
        >
          半径 (m)
        </label>
        <div class="flex items-center gap-2">
          <input
            :id="bufferInputId"
            :value="bufferMeters"
            type="number"
            step="50"
            class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
            @input="emit('update:bufferMeters', Number(($event.target as HTMLInputElement).value))"
          />
          <button
            type="button"
            :disabled="selectedCount === 0 || !bufferMeters"
            class="inline-flex h-8 shrink-0 items-center justify-center rounded-md bg-primary px-3 text-xs font-medium whitespace-nowrap text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            @click="emit('buffer', bufferMeters)"
          >
            生成缓冲区
          </button>
        </div>
        <div class="flex flex-wrap gap-1.5 pt-0.5 text-[11px]">
          <button
            v-for="preset in [200, 500, 1000, -200]"
            :key="preset"
            type="button"
            class="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            @click="emit('update:bufferMeters', preset)"
          >
            {{ preset > 0 ? `+${preset}m` : `${preset}m` }}
          </button>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-2.5 text-xs">
        <button
          type="button"
          :disabled="selectedCount === 0"
          class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('bbox')"
        >
          <Maximize2 class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          生成外接框
        </button>
        <button
          type="button"
          :disabled="selectedCount === 0"
          class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-input px-2 font-medium whitespace-nowrap transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
          @click="emit('centroid')"
        >
          <GitFork class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          生成质心点
        </button>
      </div>
    </section>

    <!-- 5. Spatial Calculation Results Panel -->
    <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
      <div class="flex items-center justify-between gap-2">
        <h3 class="flex items-center gap-1.5 text-xs font-semibold leading-none text-foreground">
          <Calculator class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span>空间实时计算指标</span>
        </h3>
        <span class="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">WGS84 测地线</span>
      </div>

      <p v-if="metrics.kind === 'empty'" class="py-2 text-center text-xs leading-relaxed text-muted-foreground">
        在地图选择一个或多个点、线、面要素，即可实时查看测地线距离、面积、方位角、重叠与交点计算结果。
      </p>

      <div v-else class="flex flex-col gap-2.5 text-[11px]">
        <!-- Core KPI strip -->
        <div class="grid grid-cols-2 gap-2.5">
          <div v-if="metrics.totalAreaM2 > 0" class="rounded-md border border-border/80 bg-muted/25 p-2.5">
            <div class="text-[10px] text-muted-foreground">测地线净面积</div>
            <div class="mt-0.5 text-xs font-semibold tabular-nums text-foreground">
              {{ metrics.totalAreaKm2.toFixed(3) }} km²
            </div>
            <div class="text-[10px] tabular-nums text-muted-foreground">
              {{ metrics.totalAreaHa.toFixed(1) }} 公顷
            </div>
          </div>
          <div v-if="metrics.perimeterM > 0" class="rounded-md border border-border/80 bg-muted/25 p-2.5">
            <div class="text-[10px] text-muted-foreground">总周长</div>
            <div class="mt-0.5 text-xs font-semibold tabular-nums text-foreground">
              {{ formatDistance(metrics.perimeterM) }}
            </div>
            <div class="text-[10px] tabular-nums text-muted-foreground">
              顶点数 {{ metrics.vertexCount }} · 孔 {{ metrics.holeCount }}
            </div>
          </div>
          <div v-if="metrics.totalLengthM > 0" class="rounded-md border border-border/80 bg-muted/25 p-2.5">
            <div class="text-[10px] text-muted-foreground">
              {{ pointCount === 2 && selectedCount === 2 ? '两点直线距离' : '测地线总长度' }}
            </div>
            <div class="mt-0.5 text-xs font-semibold tabular-nums text-foreground">
              {{ formatDistance(metrics.totalLengthM) }}
            </div>
            <div v-if="metrics.straightDistanceM > 0" class="text-[10px] tabular-nums text-muted-foreground">
              曲折度 {{ metrics.sinuosity.toFixed(2) }}
            </div>
          </div>
          <div v-if="metrics.bearingDeg !== null" class="rounded-md border border-border/80 bg-muted/25 p-2.5">
            <div class="flex items-center gap-1 text-[10px] text-muted-foreground">
              <Compass class="h-3 w-3" aria-hidden="true" />
              方位角
            </div>
            <div class="mt-0.5 text-xs font-semibold tabular-nums text-foreground">
              {{ metrics.bearingDeg.toFixed(1) }}°
            </div>
            <div class="text-[10px] text-muted-foreground">{{ metrics.bearingLabel }}</div>
          </div>
        </div>

        <!-- Detailed spatial metrics table -->
        <dl class="divide-y divide-border/70 rounded-md border border-border/80 bg-muted/15 px-2.5 py-1">
          <div class="flex items-center justify-between gap-2 py-1.5">
            <dt class="text-muted-foreground">部件 / 顶点 / 自交</dt>
            <dd class="font-mono text-[10px] tabular-nums text-foreground">
              {{ metrics.partCount }} 部件 · {{ metrics.vertexCount }} 点 · {{ metrics.selfIntersectionCount }} 自交
            </dd>
          </div>
          <div v-if="metrics.centroidLonLat" class="flex items-center justify-between gap-2 py-1.5">
            <dt class="text-muted-foreground">几何质心</dt>
            <dd class="flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-foreground">
              <span>{{ formatLonLat(metrics.centroidLonLat) }}</span>
              <button
                v-if="metrics.centroid"
                type="button"
                class="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] transition-colors hover:bg-accent"
                @click="emit('materializePoints', [metrics.centroid], '质心')"
              >
                落图
              </button>
            </dd>
          </div>
          <div v-if="metrics.midpointLonLat" class="flex items-center justify-between gap-2 py-1.5">
            <dt class="text-muted-foreground">路径中点</dt>
            <dd class="flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-foreground">
              <span>{{ formatLonLat(metrics.midpointLonLat) }}</span>
              <button
                v-if="metrics.midpoint"
                type="button"
                class="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] transition-colors hover:bg-accent"
                @click="emit('materializePoints', [metrics.midpoint], '中点')"
              >
                落图
              </button>
            </dd>
          </div>
          <div v-if="metrics.minPairDistanceM !== undefined" class="flex items-center justify-between gap-2 py-1.5">
            <dt class="text-muted-foreground">点集最邻近 / 最远距</dt>
            <dd class="font-mono text-[10px] tabular-nums text-foreground">
              {{ formatDistance(metrics.minPairDistanceM) }} / {{ formatDistance(metrics.maxPairDistanceM || 0) }}
            </dd>
          </div>
          <div v-if="metrics.convexHullAreaKm2 !== undefined" class="flex items-center justify-between gap-2 py-1.5">
            <dt class="text-muted-foreground">点集凸包面积</dt>
            <dd class="font-mono text-[10px] tabular-nums text-foreground">
              {{ metrics.convexHullAreaKm2.toFixed(3) }} km²
            </dd>
          </div>
          <div v-if="metrics.overlapAreaKm2 !== undefined" class="flex items-center justify-between gap-2 py-1.5">
            <dt class="text-muted-foreground">双面重叠 / 空间关系</dt>
            <dd class="text-right font-mono text-[10px] tabular-nums text-foreground">
              {{ metrics.overlapAreaKm2.toFixed(3) }} km² ({{ (metrics.overlapPercent || 0).toFixed(1) }}%) ·
              {{ relationLabel }}
            </dd>
          </div>
          <div v-if="metrics.unionAreaKm2 !== undefined" class="flex items-center justify-between gap-2 py-1.5">
            <dt class="text-muted-foreground">多面并集总面积</dt>
            <dd class="font-mono text-[10px] tabular-nums text-foreground">
              {{ metrics.unionAreaKm2.toFixed(3) }} km²
            </dd>
          </div>
          <div v-if="metrics.nearestDistanceM !== undefined" class="flex items-center justify-between gap-2 py-1.5">
            <dt class="flex items-center gap-1 text-muted-foreground">
              <Ruler class="h-3 w-3" aria-hidden="true" />
              点到图形最近距
            </dt>
            <dd class="flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-foreground">
              <span>
                {{ formatDistance(metrics.nearestDistanceM) }}
                <template v-if="metrics.pointInsidePolygon !== undefined">
                  ({{ metrics.pointInsidePolygon ? '面内' : '面外' }})
                </template>
              </span>
              <button
                v-if="metrics.nearestFootPoint"
                type="button"
                class="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] transition-colors hover:bg-accent"
                @click="emit('materializePoints', [metrics.nearestFootPoint], '垂足')"
              >
                落图
              </button>
            </dd>
          </div>
          <div v-if="metrics.intersectionPoints.length > 0" class="flex items-center justify-between gap-2 py-1.5">
            <dt class="text-muted-foreground">几何交点数</dt>
            <dd class="flex items-center gap-1.5 font-mono text-[10px] tabular-nums text-foreground">
              <span>{{ metrics.intersectionPoints.length }} 处相交</span>
              <button
                type="button"
                class="rounded border border-border bg-card px-1.5 py-0.5 text-[10px] transition-colors hover:bg-accent"
                @click="emit('materializePoints', metrics.intersectionPoints, '交点')"
              >
                交点落图
              </button>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  </div>
</template>
