<script setup lang="ts">
import { onMounted, ref } from 'vue';
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  TransitionChild,
  TransitionRoot,
} from '@headlessui/vue';
import { X } from 'lucide-vue-next';
import StudioHeader from './components/StudioHeader.vue';
import OperationGuideBar from './components/OperationGuideBar.vue';
import ToolSidebar from './components/ToolSidebar.vue';
import InspectorPanel from './components/InspectorPanel.vue';
import { usePlotStudio } from './composables/usePlotStudio';
import { useTheme } from './composables/useTheme';

const mapTarget = ref<HTMLElement | null>(null);
const leftDrawerOpen = ref(false);
const rightDrawerOpen = ref(false);

const { preference: themePreference, resolvedTheme, cycleTheme } = useTheme();
const studio = usePlotStudio(mapTarget);

onMounted(() => {
  studio.mount();
});

const handleSelectTool = (toolId: string) => {
  studio.activateTool(toolId);
  leftDrawerOpen.value = false;
};

const handleSelectAnnotation = (kind: Parameters<typeof studio.activateAnnotation>[0]) => {
  studio.activateAnnotation(kind);
  leftDrawerOpen.value = false;
};

const handleToggleWalkthrough = () => {
  if (studio.walkthroughOpen.value) {
    studio.walkthroughOpen.value = false;
  } else {
    studio.openWalkthrough();
  }
};

const handleRunWalkthrough = (index: number, variant: 'primary' | 'secondary' = 'primary') => {
  const result = studio.runWalkthroughAction(index, variant);
  if (result.openRightPanel && typeof window !== 'undefined' && window.innerWidth < 1280) {
    rightDrawerOpen.value = true;
  }
  if (result.openLeftPanel && typeof window !== 'undefined' && window.innerWidth < 1024) {
    leftDrawerOpen.value = true;
  }
};
</script>

<template>
  <div class="flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground">
    <StudioHeader
      :active-scenario-id="studio.activeScenarioId.value"
      :feature-count="studio.featuresList.value.length"
      :selected-count="studio.selectedIds.value.length"
      :can-undo="studio.canUndo.value"
      :can-redo="studio.canRedo.value"
      :box-select-active="studio.boxSelectActive.value"
      :walkthrough-open="studio.walkthroughOpen.value"
      :is-exporting="studio.isExporting.value"
      :theme-preference="themePreference"
      @load-scenario="studio.loadScenario($event, true)"
      @undo="studio.runUndo()"
      @redo="studio.runRedo()"
      @toggle-box-select="
        studio.boxSelectActive.value ? studio.exitBoxSelect() : studio.startBoxSelect()
      "
      @remove-selected="studio.runWorkflowCommand('remove')"
      @export-png="studio.runExportPng(1)"
      @toggle-walkthrough="handleToggleWalkthrough"
      @cycle-theme="cycleTheme()"
      @open-left-drawer="leftDrawerOpen = true"
      @open-right-drawer="rightDrawerOpen = true"
    />

    <!-- Main 3-Column Workbench -->
    <div class="relative z-0 flex min-h-0 flex-1 overflow-hidden">
      <!-- Desktop Left Sidebar -->
      <div class="hidden h-full w-76 shrink-0 border-r border-border lg:block">
        <ToolSidebar
          :selected-tab-index="studio.sidebarTabIndex.value"
          :active-tool-id="studio.activeToolId.value"
          :active-annotation-kind="studio.activeAnnotationKind.value"
          :features-list="studio.featuresList.value"
          :selected-ids="studio.selectedIds.value"
          :can-modify-polygon-selected="studio.canModifyPolygonSelected.value"
          :can-append-part-selected="studio.canAppendPartSelected.value"
          :draw-options="studio.drawOptions"
          :ext-params="studio.extParams"
          :marker-preset="studio.markerPreset"
          @update:selected-tab-index="studio.sidebarTabIndex.value = $event"
          @activate-tool="handleSelectTool"
          @activate-annotation="handleSelectAnnotation"
          @start-hole="studio.startDrawHole()"
          @start-part="studio.startAppendPart()"
          @select-feature="(id, focus) => studio.selectFeatureById(id, focus)"
          @toggle-lock="studio.toggleLockById($event)"
          @remove-feature="studio.removeFeatureById($event)"
        />
      </div>

      <!-- Center Map Viewport + Contextual Operation Guidance Strip -->
      <main class="relative min-w-0 flex-1 bg-muted/40">
        <div
          ref="mapTarget"
          tabindex="0"
          aria-label="OL Plot 可交互态势标绘地图"
          class="relative z-0 h-full w-full outline-none"
        />

        <OperationGuideBar
          :guide="studio.guideState.value"
          :walkthrough-open="studio.walkthroughOpen.value"
          :walkthrough-step-index="studio.walkthroughStepIndex.value"
          :completed-walkthrough-ids="studio.completedWalkthroughIds.value"
          :welcome-dismissed="studio.welcomeDismissed.value"
          :can-hole="studio.canModifyPolygonSelected.value"
          :can-append-part="studio.canAppendPartSelected.value"
          :can-flip-meteo="
            Boolean(
              studio.primarySelectedSummary.value &&
                !studio.primarySelectedSummary.value.locked &&
                studio.primarySelectedSummary.value.isFront,
            )
          "
          :can-reverse-meteo="
            Boolean(
              studio.primarySelectedSummary.value &&
                !studio.primarySelectedSummary.value.locked &&
                studio.primarySelectedSummary.value.isDirectional,
            )
          "
          @finish-drawing="studio.finishDrawing()"
          @undo-point="studio.undoDrawingPoint()"
          @cancel-mode="studio.cancelActiveMode()"
          @start-hole="studio.startDrawHole()"
          @start-part="studio.startAppendPart()"
          @flip-meteo-side="studio.flipSelectedFrontSide()"
          @reverse-meteo-direction="studio.reverseSelectedFlowDirection()"
          @open-walkthrough="studio.openWalkthrough($event)"
          @close-walkthrough="studio.walkthroughOpen.value = false"
          @dismiss-welcome="studio.dismissWelcome()"
          @select-walkthrough-step="studio.walkthroughStepIndex.value = $event"
          @run-walkthrough="(idx, variant) => handleRunWalkthrough(idx, variant)"
        />

        <!-- Bottom-Left Live Status & Coordinates HUD (single polite live region) -->
        <div
          class="pointer-events-none absolute right-3 bottom-11 left-3 z-10 flex items-center justify-between gap-2 sm:right-56 sm:bottom-3"
        >
          <div
            role="status"
            aria-live="polite"
            class="pointer-events-auto min-w-0 max-w-full truncate rounded-lg border border-border bg-card/92 px-3 py-1.5 text-xs text-foreground shadow-md backdrop-blur-md"
          >
            <span class="font-medium">{{ studio.liveMessage.value }}</span>
          </div>

          <div
            class="pointer-events-auto hidden shrink-0 items-center gap-2 rounded-lg border border-border bg-card/90 px-2.5 py-1.5 font-mono text-[11px] whitespace-nowrap text-muted-foreground shadow-sm backdrop-blur-md md:flex"
          >
            <span>EPSG:3857</span>
            <span>·</span>
            <span>Z {{ studio.zoomLevel.value }}</span>
            <template v-if="studio.cursorLonLat.value">
              <span>·</span>
              <span class="tabular-nums">
                {{ studio.cursorLonLat.value[0].toFixed(4) }}°E,
                {{ studio.cursorLonLat.value[1].toFixed(4) }}°N
              </span>
            </template>
          </div>
        </div>
      </main>

      <!-- Desktop Right Inspector / Analytics Panel -->
      <div class="hidden h-full w-84 shrink-0 border-l border-border xl:block">
        <InspectorPanel
          :selected-tab-index="studio.inspectorTabIndex.value"
          :primary-selected="studio.primarySelectedSummary.value"
          :selected-ids="studio.selectedIds.value"
          :selected-count="studio.selectedIds.value.length"
          :inspector-draft="studio.inspectorDraft"
          :spatial-metrics="studio.spatialMetrics.value"
          :spatial-replace-originals="studio.spatialReplaceOriginals.value"
          :spatial-buffer-meters="studio.spatialBufferMeters.value"
          :spatial-split-ratio="studio.spatialSplitRatio.value"
          :spatial-interpolate-count="studio.spatialInterpolateCount.value"
          :spatial-simplify-tolerance="studio.spatialSimplifyTolerance.value"
          :edit-control-mounted="studio.editControlMounted.value"
          :selection-mode="studio.selectionMode.value"
          :constraints-enabled="studio.constraintsEnabled.value"
          :in-history-edit="studio.inHistoryEdit.value"
          :last-control-event="studio.lastControlEvent.value"
          :last-self-intersection-result="studio.lastSelfIntersectionResult.value"
          :features-list="studio.featuresList.value"
          :meteorological-count="studio.meteorologicalCount.value"
          :benchmarks="studio.benchmarks.value"
          :is-benchmarking="studio.isBenchmarking.value"
          :is-exporting="studio.isExporting.value"
          :resolved-theme="resolvedTheme"
          @update:selected-tab-index="studio.inspectorTabIndex.value = $event"
          @save-meta="studio.applyInspectorMetadata()"
          @save-style="studio.applyInspectorStyle()"
          @save-marker="studio.applyInspectorMarker()"
          @save-meteorology="studio.applyInspectorMeteorology()"
          @flip-meteo-side="studio.flipSelectedFrontSide()"
          @reverse-meteo-direction="studio.reverseSelectedFlowDirection()"
          @toggle-lock="studio.toggleLockById($event)"
          @toggle-first-vertex-lock="studio.toggleFirstVertexLock()"
          @apply-points-json="studio.applyControlPointsJson()"
          @apply-polar="studio.applyPolarAdjustment()"
          @check-self-intersections="studio.checkSelectedSelfIntersections()"
          @toggle-edit-control-mount="studio.toggleEditControlMount()"
          @set-selection-mode="studio.setSelectionMode($event)"
          @toggle-constraints="studio.toggleConstraints()"
          @begin-tx="studio.beginHistoryTransaction()"
          @commit-tx="studio.commitHistoryTransaction()"
          @rollback-tx="studio.rollbackHistoryTransaction()"
          @workflow="studio.runWorkflowCommand($event)"
          @point-op="studio.runPointSpatialOp($event)"
          @line-op="studio.runLineSpatialOp($event)"
          @polygon-op="studio.runPolygonSpatialOp($event)"
          @start-split-by-line="studio.startSplitByLine($event)"
          @buffer="studio.runBufferOp($event)"
          @bbox="studio.runCreateBBox()"
          @centroid="studio.runCreateCentroid()"
          @materialize-points="(coords, prefix) => studio.materializeComputedPoints(coords, prefix)"
          @update:spatial-replace-originals="studio.spatialReplaceOriginals.value = $event"
          @update:spatial-buffer-meters="studio.spatialBufferMeters.value = $event"
          @update:spatial-split-ratio="studio.spatialSplitRatio.value = $event"
          @update:spatial-interpolate-count="studio.spatialInterpolateCount.value = $event"
          @update:spatial-simplify-tolerance="studio.spatialSimplifyTolerance.value = $event"
          @topology="studio.runTopology($event)"
          @export-json="studio.exportJsonFile($event)"
          @import-json="studio.importJsonString($event)"
          @export-png="studio.runExportPng($event)"
          @run-benchmarks="studio.runBenchmarkSuite()"
        />
      </div>
    </div>

    <!-- Tablet / Mobile Left Drawer (Headless UI Dialog) -->
    <TransitionRoot as="template" :show="leftDrawerOpen">
      <Dialog class="relative z-50 lg:hidden" @close="leftDrawerOpen = false">
        <TransitionChild
          as="template"
          enter="ease-out duration-150"
          enter-from="opacity-0"
          enter-to="opacity-100"
          leave="ease-in duration-100"
          leave-from="opacity-100"
          leave-to="opacity-0"
        >
          <div class="fixed inset-0 bg-black/45 backdrop-blur-2xs" />
        </TransitionChild>

        <div class="fixed inset-0 flex justify-start">
          <TransitionChild
            as="template"
            enter="transition ease-out duration-150"
            enter-from="-translate-x-full"
            enter-to="translate-x-0"
            leave="transition ease-in duration-100"
            leave-from="translate-x-0"
            leave-to="-translate-x-full"
          >
            <DialogPanel class="flex h-full w-80 max-w-[88vw] flex-col border-r border-border bg-card shadow-2xl">
              <div class="flex items-center justify-between border-b border-border px-3 py-2.5">
                <DialogTitle class="text-xs font-semibold text-foreground">
                  标绘符号库与图层
                </DialogTitle>
                <button
                  type="button"
                  class="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-accent"
                  aria-label="关闭符号库抽屉"
                  @click="leftDrawerOpen = false"
                >
                  <X class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div class="min-h-0 flex-1">
                <ToolSidebar
                  :selected-tab-index="studio.sidebarTabIndex.value"
                  :active-tool-id="studio.activeToolId.value"
                  :active-annotation-kind="studio.activeAnnotationKind.value"
                  :features-list="studio.featuresList.value"
                  :selected-ids="studio.selectedIds.value"
                  :can-modify-polygon-selected="studio.canModifyPolygonSelected.value"
                  :can-append-part-selected="studio.canAppendPartSelected.value"
                  :draw-options="studio.drawOptions"
                  :ext-params="studio.extParams"
                  :marker-preset="studio.markerPreset"
                  @update:selected-tab-index="studio.sidebarTabIndex.value = $event"
                  @activate-tool="handleSelectTool"
                  @activate-annotation="handleSelectAnnotation"
                  @start-hole="
                    studio.startDrawHole();
                    leftDrawerOpen = false;
                  "
                  @start-part="
                    studio.startAppendPart();
                    leftDrawerOpen = false;
                  "
                  @select-feature="
                    (id, focus) => {
                      studio.selectFeatureById(id, focus);
                      leftDrawerOpen = false;
                    }
                  "
                  @toggle-lock="studio.toggleLockById($event)"
                  @remove-feature="studio.removeFeatureById($event)"
                />
              </div>
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </TransitionRoot>

    <!-- Tablet / Mobile Right Drawer (Headless UI Dialog) -->
    <TransitionRoot as="template" :show="rightDrawerOpen">
      <Dialog class="relative z-50 xl:hidden" @close="rightDrawerOpen = false">
        <TransitionChild
          as="template"
          enter="ease-out duration-150"
          enter-from="opacity-0"
          enter-to="opacity-100"
          leave="ease-in duration-100"
          leave-from="opacity-100"
          leave-to="opacity-0"
        >
          <div class="fixed inset-0 bg-black/45 backdrop-blur-2xs" />
        </TransitionChild>

        <div class="fixed inset-0 flex justify-end">
          <TransitionChild
            as="template"
            enter="transition ease-out duration-150"
            enter-from="translate-x-full"
            enter-to="translate-x-0"
            leave="transition ease-in duration-100"
            leave-from="translate-x-0"
            leave-to="translate-x-full"
          >
            <DialogPanel class="flex h-full w-84 max-w-[90vw] flex-col border-l border-border bg-card shadow-2xl">
              <div class="flex items-center justify-between border-b border-border px-3 py-2.5">
                <DialogTitle class="text-xs font-semibold text-foreground">
                  属性编辑与态势统计
                </DialogTitle>
                <button
                  type="button"
                  class="inline-flex h-8 w-8 items-center justify-center rounded-md hover:bg-accent"
                  aria-label="关闭属性与统计抽屉"
                  @click="rightDrawerOpen = false"
                >
                  <X class="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div class="min-h-0 flex-1">
                <InspectorPanel
                  :selected-tab-index="studio.inspectorTabIndex.value"
                  :primary-selected="studio.primarySelectedSummary.value"
                  :selected-ids="studio.selectedIds.value"
                  :selected-count="studio.selectedIds.value.length"
                  :inspector-draft="studio.inspectorDraft"
                  :spatial-metrics="studio.spatialMetrics.value"
                  :spatial-replace-originals="studio.spatialReplaceOriginals.value"
                  :spatial-buffer-meters="studio.spatialBufferMeters.value"
                  :spatial-split-ratio="studio.spatialSplitRatio.value"
                  :spatial-interpolate-count="studio.spatialInterpolateCount.value"
                  :spatial-simplify-tolerance="studio.spatialSimplifyTolerance.value"
                  :edit-control-mounted="studio.editControlMounted.value"
                  :selection-mode="studio.selectionMode.value"
                  :constraints-enabled="studio.constraintsEnabled.value"
                  :in-history-edit="studio.inHistoryEdit.value"
                  :last-control-event="studio.lastControlEvent.value"
                  :last-self-intersection-result="studio.lastSelfIntersectionResult.value"
                  :features-list="studio.featuresList.value"
                  :meteorological-count="studio.meteorologicalCount.value"
                  :benchmarks="studio.benchmarks.value"
                  :is-benchmarking="studio.isBenchmarking.value"
                  :is-exporting="studio.isExporting.value"
                  :resolved-theme="resolvedTheme"
                  @update:selected-tab-index="studio.inspectorTabIndex.value = $event"
                  @save-meta="studio.applyInspectorMetadata()"
                  @save-style="studio.applyInspectorStyle()"
                  @save-marker="studio.applyInspectorMarker()"
                  @save-meteorology="studio.applyInspectorMeteorology()"
                  @flip-meteo-side="studio.flipSelectedFrontSide()"
                  @reverse-meteo-direction="studio.reverseSelectedFlowDirection()"
                  @toggle-lock="studio.toggleLockById($event)"
                  @toggle-first-vertex-lock="studio.toggleFirstVertexLock()"
                  @apply-points-json="studio.applyControlPointsJson()"
                  @apply-polar="studio.applyPolarAdjustment()"
                  @check-self-intersections="studio.checkSelectedSelfIntersections()"
                  @toggle-edit-control-mount="studio.toggleEditControlMount()"
                  @set-selection-mode="studio.setSelectionMode($event)"
                  @toggle-constraints="studio.toggleConstraints()"
                  @begin-tx="studio.beginHistoryTransaction()"
                  @commit-tx="studio.commitHistoryTransaction()"
                  @rollback-tx="studio.rollbackHistoryTransaction()"
                  @workflow="studio.runWorkflowCommand($event)"
                  @point-op="studio.runPointSpatialOp($event)"
                  @line-op="studio.runLineSpatialOp($event)"
                  @polygon-op="studio.runPolygonSpatialOp($event)"
                  @start-split-by-line="
                    studio.startSplitByLine($event);
                    rightDrawerOpen = false;
                  "
                  @buffer="studio.runBufferOp($event)"
                  @bbox="studio.runCreateBBox()"
                  @centroid="studio.runCreateCentroid()"
                  @materialize-points="(coords, prefix) => studio.materializeComputedPoints(coords, prefix)"
                  @update:spatial-replace-originals="studio.spatialReplaceOriginals.value = $event"
                  @update:spatial-buffer-meters="studio.spatialBufferMeters.value = $event"
                  @update:spatial-split-ratio="studio.spatialSplitRatio.value = $event"
                  @update:spatial-interpolate-count="studio.spatialInterpolateCount.value = $event"
                  @update:spatial-simplify-tolerance="studio.spatialSimplifyTolerance.value = $event"
                  @topology="studio.runTopology($event)"
                  @export-json="studio.exportJsonFile($event)"
                  @import-json="studio.importJsonString($event)"
                  @export-png="studio.runExportPng($event)"
                  @run-benchmarks="studio.runBenchmarkSuite()"
                />
              </div>
            </DialogPanel>
          </TransitionChild>
        </div>
      </Dialog>
    </TransitionRoot>
  </div>
</template>
