import "./styles.css";
import { AppData, Term, TermStatus, STATUS_LABEL } from "./types";
import {
  loadData, saveData, getCorruptedRaw, resetToEmpty, sanitizeSettings,
} from "./store";
import {
  getEnglishVoices, isSpeechSupported, speak, stopSpeech, SequencePlayer,
} from "./speech";
import {
  parseBulkText, mergeTerms, buildExportJson, exportFileName, downloadText,
  normalizedKey, ImportCheck,
} from "./importer";
import { codeToSpeakText } from "./normalizer";
import { speakTextToPhonetic } from "./phonetic";
import { applySpeakOverrides } from "./pronunciation";
import { esc, toast, confirmDialog } from "./ui";
import {
  openTermDialog, openBulkDialog, openImportDialog, openSettingsDialog, ImportOutcome,
} from "./dialogs";
import { buildTerm } from "./seed";

type SeqState = "idle" | "playing" | "paused";

const state = {
  data: null as unknown as AppData,
  query: "",
  category: "",
  status: "" as "" | TermStatus,
  playingId: null as string | null,
  playingSlow: false,
  dictPlaying: "" as "" | "play" | "slow",
  seqState: "idle" as SeqState,
  seqCurrentId: null as string | null,
  seqIndex: 0,
  seqTotal: 0,
  corrupted: null as string | null,
  storageUnavailable: false,
  saveFailed: false,
  voiceWarned: false,
};

let bannersEl!: HTMLElement;
let statsEl!: HTMLElement;
let listArea!: HTMLElement;
let searchEl!: HTMLInputElement;
let categoryEl!: HTMLSelectElement;
let statusEl!: HTMLSelectElement;
let playbarEl!: HTMLElement;

const seq = new SequencePlayer({
  onTerm(id, index) {
    state.seqCurrentId = id;
    state.seqIndex = index;
    state.playingId = id;
    state.playingSlow = false;
    renderList();
    renderPlaybar();
    scrollToRow(id);
  },
  onStateChange(s) {
    state.seqState = s === "stopped" ? "idle" : s;
    if (s === "stopped") {
      state.seqCurrentId = null;
      state.playingId = null;
      state.playingSlow = false;
    }
    renderList();
    renderPlaybar();
  },
});

// ---------------------------------------------------------------------------
// 启动
// ---------------------------------------------------------------------------

export function mountApp(root: HTMLElement): void {
  const loaded = loadData();
  state.data = loaded.data;
  state.corrupted = loaded.error;
  state.storageUnavailable = loaded.storageUnavailable;

  root.innerHTML = `
    <header class="app-head">
      <h1>术语点读库</h1>
      <div class="head-actions">
        <button id="btn-add" class="btn btn-primary">新增词条</button>
        <button id="btn-bulk" class="btn">批量添加</button>
        <button id="btn-import" class="btn">导入</button>
        <button id="btn-export" class="btn">导出</button>
        <button id="btn-settings" class="btn">设置</button>
      </div>
    </header>
    <div id="banners"></div>
    <div class="stats" id="stats"></div>
    <div class="toolbar">
      <input id="search" class="search" type="search" placeholder="搜索词条，或输入英文词查读音……" aria-label="搜索词条或查读音" />
      <select id="filter-category" class="select" aria-label="按分类筛选"></select>
      <select id="filter-status" class="select" aria-label="按掌握状态筛选">
        <option value="">全部状态</option>
        <option value="new">未掌握</option>
        <option value="learning">复习中</option>
        <option value="mastered">已掌握</option>
      </select>
    </div>
    <div id="list-area"></div>
    <footer class="playbar"><div class="playbar-inner" id="playbar"></div></footer>`;

  root.className = "app";
  bannersEl = root.querySelector("#banners") as HTMLElement;
  statsEl = root.querySelector("#stats") as HTMLElement;
  listArea = root.querySelector("#list-area") as HTMLElement;
  searchEl = root.querySelector("#search") as HTMLInputElement;
  categoryEl = root.querySelector("#filter-category") as HTMLSelectElement;
  statusEl = root.querySelector("#filter-status") as HTMLSelectElement;
  playbarEl = root.querySelector("#playbar") as HTMLElement;

  wireEvents(root);

  if (loaded.fresh) {
    persist();
    toast(`已载入 ${state.data.terms.length} 条示例词条，可随时修改或删除`);
  } else if (loaded.migratedTerms > 0) {
    // 旧数据自动补齐新增的「易读错」词条，仅新增、不改动已有词条
    persist();
    toast(`已补充 ${loaded.migratedTerms} 条常见读错词，可在「易读错」分类查看`);
  }

  if (isSpeechSupported()) {
    window.speechSynthesis.addEventListener("voiceschanged", onVoicesChanged);
    // 部分浏览器需主动触发一次语音列表加载
    window.speechSynthesis.getVoices();
  }
  document.addEventListener("visibilitychange", () => {
    // 切到后台时暂停连续播放，避免幽灵播放与状态错乱
    if (document.hidden && state.seqState === "playing") seq.pause();
  });

  renderAll();
}

function onVoicesChanged(): void {
  renderBanners();
  if (state.voiceWarned || !state.data.settings.voiceURI) return;
  const voices = getEnglishVoices();
  if (voices.length > 0 && !voices.some((v) => v.voiceURI === state.data.settings.voiceURI)) {
    state.voiceWarned = true;
    toast("之前选择的语音已不存在，已回退到默认英语语音，可在「设置」中重新选择", "error");
  }
}

// ---------------------------------------------------------------------------
// 事件绑定
// ---------------------------------------------------------------------------

function wireEvents(root: HTMLElement): void {
  root.querySelector("#btn-add")?.addEventListener("click", () => openNewDialog());
  root.querySelector("#btn-bulk")?.addEventListener("click", () => openBulkDialogForApp());
  root.querySelector("#btn-import")?.addEventListener("click", () => openImportDialogForApp());
  root.querySelector("#btn-export")?.addEventListener("click", exportJson);
  root.querySelector("#btn-settings")?.addEventListener("click", openSettingsDialogForApp);

  const onFilterChange = () => {
    stopPlayback();
    renderList();
    renderPlaybar();
  };
  searchEl.addEventListener("input", () => {
    state.query = searchEl.value;
    onFilterChange();
  });
  categoryEl.addEventListener("change", () => {
    state.category = categoryEl.value;
    onFilterChange();
  });
  statusEl.addEventListener("change", () => {
    state.status = statusEl.value as "" | TermStatus;
    onFilterChange();
  });

  bannersEl.addEventListener("click", (e) => {
    const target = (e.target as HTMLElement).closest("[data-banner]") as HTMLElement | null;
    if (!target) return;
    if (target.dataset.banner === "export-raw") {
      downloadText("术语点读词库-原始数据.json", getCorruptedRaw() ?? "", "text/plain");
    } else if (target.dataset.banner === "reset") {
      void resetCorrupted();
    }
  });

  listArea.addEventListener("click", (e) => {
    const emptyBtn = (e.target as HTMLElement).closest("[data-empty]") as HTMLElement | null;
    if (emptyBtn) {
      if (emptyBtn.dataset.empty === "add") openNewDialog();
      else if (emptyBtn.dataset.empty === "bulk") openBulkDialogForApp();
      else if (emptyBtn.dataset.empty === "clear") clearFilters();
      return;
    }
    const dictBtn = (e.target as HTMLElement).closest("[data-dict]") as HTMLElement | null;
    if (dictBtn) {
      switch (dictBtn.dataset.dict) {
        case "play":
          void playDictionary(false);
          break;
        case "slow":
          void playDictionary(true);
          break;
        case "add":
          addFromDict();
          break;
      }
      return;
    }
    const actionBtn = (e.target as HTMLElement).closest("[data-action]") as HTMLElement | null;
    if (!actionBtn) return;
    const row = actionBtn.closest("[data-id]") as HTMLElement | null;
    const term = state.data.terms.find((t) => t.id === row?.dataset.id);
    if (!term) return;
    switch (actionBtn.dataset.action) {
      case "toggle":
        playSingle(term, false);
        break;
      case "slow":
        playSingle(term, true);
        break;
      case "edit":
        openEditDialog(term);
        break;
      case "delete":
        void deleteTerm(term);
        break;
    }
  });

  listArea.addEventListener("change", (e) => {
    const select = e.target as HTMLSelectElement;
    if (select.dataset.role !== "status") return;
    const row = select.closest("[data-id]") as HTMLElement | null;
    const term = state.data.terms.find((t) => t.id === row?.dataset.id);
    if (!term) return;
    stopPlayback();
    term.status = select.value as TermStatus;
    term.updatedAt = new Date().toISOString();
    persist();
    renderAll();
  });

  playbarEl.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest("[data-bar]") as HTMLElement | null;
    if (!btn) return;
    if (btn.dataset.bar === "start") startSequence();
    else if (btn.dataset.bar === "pause") {
      if (state.seqState === "paused") seq.resume();
      else seq.pause();
    } else if (btn.dataset.bar === "stop") stopPlayback();
  });
}

function clearFilters(): void {
  state.query = "";
  state.category = "";
  state.status = "";
  searchEl.value = "";
  categoryEl.value = "";
  statusEl.value = "";
  renderCategoryFilter();
  renderList();
  renderPlaybar();
}

async function resetCorrupted(): Promise<void> {
  const ok = await confirmDialog({
    title: "重置为空词库",
    message: "将清空无法解析的本地数据并从空词库开始。原始数据副本也会被删除，建议先「导出原始数据」留存。确定重置吗？",
    confirmLabel: "重置",
    danger: true,
  });
  if (!ok) return;
  resetToEmpty();
  state.corrupted = null;
  state.data.terms = [];
  persist();
  renderAll();
  toast("已重置为空词库");
}

// ---------------------------------------------------------------------------
// 渲染
// ---------------------------------------------------------------------------

function renderAll(): void {
  renderBanners();
  renderStats();
  renderCategoryFilter();
  renderList();
  renderPlaybar();
}

function banner(kind: "warn" | "error", html: string, actions: string[] = []): string {
  return `<div class="banner banner-${kind}"><div class="banner-text">${html}</div>${
    actions.length ? `<div class="banner-actions">${actions.join("")}</div>` : ""
  }</div>`;
}

function renderBanners(): void {
  const parts: string[] = [];
  if (state.storageUnavailable) {
    parts.push(banner("error", "浏览器本地存储不可用，数据无法自动保存。请立即使用「导出」备份，页面关闭后本次改动会丢失。"));
  }
  if (state.saveFailed && !state.storageUnavailable) {
    parts.push(banner("error", "数据保存失败，当前改动可能丢失。请立即点击「导出」备份。"));
  }
  if (state.corrupted) {
    parts.push(banner(
      "error",
      `本地词库读取失败：${esc(state.corrupted)}。原始数据已保留、未被覆盖，可导出留存，或重置后重新导入备份。`,
      [
        `<button type="button" class="btn btn-small" data-banner="export-raw">导出原始数据</button>`,
        `<button type="button" class="btn btn-small btn-danger" data-banner="reset">重置为空词库</button>`,
      ],
    ));
  }
  if (!isSpeechSupported()) {
    parts.push(banner("warn", "当前浏览器不支持语音合成，播放不可用；词库管理、搜索、导入导出仍可正常使用。"));
  } else if (getEnglishVoices().length === 0) {
    parts.push(banner("warn", "当前浏览器未发现英语语音，暂时无法播放。排查建议：macOS 打开「系统设置 → 辅助功能 → 朗读内容 → 系统声音」添加英语语音后重启浏览器；Chrome 可在地址栏输入 chrome://voices 查看已安装语音。"));
  }
  bannersEl.innerHTML = parts.join("");
}

function renderStats(): void {
  const terms = state.data.terms;
  const count = (s: TermStatus) => terms.filter((t) => t.status === s).length;
  statsEl.innerHTML = `
    <span>总数 <b>${terms.length}</b></span>
    <span>未掌握 <b>${count("new")}</b></span>
    <span>复习中 <b>${count("learning")}</b></span>
    <span>已掌握 <b>${count("mastered")}</b></span>`;
}

function renderCategoryFilter(): void {
  const cats = [...new Set(state.data.terms.map((t) => t.category))].sort((a, b) => a.localeCompare(b, "zh"));
  if (state.category && !cats.includes(state.category)) state.category = "";
  categoryEl.innerHTML =
    `<option value="">全部分类</option>` +
    cats.map((c) => `<option value="${esc(c)}"${c === state.category ? " selected" : ""}>${esc(c)}</option>`).join("");
}

function getFiltered(): Term[] {
  const q = state.query.trim().toLowerCase();
  return state.data.terms
    .filter((t) => {
      if (state.category && t.category !== state.category) return false;
      if (state.status && t.status !== state.status) return false;
      if (q) {
        const hay = `${t.code}\n${t.speakText}\n${t.meaning}\n${t.note}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function phoneticHtml(term: Term): string {
  if (!state.data.settings.showPhonetic) return "";
  if (term.phonetic) {
    return `<span class="phonetic" title="IPA 音标">/${esc(term.phonetic)}/</span>`;
  }
  const result = speakTextToPhonetic(term.speakText);
  if (!result) return "";
  const title = result.missing.length
    ? `IPA 音标（${result.missing.join("、")} 未收录，可编辑补充）`
    : "IPA 音标";
  return `<span class="phonetic" title="${esc(title)}">/${esc(result.value)}/</span>`;
}

/** 搜索词能被词典完整读出、且库中没有同 code 词条时，返回「从词典添加」所需信息 */
function dictHit(): { code: string; speakText: string; ipa: string } | null {
  const code = state.query.trim();
  if (!code || findByCode(code)) return null;
  // 朗读文本与新增词条留空时的行为一致（驼峰拆词等），词典命中与音标都以它为准
  const speakText = codeToSpeakText(code);
  const result = speakTextToPhonetic(speakText);
  if (!result || result.missing.length > 0) return null;
  return { code, speakText, ipa: result.value };
}

function renderList(): void {
  const filtered = getFiltered();
  // 搜索词在词典里能读、但词库中没有这一条时，直接作为一条结果排在最前面
  const hit = dictHit();
  if (filtered.length === 0 && state.data.terms.length === 0 && !hit) {
    listArea.innerHTML = `
      <div class="empty">
        <h3>词库还是空的</h3>
        <p>添加第一个术语，或用批量导入快速建立词库。</p>
        <div class="modal-actions">
          <button type="button" class="btn" data-empty="bulk">批量导入</button>
          <button type="button" class="btn btn-primary" data-empty="add">添加第一个词条</button>
        </div>
      </div>`;
    return;
  }
  if (filtered.length === 0 && !hit) {
    listArea.innerHTML = `
      <div class="empty">
        <h3>没有匹配词条</h3>
        <p>换个关键词，或清空筛选条件再试。</p>
        <div class="modal-actions">
          <button type="button" class="btn btn-primary" data-empty="clear">清空筛选</button>
        </div>
      </div>`;
    return;
  }
  listArea.innerHTML = `<ul class="term-list">${hit ? dictRowHtml(hit) : ""}${filtered.map(rowHtml).join("")}</ul>`;
}

/** 词典命中但词库中没有的搜索词，渲染为列表中的一条（不可编辑、不入库） */
function dictRowHtml(hit: { code: string; speakText: string; ipa: string }): string {
  const playing = state.dictPlaying;
  return `
    <li class="term-row term-row-dict${playing ? " playing" : ""}">
      <div class="term-head">
        <b class="dict-code">${esc(hit.code)}</b>
        <span class="badge badge-dict">词典</span>
        ${playing ? '<span class="term-playing-label">播放中</span>' : ""}
        <div class="term-actions">
          <button type="button" class="btn btn-small" data-dict="play">${playing === "play" ? "停止" : "播放"}</button>
          <button type="button" class="btn btn-small" data-dict="slow">慢速</button>
          <button type="button" class="btn btn-small btn-primary" data-dict="add">添加到词库</button>
        </div>
      </div>
      <div class="term-meta">
        <span class="phonetic" title="IPA 音标">/${esc(hit.ipa)}/</span>
        <span>读作 ${esc(hit.speakText)}</span>
        <span>不在词库中，可试听后再决定是否添加</span>
      </div>
    </li>`;
}

function rowHtml(term: Term): string {
  const isPlaying = state.playingId === term.id;
  const code = esc(term.code);
  const statusOptions = (["new", "learning", "mastered"] as TermStatus[])
    .map((s) => `<option value="${s}"${term.status === s ? " selected" : ""}>${STATUS_LABEL[s]}</option>`)
    .join("");
  const detail = [term.meaning, term.note].filter(Boolean).map(esc).join(" · ");
  return `
    <li class="term-row${isPlaying ? " playing" : ""}" data-id="${esc(term.id)}">
      <div class="term-head">
        <button type="button" class="term-code" data-action="toggle" aria-label="播放 ${code}" title="点击播放">${code}</button>
        ${isPlaying ? '<span class="term-playing-label">播放中</span>' : ""}
        <div class="term-actions">
          <button type="button" class="btn btn-small" data-action="toggle">${isPlaying && !state.playingSlow ? "停止" : "播放"}</button>
          <button type="button" class="btn btn-small" data-action="slow">慢速</button>
          <button type="button" class="btn btn-small" data-action="edit">编辑</button>
          <button type="button" class="btn btn-small" data-action="delete">删除</button>
        </div>
      </div>
      <div class="term-meta">
        <button type="button" class="term-speak" data-action="toggle" title="点击播放">读作：${esc(term.speakText)}</button>
        ${phoneticHtml(term)}
        <span class="badge">${esc(term.category)}</span>
        <select class="status-select status-${term.status}" data-role="status" aria-label="${code} 的掌握状态">${statusOptions}</select>
        ${term.reviewCount > 0 ? `<span class="review-count">练过 ${term.reviewCount} 次</span>` : ""}
      </div>
      ${detail ? `<div class="term-meaning">${detail}</div>` : ""}
    </li>`;
}

function renderPlaybar(): void {
  const count = getFiltered().length;
  const s = state.seqState;
  const current = state.data.terms.find((t) => t.id === state.seqCurrentId);
  const currentText = current
    ? `当前：<b>${esc(current.code)}</b>（${state.seqIndex + 1}/${state.seqTotal}）`
    : s === "paused" ? "已暂停" : "未在播放";
  playbarEl.innerHTML = `
    <button type="button" class="btn btn-primary" data-bar="start" ${s !== "idle" || count === 0 ? "disabled" : ""}>连续播放当前结果（${count}）</button>
    <button type="button" class="btn" data-bar="pause" ${s === "idle" ? "disabled" : ""}>${s === "paused" ? "继续" : "暂停"}</button>
    <button type="button" class="btn" data-bar="stop" ${s === "idle" ? "disabled" : ""}>停止</button>
    <span class="playbar-current" aria-live="polite">${currentText}</span>`;
}

// ---------------------------------------------------------------------------
// 播放
// ---------------------------------------------------------------------------

async function speakTerm(term: Term, slow: boolean) {
  const result = await speak(applySpeakOverrides(term.speakText), {
    voiceURI: state.data.settings.voiceURI,
    rate: slow ? state.data.settings.slowRate : state.data.settings.rate,
  });
  if (result.error) {
    toast(result.error, "error");
  } else if (result.completed && !slow) {
    // 慢速播放不计入练习次数，避免为听清而反复点击导致计数失真
    term.reviewCount += 1;
    term.lastPracticedAt = new Date().toISOString();
    persist();
    renderList();
  }
  return result;
}

function playSingle(term: Term, slow: boolean): void {
  if (state.seqState !== "idle") seq.stop();
  // 再次点击正在播放的词条 = 停止
  if (!slow && state.playingId === term.id && !state.playingSlow) {
    stopPlayback();
    return;
  }
  state.dictPlaying = "";
  state.playingId = term.id;
  state.playingSlow = slow;
  renderList();
  renderPlaybar();
  void speakTerm(term, slow).then(() => {
    if (state.playingId === term.id) {
      state.playingId = null;
      state.playingSlow = false;
      renderList();
      renderPlaybar();
    }
  });
}

function stopPlayback(): void {
  seq.stop();
  stopSpeech();
  state.playingId = null;
  state.playingSlow = false;
  state.dictPlaying = "";
  renderList();
  renderPlaybar();
}

let dictPlayToken = 0;

/** 试听词典读法，不写库、不计练习次数 */
async function playDictionary(slow: boolean): Promise<void> {
  const hit = dictHit();
  if (!hit) return;
  const mode = slow ? "slow" : "play";
  const wasPlaying = state.dictPlaying;
  if (wasPlaying) stopDictionary();
  if (wasPlaying === mode) return;
  if (state.seqState !== "idle") stopPlayback();
  const token = ++dictPlayToken;
  state.dictPlaying = mode;
  renderList();
  const result = await speak(applySpeakOverrides(hit.speakText), {
    voiceURI: state.data.settings.voiceURI,
    rate: slow ? state.data.settings.slowRate : state.data.settings.rate,
  });
  if (result.error) toast(result.error, "error");
  // 期间被停止或被别的播放取代时，状态已由对方重置，旧回调不能再改
  if (token !== dictPlayToken) return;
  state.dictPlaying = "";
  renderList();
}

function stopDictionary(): void {
  stopSpeech();
  if (!state.dictPlaying) return;
  state.dictPlaying = "";
  renderList();
}

function startSequence(): void {
  const terms = getFiltered();
  if (terms.length === 0) return;
  stopSpeech();
  state.dictPlaying = "";
  state.seqTotal = terms.length;
  state.seqIndex = 0;
  void seq.play(terms.map((t) => t.id), speakInSequence, state.data.settings.pauseBetweenTerms);
}

const speakInSequence = async (id: string) => {
  const term = state.data.terms.find((t) => t.id === id);
  if (!term) return { completed: true, error: null };
  const result = await speak(applySpeakOverrides(term.speakText), {
    voiceURI: state.data.settings.voiceURI,
    rate: state.data.settings.rate,
  });
  if (result.error) {
    toast(result.error, "error");
  } else if (result.completed) {
    term.reviewCount += 1;
    term.lastPracticedAt = new Date().toISOString();
    persist();
    renderList();
  }
  return result;
};

function scrollToRow(id: string): void {
  requestAnimationFrame(() => {
    listArea.querySelector(`[data-id="${CSS.escape(id)}"]`)
      ?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
}

// ---------------------------------------------------------------------------
// 词条增删改
// ---------------------------------------------------------------------------

function findByCode(code: string): Term | undefined {
  const key = normalizedKey(code);
  return state.data.terms.find((t) => normalizedKey(t.code) === key);
}

function persist(): void {
  const ok = state.storageUnavailable ? false : saveData(state.data);
  if (ok === state.saveFailed) {
    state.saveFailed = !ok;
    renderBanners();
  }
}

function addFromDict(): void {
  const hit = dictHit();
  if (!hit) return;
  state.data.terms.unshift(buildTerm({
    code: hit.code,
    speakText: hit.speakText,
    phonetic: hit.ipa,
  }));
  persist();
  renderAll();
  toast(`已添加「${hit.code}」，可点击编辑补充含义`);
}

function openNewDialog(): void {
  stopPlayback();
  openTermDialog({
    isDuplicate: (code) => Boolean(findByCode(code)),
    onSubmit: (input) => {
      const term = buildTerm(input);
      state.data.terms.unshift(term);
      persist();
      renderAll();
      return { ok: true, term };
    },
    onEditExisting: (code) => {
      const existing = findByCode(code);
      if (existing) openEditDialog(existing);
    },
    onPlay: (term) => playSingle(term, false),
  });
}

function openEditDialog(term: Term): void {
  stopPlayback();
  openTermDialog({
    initial: term,
    isDuplicate: (code) => {
      const existing = findByCode(code);
      return Boolean(existing) && existing?.id !== term.id;
    },
    onSubmit: (input) => {
      term.code = input.code;
      term.speakText = input.speakText;
      term.phonetic = input.phonetic.replace(/^\/+|\/+$/g, "").trim() || undefined;
      term.meaning = input.meaning.trim();
      term.category = input.category.trim() || "未分类";
      term.note = input.note.trim();
      term.status = input.status;
      term.updatedAt = new Date().toISOString();
      persist();
      renderAll();
      return { ok: true, term };
    },
    onEditExisting: (code) => {
      const existing = findByCode(code);
      if (existing) openEditDialog(existing);
    },
    onPlay: (t) => playSingle(t, false),
  });
}

async function deleteTerm(term: Term): Promise<void> {
  stopPlayback();
  const ok = await confirmDialog({
    title: "删除词条",
    message: `确定删除「${term.code}」？删除后不可撤销。`,
    confirmLabel: "删除",
    danger: true,
  });
  if (!ok) return;
  state.data.terms = state.data.terms.filter((t) => t.id !== term.id);
  persist();
  renderAll();
  toast("已删除");
}

// ---------------------------------------------------------------------------
// 批量录入 / 导入 / 导出 / 设置
// ---------------------------------------------------------------------------

function openBulkDialogForApp(): void {
  stopPlayback();
  openBulkDialog({
    existingCodes: new Set(state.data.terms.map((t) => normalizedKey(t.code))),
    parse: (text) => parseBulkText(text, new Set(state.data.terms.map((t) => normalizedKey(t.code)))),
    onImport: (items) => {
      for (const item of items) {
        state.data.terms.unshift(buildTerm({
          code: item.code,
          speakText: item.speakText,
          meaning: item.meaning,
          category: item.category,
        }));
      }
      persist();
      renderAll();
      return items.length;
    },
  });
}

function openImportDialogForApp(): void {
  stopPlayback();
  openImportDialog({
    onImport: async (check, mode) => {
      const outcome = applyImport(check, mode);
      persist();
      renderAll();
      return outcome;
    },
  });
}

function applyImport(check: ImportCheck, mode: "merge" | "replace"): ImportOutcome {
  const incoming = check.terms ?? [];
  if (check.settings) state.data.settings = sanitizeSettings(check.settings);

  const local = mode === "replace" ? [] : state.data.terms;
  const result = mergeTerms(local, incoming);
  state.data.terms = result.merged;

  return {
    mode,
    successCount: result.successCount,
    skippedCount: result.skippedCount,
    failedCount: 0,
    reasons: result.skipped.slice(0, 20).map((s) => `跳过 ${s.code}：${s.reason}`),
  };
}

function exportJson(): void {
  downloadText(exportFileName(), buildExportJson(state.data));
  toast("已导出备份文件");
}

function openSettingsDialogForApp(): void {
  stopPlayback();
  openSettingsDialog({
    settings: state.data.settings,
    getVoices: getEnglishVoices,
    onChange: (patch) => {
      Object.assign(state.data.settings, patch);
      persist();
      // 音标开关影响列表渲染，其余设置（语音/语速）无需重绘
      if (patch.showPhonetic !== undefined) renderList();
    },
    onPreview: () => {
      stopPlayback();
      void speak("sprite frame, rigid body two D, asset bundle", {
        voiceURI: state.data.settings.voiceURI,
        rate: state.data.settings.rate,
      }).then((r) => {
        if (r.error) toast(r.error, "error");
      });
    },
  });
}
