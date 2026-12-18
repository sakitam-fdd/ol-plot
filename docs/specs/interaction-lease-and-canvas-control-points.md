# Engineering Spec: InteractionLease 与 PlotEdit 矢量控制点双渲染模式

## Overview

| 项目 | 说明 |
| --- | --- |
| 状态 | Approved（r3，Open Questions 已确认，可进入实施；OQ-6 延期至后续版本评估） |
| 适用范围 | `ol-plot` 核心 SDK（`packages/ol-plot`）及 `playground/studio` 验证接入 |
| 实施阶段 | Phase 1：`InteractionLease` 与光标所有权；Phase 2：`PlotEdit` 双渲染模式（`'dom' \| 'canvas'`） |
| 事实来源 | `AGENTS.md`、[SDK 架构与修改边界](/development/architecture)、[OpenLayers 兼容实现规范](/development/openlayers-compatibility)、[核心 API](/sdk/core-api)、[Demo 与文档站规范](/development/demos)、[开发验证清单](/development/verification)，以及本 Spec 引用的源码行为 |
| 资料缺口说明 | 当前仓库不存在 `GLOSSARY.md` 及 ADR 目录，本 Spec 统一采用上述规范文档与 `packages/ol-plot/src/types.ts` 中的既有术语 |

### 修订记录

#### r2 → r3（Open Questions 拍板定稿）

- **OQ-1 → 方案 B**：`'canvas'` 模式事件接入采用 map 浏览器事件监听 + `return false` 截断 + `InteractionLease`，不向 `map.getInteractions()` 增删交互。
- **OQ-2 → 方案 A**：`'doubleClickZoom'` 租约仅覆盖标准 `DoubleClickZoom`，不纳入 OL 8+ `DblClickDragZoom`。
- **OQ-3 → 确认**：`PlotControlPointStyle` 采用首期 12 字段扁平接口，默认值对齐现有 `base.less`。
- **OQ-4 → 暂不限制体积**：`scripts/check-sdk.cjs` 暂移除 gzip 字节上限断言（保留产物存在检查与体积打印），严格保留 `ol-plot/core` 隔离正则检查，并同步更新 [开发验证清单](/development/verification)。
- **OQ-5 → 方案 B**：`playground/studio` 提供 `Canvas / DOM` 渲染器切换开关，默认选中 `Canvas`。
- **OQ-6 → 暂不决策**：默认渲染器是否从 `'dom'` 切为 `'canvas'` 延期至真机验证后再评估。
- **OQ-7 → 方案 A**：维持撤销/重做回放前退出编辑的既有行为，Canvas 模式不处理回放态同步。

#### r1 → r2（源码与 OpenLayers 多版本复核）

| 编号 | 修订内容 | 原因 |
| --- | --- | --- |
| R-1 | 撤销/重做从 Canvas 同步要求（FR-7、AC-13、US-14）中移出，新增 OQ-7 | `PlotStore` 构造 `PlotHistory` 时传入的回放前回调会先执行 `plotEdit.deactivate()`，回放后不存在激活的编辑要素，r1 的验收条件不可达 |
| R-2 | 明确 `'canvas'` 模式必须停用既有 `map.on('pointerdown')` 主体拖拽路径，主体命中统一并入控制点命中流程 | OL `Map.handleMapBrowserEvent` 先派发 map 监听器、后遍历 Interaction；保留旧路径会让主体拖拽先于控制点启动，破坏“控制点 > 中点 > 主体”优先级 |
| R-3 | 重写 TD-6 / TD-7：事件接入层候选方案按源码事实重新评估，删除“双重保护”推论，新增“租约获取时机”约束 | `DragPan` 的 `stopDown` 为 `FALSE`，排在内部 `PointerInteraction` 之上的 `DragPan` 会与控制点拖拽同时进入按下序列；在 `handleDownEvent` 中再借用租约属于手势中途失活，会遗留陈旧指针 |
| R-4 | `InteractionLease` 快照改为按 Interaction 实例存储 | r1 的 `originalActive` 为每个 target 单值，无法满足 AC-3 的“一开一关精确还原” |
| R-5 | 注册表从模块级 `WeakMap` 改为挂在 `Map` 实例上的全局 Symbol 键 | `core.mjs` 与 `ol-plot.es.js` 是各自完整的产物，同页存在多份 SDK 副本时模块级 `WeakMap` 无法跨副本协调 |
| R-6 | 补全宿主在租约期间启用交互、租约期间增删交互、延迟恢复窗口、销毁时挂起恢复等语义 | r1 只定义了宿主禁用场景 |
| R-7 | 光标 API 由 `pushCursor/popCursor` 改为 `setCursor(owner, cursor \| null)`，并定义宿主接管检测 | 悬停会在每次 `pointermove` 上反复切换光标，push/pop 语义不清 |
| R-8 | 更正 TD-5：导出与画布复用的规避依赖 render 返回的元素本身，而非 `className` 选项；同步机制改为“每帧读取状态 + 少量 `changed()` 触发” | 自定义 `render` 时 `className` 选项不会作用于返回元素；几何变更已经通过 source 触发同帧重绘 |
| R-9 | 补充指针终止兜底、`pointercancel` 映射、多指中途加入、非左键、中点按下拖动等行为 | OL 对 stopEvent Overlay 上的事件直接放弃派发；`pointercancel` 被映射为 `POINTERUP` |
| R-10 | 统一 AC-7 与既有单测兼容策略；更正光标、命中热区、体积余量等事实描述 | r1 存在自相矛盾与事实偏差 |

### Problem Statement

1. **宿主地图交互与光标状态存在并发覆写风险**：当前 `PlotDraw`、`PlotEdit` 与 `PlotTextBox` 各自独立操作宿主地图的 `DragPan`、`DoubleClickZoom`，`PlotDraw` 与 `PlotEdit` 各自保存并恢复容器光标。当多个模块生命周期交叠、延迟恢复定时器尚未执行、或同一宿主 `Map` 上挂载多个 `Plot` 实例时，后进入的模块可能把已被前序模块临时禁用的状态误记为“宿主原始状态”，最终导致宿主地图平移或双击缩放被永久锁死。`PlotEdit` 与 `PlotTextBox` 只匹配首个 `DragPan`；`PlotDraw` 虽然遍历全部交互，但每类也只记录首个实例。三者都无法感知租约期间宿主业务主动修改的 `active` 状态。
2. **高顶点数编辑场景下的 DOM 覆盖物开销与同步问题**：`PlotEdit` 当前为每个控制点和每条边中点创建独立的 OpenLayers `Overlay` DOM 节点。在多顶点折线/自由面（数百乃至上千控制点）场景中，大量 DOM 节点会增加布局与重绘成本；快速缩放、平移或微调时容易与 Canvas 矢量图形出现视觉错帧；DOM 事件与地图浏览器事件处于两套命中体系内，维护边界复杂。
3. **老业务兼容性不可破坏**：已有业务直接依赖 `plot.plotDraw` 与 `plot.plotEdit` 两个独立实例、现有默认交互习惯（单击即编辑）、既有 DOM 选择器与回归测试脚本，因此不能通过推倒重做顶层 Mode 状态机或强行移除 DOM 控制点来破坏既有集成。

### Solution

在不改动 `PlotDraw` / `PlotEdit` 独立实例边界、不引入冷/热双源图层、不改变默认交互习惯的前提下，分两阶段演进：

1. **Phase 1（`InteractionLease`）**：引入按宿主 `Map` 实例共享的引用计数交互租约与按借用方管理的光标所有权，统一收敛 `PlotDraw`、`PlotEdit` 与 `PlotTextBox` 对 `DragPan`、`DoubleClickZoom` 的临时借用，以及 `PlotDraw`、`PlotEdit` 对地图容器光标的修改。
2. **Phase 2（`PlotEdit` 双渲染模式与矢量控制点）**：在 `PlotEdit` 内提供 `'dom' | 'canvas'` 两种控制点渲染模式，**默认保持 `'dom'`** 以保证零回归。`'canvas'` 模式用非托管、无 source 的自定义渲染图层绘制控制点、中点与序号角标，用 OpenLayers 地图浏览器事件完成鼠标/触控拖拽、插点、双击删点、右键菜单与防穿透，同时不污染宿主图层集合、`forEachFeatureAtPixel` 命中与 PNG 导出。

### Business & Engineering Goals

- 消除多模块、延迟恢复与同地图多 `Plot` 实例并存时对宿主 `DragPan` / `DoubleClickZoom` / 光标状态的交叉覆盖。
- 为高顶点数标绘与触控编辑提供零 DOM 膨胀、与矢量图层同帧同步的 `'canvas'` 控制点渲染能力，交互行为与既有 `'dom'` 模式保持一致。
- 对现有公开 API、默认交互习惯、OpenLayers `6.15.0`–`10.x` 兼容矩阵及既有回归脚本保持 100% 向后兼容。

---

## Scope

### In Scope

1. **Phase 1 — `InteractionLease` 与光标所有权**
   - 按 `Map` 实例共享（含跨 SDK 副本共享）的引用计数交互租约，覆盖 `DragPan` 与 `DoubleClickZoom` 的全部匹配实例。
   - `PlotDraw`、`PlotEdit`、`PlotTextBox` 迁移至统一交互租约，移除三处重复的交互开关与恢复逻辑（保留既有方法名作为薄封装，见 TD-10）。
   - 宿主外部 `change:active` 变更感知、租约期间交互增删处理、双击完成后的延迟恢复（`defer`）及跨借用方取消机制。
   - 地图容器光标的按借用方管理与还原，覆盖 `PlotDraw` 与 `PlotEdit`。
2. **Phase 2 — `PlotEdit` 双渲染模式（`'dom' | 'canvas'`）**
   - `PlotEdit` 支持配置控制点渲染模式，默认 `'dom'`，支持初始化透传与运行时切换。
   - `'canvas'` 模式实现非托管 Canvas 控制点/中点/序号/悬停态/锁定态渲染，并随几何与状态变化同帧同步。
   - `'canvas'` 模式实现完整交互对齐：控制点拖拽（鼠标/触控/笔）、要素主体整体拖拽、吸附、锁定顶点保护、中点单击插点、控制点双击删点、右键复用 `.ol-plot-vertex-menu` 浮层、多指手势放行与点击防穿透。
   - 可选的 Canvas 控制点外观配置能力（`PlotControlPointStyle`，见 TD-4）。
   - `playground/studio` 提供 `Canvas / DOM` 渲染器切换控件（默认选中 `Canvas`），用于真机验证与对比。
3. **验证与门禁配套**
   - 新增 `InteractionLease` 与 `PlotEdit` `'canvas'` 模式自动化测试及浏览器验证。
   - `scripts/check-sdk.cjs` 暂解除 gzip 体积字节上限断言（保留产物读取与体积日志输出），严格保持核心包隔离检查。
   - 覆盖 OpenLayers `6.15.0`–`10.11.0` 兼容矩阵验证。

### Out of Scope

- **统一顶层 Mode 状态机（Mode FSM）**：不合并或重构 `PlotDraw`、`PlotEdit`、`editControl`、`workflow` 的顶层控制器架构；现有 `ShapeRegistry.registerMode` 语义不变。
- **冷/热双源矢量渲染（Cold/Hot Dual-Source）**：不将正式标绘图层拆分为静态冷图层与活跃热图层。
- **变更默认交互习惯**：不引入“单击仅选中对象、双击再进入顶点编辑”的两段式交互，也不引入多顶点 Shift 选择/批量删顶点。
- **Canvas 模式键盘焦点代理**：不在 `'canvas'` 模式下新增顶点/中点虚拟 Tab 焦点代理或方向键单点微调路由（有严格 DOM/Tab 聚焦需求的场景继续使用 `'dom'` 模式）。
- **`PlotTextBox` 纳入 `PlotStore` 统一索引**：本 Spec 仅将 `PlotTextBox` 的 `DragPan` 借用接入 `InteractionLease`，不改动其 `Overlay` 存储模型；`PlotTextBox` 修改的是自身元素光标，不纳入容器光标管理。
- **`editControl` 选框/变换手柄改造**：不改动 `editControl` 的选框、旋转、缩放与中心点 DOM 架构。
- **移除 `'dom'` 控制点渲染器**：本阶段完整保留 `'dom'` 模式作为默认渲染器。
- **历史回放时的编辑态行为**：维持“撤销/重做回放前退出编辑”的既有行为（`PlotStore` 回放前调用 `plotEdit.deactivate()`），不在本 Spec 中改动。

---

## Functional Requirements

### User Stories

1. As a 地图标绘用户, I want 在绘制折线/多边形并用双击完成绘制后地图缩放层级保持不变且后续双击缩放依然正常, so that 完成绘制不会意外放大地图，也不会破坏地图原有双击缩放功能。
2. As a 地图标绘用户, I want 在拖拽控制点、拖拽图形主体或拖动文本注记框时底图不会跟着平移，松手后底图平移立刻恢复, so that 编辑操作精准流畅。
3. As a 地图标绘用户, I want 在绘制、编辑图形和移动文本框之间频繁切换时，底图平移、双击缩放与鼠标指针样式始终正确恢复, so that 不会出现地图被卡死无法拖动或指针一直停留在十字/移动状态的情况。
4. As a 宿主地图应用开发者, I want 当我的宿主地图原本禁用了 `DragPan` 或 `DoubleClickZoom` 时，OL Plot 在绘制、编辑及销毁后依然保持它们禁用, so that SDK 不会篡改宿主地图的既有交互策略。
5. As a 宿主地图应用开发者, I want 在同一张地图上挂载多个 `Plot` 实例（包括页面中存在多份 SDK 副本），或在编辑/绘制期间主动通过 OpenLayers API 禁用或启用宿主交互时，状态不会被 OL Plot 误覆盖, so that 多模块协同与业务级地图锁定可靠生效。
6. As a 宿主地图应用开发者, I want 在升级 SDK 后无需修改任何既有代码、CSS 覆写或业务事件监听即可保持原有 DOM 控制点编辑行为, so that 现有线上业务零风险平滑升级。
7. As a 高密度标绘场景用户, I want 在编辑包含数百甚至上千顶点的折线或自由面时启用 Canvas 矢量控制点模式, so that 页面不会创建大量 DOM 节点导致卡顿，且缩放、平移与拖拽时控制点与图形同帧贴合。
8. As a 地图标绘用户（使用 `'canvas'` 模式）, I want 拖动控制点时支持既有的吸附（`snap`）、撤销/重做历史事务以及单顶点锁定（`lockedVertices`）限制, so that 编辑能力与原有 DOM 模式一致。
9. As a 地图标绘用户（使用 `'canvas'` 模式）, I want 开启 `vertexTools` 后能够看到顶点序号与边中点 `+` 手柄，单击 `+` 插入新顶点、双击顶点或右键打开菜单删除顶点, so that 顶点增删交互与既有习惯一致。
10. As a 地图标绘用户（使用 `'canvas'` 模式）, I want 点击控制点或中点时不会误触发底图点击事件导致当前图形被取消选中，也不会触发底图双击缩放, so that 连续编辑顶点过程不被意外打断。
11. As a 地图标绘用户（使用 `'canvas'` 模式）, I want 在图形主体上直接按下拖动即可整体平移，且同时悬停在控制点与图形主体重叠处时优先响应控制点（控制点 > 中点 > 图形主体）, so that 精准调整顶点与整体移动互不干扰。
12. As a 移动端或触屏用户（使用 `'canvas'` 模式）, I want 用手指点击和拖动控制点与中点时拥有足够大的触控热区，且双指捏合缩放地图时不会被控制点拦截, so that 触屏设备上的编辑体验同样顺手。
13. As a 宿主地图应用开发者（使用 `'canvas'` 模式）, I want 调用 `map.forEachFeatureAtPixel` 做业务要素拾取时不会命中控制点或中点辅助图形，且调用 `exportMap` 导出 PNG 时画面中不包含编辑控制点, so that 业务点击拾取与出图结果保持干净。
14. As a 地图标绘用户（使用 `'canvas'` 模式）, I want 在外部通过 `setControlPoints`、`insertVertex`、`removeVertex`、`rotate`、`scale` 或修改 `lockedVertices` 更新当前编辑图形后，控制点位置与状态立刻同步刷新, so that 画面反馈始终与几何数据一致。
15. As a 宿主地图应用开发者, I want 在不需要大改动的前提下支持自定义 Canvas 控制点的基础样式，并允许在运行时切换 `'dom'` 与 `'canvas'` 模式, so that 可以按场景和视觉主题灵活适配。

### Numbered Requirements

#### Phase 1：交互租约与光标所有权

- **FR-1（宿主交互无损借用与还原）**：SDK 任何模块需要临时暂停宿主地图的 `DragPan` 或 `DoubleClickZoom` 时，必须记录每个匹配实例在暂停前的真实 `active` 状态，并在借用结束、异常中断或实例销毁时还原；不得把宿主原本禁用的交互改为启用。
- **FR-2（全量匹配与并发引用计数）**：同一宿主 `Map` 上存在多个同类交互实例（如多个 `DragPan`）时，借用与恢复必须覆盖全部匹配实例，并按实例分别还原。同一 `Map` 上多个内部模块或多个 `Plot` 实例（包括来自不同 SDK 产物副本的实例）并发借用同一交互时，仅在最后一个借用方释放后才恢复宿主状态。
- **FR-3（宿主外部修改感知）**：SDK 持有租约期间，若宿主主动修改被租赁交互的 `active` 状态，SDK 必须把该值记录为新的恢复目标：
  - 宿主设为 `false`：保持禁用，释放后保持 `false`。
  - 宿主设为 `true`：SDK 立即重新压回 `false` 以维持租约语义，释放后还原为 `true`。
  - 释放租约时不得用过期快照覆盖宿主的新设定。
- **FR-4（租约期间交互增删）**：租约持有期间，宿主新增的同类交互必须立即被纳入租约（记录其 `active` 后禁用）；宿主移除的已纳入交互必须立即还原其恢复目标并停止跟踪。
- **FR-5（延迟恢复与重新借用取消）**：当 `dblclick` 触发绘制结束时，交互恢复必须延迟到当前浏览器事件栈之后执行，防止该次 `dblclick` 穿透触发底图缩放。若在延迟恢复执行前任意借用方重新借用该交互，必须取消待执行的恢复任务并沿用既有快照（不得重新采集已被禁用的状态）。
- **FR-6（地图光标所有权）**：`PlotDraw` 与 `PlotEdit` 修改地图容器光标时必须共享同一套按借用方管理的机制。某借用方清除自身光标后，容器恢复为仍持有光标的借用方中最近登记者的值；全部清除后恢复为宿主原始光标。若宿主在此期间自行修改了容器光标，最终恢复时不得覆盖宿主的新值。

#### Phase 2：`PlotEdit` 双渲染模式与矢量控制点

- **FR-7（双渲染模式配置与默认兼容）**：`PlotEdit` 必须同时支持 `'dom'` 与 `'canvas'` 两种控制点渲染模式，默认 `'dom'`。支持通过 `Plot` 初始化选项透传，也支持在 `PlotEdit` 实例上读取和切换。激活态切换时，必须先结束进行中的拖拽并提交历史事务，再重建控制点展示层，且不丢失当前编辑要素。
- **FR-8（Canvas 模式视觉呈现与同步）**：`'canvas'` 模式下必须在当前编辑图形上方渲染控制点。开启 `vertexTools` 时必须显示顶点序号角标；对支持增删顶点的图形（`editableVertices` 为真），在每条边中点显示 `+` 插入手柄（面含首尾闭合边，折线不含）。需区分普通与悬停控制点；锁定顶点（`lockedVertices`）需有可辨识外观（`'dom'` 模式当前无锁定外观，这是 `'canvas'` 独有增强，不回移到 `'dom'`）。几何通过拖拽、编程 API（`setControlPoints`/`insertVertex`/`removeVertex`/`rotate`/`scale`）或属性变更（`lockedVertices`）更新时，控制点与中点必须同帧刷新。
- **FR-9（Canvas 模式拖拽与事务一致性）**：`'canvas'` 模式下，左键或单指按住控制点拖动必须实时更新对应控制点（跳过锁定顶点、应用 `plotEdit.snap` 吸附、更新关联中点）。按下时开启历史事务（`store.begin`）；在以下任一时机提交（`store.commit`）并归还平移租约：正常抬起、`pointercancel`、窗口失焦（`blur`）、抬起发生在 stopEvent Overlay 上（见 TD-8）、第二指中途加入、退出编辑。按住图形主体拖动整体平移的交互、能力校验（`capabilities.draggable`）与吸附行为必须与 `'dom'` 模式一致。
- **FR-10（Canvas 模式 `vertexTools` 完整对齐）**：
  - 轻点（未产生拖拽）中点 `+` 手柄执行 `insertVertex(i + 1, midpointCoord)`，保持既有校验与 `lockedVertices` 索引同步；在中点上按下并拖动不插点、不平移底图。
  - 在 `vertexTools` 开启且 `editableVertices` 为真时，双击控制点执行 `removeVertex(index)`（校验 `minimumPoints` 与 `lockedVertices`）。
  - 右键点击控制点时始终阻止浏览器默认菜单（与 `'dom'` 模式一致）；仅在 `vertexTools` 开启且 `editableVertices` 为真时弹出 `.ol-plot-vertex-menu` 浮层按钮（含禁用态、`Esc` 关闭、失焦自动移除与点击删除）。
- **FR-11（命中优先级与触控/防穿透行为）**：
  - 命中优先级固定为：**控制点 > 中点（`vertexTools && editableVertices`）> 要素主体**。`'canvas'` 模式下主体命中必须并入同一命中流程，不得保留独立的 `map.on('pointerdown')` 主体拖拽路径。
  - 触控与手写笔指针使用显著大于鼠标的像素命中容差。按下时已有多个活动指针则不拦截事件，放行给底图双指缩放/旋转；拖拽中途出现第二个指针时，立即提交并结束当前拖拽，后续事件放行。
  - 仅处理主按钮按下（鼠标 `button === 0`，触控/笔的主接触）；非主按钮不拦截。
  - 点击或拖拽控制点与中点时，不得向宿主地图派发会导致取消选中或底图缩放的 `click`、`singleclick` 或 `dblclick` 事件。
- **FR-12（零宿主污染）**：`'canvas'` 模式的辅助渲染层不得出现在 `map.getLayers()` 集合中，不得被 `map.forEachFeatureAtPixel` / `getFeaturesAtPixel` / `hasFeatureAtPixel`（即使宿主未传 `layerFilter`）拾取，且不得被 `exportMap` 导出到 PNG 中。
- **FR-13（Demo 验证接入）**：在 `playground/studio` 中提供 `Canvas / DOM` 控制点渲染器切换控件，默认选中 `'canvas'`；支持运行时无损切换（不改变当前地图中心、缩放与分辨率），满足桌面、768px 平板与 375px 窄屏的响应式与焦点/禁用态基线。

---

## Technical Decisions

### TD-1：保持既有双控制器边界，不引入统一 Mode 状态机

- **决策**：保留 `PlotDraw`、`PlotEdit` 与 `PlotTextBox` 独立实例和既有生命周期出口（`deactivate()` / `dispose()`），不重构为单一顶层 Mode FSM。
- **依据**：现有业务直接持有并编排 `plot.plotDraw` 与 `plot.plotEdit` 两个实例；本阶段目标是以最小变更面解决交互所有权冲突与高顶点数控制点渲染瓶颈。

### TD-2：挂在 `Map` 实例上的共享引用计数 `InteractionLease`

- **模块边界**：新增内部核心协调模块 `InteractionLease`，由 `PlotDraw`、`PlotEdit`、`PlotTextBox` 调用，不作为新的顶层用户必调 API 暴露。
- **共享方式**：注册表存放在宿主 `Map` 实例上，键为 `Symbol.for('ol-plot.interaction-lease.v1')`，用 `Object.defineProperty` 定义为不可枚举、可配置属性（不使用 `map.set()`，避免触发 `propertychange` 或进入 `getProperties()`）。
  - 页面中存在多份同版本契约的 SDK 产物（例如同时加载 `ol-plot` 与 `ol-plot/core`、UMD 与 ESM 并存、微前端各自打包）时，可共享同一注册表。
  - 键中的 `v1` 表示数据契约版本；契约不兼容的未来版本必须换键，不得读写旧结构。
  - 注册表随 `Map` 对象一起被回收，不需要额外清理。
- **借用方身份**：每个借用方实例在构造时生成唯一 `Symbol` 作为 `owner`，并记录自己借用时所在的 `Map`（`PlotTextBox` 的 `getMap()` 在移除后为 `null`，因此必须使用借用时的引用来释放）。停用或销毁时调用 `releaseAll(owner)`。注册表只持有 `owner` Symbol，不反向引用任何 `Plot` 实例。
- **核心契约（决策摘要，非最终代码）**：

```ts
type LeaseTarget = 'dragPan' | 'doubleClickZoom';

interface InteractionSnapshot {
  /** 释放时要还原的值：借用前的 active，或租约期间宿主设定的最新值 */
  restoreTo: boolean;
  activeKey?: EventsKey;
}

interface LeaseTargetState {
  owners: Set<symbol>;
  /** 按 Interaction 实例存储，满足多同类实例分别还原 */
  snapshots: Map<Interaction, InteractionSnapshot>;
  pendingRestore?: ReturnType<typeof setTimeout>;
  /** 租约期间监听 map.getInteractions() 的 add/remove */
  collectionKeys?: EventsKey[];
  /** SDK 自身调用 setActive 时为 true，用于区分宿主修改 */
  mutating: boolean;
}

interface CursorState {
  /** 首个借用方登记时的容器光标 */
  original: string;
  /** SDK 最近一次写入容器的值，用于检测宿主接管 */
  lastWritten?: string;
  /** 依插入顺序排列；更新已有 owner 的值不改变其位置；最后一项生效 */
  entries: Map<symbol, string>;
}

interface MapInteractionLease {
  acquire(owner: symbol, targets: LeaseTarget | LeaseTarget[]): void;
  release(owner: symbol, targets?: LeaseTarget | LeaseTarget[], options?: { defer?: boolean }): void;
  releaseAll(owner: symbol, options?: { defer?: boolean }): void;
  setCursor(owner: symbol, cursor: string | null): void;
}

function getInteractionLease(map: Map): MapInteractionLease;
```

- **语义细则**：
  1. **获取**：`acquire` 幂等（同一 `owner` 重复借用不重复计数）。若该 target 存在挂起的延迟恢复，先 `clearTimeout` 并沿用现有快照。首个借用方进入时，遍历 `map.getInteractions().getArray()` 中全部 `instanceof DragPan` / `instanceof DoubleClickZoom` 实例，记录 `restoreTo = getActive()`，监听其 `'change:active'`，然后在 `mutating = true` 下调用 `setActive(false)`；同时监听交互集合的 `add`/`remove`。
  2. **宿主修改（FR-3）**：OL `BaseObject.set()` 在目标值与当前值相等时不派发 `'change:active'`（交互处于 `false` 期间宿主调用 `setActive(false)` 不会触发事件）。因此采用双层感知：在租约期间对公开方法 `interaction.setActive` 做可逆实例级代理（捕获任意 `setActive(false/true)` 调用，解除跟踪时立即删除或还原原属性描述符），同时监听 `'change:active'` 以覆盖直接 `set('active', true)` 的路径。宿主设为 `true` 且租约仍处于持有或延迟恢复窗口内时，保持 `active` 为 `false` 并将 `restoreTo` 更新为 `true`。
  3. **集合增删（FR-4）**：租约期间新增的匹配实例按第 1 条纳入；被移除的已跟踪实例立即还原为 `restoreTo`，解除监听并删除快照。
  4. **释放**：`release` 立即从 `owners` 中移除该借用方。若 `owners` 变为空：
     - 未设 `defer` 时，立即对全部快照执行 `setActive(restoreTo)`（`mutating = true`），并解除实例与集合监听。
     - 设了 `defer` 时，用 `setTimeout(..., 0)` 推迟到下一个宏任务再执行上述恢复；延迟窗口内监听保持不变，期间宿主修改照常更新 `restoreTo`。
  5. **销毁**：`releaseAll` 不丢弃已挂起的恢复任务。挂起任务必须照常执行，否则宿主交互会被永久禁用。
  6. **还原范围**：对所有仍被跟踪的快照执行还原，不再依据 `getMap()` 判断归属（移除场景已由第 3 条处理），因此兼容单测中未通过 `addInteraction` 绑定、`getMap()` 为 `null` 的真实交互实例。对缺少 `on`/`un` 的轻量 Mock 交互或集合，跳过监听但仍执行快照与还原。
  7. **光标（FR-6）**：`setCursor(owner, value)` 在 `entries` 为空时先记录 `original = target.style.cursor`；之后写入 `entries` 最后一项的值并记录 `lastWritten`。`setCursor(owner, null)` 删除该项；全部删除时，仅当 `target.style.cursor === lastWritten` 才写回 `original`，否则视为宿主接管，保留当前值。`releaseAll(owner)` 同时清除该借用方的光标登记。缺少 `getTargetElement()` 或 `style` 的地图静默跳过。
- **依据（OpenLayers 源码）**：`Interaction.setActive` 通过 `BaseObject.set('active')` 同步派发 `'change:active'`；`Collection` 派发 `add`/`remove`；`getInteractions()`、`getActive()`、`setActive()`、`on()`、`un()` 均为 OL 6.15 起存在的稳定 API。`DoubleClickZoom` 与 `DragPan` 在 OL 6.15–10 中均可静态导入；`'doubleClickZoom'` 租约仅覆盖标准 `DoubleClickZoom`，不纳入 OL 8+ 的 `DblClickDragZoom`（OQ-2 已确认）。

### TD-3：光标所有权收口至 `InteractionLease`

- **决策**：`PlotDraw`（`crosshair`）与 `PlotEdit`（容器级 `move`，以及 `'canvas'` 模式下按命中目标设置的值，见 TD-6）通过 `setCursor` 修改容器光标，不再各自保存 `previousCursor`。
- **依据**：现状下 `PlotDraw` 只写 `crosshair`、`PlotEdit` 只写 `move`，各自在激活时快照、退出时回写，交替进入/退出时会把对方写入的值当作原始值。`'dom'` 模式下控制点 `move`、中点 `pointer`、禁用菜单 `not-allowed` 来自元素自身 CSS，不经过容器光标，保持不变。

### TD-4：`PlotEdit` 双渲染模式适配器与公开选项契约

- **模块边界**：`PlotEdit` 内部抽象极薄的渲染适配器边界（`'dom'` 保留原 `Overlay` 路径；`'canvas'` 新增非托管渲染层与指针事件模块）。共享的业务逻辑（`replacePoints`、`insertVertex`、`removeVertex`、吸附、历史事务、能力校验）保持单一实现。
- **公开接口约定**：
  - `PlotOptions` 新增可选字段 `editRenderer?: 'dom' | 'canvas'`（默认 `'dom'`），由 `Plot` 构造函数透传至 `PlotEdit`。
  - `PlotEdit` 新增可读可写访问器 `controlPointRenderer: 'dom' | 'canvas'`（默认 `'dom'`），以及可读可写样式属性 `controlPointStyle?: PlotControlPointStyle`（修改时若处于 `'canvas'` 激活态，触发 `layer.changed()` 重绘）。
  - `PlotControlPointStyle` 定义并导出于 `packages/ol-plot/src/types.ts` 与 `src/index.ts`，首期采用 12 字段扁平接口，缺省值对齐现有 `base.less`：

```ts
export interface PlotControlPointStyle {
  /** 控制点圆半径（CSS px），默认 5（对齐 base.less 10px 直径） */
  radius?: number;
  /** 控制点填充色，默认 'rgba(255, 255, 255, 0.6)' */
  fill?: string;
  /** 控制点描边色，默认 '#000000' */
  stroke?: string;
  /** 控制点描边宽度（CSS px），默认 1 */
  strokeWidth?: number;
  /** 控制点悬停填充色，默认 '#1b9de8' */
  hoverFill?: string;
  /** 锁定顶点填充色，默认 '#94a3b8' */
  lockedFill?: string;
  /** 中点 '+' 手柄圆半径（CSS px），默认 11（对齐 .ol-plot-midpoint 22px 直径） */
  midpointRadius?: number;
  /** 中点手柄填充色，默认 '#ffffff' */
  midpointFill?: string;
  /** 中点手柄描边及 '+' 符号颜色，默认 '#143ca3' */
  midpointStroke?: string;
  /** 顶点序号文字颜色，默认 '#143ca3' */
  labelColor?: string;
  /** 顶点序号背景色，默认 '#ffffff' */
  labelBackground?: string;
  /** 顶点序号字体（Canvas font 语法），默认 '12px sans-serif' */
  labelFont?: string;
}
```

  - `PlotEdit` 构造函数新增可选第三参数 `options?: { controlPointRenderer?: 'dom' | 'canvas'; controlPointStyle?: PlotControlPointStyle }`；既有 `new PlotEdit(map)` 与 `new PlotEdit(map, plot)` 调用不受影响，默认 `'dom'`。
  - `PlotEdit` 必须覆写 `disposeInternal()`，依次执行 `deactivate()` 与 `releaseAll(owner)`，保证独立使用者只调用 `dispose()` 也不会遗留租约、图层或监听。

### TD-5：Canvas 控制点采用非托管、无 source 的自定义渲染 `Layer`

- **决策**：`'canvas'` 模式创建 `new Layer({ render })`，通过 `layer.setMap(map)` 以非托管方式挂载，`render(frameState)` 在一张自建 `<canvas>` 上绘制控制点、悬停态、锁定态、中点 `+` 与顶点序号。
- **render 返回元素的约束**：
  - 返回一个**裸 `<canvas>` 元素**（不包裹容器），`class` 设为 `ol-plot-edit-layer`，不得包含 `ol-layer`。
  - 绝对定位铺满视口，`pointer-events: none`。
  - 按 `frameState.size × frameState.pixelRatio` 设置位图尺寸，使用 `frameState.coordinateToPixelTransform` 计算 CSS 像素位置后再乘以 `pixelRatio` 绘制，以兼容旋转视图与高 DPR。
- **OpenLayers 源码依据（6.15.0 与 10.9.0 一致）**：
  - **拾取**：`Layer` 的 `createRenderer()` 默认返回 `null`，自定义 `render` 图层 `hasRenderer()` 为 `false` 且 `getSource()` 为 `null`。`renderer/Map.js` 的 `forEachFeatureAtCoordinate` 要求 `layer.hasRenderer()` 且 `layerRenderer && source`，因此该图层被跳过。对比 `ol/interaction/Modify` 使用的非托管 `VectorLayer`：它有 source，未传 `layerFilter` 时会被宿主 `forEachFeatureAtPixel(pixel, f => f)` 命中（回调中 `layer` 为 `null`），会破坏宿主按 `f?.get('isPlot')` 判定的业务代码。
  - **渲染**：Composite 渲染器对 `getSourceState()` 为 `'undefined'` 的图层照常调用 `layer.render(frameState, previousElement)`。非托管图层在 `zIndex` 未设置时取 `Infinity`，位于托管图层之上。
  - **导出**：`exportMap` 只扫描 `.ol-layer canvas, canvas.ol-layer`。能规避导出，靠的是返回元素本身既不带 `ol-layer` 也不在 `.ol-layer` 内；`className` 构造选项只被内置画布渲染器使用，自定义 `render` 时不会作用于返回元素，不能依赖。
  - **画布复用**：内置 `CanvasLayerRenderer.useContainer` 只会复用 `className` 相同且首个子元素为 canvas 的前一元素。裸 canvas 没有子元素、类名也不同，因此不会被其后的其他非托管图层复用，避免它们画进不可导出的编辑画布。
  - **已知边界**：OL 10 支持以 `HTMLCanvasElement` 作为地图 target，此时 Composite 会把全部子元素合成到 target canvas，编辑控制点会出现在宿主对该 canvas 的直接截图中。`exportMap` 不受影响，作为已知限制写入文档。
- **同步机制**：
  - `render` 每帧直接读取 `activePlot.getGeometry()` 当前控制点、`lockedVertices`、`vertexTools`、悬停目标与样式，不缓存几何。
  - 几何变更（含 `setGeometry` 替换）会经 `VectorSource` 的 feature `change` 监听触发 source → layer → `map.render()`，编辑层在同一帧重绘，无需监听 geometry。
  - 以下不会触发重绘的状态变化必须调用 `layer.changed()`（非托管图层的 `change` 经 `setMap` 监听转为 `map.render()`）：悬停目标变化、`vertexTools` / `controlPointStyle` 变化，以及 `activePlot` 的 `'propertychange'`（用于 `lockedVertices`，防御要素不在 source 中的情况）。
  - 取消激活时 `layer.setMap(null)` 并解除全部监听。

### TD-6：Canvas 交互的命中、防穿透与事件接入

- **命中算法**：用 `map.getPixelFromCoordinate` 把控制点与边中点投影到屏幕像素（自动兼容旋转与任意投影），做 `O(N)` 像素距离判定，优先级为 **控制点 > 中点（`vertexTools && editableVertices`）> 要素主体**。主体判定沿用 `'dom'` 模式语义：`map.forEachFeatureAtPixel(pixel, f => f) === activePlot` 且 `capabilities.draggable !== false`。
- **命中半径**：按 `originalEvent.pointerType` 分档，鼠标命中半径不得小于 `'dom'` 模式对应元素的视觉半径。
  - 鼠标：控制点 `9px`（DOM 为 10px 圆点），中点 `11px`（DOM 为 22px 按钮）。
  - 触控/笔：统一 `18px`，对齐 `editor.css` 中 `@media (pointer: coarse)` 对控制点 `inset: -12px` 的扩展（约 17px）。
- **悬停光标**：`'canvas'` 模式下通过 `setCursor` 设置容器光标，与 `'dom'` 模式元素 CSS 对齐：控制点 `move`、中点 `pointer`、可拖拽主体 `move`、无命中时清除。仅在命中目标变化时调用 `setCursor` 与 `layer.changed()`。
- **防穿透（OpenLayers 源码依据，6.15.0 / 7.5.2 / 10.9.0 一致）**：
  - `MapBrowserEventHandler.handlePointerUp_` 仅在 `emulateClicks_ && !newEvent.defaultPrevented && !dragging_` 时合成 `click` / `singleclick` / `dblclick`。
  - 命中序列以拖拽结束时，`dragging_` 为真，OL 不会派发 click。
  - 轻点结束时，在该 `pointerup` 的 `MapBrowserEvent` 上调用 `preventDefault()`，从而阻止后续 click 族事件，避免触发 `DoubleClickZoom`、`editControl` 的空白点击清空或宿主取消选中。
- **`pointercancel` 映射**：OL 将视口上的 `pointercancel` 交给 `handlePointerUp_`，以 `POINTERUP` 类型派发，`originalEvent.type === 'pointercancel'`。实现必须据此按“取消”处理：提交事务、结束序列，不得视为轻点（不插点、不计入双击）。
- **双击删点**：由于轻点已抑制 OL 合成的 `dblclick`，改为在轻点结束时记录 `{ index, time, pixel }`。在 `vertexTools && editableVertices` 条件下，若 300ms 内、像素位移 ≤ 6px 再次轻点同一控制点，执行 `removeVertex(index)`。
- **右键菜单**：在地图 `viewport` 上监听原生 `contextmenu`，`hitTest` 命中控制点时阻止默认行为与冒泡；满足 `vertexTools && editableVertices` 时复用既有 `.ol-plot-vertex-menu` DOM 浮层。
- **事件接入层（采用 map 浏览器事件监听，OQ-1 已确认）**：
  - 在 `map.on('pointerdown' | 'pointerdrag' | 'pointerup' | 'pointermove')` 上实现完整交互序列，不向 `map.getInteractions()` 增删任何交互。
  - **截断机制**：OL `Map.handleMapBrowserEvent` 先执行 `this.dispatchEvent(mapBrowserEvent)`，返回 `false` 时**跳过全部 Interaction**；`Target.dispatchEvent` 在监听器返回 `false` 或 `propagationStopped` 时停止并返回 `false`。
  - **按下与序列内事件**：命中 `pointerdown` 时监听器 `return false`（不调用 `stopPropagation()`，避免同时阻断原生事件冒泡而影响宿主在 `document` 上的监听），使宿主任何 Interaction（包括 `PlotEdit` 激活后才追加的 `DragPan`）都看不到该次按下。序列内的 `pointerdrag` / `pointerup` 同样 `return false`；`pointerdrag` 上调用 `originalEvent.preventDefault()`，配合 OL `MapBrowserEventHandler.handleTouchMove_` 阻止触屏页面滚动。
  - **多指判定**：使用 `MapBrowserEvent.activePointers`（OL 6.15 起存在）。按下时 `activePointers.length > 1` 直接放行；拖拽序列进行中再次收到 `pointerdown` 且 `activePointers.length > 1` 时，立即提交并结束当前拖拽、归还租约并放行。
  - **状态控制与兼容性**：序列状态完全由 SDK 持有，`blur` 或丢失的 `pointerup` 可直接复位；不改动 `map.getInteractions()`，完整保留 [核心 API](/sdk/core-api)“不改变 Interaction 集合顺序”的承诺。
  - **已知边界**：`PlotEdit` 激活之后才注册的宿主 `map.on('pointerdown')` 监听器，不会收到命中控制点/中点/主体的按下事件（需写入 [核心 API](/sdk/core-api)）。
  - **已排除方案（内部 `PointerInteraction`）**：未采用激活时 `addInteraction` 的方案，原因包括：(1) 只能截断排在其下方的交互，宿主在其后追加的 `DragPan`（`stopDown: FALSE`）会与控制点拖拽同时启动；(2) 若在 `handleDownEvent` 中禁用该 `DragPan` 属于手势中途失活，会遗留陈旧 `targetPointers`；(3) 丢失抬起事件时内部 `handlingDownUpSequence` 无法经公共 API 复位；(4) 会使激活期间交互集合长度临时 +1。

### TD-7：租约获取时机与 Canvas 模式下的 `DragPan`

- **约束**：任何借用方都必须在宿主 Interaction 看到某次 `pointerdown` **之前**完成租约获取；不得在宿主交互已进入按下序列后再禁用它。
  - `'dom'` 模式主体拖拽：在 map `pointerdown` 监听中获取，符合约束（map 监听先于 Interaction 执行）。
  - `'dom'` 模式控制点拖拽：事件发生在 stopEvent Overlay 元素上，不进入地图交互，现状不借用 `DragPan`，保持不变。
  - `PlotDraw`：在 `activate` 时获取，符合约束。
  - `PlotTextBox`：在 Overlay 元素上的拖拽计时结束后获取，事件不进入地图交互，符合约束。
  - `'canvas'` 模式：在命中的 map `pointerdown` 监听中借用 `'dragPan'`，并于序列结束或兜底触发时归还；与 `'dom'` 模式主体拖拽保持一致，并满足既有“拖拽期间 `dragPan.getActive() === false`”的外部可观察约定。

### TD-8：Canvas 拖拽序列的终止兜底

- **依据**：OL `Map.handleMapBrowserEvent` 遇到 `originalEvent.target` 位于 `overlayContainerStopEvent_` 内的事件时直接返回，不派发 map 监听，也不派发 Interaction（6.15.0 与 10.9.0 一致）。拖拽中若抬起发生在 `editControl` 手柄、文本框或其他 stopEvent Overlay 上，序列收不到 `pointerup`。
- **决策**：序列开始时在 `window` 上以捕获阶段注册 `pointerup`、`pointercancel` 与 `blur` 兜底监听，与 `'dom'` 模式主体拖拽现状一致；任一触发即提交事务、归还租约、清除悬停光标并复位序列状态。与 map `pointerup` 重复触发时必须幂等。

### TD-9：Canvas 无障碍策略采用子方案 2-A

- **决策**：`'canvas'` 模式专注鼠标与触控交互，不构建控制点/中点虚拟 Tab 焦点代理 DOM。右键删除菜单 `.ol-plot-vertex-menu` 与 `editControl` 旋转/缩放/中心点继续保留原生 DOM 按钮与键盘焦点支持。需要逐顶点/中点 Tab 聚焦的场景使用保留的 `'dom'` 模式。
- **依据**：改动面和影响面最小，零快捷键冲突（不与 `workflow` 方向键整体微调、`Delete` 删要素及 `editControl` 中心点微调竞争键盘焦点），且无额外 DOM 生命周期与 GC 风险。

### TD-10：既有方法名兼容与单测接缝

- **决策**：Phase 1 保留以下方法名作为委托 `InteractionLease` 的薄封装，语义保持幂等，使既有单测无需改动：
  - `PlotEdit` 私有方法 `disableMapDragPan` / `enableMapDragPan` / `plotMouseOverOutHandler` / `plotMouseDownHandler`；
  - `PlotTextBox` 公开方法 `disableMapDragPan` / `enableMapDragPan`；
  - `PlotDraw` 私有方法 `deactiveMapTools` / `activateMapTools` / `scheduleMapToolsRestore`。
- **依据**：`interaction.test.ts` 直接调用上述 `PlotEdit` 私有方法（例如按下后再次调用 `disableMapDragPan`），要求同一借用方重复借用不重复计数；`PlotTextBox` 的两个方法是公开成员，删除属于破坏性变更。后续迁移测试到公共接缝属于独立任务。

### TD-11：构建体积门禁策略调整

- **现状实测**（以本地 `packages/ol-plot/dist` 为准，正式数值以实施时重新构建为准）：

| 产物 | gzip 实测 | 预算 | 余量 |
| --- | --- | --- | --- |
| `ol-plot.es.js` | 52,056 B | 53,000 B | 944 B |
| `ol-plot.js` | 53,129 B | 55,000 B | 1,871 B |
| `core.mjs` | 47,836 B | 49,000 B | 1,164 B |

- **决策（OQ-4 已确认）**：在 `scripts/check-sdk.cjs` 中**暂移除**各构建产物的 gzip 字节上限断言，保留文件存在校验与 gzip 字节数日志输出以供观测；**严格保留**核心包隔离正则断言（`ol-plot/core` 产物不得包含 `ol-plot-selection-frame` 或 `polygon-clipping`）。实施时同步更新 [开发验证清单](/development/verification) 中对 `check-sdk.cjs` 的说明。

### Cross-Document Consistency & Conflict Audit

经交叉核对现有规范文档、代码实现与本次决策，各冲突与缺口的处理状态如下：

1. **冲突 1 — [核心 API](/sdk/core-api)“不改变 Interaction 集合顺序”**：**已消除**。OQ-1 选定 map 事件监听方案，`'dom'` 与 `'canvas'` 均不增删 `map.getInteractions()`，完整满足既有承诺。
2. **冲突 2 — [OpenLayers 兼容实现规范](/development/openlayers-compatibility) 禁止高版本独占导入 vs OL 8+ `DblClickDragZoom`**：**已解决**。OQ-2 选定仅覆盖标准 `DoubleClickZoom`，无高版本独占依赖。
3. **冲突 3 — [开发验证清单](/development/verification) / `scripts/check-sdk.cjs` 固定 gzip 预算 vs 双渲染器增量**：**已解决**。OQ-4 决定暂不限制 gzip 体积，实施时移除 `scripts/check-sdk.cjs` 的字节上限断言并同步更新 [开发验证清单](/development/verification)。
4. **冲突 4 — r1 的撤销/重做同步要求 vs `PlotStore` 回放前退出编辑**：**已解决**。OQ-7 选定维持现状（回放前退出编辑），不引入历史行为变更。
5. **冲突 5 — [OpenLayers 兼容实现规范](/development/openlayers-compatibility) 第 1 条“查找目标 Interaction”为单数表述 vs FR-2 全量匹配**：**实施期同步**。Phase 1 实施时同步把该条更新为“全部匹配实例，按实例记录与恢复”，并补充宿主修改与延迟窗口语义。
6. **缺口 1 — 仓库缺失 `GLOSSARY.md` 与 ADR**：后续如建立领域词汇表，应沉淀 `InteractionLease`、控制点渲染模式（`dom`/`canvas`）与非托管渲染层等术语。
7. **缺口 2 — `playground/studio` 未登记在 `AGENTS.md` 与 [Demo 与文档站规范](/development/demos) 中**：实施 Phase 2 时视需要统一补齐。

---

## Constraints

- **C-1（OpenLayers 版本兼容）**：必须兼容 `ol >= 6.15.0 < 11`，且在 CI 矩阵的全部 7 个代表版本（`6.15.0`、`6.15.1`、`7.5.2`、`8.2.0`、`9.2.4`、`10.9.0`、`10.11.0`）上通过类型检查与兼容测试；不得无保护地依赖 OL 6.15 之后新增的 API 或内部私有字段。
- **C-2（外部化运行时）**：SDK 构建必须继续将 `ol` 及所有 `ol/*` 子路径 externalize，绝不打包第二份 OpenLayers 运行时。
- **C-3（公共 API 与别名兼容）**：保留全部既有导出与废弃别名（如 `active`、`disActive`）以及 TD-10 所列方法名；不破坏直接调用 `new PlotEdit(map)` 或直接访问 `plot.plotDraw` / `plot.plotEdit` 的既有业务代码。
- **C-4（宿主交互所有权合约）**：遵守 [OpenLayers 兼容实现规范](/development/openlayers-compatibility) 中的 Interaction 所有权规则（含 `dblclick` 延迟恢复与再激活前取消挂起恢复），以及 TD-7 的租约获取时机约束。
- **C-5（资源释放与零泄漏）**：完成、取消、`deactivate()`、`dispose()` 及 `plot.destroy()` 必须成对释放所有非托管图层、监听、Overlay、DOM 浮层、`window` 兜底监听与定时器（已挂起的租约延迟恢复除外，它必须执行完毕）。在 1000 次地图与 `Plot` 创建/编辑/销毁循环并强制 GC 后，残留 `Plot` 实例数必须为 `0`。
- **C-6（几何与序列化不变量）**：`getFeatures()` → `addFeatures()` 以及 `exportScene()` → `importScene()` 往返一致性不受影响；所有控制点编辑仍基于原始控制点（`points`）触发几何生成。
- **C-7（核心子入口隔离）**：`ol-plot/core` 产物不得包含 `ol-plot-selection-frame` 或 `polygon-clipping`。
- **C-8（Demo 交互与响应式基线）**：桌面端、768px 平板与 375px 窄屏均无横向溢出；切换渲染模式或 UI 面板不得意外改变地图中心、缩放或分辨率；所有原生控件保持可见焦点与禁用态。

---

## Acceptance Criteria

### Phase 1：`InteractionLease` 与光标所有权

- **AC-1（单模块无损借用与还原）**：宿主地图 `DragPan` 与 `DoubleClickZoom` 初始分别为 `true` 或 `false`。`PlotDraw`、`PlotEdit`、`PlotTextBox` 进入借用期时对应交互为 `false`；退出、取消、`window.blur`、`deactivate()`、`dispose()` 或 `destroy()` 后精确还原为初始值（原本 `false` 的保持 `false`）。
- **AC-2（多模块并发与跨实例无覆盖）**：
  - 同一 `Map` 上，借用方 A 先借用 `DragPan`（宿主原为 `true`），借用方 B（同 `Map` 的第二个 `Plot` 实例或 `PlotTextBox`）再借用；A 释放时 `DragPan` 仍为 `false`，B 也释放后恢复为 `true`。
  - 用两份独立加载的 `InteractionLease` 模块实例（模拟两份 SDK 副本，例如 `vi.resetModules()` 后重复导入）对同一 `Map` 执行上述流程，结果相同。
- **AC-3（多同类交互全量覆盖与集合增删）**：
  - 宿主 `Map` 注册 2 个 `DragPan`（一开一关），借用期间两者均为 `false`，释放后精准还原为一开一关。
  - 租约期间宿主新增一个 `active` 为 `true` 的 `DragPan`：它立即变为 `false`，释放后恢复为 `true`。
  - 租约期间宿主移除一个已纳入的 `DragPan`：它立即还原为借用前的值。
- **AC-4（宿主外部修改不被覆写）**：
  - 持有 `DragPan` 租约期间（原为 `true`），宿主调用 `dragPan.setActive(false)`，释放全部租约后 `DragPan` 保持 `false`。
  - 持有 `DragPan` 租约期间（原为 `false`），宿主调用 `dragPan.setActive(true)`，`DragPan` 立即回到 `false`；释放全部租约后为 `true`。
- **AC-5（双击延迟恢复与再借用取消）**：
  - 折线/多边形通过 `dblclick` 完成绘制时，当前事件栈内 `DoubleClickZoom` 仍为 `false`（地图缩放层级不变），下一宏任务后恢复原值。
  - 若在恢复定时器触发前，任一借用方再次借用 `DoubleClickZoom`：原定时器被取消，交互保持 `false`，该借用方最终释放后恢复为**最初**的宿主值。
  - 挂起恢复期间调用 `plot.destroy()`，恢复仍在下一宏任务执行。
- **AC-6（光标所有权正确还原）**：
  - 宿主容器初始光标为 `'grab'`，依次经历 `PlotDraw` 激活（`'crosshair'`）、`PlotEdit` 悬停（`'move'`）后，按任意顺序退出，过程中容器始终显示仍持有光标的最近登记者的值，最终还原为 `'grab'`。
  - 若宿主在 SDK 持有光标期间把容器光标改为 `'wait'`，且 SDK 未再写入，则全部借用方退出后容器保持 `'wait'`。

### Phase 2：`PlotEdit` 双渲染模式与矢量控制点

- **AC-7（默认 `'dom'` 零回归）**：不传 `editRenderer` 时 `plot.plotEdit.controlPointRenderer === 'dom'`。既有全部单元测试（含 `interaction.test.ts` 中对 TD-10 所列私有方法的调用）、`scripts/browser-smoke.cjs`、`scripts/playground-view.cjs`、`scripts/view-regression.cjs` 与 `scripts/browser-quality.cjs` **不做任何修改**即可全部通过。
- **AC-8（`'canvas'` 渲染与运行时切换）**：
  - 设置 `editRenderer: 'canvas'`，或运行时 `plot.plotEdit.controlPointRenderer = 'canvas'` 并激活要素后，不产生 `.plot-helper-control-point-div` 或 `.ol-plot-midpoint` DOM 节点；视口内存在 `canvas.ol-plot-edit-layer`，且在控制点（及 `vertexTools` 下的序号和中点 `+`）像素处有非空渲染。
  - 执行 `deactivate()` 或切换回 `'dom'` 后，编辑画布与全部监听被移除。
  - 拖拽进行中切换渲染模式时，当前拖拽先提交为一条历史记录，编辑要素保持激活。
- **AC-9（`'canvas'` 拖拽、吸附、锁定与历史事务一致）**：
  - 拖拽非锁定控制点：几何实时更新，支持 `plotEdit.snap` 吸附，一次拖放构成一条可撤销历史记录。
  - 拖动 `lockedVertices` 中的控制点：几何不变。
  - 拖拽要素主体可整体平移；`capabilities.draggable === false` 时禁止拖动。
  - 拖拽中途触发以下任一事件时，正确提交历史、恢复 `DragPan`，下一次按下控制点可正常开始新拖拽：`window.blur`、`pointercancel`、在 `editControl` 手柄等 stopEvent Overlay 上抬起。
- **AC-10（`'canvas'` 模式 `vertexTools` 交互一致）**：开启 `vertexTools` 编辑折线/多边形时：
  - 轻点边中点 `+`：顶点数 +1，`lockedVertices` 索引同步平移；在中点上按下并拖动：顶点数不变，底图不平移。
  - 300ms 内双击同一非锁定控制点（且顶点数大于 `minimumPoints`）：顶点数 -1，地图不发生缩放。
  - 右键点击控制点弹出 `.ol-plot-vertex-menu`，点击删除生效；达到 `minimumPoints` 或该顶点被锁定时按钮为禁用态；按 `Esc` 或失焦自动移除菜单。
  - 未开启 `vertexTools` 时右键控制点不出现浏览器默认菜单。
- **AC-11（`'canvas'` 零事件穿透与零宿主污染）**：
  - 单击控制点或中点时，宿主监听的 `map.on('click')`、`map.on('singleclick')` 与 `map.on('dblclick')` 均不触发；挂载 `editControl` 时当前选中不被清空。
  - 激活 `'canvas'` 编辑期间，`map.getLayers()` 长度不增加。
  - 对控制点像素调用未传 `layerFilter` 的 `map.forEachFeatureAtPixel(pixel, f => f)`，不返回任何内部辅助要素（返回值与 `'dom'` 模式一致）。
  - 编辑激活状态下执行 `exportMap(map)`，导出图像不包含编辑控制点。
- **AC-12（触控热区与多指放行）**：
  - 在控制点中心偏移 `14px` 处触摸按下并拖动，可命中并拖动该控制点。
  - 双指同时按下拖动时 `PlotEdit` 不截断事件，底图双指缩放可用。
  - 单指拖动控制点过程中加入第二指：当前拖拽立即提交结束，几何不再随手指变化。
- **AC-13（外部更新实时同步）**：激活 `'canvas'` 编辑期间，调用 `setControlPoints()`、`insertVertex()`、`removeVertex()`、`rotate()`、`scale()`、`store.update(id, { lockedVertices })` 或修改 `plotEdit.controlPointStyle` / `plotEdit.vertexTools` 后，Canvas 控制点位置与外观在下一帧自动更新。撤销/重做按既有行为先退出编辑，不在本条同步范围内。
- **AC-14（后加交互不干扰与交互集合不变）**：激活 `'canvas'` 编辑期间，`map.getInteractions()` 长度与元素顺序不变；`PlotEdit` 激活后宿主再 `addInteraction(new DragPan())`，拖拽控制点时底图不平移、控制点正常移动。
- **AC-15（`playground/studio` 渲染器切换与响应式基线）**：`playground/studio` 提供 `Canvas / DOM` 控制点渲染器切换控件，默认选中 `'canvas'`；编辑态下切换不会改变地图中心、缩放或分辨率；在桌面、768px 平板与 375px 窄屏无横向溢出，控件具备可见焦点与禁用态。

### 兼容性、质量门禁与 Demo 验收

- **AC-16（全量门禁与 0 泄漏）**：
  - `pnpm lint`、`pnpm type-check`、`pnpm test`、`node scripts/check-sdk.cjs`（产物存在、核心包隔离正则通过，不再受 gzip 字节上限拦截）、严格消费端 `tsc`、`pnpm docs:build` 及各 playground 构建全部通过。
  - 浏览器质量测试在 `EPSG:3857`（DPR 1）与 `EPSG:4326`（旋转 `0.5 rad`，DPR 2）下，以及 `'canvas'` 模式的 1000 次创建/编辑/销毁循环后，残留 `Plot` 实例为 `0`，且无遗留图层、DOM 节点或 `window` 监听。
- **AC-17（OpenLayers 代表版本矩阵验证）**：在 OL `6.15.0`、`6.15.1`、`7.5.2`、`8.2.0`、`9.2.4`、`10.9.0`、`10.11.0` 七个代表版本上 `type-check` 与 `test:compat` 全部通过；在 OL 6.15 与 OL 10 浏览器实测 `'canvas'` 渲染与交互一致。

---

## Testing Decisions

### Testing Philosophy

- **只测试外部可观察行为，不绑定内部私有实现**：新增测试通过 `Plot`、`PlotDraw`、`PlotEdit`、宿主 OpenLayers `Map`、真实 `Interaction` 状态及浏览器指针/触摸事件验证行为，避免断言内部变量名或私有辅助函数调用次数。既有私有方法调用按 TD-10 保持兼容，不新增此类调用。
- **优先复用既有最高层级测试接缝**：能在公共 SDK 入口或真实 Chromium + OpenLayers 地图中验证的交互行为，优先做端到端断言。

### Testing Seams

| 接缝层级（由高到低） | 测试接缝 | 覆盖目标 | 是否既有接缝 |
| --- | --- | --- | --- |
| 1（最高，真实浏览器） | Playwright + 真实 OL `Map` + 构建后的 `ol-plot`（`browser-smoke.cjs`、`view-regression.cjs`、`playground-view.cjs`、`browser-quality.cjs`、`browser-umd.cjs` 及新增 Canvas 编辑用例） | Canvas 控制点视觉渲染、1px 坐标精度、旋转视图与高 DPR、触控热区、多指中途加入、双击删点防缩放、右键菜单、stopEvent Overlay 上抬起的兜底、`forEachFeatureAtPixel` 与 `exportMap` 非污染、1000 次循环 0 泄漏 | 是（复用并扩展） |
| 2（跨版本兼容门禁） | CI `openlayers-compat` 矩阵（`6.15.0`–`10.11.0`）+ `test:compat` + `browser-parity.cjs` | 自定义 `render` 的非托管 `Layer`、map 事件派发顺序与 `return false` 截断、`defaultPrevented` 抑制 click、`pointercancel` 映射、`change:active` 与 `Collection` 事件在 5 个 OL 主版本上的一致性 | 是（复用） |
| 3（包契约与消费端检查） | `scripts/check-sdk.cjs` + 严格消费端 `tsc` | 公开类型导出（`PlotOptions.editRenderer`、`PlotControlPointStyle` 等）、产物存在与 gzip 观测输出、核心包隔离红线 | 是（复用） |
| 4（SDK 集成单测） | Vitest + `Plot` / `PlotDraw` / `PlotEdit` / `PlotTextBox` + 真实 OL `Collection` / `DragPan` / `DoubleClickZoom` | `InteractionLease` 并发引用计数、跨模块实例共享、宿主外部 `setActive(true/false)`、集合增删、延迟恢复取消与快照沿用、光标所有权与宿主接管；`PlotEdit` 模式切换、命中优先级、锁定顶点、click 抑制与历史事务 | 是（复用 `interaction.test.ts` 的 mock Map 模式） |

### Test Scope by Module

1. **`InteractionLease`**（通过 `PlotDraw`、`PlotEdit`、`PlotTextBox` 与独立契约单测共同验证）：
   - 双模块 / 双 `Plot` 实例 / 双模块副本在同一 `Map` 上并发借用与错序释放；
   - 多 `DragPan` / `DoubleClickZoom` 实例混合初始态；租约期间新增、移除交互；
   - 租约期间宿主主动 `setActive(false)` / `setActive(true)`；
   - `defer: true` 延迟恢复、中途重新 `acquire` 取消并沿用快照、挂起期间销毁；
   - 光标多借用方叠加、任意顺序释放与宿主接管；
   - 轻量 Mock `Map`（`Object.create(Map.prototype)`、缺少 `getTargetElement`、交互未绑定 `getMap()`）的容错性。
2. **`PlotEdit` 双渲染器与 Canvas 矢量控制点**：
   - 默认 `'dom'` 全量兼容验证；
   - 运行时 `'dom' ↔ 'canvas'` 切换（含拖拽中切换）及清理验证；
   - 命中优先级（控制点 > 中点 > 主体）与鼠标/触控半径、旋转视图坐标换算；
   - 控制点拖拽（含吸附、锁定顶点、`blur` / `pointercancel` / stopEvent Overlay 抬起收尾）、主体拖拽、中点轻点与按下拖动、双击删点、右键菜单、非主按钮放行、多指放行与中途加入；
   - 外部 `setControlPoints` / `insertVertex` / `removeVertex` / `rotate` / `scale` / `lockedVertices` 更新后的重绘；
   - `map.getLayers()`、`map.forEachFeatureAtPixel()` 与 `exportMap()` 非污染断言；
   - `browser-quality.cjs` 风格的 1000 次循环 GC 零残留检验。

### Prior Art in Repository

- 单元测试先例：`packages/ol-plot/src/__tests__/interaction.test.ts`（覆盖 `PlotDraw` `DoubleClickZoom` 延迟恢复、`PlotEdit` `DragPan` 与光标恢复、`PlotStore` 事务与绘制取消；使用 `Object.create(Map.prototype)` 构造 mock Map 与真实 `Collection` / `DragPan`）。
- 浏览器冒烟与交互回归先例：`scripts/browser-smoke.cjs`（CDP 触摸事件拖拽控制点）、`scripts/view-regression.cjs`（中点插点、顶点拖拽吸附、右键删除菜单、双击缩放不被破坏）、`scripts/playground-view.cjs`（控制点 1px 位置偏差校验）。
- 内存与高 DPR / 旋转视图先例：`scripts/browser-quality.cjs`（3857/DPR1 与 4326/旋转 0.5/DPR2 截图回归 + CDP 1000 次循环 `Runtime.queryObjects` 检查 0 残留 `Plot`）。
- 构建与消费端先例：`scripts/check-sdk.cjs` 与 CI 严格 `tsc` 消费检查。

---

## Implementation Notes

> 本节仅作为后续实施阶段的参考备忘，不构成功能需求或接口规范。

1. **分期推进顺序**：
   - 先完整实施并验证 **Phase 1（`InteractionLease` + 光标所有权）**，确保既有全部测试与浏览器脚本全绿；同步更新 [OpenLayers 兼容实现规范](/development/openlayers-compatibility) 的 Interaction 所有权条目（冲突 5）。
   - 再在其之上实施 **Phase 2（`PlotEdit` 双渲染器 + Canvas 矢量控制点 + `playground/studio` 切换控件 + `check-sdk.cjs` 解除体积上限并同步更新验证清单）**。
2. **Phase 1 迁移要点**：
   - `PlotDraw` 现状在 `activate` 时禁用 `DoubleClickZoom`（`drawMethod` 为 `drag`/`auto` 时还禁用 `DragPan`），`dblclick` 完成时延迟恢复两者；迁移后改为 `acquire(owner, 'doubleClickZoom')`（`drag`/`auto` 时为 `['doubleClickZoom', 'dragPan']`）；`dblclick` 完成用 `release(owner, undefined, { defer: true })`，取消与非双击完成路径沿用现有 `resetDrawingState(deferMapToolsRestore)` 的判定选择是否延迟。
   - `PlotEdit` 主体拖拽在 map `pointerdown` 中借用、`pointerup` / `window pointerup` / `blur` 中归还；`deactivate()` 时 `releaseAll`。
   - `PlotTextBox` 必须保存借用时的 `Map` 引用，在 `setMap(null)` 或销毁时用该引用 `releaseAll`。
3. **OpenLayers 版本与类型实测重点**：
   - 在 `ol@6.15.0` 上验证 `new Layer({ render })` 的 `frameState.coordinateToPixelTransform`、`frameState.pixelRatio`、`frameState.size` 与旋转视图下的绘制变换，确保与 OL 10 一致。
   - 在全部代表版本上验证：map 监听器 `return false` 可截断 Interaction；`pointerup` 上 `preventDefault()` 可抑制 click 族事件；`pointercancel` 以 `POINTERUP` 派发；`MapBrowserEvent.activePointers` 可用于多指判定。上述行为已在 6.15.0、7.5.2、10.9.0 源码中核实，8.2.0、9.2.4 需随 CI 实测。
   - OL 6.15–10 的 `MapBrowserEventType.Types` 未包含 `'pointerdown'` / `'pointerup'`，但 `Observable` 监听器返回类型为 `unknown`；注册监听沿用现有 `PlotEdit.ts` 的类型处理方式，返回 `false` 无需额外断言。
4. **属性动态更新同步**：`'canvas'` 模式下监听 `activePlot` 的 `'propertychange'` 并调用 `layer.changed()`；`vertexTools` 当前是普通字段，运行时切换后如需即时重绘，改为访问器（对 `'dom'` 模式在激活态切换时调用 `rebuild()`，对 `'canvas'` 模式调用 `layer.changed()`）并保持字段读写兼容；`controlPointStyle` 同理，在 `'canvas'` 激活态赋值时调用 `layer.changed()`。
5. **文档与示例同步**：实施完成后按 `AGENTS.md` 完成清单同步更新 [核心 API](/sdk/core-api)（补充 `editRenderer`、`controlPointRenderer`、`controlPointStyle`，以及 TD-6 的“后注册 map `pointerdown` 监听不接收控制点按下”与 TD-5 的 canvas target 已知限制）、[OpenLayers 兼容实现规范](/development/openlayers-compatibility)（冲突 5）与 [开发验证清单](/development/verification)（`check-sdk.cjs` 暂不限制 gzip 体积上限），并在 `playground/studio` 验证实际交互。

---

## Decision Log & Deferred Questions

### 已确认决策

| 编号 | 议题 | 最终决策 | 关键理由 |
| --- | --- | --- | --- |
| **OQ-1** | `'canvas'` 模式事件接入层 | **方案 B**：map 浏览器事件监听 + `return false` 截断 + `InteractionLease` | 截断所有宿主交互（含后加交互）、序列状态可完全复位、与 `'dom'` 主体拖拽一致、不改动 `map.getInteractions()` |
| **OQ-2** | `'doubleClickZoom'` 是否纳入 `DblClickDragZoom` | **方案 A**：仅覆盖标准 `DoubleClickZoom` | 行为跨 OL 6.15–10 确定一致，避免 UMD/压缩下不可靠的类名识别 |
| **OQ-3** | `PlotControlPointStyle` 公开字段与默认值 | **确认**：采用 TD-4 所列 12 字段扁平接口，默认值对齐 `base.less` | 最小稳定配置集，覆盖控制点、悬停、锁定、中点与序号角标全部视觉要素 |
| **OQ-4** | `scripts/check-sdk.cjs` 体积门禁处理 | **暂不限制体积**（移除 gzip 字节上限断言，保留产物存在与体积输出及核心包隔离正则检查） | 当前演进期避免硬性字节上限阻塞双渲染器落地，同时守住 `ol-plot/core` 依赖隔离红线 |
| **OQ-5** | `playground/studio` 接入形态 | **方案 B**：提供 `Canvas / DOM` 渲染器切换开关，默认选中 `Canvas` | 便于真机默认验证 Canvas 模式并随时切回 DOM 对照 |
| **OQ-7** | 撤销/重做回放后是否保持编辑态 | **方案 A**：维持现状（回放前退出编辑） | 与 `PlotStore` 既有行为一致，不夹带独立的历史交互变更 |

### 暂不决策（Deferred）

| 编号 | 事项 | 说明 |
| --- | --- | --- |
| **OQ-6** | 未来将默认渲染器从 `'dom'` 切为 `'canvas'` 的节奏与迁移策略 | 本阶段暂不决策，默认保持 `'dom'`；待 `'canvas'` 模式经过实际版本真机验证后再评估切换时机、迁移说明及 4 个依赖 DOM 选择器的回归脚本改造 |

---

## References

### 项目规范文档
- `AGENTS.md`（仓库总入口、非协商合约与完成清单）
- [SDK 架构与修改边界](/development/architecture)
- [OpenLayers 兼容实现规范](/development/openlayers-compatibility)
- [核心 API](/sdk/core-api)
- [Demo 与文档站规范](/development/demos)
- [开发验证清单](/development/verification)

### 相关源码、测试与门禁文件
- 核心入口与类型：`packages/ol-plot/src/base.ts`、`packages/ol-plot/src/index.ts`、`packages/ol-plot/src/types.ts`
- 交互与编辑模块：`packages/ol-plot/src/core/PlotDraw.ts`、`packages/ol-plot/src/core/PlotEdit.ts`、`packages/ol-plot/src/core/editControl.ts`、`packages/ol-plot/src/core/touch.ts`、`packages/ol-plot/src/geometry/Text/PlotTextBox.ts`
- 历史与存储：`packages/ol-plot/src/core/PlotStore.ts`（回放前回调退出编辑）、`packages/ol-plot/src/core/PlotHistory.ts`
- 样式与导出：`packages/ol-plot/src/less/base.less`、`packages/ol-plot/src/less/edit-control.less`、`packages/ol-plot/modules/export-map.ts`
- 测试与验证脚本：`packages/ol-plot/src/__tests__/interaction.test.ts`、`scripts/check-sdk.cjs`、`scripts/browser-smoke.cjs`、`scripts/browser-quality.cjs`、`scripts/view-regression.cjs`、`scripts/playground-view.cjs`、`scripts/browser-umd.cjs`、`scripts/browser-parity.cjs`
- CI 工作流：`.github/workflows/ci.yml`
- Studio 接入目标：`playground/studio/src/composables/usePlotStudio.ts`

### OpenLayers 参考源码机制（`ol >= 6.15.0 < 11`，已在 6.15.0 / 7.5.2 / 10.9.0 中核实）
- `ol/Map.js`（OL 6 为 `ol/PluggableMap.js`）：`handleMapBrowserEvent` 先 `dispatchEvent`、返回 `false` 时跳过全部 Interaction；对 `overlayContainerStopEvent_` 内的事件直接返回；Interaction 逆序遍历且跳过未激活项
- `ol/events/Target.js`：`dispatchEvent` 在监听器返回 `false` 或 `propagationStopped` 时停止并返回 `false`
- `ol/MapBrowserEventHandler.js`：`handlePointerUp_` 基于 `defaultPrevented` 与 `dragging_` 抑制合成 `click`/`singleclick`/`dblclick`；`pointercancel` 由 `handlePointerUp_` 以 `POINTERUP` 派发；`emulateClicks_` 在已有活动指针时为 `false`
- `ol/MapBrowserEvent.js`：`activePointers`；`preventDefault` / `stopPropagation` 同时作用于原生事件
- `ol/interaction/Interaction.js`：`BaseObject` `'change:active'` 机制
- `ol/interaction/Pointer.js`：`stopDown`、`handlingDownUpSequence`、`getPointerCount`、拖拽时 `originalEvent.preventDefault()`
- `ol/interaction/DragPan.js`：`stopDown: FALSE`；`panning_` 与 `view.beginInteraction`/`endInteraction` 生命周期
- `ol/interaction/DoubleClickZoom.js`、`ol/interaction/DblClickDragZoom.js`（OL 8+）、`ol/interaction/defaults.js`、`ol/interaction/Modify.js`
- `ol/layer/Layer.js`：`options.render`、`createRenderer()` 返回 `null`、非托管 `setMap(map)` 与 `zIndex = Infinity`
- `ol/renderer/Composite.js`：`sourceState` 为 `'undefined'` 时照常渲染；canvas target 合成
- `ol/renderer/canvas/Layer.js`：`useContainer` 的 `className` 匹配复用规则
- `ol/renderer/Map.js`：`forEachFeatureAtCoordinate` 对无 renderer / 无 source 图层的跳过行为
- `ol/source/Vector.js`：对 feature 的 `change` 与 `propertychange` 监听
