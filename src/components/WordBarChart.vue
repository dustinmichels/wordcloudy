<script setup lang="ts">
import { computed, ref } from "vue";
import { useElementSize } from "@vueuse/core";
import { formatFrequency, niceTicks } from "../barChart";
import type { WordData } from "../types";

const props = withDefaults(
  defineProps<{
    words: WordData[];
    selectedWord?: string | null;
    flipAxis?: boolean;
    showFrequency?: boolean;
    totalWords?: number;
  }>(),
  { selectedWord: null, flipAxis: false, showFrequency: false, totalWords: 0 },
);

const emit = defineEmits<{
  (e: "wordClick", word: string): void;
  (e: "wordContextmenu", payload: { word: string; event: MouseEvent }): void;
}>();

// Colors are SVG attributes, not CSS, so App.vue's "Save as PNG" serializes them.
const BAR = "#2F6B9A";
const BAR_DIM = "rgba(47, 107, 154, 0.35)";
const BAR_SELECTED = "#d97706";
const VALUE = "#475569";
const VALUE_DIM = "#94a3b8";
const VALUE_SELECTED = "#b45309";
const LABEL = "#334155";
const MUTED = "#64748b";
const GRID = "#e2e8f0";
const AXIS = "#cbd5e1";

const normalize = (s: string) => s.toLowerCase().replace(/-/g, " ");

const rows = computed(() => {
  const total =
    props.totalWords > 0
      ? props.totalWords
      : props.words.reduce((a, w) => a + (w.value || 0), 0) || 1;
  const selected = props.selectedWord ? normalize(props.selectedWord) : null;
  return props.words.map((w) => {
    const freq = (w.value / total) * 100;
    const label = w.text.replace(/-/g, " ");
    const valueLabel = props.showFrequency ? formatFrequency(freq) : String(w.value);
    const isSelected = selected !== null && normalize(w.text) === selected;
    return {
      text: w.text,
      label,
      value: props.showFrequency ? freq : w.value,
      valueLabel,
      barFill: isSelected ? BAR_SELECTED : selected ? BAR_DIM : BAR,
      valueFill: isSelected ? VALUE_SELECTED : selected ? VALUE_DIM : VALUE,
      tooltip: props.showFrequency
        ? `${label}: ${valueLabel} (${w.value} ${w.value === 1 ? "occurrence" : "occurrences"}) (click to view sentences)`
        : `${label}: ${w.value} occurrences (click to view sentences)`,
    };
  });
});

const ticks = computed(() => niceTicks(Math.max(0, ...rows.value.map((r) => r.value))));
const axisMax = computed(() => ticks.value[ticks.value.length - 1]);
const axisLabel = computed(() => (props.showFrequency ? "Frequency (%)" : "Occurrences"));
const fmtTick = (t: number) => (props.showFrequency ? `${t}%` : String(t));
// shortcut: label width estimated from char count (≈7.5px/char at 13px); measure text if labels get clipped.
const maxLabelW = computed(() => Math.max(0, ...rows.value.map((r) => r.label.length)) * 7.5);

const containerRef = ref<HTMLElement | null>(null);
const { width: containerWidth } = useElementSize(containerRef);

// Horizontal layout (words on the left), in px.
const ROW_H = 32;
const H_TOP = 8;
const H_RIGHT = 56;
const h = computed(() => {
  const left = Math.max(60, Math.ceil(maxLabelW.value) + 16);
  const width = Math.max(320, Math.floor(containerWidth.value) || 700);
  const plotBottom = H_TOP + rows.value.length * ROW_H;
  return { left, width, plotW: width - left - H_RIGHT, plotBottom, height: plotBottom + 48 };
});
const hx = (v: number) => h.value.left + (v / axisMax.value) * h.value.plotW;

// Flipped layout (words along the bottom), in px.
const COL_W = 48;
const PLOT_H = 300;
const V_TOP = 24;
const V_LEFT = 56;
const V_RIGHT = 24;
const LABEL_ANGLE = 45;
const v = computed(() => {
  const bottom = Math.ceil(maxLabelW.value * Math.sin((LABEL_ANGLE * Math.PI) / 180)) + 28;
  return {
    width: V_LEFT + rows.value.length * COL_W + V_RIGHT,
    height: V_TOP + PLOT_H + bottom,
    baseline: V_TOP + PLOT_H,
  };
});
const vy = (val: number) => V_TOP + PLOT_H - (val / axisMax.value) * PLOT_H;

const tip = ref<{ text: string; x: number; y: number } | null>(null);
function showTip(text: string, e: MouseEvent) {
  tip.value = { text, x: e.clientX, y: e.clientY };
}

function onContextmenu(word: string, event: MouseEvent) {
  event.preventDefault();
  emit("wordContextmenu", { word, event });
}
</script>

<template>
  <div
    ref="containerRef"
    class="barchart-container"
    :class="{ 'is-flipped': flipAxis }"
    role="region"
    aria-label="Bar chart of word and phrase frequencies"
  >
    <svg
      v-if="!flipAxis"
      :width="h.width"
      :height="h.height"
      :viewBox="`0 0 ${h.width} ${h.height}`"
      font-family="inherit"
    >
      <g aria-hidden="true">
        <g v-for="t in ticks" :key="t">
          <line
            :x1="hx(t)"
            :x2="hx(t)"
            :y1="H_TOP"
            :y2="h.plotBottom"
            :stroke="t === 0 ? AXIS : GRID"
          />
          <text :x="hx(t)" :y="h.plotBottom + 18" text-anchor="middle" font-size="12" :fill="MUTED">
            {{ fmtTick(t) }}
          </text>
        </g>
        <text
          :x="h.left + h.plotW / 2"
          :y="h.plotBottom + 40"
          text-anchor="middle"
          font-size="12"
          :fill="MUTED"
        >
          {{ axisLabel }}
        </text>
      </g>
      <g
        v-for="(r, i) in rows"
        :key="r.text"
        class="bar-item"
        role="button"
        tabindex="0"
        :aria-label="r.tooltip"
        :transform="`translate(0, ${H_TOP + i * ROW_H})`"
        @click="emit('wordClick', r.text)"
        @keydown.enter.prevent="emit('wordClick', r.text)"
        @keydown.space.prevent="emit('wordClick', r.text)"
        @contextmenu="onContextmenu(r.text, $event)"
        @mousemove="showTip(r.tooltip, $event)"
        @mouseleave="tip = null"
      >
        <rect :width="h.width" :height="ROW_H" fill="transparent" />
        <text
          class="word-label"
          :x="h.left - 10"
          :y="ROW_H / 2"
          text-anchor="end"
          dominant-baseline="central"
          font-size="13"
          :fill="LABEL"
        >
          {{ r.label }}
        </text>
        <rect
          class="bar"
          :x="h.left"
          y="4"
          :width="Math.max(2, hx(r.value) - h.left)"
          :height="ROW_H - 8"
          rx="4"
          :fill="r.barFill"
        />
        <text
          :x="hx(r.value) + 8"
          :y="ROW_H / 2"
          dominant-baseline="central"
          font-size="12"
          font-weight="600"
          :fill="r.valueFill"
        >
          {{ r.valueLabel }}
        </text>
      </g>
    </svg>

    <svg
      v-else
      :width="v.width"
      :height="v.height"
      :viewBox="`0 0 ${v.width} ${v.height}`"
      font-family="inherit"
    >
      <g aria-hidden="true">
        <g v-for="t in ticks" :key="t">
          <line
            :x1="V_LEFT"
            :x2="v.width - V_RIGHT"
            :y1="vy(t)"
            :y2="vy(t)"
            :stroke="t === 0 ? AXIS : GRID"
          />
          <text
            :x="V_LEFT - 8"
            :y="vy(t)"
            text-anchor="end"
            dominant-baseline="central"
            font-size="12"
            :fill="MUTED"
          >
            {{ fmtTick(t) }}
          </text>
        </g>
        <text
          text-anchor="middle"
          font-size="12"
          :fill="MUTED"
          :transform="`translate(14, ${V_TOP + PLOT_H / 2}) rotate(-90)`"
        >
          {{ axisLabel }}
        </text>
      </g>
      <g
        v-for="(r, i) in rows"
        :key="r.text"
        class="bar-item"
        role="button"
        tabindex="0"
        :aria-label="r.tooltip"
        :transform="`translate(${V_LEFT + i * COL_W}, 0)`"
        @click="emit('wordClick', r.text)"
        @keydown.enter.prevent="emit('wordClick', r.text)"
        @keydown.space.prevent="emit('wordClick', r.text)"
        @contextmenu="onContextmenu(r.text, $event)"
        @mousemove="showTip(r.tooltip, $event)"
        @mouseleave="tip = null"
      >
        <rect :width="COL_W" :height="v.height" fill="transparent" />
        <rect
          class="bar"
          :x="COL_W * 0.1"
          :y="vy(r.value)"
          :width="COL_W * 0.8"
          :height="v.baseline - vy(r.value)"
          rx="4"
          :fill="r.barFill"
        />
        <text
          :x="COL_W / 2"
          :y="vy(r.value) - 8"
          text-anchor="middle"
          font-size="12"
          font-weight="600"
          :fill="r.valueFill"
        >
          {{ r.valueLabel }}
        </text>
        <text
          class="word-label"
          text-anchor="end"
          dominant-baseline="central"
          font-size="12"
          :fill="LABEL"
          :transform="`translate(${COL_W / 2}, ${v.baseline + 12}) rotate(-${LABEL_ANGLE})`"
        >
          {{ r.label }}
        </text>
      </g>
    </svg>

    <Teleport to="body">
      <div
        v-if="tip"
        class="barchart-tooltip"
        :style="{ left: `${tip.x + 12}px`, top: `${tip.y + 12}px` }"
      >
        {{ tip.text }}
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.barchart-container {
  width: 100%;
  height: 100%;
  overflow-y: auto;
  overflow-x: hidden;
  box-sizing: border-box;
  padding: 0.75rem 1rem 0.5rem 0.5rem;
}

.barchart-container.is-flipped {
  overflow-x: auto;
}

svg {
  display: block;
}

.bar-item {
  cursor: pointer;
  outline: none;
}

.bar {
  transition: fill 0.15s ease;
}

.bar-item:hover .bar,
.bar-item:focus-visible .bar {
  filter: brightness(1.1);
}

.bar-item:hover .word-label,
.bar-item:focus-visible .word-label {
  fill: #d97706;
  font-weight: 600;
}
</style>

<style>
.barchart-tooltip {
  position: fixed;
  z-index: 1000;
  pointer-events: none;
  max-width: 320px;
  padding: 6px 10px;
  border-radius: 6px;
  background: #1e293b;
  color: #f8fafc;
  font-size: 12px;
  line-height: 1.4;
  box-shadow: 0 4px 12px rgba(15, 23, 42, 0.2);
}
</style>
