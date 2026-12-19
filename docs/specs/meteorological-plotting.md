# Engineering Spec: 气象专业人工标绘（`ol-plot/meteorology`）

## Overview

| 项目 | 说明 |
| --- | --- |
| 状态 | **Approved（r2，经两轮 `/grill-with-docs` 审查全部 12 项决策拍板，可进入 Phase 1 实施）** |
| 适用范围 | `ol-plot` 核心 SDK 轻量泛化、独立扩展子路径 `ol-plot/meteorology`、`playground/studio` 接入及文档站 API 示例 |
| 实施阶段 | Phase 1：核心托管样式与 `params` 单一数据源 + 单部件能力拦截 + 平滑曲线与线符号引擎 + 9 类锋面/边界线；Phase 2：2 类风场方向线 + 雷暴区闭合面 + 主题规范、气象 GeoJSON 适配、Studio/文档接入与多版本验收 |
| 事实来源 | `AGENTS.md`、`GLOSSARY.md`、[ADR-0001](/adr/0001-single-layer-meteorology-subpath)、[ADR-0002](/adr/0002-managed-style-and-params-single-source)、[SDK 架构与修改边界](/development/architecture)、[OpenLayers 兼容实现规范](/development/openlayers-compatibility)、[核心 API](/sdk/core-api)、[Demo 与文档站规范](/development/demos)、[开发验证清单](/development/verification)、[InteractionLease 与 PlotEdit 矢量控制点 Spec](/specs/interaction-lease-and-canvas-control-points)，以及本轮讨论与 4 面板参考示意图 |
| 图示范围裁剪说明 | 本 Spec **仅纳入 12 类人工标绘图形**；参考图中的**降水区（Precipitation Area）**与**等风速线（Isotach）**已明确移出本期范围 |

### 修订记录（r1 → r2）

- **类型命名统一为 `PascalCase`（Q1）**：全部 12 类气象标绘类型统一采用 `PascalCase`（`ColdFront`、`WarmFront`、`StationaryFront`、`OccludedFront`、`RidgeAxis`、`TroughAxis`、`ShearLine`、`ConvergenceLine`、`SquallLine`、`JetAxis`、`Streamline`、`ThunderstormArea`），与 `ol-plot` 既有内置与扩展图形一致；`importMeteorologicalGeoJSON` 开箱兼容内置 `snake_case` 别名（Q7）。
- **核心 `params` 单一数据源与托管样式保护（Q2、Q8）**：升级核心层使 `params` 成为 `Feature` / 几何 / 撤销快照 / 序列化的单一数据源；`PlotStore.setStyle()` 拒绝静默覆盖托管样式要素；`PlotStore.copy()` 深拷贝 `params` 并重建独立托管样式（见 [ADR-0002](/adr/0002-managed-style-and-params-single-source)）。
- **单部件约束（Q3）**：12 类气象对象定义为单部件标绘，核心层通过 `capabilities.compound: false` 拦截 `appendPart` 与 `drawHole`，防止复合操作破坏气象类型与参数。
- **领域语义收敛（Q4）**：锁定静止锋 `symbolSide` 锚定暖锋红半圆侧；切变线默认对称横穿主线不挂钩 `symbolSide`/翻转；`status` 默认为纯业务元数据不隐式覆写样式；同步沉淀至 `GLOSSARY.md`。
- **标签与渲染边界拍板（Q5、Q9、Q10）**：统一独立 `Style` + 原生 `ol/style/Text`（直角背景框 + 白色 Halo + `overflow: true`，显式 `label` 优先、留空自动拼装，急流轴默认中点上移 `offsetY: -18`）；急弯最小间距下限 `Math.max(symbolSpacingPx, symbolWidth * 1.4)`；切变双虚线按固定屏幕法向偏移绘平行虚线；一键反向仅切 `flowDirection` 不反转控制点数组；雷暴区雷电按屏幕外接框面积分档（`< 1800 CSS px²` 隐去 / 中面 1 个 / 大面最多 3 个固定内部锚点 + `ctx.clip()`）。
- **交换、Demo、测试接缝与 ADR 确认（Q6、Q7、Q11、Q12）**：独立气象 GeoJSON 适配器默认附带 `properties.controlPoints`；优先接入 `playground/studio` 并同步文档站 API 示例；确认 4 层既有测试接缝并落盘 [ADR-0001](/adr/0001-single-layer-meteorology-subpath) 与 [ADR-0002](/adr/0002-managed-style-and-params-single-source)。

---

## Problem Statement

1. **现有通用标绘能力无法直接表达专业气象符号**：气象预报员在天气分析与人工修订作业中，需要手绘冷锋、暖锋、静止锋、锢囚锋、高压脊、低压槽、切变线、辐合线、飑线、急流轴、手绘流线与雷暴区。现有 `ol-plot` 内置的折线、曲线与多边形仅提供基础描边/填充，缺少按屏幕像素弧长等距排布的专业天气符号（如实心三角/半圆、ABAB 交替与分居两侧、红蓝分段底线、随局部法向旋转的对称切变短标记、贴合边界的成对辐合箭头、沿局部切线排布的风场箭头以及雷暴区内部装饰）。
2. **既有曲线拟合与扩展机制存在可核实的代码级断层**：
   - 既有 `Curve` 与 `ClosedCurve` 采用固定每段 100 点的角平分线三次贝塞尔拟合，面对气象标绘常见的高控制点数与非均匀点距时，存在顶点数量膨胀、局部过冲以及段接缝重复点风险。
   - 既有扩展链路中，`PlotUtils.getFeatures()` 仅读取几何参数、`PlotStore` 快照与 `update()` 仅跟踪要素级属性、`ShapeRegistry.create()` 把初始参数闭死在 `generate` 闭包里，且 `PlotDraw.appendPart()/drawHole()` 会把自定义线/面改写为复合类型并抹掉参数，通用 `store.setStyle()` 也会直接抹掉自定义渲染器。
   - 若脱离 `ol-plot` 单独拆分双矢量图层或基于原生 `Draw`/`Modify`/`Translate` 重造交互，会割裂单图层的 `PlotStore`、`PlotHistory`（撤销/重做）、多选工作流、`InteractionLease` 宿主交互保护以及场景导出能力。
3. **复杂线符号在 OpenLayers 多版本环境下容易出现高分屏失真、命中卡顿与边界瑕疵**：如果自定义渲染器未按 `pixelRatio` 缩放、未配置轻量化命中检测、未处理端点留白与分段交界对齐（如参考示意图中静止锋末段红半圆戳出线尾并压回蓝段的边界缺陷），或把 `text` 与 `renderer` 混写在同一个 `Style` 中（OpenLayers 会静默忽略 `text`），在 Retina 屏、旋转视图或长锋面编辑场景下会直接产生视觉错乱与交互卡顿。

---

## Solution

在不引入 U/V 格点风场积分或自动等值线识别、不拆散 `ol-plot` 单图层与 `PlotStore`/`PlotHistory` 架构的前提下，以独立可选子路径模块 **`ol-plot/meteorology`** 交付 12 类气象专业人工标绘能力：

1. **核心层最小通用增强**：统一托管样式与 `params` 单一数据源持久化机制，保护托管样式不被 `store.setStyle()` 误覆写，让 `PlotStore.copy()` 深拷贝 `params` 并重建独立样式，新增 `capabilities.compound: false` 拦截复合几何改写，使所有数据驱动扩展图形天然获得属性动态更新、实时重绘、撤销/重做与场景无损往返。
2. **统一平滑几何内核（向心 Catmull–Rom）**：全部 11 类天气线采用开放向心 Catmull–Rom（`alpha = 0.5`），雷暴区采用闭合向心 Catmull–Rom。保留少量人工控制点用于 `PlotEdit`（兼容 `'dom'` 与 `'canvas'` 双控制点模式）可逆编辑，生成平滑且采样数受控的展示几何。
3. **三层渲染分发与屏幕空间线符号引擎**：
   - 脊轴、槽轴、飑线优先采用原生 `Stroke`（含可配置 `lineDash`）与独立 `Style` 原生 `Text`；
   - 四类锋面、切变线、辐合线、急流轴与手绘流线共用一套屏幕空间线符号 `Style.renderer` 引擎，统一处理 `pixelRatio` 缩放、弧长窗口切线与屏幕左手系法向、急弯最小间距保护、端点留白与静止锋分段对齐、地图旋转适配以及极简宽线 `hitDetectionRenderer`；
   - 雷暴区采用闭合平滑 `Polygon` + 半透明填充 + 虚线边界 + 按屏幕面积分档退化的稳定内部锚点雷电装饰（`ctx.clip()` 裁切）与独立 `Text` 标签。
4. **单图层逻辑分层、主题可配置与高频人工交互**：全部 12 类对象共存于 `Plot` 单一正式矢量层，按样式 `zIndex` 保持“雷暴面在下、天气线在上、标签置顶”；内置可替换 `MeteorologicalTheme` 规范预设，提供一键翻转符号侧、一键反向流向与独立气象 GeoJSON 适配器。

---

## User Stories

1. As a 气象预报员, I want 在地图上通过点击少量控制点绘制冷锋（`ColdFront`）并实时预览平滑蓝线与同侧蓝色实心三角形, so that 我能快速、准确地标出冷锋位置与推进侧。
2. As a 气象预报员, I want 在地图上绘制暖锋（`WarmFront`）并看到平滑红线与同侧红色实心半圆, so that 我能直观区分暖锋与冷锋。
3. As a 气象预报员, I want 绘制静止锋（`StationaryFront`）时看到红蓝交替分段的底线以及分居底线两侧、ABAB 交替排列的红半圆与蓝三角形，且两端不出现符号戳出线尾或压回异色段的情况, so that 静止锋图形符合地面天气图专业规范。
4. As a 气象预报员, I want 绘制锢囚锋（`OccludedFront`）时看到紫色底线与位于同一侧、ABAB 交替排列的紫色半圆和紫色三角形, so that 锢囚锋表现清晰且不与静止锋混淆。
5. As a 气象预报员, I want 绘制高压脊（`RidgeAxis`）和低压槽（`TroughAxis`）作为平滑轴线（非周期波浪线）并附加名称或高度层标签, so that 高空/地面脊槽轴线清晰可读。
6. As a 气象预报员, I want 绘制切变线（`ShearLine`）时看到对称横穿主线并沿局部法向自动旋转的短标记，且项目需要时可按业务规范切换为等距双虚线, so that 切变线在弯曲路径上不会歪斜并适配本地业务图例。
7. As a 气象预报员, I want 绘制辐合线（`ConvergenceLine`）时看到两侧成对指向边界、箭头尖端紧贴边界不悬空的辅助箭头，并可按业务图例开关该辅助箭头, so that 辐合边界的物理含义清晰且符合本单位规范。
8. As a 气象预报员, I want 绘制飑线（`SquallLine`）时看到短实线段与点状段组合的专用线型且不使用锋面三角形, so that 线性对流边界不会与冷锋混淆。
9. As a 气象预报员, I want 绘制急流轴（`JetAxis`）时看到突出线宽的主轴、沿局部切线指向下游的方向箭头以及位于主轴上方不遮挡箭头的风速/高度层标签（如 `70 kt / 200 hPa`）, so that 急流轴主干与关键风速信息一目了然。
10. As a 气象预报员, I want 手绘流线（`Streamline`）时看到沿曲线局部切线方向排布的箭头而非固定角度图标, so that 弯曲气流的流向表达准确自然。
11. As a 气象预报员, I want 绘制雷暴区（`ThunderstormArea`）作为平滑闭合面，带有半透明填充、虚线边界、区域内雷电符号以及可选等级/有效时间标签，且缩放地图时小面自动隐藏雷电不糊成一团、中大面按固定内部锚点稳定显示不跳动不越界, so that 强对流落区在各缩放层级下均清晰稳定。
12. As a 气象预报员, I want 绘制完成后通过拖动少量原始控制点、插入新顶点或删除顶点来调整任意气象线或雷暴区，并实时重算平滑曲线与符号排布, so that 我无需编辑数百个插值点即可精细修形。
13. As a 气象预报员, I want 在画反锋面朝向后一键翻转符号侧（静止锋稳定交换暖锋半圆与冷锋三角两侧），或在画反急流轴/流线方向后一键反向箭头且不打乱控制点编号与锁定顶点索引, so that 高频修订作业高效且安全。
14. As a 气象预报员, I want 在属性面板中修改符号间距、起手相位、高度层、风速数值/单位、强度等级、业务状态、有效时间或标签文本后，地图画面立刻更新且可通过撤销/重做回退修改，而普通样式工具不会误抹掉气象符号渲染器, so that 几何编辑与业务属性修订拥有一致的容错体验。
15. As a 气象预报员, I want 在任意缩放级别与高分屏（Retina/2x）设备上查看气象图时，锋面符号、切变短标记、双虚线间距与箭头的屏幕视觉尺寸始终稳定清晰, so that 缩放地图后符号不会缩水、变密或自撞重叠。
16. As a 气象预报员, I want 在旋转地图视图时，锋面符号、法向标记与切向箭头正确跟随曲线方向旋转，同时文字标签保持正向可读且在窄区域也不静默消失, so that 旋转视角下依然可以准确读图。
17. As a 气象预报员, I want 轻松点击选中较细的锋面线、切变线或流线进行编辑，并在快速移动鼠标时保持流畅不卡顿, so that 日常密集标绘场景下交互顺手。
18. As a 气象预报员, I want 当雷暴区与锋面、飑线、急流轴叠画在同一区域时，雷暴面始终位于天气线下方不遮挡线条符号, so that 多要素叠加分析清晰可读。
19. As a 气象预报员, I want 将当前所有气象标绘保存为场景快照并在清空后完整恢复，或复制粘贴某条气象线后独立修改副本参数而不互相串改, so that 预报草稿可以跨会话安全复用与二次编辑。
20. As a 气象预报员, I want 将气象标绘导出为标准 `EPSG:4326` 气象 GeoJSON（默认携带控制点，也可一键导出纯展示版本），并支持将含 `PascalCase`、`snake_case` 或历史别名的气象 GeoJSON 导回继续修订, so that 标绘成果能够顺畅融入上下游业务数据流。
21. As a 气象预报员, I want 使用地图出图功能将带有全部气象符号与标签的画布完整导出为 PNG 图片且不含编辑控制点, so that 预报分析图可直接用于会商与发布。
22. As a 业务系统集成开发者, I want 通过独立子路径按需注册气象标绘并注入本单位的配色、线型与符号尺寸主题配置，同时保持 `ol-plot/core` 体积零增长以及兼容 OpenLayers `6.15` 到 `10.x`, so that 气象能力可以低侵入地接入不同版本的既有 OpenLayers 项目。
23. As a 业务系统集成开发者, I want 在上游业务数据使用“低压脊”或 `snake_case` 等历史类型名时，能够通过显式映射规则保留原始 `sourceType` 而不被静默改名，且不会因为误触发 `appendPart`/`drawHole` 导致气象对象损坏, so that 数据迁移与跨系统对账保持严谨可靠。
24. As a 评估者或测试人员, I want 在 `playground/studio` 中直接体验全部 12 类气象标绘、专属属性面板、一键翻转、场景恢复、PNG 导出与响应式布局，并在文档站查阅完整 API 示例, so that 我可以在桌面、平板和窄屏上直观验证完整业务闭环。

---

## Functional Requirements

### 12 类气象对象规格清单

> 下列颜色、线宽与线型为内置默认主题参考值（锋面与飑线参考 NOAA/NWS 地面天气分析符号，脊槽/切变/辐合/雷暴为可配置业务示意），均支持通过 `MeteorologicalTheme` 覆写。

| 类型标识（`type`） | 中文名 | 几何类型 | 最小控制点 | 渲染模式 | 视觉与符号规则（默认参考） | 核心专属参数 |
| --- | --- | --- | --- | --- | --- | --- |
| `ColdFront` | 冷锋 | `LineString` | 2 | 线符号 `renderer` | 蓝色实线（`#2878c8`, 4px）+ 同侧实心蓝色等腰三角形沿线周期重复，尖端指向推进侧 | `symbolSide`, `symbolSpacingPx`, `movementDirection`, `movementSpeed` |
| `WarmFront` | 暖锋 | `LineString` | 2 | 线符号 `renderer` | 红色实线（`#d84b45`, 4px）+ 同侧实心红色半圆沿线周期重复，弧顶指向推进侧 | `symbolSide`, `symbolSpacingPx`, `movementDirection`, `movementSpeed` |
| `StationaryFront` | 静止锋 | `LineString` | 2 | 线符号 `renderer` | 红/蓝分段底线（`#d84b45` / `#2878c8`, 4px）；红实心半圆与蓝实心三角 ABAB 交替并分居底线两侧（`symbolSide` 锚定暖锋半圆侧），分段交界对齐相邻符号中点 | `symbolSide`, `phase`, `symbolSpacingPx` |
| `OccludedFront` | 锢囚锋 | `LineString` | 2 | 线符号 `renderer` | 紫色实线（`#8547a8`, 4px）+ 紫色实心半圆与紫色实心三角 ABAB 交替，位于底线同一侧 | `symbolSide`, `phase`, `symbolSpacingPx`, `movementDirection`, `movementSpeed` |
| `RidgeAxis` | 高压脊 | `LineString` | 2 | 原生 `Stroke` + 独立 `Text` | 平滑轴线（`#ad7b32`, 4.5px 实线）+ 可选脊轴名称/高度层标签（白色 Halo） | `level`, `levelType`, `label`, `linePattern` |
| `TroughAxis` | 低压槽 | `LineString` | 2 | 原生 `Stroke` + 独立 `Text` | 平滑轴线（`#a66b35`, 4.5px 虚线 `[13, 9]`）+ 可选槽轴名称/高度层标签（白色 Halo） | `level`, `levelType`, `label`, `linePattern`, `sourceType` |
| `ShearLine` | 切变线 | `LineString` | 2 | 线符号 `renderer`（`ticks` 或 `double-dashed`） | 深蓝灰轴线（`#465b70`, 4px）+ **对称横穿主线**且垂直于局部切线的等距短标记（3px）；支持主题切为屏幕固定像素偏移的平行双虚线 | `level`, `levelType`, `symbolSpacingPx`, `linePattern` |
| `ConvergenceLine` | 辐合线 | `LineString` | 2 | 线符号 `renderer`（关闭辅助时退化为原生 `Stroke`） | 深绿轴线（`#16846b`, 4.2px）+ 两侧沿法向成对指向边界、尖端贴合主线的实心短箭头 | `level`, `levelType`, `showConvergenceCue`, `symbolSpacingPx` |
| `SquallLine` | 飑线 | `LineString` | 2 | 原生 `Stroke` | 红色（`#c83e45`, 5px, round cap）短实线段与点状段组合（默认 `lineDash: [19, 9, 2, 9]`，支持 dash-dot-dot），**禁用锋面三角形** | `validTime`, `status`, `linePattern` |
| `JetAxis` | 急流轴 | `LineString` | 2 | 线符号 `renderer` + 独立 `Text` | 粗紫色主轴（`#7652a5`, 8px）+ 沿局部切线方向的实心箭头 + 位于主轴中点上方偏移（`offsetY: -18`）的风速/高度层标签（直角背景框 + 边框，如 `70 kt / 200 hPa`） | `flowDirection`, `value`, `unit`, `level`, `levelType`, `label`, `symbolSpacingPx` |
| `Streamline` | 流线 | `LineString` | 2 | 线符号 `renderer` | 平滑方向曲线（默认 `#2878c8`, 3.2px，可配颜色）+ 沿局部切线方向排布的实心箭头 | `flowDirection`, `symbolSpacingPx`, `color` |
| `ThunderstormArea` | 雷暴区 | `Polygon` | 3 | 原生 `Fill`/`Stroke` + 内部锚点 `renderer` + 独立 `Text` | 平滑闭合面；半透明填充（`#efb2a8`, 0.34）+ 虚线描边（`#c65348`, 3px, `[9, 5]`）+ 按屏幕面积分档退化（0 / 1 / 最多 3 个）的固定内部锚点雷电符号（`ctx.clip()` 裁切）+ 可选等级/时效标签（`overflow: true`） | `intensity`, `validTime`, `status`, `showDecorations`, `label` |

### Numbered Requirements

#### Phase 1：核心托管样式与单部件保护、平滑内核与 9 类锋面/边界线

- **FR-1（独立子路径注册与卸载）**：提供 `ol-plot/meteorology` 子路径入口，将 12 类 `PascalCase` 气象图形安装至指定 `Plot` 实例的 `ShapeRegistry`，并返回幂等卸载函数；未注册时不影响现有内置图形与 `ol-plot/core` 产物。
- **FR-2（托管样式与 `params` 单一数据源持久化及保护）**：
  - 所有通过 `ShapeRegistry` 声明样式工厂的要素（含 `StyleFunction` 与 `Style.renderer`）在创建、恢复、属性更新、撤销/重做、复制粘贴、`getFeatures()` → `addFeatures()` 及 `exportScene()` → `importScene()` 全流程中以统一 `params` 为单一数据源，跳过不可序列化的 `getStyleCode()` 并在恢复时经 `registry.resolveStyle()` 重建。
  - `PlotStore.setStyle()` 对处于托管样式态的要素默认拒绝覆盖并返回 `false`；绘制初始化时显式传入 `plotParams.style` 仍作为非托管静态样式放行。
  - `PlotStore.copy()` 深拷贝 JSON 可序列化的 `params` 并对托管样式要素重建独立样式。
- **FR-3（单部件约束与复合编辑拦截）**：在核心能力模型中新增 `capabilities.compound?: boolean`（默认允许以兼容既有通用图形），全部 12 类气象标绘声明 `compound: false`；`PlotDraw.appendPart()` 与 `drawHole()` 检测到 `compound === false` 时直接返回 `false`，不得改写气象 `plotType`、几何算法或 `params`。
- **FR-4（向心 Catmull–Rom 开放曲线内核）**：全部 11 类开放天气线由少量控制点经向心 Catmull–Rom（`alpha = 0.5`）生成平滑 `LineString`。2 点退化为直线，连续重合点自动过滤防 `NaN`，采样密度设明确上限不随缩放爆炸，保持 `setPoints(getPoints())` 等价与 `PlotEdit` 顶点增删能力（`editableVertices: true`）。
- **FR-5（屏幕空间线符号排版引擎）**：
  - 在每帧物理像素坐标上累加弧长，所有间距、线宽与符号尺寸乘以 `state.pixelRatio`；
  - 有效间距施加急弯保护下限 `Math.max(symbolSpacingPx, symbolWidth * 1.4)`；符号底边按采样中心弧长窗口割线切向绘制直边；
  - 屏幕左手系法向约定在任意地图旋转角下行为一致；
  - 首尾保留 `endMarginPx`，屏幕总长不足 1 个符号周期时降级为仅绘底线；
  - 防御性支持按几何类型解包 `LineString` 与 `MultiLineString`（逐子段独立累计弧长与相位），全程配对 `ctx.save()` / `ctx.restore()`。
- **FR-6（四类地面锋面精确渲染）**：
  - `ColdFront`：蓝色底线 + 同侧实心蓝色等腰三角形；
  - `WarmFront`：红色底线 + 同侧实心红色半圆；
  - `StationaryFront`：红/蓝底线在相邻符号中点切分，红半圆与蓝三角 ABAB 交替分居两侧，**`symbolSide` 明确锚定暖锋红半圆所在侧**（冷锋三角固定在另一侧），任何符号不得超出端点或侵入相邻异色段；
  - `OccludedFront`：紫色底线 + 紫色半圆与紫色三角 ABAB 交替且位于同一侧。
- **FR-7（脊轴、槽轴、切变线、辐合线、飑线渲染）**：
  - `RidgeAxis` 与 `TroughAxis` 为平滑轴线，颜色、虚实线型可配置，支持独立 `Text` 白色 Halo 标签；
  - `ShearLine` 默认绘制**对称横穿主线**且垂直于局部切线的法向短标记（不绑定 `symbolSide` / 翻转）；主题切换为 `double-dashed` 时在屏幕空间沿局部法向左右固定像素偏移绘制两条平行虚线；
  - `ConvergenceLine` 默认绘制双侧沿法向指向边界且尖端紧贴主线的成对箭头，`showConvergenceCue: false` 时退化为纯轴线；
  - `SquallLine` 采用可配置 dash-dot / dash-dot-dot 线型，禁用锋面三角形。
- **FR-8（轻量化命中检测）**：全部使用 `Style.renderer` 的线形必须配置专用 `hitDetectionRenderer`（等效宽度 ≥ `14` CSS px 的简化主线描边），保证细线易点选并避免 `pointermove` 重跑符号排版。
- **FR-9（高频属性更新与一键翻转）**：
  - 提供 `updateMeteorologicalParams`、`flipMeteorologicalSide`（覆盖 4 类锋面：`ColdFront`、`WarmFront`、`StationaryFront`、`OccludedFront`）与 `reverseMeteorologicalDirection`（覆盖 `JetAxis`、`Streamline`，仅切换 `flowDirection` 不反转控制点顺序）；
  - 全部操作经 `PlotStore` 提交为可撤销/重做的历史记录并即时刷新画面；
  - `status` 默认仅作纯业务元数据存储，不隐式覆盖线型或透明度。

#### Phase 2：风场方向线、雷暴区、主题/GeoJSON 与 Demo 验收

- **FR-10（急流轴与手绘流线）**：
  - `JetAxis` 采用较粗主轴线、沿局部切线排布的方向箭头（受 `flowDirection` 控制）以及独立 `Style` 原生 `Text` 标签（位于曲线中点并默认垂直偏移 `offsetY: -18` 防压箭头，直角背景框 + 边框）；
  - `Streamline` 沿局部切线方向周期排布实心箭头（受 `flowDirection` 控制），不执行 U/V 格点积分。
- **FR-11（标签组装规则与正向可读）**：全部标签使用独立 `Style` + 原生 `ol/style/Text`（配白色 Halo 或直角背景框，`rotateWithView: false`，多边形开启 `overflow: true`）；显式非空 `label` 优先覆盖自动拼装，留空时按结构化字段自动拼装（如急流轴 `70 kt / 200 hPa`、脊/槽 `500 hPa`、雷暴区等级/时效）。
- **FR-12（向心 Catmull–Rom 闭合曲线与雷暴区）**：
  - `ThunderstormArea` 基于 3+ 控制点生成 $C^1$ 连续平滑闭合 `Polygon`（2 点预览安全退化不报错），提供自相交软告警辅助而不粗暴阻断手绘；
  - 渲染半透明填充、虚线边界、可选标签与内部雷电装饰（`showDecorations` 可控）；
  - 雷电装饰按当前帧多边形屏幕外接框面积分档：`< 1800 CSS px²` 隐去、中面绘 `1` 个（主内部点）、大面绘最多 `3` 个（固定比例内部锚点），全部以多边形像素路径 `ctx.clip()` 裁切，缩放/平移时绝不漂移越界。
- **FR-13（单图层逻辑分层与可替换主题）**：全部 12 类图形托管于单一正式矢量层，默认 `zIndex` 为雷暴面 `10` < 天气线 `100` < 标签 `200`；注册入口支持传入局部 `MeteorologicalTheme` 覆写颜色、线宽、线型、切变双虚线模式、符号尺寸、间距与标签样式。
- **FR-14（气象 GeoJSON 适配器与旧样式 API 安全降级）**：
  - 提供独立 `exportMeteorologicalGeoJSON`（默认仅导出气象要素，输出 `EPSG:4326` 平滑几何、规范 `PascalCase` `properties.type` 与 `properties.controlPoints`，支持 `{ includeControlPoints: false }` 与 `preserveSourceType`）与 `importMeteorologicalGeoJSON`（内置兼容 `PascalCase` 与 `snake_case` 别名，并支持扩展 `typeAliases` 如“低压脊” → `TroughAxis` 自动记录 `sourceType`），不改动既有 `plot.exportGeoJSON/importGeoJSON`；
  - `PlotUtils` 旧样式方法（`getStyleCode`、`setBorderColor`、`setBorderWidth`、`setBackgroundColor`、`setOpacity`）遇到气象托管样式时静默安全降级，不抛错不刷警告；`exportMap` 导出 PNG 包含全部 12 类图形与标签且不含编辑控制点。
- **FR-15（`playground/studio` 优先接入与文档站示例）**：在 `playground/studio` 新增“气象标绘”工具分组与专属气象属性 Inspector（屏蔽通用 `applyInspectorStyle` 静态覆写，支持一键翻转/反向、风速/高度层/标签/时效编辑与场景恢复），并在 VitePress 文档站补充 `ol-plot/meteorology` API 与最小示例，满足桌面/768px/375px 响应式与无障碍基线。

---

## Implementation Decisions

### ID-1：独立子路径与单图层逻辑分层（见 [ADR-0001](/adr/0001-single-layer-meteorology-subpath)）
- 新增独立子路径 `ol-plot/meteorology`，与 `ol-plot/markers`、`ol-plot/topology`、`ol-plot/workflow` 平行构建和导出；零气象代码进入 `ol-plot/core`。
- 全部 12 类气象对象托管于 `Plot` 单一正式矢量图层，依靠 `zIndex`（面 `10` < 线 `100` < 标签 `200`）维持层叠顺序，复用 `PlotDraw`、`PlotEdit`（兼容 `'dom'` 与 `'canvas'` 双控制点模式）、`InteractionLease`、`PlotStore`、`PlotHistory`、`workflow` 与 `exportMap`。

### ID-2：核心层 `params` 单一数据源、托管样式保护与单部件拦截（见 [ADR-0002](/adr/0002-managed-style-and-params-single-source)）
- **通用托管样式标记**：泛化扩展托管样式标记并向后兼容读取 `markerManagedStyle`。导出时跳过 `getStyleCode()`；恢复与 `PlotStore.copy()` 时经 `registry.resolveStyle()` 重建独立样式。
- **`params` 单一数据源**：创建与恢复要素时，将合并 `defaultParams` 后的 JSON 纯对象同步写入要素 `params` 属性与几何参数；`ShapeRegistry` 几何重算优先读取最新参数；`PlotUtils.getFeatures()` 优先读取要素当前 `params` 的深拷贝副本；`PlotStore.update(id, { params })` 通过新对象引用自然驱动快照比对、撤销/重做与图层重绘；`PlotStore.copy()` 深拷贝 `params` 隔离原副本。
- **托管样式保护与旧 API 降级**：`PlotStore.setStyle()` 遇到托管样式要素返回 `false` 拒绝静默覆盖；`PlotUtils` 的 `getStyleCode` 及旧颜色/线宽辅助方法遇到 `StyleFunction` 或带 `renderer` 的 `Style` 静默安全返回。
- **单部件能力拦截**：`PlotShapeCapabilities` 新增 `compound?: boolean`；12 类气象定义均设为 `compound: false`；`PlotDraw.appendPart()` 与 `drawHole()` 对 `compound === false` 的要素直接拒绝并返回 `false`。

### ID-3：公开类型与主题契约（决策型 Schema 摘要）
以下类型定义作为 `ol-plot/meteorology` 公开接口契约（非实现代码）：

```ts
export const METEOROLOGICAL_TYPES = [
  'ColdFront',
  'WarmFront',
  'StationaryFront',
  'OccludedFront',
  'RidgeAxis',
  'TroughAxis',
  'ShearLine',
  'ConvergenceLine',
  'SquallLine',
  'JetAxis',
  'Streamline',
  'ThunderstormArea',
] as const;

export type MeteorologicalType = (typeof METEOROLOGICAL_TYPES)[number];
export type MeteorologicalStatus = 'history' | 'live' | 'forecast' | 'amended';
export type MeteorologicalLevelType = 'surface' | 'isobaric' | 'altitude';
export type MeteorologicalLinePattern = 'solid' | 'dashed' | 'dash-dot' | 'dash-dot-dot' | 'double-dashed';

export interface MeteorologicalParams {
  // 渲染控制参数
  /** 仅用于 4 类锋面；在 StationaryFront 中固定锚定暖锋红半圆所在侧 */
  symbolSide?: 'left' | 'right';
  /** 仅用于 JetAxis / Streamline；切换不改变控制点顺序 */
  flowDirection?: 'forward' | 'reverse';
  /** 仅用于 StationaryFront / OccludedFront：0 = 半圆优先，1 = 三角优先 */
  phase?: 0 | 1;
  symbolSpacingPx?: number;
  symbolSizePx?: number;
  linePattern?: MeteorologicalLinePattern;
  showConvergenceCue?: boolean;
  showDecorations?: boolean;
  /** 显式非空时覆盖结构化字段自动拼装文案 */
  label?: string;
  showLabel?: boolean;
  color?: string;
  lineWidth?: number;

  // 气象业务参数
  analysisTime?: string;
  validTime?: string;
  /** 纯业务元数据，默认不隐式改变线型或透明度 */
  status?: MeteorologicalStatus;
  level?: number;
  levelType?: MeteorologicalLevelType;
  intensity?: string | number;
  value?: number;
  unit?: string;
  /** 天气系统移向：正北 0°、顺时针 0–360°（独立于 symbolSide） */
  movementDirection?: number;
  movementSpeed?: number;
  /** 保留上游历史源类型名（如“低压脊”或 snake_case） */
  sourceType?: string;
  metadata?: Record<string, unknown>;
}

export interface MeteorologicalSymbolTheme {
  color: string;
  secondaryColor?: string;
  fillColor?: string;
  lineWidth: number;
  lineDash?: number[];
  symbolSpacingPx?: number;
  symbolSizePx?: number;
  endMarginPx?: number;
  zIndex: number;
  /** ShearLine 专属模式：对称横穿短标记 或 屏幕等距平行双虚线 */
  shearMode?: 'ticks' | 'double-dashed';
  /** double-dashed 模式下双线相对中轴的单侧屏幕偏移（CSS px，默认 2.5） */
  doubleDashOffsetPx?: number;
  labelColor?: string;
  labelHaloColor?: string;
  labelBackgroundColor?: string;
  labelBorderColor?: string;
  labelOffsetY?: number;
}

export type MeteorologicalTheme = Record<MeteorologicalType, MeteorologicalSymbolTheme>;

export interface RegisterMeteorologyOptions {
  theme?: Partial<Record<MeteorologicalType, Partial<MeteorologicalSymbolTheme>>>;
}
```

### ID-4：向心 Catmull–Rom 平滑内核
- 采用 `alpha = 0.5` 向心参数化（$t_{i+1} = t_i + \|P_{i+1} - P_i\|^{0.5}$），消除单段尖点与自交环，不沿用旧 `Curve`/`ClosedCurve` 的 `getBisectorNormals` 固定 100 点拟合。
- 预处理剔除相邻距离 ≤ `1e-9` 的重复控制点；开放曲线 2 点退化为直线、3+ 点构造镜像虚拟端点插值；闭合面 2 点预览期安全退化为 2 点闭合环、3+ 点按模循环首尾 $C^1$ 连续衔接并严格闭合。
- 默认每段采样 `20` 步，单要素总顶点数设硬上限（如 `2000` 点，超出按比例降步数），保证交互流畅与 `setPoints(getPoints())` 幂等。

### ID-5：屏幕空间线符号引擎、雷暴锚点与 OpenLayers 渲染契约
- **两段式 `Style[]` 组合**：OpenLayers 在 `style.getRenderer()` 存在时会完全忽略同一 `Style` 上的 `text`。凡需叠加标签的气象类型统一由 `StyleFunction` 返回 `[mainStyle, labelStyle]`，避免标签静默丢失。
- **DPR 全量缩放与急弯保护**：`Style.renderer(pixelCoordinates, state)` 将全部 CSS 像素尺寸乘以 `state.pixelRatio`；有效间距取 `Math.max(symbolSpacingPx, symbolWidth * 1.4) * pixelRatio`，符号底边按采样中心窗口 `[s - Δs, s + Δs]` 割线切向绘制直边。
- **屏幕左手系法向**：切向角 `theta = atan2(dy, dx)` 下，左侧法向固定为 `(sin(theta), -cos(theta))`、右侧法向固定为 `(-sin(theta), cos(theta))`，自动随 OpenLayers 视图旋转变换保持一致。
- **静止锋分段对齐**：基于有效符号中心 `s_0..s_{k-1}` 取中点 `(s_i + s_{i+1}) / 2` 切分红/蓝底线子段，每段中心按 `symbolSide` 锚定暖锋半圆侧、对侧绘冷锋三角，首尾保留 `endMarginPx`，总长不足时仅绘底线，根除符号越界与跨段重叠。
- **切变线与辐合线**：`ShearLine` 默认 `ticks` 模式绘制对称横穿主线的法向短线；`double-dashed` 模式沿局部法向 `±doubleDashOffsetPx * pixelRatio` 偏移绘制两条平行虚线。`ConvergenceLine` 成对箭头顶点精确落在主线采样点上。
- **轻量化 `hitDetectionRenderer`**：8 类自定义渲染线形统一配置简化 `hitDetectionRenderer`（单次描边，宽度 `Math.max(14, lineWidth + 10) * pixelRatio`），OL `6.14+` 原生支持，完全兼容 `ol >= 6.15.0 < 11`。
- **雷暴区稳定内部锚点与分档退化**：每帧计算多边形像素外接框面积：`< 1800 CSS px²` 不绘雷电；中等面积取 `Polygon.getInteriorPoint()`（校验 `Number.isFinite`）绘 1 个；大面积取主内部点 + 2 个包围盒固定比例内部候选点（校验落于多边形内且具边界余量）绘最多 3 个；统一先对多边形像素路径执行 `ctx.clip()` 再绘矢量闪电路径。
- **原生 `Text` 标签规则**：所有标签采用独立 `Style` + 原生 `ol/style/Text`（`placement: 'point'`，直角 `backgroundFill`/`backgroundStroke` 或白色 `stroke` Halo，`rotateWithView: false`，`overflow: true`）；`JetAxis` 默认锚定曲线中点并应用 `offsetY: -18`（可通过主题覆写）避开沿线箭头。

### ID-6：气象 GeoJSON 适配与别名兼容
- `exportMeteorologicalGeoJSON(plot, options?)` 默认筛选气象要素，输出标准 `EPSG:4326` `FeatureCollection`，`properties.type` 默认输出规范 `PascalCase`（可配 `preserveSourceType` 或自定义 `typeMap`），`properties.controlPoints` 默认附带 `EPSG:4326` 控制点（支持 `{ includeControlPoints: false }`）。
- `importMeteorologicalGeoJSON(plot, fc, options?)` 内置识别全部 12 类 `PascalCase` 与 `snake_case`（如 `cold_front` → `ColdFront`），叠加用户 `typeAliases` 并保留原始 `sourceType`；优先按 `controlPoints`、缺省按几何坐标在单次 `PlotHistory` 事务内重建可编辑气象要素。

---

## Constraints

- **C-1（OpenLayers 多版本兼容）**：必须兼容 `ol >= 6.15.0 < 11`，通过 CI 全部 7 个代表版本（`6.15.0`、`6.15.1`、`7.5.2`、`8.2.0`、`9.2.4`、`10.9.0`、`10.11.0`）的类型检查与兼容测试；不得无保护地依赖 OL 6.15 之后新增的 API 或内部私有字段。
- **C-2（外部化运行时与核心隔离）**：`ol-plot/meteorology` 必须 externalize `ol` 及全部 `ol/*` 子路径；`ol-plot/core` 产物不得包含任何气象代码、`ol-plot-selection-frame` 或 `polygon-clipping`。
- **C-3（单图层与既有零回归）**：不引入第二套地图交互状态机或双物理矢量图层；既有 29 种内置标绘、`ol-plot/markers`、`'dom'`/`'canvas'` 控制点及全部既有回归脚本零回归。
- **C-4（几何与数值健壮性）**：任意输入（含 2 点预览、重复点、顺/逆时针输入、退化多边形）不得产生 `NaN` 或无穷坐标；采样密度受上限控制；`setPoints(getPoints())` 保持等价。
- **C-5（高分屏与旋转精确性）**：`Style.renderer` 全部尺寸与间距必须乘以 `state.pixelRatio`，旋转地图与高 DPR 下无符号缩水、错位、文字倒置或画布状态污染。
- **C-6（完整可逆持久化与拷贝隔离）**：`getFeatures()` → `addFeatures()`、`exportScene()` → `importScene()`、`PlotStore.copy()` 及气象 GeoJSON 往返完整保留控制点、气象类型与最新 `params` 且不共享可变引用。
- **C-7（零画布污染与资源清理）**：仅使用纯 Canvas 2D 矢量路径与安全内联数据，确保 `exportMap` PNG 导出不触发 tainted canvas；卸载与销毁成对释放全部注册与监听，1000 次循环 0 泄漏。
- **C-8（Demo 响应式与无障碍基线）**：`playground/studio` 气象接入与文档站示例在桌面、768px 平板与 375px 窄屏无横向溢出，原生控件具备可见焦点与禁用态，切换面板不改变地图中心或缩放。

---

## Acceptance Criteria

### Phase 1：核心托管样式与单部件拦截、平滑内核与 9 类锋面/边界线

- **AC-1（子路径注册与核心隔离）**：通过 `ol-plot/meteorology` 注册 12 类 `PascalCase` 图形后，`ShapeRegistry` 可查询并创建全部类型，调用卸载函数后完整注销；`ol-plot/core` 隔离检查通过且不含气象代码。
- **AC-2（托管样式保护、`params` 往返与拷贝隔离）**：
  - 绘制 `ColdFront` 后调用 `updateMeteorologicalParams` 修改 `symbolSide`、`symbolSpacingPx`、`level`、`validTime`：画面即时重绘，`undo()`/`redo()` 精确回退与重放；
  - 对托管样式要素调用 `plot.store.setStyle(feature, new Style(...))` 返回 `false` 且原样式不受影响；绘制初始化显式传 `style` 的非托管要素不受影响；
  - `PlotStore.copy()` 生成的副本拥有独立深拷贝 `params` 与独立托管样式，修改副本不影响原要素；
  - `getFeatures()` → `removeAllFeatures()` → `addFeatures()` 以及 `exportScene()` → `removeAllFeatures()` → `importScene()` 完整保留控制点与最新气象 `params`。
- **AC-3（单部件复合操作拦截）**：对任一气象线调用 `plotDraw.appendPart(feature)` 或对 `ThunderstormArea` 调用 `plotDraw.drawHole(feature)` / `appendPart(feature)` 均返回 `false`，原要素类型、控制点、参数与样式保持完好。
- **AC-4（向心 Catmull–Rom 几何不变量）**：开放曲线 2 点退化为直线、3+ 点精确经过全部控制点、连续重合点不产生 `NaN`、总顶点数受上限控制、`setPoints(getPoints())` 等价。
- **AC-5（四类锋面精确渲染与静止锋边界对齐）**：
  - `ColdFront`、`WarmFront`、`OccludedFront` 分别正确渲染蓝三角、红半圆与紫同侧交替半圆/三角；
  - `StationaryFront` 严格按相邻符号中点切分红蓝底线，`symbolSide` 锚定暖锋红半圆侧，任意长度与点距下均不出现符号戳出端点或跨色段重叠；
  - 屏幕长度短于阈值时降级为仅绘底线；急弯下有效间距遵守 `Math.max(symbolSpacingPx, symbolWidth * 1.4)`。
- **AC-6（五类天气轴线与边界）**：`RidgeAxis`、`TroughAxis`、`ShearLine`（默认对称横穿短标记；`shearMode: 'double-dashed'` 沿屏幕固定像素法向偏移绘平行双虚线）、`ConvergenceLine`（贴线成对箭头 + `showConvergenceCue: false` 退化）与 `SquallLine`（dash-dot / dash-dot-dot，无锋面三角形）均符合视觉与配置规则；`status` 修改不隐式改变线型/透明度。
- **AC-7（高分屏、旋转、命中与一键翻转）**：
  - `pixelRatio = 2` 下所有线宽、间距、偏移与符号物理像素为 `1x` 的 2 倍；
  - 旋转 `0.5 rad` 与 `π` 时符号法向/切向正确跟随，文字标签正向不倒置；
  - 8 类自定义渲染线形配置简化 `hitDetectionRenderer`，距主线 `6px` 内点击可稳定命中且不重跑符号排版；
  - `'dom'` 与 `'canvas'` 编辑模式均可拖动与插删控制点；`flipMeteorologicalSide` 翻转 4 类锋面（静止锋交换红蓝两侧、不改 `phase`）并可撤销。

### Phase 2：风场方向线、雷暴区、主题/GeoJSON 与验收门禁

- **AC-8（急流轴与手绘流线）**：`JetAxis` 粗主轴 + 切向箭头 + 独立 `Style` 上移标签（`offsetY: -18` 不压箭头，显式 `label` 优先、留空自动拼装如 `70 kt / 200 hPa`）；`Streamline` 箭头沿局部切线排布；`reverseMeteorologicalDirection` 仅切换 `flowDirection` 不反转控制点顺序并可撤销。
- **AC-9（雷暴区平滑闭合面与分档雷电锚点）**：3+ 控制点生成 $C^1$ 连续闭合面（2 点预览无报错）；屏幕外接框面积 `< 1800 CSS px²` 时隐去雷电、中面绘 1 个、大面最多 3 个且全部裁切在多边形内，缩放平移不跳动漂移；`showDecorations: false` 隐藏雷电；标签启用 `overflow: true` 窄面不丢字。
- **AC-10（单图层叠放顺序）**：先画 `ColdFront` 再画覆盖其上的 `ThunderstormArea`，雷暴面渲染在冷锋下方不遮挡线条符号，两要素均可独立选中编辑。
- **AC-11（主题覆写与气象 GeoJSON 往返）**：
  - 自定义 `MeteorologicalTheme` 覆写颜色、线型、切变双虚线或标签偏移即时生效且恢复场景后保持一致；
  - `exportMeteorologicalGeoJSON` 默认仅导出气象要素，输出 `EPSG:4326` 平滑几何、`PascalCase` `properties.type` 与 `properties.controlPoints`（`includeControlPoints: false` 可省略控制点）；
  - `importMeteorologicalGeoJSON` 同时支持 `PascalCase`、内置 `snake_case` 与扩展 `typeAliases`（如“低压脊” → `TroughAxis` 并保留 `sourceType`），可逆还原控制点与托管样式，且既有 `plot.exportGeoJSON/importGeoJSON` 行为不变。
- **AC-12（旧样式 API 安全降级与 PNG 出图）**：对气象要素调用 `PlotUtils.getStyleCode`、`setBorderColor`、`setBorderWidth`、`setBackgroundColor`、`setOpacity` 均不抛错、不产生控制台警告；`exportMap` 导出 PNG 包含全部 12 类图形与标签且不含编辑控制点。
- **AC-13（全量门禁、7 版本兼容与 Studio/Demo 验收）**：
  - `pnpm lint`、`pnpm type-check`、`pnpm test`、`node scripts/check-sdk.cjs`、严格消费端 `tsc`、`pnpm docs:build` 及相关 Playground 构建全部通过；
  - OpenLayers 7 个代表版本（`6.15.0`–`10.11.0`）类型检查与兼容测试全部通过；
  - `playground/studio` 气象工具分组、专属 Inspector（不误触通用静态样式覆写）、一键翻转/反向、场景恢复与 PNG 导出工作正常，375px/768px/桌面无横向溢出；1000 次创建/编辑/销毁循环 0 泄漏。

---

## Testing Decisions

### Testing Philosophy
- **只测试外部可观察行为，不绑定私有实现细节**：通过公共 SDK 入口（`Plot`、`PlotDraw`、`PlotEdit`、`PlotStore`、`PlotUtils`、`ol-plot/meteorology` 公开函数）、真实 OpenLayers `Map`/`Feature` 及记录式标准 `CanvasRenderingContext2D` 断言外部输出与渲染结果，不耦合私有函数名或内部数据结构。
- **优先复用仓库既有最高层级接缝**：不引入并行测试框架，完整复用既有 Playwright 浏览器验证、CI 多版本矩阵、`check-sdk` 与 Vitest 集成单测。

### Testing Seams

| 接缝层级（由高到低） | 测试接缝 | 覆盖目标 | 是否既有接缝 |
| --- | --- | --- | --- |
| 1（最高，真实浏览器 E2E） | Playwright + 真实 OpenLayers `Map` + 构建后的 `ol-plot` 与 `ol-plot/meteorology` | 12 类图形在 3857/DPR 1 与 4326/旋转 `0.5 rad`/DPR 2 下的渲染、静止锋端点不越界、雷暴雷电分档与裁切、命中点选、控制点拖拽与插删点、一键翻转/反向、单图层 `zIndex` 叠放、`exportMap` PNG 导出、场景恢复、1000 次销毁 0 泄漏及 375px/768px/桌面响应检查 | 是（复用并扩展） |
| 2（跨版本兼容门禁） | CI OpenLayers 7 版本兼容矩阵（`6.15.0`–`10.11.0`）+ `type-check` + `test:compat` | `Style.renderer`、`hitDetectionRenderer`、`StyleFunction`、`Text`、托管样式持久化与 `ol/*` 外部化在 5 个主版本上的一致性 | 是（复用） |
| 3（产物与消费端类型门禁） | `scripts/check-sdk.cjs` + 严格消费端 `tsc` 检查 | `ol-plot/meteorology` 导出产物与 `.d.ts` 完整性、`ol-plot/core` 零气象依赖隔离红线 | 是（复用并扩展） |
| 4（SDK 集成与渲染契约单测） | Vitest + `Plot` / `PlotDraw` / `PlotEdit` / `PlotStore` + `ol-plot/meteorology` 公开入口 + 轻量记录式 Canvas 2D Context | 12 类注册/卸载、单部件拦截、托管样式保护与拷贝隔离、向心 Catmull–Rom 几何不变量、屏幕空间线符号排版（`pixelRatio` / 急弯间距 / 静止锋分段 / 短线降级 / 双虚线偏移 / 旋转切法向 / `ctx.save/restore` / 简化命中路径）、雷暴面积分档、属性与一键翻转 Undo/Redo、主题覆写、气象 GeoJSON 与 `PlotScene` 往返、`PlotUtils` 旧 API 安全降级 | 是（沿用既有单测模式） |

### Test Scope by Module
1. **核心层增强**：托管样式保护（`store.setStyle` 拒绝静态覆盖）、`params` 单一数据源同步、`PlotStore.copy()` 深拷贝与独立样式、`PlotDraw.appendPart/drawHole` 单部件拦截、`PlotUtils` 旧样式方法静默降级。
2. **向心 Catmull–Rom 曲线内核**：开放/闭合模式、2 点退化、重合点过滤、顺逆时针稳定性、总点数上限、`setPoints(getPoints())` 等价与闭合自相交辅助。
3. **屏幕空间线符号引擎与 12 类图形渲染**：覆盖全部 12 类在 `1x`/`2x` `pixelRatio`、急弯保护、静止锋分段与 `symbolSide` 锚定、切变对称短标记与双虚线偏移、辐合贴线箭头与开关、急流轴上移标签与文案拼装、雷暴区 0/1/3 锚点退化与 `ctx.clip()`、旋转视图及 `hitDetectionRenderer` 简化路径。
4. **气象交互辅助与 GeoJSON 适配器**：`updateMeteorologicalParams`、`flipMeteorologicalSide`、`reverseMeteorologicalDirection`（验证不改控制点顺序）、`exportMeteorologicalGeoJSON` / `importMeteorologicalGeoJSON`（`PascalCase` + 内置 `snake_case` + 自定义 `typeAliases` + `sourceType` 保留 + `controlPoints` 开关）。

### Prior Art in Repository
- 扩展子路径与托管样式单测先例：`ol-plot/markers` 的注册、卸载与场景往返测试模式。
- 几何不变量与序列化单测先例：既有几何算法与场景/GeoJSON 序列化测试。
- 交互与高分屏/旋转浏览器回归先例：既有视图回归、3857/DPR 1 与 4326/旋转 0.5/DPR 2 双场景截图质量校验与 CDP 堆对象 0 泄漏检验。
- 包契约与消费端先例：`check-sdk` 与消费端严格 `tsc` 校验流程。

---

## Out of Scope

- **降水区（Precipitation Area）**：不包含多级嵌套雨量面、嵌套遮挡排序/穿透点选、固定雨量阈值色标及斜线/点阵 `CanvasPattern` 纹理缓存。
- **等风速线（Isotach）**：不包含开放/闭合二合一等值线、闭合强风核填充、线形闭合吸附改造及沿线弯曲数值排字。
- **数值预报与自动分析算法**：不包含 U/V 格点风场积分流线生成、自动等值线追踪或自动天气系统识别。
- **扩展锋面与特殊天气图变体**：不包含高空锋、锋生/锋消虚实锋面变体、干线、台风路径概率圈或国际填图站风羽（Wind Barb）符号。
- **物理双矢量图层拆分与复合多部件气象要素**：不在 `Plot` 内拆分线/面两个物理矢量源，不支持对气象要素追加分部件或镂空内环。
- **独立可编辑雷电点图层**：雷暴区默认以面内稳定装饰呈现；若业务需要独立拖拽/删除单个雷电图标，由应用层叠加标准 Point / Marker 要素，不耦合进 `ThunderstormArea` 面几何。

---

## Decision Log

| 编号 | 议题 | 已确认决策 |
| --- | --- | --- |
| **Q1** | 气象类型命名风格 | 统一采用 `PascalCase`（`ColdFront` 等 12 类），与既有 `ol-plot` 类型风格一致 |
| **Q2** | `params` 与托管样式架构 | 升级核心层实现 `params` 单一数据源与通用托管样式持久化（兼容 `markerManagedStyle`），见 [ADR-0002](/adr/0002-managed-style-and-params-single-source) |
| **Q3** | 复合几何操作（`appendPart`/`drawHole`） | 12 类气象对象定义为单部件，核心层通过 `capabilities.compound: false` 拦截复合改写 |
| **Q4** | 模糊领域语义定性 | 静止锋 `symbolSide` 锚定暖锋红半圆侧；切变线默认对称横穿不挂钩 `symbolSide`/翻转；`status` 为纯业务元数据不隐式改样式（沉淀至 `GLOSSARY.md`） |
| **Q5** | 标签实现与文案组装 | 独立 `Style` + 原生 `ol/style/Text`（直角背景框 + 白色 Halo + `overflow: true`）；显式 `label` 优先，留空自动按结构化字段拼装 |
| **Q6** | 气象 GeoJSON 边界 | 提供独立气象 GeoJSON 适配器，保持既有 `plot.exportGeoJSON/importGeoJSON` 不变 |
| **Q7** | GeoJSON 类型格式与控制点字段 | 导出默认 `PascalCase` + `properties.controlPoints`（可配关闭）；导入内置兼容 `PascalCase`、`snake_case` 与扩展 `typeAliases` |
| **Q8** | 托管样式误覆写与 `PlotStore.copy()` | `store.setStyle()` 拒绝覆盖托管样式（返回 `false`）；`copy()` 深拷贝 `params` 并重建独立托管样式 |
| **Q9** | 线符号排版与反向边界 | 急弯最小间距 `Math.max(symbolSpacingPx, symbolWidth * 1.4)`；切变双虚线按屏幕像素法向偏移绘平行虚线；急流轴标签中点上移 `offsetY: -18`；一键反向仅切 `flowDirection` 不改控制点顺序 |
| **Q10** | 雷暴区雷电分档退化 | 屏幕外接框 `< 1800 CSS px²` 隐去、中面 1 个、大面最多 3 个固定内部锚点 + `ctx.clip()` 裁切 |
| **Q11** | Demo 落位与 Testing Seams | 优先接入 `playground/studio` + 文档站 API 示例；确认 4 层既有测试接缝 |
| **Q12** | ADR 范围 | 仅建档 [ADR-0001](/adr/0001-single-layer-meteorology-subpath) 与 [ADR-0002](/adr/0002-managed-style-and-params-single-source) |

---

## Further Notes

- **分期实施顺序**：先交付 Phase 1（核心层 `params` 单一数据源、托管样式保护、单部件能力拦截与旧 API 降级 → 向心 Catmull–Rom 开放曲线内核 → 屏幕空间线符号排版引擎与 `hitDetectionRenderer` → 9 类锋面/边界线与 `flipMeteorologicalSide`），确保全套既有测试与回归脚本全绿；再交付 Phase 2（`JetAxis` / `Streamline` 与 `reverseMeteorologicalDirection` → 闭合曲线与 `ThunderstormArea` → `MeteorologicalTheme` 与气象 GeoJSON 适配器 → `playground/studio` 接入、文档站 API 示例与 7 版本 OpenLayers 兼容及浏览器质量验收）。
- **参考图已知缺陷提醒**：本轮参考示意图（图 1 静止锋最右侧）中最后一个红半圆超出了底线终点并倒压回蓝色段；实施阶段须以本 Spec 的 **FR-6 / ID-5** 为准，严格避免复刻该缺陷。
- **规范边界**：锋面与飑线默认图例参考 NOAA/NWS 地面天气分析规范；脊轴、槽轴、切变线、辐合线与雷暴区默认样式仅为工程示意，落地业务项目时须通过 `MeteorologicalTheme` 注入所选业务规范。
