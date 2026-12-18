import { PlotTypes, type PlotScene } from 'ol-plot';

export type ToolCategory = 'point' | 'special' | 'line' | 'polygon' | 'arrow' | 'flag' | 'extension';

export type AnnotationKind = 'label' | 'number' | 'callout' | 'dimension';

export interface PlotToolDefinition {
  id: string;
  drawType: PlotTypes | string;
  label: string;
  shortDesc: string;
  category: ToolCategory;
  categoryLabel: string;
  minPoints: number;
  maxPoints: number | null;
  supportsDrag: boolean;
  guideHint: string;
  behaviors?: string[];
  paramPreset?: 'sides' | 'annulus' | 'rounded' | 'star';
  markerKind?: 'Marker' | 'Favorite' | 'WarningMarker' | 'TargetMarker' | 'FlagMarker';
  defaultColor?: string;
  variant?: 'star' | 'heart';
}

export interface AnnotationToolDefinition {
  kind: AnnotationKind;
  drawType: PlotTypes.POINT | PlotTypes.POLYLINE;
  label: string;
  defaultText: string;
  guideHint: string;
}

export interface WalkthroughStep {
  id: string;
  title: string;
  summary: string;
  actionLabel: string;
  actionType: 'tool' | 'select' | 'hole' | 'topology' | 'export';
  toolId?: string;
}

export interface ScenarioPreset {
  id: 'flood' | 'fire' | 'blank';
  name: string;
  subtitle: string;
  centerLonLat: [number, number];
  zoom: number;
  scene: PlotScene;
}

export const CATEGORY_LABELS: Record<ToolCategory | 'all', string> = {
  all: '全部符号',
  special: '特殊标记',
  point: '点位标注',
  line: '线与轨迹',
  polygon: '区域阵面',
  arrow: '态势箭头',
  flag: '指挥旗帜',
  extension: '扩展图形',
};

export const PLOT_TOOL_CATALOG: PlotToolDefinition[] = [
  // 特殊标记点 (6 special markers)
  {
    id: 'Marker',
    drawType: 'Marker',
    label: '标记点',
    shortDesc: '地图图钉定位标识',
    category: 'special',
    categoryLabel: CATEGORY_LABELS.special,
    minPoints: 1,
    maxPoints: 1,
    supportsDrag: false,
    markerKind: 'Marker',
    defaultColor: '#ef4444',
    guideHint: '在地图任意位置单击放置图钉标记点，支持自定义颜色与标注名称。',
  },
  {
    id: 'Favorite',
    drawType: 'Favorite',
    label: '收藏点',
    shortDesc: '星标重点收藏地标',
    category: 'special',
    categoryLabel: CATEGORY_LABELS.special,
    minPoints: 1,
    maxPoints: 1,
    supportsDrag: false,
    markerKind: 'Favorite',
    variant: 'star',
    defaultColor: '#f59e0b',
    guideHint: '单击放置星形收藏点，可在右侧属性栏切换星形/心形、颜色与缩放比例。',
  },
  {
    id: 'FavoriteHeart',
    drawType: 'Favorite',
    label: '心形收藏',
    shortDesc: '关注点位心形收藏标',
    category: 'special',
    categoryLabel: CATEGORY_LABELS.special,
    minPoints: 1,
    maxPoints: 1,
    supportsDrag: false,
    markerKind: 'Favorite',
    variant: 'heart',
    defaultColor: '#e11d48',
    guideHint: '单击放置心形收藏点，用于关注点位或常用站点收藏。',
  },
  {
    id: 'WarningMarker',
    drawType: 'WarningMarker',
    label: '告警点',
    shortDesc: '风险隐患三角警示标',
    category: 'special',
    categoryLabel: CATEGORY_LABELS.special,
    minPoints: 1,
    maxPoints: 1,
    supportsDrag: false,
    markerKind: 'WarningMarker',
    defaultColor: '#ea580c',
    guideHint: '单击放置告警点位，突出标注灾害隐患或异常监测节点。',
  },
  {
    id: 'TargetMarker',
    drawType: 'TargetMarker',
    label: '重点靶点',
    shortDesc: '准星靶标关注点位',
    category: 'special',
    categoryLabel: CATEGORY_LABELS.special,
    minPoints: 1,
    maxPoints: 1,
    supportsDrag: false,
    markerKind: 'TargetMarker',
    defaultColor: '#2563eb',
    guideHint: '单击放置重点靶标点，适合空投区、勘测点与着陆靶点标注。',
  },
  {
    id: 'FlagMarker',
    drawType: 'FlagMarker',
    label: '旗标打卡点',
    shortDesc: '任务打卡/路标旗点',
    category: 'special',
    categoryLabel: CATEGORY_LABELS.special,
    minPoints: 1,
    maxPoints: 1,
    supportsDrag: false,
    markerKind: 'FlagMarker',
    defaultColor: '#059669',
    guideHint: '单击放置旗标打卡点，用于巡检节点或到达里程碑标记。',
  },

  // 点位标注 (4 built-in)
  {
    id: 'Point',
    drawType: PlotTypes.POINT,
    label: '应急点位',
    shortDesc: '单点设施 / 灾害源标记',
    category: 'point',
    categoryLabel: CATEGORY_LABELS.point,
    minPoints: 1,
    maxPoints: 1,
    supportsDrag: false,
    guideHint: '在地图任意位置单击左键，放置单个应急点位。',
  },
  {
    id: 'TextArea',
    drawType: PlotTypes.TEXTAREA,
    label: '态势文本框',
    shortDesc: '地图内联可编辑文本',
    category: 'point',
    categoryLabel: CATEGORY_LABELS.point,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: false,
    guideHint: '依次单击对角两点（或按住 Shift 拖框）放置可编辑文本 Overlay（输入内容后失焦保存）。',
  },
  {
    id: 'Pennant',
    drawType: PlotTypes.PENNANT,
    label: '部署导旗',
    shortDesc: '带指向杆的驻点标记',
    category: 'point',
    categoryLabel: CATEGORY_LABELS.point,
    minPoints: 1,
    maxPoints: 1,
    supportsDrag: false,
    guideHint: '单击地图放置部署导旗，适合标注前沿哨位或临时观察点。',
  },
  {
    id: 'GatheringPlace',
    drawType: PlotTypes.GATHERING_PLACE,
    label: '避险集结区',
    shortDesc: '3 点平滑集结包围区',
    category: 'point',
    categoryLabel: CATEGORY_LABELS.point,
    minPoints: 3,
    maxPoints: 3,
    supportsDrag: false,
    guideHint: '依次单击 3 个控制点定义避险集结区范围，第 3 点点击后自动闭合。',
  },

  // 线与轨迹 (4 built-in)
  {
    id: 'Polyline',
    drawType: PlotTypes.POLYLINE,
    label: '救援路线',
    shortDesc: '多段折线交通/管线通道',
    category: 'line',
    categoryLabel: CATEGORY_LABELS.line,
    minPoints: 2,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '连续单击添加折线路径点，右键撤回一点，双击左键或点击“完成绘制”收尾。',
  },
  {
    id: 'Curve',
    drawType: PlotTypes.CURVE,
    label: '光滑航迹',
    shortDesc: 'B 样条平滑巡航路线',
    category: 'line',
    categoryLabel: CATEGORY_LABELS.line,
    minPoints: 2,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '依次单击 2 个及以上途径点生成平滑曲线，双击完成绘制。',
  },
  {
    id: 'Arc',
    drawType: PlotTypes.ARC,
    label: '警戒弧线',
    shortDesc: '3 点外接圆弧前沿',
    category: 'line',
    categoryLabel: CATEGORY_LABELS.line,
    minPoints: 3,
    maxPoints: 3,
    supportsDrag: false,
    guideHint: '依次单击起点、圆弧过渡点与终点共 3 点，自动生成警戒弧线。',
  },
  {
    id: 'FreeHandLine',
    drawType: PlotTypes.FREEHANDLINE,
    label: '手绘轨迹',
    shortDesc: '按住拖绘连续巡检草图',
    category: 'line',
    categoryLabel: CATEGORY_LABELS.line,
    minPoints: 2,
    maxPoints: null,
    supportsDrag: true,
    guideHint: '按住左键在地图上拖动连续手绘轨迹，松开左键后自动完成。',
  },

  // 区域阵面 (10 built-in)
  {
    id: 'Polygon',
    drawType: PlotTypes.POLYGON,
    label: '封控多边形',
    shortDesc: '任意顶点闭环管控区域',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 3,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '至少依次单击 3 个顶点围合封控区，右键回退上一点，双击完成闭合。',
  },
  {
    id: 'FreePolygon',
    drawType: PlotTypes.FREE_POLYGON,
    label: '自由圈域',
    shortDesc: '拖绘自动闭合影响区',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 3,
    maxPoints: null,
    supportsDrag: true,
    guideHint: '按住左键在地图上沿边界拖动勾勒自由区域，松开左键后自动闭合。',
  },
  {
    id: 'RectAngle',
    drawType: PlotTypes.RECTANGLE,
    label: '指令矩形',
    shortDesc: '两点对角正交网格框',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    guideHint: '按住左键拖拽或分别单击对角两点，完成正交指令框绘制。',
  },
  {
    id: 'RectInclined1',
    drawType: PlotTypes.RECTINCLINED1,
    label: '斜向走廊 I',
    shortDesc: '先定主边再拉宽度',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 3,
    maxPoints: 3,
    supportsDrag: false,
    guideHint: '第 1–2 点确定走廊轴线方向，第 3 点确定斜向矩形宽度。',
  },
  {
    id: 'RectInclined2',
    drawType: PlotTypes.RECTINCLINED2,
    label: '斜向走廊 II',
    shortDesc: '中心轴线与半宽定界',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 3,
    maxPoints: 3,
    supportsDrag: false,
    guideHint: '依次单击 3 点以对称方式定义斜向调度走廊范围。',
  },
  {
    id: 'Circle',
    drawType: PlotTypes.CIRCLE,
    label: '影响半径圆',
    shortDesc: '圆心 + 半径辐射范围',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    guideHint: '按住圆心拖拽半径松手完成，或分别单击圆心与半径点。',
  },
  {
    id: 'Ellipse',
    drawType: PlotTypes.ELLIPSE,
    label: '扩散椭圆',
    shortDesc: '两点轴向扩散评估区',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    guideHint: '按住拖拽或依次单击椭圆包络对角两点完成绘制。',
  },
  {
    id: 'Sector',
    drawType: PlotTypes.SECTOR,
    label: '扇形扫描区',
    shortDesc: '顶点 + 双边张角辐射区',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 3,
    maxPoints: 3,
    supportsDrag: false,
    guideHint: '第 1 点定雷达/观测站圆心，第 2 点定起始边，第 3 点定张角边界。',
  },
  {
    id: 'Lune',
    drawType: PlotTypes.LUNE,
    label: '弓形缓冲区',
    shortDesc: '3 点月牙形前沿阻击带',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 3,
    maxPoints: 3,
    supportsDrag: false,
    guideHint: '依次单击弓弦两端点与弧顶共 3 点，生成弓形缓冲区域。',
  },
  {
    id: 'ClosedCurve',
    drawType: PlotTypes.CLOSED_CURVE,
    label: '闭合应急圈',
    shortDesc: '光滑闭环核心影响边界',
    category: 'polygon',
    categoryLabel: CATEGORY_LABELS.polygon,
    minPoints: 3,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '连续单击至少 3 个轮廓控制点，双击自动拟合光滑闭合曲线面。',
  },

  // 态势箭头 (8 built-in)
  {
    id: 'AttackArrow',
    drawType: PlotTypes.ATTACK_ARROW,
    label: '主攻态势箭',
    shortDesc: '燕尾多节主推箭头',
    category: 'arrow',
    categoryLabel: CATEGORY_LABELS.arrow,
    minPoints: 3,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '前 2 点确定箭尾宽度，第 3 点起沿推进路径连续点击，双击完成主攻箭头。',
  },
  {
    id: 'DoubleArrow',
    drawType: PlotTypes.DOUBLE_ARROW,
    label: '钳形合围箭',
    shortDesc: '4 点左右双钳包抄箭头',
    category: 'arrow',
    categoryLabel: CATEGORY_LABELS.arrow,
    minPoints: 4,
    maxPoints: 4,
    supportsDrag: false,
    guideHint: '前 2 点定左/右箭尾基线，第 3–4 点分别定左钳与右钳锋尖，第 4 点自动完成。',
  },
  {
    id: 'StraightArrow',
    drawType: PlotTypes.STRAIGHT_ARROW,
    label: '直进箭头',
    shortDesc: '2 点直线快速支援箭头',
    category: 'arrow',
    categoryLabel: CATEGORY_LABELS.arrow,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    guideHint: '单击起点与目标终点共 2 点，即刻生成直进支援箭头。',
  },
  {
    id: 'FineArrow',
    drawType: PlotTypes.FINE_ARROW,
    label: '单向箭头',
    shortDesc: '2 点渐变加粗指示箭',
    category: 'arrow',
    categoryLabel: CATEGORY_LABELS.arrow,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    guideHint: '依次单击箭尾与箭尖 2 点生成单向推进箭头。',
  },
  {
    id: 'AssaultDirection',
    drawType: PlotTypes.ASSAULT_DIRECTION,
    label: '突击方向',
    shortDesc: '2 点锐角抢险突击箭头',
    category: 'arrow',
    categoryLabel: CATEGORY_LABELS.arrow,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    guideHint: '依次单击出发点与突击目标点共 2 点生成锐角突击方向箭。',
  },
  {
    id: 'SquadCombat',
    drawType: PlotTypes.SQUAD_COMBAT,
    label: '分队行动箭',
    shortDesc: '多点弯折小分队路线',
    category: 'arrow',
    categoryLabel: CATEGORY_LABELS.arrow,
    minPoints: 2,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '连续单击至少 2 个路径点设定分队行进轨迹，双击结束绘制。',
  },
  {
    id: 'TailedAttackArrow',
    drawType: PlotTypes.TAILED_ATTACK_ARROW,
    label: '燕尾态势箭',
    shortDesc: '双翼开尾纵深态势箭',
    category: 'arrow',
    categoryLabel: CATEGORY_LABELS.arrow,
    minPoints: 3,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '前 2 点定箭尾宽度，第 3 点起沿推进路径点击，双击生成燕尾态势箭。',
  },
  {
    id: 'TailedSquadCombat',
    drawType: PlotTypes.TAILED_SQUAD_COMBAT,
    label: '燕尾分队箭',
    shortDesc: '带燕尾的分队机动箭头',
    category: 'arrow',
    categoryLabel: CATEGORY_LABELS.arrow,
    minPoints: 2,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '依次单击至少 2 个控制点标定机动轴线，双击结束绘制。',
  },

  // 指挥旗帜 (3 built-in)
  {
    id: 'RectFlag',
    drawType: PlotTypes.RECTFLAG,
    label: '矩形指挥旗',
    shortDesc: '总指挥部直角旗帜',
    category: 'flag',
    categoryLabel: CATEGORY_LABELS.flag,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    guideHint: '第 1 点定旗杆根部，第 2 点定旗面外缘完成矩形指挥旗。',
  },
  {
    id: 'TriangleFlag',
    drawType: PlotTypes.TRIANGLEFLAG,
    label: '三角前哨旗',
    shortDesc: '前线观测哨三角旗',
    category: 'flag',
    categoryLabel: CATEGORY_LABELS.flag,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    guideHint: '第 1 点定旗杆底部，第 2 点定旗尖位置完成三角前哨旗。',
  },
  {
    id: 'CurveFlag',
    drawType: PlotTypes.CURVEFLAG,
    label: '波浪标旗',
    shortDesc: '机动单位波浪形旗帜',
    category: 'flag',
    categoryLabel: CATEGORY_LABELS.flag,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    guideHint: '第 1 点定旗杆基点，第 2 点确定波浪飘扬旗幅尺寸。',
  },

  // 扩展图形 & 复合几何 & 插件 (11 shapes)
  {
    id: 'RegularPolygon',
    drawType: 'RegularPolygon',
    label: '正多边形区',
    shortDesc: '可调边数正多边警戒区',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    paramPreset: 'sides',
    guideHint: '在下方滑块设置边数（3–12），单击中心与外接顶点共 2 点生成正多边形。',
  },
  {
    id: 'Annulus',
    drawType: 'Annulus',
    label: '同心警戒环',
    shortDesc: '带内孔的双圈隔离带',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    paramPreset: 'annulus',
    guideHint: '调整内外径比例后，第 1 点定中心、第 2 点定外径生成中空圆环。',
  },
  {
    id: 'AnnularSector',
    drawType: 'AnnularSector',
    label: '扇环警戒带',
    shortDesc: '3 点环弧梯次封控区',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 3,
    maxPoints: 3,
    supportsDrag: false,
    paramPreset: 'annulus',
    guideHint: '第 1 点定中心，第 2–3 点分别定起始方向与终止外弧边。',
  },
  {
    id: 'BezierCurve',
    drawType: 'BezierCurve',
    label: '贝塞尔走廊',
    shortDesc: '高阶平顺规划航路',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 3,
    maxPoints: 4,
    supportsDrag: false,
    guideHint: '依次单击 3–4 个控制点生成平滑贝塞尔曲线，第 3 点双击或第 4 点自动完成。',
  },
  {
    id: 'RoundedRectangle',
    drawType: 'RoundedRectangle',
    label: '圆角矩形区',
    shortDesc: '可调圆角比例调度区',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    paramPreset: 'rounded',
    guideHint: '设置圆角比例后，依次选定对角两点生成圆角矩形作业区。',
  },
  {
    id: 'Star',
    drawType: 'Star',
    label: '星形重点目标',
    shortDesc: '多角重点枢纽/着陆标',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: true,
    paramPreset: 'star',
    guideHint: '调节星角数与内径比后，第 1 点定中心、第 2 点定外角顶点。',
  },
  {
    id: 'GreatCircle',
    drawType: 'GreatCircle',
    label: '大圆航线',
    shortDesc: 'EPSG:3857 测地线路径',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: false,
    guideHint: '单击起点与终点共 2 点，自动沿球面最短大圆弧插值。',
  },
  {
    id: 'MultiPolygon',
    drawType: 'MultiPolygon',
    label: '复合多面体',
    shortDesc: '支持继续“追加部件”的面',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 3,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '绘制基础多面后双击结束，选中它可反复点击“追加部件”或“多边形挖孔”。',
  },
  {
    id: 'MultiLineString',
    drawType: 'MultiLineString',
    label: '复合多线集',
    shortDesc: '可分段追加的复杂管网',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 2,
    maxPoints: null,
    supportsDrag: false,
    guideHint: '绘制首段折线后双击结束，选中后可用“追加部件”拼合多条支线。',
  },
  {
    id: 'GridDiamond',
    drawType: 'GridDiamond',
    label: '网格插件菱形',
    shortDesc: 'ShapeRegistry 外部插件示例',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 2,
    maxPoints: 2,
    supportsDrag: false,
    guideHint: '已通过 registerBehavior("grid") 自动对齐网格：先选中心、再选一个菱形顶点。',
  },
  {
    id: 'GridPolyline',
    drawType: PlotTypes.POLYLINE,
    label: '网格吸附折线',
    shortDesc: '启用 behaviors:["grid"]',
    category: 'extension',
    categoryLabel: CATEGORY_LABELS.extension,
    minPoints: 2,
    maxPoints: null,
    supportsDrag: false,
    behaviors: ['grid'],
    guideHint: '点位将自动量化吸附至 25 km 网格节点，连续点击后双击结束。',
  },
];

export const ANNOTATION_CATALOG: AnnotationToolDefinition[] = [
  {
    kind: 'label',
    drawType: PlotTypes.POINT,
    label: '文字标注',
    defaultText: '前方临时调度点',
    guideHint: '在地图单击放置文字矢量注记（支持导出进 PNG 画布）。',
  },
  {
    kind: 'number',
    drawType: PlotTypes.POINT,
    label: '序号徽标',
    defaultText: '1',
    guideHint: '单击地图放置带圆圈编号的序号注记，可修改编号文本。',
  },
  {
    kind: 'callout',
    drawType: PlotTypes.POLYLINE,
    label: '引线框注记',
    defaultText: '优先抢修段',
    guideHint: '连续点击引线折点，最后一点将显示带边框文本卡片，双击完成。',
  },
  {
    kind: 'dimension',
    drawType: PlotTypes.POLYLINE,
    label: '尺寸标注线',
    defaultText: 'm',
    guideHint: '点击起止两点或折线，动态计算并展示总长度尺寸标注，双击结束。',
  },
];

export const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    id: 'step-draw',
    title: '1. 标绘战术图形',
    summary: '激活“主攻态势箭”或任意扩展图形，按顶部提示条的点数要求完成绘制。',
    actionLabel: '试试主攻态势箭',
    actionType: 'tool',
    toolId: 'AttackArrow',
  },
  {
    id: 'step-edit',
    title: '2. 顶点微调与吸附',
    summary: '单击地图已绘要素即可开启控制点手柄，支持磁吸、旋转、缩放与锁点保护。',
    actionLabel: '启用框选控制',
    actionType: 'select',
  },
  {
    id: 'step-hole',
    title: '3. 挖孔与多部件编排',
    summary: '选中多边形后可“多边形挖孔”排除安全岛，或使用“追加部件”拼接多区。',
    actionLabel: '选中面并挖孔',
    actionType: 'hole',
  },
  {
    id: 'step-boolean',
    title: '4. 多边形布尔运算',
    summary: '框选 2 个及以上面要素后，可执行合并、相交、差集、对称差与几何修复。',
    actionLabel: '切换交叉框选',
    actionType: 'topology',
  },
  {
    id: 'step-export',
    title: '5. 场景留存与 PNG 出图',
    summary: '支持全量 PlotScene / GeoJSON 导入导出（含样式与扩展参数）及高清 PNG 出图。',
    actionLabel: '导出高清场景',
    actionType: 'export',
  },
];

export const SCENARIO_PRESETS: ScenarioPreset[] = [
  {
    id: 'flood',
    name: '防汛抢险态势推演',
    subtitle: '含封控区、钳形合围、特殊标记点与注记（12 要素）',
    centerLonLat: [104.0668, 30.5728],
    zoom: 11,
    scene: {
      schemaVersion: 1,
      projection: 'EPSG:3857',
      features: [
        {
          id: 'flood-core-zone',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [11579400, 3583200],
                [11589200, 3586100],
                [11593800, 3577400],
                [11584100, 3572900],
                [11577200, 3578100],
                [11579400, 3583200],
              ],
            ],
          },
          properties: {
            type: 'Polygon',
            points: [
              [11579400, 3583200],
              [11589200, 3586100],
              [11593800, 3577400],
              [11584100, 3572900],
              [11577200, 3578100],
            ],
            style: {
              fill: { fillColor: 'rgba(239, 68, 68, 0.20)' },
              stroke: { strokeColor: '#dc2626', strokeWidth: 2.5 },
            },
            attributes: {
              name: '锦江泄洪滞留红区',
              group: '核心灾区',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-buffer-annulus',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11585200, 3579200], [11596500, 3579200], [11585200, 3568000], [11585200, 3579200]]],
          },
          properties: {
            type: 'Annulus',
            points: [
              [11585200, 3579200],
              [11596500, 3579200],
            ],
            params: { innerRatio: 0.62 },
            style: {
              fill: { fillColor: 'rgba(245, 158, 11, 0.14)' },
              stroke: { strokeColor: '#d97706', strokeWidth: 2, strokeLineDash: [6, 4] },
            },
            attributes: {
              name: '外围交通管制警戒环',
              group: '警戒隔离',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-attack-east',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11602500, 3586500], [11603800, 3583200], [11591800, 3579500], [11602500, 3586500]]],
          },
          properties: {
            type: 'AttackArrow',
            points: [
              [11602500, 3586500],
              [11603800, 3583200],
              [11596800, 3581800],
              [11591800, 3579500],
            ],
            style: {
              fill: { fillColor: 'rgba(37, 99, 235, 0.28)' },
              stroke: { strokeColor: '#1d4ed8', strokeWidth: 2.5 },
            },
            attributes: {
              name: '东线排涝突击主轴',
              group: '救援兵力',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-double-pincer',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11572500, 3573500], [11579500, 3570200], [11584500, 3576200], [11572500, 3573500]]],
          },
          properties: {
            type: 'DoubleArrow',
            points: [
              [11572500, 3573500],
              [11579500, 3570200],
              [11578000, 3581000],
              [11584500, 3576200],
            ],
            style: {
              fill: { fillColor: 'rgba(14, 165, 233, 0.26)' },
              stroke: { strokeColor: '#0284c7', strokeWidth: 2 },
            },
            attributes: {
              name: '南北合围封堵路线',
              group: '救援兵力',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-supply-route',
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [11568000, 3588000],
              [11574000, 3584000],
              [11581000, 3582500],
            ],
          },
          properties: {
            type: 'BezierCurve',
            points: [
              [11568000, 3588000],
              [11574000, 3584000],
              [11581000, 3582500],
            ],
            style: {
              stroke: { strokeColor: '#059669', strokeWidth: 3 },
            },
            attributes: {
              name: '物资保通绿色走廊',
              group: '后勤保障',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-hq-flag',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11570500, 3588500], [11573000, 3588500], [11573000, 3590500], [11570500, 3588500]]],
          },
          properties: {
            type: 'RectFlag',
            points: [
              [11570500, 3588500],
              [11573000, 3590500],
            ],
            style: {
              fill: { fillColor: 'rgba(220, 38, 38, 0.85)' },
              stroke: { strokeColor: '#991b1b', strokeWidth: 2 },
            },
            attributes: {
              name: '前线应急联合指挥部',
              group: '指挥节点',
              locked: true,
              lockedVertices: [0],
            },
          },
        },
        {
          id: 'flood-helipad-star',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11575500, 3587000], [11577200, 3587000], [11575500, 3585300], [11575500, 3587000]]],
          },
          properties: {
            type: 'Star',
            points: [
              [11575500, 3587000],
              [11577200, 3587000],
            ],
            params: { points: 5, innerRatio: 0.45 },
            style: {
              fill: { fillColor: 'rgba(168, 85, 247, 0.32)' },
              stroke: { strokeColor: '#7e22ce', strokeWidth: 2 },
            },
            attributes: {
              name: '航空应急备降坪',
              group: '指挥节点',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-sector-radar',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11598000, 3571000], [11594000, 3575500], [11602200, 3576200], [11598000, 3571000]]],
          },
          properties: {
            type: 'Sector',
            points: [
              [11598000, 3571000],
              [11594000, 3575500],
              [11602200, 3576200],
            ],
            style: {
              fill: { fillColor: 'rgba(16, 185, 129, 0.18)' },
              stroke: { strokeColor: '#059669', strokeWidth: 2 },
            },
            attributes: {
              name: '东南水文监测扇区',
              group: '态势感知',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-callout-note',
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [11589200, 3586100],
              [11594800, 3589200],
            ],
          },
          properties: {
            type: 'Polyline',
            points: [
              [11589200, 3586100],
              [11594800, 3589200],
            ],
            annotation: {
              kind: 'callout',
              text: '漫堤风险点 #1',
              color: '#b91c1c',
            },
            attributes: {
              name: '漫堤风险引线标注',
              group: '矢量注记',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-badge-1',
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [11585200, 3579200],
          },
          properties: {
            type: 'Point',
            points: [[11585200, 3579200]],
            annotation: {
              kind: 'number',
              text: '1',
              color: '#1d4ed8',
            },
            attributes: {
              name: '一号处置中心',
              group: '矢量注记',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-marker-hub',
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [11580800, 3580200],
          },
          properties: {
            type: 'Marker',
            points: [[11580800, 3580200]],
            params: { color: '#ef4444', scale: 1.1, label: '险情标记 #1' },
            attributes: {
              name: '锦江险情标记点',
              group: '特殊标记',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'flood-fav-shelter',
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [11574800, 3583600],
          },
          properties: {
            type: 'Favorite',
            points: [[11574800, 3583600]],
            params: { color: '#f59e0b', scale: 1.1, variant: 'star', label: '核心安置站' },
            attributes: {
              name: '西城收藏安置站',
              group: '特殊标记',
              locked: false,
              lockedVertices: [],
            },
          },
        },
      ],
    },
  },
  {
    id: 'fire',
    name: '森林防火应急部署',
    subtitle: '含隔离带、火线预测圈与双路扑救（8 要素）',
    centerLonLat: [102.267, 27.881],
    zoom: 11,
    scene: {
      schemaVersion: 1,
      projection: 'EPSG:3857',
      features: [
        {
          id: 'fire-core-closed',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [11381000, 3233200],
                [11387800, 3235600],
                [11391400, 3231200],
                [11387200, 3226800],
                [11380400, 3228500],
                [11381000, 3233200],
              ],
            ],
          },
          properties: {
            type: 'ClosedCurve',
            points: [
              [11381000, 3233200],
              [11387800, 3235600],
              [11391400, 3231200],
              [11387200, 3226800],
              [11380400, 3228500],
            ],
            style: {
              fill: { fillColor: 'rgba(234, 88, 12, 0.25)' },
              stroke: { strokeColor: '#ea580c', strokeWidth: 2.5 },
            },
            attributes: {
              name: '火势蔓延预测闭合区',
              group: '核心火场',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'fire-break-rounded',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11375800, 3236200], [11394200, 3236200], [11394200, 3239200], [11375800, 3236200]]],
          },
          properties: {
            type: 'RoundedRectangle',
            points: [
              [11375800, 3236200],
              [11394200, 3239200],
            ],
            params: { cornerRatio: 0.25 },
            style: {
              fill: { fillColor: 'rgba(59, 130, 246, 0.16)' },
              stroke: { strokeColor: '#2563eb', strokeWidth: 2, strokeLineDash: [8, 4] },
            },
            attributes: {
              name: '北侧阻火隔离带',
              group: '工程隔离',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'fire-squad-west',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11371200, 3224800], [11376400, 3227800], [11379200, 3230200], [11371200, 3224800]]],
          },
          properties: {
            type: 'TailedSquadCombat',
            points: [
              [11371200, 3224800],
              [11376400, 3227800],
              [11379200, 3230200],
            ],
            style: {
              fill: { fillColor: 'rgba(16, 185, 129, 0.26)' },
              stroke: { strokeColor: '#059669', strokeWidth: 2.5 },
            },
            attributes: {
              name: '西线扑火分队机动路由',
              group: '扑救力量',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'fire-gathering',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11393500, 3223800], [11398500, 3226200], [11397200, 3221500], [11393500, 3223800]]],
          },
          properties: {
            type: 'GatheringPlace',
            points: [
              [11393500, 3223800],
              [11398500, 3226200],
              [11397200, 3221500],
            ],
            style: {
              fill: { fillColor: 'rgba(14, 165, 233, 0.2)' },
              stroke: { strokeColor: '#0284c7', strokeWidth: 2 },
            },
            attributes: {
              name: '南侧安全集结安置区',
              group: '人员疏散',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'fire-flag',
          type: 'Feature',
          geometry: {
            type: 'Polygon',
            coordinates: [[[11396500, 3234500], [11399200, 3234500], [11399200, 3236500], [11396500, 3234500]]],
          },
          properties: {
            type: 'TriangleFlag',
            points: [
              [11396500, 3234500],
              [11399200, 3236500],
            ],
            style: {
              fill: { fillColor: 'rgba(220, 38, 38, 0.85)' },
              stroke: { strokeColor: '#991b1b', strokeWidth: 2 },
            },
            attributes: {
              name: '东麓前哨观察点',
              group: '指挥节点',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'fire-dimension',
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: [
              [11378500, 3237600],
              [11391800, 3237600],
            ],
          },
          properties: {
            type: 'Polyline',
            points: [
              [11378500, 3237600],
              [11391800, 3237600],
            ],
            annotation: {
              kind: 'dimension',
              text: 'm',
              color: '#1d4ed8',
            },
            attributes: {
              name: '隔离带跨度标尺',
              group: '矢量注记',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'fire-warn-spot',
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [11385200, 3232000],
          },
          properties: {
            type: 'WarningMarker',
            points: [[11385200, 3232000]],
            params: { color: '#ea580c', scale: 1.1, label: '高危火头' },
            attributes: {
              name: '核心高危告警点',
              group: '特殊标记',
              locked: false,
              lockedVertices: [],
            },
          },
        },
        {
          id: 'fire-fav-heli',
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [11395800, 3224500],
          },
          properties: {
            type: 'Favorite',
            points: [[11395800, 3224500]],
            params: { color: '#e11d48', scale: 1.1, variant: 'heart', label: '医疗收藏点' },
            attributes: {
              name: '应急医疗收藏点',
              group: '特殊标记',
              locked: false,
              lockedVertices: [],
            },
          },
        },
      ],
    },
  },
  {
    id: 'blank',
    name: '空白演练画布',
    subtitle: '从零开始自定义全部态势要素',
    centerLonLat: [104.0668, 30.5728],
    zoom: 10,
    scene: {
      schemaVersion: 1,
      projection: 'EPSG:3857',
      features: [],
    },
  },
];
