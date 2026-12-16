<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from "vue";
import {
  AlertCircle,
  BarChart3,
  Bike,
  Building2,
  Check,
  ChevronDown,
  Cloud,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderOpen,
  Info,
  Loader2,
  Pencil,
  Plus,
  Share2,
  Shuffle,
  X,
} from "lucide-vue-next";
import {
  SAMPLE_DOC_ID,
  SAMPLE_DOC_TITLE,
  SAMPLE_DOC_ATTRIBUTION,
  SAMPLE_DOC_DATE,
  saveRecentDocument,
  getRecentDocumentById,
  getActiveDocumentId,
  setActiveDocumentId,
  getIgnoredWordsForDoc,
  saveIgnoredWordsForDoc,
} from "./storage";
import {
  buildTermRegex,
  decodeGoogleDocShareCode,
  extractAttributionFromUrl,
  extractDateFromUrl,
  extractFlipAxisFromUrl,
  extractFrequencyFromUrl,
  extractPluralsFromUrl,
  extractPreferPhrasesFromUrl,
  extractTitleFromUrl,
  extractViewFromUrl,
  extractIgnoredFromUrl,
  fetchAndParseGoogleDoc,
  parsePastedText,
  getInitialEditValuesFromUrl,
  getShareableAppUrl,
  linkifyAttribution,
  shouldReshuffleOnKeyDown,
} from "./sections";
import {
  applyPreferPhrases,
  getPluralLabelMap,
  mergePluralFrequencies,
  filterIgnoredWords,
  isWordIgnored,
} from "./stopwords";
import type { ParsedDocumentData, WordData, VizMode } from "./types";
import HomeView from "./components/HomeView.vue";
import LoadRecentView from "./components/LoadRecentView.vue";
import CreateCloudView from "./components/CreateCloudView.vue";
import WordCloud from "./components/WordCloud.vue";
import SentenceDrawer from "./components/SentenceDrawer.vue";
import AboutModal from "./components/AboutModal.vue";
import WordBarChart from "./components/WordBarChart.vue";
import WordContextMenu from "./components/WordContextMenu.vue";
import IgnoredWordsView from "./components/IgnoredWordsView.vue";

declare const __DOCUMENT_DATA__: ParsedDocumentData | undefined;

const initialDocData: ParsedDocumentData | null =
  typeof __DOCUMENT_DATA__ !== "undefined" && __DOCUMENT_DATA__?.all ? __DOCUMENT_DATA__ : null;

const sharedDocIdFromUrl =
  typeof window !== "undefined" ? decodeGoogleDocShareCode(window.location.href) : null;
const hasSharedDocInUrl = Boolean(sharedDocIdFromUrl);
const sharedTitleFromUrl =
  typeof window !== "undefined" ? extractTitleFromUrl(window.location.href) : null;
const sharedAttributionFromUrl =
  typeof window !== "undefined" ? extractAttributionFromUrl(window.location.href) : null;
const sharedDateFromUrl =
  typeof window !== "undefined" ? extractDateFromUrl(window.location.href) : null;

const currentPage = ref<"home" | "view" | "edit" | "create" | "load">(
  hasSharedDocInUrl ? "view" : "home",
);

const docData = ref<ParsedDocumentData | null>(null);
const actionGoogleDocId = computed(() => docData.value?.sourceGoogleDocId ?? sharedDocIdFromUrl);
const sampleData = ref<ParsedDocumentData | null>(initialDocData);
const selectedSection = ref<string>("all");
const selectedWord = ref<string | null>(null);
const rectangular = ref(false);
const withRotation = ref<boolean>(false);
const mergePlurals = ref<boolean>(
  typeof window !== "undefined" ? (extractPluralsFromUrl(window.location.href) ?? false) : false,
);
const preferPhrases = ref<boolean>(
  typeof window !== "undefined"
    ? (extractPreferPhrasesFromUrl(window.location.href) ?? false)
    : false,
);
const flipBarAxis = ref<boolean>(
  typeof window !== "undefined" ? (extractFlipAxisFromUrl(window.location.href) ?? false) : false,
);
const barShowFrequency = ref<boolean>(
  typeof window !== "undefined" ? (extractFrequencyFromUrl(window.location.href) ?? false) : false,
);
const vizMode = ref<VizMode>(
  typeof window !== "undefined" ? (extractViewFromUrl(window.location.href) ?? "cloud") : "cloud",
);
const cloudMaxWords = ref<number>(40);
const barMaxWords = ref<number>(10);
const preferredCloudMaxWords = ref(cloudMaxWords.value);
const preferredBarMaxWords = ref<number>(10);

const maxWords = computed<number>({
  get: () => (vizMode.value === "bar" ? barMaxWords.value : cloudMaxWords.value),
  set: (val: number) => {
    if (vizMode.value === "bar") {
      barMaxWords.value = val;
      preferredBarMaxWords.value = val;
    } else {
      cloudMaxWords.value = val;
      preferredCloudMaxWords.value = val;
    }
  },
});

function setVizMode(mode: VizMode) {
  vizMode.value = mode;
}

const totalDocWords = computed<number>(() => {
  if (!docData.value) return 0;
  return mergedAllWords.value.length;
});

const docMaxWords = computed<number>(() => {
  if (totalDocWords.value <= 0) return 100;
  return Math.min(100, totalDocWords.value);
});

const hasDocLimit = computed<boolean>(() => {
  return totalDocWords.value > 0 && totalDocWords.value < 100;
});

const markerPercent = computed<number>(() => {
  if (!hasDocLimit.value) return 100;
  return Math.max(0, Math.min(100, ((docMaxWords.value - 1) / 99) * 100));
});

const barTotalWords = computed<number>(() => {
  if (activeStats.value.totalWords > 0) return activeStats.value.totalWords;
  if (activeStats.value.cleanedWords > 0) return activeStats.value.cleanedWords;
  return activeWords.value.reduce((acc, w) => acc + w.value, 0);
});
const sliderTrackStyle = computed(() => {
  const currentPct = Math.max(0, Math.min(100, ((maxWords.value - 1) / 99) * 100));
  const limitPct = markerPercent.value;

  if (hasDocLimit.value) {
    return {
      background: `linear-gradient(to right,
        var(--accent-color) 0%,
        var(--accent-color) ${currentPct}%,
        #cbd5e1 ${currentPct}%,
        #cbd5e1 ${limitPct}%,
        #e2e8f0 ${limitPct}%,
        #e2e8f0 100%)`,
    };
  }

  return {
    background: `linear-gradient(to right,
      var(--accent-color) 0%,
      var(--accent-color) ${currentPct}%,
      #cbd5e1 ${currentPct}%,
      #cbd5e1 100%)`,
  };
});

watch(
  docMaxWords,
  (limit) => {
    if (limit <= 0) return;
    if (cloudMaxWords.value > limit) {
      cloudMaxWords.value = limit;
    } else if (cloudMaxWords.value < preferredCloudMaxWords.value) {
      cloudMaxWords.value = Math.min(preferredCloudMaxWords.value, limit);
    }
    if (barMaxWords.value > limit) {
      barMaxWords.value = limit;
    } else if (barMaxWords.value < preferredBarMaxWords.value) {
      barMaxWords.value = Math.min(preferredBarMaxWords.value, limit);
    }
  },
  { immediate: true },
);

function handleSliderInput(e: Event) {
  const target = e.target as HTMLInputElement;
  const val = Number(target.value);
  if (Number.isNaN(val)) return;

  const clamped = Math.max(1, Math.min(docMaxWords.value, val));
  target.value = String(clamped);
  maxWords.value = clamped;
}

function handleSliderKeydown(e: KeyboardEvent) {
  if (e.key === "End") {
    e.preventDefault();
    maxWords.value = docMaxWords.value;
  }
}
const controlsExpanded = ref<boolean>(true);

watch(selectedWord, (value) => {
  controlsExpanded.value = !value;
});
const loading = ref<boolean>(hasSharedDocInUrl);
const loadingMessage = ref<string>("Loading word cloud...");
const saving = ref<boolean>(false);
const isAboutOpen = ref<boolean>(false);
const copyStatus = ref<"idle" | "copied">("idle");
const toast = ref<{ message: string; type: "success" | "error" | "info" } | null>(null);
let toastTimeout: ReturnType<typeof setTimeout> | null = null;

function showToast(message: string, type: "success" | "error" | "info" = "success") {
  if (toastTimeout) clearTimeout(toastTimeout);
  toast.value = { message, type };
  toastTimeout = setTimeout(() => {
    toast.value = null;
  }, 2500);
}
const sharedDocError = ref<string | null>(null);
const stageRef = ref<HTMLDivElement | null>(null);
const layoutSeed = ref<number>(0);

const displayedAttribution = computed(
  () => docData.value?.attribution ?? sharedAttributionFromUrl ?? "",
);
const displayedDate = computed(() => docData.value?.date ?? sharedDateFromUrl ?? "");
const attributionParts = computed(() => linkifyAttribution(displayedAttribution.value));

const isBrandJiggling = ref<boolean>(false);
const brandJiggleKey = ref<number>(0);
const isPointerPressedRef = ref<boolean>(false);

function triggerBrandJiggle() {
  isBrandJiggling.value = true;
  brandJiggleKey.value++;
}

function onPointerDown() {
  isPointerPressedRef.value = true;
  triggerBrandJiggle();
}

function handleGoHome() {
  if (typeof window !== "undefined") {
    window.history.pushState({}, "", window.location.pathname);
  }
  selectedWord.value = null;
  sharedDocError.value = null;
  setActiveDocumentId(null);
  currentPage.value = "home";
}

function handleClickBrand() {
  if (!isPointerPressedRef.value) {
    triggerBrandJiggle();
  }
  isPointerPressedRef.value = false;
  handleGoHome();
}

const editInitialValues = computed(() => {
  if (typeof window === "undefined") {
    return {
      sourceMode: "gdoc" as const,
      gdocUrl: "",
      pastedText: "",
      customTitle: "",
      attribution: "",
      date: "",
    };
  }
  return getInitialEditValuesFromUrl(window.location.href, docData.value);
});

function formatPercent(value: number): string {
  if (value <= 0) return "0%";
  if (value < 0.1) return `${value.toFixed(2)}%`;
  if (value < 10) return `${value.toFixed(1)}%`;
  return `${Math.round(value)}%`;
}

const docPluralLabelMap = computed(() => {
  if (!docData.value || !mergePlurals.value) return null;
  const baseWords = preferPhrases.value ? applyPreferPhrases(docData.value.all) : docData.value.all;
  return getPluralLabelMap(baseWords);
});

function getProcessedWords(rawWords: WordData[]): WordData[] {
  let words = rawWords;
  if (preferPhrases.value) {
    words = applyPreferPhrases(words);
  }
  if (mergePlurals.value) {
    words = mergePluralFrequencies(words, docPluralLabelMap.value ?? undefined);
  }
  return words;
}
const ignoredWords = ref<string[]>([]);

function getCurrentDocKey(): string {
  if (actionGoogleDocId.value) return actionGoogleDocId.value;
  if (docData.value?.sourceGoogleDocId) return docData.value.sourceGoogleDocId;
  if (docData.value?.title) {
    return `doc_${docData.value.title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")}`;
  }
  return "default";
}

function loadIgnoredWordsForCurrentDoc() {
  const urlIgnored =
    typeof window !== "undefined" ? extractIgnoredFromUrl(window.location.href) : null;
  const key = getCurrentDocKey();
  const saved = getIgnoredWordsForDoc(key);
  if (urlIgnored && urlIgnored.length > 0) {
    const combined = Array.from(new Set([...urlIgnored, ...saved]));
    ignoredWords.value = combined;
  } else {
    ignoredWords.value = saved;
  }
}

function saveCurrentDocIgnoredWords() {
  const key = getCurrentDocKey();
  saveIgnoredWordsForDoc(key, ignoredWords.value);
}

watch(
  () => [docData.value?.sourceGoogleDocId, docData.value?.title],
  () => {
    loadIgnoredWordsForCurrentDoc();
  },
  { immediate: true },
);

const allProcessedDocWords = computed<WordData[]>(() => {
  if (!docData.value) return [];
  return getProcessedWords(docData.value.all);
});

const mergedAllWords = computed<WordData[]>(() => {
  return filterIgnoredWords(allProcessedDocWords.value, ignoredWords.value);
});

const activeWordFrequencies = computed<WordData[]>(() => {
  if (!docData.value) return [];
  if (selectedSection.value === "all") {
    return mergedAllWords.value;
  }
  const section = docData.value.sections.find((s) => s.id === selectedSection.value);
  if (!section) return [];
  const processed = getProcessedWords(section.words);
  return filterIgnoredWords(processed, ignoredWords.value);
});

const contextMenuState = ref<{
  isOpen: boolean;
  x: number;
  y: number;
  word: string | null;
}>({
  isOpen: false,
  x: 0,
  y: 0,
  word: null,
});

const isContextMenuWordIgnored = computed(() => {
  if (!contextMenuState.value.word) return false;
  return isWordIgnored(contextMenuState.value.word, ignoredWords.value);
});

const contextMenuOccurrenceCount = computed(() => {
  if (!contextMenuState.value.word || !docData.value) return null;
  const wLower = contextMenuState.value.word.toLowerCase().trim();
  const match = allProcessedDocWords.value.find((w) => {
    const l = w.text.toLowerCase().trim();
    return l === wLower || l.replace(/-/g, " ") === wLower.replace(/-/g, " ");
  });
  return match ? match.value : null;
});

function handleWordContextMenu(payload: { word: string; event: MouseEvent }) {
  payload.event.preventDefault();
  payload.event.stopPropagation();
  contextMenuState.value = {
    isOpen: true,
    x: payload.event.clientX,
    y: payload.event.clientY,
    word: payload.word,
  };
}

function handleIgnoreWord(word: string) {
  const trimmed = word.trim();
  if (!trimmed) return;
  if (!isWordIgnored(trimmed, ignoredWords.value)) {
    ignoredWords.value = [...ignoredWords.value, trimmed];
    saveCurrentDocIgnoredWords();
    if (selectedWord.value && isWordIgnored(selectedWord.value, [trimmed])) {
      selectedWord.value = null;
    }
    showToast(`“${trimmed.replace(/-/g, " ")}” added to ignored words.`, "info");
  }
  contextMenuState.value.isOpen = false;
}

function handleUnignoreWord(word: string) {
  const trimmed = word.trim();
  if (!trimmed) return;
  const lower = trimmed.toLowerCase();
  ignoredWords.value = ignoredWords.value.filter(
    (w) =>
      w.toLowerCase() !== lower && !isWordIgnored(w, [trimmed]) && !isWordIgnored(trimmed, [w]),
  );
  saveCurrentDocIgnoredWords();
  showToast(`“${trimmed.replace(/-/g, " ")}” restored.`, "info");
  contextMenuState.value.isOpen = false;
}

function handleClearAllIgnored() {
  ignoredWords.value = [];
  saveCurrentDocIgnoredWords();
  showToast("All ignored words restored.", "info");
}

function handleViewSentencesFromMenu(word: string) {
  handleWordClick(word);
  contextMenuState.value.isOpen = false;
}
const activeWords = computed<WordData[]>(() => {
  const limit = maxWords.value;
  return activeWordFrequencies.value.slice(0, limit);
});

watch(activeWords, (newActiveWords) => {
  if (selectedWord.value) {
    const wordLower = selectedWord.value.toLowerCase();
    const wordNorm = wordLower.replace(/-/g, " ");
    const exists = newActiveWords.some((w) => {
      const wl = w.text.toLowerCase();
      return wl === wordLower || wl.replace(/-/g, " ") === wordNorm;
    });
    if (!exists) {
      selectedWord.value = null;
    }
  }
});

const activeStats = computed(() => {
  if (!docData.value) return { totalWords: 0, cleanedWords: 0 };
  if (selectedSection.value === "all") {
    if (docData.value.stats) return docData.value.stats;
    const cleaned = docData.value.all.reduce((acc, w) => acc + w.value, 0);
    return { totalWords: cleaned, cleanedWords: cleaned };
  }
  const sec = docData.value.sections.find((s) => s.id === selectedSection.value);
  if (sec?.stats) return sec.stats;
  if (sec?.words) {
    const cleaned = sec.words.reduce((acc, w) => acc + w.value, 0);
    return { totalWords: cleaned, cleanedWords: cleaned };
  }
  return { totalWords: 0, cleanedWords: 0 };
});

const selectedWordStats = computed(() => {
  if (!selectedWord.value || !docData.value) return null;
  const wordLower = selectedWord.value.toLowerCase();
  const wordNormalized = wordLower.replace(/-/g, " ");

  const match = activeWords.value.find((w) => {
    const wLower = w.text.toLowerCase();
    return wLower === wordLower || wLower.replace(/-/g, " ") === wordNormalized;
  });

  let count = match?.value;
  if (count === undefined) {
    const fallbackMatch = activeWordFrequencies.value.find((w) => {
      const wLower = w.text.toLowerCase();
      return wLower === wordLower || wLower.replace(/-/g, " ") === wordNormalized;
    });
    count = fallbackMatch?.value ?? 0;
  }

  const total = activeStats.value.totalWords;
  const cleaned = activeStats.value.cleanedWords;

  const docPercent = total > 0 ? (count / total) * 100 : 0;
  const cleanedPercent = cleaned > 0 ? (count / cleaned) * 100 : 0;

  return {
    count,
    docPercent: formatPercent(docPercent),
    cleanedPercent: formatPercent(cleanedPercent),
  };
});

const matchingSentences = computed(() => {
  if (!docData.value || !selectedWord.value) return [];

  const rx = buildTermRegex(selectedWord.value);
  const results: { sectionTitle: string; text: string }[] = [];

  const targetSections =
    selectedSection.value === "all"
      ? docData.value.sections
      : docData.value.sections.filter((s) => s.id === selectedSection.value);

  for (const section of targetSections) {
    if (!section.sentences) continue;
    for (const sentence of section.sentences) {
      if (rx.test(sentence)) {
        results.push({
          sectionTitle: section.title,
          text: sentence,
        });
      }
    }
  }

  return results;
});

function handleWordClick(word: string) {
  selectedWord.value = selectedWord.value === word ? null : word;
}

function handleReshuffle() {
  layoutSeed.value++;
}

function handleSectionChange(newSection: string) {
  selectedSection.value = newSection;
  if (selectedWord.value && docData.value) {
    const rawWords =
      newSection === "all"
        ? docData.value.all
        : (docData.value.sections.find((s) => s.id === newSection)?.words ?? []);
    const wordsInNewSection = getProcessedWords(rawWords);
    const exists = wordsInNewSection.some((w) => w.text === selectedWord.value);
    if (!exists) {
      selectedWord.value = null;
    }
  }
}

function handleCreateDoc(newData: ParsedDocumentData) {
  docData.value = newData;
  selectedSection.value = "all";
  selectedWord.value = null;
  currentPage.value = "view";
  sharedDocError.value = null;
  if (newData.sourceGoogleDocId && typeof window !== "undefined") {
    setActiveDocumentId(newData.sourceGoogleDocId);
    const shareUrl = getShareableAppUrl(
      newData.sourceGoogleDocId,
      undefined,
      newData.attribution,
      newData.date,
      newData.customTitle || newData.title,
    );
    window.history.pushState(
      {
        doc: newData.sourceGoogleDocId,
        attribution: newData.attribution,
        date: newData.date,
        title: newData.customTitle || newData.title,
      },
      "",
      shareUrl,
    );
  } else if (newData.localDocId) {
    setActiveDocumentId(newData.localDocId);
    if (typeof window !== "undefined" && window.location.search) {
      window.history.pushState({}, "", window.location.pathname);
    }
  }
}

function handleEditDoc(data: ParsedDocumentData) {
  docData.value = data;
  selectedSection.value = "all";
  selectedWord.value = null;
  currentPage.value = "edit";
  sharedDocError.value = null;
  if (data.sourceGoogleDocId) {
    setActiveDocumentId(data.sourceGoogleDocId);
    if (typeof window !== "undefined") {
      const shareUrl = getShareableAppUrl(
        data.sourceGoogleDocId,
        undefined,
        data.attribution,
        data.date,
        data.customTitle || data.title,
      );
      window.history.pushState(
        {
          doc: data.sourceGoogleDocId,
          attribution: data.attribution,
          date: data.date,
          title: data.customTitle || data.title,
        },
        "",
        shareUrl,
      );
    }
  } else if (data.localDocId) {
    setActiveDocumentId(data.localDocId);
    if (typeof window !== "undefined" && window.location.search) {
      window.history.pushState({}, "", window.location.pathname);
    }
  }
}

async function handleLoadSample() {
  const applySample = (sample: ParsedDocumentData) => {
    const sampleWithMeta: ParsedDocumentData = {
      ...sample,
      sourceGoogleDocId: SAMPLE_DOC_ID,
      title: sample.title || SAMPLE_DOC_TITLE,
      customTitle: SAMPLE_DOC_TITLE,
      attribution: SAMPLE_DOC_ATTRIBUTION,
      date: SAMPLE_DOC_DATE,
    };
    docData.value = sampleWithMeta;
    selectedSection.value = "all";
    selectedWord.value = null;
    currentPage.value = "view";
    sharedDocError.value = null;
    if (typeof window !== "undefined") {
      const shareUrl = getShareableAppUrl(
        sampleWithMeta.sourceGoogleDocId,
        undefined,
        sampleWithMeta.attribution,
        sampleWithMeta.date,
        sampleWithMeta.customTitle || sampleWithMeta.title,
      );
      window.history.pushState(
        {
          docId: sampleWithMeta.sourceGoogleDocId,
          attribution: sampleWithMeta.attribution,
          date: sampleWithMeta.date,
          title: sampleWithMeta.customTitle || sampleWithMeta.title,
        },
        "",
        shareUrl,
      );
    }
  };

  if (sampleData.value) {
    applySample(sampleData.value);
    return;
  }
  loading.value = true;
  loadingMessage.value = "Loading sample document...";
  try {
    const res = await fetch("/api/sections");
    if (res.ok) {
      const data = await res.json();
      sampleData.value = data;
      applySample(data);
      return;
    }
    const data = await fetchAndParseGoogleDoc(
      SAMPLE_DOC_ID,
      SAMPLE_DOC_TITLE,
      SAMPLE_DOC_ATTRIBUTION,
      SAMPLE_DOC_DATE,
    );
    sampleData.value = data;
    applySample(data);
  } catch (err) {
    console.error("Failed to load sample:", err);
    sharedDocError.value = err instanceof Error ? err.message : "Failed to load sample document";
  } finally {
    loading.value = false;
  }
}

async function handleShare() {
  if (!actionGoogleDocId.value) return;

  const url = docData.value?.sourceGoogleDocId
    ? getShareableAppUrl(
        docData.value.sourceGoogleDocId,
        undefined,
        docData.value.attribution,
        docData.value.date,
        docData.value.customTitle || docData.value.title,
      )
    : typeof window !== "undefined"
      ? window.location.href
      : "";

  if (!url) return;

  let success = false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      success = true;
    }
  } catch {
    // Fallback below
  }

  if (!success && typeof document !== "undefined") {
    try {
      const textArea = document.createElement("textarea");
      textArea.value = url;
      textArea.style.position = "fixed";
      textArea.style.top = "0";
      textArea.style.left = "0";
      textArea.style.opacity = "0";
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      success = document.execCommand("copy");
      document.body.removeChild(textArea);
    } catch {
      success = false;
    }
  }

  if (success) {
    copyStatus.value = "copied";
    showToast("Link copied to clipboard!", "success");
    setTimeout(() => {
      copyStatus.value = "idle";
    }, 2500);
  } else {
    copyStatus.value = "idle";
    showToast("Failed to copy link", "error");
  }
}

function handleViewDocument() {
  if (!actionGoogleDocId.value || typeof window === "undefined") return;
  window.open(
    `https://docs.google.com/document/d/${actionGoogleDocId.value}/preview`,
    "_blank",
    "noopener,noreferrer",
  );
}

function handleSavePng() {
  const stage = stageRef.value;
  if (!stage) return;
  const svgElement = stage.querySelector("svg");
  if (!svgElement) return;

  saving.value = true;

  try {
    // Determine base coordinate dimensions from viewBox or bounding rect
    let baseWidth = 800;
    let baseHeight = 520;

    const viewBoxAttr = svgElement.getAttribute("viewBox");
    if (viewBoxAttr) {
      const parts = viewBoxAttr.trim().split(/\s+/).map(Number);
      if (
        parts.length === 4 &&
        Number.isFinite(parts[2]) &&
        Number.isFinite(parts[3]) &&
        parts[2] > 0 &&
        parts[3] > 0
      ) {
        baseWidth = parts[2];
        baseHeight = parts[3];
      }
    } else {
      const rect = svgElement.getBoundingClientRect();
      baseWidth = Math.round(rect.width) || 800;
      baseHeight = Math.round(rect.height) || 520;
    }

    // High-resolution scale: at least 2 for crisp vector rasterization regardless of screen DPI
    const exportScale = Math.max(2, Math.round(window.devicePixelRatio || 2));
    const exportWidth = Math.round(baseWidth * exportScale);
    const exportHeight = Math.round(baseHeight * exportScale);

    const clone = svgElement.cloneNode(true) as SVGSVGElement;
    clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    clone.setAttribute("viewBox", viewBoxAttr || `0 0 ${baseWidth} ${baseHeight}`);
    // Set width & height on SVG to scaled raster dimensions so the browser's
    // SVG rasterizer renders at full high-resolution vector sharpness
    clone.setAttribute("width", String(exportWidth));
    clone.setAttribute("height", String(exportHeight));

    // Embed default font-family styling into cloned SVG for sandboxed SVG image rendering
    const styleEl = document.createElement("style");
    styleEl.textContent = `
      text {
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
        -webkit-font-smoothing: antialiased;
      }
    `;
    clone.insertBefore(styleEl, clone.firstChild);

    // Inline computed presentation styles from visible elements into clone to preserve styling
    const origElements = svgElement.querySelectorAll("*");
    const cloneElements = clone.querySelectorAll("*");
    origElements.forEach((origEl, idx) => {
      const cloneEl = cloneElements[idx];
      if (!cloneEl || !(cloneEl instanceof SVGElement)) return;
      const computed = window.getComputedStyle(origEl);
      const tag = origEl.tagName.toLowerCase();

      if (tag === "text") {
        if (!cloneEl.getAttribute("font-family")) {
          cloneEl.setAttribute("font-family", computed.fontFamily);
        }
        if (!cloneEl.getAttribute("font-size")) {
          cloneEl.setAttribute("font-size", computed.fontSize);
        }
        if (!cloneEl.getAttribute("font-weight")) {
          cloneEl.setAttribute("font-weight", computed.fontWeight);
        }
        const fill = cloneEl.getAttribute("fill");
        if (!fill || fill === "currentColor") {
          cloneEl.setAttribute("fill", computed.fill || computed.color || "#334155");
        }
      } else if (tag === "rect" || tag === "line" || tag === "path") {
        const fill = cloneEl.getAttribute("fill");
        if (fill === "currentColor") {
          cloneEl.setAttribute("fill", computed.fill || computed.color || "#2F6B9A");
        }
        const stroke = cloneEl.getAttribute("stroke");
        if (stroke === "currentColor") {
          cloneEl.setAttribute("stroke", computed.stroke || computed.color || "#cbd5e1");
        }
      }
    });

    const svgData = new XMLSerializer().serializeToString(clone);
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgData);

    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = exportWidth;
        canvas.height = exportHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          saving.value = false;
          return;
        }

        ctx.fillStyle = vizMode.value === "bar" ? "#ffffff" : "#f8fafc";
        ctx.fillRect(0, 0, exportWidth, exportHeight);

        // Draw 1:1 since the image was rasterized at exportWidth x exportHeight
        ctx.drawImage(img, 0, 0, exportWidth, exportHeight);

        const pngUrl = canvas.toDataURL("image/png");
        const downloadLink = document.createElement("a");
        downloadLink.href = pngUrl;
        const slug = docData.value?.title
          ?.toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/(^-|-$)/g, "");
        const baseName = vizMode.value === "bar" ? "barchart" : "wordcloud";
        const filename = slug ? `${slug}-${baseName}.png` : `${baseName}.png`;
        downloadLink.download = filename;
        document.body.appendChild(downloadLink);
        downloadLink.click();
        document.body.removeChild(downloadLink);
        saving.value = false;
      } catch (err) {
        console.error("Failed to render canvas to PNG:", err);
        saving.value = false;
      }
    };

    img.onerror = (err) => {
      console.error("Failed to load SVG into image:", err);
      saving.value = false;
    };

    img.src = url;
  } catch (e) {
    console.error("Failed to export PNG:", e);
    saving.value = false;
  }
}

function handleKeyDown(event: KeyboardEvent) {
  if (event.key === "Escape" || event.key === "Esc") {
    if (isAboutOpen.value) {
      isAboutOpen.value = false;
    } else {
      selectedWord.value = null;
    }
    return;
  }

  const context = {
    currentPage: currentPage.value,
    loading: loading.value,
    activeWordsCount: activeWords.value.length,
    isModalOpen: isAboutOpen.value,
  };

  if (vizMode.value === "cloud" && shouldReshuffleOnKeyDown(event, context)) {
    event.preventDefault();
    handleReshuffle();
  } else if (
    vizMode.value === "cloud" &&
    (event.key === " " || event.key === "Spacebar" || event.code === "Space") &&
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    !event.shiftKey &&
    event.repeat &&
    shouldReshuffleOnKeyDown({ ...event, repeat: false }, context)
  ) {
    event.preventDefault();
  }
}

onMounted(() => {
  window.addEventListener("keydown", handleKeyDown);

  if (typeof window !== "undefined") {
    const sharedDocId = sharedDocIdFromUrl;
    const sharedAttribution = extractAttributionFromUrl(window.location.href);
    const sharedDate = extractDateFromUrl(window.location.href);
    const sharedTitle = extractTitleFromUrl(window.location.href);

    if (sharedDocId) {
      if (sharedDocId === SAMPLE_DOC_ID) {
        if (initialDocData) {
          docData.value = {
            ...initialDocData,
            customTitle: sharedTitle || initialDocData.customTitle || SAMPLE_DOC_TITLE,
            title: sharedTitle || initialDocData.title || SAMPLE_DOC_TITLE,
            attribution: sharedAttribution ?? initialDocData.attribution ?? SAMPLE_DOC_ATTRIBUTION,
            date: sharedDate ?? initialDocData.date ?? SAMPLE_DOC_DATE,
          };
          currentPage.value = "view";
          selectedSection.value = "all";
          selectedWord.value = null;
          loading.value = false;
          return;
        }

        fetch("/api/sections")
          .then((res) => (res.ok ? res.json() : null))
          .then((apiData: ParsedDocumentData | null) => {
            if (apiData) {
              docData.value = {
                ...apiData,
                customTitle: sharedTitle || apiData.customTitle || SAMPLE_DOC_TITLE,
                title: sharedTitle || apiData.title || SAMPLE_DOC_TITLE,
                attribution: sharedAttribution ?? apiData.attribution ?? SAMPLE_DOC_ATTRIBUTION,
                date: sharedDate ?? apiData.date ?? SAMPLE_DOC_DATE,
              };
              currentPage.value = "view";
              selectedSection.value = "all";
              selectedWord.value = null;
              return;
            }
            throw new Error("No /api/sections data");
          })
          .catch(() => {
            fetchAndParseGoogleDoc(
              sharedDocId,
              sharedTitle || SAMPLE_DOC_TITLE,
              sharedAttribution || SAMPLE_DOC_ATTRIBUTION,
              sharedDate || SAMPLE_DOC_DATE,
            )
              .then((data) => {
                docData.value = data;
                currentPage.value = "view";
                selectedSection.value = "all";
                selectedWord.value = null;
              })
              .catch((err: unknown) => {
                sharedDocError.value =
                  err instanceof Error
                    ? err.message
                    : "Could not load shared Google Doc. Please verify the link and permissions.";
              });
          })
          .finally(() => {
            loading.value = false;
            loadingMessage.value = "Loading word cloud...";
          });
        return;
      }

      loading.value = true;
      loadingMessage.value = "Fetching shared Google Doc...";
      fetchAndParseGoogleDoc(
        sharedDocId,
        sharedTitle || undefined,
        sharedAttribution || undefined,
        sharedDate || undefined,
      )
        .then((data) => {
          if (data.sourceGoogleDocId && data.sourceGoogleDocId !== SAMPLE_DOC_ID) {
            saveRecentDocument({
              id: data.sourceGoogleDocId,
              url: `https://docs.google.com/document/d/${data.sourceGoogleDocId}/edit`,
              title: data.customTitle || data.title,
              attribution: data.attribution,
              date: data.date,
            });
          }
          docData.value = data;
          currentPage.value = "view";
          selectedSection.value = "all";
          selectedWord.value = null;
        })
        .catch((err: unknown) => {
          console.error("Failed to load shared Google Doc from URL:", err);
          const message =
            err instanceof Error
              ? err.message
              : "Could not load shared Google Doc. Please verify the link and permissions.";
          sharedDocError.value = message;
          if (initialDocData) {
            docData.value = {
              ...initialDocData,
              customTitle: sharedTitle || initialDocData.customTitle || SAMPLE_DOC_TITLE,
              title: sharedTitle || initialDocData.title || SAMPLE_DOC_TITLE,
              attribution:
                sharedAttribution ?? initialDocData.attribution ?? SAMPLE_DOC_ATTRIBUTION,
              date: sharedDate ?? initialDocData.date ?? SAMPLE_DOC_DATE,
            };
          }
        })
        .finally(() => {
          loading.value = false;
          loadingMessage.value = "Loading word cloud...";
        });
      return;
    }
  }
  const activeDocId = getActiveDocumentId();
  if (activeDocId) {
    const activeDoc = getRecentDocumentById(activeDocId);
    if (activeDoc) {
      if (activeDoc.sourceType === "text" || activeDoc.text) {
        const data = parsePastedText(
          activeDoc.text || "",
          activeDoc.title,
          activeDoc.attribution,
          activeDoc.date,
        );
        data.rawText = activeDoc.text || "";
        data.localDocId = activeDoc.id;
        data.sourceType = "text";
        docData.value = data;
        currentPage.value = "view";
        selectedSection.value = "all";
        selectedWord.value = null;
      } else {
        loading.value = true;
        loadingMessage.value = "Loading document...";
        fetchAndParseGoogleDoc(activeDoc.id, activeDoc.title, activeDoc.attribution, activeDoc.date)
          .then((data) => {
            docData.value = data;
            currentPage.value = "view";
            selectedSection.value = "all";
            selectedWord.value = null;
          })
          .catch(() => {
            currentPage.value = "home";
          })
          .finally(() => {
            loading.value = false;
          });
      }
    }
  }

  if (!initialDocData) {
    fetch("/api/sections")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: ParsedDocumentData | null) => {
        if (data) {
          sampleData.value = data;
        }
      })
      .catch(() => {});
  }
});

onUnmounted(() => {
  window.removeEventListener("keydown", handleKeyDown);
  if (toastTimeout) clearTimeout(toastTimeout);
});
</script>

<template>
  <div class="wordcloud-container">
    <!-- Top Application Navigation -->
    <header class="app-top-nav">
      <div class="header-clouds" aria-hidden="true"></div>
      <div class="top-nav-inner">
        <div
          class="top-nav-brand"
          role="button"
          tabindex="0"
          title="WordCloudy Home"
          @click="handleClickBrand"
          @pointerdown="onPointerDown"
          @keydown.enter.prevent="
            triggerBrandJiggle();
            handleGoHome();
          "
          @keydown.space.prevent="
            triggerBrandJiggle();
            handleGoHome();
          "
        >
          <span class="brand-logo" aria-hidden="true">
            <Cloud :size="20" color="var(--accent-color)" />
          </span>
          <span
            :key="brandJiggleKey"
            :class="['brand-name', isBrandJiggling ? 'jiggling' : '']"
            @animationend="isBrandJiggling = false"
          >
            WordCloudy
          </span>
        </div>
        <div class="top-nav-tabs">
          <button
            type="button"
            :class="['top-nav-tab', currentPage === 'view' ? 'active' : '']"
            :disabled="!docData"
            @click="
              if (docData) {
                currentPage = 'view';
              }
            "
          >
            <Eye :size="15" aria-hidden="true" />
            View
          </button>
          <button
            type="button"
            :class="['top-nav-tab', currentPage === 'edit' ? 'active' : '']"
            :disabled="!docData"
            @click="
              if (docData) {
                currentPage = 'edit';
              }
            "
          >
            <Pencil :size="15" aria-hidden="true" />
            Edit
          </button>
          <button
            type="button"
            :class="['top-nav-tab', currentPage === 'load' ? 'active' : '']"
            @click="currentPage = 'load'"
          >
            <FolderOpen :size="15" aria-hidden="true" />
            Load
          </button>
          <div class="top-nav-tab-divider" aria-hidden="true" />
          <button
            type="button"
            :class="['top-nav-tab', 'top-nav-tab-create', currentPage === 'create' ? 'active' : '']"
            @click="currentPage = 'create'"
          >
            <Plus :size="15" aria-hidden="true" />
            Create New
          </button>
        </div>
      </div>
    </header>

    <!-- Floating close button for edit / create / load view -->
    <button
      v-if="currentPage === 'edit' || currentPage === 'create' || currentPage === 'load'"
      type="button"
      class="page-close-btn"
      title="Close (return to view)"
      aria-label="Close"
      @click="docData ? (currentPage = 'view') : (currentPage = 'home')"
    >
      <X :size="18" aria-hidden="true" />
    </button>

    <!-- Views -->
    <main v-if="currentPage === 'home'" class="wordcloud-content">
      <HomeView
        :sample-loading="loading"
        @create="handleCreateDoc"
        @edit="handleEditDoc"
        @load-sample="handleLoadSample"
        @go-create="currentPage = 'create'"
      />
    </main>

    <main v-else-if="currentPage === 'load'" class="wordcloud-content">
      <LoadRecentView
        :sample-loading="loading"
        @create="handleCreateDoc"
        @edit="handleEditDoc"
        @load-sample="handleLoadSample"
        @go-create="currentPage = 'create'"
      />
    </main>

    <main v-else-if="currentPage === 'create'" class="wordcloud-content">
      <CreateCloudView
        key="create"
        :initial-loading="loading"
        :is-edit="false"
        @create="handleCreateDoc"
        @cancel="docData ? (currentPage = 'view') : (currentPage = 'home')"
      />
    </main>

    <main v-else-if="currentPage === 'edit'" class="wordcloud-content">
      <CreateCloudView
        key="edit"
        :initial-source-mode="editInitialValues.sourceMode"
        :initial-gdoc-url="editInitialValues.gdocUrl"
        :initial-pasted-text="editInitialValues.pastedText"
        :initial-custom-title="editInitialValues.customTitle"
        :initial-attribution="editInitialValues.attribution"
        :initial-date="editInitialValues.date"
        :initial-local-doc-id="editInitialValues.localDocId"
        :is-edit="true"
        @create="handleCreateDoc"
        @cancel="currentPage = 'view'"
      />
    </main>

    <main v-else class="wordcloud-content">
      <div v-if="sharedDocError" class="shared-doc-error-banner" role="alert">
        <div class="shared-doc-error-content">
          <AlertCircle :size="18" aria-hidden="true" style="flex-shrink: 0" />
          <span class="shared-doc-error-title">Could not load shared Google Doc:</span>
          <span class="shared-doc-error-msg">{{ sharedDocError }}</span>
        </div>
        <button
          type="button"
          class="shared-doc-error-dismiss"
          aria-label="Dismiss error"
          @click="sharedDocError = null"
        >
          <X :size="16" aria-hidden="true" />
        </button>
      </div>

      <div class="wordcloud-header">
        <h1>{{ docData?.title || sharedTitleFromUrl || "" }}</h1>
        <p v-if="displayedAttribution || displayedDate" class="wordcloud-byline">
          <span v-if="displayedAttribution" class="wordcloud-attribution">
            <template v-for="(part, index) in attributionParts" :key="index">
              <a
                v-if="part.href"
                :href="part.href"
                target="_blank"
                rel="noopener noreferrer"
                class="wordcloud-attribution-link"
                >{{ part.text }}</a
              >
              <template v-else>{{ part.text }}</template>
            </template>
          </span>
          <span
            v-if="displayedAttribution && displayedDate"
            class="byline-separator"
            aria-hidden="true"
          >
            •
          </span>
          <span v-if="displayedDate" class="wordcloud-date">{{ displayedDate }}</span>
        </p>
        <div class="wordcloud-header-meta">
          <button
            v-if="selectedWord"
            type="button"
            class="wordcloud-clear-btn"
            title="Clear selection (Esc)"
            aria-label="Clear selection (Esc)"
            @click.stop="selectedWord = null"
          >
            <X class="wordcloud-clear-icon" :size="15" aria-hidden="true" />
            <kbd class="wordcloud-clear-kbd">esc</kbd>
          </button>
          <span v-if="selectedWord" class="meta-separator" aria-hidden="true">•</span>
          <button
            type="button"
            :class="['header-action-btn', 'share-btn', copyStatus === 'copied' ? 'copied' : '']"
            :title="
              actionGoogleDocId
                ? 'Copy share link to clipboard'
                : 'Only Google Doc word clouds can be shared via link'
            "
            :disabled="!actionGoogleDocId"
            @click="handleShare"
          >
            <template v-if="copyStatus === 'copied'">
              <Check class="header-action-btn-icon" :size="14" aria-hidden="true" />
              Copied!
            </template>
            <template v-else>
              <Share2 class="header-action-btn-icon" :size="14" aria-hidden="true" />
              Share
            </template>
          </button>
          <span class="meta-separator" aria-hidden="true">•</span>
          <button
            type="button"
            class="header-action-btn"
            aria-haspopup="dialog"
            :aria-expanded="isAboutOpen"
            @click="isAboutOpen = true"
          >
            <Info class="header-action-btn-icon" :size="14" aria-hidden="true" />
            About
          </button>
          <span class="meta-separator" aria-hidden="true">•</span>
          <button
            type="button"
            class="header-action-btn"
            title="Open original document in new tab"
            :disabled="!actionGoogleDocId"
            @click="handleViewDocument"
          >
            <ExternalLink class="header-action-btn-icon" :size="14" aria-hidden="true" />
            View doc
          </button>
        </div>
      </div>

      <div class="wordcloud">
        <div class="wordcloud-main">
          <!-- Left: Word Cloud -->
          <div class="wordcloud-left">
            <div
              v-if="loading"
              class="wordcloud-message wordcloud-loading"
              role="status"
              aria-live="polite"
            >
              <Loader2 class="wordcloud-loading-icon spin" :size="32" aria-hidden="true" />
              <span class="wordcloud-loading-text">{{ loadingMessage }}</span>
              <span v-if="loadingMessage.includes('Google Doc')" class="wordcloud-loading-subtext">
                Parsing document content, cleaning stop words, and generating word cloud...
              </span>
            </div>
            <div
              v-else-if="!docData || (totalDocWords === 0 && ignoredWords.length === 0)"
              class="wordcloud-message"
            >
              No words found.
            </div>
            <template v-else>
              <div class="stage-view-header">
                <div class="stage-view-toggle" role="tablist" aria-label="Visualization view">
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="vizMode === 'cloud'"
                    :class="['stage-view-btn', vizMode === 'cloud' ? 'active' : '']"
                    title="Word Cloud view"
                    @click="setVizMode('cloud')"
                  >
                    <Cloud :size="15" aria-hidden="true" />
                    <span>Word Cloud</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="vizMode === 'bar'"
                    :class="['stage-view-btn', vizMode === 'bar' ? 'active' : '']"
                    title="Bar Chart view"
                    @click="setVizMode('bar')"
                  >
                    <BarChart3 :size="15" aria-hidden="true" />
                    <span>Bar Chart</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    :aria-selected="vizMode === 'ignored'"
                    :class="['stage-view-btn', vizMode === 'ignored' ? 'active' : '']"
                    title="Ignored words view"
                    @click="setVizMode('ignored')"
                  >
                    <EyeOff :size="15" aria-hidden="true" />
                    <span>Ignored</span>
                    <span v-if="ignoredWords.length > 0" class="stage-view-badge">
                      {{ ignoredWords.length }}
                    </span>
                  </button>
                </div>
                <label v-if="vizMode === 'cloud' && activeWords.length" class="cloud-count">
                  Words
                  <input
                    type="range"
                    min="1"
                    :max="Math.min(docMaxWords, activeWordFrequencies.length)"
                    :value="activeWords.length"
                    :disabled="activeWordFrequencies.length <= 1"
                    @input="handleSliderInput"
                  />
                  <strong>{{ activeWords.length }}</strong>
                </label>
                <div v-if="vizMode === 'bar'" class="stage-view-actions">
                  <div
                    class="barchart-metric-toggle"
                    role="group"
                    aria-label="Bar chart display metric"
                  >
                    <button
                      type="button"
                      :class="['barchart-metric-btn', !barShowFrequency ? 'active' : '']"
                      :aria-pressed="!barShowFrequency"
                      title="Show raw occurrence counts"
                      @click="barShowFrequency = false"
                    >
                      Counts
                    </button>
                    <button
                      type="button"
                      :class="['barchart-metric-btn', barShowFrequency ? 'active' : '']"
                      :aria-pressed="barShowFrequency"
                      title="Show relative frequencies"
                      @click="barShowFrequency = true"
                    >
                      Frequency
                    </button>
                  </div>
                </div>
              </div>

              <div
                ref="stageRef"
                class="wordcloud-stage"
                :class="{
                  'is-bar-view': vizMode === 'bar',
                  'is-ignored-view': vizMode === 'ignored',
                }"
              >
                <div
                  v-if="vizMode === 'cloud' && activeWords.length === 0"
                  class="wordcloud-message"
                >
                  All words are currently hidden or ignored.
                </div>
                <WordCloud
                  v-else-if="vizMode === 'cloud'"
                  :words="activeWords"
                  :rectangular="rectangular"
                  :section="selectedSection"
                  :with-rotation="withRotation"
                  :layout-seed="layoutSeed"
                  :selected-word="selectedWord"
                  @word-click="handleWordClick"
                  @word-contextmenu="handleWordContextMenu"
                />
                <div
                  v-else-if="vizMode === 'bar' && activeWords.length === 0"
                  class="wordcloud-message"
                >
                  All words are currently hidden or ignored.
                </div>
                <WordBarChart
                  v-else-if="vizMode === 'bar'"
                  :words="activeWords"
                  :selected-word="selectedWord"
                  :flip-axis="flipBarAxis"
                  :show-frequency="barShowFrequency"
                  :total-words="barTotalWords"
                  @word-click="handleWordClick"
                  @word-contextmenu="handleWordContextMenu"
                />
                <IgnoredWordsView
                  v-else-if="vizMode === 'ignored'"
                  :ignored-words="ignoredWords"
                  :doc-words="allProcessedDocWords"
                  @unignore="handleUnignoreWord"
                  @ignore="handleIgnoreWord"
                  @clear-all="handleClearAllIgnored"
                  @word-contextmenu="handleWordContextMenu"
                />
              </div>
              <div class="wordcloud-stats-widget" role="status" aria-live="polite">
                <div class="wordcloud-stats-counts">
                  <span class="wordcloud-stats-item">
                    <strong>{{ activeStats.totalWords.toLocaleString() }}</strong> words in
                    {{ selectedSection === "all" ? "doc" : "section" }}
                  </span>
                  <span class="wordcloud-stats-divider">|</span>
                  <span class="wordcloud-stats-item">
                    <strong>{{ activeStats.cleanedWords.toLocaleString() }}</strong> after cleaning
                  </span>
                  <template v-if="ignoredWords.length > 0">
                    <span class="wordcloud-stats-divider">|</span>
                    <span class="wordcloud-stats-item">
                      <strong>{{ ignoredWords.length }}</strong> ignored
                    </span>
                  </template>
                </div>
                <div v-if="selectedWord && selectedWordStats" class="wordcloud-stats-selected">
                  <span class="wordcloud-stats-divider">|</span>
                  <span
                    class="wordcloud-stats-badge"
                    :title="`${selectedWordStats.count.toLocaleString()} occurrences (right-click to ignore)`"
                    @contextmenu.prevent="
                      handleWordContextMenu({ word: selectedWord, event: $event })
                    "
                  >
                    {{ selectedWord.replace(/-/g, " ") }}
                  </span>
                  <span class="wordcloud-stats-frequency">
                    <strong>{{ selectedWordStats.count.toLocaleString() }}</strong>
                    {{ selectedWordStats.count === 1 ? "time" : "times" }}
                  </span>
                  <span class="wordcloud-stats-pct">
                    ({{ selectedWordStats.docPercent }} of
                    {{ selectedSection === "all" ? "doc" : "section" }} ·
                    {{ selectedWordStats.cleanedPercent }} after cleaning)
                  </span>
                  <button
                    type="button"
                    class="wordcloud-stats-clear"
                    aria-label="Clear word selection"
                    title="Clear selection"
                    @click="selectedWord = null"
                  >
                    <X :size="13" aria-hidden="true" />
                  </button>
                </div>
                <span v-else class="wordcloud-stats-hint">Click a word to inspect</span>
              </div>
            </template>
          </div>

          <!-- Right: Controls & Example Sentences -->
          <div class="wordcloud-right">
            <!-- Top: Section Picker (no bounding box) -->
            <div class="section-picker">
              <div class="control-field">
                <label for="section-select">Section</label>
                <select
                  id="section-select"
                  class="section-select"
                  :value="selectedSection"
                  :disabled="loading || !docData"
                  @change="handleSectionChange(($event.target as HTMLSelectElement).value)"
                >
                  <option value="all">ALL</option>
                  <option v-for="sec in docData?.sections" :key="sec.id" :value="sec.id">
                    {{ sec.title }}
                  </option>
                </select>
              </div>
            </div>

            <!-- Next: Controls (Collapsible) -->
            <div class="controls" :class="{ 'is-collapsed': !controlsExpanded }">
              <button
                type="button"
                class="controls-header"
                :aria-expanded="controlsExpanded"
                aria-controls="controls-body"
                title="Toggle controls"
                @click="controlsExpanded = !controlsExpanded"
              >
                <span class="controls-header-title">Controls</span>
                <ChevronDown
                  class="controls-header-chevron"
                  :class="{ 'is-collapsed': !controlsExpanded }"
                  :size="15"
                  aria-hidden="true"
                />
              </button>

              <div v-show="controlsExpanded" id="controls-body" class="controls-body">
                <div v-if="vizMode === 'cloud'" class="controls-options-row">
                  <div class="control-field">
                    <label for="shape-select">Cloud shape</label>
                    <select id="shape-select" v-model="rectangular">
                      <option :value="false">Oval</option>
                      <option :value="true">Rectangle</option>
                    </select>
                  </div>
                  <div class="control-field">
                    <label for="rotation-toggle">Rotation</label>
                    <label class="rotation-toggle" for="rotation-toggle">
                      <input
                        id="rotation-toggle"
                        v-model="withRotation"
                        type="checkbox"
                        role="switch"
                        :aria-checked="withRotation"
                        class="rotation-toggle-input"
                      />
                      <span class="rotation-toggle-track" aria-hidden="true">
                        <span class="rotation-toggle-thumb" />
                      </span>
                      <span class="rotation-toggle-label">{{
                        withRotation ? "Rotation on" : "Rotation off"
                      }}</span>
                    </label>
                  </div>
                </div>
                <div v-if="vizMode === 'bar'" class="controls-options-row">
                  <div class="control-field">
                    <label for="flip-axis-toggle">Flip axis</label>
                    <label class="rotation-toggle" for="flip-axis-toggle">
                      <input
                        id="flip-axis-toggle"
                        v-model="flipBarAxis"
                        type="checkbox"
                        role="switch"
                        :aria-checked="flipBarAxis"
                        class="rotation-toggle-input"
                      />
                      <span class="rotation-toggle-track" aria-hidden="true">
                        <span class="rotation-toggle-thumb" />
                      </span>
                      <span class="rotation-toggle-label">{{
                        flipBarAxis ? "Flip on" : "Flip off"
                      }}</span>
                    </label>
                  </div>
                  <div class="control-field">
                    <label for="frequency-toggle">Frequency</label>
                    <label class="rotation-toggle frequency-toggle" for="frequency-toggle">
                      <input
                        id="frequency-toggle"
                        v-model="barShowFrequency"
                        type="checkbox"
                        role="switch"
                        :aria-checked="barShowFrequency"
                        class="rotation-toggle-input"
                      />
                      <span class="rotation-toggle-track" aria-hidden="true">
                        <span class="rotation-toggle-thumb" />
                      </span>
                      <span class="rotation-toggle-label">{{
                        barShowFrequency ? "Frequency" : "Counts"
                      }}</span>
                    </label>
                  </div>
                </div>
                <div class="controls-options-row">
                  <div class="control-field">
                    <label for="plurals-toggle">Plurals</label>
                    <label class="rotation-toggle" for="plurals-toggle">
                      <input
                        id="plurals-toggle"
                        v-model="mergePlurals"
                        type="checkbox"
                        role="switch"
                        :aria-checked="mergePlurals"
                        class="rotation-toggle-input"
                      />
                      <span class="rotation-toggle-track" aria-hidden="true">
                        <span class="rotation-toggle-thumb" />
                      </span>
                      <span class="rotation-toggle-label">{{
                        mergePlurals ? "Combine on" : "Combine off"
                      }}</span>
                    </label>
                  </div>
                </div>
                <div v-if="vizMode === 'bar'" class="control-field max-words-field">
                  <div class="max-words-header">
                    <label for="max-words-slider" class="max-words-label">
                      Top words / phrases
                    </label>
                    <div class="max-words-count-display">
                      <span class="max-words-badge">{{ maxWords }}</span>
                      <span
                        v-if="hasDocLimit"
                        class="max-words-doc-limit-badge"
                        :title="`Document contains ${docMaxWords} unique words in total`"
                      >
                        of {{ docMaxWords }} in doc
                      </span>
                      <span
                        v-else-if="selectedSection !== 'all' && activeWords.length < maxWords"
                        class="max-words-section-note"
                        :title="`${activeWords.length} words available in this section`"
                      >
                        ({{ activeWords.length }} in section)
                      </span>
                    </div>
                  </div>

                  <div class="max-words-slider-wrapper">
                    <input
                      id="max-words-slider"
                      type="range"
                      min="1"
                      max="100"
                      step="1"
                      :value="maxWords"
                      :disabled="loading || !docData || docMaxWords <= 1"
                      class="max-words-slider"
                      :style="sliderTrackStyle"
                      :aria-valuemin="1"
                      :aria-valuemax="docMaxWords"
                      :aria-valuenow="maxWords"
                      aria-label="Number of top words and phrases"
                      @input="handleSliderInput"
                      @keydown="handleSliderKeydown"
                    />

                    <!-- Marker indicating document word count limit when fewer than 100 words in doc -->
                    <div
                      v-if="hasDocLimit"
                      class="max-words-marker"
                      :style="{ left: `calc(8px + (100% - 16px) * ${(docMaxWords - 1) / 99})` }"
                      :title="`Document limit: ${docMaxWords} words`"
                    >
                      <div class="max-words-marker-notch" />
                      <div class="max-words-marker-pip" />
                    </div>
                  </div>

                  <div class="max-words-scale">
                    <span class="max-words-scale-val">1</span>
                    <span
                      v-if="hasDocLimit && docMaxWords > 10 && docMaxWords < 90"
                      class="max-words-scale-marker-tag"
                      :style="{ left: `calc(8px + (100% - 16px) * ${(docMaxWords - 1) / 99})` }"
                    >
                      {{ docMaxWords }} doc max
                    </span>
                    <span class="max-words-scale-val">100</span>
                  </div>
                </div>

                <div class="wordcloud-export-actions">
                  <button
                    v-if="vizMode === 'cloud'"
                    type="button"
                    class="wordcloud-reshuffle-btn"
                    title="Reshuffle word cloud (Spacebar)"
                    aria-keyshortcuts="Space"
                    :disabled="loading || activeWords.length === 0"
                    @click="handleReshuffle"
                  >
                    <Shuffle :size="14" aria-hidden="true" />
                    Reshuffle
                  </button>
                  <button
                    v-if="vizMode !== 'ignored'"
                    type="button"
                    class="save-btn"
                    :disabled="saving || loading || activeWords.length === 0"
                    @click="handleSavePng"
                  >
                    <template v-if="saving">
                      <Loader2 class="btn-spinner-icon spin" :size="14" aria-hidden="true" />
                      Saving...
                    </template>
                    <template v-else>
                      <Download :size="14" aria-hidden="true" />
                      Save as PNG
                    </template>
                  </button>
                </div>
              </div>
            </div>

            <SentenceDrawer
              :selected-word="selectedWord"
              :selected-section="selectedSection"
              :sentences="matchingSentences"
              @word-contextmenu="handleWordContextMenu"
            />
          </div>
        </div>
      </div>
    </main>

    <!-- Footer -->
    <footer class="wordcloud-footer">
      <div class="wordcloud-footer-inner">
        <div class="footer-left">
          <span class="footer-attribution">
            <Bike :size="14" class="footer-bike-icon" aria-hidden="true" />
            <span>
              Made by
              <a
                href="https://dustinmichels.com/"
                target="_blank"
                rel="noopener noreferrer"
                class="footer-author-link footer-link"
                >Dustin Michels</a
              >{{ ", 2026" }}
            </span>
          </span>
        </div>
        <div class="footer-center">
          <Building2 :size="14" class="footer-building-icon" aria-hidden="true" />
          <span>
            For
            <a
              href="https://as.tufts.edu/uep/"
              target="_blank"
              rel="noopener noreferrer"
              class="footer-link"
              >Tufts UEP</a
            >{{ ", and beyond!" }}
          </span>
        </div>
        <div class="footer-right">
          <a
            href="https://github.com/dustinmichels/wordcloudy"
            target="_blank"
            rel="noopener noreferrer"
            class="footer-github-link"
            title="View WordCloudy source code on GitHub"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="currentColor"
              class="github-icon"
              aria-hidden="true"
            >
              <path
                fill-rule="evenodd"
                clip-rule="evenodd"
                d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2z"
              />
            </svg>
            <span>View Source Code</span>
          </a>
        </div>
      </div>
    </footer>

    <!-- About Modal -->
    <AboutModal v-if="isAboutOpen" @close="isAboutOpen = false" />

    <!-- Word Context Menu -->
    <WordContextMenu
      :is-open="contextMenuState.isOpen"
      :x="contextMenuState.x"
      :y="contextMenuState.y"
      :word="contextMenuState.word"
      :is-ignored="isContextMenuWordIgnored"
      :occurrence-count="contextMenuOccurrenceCount"
      @ignore="handleIgnoreWord"
      @unignore="handleUnignoreWord"
      @view-sentences="handleViewSentencesFromMenu"
      @close="contextMenuState.isOpen = false"
    />

    <!-- Toast Notification -->
    <div v-if="toast" :class="['wordcloud-toast', toast.type]" role="status" aria-live="polite">
      <Check
        v-if="toast.type === 'success'"
        :size="16"
        class="toast-icon toast-icon-success"
        aria-hidden="true"
      />
      <Info
        v-else-if="toast.type === 'info'"
        :size="16"
        class="toast-icon toast-icon-info"
        aria-hidden="true"
      />
      <AlertCircle v-else :size="16" class="toast-icon toast-icon-error" aria-hidden="true" />
      <span>{{ toast.message }}</span>
    </div>
  </div>
</template>
