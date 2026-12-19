const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { resolve } = path;
const { chromium } = require('playwright');
const { buildSync } = require('esbuild');

const MAP_WIDTH = 560;
const MAP_HEIGHT = 420;

const HARNESS_SOURCE = `
import Plot from 'ol-plot/core';
import 'ol-plot/core.css';
import {
  METEOROLOGICAL_TYPES,
  registerMeteorologicalShapes,
  isMeteorologicalType,
  updateMeteorologicalParams,
  flipMeteorologicalSide,
  reverseMeteorologicalDirection,
  hasMeteorologicalSelfIntersection,
  exportMeteorologicalGeoJSON,
  importMeteorologicalGeoJSON,
} from 'ol-plot/meteorology';
import { exportMap } from 'ol-plot/export-map';
import { Map, View } from 'ol';
import { Style, Stroke } from 'ol/style';

window.PlotClass = Plot;
window.METEOROLOGICAL_TYPES = METEOROLOGICAL_TYPES;

function compositeVectorCanvases(map, dpr) {
  const viewport = map.getViewport();
  const [w, h] = map.getSize();
  const out = document.createElement('canvas');
  out.width = Math.round(w * dpr);
  out.height = Math.round(h * dpr);
  const ctx = out.getContext('2d');
  viewport.querySelectorAll('.ol-layer canvas, canvas.ol-layer').forEach((layer) => {
    if (!layer.width || !layer.height) return;
    ctx.save();
    ctx.globalAlpha = Number(layer.parentElement?.style.opacity || layer.style.opacity || 1);
    if (layer.style.transform) {
      ctx.setTransform(new DOMMatrix().scale(dpr).multiply(new DOMMatrix(layer.style.transform)));
    } else {
      ctx.scale((dpr * layer.clientWidth) / layer.width, (dpr * layer.clientHeight) / layer.height);
    }
    ctx.drawImage(layer, 0, 0);
    ctx.restore();
  });
  return out;
}

function getBoxImageData(canvas, dpr, x0, y0, x1, y1) {
  const px0 = Math.max(0, Math.floor(x0 * dpr));
  const py0 = Math.max(0, Math.floor(y0 * dpr));
  const px1 = Math.min(canvas.width, Math.ceil(x1 * dpr));
  const py1 = Math.min(canvas.height, Math.ceil(y1 * dpr));
  const w = Math.max(1, px1 - px0);
  const h = Math.max(1, py1 - py0);
  const ctx = canvas.getContext('2d');
  return ctx.getImageData(px0, py0, w, h);
}

function countNonTransparent(canvas, dpr, x0, y0, x1, y1, alphaMin = 1) {
  const img = getBoxImageData(canvas, dpr, x0, y0, x1, y1);
  let count = 0;
  for (let i = 3; i < img.data.length; i += 4) {
    if (img.data[i] >= alphaMin) count += 1;
  }
  return count;
}

function countColorMatches(canvas, dpr, x0, y0, x1, y1, predicate) {
  const img = getBoxImageData(canvas, dpr, x0, y0, x1, y1);
  let count = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (predicate(img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3])) {
      count += 1;
    }
  }
  return count;
}

function samplePixel(canvas, dpr, cssX, cssY) {
  const px = Math.min(canvas.width - 1, Math.max(0, Math.round(cssX * dpr)));
  const py = Math.min(canvas.height - 1, Math.max(0, Math.round(cssY * dpr)));
  const data = canvas.getContext('2d').getImageData(px, py, 1, 1).data;
  return [data[0], data[1], data[2], data[3]];
}

function drawScreenShape(map, plot, type, screenPoints, params = {}) {
  const coords = screenPoints.map(([x, y]) => map.getCoordinateFromPixel([x, y]));
  const ok = plot.plotDraw.drawCoordinates(type, coords, { params });
  if (!ok) throw new Error('drawCoordinates failed for ' + type);
  map.renderSync();
  const all = plot.store.getAll();
  return all[all.length - 1];
}

let activeMap = null;
let activePlot = null;
let activeUnregister = null;
let activeDpr = 1;

window.initScenario = (projection, zoom, rotation, dpr) => {
  window.disposeScenario();
  activeDpr = dpr;
  activeMap = new Map({
    target: 'map',
    controls: [],
    view: new View({
      projection,
      center: [0, 0],
      zoom,
      rotation,
    }),
  });
  activeMap.renderSync();
  activePlot = new Plot(activeMap, { historyLimit: 50 });
  activeUnregister = registerMeteorologicalShapes(activePlot.plotDraw.registry);
  activeMap.renderSync();
};

window.disposeScenario = () => {
  if (activeUnregister) {
    activeUnregister();
    activeUnregister = null;
  }
  if (activePlot) {
    activePlot.destroy();
    activePlot = null;
  }
  if (activeMap) {
    activeMap.dispose();
    activeMap = null;
  }
};

window.verifyAllMeteorologicalShapes = () => {
  const map = activeMap;
  const plot = activePlot;
  const dpr = activeDpr;
  const linePts = [
    [85, 225],
    [205, 150],
    [345, 255],
    [475, 185],
  ];
  const polyPts = [
    [135, 105],
    [425, 100],
    [450, 315],
    [150, 320],
  ];
  const defaultParamsByType = {
    ColdFront: { symbolSide: 'left', level: 850, levelType: 'isobaric' },
    WarmFront: { symbolSide: 'left' },
    StationaryFront: { symbolSide: 'left', phase: 0 },
    OccludedFront: { symbolSide: 'left', phase: 0 },
    RidgeAxis: { level: 500, levelType: 'isobaric' },
    TroughAxis: { level: 500, levelType: 'isobaric' },
    ShearLine: { level: 850, levelType: 'isobaric' },
    ConvergenceLine: { showConvergenceCue: true },
    SquallLine: { validTime: '12Z', status: 'live' },
    JetAxis: { flowDirection: 'forward', value: 70, unit: 'kt', level: 200, levelType: 'isobaric' },
    Streamline: { flowDirection: 'forward' },
    ThunderstormArea: { intensity: '强雷暴', validTime: '12Z', showDecorations: true },
    WeatherArea: {
      areaKind: 'convective',
      patternKind: 'anchored-symbol',
      borderStyle: 'scalloped',
      symbolId: 'icing',
      intensity: '强对流',
      showDecorations: true,
    },
    PrecipitationArea: {
      areaKind: 'precipitation',
      patternKind: 'hatch',
      borderStyle: 'solid',
      symbolId: 'rain',
      intensity: '暴雨',
      showDecorations: true,
    },
  };

  const results = {};
  for (const type of METEOROLOGICAL_TYPES) {
    if (!isMeteorologicalType(type)) throw new Error('isMeteorologicalType failed: ' + type);
    plot.plotUtils.removeAllFeatures();
    map.renderSync();
    const emptyCanvas = compositeVectorCanvases(map, dpr);
    const emptyInk = countNonTransparent(emptyCanvas, dpr, 0, 0, ${MAP_WIDTH}, ${MAP_HEIGHT});
    if (emptyInk !== 0) throw new Error('Map not empty before drawing ' + type + ': ' + emptyInk);

    const isArea = type === 'ThunderstormArea' || type === 'WeatherArea' || type === 'PrecipitationArea';
    const pts = isArea ? polyPts : linePts;
    const feat = drawScreenShape(map, plot, type, pts, defaultParamsByType[type]);
    if (!feat || feat.get('plotType') !== type) {
      throw new Error('Unexpected feature plotType for ' + type);
    }

    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const pad = 34;
    const canvas = compositeVectorCanvases(map, dpr);
    const ink = countNonTransparent(
      canvas,
      dpr,
      Math.min(...xs) - pad,
      Math.min(...ys) - pad,
      Math.max(...xs) + pad,
      Math.max(...ys) + pad,
    );
    results[type] = ink;
    if (ink < 80) {
      throw new Error('Insufficient rendered pixels for ' + type + ': ' + ink);
    }
    if (type === 'WeatherArea' || type === 'PrecipitationArea') {
      const hitInterior = map.forEachFeatureAtPixel([290, 210], (f) => f);
      if (hitInterior !== feat) {
        throw new Error('Hit detection failed inside ' + type);
      }
      const hitOutside = map.forEachFeatureAtPixel([30, 30], (f) => f);
      if (hitOutside) {
        throw new Error('Unexpected hit outside ' + type);
      }
    }
  }
  return results;
};

window.verifyStationaryFrontBounds = () => {
  const map = activeMap;
  const plot = activePlot;
  const dpr = activeDpr;

  // Test both phase 0 and phase 1 on horizontal straight segment and gentle curve
  const cases = [
    { name: 'straight-p0', pts: [[120, 210], [440, 210]], phase: 0, leftMaxX: 116, rightMinX: 444 },
    { name: 'straight-p1', pts: [[120, 210], [440, 210]], phase: 1, leftMaxX: 116, rightMinX: 444 },
    { name: 'curved-p0', pts: [[120, 210], [280, 185], [440, 210]], phase: 0, leftMaxX: 115, rightMinX: 445 },
  ];

  const summary = {};
  for (const tc of cases) {
    plot.plotUtils.removeAllFeatures();
    drawScreenShape(map, plot, 'StationaryFront', tc.pts, { symbolSide: 'left', phase: tc.phase });
    const canvas = compositeVectorCanvases(map, dpr);

    // Line width is 4 CSS px => half-cap radius is 2 CSS px (+ AA tolerance <= 4 CSS px)
    const leftOverhang = countNonTransparent(canvas, dpr, 50, 140, tc.leftMaxX, 280);
    const rightOverhang = countNonTransparent(canvas, dpr, tc.rightMinX, 140, 510, 280);
    const warmRed = countColorMatches(canvas, dpr, 120, 155, 440, 265, (r, g, b, a) => a > 128 && r > 160 && b < 110);
    const coldBlue = countColorMatches(canvas, dpr, 120, 155, 440, 265, (r, g, b, a) => a > 128 && b > 150 && r < 100);

    summary[tc.name] = { leftOverhang, rightOverhang, warmRed, coldBlue };
    if (leftOverhang !== 0 || rightOverhang !== 0) {
      throw new Error(
        'StationaryFront overhang detected (' + tc.name + '): left=' + leftOverhang + ', right=' + rightOverhang,
      );
    }
    if (warmRed < 40 || coldBlue < 40) {
      throw new Error(
        'StationaryFront missing alternating red/blue pixels (' + tc.name + '): red=' + warmRed + ', blue=' + coldBlue,
      );
    }
  }
  return summary;
};

window.verifyHitDetectionAndZIndex = () => {
  const map = activeMap;
  const plot = activePlot;
  const dpr = activeDpr;

  plot.plotUtils.removeAllFeatures();
  const coldFront = drawScreenShape(
    map,
    plot,
    'ColdFront',
    [
      [100, 210],
      [280, 210],
      [460, 210],
    ],
    { symbolSide: 'left' },
  );

  // Hit detection within 6px of centerline
  const hitCenter = map.forEachFeatureAtPixel([280, 210], (f) => f);
  const hitPlus5 = map.forEachFeatureAtPixel([280, 215], (f) => f);
  const hitMinus5 = map.forEachFeatureAtPixel([280, 205], (f) => f);
  const hitFar = map.forEachFeatureAtPixel([280, 290], (f) => f);

  if (hitCenter !== coldFront) throw new Error('Failed to hit ColdFront on centerline');
  if (hitPlus5 !== coldFront) throw new Error('Failed to hit ColdFront at +5px offset');
  if (hitMinus5 !== coldFront) throw new Error('Failed to hit ColdFront at -5px offset');
  if (hitFar) throw new Error('Unexpected hit far from ColdFront');

  // Add ThunderstormArea AFTER ColdFront covering the exact overlap region
  const storm = drawScreenShape(
    map,
    plot,
    'ThunderstormArea',
    [
      [180, 110],
      [380, 110],
      [380, 310],
      [180, 310],
    ],
    { intensity: '强雷暴', showDecorations: true },
  );

  const layerCount = map.getLayers().getLength();
  if (layerCount !== 1) throw new Error('Expected single vector layer, got ' + layerCount);

  const canvas = compositeVectorCanvases(map, dpr);
  // ColdFront (#2878c8 => r=40, g=120, b=200, zIndex=100) must render OVER ThunderstormArea fill
  // (rgba(239,178,168,0.34), zIndex=10) at [215, 210] (inside polygon, away from centered zIndex=200 label).
  // If ThunderstormArea fill rendered over ColdFront, r would be ~108.
  const overlapRgba = samplePixel(canvas, dpr, 215, 210);
  if (!(overlapRgba[3] > 230 && overlapRgba[2] > 170 && overlapRgba[0] < 70)) {
    throw new Error('zIndex violation at overlap [215,210], expected ColdFront blue on top, got ' + JSON.stringify(overlapRgba));
  }

  // ThunderstormArea label (#7f1d1d, zIndex=200) at polygon center [280, 210] renders ABOVE ColdFront (zIndex=100)
  const labelInk = countColorMatches(canvas, dpr, 255, 198, 305, 222, (r, g, b, a) => a > 128 && r > 90 && g < 60 && b < 60);
  if (labelInk < 10) {
    throw new Error('Expected ThunderstormArea zIndex=200 label pixels above ColdFront at center, got ' + labelInk);
  }

  // Inside ThunderstormArea away from ColdFront should show warm pinkish fill
  const stormOnlyRgba = samplePixel(canvas, dpr, 280, 145);
  if (!(stormOnlyRgba[3] > 50 && stormOnlyRgba[0] > stormOnlyRgba[2])) {
    throw new Error('ThunderstormArea fill missing at [280,145], got ' + JSON.stringify(stormOnlyRgba));
  }

  // Both remain independently hit-testable
  const hitStorm = map.forEachFeatureAtPixel([280, 145], (f) => f);
  if (hitStorm !== storm) throw new Error('Failed to hit ThunderstormArea independently');

  return { layerCount, overlapRgba, stormOnlyRgba, labelInk };
};

function analyzeDecorationDiff(baseCanvas, decoCanvas, dpr) {
  const w = baseCanvas.width;
  const h = baseCanvas.height;
  const baseData = baseCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const decoData = decoCanvas.getContext('2d').getImageData(0, 0, w, h).data;
  const gridW = Math.ceil(w / dpr);
  const gridH = Math.ceil(h / dpr);
  const diffMask = new Uint8Array(gridW * gridH);
  let diffPixels = 0;
  let outsideLeakPixels = 0;

  for (let py = 0; py < h; py += 1) {
    const gy = Math.min(gridH - 1, Math.floor(py / dpr));
    for (let px = 0; px < w; px += 1) {
      const idx = (py * w + px) * 4;
      const delta =
        Math.abs(decoData[idx] - baseData[idx]) +
        Math.abs(decoData[idx + 1] - baseData[idx + 1]) +
        Math.abs(decoData[idx + 2] - baseData[idx + 2]) +
        Math.abs(decoData[idx + 3] - baseData[idx + 3]);
      if (delta > 35) {
        diffPixels += 1;
        const gx = Math.min(gridW - 1, Math.floor(px / dpr));
        diffMask[gy * gridW + gx] = 1;
        if (baseData[idx + 3] === 0) {
          outsideLeakPixels += 1;
        }
      }
    }
  }

  const visited = new Uint8Array(gridW * gridH);
  let clusters = 0;
  const queueX = [];
  const queueY = [];
  for (let y = 0; y < gridH; y += 1) {
    for (let x = 0; x < gridW; x += 1) {
      const pos = y * gridW + x;
      if (!diffMask[pos] || visited[pos]) continue;
      visited[pos] = 1;
      let clusterSize = 0;
      queueX.length = 0;
      queueY.length = 0;
      queueX.push(x);
      queueY.push(y);
      let head = 0;
      while (head < queueX.length) {
        const cx = queueX[head];
        const cy = queueY[head];
        head += 1;
        clusterSize += 1;
        for (let dy = -2; dy <= 2; dy += 1) {
          const ny = cy + dy;
          if (ny < 0 || ny >= gridH) continue;
          for (let dx = -2; dx <= 2; dx += 1) {
            const nx = cx + dx;
            if (nx < 0 || nx >= gridW) continue;
            const nPos = ny * gridW + nx;
            if (diffMask[nPos] && !visited[nPos]) {
              visited[nPos] = 1;
              queueX.push(nx);
              queueY.push(ny);
            }
          }
        }
      }
      if (clusterSize >= 12) {
        clusters += 1;
      }
    }
  }

  return { diffPixels, outsideLeakPixels, clusters };
}

window.verifyThunderstormTiering = () => {
  const map = activeMap;
  const plot = activePlot;
  const dpr = activeDpr;

  const measureCase = (pts) => {
    plot.plotUtils.removeAllFeatures();
    const feat = drawScreenShape(map, plot, 'ThunderstormArea', pts, { showDecorations: false });
    const baseCanvas = compositeVectorCanvases(map, dpr);
    if (!updateMeteorologicalParams(plot, feat.getId(), { showDecorations: true })) {
      throw new Error('Failed to enable ThunderstormArea decorations');
    }
    map.renderSync();
    const decoCanvas = compositeVectorCanvases(map, dpr);
    return analyzeDecorationDiff(baseCanvas, decoCanvas, dpr);
  };

  // Small (< 1800 CSS px² even under 0.5 rad rotation): 0 lightning bolts
  const small = measureCase([
    [269, 199],
    [291, 199],
    [291, 221],
    [269, 221],
  ]);
  if (small.diffPixels !== 0 || small.clusters !== 0) {
    throw new Error('Small ThunderstormArea (< 1800 CSS px²) should render 0 bolts: ' + JSON.stringify(small));
  }

  // Medium (1800..14400 CSS px²): exactly 1 lightning bolt, strictly clipped inside polygon
  const medium = measureCase([
    [248, 178],
    [312, 178],
    [312, 242],
    [248, 242],
  ]);
  if (medium.clusters !== 1 || medium.outsideLeakPixels !== 0) {
    throw new Error('Medium ThunderstormArea should render 1 clipped bolt: ' + JSON.stringify(medium));
  }

  // Large (>= 14400 CSS px²): up to 3 lightning bolts (3 on wide rect), strictly clipped inside polygon
  const large = measureCase([
    [145, 115],
    [415, 115],
    [415, 305],
    [145, 305],
  ]);
  if (large.clusters < 2 || large.clusters > 3 || large.outsideLeakPixels !== 0) {
    throw new Error('Large ThunderstormArea should render 2..3 clipped bolts: ' + JSON.stringify(large));
  }

  // Concave polygon: all bolts clipped strictly inside interior (0 pixels leaking into concave notch)
  const concave = measureCase([
    [130, 80],
    [430, 80],
    [430, 155],
    [235, 155],
    [235, 265],
    [430, 265],
    [430, 340],
    [130, 340],
  ]);
  if (concave.clusters < 1 || concave.clusters > 3 || concave.outsideLeakPixels !== 0) {
    throw new Error('Concave ThunderstormArea bolts leaked or failed: ' + JSON.stringify(concave));
  }

  return { small, medium, large, concave };
};

window.setupEditTarget = (rendererMode) => {
  const map = activeMap;
  const plot = activePlot;
  plot.plotEdit.deactivate();
  plot.plotUtils.removeAllFeatures();
  const front = drawScreenShape(
    map,
    plot,
    'ColdFront',
    [
      [110, 220],
      [280, 190],
      [450, 220],
    ],
    { symbolSide: 'left' },
  );
  plot.plotEdit.vertexTools = true;
  plot.plotEdit.controlPointRenderer = rendererMode;
  plot.plotEdit.activate(front);
  map.renderSync();
  return {
    id: front.getId(),
    points: front.getGeometry().getPoints().map((p) => p.slice()),
  };
};

window.getEditInfo = () => {
  const map = activeMap;
  const plot = activePlot;
  const feat = plot.plotEdit.activePlot;
  if (!feat) return null;
  const pts = feat.getGeometry().getPoints().map((p) => p.slice());
  const pixels = pts.map((pt) => map.getPixelFromCoordinate(pt));
  const midPixels = [];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const mid = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
    midPixels.push(map.getPixelFromCoordinate(mid));
  }
  return { points: pts, pixels, midPixels };
};

window.deactivateEdit = () => {
  activePlot?.plotEdit.deactivate();
  activeMap?.renderSync();
};

window.verifyFlipReverseAndGuards = () => {
  const map = activeMap;
  const plot = activePlot;
  const dpr = activeDpr;

  // 1. Flip ColdFront and visually verify triangles moved from left (above) to right (below)
  plot.plotUtils.removeAllFeatures();
  const front = drawScreenShape(
    map,
    plot,
    'ColdFront',
    [
      [100, 210],
      [460, 210],
    ],
    { symbolSide: 'left' },
  );
  const frontId = front.getId();

  const beforeCanvas = compositeVectorCanvases(map, dpr);
  const aboveBefore = countColorMatches(beforeCanvas, dpr, 130, 194, 430, 205, (r, g, b, a) => a > 128 && b > 150);
  const belowBefore = countColorMatches(beforeCanvas, dpr, 130, 215, 430, 226, (r, g, b, a) => a > 128 && b > 150);
  if (aboveBefore < 30 || belowBefore !== 0) {
    throw new Error('Unexpected ColdFront symbol pixels before flip: above=' + aboveBefore + ', below=' + belowBefore);
  }

  if (!flipMeteorologicalSide(plot, frontId)) throw new Error('flipMeteorologicalSide failed on ColdFront');
  map.renderSync();
  if (front.get('params')?.symbolSide !== 'right') throw new Error('ColdFront symbolSide did not flip to right');

  const afterCanvas = compositeVectorCanvases(map, dpr);
  const aboveAfter = countColorMatches(afterCanvas, dpr, 130, 194, 430, 205, (r, g, b, a) => a > 128 && b > 150);
  const belowAfter = countColorMatches(afterCanvas, dpr, 130, 215, 430, 226, (r, g, b, a) => a > 128 && b > 150);
  if (belowAfter < 30 || aboveAfter !== 0) {
    throw new Error('Unexpected ColdFront symbol pixels after flip: above=' + aboveAfter + ', below=' + belowAfter);
  }

  // Undo & redo flip
  plot.history.undo();
  map.renderSync();
  if (front.get('params')?.symbolSide !== 'left') throw new Error('Undo flip did not restore left');
  plot.history.redo();
  map.renderSync();
  if (front.get('params')?.symbolSide !== 'right') throw new Error('Redo flip did not restore right');

  // 2. StationaryFront flip preserves phase
  const stationary = drawScreenShape(
    map,
    plot,
    'StationaryFront',
    [
      [100, 110],
      [440, 110],
    ],
    { symbolSide: 'left', phase: 1 },
  );
  if (!flipMeteorologicalSide(plot, stationary.getId())) throw new Error('flip failed on StationaryFront');
  if (stationary.get('params')?.symbolSide !== 'right' || stationary.get('params')?.phase !== 1) {
    throw new Error('StationaryFront flip corrupted side/phase');
  }

  // 3. Reverse JetAxis direction without reversing control points array
  plot.plotUtils.removeAllFeatures();
  const jet = drawScreenShape(
    map,
    plot,
    'JetAxis',
    [
      [100, 210],
      [280, 190],
      [460, 210],
    ],
    { flowDirection: 'forward', value: 70, unit: 'kt', level: 200, levelType: 'isobaric' },
  );
  const jetId = jet.getId();
  const pointsBeforeReverse = JSON.stringify(jet.getGeometry().getPoints());
  const jetBeforeImg = compositeVectorCanvases(map, dpr).toDataURL();

  if (flipMeteorologicalSide(plot, jetId)) throw new Error('flipMeteorologicalSide should return false on JetAxis');
  if (!reverseMeteorologicalDirection(plot, jetId)) throw new Error('reverseMeteorologicalDirection failed on JetAxis');
  map.renderSync();

  const pointsAfterReverse = JSON.stringify(jet.getGeometry().getPoints());
  const jetAfterImg = compositeVectorCanvases(map, dpr).toDataURL();
  if (jet.get('params')?.flowDirection !== 'reverse') throw new Error('JetAxis flowDirection did not toggle');
  if (pointsBeforeReverse !== pointsAfterReverse) throw new Error('reverseMeteorologicalDirection mutated control points order');
  if (jetBeforeImg === jetAfterImg) throw new Error('JetAxis visual output did not change after direction reverse');

  plot.history.undo();
  if (jet.get('params')?.flowDirection !== 'forward') throw new Error('Undo reverse did not restore forward');

  // 4. Single-part compound guards (appendPart / drawHole) + managed style protection + copy isolation
  plot.plotUtils.removeAllFeatures();
  const cf = drawScreenShape(map, plot, 'ColdFront', [[100, 210], [420, 210]], { symbolSide: 'left' });
  const ts = drawScreenShape(
    map,
    plot,
    'ThunderstormArea',
    [[140, 110], [380, 110], [380, 310], [140, 310]],
    { intensity: '强雷暴' },
  );

  if (reverseMeteorologicalDirection(plot, cf.getId())) {
    throw new Error('reverseMeteorologicalDirection should return false on ColdFront');
  }
  if (plot.plotDraw.appendPart(cf) !== false || cf.get('plotType') !== 'ColdFront') {
    throw new Error('appendPart should be rejected for ColdFront');
  }
  if (plot.plotDraw.drawHole(ts) !== false || ts.get('plotType') !== 'ThunderstormArea') {
    throw new Error('drawHole should be rejected for ThunderstormArea');
  }
  if (plot.plotDraw.appendPart(ts) !== false || ts.get('plotType') !== 'ThunderstormArea') {
    throw new Error('appendPart should be rejected for ThunderstormArea');
  }

  // Managed style protection
  const setStyleOk = plot.store.setStyle(cf, new Style({ stroke: new Stroke({ color: '#00ff00', width: 2 }) }));
  if (setStyleOk !== false) {
    throw new Error('store.setStyle should return false for managed-style meteorological feature');
  }

  // Copy deep-clone isolation
  const copied = plot.store.copy(cf.getId(), [0, 0]);
  if (!copied) throw new Error('store.copy failed for ColdFront');
  if (!updateMeteorologicalParams(plot, copied.getId(), { symbolSide: 'right', level: 700 })) {
    throw new Error('updateMeteorologicalParams failed on copied ColdFront');
  }
  if (cf.get('params')?.symbolSide !== 'left' || cf.get('params')?.level === 700) {
    throw new Error('Modifying copied feature mutated original ColdFront params');
  }

  // Self-intersection helper sanity check
  if (hasMeteorologicalSelfIntersection(ts) !== false) {
    throw new Error('Simple convex ThunderstormArea should not report self-intersection');
  }

  return { ok: true };
};

window.verifySceneAndGeoJSONRoundTrip = () => {
  const map = activeMap;
  const plot = activePlot;
  const dpr = activeDpr;

  plot.plotUtils.removeAllFeatures();
  const cf = drawScreenShape(map, plot, 'ColdFront', [[80, 140], [260, 120], [450, 150]], {
    symbolSide: 'right',
    symbolSpacingPx: 42,
    hollow: true,
    frontActivity: 'frontogenesis',
    level: 850,
    levelType: 'isobaric',
  });
  const sf = drawScreenShape(map, plot, 'StationaryFront', [[80, 210], [270, 230], [460, 200]], {
    symbolSide: 'left',
    phase: 1,
  });
  const jet = drawScreenShape(map, plot, 'JetAxis', [[90, 290], [280, 270], [470, 295]], {
    flowDirection: 'reverse',
    value: 80,
    unit: 'kt',
    level: 200,
    levelType: 'isobaric',
  });
  const ts = drawScreenShape(map, plot, 'ThunderstormArea', [[170, 130], [360, 130], [370, 300], [160, 300]], {
    intensity: '强雷暴',
    validTime: '12Z',
  });
  const wa = drawScreenShape(map, plot, 'WeatherArea', [[100, 110], [240, 110], [240, 230], [100, 230]], {
    areaKind: 'fog',
    patternKind: 'horizontal-bars',
    borderStyle: 'scalloped',
    validTime: '06Z',
  });

  // 1. exportScene -> clear -> importScene
  const scene = JSON.parse(JSON.stringify(plot.exportScene()));
  plot.plotUtils.removeAllFeatures();
  map.renderSync();
  if (plot.store.getAll().length !== 0) throw new Error('removeAllFeatures did not clear store');

  plot.importScene(scene);
  map.renderSync();
  const restored = plot.store.getAll();
  if (restored.length !== 5) throw new Error('importScene expected 5 features, got ' + restored.length);
  const restoredCf = restored.find((f) => f.get('plotType') === 'ColdFront');
  const restoredSf = restored.find((f) => f.get('plotType') === 'StationaryFront');
  const restoredJet = restored.find((f) => f.get('plotType') === 'JetAxis');
  const restoredTs = restored.find((f) => f.get('plotType') === 'ThunderstormArea');
  const restoredWa = restored.find((f) => f.get('plotType') === 'WeatherArea');
  if (
    !restoredCf ||
    restoredCf.get('params')?.symbolSide !== 'right' ||
    restoredCf.get('params')?.hollow !== true ||
    restoredCf.get('params')?.frontActivity !== 'frontogenesis' ||
    restoredCf.get('params')?.level !== 850
  ) {
    throw new Error('ColdFront params (incl. hollow/frontActivity) lost in scene round-trip');
  }
  if (!restoredSf || restoredSf.get('params')?.phase !== 1) {
    throw new Error('StationaryFront phase lost in scene round-trip');
  }
  if (!restoredJet || restoredJet.get('params')?.flowDirection !== 'reverse' || restoredJet.get('params')?.value !== 80) {
    throw new Error('JetAxis params lost in scene round-trip');
  }
  if (!restoredTs || restoredTs.get('params')?.intensity !== '强雷暴') {
    throw new Error('ThunderstormArea params lost in scene round-trip');
  }
  if (!restoredWa || restoredWa.get('params')?.borderStyle !== 'scalloped' || restoredWa.get('params')?.areaKind !== 'fog') {
    throw new Error('WeatherArea params lost in scene round-trip');
  }
  const sceneInk = countNonTransparent(compositeVectorCanvases(map, dpr), dpr, 0, 0, ${MAP_WIDTH}, ${MAP_HEIGHT});
  if (sceneInk < 500) throw new Error('Restored scene canvas unexpectedly empty: ' + sceneInk);

  // 2. exportMeteorologicalGeoJSON -> clear -> importMeteorologicalGeoJSON (including aliases)
  const fc = exportMeteorologicalGeoJSON(plot);
  if (fc.type !== 'FeatureCollection' || fc.features.length !== 5) {
    throw new Error('exportMeteorologicalGeoJSON returned invalid collection');
  }
  for (const f of fc.features) {
    if (!isMeteorologicalType(f.properties.type)) {
      throw new Error('Exported GeoJSON type is not canonical PascalCase: ' + f.properties.type);
    }
    if (!Array.isArray(f.properties.controlPoints) || f.properties.controlPoints.length < 2) {
      throw new Error('Exported GeoJSON missing controlPoints for ' + f.properties.type);
    }
    for (const [lon, lat] of f.properties.controlPoints) {
      if (Math.abs(lon) > 180 || Math.abs(lat) > 90) {
        throw new Error('Exported controlPoints not in EPSG:4326: ' + JSON.stringify([lon, lat]));
      }
    }
  }

  // Clone exported collection and add snake_case alias (cold_front) + custom alias (低压脊 -> TroughAxis)
  const baseLineCoords = fc.features.find((f) => f.properties.type === 'ColdFront').properties.controlPoints;
  const incoming = {
    type: 'FeatureCollection',
    features: [
      ...fc.features.map((f) => ({
        type: 'Feature',
        geometry: f.geometry,
        properties: f.properties,
      })),
      {
        type: 'Feature',
        id: 'alias-snake',
        geometry: { type: 'LineString', coordinates: baseLineCoords },
        properties: {
          type: 'cold_front',
          symbolSide: 'right',
          level: 925,
          levelType: 'isobaric',
        },
      },
      {
        type: 'Feature',
        id: 'alias-legacy',
        geometry: { type: 'LineString', coordinates: baseLineCoords },
        properties: {
          type: '低压脊',
          level: 500,
          levelType: 'isobaric',
          label: '500 hPa 槽',
        },
      },
    ],
  };

  plot.plotUtils.removeAllFeatures();
  const imported = importMeteorologicalGeoJSON(plot, incoming, {
    typeAliases: { 低压脊: 'TroughAxis' },
  });
  map.renderSync();

  if (imported.length !== 7 || plot.store.getAll().length !== 7) {
    throw new Error('importMeteorologicalGeoJSON expected 7 features, got ' + imported.length);
  }
  const geoColdFront = imported.find((f) => f.get('plotType') === 'ColdFront' && f.getId() !== 'alias-snake');
  if (
    !geoColdFront ||
    geoColdFront.get('params')?.hollow !== true ||
    geoColdFront.get('params')?.frontActivity !== 'frontogenesis'
  ) {
    throw new Error('ColdFront hollow/frontActivity lost in GeoJSON round-trip');
  }
  const geoWeatherArea = imported.find((f) => f.get('plotType') === 'WeatherArea');
  if (
    !geoWeatherArea ||
    geoWeatherArea.get('params')?.borderStyle !== 'scalloped' ||
    geoWeatherArea.get('params')?.areaKind !== 'fog'
  ) {
    throw new Error('WeatherArea params lost in GeoJSON round-trip');
  }
  const snakeFeat = plot.store.get('alias-snake');
  if (!snakeFeat || snakeFeat.get('plotType') !== 'ColdFront' || snakeFeat.get('params')?.sourceType !== 'cold_front') {
    throw new Error('snake_case cold_front alias import failed');
  }
  if (snakeFeat.get('params')?.symbolSide !== 'right' || snakeFeat.get('params')?.level !== 925) {
    throw new Error('snake_case cold_front params lost');
  }
  const legacyFeat = plot.store.get('alias-legacy');
  if (
    !legacyFeat ||
    legacyFeat.get('plotType') !== 'TroughAxis' ||
    legacyFeat.get('params')?.sourceType !== '低压脊' ||
    legacyFeat.get('params')?.level !== 500
  ) {
    throw new Error('Custom alias 低压脊 -> TroughAxis import failed');
  }

  const geoInk = countNonTransparent(compositeVectorCanvases(map, dpr), dpr, 0, 0, ${MAP_WIDTH}, ${MAP_HEIGHT});
  if (geoInk < 500) throw new Error('GeoJSON imported canvas unexpectedly empty: ' + geoInk);

  return { sceneCount: restored.length, geoCount: imported.length };
};

window.prepareExportMapScene = () => {
  const map = activeMap;
  const plot = activePlot;
  plot.plotEdit.deactivate();
  plot.plotUtils.removeAllFeatures();
  const cf = drawScreenShape(map, plot, 'ColdFront', [[85, 160], [280, 140], [470, 170]], {
    symbolSide: 'left',
  });
  drawScreenShape(map, plot, 'StationaryFront', [[85, 250], [280, 270], [470, 240]], {
    symbolSide: 'left',
    phase: 0,
  });
  drawScreenShape(map, plot, 'JetAxis', [[100, 340], [280, 320], [460, 340]], {
    value: 70,
    unit: 'kt',
    level: 200,
    levelType: 'isobaric',
  });
  drawScreenShape(map, plot, 'ThunderstormArea', [[180, 110], [380, 110], [390, 290], [170, 290]], {
    intensity: '强雷暴',
    validTime: '12Z',
  });
  map.renderSync();
  return cf.getId();
};

window.activateExportEdit = (featureId, mode) => {
  const plot = activePlot;
  const map = activeMap;
  const feat = plot.store.get(featureId);
  if (!feat) throw new Error('Feature missing for export edit check');
  plot.plotEdit.deactivate();
  plot.plotEdit.vertexTools = true;
  plot.plotEdit.controlPointRenderer = mode;
  plot.plotEdit.activate(feat);
  map.renderSync();
  if (mode === 'canvas') {
    const editCanvas = map.getViewport().querySelector('canvas.ol-plot-edit-layer');
    if (!editCanvas || !editCanvas.width) throw new Error('Canvas edit layer missing');
    const ctx = editCanvas.getContext('2d');
    const data = ctx.getImageData(0, 0, editCanvas.width, editCanvas.height).data;
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) painted += 1;
    }
    if (painted < 20) throw new Error('Canvas edit control points did not render');
    return { mode, painted };
  }
  const domCount = document.querySelectorAll('.plot-helper-control-point-div').length;
  if (domCount < 3) throw new Error('DOM edit control points did not render: ' + domCount);
  return { mode, domCount };
};

window.triggerExportMap = async (ratio = 1) => {
  return await exportMap(activeMap, ratio);
};

window.verifySameMapReuseCycles = (cycles) => {
  const map = new Map({
    target: 'map',
    controls: [],
    view: new View({ center: [0, 0], zoom: 4 }),
  });
  map.renderSync();
  try {
    let baselineLayers = null;
    for (let i = 0; i < cycles; i += 1) {
      const plot = new Plot(map, {
        historyLimit: 10,
        editRenderer: i % 2 === 0 ? 'dom' : 'canvas',
      });
      const unregister = registerMeteorologicalShapes(plot.plotDraw.registry);
      plot.plotEdit.vertexTools = true;
      const cf = drawScreenShape(map, plot, 'ColdFront', [[100, 200], [280, 180], [440, 200]], {
        symbolSide: 'left',
      });
      const jet = drawScreenShape(map, plot, 'JetAxis', [[100, 290], [440, 290]], {
        value: 60,
        unit: 'kt',
      });
      plot.plotEdit.activate(cf);
      map.renderSync();
      if (!plot.plotEdit.insertVertex(1, map.getCoordinateFromPixel([190, 190]))) {
        throw new Error('insertVertex failed in cycle ' + i);
      }
      flipMeteorologicalSide(plot, cf.getId());
      reverseMeteorologicalDirection(plot, jet.getId());
      plot.plotEdit.deactivate();
      plot.plotUtils.removeAllFeatures();
      unregister();
      plot.destroy();
      if (baselineLayers === null) {
        baselineLayers = map.getLayers().getLength();
      }
    }
    const finalLayers = map.getLayers().getLength();
    const leakedLayers = finalLayers - baselineLayers;
    const leakedOverlays = map.getOverlays().getLength();
    return { baselineLayers, finalLayers, leakedLayers, leakedOverlays };
  } finally {
    map.dispose();
  }
};

window.verifyFullLifecycleCycles = (cycles) => {
  for (let i = 0; i < cycles; i += 1) {
    const map = new Map({
      target: 'map',
      controls: [],
      view: new View({ center: [0, 0], zoom: 4 }),
    });
    map.renderSync();
    const plot = new Plot(map, {
      historyLimit: 10,
      editRenderer: i % 2 === 0 ? 'dom' : 'canvas',
    });
    const unregister = registerMeteorologicalShapes(plot.plotDraw.registry);
    plot.plotEdit.vertexTools = true;
    const cf = drawScreenShape(map, plot, 'ColdFront', [[90, 200], [270, 180], [440, 200]], {
      symbolSide: 'left',
    });
    drawScreenShape(map, plot, 'ThunderstormArea', [[160, 110], [360, 110], [360, 300], [160, 300]], {
      intensity: '强雷暴',
    });
    plot.plotEdit.activate(cf);
    map.renderSync();
    plot.plotEdit.insertVertex(1, map.getCoordinateFromPixel([180, 190]));
    flipMeteorologicalSide(plot, cf.getId());
    plot.plotEdit.deactivate();
    unregister();
    plot.destroy();
    map.dispose();
  }
};
`;

async function decodePngInfo(page, pngBuffer) {
  const width = pngBuffer.readUInt32BE(16);
  const height = pngBuffer.readUInt32BE(20);
  const base64 = pngBuffer.toString('base64');
  const { inkCount, hash } = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, img.width, img.height).data;
    let ink = 0;
    // FNV-1a 32-bit hash over exact RGBA bytes
    let h = 2166136261;
    for (let i = 0; i < data.length; i += 1) {
      if (i % 4 === 3 && data[i] > 0) ink += 1;
      h ^= data[i];
      h = Math.imul(h, 16777619) >>> 0;
    }
    return { inkCount: ink, hash: h };
  }, base64);
  return { width, height, inkCount, hash };
}

async function exportPngAndDecode(page, ratio = 1) {
  const downloadPromise = page.waitForEvent('download', { timeout: 10000 });
  const exportOk = await page.evaluate((r) => window.triggerExportMap(r), ratio);
  assert.equal(exportOk, true, 'exportMap did not complete render frame');
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), 'plot.png');
  const filePath = await download.path();
  const pngBuffer = fs.readFileSync(filePath);
  return decodePngInfo(page, pngBuffer);
}

async function runEditChecks(page) {
  const mapBox = await page.locator('#map').boundingBox();
  assert.ok(mapBox, 'Missing #map bounding box');

  // 1. DOM edit mode: midpoint insert, vertex drag, right-click vertex remove
  await page.evaluate(() => window.setupEditTarget('dom'));
  assert.equal(await page.locator('.plot-helper-control-point-div').count(), 3);
  assert.equal(await page.locator('.ol-plot-midpoint').count(), 2);

  await page.locator('.ol-plot-midpoint').first().click({ timeout: 3000 });
  let info = await page.evaluate(() => window.getEditInfo());
  assert.equal(info.points.length, 4, 'DOM mode midpoint insert failed');

  const domVertex = page.locator('[data-vertex="2"]');
  const vBox = await domVertex.boundingBox();
  assert.ok(vBox, 'DOM vertex [data-vertex="2"] missing');
  const beforeDomPt = info.points[1].slice();
  await page.mouse.move(vBox.x + vBox.width / 2, vBox.y + vBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(vBox.x + vBox.width / 2 + 24, vBox.y + vBox.height / 2 - 28, { steps: 6 });
  await page.mouse.up();
  info = await page.evaluate(() => window.getEditInfo());
  assert.ok(
    Math.hypot(info.points[1][0] - beforeDomPt[0], info.points[1][1] - beforeDomPt[1]) > 0,
    'DOM mode vertex drag did not move coordinate',
  );

  await domVertex.click({ button: 'right', timeout: 3000 });
  await page.locator('.ol-plot-vertex-menu').click({ timeout: 3000 });
  info = await page.evaluate(() => window.getEditInfo());
  assert.equal(info.points.length, 3, 'DOM mode vertex remove failed');
  await page.evaluate(() => window.deactivateEdit());

  // 2. Canvas edit mode: midpoint insert, vertex drag, right-click vertex remove
  await page.evaluate(() => window.setupEditTarget('canvas'));
  assert.equal(await page.locator('.plot-helper-control-point-div').count(), 0);
  assert.equal(await page.locator('canvas.ol-plot-edit-layer').count(), 1);

  info = await page.evaluate(() => window.getEditInfo());
  const midPx = info.midPixels[0];
  await page.mouse.click(mapBox.x + midPx[0], mapBox.y + midPx[1]);
  info = await page.evaluate(() => window.getEditInfo());
  assert.equal(info.points.length, 4, 'Canvas mode midpoint insert failed');

  const canvasVertexPx = info.pixels[1];
  const beforeCanvasPt = info.points[1].slice();
  await page.mouse.move(mapBox.x + canvasVertexPx[0], mapBox.y + canvasVertexPx[1]);
  await page.mouse.down();
  await page.mouse.move(mapBox.x + canvasVertexPx[0] + 22, mapBox.y + canvasVertexPx[1] + 26, { steps: 6 });
  await page.mouse.up();
  info = await page.evaluate(() => window.getEditInfo());
  assert.ok(
    Math.hypot(info.points[1][0] - beforeCanvasPt[0], info.points[1][1] - beforeCanvasPt[1]) > 0,
    'Canvas mode vertex drag did not move coordinate',
  );

  const movedVertexPx = info.pixels[1];
  await page.mouse.click(mapBox.x + movedVertexPx[0], mapBox.y + movedVertexPx[1], { button: 'right' });
  await page.locator('.ol-plot-vertex-menu').click({ timeout: 3000 });
  info = await page.evaluate(() => window.getEditInfo());
  assert.equal(info.points.length, 3, 'Canvas mode vertex remove failed');
  await page.evaluate(() => window.deactivateEdit());
}

async function run() {
  const bundle = buildSync({
    stdin: {
      resolveDir: resolve('playground/single'),
      contents: HARNESS_SOURCE,
    },
    bundle: true,
    write: false,
    outdir: 'meteo-e2e',
    define: { 'process.env.NODE_ENV': '"production"' },
  });

  const bundleCss = bundle.outputFiles.find((f) => f.path.endsWith('.css'));
  const bundleJs = bundle.outputFiles.find((f) => f.path.endsWith('.js'));
  assert.ok(bundleCss && bundleJs, 'Failed to bundle browser meteorology harness');

  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const scenarios = [
      { name: 'EPSG:3857 / DPR 1', projection: 'EPSG:3857', zoom: 4, rotation: 0, dpr: 1 },
      { name: 'EPSG:4326 / rot 0.5 / DPR 2', projection: 'EPSG:4326', zoom: 7, rotation: 0.5, dpr: 2 },
    ];

    for (const sc of scenarios) {
      const page = await browser.newPage({
        viewport: { width: 720, height: 540 },
        deviceScaleFactor: sc.dpr,
        acceptDownloads: true,
      });
      page.setDefaultTimeout(10000);

      const pageErrors = [];
      const consoleErrors = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') consoleErrors.push(msg.text());
      });
      await page.route(/^https?:\/\//, (route) => route.abort());

      await page.setContent(
        `<style>html,body{margin:0;padding:0;background:#fff;}</style><div id="map" style="width:${MAP_WIDTH}px;height:${MAP_HEIGHT}px;background:#fff"></div>`,
      );
      await page.addStyleTag({ path: 'playground/single/node_modules/ol/ol.css' });
      await page.addStyleTag({ content: bundleCss.text });
      await page.addScriptTag({ content: bundleJs.text });

      await page.evaluate(
        ([proj, z, rot, d]) => window.initScenario(proj, z, rot, d),
        [sc.projection, sc.zoom, sc.rotation, sc.dpr],
      );

      // 1. All 14 shapes render non-empty pixels
      const renderSummary = await page.evaluate(() => window.verifyAllMeteorologicalShapes());
      assert.equal(Object.keys(renderSummary).length, 14);

      // 2. StationaryFront end-cap bounds
      const boundsSummary = await page.evaluate(() => window.verifyStationaryFrontBounds());
      assert.equal(boundsSummary['straight-p0'].leftOverhang, 0);
      assert.equal(boundsSummary['straight-p0'].rightOverhang, 0);

      // 3. Hit detection & single-layer zIndex ordering
      const hitZSummary = await page.evaluate(() => window.verifyHitDetectionAndZIndex());
      assert.equal(hitZSummary.layerCount, 1);

      // 3b. ThunderstormArea screen-area tiering (<1800px² -> 0, medium -> 1, large -> up to 3 clipped bolts)
      const tierSummary = await page.evaluate(() => window.verifyThunderstormTiering());
      assert.equal(tierSummary.small.clusters, 0);
      assert.equal(tierSummary.medium.clusters, 1);
      assert.ok(tierSummary.large.clusters >= 2 && tierSummary.large.clusters <= 3);
      assert.equal(tierSummary.large.outsideLeakPixels, 0);
      assert.equal(tierSummary.concave.outsideLeakPixels, 0);

      // 4. PlotEdit drag + vertex insert/remove in 'dom' & 'canvas' modes
      await runEditChecks(page);

      // 5. Flip, reverse, appendPart/drawHole rejection, managed style protection, copy isolation
      await page.evaluate(() => window.verifyFlipReverseAndGuards());

      // 6. exportScene/importScene & exportMeteorologicalGeoJSON/importMeteorologicalGeoJSON with aliases
      const roundTrip = await page.evaluate(() => window.verifySceneAndGeoJSONRoundTrip());
      assert.equal(roundTrip.sceneCount, 5);
      assert.equal(roundTrip.geoCount, 7);

      // 7. exportMap PNG export without canvas taint and excluding edit control points ('dom' & 'canvas')
      const editFeatureId = await page.evaluate(() => window.prepareExportMapScene());
      const baselinePng = await exportPngAndDecode(page, 1);
      assert.deepEqual([baselinePng.width, baselinePng.height], [MAP_WIDTH, MAP_HEIGHT]);
      assert.ok(baselinePng.inkCount > 500, 'Exported PNG has insufficient ink: ' + baselinePng.inkCount);

      await page.evaluate(([id]) => window.activateExportEdit(id, 'dom'), [editFeatureId]);
      const domEditPng = await exportPngAndDecode(page, 1);
      assert.deepEqual([domEditPng.width, domEditPng.height], [MAP_WIDTH, MAP_HEIGHT]);
      assert.equal(domEditPng.hash, baselinePng.hash, 'exportMap PNG included DOM edit control points');

      await page.evaluate(([id]) => window.activateExportEdit(id, 'canvas'), [editFeatureId]);
      const canvasEditPng = await exportPngAndDecode(page, 1);
      assert.deepEqual([canvasEditPng.width, canvasEditPng.height], [MAP_WIDTH, MAP_HEIGHT]);
      assert.equal(canvasEditPng.hash, baselinePng.hash, 'exportMap PNG included canvas edit control points');

      await page.evaluate(() => window.disposeScenario());

      assert.deepEqual(pageErrors, [], `Page errors in ${sc.name}: ${pageErrors.join('; ')}`);
      assert.deepEqual(consoleErrors, [], `Console errors in ${sc.name}: ${consoleErrors.join('; ')}`);
      console.log(
        `[PASS] ${sc.name}: 14 shapes, bounds, hit+zIndex, storm tiering (${tierSummary.small.clusters}/${tierSummary.medium.clusters}/${tierSummary.large.clusters}), dom/canvas edit, flip/reverse, round-trip, exportMap`,
      );
      await page.close();
    }

    // 8. Dedicated clean page for repeated create/draw/edit/destroy leak check (20 x 50 = 1000 cycles, matching browser-quality.cjs)
    const leakPage = await browser.newPage({
      viewport: { width: 720, height: 540 },
      deviceScaleFactor: 1,
    });
    leakPage.setDefaultTimeout(30000);
    const leakPageErrors = [];
    const leakConsoleErrors = [];
    leakPage.on('pageerror', (err) => leakPageErrors.push(err.message));
    leakPage.on('console', (msg) => {
      if (msg.type() === 'error') leakConsoleErrors.push(msg.text());
    });
    await leakPage.route(/^https?:\/\//, (route) => route.abort());
    await leakPage.setContent(
      `<style>html,body{margin:0;padding:0;background:#fff;}</style><div id="map" style="width:${MAP_WIDTH}px;height:${MAP_HEIGHT}px;background:#fff"></div>`,
    );
    await leakPage.addStyleTag({ path: 'playground/single/node_modules/ol/ol.css' });
    await leakPage.addStyleTag({ content: bundleCss.text });
    await leakPage.addScriptTag({ content: bundleJs.text });

    const reuseLeak = await leakPage.evaluate(() => window.verifySameMapReuseCycles(50));
    assert.equal(reuseLeak.baselineLayers, 1, 'Expected 1 shared official plot layer, got ' + reuseLeak.baselineLayers);
    assert.equal(reuseLeak.leakedLayers, 0, 'Leaked layers after 50 Plot cycles: ' + reuseLeak.leakedLayers);
    assert.equal(reuseLeak.leakedOverlays, 0, 'Leaked overlays after 50 Plot cycles: ' + reuseLeak.leakedOverlays);
    assert.equal(
      await leakPage
        .locator('.ol-viewport,.ol-plot-midpoint,.plot-helper-control-point-div,.ol-plot-edit-layer,.ol-plot-vertex-menu')
        .count(),
      0,
      'Leaked DOM nodes after 50 same-map cycles',
    );

    for (let batch = 0; batch < 20; batch += 1) {
      await leakPage.evaluate(() => window.verifyFullLifecycleCycles(50));
    }
    await leakPage.waitForTimeout(250);
    const cdp = await leakPage.context().newCDPSession(leakPage);
    await cdp.send('HeapProfiler.collectGarbage');
    const { result } = await cdp.send('Runtime.evaluate', { expression: 'window.PlotClass.prototype' });
    const { objects } = await cdp.send('Runtime.queryObjects', { prototypeObjectId: result.objectId });
    const retained = await cdp.send('Runtime.callFunctionOn', {
      objectId: objects.objectId,
      functionDeclaration: 'function(){return this.length}',
      returnByValue: true,
    });
    assert.equal(retained.result.value, 0, 'Retained Plot instances after 1000 cycles: ' + retained.result.value);
    assert.equal(
      await leakPage
        .locator('.ol-viewport,.ol-plot-midpoint,.plot-helper-control-point-div,.ol-plot-edit-layer,.ol-plot-vertex-menu')
        .count(),
      0,
      'Leaked DOM nodes after 1000 full map+plot cycles',
    );
    assert.deepEqual(leakPageErrors, [], `Leak check page errors: ${leakPageErrors.join('; ')}`);
    assert.deepEqual(leakConsoleErrors, [], `Leak check console errors: ${leakConsoleErrors.join('; ')}`);
    console.log('[PASS] Lifecycle leak check: 50 same-map + 1000 full map/plot cycles (0 leaked layers/overlays/DOM, 0 retained Plot)');
    await leakPage.close();

    // 9. Studio built bundle E2E verification
    await runStudioChecks(browser);
  } finally {
    await browser.close();
  }
}

const TRANSPARENT_PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function startStaticServer(rootDir) {
  return new Promise((resolvePromise, rejectPromise) => {
    const server = http.createServer((req, res) => {
      const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
      const normalized = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      const fullPath = resolve(rootDir, normalized);
      const rel = path.relative(rootDir, fullPath);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      if (!fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });
    server.on('error', rejectPromise);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolvePromise({
        url: `http://127.0.0.1:${addr.port}/`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

async function runStudioChecks(browser) {
  const studioDistDir = resolve('playground/studio/dist');
  const studioIndex = resolve(studioDistDir, 'index.html');
  if (!fs.existsSync(studioIndex)) {
    if (process.env.SKIP_STUDIO_E2E === '1') {
      console.log('[SKIP] Studio E2E skipped (SKIP_STUDIO_E2E=1)');
      return;
    }
    throw new Error(
      `Missing built Studio bundle at ${studioIndex}. Run "pnpm --dir playground/studio build" first.`,
    );
  }

  const server = await startStaticServer(studioDistDir);
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      acceptDownloads: true,
    });
    page.setDefaultTimeout(15000);

    const pageErrors = [];
    const consoleErrors = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    // Serve transparent 1x1 CORS-safe PNG for external map tiles so offline E2E has 0 console errors and 0 canvas taint
    await page.route(/^https?:\/\//, (route) => {
      const url = route.request().url();
      if (url.startsWith(server.url)) {
        return route.continue();
      }
      return route.fulfill({
        status: 200,
        contentType: 'image/png',
        headers: { 'Access-Control-Allow-Origin': '*' },
        body: TRANSPARENT_PNG_1X1,
      });
    });

    await page.goto(server.url, { waitUntil: 'networkidle' });
    const mapLocator = page.locator('[aria-label="OL Plot 可交互态势标绘地图"]');
    await mapLocator.waitFor({ state: 'visible' });
    await page.waitForSelector('[aria-label="OL Plot 可交互态势标绘地图"] canvas');

    // 1. Zero horizontal overflow at 1440px
    const overflow1440 = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    assert.ok(overflow1440 <= 0, `Studio horizontal overflow at 1440px: ${overflow1440}px`);

    // 2. Disabled state on '导出气象 GeoJSON' when 0 meteorological features exist
    const inspector = page.locator('aside').nth(1);
    await inspector.getByRole('tab', { name: '高级编辑' }).click();
    const exportMeteoBtn = inspector.getByRole('button', { name: /导出气象 GeoJSON/ });
    assert.equal(await exportMeteoBtn.isDisabled(), true, '导出气象 GeoJSON should be disabled when 0 meteo features exist');
    await inspector.getByRole('tab', { name: '样式属性' }).click();

    // 3. Verify all 14 meteorological tools are present under '气象标绘' category
    const sidebar = page.locator('aside').first();
    await sidebar.getByRole('button', { name: '气象标绘', exact: true }).click();
    const expectedLabels = [
      '冷锋',
      '暖锋',
      '静止锋',
      '锢囚锋',
      '高压脊',
      '低压槽',
      '切变线',
      '辐合线',
      '飑线',
      '急流轴',
      '流线',
      '雷暴区',
      '降水区',
      '天气区',
    ];
    for (const label of expectedLabels) {
      await sidebar.locator('button', { hasText: label }).first().waitFor({ state: 'visible' });
    }
    const toolGridButtons = sidebar.locator('div.grid.grid-cols-2:not([role="group"]) > button');
    const visibleToolButtons = await toolGridButtons.count();
    assert.equal(visibleToolButtons, 14, `Expected 14 meteorological tool buttons, got ${visibleToolButtons}`);

    const mapBox = await mapLocator.boundingBox();
    assert.ok(mapBox && mapBox.width > 300 && mapBox.height > 300, 'Studio map bounding box invalid');

    const drawMultiPoint = async (toolLabel, relPts) => {
      await toolGridButtons.filter({ hasText: toolLabel }).first().click();
      for (const [rx, ry] of relPts) {
        await page.mouse.click(mapBox.x + mapBox.width * rx, mapBox.y + mapBox.height * ry);
        await page.waitForTimeout(40);
      }
      await page.getByRole('button', { name: '完成绘制' }).click();
      await page.waitForTimeout(80);
    };

    const undoBtn = page.getByRole('button', { name: '撤销', exact: true });
    const redoBtn = page.getByRole('button', { name: '重做', exact: true });

    // 4. Draw ColdFront -> dedicated meteorological Inspector renders, generic static style UI is blocked
    await drawMultiPoint('冷锋', [
      [0.25, 0.45],
      [0.5, 0.38],
      [0.72, 0.48],
    ]);
    const meteoInspector = inspector.locator('section[aria-label="气象标绘专属属性"]');
    await meteoInspector.waitFor({ state: 'visible' });
    assert.ok((await meteoInspector.textContent()).includes('ColdFront'), 'Inspector did not show ColdFront');
    assert.equal(
      await inspector.locator('h3', { hasText: '矢量符号外观' }).count(),
      0,
      'Generic static style UI must not render for meteorological features',
    );

    // 导出气象 GeoJSON is now enabled
    await inspector.getByRole('tab', { name: '高级编辑' }).click();
    assert.equal(await exportMeteoBtn.isDisabled(), false, '导出气象 GeoJSON should be enabled once ColdFront exists');
    await inspector.getByRole('tab', { name: '样式属性' }).click();

    // 5. One-click flip + Undo/Redo
    const flipBtn = meteoInspector.getByRole('button', { name: /翻转符号侧/ });
    assert.ok((await flipBtn.textContent()).includes('当前左侧'), 'Initial ColdFront side should be left');
    await flipBtn.click();
    assert.ok((await flipBtn.textContent()).includes('当前右侧'), 'ColdFront side should flip to right');
    await undoBtn.click();
    assert.ok((await flipBtn.textContent()).includes('当前左侧'), 'Undo should restore ColdFront side to left');
    await redoBtn.click();
    assert.ok((await flipBtn.textContent()).includes('当前右侧'), 'Redo should restore ColdFront side to right');

    // 6. Draw JetAxis -> one-click reverse + Undo/Redo
    await drawMultiPoint('急流轴', [
      [0.24, 0.62],
      [0.52, 0.58],
      [0.76, 0.64],
    ]);
    await meteoInspector.waitFor({ state: 'visible' });
    assert.ok((await meteoInspector.textContent()).includes('JetAxis'), 'Inspector did not show JetAxis');
    const reverseBtn = meteoInspector.getByRole('button', { name: /反向流向/ });
    assert.ok((await reverseBtn.textContent()).includes('当前正向'), 'Initial JetAxis direction should be forward');
    await reverseBtn.click();
    assert.ok((await reverseBtn.textContent()).includes('当前反向'), 'JetAxis direction should reverse');
    await undoBtn.click();
    assert.ok((await reverseBtn.textContent()).includes('当前正向'), 'Undo should restore JetAxis forward');
    await redoBtn.click();
    assert.ok((await reverseBtn.textContent()).includes('当前反向'), 'Redo should restore JetAxis reverse');

    // 7. ShearLine default label & spacing hidden in double-dashed mode + ConvergenceLine spacing hidden when cue off
    await drawMultiPoint('切变线', [
      [0.3, 0.72],
      [0.65, 0.72],
    ]);
    const shearSelect = meteoInspector.locator('select').first();
    const firstOptionText = await shearSelect.locator('option').first().textContent();
    assert.equal(firstOptionText.trim(), '默认（跟随主题）', 'ShearLine default option label mismatch');
    const spacingInput = meteoInspector.getByLabel('符号间距像素数值');
    assert.equal(await spacingInput.count(), 1, 'ShearLine ticks mode should show spacing control');
    await shearSelect.selectOption('double-dashed');
    assert.equal(await spacingInput.count(), 0, 'ShearLine double-dashed mode should hide spacing control');

    await drawMultiPoint('辐合线', [
      [0.3, 0.78],
      [0.65, 0.78],
    ]);
    assert.equal(await spacingInput.count(), 1, 'ConvergenceLine with cue on should show spacing control');
    const cueSwitch = meteoInspector.getByRole('switch', { name: '显示双侧辐合箭头' });
    await cueSwitch.click();
    assert.equal(await spacingInput.count(), 0, 'ConvergenceLine with cue off should hide spacing control');

    // 8. Special Marker editing works without snapping back, with Undo/Redo
    await sidebar.getByRole('tab', { name: /图层清单/ }).click();
    await sidebar.locator('li button', { hasText: '锦江险情标记点' }).first().click();
    const markerSection = inspector.locator('section', { has: page.locator('h3', { hasText: '特殊标记点外观' }) });
    await markerSection.waitFor({ state: 'visible' });
    const markerLabelInput = markerSection.getByLabel('图标下方标注文字');
    const markerColorInput = markerSection.locator('input[type="color"]');
    assert.equal(await markerLabelInput.inputValue(), '险情标记 #1');
    await markerLabelInput.fill('演练新标记');
    await markerColorInput.fill('#10b981');
    await markerSection.getByRole('button', { name: '应用特殊标记外观' }).click();
    assert.equal(await markerLabelInput.inputValue(), '演练新标记', 'Special Marker label snapped back after apply');
    assert.equal((await markerColorInput.inputValue()).toLowerCase(), '#10b981', 'Special Marker color snapped back');

    await undoBtn.click();
    assert.equal(await markerLabelInput.inputValue(), '险情标记 #1', 'Undo did not revert Special Marker label');
    await redoBtn.click();
    assert.equal(await markerLabelInput.inputValue(), '演练新标记', 'Redo did not replay Special Marker label');

    // 9. Scene export -> blank scenario (verifies 导出气象 GeoJSON disables again) -> Scene import restore
    await inspector.getByRole('tab', { name: '高级编辑' }).click();
    const sceneDownloadPromise = page.waitForEvent('download', { timeout: 10000 });
    await inspector.getByRole('button', { name: '导出 Scene' }).click();
    const sceneDownload = await sceneDownloadPromise;
    const scenePath = await sceneDownload.path();
    const sceneText = fs.readFileSync(scenePath, 'utf8');
    const sceneJson = JSON.parse(sceneText);
    const savedCf = sceneJson.features.find((f) => f.properties?.type === 'ColdFront');
    const savedJet = sceneJson.features.find((f) => f.properties?.type === 'JetAxis');
    const savedMarker = sceneJson.features.find((f) => f.id === 'flood-marker-hub');
    assert.equal(savedCf?.properties?.params?.symbolSide, 'right', 'Exported scene missing ColdFront symbolSide');
    assert.equal(savedJet?.properties?.params?.flowDirection, 'reverse', 'Exported scene missing JetAxis flowDirection');
    assert.equal(savedMarker?.properties?.params?.label, '演练新标记', 'Exported scene missing updated Marker label');

    // Switch to blank scenario
    await page.getByRole('button', { name: '切换业务演练场景' }).click();
    await page.getByRole('menuitem', { name: /空白演练画布/ }).click();
    await page.waitForTimeout(100);
    assert.equal(
      await exportMeteoBtn.isDisabled(),
      true,
      '导出气象 GeoJSON should be disabled again on blank canvas',
    );

    // Restore exported scene via file input
    await inspector.locator('input[type="file"]').setInputFiles({
      name: 'restored-scene.json',
      mimeType: 'application/json',
      buffer: Buffer.from(sceneText, 'utf8'),
    });
    await page.waitForTimeout(150);
    assert.equal(
      await exportMeteoBtn.isDisabled(),
      false,
      '导出气象 GeoJSON should re-enable after restoring scene with meteorological features',
    );

    // Verify restored ColdFront and Special Marker state in Inspector
    await inspector.getByRole('tab', { name: '样式属性' }).click();
    await sidebar.locator('li button', { hasText: '冷锋' }).first().click();
    await meteoInspector.waitFor({ state: 'visible' });
    assert.ok(
      (await meteoInspector.getByRole('button', { name: /翻转符号侧/ }).textContent()).includes('当前右侧'),
      'Restored ColdFront did not preserve right side',
    );
    await sidebar.locator('li button', { hasText: '锦江险情标记点' }).first().click();
    await markerSection.waitFor({ state: 'visible' });
    assert.equal(await markerLabelInput.inputValue(), '演练新标记', 'Restored Special Marker did not preserve label');

    // 10. PNG export from Studio
    const pngDownloadPromise = page.waitForEvent('download', { timeout: 15000 });
    await page.getByRole('button', { name: '导出态势 PNG 图像' }).click();
    const pngDownload = await pngDownloadPromise;
    assert.equal(pngDownload.suggestedFilename(), 'plot.png');
    const pngBuf = fs.readFileSync(await pngDownload.path());
    const pngInfo = await decodePngInfo(page, pngBuf);
    assert.ok(pngInfo.width > 300 && pngInfo.height > 300, 'Studio PNG export dimensions invalid');
    assert.ok(pngInfo.inkCount > 500, 'Studio PNG export unexpectedly blank: ' + pngInfo.inkCount);

    // 11. Responsive zero horizontal overflow across 768px and 375px
    for (const [width, height] of [
      [768, 1024],
      [375, 812],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(120);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 0, `Studio horizontal overflow at ${width}px: ${overflow}px`);
      const box = await mapLocator.boundingBox();
      assert.ok(box && box.width > 200 && box.height > 200, `Studio map unusable at ${width}px`);
    }

    assert.deepEqual(pageErrors, [], `Studio page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(consoleErrors, [], `Studio console errors: ${consoleErrors.join('; ')}`);
    console.log(
      '[PASS] Studio E2E: 14 meteo tools, dedicated Inspector, flip/reverse+undo/redo, ShearLine/ConvergenceLine spacing UX, Special Marker update+undo/redo, disabled GeoJSON button, scene restore, PNG export, 1440/768/375 responsive check',
    );
    await page.close();
  } finally {
    await server.close();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
