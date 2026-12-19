---
aside: false
pageClass: wide-demo-page
---

<script setup>
import MeteorologyDemo from '../.vitepress/theme/components/MeteorologyDemo.vue'
</script>

# 气象专业手绘示例

本示例直接加载 `ol-plot/meteorology` 与 `ol-plot/export-map`，完整演示 **14 类手绘气象线面符号**（4 类锋面、7 类槽脊/切变/急流/流线、雷暴区、降水落区 `PrecipitationArea` 与通用天气落区 `WeatherArea`）、一键翻转符号侧/反向气流、高空空心锋与锋生锋消状态、扇贝云边与多图案填充、气象 GeoJSON 往返以及无画布污染的高清 PNG 导出。

> [!TIP] 完整版在线工作台（Studio）
> 需要结合通用标绘符号、图层管理、多部件挖洞与拓扑运算进行综合态势推演？直接打开 <a href="/ol-plot/studio/" target="_blank" rel="noopener noreferrer">在线工作台 (Studio) ↗</a>。

<ClientOnly>
  <MeteorologyDemo />
</ClientOnly>

## 体验建议

1. **锋面微调与一键翻转**：点击地图上已有的冷锋或暖锋，在“图形参数”页尝试**翻转符号侧**、勾选**空心锋（`hollow`）**或切换**锋生 / 锋消（`frontActivity`）**，并拖动节点观察急弯处锯齿自动贴合与碰撞剔除。
2. **手绘通用天气落区（`WeatherArea` / `PrecipitationArea`）**：选中示例中的降雨区或海雾落区，实时切换**落区类型**、**图案填充（斜线/交叉/点阵/条纹/锚定符号）**与**扇贝云边（`scalloped`）**。
3. **切变线双模式**：选择“切变线”手绘一条折线，在参数页一键切换“法向短标”与“平行双虚线”。
4. **气象 GeoJSON 往返与高清出图**：点击**GeoJSON 往返**将所有气象要素导出为标准 `EPSG:4326` GeoJSON、清空图层后再无损还原控制点与全部参数；点击**导出 PNG**体验纯 Canvas2D 零污染出图。

## 核心接入代码

```ts
import 'ol/ol.css'
import 'ol-plot/core.css'

import Map from 'ol/Map.js'
import View from 'ol/View.js'
import Plot, { patchPlotParams } from 'ol-plot/core'
import {
  exportMeteorologicalGeoJSON,
  flipMeteorologicalSide,
  importMeteorologicalGeoJSON,
  registerMeteorologicalShapes,
} from 'ol-plot/meteorology'

const plot = new Plot(map, { historyLimit: 60, editRenderer: 'canvas' })
const unregister = registerMeteorologicalShapes(plot.registry)

// 绘制带扇贝云边与图案填充的天气落区
plot.plotDraw.activate('WeatherArea', {
  params: {
    areaKind: 'fog',
    patternKind: 'dots',
    borderStyle: 'scalloped',
    label: '海雾落区',
  },
})

// 一键翻转锋面侧向，或用 patchPlotParams 防抖更新参数
flipMeteorologicalSide(plot, frontId)
patchPlotParams(plot, frontId, { hollow: true, frontActivity: 'frontogenesis' }, { mergeMs: 250 })

// 气象 GeoJSON 往返（导出控制点与完整参数）
const fc = exportMeteorologicalGeoJSON(plot)
plot.plotUtils.removeAllFeatures()
importMeteorologicalGeoJSON(plot, fc)
```

更多气象类型表与渲染基元说明请参阅[核心 API — 气象专业人工标绘](/sdk/core-api#气象专业人工标绘-ol-plot-meteorology)与[自定义扩展开发](/guide/extensibility)。
