# OpenLayers 兼容实现规范

SDK 的支持范围是 `ol >= 6.15.0 < 11`。公开兼容说明见 [`OpenLayers 多版本兼容`](/guide/compatibility)。

## 依赖与导入

- `ol` 必须同时保持为 `peerDependency` 和开发测试依赖。
- `packages/ol-plot/vite.config.ts` 必须 externalize `ol` 及所有 `ol/*` 子路径。
- SDK 源码可沿用兼容的模块入口；文档和应用示例优先使用带 `.js` 后缀的官方 ESM 路径。
- 不增加第二份 OpenLayers、私有深层路径或只存在于最新主版本的导出。

## Interaction 所有权

OL Plot 只能通过按宿主 `Map` 共享的引用计数租约（`InteractionLease`）临时改变所需 Interaction，并准确恢复进入前状态：

1. 查找全部匹配的目标 Interaction 实例（`DragPan` / `DoubleClickZoom`），按实例记录各自的 `getActive()`，并在租约期间监听 `change:active` 以及交互集合的 `add`/`remove`。
2. 任意借用方进入绘制或编辑期间调用 `setActive(false)`；多个内部模块或同地图多个 `Plot` 实例并发借用时，仅在最后一个借用方释放后恢复。
3. 租约期间（含延迟恢复窗口内）若宿主主动修改 `active`，以宿主最新值更新恢复目标（若宿主设为 `true`，保持禁用直到释放后再还原为 `true`）；租约期间新增的匹配实例同步纳入，被移除的实例立即还原。
4. 完成、取消、异常退出和销毁时按实例恢复目标值，且不得覆盖宿主原有禁用态。
5. 若完成发生在 `dblclick` 事件中，恢复操作必须延迟到当前浏览器事件栈结束，避免 `DoubleClickZoom` 接收同一次事件；挂起恢复期间实例销毁不得丢弃已安排的恢复任务。
6. 延迟恢复执行前若有借用方重新激活工具，必须取消待执行的恢复任务并沿用既有快照，防止旧任务重新启用 Interaction 或覆盖原始状态。

优先使用 OpenLayers 6.15 已存在的稳定方法：`getInteractions()`、`getActive()`、`setActive()`、`on()`、`un()`、`preventDefault()` 与 `stopPropagation()`。

## 兼容矩阵

CI 使用以下代表版本执行类型、构建与测试：

| 主版本 | 验证版本 |
| --- | --- |
| 6 | 6.15.0、6.15.1 |
| 7 | 7.5.2 |
| 8 | 8.2.0 |
| 9 | 9.2.4 |
| 10 | 10.9.0、10.11.0 |

涉及 Interaction、Overlay、样式、事件或模块入口的修改，必须在全部五个代表版本上验证。纯文档改动可只构建文档站。

## 兼容实现检查

- 是否复用公共 API 而非内部字段？
- 是否保存并恢复宿主地图原有状态？
- 同一个完成事件是否可能继续被后续 Interaction 消费？
- 类型声明是否能在兼容下限安装后通过？
- 构建产物是否仍把 `ol` 标为外部依赖？
