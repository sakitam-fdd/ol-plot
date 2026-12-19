# 核心 API

## `new Plot(map, options?)`

```ts
interface PlotOptions {
  layerName?: string
  zIndex?: number
  isClear?: boolean
  zoomToExtent?: boolean
  pointTolerance?: number
  stopClick?: boolean
  historyLimit?: number
  editRenderer?: 'dom' | 'canvas'
  controlPointStyle?: PlotControlPointStyle
  wrapX?: boolean
}
```

实例管理以下模块。

| 模块 | 职责 | 常用方法 |
| --- | --- | --- |
| `plotDraw` | 创建标绘几何 | `activate`、`deactivate`、`isDrawing`、`canFinish`、`canUndo`、`canRedo` |
| `plotEdit` | 移动要素与控制点 | `activate`、`deactivate`、`rotate`、`scale`、`insertVertex`、`removeVertex` |
| `plotUtils` | 样式、序列化与恢复 | `getFeatures`、`addFeatures`、`removeAllFeatures` |
| `store` | 矢量要素查询与操作 | `get`、`update`、`changeType`、`remove`、`copy` |
| `history` | 可选操作历史 | `transaction`、`undo`、`redo` |
| `registry` | 图形、行为与输入模式注册表（与 `plotDraw.registry` 相同） | `register`、`registerBehavior`、`registerMode`、`get`、`list` |

- `wrapX` 默认为 `false` 以保持向后兼容；设为 `true` 时，正式矢量层与绘制草稿层同步开启跨日界线环绕显示。

## 绘制

```ts
plot.plotDraw.activate(PlotTypes.DOUBLE_ARROW, {
  businessId: 'mission-42'
})

plot.plotDraw.on('drawStart', ({ feature, plotType }) => {})
plot.plotDraw.on('drawEnd', ({ feature, plotType }) => {})
```

固定控制点数量的符号会自动结束；曲线、多段线等符号通过双击结束。

## 编辑

```ts
map.on('singleclick', (event) => {
  if (plot.shouldIgnoreMapEvent(event)) return
  const feature = map.forEachFeatureAtPixel(event.pixel, (item) => item)
  if (feature?.get('isPlot')) plot.plotEdit.activate(feature)
  else plot.plotEdit.deactivate(event)
})
```

编辑器只暂停当前生效的 `DragPan`，退出后恢复它原来的 active 状态，不改变 Interaction 集合顺序。

### 控制点双渲染模式（`'dom' | 'canvas'`）

`plotEdit` 默认使用 `'dom'` 渲染模式以保持零回归；高顶点数标绘或移动端场景可切换为 `'canvas'` 模式（无 DOM 膨胀，与矢量图层同帧同步，且不进入 `map.getLayers()`、`forEachFeatureAtPixel` 或 `exportMap`）：

```ts
const plot = new Plot(map, {
  editRenderer: 'canvas',
  controlPointStyle: {
    radius: 5,
    hoverFill: '#1b9de8',
    lockedFill: '#94a3b8',
  },
})

// 也支持运行时动态切换与更新样式
plot.plotEdit.controlPointRenderer = 'dom'
plot.plotEdit.controlPointStyle = { radius: 6 }
```

- `PlotControlPointStyle` 支持覆盖 `radius`、`fill`、`stroke`、`strokeWidth`、`hoverFill`、`lockedFill`、`midpointRadius`、`midpointFill`、`midpointStroke`、`labelColor`、`labelBackground`、`labelFont`。
- `'canvas'` 模式专注鼠标与触控交互，保留 `.ol-plot-vertex-menu` 按钮焦点；若业务需要逐顶点/中点 Tab 聚焦，继续使用 `'dom'` 模式。
- 已知边界：在 `'canvas'` 模式下，位于 `PlotEdit` 激活之后才注册的宿主 `map.on('pointerdown')` 监听器不会收到命中控制点、中点或要素主体的按下事件；在 OpenLayers 10 以 `<canvas>` 直接作为地图 `target` 时，宿主直接截取该目标画布会包含非托管编辑控制点（`exportMap` 不受影响）。

## 序列化

```ts
const snapshot = plot.plotUtils.getFeatures()
localStorage.setItem('plot-scene', JSON.stringify(snapshot))

plot.plotUtils.removeAllFeatures()
plot.plotUtils.addFeatures(JSON.parse(localStorage.getItem('plot-scene') || '[]'))
```

序列化结果包含几何、原始控制点和可恢复样式。业务属性可以在调用 `activate(type, params)` 时一并写入 Feature。

## 命名导出

```ts
import Plot, {
  Geometry,
  PlotDraw,
  PlotEdit,
  PlotTypes,
  PlotUtils,
  ShapeRegistry,
  StyleFactory,
  getPlotType,
  getPlotParams,
  patchPlotParams,
  type PlotControlPointRenderer,
  type PlotControlPointStyle,
  type PlotEditOptions,
  type PlotOptions,
} from 'ol-plot'
```

### 扩展参数读写助手

| 命名导出 | 签名 | 说明 |
| --- | --- | --- |
| `ShapeRegistry` | `class ShapeRegistry` | 图形、输入行为与绘制模式注册表类；每个实例可直接通过 `plot.registry` 访问 |
| `getPlotType` | `getPlotType(feature: Feature): string \| undefined` | 读取要素当前的标绘类型标识 |
| `getPlotParams` | `getPlotParams<T>(feature: Feature, defaults?: Partial<T>): T` | 读取要素最新 `params` 并与默认值浅合并；在 `StyleFunction` 中调用可彻底避免闭包捕获旧参数 |
| `patchPlotParams` | `patchPlotParams<T>(plot, idOrFeature, patch: Partial<T>, options?: { mergeMs?: number }): boolean` | 增量合并受管图形 `params`、同步几何与重绘并纳入撤销历史；传入 `mergeMs` 可在滑块/取色器连续拖动时合并撤销步 |

## 绘制会话

第一次落点后可从 `plot.plotDraw.feature` 取得草稿。草稿不会出现在正式数据源或快照中。完成时先释放旧会话，再交付结果，允许在 `drawEnd` 中启动下一工具。文本返回 Overlay，普通图形返回原生 Feature。开启 `isClear` 时矢量结果只交给回调。

```ts
const draw = plot.plotDraw
draw.activate(PlotTypes.POLYGON, {
  showVertices: true,
  continuous: true,
  snap: { vertex: true, edge: true, midpoint: true, closure: true, pixelTolerance: 8,
    axis: true, extension: true, intersection: true },
  validate: points => points.length <= 50,
})
```

- 地图容器添加 `tabindex="0"`，聚焦后按 Enter 完成、Backspace 撤点、Esc 取消。输入框中保留原生键盘行为。
- `finish()` 只提交确认点，失败返回 `false`。可通过 `plotDraw.canFinish()`、`plotDraw.canUndo()`、`plotDraw.canRedo()` 查询当前草稿会话按钮可用态（适合驱动触屏“回退一点 / 完成绘制”按钮的 `:disabled` 状态）。草稿的 `undo()`、`redo()` 与已完成操作历史分开。`cancel()` 触发 `drawCancel`，`deactivate()` 静默退出。
- `style` 在 `drawStart` 前应用。可在 `snap.sources` 指定业务 VectorSource 数组，默认使用正式绘制层。吸附优先于 `angleStep`（度）。
- `axis` 按屏幕水平或垂直对齐上一个点，`extension` 沿最后一段前向延长，`intersection` 计算局部线段交点。三项默认关闭。依次检查闭合、顶点与中点、交点、边、轴线与延长线。交点最多使用容差范围内包围盒相交的前 64 条候选线段，密集场景可能跳过部分交点。
- `drawMethod: 'drag'` 支持任意固定 2 点图形（含内置矩形/圆/椭圆/箭头/旗标、扩展 `RegularPolygon`/`Star` 及自定义 `maxPoints === 2` 图形）、`TextArea` 以及 `FreeHandLine` / `FreePolygon`；`TextArea` 默认采用 `'auto'`（同时支持单击两点与拖拽拉框）。自由手绘提交时默认执行像素容差道格拉斯-普克抽稀（可通过 `simplifyTolerancePx` 调整），防止产生数百个冗余控制点。多指或指针取消会丢弃正在拖绘的草稿。
- `stopClick` 默认开启（`true`，可在 `new Plot(map, { stopClick: false })` 或单次 `activate(type, { stopClick: false })` 中关闭）：绘制落点会在 `pointerup` 阶段抑制 OpenLayers 合成 `click` / `singleclick` / `dblclick`，避免穿透触发底图或外部业务图层的点击事件。如显式关闭 `stopClick` 或需要同时过滤 `plotEdit.deactivate(event)` 退出编辑的那次点击，可在宿主 `singleclick` 回调中使用 `plot.shouldIgnoreMapEvent(event)`（合并 `plotDraw` 与 `plotEdit`，旧 `plot.plotDraw.shouldIgnoreMapEvent(event)` 继续保留；需传入未复制的地图事件以校验原始事件对象）。
- `showVertices: true` 在绘制期渲染独立样式的草图顶点，鼠标设备在首点落定前即会惰性显示跟随圆点（触控设备不显示悬空点）；`showAnchor: true` 可开启全视口十字辅助准星线。

## 注册与精确绘制

```ts
import { registerDrawingShapes } from 'ol-plot'

const unregister = registerDrawingShapes(plot.plotDraw.registry)
plot.plotDraw.drawCoordinates('RegularPolygon', [[0, 0], [50, 0]], {
  params: { sides: 6 },
})
```

扩展包提供 `RegularPolygon`、`RoundedRectangle`、`Star`、`Annulus`、`AnnularSector`、`BezierCurve` 和 `GreatCircle`。圆环与星形可通过 `params.innerRatio` 配置内外径比，圆角矩形支持 `params.cornerRatio`，大圆弧线按当前地图投影采样并连续跨越日界线。`drawCoordinates` 接受精确的地图坐标，跳过像素容差和吸附。存在未完成会话时返回 false。读取快照前请先注册对应图形。

```ts
const registry = plot.plotDraw.registry
const removeShape = registry.register({
  type: 'Triangle',
  name: '三角形',
  category: 'polygon',
  geometry: 'Polygon',
  minPoints: 2,
  maxPoints: 2,
  defaultParams: { scale: 1 },
  capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: false, compound: true },
  generate: ([a, b]) => (b ? [a, b, [a[0], b[1]]] : []),
  validate: (points) => points.length >= 2,
})
const removeGrid = registry.registerBehavior('grid', ([x, y]) => [
  Math.round(x / 10) * 10, Math.round(y / 10) * 10,
])
const removeMode = registry.registerMode('twoClicks', ({ map, add }) => {
  const click = (event: { coordinate: number[]; originalEvent?: object }) =>
    add([event.coordinate[0], event.coordinate[1]], event.originalEvent)
  map.on('click', click)
  return () => map.un('click', click)
})
plot.plotDraw.activate('Triangle', { mode: 'twoClicks', behaviors: ['grid'] })
```

`registry.register` 同时支持 `Point`（`minPoints >= 1`）、`LineString` 与 `Polygon`，可通过 `registry.get(type)` 与 `registry.list()` 读取元信息，并在 `capabilities` 中限制拖动、旋转、缩放、控制点增删或复合部件操作。注册只影响当前实例。自定义模式返回释放函数，负责解除自己的监听。工具停用并且不再需要恢复这些图形后，可调用各注册函数返回的注销方法。详见[自定义扩展开发指南](/guide/extensibility)。

- **版本迁移与顶点同步钩子**：`PlotShapeDefinition` 支持可选字段：
  - `version?: number` 与 `migrate?: (params, fromVersion) => Record<string, unknown>`：在反序列化恢复旧版本快照时按版本号自动迁移 `params`。
  - `onVertexSplice?: (op: 'insert' | 'remove', index, point, params) => Record<string, unknown> | void`：当用户在 `PlotEdit` 中插入或删除控制点时同步更新与顶点索引绑定的扩展参数。
- **`capabilities.compound` 单部件保护与自定义复合保留**：声明 `compound: false` 后，`plot.plotDraw.appendPart(feature)` 与 `plot.plotDraw.drawHole(feature)` 会直接返回 `false`；显式声明 `compound: true` 的自定义图形在挖洞或多部件追加后会保留自身 `plotType`、`params` 与 `managedStyle`，且编辑中点按环边界隔离。
- **`params` 单一数据源与托管样式保护**：通过 `registry.register({ style })` 声明样式工厂（含 `StyleFunction` 或自定义 `Style.renderer`）的扩展图形默认进入托管样式态（`managedStyle`，向后兼容 `markerManagedStyle`）：
  - `params` 作为要素、几何、撤销快照、复制与序列化的单一数据源。`plot.store.update(id, { params })` 会同步更新要素与几何参数、按需重算几何并纳入 `history.undo()` / `redo()`；`getFeatures()` / `exportScene()` 自动跳过不可序列化的 `getStyleCode()`，恢复时经 `registry.resolveStyle()` 重建托管样式。
  - `plot.store.setStyle(feature, style)` 遇到托管样式要素时返回 `false` 拒绝静默覆写；绘制初始化时显式传入 `plotParams.style` 仍作为非托管静态样式放行。
  - `plot.store.copy(id, offset)` 会深拷贝 JSON 可序列化的 `params` 并重建独立托管样式，修改副本不会影响原要素。
  - `PlotUtils` 旧样式辅助方法（`getStyleCode`、`setBorderColor`、`setBorderWidth`、`setBackgroundColor`、`setOpacity`）遇到 `StyleFunction` 或带自定义 `renderer` 的 `Style` 时静默返回 `undefined` 或无操作，不抛错也不刷控制台警告。

除 `importGeoJSON` 外，也可交互式绘制多部件图形或为已有面要素挖孔：

```ts
plot.plotDraw.activate('MultiPolygon')
plot.plotDraw.activate('MultiLineString')
plot.plotDraw.drawHole(polygonFeature, { showVertices: true })
plot.plotDraw.appendPart(feature, { showVertices: true })
```

`drawHole` 会校验孔洞闭合、无自相交且严格落在某一外环内部且不与现有孔洞相交或重叠；失败时草稿保留可继续调整或取消。提交后支持通过 `history.undo()` 恢复原图形。

## 编辑、数据与历史

```ts
const plot = new Plot(map, { historyLimit: 50 })
const { store, history, plotEdit } = plot
const feature = store.getAll()[0]
if (feature) {
  plotEdit.activate(feature)
  plotEdit.insertVertex(1, [20, 30])
  plotEdit.removeVertex(1)
  plotEdit.rotate(30)
  plotEdit.scale(1.2)
  const id = feature.getId()!
  history.transaction(() => {
    store.copy(id, [50, 0])
    store.update(id, { group: 'roads', locked: true })
  })
  history.undo()
}
```

顶点增删适用于普通折线、多边形、曲线和闭合曲线（以及声明 `editableVertices: true` 的自定义图形）。`getBounds()` 返回几何范围。旋转使用角度，正值逆时针，旋转与缩放默认围绕范围中心。`RectFlag` / `TriangleFlag` / `CurveFlag`、`RectAngle`、`Ellipse`、`RoundedRectangle` 均通过局部正交基支持任意角度刚体旋转；圆、星形、圆环、扇形、圆弧与弓形等标量半径图形仅允许等比缩放。

`store.getByExtent(extent)` 和 `store.select(features)` 分别查询范围和设置选择集合，`getSelected()` 读取集合。它与单图形控制点编辑独立。锁定后可用 `store.update(id, { locked: false })` 解锁。`store.remove(id)` 单删。

- **`store.update(id, patch, mergeMs?)`**：更新要素属性、`params` 或 `annotation`；传入正数 `mergeMs`（如 `300`）时，同一要素在时间窗口内的连续属性修改会合并为单条撤销记录，避免拖动滑块刷爆 `PlotHistory`。
- **`store.changeType(id, nextType, paramPatch?)`**：在同构图形类型间原地原子切换（如 `Polyline` ↔ `Curve`、`ColdFront` ↔ `WarmFront`），复用既有控制点、按需合并 `paramPatch` 并支持单步 `undo()` / `redo()`。
- **强类型事件监听**：`store.on('change', listener)` 与 `store.on('selectionChange', listener)` 提供完整 TypeScript 重载，直接推导 `action`、`ids`、`feature` 与 `features`。

历史默认关闭，设置正整数 `historyLimit` 后启用。同步事务合并操作，`undo()`、`redo()` 保留 Feature 引用。历史覆盖 SDK 的矢量增删、编辑、store 更新和文本框创建、关闭、失焦提交、移动及调整大小。文本恢复会重建 Overlay，请按 ID 重新获取。样式替换在 feature.setStyle 前后分别调用 plot.store.begin(feature) 和 plot.store.commit(feature)。直接修改样式对象内部值、任意外部 DOM 操作和异步事务未跟踪。

## 快照与数据交换

```ts
const scene = plot.exportScene(['name', 'group', 'locked'])
const geojson = plot.exportGeoJSON(['name'])
const metaGeoJSON = plot.exportGeoJSON(['name'], { preservePlotMeta: true })
plot.plotUtils.removeAllFeatures()
plot.importScene(JSON.parse(JSON.stringify(scene)))
plot.importGeoJSON(metaGeoJSON, { preservePlotMeta: true })
```

`importScene` 追加版本 1 快照，接受原 `getFeatures()` 数组。旧数组按当前地图投影解释。新快照记录投影、ID、控制点、图形参数和静态样式，默认业务字段为 `group` 与 `locked`。跨投影时转换控制点再生成几何。重复 ID 会拒绝导入。请用独立 `layerName` 管理不同矢量集合。静态样式支持 `Style` 和 `Style` 数组，动态样式函数需要应用重新绑定。`PlotUtils.getFeatures()` 同时将非保留顶层自定义属性写入 `properties.attributes`，并在 `addFeatures()` 时完整恢复。

`importGeoJSON` 接受 `EPSG:4326` FeatureCollection，支持 `Point`、`LineString`、`Polygon`（含孔）、`MultiLineString` 和 `MultiPolygon`。默认模式仅交换最终几何与业务字段，普通文本框转为带 `label` 的点；传入 `{ preservePlotMeta: true }` 后，`exportGeoJSON` / `importGeoJSON` 会保留并还原注册图形的 `plotType`、`points`、`params` 与 `attributes`（恢复前请先在目标实例注册对应扩展图形）。

## 矢量注记和空间工具

```ts
plot.plotDraw.activate(PlotTypes.POINT, { annotation: { kind: 'number', text: 3 } })
```

Point 支持 label、number，Polyline 支持 callout、dimension。尺寸数字按平面地图单位计算，text 仅作单位后缀。四种注记均进入矢量图层画布，原有可编辑 TextArea 仍使用 DOM。

| 命名导出 | 输入与结果 |
| --- | --- |
| `measurePath(points, spherical)` | 默认平面总长，开启球面模式后输入经纬度、返回米 |
| `pointBuffer(center, radius, spherical)` | 闭合点缓冲环，球面模式半径为米 |
| `samplePath(points, interval)` | 按平面累计长度等距采样，含首尾点 |
| `segmentIntersection(a, b, c, d)` | 两条有限线段的唯一非平行交点，否则 undefined |
| `thematicFill(key, colors, fallback)` | 按属性值分类填充的样式函数 |

### 行为插件与拓扑检查

```ts
import { selfIntersections } from 'ol-plot'

const uninstall = plot.plotDraw.registry.registerBehavior('grid', ([x, y]) => [
  Math.round(x / 100) * 100, Math.round(y / 100) * 100,
])
plot.plotDraw.activate('Polyline', { behaviors: ['grid'] })
// 使用完毕后先退出绘制，再调用 uninstall() 释放注册。

const pairs = selfIntersections([[0, 0], [2, 2], [0, 2], [2, 0]])
// [{ first: 0, second: 2, point: [1, 1] }]
```

线段序号从 0 开始。环必须显式闭合。函数跳过相邻段及闭环首尾相邻段，返回具有唯一交点的非相邻线段对，包括端点接触。时间复杂度 O(n²)，适合按需检查短路径。示例插件见 `playground/single/grid-plugin/src/index.ts`，直接使用宿主提供的 Plot 实例，打包时没有额外的地图运行时依赖。

## 可选高级编辑控件

仅需要原有点编辑能力时，继续使用 `plot.plotEdit`。高级控件由宿主显式挂载，使用当前 Plot 的地图、选择集合与历史。业务按钮由宿主提供。

```ts
import Plot, { type PlotEditControl } from 'ol-plot'
import 'ol-plot/style.css'

const plot = new Plot(map, { historyLimit: 100 })
const control: PlotEditControl = plot.attachEditControl({
  onStatus: text => console.log(text),
  onSelection: available => console.log('可批量编辑', available),
  onReset: () => console.log('请同步宿主单选状态'),
})

control.start() // 在地图拖框，Esc 退出
// 以下调用分别绑定到工具栏按钮，按需使用
const rotate = () => control.rotate(15)
const scale = () => control.scale(1.25)
const remove = () => control.removeSelected()
const clear = () => control.clear()
const detach = () => control.destroy()
```

- 同一实例多次挂载返回同一控件，沿用首次回调。销毁后可重新挂载。Plot 销毁会自动释放控件。卸载清除选择，保留正式要素。
- `start()` 取消当前绘制和单个图形编辑。普通地图点击清除框选。程序化选择可调用 `plot.store.select(features)`。启动新的绘制前调用 `control.clear()` 退出框选。
- 旋转单位为度，缩放为正数倍率。按当前选择的包围框中心或用户设定的中心变换。跳过锁定项，旋转限制沿用 PlotEdit。框选按地图坐标外包范围查询，不保证旋转视图下与屏幕矩形严格相交。
- 控件使用宿主加载的 SDK CSS，无需复制示例中的 DOM 与样式。仅 DOM 和监听器按需创建，相关代码仍包含在 SDK 主入口。

### 从已有示例迁移

1. 删除业务侧重复创建的框选遮罩、变换手柄和地图事件监听。将原有框选、删除、退出按钮绑定至上面的控件方法。应用卸载时调用 `plot.destroy()`。
2. 需要连续改色时使用 `plot.store.setStyle(feature, style, 300)`。同一要素 300 毫秒内的相邻样式替换合并为一次撤销。默认窗口为 0。传入新的 Style 或数组，避免原地修改旧引用。锁定项、托管样式要素、非当前源要素及已有待提交编辑的要素返回 false。
3. 历史按操作组限制容量，不按字节限制。样式替换只保留前后样式引用。同步事务、其他操作、撤销和重做会隔开合并记录。大场景切换后如无需回退可调用 `plot.history.clear()`。
4. 吸附候选按几何修订号缓存，坐标变化后下一次查询重建该几何索引。使用公开几何更新方法，避免绕过 change 通知。重合时顶点优先于中点。
5. 示例插件按 `plot.plotDraw.registry.apiVersion` 检查注册接口，当前为 1。恢复含自定义类型的场景前须注册相同图形。历史场景和原有绘制入口保持可用。

## 高级编辑配置和事件

```ts
const control = plot.attachEditControl({
  selectionMode: 'intersects',
  color: '#c2410c',
  size: 44,
  labels: { rotate: '旋转选中图形', scale: '调整大小', pivot: '中心' },
  renderHandle(button, role) {
    if (role === 'pivot') button.textContent = '◎'
  },
  allow: { rotate: true, scale: true, pivot: true, remove: false },
  rotationRange: [-45, 45],
  sizeRange: [32, 600],
  scaleAxis: 'x',
  onEvent(event) {
    if (event.type === 'selectionChange') {
      console.log(event.features.map(f => f.getId()))
    } else {
      console.log(event.type, event.operation, event.value)
    }
  },
})
```

- 每个 Plot 同时只能挂载一个控件。如需替换配置，先调用旧控件的 `destroy()`。这会清空选择。手柄文字、尺寸和颜色可配置，`formatStatus(message)` 可映射提示文案。禁用操作同时约束控件方法，宿主直接调用底层 Store 或 PlotEdit 不受该权限配置限制。
- `extent` 为默认范围粗选。旋转地图建议选 `intersects` 或 `contains`，它们在屏幕空间检查实际几何相交或全包含。判定不含描边宽度、图标大小及 DOM 文本。松手时按住 Shift 追加，Ctrl 或 ⌘ 切换命中项，其他情况替换选择。
- `onEvent` 接收 `EditControlEvent`。选择更新时发送 `selectionChange`。首次变换预览或直接调用时发送 `transformStart`，提交后发送 `transformEnd`，Esc、指针取消或无有效变换时发送 `transformCancel`。features 是目标集合，部分图形可能受类型限制而跳过。value 是本次角度（度）或缩放倍率。使用结束事件同步业务数据。
- `rotationRange` 约束单次旋转增量。角度先归一化到 ±180°。`sizeRange` 以当前选择框 CSS 像素尺寸计算倍率上下限，约束当前参与缩放的轴，极端纵横比无法同时满足时维持原倍率。它不限制要素的地理尺寸。`scaleAxis` 可取 x、y 或 both，前两者沿屏幕轴调整控制点。参数化图形会由控制点重新生成，圆等图形仍保持自身几何规则。
- 用 `plot.store.update(id, { lockedVertices: [0, 2] })` 禁止拖动特定索引控制点。用空数组解除。索引从零开始，仅限制单点拖动，整图平移和变换仍可用。若需要场景持久化，请将 lockedVertices 加入 exportScene 属性白名单。

## 按需使用 ESM 子入口

完整入口继续支持原有 `plot.attachEditControl()`。只在部分页面编辑时，可改为下列组合。应用选择一种入口即可，避免同时打包完整与核心两套 SDK 代码。

```ts
import Plot from 'ol-plot/core'
import 'ol-plot/core.css'

const plot = new Plot(map, { historyLimit: 100 })
async function enableEditing() {
  const { attachEditControl } = await import('ol-plot/editor')
  await import('ol-plot/editor.css')
  return attachEditControl(plot, { selectionMode: 'contains' })
}
```

| 子入口 | 能力与依赖 |
| --- | --- |
| `ol-plot/core` | 核心绘制、`PlotEdit`、`PlotStore`、`PlotHistory`、`ShapeRegistry`，不含变换手柄实现与气象扩展；配套 `ol-plot/core.css` |
| `ol-plot/editor` | `attachEditControl(plot, options)`，随 Plot 销毁释放；配套 `ol-plot/editor.css` |
| `ol-plot/export-map` | `await exportMap(map, ratio, signal)`，在浏览器下载 PNG，返回是否等到 `rendercomplete`，取消也返回 `false` |
| `ol-plot/topology` | 18 个空间拓扑与量算函数（布尔/切割/合并/抽稀/缓冲/指标报告），布尔运算需另外安装 `polygon-clipping@0.15.7` |
| `ol-plot/workflow` | `editing(plot)` 编辑工作流（对齐、分布、像素微调、多选点击与剪贴板） |
| `ol-plot/markers` | 5 类参数化 SVG 标注点扩展（`registerMarkerShapes`、`createMarkerStyle` 等），采用托管样式持久化 |
| `ol-plot/meteorology` | 14 类手绘气象线面（含 `WeatherArea` / `PrecipitationArea`）、气象 GeoJSON 适配器、`registerWeatherSymbol` 及曲线/屏幕空间渲染基元，不增加 `ol-plot/core` 体积 |

更多分包策略与懒加载示例见[按需模块化引入指南](/guide/modular)。

## 空间拓扑与量算（`ol-plot/topology`）

`ol-plot/topology` 提供 18 个面向点、线、面的空间几何运算与指标统计函数，所有写操作均经 `PlotStore` 与 `PlotHistory` 提交（保留自定义 `params` 与托管样式语义并支持单步撤销）。

### 通用类型：`Operation`、`SpatialOpOptions` 与 `SpatialMetricsReport`

```ts
type Operation = 'union' | 'intersection' | 'difference' | 'xor' | 'repair'

interface SpatialOpOptions {
  /** 是否在生成结果后删除源要素（默认 false，保留原图） */
  replace?: boolean
  /** 新生成要素的名称前缀 */
  namePrefix?: string
}
```

`SpatialMetricsReport` 是 `computeSpatialMetrics(plot, features)` 的完整返回结构：

| 字段分组 | 字段名与类型 |
| --- | --- |
| 汇总与分类 | `kind`（`'empty' \| 'point' \| 'points' \| 'line' \| 'lines' \| 'polygon' \| 'polygons' \| 'mixed'`）、`featureCount`、`counts: { points, lines, polygons }` |
| 面积与周长 | `totalAreaM2`、`totalAreaKm2`、`totalAreaHa`、`holeAreaKm2`、`perimeterM`、`perimeterKm`、`convexHullAreaKm2?`、`convexHullRing?`、`unionAreaKm2?`、`overlapAreaKm2?`、`overlapPercent?` |
| 长度与方向 | `totalLengthM`、`totalLengthKm`、`straightDistanceM`、`sinuosity`（曲折度）、`bearingDeg: number \| null`、`bearingLabel` |
| 拓扑结构 | `vertexCount`、`partCount`、`holeCount`、`selfIntersectionCount`、`relation?: 'contains' \| 'within' \| 'intersects' \| 'disjoint'`、`intersectionPoints: Coordinate[]` |
| 特征点与距离 | `centroid?`、`centroidLonLat?`、`midpoint?`、`midpointLonLat?`、`extent?`、`extentLonLat?`、`minPairDistanceM?`、`maxPairDistanceM?`、`nearestDistanceM?`、`nearestFootPoint?`、`pointInsidePolygon?` |

### 18 个导出函数一览

#### 1. 布尔与修复（1）

| 函数签名 | 说明 |
| --- | --- |
| `combine(plot, features, op: Operation, options?: SpatialOpOptions): number` | 对当前地图投影下的面执行 `union`、`intersection`、`difference`、`xor` 或 `repair`，返回新增面部件数（0 表示无结果）；需安装可选 peer `polygon-clipping@0.15.7` |

#### 2. 点集运算（5）

| 函数签名 | 说明 |
| --- | --- |
| `mergePointsToCentroid(plot, features, options?: SpatialOpOptions): Feature[]` | 计算多个点要素的几何质心并生成新点要素 |
| `mergePointsToLine(plot, features, options?: SpatialOpOptions): Feature[]` | 按选择顺序将多个点要素连成一条折线（`Polyline`） |
| `mergePointsToPolygon(plot, features, options?: SpatialOpOptions): Feature[]` | 将点集按凸包/顶点顺序围合成面要素（`Polygon`） |
| `interpolatePoints(plot, features, segments?: number, options?: SpatialOpOptions): Feature[]` | 在点对或线路径上按指定分段数（`segments`）等距内插生成点要素 |
| `explodeToPoints(plot, features, options?: SpatialOpOptions): Feature[]` | 将线或面的全部顶点拆解为独立点要素集合 |

#### 3. 线运算（5）

| 函数签名 | 说明 |
| --- | --- |
| `splitLineByLine(plot, feature, cutterPoints: Coordinate[], options?: SpatialOpOptions): Feature[]` | 使用切割折线坐标 `cutterPoints` 在交点处将目标线拆分为多段新线 |
| `splitLineAtRatio(plot, feature, ratio?: number, options?: SpatialOpOptions): Feature[]` | 按路径总长比例（`0 < ratio < 1`，默认 `0.5`）将目标线一分为二 |
| `splitLineToSegments(plot, feature, options?: SpatialOpOptions): Feature[]` | 将折线逐段拆分为独立的两点线段要素 |
| `mergeLines(plot, features, mode?: 'connect' | 'multi', options?: SpatialOpOptions): Feature[]` | 合并多条线：`'connect'` 按最近端点首尾拼接为单线，`'multi'` 聚合为 `MultiLineString` |
| `simplifyLine(plot, feature, toleranceMeters?: number, options?: SpatialOpOptions): Feature[]` | 使用道格拉斯-普克算法按容差（米）对线几何进行顶点抽稀 |

#### 4. 面运算（3）

| 函数签名 | 说明 |
| --- | --- |
| `splitPolygonByLine(plot, feature, cutterPoints: Coordinate[], options?: SpatialOpOptions): Feature[]` | 使用切割折线将多边形剖分为两个或多个子多边形 |
| `explodePolygonParts(plot, feature, options?: SpatialOpOptions): Feature[]` | 将 `MultiPolygon` 拆分为多个独立单部件 `Polygon` 要素 |
| `polygonToLine(plot, features, options?: SpatialOpOptions): Feature[]` | 提取多边形边界环转换为线要素 |

#### 5. 通用缓冲、外包与量算（4）

| 函数签名 | 说明 |
| --- | --- |
| `bufferGeometry(plot, features, radiusMeters: number, options?: SpatialOpOptions): Feature[]` | 对点、线或面按指定半径（米）生成缓冲面要素 |
| `createBoundingBox(plot, features, options?: SpatialOpOptions): Feature[]` | 为选中要素集合生成轴对齐外包矩形要素 |
| `createCentroidPoint(plot, features, options?: SpatialOpOptions): Feature[]` | 为选中要素生成质心点要素 |
| `computeSpatialMetrics(plot, features): SpatialMetricsReport` | 计算选中要素的面积、长度、曲折度、方位角、自交、重叠率与空间拓扑关系报告 |

## 特殊标注点扩展（`ol-plot/markers`）

`ol-plot/markers` 提供 5 类参数化 SVG 标注点（同时为内置 `Pennant` 升级高清晰矢量旗标样式），全部基于 `ShapeRegistry` 托管样式持久化，缩放与旋转不失真。

```ts
import Plot, { patchPlotParams } from 'ol-plot/core'
import {
  SPECIAL_MARKER_TYPES,
  createMarkerStyle,
  registerMarkerShapes,
  type MarkerStyleParams,
} from 'ol-plot/markers'

const unregisterMarkers = registerMarkerShapes(plot.registry)
plot.plotDraw.activate('WarningMarker', {
  params: { color: '#ea580c', scale: 1.2, label: '高危区域' },
})
```

### 5 类特殊标注点（`SPECIAL_MARKER_TYPES`）

| 类型 | 中文名 | 默认主色 | 锚点 | 说明 |
| --- | --- | --- | --- | --- |
| `Marker` | 标记点 | `#ef4444` | `[0.5, 1]` | 经典水滴形定位图钉（带中心白圆） |
| `Favorite` | 收藏点 | `#f59e0b` / `#e11d48` | `[0.5, 0.5]` | 支持 `variant: 'star'`（五角星）与 `'heart'`（爱心） |
| `WarningMarker` | 告警点 | `#ea580c` | `[0.5, 0.86]` | 带感叹号的三角形告警标牌 |
| `TargetMarker` | 目标靶点 | `#2563eb` | `[0.5, 0.5]` | 十字准星与同心靶环 |
| `FlagMarker` | 旗标点 | `#059669` | `[0.22, 0.94]` | 燕尾旗杆标注点（同时自动注册内置 `Pennant` 的 SVG 样式） |

### `MarkerStyleParams` 与导出函数

```ts
interface MarkerStyleParams {
  color?: string
  scale?: number          // 范围夹紧至 0.5–2.5，默认 1
  rotation?: number       // 弧度，默认 0
  label?: string          // 自动渲染带白色描边晕边的底部文字标签
  variant?: 'star' | 'heart' // 仅 Favorite 生效
}
```

- **`registerMarkerShapes(registry: ShapeRegistry): () => void`**：注册 5 类特殊标注点与 `Pennant` SVG 样式，返回幂等注销函数。
- **`createMarkerStyle(kind: string, params?: MarkerStyleParams & Record<string, unknown>): Style`**：根据类型和参数生成带内联 SVG `Icon` 与可选 `Text` 的 OpenLayers `Style`，也可独立用于自定义矢量图层。

## 编辑工作流

`ol-plot/workflow` 是可选 ESM 入口。下面的示例使用已经挂载并完成首次渲染的 OL 地图。业务可用自己的工具栏调用这些命令。要显示选择框，请另外挂载编辑控件。

```ts
import Plot from 'ol-plot'
import { editing } from 'ol-plot/workflow'
import 'ol-plot/style.css'

const plot = new Plot(map, { historyLimit: 100 })
const tools = editing(plot)
const control = plot.attachEditControl()
plot.plotEdit.vertexTools = true
plot.plotEdit.snap = { vertex: true, edge: true, midpoint: true, pixelTolerance: 10 }

function alignLines() {
  if (tools.select('type', 'Polyline') < 2) return
  if (!plot.history.beginEdit()) return
  try {
    tools.arrange('left')
    tools.nudge(8, 0)
    plot.history.commitEdit()
  } catch (error) {
    plot.history.cancelEdit()
    throw error
  }
}

// 卸载页面时调用
function release() {
  control.destroy()
  plot.destroy()
}
```

| 调用 | 行为 |
| --- | --- |
| `tools.targets()` | 优先返回多选集，否则使用当前激活图形。忽略锁定和已移除的矢量要素。 |
| `tools.select('all' / 'invert' / 'type', type?)` | 替换选择并返回数量。按类型选择时传标绘类型，例如 Circle。 |
| `tools.click(feature, originalEvent)` | 在 singleclick 回调中先排除绘制事件，再传入命中要素或 undefined 和原始鼠标事件。返回 true 表示已处理 Shift 追加或 Ctrl / ⌘ 切换，调用方可以跳过普通单选。 |
| `tools.arrange(mode)` | 按屏幕包围框执行 left、right、top、bottom、centerX、centerY。spaceX、spaceY 在至少三个对象之间均分间隙。 |
| `tools.nudge(dx, dy)` | 按 CSS 像素平移，右、下为正。 |
| `tools.copy()`、`paste()`、`duplicate()`、`remove()` | 返回操作数量。同一模块内共享内存剪贴板，每次粘贴向右下再偏移 16 像素，生成新 ID。跨实例时按投影转换控制点。目标需注册对应图形和投影。保留可序列化样式、名称、分组和锁定顶点，文本覆盖物不参与。 |

`vertexTools` 默认关闭，在激活图形前开启。折线、多边形、曲线和闭合曲线可插入和删除控制点。编辑吸附默认关闭，启用时排除当前图形。通过 `plot.plotEdit.setControlPoints(points)` 精确替换当前图形的等量二维控制点，返回布尔值。不能修改锁定顶点。通过 `plot.store.update(id, { name, group, locked })` 更新属性，导出时使用 `plot.exportScene(['name', 'group', 'locked', 'lockedVertices'])`。

设置正数 historyLimit 后可调用 `history.beginEdit()`。事务中 `history.inEdit` 为 true，不能重复开启、撤销或重做。提交将期间记录的修改合为一步，回滚则逆序还原并保留此前的重做记录。选择集、地图视图和直接绕过 SDK 的修改不进入事务。

## 气象专业人工标绘（`ol-plot/meteorology`）

`ol-plot/meteorology` 是独立可选 ESM 子路径，向当前 `Plot` 实例注册 **14 类 `PascalCase` 手绘气象线面图形**（11 类线状天气系统 + 3 类手绘天气落区），全部要素托管于 `Plot` 单一正式矢量层，通过样式 `zIndex`（天气落区 `10` < 锋面与轴线 `100` < 标签 `200`）维持层叠顺序。所有气象图形均采用向心 Catmull–Rom（`alpha = 0.5`，含跨日界线经度解缠）、纯 MIT Canvas2D 屏幕空间渲染与托管样式保护，兼容 OpenLayers `6.15`–`10.x` 及 `'dom'` / `'canvas'` 双控制点编辑模式。

> [!IMPORTANT]
> 调用 `plot.importScene()`、`plot.plotUtils.addFeatures()` 或 `importMeteorologicalGeoJSON()` 恢复气象要素前，须先在同一 `Plot` 实例上执行 `registerMeteorologicalShapes(plot.registry, options?)`。

### 14 类手绘气象标绘类型（`METEOROLOGICAL_TYPES`）

| 类型（`PascalCase`） | 中文名 | 几何 | 最小点数 | 渲染与语义要点 |
| --- | --- | --- | --- | --- |
| `ColdFront` | 冷锋 | `LineString` | 2 | 蓝色实线 + 同侧蓝三角（`symbolSide`）；支持高空空心锋 `hollow` 与 `frontActivity` |
| `WarmFront` | 暖锋 | `LineString` | 2 | 红色实线 + 同侧红半圆（`symbolSide`）；支持 `hollow` 与 `frontActivity` |
| `StationaryFront` | 静止锋 | `LineString` | 2 | 红/蓝中点分段底线 + 分居两侧 ABAB 交替红半圆与蓝三角；`symbolSide` 锚定暖锋红半圆侧；支持 `hollow` / `frontActivity` |
| `OccludedFront` | 锢囚锋 | `LineString` | 2 | 紫色实线 + 同侧 ABAB 交替紫半圆与紫三角（`symbolSide`、`phase`）；支持 `hollow` / `frontActivity` |
| `RidgeAxis` | 高压脊 | `LineString` | 2 | 平滑实线轴线 + 独立原生 `Text` 标签 |
| `TroughAxis` | 低压槽 | `LineString` | 2 | 平滑虚线轴线 + 独立原生 `Text` 标签 |
| `ShearLine` | 切变线 | `LineString` | 2 | 默认对称横穿主线的法向短标记；主题或 `linePattern` 可切换 `double-dashed` 平行双虚线（急弯自动裁剪回折环） |
| `ConvergenceLine` | 辐合线 | `LineString` | 2 | 两侧尖端贴线的成对辐合箭头；`showConvergenceCue: false` 退化为纯轴线 |
| `SquallLine` | 飑线 | `LineString` | 2 | `dash-dot` / `dash-dot-dot` 专用线型 + `validTime` 标签支持 |
| `JetAxis` | 急流轴 | `LineString` | 2 | 粗紫主轴 + 沿局部切线方向箭头（`flowDirection`）+ 沿局部屏幕法线自动偏移的直角框标签 |
| `Streamline` | 流线 | `LineString` | 2 | 手绘平滑方向曲线 + 沿局部切线周期排布实心箭头（`flowDirection`） |
| `ThunderstormArea` | 雷暴区 | `Polygon` | 3 | 平滑闭合面 + 半透明填充 + 虚线描边 + 按旋转不变屏幕真实面积分档且 `ctx.clip()` 裁切的内部雷电装饰 + `overflow: true` 标签 |
| `PrecipitationArea` | 降水落区 | `Polygon` | 3 | `WeatherArea` 降水预设（雨/雪/冻雨落区，默认 `areaKind: 'precipitation'`、斜线/符号图案与可选扇贝边） |
| `WeatherArea` | 通用天气落区 | `Polygon` | 3 | 覆盖降水、大雾、沙尘、积冰、颠簸、对流云的手绘闭合落区，支持 `ctx.clip('evenodd')` 多图案填充、扇贝云边与自定义符号 |

### `MeteorologicalParams`、`WeatherArea` 参数与 `MeteorologicalTheme`

- **锋面与线形控制参数**：`symbolSide`（`'left' | 'right'`）、`flowDirection`（`'forward' | 'reverse'`）、`phase`（`0 | 1`）、`hollow`（`boolean`，高空空心锋面齿/半圆）、`frontActivity`（`'normal' | 'frontogenesis' | 'frontolysis'`，正常/锋生/锋消脊线修饰）、`symbolSpacingPx`、`symbolSizePx`、`linePattern`（`'solid' | 'dashed' | 'dash-dot' | 'dash-dot-dot' | 'double-dashed'`）、`showConvergenceCue`、`showDecorations`、`label`、`showLabel`、`color`、`lineWidth`。
- **`WeatherArea` / `PrecipitationArea` 落区参数**：
  - `areaKind?: 'precipitation' | 'fog' | 'dust' | 'icing' | 'turbulence' | 'convective'`
  - `patternKind?: 'solid' | 'hatch' | 'crosshatch' | 'dots' | 'horizontal-bars' | 'anchored-symbol'`
  - `borderStyle?: 'solid' | 'dashed' | 'scalloped'`（`scalloped` 绘制屏幕空间恒定半径的扇贝云边轮廓）
  - `patternSpacingPx?: number`、`patternAngleDeg?: number`、`symbolId?: string`（内置 `rain`、`snow`、`freezing-rain`、`fog`、`dust`、`icing`、`turbulence`、`lightning`，或通过 `registerWeatherSymbol` 注册的自定义符号 ID）、`fillOpacity?: number`
- **业务元数据参数**：`analysisTime`、`validTime`、`status`（`'history' | 'live' | 'forecast' | 'amended'`）、`level`、`levelType`（`'surface' | 'isobaric' | 'altitude'`）、`intensity`、`value`、`unit`、`movementDirection`（0–360° 顺时针真北移向）、`movementSpeed`、`sourceType`、`metadata`。
- **主题定制**：注册时可通过 `registerMeteorologicalShapes(registry, { theme })` 局部覆写 `DEFAULT_METEOROLOGICAL_THEME`（亦导出 `mergeMeteorologicalTheme`、`METEOROLOGICAL_AREA_Z_INDEX`、`METEOROLOGICAL_LINE_Z_INDEX`、`METEOROLOGICAL_LABEL_Z_INDEX`）。

### 自定义天气符号注册表与公开渲染基元

`ol-plot/meteorology` 同时导出轻量符号钩子与底层曲线/屏幕空间渲染构建器，方便业务在不引入完整气象包或第三方图标库的情况下扩展自有专业线/面符号：

| 导出函数 | 说明 |
| --- | --- |
| `registerWeatherSymbol(id, definition)` | 注册同步 Canvas2D 绘制函数或按需 SVG 定义，返回注销函数；可在 `WeatherArea` 的 `symbolId` 中直接引用 |
| `unregisterWeatherSymbol(id)` | 注销指定 ID 的自定义天气符号 |
| `getWeatherSymbol(id)` | 查询已注册的天气符号定义 |
| `listWeatherSymbols()` | 返回当前可用的全部内置与自定义天气符号 ID 列表 |
| `generateCentripetalCatmullRomOpen(points, options?)` | 生成开放型向心 Catmull–Rom（`alpha = 0.5`）平滑曲线，无重复节点、支持最大点数限制与跨日界线解缠 |
| `generateCentripetalCatmullRomClosed(points, options?)` | 生成闭合型向心 Catmull–Rom 平滑环坐标 |
| `sampleLineFrameAtDistance(points, cumDist, distance)` | 按屏幕像素弧长采样位置、切向量与单位法向量 |
| `slicePolylineByArcLength(points, startDist, endDist)` | 按屏幕弧长区间截取折线子段 |
| `createLineSymbolRenderer(type, params, theme)` | 构建 DPR 安全的屏幕空间沿线符号 `Style.renderer`（自动处理底线、端距与急弯碰撞） |
| `createLineHitDetectionRenderer(lineWidthCss, symbolSizeCss?)` | 构建随 `symbolSizeCss` 自动拓宽拾取带的 `Style.hitDetectionRenderer` |
| `createAreaPatternRenderer(options)` | 构建基于 `ctx.clip('evenodd')` 与离屏 DPR 缓存的通用多边形图案 + 扇贝边 `Style.renderer`（OL 6.15–10 通用，无 `CanvasPattern` 序列化问题） |
| `createAreaHitDetectionRenderer(lineWidthCss?)` | 构建与多边形落区轮廓匹配的高效 `Style.hitDetectionRenderer` |

### 辅助操作与气象 GeoJSON 交换

| 导出函数 | 说明 |
| --- | --- |
| `registerMeteorologicalShapes(registry, options?)` | 注册全部 14 类气象图形并返回幂等卸载函数 |
| `isMeteorologicalType(type)` | 类型守卫，判断是否为 14 类 `PascalCase` 气象类型之一 |
| `isMeteorologicalGeoJSON(data, options?)` | 判断输入 JSON 是否为合法的气象 GeoJSON `FeatureCollection`（兼容 `PascalCase`、内置 `snake_case` 与可选 `typeAliases`） |
| `updateMeteorologicalParams(plot, id, patch)` | 合并更新气象 `params`，经 `PlotStore` 提交以支持实时重绘与撤销/重做 |
| `flipMeteorologicalSide(plot, id)` | 一键翻转 4 类锋面的 `symbolSide`（静止锋稳定交换红半圆与蓝三角两侧且不改 `phase`），其他类型返回 `false` |
| `reverseMeteorologicalDirection(plot, id)` | 一键切换 `JetAxis` / `Streamline` 的 `flowDirection`（不反转控制点数组顺序），其他类型返回 `false` |
| `hasMeteorologicalSelfIntersection(feature)` | 软检测气象线或天气落区平滑几何是否自相交（不阻断手绘） |
| `exportMeteorologicalGeoJSON(plot, options?)` | 导出标准 `EPSG:4326` 气象 `FeatureCollection`；默认 `meteorologyOnly: true`、`includeControlPoints: true`，支持 `preserveSourceType`、`typeMap`、`dataProjection`、`featureProjection` |
| `importMeteorologicalGeoJSON(plot, fc, options?)` | 在单次 `history.transaction` 中导入气象 GeoJSON；按 `registry.get(type)?.geometry` 动态分发线/面并保留多边形内环空洞，开箱兼容 `PascalCase`、内置 `snake_case` 与 `typeAliases` |

### 最小可运行示例

```ts
import Map from 'ol/Map.js'
import View from 'ol/View.js'
import Plot from 'ol-plot/core'
import 'ol-plot/core.css'
import {
  exportMeteorologicalGeoJSON,
  flipMeteorologicalSide,
  hasMeteorologicalSelfIntersection,
  importMeteorologicalGeoJSON,
  registerMeteorologicalShapes,
  reverseMeteorologicalDirection,
  updateMeteorologicalParams,
} from 'ol-plot/meteorology'

const map = new Map({
  target: 'map',
  view: new View({ center: [12958000, 4852000], zoom: 5 }),
})

const plot = new Plot(map, { historyLimit: 50 })
const unregisterMeteorology = registerMeteorologicalShapes(plot.plotDraw.registry, {
  theme: {
    ShearLine: { shearMode: 'double-dashed', doubleDashOffsetPx: 2.5 },
    JetAxis: { labelOffsetY: -20 },
  },
})

// 1. 精确绘制冷锋、急流轴与雷暴区
plot.plotDraw.drawCoordinates(
  'ColdFront',
  [[12400000, 4600000], [12950000, 4900000], [13500000, 4700000]],
  { params: { symbolSide: 'left', level: 850, levelType: 'isobaric' } },
)
plot.plotDraw.drawCoordinates(
  'JetAxis',
  [[12300000, 5200000], [13000000, 5350000], [13650000, 5150000]],
  { params: { value: 70, unit: 'kt', level: 200, levelType: 'isobaric' } },
)
plot.plotDraw.drawCoordinates(
  'ThunderstormArea',
  [[12750000, 4550000], [13250000, 4550000], [13200000, 4950000], [12700000, 4920000]],
  { params: { intensity: '强雷暴', validTime: '12Z' } },
)

// 2. 属性修订、一键翻转与反向（均支持 history.undo / redo）
const [front, jet, storm] = plot.store.getAll()
updateMeteorologicalParams(plot, front.getId()!, { symbolSpacingPx: 44, validTime: '06Z' })
flipMeteorologicalSide(plot, front.getId()!)
reverseMeteorologicalDirection(plot, jet.getId()!)
if (hasMeteorologicalSelfIntersection(storm)) {
  console.warn('雷暴区边界存在自相交，请调整控制点')
}

// 3. 气象 GeoJSON 往返（兼容 snake_case 与历史业务别名）
const fc = exportMeteorologicalGeoJSON(plot)
plot.plotUtils.removeAllFeatures()
importMeteorologicalGeoJSON(plot, fc, {
  typeAliases: { 低压脊: 'TroughAxis' },
})

// 4. 页面卸载时清理
function dispose() {
  unregisterMeteorology()
  plot.destroy()
}
```
