---
layout: home

hero:
  name: OL Plot
  text: 把复杂标绘，变成清晰的地图交互
  tagline: 面向 OpenLayers 6.15–10 的 TypeScript 标绘 SDK。29 种内置符号、14 类手绘气象线面、7 个按需子模块与 ShapeRegistry 可扩展内核，一套 API 覆盖原生 JS 与 Vue。
  actions:
    - theme: brand
      text: 进入在线工作台 (Studio)
      link: /studio/
      target: _blank
    - theme: alt
      text: 快速开始
      link: /guide/getting-started
    - theme: alt
      text: 气象手绘示例
      link: /examples/meteorology
    - theme: alt
      text: 自定义扩展
      link: /examples/custom-shapes
  image:
    src: /images/ol-plot-hero.png
    alt: OL Plot 地图标绘与气象手绘 SDK

features:
  - icon: ◎
    title: 全量标绘与刚体编辑
    details: 内置 29 种标绘符号与 7 类扩展几何，支持多部件与多边形挖洞、旗帜/矩形/椭圆刚体旋转、DOM/Canvas 双模式控制点、智能吸附与撤销重做。
  - icon: ☁
    title: 专业气象手绘引擎
    details: ol-plot/meteorology 提供 14 类主观手绘气象线面，支持急弯防碰撞、高空空心锋与锋生锋消、WeatherArea 扇贝云边与多图案填充及气象 GeoJSON 往返。
  - icon: ❖
    title: 开放可扩展架构
    details: 提供实例级 ShapeRegistry、getPlotParams / patchPlotParams 参数托管、公开向心 Catmull-Rom 与 DPR 屏幕空间渲染基元，及 registerWeatherSymbol 符号注入。
  - icon: ⬡
    title: 空间拓扑与高清出图
    details: ol-plot/topology 内置 18 个空间布尔运算、切割、合并、抽稀、缓冲与量算函数；ol-plot/export-map 支持无画布污染的高清 PNG 导出。
  - icon: ◫
    title: 按需模块化与多框架
    details: 7 个独立 ESM 子路径确保 ol-plot/core 零污染轻量隔离；配套 ol-plot-vue 基于 vue-demi 同时兼容 Vue 2.7+ 与 Vue 3。
  - icon: ✓
    title: OpenLayers 6–10 全矩阵兼容
    details: 严格遵循 ol >=6.15.0 <11 契约并经 7 个 OL 版本 CI 矩阵验证，保持 ol externalize，完整恢复宿主地图 Interaction 租约状态。
---

<script setup>
import { withBase } from 'vitepress'
</script>

<section class="home-section showcase-section" aria-labelledby="showcase-heading">
  <span class="section-eyebrow">Visual Showcase</span>
  <h2 id="showcase-heading">从全功能态势工作台，到专业气象与业务扩展</h2>
  <p>每个核心能力均可在浏览器中直接体验：打开独立的在线态势工作台（Studio），或进入对应示例页即时调试参数与代码。</p>
  <article class="showcase-feature">
    <div class="showcase-media">
      <a :href="withBase('/studio/')" target="_blank" rel="noopener noreferrer" class="showcase-image-link" aria-label="打开在线工作台 (Studio)">
        <img :src="withBase('/images/studio-workspace.png')" alt="OL Plot 在线态势标绘工作台 (Studio) 界面预览" loading="eager" decoding="async" />
      </a>
    </div>
    <div class="showcase-body">
      <span class="showcase-badge">First-Class Online Studio</span>
      <h3>在线态势标绘工作台（Studio）</h3>
      <p>集成 62+ 自适应明暗主题 SVG 图标、全量 29 种内置符号、7 类扩展几何与 14 类气象手绘图形；内置多部件与挖洞、旗帜/矩形/椭圆刚体旋转、空间拓扑运算、标准化属性检查器、场景快照与 1K/10K 压测。</p>
      <div class="showcase-actions">
        <a :href="withBase('/studio/')" target="_blank" rel="noopener noreferrer" class="showcase-btn showcase-btn-primary">进入在线工作台 (Studio) ↗</a>
        <a :href="withBase('/examples/playground')" class="showcase-btn showcase-btn-secondary">交互式 Playground</a>
      </div>
    </div>
  </article>
  <div class="showcase-grid">
    <article class="showcase-card">
      <a :href="withBase('/examples/meteorology')" class="showcase-image-link" aria-label="查看气象专业手绘示例">
        <img :src="withBase('/images/meteorology-plotting.png')" alt="ol-plot/meteorology 14 类专业气象主观手绘线面示例" loading="eager" decoding="async" />
      </a>
      <div class="showcase-card-body">
        <span class="showcase-badge">ol-plot/meteorology</span>
        <h3>专业气象主观手绘引擎</h3>
        <p>覆盖 4 类锋面（冷/暖/静止/锢囚含空心锋与锋生锋消）、7 类槽脊/切变/急流/流线、雷暴区、降水落区及通用 <code>WeatherArea</code> 扇贝云边与多图案填充，支持一键翻转侧向与气象 GeoJSON 往返。</p>
        <div class="showcase-actions">
          <a :href="withBase('/examples/meteorology')" class="showcase-btn showcase-btn-secondary">体验气象手绘示例 →</a>
        </div>
      </div>
    </article>
    <article class="showcase-card">
      <a :href="withBase('/examples/custom-shapes')" class="showcase-image-link" aria-label="查看自定义扩展与渲染示例">
        <img :src="withBase('/images/custom-extensibility.png')" alt="ShapeRegistry 与屏幕空间渲染基元自定义扩展示例" loading="eager" decoding="async" />
      </a>
      <div class="showcase-card-body">
        <span class="showcase-badge">ShapeRegistry &amp; Primitives</span>
        <h3>开放式自定义扩展与屏幕空间渲染</h3>
        <p>约 30 行代码即可复用向心 Catmull-Rom 曲线与 DPR 安全屏幕空间渲染器注册业务专属图形，并支持 <code>registerWeatherSymbol</code> 自定义符号表、<code>ol-plot/markers</code> 及 <code>canvas</code> / <code>dom</code> 控制点实时切换。</p>
        <div class="showcase-actions">
          <a :href="withBase('/examples/custom-shapes')" class="showcase-btn showcase-btn-secondary">体验自定义扩展 →</a>
          <a :href="withBase('/guide/extensibility')" class="showcase-link">阅读扩展指南</a>
        </div>
      </div>
    </article>
  </div>
</section>

<section class="home-section" aria-labelledby="playground-heading">
  <span class="section-eyebrow">Try it now</span>
  <h2 id="playground-heading">文档就是可以运行的产品</h2>
  <p>直接在下方地图上点选标绘符号、拖拽控制点与调整样式，也可前往 <a :href="withBase('/studio/')" target="_blank" rel="noopener noreferrer">在线工作台 (Studio)</a>、<a :href="withBase('/examples/meteorology')">气象专业手绘</a> 或 <a :href="withBase('/examples/custom-shapes')">自定义扩展与渲染</a> 体验完整按需子模块。</p>
  <ClientOnly>
    <PlotPlayground />
  </ClientOnly>
</section>

<style scoped>
.showcase-section {
  margin-top: 40px;
}

.showcase-feature {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 28px;
  align-items: center;
  margin-top: 28px;
  padding: 20px;
  border: 1px solid var(--vp-c-divider);
  border-radius: 16px;
  background: var(--vp-c-bg-soft);
}

.showcase-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 24px;
  margin-top: 24px;
}

.showcase-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid var(--vp-c-divider);
  border-radius: 16px;
  background: var(--vp-c-bg-soft);
}

.showcase-image-link {
  display: block;
  overflow: hidden;
  border-radius: 12px;
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  transition: transform 0.2s ease, box-shadow 0.2s ease;
}

.showcase-card .showcase-image-link {
  border: 0;
  border-bottom: 1px solid var(--vp-c-divider);
  border-radius: 0;
}

.showcase-image-link:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 32px rgba(15, 23, 42, 0.12);
}

.showcase-image-link:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

.showcase-image-link img {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 16 / 10;
  object-fit: cover;
  object-position: top center;
}

.showcase-body,
.showcase-card-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.showcase-card-body {
  flex: 1;
  padding: 20px;
}

.showcase-badge {
  display: inline-flex;
  align-self: flex-start;
  padding: 3px 10px;
  border-radius: 999px;
  background: var(--vp-c-brand-soft);
  color: var(--vp-c-brand-1);
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.showcase-body h3,
.showcase-card-body h3 {
  margin: 0;
  font-size: 22px;
  line-height: 1.3;
  letter-spacing: -0.02em;
  color: var(--vp-c-text-1);
}

.showcase-card-body h3 {
  font-size: 19px;
}

.showcase-body p,
.showcase-card-body p {
  margin: 0;
  font-size: 14.5px;
  line-height: 1.65;
  color: var(--vp-c-text-2);
}

.showcase-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  margin-top: auto;
  padding-top: 6px;
}

.showcase-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 8px 16px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 600;
  text-decoration: none;
  transition: background-color 0.2s ease, border-color 0.2s ease, color 0.2s ease;
}

.showcase-btn-primary {
  background: var(--vp-c-brand-1);
  color: #ffffff;
}

.showcase-btn-primary:hover {
  background: var(--vp-c-brand-2);
  color: #ffffff;
}

.showcase-btn-secondary {
  border: 1px solid var(--vp-c-divider);
  background: var(--vp-c-bg);
  color: var(--vp-c-text-1);
}

.showcase-btn-secondary:hover {
  border-color: var(--vp-c-brand-1);
  color: var(--vp-c-brand-1);
}

.showcase-link {
  font-size: 14px;
  font-weight: 500;
  color: var(--vp-c-brand-1);
  text-decoration: none;
}

.showcase-link:hover {
  text-decoration: underline;
}

.showcase-btn:focus-visible,
.showcase-link:focus-visible {
  outline: 2px solid var(--vp-c-brand-1);
  outline-offset: 2px;
}

@media (max-width: 960px) {
  .showcase-feature,
  .showcase-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 640px) {
  .showcase-feature {
    padding: 14px;
    gap: 18px;
  }

  .showcase-card-body {
    padding: 16px;
  }
}
</style>
