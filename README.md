# OL Plot

[![CI](https://github.com/sakitam-fdd/ol-plot/actions/workflows/ci.yml/badge.svg)](https://github.com/sakitam-fdd/ol-plot/actions/workflows/ci.yml)
[![npm version](https://badgen.net/npm/v/ol-plot)](https://npm.im/ol-plot)
[![npm downloads](https://badgen.net/npm/dm/ol-plot)](https://npm.im/ol-plot)
[![OpenLayers](https://img.shields.io/badge/OpenLayers-6.15--10-1f6b75.svg)](https://sakitam-fdd.github.io/ol-plot/guide/compatibility)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6.svg)](https://sakitam-fdd.github.io/ol-plot/sdk/core-api)
[![license](https://img.shields.io/badge/license-MIT-635bff.svg)](./LICENSE)

面向 OpenLayers `6.15–10.x` 的高性能 TypeScript 地图标绘与气象手绘 SDK。内置 **29 种通用标绘符号**、**7 类扩展几何**、**14 类主观手绘气象线面**与 **7 个按需 ESM 子模块**，开放 `ShapeRegistry` 与屏幕空间渲染基元，支持原生 JS / TS 及 Vue 2 / Vue 3。

**[在线工作台 (Studio)](https://sakitam-fdd.github.io/ol-plot/studio/) · [完整文档](https://sakitam-fdd.github.io/ol-plot/) · [气象手绘示例](https://sakitam-fdd.github.io/ol-plot/examples/meteorology) · [自定义扩展](https://sakitam-fdd.github.io/ol-plot/examples/custom-shapes)**

[![OL Plot 在线态势标绘工作台 (Studio)](docs/public/images/studio-workspace.png)](https://sakitam-fdd.github.io/ol-plot/studio/)

---

## 核心功能亮点

### 1. 交互式标绘与专业编辑

- **全量几何体系**：内置 29 种点、线、面、进攻/钳击箭头、旗标与文本框，并内置 7 类扩展几何（正多边形、圆角矩形、星形、圆环、环扇、贝塞尔曲线、大圆弧）与 `MultiPolygon` / `MultiLineString` 复合图形、多边形挖洞。
- **精准刚体变换与双模式编辑**：支持旗帜 / 矩形 / 椭圆刚体旋转与框选缩放；支持 `'dom'`（逐点 Tab 聚焦）与 `'canvas'`（高顶点零 DOM 膨胀）双模式控制点渲染，并提供粗指针触屏 `>= 44px` 热区。
- **高效工作流与空间运算**：内置顶点/中点/边/正交/延长线智能吸附、多选对齐分布、事务级撤销重做、`ol-plot/topology` **18 个空间拓扑与量算函数**（布尔运算、切割、合并、抽稀、缓冲与空间指标），以及 `ol-plot/export-map` **无画布污染高清 PNG 导出**。

### 2. 专业气象主观手绘（`ol-plot/meteorology`）

- **14 类主观手绘气象线面**：冷锋、暖锋、静止锋、锢囚锋（全系支持高空空心锋 `hollow`、锋生/锋消 `frontActivity` 与一键翻转符号侧）、脊线、槽线、切变线（法向短标/双虚线双模式）、辐合线、飑线、急流轴、流线、雷暴区、降水落区 `PrecipitationArea` 与通用天气落区 `WeatherArea`。
- **制图级细节保障**：向心 Catmull-Rom 曲线自动防急弯锯齿碰撞；`WeatherArea` 支持扇贝云边（`scalloped`）与斜线/交叉/点阵/条纹/锚定符号多图案填充，并内置 `exportMeteorologicalGeoJSON` / `importMeteorologicalGeoJSON` 无损往返。

[![OL Plot 专业气象主观手绘示例](docs/public/images/meteorology-plotting.png)](https://sakitam-fdd.github.io/ol-plot/examples/meteorology)

### 3. 开放式自定义扩展与渲染基元

- **实例级 `ShapeRegistry`**：无需修改 SDK 源码，通过 `plot.registry.register(...)`、`registerBehavior`、`registerMode` 即可扩展行业专属图形，并支持 `version` / `migrate` 版本迁移与 `onVertexSplice` 逐点参数同步。
- **托管参数与屏幕空间渲染基元**：提供 `getPlotParams` / `patchPlotParams` 单一数据源与防抖撤销合并；直接复用 `ol-plot/meteorology` 公开导出的向心 Catmull-Rom、DPR 安全屏幕空间线面渲染器与宽带 `hitDetectionRenderer`，也可通过 `registerWeatherSymbol` 注入自定义矢量符号或加载 `ol-plot/markers` 5 类参数化 SVG 标注点。

[![OL Plot 自定义扩展与屏幕空间渲染示例](docs/public/images/custom-extensibility.png)](https://sakitam-fdd.github.io/ol-plot/examples/custom-shapes)

### 4. 按需模块化子路径与 OpenLayers 6–10 兼容契约

除完整入口 `ol-plot`（配套 `ol-plot/style.css`）外，SDK 提供 **7 个独立 ESM 子路径**，`ol-plot/core` 严格零气象与拓扑字节污染：

| 子路径 | 配套样式 | 核心能力 |
| --- | --- | --- |
| `ol-plot/core` | `ol-plot/core.css` | 核心绘制、`PlotEdit`（DOM/Canvas）、`PlotStore`、`PlotHistory`、`ShapeRegistry`、`getPlotParams` / `patchPlotParams` |
| `ol-plot/editor` | `ol-plot/editor.css` | 框选、旋转、缩放与枢轴变换手柄（`attachEditControl`） |
| `ol-plot/topology` | — | 18 个空间拓扑与量算函数（布尔运算、切割、合并、抽稀、缓冲、空间指标，可选 `polygon-clipping`） |
| `ol-plot/workflow` | — | 对齐、等距分布、微调、剪贴板复制粘贴与多选辅助（`editing(plot)`） |
| `ol-plot/markers` | — | 5 类参数化 SVG 特殊标注点（`Marker`、`Favorite`、`WarningMarker`、`TargetMarker`、`FlagMarker`） |
| `ol-plot/meteorology` | — | 14 类手绘气象线面、气象 GeoJSON 往返、`registerWeatherSymbol` 与 Catmull-Rom / 屏幕空间渲染基元 |
| `ol-plot/export-map` | — | 合成矢量画布与 DOM 文本框的无画布污染高清 PNG 导出（`exportMap`） |

**OpenLayers 6–10 兼容契约**：

- 持续在 CI 矩阵中验证 `ol` **`6.15.0`、`6.15.1`、`7.5.2`、`8.2.0`、`9.2.4`、`10.9.0`、`10.11.0`** 共 7 个版本。
- 严格 externalize `ol`，绝不二次打包 OpenLayers 运行时；绘制、编辑、取消与销毁全路径遵循 Interaction 租约恢复，不破坏宿主地图原有交互状态。

---

## 快速开始

### 安装

```bash
pnpm add ol ol-plot
```

### 基础标绘与编辑（Core）

```ts
import 'ol/ol.css'
import 'ol-plot/style.css'

import Map from 'ol/Map.js'
import View from 'ol/View.js'
import Plot, { PlotTypes } from 'ol-plot'

const map = new Map({
  target: 'map',
  view: new View({ center: [12958000, 4852000], zoom: 5 }),
})

const plot = new Plot(map, {
  layerName: 'plot-layer',
  pointTolerance: 5,
  zIndex: 20,
  historyLimit: 50,
  editRenderer: 'canvas',
})

plot.plotDraw.activate(PlotTypes.ATTACK_ARROW)
plot.plotDraw.on('drawEnd', ({ feature }) => {
  if (feature) plot.plotEdit.activate(feature)
})

// 场景快照与扩展 GeoJSON 无损往返
const scene = plot.exportScene(['name', 'group', 'locked'])
const fc = plot.exportGeoJSON(['name'], { preservePlotMeta: true })

// 页面卸载时释放实例与宿主交互
plot.destroy()
map.setTarget(undefined)
```

### 按需接入气象手绘（Meteorology）

```ts
import 'ol/ol.css'
import 'ol-plot/core.css'

import Plot, { patchPlotParams } from 'ol-plot/core'
import {
  exportMeteorologicalGeoJSON,
  flipMeteorologicalSide,
  registerMeteorologicalShapes,
} from 'ol-plot/meteorology'

const plot = new Plot(map, { historyLimit: 60, editRenderer: 'canvas' })
const unregister = registerMeteorologicalShapes(plot.registry)

plot.plotDraw.activate('WeatherArea', {
  params: { areaKind: 'fog', patternKind: 'dots', borderStyle: 'scalloped', label: '海雾落区' },
})

flipMeteorologicalSide(plot, frontId)
patchPlotParams(plot, frontId, { hollow: true, frontActivity: 'frontogenesis' }, { mergeMs: 250 })
const metFc = exportMeteorologicalGeoJSON(plot)
```

### 自定义屏幕空间扩展（Custom Extension）

```ts
import { Style } from 'ol/style.js'
import { getPlotParams } from 'ol-plot/core'
import {
  createLineHitDetectionRenderer,
  createLineSymbolRenderer,
  generateCentripetalCatmullRomOpen,
  registerWeatherSymbol,
} from 'ol-plot/meteorology'

plot.registry.register({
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

registerWeatherSymbol('demo-wave', (ctx, sizePx, color, pixelRatio) => {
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

---

## 本地开发与目录结构

需要 Node.js 22+ 与 pnpm 10：

```bash
pnpm install
pnpm docs         # 启动 VitePress 文档站与在线示例
pnpm studio       # 启动 Vue 3 + Rsbuild 2 在线态势标绘工作台
pnpm site:build   # 联合构建 VitePress 文档站 + Studio（GitHub Pages 产物）
pnpm test         # 运行全量单测与构建验证
```

工作区结构：

- `packages/ol-plot`：框架无关核心 TypeScript SDK 及 7 个按需子模块（[包文档](./packages/ol-plot/README.md)）
- `packages/ol-plot-vue`：基于 `vue-demi` 的 Vue 2 / Vue 3 标绘面板组件（[包文档](./packages/ol-plot-vue/README.md)）
- `docs`：VitePress 2 文档站与交互式在线示例（Playground / 气象手绘 / 自定义扩展）
- `playground/studio`：基于 Rsbuild 2 + Vue 3 + Tailwind CSS 4 的完整态势标绘工作台（托管路径 `/ol-plot/studio/`）
- `playground/single`：现代化无框架 TypeScript / Vite 示例
- `playground/vue2`、`playground/vue3`：Vue 2 与 Vue 3 框架集成示例

## License

[MIT](./LICENSE)
