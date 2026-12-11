import { AppData, SCHEMA_VERSION, Term } from "./types";
import { codeToSpeakText } from "./normalizer";
import { sanitizeTerm } from "./store";

/** 术语去重键：去空格转小写（需求 18.1 的 normalizedKey 口径） */
export function normalizedKey(code: string): string {
  return code.trim().toLowerCase();
}

// ---------------------------------------------------------------------------
// 批量文本解析：code | speakText | meaning | category，也支持 Tab 分隔
// ---------------------------------------------------------------------------

export interface BulkValidItem {
  lineNo: number;
  code: string;
  speakText: string;
  meaning: string;
  category: string;
}

export interface BulkSkippedItem {
  lineNo: number;
  raw: string;
  reason: string;
}

export interface BulkParseResult {
  valid: BulkValidItem[];
  skipped: BulkSkippedItem[];
}

export function parseBulkText(text: string, existingCodes: Set<string>): BulkParseResult {
  const valid: BulkValidItem[] = [];
  const skipped: BulkSkippedItem[] = [];
  const seen = new Set<string>();

  text.split(/\r?\n/).forEach((line, idx) => {
    const lineNo = idx + 1;
    const trimmed = line.trim();
    if (trimmed === "") return; // 空行直接忽略

    const parts = line.includes("|")
      ? line.split("|").map((p) => p.trim())
      : line.split("\t").map((p) => p.trim());

    const code = (parts[0] ?? "").trim();
    if (code === "") {
      skipped.push({ lineNo, raw: trimmed, reason: "缺少代码写法" });
      return;
    }

    const speakText = (parts[1] ?? "").trim() || codeToSpeakText(code);
    const meaning = parts[2] ?? "";
    const category = (parts[3] ?? "").trim() || "未分类";

    const key = normalizedKey(code);
    if (existingCodes.has(key)) {
      skipped.push({ lineNo, raw: trimmed, reason: `词库中已存在 ${code}` });
      return;
    }
    if (seen.has(key)) {
      skipped.push({ lineNo, raw: trimmed, reason: `与本批第 ${firstSeenLine(valid, key)} 行重复` });
      return;
    }
    seen.add(key);
    valid.push({ lineNo, code, speakText, meaning, category });
  });

  return { valid, skipped };
}

function firstSeenLine(valid: BulkValidItem[], key: string): number | string {
  const found = valid.find((v) => normalizedKey(v.code) === key);
  return found ? found.lineNo : "?";
}

// ---------------------------------------------------------------------------
// JSON 导入校验与合并 / 替换
// ---------------------------------------------------------------------------

export interface ImportCheck {
  ok: boolean;
  error?: string;
  terms?: Term[];
  settings?: AppData["settings"];
  ignoredFieldCount?: number;
}

const KNOWN_TERM_FIELDS = new Set([
  "id", "code", "speakText", "meaning", "category", "note",
  "status", "reviewCount", "lastPracticedAt", "createdAt", "updatedAt",
]);

/** 校验导入文件：JSON 结构、字段类型和必填字段；未知字段忽略 */
export function validateImportFile(text: string): ImportCheck {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: "不是合法的 JSON 文件" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, error: "JSON 顶层必须是对象" };
  }
  const obj = parsed as Record<string, unknown>;
  if (typeof obj.schemaVersion !== "number") {
    return { ok: false, error: "缺少 schemaVersion 字段" };
  }
  if (obj.schemaVersion > SCHEMA_VERSION) {
    return { ok: false, error: `文件版本 v${obj.schemaVersion} 高于当前应用支持的 v${SCHEMA_VERSION}` };
  }
  if (!Array.isArray(obj.terms)) {
    return { ok: false, error: "缺少 terms 数组" };
  }

  const terms: Term[] = [];
  const badLines: string[] = [];
  obj.terms.forEach((t, i) => {
    const term = sanitizeTerm(t);
    if (!term) {
      const code = typeof (t as Record<string, unknown>)?.code === "string"
        ? (t as Record<string, unknown>).code
        : "(无 code)";
      badLines.push(`第 ${i + 1} 条（${code}）缺少 code 或 speakText`);
      return;
    }
    terms.push(term);
  });

  if (badLines.length > 0) {
    return { ok: false, error: `存在无效词条：${badLines.slice(0, 3).join("；")}${badLines.length > 3 ? "…" : ""}` };
  }

  // 未知字段只统计，不报错
  let ignored = 0;
  for (const t of obj.terms) {
    if (typeof t === "object" && t !== null) {
      for (const k of Object.keys(t)) if (!KNOWN_TERM_FIELDS.has(k)) ignored++;
    }
  }

  const settingsRaw = obj.settings;
  const settings =
    typeof settingsRaw === "object" && settingsRaw !== null
      ? (settingsRaw as AppData["settings"])
      : undefined;

  return { ok: true, terms, settings, ignoredFieldCount: ignored };
}

export interface MergeResult {
  merged: Term[];
  successCount: number;
  skippedCount: number;
  skipped: Array<{ code: string; reason: string }>;
}

/** 合并导入：按 code 去重，重复时保留本地版本 */
export function mergeTerms(local: Term[], incoming: Term[]): MergeResult {
  const localKeys = new Set(local.map((t) => normalizedKey(t.code)));
  const merged = [...local];
  const skipped: Array<{ code: string; reason: string }> = [];

  for (const term of incoming) {
    const key = normalizedKey(term.code);
    if (localKeys.has(key)) {
      skipped.push({ code: term.code, reason: "本地已存在，保留本地版本" });
      continue;
    }
    localKeys.add(key);
    merged.push(term);
  }

  return {
    merged,
    successCount: incoming.length - skipped.length,
    skippedCount: skipped.length,
    skipped,
  };
}

/** 构造导出文件内容（需求 6.11：版本 + 全部词条 + 发音设置） */
export function buildExportJson(data: AppData): string {
  const payload = {
    schemaVersion: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    terms: data.terms,
    settings: data.settings,
  };
  return JSON.stringify(payload, null, 2);
}

/** 导出文件名：术语点读词库-YYYYMMDD-HHmm.json */
export function exportFileName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `术语点读词库-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
}

/** 浏览器端下载文本文件（file:// 下同样可用） */
export function downloadText(filename: string, content: string, mime = "application/json"): void {
  const blob = new Blob([content], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
