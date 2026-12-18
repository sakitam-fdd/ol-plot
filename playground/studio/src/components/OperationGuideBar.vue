<script setup lang="ts">
import { computed } from 'vue';
import {
  Check,
  Compass,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  SquarePlus,
  X,
} from 'lucide-vue-next';
import { WALKTHROUGH_STEPS } from '../data/catalog';
import type { GuideState } from '../composables/usePlotStudio';

const props = defineProps<{
  guide: GuideState;
  walkthroughOpen: boolean;
  canHole: boolean;
  canAppendPart: boolean;
}>();

const emit = defineEmits<{
  (e: 'finishDrawing'): void;
  (e: 'undoPoint'): void;
  (e: 'cancelMode'): void;
  (e: 'startHole'): void;
  (e: 'startPart'): void;
  (e: 'closeWalkthrough'): void;
  (e: 'runWalkthrough', index: number): void;
}>();

const badgeClasses = computed(() => {
  switch (props.guide.tone) {
    case 'info':
      return 'bg-primary/12 text-primary border-primary/25';
    case 'success':
      return 'bg-emerald-500/12 text-status-success border-emerald-500/30';
    case 'warning':
      return 'bg-amber-500/12 text-status-warning border-amber-500/30';
    default:
      return 'bg-secondary text-secondary-foreground border-border';
  }
});

const isActiveDraw = computed(
  () =>
    props.guide.phase === 'drawing' ||
    props.guide.phase === 'hole' ||
    props.guide.phase === 'part' ||
    props.guide.phase === 'split-line' ||
    props.guide.phase === 'split-polygon',
);

const isSplitMode = computed(
  () => props.guide.phase === 'split-line' || props.guide.phase === 'split-polygon',
);

const canFinishNow = computed(() => {
  if (!isActiveDraw.value) return false;
  const min = props.guide.minPoints ?? 1;
  return props.guide.confirmedPoints >= min;
});
</script>

<template>
  <div class="pointer-events-none absolute top-3 right-15 left-3 z-20 flex flex-col items-start gap-2">
    <!-- Contextual Operation Guidance Strip (shadcn-vue Alert/Banner Surface) -->
    <section
      aria-label="当前操作引导提示条"
      class="pointer-events-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-border bg-card/95 px-3.5 py-2.5 text-card-foreground shadow-lg backdrop-blur-md"
    >
      <div class="flex min-w-[240px] max-w-full flex-1 items-start gap-2.5 overflow-hidden">
        <span
          class="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap"
          :class="badgeClasses"
        >
          <Compass class="h-3 w-3 shrink-0" aria-hidden="true" />
          {{ guide.badge }}
        </span>

        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <p class="line-clamp-2 text-xs font-semibold text-foreground sm:text-[13px]">
              {{ guide.headline }}
            </p>
            <span
              v-if="isActiveDraw"
              class="inline-flex shrink-0 items-center rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-muted-foreground tabular-nums"
            >
              已采点 {{ guide.confirmedPoints }}
              <template v-if="guide.maxPoints"> / {{ guide.maxPoints }}</template>
              <template v-else-if="guide.minPoints">（至少 {{ guide.minPoints }} 点）</template>
            </span>
            <span
              v-if="guide.measureText"
              class="inline-flex shrink-0 items-center rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap text-accent-foreground tabular-nums"
            >
              {{ guide.measureText }}
            </span>
          </div>
          <p class="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {{ guide.detail }}
          </p>
        </div>
      </div>

      <!-- Contextual Quick Actions & Shortcut Chips -->
      <div class="flex shrink-0 flex-wrap items-center gap-1.5">
        <template v-if="isActiveDraw">
          <button
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-accent disabled:opacity-45"
            :disabled="guide.confirmedPoints === 0"
            @click="emit('undoPoint')"
          >
            <RotateCcw class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            回退一点
          </button>
          <button
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium whitespace-nowrap text-primary-foreground shadow-2xs transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-45"
            :disabled="!canFinishNow"
            @click="emit('finishDrawing')"
          >
            <Check class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {{ isSplitMode ? '执行拆分' : '完成绘制' }}
          </button>
          <button
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-accent"
            @click="emit('cancelMode')"
          >
            <X class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            取消 <kbd class="studio-kbd ml-0.5 hidden sm:inline-flex">Esc</kbd>
          </button>
        </template>

        <template v-else-if="guide.phase === 'editing'">
          <button
            v-if="canHole"
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-accent"
            @click="emit('startHole')"
          >
            <Scissors class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            多边形挖孔
          </button>
          <button
            v-if="canAppendPart"
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-accent"
            @click="emit('startPart')"
          >
            <SquarePlus class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            追加部件
          </button>
          <button
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2 text-xs whitespace-nowrap text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            @click="emit('cancelMode')"
          >
            清空选择 <kbd class="studio-kbd ml-0.5 hidden sm:inline-flex">Esc</kbd>
          </button>
        </template>

        <template v-else-if="guide.phase === 'box-select'">
          <button
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium whitespace-nowrap text-primary-foreground"
            @click="emit('cancelMode')"
          >
            <X class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            退出框选 <kbd class="studio-kbd ml-0.5 hidden sm:inline-flex">Esc</kbd>
          </button>
        </template>

        <template v-else>
          <span class="hidden items-center gap-1 text-[11px] whitespace-nowrap text-muted-foreground sm:inline-flex">
            <kbd class="studio-kbd">Ctrl+Z</kbd> 撤销
            <kbd class="studio-kbd ml-1">Ctrl+D</kbd> 复制
            <kbd class="studio-kbd ml-1">Del</kbd> 删除
          </span>
        </template>
      </div>
    </section>

    <!-- Expandable 5-Step Interactive Walkthrough Banner -->
    <section
      v-if="walkthroughOpen"
      aria-label="五步交互式业务指引"
      class="pointer-events-auto max-h-[calc(100dvh-13rem)] w-full max-w-4xl overflow-y-auto rounded-xl border border-border bg-card/95 p-3.5 text-card-foreground shadow-xl backdrop-blur-md"
    >
      <div class="mb-2.5 flex items-center justify-between gap-2">
        <div class="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Sparkles class="h-4 w-4 text-primary" aria-hidden="true" />
          OL Plot 核心工作流交互式引导（点击任意步骤“立即试一试”）
        </div>
        <button
          type="button"
          class="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          aria-label="收起新手引导"
          @click="emit('closeWalkthrough')"
        >
          <X class="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div class="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <div
          v-for="(step, idx) in WALKTHROUGH_STEPS"
          :key="step.id"
          class="flex flex-col justify-between rounded-lg border border-border bg-background/80 p-2.5"
        >
          <div>
            <h2 class="text-xs font-semibold text-foreground">{{ step.title }}</h2>
            <p class="mt-1 text-[11px] leading-relaxed text-muted-foreground">{{ step.summary }}</p>
          </div>
          <button
            type="button"
            class="mt-2.5 inline-flex min-h-7 w-full items-center justify-center gap-1 rounded-md border border-input bg-secondary px-2 py-1 text-[11px] font-medium whitespace-nowrap text-secondary-foreground transition-colors hover:bg-accent"
            @click="emit('runWalkthrough', idx)"
          >
            <Play class="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{{ step.actionLabel }}</span>
          </button>
        </div>
      </div>
    </section>
  </div>
</template>
