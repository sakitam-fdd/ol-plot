<script setup lang="ts">
import { Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/vue';
import {
  ArrowLeft,
  BookOpen,
  BoxSelect,
  Check,
  ChevronDown,
  Download,
  Monitor,
  Moon,
  PanelLeft,
  Redo2,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Trash2,
  Undo2,
} from 'lucide-vue-next';
import { SCENARIO_PRESETS, type ScenarioPreset } from '../data/catalog';
import type { ThemePreference } from '../composables/useTheme';

const props = defineProps<{
  activeScenarioId: ScenarioPreset['id'];
  featureCount: number;
  selectedCount: number;
  canUndo: boolean;
  canRedo: boolean;
  boxSelectActive: boolean;
  walkthroughOpen: boolean;
  isExporting: boolean;
  themePreference: ThemePreference;
}>();

const emit = defineEmits<{
  (e: 'loadScenario', id: ScenarioPreset['id']): void;
  (e: 'undo'): void;
  (e: 'redo'): void;
  (e: 'toggleBoxSelect'): void;
  (e: 'removeSelected'): void;
  (e: 'exportPng'): void;
  (e: 'toggleWalkthrough'): void;
  (e: 'cycleTheme'): void;
  (e: 'openLeftDrawer'): void;
  (e: 'openRightDrawer'): void;
}>();

const activeScenario = () =>
  SCENARIO_PRESETS.find((item) => item.id === props.activeScenarioId) ?? SCENARIO_PRESETS[0];

const themeLabel = () => {
  if (props.themePreference === 'light') return '浅色模式';
  if (props.themePreference === 'dark') return '深色模式';
  return '跟随系统';
};

const FALLBACK_DOCS_URL = 'https://sakitam-fdd.github.io/ol-plot/';

const resolveDocsHref = (): string => {
  const configured =
    typeof import.meta.env.PUBLIC_DOCS_URL === 'string'
      ? import.meta.env.PUBLIC_DOCS_URL.trim()
      : '';
  if (configured) return configured;
  if (typeof window !== 'undefined') {
    const pathname = window.location.pathname || '';
    if (/(?:^|\/)studio(?:\/|$)/.test(pathname)) {
      return '../';
    }
    return FALLBACK_DOCS_URL;
  }
  return '../';
};

const docsHref = resolveDocsHref();
const isExternalDocs = /^https?:\/\//i.test(docsHref);
</script>

<template>
  <header
    class="relative z-30 flex h-14 shrink-0 items-center justify-between gap-1.5 border-b border-border bg-card/95 px-2 backdrop-blur sm:gap-2 sm:px-3 md:px-4"
  >
    <!-- Brand + Mobile Left Drawer Toggle + Scenario Menu -->
    <div class="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
      <button
        type="button"
        class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-input bg-background text-foreground transition-colors hover:bg-accent sm:h-9 sm:w-9 lg:hidden"
        aria-label="打开标绘符号库抽屉"
        @click="emit('openLeftDrawer')"
      >
        <PanelLeft class="h-4 w-4" aria-hidden="true" />
      </button>

      <div class="hidden min-w-0 items-center gap-2 sm:flex">
        <span
          class="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs"
          aria-hidden="true"
        >
          <ShieldAlert class="h-4 w-4" />
        </span>
        <div class="min-w-0">
          <h1 class="truncate text-sm font-semibold leading-tight text-foreground">
            OL Plot 态势标绘工作台
          </h1>
          <p class="truncate text-[11px] text-muted-foreground">
            应急与地理态势演练 · {{ featureCount }} 要素
          </p>
        </div>
      </div>

      <!-- Headless UI Scenario Selector -->
      <Menu as="div" class="relative min-w-0 sm:ml-1">
        <MenuButton
          class="inline-flex h-8 max-w-full items-center gap-1 rounded-md border border-input bg-background px-2 text-xs font-medium text-foreground shadow-2xs transition-colors hover:bg-accent sm:h-9 sm:gap-1.5 sm:px-2.5"
          aria-label="切换业务演练场景"
        >
          <span class="max-w-[66px] truncate sm:max-w-[150px]">{{ activeScenario().name }}</span>
          <ChevronDown class="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </MenuButton>

        <transition
          enter-active-class="transition duration-100 ease-out"
          enter-from-class="scale-95 opacity-0"
          enter-to-class="scale-100 opacity-100"
          leave-active-class="transition duration-75 ease-in"
          leave-from-class="scale-100 opacity-100"
          leave-to-class="scale-95 opacity-0"
        >
          <MenuItems
            class="absolute left-0 top-full z-50 mt-1.5 w-[min(18rem,calc(100vw-1.5rem))] origin-top-left rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl focus:outline-none sm:w-72"
          >
            <div class="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">
              内置应急态势场景（PlotScene 完整恢复）
            </div>
            <MenuItem
              v-for="preset in SCENARIO_PRESETS"
              :key="preset.id"
              v-slot="{ active }"
            >
              <button
                type="button"
                class="flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors"
                :class="active ? 'bg-accent text-accent-foreground' : 'text-popover-foreground'"
                @click="emit('loadScenario', preset.id)"
              >
                <Check
                  class="mt-0.5 h-3.5 w-3.5 shrink-0"
                  :class="preset.id === activeScenarioId ? 'text-primary opacity-100' : 'opacity-0'"
                  aria-hidden="true"
                />
                <span class="min-w-0">
                  <span class="block font-medium">{{ preset.name }}</span>
                  <span class="mt-0.5 block text-[11px] text-muted-foreground">{{ preset.subtitle }}</span>
                </span>
              </button>
            </MenuItem>
          </MenuItems>
        </transition>
      </Menu>
    </div>

    <!-- Accessible Primary Toolbar -->
    <div
      role="toolbar"
      aria-label="主工作台快捷操作"
      class="flex shrink-0 items-center gap-1 sm:gap-1.5"
    >
      <div role="group" aria-label="历史记录" class="flex items-center gap-1">
        <button
          type="button"
          class="inline-flex h-8 w-7 items-center justify-center gap-1.5 rounded-md border border-input bg-background text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-45 sm:h-9 sm:w-auto sm:px-2.5"
          :disabled="!canUndo"
          title="撤销 (Ctrl/Cmd + Z)"
          aria-label="撤销"
          @click="emit('undo')"
        >
          <Undo2 class="h-3.5 w-3.5" aria-hidden="true" />
          <span class="hidden xl:inline">撤销</span>
        </button>
        <button
          type="button"
          class="inline-flex h-8 w-7 items-center justify-center gap-1.5 rounded-md border border-input bg-background text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-45 sm:h-9 sm:w-auto sm:px-2.5"
          :disabled="!canRedo"
          title="重做 (Ctrl/Cmd + Shift + Z)"
          aria-label="重做"
          @click="emit('redo')"
        >
          <Redo2 class="h-3.5 w-3.5" aria-hidden="true" />
          <span class="hidden xl:inline">重做</span>
        </button>
      </div>

      <div role="group" aria-label="选择与删除" class="flex items-center gap-1">
        <button
          type="button"
          class="inline-flex h-8 w-7 items-center justify-center gap-1.5 rounded-md border text-xs font-medium transition-colors sm:h-9 sm:w-auto sm:px-2.5"
          :class="
            boxSelectActive
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-input bg-background text-foreground hover:bg-accent'
          "
          :aria-pressed="boxSelectActive"
          aria-label="框选变换模式"
          @click="emit('toggleBoxSelect')"
        >
          <BoxSelect class="h-3.5 w-3.5" aria-hidden="true" />
          <span class="hidden md:inline">{{ boxSelectActive ? '退出框选' : '框选' }}</span>
        </button>
        <button
          type="button"
          class="inline-flex h-8 w-7 items-center justify-center gap-1.5 rounded-md border border-input bg-background text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:pointer-events-none disabled:opacity-45 sm:h-9 sm:w-auto sm:px-2.5"
          :disabled="selectedCount === 0"
          title="删除选中要素 (Delete)"
          aria-label="删除选中要素"
          @click="emit('removeSelected')"
        >
          <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
          <span class="hidden xl:inline">删除</span>
        </button>
      </div>

      <div role="group" aria-label="导出、引导与外观" class="flex items-center gap-1">
        <button
          type="button"
          class="hidden h-9 items-center gap-1.5 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50 sm:inline-flex"
          :disabled="isExporting"
          aria-label="导出态势 PNG 图像"
          @click="emit('exportPng')"
        >
          <Download class="h-3.5 w-3.5" aria-hidden="true" />
          <span class="hidden lg:inline">{{ isExporting ? '导出中…' : '导出 PNG' }}</span>
        </button>

        <button
          type="button"
          class="inline-flex h-8 items-center justify-center gap-1 rounded-md border px-1.5 text-xs font-medium whitespace-nowrap transition-colors sm:h-9 sm:gap-1.5 sm:px-2.5"
          :class="
            walkthroughOpen
              ? 'border-primary bg-primary/12 text-primary'
              : 'border-input bg-background text-foreground hover:bg-accent'
          "
          :aria-pressed="walkthroughOpen"
          title="打开 6 步交互式新手引导"
          aria-label="新手引导"
          @click="emit('toggleWalkthrough')"
        >
          <BookOpen class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span class="text-[11px] sm:hidden">引导</span>
          <span class="hidden sm:inline">新手引导</span>
        </button>

        <a
          :href="docsHref"
          :target="isExternalDocs ? '_blank' : undefined"
          :rel="isExternalDocs ? 'noopener noreferrer' : undefined"
          class="inline-flex h-8 w-7 shrink-0 items-center justify-center gap-1 rounded-md border border-input bg-background text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-9 sm:w-auto sm:gap-1.5 sm:px-2.5"
          title="返回 OL Plot 文档站"
          aria-label="返回 OL Plot 文档站"
        >
          <ArrowLeft class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span class="hidden md:inline">文档站</span>
        </a>

        <button
          type="button"
          class="inline-flex h-8 w-7 items-center justify-center rounded-md border border-input bg-background text-foreground transition-colors hover:bg-accent sm:h-9 sm:w-9"
          :title="`外观主题：${themeLabel()}（点击切换）`"
          :aria-label="`切换外观主题，当前为${themeLabel()}`"
          @click="emit('cycleTheme')"
        >
          <Sun v-if="themePreference === 'light'" class="h-4 w-4" aria-hidden="true" />
          <Moon v-else-if="themePreference === 'dark'" class="h-4 w-4" aria-hidden="true" />
          <Monitor v-else class="h-4 w-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          class="inline-flex h-8 w-7 items-center justify-center rounded-md border border-input bg-background text-foreground transition-colors hover:bg-accent sm:h-9 sm:w-9 xl:hidden"
          aria-label="打开属性与态势分析抽屉"
          @click="emit('openRightDrawer')"
        >
          <SlidersHorizontal class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  </header>
</template>
