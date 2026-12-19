# 开发验证清单

验证范围按风险递增。命令默认从仓库根目录运行。

## 快速迭代

```bash
pnpm --filter ol-plot type-check
pnpm --filter ol-plot test-only
pnpm docs:build
```

Demo 或全站托管构建还需运行对应命令：

```bash
pnpm site:build                  # 联合构建 VitePress 文档站与 Studio（输出至 docs/.vitepress/dist 与 docs/.vitepress/dist/studio/）
pnpm --dir playground/single build
pnpm --dir playground/vue2 build
pnpm --dir playground/vue3 build
```

## SDK 完整检查

```bash
pnpm lint
pnpm type-check
pnpm test
pnpm site:build
```

其中 `pnpm site:build` 通过 `scripts/build-site.cjs` 依次构建核心 SDK、VitePress 文档站与配置了 `/ol-plot/studio/` 资源基准路径的 `playground/studio`，并将 Studio 产物集成复制到 `docs/.vitepress/dist/studio/`，与 GitHub Pages 发布产物保持完全一致。可通过 `pnpm docs:serve` 在本地同时预览 `/ol-plot/` 文档站与 `/ol-plot/studio/` 在线工作台。

涉及 OpenLayers API、Interaction 或事件时，按 `.github/workflows/ci.yml` 的矩阵分别安装 `6.15.0`、`6.15.1`、`7.5.2`、`8.2.0`、`9.2.4`、`10.9.0`、`10.11.0`，对每个版本运行 SDK 类型检查与 `test:compat`。本地切换依赖不得提交 lockfile 的临时版本变化。

## 浏览器验收

- 点、折线、多边形各绘制一次。
- 折线或多边形双击结束时地图层级保持不变。
- 绘制取消后恢复宿主地图双击缩放状态。
- 选中图形后可以激活和取消编辑，控制点与鼠标状态正确清理。
- 修改点大小、线宽、填充与边框后，画面和数值同步。
- 保存、清空、恢复后几何及样式一致。
- 375px、768px 与桌面宽度下无横向溢出，地图与主要操作可用。

## 提交前检查

- `git diff --check` 无空白错误。
- 没有提交 `dist`、`.vitepress/cache`、`.vitepress/dist` 或 coverage。
- 代码、公开类型、用户文档与 Demo 描述一致。
- 未修改与任务无关的用户工作区内容。

## 浏览器回归脚本

先构建核心包、ol-plot-vue 和独立示例，再用 `pnpm --dir playground/single exec vite preview --host 127.0.0.1 --port 4517` 启动预览。按照 CI 的 browser 步骤安装 Playwright 和 Chromium，运行 `node scripts/browser-smoke.cjs`。可用 CHROME_PATH 指向本地浏览器，PLOT_URL 覆盖预览地址。脚本使用独立浏览器上下文，屏蔽在线底图请求。

## 控件及子入口

完成核心包构建后执行 `node scripts/check-sdk.cjs`，校验完整包、核心、编辑器与样式产物存在并输出 gzip 字节数供观测（暂不设置硬性体积上限），同时检查仅导入 core 时没有控件 DOM 类名或面运算依赖。执行 `pnpm exec tsc --strict --noEmit --moduleResolution bundler --target es2020 --module esnext playground/single/src/index.ts playground/single/src/consumer-check.ts` 校验业务消费和公开声明。

安装 Playwright 和 Chromium 后执行 `node scripts/browser-quality.cjs`。两个场景分别使用 3857 / zoom 4 / DPR 1 和 4326 / zoom 7 / 旋转 0.5 弧度 / DPR 2。预热后分别重复挂载销毁 250 次，强制 GC 后记录堆用量。断言卸载无残留节点、截图恢复到挂载前、重挂截图与首次挂载一致。此项为同轮截图比较，不替代跨版本视觉基线或长期泄漏测试。

### 编辑、视图与跨版本截图

- 构建 SDK 后运行 `node scripts/view-regression.cjs`。检查快速完成绘制、插入和拖动顶点、吸附与右键删除、批量事务回滚、跨投影粘贴和正常双击缩放。脚本捕获页面异常。
- `node scripts/browser-parity.cjs /path/to/other/packages/ol-plot` 使用当前 SDK 的 OL 版本为对照。后续每个路径应提供 dist 和可解析的独立 ol 依赖。同一 Chromium 中渲染闭合曲线、尺寸文字和编号，480 × 320 图像中任一 RGB 通道差异超过 24 的像素必须少于 0.5%。只传当前包可检查画面非空，跨版本比较须传其他路径。
- `node scripts/browser-quality.cjs` 另在 DPR 1 下循环 1000 次新建地图、绘制、编辑、取消和销毁。释放测试自身引用后通过 Chrome DevTools Protocol 强制回收并检查 Plot 实例和地图节点。此项不能覆盖实体触控设备或长时间运行的所有泄漏。
- 构建 SDK 与 `playground/studio` 后运行 `node scripts/browser-meteorology.cjs`（已接入 `scripts/browser-checks.sh`；与 `browser-quality.cjs` 相同，按需传入 `NODE_PATH` 与 `CHROME_PATH`）。脚本在真实 Chromium 中基于 `ol-plot/core`、`ol-plot/meteorology` 与 `ol-plot/export-map` 验证全部 14 类气象图形（含 `WeatherArea` 与 `PrecipitationArea`）在 `EPSG:3857`（DPR 1）与 `EPSG:4326`（旋转 `0.5 rad`、DPR 2）下的非空渲染、`StationaryFront` 端点防越界、命中检测与单图层 `zIndex` 层叠（`ThunderstormArea` 位于 `ColdFront` 下方）、`ThunderstormArea` 按屏幕面积分档（`< 1800 CSS px²` 为 0、中等面积 1 个、大面最多 3 个且裁切在面内）、`'dom'` / `'canvas'` 控制点拖拽与顶点增删、一键翻转/反向与单部件 `appendPart`/`drawHole` 拦截、场景与气象 GeoJSON（含 `hollow`/`frontActivity`、`WeatherArea` 参数、`snake_case` 及自定义别名）往返、`exportMap` 无画布污染 PNG 导出（排除编辑控制点）、1000 次创建/绘制/编辑/销毁循环 0 泄漏，以及对构建产物 `playground/studio/dist` 的端到端工作台回归与 `1440px` / `768px` / `375px` 零横向溢出检查。

### 浏览器全局包

- 执行 `node scripts/browser-umd.cjs`，直接加载 OL 的 dist/ol.js 和本项目的 dist/ol-plot.js。可追加多个隔离的 packages/ol-plot 路径。测试先确认 OL 实际合成了双击，再检查远端点击不改变中心、分辨率和宿主交互状态，同时覆盖连续点绘、文本 Overlay、场景重建与销毁。OL 6 的全局包需从对应官方 release 的 dist.zip 解压，设置 `OL_RELEASES` 指向包含 v6.15.0-dist 或 v6.15.1-dist 的目录。

### 两个实际示例的视图回归

构建 SDK、Vue 包、独立示例和文档后运行 `bash scripts/browser-checks.sh`。脚本从 NODE_PATH 加载已安装的 Playwright，启动本地生产预览，退出时关闭预览。可用 PLOT_PORT 和 DOCS_PORT 指定空闲端口。已有预览时可直接设置 PLOT_URL 与 DOCS_URL 并运行 `node scripts/playground-view.cjs`，DOCS_URL 需指向完整示例页。检查覆盖三种宽度、完成点绘后快速点击远处、取消及重新激活时地图尺寸与控制点位置。文档页先清空初始图形，避免将正常吸附误判为视图漂移。
