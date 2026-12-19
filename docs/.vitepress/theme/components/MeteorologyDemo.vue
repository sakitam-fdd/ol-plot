<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
  import Feature from 'ol/Feature.js';
  import Map from 'ol/Map.js';
  import View from 'ol/View.js';
  import TileLayer from 'ol/layer/Tile.js';
  import OSM from 'ol/source/OSM.js';
  import { fromLonLat } from 'ol/proj.js';
  import type MapBrowserEvent from 'ol/MapBrowserEvent.js';
  import Plot, { getPlotParams, getPlotType, patchPlotParams } from 'ol-plot';
  import {
    exportMeteorologicalGeoJSON,
    flipMeteorologicalSide,
    importMeteorologicalGeoJSON,
    registerMeteorologicalShapes,
    reverseMeteorologicalDirection,
    updateMeteorologicalParams,
    type MeteorologicalGeoJSONFeatureCollection,
    type MeteorologicalParams,
    type MeteorologicalType,
  } from 'ol-plot/meteorology';

  interface MeteoToolItem {
    type: MeteorologicalType;
    label: string;
    group: 'front' | 'axis' | 'area';
    hint: string;
    accent: string;
  }

  const TOOLS: MeteoToolItem[] = [
    { type: 'ColdFront', label: '冷锋', group: 'front', hint: '单击加点，双击或点完成结束', accent: '#2563eb' },
    { type: 'WarmFront', label: '暖锋', group: 'front', hint: '单击加点，双击或点完成结束', accent: '#dc2626' },
    {
      type: 'StationaryFront',
      label: '静止锋',
      group: 'front',
      hint: '红半圆与蓝三角分居两侧交替',
      accent: '#7c3aed',
    },
    { type: 'OccludedFront', label: '锢囚锋', group: 'front', hint: '同侧交替紫半圆与紫三角', accent: '#9333ea' },
    { type: 'ShearLine', label: '切变线', group: 'axis', hint: '支持法向短标与平行双虚线', accent: '#0f766e' },
    { type: 'TroughAxis', label: '低压槽', group: 'axis', hint: '平滑虚线槽轴', accent: '#b45309' },
    { type: 'RidgeAxis', label: '高压脊', group: 'axis', hint: '平滑实线脊轴', accent: '#c2410c' },
    { type: 'ConvergenceLine', label: '辐合线', group: 'axis', hint: '两侧尖端贴线的成对箭头', accent: '#0284c7' },
    { type: 'SquallLine', label: '飑线', group: 'axis', hint: '点划线与有效时次标签', accent: '#be123c' },
    { type: 'JetAxis', label: '急流轴', group: 'axis', hint: '粗主轴与沿切线方向箭头', accent: '#6d28d9' },
    { type: 'Streamline', label: '流线', group: 'axis', hint: '平滑方向流线与周期箭头', accent: '#0369a1' },
    { type: 'ThunderstormArea', label: '雷暴区', group: 'area', hint: '至少 3 点闭合，内部雷电裁切', accent: '#d97706' },
    {
      type: 'PrecipitationArea',
      label: '降水落区',
      group: 'area',
      hint: '至少 3 点闭合，雨雪斜线/符号落区',
      accent: '#16a34a',
    },
    {
      type: 'WeatherArea',
      label: '通用落区',
      group: 'area',
      hint: '至少 3 点闭合，大雾/沙尘/积冰/扇贝边',
      accent: '#0d9488',
    },
  ];

  const FRONT_SET = new Set<string>(['ColdFront', 'WarmFront', 'StationaryFront', 'OccludedFront']);
  const DIRECTIONAL_SET = new Set<string>(['JetAxis', 'Streamline']);
  const WEATHER_AREA_SET = new Set<string>(['WeatherArea', 'PrecipitationArea']);

  const FRONT_ACTIVITY_OPTIONS = [
    { value: 'normal', label: '标准锋面（normal）' },
    { value: 'frontogenesis', label: '锋生加强（frontogenesis）' },
    { value: 'frontolysis', label: '锋消减弱（frontolysis）' },
  ] as const;

  const AREA_KIND_OPTIONS = [
    { value: 'precipitation', label: '降水（precipitation）' },
    { value: 'fog', label: '大雾（fog）' },
    { value: 'dust', label: '沙尘（dust）' },
    { value: 'icing', label: '积冰（icing）' },
    { value: 'turbulence', label: '颠簸（turbulence）' },
    { value: 'convective', label: '对流云（convective）' },
  ] as const;

  const BORDER_STYLE_OPTIONS = [
    { value: 'solid', label: '实线（solid）' },
    { value: 'dashed', label: '虚线（dashed）' },
    { value: 'scalloped', label: '扇贝云边（scalloped）' },
  ] as const;

  const PATTERN_KIND_OPTIONS = [
    { value: 'solid', label: '纯色填充' },
    { value: 'hatch', label: '斜线（hatch）' },
    { value: 'crosshatch', label: '交叉网线' },
    { value: 'dots', label: '点阵（dots）' },
    { value: 'horizontal-bars', label: '水平条纹' },
    { value: 'anchored-symbol', label: '锚定符号' },
  ] as const;

  const SYMBOL_ID_OPTIONS = [
    { value: 'rain', label: 'rain（雨）' },
    { value: 'snow', label: 'snow（雪）' },
    { value: 'freezing-rain', label: 'freezing-rain（冻雨）' },
    { value: 'fog', label: 'fog（雾）' },
    { value: 'dust', label: 'dust（沙尘）' },
    { value: 'icing', label: 'icing（积冰）' },
    { value: 'turbulence', label: 'turbulence（颠簸）' },
    { value: 'lightning', label: 'lightning（雷电）' },
  ] as const;

  const mapEl = ref<HTMLElement>();
  const mapRef = shallowRef<Map>();
  const plotRef = shallowRef<Plot>();
  const selectedFeature = shallowRef<Feature | null>(null);

  const panelTab = ref<'tools' | 'params'>('tools');
  const activeTool = ref<MeteorologicalType | null>(null);
  const isDrawing = ref(false);
  const canUndoDraw = ref(false);
  const canFinishDraw = ref(false);
  const isEditing = ref(false);
  const featureCount = ref(0);
  const statusText = ref('已加载东亚天气形势示例场景；点击任意符号可编辑，或选择左侧工具手绘。');
  const geoJsonSnapshot = ref<MeteorologicalGeoJSONFeatureCollection | null>(null);
  const exportingPng = ref(false);

  const form = reactive({
    color: '#2563eb',
    lineWidth: 2.5,
    symbolSpacingPx: 42,
    symbolSizePx: 10,
    hollow: false,
    frontActivity: 'normal' as 'normal' | 'frontogenesis' | 'frontolysis',
    shearDoubleDashed: false,
    areaKind: 'precipitation' as 'precipitation' | 'fog' | 'dust' | 'icing' | 'turbulence' | 'convective',
    patternKind: 'hatch' as 'solid' | 'hatch' | 'crosshatch' | 'dots' | 'horizontal-bars' | 'anchored-symbol',
    borderStyle: 'dashed' as 'solid' | 'dashed' | 'scalloped',
    patternSpacingPx: 14,
    patternAngleDeg: 45,
    symbolId: 'rain',
    fillOpacity: 0.24,
    label: '',
    showLabel: true,
    validTime: '',
  });

  let unregisterMeteorology: (() => void) | undefined;
  let handleMapClick: ((event: MapBrowserEvent<any>) => void) | undefined;
  let handlePointerUp: (() => void) | undefined;
  let isSeeding = false;

  const selectedType = computed(() => (selectedFeature.value ? getPlotType(selectedFeature.value) ?? '' : ''));
  const selectedId = computed(() => {
    const id = selectedFeature.value?.getId();
    return id !== undefined && id !== null ? String(id) : '';
  });
  const isSelectedFront = computed(() => FRONT_SET.has(selectedType.value));
  const isSelectedDirectional = computed(() => DIRECTIONAL_SET.has(selectedType.value));
  const isSelectedShear = computed(() => selectedType.value === 'ShearLine');
  const isSelectedWeatherArea = computed(() => WEATHER_AREA_SET.has(selectedType.value));

  const frontTools = TOOLS.filter((t) => t.group === 'front');
  const axisTools = TOOLS.filter((t) => t.group === 'axis');
  const areaTools = TOOLS.filter((t) => t.group === 'area');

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
    const defaultColorMap: Record<string, string> = {
      ColdFront: '#2563eb',
      WarmFront: '#dc2626',
      StationaryFront: '#dc2626',
      OccludedFront: '#9333ea',
      ShearLine: '#0f766e',
      TroughAxis: '#b45309',
      RidgeAxis: '#c2410c',
      ConvergenceLine: '#0284c7',
      SquallLine: '#be123c',
      JetAxis: '#6d28d9',
      Streamline: '#0369a1',
      ThunderstormArea: '#d97706',
      PrecipitationArea: '#16a34a',
      WeatherArea: '#0d9488',
    };
    form.color = typeof p.color === 'string' && p.color.startsWith('#') ? p.color : defaultColorMap[type] ?? '#2563eb';
    form.lineWidth = Number(p.lineWidth) || 2.5;
    form.symbolSpacingPx = Number(p.symbolSpacingPx) || 42;
    form.symbolSizePx = Number(p.symbolSizePx) || 10;
    form.hollow = Boolean(p.hollow);
    form.frontActivity =
      p.frontActivity === 'frontogenesis' || p.frontActivity === 'frontolysis' ? p.frontActivity : 'normal';
    form.shearDoubleDashed = p.linePattern === 'double-dashed';
    form.areaKind =
      typeof p.areaKind === 'string'
        ? (p.areaKind as typeof form.areaKind)
        : type === 'PrecipitationArea'
          ? 'precipitation'
          : 'fog';
    form.patternKind = typeof p.patternKind === 'string' ? (p.patternKind as typeof form.patternKind) : 'hatch';
    form.borderStyle = typeof p.borderStyle === 'string' ? (p.borderStyle as typeof form.borderStyle) : 'dashed';
    form.patternSpacingPx = Number(p.patternSpacingPx) || 14;
    form.patternAngleDeg = Number.isFinite(Number(p.patternAngleDeg)) ? Number(p.patternAngleDeg) : 45;
    form.symbolId = typeof p.symbolId === 'string' && p.symbolId ? p.symbolId : 'rain';
    form.fillOpacity = Number.isFinite(Number(p.fillOpacity)) ? Number(p.fillOpacity) : 0.24;
    form.label = typeof p.label === 'string' ? p.label : '';
    form.showLabel = p.showLabel !== false;
    form.validTime = typeof p.validTime === 'string' ? p.validTime : '';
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
    panelTab.value = 'params';
  }

  function applyPatch(patch: Record<string, unknown>, mergeMs = 250) {
    const plot = plotRef.value;
    const feat = selectedFeature.value;
    if (!plot || !feat) return;
    patchPlotParams(plot, feat, patch, { mergeMs });
    syncFormFromFeature(feat);
  }

  function seedSynopticScene() {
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
        'PrecipitationArea',
        [
          to3857(109.2, 33.4),
          to3857(116.8, 34.4),
          to3857(120.2, 31.3),
          to3857(115.6, 28.4),
          to3857(109.6, 29.8),
        ],
        {
          params: {
            areaKind: 'precipitation',
            patternKind: 'hatch',
            borderStyle: 'dashed',
            patternSpacingPx: 14,
            patternAngleDeg: 45,
            fillOpacity: 0.24,
            label: '中到大雨',
            validTime: '12Z',
          },
        },
      );

      plot.plotDraw.drawCoordinates(
        'WeatherArea',
        [
          to3857(118.4, 27.6),
          to3857(123.6, 28.4),
          to3857(124.4, 24.4),
          to3857(119.2, 23.6),
        ],
        {
          params: {
            areaKind: 'fog',
            patternKind: 'dots',
            borderStyle: 'scalloped',
            patternSpacingPx: 16,
            fillOpacity: 0.22,
            label: '东海海雾',
          },
        },
      );

      plot.plotDraw.drawCoordinates(
        'ThunderstormArea',
        [
          to3857(107.8, 25.8),
          to3857(113.8, 26.4),
          to3857(114.6, 22.6),
          to3857(108.4, 22.4),
        ],
        {
          params: {
            intensity: '强雷暴',
            validTime: '12Z',
          },
        },
      );

      plot.plotDraw.drawCoordinates(
        'ColdFront',
        [to3857(104.2, 41.2), to3857(110.5, 37.8), to3857(115.6, 33.2), to3857(119.0, 29.6)],
        {
          params: {
            symbolSide: 'right',
            symbolSpacingPx: 40,
            label: '冷锋 850hPa',
          },
        },
      );

      plot.plotDraw.drawCoordinates(
        'WarmFront',
        [to3857(119.0, 29.6), to3857(123.5, 31.2), to3857(128.4, 30.8)],
        {
          params: {
            symbolSide: 'left',
            symbolSpacingPx: 40,
            label: '暖锋',
          },
        },
      );

      plot.plotDraw.drawCoordinates(
        'JetAxis',
        [to3857(102.0, 44.0), to3857(113.0, 45.2), to3857(125.0, 42.6)],
        {
          params: {
            value: 75,
            unit: 'kt',
            level: 200,
            levelType: 'isobaric',
          },
        },
      );
    } finally {
      isSeeding = false;
    }

    plot.plotEdit.deactivate();
    isEditing.value = false;
    syncFeatureCount();
    const all = plot.store.getAll();
    const coldFront = all.find((f) => getPlotType(f) === 'ColdFront') ?? all[0] ?? null;
    if (coldFront) {
      selectedFeature.value = coldFront;
      syncFormFromFeature(coldFront);
    }
    panelTab.value = 'tools';
    statusText.value = `示例场景已就绪（共 ${all.length} 个气象要素）。点击地图要素可直接调整参数或拖拽控制点。`;
  }

  function startDrawTool(tool: MeteoToolItem) {
    const plot = plotRef.value;
    if (!plot) return;
    plot.plotEdit.deactivate();
    isEditing.value = false;
    activeTool.value = tool.type;
    plot.plotDraw.activate(tool.type, { showVertices: true });
    syncDrawButtons();
    statusText.value = `正在绘制「${tool.label}」：${tool.hint}`;
  }

  function handleUndoPoint() {
    plotRef.value?.plotDraw.undo();
    syncDrawButtons();
  }

  function handleFinishDraw() {
    const ok = plotRef.value?.plotDraw.finish();
    if (!ok) {
      statusText.value = '当前控制点数量不足，请继续点击地图后再完成。';
    }
    syncDrawButtons();
  }

  function handleCancelDraw() {
    plotRef.value?.plotDraw.cancel();
    activeTool.value = null;
    syncDrawButtons();
    statusText.value = '已取消当前绘制。';
  }

  function toggleEditActive() {
    const plot = plotRef.value;
    const feat = selectedFeature.value;
    if (!plot || !feat) return;
    if (isEditing.value) {
      plot.plotEdit.deactivate();
      isEditing.value = false;
      statusText.value = '已退出控制点编辑（保留当前选中状态）。';
    } else {
      plot.plotEdit.activate(feat);
      isEditing.value = true;
      statusText.value = '已进入控制点编辑：可拖动节点、点击中点插点或右键删点。';
    }
  }

  function handleFlipSide() {
    const plot = plotRef.value;
    if (!plot || !selectedId.value) return;
    if (flipMeteorologicalSide(plot, selectedId.value)) {
      syncFormFromFeature(selectedFeature.value);
      statusText.value = '已翻转锋面符号侧向（不改变控制点顺序）。';
    }
  }

  function handleReverseDirection() {
    const plot = plotRef.value;
    if (!plot || !selectedId.value) return;
    if (reverseMeteorologicalDirection(plot, selectedId.value)) {
      syncFormFromFeature(selectedFeature.value);
      statusText.value = '已反向切换气流箭头方向。';
    }
  }

  function handleToggleShearMode() {
    const plot = plotRef.value;
    if (!plot || !selectedId.value) return;
    form.shearDoubleDashed = !form.shearDoubleDashed;
    updateMeteorologicalParams(plot, selectedId.value, {
      linePattern: form.shearDoubleDashed ? 'double-dashed' : 'solid',
    });
    statusText.value = form.shearDoubleDashed ? '切变线已切换为平行双虚线。' : '切变线已切换为法向短标模式。';
  }

  function handleRemoveSelected() {
    const plot = plotRef.value;
    if (!plot || !selectedId.value) return;
    plot.plotEdit.deactivate();
    isEditing.value = false;
    plot.store.remove(selectedId.value);
    selectedFeature.value = null;
    syncFeatureCount();
    statusText.value = '已删除选中要素（可点击撤销恢复）。';
  }

  function handleUndoHistory() {
    const plot = plotRef.value;
    if (!plot) return;
    plot.history.undo();
    syncFeatureCount();
    if (selectedFeature.value && !plot.store.get(selectedId.value)) {
      selectFeature(null, false);
    } else if (selectedFeature.value) {
      syncFormFromFeature(selectedFeature.value);
    }
    statusText.value = '已执行撤销。';
  }

  function handleRedoHistory() {
    const plot = plotRef.value;
    if (!plot) return;
    plot.history.redo();
    syncFeatureCount();
    if (selectedFeature.value) syncFormFromFeature(selectedFeature.value);
    statusText.value = '已执行重做。';
  }

  function handleExportRoundTrip() {
    const plot = plotRef.value;
    if (!plot) return;
    plot.plotDraw.deactivate();
    plot.plotEdit.deactivate();
    isEditing.value = false;
    const fc = exportMeteorologicalGeoJSON(plot);
    geoJsonSnapshot.value = fc;
    const countBefore = fc.features.length;
    plot.plotUtils.removeAllFeatures();
    importMeteorologicalGeoJSON(plot, fc);
    selectedFeature.value = null;
    syncFeatureCount();
    const first = plot.store.getAll()[0] ?? null;
    if (first) {
      selectedFeature.value = first;
      syncFormFromFeature(first);
    }
    statusText.value = `气象 GeoJSON 往返成功：导出 ${countBefore} 项并无损还原 ${featureCount.value} 项控制点与参数。`;
  }

  async function handleCopyGeoJSON() {
    const plot = plotRef.value;
    if (!plot) return;
    const fc = exportMeteorologicalGeoJSON(plot);
    geoJsonSnapshot.value = fc;
    const text = JSON.stringify(fc, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      statusText.value = `已复制标准 EPSG:4326 气象 GeoJSON（${fc.features.length} 个要素）。`;
    } catch {
      statusText.value = `已生成 ${fc.features.length} 个要素的 GeoJSON（浏览器剪贴板受限，可在控制台查看）。`;
    }
  }

  async function handleExportPng() {
    const map = mapRef.value;
    const plot = plotRef.value;
    if (!map || !plot || exportingPng.value) return;
    exportingPng.value = true;
    plot.plotEdit.deactivate();
    isEditing.value = false;
    try {
      const { exportMap } = await import('ol-plot/export-map');
      const ok = await exportMap(map, 2);
      statusText.value = ok
        ? '已触发 2x 高清 PNG 下载（纯 Canvas2D 渲染无画布污染）。'
        : '已导出当前画布快照（底图跨域或等待超时将仅输出可读取图层）。';
    } catch (err) {
      statusText.value = `PNG 导出失败：${err instanceof Error ? err.message : String(err)}`;
    } finally {
      exportingPng.value = false;
    }
  }

  function updateWeatherAreaField<K extends keyof MeteorologicalParams>(key: K, value: MeteorologicalParams[K]) {
    applyPatch({ [key]: value }, 200);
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
        center: fromLonLat([115.2, 33.8]),
        zoom: 4.5,
      }),
    });

    const plot = new Plot(map, {
      layerName: 'docs-meteorology-layer',
      zIndex: 25,
      historyLimit: 60,
      editRenderer: 'canvas',
    });
    plot.plotEdit.vertexTools = true;

    unregisterMeteorology = registerMeteorologicalShapes(plot.registry);

    plot.plotDraw.on('drawEnd', (event) => {
      if (isSeeding) return;
      activeTool.value = null;
      syncDrawButtons();
      syncFeatureCount();
      if (event.feature instanceof Feature) {
        selectFeature(event.feature, true);
        statusText.value = `已完成「${getPlotType(event.feature) ?? '气象图形'}」，可在参数面板继续微调或翻转侧向。`;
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
        statusText.value = `已选中「${getPlotType(hit) ?? '要素'}」：可修改右侧参数或拖动顶点。`;
      } else {
        selectFeature(null, false);
        statusText.value = '已取消选中。';
      }
    };
    map.on('singleclick', handleMapClick);

    handlePointerUp = () => {
      if (plot.plotDraw.isDrawing()) setTimeout(syncDrawButtons, 0);
    };
    mapEl.value.addEventListener('pointerup', handlePointerUp);

    mapRef.value = map;
    plotRef.value = plot;
    seedSynopticScene();
  });

  onBeforeUnmount(() => {
    if (mapEl.value && handlePointerUp) {
      mapEl.value.removeEventListener('pointerup', handlePointerUp);
    }
    if (mapRef.value && handleMapClick) {
      mapRef.value.un('singleclick', handleMapClick);
    }
    unregisterMeteorology?.();
    plotRef.value?.destroy();
    mapRef.value?.setTarget(undefined);
    plotRef.value = undefined;
    mapRef.value = undefined;
  });
</script>

<template>
  <section class="meteo-demo" aria-label="气象专业手绘交互示例">
    <div class="meteo-shell">
      <aside class="meteo-sidebar" aria-label="气象工具与参数面板">
        <div class="tab-bar" role="tablist" aria-label="面板视图切换">
          <button
            type="button"
            role="tab"
            class="tab-btn"
            :class="{ active: panelTab === 'tools' }"
            :aria-selected="panelTab === 'tools'"
            @click="panelTab = 'tools'"
          >
            手绘工具 (14)
          </button>
          <button
            type="button"
            role="tab"
            class="tab-btn"
            :class="{ active: panelTab === 'params' }"
            :aria-selected="panelTab === 'params'"
            @click="panelTab = 'params'"
          >
            <span>图形参数</span>
            <span v-if="selectedType" class="tab-dot" aria-hidden="true" />
          </button>
        </div>

        <div v-show="panelTab === 'tools'" class="panel-body">
          <div class="draw-controls" aria-label="绘制过程操作">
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

          <div class="tool-group">
            <h3 class="group-title">锋面系统</h3>
            <div class="tool-grid">
              <button
                v-for="tool in frontTools"
                :key="tool.type"
                type="button"
                class="tool-btn"
                :class="{ active: activeTool === tool.type }"
                :aria-pressed="activeTool === tool.type"
                @click="startDrawTool(tool)"
              >
                <svg class="tool-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <template v-if="tool.type === 'ColdFront'">
                    <path d="M2 15Q12 10 22 15" fill="none" stroke="#2563eb" stroke-width="2" />
                    <path d="M5 13.5L8 8L10.5 12.2Z" fill="#2563eb" />
                    <path d="M13.5 12.2L16.5 8L19 13.5Z" fill="#2563eb" />
                  </template>
                  <template v-else-if="tool.type === 'WarmFront'">
                    <path d="M2 15Q12 10 22 15" fill="none" stroke="#dc2626" stroke-width="2" />
                    <path d="M5 13.5A3 3 0 0 1 11 12Z" fill="#dc2626" />
                    <path d="M13 12A3 3 0 0 1 19 13.5Z" fill="#dc2626" />
                  </template>
                  <template v-else-if="tool.type === 'StationaryFront'">
                    <path d="M2 12H12" stroke="#dc2626" stroke-width="2" />
                    <path d="M12 12H22" stroke="#2563eb" stroke-width="2" />
                    <path d="M4.5 12A3.2 3.2 0 0 1 10.9 12Z" fill="#dc2626" />
                    <path d="M13.5 12L17 17.5L20.5 12Z" fill="#2563eb" />
                  </template>
                  <template v-else>
                    <path d="M2 15Q12 11 22 15" fill="none" stroke="#9333ea" stroke-width="2" />
                    <path d="M4.5 13.8A2.8 2.8 0 0 1 10 12.5Z" fill="#9333ea" />
                    <path d="M13.5 12.5L16.5 7.5L19.5 13.8Z" fill="#9333ea" />
                  </template>
                </svg>
                <span>{{ tool.label }}</span>
              </button>
            </div>
          </div>

          <div class="tool-group">
            <h3 class="group-title">槽脊 · 切变 · 急流</h3>
            <div class="tool-grid">
              <button
                v-for="tool in axisTools"
                :key="tool.type"
                type="button"
                class="tool-btn"
                :class="{ active: activeTool === tool.type }"
                :aria-pressed="activeTool === tool.type"
                @click="startDrawTool(tool)"
              >
                <svg class="tool-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <template v-if="tool.type === 'ShearLine'">
                    <path d="M3 16Q12 8 21 14" fill="none" stroke="#0f766e" stroke-width="2" />
                    <path d="M7.5 10.5L9.5 15.5M14.5 9L16 14" stroke="#0f766e" stroke-width="1.8" />
                  </template>
                  <template v-else-if="tool.type === 'TroughAxis'">
                    <path d="M3 15Q12 7 21 15" fill="none" stroke="#b45309" stroke-width="2" stroke-dasharray="4 3" />
                  </template>
                  <template v-else-if="tool.type === 'RidgeAxis'">
                    <path d="M3 15Q12 7 21 15" fill="none" stroke="#c2410c" stroke-width="2.2" />
                  </template>
                  <template v-else-if="tool.type === 'ConvergenceLine'">
                    <path d="M3 12H21" stroke="#0284c7" stroke-width="2" />
                    <path d="M8 6L11 11M8 18L11 13M15 6L18 11M15 18L18 13" stroke="#0284c7" stroke-width="1.6" />
                  </template>
                  <template v-else-if="tool.type === 'SquallLine'">
                    <path
                      d="M3 14Q12 8 21 14"
                      fill="none"
                      stroke="#be123c"
                      stroke-width="2.2"
                      stroke-dasharray="5 2 1.5 2"
                    />
                  </template>
                  <template v-else-if="tool.type === 'JetAxis'">
                    <path d="M3 14Q12 8 19.5 12" fill="none" stroke="#6d28d9" stroke-width="2.8" />
                    <path d="M16 8.5L21 12.2L15.8 15.2" fill="none" stroke="#6d28d9" stroke-width="2.2" />
                  </template>
                  <template v-else>
                    <path d="M3 15C8 8 15 8 20 13" fill="none" stroke="#0369a1" stroke-width="1.8" />
                    <path d="M11 8.5L14 10.5L11.2 12.2Z" fill="#0369a1" />
                    <path d="M17.5 10.5L21 13.5L17.2 14.5Z" fill="#0369a1" />
                  </template>
                </svg>
                <span>{{ tool.label }}</span>
              </button>
            </div>
          </div>

          <div class="tool-group">
            <h3 class="group-title">手绘天气落区</h3>
            <div class="tool-grid">
              <button
                v-for="tool in areaTools"
                :key="tool.type"
                type="button"
                class="tool-btn"
                :class="{ active: activeTool === tool.type }"
                :aria-pressed="activeTool === tool.type"
                @click="startDrawTool(tool)"
              >
                <svg class="tool-svg" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <template v-if="tool.type === 'ThunderstormArea'">
                    <path
                      d="M5 8.5Q12 4 19 8.5Q21 14 17 18.5Q10 20 5 16.5Z"
                      fill="#f59e0b"
                      fill-opacity="0.22"
                      stroke="#d97706"
                      stroke-width="1.6"
                      stroke-dasharray="3 2"
                    />
                    <path d="M13 8L9.5 13H12.5L11 17.5L15 12H12Z" fill="#d97706" />
                  </template>
                  <template v-else-if="tool.type === 'PrecipitationArea'">
                    <path
                      d="M5 8Q12 4.5 19 8.5Q20.5 14 16.5 18.5Q9.5 19.5 5 16Z"
                      fill="#16a34a"
                      fill-opacity="0.2"
                      stroke="#16a34a"
                      stroke-width="1.6"
                    />
                    <path d="M8 14L11 9M12 15.5L15.5 10M15.5 15.5L17.5 12.5" stroke="#16a34a" stroke-width="1.5" />
                  </template>
                  <template v-else>
                    <path
                      d="M6.5 16.5A3 3 0 0 1 6 10.8A4 4 0 0 1 13.2 8A3.8 3.8 0 0 1 19 11.2A3 3 0 0 1 17.5 16.5Z"
                      fill="#0d9488"
                      fill-opacity="0.2"
                      stroke="#0d9488"
                      stroke-width="1.6"
                    />
                    <circle cx="9.5" cy="13" r="1" fill="#0d9488" />
                    <circle cx="13" cy="12" r="1" fill="#0d9488" />
                    <circle cx="15.5" cy="14" r="1" fill="#0d9488" />
                  </template>
                </svg>
                <span>{{ tool.label }}</span>
              </button>
            </div>
          </div>
        </div>

        <div v-show="panelTab === 'params'" class="panel-body">
          <div v-if="selectedType" class="selected-banner">
            <span class="selected-label">当前选中</span>
            <span class="selected-pill">{{ selectedType }}</span>
          </div>
          <div v-if="!selectedFeature" class="empty-hint">
            请在地图上点击任意气象图形，即可实时调整参数、翻转侧向或切换图案。
          </div>

          <div class="quick-actions">
            <button
              type="button"
              class="btn-secondary"
              :disabled="!selectedFeature"
              @click="toggleEditActive"
            >
              {{ isEditing ? '退出编辑' : '激活编辑' }}
            </button>
            <button
              v-if="isSelectedFront"
              type="button"
              class="btn-primary"
              :disabled="!selectedFeature"
              @click="handleFlipSide"
            >
              翻转符号侧
            </button>
            <button
              v-if="isSelectedDirectional"
              type="button"
              class="btn-primary"
              :disabled="!selectedFeature"
              @click="handleReverseDirection"
            >
              反向气流
            </button>
            <button
              v-if="isSelectedShear"
              type="button"
              class="btn-primary"
              :disabled="!selectedFeature"
              @click="handleToggleShearMode"
            >
              {{ form.shearDoubleDashed ? '切为法向短标' : '切为双虚线' }}
            </button>
            <button
              type="button"
              class="btn-danger"
              :disabled="!selectedFeature"
              @click="handleRemoveSelected"
            >
              删除
            </button>
          </div>

          <!-- Front specific modifiers -->
          <div v-if="isSelectedFront" class="param-section">
            <div class="field-row">
              <label class="checkbox-field">
                <input
                  type="checkbox"
                  :checked="form.hollow"
                  :disabled="!selectedFeature"
                  @change="
                    form.hollow = ($event.target as HTMLInputElement).checked;
                    applyPatch({ hollow: form.hollow }, 0);
                  "
                />
                <span>空心锋（高空锋 `hollow`）</span>
              </label>
            </div>
            <label class="field">
              <span class="field-label">锋生 / 锋消状态（`frontActivity`）</span>
              <select
                class="field-select"
                :value="form.frontActivity"
                :disabled="!selectedFeature"
                @change="
                  form.frontActivity = ($event.target as HTMLSelectElement).value as typeof form.frontActivity;
                  applyPatch({ frontActivity: form.frontActivity }, 0);
                "
              >
                <option v-for="opt in FRONT_ACTIVITY_OPTIONS" :key="opt.value" :value="opt.value">
                  {{ opt.label }}
                </option>
              </select>
            </label>
          </div>

          <!-- WeatherArea / PrecipitationArea controls -->
          <div v-if="isSelectedWeatherArea" class="param-section">
            <div class="field-grid-2">
              <label class="field">
                <span class="field-label">落区类型</span>
                <select
                  class="field-select"
                  :value="form.areaKind"
                  :disabled="!selectedFeature"
                  @change="
                    form.areaKind = ($event.target as HTMLSelectElement).value as typeof form.areaKind;
                    updateWeatherAreaField('areaKind', form.areaKind);
                  "
                >
                  <option v-for="opt in AREA_KIND_OPTIONS" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
              </label>

              <label class="field">
                <span class="field-label">边框样式</span>
                <select
                  class="field-select"
                  :value="form.borderStyle"
                  :disabled="!selectedFeature"
                  @change="
                    form.borderStyle = ($event.target as HTMLSelectElement).value as typeof form.borderStyle;
                    updateWeatherAreaField('borderStyle', form.borderStyle);
                  "
                >
                  <option v-for="opt in BORDER_STYLE_OPTIONS" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
              </label>
            </div>

            <div class="field-grid-2">
              <label class="field">
                <span class="field-label">图案填充</span>
                <select
                  class="field-select"
                  :value="form.patternKind"
                  :disabled="!selectedFeature"
                  @change="
                    form.patternKind = ($event.target as HTMLSelectElement).value as typeof form.patternKind;
                    updateWeatherAreaField('patternKind', form.patternKind);
                  "
                >
                  <option v-for="opt in PATTERN_KIND_OPTIONS" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
              </label>

              <label v-if="form.patternKind === 'anchored-symbol'" class="field">
                <span class="field-label">内置符号 ID</span>
                <select
                  class="field-select"
                  :value="form.symbolId"
                  :disabled="!selectedFeature"
                  @change="
                    form.symbolId = ($event.target as HTMLSelectElement).value;
                    updateWeatherAreaField('symbolId', form.symbolId);
                  "
                >
                  <option v-for="opt in SYMBOL_ID_OPTIONS" :key="opt.value" :value="opt.value">
                    {{ opt.label }}
                  </option>
                </select>
              </label>
            </div>

            <label class="field">
              <span class="field-head">
                <span class="field-label">图案间距</span>
                <output class="field-output">{{ form.patternSpacingPx }} px</output>
              </span>
              <input
                type="range"
                min="8"
                max="36"
                step="1"
                :value="form.patternSpacingPx"
                :disabled="!selectedFeature"
                @input="
                  form.patternSpacingPx = Number(($event.target as HTMLInputElement).value);
                  updateWeatherAreaField('patternSpacingPx', form.patternSpacingPx);
                "
              />
            </label>

            <label class="field">
              <span class="field-head">
                <span class="field-label">填充透明度</span>
                <output class="field-output">{{ Math.round(form.fillOpacity * 100) }}%</output>
              </span>
              <input
                type="range"
                min="0.05"
                max="0.7"
                step="0.05"
                :value="form.fillOpacity"
                :disabled="!selectedFeature"
                @input="
                  form.fillOpacity = Number(($event.target as HTMLInputElement).value);
                  updateWeatherAreaField('fillOpacity', form.fillOpacity);
                "
              />
            </label>
          </div>

          <!-- Common color / stroke / label controls -->
          <div class="param-section">
            <div class="field-grid-2">
              <label class="field">
                <span class="field-label">主色</span>
                <span class="color-row">
                  <input
                    type="color"
                    class="color-input"
                    :value="form.color"
                    :disabled="!selectedFeature"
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
                  <span class="field-label">线宽</span>
                  <output class="field-output">{{ form.lineWidth }} px</output>
                </span>
                <input
                  type="range"
                  min="1"
                  max="6"
                  step="0.5"
                  :value="form.lineWidth"
                  :disabled="!selectedFeature"
                  @input="
                    form.lineWidth = Number(($event.target as HTMLInputElement).value);
                    applyPatch({ lineWidth: form.lineWidth });
                  "
                />
              </label>
            </div>

            <div v-if="!isSelectedWeatherArea && selectedType !== 'ThunderstormArea'" class="field-grid-2">
              <label class="field">
                <span class="field-head">
                  <span class="field-label">符号间距</span>
                  <output class="field-output">{{ form.symbolSpacingPx }} px</output>
                </span>
                <input
                  type="range"
                  min="20"
                  max="80"
                  step="2"
                  :value="form.symbolSpacingPx"
                  :disabled="!selectedFeature"
                  @input="
                    form.symbolSpacingPx = Number(($event.target as HTMLInputElement).value);
                    applyPatch({ symbolSpacingPx: form.symbolSpacingPx });
                  "
                />
              </label>

              <label class="field">
                <span class="field-head">
                  <span class="field-label">符号大小</span>
                  <output class="field-output">{{ form.symbolSizePx }} px</output>
                </span>
                <input
                  type="range"
                  min="6"
                  max="18"
                  step="1"
                  :value="form.symbolSizePx"
                  :disabled="!selectedFeature"
                  @input="
                    form.symbolSizePx = Number(($event.target as HTMLInputElement).value);
                    applyPatch({ symbolSizePx: form.symbolSizePx });
                  "
                />
              </label>
            </div>

            <label class="field">
              <span class="field-label">标注文字（`label`）</span>
              <input
                type="text"
                class="field-input"
                :value="form.label"
                placeholder="留空按结构化字段自动拼装"
                :disabled="!selectedFeature"
                @input="
                  form.label = ($event.target as HTMLInputElement).value;
                  applyPatch({ label: form.label });
                "
              />
            </label>

            <label class="checkbox-field">
              <input
                type="checkbox"
                :checked="form.showLabel"
                :disabled="!selectedFeature"
                @change="
                  form.showLabel = ($event.target as HTMLInputElement).checked;
                  applyPatch({ showLabel: form.showLabel }, 0);
                "
              />
              <span>显示文字标签（`showLabel`）</span>
            </label>
          </div>
        </div>

        <footer class="sidebar-footer" aria-label="场景数据与导出操作">
          <div class="footer-row">
            <button type="button" class="btn-secondary" @click="handleUndoHistory">撤销</button>
            <button type="button" class="btn-secondary" @click="handleRedoHistory">重做</button>
            <button type="button" class="btn-secondary" @click="seedSynopticScene">重置示例</button>
          </div>
          <div class="footer-row">
            <button type="button" class="btn-secondary" @click="handleExportRoundTrip">往返验证</button>
            <button type="button" class="btn-secondary" @click="handleCopyGeoJSON">复制 JSON</button>
            <button type="button" class="btn-primary" :disabled="exportingPng" @click="handleExportPng">
              {{ exportingPng ? '导出中…' : '导出 PNG' }}
            </button>
          </div>
        </footer>
      </aside>

      <div class="meteo-stage">
        <div ref="mapEl" class="meteo-map" tabindex="0" aria-label="气象标绘交互地图" />
        <div class="status-bar" role="status" aria-live="polite">
          <span class="status-count">要素 {{ featureCount }}</span>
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

  .meteo-demo {
    margin: 16px 0 24px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 14px;
    background: var(--vp-c-bg);
    overflow: hidden;
  }

  .meteo-shell {
    display: grid;
    grid-template-columns: 304px minmax(0, 1fr);
    min-height: 580px;
  }

  .meteo-sidebar {
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--vp-c-divider);
    background: var(--vp-c-bg-alt);
    min-width: 0;
  }

  .tab-bar {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--vp-c-divider);
  }

  .tab-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    height: 34px;
    padding: 0 8px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background: var(--vp-c-bg);
    color: var(--vp-c-text-2);
    font-size: 12px;
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
  }

  .tab-btn.active {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-brand-soft);
    color: var(--vp-c-brand-1);
  }

  .tab-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--vp-c-brand-1);
    flex: none;
  }

  .selected-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background: var(--vp-c-bg);
  }

  .selected-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--vp-c-text-2);
  }

  .selected-pill {
    font-size: 11px;
    font-weight: 700;
    padding: 1px 8px;
    border-radius: 999px;
    background: var(--vp-c-brand-soft);
    color: var(--vp-c-brand-1);
  }

  .panel-body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px;
    overflow-y: auto;
    max-height: 468px;
  }

  .draw-controls {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .tool-group {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .group-title {
    margin: 0;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: var(--vp-c-text-2);
  }

  .tool-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }

  .tool-btn {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    height: 36px;
    padding: 0 9px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background: var(--vp-c-bg);
    color: var(--vp-c-text-1);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    text-align: left;
  }

  .tool-btn span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tool-btn:hover {
    border-color: var(--vp-c-brand-1);
  }

  .tool-btn.active {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-brand-soft);
    color: var(--vp-c-brand-1);
    font-weight: 600;
  }

  .tool-svg {
    flex: none;
  }

  .empty-hint {
    padding: 10px 12px;
    border: 1px dashed var(--vp-c-divider);
    border-radius: 8px;
    color: var(--vp-c-text-2);
    font-size: 12px;
    line-height: 1.5;
  }

  .quick-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .param-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-top: 8px;
    border-top: 1px solid var(--vp-c-divider);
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

  .sidebar-footer {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 10px 12px;
    border-top: 1px solid var(--vp-c-divider);
    background: var(--vp-c-bg-soft);
  }

  .footer-row {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;
  }

  .btn-primary,
  .btn-secondary,
  .btn-danger {
    height: 32px;
    padding: 0 9px;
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

  .btn-danger {
    border: 1px solid rgba(220, 38, 38, 0.35);
    background: rgba(220, 38, 38, 0.1);
    color: #dc2626;
  }

  .btn-primary:disabled,
  .btn-secondary:disabled,
  .btn-danger:disabled,
  .field-input:disabled,
  .field-select:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  button:focus-visible,
  input:focus-visible,
  select:focus-visible {
    outline: 2px solid var(--vp-c-brand-1);
    outline-offset: 1px;
  }

  .meteo-stage {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .meteo-map {
    flex: 1;
    width: 100%;
    min-height: 520px;
    background: #dbeafe;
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
    .meteo-shell {
      grid-template-columns: minmax(0, 1fr);
    }
    .meteo-sidebar {
      border-right: 0;
      border-bottom: 1px solid var(--vp-c-divider);
    }
    .panel-body {
      max-height: 290px;
    }
    .meteo-map {
      min-height: 400px;
    }
  }

  @media (max-width: 480px) {
    .tool-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }
    .field-grid-2 {
      grid-template-columns: minmax(0, 1fr);
    }
    .meteo-map {
      min-height: 340px;
    }
    .status-msg {
      white-space: normal;
    }
  }
</style>
