# 自定义扩展开发

当内置 29 种标绘符号与扩展包无法覆盖行业专属图形（如航路禁飞走廊、管网阀门、专业天气落区、定制工程图元）时，无需修改 `ol-plot` 源码或引入臃肿的第三方图标库——直接通过实例级的 **`ShapeRegistry`**、**受管样式（`managedStyle`）**与 **`ol-plot/meteorology` 导出的曲线/屏幕空间渲染基元**，几十行代码即可完成可交互、可撤销、可序列化的专业图形扩展。

> [!TIP]
> 可以先到[自定义扩展与渲染示例](/examples/custom-shapes)在线交互体验自定义曲线走廊、自定义 `registerWeatherSymbol` 图案符号、`ol-plot/markers` 与 `'canvas'`/`'dom'` 控制点切换，或直接打开 <a href="/ol-plot/studio/" target="_blank" rel="noopener noreferrer">在线工作台 (Studio) ↗</a> 体验完整标绘与气象手绘工作流。

## 1. 通过 `ShapeRegistry` 注册自定义图形

每个 `Plot` 实例都持有独立的 `plot.registry`（与 `plot.plotDraw.registry` 指向同一 `ShapeRegistry` 实例）。注册、行为与输入模式仅作用于当前 `Plot` 实例，全部注册函数均返回幂等注销函数。

```ts
import Plot, {
  ShapeRegistry,
  getPlotParams,
  patchPlotParams,
  type PlotShapeDefinition,
} from 'ol-plot'
import { Fill, Stroke, Style, Text } from 'ol/style.js'

interface CorridorParams extends Record<string, unknown> {
  color: string
  width: number
  label: string
  tickSpacingPx: number
}

const DEFAULT_CORRIDOR_PARAMS: CorridorParams = {
  color: '#0f766e',
  width: 2.5,
  label: '防线走廊',
  tickSpacingPx: 36,
}

const corridorDef: PlotShapeDefinition = {
  type: 'CustomCorridor',
  name: '定制走廊',
  category: 'line',
  geometry: 'LineString',
  minPoints: 2,
  defaultParams: DEFAULT_CORRIDOR_PARAMS,
  capabilities: {
    draggable: true,
    rotatable: true,
    scalable: true,
    editableVertices: true,
    compound: false, // 禁止 appendPart / drawHole 破坏自定义业务语义
  },
  // 参数版本迁移：恢复旧快照时自动平滑升级 params
  version: 2,
  migrate(params, fromVersion) {
    if (fromVersion < 2 && typeof params.spacing === 'number') {
      return { ...params, tickSpacingPx: params.spacing }
    }
    return params
  },
  // 顶点增删时同步自定义逐点参数（如每段标签/属性数组）
  onVertexSplice(op, index, _point, params) {
    const notes = Array.isArray(params.vertexNotes) ? [...params.vertexNotes] : []
    if (op === 'insert') notes.splice(index, 0, '')
    else if (op === 'remove') notes.splice(index, 1)
    return { ...params, vertexNotes: notes }
  },
  generate(points) {
    return points
  },
  style() {
    // 重要：返回 StyleFunction 并在渲染时动态调用 getPlotParams(feature)
    // 绝不要在闭包里捕获初始化时的 params 快照！
    return (feature) => {
      const p = getPlotParams<CorridorParams>(feature as any, DEFAULT_CORRIDOR_PARAMS)
      return new Style({
        stroke: new Stroke({ color: p.color, width: p.width }),
        text: p.label
          ? new Text({
              text: p.label,
              font: '600 12px sans-serif',
              placement: 'line',
              fill: new Fill({ color: p.color }),
              stroke: new Stroke({ color: '#ffffff', width: 3 }),
            })
          : undefined,
      })
    }
  },
}

const unregister = plot.registry.register(corridorDef)
```

### 自定义输入行为（`registerBehavior`）与绘制模式（`registerMode`）

- **`registerBehavior(name, transform)`**：在每次采样落点前转换或约束坐标（如网格吸附、边界夹紧），在 `activate(type, { behaviors: ['grid'] })` 中启用。
- **`registerMode(name, factory)`**：替换默认点击采点状态机（例如两点快速点击、外部传感器流式推点），返回一个清理函数用于释放自定义监听。

```ts
const removeGrid = plot.registry.registerBehavior('grid-50km', ([x, y]) => [
  Math.round(x / 50000) * 50000,
  Math.round(y / 50000) * 50000,
])

const removeMode = plot.registry.registerMode('twoClickQuick', ({ map, add }) => {
  const onClick = (evt: any) => add([evt.coordinate[0], evt.coordinate[1]])
  map.on('click', onClick)
  return () => map.un('click', onClick)
})

plot.plotDraw.activate('CustomCorridor', { behaviors: ['grid-50km'] })
```

## 2. `params` 单一数据源与 `managedStyle` 避坑

声明了 `style` 工厂的扩展图形会自动标记为**受管样式（`managedStyle: true`）**：

1. **避免 `StyleFunction` 闭包读旧值**：在 `style()` 返回 `StyleFunction` 时，必须通过 `getPlotParams(feature, defaults)` 实时读取当前要素的 `params`。否则用户调用 `store.update()` / `patchPlotParams()` 修改参数后，渲染器仍会读取首次创建时捕获的旧对象。
2. **用 `patchPlotParams` 做增量合并与防抖**：拖动颜色或滑块控件时，调用 `patchPlotParams(plot, feature, { width: 4 }, { mergeMs: 300 })` 会自动增量合并既有 `params`、触发重绘并把 300ms 内的连续修改合并为 1 步撤销历史。
3. **受管样式保护**：`plot.store.setStyle()` 遇到 `managedStyle` 要素时返回 `false`，避免宿主通用样式器意外把自定义 `Style.renderer` 覆写为静态样式。
4. **原地切换同构类型**：可用 `plot.store.changeType(id, nextType, paramPatch?)` 在两个兼容图形间原子切换（例如 `ColdFront` ↔ `WarmFront` 或 `Polyline` ↔ `Curve`），自动保留控制点并记入撤销栈。

## 3. 屏幕空间 `Style({ renderer, hitDetectionRenderer })` 与双样式配对

当符号尺寸需要以 **CSS 像素恒定显示**（不随地图缩放变大或糊掉，例如锋面锯齿、沿线等距箭头、面内斜线/点阵纹理）时，应使用 OpenLayers `Style({ renderer, hitDetectionRenderer })`。

> [!IMPORTANT]
> **OL 6.15–10 双样式配对避坑**：在 OpenLayers 中，**同一个 `Style` 实例只要配置了 `renderer`，它的 `text`、`stroke`、`fill` 和 `image` 属性都会被渲染管线忽略**！因此必须返回 **`[mainRendererStyle, labelStyle]`** 双元素数组：前者负责 Canvas2D 屏幕空间绘制与宽带拾取，后者只负责原生 `Text` 标签。

`ol-plot/meteorology` 已将经过 OL `6.15`–`10.x` 验证的曲线与 DPR 安全屏幕空间渲染基元正式导出，可直接复用：

- **曲线采样**：`generateCentripetalCatmullRomOpen(points, options?)`、`generateCentripetalCatmullRomClosed(points, options?)`（向心 `alpha = 0.5`，无重复节点、带点数上限并支持跨日界线经度解缠）。
- **沿线符号与拾取**：`sampleLineFrameAtDistance`、`slicePolylineByArcLength`、`createLineSymbolRenderer`、`createLineHitDetectionRenderer`（自动根据符号伸出尺寸拓宽拾取带，点击突出符号也能准确命中）。
- **多边形图案填充与扇贝边**：`createAreaPatternRenderer`、`createAreaHitDetectionRenderer`（使用 `ctx.clip('evenodd')` 兼容带孔洞多边形与地图旋转，不依赖 OL 9+ `PatternDescriptor` 或不可序列化的 `Fill({ color: CanvasPattern })`）。

```ts
import { Fill, Stroke, Style, Text } from 'ol/style.js'
import { getPlotParams, type PlotShapeDefinition } from 'ol-plot'
import {
  generateCentripetalCatmullRomOpen,
  createLineSymbolRenderer,
  createLineHitDetectionRenderer,
} from 'ol-plot/meteorology'

export const customBarrierLine: PlotShapeDefinition = {
  type: 'BarrierCorridor',
  name: '屏障隔离线',
  category: 'line',
  geometry: 'LineString',
  minPoints: 2,
  defaultParams: { color: '#0ea5e9', lineWidth: 2.5, spacingPx: 32, sizePx: 9, side: 'left', label: '管控线' },
  capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: true, compound: false },
  generate(points) {
    return generateCentripetalCatmullRomOpen(points)
  },
  style() {
    return (feature) => {
      const p = getPlotParams(feature as any, {
        color: '#0ea5e9',
        lineWidth: 2.5,
        spacingPx: 32,
        sizePx: 9,
        side: 'left' as 'left' | 'right',
        label: '管控线',
      })
      const mainStyle = new Style({
        zIndex: 100,
        renderer: createLineSymbolRenderer(
          'ColdFront',
          {
            color: p.color,
            lineWidth: p.lineWidth,
            symbolSpacingPx: p.spacingPx,
            symbolSizePx: p.sizePx,
            symbolSide: p.side,
          },
          {
            color: p.color,
            lineWidth: p.lineWidth,
            symbolSpacingPx: p.spacingPx,
            symbolSizePx: p.sizePx,
            endMarginPx: 14,
            zIndex: 100,
          },
        ),
        hitDetectionRenderer: createLineHitDetectionRenderer(p.lineWidth, p.sizePx),
      })

      if (!p.label) return mainStyle
      const labelStyle = new Style({
        zIndex: 200,
        text: new Text({
          text: p.label,
          placement: 'line',
          font: '600 12px sans-serif',
          offsetY: -14,
          fill: new Fill({ color: p.color }),
          stroke: new Stroke({ color: '#ffffff', width: 3 }),
        }),
      })
      return [mainStyle, labelStyle]
    }
  },
}
```

## 4. 注册自定义天气/落区图案符号（`registerWeatherSymbol`）

若业务只需向 `WeatherArea`（`patternKind: 'anchored-symbol'`）注入自己的矢量微标，无需重写多边形渲染器，直接通过 `registerWeatherSymbol` 注册同步 Canvas2D 绘制函数（或按需 SVG 定义）即可：

```ts
import { registerWeatherSymbol } from 'ol-plot/meteorology'

const unregisterWave = registerWeatherSymbol('demo-wave', (ctx, sizePx, color, pixelRatio) => {
  const r = sizePx * 0.42
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1.5, 1.8 * pixelRatio)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-r, 0)
  ctx.quadraticCurveTo(-r * 0.5, -r * 0.8, 0, 0)
  ctx.quadraticCurveTo(r * 0.5, r * 0.8, r, 0)
  ctx.stroke()
})

// 绘制带自定义波浪符号填充的天气落区
plot.plotDraw.activate('WeatherArea', {
  params: {
    areaKind: 'fog',
    patternKind: 'anchored-symbol',
    symbolId: 'demo-wave',
    borderStyle: 'scalloped',
    label: '海雾大浪区',
  },
})
```

## 5. 反序列化注册顺序与 `preservePlotMeta` GeoJSON

### 注册顺序契约（`exportScene` / `importScene`）

场景快照保存的是 `{ plotType, points, params, version }` 等纯 JSON 数据，**不包含函数代码**。因此恢复场景时必须遵循以下顺序：

1. 创建 `new Plot(map, options)`；
2. 注册全部所需扩展（`registerDrawingShapes`、`registerMarkerShapes`、`registerMeteorologicalShapes`、业务自定义 `plot.registry.register(...)` 与 `registerWeatherSymbol(...)`）；
3. 最后调用 `plot.importScene(scene)` 或 `plot.plotUtils.addFeatures(snapshot)`。

反序列化时 `ShapeRegistry` 会按 `plotType` 查找定义，若快照版本低于定义的 `version` 会自动执行 `migrate(params, fromVersion)`，再经 `style()` 重建托管样式。

### `preservePlotMeta` 扩展 GeoJSON 往返

默认 `plot.exportGeoJSON()` 输出纯标准 GIS 几何；如需通过 GeoJSON 通道完整往返自定义扩展图形的控制点、类型与参数，开启 `preservePlotMeta: true` 即可：

```ts
const fc = plot.exportGeoJSON(['name', 'group'], { preservePlotMeta: true })

plot.plotUtils.removeAllFeatures()
// 恢复前请确保对应自定义图形已注册
plot.importGeoJSON(fc, { preservePlotMeta: true })
```
