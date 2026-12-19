import { defineConfig } from 'vitepress';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  lang: 'zh-CN',
  title: 'OL Plot',
  description: '面向 OpenLayers 6–10 的高性能地图标绘 SDK',
  base: '/ol-plot/',
  cleanUrls: true,
  lastUpdated: true,
  ignoreDeadLinks: [/^\/studio(?:\/.*)?$/, /^\/ol-plot\/studio(?:\/.*)?$/],
  sitemap: { hostname: 'https://sakitam-fdd.github.io' },
  head: [
    [
      'link',
      {
        rel: 'icon',
        type: 'image/svg+xml',
        href: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='8' fill='%23635bff'/%3E%3Cpath d='M7 22 16 7l9 15-9-4.5Z' fill='none' stroke='%23ffffff' stroke-width='2.4' stroke-linejoin='round'/%3E%3Ccircle cx='16' cy='11' r='2.2' fill='%2351d7b7'/%3E%3C/svg%3E",
      },
    ],
    ['meta', { name: 'theme-color', content: '#635bff' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:title', content: 'OL Plot — OpenLayers 标绘与气象手绘 SDK' }],
    ['meta', { property: 'og:description', content: '29 种内置标绘符号、14 类手绘气象线面、7 个按需子模块、ShapeRegistry 可扩展架构与在线态势工作台，兼容 OpenLayers 6–10。' }],
    ['meta', { property: 'og:image', content: 'https://sakitam-fdd.github.io/ol-plot/images/studio-workspace.png' }],
  ],
  themeConfig: {
    siteTitle: 'OL Plot',
    nav: [
      { text: '指南', link: '/guide/getting-started' },
      { text: 'SDK', link: '/sdk/core-api' },
      { text: '在线工作台', link: '/studio/', target: '_blank' },
      { text: '在线示例', link: '/examples/playground' },
      { text: '开发', link: '/development/architecture' },
      {
        text: 'v4.2',
        items: [
          { text: '版本兼容', link: '/guide/compatibility' },
          { text: '迁移指南', link: '/guide/migration' },
          { text: '更新日志', link: 'https://github.com/sakitam-fdd/ol-plot/blob/master/CHANGELOG.md' },
        ],
      },
    ],
    sidebar: {
      '/guide/': [
        {
          text: '开始使用',
          items: [
            { text: '快速开始', link: '/guide/getting-started' },
            { text: '按需模块化引入', link: '/guide/modular' },
            { text: '自定义扩展开发', link: '/guide/extensibility' },
            { text: 'OpenLayers 兼容', link: '/guide/compatibility' },
            { text: '迁移指南', link: '/guide/migration' },
          ],
        },
      ],
      '/sdk/': [
        {
          text: 'SDK 参考',
          items: [
            { text: '核心 API', link: '/sdk/core-api' },
            { text: '算法与性能', link: '/sdk/algorithms' },
          ],
        },
      ],
      '/examples/': [
        {
          text: '示例',
          items: [
            { text: '在线工作台 (Studio)', link: '/studio/', target: '_blank' },
            { text: '交互式 Playground', link: '/examples/playground' },
            { text: '气象专业手绘', link: '/examples/meteorology' },
            { text: '自定义扩展与渲染', link: '/examples/custom-shapes' },
            { text: '原生 JavaScript', link: '/examples/vanilla' },
            { text: 'Vue 3', link: '/examples/vue' },
          ],
        },
      ],
      '/development/': [
        {
          text: '项目开发',
          items: [
            { text: 'SDK 架构', link: '/development/architecture' },
            { text: 'OpenLayers 兼容实现', link: '/development/openlayers-compatibility' },
            { text: 'Demo 规范', link: '/development/demos' },
            { text: '验证清单', link: '/development/verification' },
          ],
        },
      ],
    },
    outline: { level: [2, 3], label: '本页内容' },
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/sakitam-fdd/ol-plot' }],
    editLink: {
      pattern: 'https://github.com/sakitam-fdd/ol-plot/edit/master/docs/:path',
      text: '在 GitHub 上编辑此页',
    },
    lastUpdated: { text: '最后更新' },
    docFooter: { prev: '上一页', next: '下一页' },
    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Copyright © 2017–present sakitam-fdd',
    },
  },
  vite: {
    resolve: {
      dedupe: ['ol'],
      alias: [
        {
          find: /^ol-plot\/(core|editor|topology|export-map|workflow|markers|meteorology)$/,
          replacement: `${fileURLToPath(new URL('../../packages/ol-plot/modules/', import.meta.url))}$1.ts`,
        },
        {
          find: /^ol-plot$/,
          replacement: fileURLToPath(new URL('../../packages/ol-plot/src/index.ts', import.meta.url)),
        },
        {
          find: '@',
          replacement: fileURLToPath(new URL('../../packages/ol-plot/src', import.meta.url)),
        },
      ],
    },
  },
});
