<script setup lang="ts">
import { computed } from 'vue';
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/vue';
import {
  ArrowLeftRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  Compass,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
  SquarePlus,
  X,
} from 'lucide-vue-next';
import ShapeIcon from './ShapeIcon.vue';
import { CHEATSHEET_GROUPS, WALKTHROUGH_STEPS } from '../data/catalog';
import type { GuideState } from '../composables/usePlotStudio';

const props = defineProps<{
  guide: GuideState;
  walkthroughOpen: boolean;
  walkthroughStepIndex: number;
  completedWalkthroughIds: string[];
  welcomeDismissed: boolean;
  canHole: boolean;
  canAppendPart: boolean;
  canFlipMeteo: boolean;
  canReverseMeteo: boolean;
}>();

const emit = defineEmits<{
  (e: 'finishDrawing'): void;
  (e: 'undoPoint'): void;
  (e: 'cancelMode'): void;
  (e: 'startHole'): void;
  (e: 'startPart'): void;
  (e: 'flipMeteoSide'): void;
  (e: 'reverseMeteoDirection'): void;
  (e: 'openWalkthrough', stepIndex?: number): void;
  (e: 'closeWalkthrough'): void;
  (e: 'dismissWelcome'): void;
  (e: 'selectWalkthroughStep', index: number): void;
  (e: 'runWalkthrough', index: number, variant: 'primary' | 'secondary'): void;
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

const activeWalkthroughStep = computed(
  () => WALKTHROUGH_STEPS[props.walkthroughStepIndex] ?? WALKTHROUGH_STEPS[0],
);

const completedCount = computed(() =>
  WALKTHROUGH_STEPS.filter((step) => props.completedWalkthroughIds.includes(step.id)).length,
);

const progressPercent = computed(() =>
  Math.round((completedCount.value / WALKTHROUGH_STEPS.length) * 100),
);

function goPrevStep() {
  if (props.walkthroughStepIndex > 0) {
    emit('selectWalkthroughStep', props.walkthroughStepIndex - 1);
  }
}

function goNextStep() {
  if (props.walkthroughStepIndex < WALKTHROUGH_STEPS.length - 1) {
    emit('selectWalkthroughStep', props.walkthroughStepIndex + 1);
  } else {
    emit('closeWalkthrough');
  }
}
</script>

<template>
  <div class="pointer-events-none absolute top-3 right-14 left-3 z-20 flex flex-col items-start gap-2 sm:right-15">
    <!-- Contextual Operation Guidance Strip -->
    <section
      aria-label="当前操作引导提示条"
      class="pointer-events-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-xl border border-border bg-card/95 px-3 py-2.5 text-card-foreground shadow-lg backdrop-blur-md sm:px-3.5"
    >
      <div class="flex min-w-[min(100%,24rem)] max-w-full flex-1 flex-wrap items-start gap-2.5 sm:flex-nowrap">
        <span
          class="mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap"
          :class="badgeClasses"
        >
          <ShapeIcon
            v-if="guide.activeIconType"
            :type="guide.activeIconType"
            :color="guide.activeIconColor"
            class="h-3.5 w-3.5 shrink-0"
          />
          <Compass v-else class="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{{ guide.badge }}</span>
        </span>

        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-1.5">
            <p class="text-xs font-semibold text-foreground sm:text-[13px]">
              {{ guide.headline }}
            </p>
            <span
              v-if="isActiveDraw"
              class="inline-flex max-w-full items-center rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums"
            >
              已采点 {{ guide.confirmedPoints }}
              <template v-if="guide.maxPoints"> / {{ guide.maxPoints }}</template>
              <template v-else-if="guide.minPoints">（至少 {{ guide.minPoints }} 点）</template>
            </span>
            <span
              v-if="isActiveDraw && guide.finishRuleLabel"
              class="inline-flex max-w-full items-center rounded border border-primary/25 bg-primary/8 px-1.5 py-0.5 text-[10px] font-medium text-primary"
            >
              {{ guide.finishRuleLabel }}
            </span>
            <span
              v-if="guide.measureText"
              class="inline-flex max-w-full items-center rounded bg-accent px-1.5 py-0.5 text-[11px] font-medium text-accent-foreground tabular-nums"
            >
              {{ guide.measureText }}
            </span>
          </div>

          <!-- Dynamic Next-Point Role Prompt -->
          <p
            v-if="guide.nextPointPrompt"
            class="mt-1 text-xs font-medium leading-snug text-primary"
          >
            {{ guide.nextPointPrompt }}
          </p>

          <!-- Touch/Desktop-Adaptive Gesture & Vertex Micro-Interaction Hint -->
          <p class="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
            {{ guide.detail }}
          </p>
        </div>
      </div>

      <!-- Contextual Quick Actions + Compact Cheatsheet Popover -->
      <div class="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
        <template v-if="isActiveDraw">
          <button
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
            :disabled="guide.confirmedPoints === 0"
            @click="emit('undoPoint')"
          >
            <RotateCcw class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            回退一点
          </button>
          <button
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium whitespace-nowrap text-primary-foreground shadow-2xs transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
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
            取消 <kbd v-if="!guide.isCoarsePointer" class="studio-kbd ml-0.5 hidden sm:inline-flex">Esc</kbd>
          </button>
        </template>

        <template v-else-if="guide.phase === 'editing'">
          <button
            v-if="canFlipMeteo"
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-primary/15"
            @click="emit('flipMeteoSide')"
          >
            <ArrowLeftRight class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            翻转符号侧
          </button>
          <button
            v-if="canReverseMeteo"
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-primary/40 bg-primary/10 px-2.5 text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-primary/15"
            @click="emit('reverseMeteoDirection')"
          >
            <ArrowLeftRight class="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
            反向流向
          </button>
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
            清空选择
            <kbd v-if="!guide.isCoarsePointer" class="studio-kbd ml-0.5 hidden sm:inline-flex">Esc</kbd>
          </button>
        </template>

        <template v-else-if="guide.phase === 'box-select'">
          <button
            type="button"
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium whitespace-nowrap text-primary-foreground transition-opacity hover:opacity-90"
            @click="emit('cancelMode')"
          >
            <X class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            退出框选
            <kbd v-if="!guide.isCoarsePointer" class="studio-kbd ml-0.5 hidden sm:inline-flex">Esc</kbd>
          </button>
        </template>

        <template v-else>
          <span
            v-if="!guide.isCoarsePointer"
            class="hidden items-center gap-1 text-[11px] whitespace-nowrap text-muted-foreground md:inline-flex"
          >
            <kbd class="studio-kbd">Ctrl+Z</kbd> 撤销
            <kbd class="studio-kbd ml-1">Ctrl+D</kbd> 复刻
            <kbd class="studio-kbd ml-1">Del</kbd> 删除
          </span>
        </template>

        <!-- Compact Operation Cheatsheet (?) Popover -->
        <Popover class="relative">
          <PopoverButton
            class="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-input bg-background px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            title="操作速查：绘制手势、顶点操作与快捷键"
            aria-label="打开操作速查"
          >
            <CircleHelp class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span class="hidden sm:inline">操作速查</span>
          </PopoverButton>

          <transition
            enter-active-class="transition duration-120 ease-out"
            enter-from-class="translate-y-1 opacity-0"
            enter-to-class="translate-y-0 opacity-100"
            leave-active-class="transition duration-90 ease-in"
            leave-from-class="translate-y-0 opacity-100"
            leave-to-class="translate-y-1 opacity-0"
          >
            <PopoverPanel
              v-slot="{ close }"
              class="fixed inset-x-3 top-16 z-50 mx-auto max-h-[calc(100dvh-5.5rem)] max-w-md overflow-y-auto rounded-xl border border-border bg-popover p-3.5 text-popover-foreground shadow-xl lg:absolute lg:inset-x-auto lg:right-0 lg:top-full lg:mx-0 lg:mt-2 lg:max-h-[calc(100dvh-11rem)] lg:w-96"
            >
              <div class="mb-2.5 flex items-center justify-between gap-2 border-b border-border pb-2">
                <div class="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <CircleHelp class="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                  <span>操作速查手册</span>
                </div>
                <button
                  type="button"
                  class="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  aria-label="关闭操作速查"
                  @click="close()"
                >
                  <X class="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div class="flex flex-col gap-3">
                <div
                  v-for="group in CHEATSHEET_GROUPS"
                  :key="group.id"
                  class="flex flex-col gap-1.5"
                >
                  <h3 class="text-[11px] font-semibold text-foreground">
                    {{ group.title }}
                  </h3>
                  <ul class="flex flex-col gap-1">
                    <li
                      v-for="item in group.items"
                      :key="item.label"
                      class="flex items-start justify-between gap-2 rounded-md bg-muted/35 px-2 py-1.5 text-[11px]"
                    >
                      <div class="min-w-0">
                        <div class="font-medium text-foreground">{{ item.label }}</div>
                        <div v-if="item.note" class="text-[10px] text-muted-foreground">
                          {{ item.note }}
                        </div>
                      </div>
                      <div class="flex shrink-0 flex-wrap items-center justify-end gap-1">
                        <kbd
                          v-for="keyCap in item.keys"
                          :key="keyCap"
                          class="studio-kbd"
                        >
                          {{ keyCap }}
                        </kbd>
                      </div>
                    </li>
                  </ul>
                </div>
              </div>
            </PopoverPanel>
          </transition>
        </Popover>
      </div>
    </section>

    <!-- First-Visit Non-Blocking Welcome Chip (persisted in localStorage) -->
    <section
      v-if="!welcomeDismissed && !walkthroughOpen"
      aria-label="初次访问快速上手提示"
      class="pointer-events-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/30 bg-card/95 px-3.5 py-2 text-xs text-card-foreground shadow-md backdrop-blur-md"
    >
      <div class="flex min-w-0 flex-1 items-center gap-2">
        <Sparkles class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <span class="leading-snug text-foreground">
          初次使用 OL Plot 工作台？试试 <strong>6 步交互式新手引导</strong>，快速掌握多点落点、顶点微调、气象翻转与空间运算。
        </span>
      </div>
      <div class="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
        <button
          type="button"
          class="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2.5 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
          @click="emit('openWalkthrough', 0)"
        >
          <BookOpen class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          开始 6 步引导
        </button>
        <button
          type="button"
          class="inline-flex h-7 items-center rounded-md border border-input bg-background px-2 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          @click="emit('dismissWelcome')"
        >
          不再提示
        </button>
      </div>
    </section>

    <!-- Interactive 6-Stage Progressive Walkthrough Panel -->
    <section
      v-if="walkthroughOpen"
      aria-label="六步交互式新手引导"
      class="pointer-events-auto max-h-[calc(100dvh-13rem)] w-full max-w-4xl overflow-y-auto rounded-xl border border-border bg-card/96 p-3.5 text-card-foreground shadow-xl backdrop-blur-md"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <div class="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <Sparkles class="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <span>OL Plot 6 步交互式新手引导</span>
          </div>
          <span class="rounded-full border border-border bg-muted/60 px-2 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
            已完成 {{ completedCount }} / {{ WALKTHROUGH_STEPS.length }}
          </span>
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

      <!-- Progress Bar -->
      <div class="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
        <div
          class="h-full rounded-full bg-primary transition-all duration-200"
          :style="{ width: `${Math.max(progressPercent, 8)}%` }"
        />
      </div>

      <!-- 6-Stage Step Selector Pills -->
      <div
        class="mt-2.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6"
        role="tablist"
        aria-label="引导阶段切换"
      >
        <button
          v-for="(step, idx) in WALKTHROUGH_STEPS"
          :key="step.id"
          type="button"
          role="tab"
          :aria-selected="idx === walkthroughStepIndex"
          class="flex items-center gap-1.5 rounded-lg border px-2 py-1.5 text-left text-[11px] font-medium transition-colors"
          :class="
            idx === walkthroughStepIndex
              ? 'border-primary bg-primary/10 text-foreground ring-1 ring-primary/35'
              : completedWalkthroughIds.includes(step.id)
                ? 'border-emerald-500/35 bg-emerald-500/8 text-foreground hover:bg-accent'
                : 'border-border bg-background/80 text-muted-foreground hover:bg-accent hover:text-foreground'
          "
          @click="emit('selectWalkthroughStep', idx)"
        >
          <span
            class="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold"
            :class="
              completedWalkthroughIds.includes(step.id)
                ? 'bg-emerald-600 text-white'
                : idx === walkthroughStepIndex
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-muted-foreground'
            "
          >
            <Check
              v-if="completedWalkthroughIds.includes(step.id)"
              class="h-2.5 w-2.5"
              aria-hidden="true"
            />
            <template v-else>{{ step.stage }}</template>
          </span>
          <span class="min-w-0 truncate">{{ step.shortTitle }}</span>
        </button>
      </div>

      <!-- Active Stage Detail & Interactive Actions -->
      <div
        class="mt-2.5 flex flex-col gap-2.5 rounded-lg border border-border bg-background/90 p-3"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div class="min-w-0 flex-1">
            <h2 class="text-xs font-semibold text-foreground sm:text-[13px]">
              {{ activeWalkthroughStep.title }}
            </h2>
            <p class="mt-1 text-xs leading-relaxed text-muted-foreground">
              {{ activeWalkthroughStep.summary }}
            </p>
            <p class="mt-1.5 rounded-md bg-muted/45 px-2.5 py-1.5 text-[11px] leading-relaxed text-foreground/90">
              <strong class="font-semibold text-primary">小贴士：</strong>{{ activeWalkthroughStep.tip }}
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              class="inline-flex h-8 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
              @click="emit('runWalkthrough', walkthroughStepIndex, 'primary')"
            >
              <Play class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{{ activeWalkthroughStep.actionLabel }}</span>
            </button>
            <button
              v-if="activeWalkthroughStep.secondaryActionLabel"
              type="button"
              class="inline-flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-accent"
              @click="emit('runWalkthrough', walkthroughStepIndex, 'secondary')"
            >
              <span>{{ activeWalkthroughStep.secondaryActionLabel }}</span>
            </button>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              :disabled="walkthroughStepIndex === 0"
              class="inline-flex h-8 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-45"
              @click="goPrevStep"
            >
              <ChevronLeft class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              上一步
            </button>
            <button
              type="button"
              class="inline-flex h-8 items-center gap-1 rounded-md border border-input bg-secondary px-2.5 text-xs font-medium text-secondary-foreground transition-colors hover:bg-accent"
              @click="goNextStep"
            >
              <span>{{ walkthroughStepIndex === WALKTHROUGH_STEPS.length - 1 ? '完成引导' : '下一步' }}</span>
              <ChevronRight
                v-if="walkthroughStepIndex < WALKTHROUGH_STEPS.length - 1"
                class="h-3.5 w-3.5 shrink-0"
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>
