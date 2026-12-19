# 按需模块化引入

`ol-plot` 提供**完整主入口**与 **7 个独立按需 ESM 子路径**，业务可按页面复杂度自由组合，避免把未使用的气象符号渲染器、拓扑运算或框选变换控件打进首屏包。

## 选择入口策略

| 场景 | 推荐引入 | 配套 CSS |
| --- | --- | --- |
| 快速集成、单页需要全套标绘与框选变换 | `import Plot from 'ol-plot'` | `import 'ol-plot/style.css'` |
| 仅需要轻量标绘与单图形控制点编辑，其他能力懒加载 | `import Plot from 'ol-plot/core'` | `import 'ol-plot/core.css'` |

> [!WARNING]
> 同一个应用请二选一，不要在同一构建中混用 `ol-plot` 与 `ol-plot/core` 作为两个不同的 `Plot` 构造函数入口；并务必在打包器中配置 `ol` 去重（如 Vite 的 `resolve: { dedupe: ['ol'] }`），确保全应用共享单一 OpenLayers 运行时。

## 7 个按需子路径一览

| 子路径 | 导出核心能力 | 样式与外部依赖 |
| --- | --- | --- |
| `ol-plot/core` | `Plot`（`plotDraw` / `plotEdit` / `plotUtils` / `store` / `history` / `registry`）、`ShapeRegistry`、`getPlotType` / `getPlotParams` / `patchPlotParams`、`registerDrawingShapes`、基础 GIS 工具 | `ol-plot/core.css`；零气象与拓扑字节 |
| `ol-plot/editor` | `attachEditControl(plot, options)` 框选、旋转、等比/单轴缩放与枢轴变换手柄 | `ol-plot/editor.css` |
| `ol-plot/topology` | 18 个空间拓扑与量算函数（布尔运算、切割、合并、抽稀、缓冲、空间指标报告） | 可选 peer `polygon-clipping@0.15.7` |
| `ol-plot/workflow` | `editing(plot)` 对齐、等距分布、像素微调、多选点击与剪贴板复制粘贴 | 无额外依赖 |
| `ol-plot/markers` | 5 类参数化 SVG 特殊标注点（`registerMarkerShapes`、`createMarkerStyle`） | 无额外依赖 |
| `ol-plot/meteorology` | 14 类手绘气象线面（含 `WeatherArea` / `PrecipitationArea`）、气象 GeoJSON 往返、`registerWeatherSymbol` 及曲线/屏幕空间渲染基元 | 无额外依赖，纯 MIT Canvas2D |
| `ol-plot/export-map` | `exportMap(map, ratio?, signal?)` 合成矢量画布与 DOM 文本框的无污染 PNG 下载 | 浏览器 Canvas 环境与允许跨域的底图 |

## 推荐组合示例：轻量首屏 + 懒加载能力

```ts
import 'ol/ol.css'
import 'ol-plot/core.css'

import Map from 'ol/Map.js'
import View from 'ol/View.js'
import Plot from 'ol-plot/core'

const map = new Map({
  target: 'map',
  view: new View({ center: [12958000, 4852000], zoom: 5 }),
})

const plot = new Plot(map, {
  historyLimit: 50,
  editRenderer: 'canvas',
})

// 1. 按需开启框选旋转缩放控件
async function mountBoxEditor() {
  const [{ attachEditControl }] = await Promise.all([
    import('ol-plot/editor'),
    import('ol-plot/editor.css'),
  ])
  return attachEditControl(plot, { selectionMode: 'intersects' })
}

// 2. 按需加载气象手绘扩展
async function enableMeteorology() {
  const { registerMeteorologicalShapes } = await import('ol-plot/meteorology')
  return registerMeteorologicalShapes(plot.registry)
}

// 3. 按需加载特殊 SVG 标注点
async function enableMarkers() {
  const { registerMarkerShapes } = await import('ol-plot/markers')
  return registerMarkerShapes(plot.registry)
}

// 4. 按需执行拓扑合并或高清出图
async function runUnion(features: import('ol/Feature.js').default[]) {
  const { combine } = await import('ol-plot/topology')
  return combine(plot, features, 'union')
}

async function downloadPng() {
  const { exportMap } = await import('ol-plot/export-map')
  await exportMap(map, 2)
}
```

## 样式文件拆分说明

- `ol-plot/style.css`：全量样式，等价于 `core.css` + `editor.css`。
- `ol-plot/core.css`：包含控制点、中点、顶点右键菜单、可编辑 `PlotTextBox` 及粗指针设备（`@media (pointer: coarse)`）下的 `>= 44px` 触控热区规则。
- `ol-plot/editor.css`：仅包含框选遮罩与旋转/缩放/中心变换手柄样式，适合与 `ol-plot/editor` 同步动态导入。

## 下一步

- 打开 <a href="/ol-plot/studio/" target="_blank" rel="noopener noreferrer">在线工作台 (Studio) ↗</a> 直观体验全部 7 个按需子模块的协同效果。
- 阅读[自定义扩展开发](/guide/extensibility)学习如何用 `ShapeRegistry` 与公开的屏幕空间渲染基元构建业务专属符号。
- 查阅[核心 API](/sdk/core-api)获取全部 7 个子模块的完整类型签名。
