<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import {
  Switch,
  SwitchGroup,
  SwitchLabel,
  Tab,
  TabGroup,
  TabList,
  TabPanel,
  TabPanels,
} from '@headlessui/vue';
import {
  AlertTriangle,
  ArrowLeftRight,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Download,
  Lock,
  Move,
  RotateCcw,
  Sliders,
  Trash2,
  Upload,
} from 'lucide-vue-next';
import AnalyticsPanel from './AnalyticsPanel.vue';
import ShapeIcon from './ShapeIcon.vue';
import SpatialOpsPanel from './SpatialOpsPanel.vue';
import type { BenchmarkMetric, StudioFeatureSummary } from '../composables/usePlotStudio';
import { METEOROLOGICAL_UI_CAPABILITIES } from '../data/catalog';
import type { Coordinate } from 'ol-plot';
import {
  DEFAULT_METEOROLOGICAL_THEME,
  listWeatherSymbols,
  type MeteorologicalFrontActivity,
  type MeteorologicalLevelType,
  type MeteorologicalLinePattern,
  type MeteorologicalStatus,
  type WeatherAreaBorderStyle,
  type WeatherAreaKind,
  type WeatherAreaPatternKind,
} from 'ol-plot/meteorology';
import type { Operation, SpatialMetricsReport } from 'ol-plot/topology';

const props = withDefaults(
  defineProps<{
    selectedTabIndex?: number;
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
      meteoSymbolSide: 'left' | 'right';
      meteoFlowDirection: 'forward' | 'reverse';
      meteoPhase: 0 | 1;
      meteoHollow: boolean;
      meteoFrontActivity: MeteorologicalFrontActivity;
      meteoSymbolSpacingPx: number;
      meteoLinePattern: '' | MeteorologicalLinePattern;
      meteoColor: string;
      meteoLabel: string;
      meteoShowLabel: boolean;
      meteoLevel: string;
      meteoLevelType: '' | MeteorologicalLevelType;
      meteoValue: string;
      meteoUnit: string;
      meteoIntensity: string;
      meteoStatus: '' | MeteorologicalStatus;
      meteoValidTime: string;
      meteoShowConvergenceCue: boolean;
      meteoShowDecorations: boolean;
      meteoAreaKind: WeatherAreaKind;
      meteoPatternKind: WeatherAreaPatternKind;
      meteoBorderStyle: WeatherAreaBorderStyle;
      meteoPatternSpacingPx: number;
      meteoPatternAngleDeg: number;
      meteoSymbolId: string;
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
    meteorologicalCount: number;
    benchmarks: BenchmarkMetric[];
    isBenchmarking: boolean;
    isExporting: boolean;
    resolvedTheme: 'light' | 'dark';
  }>(),
  {
    selectedTabIndex: 0,
  },
);

const emit = defineEmits<{
  (e: 'update:selectedTabIndex', index: number): void;
  (e: 'saveMeta'): void;
  (e: 'saveStyle'): void;
  (e: 'saveMarker'): void;
  (e: 'saveMeteorology'): void;
  (e: 'flipMeteoSide'): void;
  (e: 'reverseMeteoDirection'): void;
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
  (e: 'exportJson', kind: 'scene' | 'geojson' | 'meteo-geojson'): void;
  (e: 'importJson', raw: string): void;
  (e: 'exportPng', ratio: 1 | 2): void;
  (e: 'runBenchmarks'): void;
}>();

const fileInput = ref<HTMLInputElement | null>(null);
const markerColorInputId = useId();
const markerScaleRangeId = useId();
const meteoColorInputId = useId();
const meteoSpacingRangeId = useId();
const meteoPatternSpacingRangeId = useId();
const meteoPatternAngleRangeId = useId();
const strokeColorInputId = useId();
const strokeWidthRangeId = useId();
const fillColorInputId = useId();

const meteoType = computed(() => props.primarySelected?.meteoType ?? null);
const meteoCaps = computed(() => (meteoType.value ? METEOROLOGICAL_UI_CAPABILITIES[meteoType.value] : null));
const isMeteoFront = computed(() => Boolean(meteoCaps.value?.isFront));
const isMeteoDirectional = computed(() => Boolean(meteoCaps.value?.isDirectional));
const isWeatherArea = computed(() => Boolean(meteoCaps.value?.isWeatherArea));
const weatherSymbolOptions = computed(() => listWeatherSymbols());
const hasMeteoPhase = computed(() => Boolean(meteoCaps.value?.hasPhase));
const hasMeteoSpacing = computed(() => {
  if (!meteoCaps.value?.hasSpacing) return false;
  if (
    meteoType.value === 'ShearLine' &&
    (props.inspectorDraft.meteoLinePattern === 'double-dashed' ||
      (!props.inspectorDraft.meteoLinePattern && DEFAULT_METEOROLOGICAL_THEME.ShearLine.shearMode === 'double-dashed'))
  ) {
    return false;
  }
  if (meteoType.value === 'ConvergenceLine' && !props.inspectorDraft.meteoShowConvergenceCue) {
    return false;
  }
  return true;
});
const hasMeteoLinePattern = computed(() => Boolean(meteoCaps.value?.hasLinePattern));
const meteoDefaultColor = computed(() =>
  meteoType.value ? DEFAULT_METEOROLOGICAL_THEME[meteoType.value].color : '#2878c8',
);
const isMeteoCustomColor = computed(
  () => props.inspectorDraft.meteoColor.toLowerCase() !== meteoDefaultColor.value.toLowerCase(),
);

const meteoLinePatternOptions = computed<Array<{ value: '' | MeteorologicalLinePattern; label: string }>>(() => {
  if (meteoType.value === 'ShearLine') {
    return [
      { value: '', label: '默认（跟随主题）' },
      { value: 'double-dashed', label: '平行双虚线 (double-dashed)' },
    ];
  }
  if (meteoType.value === 'SquallLine') {
    return [
      { value: '', label: '默认（短实线+点）' },
      { value: 'dash-dot', label: '点划线 (dash-dot)' },
      { value: 'dash-dot-dot', label: '双点划线 (dash-dot-dot)' },
      { value: 'dashed', label: '虚线 (dashed)' },
    ];
  }
  return [
    { value: '', label: '主题默认' },
    { value: 'solid', label: '实线 (solid)' },
    { value: 'dashed', label: '虚线 (dashed)' },
    { value: 'dash-dot', label: '点划线 (dash-dot)' },
  ];
});

function parseHexFromCssColor(raw: string, fallback = '#2563eb'): string {
  const trimmed = raw.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch) {
    const body = hexMatch[1];
    if (body.length === 3) {
      return `#${body[0]}${body[0]}${body[1]}${body[1]}${body[2]}${body[2]}`.toLowerCase();
    }
    return `#${body}`.toLowerCase();
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(trimmed);
  if (rgbMatch) {
    const parts = [rgbMatch[1], rgbMatch[2], rgbMatch[3]].map((n) =>
      Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'),
    );
    return `#${parts.join('')}`;
  }
  return fallback;
}

const fillSwatchHex = computed(() => parseHexFromCssColor(props.inspectorDraft.fillColor, '#2563eb'));

function onFillSwatchInput(event: Event) {
  const hex = (event.target as HTMLInputElement).value;
  const rgb = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!rgb) {
    props.inspectorDraft.fillColor = hex;
    return;
  }
  const alphaMatch = /^rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([0-9.]+)\s*\)$/i.exec(
    props.inspectorDraft.fillColor.trim(),
  );
  if (alphaMatch) {
    const r = parseInt(rgb[1], 16);
    const g = parseInt(rgb[2], 16);
    const b = parseInt(rgb[3], 16);
    props.inspectorDraft.fillColor = `rgba(${r}, ${g}, ${b}, ${alphaMatch[1]})`;
  } else {
    props.inspectorDraft.fillColor = hex;
  }
}

function setMeteoPhase(phase: 0 | 1) {
  props.inspectorDraft.meteoPhase = phase;
  emit('saveMeteorology');
}

function resetMeteoColor() {
  props.inspectorDraft.meteoColor = meteoDefaultColor.value;
  emit('saveMeteorology');
}

function updateMeteoBool(
  key: 'meteoShowConvergenceCue' | 'meteoShowDecorations' | 'meteoShowLabel' | 'meteoHollow',
  value: boolean,
) {
  props.inspectorDraft[key] = value;
  emit('saveMeteorology');
}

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
    <TabGroup
      as="div"
      :selected-index="selectedTabIndex"
      class="flex min-h-0 flex-1 flex-col"
      @change="emit('update:selectedTabIndex', $event)"
    >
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
        <TabPanel class="flex flex-col gap-3">
          <div
            v-if="!primarySelected"
            class="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground"
          >
            <Sliders class="mx-auto mb-1.5 h-5 w-5 opacity-60" aria-hidden="true" />
            <template v-if="selectedCount > 1">
              当前已多选 {{ selectedCount }} 个要素，可前往“空间运算”或“高级编辑”执行对齐、分布或布尔运算。
            </template>
            <template v-else>
              在地图上单击任意已标绘要素，即可在此精确编辑样式、控制点与保护锁。
            </template>
          </div>

          <template v-else>
            <div class="rounded-lg border border-border bg-muted/30 p-3">
              <div class="flex items-center justify-between gap-2">
                <div class="flex min-w-0 flex-1 items-center gap-2">
                  <span
                    class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border/80 bg-background text-foreground"
                  >
                    <ShapeIcon
                      :type="primarySelected.iconType"
                      :color="primarySelected.isTextBox ? undefined : primarySelected.strokeColor"
                      class="h-4 w-4 shrink-0"
                    />
                  </span>
                  <span
                    class="min-w-0 flex-1 truncate text-xs font-semibold text-foreground"
                    :title="`${primarySelected.label} · ${primarySelected.id}`"
                  >
                    {{ primarySelected.label }} · {{ primarySelected.id.slice(0, 8) }}
                  </span>
                </div>
                <button
                  type="button"
                  class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium whitespace-nowrap transition-colors hover:bg-accent"
                  @click="emit('toggleLock', primarySelected.id)"
                >
                  <Lock class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{{ primarySelected.locked ? '解除锁定' : '锁定要素' }}</span>
                </button>
              </div>
            </div>

            <!-- Metadata -->
            <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
              <h3 class="text-xs font-semibold leading-none text-foreground">要素标识与分组</h3>

              <label class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">态势名称</span>
                <input
                  v-model="inspectorDraft.name"
                  type="text"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>

              <label class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">所属分组</span>
                <input
                  v-model="inspectorDraft.group"
                  type="text"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>

              <label v-if="primarySelected.hasAnnotation" class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">注记文本</span>
                <input
                  v-model="inspectorDraft.annotationText"
                  type="text"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>

              <button
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('saveMeta')"
              >
                保存名称与分组
              </button>
            </section>

            <!-- Special Marker Appearance OR Meteorological Inspector OR Standard Vector Style -->
            <section
              v-if="primarySelected.isSpecialMarker"
              class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3"
            >
              <h3 class="text-xs font-semibold leading-none text-foreground">特殊标记点外观</h3>

              <label class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">图标下方标注文字</span>
                <input
                  v-model="inspectorDraft.markerLabel"
                  type="text"
                  placeholder="可选，如：临时安置站"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>

              <!-- Standardized Color Row: swatch + hex input -->
              <div class="flex flex-col gap-1.5">
                <label
                  :for="markerColorInputId"
                  class="text-xs font-medium leading-none text-muted-foreground"
                >
                  标记主色调
                </label>
                <div class="flex items-center gap-2">
                  <input
                    :id="markerColorInputId"
                    v-model="inspectorDraft.markerColor"
                    type="color"
                    :disabled="primarySelected.locked"
                    class="h-8 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-background p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <input
                    v-model="inspectorDraft.markerColor"
                    type="text"
                    aria-label="标记主色调十六进制色值"
                    :disabled="primarySelected.locked"
                    class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              </div>

              <!-- Standardized Range Row: label + output over aligned slider -->
              <div class="flex flex-col gap-1.5">
                <div class="flex items-center justify-between gap-2">
                  <label
                    :for="markerScaleRangeId"
                    class="text-xs font-medium leading-none text-muted-foreground"
                  >
                    图标缩放比例
                  </label>
                  <output
                    :for="markerScaleRangeId"
                    class="font-mono text-xs font-medium tabular-nums text-foreground"
                  >
                    {{ inspectorDraft.markerScale.toFixed(1) }}x
                  </output>
                </div>
                <input
                  :id="markerScaleRangeId"
                  v-model.number="inspectorDraft.markerScale"
                  type="range"
                  min="0.6"
                  max="2.0"
                  step="0.1"
                  :disabled="primarySelected.locked"
                  class="h-5 w-full accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <div v-if="primarySelected.plotType === 'Favorite'" class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">收藏图标形态</span>
                <div class="grid grid-cols-2 gap-2.5" role="group" aria-label="收藏图标形态">
                  <button
                    type="button"
                    :disabled="primarySelected.locked"
                    :aria-pressed="inspectorDraft.markerVariant === 'star'"
                    class="h-8 rounded-md border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45"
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
                    :aria-pressed="inspectorDraft.markerVariant === 'heart'"
                    class="h-8 rounded-md border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45"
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
              </div>

              <button
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center rounded-md border border-input bg-secondary px-3 text-xs font-medium text-secondary-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('saveMarker')"
              >
                应用特殊标记外观
              </button>
            </section>

            <!-- Dedicated Meteorological Inspector (never calls generic applyInspectorStyle) -->
            <section
              v-else-if="primarySelected.isMeteorological"
              aria-label="气象标绘专属属性"
              class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3"
            >
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-xs font-semibold leading-none text-foreground">气象标绘参数</h3>
                <span class="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                  {{ primarySelected.plotType }}
                </span>
              </div>

              <!-- One-click Front Flip -->
              <button
                v-if="isMeteoFront"
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('flipMeteoSide')"
              >
                <ArrowLeftRight class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>翻转符号侧</span>
                <span class="text-[11px] font-normal text-muted-foreground">
                  （{{
                    meteoType === 'StationaryFront'
                      ? inspectorDraft.meteoSymbolSide === 'right'
                        ? '暖锋半圆在右'
                        : '暖锋半圆在左'
                      : inspectorDraft.meteoSymbolSide === 'right'
                        ? '当前右侧'
                        : '当前左侧'
                  }}）
                </span>
              </button>

              <!-- One-click Flow Direction Reverse -->
              <button
                v-if="isMeteoDirectional"
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('reverseMeteoDirection')"
              >
                <ArrowLeftRight class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span>反向流向</span>
                <span class="text-[11px] font-normal text-muted-foreground">
                  （当前{{ inspectorDraft.meteoFlowDirection === 'reverse' ? '反向' : '正向' }}）
                </span>
              </button>

              <!-- Phase Toggle (StationaryFront / OccludedFront) -->
              <div v-if="hasMeteoPhase" class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">起手符号相位</span>
                <div class="grid grid-cols-2 gap-2.5" role="group" aria-label="起手符号相位">
                  <button
                    type="button"
                    :disabled="primarySelected.locked"
                    :aria-pressed="inspectorDraft.meteoPhase === 0"
                    class="h-8 rounded-md border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45"
                    :class="
                      inspectorDraft.meteoPhase === 0
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-input bg-background text-foreground hover:bg-accent'
                    "
                    @click="setMeteoPhase(0)"
                  >
                    半圆优先
                  </button>
                  <button
                    type="button"
                    :disabled="primarySelected.locked"
                    :aria-pressed="inspectorDraft.meteoPhase === 1"
                    class="h-8 rounded-md border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45"
                    :class="
                      inspectorDraft.meteoPhase === 1
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-input bg-background text-foreground hover:bg-accent'
                    "
                    @click="setMeteoPhase(1)"
                  >
                    三角优先
                  </button>
                </div>
              </div>

              <!-- Front Activity & Hollow Upper-Air Front Controls -->
              <div v-if="isMeteoFront" class="flex flex-col gap-2.5">
                <SwitchGroup
                  as="div"
                  class="flex min-h-8 items-center justify-between gap-3 rounded-md border border-border/70 bg-muted/20 px-2.5 py-1.5"
                >
                  <SwitchLabel class="flex-1 cursor-pointer text-xs font-medium text-foreground select-none">
                    空心高空锋 (hollow)
                  </SwitchLabel>
                  <Switch
                    :model-value="inspectorDraft.meteoHollow"
                    :disabled="primarySelected.locked"
                    class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                    :class="inspectorDraft.meteoHollow ? 'bg-primary' : 'bg-input'"
                    @update:model-value="updateMeteoBool('meteoHollow', $event)"
                  >
                    <span
                      aria-hidden="true"
                      class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition"
                      :class="inspectorDraft.meteoHollow ? 'translate-x-3' : 'translate-x-0'"
                    />
                  </Switch>
                </SwitchGroup>

                <label class="flex flex-col gap-1.5">
                  <span class="text-xs font-medium leading-none text-muted-foreground">锋生 / 锋消形态</span>
                  <select
                    v-model="inspectorDraft.meteoFrontActivity"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                    @change="emit('saveMeteorology')"
                  >
                    <option value="normal">正常锋面 (normal)</option>
                    <option value="frontogenesis">锋生 · 增强 (frontogenesis)</option>
                    <option value="frontolysis">锋消 · 减弱 (frontolysis)</option>
                  </select>
                </label>
              </div>

              <!-- WeatherArea / PrecipitationArea Controls -->
              <div v-if="isWeatherArea" class="flex flex-col gap-3">
                <div class="grid grid-cols-2 gap-2.5">
                  <label class="flex min-w-0 flex-col gap-1.5">
                    <span class="text-xs font-medium leading-none text-muted-foreground">天气区类型</span>
                    <select
                      v-model="inspectorDraft.meteoAreaKind"
                      :disabled="primarySelected.locked"
                      class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                      @change="emit('saveMeteorology')"
                    >
                      <option value="precipitation">降水 (precipitation)</option>
                      <option value="fog">大雾 (fog)</option>
                      <option value="dust">沙尘 (dust)</option>
                      <option value="icing">积冰 (icing)</option>
                      <option value="turbulence">颠簸 (turbulence)</option>
                      <option value="convective">对流云 (convective)</option>
                    </select>
                  </label>
                  <label class="flex min-w-0 flex-col gap-1.5">
                    <span class="text-xs font-medium leading-none text-muted-foreground">边界样式</span>
                    <select
                      v-model="inspectorDraft.meteoBorderStyle"
                      :disabled="primarySelected.locked"
                      class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                      @change="emit('saveMeteorology')"
                    >
                      <option value="solid">实线 (solid)</option>
                      <option value="dashed">虚线 (dashed)</option>
                      <option value="scalloped">扇贝云边 (scalloped)</option>
                    </select>
                  </label>
                </div>

                <div class="grid grid-cols-2 gap-2.5">
                  <label class="flex min-w-0 flex-col gap-1.5">
                    <span class="text-xs font-medium leading-none text-muted-foreground">填充纹理</span>
                    <select
                      v-model="inspectorDraft.meteoPatternKind"
                      :disabled="primarySelected.locked"
                      class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                      @change="emit('saveMeteorology')"
                    >
                      <option value="solid">纯色填充 (solid)</option>
                      <option value="hatch">平行斜线 (hatch)</option>
                      <option value="crosshatch">交叉网纹 (crosshatch)</option>
                      <option value="dots">点阵 (dots)</option>
                      <option value="horizontal-bars">水平条纹 (horizontal-bars)</option>
                      <option value="anchored-symbol">锚点徽章 (anchored-symbol)</option>
                    </select>
                  </label>
                  <label class="flex min-w-0 flex-col gap-1.5">
                    <span class="text-xs font-medium leading-none text-muted-foreground">内部符号</span>
                    <select
                      v-model="inspectorDraft.meteoSymbolId"
                      :disabled="primarySelected.locked"
                      class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                      @change="emit('saveMeteorology')"
                    >
                      <option value="">跟随类型默认</option>
                      <option
                        v-for="symId in weatherSymbolOptions"
                        :key="symId"
                        :value="symId"
                      >
                        {{ symId }}
                      </option>
                    </select>
                  </label>
                </div>

                <div class="flex flex-col gap-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <label
                      :for="meteoPatternSpacingRangeId"
                      class="text-xs font-medium leading-none text-muted-foreground"
                    >
                      纹理间距 (px)
                    </label>
                    <output
                      :for="meteoPatternSpacingRangeId"
                      class="font-mono text-xs text-foreground"
                    >
                      {{ inspectorDraft.meteoPatternSpacingPx }}px
                    </output>
                  </div>
                  <input
                    :id="meteoPatternSpacingRangeId"
                    v-model.number="inspectorDraft.meteoPatternSpacingPx"
                    type="range"
                    min="6"
                    max="48"
                    step="2"
                    :disabled="primarySelected.locked"
                    class="h-5 w-full accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                    @change="emit('saveMeteorology')"
                  />
                </div>

                <div class="flex flex-col gap-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <label
                      :for="meteoPatternAngleRangeId"
                      class="text-xs font-medium leading-none text-muted-foreground"
                    >
                      纹理角度 (°)
                    </label>
                    <output
                      :for="meteoPatternAngleRangeId"
                      class="font-mono text-xs text-foreground"
                    >
                      {{ inspectorDraft.meteoPatternAngleDeg }}°
                    </output>
                  </div>
                  <input
                    :id="meteoPatternAngleRangeId"
                    v-model.number="inspectorDraft.meteoPatternAngleDeg"
                    type="range"
                    min="-90"
                    max="90"
                    step="5"
                    :disabled="primarySelected.locked"
                    class="h-5 w-full accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                    @change="emit('saveMeteorology')"
                  />
                </div>
              </div>

              <!-- Standardized Color Row: swatch + hex input + reset button -->
              <div class="flex flex-col gap-1.5">
                <label
                  :for="meteoColorInputId"
                  class="text-xs font-medium leading-none text-muted-foreground"
                >
                  主色覆写
                </label>
                <div class="flex items-center gap-2">
                  <input
                    :id="meteoColorInputId"
                    v-model="inspectorDraft.meteoColor"
                    type="color"
                    :disabled="primarySelected.locked"
                    class="h-8 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-background p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <input
                    v-model="inspectorDraft.meteoColor"
                    type="text"
                    aria-label="主色覆写十六进制色值"
                    :disabled="primarySelected.locked"
                    class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <button
                    type="button"
                    :disabled="primarySelected.locked || !isMeteoCustomColor"
                    class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-45"
                    title="恢复默认主题色"
                    @click="resetMeteoColor"
                  >
                    <RotateCcw class="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>默认</span>
                  </button>
                </div>
              </div>

              <!-- Standardized Range Row: Symbol Spacing -->
              <div v-if="hasMeteoSpacing" class="flex flex-col gap-1.5">
                <div class="flex items-center justify-between gap-2">
                  <label
                    :for="meteoSpacingRangeId"
                    class="text-xs font-medium leading-none text-muted-foreground"
                  >
                    符号间距 (px)
                  </label>
                  <input
                    v-model.number="inspectorDraft.meteoSymbolSpacingPx"
                    type="number"
                    min="16"
                    max="160"
                    step="2"
                    aria-label="符号间距像素数值"
                    :disabled="primarySelected.locked"
                    class="h-7 w-16 rounded-md border border-input bg-background px-2 text-right font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
                <input
                  :id="meteoSpacingRangeId"
                  v-model.number="inspectorDraft.meteoSymbolSpacingPx"
                  type="range"
                  min="16"
                  max="160"
                  step="2"
                  :disabled="primarySelected.locked"
                  class="h-5 w-full accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <!-- Line Pattern (RidgeAxis / TroughAxis / ShearLine / SquallLine) -->
              <label v-if="hasMeteoLinePattern" class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">
                  {{ meteoType === 'ShearLine' ? '切变线样式' : '线型样式' }}
                </span>
                <select
                  v-model="inspectorDraft.meteoLinePattern"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  @change="emit('saveMeteorology')"
                >
                  <option
                    v-for="opt in meteoLinePatternOptions"
                    :key="opt.value"
                    :value="opt.value"
                  >
                    {{ opt.label }}
                  </option>
                </select>
              </label>

              <!-- Unified Accessible Headless UI Switch Rows -->
              <div class="flex flex-col gap-2">
                <SwitchGroup
                  v-if="meteoType === 'ConvergenceLine'"
                  as="div"
                  class="flex min-h-8 items-center justify-between gap-3 rounded-md border border-border/70 bg-muted/20 px-2.5 py-1.5"
                >
                  <SwitchLabel class="flex-1 cursor-pointer text-xs font-medium text-foreground select-none">
                    显示双侧辐合箭头
                  </SwitchLabel>
                  <Switch
                    :model-value="inspectorDraft.meteoShowConvergenceCue"
                    :disabled="primarySelected.locked"
                    class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                    :class="inspectorDraft.meteoShowConvergenceCue ? 'bg-primary' : 'bg-input'"
                    @update:model-value="updateMeteoBool('meteoShowConvergenceCue', $event)"
                  >
                    <span
                      aria-hidden="true"
                      class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition"
                      :class="inspectorDraft.meteoShowConvergenceCue ? 'translate-x-3' : 'translate-x-0'"
                    />
                  </Switch>
                </SwitchGroup>

                <SwitchGroup
                  v-if="meteoType === 'ThunderstormArea' || isWeatherArea"
                  as="div"
                  class="flex min-h-8 items-center justify-between gap-3 rounded-md border border-border/70 bg-muted/20 px-2.5 py-1.5"
                >
                  <SwitchLabel class="flex-1 cursor-pointer text-xs font-medium text-foreground select-none">
                    {{ meteoType === 'ThunderstormArea' ? '显示内部雷电装饰' : '显示内部天气徽章' }}
                  </SwitchLabel>
                  <Switch
                    :model-value="inspectorDraft.meteoShowDecorations"
                    :disabled="primarySelected.locked"
                    class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                    :class="inspectorDraft.meteoShowDecorations ? 'bg-primary' : 'bg-input'"
                    @update:model-value="updateMeteoBool('meteoShowDecorations', $event)"
                  >
                    <span
                      aria-hidden="true"
                      class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition"
                      :class="inspectorDraft.meteoShowDecorations ? 'translate-x-3' : 'translate-x-0'"
                    />
                  </Switch>
                </SwitchGroup>

                <SwitchGroup
                  as="div"
                  class="flex min-h-8 items-center justify-between gap-3 rounded-md border border-border/70 bg-muted/20 px-2.5 py-1.5"
                >
                  <SwitchLabel class="flex-1 cursor-pointer text-xs font-medium text-foreground select-none">
                    显示地图标签
                  </SwitchLabel>
                  <Switch
                    :model-value="inspectorDraft.meteoShowLabel"
                    :disabled="primarySelected.locked"
                    class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                    :class="inspectorDraft.meteoShowLabel ? 'bg-primary' : 'bg-input'"
                    @update:model-value="updateMeteoBool('meteoShowLabel', $event)"
                  >
                    <span
                      aria-hidden="true"
                      class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition"
                      :class="inspectorDraft.meteoShowLabel ? 'translate-x-3' : 'translate-x-0'"
                    />
                  </Switch>
                </SwitchGroup>
              </div>

              <!-- Label Text Override -->
              <label class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">
                  标签文本（留空自动拼装）
                </span>
                <input
                  v-model="inspectorDraft.meteoLabel"
                  type="text"
                  placeholder="如：主冷锋 / 500 hPa"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>

              <!-- Value & Unit (JetAxis) -->
              <div v-if="meteoType === 'JetAxis'" class="grid grid-cols-2 gap-2.5">
                <label class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-xs font-medium leading-none text-muted-foreground">风速数值</span>
                  <input
                    v-model="inspectorDraft.meteoValue"
                    type="number"
                    step="any"
                    placeholder="如 70"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>
                <label class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-xs font-medium leading-none text-muted-foreground">单位</span>
                  <input
                    v-model="inspectorDraft.meteoUnit"
                    type="text"
                    placeholder="kt / m/s"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>
              </div>

              <!-- Intensity (ThunderstormArea / WeatherArea / PrecipitationArea) -->
              <label v-if="meteoCaps?.hasIntensity" class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">
                  {{ meteoType === 'ThunderstormArea' ? '雷暴强度等级' : '强度 / 现象等级' }}
                </span>
                <input
                  v-model="inspectorDraft.meteoIntensity"
                  type="text"
                  :placeholder="meteoType === 'ThunderstormArea' ? '如：强雷暴 / TS+' : '如：暴雨 / 强浓雾 / 中度积冰'"
                  :disabled="primarySelected.locked"
                  class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>

              <!-- Level & LevelType -->
              <div class="grid grid-cols-2 gap-2.5">
                <label class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-xs font-medium leading-none text-muted-foreground">高度层</span>
                  <input
                    v-model="inspectorDraft.meteoLevel"
                    type="number"
                    step="any"
                    placeholder="如 500"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>
                <label class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-xs font-medium leading-none text-muted-foreground">层次类型</span>
                  <select
                    v-model="inspectorDraft.meteoLevelType"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="">未指定</option>
                    <option value="isobaric">等压面 (hPa)</option>
                    <option value="surface">地面 (surface)</option>
                    <option value="altitude">海拔 (m)</option>
                  </select>
                </label>
              </div>

              <!-- Status & ValidTime -->
              <div class="grid grid-cols-2 gap-2.5">
                <label class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-xs font-medium leading-none text-muted-foreground">业务状态</span>
                  <select
                    v-model="inspectorDraft.meteoStatus"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value="">未指定</option>
                    <option value="history">历史 (history)</option>
                    <option value="live">实况 (live)</option>
                    <option value="forecast">预报 (forecast)</option>
                    <option value="amended">订正 (amended)</option>
                  </select>
                </label>
                <label class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-xs font-medium leading-none text-muted-foreground">有效时间</span>
                  <input
                    v-model="inspectorDraft.meteoValidTime"
                    type="text"
                    placeholder="如 12Z / 24h"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>
              </div>

              <button
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('saveMeteorology')"
              >
                应用气象参数
              </button>
            </section>

            <!-- Standard Vector Style Override -->
            <section v-else class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
              <h3 class="text-xs font-semibold leading-none text-foreground">矢量符号外观</h3>

              <!-- Standardized Stroke Color Row -->
              <div class="flex flex-col gap-1.5">
                <label
                  :for="strokeColorInputId"
                  class="text-xs font-medium leading-none text-muted-foreground"
                >
                  描边颜色
                </label>
                <div class="flex items-center gap-2">
                  <input
                    :id="strokeColorInputId"
                    v-model="inspectorDraft.strokeColor"
                    type="color"
                    :disabled="primarySelected.locked"
                    class="h-8 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-background p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                  />
                  <input
                    v-model="inspectorDraft.strokeColor"
                    type="text"
                    aria-label="描边颜色十六进制色值"
                    :disabled="primarySelected.locked"
                    class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              </div>

              <!-- Standardized Stroke Width Range Row -->
              <div class="flex flex-col gap-1.5">
                <div class="flex items-center justify-between gap-2">
                  <label
                    :for="strokeWidthRangeId"
                    class="text-xs font-medium leading-none text-muted-foreground"
                  >
                    线宽 (px)
                  </label>
                  <input
                    v-model.number="inspectorDraft.strokeWidth"
                    type="number"
                    min="1"
                    max="10"
                    step="0.5"
                    aria-label="线宽像素数值"
                    :disabled="primarySelected.locked"
                    class="h-7 w-16 rounded-md border border-input bg-background px-2 text-right font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
                <input
                  :id="strokeWidthRangeId"
                  v-model.number="inspectorDraft.strokeWidth"
                  type="range"
                  min="1"
                  max="10"
                  step="0.5"
                  :disabled="primarySelected.locked"
                  class="h-5 w-full accent-primary disabled:cursor-not-allowed disabled:opacity-50"
                />
              </div>

              <!-- Standardized Fill Color Row (swatch preserving alpha + RGBA/HEX input) -->
              <div class="flex flex-col gap-1.5">
                <label
                  :for="fillColorInputId"
                  class="text-xs font-medium leading-none text-muted-foreground"
                >
                  填充颜色 (RGBA / HEX)
                </label>
                <div class="flex items-center gap-2">
                  <input
                    :id="fillColorInputId"
                    :value="fillSwatchHex"
                    type="color"
                    aria-label="选择填充颜色"
                    :disabled="primarySelected.locked"
                    class="h-8 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-background p-0.5 disabled:cursor-not-allowed disabled:opacity-50"
                    @input="onFillSwatchInput"
                  />
                  <input
                    v-model="inspectorDraft.fillColor"
                    type="text"
                    aria-label="填充颜色 RGBA 或 HEX 文本"
                    :disabled="primarySelected.locked"
                    class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 font-mono text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </div>
              </div>

              <!-- Accessible SwitchGroup for Dashed Stroke -->
              <SwitchGroup
                as="div"
                class="flex min-h-8 items-center justify-between gap-3 rounded-md border border-border/70 bg-muted/20 px-2.5 py-1.5"
              >
                <SwitchLabel class="flex-1 cursor-pointer text-xs font-medium text-foreground select-none">
                  虚线边界
                </SwitchLabel>
                <Switch
                  v-model="inspectorDraft.dashed"
                  :disabled="primarySelected.locked"
                  class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors disabled:cursor-not-allowed disabled:opacity-50"
                  :class="inspectorDraft.dashed ? 'bg-primary' : 'bg-input'"
                >
                  <span
                    aria-hidden="true"
                    class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition"
                    :class="inspectorDraft.dashed ? 'translate-x-3' : 'translate-x-0'"
                  />
                </Switch>
              </SwitchGroup>

              <button
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center rounded-md border border-input bg-secondary px-3 text-xs font-medium text-secondary-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('saveStyle')"
              >
                应用样式变更
              </button>
            </section>

            <!-- Precision Coordinates, Polar & Topology Health -->
            <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-xs font-semibold leading-none text-foreground">控制点精确校准</h3>
                <button
                  type="button"
                  :disabled="primarySelected.locked"
                  class="h-7 rounded-md border border-input px-2 text-[11px] font-medium transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
                  @click="emit('toggleFirstVertexLock')"
                >
                  锁定/解锁首点
                </button>
              </div>

              <div class="grid grid-cols-2 gap-2.5">
                <label class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-xs font-medium leading-none text-muted-foreground">首段长度 (m)</span>
                  <input
                    v-model="inspectorDraft.polarLength"
                    type="number"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>
                <label class="flex min-w-0 flex-col gap-1.5">
                  <span class="text-xs font-medium leading-none text-muted-foreground">极角 (°)</span>
                  <input
                    v-model="inspectorDraft.polarAngle"
                    type="number"
                    :disabled="primarySelected.locked"
                    class="h-8 w-full min-w-0 rounded-md border border-input bg-background px-2.5 text-xs text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  />
                </label>
              </div>

              <button
                type="button"
                :disabled="primarySelected.locked"
                class="inline-flex h-8 w-full items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('applyPolar')"
              >
                按极坐标更新首段
              </button>

              <label class="flex flex-col gap-1.5">
                <span class="text-xs font-medium leading-none text-muted-foreground">
                  控制点数组 JSON（EPSG:3857）
                </span>
                <textarea
                  v-model="inspectorDraft.pointsJson"
                  rows="3"
                  :disabled="primarySelected.locked"
                  class="w-full min-w-0 rounded-md border border-input bg-background p-2.5 font-mono text-[11px] text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                />
              </label>

              <div class="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  :disabled="primarySelected.locked"
                  class="inline-flex h-8 items-center justify-center rounded-md border border-input bg-background px-2.5 text-xs font-medium transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
                  @click="emit('applyPointsJson')"
                >
                  应用控制点
                </button>
                <button
                  type="button"
                  class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium transition-colors hover:bg-accent"
                  @click="emit('checkSelfIntersections')"
                >
                  <AlertTriangle class="h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" />
                  自交检测
                </button>
              </div>

              <p v-if="lastSelfIntersectionResult" class="text-xs leading-relaxed text-muted-foreground">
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
        <TabPanel class="flex flex-col gap-3">
          <!-- attachEditControl & Constraints -->
          <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-xs font-semibold leading-none text-foreground">旋转缩放编辑控件</h3>
              <button
                type="button"
                class="h-7 rounded-md border border-input px-2 text-[11px] font-medium transition-colors hover:bg-accent"
                @click="emit('toggleEditControlMount')"
              >
                {{ editControlMounted ? '卸载控件' : '挂载控件' }}
              </button>
            </div>
            <div class="grid grid-cols-3 gap-1.5">
              <button
                v-for="m in [
                  { id: 'extent', label: '范围框选' },
                  { id: 'intersects', label: '精确相交' },
                  { id: 'contains', label: '完全包含' },
                ] as const"
                :key="m.id"
                type="button"
                class="h-8 rounded-md border text-[11px] font-medium transition-colors"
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
            <p v-if="lastControlEvent" class="truncate font-mono text-[11px] text-muted-foreground">
              最近事件：{{ lastControlEvent }}
            </p>
          </section>

          <!-- Workflow Batch Operations & Alignment -->
          <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
            <h3 class="text-xs font-semibold leading-none text-foreground">工作流编排与像素微移</h3>
            <div class="grid grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'selectAll')"
              >
                全选
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'copy')"
              >
                <Copy class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                复制
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'paste')"
              >
                <ClipboardPaste class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                粘贴
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'duplicate')"
              >
                <CopyPlus class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                复刻
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'clearSelect')"
              >
                清空选择
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input text-destructive transition-colors hover:bg-destructive/10"
                @click="emit('workflow', 'remove')"
              >
                <Trash2 class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                删除
              </button>
            </div>

            <div class="grid grid-cols-5 gap-1.5 text-[11px]">
              <button
                type="button"
                class="h-8 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'alignLeft')"
              >
                左对齐
              </button>
              <button
                type="button"
                class="h-8 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'alignCenter')"
              >
                居中
              </button>
              <button
                type="button"
                class="h-8 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'alignTop')"
              >
                顶对齐
              </button>
              <button
                type="button"
                class="h-8 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'distributeX')"
              >
                水平均分
              </button>
              <button
                type="button"
                class="h-8 rounded-md border border-input transition-colors hover:bg-accent"
                @click="emit('workflow', 'distributeY')"
              >
                垂直均分
              </button>
            </div>

            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
                <Move class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                10px 微移
              </span>
              <div class="flex gap-1.5">
                <button
                  type="button"
                  class="inline-flex h-8 w-8 items-center justify-center rounded-md border border-input transition-colors hover:bg-accent"
                  aria-label="左移 10 像素"
                  @click="emit('workflow', 'nudgeLeft')"
                >
                  ←
                </button>
                <button
                  type="button"
                  class="inline-flex h-8 w-8 items-center justify-center rounded-md border border-input transition-colors hover:bg-accent"
                  aria-label="上移 10 像素"
                  @click="emit('workflow', 'nudgeUp')"
                >
                  ↑
                </button>
                <button
                  type="button"
                  class="inline-flex h-8 w-8 items-center justify-center rounded-md border border-input transition-colors hover:bg-accent"
                  aria-label="下移 10 像素"
                  @click="emit('workflow', 'nudgeDown')"
                >
                  ↓
                </button>
                <button
                  type="button"
                  class="inline-flex h-8 w-8 items-center justify-center rounded-md border border-input transition-colors hover:bg-accent"
                  aria-label="右移 10 像素"
                  @click="emit('workflow', 'nudgeRight')"
                >
                  →
                </button>
              </div>
            </div>
          </section>

          <!-- PlotHistory Transactions -->
          <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
            <h3 class="text-xs font-semibold leading-none text-foreground">历史事务批处理 (PlotHistory)</h3>
            <div class="grid grid-cols-3 gap-2 text-xs">
              <button
                type="button"
                :disabled="inHistoryEdit"
                class="h-8 rounded-md border border-input font-medium transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('beginTx')"
              >
                开启事务
              </button>
              <button
                type="button"
                :disabled="!inHistoryEdit"
                class="h-8 rounded-md bg-primary font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:border disabled:border-border disabled:bg-muted disabled:text-muted-foreground"
                @click="emit('commitTx')"
              >
                提交事务
              </button>
              <button
                type="button"
                :disabled="!inHistoryEdit"
                class="h-8 rounded-md border border-input font-medium transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('rollbackTx')"
              >
                回滚事务
              </button>
            </div>
          </section>

          <!-- Polygon Boolean Topology -->
          <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
            <h3 class="text-xs font-semibold leading-none text-foreground">多边形布尔运算 (ol-plot/topology)</h3>
            <div class="grid grid-cols-3 gap-2 text-xs">
              <button
                v-for="item in topologyOps"
                :key="item.op"
                type="button"
                class="h-8 rounded-md border border-input font-medium transition-colors hover:bg-accent"
                @click="emit('topology', item.op)"
              >
                {{ item.label }}
              </button>
            </div>
          </section>

          <!-- Scene / GeoJSON / PNG I/O -->
          <section class="flex flex-col gap-3 rounded-lg border border-border bg-background p-3">
            <h3 class="text-xs font-semibold leading-none text-foreground">场景序列化与出图</h3>
            <input
              ref="fileInput"
              type="file"
              accept=".json,.geojson,application/json"
              class="sr-only"
              @change="handleFileChange"
            />
            <div class="grid grid-cols-2 gap-2.5 text-xs">
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-input font-medium transition-colors hover:bg-accent"
                @click="emit('exportJson', 'scene')"
              >
                <Download class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                导出 Scene
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-input font-medium transition-colors hover:bg-accent"
                @click="emit('exportJson', 'geojson')"
              >
                <Download class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                导出 GeoJSON
              </button>
              <button
                type="button"
                :disabled="meteorologicalCount === 0"
                class="col-span-2 inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-input font-medium transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
                @click="emit('exportJson', 'meteo-geojson')"
              >
                <Download class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                导出气象 GeoJSON (EPSG:4326)
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md border border-input font-medium transition-colors hover:bg-accent"
                @click="fileInput?.click()"
              >
                <Upload class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                导入 JSON
              </button>
              <button
                type="button"
                :disabled="isExporting"
                class="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-primary font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                @click="emit('exportPng', 2)"
              >
                <Download class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                2x 高清 PNG
              </button>
            </div>
          </section>
        </TabPanel>

        <!-- Tab 4: Charts & Benchmarks -->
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
