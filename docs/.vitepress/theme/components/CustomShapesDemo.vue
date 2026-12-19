<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
  import Feature from 'ol/Feature.js';
  import Map from 'ol/Map.js';
  import View from 'ol/View.js';
  import TileLayer from 'ol/layer/Tile.js';
  import OSM from 'ol/source/OSM.js';
  import { fromLonLat } from 'ol/proj.js';
  import { Fill, Stroke, Style, Text } from 'ol/style.js';
  import type MapBrowserEvent from 'ol/MapBrowserEvent.js';
  import Plot, {
    getPlotParams,
    getPlotType,
    patchPlotParams,
    type PlotControlPointRenderer,
    type PlotShapeDefinition,
  } from 'ol-plot';
  import { SPECIAL_MARKER_TYPES, registerMarkerShapes } from 'ol-plot/markers';
  import {
    createLineHitDetectionRenderer,
    createLineSymbolRenderer,
    generateCentripetalCatmullRomOpen,
    registerMeteorologicalShapes,
    registerWeatherSymbol,
  } from 'ol-plot/meteorology';

  interface BarrierParams extends Record<string, unknown> {
    color: string;
    lineWidth: number;
    spacingPx: number;
    sizePx: number;
    side: 'left' | 'right';
    label: string;
  }

  const DEFAULT_BARRIER_PARAMS: BarrierParams = {
    color: '#0f766e',
    lineWidth: 2.5,
    spacingPx: 34,
    sizePx: 9,
    side: 'left',
    label: '管控走廊',
  };

  const MARKER_LABELS: Record<string, string> = {
    Marker: '标记点',
    Favorite: '收藏点',
    WarningMarker: '告警点',
    TargetMarker: '目标靶点',
    FlagMarker: '旗标点',
  };

  const MARKER_SET = new Set<string>(SPECIAL_MARKER_TYPES);

  const WAVE_SYMBOL_OPTIONS = [
    { value: 'demo-wave', label: 'demo-wave（自定义）' },
    { value: 'rain', label: 'rain（内置雨）' },
    { value: 'snow', label: 'snow（内置雪）' },
    { value: 'fog', label: 'fog（内置雾）' },
  ] as const;

  const BORDER_STYLE_OPTIONS = [
    { value: 'scalloped', label: '扇贝云边' },
    { value: 'dashed', label: '虚线' },
    { value: 'solid', label: '实线' },
  ] as const;

  const FAVORITE_VARIANT_OPTIONS = [
    { value: 'star', label: '五角星（star）' },
    { value: 'heart', label: '爱心（heart）' },
  ] as const;

  const mapEl = ref<HTMLElement>();
  const mapRef = shallowRef<Map>();
  const plotRef = shallowRef<Plot>();
  const selectedFeature = shallowRef<Feature | null>(null);

  const activeTool = ref<string | null>(null);
  const gridSnapEnabled = ref(false);
  const editRenderer = ref<PlotControlPointRenderer>('canvas');
  const isDrawing = ref(false);
  const canUndoDraw = ref(false);
  const canFinishDraw = ref(false);
  const isEditing = ref(false);
  const featureCount = ref(0);
  const statusText = ref('已注册自定义曲线「BarrierCorridor」、自定义波浪符号「demo-wave」与 5 类 SVG 标注点。');

  const form = reactive({
    color: '#0f766e',
    lineWidth: 2.5,
    spacingPx: 34,
    sizePx: 9,
    side: 'left' as 'left' | 'right',
    label: '管控走廊',
    symbolId: 'demo-wave',
    borderStyle: 'scalloped' as 'solid' | 'dashed' | 'scalloped',
    markerScale: 1.1,
    markerVariant: 'star' as 'star' | 'heart',
  });

  const cleanups: Array<() => void> = [];
  let handleMapClick: ((event: MapBrowserEvent<any>) => void) | undefined;
  let handlePointerUp: (() => void) | undefined;
  let isSeeding = false;

  const selectedType = computed(() => (selectedFeature.value ? getPlotType(selectedFeature.value) ?? '' : ''));
  const isSelectedBarrier = computed(() => selectedType.value === 'BarrierCorridor');
  const isSelectedWaveArea = computed(() => selectedType.value === 'WeatherArea');
  const isSelectedMarker = computed(() => MARKER_SET.has(selectedType.value));

  function syncDrawButtons() {
    const draw = plotRef.value?.plotDraw;
    if (!draw) {
      isDrawing.value = false;
      canUndoDraw.value = false;
      canFinishDraw.value = false;
      return;
    }
    isDrawing.value = draw.isDrawing();
    canUndoDraw.value = typeof draw.canUndo === 'function' ? draw.canUndo() : isDrawing.value;
    canFinishDraw.value = typeof draw.canFinish === 'function' ? draw.canFinish() : false;
  }

  function syncFeatureCount() {
    featureCount.value = plotRef.value?.store.getAll().length ?? 0;
  }

  function syncFormFromFeature(feature: Feature | null) {
    if (!feature) return;
    const p = getPlotParams<Record<string, unknown>>(feature);
    const type = getPlotType(feature) ?? '';
    if (type === 'BarrierCorridor') {
      form.color = typeof p.color === 'string' ? p.color : DEFAULT_BARRIER_PARAMS.color;
      form.lineWidth = Number(p.lineWidth) || DEFAULT_BARRIER_PARAMS.lineWidth;
      form.spacingPx = Number(p.spacingPx) || DEFAULT_BARRIER_PARAMS.spacingPx;
      form.sizePx = Number(p.sizePx) || DEFAULT_BARRIER_PARAMS.sizePx;
      form.side = p.side === 'right' ? 'right' : 'left';
      form.label = typeof p.label === 'string' ? p.label : '';
    } else if (type === 'WeatherArea') {
      form.color = typeof p.color === 'string' ? p.color : '#0284c7';
      form.symbolId = typeof p.symbolId === 'string' ? p.symbolId : 'demo-wave';
      form.borderStyle =
        p.borderStyle === 'solid' || p.borderStyle === 'dashed' || p.borderStyle === 'scalloped'
          ? p.borderStyle
          : 'scalloped';
      form.label = typeof p.label === 'string' ? p.label : '';
    } else if (MARKER_SET.has(type)) {
      form.color = typeof p.color === 'string' ? p.color : '#ea580c';
      form.markerScale = Number(p.scale) || 1;
      form.markerVariant = p.variant === 'heart' ? 'heart' : 'star';
      form.label = typeof p.label === 'string' ? p.label : '';
    }
  }

  function selectFeature(feature: Feature | null, activateEdit = true) {
    selectedFeature.value = feature;
    if (!feature) {
      plotRef.value?.plotEdit.deactivate();
      isEditing.value = false;
      return;
    }
    syncFormFromFeature(feature);
    if (activateEdit) {
      plotRef.value?.plotEdit.activate(feature);
      isEditing.value = true;
    }
  }

  function applyPatch(patch: Record<string, unknown>, mergeMs = 250) {
    const plot = plotRef.value;
    const feat = selectedFeature.value;
    if (!plot || !feat) return;
    patchPlotParams(plot, feat, patch, { mergeMs });
    syncFormFromFeature(feat);
  }

  function createBarrierCorridorDef(): PlotShapeDefinition {
    return {
      type: 'BarrierCorridor',
      name: '定制管控走廊',
      category: 'line',
      geometry: 'LineString',
      minPoints: 2,
      defaultParams: DEFAULT_BARRIER_PARAMS,
      capabilities: {
        draggable: true,
        rotatable: true,
        scalable: true,
        editableVertices: true,
        compound: false,
      },
      generate(points) {
        return generateCentripetalCatmullRomOpen(points);
      },
      style() {
        return (feature) => {
          const p = getPlotParams<BarrierParams>(feature as Feature, DEFAULT_BARRIER_PARAMS);
          const mainStyle = new Style({
            zIndex: 110,
            renderer: createLineSymbolRenderer(
              'ColdFront',
              {
                color: p.color,
                lineWidth: p.lineWidth,
                symbolSpacingPx: p.spacingPx,
                symbolSizePx: p.sizePx,
                symbolSide: p.side,
                hollow: false,
              },
              {
                color: p.color,
                lineWidth: p.lineWidth,
                symbolSpacingPx: p.spacingPx,
                symbolSizePx: p.sizePx,
                endMarginPx: 14,
                zIndex: 110,
              },
            ),
            hitDetectionRenderer: createLineHitDetectionRenderer(p.lineWidth, p.sizePx),
          });

          if (!p.label) return mainStyle;
          const labelStyle = new Style({
            zIndex: 210,
            text: new Text({
              text: p.label,
              placement: 'line',
              font: '600 12px sans-serif',
              offsetY: -14,
              fill: new Fill({ color: p.color }),
              stroke: new Stroke({ color: '#ffffff', width: 3 }),
            }),
          });
          return [mainStyle, labelStyle];
        };
      },
    };
  }

  function seedExtensionScene() {
    const plot = plotRef.value;
    if (!plot) return;
    isSeeding = true;
    try {
      plot.plotDraw.deactivate();
      plot.plotEdit.deactivate();
      plot.plotUtils.removeAllFeatures();
      selectedFeature.value = null;
      isEditing.value = false;

      const to3857 = (lon: number, lat: number): [number, number] => fromLonLat([lon, lat]) as [number, number];

      plot.plotDraw.drawCoordinates(
        'BarrierCorridor',
        [to3857(111.5, 36.2), to3857(116.4, 38.4), to3857(121.2, 36.8), to3857(124.5, 39.2)],
        { params: { ...DEFAULT_BARRIER_PARAMS } },
      );

      plot.plotDraw.drawCoordinates(
        'WeatherArea',
        [to3857(117.5, 31.4), to3857(123.0, 32.0), to3857(123.6, 28.2), to3857(117.8, 28.0)],
        {
          params: {
            areaKind: 'fog',
            patternKind: 'anchored-symbol',
            symbolId: 'demo-wave',
            borderStyle: 'scalloped',
            color: '#0284c7',
            patternSpacingPx: 26,
            fillOpacity: 0.2,
            label: '自定义波浪符号区',
          },
        },
      );

      plot.plotDraw.drawCoordinates('WarningMarker', [to3857(114.2, 33.0)], {
        params: { color: '#ea580c', scale: 1.15, label: '重点监测站' },
      });

      plot.plotDraw.drawCoordinates('TargetMarker', [to3857(120.4, 34.4)], {
        params: { color: '#2563eb', scale: 1.1, label: '目标信标' },
      });
    } finally {
      isSeeding = false;
    }

    plot.plotEdit.deactivate();
    isEditing.value = false;
    syncFeatureCount();
    const first = plot.store.getAll()[0] ?? null;
    if (first) {
      selectedFeature.value = first;
      syncFormFromFeature(first);
    }
    statusText.value = `示例扩展场景已就绪（共 ${featureCount.value} 项）。点击任意图形体验编辑模式切换与实时参数调节。`;
  }

  function startDraw(type: string, extraParams?: Record<string, unknown>) {
    const plot = plotRef.value;
    if (!plot) return;
    plot.plotEdit.deactivate();
    isEditing.value = false;
    activeTool.value = type;
    plot.plotDraw.activate(type, {
      showVertices: true,
      behaviors: gridSnapEnabled.value ? ['demo-grid'] : [],
      params: extraParams,
    });
    syncDrawButtons();
    statusText.value = `正在绘制「${MARKER_LABELS[type] ?? type}」${gridSnapEnabled.value ? '（已启用 50km 网格吸附行为）' : ''}。`;
  }

  function handleUndoPoint() {
    plotRef.value?.plotDraw.undo();
    syncDrawButtons();
  }

  function handleFinishDraw() {
    plotRef.value?.plotDraw.finish();
    syncDrawButtons();
  }

  function handleCancelDraw() {
    plotRef.value?.plotDraw.cancel();
    activeTool.value = null;
    syncDrawButtons();
    statusText.value = '已取消绘制。';
  }

  function switchEditRenderer(mode: PlotControlPointRenderer) {
    editRenderer.value = mode;
    const plot = plotRef.value;
    if (!plot) return;
    plot.plotEdit.controlPointRenderer = mode;
    if (selectedFeature.value && !isEditing.value) {
      plot.plotEdit.activate(selectedFeature.value);
      isEditing.value = true;
    }
    statusText.value =
      mode === 'canvas'
        ? '已切换为 Canvas 控制点渲染模式（零 DOM 节点膨胀，与矢量图层同帧同步）。'
        : '已切换为 DOM 控制点渲染模式（支持逐顶点/中点 Tab 键盘聚焦）。';
  }

  function handleSceneRoundTrip() {
    const plot = plotRef.value;
    if (!plot) return;
    plot.plotDraw.deactivate();
    plot.plotEdit.deactivate();
    isEditing.value = false;
    const scene = plot.exportScene(['name', 'group', 'locked']);
    const cloned = JSON.parse(JSON.stringify(scene));
    plot.plotUtils.removeAllFeatures();
    plot.importScene(cloned);
    selectedFeature.value = null;
    syncFeatureCount();
    const first = plot.store.getAll()[0] ?? null;
    if (first) {
      selectedFeature.value = first;
      syncFormFromFeature(first);
    }
    statusText.value = `exportScene → importScene 往返成功：${featureCount.value} 个扩展图形全部按注册表重建托管样式。`;
  }

  function handleGeoJSONMetaRoundTrip() {
    const plot = plotRef.value;
    if (!plot) return;
    plot.plotDraw.deactivate();
    plot.plotEdit.deactivate();
    isEditing.value = false;
    const fc = plot.exportGeoJSON(['name'], { preservePlotMeta: true });
    plot.plotUtils.removeAllFeatures();
    plot.importGeoJSON(JSON.parse(JSON.stringify(fc)), { preservePlotMeta: true });
    selectedFeature.value = null;
    syncFeatureCount();
    const first = plot.store.getAll()[0] ?? null;
    if (first) {
      selectedFeature.value = first;
      syncFormFromFeature(first);
    }
    statusText.value = `preservePlotMeta GeoJSON 往返成功：保留全部 ${featureCount.value} 个自定义图形控制点与 params。`;
  }

  onMounted(() => {
    if (!mapEl.value) return;

    const map = new Map({
      target: mapEl.value,
      layers: [
        new TileLayer({
          source: new OSM({ crossOrigin: 'anonymous' }),
        }),
      ],
      view: new View({
        center: fromLonLat([118.2, 34.0]),
        zoom: 4.8,
      }),
    });

    const plot = new Plot(map, {
      layerName: 'docs-custom-shapes-layer',
      zIndex: 25,
      historyLimit: 50,
      editRenderer: editRenderer.value,
    });
    plot.plotEdit.vertexTools = true;

    // 1. Register meteorology (for WeatherArea) & custom procedural weather symbol
    cleanups.push(registerMeteorologicalShapes(plot.registry));
    cleanups.push(
      registerWeatherSymbol('demo-wave', (ctx, sizePx, color, pixelRatio) => {
        const r = sizePx * 0.42;
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1.4, 1.8 * pixelRatio);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-r, 0);
        ctx.quadraticCurveTo(-r * 0.5, -r * 0.78, 0, 0);
        ctx.quadraticCurveTo(r * 0.5, r * 0.78, r, 0);
        ctx.stroke();
      }),
    );

    // 2. Register 5 special SVG markers from ol-plot/markers
    cleanups.push(registerMarkerShapes(plot.registry));

    // 3. Register custom parameterized curved corridor line
    cleanups.push(plot.registry.register(createBarrierCorridorDef()));

    // 4. Register custom grid-snap PlotBehavior (50km step in EPSG:3857)
    cleanups.push(
      plot.registry.registerBehavior('demo-grid', ([x, y]) => [
        Math.round(x / 50000) * 50000,
        Math.round(y / 50000) * 50000,
      ]),
    );

    plot.plotDraw.on('drawEnd', (event) => {
      if (isSeeding) return;
      activeTool.value = null;
      syncDrawButtons();
      syncFeatureCount();
      if (event.feature instanceof Feature) {
        selectFeature(event.feature, true);
        statusText.value = `已完成「${getPlotType(event.feature) ?? '图形'}」，可实时调整参数或测试场景往返。`;
      }
    });

    plot.plotEdit.on('activePlotChange', (event) => {
      isEditing.value = Boolean(event.feature);
    });
    plot.plotEdit.on('deactivatePlot', () => {
      isEditing.value = false;
    });

    plot.plotDraw.on('drawCancel', () => {
      activeTool.value = null;
      syncDrawButtons();
    });

    handleMapClick = (event: MapBrowserEvent<any>) => {
      if (plot.plotDraw.shouldIgnoreMapEvent(event)) return;
      if (plot.plotDraw.isDrawing()) {
        setTimeout(syncDrawButtons, 0);
        return;
      }
      const hit = map.forEachFeatureAtPixel(event.pixel, (candidate) => candidate);
      if (hit instanceof Feature && hit.get('isPlot')) {
        selectFeature(hit, true);
        statusText.value = `已选中「${getPlotType(hit) ?? '图形'}」（编辑模式：${editRenderer.value}）。`;
      } else {
        selectFeature(null, false);
      }
    };
    map.on('singleclick', handleMapClick);

    handlePointerUp = () => {
      if (plot.plotDraw.isDrawing()) setTimeout(syncDrawButtons, 0);
    };
    mapEl.value.addEventListener('pointerup', handlePointerUp);

    mapRef.value = map;
    plotRef.value = plot;
    seedExtensionScene();
  });

  onBeforeUnmount(() => {
    if (mapEl.value && handlePointerUp) {
      mapEl.value.removeEventListener('pointerup', handlePointerUp);
    }
    if (mapRef.value && handleMapClick) {
      mapRef.value.un('singleclick', handleMapClick);
    }
    while (cleanups.length > 0) {
      cleanups.pop()?.();
    }
    plotRef.value?.destroy();
    mapRef.value?.setTarget(undefined);
    plotRef.value = undefined;
    mapRef.value = undefined;
  });
</script>

<template>
  <section class="ext-demo" aria-label="自定义扩展与渲染交互示例">
    <div class="ext-shell">
      <aside class="ext-sidebar" aria-label="扩展图形工具与配置">
        <div class="sidebar-scroll">
          <div class="block">
            <h3 class="block-title">1. 自定义扩展图形</h3>
            <div class="draw-bar">
              <button type="button" class="btn-secondary" :disabled="!canUndoDraw" @click="handleUndoPoint">
                回退一点
              </button>
              <button type="button" class="btn-primary" :disabled="!canFinishDraw" @click="handleFinishDraw">
                完成
              </button>
              <button type="button" class="btn-secondary" :disabled="!isDrawing" @click="handleCancelDraw">
                取消
              </button>
            </div>
            <div class="tool-list">
              <button
                type="button"
                class="tool-btn"
                :class="{ active: activeTool === 'BarrierCorridor' }"
                :aria-pressed="activeTool === 'BarrierCorridor'"
                @click="startDraw('BarrierCorridor')"
              >
                <span>定制管控走廊（Catmull-Rom + 屏幕符号）</span>
              </button>
              <button
                type="button"
                class="tool-btn"
                :class="{ active: activeTool === 'WeatherArea' }"
                :aria-pressed="activeTool === 'WeatherArea'"
                @click="
                  startDraw('WeatherArea', {
                    areaKind: 'fog',
                    patternKind: 'anchored-symbol',
                    symbolId: 'demo-wave',
                    borderStyle: 'scalloped',
                    color: '#0284c7',
                    patternSpacingPx: 26,
                    label: '自定义波浪区',
                  })
                "
              >
                <span>波浪符号落区（registerWeatherSymbol）</span>
              </button>
            </div>
          </div>

          <div class="block">
            <h3 class="block-title">2. `ol-plot/markers` 5 类特殊标注点</h3>
            <div class="marker-grid">
              <button
                v-for="mType in SPECIAL_MARKER_TYPES"
                :key="mType"
                type="button"
                class="tool-btn compact"
                :class="{ active: activeTool === mType }"
                :aria-pressed="activeTool === mType"
                @click="startDraw(mType)"
              >
                <span>{{ MARKER_LABELS[mType] }}</span>
              </button>
            </div>
            <label class="checkbox-field">
              <input v-model="gridSnapEnabled" type="checkbox" />
              <span>启用自定义 `PlotBehavior` 50km 网格吸附</span>
            </label>
          </div>

          <div class="block">
            <h3 class="block-title">3. 控制点编辑渲染器切换</h3>
            <div class="segmented" role="group" aria-label="编辑渲染模式">
              <button
                type="button"
                class="seg-btn"
                :class="{ active: editRenderer === 'canvas' }"
                :aria-pressed="editRenderer === 'canvas'"
                @click="switchEditRenderer('canvas')"
              >
                Canvas 模式
              </button>
              <button
                type="button"
                class="seg-btn"
                :class="{ active: editRenderer === 'dom' }"
                :aria-pressed="editRenderer === 'dom'"
                @click="switchEditRenderer('dom')"
              >
                DOM 模式
              </button>
            </div>
          </div>

          <div class="block">
            <h3 class="block-title">
              4. 受管参数实时编辑
              <span v-if="selectedType" class="pill">{{ selectedType }}</span>
            </h3>

            <div v-if="!selectedFeature" class="empty-hint">
              点击地图上的管控走廊、波浪落区或任意 SVG 标注点以调整参数。
            </div>

            <template v-else-if="isSelectedBarrier">
              <div class="field-grid-2">
                <label class="field">
                  <span class="field-label">主题色</span>
                  <span class="color-row">
                    <input
                      type="color"
                      class="color-input"
                      :value="form.color"
                      @input="
                        form.color = ($event.target as HTMLInputElement).value;
                        applyPatch({ color: form.color });
                      "
                    />
                    <code class="color-hex">{{ form.color.toUpperCase() }}</code>
                  </span>
                </label>

                <label class="field">
                  <span class="field-label">齿侧向</span>
                  <button
                    type="button"
                    class="btn-secondary"
                    @click="
                      form.side = form.side === 'left' ? 'right' : 'left';
                      applyPatch({ side: form.side }, 0);
                    "
                  >
                    当前：{{ form.side === 'left' ? '左侧' : '右侧' }}（翻转）
                  </button>
                </label>
              </div>

              <label class="field">
                <span class="field-head">
                  <span class="field-label">符号间距</span>
                  <output class="field-output">{{ form.spacingPx }} px</output>
                </span>
                <input
                  type="range"
                  min="18"
                  max="72"
                  step="2"
                  :value="form.spacingPx"
                  @input="
                    form.spacingPx = Number(($event.target as HTMLInputElement).value);
                    applyPatch({ spacingPx: form.spacingPx });
                  "
                />
              </label>

              <label class="field">
                <span class="field-label">走廊标签</span>
                <input
                  type="text"
                  class="field-input"
                  :value="form.label"
                  @input="
                    form.label = ($event.target as HTMLInputElement).value;
                    applyPatch({ label: form.label });
                  "
                />
              </label>
            </template>

            <template v-else-if="isSelectedWaveArea">
              <div class="field-grid-2">
                <label class="field">
                  <span class="field-label">填充符号</span>
                  <select
                    class="field-select"
                    :value="form.symbolId"
                    @change="
                      form.symbolId = ($event.target as HTMLSelectElement).value;
                      applyPatch({ symbolId: form.symbolId }, 0);
                    "
                  >
                    <option v-for="opt in WAVE_SYMBOL_OPTIONS" :key="opt.value" :value="opt.value">
                      {{ opt.label }}
                    </option>
                  </select>
                </label>

                <label class="field">
                  <span class="field-label">轮廓样式</span>
                  <select
                    class="field-select"
                    :value="form.borderStyle"
                    @change="
                      form.borderStyle = ($event.target as HTMLSelectElement).value as typeof form.borderStyle;
                      applyPatch({ borderStyle: form.borderStyle }, 0);
                    "
                  >
                    <option v-for="opt in BORDER_STYLE_OPTIONS" :key="opt.value" :value="opt.value">
                      {{ opt.label }}
                    </option>
                  </select>
                </label>
              </div>
            </template>

            <template v-else-if="isSelectedMarker">
              <div class="field-grid-2">
                <label class="field">
                  <span class="field-label">图标颜色</span>
                  <span class="color-row">
                    <input
                      type="color"
                      class="color-input"
                      :value="form.color"
                      @input="
                        form.color = ($event.target as HTMLInputElement).value;
                        applyPatch({ color: form.color });
                      "
                    />
                    <code class="color-hex">{{ form.color.toUpperCase() }}</code>
                  </span>
                </label>

                <label class="field">
                  <span class="field-head">
                    <span class="field-label">缩放倍率</span>
                    <output class="field-output">{{ form.markerScale.toFixed(1) }}x</output>
                  </span>
                  <input
                    type="range"
                    min="0.6"
                    max="2.2"
                    step="0.1"
                    :value="form.markerScale"
                    @input="
                      form.markerScale = Number(($event.target as HTMLInputElement).value);
                      applyPatch({ scale: form.markerScale });
                    "
                  />
                </label>
              </div>

              <label v-if="selectedType === 'Favorite'" class="field">
                <span class="field-label">收藏图形变体</span>
                <select
                  class="field-select"
                  :value="form.markerVariant"
                  @change="
                    form.markerVariant = ($event.target as HTMLSelectElement).value as 'star' | 'heart';
                    applyPatch({ variant: form.markerVariant }, 0);
                  "
                >
                  <option v-for="opt in FAVORITE_VARIANT_OPTIONS" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
              </label>

              <label class="field">
                <span class="field-label">标注文字</span>
                <input
                  type="text"
                  class="field-input"
                  :value="form.label"
                  @input="
                    form.label = ($event.target as HTMLInputElement).value;
                    applyPatch({ label: form.label });
                  "
                />
              </label>
            </template>
          </div>
        </div>

        <footer class="sidebar-footer" aria-label="场景持久化与重置">
          <div class="footer-row">
            <button type="button" class="btn-primary" @click="handleSceneRoundTrip">场景往返</button>
            <button type="button" class="btn-secondary" @click="handleGeoJSONMetaRoundTrip">Meta JSON</button>
            <button type="button" class="btn-secondary" @click="seedExtensionScene">重置</button>
          </div>
        </footer>
      </aside>

      <div class="ext-stage">
        <div ref="mapEl" class="ext-map" tabindex="0" aria-label="自定义扩展标绘地图" />
        <div class="status-bar" role="status" aria-live="polite">
          <span class="status-count">要素 {{ featureCount }} · {{ editRenderer }}</span>
          <span class="status-msg">{{ statusText }}</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
  :global(.wide-demo-page .VPDoc .container),
  :global(.wide-demo-page .VPDoc .content),
  :global(.wide-demo-page .VPDoc .content-container) {
    max-width: 1120px !important;
  }

  .ext-demo {
    margin: 16px 0 24px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 14px;
    background: var(--vp-c-bg);
    overflow: hidden;
  }

  .ext-shell {
    display: grid;
    grid-template-columns: 308px minmax(0, 1fr);
    min-height: 580px;
  }

  .ext-sidebar {
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--vp-c-divider);
    background: var(--vp-c-bg-alt);
    min-width: 0;
  }

  .sidebar-scroll {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 12px;
    overflow-y: auto;
    max-height: 526px;
  }

  .block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--vp-c-divider);
  }

  .block:last-child {
    border-bottom: 0;
    padding-bottom: 0;
  }

  .block-title {
    margin: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    font-size: 12px;
    font-weight: 700;
    color: var(--vp-c-text-1);
  }

  .pill {
    padding: 1px 7px;
    border-radius: 999px;
    background: var(--vp-c-brand-soft);
    color: var(--vp-c-brand-1);
    font-size: 10px;
    font-weight: 700;
  }

  .draw-bar,
  .footer-row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .tool-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .marker-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }

  .tool-btn {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    min-width: 0;
    min-height: 34px;
    padding: 6px 10px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background: var(--vp-c-bg);
    color: var(--vp-c-text-1);
    font-size: 12px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
  }

  .tool-btn.compact {
    justify-content: center;
  }

  .tool-btn.active {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-brand-soft);
    color: var(--vp-c-brand-1);
    font-weight: 600;
  }

  .segmented {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }

  .seg-btn {
    height: 32px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background: var(--vp-c-bg);
    color: var(--vp-c-text-2);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }

  .seg-btn.active {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-brand-1);
    color: #ffffff;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
  }

  .field-grid-2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }

  .field-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .field-label {
    font-size: 12px;
    font-weight: 600;
    color: var(--vp-c-text-2);
  }

  .field-output {
    font-size: 11px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--vp-c-text-1);
  }

  .field-input,
  .field-select {
    width: 100%;
    height: 32px;
    padding: 0 8px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 6px;
    background: var(--vp-c-bg);
    color: var(--vp-c-text-1);
    font-size: 12px;
  }

  .color-row {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 8px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 6px;
    background: var(--vp-c-bg);
  }

  .color-input {
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: pointer;
  }

  .color-hex {
    font-size: 11px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    color: var(--vp-c-text-1);
  }

  .checkbox-field {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--vp-c-text-1);
    cursor: pointer;
  }

  .empty-hint {
    padding: 9px 10px;
    border: 1px dashed var(--vp-c-divider);
    border-radius: 8px;
    color: var(--vp-c-text-2);
    font-size: 12px;
    line-height: 1.5;
  }

  .sidebar-footer {
    padding: 10px 12px;
    border-top: 1px solid var(--vp-c-divider);
    background: var(--vp-c-bg-soft);
  }

  .btn-primary,
  .btn-secondary {
    height: 32px;
    padding: 0 8px;
    border-radius: 7px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .btn-primary {
    border: 1px solid var(--vp-c-brand-1);
    background: var(--vp-c-brand-1);
    color: #ffffff;
  }

  .btn-secondary {
    border: 1px solid var(--vp-c-divider);
    background: var(--vp-c-bg);
    color: var(--vp-c-text-1);
  }

  .btn-primary:disabled,
  .btn-secondary:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  button:focus-visible,
  input:focus-visible,
  select:focus-visible {
    outline: 2px solid var(--vp-c-brand-1);
    outline-offset: 1px;
  }

  .ext-stage {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .ext-map {
    flex: 1;
    width: 100%;
    min-height: 520px;
    background: #e0f2fe;
  }

  .status-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 38px;
    padding: 6px 12px;
    border-top: 1px solid var(--vp-c-divider);
    background: var(--vp-c-bg-soft);
    font-size: 12px;
  }

  .status-count {
    flex: none;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--vp-c-brand-soft);
    color: var(--vp-c-brand-1);
    font-weight: 700;
  }

  .status-msg {
    min-width: 0;
    color: var(--vp-c-text-2);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  @media (max-width: 960px) {
    .ext-shell {
      grid-template-columns: minmax(0, 1fr);
    }
    .ext-sidebar {
      border-right: 0;
      border-bottom: 1px solid var(--vp-c-divider);
    }
    .sidebar-scroll {
      max-height: 310px;
    }
    .ext-map {
      min-height: 380px;
    }
  }

  @media (max-width: 480px) {
    .field-grid-2 {
      grid-template-columns: minmax(0, 1fr);
    }
    .ext-map {
      min-height: 320px;
    }
    .status-msg {
      white-space: normal;
    }
  }
</style>
