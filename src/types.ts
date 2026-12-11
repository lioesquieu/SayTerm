export type TermStatus = "new" | "learning" | "mastered";

export interface Term {
  id: string;
  code: string;
  speakText: string;
  /** 手填音标覆盖（不含斜杠）；为空时按 speakText 自动生成 */
  phonetic?: string;
  meaning: string;
  category: string;
  note: string;
  status: TermStatus;
  reviewCount: number;
  lastPracticedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Settings {
  voiceURI: string;
  rate: number;
  slowRate: number;
  pauseBetweenTerms: number;
  /** 列表中显示音标 */
  showPhonetic: boolean;
}

export interface AppData {
  schemaVersion: number;
  terms: Term[];
  settings: Settings;
}

/** v2：默认词库补充「易读错」分类（老数据加载时自动补齐） */
export const SCHEMA_VERSION = 2;
export const UNCATEGORIZED = "未分类";

export const STATUS_LABEL: Record<TermStatus, string> = {
  new: "未掌握",
  learning: "复习中",
  mastered: "已掌握",
};

export function isTermStatus(v: unknown): v is TermStatus {
  return v === "new" || v === "learning" || v === "mastered";
}

/** crypto.randomUUID 在 file:// 等非安全上下文不可用，提供兜底 */
export function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}
