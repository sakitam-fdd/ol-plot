---
aside: false
pageClass: wide-demo-page
---

<script setup>
import CustomShapesDemo from '../.vitepress/theme/components/CustomShapesDemo.vue'
</script>

# 自定义扩展与渲染示例

本示例展示外部业务如何在约 30 行代码内基于 `ShapeRegistry` 与公开的曲线/屏幕空间渲染基元扩展 `ol-plot`，同时演示自定义 `registerWeatherSymbol`、`ol-plot/markers` 5 类特殊标注点、自定义 `PlotBehavior` 网格吸附、实时 `'canvas'` vs `'dom'` 控制点模式切换，以及 `exportScene` / `preservePlotMeta` GeoJSON 往返。

> [!TIP] 完整版在线工作台（Studio）
> 如需在一体化态势工作台中综合体验内置符号、气象手绘与自定义扩展能力，可直接访问 <a href="/ol-plot/studio/" target="_blank" rel="noopener noreferrer">在线工作台 (Studio) ↗</a>。

<ClientOnly>
  <CustomShapesDemo />
</ClientOnly>

## 1. 注册参数化屏幕空间自定义线（~30 行）

使用 `generateCentripetalCatmullRomOpen` + `createLineSymbolRenderer` + `createLineHitDetectionRenderer` + `getPlotParams` 注册完全可编辑、可撤销且不随缩放失真的专业符号线：

```ts
import { Fill, Stroke, Style, Text } from 'ol/style.js'
import Plot, { getPlotParams, patchPlotParams, type PlotShapeDefinition } from 'ol-plot'
import {
  createLineHitDetectionRenderer,
  createLineSymbolRenderer,
  generateCentripetalCatmullRomOpen,
} from 'ol-plot/meteorology'

const DEFAULT_PARAMS = {
  color: '#0f766e',
  lineWidth: 2.5,
  spacingPx: 34,
  sizePx: 9,
  side: 'left' as 'left' | 'right',
  label: '管控走廊',
}

const barrierDef: PlotShapeDefinition = {
  type: 'BarrierCorridor',
  name: '定制管控走廊',
  category: 'line',
  geometry: 'LineString',
  minPoints: 2,
  defaultParams: DEFAULT_PARAMS,
  capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: true, compound: false },
  generate: (points) => generateCentripetalCatmullRomOpen(points),
  style: () => (feature) => {
    const p = getPlotParams(feature as any, DEFAULT_PARAMS)
    const main = new Style({
      zIndex: 110,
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
          zIndex: 110,
        },
      ),
      hitDetectionRenderer: createLineHitDetectionRenderer(p.lineWidth, p.sizePx),
    })
    if (!p.label) return main
    const label = new Style({
      zIndex: 210,
      text: new Text({
        text: p.label,
        placement: 'line',
        font: '600 12px sans-serif',
        offsetY: -14,
        fill: new Fill({ color: p.color }),
        stroke: new Stroke({ color: '#ffffff', width: 3 }),
      }),
    })
    return [main, label]
  },
}

const unregister = plot.registry.register(barrierDef)
// 防抖更新受管参数
patchPlotParams(plot, featureId, { spacingPx: 44, side: 'right' }, { mergeMs: 250 })
```

## 2. 注册自定义天气符号 + `ol-plot/markers` + 行为插件

```ts
import { registerMarkerShapes } from 'ol-plot/markers'
import { registerMeteorologicalShapes, registerWeatherSymbol } from 'ol-plot/meteorology'

registerMeteorologicalShapes(plot.registry)
registerMarkerShapes(plot.registry)

// 注册同步 Canvas2D 绘制函数到 WeatherArea 符号表
const removeWave = registerWeatherSymbol('demo-wave', (ctx, sizePx, color, pixelRatio) => {
  const r = sizePx * 0.42
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1.4, 1.8 * pixelRatio)
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(-r, 0)
  ctx.quadraticCurveTo(-r * 0.5, -r * 0.78, 0, 0)
  ctx.quadraticCurveTo(r * 0.5, r * 0.78, r, 0)
  ctx.stroke()
})

// 注册 50km 网格吸附输入行为
const removeGrid = plot.registry.registerBehavior('demo-grid', ([x, y]) => [
  Math.round(x / 50000) * 50000,
  Math.round(y / 50000) * 50000,
])
```

## 3. `'canvas'` vs `'dom'` 编辑切换与场景往返

```ts
// 运行时动态切换控制点渲染模式
plot.plotEdit.controlPointRenderer = 'canvas' // 高顶点数零 DOM 膨胀
plot.plotEdit.controlPointRenderer = 'dom'    // 支持逐顶点 Tab 键盘焦点

// 场景快照与 preservePlotMeta GeoJSON 往返（恢复前需已注册上述扩展）
const scene = plot.exportScene(['name', 'group', 'locked'])
plot.plotUtils.removeAllFeatures()
plot.importScene(scene)

const fc = plot.exportGeoJSON(['name'], { preservePlotMeta: true })
plot.plotUtils.removeAllFeatures()
plot.importGeoJSON(fc, { preservePlotMeta: true })
```

完整扩展开发规范请阅读[自定义扩展开发指南](/guide/extensibility)。
