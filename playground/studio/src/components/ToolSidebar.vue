<script setup lang="ts">
import { computed, ref } from 'vue';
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
  Crosshair,
  Layers,
  Lock,
  Scissors,
  Search,
  Sparkles,
  SquarePlus,
  Trash2,
  Unlock,
} from 'lucide-vue-next';
import ShapeIcon from './ShapeIcon.vue';
import {
  ANNOTATION_CATALOG,
  CATEGORY_LABELS,
  PLOT_TOOL_CATALOG,
  type AnnotationKind,
  type ToolCategory,
} from '../data/catalog';
import type { StudioFeatureSummary } from '../composables/usePlotStudio';

const props = withDefaults(
  defineProps<{
    selectedTabIndex?: number;
    activeToolId: string | null;
    activeAnnotationKind: AnnotationKind | null;
    featuresList: StudioFeatureSummary[];
    selectedIds: string[];
    canModifyPolygonSelected: boolean;
    canAppendPartSelected: boolean;
    drawOptions: {
      showVertices: boolean;
      showAnchor: boolean;
      vertexTools: boolean;
      snapEnabled: boolean;
      snapVertex: boolean;
      snapEdge: boolean;
      snapMidpoint: boolean;
      editRenderer: 'canvas' | 'dom';
    };
    extParams: {
      sides: number;
      innerRadiusRatio: number;
      cornerRadiusRatio: number;
      starPoints: number;
      annotationText: string;
      annotationColor: string;
    };
    markerPreset: {
      color: string;
      label: string;
      scale: number;
      variant: 'star' | 'heart';
    };
  }>(),
  {
    selectedTabIndex: 0,
  },
);

const emit = defineEmits<{
  (e: 'update:selectedTabIndex', index: number): void;
  (e: 'activateTool', id: string): void;
  (e: 'activateAnnotation', kind: AnnotationKind): void;
  (e: 'startHole'): void;
  (e: 'startPart'): void;
  (e: 'selectFeature', id: string, focus?: boolean): void;
  (e: 'toggleLock', id: string): void;
  (e: 'removeFeature', id: string): void;
}>();

const query = ref('');
const activeCategory = ref<ToolCategory | 'all'>('all');

const coreCategories: Array<{ key: ToolCategory | 'all'; label: string }> = [
  { key: 'all', label: CATEGORY_LABELS.all },
  { key: 'meteorology', label: CATEGORY_LABELS.meteorology },
  { key: 'special', label: CATEGORY_LABELS.special },
  { key: 'point', label: CATEGORY_LABELS.point },
  { key: 'line', label: CATEGORY_LABELS.line },
  { key: 'polygon', label: CATEGORY_LABELS.polygon },
  { key: 'arrow', label: CATEGORY_LABELS.arrow },
  { key: 'flag', label: CATEGORY_LABELS.flag },
];

const builtInTools = computed(() =>
  PLOT_TOOL_CATALOG.filter((tool) => tool.category !== 'extension'),
);

const extensionTools = computed(() =>
  PLOT_TOOL_CATALOG.filter((tool) => tool.category === 'extension'),
);

const filteredBuiltInTools = computed(() => {
  const kw = query.value.trim().toLowerCase();
  return builtInTools.value.filter((tool) => {
    if (activeCategory.value !== 'all' && tool.category !== activeCategory.value) return false;
    if (!kw) return true;
    return (
      tool.label.toLowerCase().includes(kw) ||
      tool.shortDesc.toLowerCase().includes(kw) ||
      tool.id.toLowerCase().includes(kw)
    );
  });
});

const isSpecialActive = computed(
  () =>
    activeCategory.value === 'special' ||
    builtInTools.value.some((t) => t.id === props.activeToolId && Boolean(t.markerKind)),
);

const toggleItems: Array<{ key: 'showVertices' | 'vertexTools' | 'snapEnabled' | 'showAnchor'; label: string }> = [
  { key: 'showVertices', label: '绘制顶点' },
  { key: 'vertexTools', label: '插删点手柄' },
  { key: 'snapEnabled', label: '节点吸附' },
  { key: 'showAnchor', label: '十字准星' },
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
      <TabList class="grid shrink-0 grid-cols-3 gap-1 border-b border-border bg-muted/40 p-1.5">
        <Tab
          v-for="tabLabel in ['符号库', '扩展注记', '图层清单']"
          :key="tabLabel"
          v-slot="{ selected }"
          as="template"
        >
          <button
            type="button"
            class="rounded-md px-2 py-1.5 text-xs font-medium transition-colors"
            :class="
              selected
                ? 'bg-background text-foreground shadow-2xs'
                : 'text-muted-foreground hover:text-foreground'
            "
          >
            {{ tabLabel }}
            <span v-if="tabLabel === '图层清单'" class="ml-1 text-[10px] opacity-75">
              {{ featuresList.length }}
            </span>
          </button>
        </Tab>
      </TabList>

      <TabPanels class="min-h-0 flex-1 overflow-y-auto">
        <!-- Tab 1: 29 Built-in Symbols + Drawing Toggles -->
        <TabPanel class="space-y-3 p-3">
          <div class="relative">
            <Search
              class="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              v-model="query"
              type="search"
              placeholder="搜索内置符号、气象标绘与特殊标记…"
              aria-label="搜索内置标绘符号"
              class="h-8 w-full rounded-md border border-input bg-background pr-2.5 pl-8 text-xs text-foreground placeholder:text-muted-foreground"
            />
          </div>

          <div class="flex flex-wrap gap-1" role="group" aria-label="按符号分类筛选">
            <button
              v-for="cat in coreCategories"
              :key="cat.key"
              type="button"
              class="rounded-md border px-2 py-1 text-[11px] font-medium transition-colors"
              :class="
                activeCategory === cat.key
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground'
              "
              :aria-pressed="activeCategory === cat.key"
              @click="activeCategory = cat.key"
            >
              {{ cat.label }}
            </button>
          </div>

          <div class="grid grid-cols-2 gap-1.5">
            <button
              v-for="tool in filteredBuiltInTools"
              :key="tool.id"
              type="button"
              class="flex flex-col items-start rounded-lg border px-2 py-2 text-left transition-colors"
              :class="
                activeToolId === tool.id
                  ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary/40'
                  : 'border-border bg-background hover:bg-accent/70'
              "
              :aria-pressed="activeToolId === tool.id"
              @click="emit('activateTool', tool.id)"
            >
              <span class="flex w-full items-center gap-1.5 text-xs font-semibold leading-snug text-foreground">
                <span
                  class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted/60"
                  :class="
                    tool.defaultColor
                      ? ''
                      : activeToolId === tool.id
                        ? 'bg-primary/15 text-primary'
                        : 'text-foreground/85'
                  "
                >
                  <ShapeIcon :type="tool.id" :color="tool.defaultColor" class="h-4 w-4 shrink-0" />
                </span>
                <span class="min-w-0 truncate">{{ tool.label }}</span>
              </span>
              <span class="mt-1 line-clamp-1 w-full text-[10px] text-muted-foreground">
                {{ tool.shortDesc }}
              </span>
            </button>
          </div>

          <!-- Inline Special Marker Preset Strip -->
          <div v-if="isSpecialActive" class="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-2.5 text-xs">
            <div class="font-semibold text-foreground">特殊标记点默认预设</div>
            <div class="flex items-center gap-2">
              <input
                v-model="markerPreset.label"
                type="text"
                placeholder="标记点标注文字（可选）"
                aria-label="特殊标记点标注文字"
                class="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground"
              />
              <input
                v-model="markerPreset.color"
                type="color"
                aria-label="特殊标记点颜色"
                class="h-8 w-9 shrink-0 cursor-pointer rounded-md border border-input bg-background p-0.5"
              />
            </div>
          </div>

          <div
            v-if="filteredBuiltInTools.length === 0"
            class="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground"
          >
            没有匹配的符号，试试清空搜索关键词或切换到“扩展注记”。
          </div>

          <!-- Drawing / Snap Options (Headless UI SwitchGroups) -->
          <div class="flex flex-col gap-2.5 rounded-lg border border-border bg-muted/30 p-2.5">
            <div class="text-[11px] font-semibold text-foreground">绘制与编辑辅助开关</div>
            <div class="grid grid-cols-2 gap-2">
              <SwitchGroup
                v-for="item in toggleItems"
                :key="item.key"
                as="div"
                class="flex min-h-8 items-center justify-between gap-1.5 rounded-md bg-background px-2 py-1 text-[11px]"
              >
                <SwitchLabel class="flex-1 cursor-pointer truncate text-foreground select-none">
                  {{ item.label }}
                </SwitchLabel>
                <Switch
                  v-model="drawOptions[item.key]"
                  class="relative inline-flex h-4 w-7 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors"
                  :class="drawOptions[item.key] ? 'bg-primary' : 'bg-input'"
                >
                  <span
                    aria-hidden="true"
                    class="pointer-events-none inline-block h-3 w-3 transform rounded-full bg-white shadow-xs transition"
                    :class="drawOptions[item.key] ? 'translate-x-3' : 'translate-x-0'"
                  />
                </Switch>
              </SwitchGroup>
            </div>
            <div class="flex items-center justify-between gap-2 rounded-md bg-background px-2 py-1.5 text-[11px]">
              <span class="shrink-0 text-foreground">控制点渲染</span>
              <div
                class="grid grid-cols-2 gap-1 rounded-md bg-muted/60 p-0.5"
                role="group"
                aria-label="控制点渲染模式"
              >
                <button
                  v-for="mode in (['canvas', 'dom'] as const)"
                  :key="mode"
                  type="button"
                  class="rounded px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 disabled:cursor-not-allowed disabled:opacity-50"
                  :class="
                    drawOptions.editRenderer === mode
                      ? 'bg-primary text-primary-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  "
                  :aria-pressed="drawOptions.editRenderer === mode"
                  @click="drawOptions.editRenderer = mode"
                >
                  {{ mode === 'canvas' ? 'Canvas' : 'DOM' }}
                </button>
              </div>
            </div>
          </div>
        </TabPanel>

        <!-- Tab 2: Extensions, MultiGeometry, Plugin & Vector Annotations -->
        <TabPanel class="space-y-4 p-3">
          <section class="space-y-2">
            <div class="flex items-center justify-between">
              <h2 class="flex items-center gap-1 text-xs font-semibold text-foreground">
                <Sparkles class="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                扩展形状 / 复合几何 / 插件
              </h2>
              <span class="text-[10px] text-muted-foreground">ShapeRegistry</span>
            </div>

            <div class="grid grid-cols-2 gap-1.5">
              <button
                v-for="tool in extensionTools"
                :key="tool.id"
                type="button"
                class="flex flex-col items-start rounded-lg border px-2 py-2 text-left transition-colors"
                :class="
                  activeToolId === tool.id
                    ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary/40'
                    : 'border-border bg-background hover:bg-accent/70'
                "
                :aria-pressed="activeToolId === tool.id"
                @click="emit('activateTool', tool.id)"
              >
                <span class="flex w-full items-center gap-1.5 text-xs font-semibold leading-snug text-foreground">
                  <span
                    class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted/60"
                    :class="activeToolId === tool.id ? 'bg-primary/15 text-primary' : 'text-foreground/85'"
                  >
                    <ShapeIcon :type="tool.id" class="h-4 w-4 shrink-0" />
                  </span>
                  <span class="min-w-0 truncate">{{ tool.label }}</span>
                </span>
                <span class="mt-1 line-clamp-1 w-full text-[10px] text-muted-foreground">
                  {{ tool.shortDesc }}
                </span>
              </button>
            </div>

            <!-- Interactive Parametric Extension Sliders -->
            <div class="space-y-2 rounded-lg border border-border bg-muted/30 p-2.5 text-[11px]">
              <div class="font-semibold text-foreground">扩展图形预设参数</div>
              <label class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground">正多边形边数 ({{ extParams.sides }})</span>
                <input
                  v-model.number="extParams.sides"
                  type="range"
                  min="3"
                  max="12"
                  step="1"
                  class="w-24 accent-primary"
                />
              </label>
              <label class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground">圆环/星形内径比 ({{ extParams.innerRadiusRatio }})</span>
                <input
                  v-model.number="extParams.innerRadiusRatio"
                  type="range"
                  min="0.2"
                  max="0.85"
                  step="0.05"
                  class="w-24 accent-primary"
                />
              </label>
              <label class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground">圆角比例 ({{ extParams.cornerRadiusRatio }})</span>
                <input
                  v-model.number="extParams.cornerRadiusRatio"
                  type="range"
                  min="0.05"
                  max="0.45"
                  step="0.05"
                  class="w-24 accent-primary"
                />
              </label>
              <label class="flex items-center justify-between gap-2">
                <span class="text-muted-foreground">星角数量 ({{ extParams.starPoints }})</span>
                <input
                  v-model.number="extParams.starPoints"
                  type="range"
                  min="4"
                  max="10"
                  step="1"
                  class="w-24 accent-primary"
                />
              </label>
            </div>
          </section>

          <!-- MultiPolygon Holes & Part Editing -->
          <section class="space-y-2 border-t border-border pt-3">
            <h2 class="text-xs font-semibold text-foreground">孔洞与多部件构造</h2>
            <p class="text-[11px] text-muted-foreground">
              先在地图单击一个未锁定的面或线要素，再激活以下子几何编辑：
            </p>
            <div class="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-45"
                :disabled="!canModifyPolygonSelected"
                @click="emit('startHole')"
              >
                <Scissors class="h-3.5 w-3.5" aria-hidden="true" />
                多边形挖孔
              </button>
              <button
                type="button"
                class="inline-flex h-8 items-center justify-center gap-1 rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-45"
                :disabled="!canAppendPartSelected"
                @click="emit('startPart')"
              >
                <SquarePlus class="h-3.5 w-3.5" aria-hidden="true" />
                追加部件
              </button>
            </div>
          </section>

          <!-- Vector Annotations (Export-Safe Canvas Layer) -->
          <section class="space-y-2 border-t border-border pt-3">
            <div class="flex items-center justify-between">
              <h2 class="text-xs font-semibold text-foreground">矢量图层注记（随 PNG 导出）</h2>
            </div>
            <div class="grid grid-cols-[1fr_auto] gap-1.5">
              <input
                v-model="extParams.annotationText"
                type="text"
                placeholder="注记文本或编号…"
                aria-label="注记预设文本"
                class="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground"
              />
              <input
                v-model="extParams.annotationColor"
                type="color"
                aria-label="注记预设颜色"
                class="h-8 w-9 cursor-pointer rounded-md border border-input bg-background p-0.5"
              />
            </div>
            <div class="grid grid-cols-2 gap-1.5">
              <button
                v-for="ann in ANNOTATION_CATALOG"
                :key="ann.kind"
                type="button"
                class="flex items-center gap-1.5 rounded-lg border px-2 py-2 text-left text-xs font-medium transition-colors"
                :class="
                  activeAnnotationKind === ann.kind
                    ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary/40'
                    : 'border-border bg-background text-foreground hover:bg-accent'
                "
                :aria-pressed="activeAnnotationKind === ann.kind"
                @click="emit('activateAnnotation', ann.kind)"
              >
                <span
                  class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted/60"
                  :class="activeAnnotationKind === ann.kind ? 'bg-primary/15 text-primary' : 'text-foreground/85'"
                >
                  <ShapeIcon :type="ann.kind" :color="extParams.annotationColor" class="h-4 w-4 shrink-0" />
                </span>
                <span class="truncate">{{ ann.label }}</span>
              </button>
            </div>
          </section>
        </TabPanel>

        <!-- Tab 3: Layer / Feature Inventory -->
        <TabPanel class="space-y-2 p-3">
          <div class="flex items-center justify-between text-[11px] text-muted-foreground">
            <span class="inline-flex items-center gap-1 font-medium text-foreground">
              <Layers class="h-3.5 w-3.5" aria-hidden="true" />
              当前态势要素（{{ featuresList.length }}）
            </span>
            <span>单击选中 · 瞄准定位</span>
          </div>

          <div
            v-if="featuresList.length === 0"
            class="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground"
          >
            画布暂无态势要素，可在“符号库”开始标绘或切换内置场景。
          </div>

          <ul class="space-y-1.5">
            <li
              v-for="feat in featuresList"
              :key="feat.id"
              class="flex items-center justify-between gap-2 rounded-lg border p-2 transition-colors"
              :class="
                selectedIds.includes(feat.id)
                  ? 'border-primary bg-primary/8'
                  : 'border-border bg-background hover:bg-accent/50'
              "
            >
              <button
                type="button"
                class="min-w-0 flex-1 text-left"
                @click="emit('selectFeature', feat.id, false)"
              >
                <div class="flex items-center gap-2">
                  <span
                    class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-muted/60 text-foreground/85"
                  >
                    <ShapeIcon
                      :type="feat.iconType"
                      :color="feat.isTextBox ? undefined : feat.strokeColor"
                      class="h-4 w-4 shrink-0"
                    />
                  </span>
                  <span class="truncate text-xs font-semibold text-foreground">
                    {{ feat.name || feat.label }}
                  </span>
                </div>
                <div class="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-muted-foreground">
                  <span class="rounded bg-muted px-1 py-0.2">{{ feat.label }}</span>
                  <span class="rounded bg-muted/60 px-1 py-0.2">{{ feat.group }}</span>
                  <span v-if="feat.isPolygon && feat.areaKm2 > 0" class="tabular-nums">
                    {{ feat.areaKm2.toFixed(1) }} km²
                  </span>
                  <span v-else-if="feat.lengthKm > 0" class="tabular-nums">
                    {{ feat.lengthKm.toFixed(1) }} km
                  </span>
                </div>
              </button>

              <div class="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  class="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  title="定位缩放到该要素"
                  :aria-label="`定位缩放到${feat.name || feat.label}`"
                  @click="emit('selectFeature', feat.id, true)"
                >
                  <Crosshair class="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-card transition-colors hover:bg-accent"
                  :class="feat.locked ? 'text-status-warning' : 'text-muted-foreground'"
                  :title="feat.locked ? '解锁要素' : '锁定要素'"
                  :aria-label="feat.locked ? '解锁要素' : '锁定要素'"
                  :aria-pressed="feat.locked"
                  @click="emit('toggleLock', feat.id)"
                >
                  <Lock v-if="feat.locked" class="h-3.5 w-3.5" aria-hidden="true" />
                  <Unlock v-else class="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  class="inline-flex h-7 w-7 items-center justify-center rounded border border-border bg-card text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-35"
                  :disabled="feat.locked"
                  title="删除要素"
                  :aria-label="`删除${feat.name || feat.label}`"
                  @click="emit('removeFeature', feat.id)"
                >
                  <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </li>
          </ul>
        </TabPanel>
      </TabPanels>
    </TabGroup>
  </aside>
</template>
