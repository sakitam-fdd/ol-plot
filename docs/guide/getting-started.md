<script setup>
import { withBase } from 'vitepress'
</script>

# 快速开始

OL Plot 为 OpenLayers 增加可交互的地图标绘能力。SDK 不创建底图，只接管自己的矢量图层、绘制事件和编辑控制点。

> [!TIP] 在线工作台（Studio）
> 想在接入代码前完整体验全量 29 种内置符号、7 类扩展几何、14 类手绘气象线面、刚体旋转与空间拓扑？直接打开 <a href="/ol-plot/studio/" target="_blank" rel="noopener noreferrer">在线工作台 (Studio) ↗</a>。

## 安装

```bash
pnpm add ol ol-plot
```

## 图形结束方式对照表

不同符号的控制点数量与结束方式不同，接入 UI 引导与移动端按钮时可按以下规则提示用户：

| 结束方式 | 代表图形 | 交互说明 |
| --- | --- | --- |
| **单击即成** | `Point`、`Pennant` | 单击地图 1 次立即完成，无需双击。 |
| **固定 N 点自动完成** | 2 点：`Circle`、`Ellipse`、`RectAngle`、`StraightArrow`、`FineArrow`、`AssaultDirection`、`RectFlag` / `TriangleFlag` / `CurveFlag`、`RegularPolygon`、`RoundedRectangle`、`Star`、`Annulus`、`GreatCircle`<br>3 点：`Arc`、`Sector`、`Lune`、`RectInclined1` / `RectInclined2`、`GatheringPlace`、`AnnularSector`<br>4 点：`DoubleArrow`、`BezierCurve` | 依次落满规定点数后自动收尾；支持最小点数提前完成的图形（如 `GatheringPlace` 2 点、`DoubleArrow` / `BezierCurve` 3 点）也可手动结束。 |
| **自由拖绘** | `FreeHandLine`、`FreePolygon`、`TextArea`，以及 `drawMethod: 'drag'` 下的圆/椭圆/矩形 | `FreeHandLine` / `FreePolygon` 单击起笔、移动描绘轨迹、再次单击收尾；`TextArea` 与 `drawMethod: 'drag'` 按住拖拽松开即成。 |
| **多点双击或按钮结束** | `Polyline`、`Curve`、`Polygon`、`ClosedCurve`、`AttackArrow`、`TailedAttackArrow`、`SquadCombat`、`TailedSquadCombat`、`MultiPolygon`、`MultiLineString` | 达到最小点数后，桌面端双击地图或按 `Enter`，移动端/触屏调用 `plot.plotDraw.finish()` 收尾；绘制过程中随时可用右键、`Backspace` 或 `plot.plotDraw.undo()` 回退一点，`Esc` 或 `plot.plotDraw.cancel()` 取消。 |

> [!TIP]
> 多角色控制点图形按固定几何语义落点效果更佳：例如 `AttackArrow` / `TailedAttackArrow` 的第 1、2 点决定箭尾左右宽度，第 3 点起沿进攻主轴推进；`DoubleArrow` 的前 2 点决定左右箭尾基线，第 3、4 点分别定位左右钳尖。

## 完整上手示例（绘制 → 编辑 → 保存恢复 → 销毁）

下面是一段可直接复制运行的完整接入代码，覆盖**启动绘制**、**触屏回退/结束控制**、**`singleclick` + `shouldIgnoreMapEvent` 编辑切换**、**`getFeatures()` / `addFeatures()` 保存与恢复**，以及**页面卸载清理**：

```ts
import 'ol/ol.css'
import 'ol-plot/style.css'

import Feature from 'ol/Feature.js'
import Map from 'ol/Map.js'
import View from 'ol/View.js'
import TileLayer from 'ol/layer/Tile.js'
import OSM from 'ol/source/OSM.js'
import { fromLonLat } from 'ol/proj.js'
import Plot, { PlotTypes, type PlotSerializedFeature } from 'ol-plot'

const STORAGE_KEY = 'ol-plot:quickstart:scene'

// 1. 创建宿主地图与 OL Plot 实例
const map = new Map({
  target: 'map',
  layers: [new TileLayer({ source: new OSM() })],
  view: new View({ center: fromLonLat([116.4, 39.9]), zoom: 8 }),
})

const plot = new Plot(map, {
  layerName: 'business-plot-layer',
  zIndex: 20,
  pointTolerance: 5,
})

// 2. 启动绘制（支持桌面双击/快捷键，也可绑定移动端按钮）
export function startDraw(type: PlotTypes = PlotTypes.ATTACK_ARROW) {
  plot.plotEdit.deactivate()
  plot.plotDraw.activate(type, { showVertices: true })
}

export const undoPoint = () => plot.plotDraw.undo()
export const finishDraw = () => plot.plotDraw.finish()
export const cancelDraw = () => plot.plotDraw.cancel()

// 绘制结束后自动进入顶点编辑（拖顶点改形、点中点 "+" 插点、右键顶点删点）
plot.plotDraw.on('drawEnd', (event) => {
  if (event.feature instanceof Feature) {
    plot.plotEdit.activate(event.feature)
  }
})

// 3. 单击地图切换编辑：务必先用 shouldIgnoreMapEvent 过滤刚完成的绘制点击
const handleMapClick = (event: import('ol/MapBrowserEvent').default<any>) => {
  if (plot.plotDraw.shouldIgnoreMapEvent(event)) return
  const candidate = map.forEachFeatureAtPixel(event.pixel, (feature) => feature)
  if (candidate instanceof Feature && candidate.get('isPlot')) {
    plot.plotEdit.activate(candidate)
  } else {
    plot.plotEdit.deactivate()
  }
}
map.on('singleclick', handleMapClick)

// 4. 保存与恢复快照（恢复前先清理绘制和编辑状态，避免悬空选中）
export function saveScene(): PlotSerializedFeature[] {
  const snapshot = plot.plotUtils.getFeatures()
  localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
  return snapshot
}

export function restoreScene() {
  const raw = localStorage.getItem(STORAGE_KEY)
  if (!raw) return
  const snapshot = JSON.parse(raw) as PlotSerializedFeature[]
  plot.plotDraw.deactivate()
  plot.plotEdit.deactivate()
  plot.plotUtils.removeAllFeatures()
  plot.plotUtils.addFeatures(snapshot)
}

// 5. 页面或组件卸载时完整销毁，释放监听器并还原宿主交互
export function dispose() {
  map.un('singleclick', handleMapClick)
  plot.destroy()
  map.setTarget(undefined)
}

// 示例：立即激活进攻箭头（P1 左箭尾 → P2 右箭尾 → P3+ 主轴，双击或调用 finishDraw() 结束）
startDraw(PlotTypes.ATTACK_ARROW)
```

## 生命周期

在单页应用（如 Vue / React）卸载页面时务必调用 `destroy()`，它会结束进行中的绘制、退出编辑、移除控制点 DOM 并释放 SDK 自身的事件监听：

```ts
onBeforeUnmount(() => {
  dispose()
})
```

## 接下来

- 直接打开 <a href="/ol-plot/studio/" target="_blank" rel="noopener noreferrer">在线工作台 (Studio) ↗</a> 体验全功能态势标绘、气象手绘、拓扑运算与高清出图。
- 在[交互式 Playground](/examples/playground)体验全部内置符号、扩展图形与顶点编辑。
- 阅读[核心 API](/sdk/core-api)了解绘制事件、编辑控制点与序列化细节。
- 升级旧项目时先查看[兼容与迁移](/guide/compatibility)。

<p>
  <img
    :src="withBase('/images/playground-overview.png')"
    alt="OL Plot 交互式 Playground 界面预览"
    loading="eager"
    decoding="async"
    style="border-radius: 12px; border: 1px solid var(--vp-c-divider);"
  />
</p>
