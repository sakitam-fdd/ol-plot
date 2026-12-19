<script setup lang="ts">
import { computed } from 'vue';
import { DEFAULT_METEOROLOGICAL_THEME } from 'ol-plot/meteorology';

const props = withDefaults(
  defineProps<{
    type: string;
    color?: string;
  }>(),
  {
    color: undefined,
  },
);

const normalizedType = computed(() => {
  const raw = (props.type || '').trim();
  if (raw === 'LineString') return 'Polyline';
  if (raw === 'PlotText' || raw === 'TextBox') return 'TextArea';
  return raw;
});

const strokeColor = computed(() => {
  if (props.color) return props.color;
  switch (normalizedType.value) {
    case 'Marker':
      return '#ef4444';
    case 'Favorite':
      return '#f59e0b';
    case 'FavoriteHeart':
      return '#e11d48';
    case 'WarningMarker':
      return '#ea580c';
    case 'TargetMarker':
      return '#2563eb';
    case 'FlagMarker':
      return '#059669';
    case 'ColdFront':
      return DEFAULT_METEOROLOGICAL_THEME.ColdFront.color;
    case 'WarmFront':
      return DEFAULT_METEOROLOGICAL_THEME.WarmFront.color;
    case 'StationaryFront':
      return DEFAULT_METEOROLOGICAL_THEME.StationaryFront.color;
    case 'OccludedFront':
      return DEFAULT_METEOROLOGICAL_THEME.OccludedFront.color;
    case 'RidgeAxis':
      return DEFAULT_METEOROLOGICAL_THEME.RidgeAxis.color;
    case 'TroughAxis':
      return DEFAULT_METEOROLOGICAL_THEME.TroughAxis.color;
    case 'ShearLine':
      return DEFAULT_METEOROLOGICAL_THEME.ShearLine.color;
    case 'ConvergenceLine':
      return DEFAULT_METEOROLOGICAL_THEME.ConvergenceLine.color;
    case 'SquallLine':
      return DEFAULT_METEOROLOGICAL_THEME.SquallLine.color;
    case 'JetAxis':
      return DEFAULT_METEOROLOGICAL_THEME.JetAxis.color;
    case 'Streamline':
      return DEFAULT_METEOROLOGICAL_THEME.Streamline.color;
    case 'ThunderstormArea':
      return DEFAULT_METEOROLOGICAL_THEME.ThunderstormArea.color;
    case 'PrecipitationArea':
      return DEFAULT_METEOROLOGICAL_THEME.PrecipitationArea.color;
    case 'WeatherArea':
      return DEFAULT_METEOROLOGICAL_THEME.WeatherArea.color;
    default:
      return 'currentColor';
  }
});

const stationarySecondaryColor = DEFAULT_METEOROLOGICAL_THEME.StationaryFront.secondaryColor || '#2878c8';
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    :style="{ color: strokeColor }"
  >
    <!-- ===================== 6 SPECIAL MARKERS ===================== -->
    <template v-if="normalizedType === 'Marker'">
      <path
        d="M12 21s-6-5.2-6-10.2a6 6 0 1 1 12 0C18 15.8 12 21 12 21Z"
        fill="currentColor"
        fill-opacity="0.2"
        stroke="currentColor"
        stroke-width="1.8"
      />
      <circle cx="12" cy="10.5" r="2.2" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'Favorite'">
      <path
        d="M12 3.2l2.6 5.3 5.8.8-4.2 4.1 1 5.8L12 16.5l-5.2 2.7 1-5.8-4.2-4.1 5.8-.8L12 3.2Z"
        fill="currentColor"
        fill-opacity="0.24"
        stroke="currentColor"
        stroke-width="1.7"
      />
    </template>

    <template v-else-if="normalizedType === 'FavoriteHeart'">
      <path
        d="M12 19.6c-4.4-3-7.8-6-7.8-9.5A4.2 4.2 0 0 1 12 7.5a4.2 4.2 0 0 1 7.8 2.6c0 3.5-3.4 6.5-7.8 9.5Z"
        fill="currentColor"
        fill-opacity="0.24"
        stroke="currentColor"
        stroke-width="1.7"
      />
    </template>

    <template v-else-if="normalizedType === 'WarningMarker'">
      <path
        d="M10.7 4.4 3.4 17.5a1.5 1.5 0 0 0 1.3 2.2h14.6a1.5 1.5 0 0 0 1.3-2.2L13.3 4.4a1.5 1.5 0 0 0-2.6 0Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.75"
      />
      <path d="M12 9.2v4.3" stroke="currentColor" stroke-width="1.9" />
      <circle cx="12" cy="16.4" r="1" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'TargetMarker'">
      <circle cx="12" cy="12" r="6.8" stroke="currentColor" stroke-width="1.65" />
      <circle cx="12" cy="12" r="2.2" fill="currentColor" />
      <path
        d="M12 2.5v3.2M12 18.3v3.2M2.5 12h3.2M18.3 12h3.2"
        stroke="currentColor"
        stroke-width="1.75"
      />
    </template>

    <template v-else-if="normalizedType === 'FlagMarker'">
      <path d="M6.5 20V4.5" stroke="currentColor" stroke-width="1.8" />
      <path
        d="M6.5 5h10.5l-2.2 3.8 2.2 3.7H6.5V5Z"
        fill="currentColor"
        fill-opacity="0.26"
        stroke="currentColor"
        stroke-width="1.65"
      />
      <circle cx="6.5" cy="20" r="1.4" fill="currentColor" />
    </template>

    <!-- ===================== 12 METEOROLOGICAL SYMBOLS ===================== -->
    <template v-else-if="normalizedType === 'ColdFront'">
      <path d="M2.5 16.5Q12 10 21.5 13.5" stroke="currentColor" stroke-width="2" />
      <path d="M6.2 13.9 8.2 9.2l2.9 3.1Z" fill="currentColor" />
      <path d="M13.5 12.2 16.5 8.1l2.1 4.2Z" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'WarmFront'">
      <path d="M2.5 16.5Q12 10 21.5 13.5" stroke="currentColor" stroke-width="2" />
      <path d="M5.7 14.3a2.7 2.7 0 0 1 5-1.5Z" fill="currentColor" />
      <path d="M13.4 12.1a2.7 2.7 0 0 1 5.2.5Z" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'StationaryFront'">
      <!-- Warm red left half + upward semicircle -->
      <path d="M2.5 12.5H12" stroke="currentColor" stroke-width="2" />
      <path d="M4.6 12.5a3 3 0 0 1 6 0Z" fill="currentColor" />
      <!-- Cold blue right half + downward triangle -->
      <path d="M12 12.5H21.5" :stroke="stationarySecondaryColor" stroke-width="2" />
      <path d="M13.8 12.5h5.6l-2.8 4.8Z" :fill="stationarySecondaryColor" />
    </template>

    <template v-else-if="normalizedType === 'OccludedFront'">
      <path d="M2.5 16Q12 10.5 21.5 13.8" stroke="currentColor" stroke-width="2" />
      <path d="M5.2 14.4a2.6 2.6 0 0 1 4.9-1.4Z" fill="currentColor" />
      <path d="M13.3 12.3 16.2 8.2l2.2 4.3Z" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'RidgeAxis'">
      <path d="M3 17.5C6.5 8 17.5 8 21 17.5" stroke="currentColor" stroke-width="2.3" />
      <path d="M8.5 7.2h7" stroke="currentColor" stroke-width="1.3" stroke-opacity="0.7" />
    </template>

    <template v-else-if="normalizedType === 'TroughAxis'">
      <path
        d="M3.5 6.5C7 17.5 17 17.5 20.5 6.5"
        stroke="currentColor"
        stroke-width="2.2"
        stroke-dasharray="4 3"
      />
    </template>

    <template v-else-if="normalizedType === 'ShearLine'">
      <path d="M3.5 18.5 20.5 5.5" stroke="currentColor" stroke-width="2" />
      <path
        d="M6.4 13.1 9.4 17M10.5 9.9l3 3.9M14.6 6.8l3 3.9"
        stroke="currentColor"
        stroke-width="1.65"
      />
    </template>

    <template v-else-if="normalizedType === 'ConvergenceLine'">
      <path d="M3.5 19 20.5 5" stroke="currentColor" stroke-width="2" />
      <!-- Inward arrowheads from both sides -->
      <path d="M5.5 7.5 9.8 11.2M7.3 11.4l2.7-.1-.5-2.6" stroke="currentColor" stroke-width="1.5" />
      <path d="M18.5 16.5 14.2 12.8M16.7 12.6l-2.7.1.5 2.6" stroke="currentColor" stroke-width="1.5" />
    </template>

    <template v-else-if="normalizedType === 'SquallLine'">
      <path
        d="M3 16.5C7.5 12 11 14 15.5 9.5S19.5 8 21 7.5"
        stroke="currentColor"
        stroke-width="2.4"
        stroke-dasharray="5 2.6 1 2.6"
      />
    </template>

    <template v-else-if="normalizedType === 'JetAxis'">
      <path d="M3 17.5C8 15 12.5 11.5 19.5 6.8" stroke="currentColor" stroke-width="2.8" />
      <path d="M15.4 5.5 21 5.8l-1.9 5.1Z" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'Streamline'">
      <path d="M2.5 16.5C6.5 9.5 12 15.5 20.5 8" stroke="currentColor" stroke-width="1.8" />
      <path d="M9.6 11.5 12.4 12.9l-2.5 1.8" stroke="currentColor" stroke-width="1.6" />
      <path d="M17.2 7.5 21 7.6 19.7 11.1" stroke="currentColor" stroke-width="1.6" />
    </template>

    <template v-else-if="normalizedType === 'ThunderstormArea'">
      <path
        d="M6.8 18.8C4 18.8 2.8 16.6 3.2 14c.4-2.2 2-3.5 3.6-4 .7-3.1 3.4-5 6.5-4.8 3.2.2 5.4 2.4 5.9 5.1 1.7.7 2.4 2.5 1.8 4.5-.6 2.1-2.5 4-5.4 4H6.8Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.65"
        stroke-dasharray="3.2 2.2"
      />
      <path d="M13 7.8 9.7 13h2.6l-1.3 4.2 3.8-5.4h-2.5L13 7.8Z" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'PrecipitationArea'">
      <path
        d="M6.8 18.5C4 18.5 2.8 16.4 3.2 13.8c.4-2.1 2-3.4 3.6-3.9.7-3 3.4-4.9 6.5-4.7 3.2.2 5.4 2.4 5.9 5 1.7.7 2.4 2.5 1.8 4.4-.6 2.1-2.5 3.9-5.4 3.9H6.8Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.65"
      />
      <path d="M9.6 9.8 8 15.2M12.9 9.2l-1.6 6.2M16.2 10.2l-1.4 4.8" stroke="currentColor" stroke-width="1.55" />
    </template>

    <template v-else-if="normalizedType === 'WeatherArea'">
      <path
        d="M5.5 16.8c-1.8-.3-2.6-2-2.2-3.7.3-1.3 1.3-2.1 2.4-2.4-.1-1.9 1.2-3.6 3.1-3.9 1.2-.2 2.3.2 3.1 1 .9-1.3 2.5-2 4.2-1.6 1.9.4 3.2 2.1 3.1 4 1.3.7 2 2.2 1.6 3.7-.4 1.7-1.9 2.9-3.7 2.9H5.5Z"
        fill="currentColor"
        fill-opacity="0.16"
        stroke="currentColor"
        stroke-width="1.65"
      />
      <path d="M7.5 14.2 11.5 10.2M11 14.8l4.4-4.4M15 14.6l2.4-2.4" stroke="currentColor" stroke-width="1.35" />
    </template>

    <!-- ===================== 4 BUILT-IN POINT SHAPES ===================== -->
    <template v-else-if="normalizedType === 'Point'">
      <circle
        cx="12"
        cy="12"
        r="6.5"
        fill="currentColor"
        fill-opacity="0.14"
        stroke="currentColor"
        stroke-width="1.7"
      />
      <circle cx="12" cy="12" r="2.6" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'TextArea'">
      <rect
        x="3.5"
        y="5"
        width="17"
        height="14"
        rx="2.5"
        fill="currentColor"
        fill-opacity="0.1"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-dasharray="3.2 2"
      />
      <path d="M8.5 9.2h7M12 9.2v6.2M10.2 15.4h3.6" stroke="currentColor" stroke-width="1.75" />
    </template>

    <template v-else-if="normalizedType === 'Pennant'">
      <path d="M6.5 20V4.5" stroke="currentColor" stroke-width="1.8" />
      <path
        d="M6.5 5.2 19 9.2 6.5 13.2Z"
        fill="currentColor"
        fill-opacity="0.24"
        stroke="currentColor"
        stroke-width="1.65"
      />
      <path d="M4.2 20h4.6" stroke="currentColor" stroke-width="1.65" />
    </template>

    <template v-else-if="normalizedType === 'GatheringPlace'">
      <path
        d="M12 6.6c2.4-2.8 7.6-1.8 8.3 2.5.6 3.5-2.1 7.6-5.5 8.8-2.2.8-3.6-.1-5.4.1-3 .3-5.8-1.9-5.8-5.2 0-3.4 3.4-5.7 5.6-5.4 1.1.2 2 .3 2.8-.8Z"
        fill="currentColor"
        fill-opacity="0.2"
        stroke="currentColor"
        stroke-width="1.75"
      />
    </template>

    <!-- ===================== 4 BUILT-IN LINE SHAPES ===================== -->
    <template v-else-if="normalizedType === 'Polyline'">
      <path d="M3.5 17.5 9 8.5l5.5 6.5 6-9" stroke="currentColor" stroke-width="1.85" />
      <circle cx="3.5" cy="17.5" r="1.5" fill="currentColor" />
      <circle cx="9" cy="8.5" r="1.5" fill="currentColor" />
      <circle cx="14.5" cy="15" r="1.5" fill="currentColor" />
      <circle cx="20.5" cy="6" r="1.5" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'Curve'">
      <path d="M3.5 18C6 6 12 6 12 12s6 6 8.5-6" stroke="currentColor" stroke-width="1.9" />
      <circle cx="3.5" cy="18" r="1.4" fill="currentColor" />
      <circle cx="20.5" cy="6" r="1.4" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'Arc'">
      <path d="M4 17.5a10 10 0 0 1 16 0" stroke="currentColor" stroke-width="1.9" />
      <circle cx="4" cy="17.5" r="1.5" fill="currentColor" />
      <circle cx="12" cy="8.2" r="1.5" fill="currentColor" />
      <circle cx="20" cy="17.5" r="1.5" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'FreeHandLine'">
      <path
        d="M3.2 15.8c1.6-4.2 3.2-6 4.4-4.2 1.3 1.9 1.6 5.4 3.4 4.4 1.9-1 2.4-7.4 4.5-6.6 1.8.7 2.2 5.4 5.3 2.8"
        stroke="currentColor"
        stroke-width="1.9"
      />
    </template>

    <!-- ===================== 10 BUILT-IN POLYGON SHAPES ===================== -->
    <template v-else-if="normalizedType === 'Polygon'">
      <path
        d="M5.5 6.5 15 4.2l5.5 6.6-3.2 8.7-11.3-1.2-2.2-6.8Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.75"
      />
      <circle cx="5.5" cy="6.5" r="1.2" fill="currentColor" />
      <circle cx="15" cy="4.2" r="1.2" fill="currentColor" />
      <circle cx="20.5" cy="10.8" r="1.2" fill="currentColor" />
      <circle cx="17.3" cy="19.5" r="1.2" fill="currentColor" />
      <circle cx="6" cy="18.3" r="1.2" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'FreePolygon'">
      <path
        d="M6.4 6.8C9.2 4 14.8 4.4 17.5 7.4c2.4 2.7 3.6 6.2 1.4 9.2-2 2.7-6.4 3.4-9.8 2.1-3.4-1.3-6.2-3.4-5.7-7.2.3-2.2 1.4-3.2 3-4.7Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-dasharray="3.5 2"
      />
    </template>

    <template v-else-if="normalizedType === 'RectAngle'">
      <rect
        x="4"
        y="6"
        width="16"
        height="12"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.8"
      />
      <circle cx="4" cy="6" r="1.3" fill="currentColor" />
      <circle cx="20" cy="18" r="1.3" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'RectInclined1'">
      <path
        d="M4.2 15.2 15.2 6l4.6 5.4-11 9.2Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.75"
      />
      <circle cx="4.2" cy="15.2" r="1.3" fill="currentColor" />
      <circle cx="15.2" cy="6" r="1.3" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'RectInclined2'">
      <path
        d="M4.2 14.5 14.5 5.2l5.3 5.8-10.3 9.3Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.75"
      />
      <path d="M6.8 17.4 17.1 8.1" stroke="currentColor" stroke-width="1.3" stroke-dasharray="2.4 2" />
    </template>

    <template v-else-if="normalizedType === 'Circle'">
      <circle
        cx="12"
        cy="12"
        r="7.8"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.8"
      />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" />
      <path d="M12 12h7.6" stroke="currentColor" stroke-width="1.25" stroke-dasharray="2.2 2" />
    </template>

    <template v-else-if="normalizedType === 'Ellipse'">
      <ellipse
        cx="12"
        cy="12"
        rx="8.8"
        ry="5.5"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.8"
      />
      <path d="M10.2 12h3.6M12 10.2v3.6" stroke="currentColor" stroke-width="1.3" />
    </template>

    <template v-else-if="normalizedType === 'Sector'">
      <path
        d="M5.5 18.5 19.5 15.2A14.4 14.4 0 0 0 8.8 4.5Z"
        fill="currentColor"
        fill-opacity="0.2"
        stroke="currentColor"
        stroke-width="1.75"
      />
      <circle cx="5.5" cy="18.5" r="1.4" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'Lune'">
      <path
        d="M4.5 16.5C7 6.5 17 6.5 19.5 16.5Z"
        fill="currentColor"
        fill-opacity="0.22"
        stroke="currentColor"
        stroke-width="1.8"
      />
    </template>

    <template v-else-if="normalizedType === 'ClosedCurve'">
      <path
        d="M5 13.5C4.2 8.2 9.5 4.8 14.8 6c4.2 1 5.8 5.2 4 9-1.7 3.6-7.6 4.8-11 2.8C6 16.8 5.4 15.4 5 13.5Z"
        fill="currentColor"
        fill-opacity="0.2"
        stroke="currentColor"
        stroke-width="1.8"
      />
    </template>

    <!-- ===================== 8 BUILT-IN ARROW SHAPES ===================== -->
    <template v-else-if="normalizedType === 'StraightArrow'">
      <path d="M4.5 19.5 19 5" stroke="currentColor" stroke-width="1.9" />
      <path d="M12.5 5H19v6.5" stroke="currentColor" stroke-width="1.9" />
    </template>

    <template v-else-if="normalizedType === 'FineArrow'">
      <path
        d="M4.5 19.5 14 11.4l-2.2-1.2 7.7-5.7-3.4 9-1.6-2-9.5 8.5Z"
        fill="currentColor"
        fill-opacity="0.24"
        stroke="currentColor"
        stroke-width="1.65"
      />
    </template>

    <template v-else-if="normalizedType === 'AssaultDirection'">
      <path
        d="M4 18.2 13 9.2l-2.6-2.2 9.4-3-3 9.4-2.2-2.6-8.6 8.8Z"
        fill="currentColor"
        fill-opacity="0.26"
        stroke="currentColor"
        stroke-width="1.7"
      />
    </template>

    <template v-else-if="normalizedType === 'AttackArrow'">
      <path
        d="M3.5 19.5C7 14 10.5 11.2 15 9.2l-1.4-2.4 7-1.6-4.2 5.9-1-2.1c-3.4 2.1-6 5.5-8.4 10.5Z"
        fill="currentColor"
        fill-opacity="0.24"
        stroke="currentColor"
        stroke-width="1.65"
      />
    </template>

    <template v-else-if="normalizedType === 'DoubleArrow'">
      <path
        d="M7 19.5c-2.8-2.8-3.4-7.2-1-11.2l-1.8-.9 4.5-3.2.5 5.4-1.6-.9c-1.1 2.7-.5 5.4 1.5 7.4h5.8c2-2 2.6-4.7 1.5-7.4l-1.6.9.5-5.4 4.5 3.2-1.8.9c2.4 4 1.8 8.4-1 11.2H7Z"
        fill="currentColor"
        fill-opacity="0.22"
        stroke="currentColor"
        stroke-width="1.5"
      />
    </template>

    <template v-else-if="normalizedType === 'SquadCombat'">
      <path
        d="M4 19c2.2-5.4 5.5-8.6 11-10.5l-1.2-2 6.8-.9-4.5 5.3-.9-1.9c-4.5 1.9-7.4 4.9-9.5 10Z"
        fill="currentColor"
        fill-opacity="0.2"
        stroke="currentColor"
        stroke-width="1.6"
      />
    </template>

    <template v-else-if="normalizedType === 'TailedAttackArrow'">
      <path
        d="M3.5 19.8 7 17l.5 2.5c2.2-4.6 4.8-7.7 8.4-9.8l-1.1-2.2 6.2-2.2-3.5 6-1.1-1.9c-3.8 2.2-7.4 5.5-12.9 10.4Z"
        fill="currentColor"
        fill-opacity="0.24"
        stroke="currentColor"
        stroke-width="1.6"
      />
    </template>

    <template v-else-if="normalizedType === 'TailedSquadCombat'">
      <path
        d="M3.5 19.5 6.8 17.5l.6 2.2c2.1-4.8 4.8-7.8 8.8-10.1l-.9-1.9 5.9-1.9-3.5 5.1-.9-1.7c-3.9 2.2-7.5 5.5-13.3 10.3Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.55"
      />
    </template>

    <!-- ===================== 3 BUILT-IN FLAG SHAPES ===================== -->
    <template v-else-if="normalizedType === 'RectFlag'">
      <path d="M5.5 20.5V4" stroke="currentColor" stroke-width="1.9" />
      <rect
        x="5.5"
        y="4.8"
        width="13"
        height="8.4"
        fill="currentColor"
        fill-opacity="0.24"
        stroke="currentColor"
        stroke-width="1.7"
      />
    </template>

    <template v-else-if="normalizedType === 'TriangleFlag'">
      <path d="M5.5 20.5V4" stroke="currentColor" stroke-width="1.9" />
      <path
        d="M5.5 4.8 19.5 9.2 5.5 13.6Z"
        fill="currentColor"
        fill-opacity="0.24"
        stroke="currentColor"
        stroke-width="1.7"
      />
    </template>

    <template v-else-if="normalizedType === 'CurveFlag'">
      <path d="M5.5 20.5V4" stroke="currentColor" stroke-width="1.9" />
      <path
        d="M5.5 5.2c3.8-1.6 7.2 1.8 13.2 0v8c-6 1.8-9.4-1.6-13.2 0V5.2Z"
        fill="currentColor"
        fill-opacity="0.24"
        stroke="currentColor"
        stroke-width="1.7"
      />
    </template>

    <!-- ===================== 11 EXTENSIONS / COMPOUNDS / PLUGINS ===================== -->
    <template v-else-if="normalizedType === 'RegularPolygon'">
      <path
        d="M12 3.8 19.1 7.9v8.2L12 20.2l-7.1-4.1V7.9L12 3.8Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.75"
      />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'Annulus'">
      <path
        fill-rule="evenodd"
        clip-rule="evenodd"
        d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 4.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z"
        fill="currentColor"
        fill-opacity="0.2"
      />
      <circle cx="12" cy="12" r="8" stroke="currentColor" stroke-width="1.7" />
      <circle cx="12" cy="12" r="3.8" stroke="currentColor" stroke-width="1.5" />
    </template>

    <template v-else-if="normalizedType === 'AnnularSector'">
      <path
        d="M8.5 4.8A13.5 13.5 0 0 1 19.2 15.5l-5.2 1.5A8 8 0 0 0 7 10Z"
        fill="currentColor"
        fill-opacity="0.22"
        stroke="currentColor"
        stroke-width="1.7"
      />
      <circle cx="5.5" cy="18.5" r="1.3" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'BezierCurve'">
      <path d="M4 17.5C4.5 7 19.5 17 20 6.5" stroke="currentColor" stroke-width="1.9" />
      <path
        d="M4 17.5 6.5 7.5M20 6.5l-2.5 10"
        stroke="currentColor"
        stroke-width="1.2"
        stroke-dasharray="2 2"
        stroke-opacity="0.7"
      />
      <circle cx="6.5" cy="7.5" r="1.4" fill="currentColor" />
      <circle cx="17.5" cy="16.5" r="1.4" fill="currentColor" />
      <rect x="2.7" y="16.2" width="2.6" height="2.6" fill="currentColor" />
      <rect x="18.7" y="5.2" width="2.6" height="2.6" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'RoundedRectangle'">
      <rect
        x="3.8"
        y="5.8"
        width="16.4"
        height="12.4"
        rx="4"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.8"
      />
    </template>

    <template v-else-if="normalizedType === 'Star'">
      <path
        d="M12 3.2 14.5 8.8l6.1.6-4.6 4 1.4 6L12 16.2l-5.4 3.2 1.4-6-4.6-4 6.1-.6L12 3.2Z"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.7"
      />
    </template>

    <template v-else-if="normalizedType === 'GreatCircle'">
      <circle cx="12" cy="12" r="8.2" stroke="currentColor" stroke-width="1.2" stroke-opacity="0.4" />
      <path d="M5.2 15.8Q11.8 5.2 18.8 9.2" stroke="currentColor" stroke-width="2" />
      <circle cx="5.2" cy="15.8" r="1.6" fill="currentColor" />
      <circle cx="18.8" cy="9.2" r="1.6" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'MultiPolygon'">
      <path
        d="M3.5 6.5 10.5 4.8l1.2 5.4-6.2 1.8Z"
        fill="currentColor"
        fill-opacity="0.2"
        stroke="currentColor"
        stroke-width="1.65"
      />
      <path
        d="M11.5 14 19.5 11.8l1.2 6.4-7.4 1.5Z"
        fill="currentColor"
        fill-opacity="0.2"
        stroke="currentColor"
        stroke-width="1.65"
      />
    </template>

    <template v-else-if="normalizedType === 'MultiLineString'">
      <path d="M3.5 10 9 5.5l5 3.5" stroke="currentColor" stroke-width="1.85" />
      <path d="M9.5 18.5 15 14l5.5 2.5" stroke="currentColor" stroke-width="1.85" />
      <circle cx="3.5" cy="10" r="1.3" fill="currentColor" />
      <circle cx="14" cy="9" r="1.3" fill="currentColor" />
      <circle cx="9.5" cy="18.5" r="1.3" fill="currentColor" />
      <circle cx="20.5" cy="16.5" r="1.3" fill="currentColor" />
    </template>

    <template v-else-if="normalizedType === 'GridDiamond'">
      <path
        d="M4 12h16M12 4v16"
        stroke="currentColor"
        stroke-width="1.1"
        stroke-opacity="0.38"
        stroke-dasharray="2 2"
      />
      <path
        d="M12 4.5 19.5 12 12 19.5 4.5 12Z"
        fill="currentColor"
        fill-opacity="0.2"
        stroke="currentColor"
        stroke-width="1.75"
      />
    </template>

    <template v-else-if="normalizedType === 'GridPolyline'">
      <circle cx="5" cy="6" r="1" fill="currentColor" fill-opacity="0.45" />
      <circle cx="12" cy="6" r="1" fill="currentColor" fill-opacity="0.45" />
      <circle cx="19" cy="12" r="1" fill="currentColor" fill-opacity="0.45" />
      <circle cx="19" cy="18" r="1" fill="currentColor" fill-opacity="0.45" />
      <circle cx="5" cy="12" r="1" fill="currentColor" fill-opacity="0.45" />
      <path d="M5 18h7v-6h7V6" stroke="currentColor" stroke-width="1.9" />
      <circle cx="5" cy="18" r="1.5" fill="currentColor" />
      <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      <circle cx="19" cy="6" r="1.5" fill="currentColor" />
    </template>

    <!-- ===================== 4 VECTOR ANNOTATIONS ===================== -->
    <template v-else-if="normalizedType === 'label'">
      <path d="M4.2 17.5 8 6.5l3.8 11M5.6 14h4.8" stroke="currentColor" stroke-width="1.8" />
      <path
        d="M14.2 12.2c.6-.7 1.5-1.1 2.6-1.1 1.7 0 2.7.9 2.7 2.5v3.9m0-2.6h-2.5c-1.5 0-2.5.6-2.5 1.7 0 1 .9 1.6 2.1 1.6 1.4 0 2.4-.7 2.9-1.7"
        stroke="currentColor"
        stroke-width="1.65"
      />
    </template>

    <template v-else-if="normalizedType === 'number'">
      <circle
        cx="12"
        cy="12"
        r="8"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.75"
      />
      <path d="M10.4 9.5 12.3 8v8M10.2 16h4.2" stroke="currentColor" stroke-width="1.8" />
    </template>

    <template v-else-if="normalizedType === 'callout'">
      <circle cx="4.5" cy="18.5" r="1.6" fill="currentColor" />
      <path d="M5.5 17.4 9.2 13h1.3" stroke="currentColor" stroke-width="1.7" />
      <rect
        x="10.5"
        y="5.5"
        width="10"
        height="8.5"
        rx="2"
        fill="currentColor"
        fill-opacity="0.18"
        stroke="currentColor"
        stroke-width="1.65"
      />
      <path d="M13 8.8h5M13 11.2h3.4" stroke="currentColor" stroke-width="1.4" />
    </template>

    <template v-else-if="normalizedType === 'dimension'">
      <path d="M4 6.5v11M20 6.5v11" stroke="currentColor" stroke-width="1.7" />
      <path d="M5.5 12h13" stroke="currentColor" stroke-width="1.7" />
      <path d="M8.2 9.4 5.2 12l3 2.6M15.8 9.4 18.8 12l-3 2.6" stroke="currentColor" stroke-width="1.6" />
    </template>

    <!-- ===================== GENERIC FALLBACK ===================== -->
    <template v-else>
      <rect
        x="5"
        y="5"
        width="14"
        height="14"
        rx="2"
        fill="currentColor"
        fill-opacity="0.14"
        stroke="currentColor"
        stroke-width="1.75"
      />
      <circle cx="12" cy="12" r="2" fill="currentColor" />
    </template>
  </svg>
</template>
