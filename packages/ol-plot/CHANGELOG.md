# ol-plot

## 4.3.0

### Minor Changes

- [`9547e93a54f63d487947cd7481d74645db5a895d`](https://github.com/sakitam-fdd/ol-plot/commit/9547e93a54f63d487947cd7481d74645db5a895d) Thanks [@sakitam-fdd](https://github.com/sakitam-fdd)! - 新增可选框选编辑控件、吸附与行为注册、场景交换和事务历史，完善文本生命周期与 Vue 地图切换清理。保留现有 API 和 OpenLayers 6.15 至 10 的兼容范围。

  修复快速结束绘制时触发地图双击缩放的问题。新增可选编辑工作流、顶点工具和编辑吸附，支持跨实例复制、精确修改控制点和显式编辑事务。

## 4.2.0

### Minor Changes

- [`a74ba29ce71784ebd1fd4fb028cd8d1c5b325ae9`](https://github.com/sakitam-fdd/ol-plot/commit/a74ba29ce71784ebd1fd4fb028cd8d1c5b325ae9) Thanks [@sakitam-fdd](https://github.com/sakitam-fdd)! - Modernize the SDK and documentation platform:

  - support and continuously verify OpenLayers 6.15 through 10.x
  - add typed options, named exports, stable style exports and instance cleanup
  - make pointer tolerance projection-independent and harden degenerate geometry handling
  - optimize curve sampling and correct factorial/binomial calculations
  - add the VitePress 2 documentation site and interactive examples
  - prevent a finishing drawing double-click from triggering map zoom across OpenLayers 6–10
  - add point, line and area style editing plus activate, cancel, save and restore Demo workflows

## 4.1.10

### Patch Changes

- [`dda6ab2`](https://github.com/sakitam-fdd/ol-plot/commit/dda6ab237db2293fe53f5d4195681cfd341f2b6a) Thanks [@sakitam-fdd](https://github.com/sakitam-fdd)! - fix: RectAngle fill options

## 4.1.9

### Patch Changes

- [`6f4c382`](https://github.com/sakitam-fdd/ol-plot/commit/6f4c3827b1195d91d180a9cbee1c124ce45d0be2) Thanks [@sakitam-fdd](https://github.com/sakitam-fdd)! - fix bugs

## 4.1.8

### Patch Changes

- 4adb920: fix: draw event

## 4.1.7

### Patch Changes

- b8a8055: feat: add TextArea event (drawStart, drawEnd)

## 4.1.6

### Patch Changes

- 0f8524c: fix: PlotType export and Rect draw

## 4.1.5

### Patch Changes

- 8180246: fix: ci error

## 4.1.4

### Patch Changes

- 68913ec: bump version

## 4.1.3

### Patch Changes

- 4169a63: fix vue2

## 4.1.2

### Patch Changes

- 7ff6a0f: fix pkg main field

## 4.1.1

### Patch Changes

- dce5cdc: fix bugs

## 4.1.0

### Minor Changes

- 21ef6f7: add new shape

## 4.0.0

### Major Changes

- 9095a5b: update version
