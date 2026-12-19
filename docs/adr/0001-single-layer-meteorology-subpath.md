# 气象标绘采用独立可选子路径并共享单图层逻辑分层

气象人工标绘以独立可选子路径 `ol-plot/meteorology` 发布，全部 12 类对象共存于 `Plot` 的单一正式矢量图层，通过样式 `zIndex` 实现“雷暴面在下、天气线在上、标签置顶”的逻辑分层，而不拆分独立的线/面物理图层。

## Considered Options

- **物理双矢量图层（`PlotLineLayer` + `PlotAreaLayer`）**：沿用传统气象 GIS 的按几何类型分图层思路，便于整层显隐。但 `ol-plot` 的 `PlotDraw`、`PlotStore`、`PlotHistory`、多选工作流（`workflow`）与 `exportScene` 均围绕单一正式矢量层运转；强拆双图层要么维护两个 `Plot` 实例导致撤销栈与编辑互斥割裂，要么大幅改造核心层支持多 Source。去除降水区与等风速线后，12 类对象中仅 1 类为闭合面（`ThunderstormArea`），物理分层的收益远低于架构复杂度。
- **并入 `ol-plot/core` 主包**：省去一次注册调用，但会把气象曲线内核、8 类复杂线符号渲染器与主题配置全部打包进通用标绘核心，违背 `ol-plot/core` 轻量化与隔离红线。
- **独立子路径 + 单图层 `zIndex` 逻辑分层（已采纳）**：核心包零增量，完整复用单一 `PlotStore` / `PlotHistory` / `InteractionLease` / `PlotEdit` 生命周期，业务层按类显隐通过属性过滤或样式可见性实现。

## Consequences

- `ol-plot/meteorology` 必须在场景导入（`importScene` / `addFeatures`）之前注册到目标 `Plot` 实例的 `ShapeRegistry`。
- 若未来业务重新引入大批量多层嵌套面（如多级降水区）且要求独立的 OpenLayers 图层级滤镜/透明度控制，届时再评估在应用层挂载独立 `Plot` 实例或扩展多 Source 支持。
