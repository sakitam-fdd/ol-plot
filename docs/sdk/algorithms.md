# 算法与性能

OL Plot 的几何算法运行在地图坐标系中，输入是控制点，输出是 OpenLayers `LineString` 或 `Polygon`；屏幕空间渲染基元则在 Canvas2D 物理像素坐标系中以恒定 CSS 像素绘制专业符号。

## 1. 向心 Catmull–Rom 样条（`alpha = 0.5`）

手绘气象线面与通过 `generateCentripetalCatmullRomOpen` / `generateCentripetalCatmullRomClosed` 生成的扩展曲线采用**向心参数化 Catmull–Rom 样条（Centripetal Catmull–Rom, $\alpha = 0.5$）**：

- **参数化步长**：相邻控制点间隔按 $t_{i+1} = t_i + \|P_{i+1} - P_i\|^{\alpha}$（$\alpha = 0.5$）递推，相比均匀参数化（$\alpha = 0$）可彻底消除非均匀落点时的尖点与过冲自交环。
- **零重复节点与点数上限**：相邻曲线段的衔接节点严格去重，并按段数自适应分配采样步数与总点数上限，避免长路径控制点编辑卡顿。
- **跨日界线（`±180°`）经度连续解缠**：在经纬度坐标下，插值前先对相邻控制点执行连续经度解缠（与 `GreatCircle` 一致），确保横跨太平洋的锋面或流线平滑连续不撕裂。

传统内置 `Curve` 与 `ClosedCurve` 也已完成内部衔接节点去重，`FreeHandLine` 与 `FreePolygon` 提交时默认执行像素容差道格拉斯-普克抽稀（`simplifyTolerancePx`），将单笔数百个原始鼠标采样点压缩为紧凑可编辑的控制点集。

## 2. 屏幕空间弧长 `Style.renderer` 与 `hitDetectionRenderer`

锋面齿、流线箭头、辐合线与用户自定义线符号均在 OpenLayers `Style({ renderer, hitDetectionRenderer })` 中基于渲染状态 `state.pixelRatio` 完成屏幕空间恒定像素绘制：

- **弧长参数化与局部标架**：先把当前视图转换后的屏幕折线累计弧长，再用 `sampleLineFrameAtDistance` 在等距 CSS 像素位置采样点坐标、单位切向量 $\mathbf{t}$ 与单位法向量 $\mathbf{n}$。
- **急弯底边锚定与 2D 碰撞剔除**：锋面三角形与半圆的底边两端点直接锚定在 $s \pm \frac{w}{2}$ 的曲线弧长点上，消除凸侧弦隙与凹侧穿刺；当局部转角过大或相邻齿尖 2D 间距过近时自动抑制冲突符号。双虚线切变线在急弯内侧偏移时裁剪反向回折环。
- **动态拓宽拾取带**：`createLineHitDetectionRenderer` 根据 `Math.max(14, lineWidth + 10, symbolSizePx * 2 + lineWidth)` 绘制拾取通道，确保点击伸出脊线的锋面齿尖或双侧辐合箭头也能准确触发选中。
- **双样式数组配对**：遵循 OpenLayers `6.15`–`10.x` 渲染管线约束，带 `renderer` 的主样式与原生 `Text` 标签样式拆分为 `[mainStyle, labelStyle]` 返回，避免 `Text` 被忽略。

## 3. `WeatherArea` `ctx.clip('evenodd')` 图案渲染与旋转不变分档

为保证全版本兼容 OpenLayers `6.15`–`10.x` 并支持无损 JSON 序列化与无污染 `exportMap()`，通用天气落区（`WeatherArea` / `PrecipitationArea`）与 `createAreaPatternRenderer` 不使用 `Fill({ color: CanvasPattern })` 或 OL 9+ 私有 `PatternDescriptor`：

- **奇偶裁剪支持带孔洞多边形**：将外环与所有内环子路径写入同一 Canvas2D 路径后调用 `ctx.clip('evenodd')`，斜线、交叉线、点阵、水平条纹与内置/自定义注册符号（`registerWeatherSymbol`）均自动避让内环空洞，且可与离屏 DPR 缓存配合实现流畅重绘。
- **屏幕空间扇贝云边（`borderStyle: 'scalloped'`）**：沿闭合轮廓屏幕弧长按固定像素弦长迭代绘制外凸圆弧，保证任意缩放级别下云边波瓣比例均匀。
- **旋转不变真实面积分档**：`ThunderstormArea` 依据屏幕多边形真实面积 $|A_{\text{px}}| / \text{dpr}^2$（而非旋转后会膨胀至 2 倍的轴对齐包围盒）决定内部闪电符号数量，旋转地图 `45°` 时不发生闪烁跳变。

## 4. 2 点图形局部正交基刚体旋转

`RectFlag`、`TriangleFlag`、`CurveFlag`、`RectAngle`、`Ellipse`、`RoundedRectangle` 等 2 点图形采用**局部正交基刚体旋转**模型：

- 控制点 `points = [p0, p1]` 始终保持为旋转后的世界坐标对角点（编辑手柄紧贴角点），倾角 $\theta$ 持久化在 `params.rotation` 中。
- 每次生成几何顶点时，以 $\mathbf{u} = (\cos\theta, \sin\theta)$ 与 $\mathbf{v} = (-\sin\theta, \cos\theta)$ 为局部正交基，将对角向量 $p_1 - p_0$ 投影到 $(\mathbf{u}, \mathbf{v})$ 求得局部宽高，再映射回世界坐标。
- 该模型彻底解决了旧版按世界 X/Y 轴正交生成导致的旗杆回弹、宽高压缩与 $\Delta x = 0$ 退化回滚问题，并天然兼容 `getFeatures() -> addFeatures()`、`exportScene()` 与 `PlotHistory`。
- 对 `Circle`、`RegularPolygon`、`Star`、`Annulus`、`Sector`、`AnnularSector`、`Arc`、`Lune` 等标量半径与三点定圆图形，编辑器仅允许等比缩放并禁用单轴拉伸，防止松手弹回变形。

## 5. 基础几何稳健性与复杂度

- 距离热路径采用平方距离比较，`pointermove` 不再每次执行开方。
- 贝塞尔曲线预计算二项式系数，采样循环使用整数索引并精确保留首尾控制点。
- 三点共线的圆弧 / 弓形安全回退为折线或退化多边形，零长度向量、平行线交点与反三角函数输入均带数值保护。
- 箭头身宽插值对 $\sin(\text{angle})$ 与零路径长度做下限钳制，斜矩形使用单位法向与叉积侧向判定，面符号显式闭合首尾环点。

| 算法 | 时间复杂度 | 额外空间 |
| --- | --- | --- |
| 路径总长 / 弧长采样 | $O(n)$ | $O(n)$ |
| 向心 Catmull–Rom（$n$ 控制点，$s$ 采样） | $O(n + s)$ | $O(s)$ |
| 道格拉斯-普克抽稀（平均 / 最坏） | $O(n \log n)$ / $O(n^2)$ | $O(n)$ |
| $n$ 阶贝塞尔、$s$ 个采样 | $O(ns)$ | $O(n + s)$ |
| 二次 B 样条 | $O(ns)$ | $O(s)$ |
| 箭头生成 | $O(n + s)$ | $O(n + s)$ |
| 屏幕空间 `WeatherArea` 图案裁剪 | $O(V + A / d^2)$ | $O(1)$（离屏瓦片复用） |

`FITTING_COUNT` 默认为 `100`，兼顾交互平滑度与实时编辑成本；连续拖动控制点时直接更新既有 Geometry，不重复创建 Feature。
