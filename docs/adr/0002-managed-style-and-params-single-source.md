# 核心层统一托管样式与图形参数单一数据源

`ol-plot` 核心层将扩展图形的 `params` 统一为 `Feature` 与几何同步的单一 JSON 数据源，完整纳入 `PlotStore` 快照、撤销/重做、`copy` 与场景序列化往返；同时将 `ShapeRegistry` 派生的动态样式标记为受保护的托管样式，禁止经 `PlotStore.setStyle()` 被静态样式意外覆写。

## Considered Options

- **保持核心层不变，由气象扩展自行绕开 `PlotStore` 记录历史**：沿用早期 `playground/studio` 修改 `Marker` 参数的做法（手动改 `geometry.get('params')`、重建 `Style` 并直接调用 `plot.history.record()`）。但 `PlotStore.update()`、`PlotStore.copy()` 与 `ShapeRegistry` 几何重算仍无法感知参数变化，每个新扩展都要重复编写易出错的旁路历史代码，且通用属性栏调用 `store.setStyle()` 会静默抹掉 `Style.renderer`。
- **扩展 `PlotUtils.getStyleCode()` 尝试序列化自定义渲染器与样式函数**：OpenLayers 的 `Style.renderer`、`hitDetectionRenderer` 与 `StyleFunction` 均包含可执行闭包，无法可靠序列化为安全 JSON。
- **核心层 `params` 单一数据源 + 托管样式保护（已采纳）**：托管样式要素在序列化时跳过 `style` 快照、仅持久化控制点与最新 `params`，恢复与拷贝时由 `ShapeRegistry` 重新解析样式；所有动态属性变更经 `PlotStore.update()` 自动完成重绘与撤销/重做。

## Consequences

- `ShapeRegistry` 创建的几何在重算时必须读取最新 `params` 而非冻结的创建期闭包；`PlotUtils.getFeatures()` 优先读取要素当前 `params` 的隔离副本。
- 对已标记托管样式的要素调用 `PlotStore.setStyle()` 将返回 `false`；业务 UI 需通过更新 `params` 或主题配置修改外观（绘制初始化时显式传入 `style` 仍作为非托管静态样式放行）。
- 旧有 `markerManagedStyle` 标记需保持向后兼容读取，确保既有 `ol-plot/markers` 场景快照与测试零回归。
