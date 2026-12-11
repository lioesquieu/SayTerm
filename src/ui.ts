/** HTML 转义：所有用户输入渲染前必须经过这里（需求 10.5） */
export function esc(s: string): string {
  return s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string
  );
}

let toastTimer: number | undefined;

/** 轻量反馈条（已保存 / 导入成功 / 错误提示） */
export function toast(message: string, type: "info" | "error" = "info"): void {
  let region = document.getElementById("toast-region");
  if (!region) {
    region = document.createElement("div");
    region.id = "toast-region";
    region.setAttribute("aria-live", "polite");
    document.body.appendChild(region);
  }
  region.innerHTML = "";
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.textContent = message;
  region.appendChild(el);

  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.remove(), type === "error" ? 6000 : 2600);
}

export interface ModalHandle {
  dialog: HTMLDialogElement;
  close: () => void;
}

/** 打开一个模态框；返回句柄用于查询内部元素和关闭 */
export function openModal(opts: {
  title: string;
  body: string;
  className?: string;
}): ModalHandle {
  const dialog = document.createElement("dialog");
  dialog.className = "modal" + (opts.className ? " " + opts.className : "");
  dialog.innerHTML = `
    <div class="modal-card">
      <header class="modal-head">
        <h2>${esc(opts.title)}</h2>
        <button type="button" class="btn btn-ghost modal-close" aria-label="关闭">关闭</button>
      </header>
      <div class="modal-body">${opts.body}</div>
    </div>`;
  document.body.appendChild(dialog);

  const close = () => {
    if (dialog.open) dialog.close();
  };
  dialog.querySelector(".modal-close")?.addEventListener("click", close);
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) close(); // 点击遮罩关闭
  });
  dialog.addEventListener("close", () => dialog.remove());
  dialog.showModal();
  return { dialog, close };
}

/** 二次确认框；resolve true 表示用户确认 */
export function confirmDialog(opts: {
  title: string;
  message: string;
  confirmLabel: string;
  danger?: boolean;
}): Promise<boolean> {
  return new Promise((resolve) => {
    const handle = openModal({
      title: opts.title,
      className: "modal-small",
      body: `
        <p class="confirm-message">${esc(opts.message)}</p>
        <div class="modal-actions">
          <button type="button" class="btn" data-act="cancel">取消</button>
          <button type="button" class="btn ${opts.danger ? "btn-danger" : "btn-primary"}" data-act="ok">${esc(opts.confirmLabel)}</button>
        </div>`,
    });
    let settled = false;
    const settle = (v: boolean) => {
      if (settled) return;
      settled = true;
      resolve(v);
    };
    handle.dialog.querySelector('[data-act="cancel"]')?.addEventListener("click", () => {
      settle(false);
      handle.close();
    });
    handle.dialog.querySelector('[data-act="ok"]')?.addEventListener("click", () => {
      settle(true);
      handle.close();
    });
    handle.dialog.addEventListener("cancel", () => settle(false)); // Esc
    handle.dialog.addEventListener("close", () => settle(false));
  });
}
