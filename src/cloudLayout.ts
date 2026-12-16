import type { WordData } from "./types";

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// A free gap can first open only at the top or bottom of a placed word.
// Scan those rows, merging occupied spans from left to right.
function nearestGap(
  boxes: Box[],
  width: number,
  height: number,
  aspect: number,
  rectangular: boolean,
  random: () => number,
) {
  // Stagger the spine so short words can nest beside the leading terms.
  const anchor = boxes.length ? (random() - 0.5) * 160 * aspect : 0;
  let best = Infinity;
  let x = 0;
  let y = 0;
  function scan(top: number) {
    const bottom = top + height;
    const dy = Math.max(bottom, -top);
    if (dy * dy >= best) return;
    let left = -Infinity;
    function consider(right: number) {
      if (right - left < width) return;
      const start = Math.max(left, Math.min(anchor - width / 2, right - width));
      const dx = Math.max(start + width, -start) / aspect;
      const radius = rectangular ? Math.max(dx, dy) ** 2 : dx * dx + dy * dy;
      const score = radius * (1 + random() * 0.06);
      if (score < best) {
        best = score;
        x = start;
        y = top;
      }
    }
    for (const box of boxes) {
      if (box.bottom <= top || box.top >= bottom) continue;
      consider(box.left);
      left = Math.max(left, box.right);
    }
    consider(Infinity);
  }
  scan(-height / 2);
  for (const box of boxes) {
    scan(box.top - height);
    scan(box.bottom);
  }
  return { left: x, top: y, right: x + width, bottom: y + height };
}

export function layoutCloud(
  words: WordData[],
  width: number,
  height: number,
  rectangular: boolean,
  rotate: boolean,
  seed: number,
  ctx: CanvasRenderingContext2D,
) {
  if (!words.length || !width || !height) return [];
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const peak = words[0]!.value;
  ctx.textAlign = "center";
  const boxes: Box[] = [];
  const placed = words.map((word, i) => {
    const frequency = peak === 1 ? 1 : (word.value - 1) / (peak - 1);
    const size = 16 + 84 * frequency ** 0.85;
    const weight = size >= 30 ? 700 : 400;
    const label = word.text.replace(/-/g, " ");
    ctx.font = `${weight} ${size}px Arial, sans-serif`;
    const metrics = ctx.measureText(label);
    const {
      actualBoundingBoxLeft: l,
      actualBoundingBoxRight: r,
      actualBoundingBoxAscent: a,
      actualBoundingBoxDescent: d,
    } = metrics;
    const vertical = rotate && i > 1 && random() < 0.25;
    const gap = Math.ceil(size * 0.1) + 6;
    const w = Math.ceil(l + r) + gap + 4;
    const h = Math.ceil(a + d) + gap;
    const box = nearestGap(
      boxes,
      vertical ? h : w,
      vertical ? w : h,
      width / height,
      rectangular,
      random,
    );
    const index = boxes.findIndex((other) => other.left > box.left);
    boxes.splice(index < 0 ? boxes.length : index, 0, box);
    // SVG positions text by its baseline, not the center of its ink.
    return {
      ...word,
      label,
      weight,
      size,
      rotate: vertical ? -90 : 0,
      x: (box.left + box.right + (vertical ? a - d : l - r)) / 2,
      y: (box.top + box.bottom + (vertical ? r - l : a - d)) / 2,
    };
  });
  const left = boxes[0]!.left;
  const right = Math.max(...boxes.map((b) => b.right));
  const top = Math.min(...boxes.map((b) => b.top));
  const bottom = Math.max(...boxes.map((b) => b.bottom));
  const scale = Math.min(
    (width * 0.94) / (right - left),
    (height * 0.91) / (bottom - top),
    (height * 0.45) / placed[0]!.size,
  );
  for (const word of placed) {
    word.x = (word.x - (left + right) / 2) * scale;
    word.y = (word.y - (top + bottom) / 2) * scale;
    word.size *= scale;
  }
  return placed;
}
