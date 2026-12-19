<script setup lang="ts">
  import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef } from 'vue';
  import { workbench } from '../../../../playground/single/src/workbench';
  import ShapeIcon from './ShapeIcon.vue';
  import Feature from 'ol/Feature';
  import Map from 'ol/Map';
  import View from 'ol/View';
  import TileLayer from 'ol/layer/Tile';
  import OSM from 'ol/source/OSM';
  import { fromLonLat } from 'ol/proj';
  import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style';
  import { asArray } from 'ol/color';
  import Plot, { PlotTypes, registerDrawingShapes, type PlotSerializedFeature } from 'ol-plot';

  type ToolItem = readonly [string, string, string?];
  type GeometryKind = 'point' | 'line' | 'area';
  type FinishRule = 'auto-1' | 'auto-2' | 'auto-3' | 'auto-4' | 'dblclick' | 'drag';

  interface ShapeGuide {
    minPoints: number;
    maxPoints?: number;
    finishRule: FinishRule;
    pointPrompts: string[];
  }

  interface DemoStyle {
    fillColor: string;
    fillOpacity: number;
    strokeColor: string;
    strokeWidth: number;
    pointSize: number;
  }

  const target = ref<HTMLElement>();
  const map = shallowRef<Map>();
  const actions = ref<HTMLElement>();
  let bench: ReturnType<typeof workbench> | undefined;
  let releaseShapes: (() => void) | undefined;
  let removePointerListener: (() => void) | undefined;
  const plot = shallowRef<Plot>();
  const activeType = ref<string | null>(null);
  const placedPoints = ref(0);
  const isCoarsePointer = ref(false);
  const panelMode = ref<'tools' | 'style'>('tools');
  const selectedFeature = shallowRef<Feature | null>(null);
  const isEditing = ref(false);
  const hasSavedScene = ref(false);
  const featureCount = ref(0);
  const showGuideTour = ref(false);
  const notice = ref('选择一种符号，然后在地图上点击控制点');
  const styleState = reactive<DemoStyle>({
    fillColor: '#635bff',
    fillOpacity: 0.28,
    strokeColor: '#4338ca',
    strokeWidth: 2,
    pointSize: 8,
  });
  const storageKey = 'ol-plot:docs-playground:scene';
  let savedScene: PlotSerializedFeature[] = [];

  const groups: { label: string; items: ToolItem[] }[] = [
    {
      label: '点线',
      items: [
        [PlotTypes.POINT, '点', '单击落点即可完成'],
        [PlotTypes.PENNANT, '旗标点', '单击落点即可完成'],
        [PlotTypes.POLYLINE, '折线', '单击添加顶点，双击结束'],
        [PlotTypes.CURVE, '曲线', '单击添加控制点，双击结束'],
        [PlotTypes.FREEHANDLINE, '自由线', '按住移动绘制，单击结束'],
        [PlotTypes.ARC, '圆弧', '依次点击 3 个控制点'],
      ],
    },
    {
      label: '面域',
      items: [
        [PlotTypes.CIRCLE, '圆', '圆心 + 半径点'],
        [PlotTypes.ELLIPSE, '椭圆', '对角两点确定轴对齐椭圆'],
        [PlotTypes.RECTANGLE, '矩形', '对角两点'],
        [PlotTypes.RECTINCLINED1, '斜矩形1', '底边两点 + 高度点'],
        [PlotTypes.RECTINCLINED2, '斜矩形2', '底边两点 + 对角点'],
        [PlotTypes.POLYGON, '多边形', '单击添加顶点，双击结束'],
        [PlotTypes.FREE_POLYGON, '自由面', '按住移动绘制，单击结束'],
        [PlotTypes.LUNE, '弓形', '弦端点 + 弧上一点'],
        [PlotTypes.SECTOR, '扇形', '圆心 + 起止半径点'],
        [PlotTypes.CLOSED_CURVE, '闭合曲面', '单击添加控制点，双击结束'],
        [PlotTypes.GATHERING_PLACE, '集结地', '依次点击 3 个控制点'],
      ],
    },
    {
      label: '箭头',
      items: [
        [PlotTypes.STRAIGHT_ARROW, '直箭头', '起点 + 终点'],
        [PlotTypes.FINE_ARROW, '细箭头', '起点 + 终点'],
        [PlotTypes.ASSAULT_DIRECTION, '突击方向', '起点 + 终点'],
        [PlotTypes.ATTACK_ARROW, '进攻箭头', '箭尾宽两点 + 中轴点，双击结束'],
        [PlotTypes.TAILED_ATTACK_ARROW, '燕尾进攻箭头', '箭尾宽两点 + 中轴点，双击结束'],
        [PlotTypes.SQUAD_COMBAT, '分队战斗', '沿中轴依次点击，双击结束'],
        [PlotTypes.TAILED_SQUAD_COMBAT, '燕尾分队战斗', '沿中轴依次点击，双击结束'],
        [PlotTypes.DOUBLE_ARROW, '双箭头', '依次点击最多 4 个控制点'],
      ],
    },
    {
      label: '旗标 / 文本',
      items: [
        [PlotTypes.RECTFLAG, '矩形旗', '旗杆顶 + 旗面对角'],
        [PlotTypes.TRIANGLEFLAG, '三角旗', '旗杆顶 + 旗面对角'],
        [PlotTypes.CURVEFLAG, '曲线旗', '旗杆顶 + 旗面对角'],
        [PlotTypes.TEXTAREA, '文本框', '拖拽框选文本区域'],
      ],
    },
    {
      label: '绘制扩展',
      items: [
        ['RegularPolygon', '正六边形', '中心 + 顶点'],
        ['RoundedRectangle', '圆角矩形', '对角两点'],
        ['Star', '星形', '中心 + 外顶点'],
        ['Annulus', '圆环', '圆心 + 外半径点'],
        ['AnnularSector', '环形扇区', '圆心 + 起止半径点'],
        ['BezierCurve', '贝塞尔曲线', '依次点击 3–4 个控制点'],
        ['GreatCircle', '大圆弧线', '起点 + 终点'],
        ['MultiPolygon', '多部件面', '单击加点，双击结束，可用工作台追加部件或挖孔'],
        ['MultiLineString', '多部件线', '单击加点，双击结束，可用工作台追加部件'],
      ],
    },
  ];

  const SHAPE_GUIDES: Record<string, ShapeGuide> = {
    [PlotTypes.POINT]: {
      minPoints: 1,
      maxPoints: 1,
      finishRule: 'auto-1',
      pointPrompts: ['第 1 步：单击地图落点，单击即自动完成'],
    },
    [PlotTypes.PENNANT]: {
      minPoints: 1,
      maxPoints: 1,
      finishRule: 'auto-1',
      pointPrompts: ['第 1 步：单击地图放置旗标点，单击即自动完成'],
    },
    [PlotTypes.POLYLINE]: {
      minPoints: 2,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定折线起点',
        '第 2 步：单击确定下一点（至少 2 点）',
        '继续单击添加折点，双击或点“完成”结束',
      ],
    },
    [PlotTypes.CURVE]: {
      minPoints: 2,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定曲线起点',
        '第 2 步：单击确定控制点（至少 2 点）',
        '继续单击延伸曲线，双击或点“完成”结束',
      ],
    },
    [PlotTypes.FREEHANDLINE]: {
      minPoints: 2,
      finishRule: 'drag',
      pointPrompts: ['第 1 步：单击开始自由线轨迹', '移动指针描绘轨迹，再次单击即可结束'],
    },
    [PlotTypes.ARC]: {
      minPoints: 3,
      maxPoints: 3,
      finishRule: 'auto-3',
      pointPrompts: [
        '第 1 步：单击确定圆弧起点',
        '第 2 步：单击确定圆弧终点',
        '第 3 步：单击确定弧上经过点（自动完成）',
      ],
    },
    [PlotTypes.CIRCLE]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定圆心', '第 2 步：单击确定半径边界点（自动完成）'],
    },
    [PlotTypes.ELLIPSE]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定椭圆外接框角点 1', '第 2 步：单击确定对角点（自动完成）'],
    },
    [PlotTypes.RECTANGLE]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定矩形起点角', '第 2 步：单击确定对角点（自动完成）'],
    },
    [PlotTypes.RECTINCLINED1]: {
      minPoints: 3,
      maxPoints: 3,
      finishRule: 'auto-3',
      pointPrompts: [
        '第 1 步：单击确定底边起点',
        '第 2 步：单击确定底边终点（定方向与宽度）',
        '第 3 步：单击确定高度点（自动完成）',
      ],
    },
    [PlotTypes.RECTINCLINED2]: {
      minPoints: 3,
      maxPoints: 3,
      finishRule: 'auto-3',
      pointPrompts: [
        '第 1 步：单击确定底边起点',
        '第 2 步：单击确定底边终点',
        '第 3 步：单击确定对角点（自动完成）',
      ],
    },
    [PlotTypes.POLYGON]: {
      minPoints: 3,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定多边形顶点 1',
        '第 2 步：单击确定顶点 2',
        '第 3 步：单击确定顶点 3（至少 3 点）',
        '继续单击加点，点首点闭合或双击/点“完成”结束',
      ],
    },
    [PlotTypes.FREE_POLYGON]: {
      minPoints: 3,
      finishRule: 'drag',
      pointPrompts: ['第 1 步：单击开始自由面轮廓', '移动指针勾勒边界，再次单击自动闭合结束'],
    },
    [PlotTypes.LUNE]: {
      minPoints: 3,
      maxPoints: 3,
      finishRule: 'auto-3',
      pointPrompts: [
        '第 1 步：单击确定弓形弦端点 1',
        '第 2 步：单击确定弦端点 2',
        '第 3 步：单击确定弧顶经过点（自动完成）',
      ],
    },
    [PlotTypes.SECTOR]: {
      minPoints: 3,
      maxPoints: 3,
      finishRule: 'auto-3',
      pointPrompts: [
        '第 1 步：单击确定扇形圆心',
        '第 2 步：单击确定起始半径点',
        '第 3 步：单击确定终止方向点（自动完成）',
      ],
    },
    [PlotTypes.CLOSED_CURVE]: {
      minPoints: 3,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定闭合曲面控制点 1',
        '第 2 步：单击确定控制点 2',
        '第 3 步：单击确定控制点 3（至少 3 点）',
        '继续加点，双击或点“完成”平滑闭合',
      ],
    },
    [PlotTypes.GATHERING_PLACE]: {
      minPoints: 2,
      maxPoints: 3,
      finishRule: 'auto-3',
      pointPrompts: [
        '第 1 步：单击确定集结地起点',
        '第 2 步：单击确定中段控制点（可完成或继续第 3 点）',
        '第 3 步：单击确定第三控制点（自动完成）',
      ],
    },
    [PlotTypes.STRAIGHT_ARROW]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定直箭头起点', '第 2 步：单击确定箭尖终点（自动完成）'],
    },
    [PlotTypes.FINE_ARROW]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定箭尾起点', '第 2 步：单击确定箭尖终点（自动完成）'],
    },
    [PlotTypes.ASSAULT_DIRECTION]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定突击起点', '第 2 步：单击确定突击指向终点（自动完成）'],
    },
    [PlotTypes.ATTACK_ARROW]: {
      minPoints: 3,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定【箭尾左端点】',
        '第 2 步：单击确定【箭尾右端点】（定箭尾宽）',
        '第 3 步：沿进攻方向点击主轴点（至少 3 点）',
        '继续沿进攻主轴点击，双击或点“完成”收尾',
      ],
    },
    [PlotTypes.TAILED_ATTACK_ARROW]: {
      minPoints: 3,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定【燕尾左端点】',
        '第 2 步：单击确定【燕尾右端点】（定箭尾宽）',
        '第 3 步：沿进攻方向点击主轴点（至少 3 点）',
        '继续沿进攻主轴点击，双击或点“完成”收尾',
      ],
    },
    [PlotTypes.SQUAD_COMBAT]: {
      minPoints: 2,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定分队出发起点',
        '第 2 步：沿行进方向点击下一点（至少 2 点）',
        '继续沿行进主轴点击，双击或点“完成”结束',
      ],
    },
    [PlotTypes.TAILED_SQUAD_COMBAT]: {
      minPoints: 2,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定燕尾出发起点',
        '第 2 步：沿行进方向点击下一点（至少 2 点）',
        '继续沿行进主轴点击，双击或点“完成”结束',
      ],
    },
    [PlotTypes.DOUBLE_ARROW]: {
      minPoints: 3,
      maxPoints: 4,
      finishRule: 'auto-4',
      pointPrompts: [
        '第 1 步：单击确定【左箭尾角】',
        '第 2 步：单击确定【右箭尾角】（定钳击基线）',
        '第 3 步：单击确定【左钳尖】（可完成或继续第 4 点）',
        '第 4 步：单击确定【右钳尖】（第 4 点自动完成）',
      ],
    },
    [PlotTypes.RECTFLAG]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定旗杆顶部起点', '第 2 步：单击确定旗面对角点（自动完成）'],
    },
    [PlotTypes.TRIANGLEFLAG]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定旗杆顶部起点', '第 2 步：单击确定旗面对角点（自动完成）'],
    },
    [PlotTypes.CURVEFLAG]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定旗杆顶部起点', '第 2 步：单击确定旗面对角点（自动完成）'],
    },
    [PlotTypes.TEXTAREA]: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'drag',
      pointPrompts: ['按住并拖拽框选文本区域，松开后即可输入文字'],
    },
    RegularPolygon: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定正六边形中心', '第 2 步：单击确定外接顶点（自动完成）'],
    },
    RoundedRectangle: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定圆角矩形角点 1', '第 2 步：单击确定对角点（自动完成）'],
    },
    Star: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定星形中心', '第 2 步：单击确定外顶点（自动完成）'],
    },
    Annulus: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定圆环圆心', '第 2 步：单击确定外半径点（自动完成）'],
    },
    AnnularSector: {
      minPoints: 3,
      maxPoints: 3,
      finishRule: 'auto-3',
      pointPrompts: [
        '第 1 步：单击确定环形扇区圆心',
        '第 2 步：单击确定起始外半径点',
        '第 3 步：单击确定终止方向点（自动完成）',
      ],
    },
    BezierCurve: {
      minPoints: 3,
      maxPoints: 4,
      finishRule: 'auto-4',
      pointPrompts: [
        '第 1 步：单击确定贝塞尔起点',
        '第 2 步：单击确定控制点 1',
        '第 3 步：单击确定控制点 2（3 点可完成或继续第 4 点）',
        '第 4 步：单击确定终点（第 4 点自动完成）',
      ],
    },
    GreatCircle: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定大圆航线起点', '第 2 步：单击确定大圆航线终点（自动完成）'],
    },
    MultiPolygon: {
      minPoints: 3,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定首个面顶点 1',
        '第 2 步：单击确定顶点 2',
        '第 3 步：单击确定顶点 3（至少 3 点）',
        '继续加点，双击或点“完成”结束；之后可追加部件或挖孔',
      ],
    },
    MultiLineString: {
      minPoints: 2,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定首条线起点',
        '第 2 步：单击确定下一点（至少 2 点）',
        '继续加点，双击或点“完成”结束；之后可追加部件',
      ],
    },
    GridDiamond: {
      minPoints: 2,
      maxPoints: 2,
      finishRule: 'auto-2',
      pointPrompts: ['第 1 步：单击确定菱形中心', '第 2 步：单击确定顶点（自动完成）'],
    },
    GridPolyline: {
      minPoints: 2,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定网格折线起点（自动对齐 100000 网格）',
        '第 2 步：单击确定下一点（至少 2 点）',
        '继续加点，双击或点“完成”结束',
      ],
    },
    dimension: {
      minPoints: 2,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定尺寸线起点',
        '第 2 步：单击确定测量终点（至少 2 点）',
        '继续加点或双击/点“完成”标注长度',
      ],
    },
    hole: {
      minPoints: 3,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：在所选多边形内部单击孔洞顶点 1',
        '第 2 步：单击孔洞顶点 2',
        '第 3 步：单击孔洞顶点 3（至少 3 点）',
        '继续加点，双击或点“完成”挖出孔洞',
      ],
    },
    part: {
      minPoints: 2,
      finishRule: 'dblclick',
      pointPrompts: [
        '第 1 步：单击确定追加部件起点',
        '第 2 步：单击确定下一点',
        '继续加点，双击或点“完成”合并到当前要素',
      ],
    },
  };

  const DEFAULT_GUIDE: ShapeGuide = {
    minPoints: 2,
    finishRule: 'dblclick',
    pointPrompts: ['依次点击地图确认控制点，双击或点“完成”结束'],
  };

  const FINISH_RULE_LABELS: Record<FinishRule, string> = {
    'auto-1': '单击即成',
    'auto-2': '固定 2 点自动完成',
    'auto-3': '固定 3 点自动完成',
    'auto-4': '4 点自动完成',
    dblclick: '多点双击 / 按钮结束',
    drag: '自由拖绘',
  };

  const tipByType = computed(() => {
    const mapTips = new Map<string, string>();
    for (const group of groups) {
      for (const [type, , tip] of group.items) {
        if (tip) mapTips.set(type, tip);
      }
    }
    return mapTips;
  });

  const activeLabel = computed(() => {
    if (activeType.value === 'GridDiamond') return '插件菱形';
    if (activeType.value === 'GridPolyline') return '网格折线';
    if (activeType.value === 'dimension') return '尺寸线';
    if (activeType.value === 'hole') return '多边形挖孔';
    if (activeType.value === 'part') return '追加部件';
    for (const group of groups) {
      const item = group.items.find(([type]) => type === activeType.value);
      if (item) return item[1];
    }
    return '未选择';
  });

  const activeGuide = computed<ShapeGuide>(() => {
    if (!activeType.value) return DEFAULT_GUIDE;
    return SHAPE_GUIDES[activeType.value] ?? DEFAULT_GUIDE;
  });

  const finishRuleLabel = computed(() => (activeType.value ? FINISH_RULE_LABELS[activeGuide.value.finishRule] : ''));

  const pointCounterText = computed(() => {
    if (!activeType.value) return '';
    if (activeType.value === PlotTypes.TEXTAREA) return '框选区域';
    const guide = activeGuide.value;
    if (guide.maxPoints) {
      return `已采点 ${placedPoints.value} / ${guide.maxPoints}`;
    }
    return `已采点 ${placedPoints.value}（≥ ${guide.minPoints} 点可完成）`;
  });

  const currentPointPrompt = computed(() => {
    if (!activeType.value) return '';
    const prompts = activeGuide.value.pointPrompts;
    const idx = Math.min(placedPoints.value, prompts.length - 1);
    return prompts[idx] ?? tipByType.value.get(activeType.value) ?? '依次点击地图确认控制点';
  });

  const canUndoPoint = computed(() => {
    if (!activeType.value || activeType.value === PlotTypes.TEXTAREA) return false;
    return placedPoints.value > 0;
  });

  const canFinishDrawing = computed(() => {
    if (!activeType.value || activeType.value === PlotTypes.TEXTAREA) return false;
    return placedPoints.value >= activeGuide.value.minPoints;
  });

  const selectedKind = computed<GeometryKind | null>(() => {
    const type = selectedFeature.value?.getGeometry()?.getType();
    if (type === 'Point') return 'point';
    if (type === 'LineString' || type === 'MultiLineString') return 'line';
    if (type === 'Polygon' || type === 'MultiPolygon') return 'area';
    return null;
  });

  const selectedKindLabel = computed(() => {
    if (selectedKind.value === 'point') return '点样式';
    if (selectedKind.value === 'line') return '线样式';
    if (selectedKind.value === 'area') return '面样式';
    return '未选择图形';
  });

  const guideMeta = computed(() => {
    if (activeType.value) {
      const gestureTip = isCoarsePointer.value
        ? '可点“回退一点”撤回，达标后点“完成”收尾'
        : '右键 / Backspace 撤点 · 双击 / Enter 结束 · Esc 取消';
      return {
        badge: `标绘中 · ${activeLabel.value}`,
        tone: 'info' as const,
        primary: currentPointPrompt.value,
        hint: gestureTip,
      };
    }
    if (isEditing.value || selectedFeature.value) {
      return {
        badge: isEditing.value ? '顶点编辑中' : '已选中图形',
        tone: 'success' as const,
        primary: notice.value,
        hint: isCoarsePointer.value
          ? '拖动主体或控制点微调，点“+”插点，切换“样式”调配色'
          : '拖顶点微调 · 点“+”插点 · 右键顶点删点 · 方向键微移 · 左侧“样式”可改色',
      };
    }
    return {
      badge: '待命就绪',
      tone: 'neutral' as const,
      primary: notice.value,
      hint: isCoarsePointer.value
        ? '点上方符号开始标绘，或轻点地图已有图形微调'
        : '从左侧挑选内置或扩展符号，或直接单击地图已有图形编辑',
    };
  });

  function syncDrawProgress() {
    placedPoints.value = plot.value?.plotDraw.points?.length ?? 0;
  }

  function undoDrawingPoint() {
    if (!plot.value || !canUndoPoint.value) return;
    plot.value.plotDraw.undo();
    syncDrawProgress();
  }

  function finishDrawing() {
    if (!plot.value || !plot.value.plotDraw.isDrawing() || !canFinishDrawing.value) return;
    plot.value.plotDraw.finish();
  }

  function editFirstFeatureFromTour() {
    if (!plot.value) return;
    const candidate = selectedFeature.value ?? plot.value.store.getAll()[0] ?? null;
    if (!candidate) {
      activate(PlotTypes.POLYGON);
      notice.value = '画布暂无图形，已为你激活多边形，绘制完成后即可进入顶点编辑';
      return;
    }
    cancelDrawing();
    selectFeature(candidate, false);
    plot.value.plotEdit.activate(candidate);
    isEditing.value = plot.value.plotEdit.activePlot === candidate;
    showGuideTour.value = false;
    notice.value = '已进入顶点编辑：拖控制点改形，点中点“+”插点，右键顶点可删除';
  }

  function exitEditing() {
    plot.value?.plotEdit.deactivate();
    isEditing.value = false;
    selectFeature(null, false);
    notice.value = '已退出编辑状态';
  }

  function colorToHex(color: unknown, fallback: string) {
    if (!color) return fallback;
    try {
      const [red, green, blue] = asArray(color as string);
      return `#${[red, green, blue]
        .map((channel) => Math.round(channel).toString(16).padStart(2, '0'))
        .join('')}`;
    } catch {
      return fallback;
    }
  }

  function colorOpacity(color: unknown, fallback: number) {
    if (!color) return fallback;
    try {
      return Number(asArray(color as string)[3] ?? fallback);
    } catch {
      return fallback;
    }
  }

  function resolveStyle(feature: Feature) {
    const featureStyle = feature.getStyle();
    if (featureStyle instanceof Style) return featureStyle;
    const baseStyle = plot.value?.plotUtils.getBaseStyle(feature);
    return baseStyle instanceof Style ? baseStyle : null;
  }

  function readStyle(feature: Feature) {
    const style = resolveStyle(feature);
    if (!style) return;
    const image = style.getImage();
    const fill = image instanceof CircleStyle ? image.getFill() : style.getFill();
    const stroke = image instanceof CircleStyle ? image.getStroke() : style.getStroke();
    styleState.fillColor = colorToHex(fill?.getColor(), styleState.fillColor);
    styleState.fillOpacity = colorOpacity(fill?.getColor(), styleState.fillOpacity);
    styleState.strokeColor = colorToHex(stroke?.getColor(), styleState.strokeColor);
    styleState.strokeWidth = stroke?.getWidth() ?? styleState.strokeWidth;
    if (image instanceof CircleStyle) styleState.pointSize = image.getRadius();
  }

  function selectFeature(feature: Feature | null, openStyle = true) {
    selectedFeature.value = feature;
    if (feature) {
      readStyle(feature);
      if (openStyle) panelMode.value = 'style';
    }
  }

  function rgba(hex: string, opacity: number) {
    const [red, green, blue] = asArray(hex);
    return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
  }

  function applyStyle() {
    const feature = selectedFeature.value;
    if (!feature || !selectedKind.value) return;
    const stroke = new Stroke({ color: styleState.strokeColor, width: styleState.strokeWidth });
    const fill = new Fill({ color: rgba(styleState.fillColor, styleState.fillOpacity) });
    const style = new Style(
      selectedKind.value === 'point'
        ? {
            image: new CircleStyle({
              radius: styleState.pointSize,
              fill,
              stroke,
            }),
          }
        : {
            fill: selectedKind.value === 'area' ? fill : undefined,
            stroke,
          },
    );
    plot.value?.store.setStyle(feature,style,300);
    notice.value = `${selectedKindLabel.value}已更新，并会随场景快照保存`;
  }

  function applyPreset(fillColor: string, strokeColor: string) {
    styleState.fillColor = fillColor;
    styleState.strokeColor = strokeColor;
    applyStyle();
  }

  function updateCount() {
    featureCount.value = plot.value?.plotUtils.getFeatures().length ?? 0;
  }

  function activate(type: string) {
    if (!plot.value) return;
    plot.value.plotEdit.deactivate();
    bench?.clear();
    plot.value.plotDraw.activate(type, {
      showVertices: true,
      snap: {
        intersection: true,
        axis: true,
        extension: true,
        vertex: true,
        midpoint: true,
        edge: true,
        closure: type === PlotTypes.POLYGON || type === 'MultiPolygon',
      },
    });
    selectFeature(null, false);
    placedPoints.value = 0;
    activeType.value = type;
    panelMode.value = 'tools';
    notice.value = SHAPE_GUIDES[type]?.pointPrompts[0] ?? tipByType.value.get(type) ?? '在地图上依次点击控制点';
  }

  function cancelDrawing() {
    if (!plot.value || !plot.value.plotDraw.isDrawing()) return;
    plot.value.plotDraw.cancel();
  }

  function activateSelected() {
    if (!plot.value || !selectedFeature.value || isEditing.value) return;
    cancelDrawing();
    plot.value.plotEdit.activate(selectedFeature.value);
    isEditing.value = true;
    notice.value = '图形已激活：拖动主体可平移，拖动控制点可修改几何';
  }

  function deactivateEditing() {
    if (!plot.value || !isEditing.value) return;
    plot.value.plotEdit.deactivate();
    isEditing.value = false;
    notice.value = '已取消图形激活，选择仍保留，可再次激活或修改样式';
  }

  function zoomToSelected() {
    const geometry = selectedFeature.value?.getGeometry();
    if (!map.value || !geometry) return;
    map.value.updateSize();
    map.value.getView().fit(geometry.getExtent(), {
      duration: 450,
      maxZoom: 14,
      padding: [72, 72, 72, 72],
    });
    notice.value = '已缩放到当前选中图形';
  }

  function saveScene() {
    if (!plot.value) return;
    savedScene = plot.value.exportScene(['name','group','locked','lockedVertices']).features as PlotSerializedFeature[];
    try {
      localStorage.setItem(storageKey, JSON.stringify(savedScene));
      hasSavedScene.value = true;
      notice.value = `已保存 ${savedScene.length} 个图形到浏览器本地存储`;
    } catch {
      hasSavedScene.value = savedScene.length > 0;
      notice.value = `已在当前页面保存 ${savedScene.length} 个图形`;
    }
  }

  function restoreScene() {
    if (!plot.value) return;
    let snapshot = savedScene;
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) snapshot = JSON.parse(stored) as PlotSerializedFeature[];
    } catch {
      // Fall back to the current-page snapshot when storage is unavailable.
    }
    if (!Array.isArray(snapshot) || snapshot.length === 0) {
      notice.value = '暂无可恢复的场景，请先保存至少一个图形';
      return;
    }
    plot.value.plotDraw.deactivate();
    plot.value.plotEdit.deactivate();
    bench?.clear();
    plot.value.history.transaction(() => {
      plot.value?.plotUtils.removeAllFeatures();
      plot.value?.plotUtils.addFeatures(snapshot);
    });
    selectedFeature.value = null;
    activeType.value = null;
    placedPoints.value = 0;
    isEditing.value = false;
    panelMode.value = 'tools';
    notice.value = `已恢复 ${snapshot.length} 个图形及其样式`;
    updateCount();
  }

  function clearAll() {
    bench?.clear();
    if (!plot.value) return;
    plot.value.plotDraw.deactivate();
    plot.value.plotEdit.deactivate();
    plot.value.plotUtils.removeAllFeatures();
    selectFeature(null, false);
    isEditing.value = false;
    activeType.value = null;
    placedPoints.value = 0;
    notice.value = '画布已清空，可以开始新的标绘';
    updateCount();
  }

  async function copyJSON() {
    const features = plot.value?.plotUtils.getFeatures() ?? [];
    try {
      await navigator.clipboard.writeText(JSON.stringify(features, null, 2));
      notice.value = `已复制 ${features.length} 个标绘要素的 JSON`;
    } catch {
      notice.value = '浏览器未开放剪贴板权限';
    }
  }

  function seedDemo() {
    if (!plot.value) return;
    const toMap = (coordinate: [number, number]) => fromLonLat(coordinate) as [number, number];
    const features: PlotSerializedFeature[] = [
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [] },
        properties: {
          type: PlotTypes.ATTACK_ARROW,
          points: [
            [116.12, 39.72],
            [116.62, 40.02],
            [117.02, 39.66],
          ].map(toMap),
          style: {
            fill: { fillColor: 'rgba(99, 91, 255, .28)' },
            stroke: { strokeColor: '#635bff', strokeWidth: 3 },
          },
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [] },
        properties: {
          type: PlotTypes.CIRCLE,
          points: [
            [116.35, 39.95],
            [116.48, 39.95],
          ].map(toMap),
          style: {
            fill: { fillColor: 'rgba(49, 196, 141, .18)' },
            stroke: { strokeColor: '#31c48d', strokeWidth: 2 },
          },
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [] },
        properties: {
          type: PlotTypes.FINE_ARROW,
          points: [
            [116.7, 39.55],
            [117.15, 39.9],
          ].map(toMap),
          style: {
            fill: { fillColor: 'rgba(245, 158, 11, .22)' },
            stroke: { strokeColor: '#f59e0b', strokeWidth: 2 },
          },
        },
      },
    ];
    plot.value.plotUtils.addFeatures(features);
    updateCount();
  }

  onMounted(() => {
    if (!target.value) return;
    const mapInstance = new Map({
      target: target.value,
      layers: [
        new TileLayer({
          source: new OSM({ crossOrigin: 'anonymous' }),
        }),
      ],
      view: new View({ center: fromLonLat([116.55, 39.86]), zoom: 8 }),
    });
    const plotInstance = new Plot(mapInstance, { historyLimit: 100, pointTolerance: 5, zIndex: 20 });
    releaseShapes = registerDrawingShapes(plotInstance.plotDraw.registry);
    map.value = mapInstance;
    plot.value = plotInstance;
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const media = window.matchMedia('(pointer: coarse)');
      const updatePointer = () => {
        isCoarsePointer.value = media.matches;
      };
      updatePointer();
      if (typeof media.addEventListener === 'function') {
        media.addEventListener('change', updatePointer);
        removePointerListener = () => media.removeEventListener('change', updatePointer);
      } else if (typeof media.addListener === 'function') {
        media.addListener(updatePointer);
        removePointerListener = () => media.removeListener(updatePointer);
      }
    }
    bench = workbench(mapInstance, plotInstance, actions.value!, () => {
      selectFeature(null);
      updateCount();
    }, () => selectedFeature.value, (diamond) => {
      placedPoints.value = 0;
      if (diamond === 'dimension') {
        activeType.value = 'dimension';
        notice.value = SHAPE_GUIDES.dimension.pointPrompts[0];
        return;
      }
      if (diamond === 'hole') {
        activeType.value = 'hole';
        notice.value = SHAPE_GUIDES.hole.pointPrompts[0];
        return;
      }
      if (diamond === 'part') {
        activeType.value = 'part';
        notice.value = SHAPE_GUIDES.part.pointPrompts[0];
        return;
      }
      activeType.value = diamond ? 'GridDiamond' : 'GridPolyline';
      notice.value = diamond ? SHAPE_GUIDES.GridDiamond.pointPrompts[0] : SHAPE_GUIDES.GridPolyline.pointPrompts[0];
    });

    try {
      const stored = localStorage.getItem(storageKey);
      savedScene = stored ? (JSON.parse(stored) as PlotSerializedFeature[]) : [];
      hasSavedScene.value = savedScene.length > 0;
    } catch {
      savedScene = [];
    }

    plotInstance.plotDraw.on('drawStart', syncDrawProgress);
    plotInstance.plotDraw.on('drawChange', syncDrawProgress);

    plotInstance.plotDraw.on('drawCancel', () => {
      activeType.value = null;
      placedPoints.value = 0;
      notice.value = '已取消当前绘制，地图交互已恢复';
    });

    plotInstance.plotDraw.on('drawEnd', (event) => {
      activeType.value = null;
      placedPoints.value = 0;
      notice.value = '绘制完成。拖动顶点可微调，点中点“+”插点，右键顶点删除';
      if (event.feature instanceof Feature) {
        selectFeature(event.feature);
        plotInstance.plotEdit.activate(event.feature);
        isEditing.value = true;
      }
      updateCount();
    });

    plotInstance.plotEdit.on('activePlotChange', () => {
      isEditing.value = true;
    });
    plotInstance.plotEdit.on('deactivatePlot', () => {
      isEditing.value = false;
    });

    mapInstance.on('singleclick', (event) => {
      if (plotInstance.plotDraw.shouldIgnoreMapEvent(event)) return;
      const feature = mapInstance.forEachFeatureAtPixel(event.pixel, (candidate) => candidate);
      if (bench?.click(feature instanceof Feature ? feature : undefined,event.originalEvent as MouseEvent)) return;
      if (feature?.get('isPlot') && feature instanceof Feature) {
        if (feature.get('locked')) plotInstance.plotEdit.deactivate();
        selectFeature(feature);
        plotInstance.plotEdit.activate(feature);
        isEditing.value = plotInstance.plotEdit.activePlot === feature;
      } else {
        selectFeature(null, false);
        plotInstance.plotEdit.deactivate();
      }
    });

    seedDemo();
    plotInstance.history.clear();
  });

  onBeforeUnmount(() => {
    removePointerListener?.();
    bench?.destroy();
    releaseShapes?.();
    plot.value?.destroy();
    map.value?.setTarget(undefined);
  });
</script>

<template>
  <div class="playground-shell">
    <aside class="tool-panel" aria-label="标绘工具">
      <div class="tool-heading">
        <span class="live-dot" aria-hidden="true"></span>
        Live playground
      </div>
      <div class="panel-tabs" role="tablist" aria-label="Playground 面板">
        <button
          type="button"
          role="tab"
          :aria-selected="panelMode === 'tools'"
          :class="{ active: panelMode === 'tools' }"
          @click="panelMode = 'tools'"
        >
          绘制工具
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="panelMode === 'style'"
          :class="{ active: panelMode === 'style' }"
          @click="panelMode = 'style'"
        >
          样式<span v-if="selectedFeature" class="selection-dot" aria-label="已选择图形"></span>
        </button>
      </div>
      <div v-show="panelMode === 'tools'" class="tool-scroll">
        <div ref="actions" class="extra-tools"></div>
        <div v-for="group in groups" :key="group.label" class="tool-group">
          <p>{{ group.label }}</p>
          <button
            v-for="[type, label] in group.items"
            :key="type"
            type="button"
            :class="{ active: activeType === type }"
            :aria-pressed="activeType === type"
            @click="activate(type)"
          >
            <span class="tool-glyph" aria-hidden="true">
              <ShapeIcon :type="type" :size="18" />
            </span>
            <span class="tool-label">{{ label }}</span>
          </button>
        </div>
      </div>
      <div v-if="panelMode !== 'tools'" class="style-editor">
        <div v-if="!selectedFeature" class="empty-selection">
          <span aria-hidden="true">◎</span>
          <strong>选择一个图形</strong>
          <p>完成绘制或点击地图中的图形后，可在这里调整颜色、边框与大小。</p>
          <button type="button" @click="panelMode = 'tools'">返回绘制工具</button>
        </div>
        <template v-else>
          <div class="selection-heading">
            <div>
              <span>当前选择</span>
              <strong>{{ selectedKindLabel }}</strong>
            </div>
            <span class="geometry-pill" :class="{ editing: isEditing }">{{ isEditing ? 'Editing' : selectedFeature.getGeometry()?.getType() }}</span>
          </div>

          <div class="edit-actions" aria-label="图形激活状态">
            <button type="button" :disabled="isEditing" @click="activateSelected">激活编辑</button>
            <button type="button" :disabled="!isEditing" @click="deactivateEditing">取消激活</button>
            <button type="button" @click="zoomToSelected">缩放到</button>
          </div>

          <fieldset v-if="selectedKind !== 'line'" class="style-group">
            <legend>填充</legend>
            <label class="color-field">
              <span class="field-label">填充颜色</span>
              <span class="color-row">
                <input v-model="styleState.fillColor" type="color" @input="applyStyle" />
                <code class="color-hex">{{ styleState.fillColor.toUpperCase() }}</code>
              </span>
            </label>
            <label class="range-field">
              <span class="range-head">
                <span class="field-label">透明度</span>
                <output>{{ Math.round(styleState.fillOpacity * 100) }}%</output>
              </span>
              <input
                v-model.number="styleState.fillOpacity"
                type="range"
                min="0.05"
                max="1"
                step="0.05"
                @input="applyStyle"
              />
            </label>
          </fieldset>

          <fieldset class="style-group">
            <legend>{{ selectedKind === 'line' ? '线条' : '边框' }}</legend>
            <label class="color-field">
              <span class="field-label">{{ selectedKind === 'line' ? '线颜色' : '边框颜色' }}</span>
              <span class="color-row">
                <input v-model="styleState.strokeColor" type="color" @input="applyStyle" />
                <code class="color-hex">{{ styleState.strokeColor.toUpperCase() }}</code>
              </span>
            </label>
            <label class="range-field">
              <span class="range-head">
                <span class="field-label">{{ selectedKind === 'line' ? '线宽' : '边框宽度' }}</span>
                <output>{{ styleState.strokeWidth }} px</output>
              </span>
              <input
                v-model.number="styleState.strokeWidth"
                type="range"
                min="1"
                max="12"
                step="1"
                @input="applyStyle"
              />
            </label>
          </fieldset>

          <fieldset v-if="selectedKind === 'point'" class="style-group">
            <legend>点符号</legend>
            <label class="range-field">
              <span class="range-head">
                <span class="field-label">点大小</span>
                <output>{{ styleState.pointSize }} px</output>
              </span>
              <input
                v-model.number="styleState.pointSize"
                type="range"
                min="4"
                max="28"
                step="1"
                @input="applyStyle"
              />
            </label>
          </fieldset>

          <div class="preset-row" aria-label="样式配色预设">
            <button type="button" title="靛蓝" style="--swatch: #635bff" @click="applyPreset('#635bff', '#4338ca')"></button>
            <button type="button" title="翡翠" style="--swatch: #31c48d" @click="applyPreset('#31c48d', '#047857')"></button>
            <button type="button" title="琥珀" style="--swatch: #f59e0b" @click="applyPreset('#f59e0b', '#b45309')"></button>
            <button type="button" title="玫红" style="--swatch: #f43f5e" @click="applyPreset('#f43f5e', '#be123c')"></button>
          </div>
        </template>
      </div>
      <div class="panel-actions">
        <button type="button" :disabled="!activeType" @click="cancelDrawing">取消绘制</button>
        <button type="button" @click="copyJSON">复制 JSON</button>
        <button type="button" @click="saveScene">保存场景</button>
        <button type="button" :disabled="!hasSavedScene" @click="restoreScene">恢复场景</button>
        <button type="button" class="danger full" @click="clearAll">清空画布</button>
      </div>
    </aside>

    <section class="map-stage">
      <div ref="target" class="map-target" tabindex="0" aria-label="可交互标绘地图"></div>
      <div class="map-status">
        <div>
          <span>当前工具</span>
          <strong>{{ activeLabel }}</strong>
        </div>
        <div>
          <span>要素</span>
          <strong>{{ featureCount }}</strong>
        </div>
      </div>
      <div class="guide-dock">
        <div v-if="showGuideTour" class="guide-tour" role="region" aria-label="四步操作指引">
          <div class="guide-tour-head">
            <strong>四步快速上手 OL Plot</strong>
            <button type="button" class="guide-btn ghost" @click="showGuideTour = false">收起</button>
          </div>
          <div class="guide-tour-grid">
            <div class="guide-step">
              <strong>1. 标绘符号与落点</strong>
              <span>固定点图形（如圆、旗标、双箭头）落满自动完成；进攻箭头先点左右箭尾再沿主轴落点。</span>
              <div class="guide-step-actions">
                <button
                  type="button"
                  class="guide-btn primary"
                  @click="
                    activate(PlotTypes.ATTACK_ARROW);
                    showGuideTour = false;
                  "
                >
                  试画进攻箭头
                </button>
                <button
                  type="button"
                  class="guide-btn"
                  @click="
                    activate(PlotTypes.CIRCLE);
                    showGuideTour = false;
                  "
                >
                  试画圆
                </button>
              </div>
            </div>
            <div class="guide-step">
              <strong>2. 顶点编辑与增删</strong>
              <span>单击图形进入顶点编辑：拖控制点改形，点边中点“+”插入顶点，右键顶点弹出删除菜单。</span>
              <div class="guide-step-actions">
                <button type="button" class="guide-btn" @click="editFirstFeatureFromTour">编辑当前图形</button>
              </div>
            </div>
            <div class="guide-step">
              <strong>3. 样式与旋转缩放</strong>
              <span>在“样式”面板调色与线宽，或使用左侧工作台“框选”进行整体旋转、缩放、挖孔与布尔运算。</span>
              <div class="guide-step-actions">
                <button
                  type="button"
                  class="guide-btn"
                  @click="
                    panelMode = 'style';
                    showGuideTour = false;
                  "
                >
                  打开样式
                </button>
              </div>
            </div>
            <div class="guide-step">
              <strong>4. 保存恢复与导出</strong>
              <span>一键保存本地场景快照，清空后完整还原几何与样式，支持复制 JSON 与高清 PNG 导出。</span>
              <div class="guide-step-actions">
                <button type="button" class="guide-btn" @click="saveScene">保存当前快照</button>
              </div>
            </div>
          </div>
          <div class="guide-cheatsheet" aria-label="快捷键与手势速查">
            <span><strong>绘制</strong>：<kbd>右键</kbd>/<kbd>Backspace</kbd> 撤点 · <kbd>双击</kbd>/<kbd>Enter</kbd> 结束 · <kbd>Esc</kbd> 取消</span>
            <span><strong>编辑</strong>：拖顶点改形 · 中点 <kbd>+</kbd> 插点 · 右键顶点删点 · 方向键微移</span>
            <span><strong>通用</strong>：<kbd>Ctrl/⌘+Z</kbd>/<kbd>Y</kbd> 撤销重做 · <kbd>Ctrl/⌘+C</kbd>/<kbd>V</kbd>/<kbd>D</kbd> 复制粘贴</span>
          </div>
        </div>

        <div class="guide-strip" aria-label="操作引导提示条">
          <div class="guide-main">
            <div class="guide-badges">
              <span class="guide-pill" :data-tone="guideMeta.tone">{{ guideMeta.badge }}</span>
              <span v-if="activeType && finishRuleLabel" class="guide-meta-chip">{{ finishRuleLabel }}</span>
              <span v-if="activeType && pointCounterText" class="guide-meta-chip counter">{{ pointCounterText }}</span>
            </div>
            <div class="guide-copy" role="status" aria-live="polite">
              <strong class="guide-notice">{{ guideMeta.primary }}</strong>
              <span class="guide-hint">{{ guideMeta.hint }}</span>
            </div>
          </div>
          <div class="guide-actions">
            <span v-if="activeType && !isCoarsePointer" class="guide-kbds">
              <kbd>右键</kbd> 撤点 · <kbd>双击</kbd> 结束 · <kbd>Esc</kbd> 取消
            </span>
            <button
              v-if="activeType"
              type="button"
              class="guide-btn"
              :disabled="!canUndoPoint"
              @click="undoDrawingPoint"
            >
              回退一点
            </button>
            <button
              v-if="activeType"
              type="button"
              class="guide-btn primary"
              :disabled="!canFinishDrawing"
              @click="finishDrawing"
            >
              完成
            </button>
            <button v-if="activeType" type="button" class="guide-btn" @click="cancelDrawing">
              取消
            </button>
            <button
              v-if="!activeType && (isEditing || selectedFeature)"
              type="button"
              class="guide-btn"
              @click="exitEditing"
            >
              退出编辑
            </button>
            <button
              type="button"
              class="guide-btn"
              :aria-pressed="showGuideTour"
              @click="showGuideTour = !showGuideTour"
            >
              指引
            </button>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
  .playground-shell {
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr);
    height: 620px;
    overflow: hidden;
    border: 1px solid var(--vp-c-divider);
    border-radius: 24px;
    background: var(--vp-c-bg);
    box-shadow: 0 24px 70px rgba(25, 25, 70, 0.12);
  }

  .tool-panel {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 20px 14px 164px;
    border-right: 1px solid var(--vp-c-divider);
    background: color-mix(in srgb, var(--vp-c-bg) 92%, #635bff 8%);
  }

  .tool-heading {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 2px 8px 14px;
    font-size: 12px;
    font-weight: 750;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .live-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #31c48d;
    box-shadow: 0 0 0 5px rgba(49, 196, 141, 0.12);
  }

  .panel-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
    margin: 0 4px 14px;
    padding: 4px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 12px;
    background: color-mix(in srgb, var(--vp-c-bg) 72%, transparent);
  }
  .panel-tabs button {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 32px;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--vp-c-text-3);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .panel-tabs button.active {
    background: var(--vp-c-bg);
    color: var(--vp-c-text-1);
    box-shadow: 0 4px 14px rgba(25, 25, 70, 0.08);
  }
  .selection-dot {
    width: 6px;
    height: 6px;
    margin-left: 6px;
    border-radius: 50%;
    background: #31c48d;
  }

  .tool-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding-right: 2px;
  }

  .style-editor {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 2px 4px 12px;
  }
  .empty-selection {
    display: grid;
    justify-items: center;
    padding: 42px 14px;
    text-align: center;
  }
  .empty-selection > span {
    display: grid;
    width: 48px;
    height: 48px;
    place-items: center;
    margin-bottom: 14px;
    border: 1px dashed color-mix(in srgb, var(--vp-c-brand-1) 55%, var(--vp-c-divider));
    border-radius: 16px;
    color: var(--vp-c-brand-1);
    font-size: 24px;
  }
  .empty-selection strong {
    font-size: 14px;
  }
  .empty-selection p {
    margin: 7px 0 16px;
    color: var(--vp-c-text-3);
    font-size: 12px;
    line-height: 1.65;
  }
  .empty-selection button {
    padding: 8px 12px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 9px;
    background: var(--vp-c-bg);
    color: var(--vp-c-text-2);
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
  }
  .selection-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 8px 16px;
  }
  .selection-heading span,
  .selection-heading strong {
    display: block;
  }
  .selection-heading span {
    color: var(--vp-c-text-3);
    font-size: 10px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .selection-heading strong {
    margin-top: 3px;
    font-size: 15px;
  }
  .selection-heading .geometry-pill {
    padding: 5px 8px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--vp-c-brand-1) 12%, transparent);
    color: var(--vp-c-brand-1);
    font-family: ui-monospace, monospace;
    font-size: 9px;
    letter-spacing: 0;
    text-transform: none;
  }
  .style-group {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    margin: 0 0 12px;
    padding: 12px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 14px;
    background: color-mix(in srgb, var(--vp-c-bg) 78%, transparent);
  }
  .style-group legend {
    padding: 0 5px;
    color: var(--vp-c-text-3);
    font-size: 10px;
    font-weight: 750;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .style-group label {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    color: var(--vp-c-text-2);
    font-size: 12px;
    font-weight: 600;
    line-height: 1.25;
  }
  .field-label {
    color: var(--vp-c-text-2);
    font-size: 12px;
    font-weight: 600;
    line-height: 1.25;
  }
  .color-row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .color-field input[type='color'] {
    flex: none;
    width: 36px;
    height: 32px;
    padding: 2px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background: var(--vp-c-bg);
    cursor: pointer;
  }
  .color-hex {
    flex: 1;
    display: inline-flex;
    align-items: center;
    min-width: 0;
    height: 32px;
    padding: 0 10px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background: var(--vp-c-bg);
    color: var(--vp-c-text-1);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 12px;
    line-height: 1;
  }
  .range-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .range-field output {
    color: var(--vp-c-brand-1);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    font-weight: 650;
  }
  .range-field input[type='range'] {
    width: 100%;
    height: 20px;
    margin: 0;
    accent-color: var(--vp-c-brand-1);
    cursor: pointer;
  }
  .preset-row {
    display: flex;
    gap: 8px;
    padding: 4px 8px;
  }
  .preset-row button {
    width: 28px;
    height: 28px;
    border: 4px solid var(--vp-c-bg);
    border-radius: 50%;
    outline: 1px solid var(--vp-c-divider);
    background: var(--swatch);
    cursor: pointer;
  }
  .edit-actions {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
    margin-bottom: 12px;
  }
  .edit-actions button {
    min-height: 34px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 10px;
    background: var(--vp-c-bg);
    color: var(--vp-c-text-2);
    font-size: 11px;
    font-weight: 700;
    cursor: pointer;
  }
  .edit-actions button:first-child:not(:disabled) {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-brand-1);
    color: #fff;
  }
  .edit-actions button:disabled,
  .panel-actions button:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }
  .selection-heading .geometry-pill.editing {
    background: rgba(49, 196, 141, 0.14);
    color: #19976b;
  }

  .tool-group {
    margin-top: 14px;
  }
  .tool-group:first-child {
    margin-top: 0;
  }
  .tool-group p {
    margin: 0 8px 8px;
    color: var(--vp-c-text-3);
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.12em;
  }

  .tool-group button,
  .panel-actions button {
    display: flex;
    align-items: center;
    width: 100%;
    min-height: 36px;
    margin: 2px 0;
    padding: 0 10px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: var(--vp-c-text-2);
    font-size: 13px;
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    transition: background 0.2s, color 0.2s, transform 0.2s;
  }

  .tool-group button:hover {
    background: var(--vp-c-bg);
    color: var(--vp-c-text-1);
    transform: translateX(2px);
  }
  .tool-group button.active {
    background: #635bff;
    color: #fff;
    box-shadow: 0 8px 20px rgba(99, 91, 255, 0.26);
  }
  .tool-glyph {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    margin-right: 8px;
    color: currentColor;
    opacity: 0.86;
  }
  .tool-group button:hover .tool-glyph,
  .tool-group button.active .tool-glyph {
    opacity: 1;
  }
  .tool-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .panel-actions {
    position: absolute;
    right: 14px;
    bottom: 16px;
    left: 14px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  .panel-actions button {
    justify-content: center;
    background: var(--vp-c-bg);
    text-align: center;
  }
  .panel-actions button.danger {
    color: var(--vp-c-danger-1);
  }
  .panel-actions button.full {
    grid-column: 1 / -1;
  }

  button:focus-visible,
  input:focus-visible {
    outline: 2px solid var(--vp-c-brand-1);
    outline-offset: 2px;
  }

  .map-stage {
    position: relative;
    min-width: 0;
    background: #dde5e8;
  }
  .map-target {
    position: absolute;
    inset: 0;
  }
  .map-status {
    position: absolute;
    top: 16px;
    right: 16px;
    display: flex;
    gap: 4px;
    padding: 5px;
    border: 1px solid rgba(255, 255, 255, 0.5);
    border-radius: 14px;
    background: rgba(20, 22, 35, 0.82);
    color: #fff;
    box-shadow: 0 10px 28px rgba(15, 20, 30, 0.18);
    backdrop-filter: blur(12px);
  }
  .map-status div {
    min-width: 88px;
    padding: 8px 12px;
  }
  .map-status span {
    display: block;
    color: rgba(255, 255, 255, 0.58);
    font-size: 10px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .map-status strong {
    display: block;
    margin-top: 2px;
    font-size: 14px;
  }
  .guide-dock {
    position: absolute;
    right: 16px;
    bottom: 26px;
    left: 16px;
    z-index: 4;
    display: flex;
    flex-direction: column;
    gap: 8px;
    pointer-events: none;
  }
  .guide-tour {
    pointer-events: auto;
    padding: 12px 14px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 12px;
    background: color-mix(in srgb, var(--vp-c-bg) 94%, transparent);
    color: var(--vp-c-text-1);
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.16);
    backdrop-filter: blur(12px);
  }
  .guide-tour-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 8px;
    font-size: 12px;
  }
  .guide-tour-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }
  .guide-step {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 9px 10px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 8px;
    background: var(--vp-c-bg-soft);
    font-size: 11px;
    line-height: 1.45;
  }
  .guide-step strong {
    display: block;
    color: var(--vp-c-text-1);
  }
  .guide-step span {
    flex: 1;
    color: var(--vp-c-text-2);
  }
  .guide-step-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 2px;
  }
  .guide-cheatsheet {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    margin-top: 8px;
    padding-top: 8px;
    border-top: 1px dashed var(--vp-c-divider);
    color: var(--vp-c-text-2);
    font-size: 11px;
    line-height: 1.5;
  }
  .guide-cheatsheet kbd {
    padding: 1px 4px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 4px;
    background: var(--vp-c-bg-soft);
    font-size: 10px;
  }
  .guide-strip {
    pointer-events: auto;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 12px;
    padding: 9px 12px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 12px;
    background: color-mix(in srgb, var(--vp-c-bg) 92%, transparent);
    color: var(--vp-c-text-1);
    box-shadow: 0 8px 24px rgba(15, 23, 42, 0.14);
    backdrop-filter: blur(12px);
  }
  .guide-main {
    display: flex;
    flex: 1 1 260px;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    min-width: 0;
  }
  .guide-badges {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .guide-meta-chip {
    flex: none;
    padding: 2px 7px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 999px;
    background: var(--vp-c-bg-soft);
    color: var(--vp-c-text-2);
    font-size: 10px;
    font-weight: 600;
    white-space: nowrap;
  }
  .guide-meta-chip.counter {
    border-color: color-mix(in srgb, var(--vp-c-brand-1) 30%, var(--vp-c-divider));
    color: var(--vp-c-brand-1);
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  }
  .guide-pill {
    flex: none;
    padding: 3px 9px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 999px;
    background: var(--vp-c-bg-soft);
    color: var(--vp-c-text-1);
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
  }
  .guide-pill[data-tone='info'] {
    border-color: color-mix(in srgb, var(--vp-c-brand-1) 35%, transparent);
    background: color-mix(in srgb, var(--vp-c-brand-1) 12%, transparent);
    color: var(--vp-c-brand-1);
  }
  .guide-pill[data-tone='success'] {
    border-color: rgba(16, 185, 129, 0.35);
    background: rgba(16, 185, 129, 0.12);
    color: #059669;
  }
  .guide-copy {
    display: flex;
    flex-direction: column;
    min-width: 0;
    font-size: 12px;
    line-height: 1.35;
  }
  .guide-notice {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-weight: 600;
    color: var(--vp-c-text-1);
  }
  .guide-hint {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 11px;
    color: var(--vp-c-text-2);
  }
  .guide-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .guide-kbds {
    font-size: 11px;
    color: var(--vp-c-text-2);
    white-space: nowrap;
  }
  .guide-kbds kbd {
    padding: 1px 5px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 4px;
    background: var(--vp-c-bg-soft);
    font-size: 10px;
  }
  .guide-btn {
    min-height: 28px;
    padding: 4px 10px;
    border: 1px solid var(--vp-c-divider);
    border-radius: 7px;
    background: var(--vp-c-bg-soft);
    color: var(--vp-c-text-1);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    transition: background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease;
  }
  .guide-btn:hover:not(:disabled) {
    border-color: var(--vp-c-brand-1);
  }
  .guide-btn:disabled {
    opacity: 0.42;
    cursor: not-allowed;
  }
  .guide-btn:focus-visible {
    outline: 2px solid var(--vp-c-brand-1);
    outline-offset: 2px;
  }
  .guide-btn.primary {
    border-color: var(--vp-c-brand-1);
    background: var(--vp-c-brand-1);
    color: #fff;
  }
  .guide-btn.ghost {
    background: transparent;
  }

  :deep(.ol-attribution) {
    font-size: 10px;
  }
  :deep(.ol-zoom) {
    top: 16px;
    left: 16px;
    padding: 3px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.9);
  }
  :deep(.ol-zoom button) {
    margin: 2px;
    border-radius: 8px;
    background: #fff;
    color: #24263a;
  }

  @media (max-width: 760px) {
    .playground-shell {
      grid-template-columns: 1fr;
      grid-template-rows: 280px minmax(440px, 1fr);
      height: 720px;
    }
    .tool-panel {
      display: grid;
      grid-template-rows: auto minmax(0, 1fr) auto;
      height: 280px;
      overflow: hidden;
      padding: 12px;
      border-right: 0;
      border-bottom: 1px solid var(--vp-c-divider);
    }
    .tool-heading,
    .tool-group p {
      display: none;
    }
    .panel-tabs {
      margin: 0 0 10px;
    }
    .tool-scroll {
      display: flex;
      gap: 6px;
      overflow-x: auto;
      overflow-y: hidden;
    }
    .extra-tools, .extra-tools :deep(.plot-actions) {
      display: contents;
    }
    .extra-tools :deep(button), .extra-tools :deep(output) {
      flex: 0 0 auto;
      white-space: nowrap;
      padding: 0 10px;
    }
    .tool-group {
      display: contents;
    }
    .tool-group button {
      flex: 0 0 auto;
      width: auto;
      margin: 0;
      padding: 0 12px;
    }
    .tool-glyph {
      width: 20px;
      height: 20px;
      margin-right: 6px;
    }
    .style-editor {
      max-height: none;
    }
    .empty-selection {
      padding: 18px 14px;
    }
    .panel-actions {
      position: static;
      grid-template-columns: repeat(3, 1fr);
      margin-top: 10px;
    }
    .panel-actions button.full {
      grid-column: auto;
    }
    .map-status {
      top: 12px;
      right: 12px;
    }
    .map-status div {
      min-width: 66px;
      padding: 6px 8px;
    }
    .guide-dock {
      right: 8px;
      bottom: 12px;
      left: 8px;
    }
    .guide-kbds {
      display: none;
    }
    .guide-strip {
      gap: 6px 8px;
      padding: 7px 9px;
    }
    .guide-main {
      flex: 1 1 100%;
      gap: 4px 6px;
    }
    .guide-copy {
      width: 100%;
    }
    .guide-notice,
    .guide-hint {
      white-space: normal;
      overflow: visible;
      text-overflow: unset;
      overflow-wrap: break-word;
    }
    .guide-actions {
      width: 100%;
      justify-content: flex-end;
    }
    .guide-btn {
      min-height: 32px;
      padding: 4px 10px;
    }
    .guide-tour {
      max-height: 230px;
      overflow-y: auto;
    }
    .guide-tour-grid {
      grid-template-columns: 1fr;
    }
  }
</style>
