# ol-plot-vue

[![npm version](https://badgen.net/npm/v/ol-plot-vue)](https://npm.im/ol-plot-vue)
[![Vue 2 & 3](https://img.shields.io/badge/Vue-2.7%2B%20%7C%203.x-42b883.svg)](https://sakitam-fdd.github.io/ol-plot/examples/vue)
[![license](https://img.shields.io/badge/license-MIT-635bff.svg)](https://github.com/sakitam-fdd/ol-plot/blob/master/LICENSE)

基于 [`vue-demi`](https://github.com/vueuse/vue-demi) 构建的 `ol-plot` 标绘工具面板组件，同时支持 **Vue 2.7+** 与 **Vue 3**。内置全部 29 种内置标绘符号的自适应明暗主题内联 SVG 图标、触屏友好的回退/完成/取消绘制操作栏以及基础样式编辑面板。

**[在线工作台 (Studio)](https://sakitam-fdd.github.io/ol-plot/studio/) · [完整文档](https://sakitam-fdd.github.io/ol-plot/) · [Vue 3 集成指南](https://sakitam-fdd.github.io/ol-plot/examples/vue)**

## 安装

```bash
pnpm add ol ol-plot ol-plot-vue
```

> 请确保打包器只解析单一一份 `ol` 运行时（在 Vite 中配置 `resolve: { dedupe: ['ol'] }`），避免 `instanceof Map` 校验失败。

## 核心特性

- **Vue 2.7+ & Vue 3 双版本兼容**：基于 `vue-demi` 统一封装，同一套组件接口无缝接入 Vue 2 与 Vue 3 项目。
- **全量自适应 SVG 图标覆盖**：内置全部 29 种内置标绘符号的 `currentColor` 内联 SVG 图标，自动适配浅色与深色主题；传入自定义图形或气象符号时自动渲染兜底矢量图标，零断图、不抛错。
- **Vue 3 响应式代理安全（`toRaw`）**：组件内部对传入的 `map` 自动执行 `toRaw()` 解包，避免 Vue 3 Proxy 破坏 OpenLayers 私有字段；仍推荐业务侧优先使用 `shallowRef<Map>()` 持有地图实例。
- **受管样式（`managedStyle`）保护**：选中由 `ol-plot/meteorology`、`ol-plot/markers` 或自定义 `ShapeRegistry` 样式工厂创建的受管图形时，面板自动隐藏通用填充/边框控件并给出提示，避免覆写动态渲染器。
- **触屏与键盘可访问性**：全部工具与面板按钮均为原生 `<button type="button">`，具备可见焦点态与禁用态；“回退一点 / 完成绘制 / 取消绘制”随绘制会话状态自动联动。

## Props

| 属性 | 类型 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `map` | `ol/Map` | 是 | — | 已挂载的 OpenLayers `Map` 实例。组件内部已兼容 `toRaw()`，仍建议在 Vue 3 中使用 `shallowRef` 持有地图实例。 |
| `plots` | `PlotToolItem[]` | 否 | 内置 29 种符号 | 自定义工具栏列表，每项包含 `{ id, name, alias, src? }`。传入自定义或气象图形时会自动回退到兜底 SVG 图标，不会抛错。 |

## Events

| 事件名 | 参数 | 说明 |
| --- | --- | --- |
| `close` | 无 | 用户点击面板右上角“关闭”按钮时触发（同时取消未完成的绘制会话） |
| `showMin` | 无 | 用户点击面板右上角“最小化”按钮时触发 |

## Vue 3 使用示例

```vue
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, toRaw } from 'vue'
import Map from 'ol/Map.js'
import View from 'ol/View.js'
import TileLayer from 'ol/layer/Tile.js'
import OSM from 'ol/source/OSM.js'
import { fromLonLat } from 'ol/proj.js'
import OlPlotVue from 'ol-plot-vue'
import 'ol/ol.css'
import 'ol-plot/style.css'
import 'ol-plot-vue/dist/style.css'

const mapEl = ref<HTMLElement>()
const map = shallowRef<Map>()
const visible = ref(true)

onMounted(() => {
  if (!mapEl.value) return
  map.value = new Map({
    target: mapEl.value,
    layers: [new TileLayer({ source: new OSM() })],
    view: new View({ center: fromLonLat([116.4, 39.9]), zoom: 6 }),
  })
})

onBeforeUnmount(() => {
  map.value?.setTarget(undefined)
  map.value = undefined
})
</script>

<template>
  <div class="map-shell">
    <div ref="mapEl" class="map-canvas" />
    <OlPlotVue
      v-if="visible && map"
      :map="toRaw(map)"
      @close="visible = false"
      @showMin="visible = false"
    />
  </div>
</template>
```

## Vue 2 使用示例

```vue
<template>
  <div class="map-shell">
    <div ref="mapEl" class="map-canvas" />
    <ol-plot-vue
      v-if="visible && map"
      :map="map"
      @close="visible = false"
      @showMin="visible = false"
    />
  </div>
</template>

<script>
import Map from 'ol/Map'
import View from 'ol/View'
import TileLayer from 'ol/layer/Tile'
import OSM from 'ol/source/OSM'
import OlPlotVue from 'ol-plot-vue'
import 'ol/ol.css'
import 'ol-plot/style.css'
import 'ol-plot-vue/dist/style.css'

export default {
  components: { OlPlotVue },
  data() {
    return {
      map: null,
      visible: true,
    }
  },
  mounted() {
    this.map = new Map({
      target: this.$refs.mapEl,
      layers: [new TileLayer({ source: new OSM() })],
      view: new View({ center: [12958000, 4852000], zoom: 5 }),
    })
  },
  beforeDestroy() {
    if (this.map) {
      this.map.setTarget(undefined)
      this.map = null
    }
  },
}
</script>
```

完整指南与在线交互工作台：<https://sakitam-fdd.github.io/ol-plot/> · <https://sakitam-fdd.github.io/ol-plot/studio/>

## License

MIT
