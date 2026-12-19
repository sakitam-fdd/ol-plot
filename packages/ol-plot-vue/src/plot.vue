<template>
  <div class="ol-plot-vue">
    <header class="panel-header">
      <span class="panel-title" :title="state.title">{{ state.title }}</span>
      <div class="panel-header-actions">
        <button type="button" class="panel-action-btn" aria-label="最小化标绘面板" @click="minFunc()">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M2.5 7H11.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          </svg>
        </button>
        <button type="button" class="panel-action-btn" aria-label="关闭标绘面板" @click="closeFunc()">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M3 3L11 11M11 3L3 11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          </svg>
        </button>
      </div>
    </header>
    <div class="panel-content">
      <div ref="workspace" class="ol-plot-vue-workspace">
        <div class="ol-plot-vue-workspace-scroll">
          <div class="ol-plot-vue-workspace-scroll-inner">
            <div class="plot-list-wrap">
              <div class="plot-list">
                <ul class="plot-grid" role="list">
                  <li v-for="(tool, index) in plots" :key="tool.alias || tool.id || index" class="ol-plot-vue-header-li">
                    <button
                      type="button"
                      class="plot-tool-btn"
                      :class="selected === tool.alias ? 'ol-plot-vue-selected' : ''"
                      :aria-pressed="selected === tool.alias"
                      @click="changeSelectedItem(tool)"
                    >
                      <span class="plot-tool-icon" aria-hidden="true">
                        <svg
                          aria-hidden="true"
                          focusable="false"
                          width="22"
                          height="22"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.75"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        >
                          <path
                            v-for="(node, pIdx) in getIconSpec(tool).paths"
                            :key="`p-${pIdx}`"
                            :d="node.d"
                            :fill="node.fill || 'none'"
                            :fill-opacity="node.fillOpacity"
                            :fill-rule="node.fillRule"
                            :stroke="node.stroke || 'currentColor'"
                            :stroke-width="node.strokeWidth"
                            :stroke-dasharray="node.strokeDasharray"
                            :stroke-opacity="node.strokeOpacity"
                          />
                          <circle
                            v-for="(node, cIdx) in getIconSpec(tool).circles || []"
                            :key="`c-${cIdx}`"
                            :cx="node.cx"
                            :cy="node.cy"
                            :r="node.r"
                            :fill="node.fill || 'none'"
                            :fill-opacity="node.fillOpacity"
                            :stroke="node.stroke || 'currentColor'"
                            :stroke-width="node.strokeWidth"
                          />
                        </svg>
                      </span>
                      <span class="plot-tool-name">{{ tool.name }}</span>
                    </button>
                  </li>
                </ul>
              </div>
              <div class="plot-draw-actions" aria-label="绘制过程控制">
                <button type="button" class="plot-action-btn" :disabled="!canUndoPoint" @click="undoDrawingPoint">
                  回退一点
                </button>
                <button
                  type="button"
                  class="plot-action-btn primary"
                  :disabled="!canFinishDrawing"
                  @click="finishDrawing"
                >
                  完成绘制
                </button>
                <button type="button" class="plot-action-btn" :disabled="!isDrawing" @click="cancelDrawing">
                  取消绘制
                </button>
              </div>
            </div>

            <div v-if="hasManagedStyle && hasActiveFeature" class="plot-managed-note" role="status">
              当前图形使用受管动态样式（如气象/专属符号），请通过对应图形参数或专用面板调整。
            </div>

            <div
              v-else-if="selected !== 'TextArea' && selected !== 'Point' && selected !== 'Pennant' && selected !== ''"
              class="plot-edit"
            >
              <div class="plot-edit-grid">
                <div class="plot-field">
                  <span class="field-label">背景色</span>
                  <div class="color-field-row">
                    <color-picker v-model="state.backgroundColor" :disabled="!hasActiveFeature"></color-picker>
                    <code class="color-value">{{ state.backgroundColor }}</code>
                  </div>
                </div>
                <div class="plot-field">
                  <span class="field-label">边框色</span>
                  <div class="color-field-row">
                    <color-picker v-model="state.borderColor" :disabled="!hasActiveFeature"></color-picker>
                    <code class="color-value">{{ state.borderColor }}</code>
                  </div>
                </div>
              </div>
              <label class="plot-field">
                <span class="plot-field-head">
                  <span class="field-label">边框线宽</span>
                  <output class="plot-output">{{ state.borderWidth }} px</output>
                </span>
                <input
                  type="range"
                  v-model.number="state.borderWidth"
                  :min="0"
                  :max="10"
                  :step="1"
                  :disabled="!hasActiveFeature"
                />
              </label>
              <label class="plot-field">
                <span class="plot-field-head">
                  <span class="field-label">透明度</span>
                  <output class="plot-output">{{ Math.round(Number(state.opacity) * 100) }}%</output>
                </span>
                <input
                  type="range"
                  v-model.number="state.opacity"
                  :min="0"
                  :max="1"
                  :step="0.1"
                  :disabled="!hasActiveFeature"
                />
              </label>
            </div>

            <div class="ol-plot-vue-workspace-text-control plot-edit" v-else-if="selected === 'TextArea'">
              <div class="plot-edit-grid">
                <div class="plot-field">
                  <span class="field-label">背景色</span>
                  <div class="color-field-row">
                    <color-picker
                      v-model="state.textAreaBackgroundColor"
                      :disabled="!currentTextArea"
                    ></color-picker>
                    <code class="color-value">{{ state.textAreaBackgroundColor }}</code>
                  </div>
                </div>
                <div class="plot-field">
                  <span class="field-label">边框色</span>
                  <div class="color-field-row">
                    <color-picker v-model="state.textAreaBorderColor" :disabled="!currentTextArea"></color-picker>
                    <code class="color-value">{{ state.textAreaBorderColor }}</code>
                  </div>
                </div>
              </div>
              <div class="plot-edit-grid">
                <div class="plot-field">
                  <span class="field-label">字体颜色</span>
                  <div class="color-field-row">
                    <color-picker v-model="state.textAreaColor" :disabled="!currentTextArea"></color-picker>
                    <code class="color-value">{{ state.textAreaColor }}</code>
                  </div>
                </div>
                <label class="plot-field">
                  <span class="field-label">字体大小 (px)</span>
                  <input
                    class="plot-number-input"
                    type="number"
                    min="8"
                    max="72"
                    v-model.number="state.textAreaFontSize"
                    :disabled="!currentTextArea"
                  />
                </label>
              </div>
              <label class="plot-field">
                <span class="plot-field-head">
                  <span class="field-label">边框线宽</span>
                  <output class="plot-output">{{ state.textAreaBorderWidth }} px</output>
                </span>
                <input
                  type="range"
                  v-model.number="state.textAreaBorderWidth"
                  :min="0"
                  :max="10"
                  :step="1"
                  :disabled="!currentTextArea"
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts">
  import 'ol-plot/style.css';
  import Plot from 'ol-plot';
  import type Map from 'ol/Map';

  import * as VueDemi from 'vue-demi';
  import { defineComponent, computed, ref, onBeforeUnmount, shallowRef, reactive, watch } from 'vue-demi';
  import type { PropType } from 'vue-demi';
  import ColorPicker from './ColorPicker/index.vue';
  import { getShapeIconSpec } from './shapeIcons';

  const unwrapMap = (target?: Map): Map | undefined => {
    if (!target) return undefined;
    const maybeToRaw = (VueDemi as unknown as { toRaw?: <T>(v: T) => T }).toRaw;
    let raw: unknown = typeof maybeToRaw === 'function' ? maybeToRaw(target) : target;
    while (raw && typeof raw === 'object' && '__v_raw' in (raw as Record<string, unknown>)) {
      raw = (raw as { __v_raw: unknown }).__v_raw;
    }
    return raw as Map;
  };

  export default defineComponent({
    name: 'OlPlotVue',
    components: {
      ColorPicker,
    },

    props: {
      map: Object as PropType<Map>,
      plots: {
        type: Array as PropType<any[]>,
        default: () => [
          { id: 'Point', name: '目标', alias: 'Point', src: 'Point' },
          { id: 'Pennant', name: '旗标点', alias: 'Pennant', src: 'Pennant' },
          { id: 'AttackArrow', name: '进攻方向', alias: 'AttackArrow', src: 'AttackArrow' },
          { id: 'AssaultDirection', name: '突击方向', alias: 'AssaultDirection', src: 'AssaultDirection' },
          { id: 'FineArrow', name: '细直箭头', alias: 'FineArrow', src: 'FineArrow' },
          { id: 'DoubleArrow', name: '双箭头', alias: 'DoubleArrow', src: 'DoubleArrow' },
          { id: 'StraightArrow', name: '直箭头', alias: 'StraightArrow', src: 'StraightArrow' },
          { id: 'TailedAttackArrow', name: '燕尾进攻', alias: 'TailedAttackArrow', src: 'TailedAttackArrow' },
          { id: 'SquadCombat', name: '分队战斗', alias: 'SquadCombat', src: 'SquadCombat' },
          { id: 'TailedSquadCombat', name: '燕尾分队', alias: 'TailedSquadCombat', src: 'TailedSquadCombat' },
          { id: 'RectAngle', name: '矩形', alias: 'RectAngle', src: 'RectAngle' },
          { id: 'RectInclined1', name: '斜矩形1', alias: 'RectInclined1', src: 'RectInclined1' },
          { id: 'RectInclined2', name: '斜矩形2', alias: 'RectInclined2', src: 'RectInclined2' },
          { id: 'Circle', name: '圆形', alias: 'Circle', src: 'Circle' },
          { id: 'Ellipse', name: '椭圆形', alias: 'Ellipse', src: 'Ellipse' },
          { id: 'Polygon', name: '多边形', alias: 'Polygon', src: 'Polygon' },
          { id: 'ClosedCurve', name: '闭合曲面', alias: 'ClosedCurve', src: 'ClosedCurve' },
          { id: 'GatheringPlace', name: '集结地', alias: 'GatheringPlace', src: 'GatheringPlace' },
          { id: 'Sector', name: '扇形', alias: 'Sector', src: 'Sector' },
          { id: 'Lune', name: '弓形', alias: 'Lune', src: 'Lune' },
          { id: 'Arc', name: '圆弧', alias: 'Arc', src: 'Arc' },
          { id: 'FreePolygon', name: '自由面', alias: 'FreePolygon', src: 'FreePolygon' },
          { id: 'FreeHandLine', name: '自由线', alias: 'FreeHandLine', src: 'FreeHandLine' },
          { id: 'Polyline', name: '折线', alias: 'Polyline', src: 'Polyline' },
          { id: 'Curve', name: '曲线', alias: 'Curve', src: 'Curve' },
          { id: 'RectFlag', name: '矩形旗', alias: 'RectFlag', src: 'RectFlag' },
          { id: 'TriangleFlag', name: '三角旗', alias: 'TriangleFlag', src: 'TriangleFlag' },
          { id: 'CurveFlag', name: '曲线旗', alias: 'CurveFlag', src: 'CurveFlag' },
          { id: 'TextArea', name: '文本框', alias: 'TextArea', src: 'TextArea' },
        ],
      },
    },

    emits: ['close', 'showMin'],

    setup(props, { emit }) {
      const plot = shallowRef<any>();
      const currentTextArea = shallowRef<any>();
      const selected = ref('');
      const hasActiveFeature = ref(false);
      const hasManagedStyle = ref(false);
      const isDrawing = ref(false);
      const placedPoints = ref(0);

      const getIconSpec = (tool: any) => getShapeIconSpec(tool);

      const canUndoPoint = computed(() => isDrawing.value && selected.value !== 'TextArea' && placedPoints.value > 0);
      const canFinishDrawing = computed(() => {
        if (!isDrawing.value || selected.value === 'TextArea') return false;
        const minPts = ['Polygon', 'FreePolygon', 'ClosedCurve', 'AttackArrow', 'TailedAttackArrow', 'DoubleArrow', 'Arc', 'Sector', 'Lune', 'RectInclined1', 'RectInclined2'].includes(
          selected.value,
        )
          ? 3
          : selected.value === 'Point' || selected.value === 'Pennant'
            ? 1
            : 2;
        return placedPoints.value >= minPts;
      });

      const state = reactive({
        title: '应急标绘',
        height: 40,
        backgroundColor: '#20a0ff',
        borderColor: '#20a0ff',
        borderWidth: 1,
        opacity: 1,
        textAreaBackgroundColor: '#ffffff',
        textAreaBorderColor: '#eeeeee',
        textAreaColor: '#111827',
        textAreaFontSize: 12,
        textAreaBorderWidth: 1,
      });

      watch(
        () => state.borderWidth,
        (v) => {
          if (!plot.value || !plot.value.plotEdit.activePlot || hasManagedStyle.value) return;
          plot.value.plotUtils.setBorderWidth(plot.value.plotEdit.activePlot, v);
        },
      );

      watch(
        () => state.opacity,
        (v) => {
          if (!plot.value || !plot.value.plotEdit.activePlot || hasManagedStyle.value) return;
          plot.value.plotUtils.setOpacity(plot.value.plotEdit.activePlot, v);
        },
      );

      watch(
        () => state.backgroundColor,
        (v) => {
          if (!plot.value || !plot.value.plotEdit.activePlot || hasManagedStyle.value) return;
          plot.value.plotUtils.setBackgroundColor(plot.value.plotEdit.activePlot, v);
        },
      );

      watch(
        () => state.borderColor,
        (v) => {
          if (!plot.value || !plot.value.plotEdit.activePlot || hasManagedStyle.value) return;
          plot.value.plotUtils.setBorderColor(plot.value.plotEdit.activePlot, v);
        },
      );

      watch(
        () => state.textAreaBackgroundColor,
        (v) => {
          if (!currentTextArea.value || !v) return;
          currentTextArea.value.setStyle({
            background: v,
          });
        },
      );

      watch(
        () => state.textAreaBorderColor,
        (v) => {
          if (!currentTextArea.value || !v) return;
          currentTextArea.value.setStyle({
            border: `${state.textAreaBorderWidth}px solid ${v}`,
          });
        },
      );

      watch(
        () => state.textAreaColor,
        (v) => {
          if (!currentTextArea.value || !v) return;
          currentTextArea.value.setStyle({
            color: v,
          });
        },
      );

      watch(
        () => state.textAreaFontSize,
        (v) => {
          if (!currentTextArea.value || !v) return;
          currentTextArea.value.setStyle({
            fontSize: `${v}px`,
          });
        },
      );

      watch(
        () => state.textAreaBorderWidth,
        (v) => {
          if (!currentTextArea.value) return;
          currentTextArea.value.setStyle({
            border: `${v}px solid ${state.textAreaBorderColor}`,
          });
        },
      );

      const syncDrawProgress = () => {
        isDrawing.value = Boolean(plot.value?.plotDraw?.isDrawing?.());
        placedPoints.value = plot.value?.plotDraw?.points?.length ?? 0;
      };

      const refresh = (style: any) => {
        if (style) {
          if (style.fill) {
            state.opacity = style.fill.opacity ?? state.opacity;
            state.backgroundColor = style.fill.fillColor || state.backgroundColor;
          }
          if (style.stroke) {
            state.borderWidth = style.stroke.strokeWidth ?? state.borderWidth;
            state.borderColor = style.stroke.strokeColor || state.borderColor;
          }
        }
      };

      const changeSelectedItem = (item: any) => {
        selected.value = item.alias || item.id || '';
        hasActiveFeature.value = false;
        hasManagedStyle.value = false;
        currentTextArea.value = null;
        if (selected.value && plot.value) {
          plot.value.plotEdit.deactivate();
          plot.value.plotDraw.activate(selected.value);
          syncDrawProgress();
        } else {
          console.warn('不存在的标绘类型！');
        }
      };

      const undoDrawingPoint = () => {
        if (!plot.value || !canUndoPoint.value) return;
        plot.value.plotDraw.undo();
        syncDrawProgress();
      };

      const finishDrawing = () => {
        if (!plot.value || !canFinishDrawing.value) return;
        plot.value.plotDraw.finish();
        syncDrawProgress();
      };

      const cancelDrawing = () => {
        if (!plot.value || !isDrawing.value) return;
        plot.value.plotDraw.cancel();
        syncDrawProgress();
      };

      const activeToolPanel = (feature: any) => {
        if (feature && feature.getGeometry && feature.getGeometry()) {
          const geom = feature.getGeometry();
          const type = typeof geom.getPlotType === 'function' ? geom.getPlotType() : feature.get?.('plotType');
          if (type) {
            selected.value = type;
          }
          hasActiveFeature.value = true;
          hasManagedStyle.value = Boolean(feature.get?.('managedStyle'));
          if (!hasManagedStyle.value) {
            refresh(plot.value.plotUtils.getStyleCode(feature));
          }
        }
      };

      const refreshTextArea = (overlay: any) => {
        if (overlay) {
          const _style = overlay.getStyle();
          if (_style) {
            if (_style.fontSize) {
              state.textAreaFontSize = parseInt(_style.fontSize, 10) || state.textAreaFontSize;
            }
            if (_style.color) {
              state.textAreaColor = _style.color;
            }
            if (_style.border) {
              const _border = String(_style.border).split(' ');
              const pxPart = _border.find((item) => item.includes('px'));
              if (pxPart) state.textAreaBorderWidth = parseInt(pxPart, 10) || 0;
              const rgbStart = _style.border.indexOf('rgb(');
              if (rgbStart >= 0) {
                state.textAreaBorderColor = _style.border.slice(rgbStart, _style.border.indexOf(')', rgbStart) + 1);
              } else {
                const lastPart = _border[_border.length - 1];
                if (lastPart && !lastPart.includes('px')) state.textAreaBorderColor = lastPart;
              }
            }
            if (_style.background) {
              const rgbStart = _style.background.indexOf('rgb(');
              state.textAreaBackgroundColor =
                rgbStart >= 0
                  ? _style.background.slice(rgbStart, _style.background.indexOf(')', rgbStart) + 1)
                  : _style.background;
            }
          }
        }
      };

      const onDrawEnd = ({ feature }: any) => {
        syncDrawProgress();
        if (feature && typeof feature.getGeometry === 'function') {
          plot.value.plotEdit.activate(feature);
          activeToolPanel(feature);
        }
      };

      const onDrawCancel = () => {
        syncDrawProgress();
      };

      const activeTextArea = ({ overlay }: any) => {
        currentTextArea.value = overlay;
        selected.value = 'TextArea';
        hasActiveFeature.value = false;
        hasManagedStyle.value = false;
        refreshTextArea(overlay);
        plot.value?.plotEdit.deactivate();
      };

      const handleClick = (event: any) => {
        const rawMap = unwrapMap(props.map);
        if (!rawMap || plot.value?.plotDraw.shouldIgnoreMapEvent(event)) return;
        const feature = rawMap.forEachFeatureAtPixel(event.pixel, (f: any) => f);
        if (feature && feature.get('isPlot') && !plot.value.plotDraw.isDrawing()) {
          plot.value.plotEdit.activate(feature);
          activeToolPanel(feature);
        } else {
          plot.value.plotEdit.deactivate();
          hasActiveFeature.value = false;
          hasManagedStyle.value = false;
        }
        currentTextArea.value = null;
      };

      function init() {
        const rawMap = unwrapMap(props.map);
        if (!plot.value && rawMap) {
          /* eslint new-cap: 0 */
          plot.value = new Plot(rawMap, {
            zIndex: 999,
            zoomToExtent: false,
          });

          const plotStyle = new Plot.StyleFactory({
            fill: {
              fillColor: '#8BA2E4',
            },
            stroke: {
              strokeColor: '#1B9DE8',
              strokeWidth: 2.5,
            },
            image: {
              type: 'icon',
              image: {
                imageAnchor: [0.5, 0.5],
                imageAnchorXUnits: 'fraction',
                imageAnchorYUnits: 'fraction',
                imageOpacity: 0.75,
                imageSrc:
                  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAB4AAAAeCAYAAAA7MK6iAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAA3ZpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuNi1jMTM4IDc5LjE1OTgyNCwgMjAxNi8wOS8xNC0wMTowOTowMSAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wTU09Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9tbS8iIHhtbG5zOnN0UmVmPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvc1R5cGUvUmVzb3VyY2VSZWYjIiB4bWxuczp4bXA9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC8iIHhtcE1NOk9yaWdpbmFsRG9jdW1lbnRJRD0ieG1wLmRpZDpmODA3ZDlmZS1mOTRhLTRmZDktOWYwYS05ZTk3NjdkYTUxMjUiIHhtcE1NOkRvY3VtZW50SUQ9InhtcC5kaWQ6MDM3RkNGQUJDOEUyMTFFNkIwMDFGOUI0RDhFQUI4NEYiIHhtcE1NOkluc3RhbmNlSUQ9InhtcC5paWQ6MDM3RkNGQUFDOEUyMTFFNkIwMDFGOUI0RDhFQUI4NEYiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIENDIDIwMTcgKFdpbmRvd3MpIj4gPHhtcE1NOkRlcml2ZWRGcm9tIHN0UmVmOmluc3RhbmNlSUQ9InhtcC5paWQ6ZDc5MmU0ODgtMzAxNC1kNDRiLWI4OWEtYmIxMzNhYWIyYjI1IiBzdFJlZjpkb2N1bWVudElEPSJ4bXAuZGlkOjU1YWEwNTQ3LTlmMGQtNDllYS1hOGI4LTRkZWRhMmU1OGRiMSIvPiA8L3JkZjpEZXNjcmlwdGlvbj4gPC9yZGY6UkRGPiA8L3g6eG1wbWV0YT4gPD94cGFja2V0IGVuZD0iciI/PoW3u00AAAMESURBVHja7FdLaFNBFJ2Z1/eapCnUam0V6cYWEdd+FkUK4kIRF4pLxeJOV4IbpaDQgoiCK9d+loIIKi4V3CmuRJCCImpRW2ur5NP83oznJE1IXmZqEsVuvBA67717z5k5987cqTTGiLUwJdbI1oy4q/7h4INFp+PmHm/7csmczIVmbyE0I6ERG/jek2Ih8OTbmCefxbvkrc+Z8I0L4/Hhfjuxg3BrqqgvA/CoTSFOABPib89SXpzrDeS9Xl+dh/+7jqUeiKvjX7Lhq1TBHGsxLYq+iHmN2NMdEa+PqYvflvVtFH2i3fwhJobYG/0xNdUWMWf7PacvYSj/pIAWc3oSWGdaIh5KqNGFnL72t6oXWFeJuWpV09JFcx1SxW0gXH7SlyKBn68qYhS1EdmiYZwwdtnjKWBieMi54i1JbxsADthIsW3EYEKJvm4lApDKlYlwzHf85jkSkwEmsZ3E2ZI5YZNfVvJeW6XN+I0+Dg+1gm2XGntx3BaVrJOWhr0qxjYFkFmI53MFgS1UI6cvpG3CiGI3ECNfIzZi5rR+EpM7k2V5afuHAzH1Il3OcdXXRhzFbpA11GKdjTioW+2uQb9GSuOY7+olt1kUO5pPa480v3HopLE2EHtK/LQ5cctU7eVcUeBwqT1zzHc23wj2D2eOIdNMSZuBaBD3adBdkZD5m0ZOdw/5bBBlUlRs/dZxVf2Mkxit7Qmqb8xyqKBoTC3XJHo6W2gCL2C1LmJiO6VGP70DaG3L4cKyLgO7jN/oY+wnXkhsJzF7aI8vH1qrEojzWS2W8lrk8cDZ8ccx3/Fb6JgXMB9F+3PTWY3tcTZbCvdhAUnbytMr53LL1StFmpjpYrh6d5pNh+83xtUpm+TtGjGIRcyW+vHXrL6LJn6hwy1aE4gYxGrrBoL9eQWH/gSkyrR9OCCGscTo6M7Fqw+k2oGmcJ+V2YK0IX0Zw9iWr7cO2T/gzxHcIobRjSZwvR3H9XYUFdwHopIn5bzviU+83vpK3IT/x2q3WnWS//+F+Vf2S4ABAMe7cI4Rhe5DAAAAAElFTkSuQmCC',
              },
            },
          });

          plot.value.plotDraw.drawLayer.setStyle(plotStyle.style);
          plot.value.plotDraw.on('drawStart', syncDrawProgress);
          plot.value.plotDraw.on('drawChange', syncDrawProgress);
          plot.value.plotDraw.on('drawEnd', onDrawEnd);
          plot.value.plotDraw.on('drawCancel', onDrawCancel);
          plot.value.on('activeTextArea', activeTextArea);
          plot.value.on('deactivateTextArea', clearTextArea);
          rawMap.un('click', handleClick);
          rawMap.on('click', handleClick);
        }
      }

      function clearTextArea() {
        currentTextArea.value = null;
        if (selected.value === 'TextArea') selected.value = '';
      }

      function release(targetMap?: Map) {
        const rawMap = unwrapMap(targetMap);
        rawMap?.un('click', handleClick);
        plot.value?.destroy();
        plot.value = undefined;
        currentTextArea.value = null;
        hasActiveFeature.value = false;
        hasManagedStyle.value = false;
        isDrawing.value = false;
        placedPoints.value = 0;
        selected.value = '';
      }

      watch(
        () => props.map,
        (_, previous) => {
          release(previous);
          init();
        },
        { immediate: true },
      );
      onBeforeUnmount(() => release(props.map));

      const closeFunc = () => {
        emit('close');
      };

      const minFunc = () => {
        emit('showMin');
      };

      return {
        getIconSpec,
        selected,
        state,
        hasActiveFeature,
        hasManagedStyle,
        currentTextArea,
        isDrawing,
        canUndoPoint,
        canFinishDrawing,
        changeSelectedItem,
        undoDrawingPoint,
        finishDrawing,
        cancelDrawing,
        closeFunc,
        minFunc,
      };
    },
  });
</script>

<style scoped lang="less">
  .ol-plot-vue {
    position: absolute;
    width: 360px;
    max-width: calc(100vw - 24px);
    right: 12px;
    top: 12px;
    bottom: 24px;
    max-height: calc(100% - 36px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border-radius: 8px;
    box-shadow: 0 2px 6px rgba(15, 23, 42, 0.14), 0 10px 24px -6px rgba(15, 23, 42, 0.24);
    pointer-events: auto;
    background: #fff;
    color: #1e293b;
    z-index: 1;
    box-sizing: border-box;

    * {
      box-sizing: border-box;
    }

    .panel-header {
      flex: none;
      height: 52px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      color: #ffffff;
      padding: 0 14px;
      font-size: 15px;
      font-weight: 700;
      background: #1b9de8;

      .panel-title {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .panel-header-actions {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex: none;
      }

      .panel-action-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 28px;
        height: 28px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.14);
        color: #ffffff;
        cursor: pointer;
        transition: background-color 0.2s ease;

        &:hover {
          background: rgba(255, 255, 255, 0.26);
        }

        &:focus-visible {
          outline: 2px solid #ffffff;
          outline-offset: 2px;
        }
      }
    }

    .panel-content {
      flex: 1;
      min-height: 0;
      width: 100%;

      .ol-plot-vue-workspace {
        height: 100%;

        &-scroll {
          width: 100%;
          height: 100%;
          overflow-y: auto;
          overflow-x: hidden;

          &-inner {
            width: 100%;
          }
        }

        .plot-list-wrap {
          padding: 12px 14px;

          .plot-list {
            ul.plot-grid {
              display: grid;
              grid-template-columns: repeat(auto-fill, minmax(60px, 1fr));
              gap: 6px;
              margin: 0;
              padding: 0;
              list-style: none;
              background: #ffffff;

              li.ol-plot-vue-header-li {
                margin: 0;
                padding: 0;
              }

              .plot-tool-btn {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 4px;
                width: 100%;
                min-height: 58px;
                padding: 6px 4px;
                border: 1px solid #e2e8f0;
                border-radius: 6px;
                background: #ffffff;
                color: #475569;
                font-size: 11px;
                line-height: 1.2;
                cursor: pointer;
                transition: border-color 0.15s ease, color 0.15s ease, background-color 0.15s ease;

                &:hover {
                  color: #1b9de8;
                  border-color: #76c4f1;
                  background: #f0f9ff;
                }

                &:focus-visible {
                  outline: 2px solid #1b9de8;
                  outline-offset: 2px;
                }

                &.ol-plot-vue-selected {
                  background: #e0f2fe;
                  color: #0369a1;
                  border-color: #1b9de8;
                  font-weight: 600;
                }
              }

              .plot-tool-icon {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                width: 24px;
                height: 24px;
              }

              .plot-tool-name {
                display: block;
                max-width: 100%;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
              }
            }
          }

          .plot-draw-actions {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 6px;
            margin-top: 10px;
          }

          .plot-action-btn {
            min-height: 32px;
            padding: 4px 8px;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            background: #f8fafc;
            color: #334155;
            font-size: 12px;
            font-weight: 600;
            cursor: pointer;
            transition: background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;

            &:hover:not(:disabled) {
              border-color: #1b9de8;
              color: #0369a1;
            }

            &.primary:not(:disabled) {
              border-color: #1b9de8;
              background: #1b9de8;
              color: #ffffff;
            }

            &:disabled {
              opacity: 0.45;
              cursor: not-allowed;
            }

            &:focus-visible {
              outline: 2px solid #1b9de8;
              outline-offset: 2px;
            }
          }
        }

        .plot-managed-note {
          margin: 0 14px 14px;
          padding: 10px 12px;
          border: 1px solid #bae6fd;
          border-radius: 6px;
          background: #f0f9ff;
          color: #0c4a6e;
          font-size: 12px;
          line-height: 1.5;
        }

        .plot-edit {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 12px 14px 16px;
          border-top: 1px solid #e2e8f0;

          .plot-edit-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;

            > .plot-field:nth-child(2n) :deep(.m-colorPicker .box) {
              right: 0;
              left: auto;
            }
          }

          .plot-field {
            display: flex;
            flex-direction: column;
            gap: 6px;
            min-width: 0;
            color: #334155;
            font-size: 12px;
            font-weight: 600;
            line-height: 1.25;
          }

          .field-label {
            color: #475569;
            font-size: 12px;
            font-weight: 600;
            line-height: 1.25;
          }

          .plot-field-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
          }

          .plot-output {
            color: #0369a1;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11px;
            font-weight: 600;
          }

          .color-field-row {
            display: flex;
            align-items: center;
            gap: 8px;
            min-height: 32px;
            padding: 3px 8px;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            background: #f8fafc;
          }

          .color-value {
            min-width: 0;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            color: #334155;
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 11px;
          }

          .plot-number-input {
            width: 100%;
            height: 32px;
            padding: 0 8px;
            border: 1px solid #cbd5e1;
            border-radius: 6px;
            background: #ffffff;
            color: #0f172a;
            font-size: 12px;

            &:focus-visible {
              outline: 2px solid #1b9de8;
              outline-offset: 2px;
            }

            &:disabled {
              opacity: 0.5;
              cursor: not-allowed;
            }
          }

          input[type='range'] {
            width: 100%;
            height: 20px;
            margin: 0;
            accent-color: #1b9de8;
            cursor: pointer;

            &:focus-visible {
              outline: 2px solid #1b9de8;
              outline-offset: 2px;
            }

            &:disabled {
              opacity: 0.45;
              cursor: not-allowed;
            }
          }
        }
      }
    }
  }
</style>
