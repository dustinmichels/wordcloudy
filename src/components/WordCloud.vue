<script setup lang="ts">
import { ref, computed, watch, onUnmounted } from "vue";
import { useElementSize } from "@vueuse/core";
import { layoutCloud } from "../cloudLayout";
import type { WordData } from "../types";

const props = defineProps<{
  words: WordData[];
  rectangular: boolean;
  section: string;
  withRotation: boolean;
  layoutSeed: number;
  selectedWord: string | null;
}>();

const emit = defineEmits<{
  (e: "wordClick", word: string): void;
  (e: "wordContextmenu", payload: { word: string; event: MouseEvent }): void;
}>();

const containerRef = ref<HTMLElement | null>(null);
const { width, height } = useElementSize(containerRef);

const w = computed(() => Math.floor(width.value));
const h = computed(() => Math.floor(height.value));
const colors = ["#08766f", "#285ba6", "#564697", "#216888"];
const ctx = document.createElement("canvas").getContext("2d")!;

interface LayoutWord extends WordData {
  label: string;
  weight: number;
  size?: number;
  x?: number;
  y?: number;
  rotate?: number;
  highlighted?: boolean;
  vanished?: boolean;
  entering?: boolean;
  startX?: number;
  startY?: number;
}

const cloudWords = ref<LayoutWord[]>([]);
let activeTimers: number[] = [];

function clearActiveTimers() {
  for (const t of activeTimers) {
    clearTimeout(t);
  }
  activeTimers = [];
}

onUnmounted(() => {
  clearActiveTimers();
});

watch(
  [
    () => props.words,
    () => props.section,
    () => props.rectangular,
    () => props.withRotation,
    () => props.layoutSeed,
    w,
    h,
  ],
  ([words, section, rectangular, rotation, seed], [, oldSection]) => {
    clearActiveTimers();
    const targetWords = layoutCloud(words, w.value, h.value, rectangular, rotation, seed, ctx);
    if (section !== oldSection && cloudWords.value.length && targetWords.length) {
      cloudWords.value = cloudWords.value.filter((word) => !word.vanished);
      const targetMap = new Map(targetWords.map((item) => [item.text, item]));
      const currentMap = new Map(cloudWords.value.map((item) => [item.text, item]));

      // Phase 1: Keep words get highlighted in place for a brief moment;
      // words not in the new section vanish (fade & scale out).
      for (const word of cloudWords.value) {
        const target = targetMap.get(word.text);
        if (target) {
          word.highlighted = true;
          word.vanished = false;
          word.entering = false;
        } else {
          word.vanished = true;
          word.highlighted = false;
          word.entering = false;
        }
      }

      // Phase 2: After a brief moment (350ms) where vanished words fade and keep words
      // remain highlighted in their current positions, remove vanished words and
      // begin moving keep words to their new target positions/sizes.
      const moveDelay = 350;
      const tMove = window.setTimeout(() => {
        cloudWords.value = cloudWords.value.filter((w) => !w.vanished);
        for (const word of cloudWords.value) {
          const target = targetMap.get(word.text);
          if (target) {
            word.x = target.x;
            word.y = target.y;
            word.rotate = target.rotate;
            word.size = target.size;
            word.weight = target.weight;
            word.value = target.value;
          }
        }
      }, moveDelay);
      activeTimers.push(tMove);

      // Phase 3: Add new words one after another, sliding into place
      const incomingWords = targetWords.filter((w) => !currentMap.has(w.text));
      const incomingStart = moveDelay + 100;
      const stepDelay = Math.max(
        20,
        Math.min(35, Math.floor(700 / Math.max(1, incomingWords.length))),
      );

      incomingWords.forEach((target, index) => {
        const t = window.setTimeout(
          () => {
            const startX = Math.round((target.x ?? 0) * 0.75);
            const startY = Math.round((target.y ?? 0) * 0.75);
            cloudWords.value.push({
              ...target,
              highlighted: false,
              vanished: false,
              entering: true,
              startX,
              startY,
            });
          },
          incomingStart + index * stepDelay,
        );
        activeTimers.push(t);
      });

      // Phase 4: When everything has moved and settled, remove highlight color
      const finishTime = incomingStart + incomingWords.length * stepDelay + 500;
      const tFinish = window.setTimeout(() => {
        for (const word of cloudWords.value) {
          word.highlighted = false;
          word.entering = false;
        }
      }, finishTime);
      activeTimers.push(tFinish);
      return;
    }

    cloudWords.value = targetWords;
  },
  { immediate: true },
);

function getTooltip(item: LayoutWord): string {
  return `${item.label} (${item.value}x — click to view sentences)`;
}
</script>

<template>
  <div ref="containerRef" class="wordcloud-wrapper" style="width: 100%; height: 100%">
    <svg :width="w" :height="h" class="wordcloud-svg" aria-label="Word cloud visualization">
      <g :transform="`translate(${w / 2}, ${h / 2})`">
        <g v-for="(item, i) in cloudWords" :key="item.text">
          <title>{{ getTooltip(item) }}</title>
          <text
            :fill="
              selectedWord === item.text
                ? '#d97706'
                : item.highlighted
                  ? '#059669'
                  : item.value === words[0]?.value
                    ? '#132e54'
                    : colors[(i + colors.length - 1) % colors.length]
            "
            text-anchor="middle"
            :font-size="item.size"
            :font-weight="item.weight"
            :style="{
              transform: `translate(${item.x ?? 0}px, ${item.y ?? 0}px) rotate(${item.rotate ?? 0}deg) ${item.vanished ? 'scale(0.2)' : 'scale(1)'}`,
              fontSize: `${item.size}px`,
              cursor: item.vanished ? 'default' : 'pointer',
              userSelect: 'none',
              opacity: item.vanished
                ? 0
                : selectedWord !== null && selectedWord !== item.text
                  ? 0.3
                  : 1,
              fontFamily: 'Arial, sans-serif',
              '--target-x': `${item.x ?? 0}px`,
              '--target-y': `${item.y ?? 0}px`,
              '--start-x': `${item.startX ?? (item.x ?? 0) * 0.75}px`,
              '--start-y': `${item.startY ?? (item.y ?? 0) * 0.75}px`,
              '--target-rotate': `${item.rotate ?? 0}deg`,
            }"
            :class="[
              'cloud-word',
              selectedWord === item.text ? 'cloud-word-selected' : '',
              item.highlighted ? 'cloud-word-highlighted' : '',
              item.entering ? 'cloud-word-entering' : '',
              item.vanished ? 'cloud-word-vanish' : '',
            ]"
            @click="!item.vanished && emit('wordClick', item.text ?? '')"
            @contextmenu.prevent="
              !item.vanished && emit('wordContextmenu', { word: item.text ?? '', event: $event })
            "
          >
            {{ item.label }}
          </text>
        </g>
      </g>
    </svg>
  </div>
</template>
