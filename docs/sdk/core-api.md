# 核心 API

## `new Plot(map, options?)`

```ts
interface PlotOptions {
  layerName?: string
  zIndex?: number
  isClear?: boolean
  zoomToExtent?: boolean
  pointTolerance?: number
  historyLimit?: number
  editRenderer?: 'dom' | 'canvas'
  controlPointStyle?: PlotControlPointStyle
}
```

实例管理以下模块。

| 模块 | 职责 | 常用方法 |
| --- | --- | --- |
| `plotDraw` | 创建标绘几何 | `activate`、`deactivate`、`isDrawing` |
| `plotEdit` | 移动要素与控制点 | `activate`、`deactivate` |
| `plotUtils` | 样式、序列化与恢复 | `getFeatures`、`addFeatures`、`removeAllFeatures` |
| `store` | 矢量要素查询与操作 | `get`、`update`、`remove`、`copy` |
| `history` | 可选操作历史 | `transaction`、`undo`、`redo` |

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
  if (plot.plotDraw.shouldIgnoreMapEvent(event)) return
  const feature = map.forEachFeatureAtPixel(event.pixel, (item) => item)
  if (feature?.get('isPlot')) plot.plotEdit.activate(feature)
  else plot.plotEdit.deactivate()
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
  StyleFactory,
  type PlotControlPointRenderer,
  type PlotControlPointStyle,
  type PlotEditOptions,
  type PlotOptions
} from 'ol-plot'
```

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
- `finish()` 只提交确认点，失败返回 false。草稿的 `undo()`、`redo()` 与已完成操作历史分开。`cancel()` 触发 `drawCancel`，`deactivate()` 静默退出。
- `style` 在 `drawStart` 前应用。可在 `snap.sources` 指定业务 VectorSource 数组，默认使用正式绘制层。吸附优先于 `angleStep`（度）。
- `axis` 按屏幕水平或垂直对齐上一个点，`extension` 沿最后一段前向延长，`intersection` 计算局部线段交点。三项默认关闭。依次检查闭合、顶点与中点、交点、边、轴线与延长线。交点最多使用容差范围内包围盒相交的前 64 条候选线段，密集场景可能跳过部分交点。
- 矩形、圆、椭圆、自由线和自由面可用 `drawMethod: 'drag'`。多指或指针取消会丢弃正在拖绘的草稿。
- 在宿主的 `singleclick` 回调中使用上面编辑示例的 `shouldIgnoreMapEvent`。它检查原始事件对象，需传入未复制的地图事件。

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
  capabilities: { draggable: true, rotatable: true, scalable: true, editableVertices: false },
  generate: ([a, b]) => (b ? [a, b, [a[0], b[1]]] : []),
  validate: (points) => points.length >= 2,
})
const removeGrid = registry.registerBehavior('grid', ([x, y]) => [
  Math.round(x / 10) * 10, Math.round(y / 10) * 10,
])
const removeMode = registry.registerMode('twoClicks', ({ map, add }) => {
  const click = (event: { coordinate: number[] }) => add([event.coordinate[0], event.coordinate[1]])
  map.on('click', click)
  return () => map.un('click', click)
})
plot.plotDraw.activate('Triangle', { mode: 'twoClicks', behaviors: ['grid'] })
```

`registry.register` 同时支持 `Point`（`minPoints >= 1`）、`LineString` 与 `Polygon`，可通过 `registry.get(type)` 与 `registry.list()` 读取元信息，并在 `capabilities` 中限制拖动、旋转、缩放或控制点增删。注册只影响当前实例。自定义模式返回释放函数，负责解除自己的监听。工具停用并且不再需要恢复这些图形后，可调用各注册函数返回的注销方法。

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

顶点增删适用于普通折线、多边形、曲线和闭合曲线。`getBounds()` 返回几何范围。旋转使用角度，正值逆时针，旋转与缩放默认围绕范围中心。轴对齐矩形和椭圆不支持旋转。

`store.getByExtent(extent)` 和 `store.select(features)` 分别查询范围和设置选择集合，`getSelected()` 读取集合。它与单图形控制点编辑独立。锁定后可用 `store.update(id, { locked: false })` 解锁。`store.remove(id)` 单删。监听 `store.on('change', ...)` 读取 action、ids 和 feature。

历史默认关闭，设置正整数 `historyLimit` 后启用。同步事务合并操作，`undo()`、`redo()` 保留 Feature 引用。历史覆盖 SDK 的矢量增删、编辑、store 更新和文本框创建、关闭、失焦提交、移动及调整大小。文本恢复会重建 Overlay，请按 ID 重新获取。样式替换在 feature.setStyle 前后分别调用 plot.store.begin(feature) 和 plot.store.commit(feature)。直接修改样式对象内部值、任意外部 DOM 操作和异步事务未跟踪。

## 快照与数据交换

```ts
const scene = plot.exportScene(['name', 'group', 'locked'])
const geojson = plot.exportGeoJSON(['name'])
plot.plotUtils.removeAllFeatures()
plot.importScene(JSON.parse(JSON.stringify(scene)))
```

`importScene` 追加版本 1 快照，接受原 `getFeatures()` 数组。旧数组按当前地图投影解释。新快照记录投影、ID、控制点、图形参数和静态样式，默认业务字段为 group 与 locked。跨投影时转换控制点再生成几何。重复 ID 会拒绝导入。请用独立 layerName 管理不同矢量集合。静态样式支持 Style 和 Style 数组，动态样式函数需要应用重新绑定。

`importGeoJSON` 接受 EPSG:4326 FeatureCollection，支持 Point、LineString、Polygon（含孔）、MultiLineString 和 MultiPolygon。GeoJSON 交换保留最终形状与业务字段，普通文本框转为带 label 的点。继续编辑参数化图形时请使用场景快照。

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
2. 需要连续改色时使用 `plot.store.setStyle(feature, style, 300)`。同一要素 300 毫秒内的相邻样式替换合并为一次撤销。默认窗口为 0。传入新的 Style 或数组，避免原地修改旧引用。锁定项、非当前源要素及已有待提交编辑的要素返回 false。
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
| ol-plot/core | 核心绘制、PlotEdit、数据和历史，不含变换手柄实现 |
| ol-plot/editor | `attachEditControl(plot, options)`，随 Plot 销毁释放 |
| ol-plot/export-map | `await exportMap(map, ratio, signal)`，在浏览器下载 PNG，返回是否等到 rendercomplete，取消也返回 false |
| ol-plot/topology | `combine(plot, features, operation)`，需另外安装 polygon-clipping 0.15.7 兼容版 |

拓扑操作为 union、intersection、difference、xor 或 repair。返回新增结果的面部件数量，0 表示无结果。输入应为当前地图投影的面，输出通过 GeoJSON 导入，保留原图并支持撤销。地图使用额外用户投影时请先自行统一坐标系。PNG 模块依赖浏览器 DOM、Canvas 图层及可读的跨域资源。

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
