import { Term, TermStatus, STATUS_LABEL } from "./types";
import { codeToSpeakText } from "./normalizer";
import { speakTextToPhonetic } from "./phonetic";
import { applySpeakOverrides } from "./pronunciation";
import { BulkValidItem, ImportCheck, validateImportFile } from "./importer";
import { confirmDialog, esc, openModal, ModalHandle, toast } from "./ui";

// ---------------------------------------------------------------------------
// 新增 / 编辑词条
// ---------------------------------------------------------------------------

export interface TermInput {
  code: string;
  speakText: string;
  phonetic: string;
  meaning: string;
  category: string;
  note: string;
  status: TermStatus;
}

export type TermSubmitResult = { ok: true; term: Term } | { ok: false; error: string };

export function openTermDialog(opts: {
  initial?: Term;
  isDuplicate: (code: string) => boolean;
  onSubmit: (input: TermInput) => TermSubmitResult;
  onEditExisting: (code: string) => void;
  onPlay: (term: Term) => void;
}): void {
  const editing = opts.initial;
  const title = editing ? "编辑词条" : "新增词条";
  const handle: ModalHandle = openModal({
    title,
    body: `
      <form class="term-form" novalidate>
        <div class="field">
          <label for="f-code">代码写法</label>
          <input id="f-code" type="text" required autocomplete="off" spellcheck="false"
                 placeholder="如 SpriteFrame、RigidBody2D" value="${esc(editing?.code ?? "")}" />
        </div>
        <div class="field">
          <label for="f-speak">朗读文本（可手动修正，修改后不再被自动覆盖）</label>
          <input id="f-speak" type="text" required spellcheck="false"
                 placeholder="如 sprite frame" value="${esc(editing?.speakText ?? "")}" />
        </div>
        <div class="field">
          <label for="f-phonetic">音标（可选，留空自动生成）</label>
          <input id="f-phonetic" type="text" spellcheck="false"
                 value="${esc(editing?.phonetic ?? "")}" />
          <div class="hint" id="f-phonetic-hint"></div>
        </div>
        <div class="field-row">
          <div class="field">
            <label for="f-meaning">中文含义（可选）</label>
            <input id="f-meaning" type="text" value="${esc(editing?.meaning ?? "")}" />
          </div>
          <div class="field">
            <label for="f-category">分类（可选）</label>
            <input id="f-category" type="text" value="${esc(editing?.category === "未分类" ? "" : editing?.category ?? "")}" placeholder="默认：未分类" />
          </div>
        </div>
        <div class="field">
          <label for="f-note">备注（可选）</label>
          <input id="f-note" type="text" value="${esc(editing?.note ?? "")}" placeholder="易错点、使用场景" />
        </div>
        <div class="field">
          <label for="f-status">掌握状态</label>
          <select id="f-status">
            ${(["new", "learning", "mastered"] as TermStatus[]).map((s) => `<option value="${s}"${editing?.status === s ? " selected" : ""}>${STATUS_LABEL[s]}</option>`).join("")}
          </select>
        </div>
        <div class="field-error" id="f-error" role="alert"></div>
        <div class="modal-actions">
          <button type="button" class="btn" data-act="cancel">取消</button>
          <button type="submit" class="btn" data-act="save-play">保存并试听</button>
          <button type="submit" class="btn btn-primary">保存</button>
        </div>
      </form>`,
  });

  const form = handle.dialog.querySelector("form") as HTMLFormElement;
  const codeEl = form.querySelector("#f-code") as HTMLInputElement;
  const speakEl = form.querySelector("#f-speak") as HTMLInputElement;
  const phoneticEl = form.querySelector("#f-phonetic") as HTMLInputElement;
  const phoneticHintEl = form.querySelector("#f-phonetic-hint") as HTMLDivElement;
  const errorEl = form.querySelector("#f-error") as HTMLDivElement;

  // 自动音标实时预览；词典未收录的词提示可手填（专有名词如 Cocos）
  const refreshPhoneticHint = () => {
    const result = speakTextToPhonetic(speakEl.value);
    const spoken = applySpeakOverrides(speakEl.value);
    const spokenNote = spoken !== speakEl.value ? `实际朗读：${spoken}（专有名词读法）` : "";
    const withNote = (text: string) => (spokenNote ? `${text} ${spokenNote}` : text);
    if (!result) {
      phoneticHintEl.textContent = withNote("自动音标：未识别，可手动填写。");
      phoneticEl.placeholder = "";
      return;
    }
    phoneticEl.placeholder = `/${result.value}/`;
    phoneticHintEl.textContent = withNote(
      result.missing.length
        ? `自动音标：/${result.value}/（${result.missing.join("、")} 未收录，可手动填写）`
        : `自动音标：/${result.value}/`
    );
  };
  refreshPhoneticHint();

  // 手动改过朗读文本后，不再被自动生成覆盖（需求 6.3）
  let speakDirty = Boolean(editing);
  codeEl.addEventListener("input", () => {
    if (!speakDirty) {
      speakEl.value = codeToSpeakText(codeEl.value);
      // 自动生成的朗读文本不会触发 input 事件，音标预览需手动刷新
      refreshPhoneticHint();
    }
  });
  speakEl.addEventListener("input", () => {
    speakDirty = true;
    refreshPhoneticHint();
  });

  let playAfterSave = false;
  form.querySelector('[data-act="save-play"]')?.addEventListener("click", () => {
    playAfterSave = true;
  });
  form.querySelector('[data-act="cancel"]')?.addEventListener("click", () => handle.close());

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    errorEl.textContent = "";

    const code = codeEl.value.trim();
    if (!code) {
      errorEl.textContent = "代码写法不能为空。";
      codeEl.focus();
      return;
    }
    const speakText = speakEl.value.replace(/\s+/g, " ").trim();
    if (!speakText) {
      errorEl.textContent = "朗读文本不能为空。";
      speakEl.focus();
      return;
    }
    if (opts.isDuplicate(code)) {
      errorEl.innerHTML = "";
      const span = document.createElement("span");
      span.textContent = `「${code}」已存在。`;
      const link = document.createElement("a");
      link.textContent = "改为编辑已有词条";
      link.addEventListener("click", () => {
        handle.close();
        opts.onEditExisting(code);
      });
      errorEl.append(span, " ", link);
      return;
    }

    const result = opts.onSubmit({
      code,
      speakText,
      phonetic: phoneticEl.value,
      meaning: (form.querySelector("#f-meaning") as HTMLInputElement).value,
      category: (form.querySelector("#f-category") as HTMLInputElement).value,
      note: (form.querySelector("#f-note") as HTMLInputElement).value,
      status: (form.querySelector("#f-status") as HTMLSelectElement).value as TermStatus,
    });

    if (!result.ok) {
      errorEl.textContent = result.error;
      return;
    }
    handle.close();
    toast("已保存");
    if (playAfterSave) opts.onPlay(result.term);
  });
}

// ---------------------------------------------------------------------------
// 批量添加
// ---------------------------------------------------------------------------

export function openBulkDialog(opts: {
  existingCodes: Set<string>;
  parse: (text: string) => { valid: BulkValidItem[]; skipped: Array<{ lineNo: number; raw: string; reason: string }> };
  onImport: (items: BulkValidItem[]) => number;
}): void {
  const handle = openModal({
    title: "批量添加",
    body: `
      <div class="field">
        <label for="bulk-text">每行一条，格式：code | speakText | meaning | category（也可用 Tab 分隔；speakText 留空则自动生成）</label>
        <textarea id="bulk-text" spellcheck="false"
placeholder="SpriteFrame | sprite frame | 精灵帧 | Cocos 渲染
RigidBody2D | rigid body two D | 二维刚体 | 物理"></textarea>
      </div>
      <div id="bulk-preview"></div>
      <div class="modal-actions">
        <button type="button" class="btn" data-act="cancel">取消</button>
        <button type="button" class="btn btn-primary" data-act="import" disabled>确认导入</button>
      </div>`,
  });

  const textarea = handle.dialog.querySelector("#bulk-text") as HTMLTextAreaElement;
  const preview = handle.dialog.querySelector("#bulk-preview") as HTMLDivElement;
  const importBtn = handle.dialog.querySelector('[data-act="import"]') as HTMLButtonElement;

  let current: BulkValidItem[] = [];

  const renderPreview = () => {
    const result = opts.parse(textarea.value);
    current = result.valid;
    importBtn.disabled = current.length === 0;
    importBtn.textContent = current.length > 0 ? `确认导入 ${current.length} 条` : "确认导入";

    if (textarea.value.trim() === "") {
      preview.innerHTML = "";
      return;
    }
    const rows = current.slice(0, 500).map((v) => `
      <tr><td>${esc(v.code)}</td><td>${esc(v.speakText)}</td><td>${esc(v.meaning)}</td><td>${esc(v.category)}</td></tr>`).join("");
    const skipRows = result.skipped.map((s) => `
      <tr><td>${s.lineNo}</td><td colspan="3">${esc(s.raw)}</td><td class="skip-reason">${esc(s.reason)}</td></tr>`).join("");
    preview.innerHTML = `
      <div class="preview-summary">
        <span class="ok">将新增 ${current.length} 条</span>
        <span class="skip">将跳过 ${result.skipped.length} 条</span>
      </div>
      ${current.length > 0 ? `<table class="preview-table"><thead><tr><th>代码写法</th><th>朗读文本</th><th>含义</th><th>分类</th></tr></thead><tbody>${rows}</tbody></table>` : ""}
      ${result.skipped.length > 0 ? `<table class="preview-table"><thead><tr><th>行号</th><th colspan="3">内容</th><th>跳过原因</th></tr></thead><tbody>${skipRows}</tbody></table>` : ""}`;
  };

  textarea.addEventListener("input", renderPreview);
  renderPreview();

  handle.dialog.querySelector('[data-act="cancel"]')?.addEventListener("click", () => handle.close());
  importBtn.addEventListener("click", () => {
    if (current.length === 0) return;
    const count = opts.onImport(current);
    handle.close();
    toast(`已导入 ${count} 条词条`);
  });
}

// ---------------------------------------------------------------------------
// 导入 JSON
// ---------------------------------------------------------------------------

export interface ImportOutcome {
  mode: "merge" | "replace";
  successCount: number;
  skippedCount: number;
  failedCount: number;
  reasons: string[];
}

export function openImportDialog(opts: {
  onImport: (check: ImportCheck, mode: "merge" | "replace") => Promise<ImportOutcome>;
}): void {
  const handle = openModal({
    title: "导入词库",
    body: `
      <div class="field">
        <label for="import-file">选择导出的 JSON 文件</label>
        <input id="import-file" type="file" accept=".json,application/json" />
      </div>
      <div class="field" id="import-mode-field" hidden>
        <label>导入方式</label>
        <label class="hint"><input type="radio" name="import-mode" value="merge" checked /> 合并：按 code 去重，重复时保留本地版本</label>
        <label class="hint"><input type="radio" name="import-mode" value="replace" /> 替换：清空当前词库后导入（需二次确认）</label>
      </div>
      <div id="import-status" class="hint"></div>
      <div class="modal-actions">
        <button type="button" class="btn" data-act="cancel">关闭</button>
        <button type="button" class="btn btn-primary" data-act="go" disabled>导入</button>
      </div>`,
  });

  const fileEl = handle.dialog.querySelector("#import-file") as HTMLInputElement;
  const statusEl = handle.dialog.querySelector("#import-status") as HTMLDivElement;
  const modeField = handle.dialog.querySelector("#import-mode-field") as HTMLDivElement;
  const goBtn = handle.dialog.querySelector('[data-act="go"]') as HTMLButtonElement;

  let check: ImportCheck | null = null;

  fileEl.addEventListener("change", async () => {
    check = null;
    goBtn.disabled = true;
    modeField.hidden = true;
    const file = fileEl.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      check = validateImportFile(text);
      if (!check.ok || !check.terms) {
        statusEl.textContent = `无法导入：${check.error ?? "未知错误"}`;
        statusEl.className = "field-error";
        return;
      }
      statusEl.className = "hint";
      statusEl.textContent = `校验通过：${check.terms.length} 条词条` +
        (check.ignoredFieldCount ? `（忽略 ${check.ignoredFieldCount} 个未知字段）` : "") + "。请选择导入方式。";
      modeField.hidden = false;
      goBtn.disabled = false;
    } catch {
      statusEl.textContent = "读取文件失败，请重试。";
      statusEl.className = "field-error";
    }
  });

  handle.dialog.querySelector('[data-act="cancel"]')?.addEventListener("click", () => handle.close());

  goBtn.addEventListener("click", async () => {
    if (!check || !check.ok) return;
    const mode = (handle.dialog.querySelector('input[name="import-mode"]:checked') as HTMLInputElement)
      .value as "merge" | "replace";
    if (mode === "replace") {
      const ok = await confirmDialog({
        title: "确认替换词库",
        message: "替换会清空当前全部词条，再导入文件内容。此操作不可撤销，建议先导出备份。确定继续吗？",
        confirmLabel: "清空并导入",
        danger: true,
      });
      if (!ok) return;
    }
    const outcome = await opts.onImport(check, mode);
    statusEl.className = "hint";
    statusEl.innerHTML = "";
    const lines = [
      `导入完成（${outcome.mode === "merge" ? "合并" : "替换"}）：成功 ${outcome.successCount} 条，跳过 ${outcome.skippedCount} 条，失败 ${outcome.failedCount} 条。`,
      ...outcome.reasons,
    ];
    for (const line of lines) {
      const p = document.createElement("p");
      p.textContent = line;
      statusEl.appendChild(p);
    }
    goBtn.disabled = true;
    modeField.hidden = true;
    fileEl.value = "";
    check = null;
  });
}

// ---------------------------------------------------------------------------
// 发音设置
// ---------------------------------------------------------------------------

export interface SettingsLike {
  voiceURI: string;
  rate: number;
  slowRate: number;
  pauseBetweenTerms: number;
  showPhonetic: boolean;
}

export function openSettingsDialog(opts: {
  settings: SettingsLike;
  getVoices: () => SpeechSynthesisVoice[];
  onChange: (patch: Partial<SettingsLike>) => void;
  onPreview: () => void;
}): void {
  const handle = openModal({
    title: "发音设置",
    body: `
      <div class="field">
        <label for="s-voice">英语语音</label>
        <select id="s-voice"></select>
        <div class="hint" id="s-voice-hint"></div>
      </div>
      <div class="field">
        <label class="checkbox-label" for="s-phonetic">
          <input id="s-phonetic" type="checkbox" />
          在列表中显示音标
        </label>
        <div class="hint">音标来自内置发音词典，未收录的词可在编辑词条时手动填写。</div>
      </div>
      <div class="field">
        <label for="s-rate">正常语速 <span id="s-rate-val"></span></label>
        <input id="s-rate" type="range" min="0.6" max="1.2" step="0.05" />
      </div>
      <div class="field">
        <label for="s-slow">慢速语速 <span id="s-slow-val"></span></label>
        <input id="s-slow" type="range" min="0.4" max="0.9" step="0.05" />
      </div>
      <div class="field">
        <label for="s-pause">连续播放的词间停顿（秒） <span id="s-pause-val"></span></label>
        <input id="s-pause" type="range" min="0" max="3" step="0.1" />
      </div>
      <div class="modal-actions">
        <button type="button" class="btn" data-act="preview">试听</button>
        <button type="button" class="btn btn-primary" data-act="close">完成</button>
      </div>
      <p class="hint">发音为浏览器本地合成音，仅供参考；品牌名与引擎名以人工确认为准。</p>`,
  });

  const voiceEl = handle.dialog.querySelector("#s-voice") as HTMLSelectElement;
  const hintEl = handle.dialog.querySelector("#s-voice-hint") as HTMLDivElement;
  const rateEl = handle.dialog.querySelector("#s-rate") as HTMLInputElement;
  const slowEl = handle.dialog.querySelector("#s-slow") as HTMLInputElement;
  const pauseEl = handle.dialog.querySelector("#s-pause") as HTMLInputElement;

  rateEl.value = String(opts.settings.rate);
  slowEl.value = String(opts.settings.slowRate);
  pauseEl.value = String(opts.settings.pauseBetweenTerms);
  const phoneticToggle = handle.dialog.querySelector("#s-phonetic") as HTMLInputElement;
  phoneticToggle.checked = opts.settings.showPhonetic;
  const syncLabels = () => {
    (handle.dialog.querySelector("#s-rate-val") as HTMLElement).textContent = rateEl.value;
    (handle.dialog.querySelector("#s-slow-val") as HTMLElement).textContent = slowEl.value;
    (handle.dialog.querySelector("#s-pause-val") as HTMLElement).textContent = pauseEl.value;
  };
  syncLabels();

  const renderVoices = () => {
    const voices = opts.getVoices();
    voiceEl.innerHTML = "";
    if (voices.length === 0) {
      voiceEl.innerHTML = `<option value="">（未发现英语语音）</option>`;
      hintEl.textContent = "当前浏览器未发现英语语音。macOS 可在「系统设置 → 辅助功能 → 朗读内容 → 系统声音」中添加英语语音后重启浏览器；也可在 Chrome 地址栏打开 chrome://voices 查看已安装语音。";
      return;
    }
    for (const v of voices) {
      const opt = document.createElement("option");
      opt.value = v.voiceURI;
      opt.textContent = `${v.name}（${v.lang}）`;
      if (v.voiceURI === opts.settings.voiceURI) opt.selected = true;
      voiceEl.appendChild(opt);
    }
    if (!voices.some((v) => v.voiceURI === opts.settings.voiceURI) && opts.settings.voiceURI) {
      hintEl.textContent = "之前选择的语音已不存在，已回退到默认英语语音，请重新选择。";
    } else {
      hintEl.textContent = `共 ${voices.length} 个英语语音，已按推荐度排序；默认使用本地语音，断网也能用。`; 
    }
  };
  renderVoices();

  const onVoicesChanged = () => renderVoices();
  if ("speechSynthesis" in window) {
    window.speechSynthesis.addEventListener("voiceschanged", onVoicesChanged);
  }
  handle.dialog.addEventListener("close", () => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.removeEventListener("voiceschanged", onVoicesChanged);
    }
  });

  voiceEl.addEventListener("change", () => opts.onChange({ voiceURI: voiceEl.value }));
  phoneticToggle.addEventListener("change", () => opts.onChange({ showPhonetic: phoneticToggle.checked }));
  rateEl.addEventListener("input", syncLabels);
  slowEl.addEventListener("input", syncLabels);
  pauseEl.addEventListener("input", syncLabels);
  rateEl.addEventListener("change", () => opts.onChange({ rate: Number(rateEl.value) }));
  slowEl.addEventListener("change", () => opts.onChange({ slowRate: Number(slowEl.value) }));
  pauseEl.addEventListener("change", () => opts.onChange({ pauseBetweenTerms: Number(pauseEl.value) }));

  handle.dialog.querySelector('[data-act="preview"]')?.addEventListener("click", () => opts.onPreview());
  handle.dialog.querySelector('[data-act="close"]')?.addEventListener("click", () => handle.close());
}
