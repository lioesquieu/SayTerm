import { AppData, SCHEMA_VERSION, Settings, Term, isTermStatus, uuid } from "./types";
import { buildPronunciationSeedTerms, buildSeedTerms } from "./seed";

export const STORAGE_KEY = "dev-term-reader:v1";
const CORRUPTED_KEY = "dev-term-reader:v1:corrupted";

export const DEFAULT_SETTINGS: Settings = {
  voiceURI: "",
  rate: 0.9,
  slowRate: 0.6,
  pauseBetweenTerms: 0.8,
  showPhonetic: true,
};

export interface LoadResult {
  data: AppData;
  /** 数据损坏时的说明；null 表示正常 */
  error: string | null;
  /** 首次打开（无任何存储）时为 true，用于提示已载入示例词 */
  fresh: boolean;
  /** localStorage 不可用 */
  storageUnavailable: boolean;
  /** 旧数据补齐新增默认词条的数量（0 表示无迁移） */
  migratedTerms: number;
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim() !== "";
}

/** 与 importer.ts 的 normalizedKey 同口径（此处内联避免 store ↔ importer 循环依赖） */
function normalizedCode(code: string): string {
  return code.trim().toLowerCase();
}

/** 校验单条词条；导入场景必需字段缺失即报错，可选字段给默认值 */
export function sanitizeTerm(raw: unknown): Term | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (!isNonEmptyString(r.code) || !isNonEmptyString(r.speakText)) return null;

  const code = r.code.trim();
  const speakText = r.speakText.trim();
  const now = new Date().toISOString();
  // 手填音标存纯文本（去掉用户习惯输入的斜杠）
  const phonetic =
    typeof r.phonetic === "string" ? r.phonetic.replace(/^\/+|\/+$/g, "").trim() : "";

  return {
    id: isNonEmptyString(r.id) ? r.id : uuid(),
    code,
    speakText,
    phonetic: phonetic || undefined,
    meaning: typeof r.meaning === "string" ? r.meaning.trim() : "",
    category: typeof r.category === "string" && r.category.trim() ? r.category.trim() : "未分类",
    note: typeof r.note === "string" ? r.note : "",
    status: isTermStatus(r.status) ? r.status : "new",
    reviewCount:
      typeof r.reviewCount === "number" && Number.isInteger(r.reviewCount) && r.reviewCount >= 0
        ? r.reviewCount
        : 0,
    lastPracticedAt: typeof r.lastPracticedAt === "string" ? r.lastPracticedAt : null,
    createdAt: typeof r.createdAt === "string" ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === "string" ? r.updatedAt : now,
  };
}

export function sanitizeSettings(raw: unknown): Settings {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  return {
    voiceURI: typeof r.voiceURI === "string" ? r.voiceURI : "",
    rate: num(r.rate, DEFAULT_SETTINGS.rate, 0.5, 1.5),
    slowRate: num(r.slowRate, DEFAULT_SETTINGS.slowRate, 0.3, 1),
    pauseBetweenTerms: num(r.pauseBetweenTerms, DEFAULT_SETTINGS.pauseBetweenTerms, 0, 5),
    showPhonetic: typeof r.showPhonetic === "boolean" ? r.showPhonetic : DEFAULT_SETTINGS.showPhonetic,
  };
}

/** 读取并校验本地数据；损坏时不覆盖原始内容，交由 UI 引导导出或重置 */
export function loadData(): LoadResult {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return {
      data: { schemaVersion: SCHEMA_VERSION, terms: [], settings: { ...DEFAULT_SETTINGS } },
      error: null,
      fresh: false,
      storageUnavailable: true,
      migratedTerms: 0,
    };
  }

  if (raw === null) {
    return {
      data: {
        schemaVersion: SCHEMA_VERSION,
        terms: buildSeedTerms(),
        settings: { ...DEFAULT_SETTINGS },
      },
      error: null,
      fresh: true,
      storageUnavailable: false,
      migratedTerms: 0,
    };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== "object" || parsed === null ||
      typeof (parsed as Record<string, unknown>).schemaVersion !== "number" ||
      !Array.isArray((parsed as Record<string, unknown>).terms)
    ) {
      throw new Error("数据结构不符合预期（缺少 schemaVersion 或 terms）");
    }
    const obj = parsed as { schemaVersion: number; terms: unknown[]; settings?: unknown };
    if (obj.schemaVersion > SCHEMA_VERSION) {
      throw new Error(`数据版本 v${obj.schemaVersion} 高于当前应用支持的 v${SCHEMA_VERSION}`);
    }
    const terms: Term[] = [];
    for (const t of obj.terms) {
      const term = sanitizeTerm(t);
      if (!term) throw new Error("存在缺少必需字段（code / speakText）的词条");
      terms.push(term);
    }
    // v1 → v2：只补新增的「易读错」词条，不重新加入用户可能删掉的其它示例词
    let migratedTerms = 0;
    if (obj.schemaVersion < 2) {
      const keys = new Set(terms.map((t) => normalizedCode(t.code)));
      for (const term of buildPronunciationSeedTerms()) {
        const key = normalizedCode(term.code);
        if (keys.has(key)) continue;
        keys.add(key);
        terms.push(term);
        migratedTerms++;
      }
    }
    return {
      data: { schemaVersion: SCHEMA_VERSION, terms, settings: sanitizeSettings(obj.settings) },
      error: null,
      fresh: false,
      storageUnavailable: false,
      migratedTerms,
    };
  } catch (e) {
    // 保留原始副本，绝不覆盖
    try {
      localStorage.setItem(CORRUPTED_KEY, raw);
    } catch {
      /* 忽略：存储本身不可用时由外层提示 */
    }
    return {
      data: { schemaVersion: SCHEMA_VERSION, terms: [], settings: { ...DEFAULT_SETTINGS } },
      error: e instanceof Error ? e.message : "本地数据解析失败",
      fresh: false,
      storageUnavailable: false,
      migratedTerms: 0,
    };
  }
}

/** 保存数据；失败时返回 false，由 UI 提示立即导出备份 */
export function saveData(data: AppData): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

/** 导出损坏时的原始数据副本；无副本返回 null */
export function getCorruptedRaw(): string | null {
  try {
    return localStorage.getItem(CORRUPTED_KEY);
  } catch {
    return null;
  }
}

/** 重置为空词库（保留设置），用于数据损坏后的恢复路径 */
export function resetToEmpty(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(CORRUPTED_KEY);
  } catch {
    /* 忽略 */
  }
}
