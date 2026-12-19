# ol-plot

[![npm version](https://badgen.net/npm/v/ol-plot)](https://npm.im/ol-plot)
[![OpenLayers](https://img.shields.io/badge/OpenLayers-6.15--10-1f6b75.svg)](https://sakitam-fdd.github.io/ol-plot/guide/compatibility)
[![license](https://img.shields.io/badge/license-MIT-635bff.svg)](https://github.com/sakitam-fdd/ol-plot/blob/master/LICENSE)

面向 OpenLayers `6.15–10.x` 的框架无关 TypeScript 地图标绘与气象手绘 SDK。内置 29 种通用标绘符号、7 类扩展几何、14 类手绘气象线面、DOM/Canvas 双模式控制点编辑、18 个空间拓扑函数以及 `ShapeRegistry` 开放式扩展内核。

**[在线工作台 (Studio)](https://sakitam-fdd.github.io/ol-plot/studio/) · [完整文档](https://sakitam-fdd.github.io/ol-plot/) · [气象手绘示例](https://sakitam-fdd.github.io/ol-plot/examples/meteorology) · [自定义扩展](https://sakitam-fdd.github.io/ol-plot/examples/custom-shapes)**

[![OL Plot Studio 工作台预览](https://sakitam-fdd.github.io/ol-plot/images/studio-workspace.png)](https://sakitam-fdd.github.io/ol-plot/studio/)

## 核心能力一览

| 维度 | 说明 |
| --- | --- |
| **通用标绘与刚体编辑** | 29 种内置点/线/面/箭头/旗标/文本框 + 7 类扩展几何，支持复合多部件与多边形挖洞、旗帜/矩形/椭圆刚体旋转、`'dom' \| 'canvas'` 双模式控制点与 Undo/Redo |
| **专业气象主观手绘** | `ol-plot/meteorology` 提供 14 类手绘气象线面（冷/暖/静止/锢囚锋含空心锋与锋生锋消、槽脊/切变/急流/流线、雷暴区、降水与通用 `WeatherArea` 扇贝云边与多图案填充） |
| **开放式自定义扩展** | 实例级 `ShapeRegistry`、`getPlotParams` / `patchPlotParams`、向心 Catmull-Rom 曲线、DPR 安全屏幕空间线面渲染器与 `registerWeatherSymbol` |
| **空间拓扑与高清出图** | `ol-plot/topology` 18 个布尔运算/切割/合并/抽稀/缓冲/量算函数；`ol-plot/export-map` 无画布污染高清 PNG 导出 |
| **OpenLayers 6–10 兼容** | 遵循 `ol >=6.15.0 <11`，严格 externalize `ol`，通过 7 个 OL 版本 CI 矩阵验证，完整恢复宿主地图 Interaction 状态 |

## 安装

```bash
pnpm add ol ol-plot
```

如需使用 `ol-plot/topology` 的多边形布尔运算与缓冲能力，请同时安装可选 peer 依赖：

```bash
pnpm add polygon-clipping@0.15.7
```

## 7 个按需子路径

| 入口 | 配套样式 | 能力 |
| --- | --- | --- |
| `ol-plot` | `ol-plot/style.css` | 完整入口（含核心标绘 + 框选变换控件） |
| `ol-plot/core` | `ol-plot/core.css` | 轻量核心（零气象、拓扑与变换手柄依赖） |
| `ol-plot/editor` | `ol-plot/editor.css` | `attachEditControl(plot, options)` 框选与旋转缩放 |
| `ol-plot/topology` | — | 18 个空间拓扑与量算函数（布尔/切割/合并/抽稀/缓冲/指标报告） |
| `ol-plot/workflow` | — | `editing(plot)` 对齐、分布、微调与剪贴板工作流 |
| `ol-plot/markers` | — | 5 类参数化 SVG 特殊标注点（`registerMarkerShapes`） |
| `ol-plot/meteorology` | — | 14 类手绘气象线面、气象 GeoJSON 往返、`registerWeatherSymbol` 与屏幕空间渲染基元 |
| `ol-plot/export-map` | — | `exportMap(map, ratio, signal)` 无画布污染高清 PNG 导出 |

## 快速开始

```ts
import 'ol/ol.css'
import 'ol-plot/style.css'

import Plot, { PlotTypes } from 'ol-plot'

const plot = new Plot(map, {
  layerName: 'plot-layer',
  pointTolerance: 5,
  zIndex: 20,
  historyLimit: 50,
  editRenderer: 'canvas', // 可选：'dom'（默认）或 'canvas'
})

plot.plotDraw.activate(PlotTypes.ATTACK_ARROW)
plot.plotDraw.on('drawEnd', ({ feature }) => {
  if (feature) plot.plotEdit.activate(feature)
})
```

## 气象手绘与参数更新

```ts
import 'ol/ol.css'
import 'ol-plot/core.css'

import Plot, { getPlotParams, patchPlotParams } from 'ol-plot/core'
import {
  exportMeteorologicalGeoJSON,
  flipMeteorologicalSide,
  registerMeteorologicalShapes,
} from 'ol-plot/meteorology'

const plot = new Plot(map, { historyLimit: 50, editRenderer: 'canvas' })
const unregister = registerMeteorologicalShapes(plot.registry)

plot.plotDraw.activate('WeatherArea', {
  params: { areaKind: 'rain', patternKind: 'hatch', borderStyle: 'scalloped', label: '强降水区' },
})

// 读取、翻转侧向并防抖合并更新参数
const params = getPlotParams(feature)
flipMeteorologicalSide(plot, feature)
patchPlotParams(plot, feature, { symbolSpacingPx: 42 }, { mergeMs: 300 })

const fc = exportMeteorologicalGeoJSON(plot)
```

## 自定义图形与渲染基元

```ts
import { Style } from 'ol/style.js'
import { getPlotParams } from 'ol-plot/core'
import {
  createLineHitDetectionRenderer,
  createLineSymbolRenderer,
  generateCentripetalCatmullRomOpen,
  registerWeatherSymbol,
} from 'ol-plot/meteorology'

const unregisterShape = plot.registry.register({
  type: 'BarrierCorridor',
  name: '定制管控走廊',
  category: 'line',
  geometry: 'LineString',
  minPoints: 2,
  defaultParams: { color: '#0f766e', lineWidth: 2.5, spacingPx: 34, sizePx: 9, side: 'left' },
  generate: (points) => generateCentripetalCatmullRomOpen(points),
  style: () => (feature) => {
    const p = getPlotParams(feature as any)
    return new Style({
      renderer: createLineSymbolRenderer('ColdFront', {
        color: p.color,
        lineWidth: p.lineWidth,
        symbolSpacingPx: p.spacingPx,
        symbolSizePx: p.sizePx,
        symbolSide: p.side,
      }),
      hitDetectionRenderer: createLineHitDetectionRenderer(p.lineWidth, p.sizePx),
    })
  },
})

const unregisterSymbol = registerWeatherSymbol('custom-wave', (ctx, sizePx, color, pixelRatio) => {
  const r = sizePx * 0.42
  ctx.strokeStyle = color
  ctx.lineWidth = Math.max(1.4, 1.8 * pixelRatio)
  ctx.beginPath()
  ctx.moveTo(-r, 0)
  ctx.quadraticCurveTo(-r * 0.5, -r * 0.78, 0, 0)
  ctx.quadraticCurveTo(r * 0.5, r * 0.78, r, 0)
  ctx.stroke()
})
```

## 序列化与生命周期

```ts
const scene = plot.exportScene(['name', 'group', 'locked'])
plot.plotUtils.removeAllFeatures()
plot.importScene(scene)

const geojson = plot.exportGeoJSON(['name'], { preservePlotMeta: true })
plot.importGeoJSON(geojson, { preservePlotMeta: true })

// 卸载前清理扩展与地图监听
unregister()
unregisterShape()
unregisterSymbol()
plot.destroy()
```

完整指南、API 参考、扩展教程与在线工作台：<https://sakitam-fdd.github.io/ol-plot/> · <https://sakitam-fdd.github.io/ol-plot/studio/>

## License

MIT
