<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Title,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js';
import { Bar, Doughnut } from 'vue-chartjs';
import { Activity, Play } from 'lucide-vue-next';
import type { BenchmarkMetric, StudioFeatureSummary } from '../composables/usePlotStudio';

ChartJS.register(ArcElement, BarElement, CategoryScale, LinearScale, Title, Tooltip, Legend);

const props = defineProps<{
  featuresList: StudioFeatureSummary[];
  benchmarks: BenchmarkMetric[];
  isBenchmarking: boolean;
  resolvedTheme: 'light' | 'dark';
}>();

const emit = defineEmits<{
  (e: 'runBenchmarks'): void;
}>();

const palette = ref({
  text: '#334155',
  muted: '#64748b',
  grid: 'rgba(148, 163, 184, 0.25)',
  c1: '#2563eb',
  c2: '#10b981',
  c3: '#f59e0b',
  c4: '#ef4444',
  c5: '#8b5cf6',
});

function refreshChartTokens() {
  if (typeof window === 'undefined') return;
  const style = getComputedStyle(document.documentElement);
  palette.value = {
    text: style.getPropertyValue('--foreground').trim() || palette.value.text,
    muted: style.getPropertyValue('--muted-foreground').trim() || palette.value.muted,
    grid: style.getPropertyValue('--border').trim() || palette.value.grid,
    c1: style.getPropertyValue('--chart-1').trim() || palette.value.c1,
    c2: style.getPropertyValue('--chart-2').trim() || palette.value.c2,
    c3: style.getPropertyValue('--chart-3').trim() || palette.value.c3,
    c4: style.getPropertyValue('--chart-4').trim() || palette.value.c4,
    c5: style.getPropertyValue('--chart-5').trim() || palette.value.c5,
  };
}

let timer: number | undefined;
onMounted(() => {
  refreshChartTokens();
});

watch(
  () => props.resolvedTheme,
  () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(refreshChartTokens, 20);
  },
);

onBeforeUnmount(() => {
  window.clearTimeout(timer);
});

const groupStats = computed(() => {
  const map = new Map<string, { count: number; areaKm2: number; lengthKm: number }>();
  for (const item of props.featuresList) {
    const key = item.group || '默认图层';
    const current = map.get(key) ?? { count: 0, areaKm2: 0, lengthKm: 0 };
    current.count += 1;
    current.areaKm2 += item.areaKm2;
    current.lengthKm += item.lengthKm;
    map.set(key, current);
  }
  return Array.from(map.entries()).map(([group, val]) => ({ group, ...val }));
});

const totalAreaKm2 = computed(() =>
  props.featuresList.reduce((acc, item) => acc + item.areaKm2, 0),
);
const totalLengthKm = computed(() =>
  props.featuresList.reduce((acc, item) => acc + item.lengthKm, 0),
);

const groupChartData = computed<ChartData<'doughnut'>>(() => {
  const ringColors = [
    palette.value.c1,
    palette.value.c2,
    palette.value.c3,
    palette.value.c4,
    palette.value.c5,
    '#0ea5e9',
    '#ec4899',
    '#14b8a6',
  ];
  return {
    labels: groupStats.value.length ? groupStats.value.map((g) => g.group) : ['暂无数据'],
    datasets: [
      {
        data: groupStats.value.length ? groupStats.value.map((g) => g.count) : [1],
        backgroundColor: groupStats.value.length
          ? groupStats.value.map((_, i) => ringColors[i % ringColors.length])
          : [palette.value.grid],
        borderWidth: 1,
      },
    ],
  };
});

const doughnutOptions = computed<ChartOptions<'doughnut'>>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  animation: false,
  plugins: {
    legend: {
      position: 'bottom',
      labels: {
        color: palette.value.muted,
        boxWidth: 10,
        font: { size: 11 },
      },
    },
  },
}));

const areaBarData = computed<ChartData<'bar'>>(() => {
  const polygons = props.featuresList
    .filter((f) => f.isPolygon && f.areaKm2 > 0)
    .slice(0, 6);
  return {
    labels: polygons.length ? polygons.map((p) => (p.name || p.label).slice(0, 8)) : ['暂无面要素'],
    datasets: [
      {
        label: '覆盖面积 (km²)',
        data: polygons.length ? polygons.map((p) => Number(p.areaKm2.toFixed(2))) : [0],
        backgroundColor: palette.value.c2,
        borderRadius: 4,
      },
    ],
  };
});

const barOptions = computed<ChartOptions<'bar'>>(() => ({
  responsive: true,
  maintainAspectRatio: false,
  plugins: {
    legend: {
      display: false,
    },
  },
  scales: {
    x: {
      ticks: { color: palette.value.muted, font: { size: 10 } },
      grid: { display: false },
    },
    y: {
      ticks: { color: palette.value.muted, font: { size: 10 } },
      grid: { color: palette.value.grid },
    },
  },
}));
</script>

<template>
  <div class="space-y-4">
    <!-- KPI Summary Cards -->
    <div class="grid grid-cols-3 gap-2">
      <div class="rounded-lg border border-border bg-background p-2.5">
        <div class="text-[10px] text-muted-foreground">总要素</div>
        <div class="mt-0.5 text-base font-bold tabular-nums text-foreground">
          {{ featuresList.length }}
        </div>
      </div>
      <div class="rounded-lg border border-border bg-background p-2.5">
        <div class="text-[10px] text-muted-foreground">管控总面积</div>
        <div class="mt-0.5 text-base font-bold tabular-nums text-foreground">
          {{ totalAreaKm2.toFixed(1) }}
          <span class="text-[10px] font-normal text-muted-foreground">km²</span>
        </div>
      </div>
      <div class="rounded-lg border border-border bg-background p-2.5">
        <div class="text-[10px] text-muted-foreground">廊道总里程</div>
        <div class="mt-0.5 text-base font-bold tabular-nums text-foreground">
          {{ totalLengthKm.toFixed(1) }}
          <span class="text-[10px] font-normal text-muted-foreground">km</span>
        </div>
      </div>
    </div>

    <!-- Chart 1: Group Doughnut -->
    <figure class="rounded-lg border border-border bg-background p-3">
      <figcaption class="mb-2 text-xs font-semibold text-foreground">
        态势分组要素占比（实时联动）
      </figcaption>
      <div class="h-44">
        <Doughnut :data="groupChartData" :options="doughnutOptions" />
      </div>
    </figure>

    <!-- Chart 2: Polygon Area Coverage -->
    <figure class="rounded-lg border border-border bg-background p-3">
      <figcaption class="mb-2 text-xs font-semibold text-foreground">
        面状管控区覆盖面积对比 (km²)
      </figcaption>
      <div class="h-40">
        <Bar :data="areaBarData" :options="barOptions" />
      </div>
    </figure>

    <!-- Live 1K / 10K Rendering Benchmark -->
    <section class="rounded-lg border border-border bg-background p-3">
      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="flex items-center gap-1.5 text-xs font-semibold text-foreground whitespace-nowrap">
            <Activity class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            <span>OpenLayers 渲染性能压测</span>
          </h3>
          <button
            type="button"
            class="inline-flex min-h-7 shrink-0 items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-[11px] font-medium whitespace-nowrap text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
            :disabled="isBenchmarking"
            @click="emit('runBenchmarks')"
          >
            <Play class="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{{ isBenchmarking ? '测算 30 帧中…' : '运行 1K/10K 压测' }}</span>
          </button>
        </div>
        <p class="text-[11px] leading-relaxed text-muted-foreground">
          在临时 VectorLayer 上采样 30 帧渲染耗时、平均 FPS 与空间索引命中数。
        </p>
      </div>

      <div v-if="benchmarks.length > 0" class="mt-2.5 space-y-1.5">
        <div
          v-for="bm in benchmarks"
          :key="bm.targetCount"
          class="flex items-center justify-between rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-[11px]"
        >
          <span class="font-semibold text-foreground">{{ bm.label }}</span>
          <span class="tabular-nums text-muted-foreground">
            {{ bm.avgFps }} FPS · P95 {{ bm.p95Ms }} ms · 建索引 {{ bm.buildMs }} ms
          </span>
        </div>
      </div>
    </section>

    <!-- Accessible Data Table Alternative -->
    <div class="overflow-x-auto rounded-lg border border-border bg-background">
      <table class="w-full border-collapse text-left text-[11px]">
        <caption class="border-b border-border px-3 py-2 text-left font-semibold text-foreground">
          各分组态势量化明细表
        </caption>
        <thead class="bg-muted/50 text-muted-foreground">
          <tr>
            <th scope="col" class="px-3 py-1.5 font-medium">分组</th>
            <th scope="col" class="px-2 py-1.5 text-right font-medium">数量</th>
            <th scope="col" class="px-2 py-1.5 text-right font-medium">面积(km²)</th>
            <th scope="col" class="px-3 py-1.5 text-right font-medium">里程(km)</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="row in groupStats"
            :key="row.group"
            class="border-t border-border/70 text-foreground"
          >
            <th scope="row" class="px-3 py-1.5 font-medium">{{ row.group }}</th>
            <td class="px-2 py-1.5 text-right tabular-nums">{{ row.count }}</td>
            <td class="px-2 py-1.5 text-right tabular-nums">{{ row.areaKm2.toFixed(2) }}</td>
            <td class="px-3 py-1.5 text-right tabular-nums">{{ row.lengthKm.toFixed(2) }}</td>
          </tr>
          <tr v-if="groupStats.length === 0">
            <td colspan="4" class="px-3 py-3 text-center text-muted-foreground">当前画布暂无要素</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
