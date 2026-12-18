# 网格行为插件模板

此目录在仓库内复用 TypeScript 和宿主 SDK。先构建核心包，再在仓库根目录运行
`pnpm --dir playground/single/grid-plugin build`。
在此目录运行 `npm pack --dry-run` 检查 JS 与声明文件。示例只用类型导入，不打包 OpenLayers。

复制到独立仓库时请安装 TypeScript 和包含 registerBehavior API 的 ol-plot 开发版本。
正式发布前需按实际包含该 API 的首个发布版本收紧 peerDependencies 并更改包名。
模板保持 private，不执行发布。

```ts
import { installGrid } from 'ol-plot-grid-example'
const uninstall = installGrid(plot, 100)
plot.plotDraw.activate('Polyline', { behaviors: ['grid'] })
// 在宿主卸载时执行
plot.plotDraw.deactivate()
uninstall()
```

使用 `installExample(plot, 100)` 同时注册 grid 行为及 GridDiamond 两点几何。manifest 声明 registry API 版本 1 和所需方法，版本不匹配时提前失败，图形注册失败会释放已注册行为。调用返回的函数卸载两者。场景恢复前先注册插件。
