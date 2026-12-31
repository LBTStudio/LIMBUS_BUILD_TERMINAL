/* ---------------------------------------------------------------------------
   accounts-ui.js  →  @layer v66-accounts の実装側
   キャラクター単位の保存領域（js/state.js の window.LBT_accounts）を、
   ゲームのキャラクター選択画面（SINNER SELECT）のように切替・管理するUI。

   設計根拠:
     - アカウント＝キャラクターなので、一覧は「キャラクター選択」のメタファー。
       現在どのアカウントで作業中かを色・バッジ・金枠で常に視覚化する
       （アカウント切替UXの原則: visually distinguishable + active の明示）。
     - 作成・名前変更は prompt ではなくカード内インラインフォーム。
       「入力のために文脈が消える」モーダル連鎖を避ける。
     - フォーカストラップ・Esc・aria-modal は codebase の UtilitySheet /
       CommandPalette 規約に合わせる。
     - 色・余白・radius は design-system.css のトークンのみ（ハードコードなし）。
   --------------------------------------------------------------------------- */
const h = React.createElement;
const ACCOUNTS_CHANGED_EVENT = "lbt:accounts-changed";
const ACCOUNTS_OPEN_EVENT = "lbt:open-accounts";
/* ゲートでアカウントを選んだ通知。App が受けて state を差し替える。 */
const ACCOUNTS_ENTERED_EVENT = "lbt:accounts-entered";
/* 未作成アカウントのアイコン保留に使う仮ID。実アカウントIDと衝突しない。 */
const PENDING_ACCOUNT_ID = "__pending";

/* 案内役の相対時刻。絶対時刻は title で補う。 */
function relativeUpdatedAt(timestamp) {
  const ts = Number(timestamp) || 0;
  if (!ts) return "不明";
  const diff = Date.now() - ts;
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "たった今";
  if (minutes < 60) return `${minutes}分前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}時間前`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}日前`;
  const date = new Date(ts);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}
function accountMonogram(name) {
  const text = String(name || "").trim();
  return text ? Array.from(text)[0] : "?";
}
/* アイコン設定の導線を共通化する（ゲート・切替オーバーレイで共有）。
   1. ファイルを選ぶ（この時点では圧縮しない）
   2. 円形マスクのエディタで構図を決める
   3. 決定後にだけ切り抜き・圧縮して保存する
   accountId に PENDING_ACCOUNT_ID を渡すと保留扱い（未作成アカウント用）。 */
function useAccountIconEditor(onStored) {
  const [editing, setEditing] = React.useState(null);
  const startPick = (accountId) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg,image/webp";
    input.style.display = "none";
    input.onchange = () => {
      const file = input.files?.[0];
      input.remove();
      if (!file) return;
      const sourceUrl = window.LBT_iconCrop?.loadIconSource?.(file, (message) => toast(message, "assertive"));
      if (sourceUrl) setEditing({ accountId, sourceUrl });
    };
    document.body.appendChild(input);
    input.click();
  };
  const clearIcon = (accountId) => {
    if (window.LBT_accounts?.removeIcon?.(accountId)) {
      announceAccountsChanged();
      toast("アイコンを外しました");
    } else {
      toast("アイコンを外せませんでした（保存領域が使用できません）", "assertive");
    }
  };
  const applyCrop = async (result) => {
    try {
      const saved = await saveCroppedIcon(editing.accountId, editing.sourceUrl, result);
      if (saved.rejected) { toast("アイコンを保存できませんでした（制限を超えた可能性があります）", "assertive"); return; }
      if (saved.pending) {
        onStored?.({ pending: true, data: saved.data, accountId: editing.accountId });
      } else {
        toast(saved.bytes > 0 ? `アイコンを設定しました（${Math.ceil(saved.bytes / 1024)}KB）` : "アイコンを設定しました");
        onStored?.({ accountId: editing.accountId });
      }
      try { URL.revokeObjectURL(editing.sourceUrl); } catch (_) {}
      setEditing(null);
    } catch (error) {
      toast(error?.message || "アイコンを設定できませんでした", "assertive");
    }
  };
  const cancelCrop = () => {
    if (editing?.sourceUrl) {
      try { URL.revokeObjectURL(editing.sourceUrl); } catch (_) {}
    }
    setEditing(null);
  };
  const editor = editing ? h(IconCropEditor, {
    open: true,
    sourceUrl: editing.sourceUrl,
    onCancel: cancelCrop,
    onApply: applyCrop
  }) : null;
  return { startPick, clearIcon, editor };
}

/* アイコン画像が設定されていれば画像、無ければ頭文字モノグラム。
   どちらも装飾なので読み上げはせず、隣のカード名が情報を担う。 */
function AccountMark({ icon, name, className }) {
  if (icon) {
    return h("span", { className: `acct-mark ${className || ""}`.trim(), "aria-hidden": "true" },
      h("img", { className: "acct-mark-img", src: icon, alt: "", width: 44, height: 44 })
    );
  }
  return h("span", { className: `acct-mark ${className || ""}`.trim(), "aria-hidden": "true" }, accountMonogram(name));
}
function readAccountInfo() {
  const list = window.LBT_accounts?.list?.() || { accounts: [], activeId: null };
  const icons = window.LBT_accounts?.icons?.() || {};
  const trash = window.LBT_accounts?.getTrash?.() || null;
  return { accounts: list.accounts || [], activeId: list.activeId || null, icons, trash };
}
function backupKindLabel(kind) {
  return {
    accountBackup: "上書き前の退避",
    accountCorrupt: "壊れたデータの退避",
    accountTrash: "削除済みアカウント（ごみ箱）",
    legacyBackup: "移行時のバックアップ",
    legacyCorrupt: "壊れた旧形式データ",
    legacy: "旧方式の保存データ"
  }[kind] || "バックアップ";
}
function readBackupRecords() {
  try { return window.LBT_accounts?.listBackups?.() || []; } catch (_) { return []; }
}
function announceAccountsChanged() {
  window.dispatchEvent(new CustomEvent(ACCOUNTS_CHANGED_EVENT));
}
/* アイコン画像の保存。エディタで決めた構図を、指定サイズへ切り抜いて
   圧縮した dataURI を保存する。PENDING_ACCOUNT_ID は未作成アカウント用の
   保留（索引に存在しないため、作成後に適用する）。 */
async function saveCroppedIcon(accountId, sourceUrl, transform) {
  const result = await window.LBT_iconCrop?.cropToIconDataUrl?.(sourceUrl, transform);
  if (!result?.data) throw new Error("画像を圧縮できませんでした");
  if (accountId === PENDING_ACCOUNT_ID) return { pending: true, data: result.data, bytes: result.bytes || 0 };
  if (!window.LBT_accounts?.setIcon?.(accountId, result.data)) {
    return { rejected: true };
  }
  announceAccountsChanged();
  return { bytes: result.bytes || 0 };
}
function prefersReducedMotion() {
  return !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
}

/* 現在のアカウントを1件ぶん表示する小さな部品。topbar chip と設定エントリで共有。 */
const AccountChip = () => {
  const [info, setInfo] = React.useState(readAccountInfo);
  React.useEffect(() => {
    const onChange = () => setInfo(readAccountInfo());
    window.addEventListener(ACCOUNTS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(ACCOUNTS_CHANGED_EVENT, onChange);
  }, []);
  const active = info.accounts.find((entry) => entry.id === info.activeId);
  const label = active?.name || "アカウント";
  const activeIcon = info.icons?.[info.activeId] || "";
  return h("button", {
    type: "button",
    className: "acct-chip",
    onClick: () => window.dispatchEvent(new CustomEvent(ACCOUNTS_OPEN_EVENT)),
    "aria-haspopup": "dialog",
    title: `アカウント: ${label}（${info.accounts.length}件）— 切替・管理を開く`
  },
    activeIcon
      ? h("span", { className: "acct-chip-mark", "aria-hidden": "true" }, h("img", { className: "acct-chip-img", src: activeIcon, alt: "" }))
      : h("span", { className: "acct-chip-mark", "aria-hidden": "true" }, accountMonogram(label)),
    h("span", { className: "acct-chip-name" }, label),
    h("span", { className: "acct-chip-count", "aria-hidden": "true" }, String(info.accounts.length)),
    h("span", { className: "acct-chip-arrow", "aria-hidden": "true" }, "▾")
  );
};

/* LP・欠片・抽出チケットの残高。どの画面でも見えるように topbar に常設する。
   .topbar-actions の中に入れると ≤640px と横向きで display:none に
   なるため、.topbar の直接子として置く。 */
const BalanceChip = ({ state, onClick }) => {
  const results = Array.isArray(state.results) ? state.results : [];
  const entries = Array.isArray(state.entries) ? state.entries : [];
  const balance = window.LBT_computeLedgerBalance
    ? window.LBT_computeLedgerBalance(results, entries)
    : { lp: 0, shards: 0 };
  /* チケットは種別・パック別で何枚あるかが違うため、総数で出す。
     内訳は title に載せる。 */
  const tickets = window.LBT_computeTicketBalance
    ? window.LBT_computeTicketBalance(results, entries)
    : { persona: 0, ego: 0, choice: 0, pack: {} };
  const num = (value) => Number(value || 0).toLocaleString("ja-JP");
  const ticketTotal = ["persona", "ego", "choice"].reduce((n, k) => n + (Number(tickets[k]) || 0), 0)
    + Object.values(tickets.pack || {}).reduce((n, v) => n + (Number(v) || 0), 0);
  const ticketBreakdown = [
    `人格 ${num(tickets.persona)}`, `E.G.O ${num(tickets.ego)}`, `選択 ${num(tickets.choice)}`,
    ...Object.entries(tickets.pack || {}).map(([name, n]) => `${name} ${num(n)}`)
  ].join(" / ");
  const ticketTitle = ticketTotal > 0 ? `、抽出チケット ${num(ticketTotal)}枚（${ticketBreakdown}）` : "";
  /* 視覚にも 0 枚を出しているため、aria からも落とさない。
     内訳は 1 枚以上あるときだけ添える（0 個の項目を列挙しても情報にならない）。 */
  const ticketAria = ticketTotal > 0 ? `、抽出チケット ${num(ticketTotal)}枚` : "、抽出チケット 0枚";
  return h("button", {
    type: "button",
    className: "topbar-balance",
    onClick,
    title: `残高 — LP ${num(balance.lp)} / 欠片 ${num(balance.shards)}${ticketTitle}。リザルトを開く`
  },
    h("span", { className: "topbar-balance-item" },
      h("span", { className: "topbar-balance-num" }, num(balance.lp)),
      h("span", { className: "topbar-balance-unit" }, "LP")),
    h("span", { className: "topbar-balance-sep", "aria-hidden": "true" }, "/"),
    h("span", { className: "topbar-balance-item" },
      h("span", { className: "topbar-balance-num" }, num(balance.shards)),
      h("span", { className: "topbar-balance-unit" }, "欠片")),
    /* 0 枚でも枠は残す。「持っていない」と「0 枚」は別だから。 */
    h("span", { className: "topbar-balance-sep", "aria-hidden": "true" }, "/"),
    h("span", { className: "topbar-balance-item" },
      h("span", { className: "topbar-balance-num" }, num(ticketTotal)),
      h("span", { className: "topbar-balance-unit" }, "枚")),
    h("span", { style: { position: "absolute", width: "1px", height: "1px", padding: 0, margin: "-1px", overflow: "hidden", clipPath: "inset(50%)", whiteSpace: "nowrap", border: 0 } },
      `残高${ticketAria}。リザルトを開く`)
  );
};

/* 設定セクション用の現在アカウント要約 + 切替への導線。 */
const AccountSummary = () => {
  const [info, setInfo] = React.useState(readAccountInfo);
  React.useEffect(() => {
    const onChange = () => setInfo(readAccountInfo());
    window.addEventListener(ACCOUNTS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(ACCOUNTS_CHANGED_EVENT, onChange);
  }, []);
  const active = info.accounts.find((entry) => entry.id === info.activeId);
  const unavailable = !info.accounts.length;
  return h("div", { className: "acct-summary" },
    h("div", { className: "acct-summary-main" },
      h(AccountMark, { icon: info.icons?.[info.activeId], name: active?.name, className: "acct-summary-mark" }),
      h("div", { className: "acct-summary-text" },
        h("strong", null, unavailable ? "アカウントを読み込めませんでした" : active?.name),
        h("span", null, unavailable
          ? "端末内への保存が有効なブラウザで開いてください。"
          : [active?.purpose ? `用途: ${active.purpose}` : "用途タグなし", `最終更新 ${relativeUpdatedAt(active?.updatedAt)}`, `${info.accounts.length}件の保存領域`].join("・"))
      )
    )
  );
};

/* 取り込みは 1 手で適用する。ADD_RESULT と ADD_ENTRY の紐付けは
   reducer（APPLY_IMPORT_BATCH）が解決するので、UNDO 1 回で全部戻る。
   状態の所在は App なので、ここはイベントを投げるだけ。 */
function applyGarasumadoImport(result) {
  const actions = (result && (result.actions || result.rosterActions)) || [];
  if (!actions.length) { toast("取り込むものが選ばれていません"); return; }
  window.dispatchEvent(new CustomEvent("lbt:apply-import", {
    detail: { actions, skipped: (result && result.skipped) || [] }
  }));
}

const AccountCard = ({ entry, index, active, editing, selecting = false, draft, setDraft, icon, onSelect, onEdit, onRemove, onSave, onCancel, onPickIcon, onClearIcon, canRemove, onImport, existingResults = [] }) => {
  const onDraftKeyDown = (save) => (event) => {
    if (event.key === "Enter") { event.preventDefault(); save(); }
    if (event.key === "Escape") { event.preventDefault(); onCancel(); }
  };
  /* 硝子窓からの取り込み。URL を貼って内容を読み込み、何を入れるかを選ぶ面。
     編集中だけ出す。保存パネルを開く前に「取り込むもの」を決める流れ。 */
  const [importOpen, setImportOpen] = React.useState(false);
  React.useEffect(() => { if (!editing) setImportOpen(false); }, [editing]);

  if (editing) {
    return h("div", { className: `acct-card acct-card--form${importOpen ? " acct-card--import-open" : ""}`, style: { "--i": index }, "data-account-id": entry.id },
      h("span", { className: "acct-form-kicker" }, "編集中"),
      h("label", { className: "acct-field" }, h("span", null, "キャラクター名"), h("input", {
        className: "input", value: draft.name, autoFocus: true, maxLength: 40,
        onChange: (event) => setDraft({ ...draft, name: event.target.value }),
        onKeyDown: onDraftKeyDown(onSave)
      })),
      h("details", { className: "acct-optional-settings" },
        h("summary", null, "用途タグ・アイコン（任意）"),
        h("div", { className: "acct-optional-settings-body" },
          h("label", { className: "acct-field" }, h("span", null, "用途タグ"), h("input", {
            className: "input", value: draft.purpose, maxLength: 40, placeholder: "本番 / 検証 / 配布",
            onChange: (event) => setDraft({ ...draft, purpose: event.target.value }),
            onKeyDown: onDraftKeyDown(onSave)
          })),
          h("div", { className: "acct-icon-row" },
            h("span", { className: "acct-icon-row-label" }, "アイコン"),
            h(AccountMark, { icon, name: draft.name || entry.name }),
            h("div", { className: "acct-icon-row-actions" },
              h("button", { type: "button", className: "acct-upload-btn", onClick: onPickIcon }, "画像を選択"),
              icon ? h("button", { type: "button", className: "acct-upload-btn is-clear", onClick: onClearIcon, title: "アイコンを外して頭文字に戻す" }, "解除") : null,
            ),
            h("p", { className: "acct-icon-row-note" }, "PNG・JPEG・WebPを自動で圧縮して端末内に保存します（最大24KB・正方形に中央切り抜き）。")
          )
        )
      ),
      h("section", { className: "acct-gara-row", "aria-label": "硝子窓の共有URL取り込み" },
        h("div", { className: "acct-gara-copy" },
          h("span", { className: "acct-gara-title" }, "硝子窓の共有データ"),
          h("p", { className: "acct-gara-note" }, "共有URLから所持品や購入履歴などを読み込み、反映前に内容を確認できます。")
        ),
        h("button", {
          type: "button",
          className: `acct-import-toggle${importOpen ? " is-open" : ""}`,
          "aria-expanded": importOpen,
          "aria-controls": `acct-import-panel-${entry.id}`,
          onClick: () => setImportOpen((v) => !v)
        },
          h(Icon, { name: "link", size: 16 }),
          h("span", null, importOpen ? "取り込みを閉じる" : "共有URLから取り込む"),
          h(Icon, { name: importOpen ? "chevron-up" : "chevron-down", size: 14 })
        )
      ),
      importOpen ? h("div", { className: "acct-gara-body", id: `acct-import-panel-${entry.id}`, role: "region", "aria-label": "共有URLの取り込み" },
        h(window.GarasumadoImportPanel, {
          existingResults,
          onClose: () => setImportOpen(false),
          onApply: (result) => {
            onImport?.(result);
            setImportOpen(false);
          }
        })
      ) : null,
      h("div", { className: "acct-form-actions" },
        h(Button, { size: "sm", variant: "primary", icon: "check", onClick: onSave }, "保存"),
        h(Button, { size: "sm", variant: "ghost", onClick: onCancel }, "キャンセル")
      )
    );
  }
  const cardLabel = `アカウント「${entry.name}」へ切替（${entry.purpose ? `用途 ${entry.purpose}・` : ""}最終更新 ${relativeUpdatedAt(entry.updatedAt)}）`;
  return h("div", { className: `acct-card${active ? " is-active" : ""}${selecting ? " is-selecting" : ""}`, style: { "--i": index }, "data-account-id": entry.id },
    active ? null : h("button", { type: "button", className: "acct-card-hit", onClick: onSelect, "aria-label": cardLabel, title: `${entry.name} を開く` }),
    h("div", { className: "acct-card-body" },
      h(AccountMark, { icon, name: entry.name }),
      h("span", { className: "acct-name" }, entry.name),
      entry.purpose ? h("span", { className: "acct-purpose" }, entry.purpose) : null,
      h("span", { className: "acct-meta" }, `最終更新 ${relativeUpdatedAt(entry.updatedAt)}`)
    ),
    active ? h("span", { className: "acct-badge" }, h(Icon, { name: "check", size: 10 }), "使用中") : null,
    h("div", { className: "acct-card-actions" },
      h("button", { type: "button", className: "acct-icon-btn acct-edit-btn", onClick: onEdit, title: "名前と用途を編集", "aria-label": `${entry.name} の名前と用途を編集` }, h(Icon, { name: "edit", size: 12 }), h("span", null, "編集")),
      canRemove ? h("button", { type: "button", className: "acct-icon-btn is-danger", onClick: onRemove, title: "このアカウントを削除", "aria-label": `${entry.name} を削除` }, h(Icon, { name: "trash", size: 12 })) : null
    )
  );
};

const AccountSwitcher = ({ open, onClose, initialEditId, existingResults = [], onBeforeSwitch }) => {
  const panelRef = React.useRef(null);
  const returnFocusRef = React.useRef(null);

  const [info, setInfo] = React.useState(readAccountInfo);
  const [editingId, setEditingId] = React.useState(null);
  const [creating, setCreating] = React.useState(false);
  const [draft, setDraft] = React.useState({ name: "", purpose: "" });

  const [pendingIcon, setPendingIcon] = React.useState("");
  const [closing, setClosing] = React.useState(false);
  const [selectingId, setSelectingId] = React.useState(null);
  const closeTimer = React.useRef(null);
  const selectionTimer = React.useRef(null);
  const switchInFlightRef = React.useRef(false);

  React.useEffect(() => {
    if (!open) {
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
      setEditingId(null);
      setCreating(false);
      setClosing(false);
      const trigger = returnFocusRef.current;
      returnFocusRef.current = null;
      if (trigger) {
        window.requestAnimationFrame(() => {
          // The first-run gate can be re-rendered while the modal is open.
          // Prefer the original node, but fall back to its stable ID if React
          // replaced it before the overlay finished closing.
          const target = trigger.element?.isConnected
            ? trigger.element
            : (trigger.id ? document.getElementById(trigger.id) : null);
          if (target?.isConnected && typeof target.focus === "function") {
            target.focus({ preventScroll: true });
          }
        });
      }
    } else {
      // Capture the opening control before the focus trap moves focus into the modal.
      const active = document.activeElement;
      returnFocusRef.current = {
        element: active && active !== document.body ? active : null,
        id: initialEditId ? `acct-gate-edit-${initialEditId}` : null
      };
      // Re-opening during an exit animation must cancel the old close callback.
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
      setClosing(false);
    }
    const onChange = () => setInfo(readAccountInfo());
    window.addEventListener(ACCOUNTS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(ACCOUNTS_CHANGED_EVENT, onChange);
  }, [open]);

  /* 起動時ゲートの「編集」から来た場合は、一覧を挟まず対象アカウントの編集フォームを直接開く。 */
  React.useEffect(() => {
    if (!open || !initialEditId) return;
    const entry = readAccountInfo().accounts.find((account) => account.id === initialEditId);
    if (!entry) return;
    setCreating(false);
    setEditingId(entry.id);
    setDraft({ name: entry.name, purpose: entry.purpose || "" });
    setPendingIcon("");
  }, [open, initialEditId]);

  const requestClose = React.useCallback(() => {
    // Ignore duplicate backdrop / Escape / close-button events during the exit.
    if (closeTimer.current !== null) return;
    if (prefersReducedMotion()) { onClose(); return; }
    setClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setClosing(false);
      onClose();
    }, 180);
  }, [onClose]);
  React.useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    if (selectionTimer.current !== null) window.clearTimeout(selectionTimer.current);
    closeTimer.current = null;
    selectionTimer.current = null;
  }, []);

  /* フォーカストラップ + Esc。UtilitySheet と同じ規約。 */
  React.useEffect(() => {
    if (!open) return;
    const focusables = () => Array.from(panelRef.current?.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select, textarea') || []).filter((node) => node.getClientRects().length > 0);
    const frame = requestAnimationFrame(() => focusables()[0]?.focus());
    const onKeyDown = (event) => {
      if (event.key === "Escape") { event.preventDefault(); requestClose(); return; }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { cancelAnimationFrame(frame); window.removeEventListener("keydown", onKeyDown); };
  }, [open, requestClose]);

  /* アイコンは「選ぶ → 円形エディタで構図を決める → 決定後に圧縮して保存」。
     Hook は早期 return より前に置く。後ろに置くと開閉で Hook 数が変わり、
     React が "Rendered more hooks than during the previous render" (#310) で
     落ちて topbar ごと消える。cancelForm は通常の関数なので参照は遅延してよい。 */
  const iconEditor = useAccountIconEditor((stored) => {
    if (stored.pending) setPendingIcon(stored.data);
    else cancelFormRef.current?.();
  });
  const cancelFormRef = React.useRef(null);

  if (!open) return null;

  const total = info.accounts.length;
  const startEdit = (entry) => {
    setSelectingId(null);
    setCreating(false);
    setEditingId(entry.id);
    setDraft({ name: entry.name, purpose: entry.purpose || "" });
  };
  const cancelForm = () => {
    const restoreId = editingId;
    const restoreAdd = creating;
    setEditingId(null);
    setCreating(false);
    setDraft({ name: "", purpose: "" });
    setPendingIcon("");
    // The editing card is replaced by a fresh card node. Return keyboard focus
    // to its edit action (or the add card) only after React has committed it.
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const card = restoreId
        ? Array.from(panel.querySelectorAll(".acct-card[data-account-id]"))
          .find((node) => node.dataset.accountId === restoreId)
        : null;
      const target = card?.querySelector(".acct-edit-btn")
        || (restoreAdd ? panel.querySelector(".acct-card--add") : null);
      target?.focus({ preventScroll: true });
    }));
  };
  cancelFormRef.current = cancelForm;
  const requiredName = () => {
    if (!draft.name.trim()) { toast("キャラクター名を入力してください", "assertive"); return false; }
    return true;
  };
  const ensureCurrentAccountSaved = async () => {
    if (typeof onBeforeSwitch !== "function") return true;
    try {
      if (await onBeforeSwitch() === true) return true;
    } catch (_) {}
    toast("現在のキャラクターを保存できなかったため、切替を中止しました。保存状態を確認してから再試行してください。", "assertive");
    return false;
  };
  const saveEdit = async () => {
    if (!requiredName()) return;
    const updated = window.LBT_accounts?.updateAsync
      ? await window.LBT_accounts.updateAsync(editingId, { name: draft.name.trim(), purpose: draft.purpose.trim() })
      : window.LBT_accounts?.update?.(editingId, { name: draft.name.trim(), purpose: draft.purpose.trim() });
    if (!updated) {
      toast("アカウントを更新できませんでした（保存領域が使用できません）", "assertive");
      return;
    }
    cancelForm();
    announceAccountsChanged();
    toast("アカウントを更新しました");
  };
  const saveCreate = async () => {
    if (!requiredName() || switchInFlightRef.current || selectionTimer.current !== null) return;
    switchInFlightRef.current = true;
    if (!(await ensureCurrentAccountSaved())) { switchInFlightRef.current = false; return; }
    let created = null;
    try {
      created = window.LBT_accounts?.createAsync
        ? await window.LBT_accounts.createAsync(draft.name.trim(), draft.purpose.trim())
        : window.LBT_accounts?.create?.(draft.name.trim(), draft.purpose.trim());
    } catch (_) {}
    if (!created) {
      switchInFlightRef.current = false;
      toast("アカウントを作成できませんでした（保存領域が使用できません）", "assertive");
      return;
    }
    const iconSaved = !pendingIcon || window.LBT_accounts?.setIcon?.(created.id, pendingIcon) === true;
    cancelForm();
    announceAccountsChanged();
    if (!iconSaved) {
      switchInFlightRef.current = false;
      toast("アカウントは作成されましたが、アイコンを保存できませんでした。後から設定できます。", "assertive");
      return;
    }
    let switched = false;
    try {
      switched = window.LBT_accounts?.switchAsync
        ? await window.LBT_accounts.switchAsync(created.id)
        : window.LBT_accounts?.switch?.(created.id);
    } catch (_) {}
    if (switched) {
      switchInFlightRef.current = false;
      announceAccountsChanged();
      window.dispatchEvent(new CustomEvent(ACCOUNTS_ENTERED_EVENT, { detail: { id: created.id } }));
    } else {
      switchInFlightRef.current = false;
      toast("アカウントは作成されましたが、切替に失敗しました。一覧から選択してください。", "assertive");
    }
  };
  const doSelect = async (id) => {
    if (selectionTimer.current !== null || switchInFlightRef.current) return;
    switchInFlightRef.current = true;
    if (!(await ensureCurrentAccountSaved())) { switchInFlightRef.current = false; return; }
    let switched = false;
    try {
      switched = window.LBT_accounts?.switchAsync
        ? await window.LBT_accounts.switchAsync(id)
        : window.LBT_accounts?.switch?.(id);
    } catch (_) {}
    if (!switched) {
      switchInFlightRef.current = false;
      toast("アカウントを切替できませんでした", "assertive");
      return;
    }
    // Keep the current workspace mounted; App reloads only the selected account's data.
    setSelectingId(id);
    announceAccountsChanged();
    selectionTimer.current = window.setTimeout(() => {
      selectionTimer.current = null;
      switchInFlightRef.current = false;
      window.dispatchEvent(new CustomEvent(ACCOUNTS_ENTERED_EVENT, { detail: { id } }));
    }, prefersReducedMotion() ? 0 : 180);
  };
  const doRemove = async (entry) => {
    if (!confirm(`アカウント「${entry.name}」を削除しますか？\\n削除後も直近1件だけ「元に戻す」ができます（次の削除で古いごみ箱は完全に消えます）。\\n他のアカウントと旧データのバックアップには影響しません。`)) return;
    if (switchInFlightRef.current || selectionTimer.current !== null) return;

    const currentAccountId = window.__LBT_BOOT_ACCOUNT_ID || info.activeId;
    const removingCurrent = entry.id === currentAccountId;
    switchInFlightRef.current = true;
    /* 使用中のキャラクターを削除する場合は、pagehide に頼らず先に保存する。
       それ以外のキャラクターを削除しても、現在の作業データには触れない。 */
    if (removingCurrent && !(await ensureCurrentAccountSaved())) {
      switchInFlightRef.current = false;
      return;
    }

    let deleted = false;
    try {
      deleted = window.LBT_accounts?.deleteAsync
        ? await window.LBT_accounts.deleteAsync(entry.id)
        : window.LBT_accounts?.delete?.(entry.id);
    } catch (_) {}
    switchInFlightRef.current = false;

    if (!deleted) {
      if (info.accounts.length <= 1) toast("最後のアカウントは削除できません", "assertive");
      else toast("アカウントを削除できませんでした（別タブの保存中、または保存領域の問題）", "assertive");
      return;
    }

    const nextActiveId = window.LBT_accounts?.getActiveId?.() || null;
    announceAccountsChanged();
    if (nextActiveId && nextActiveId !== currentAccountId) {
      /* 使用中のキャラクターを削除したときだけ、残ったキャラクターの
         データへその場で差し替える。非選択キャラクターの削除では画面を維持する。 */
      window.dispatchEvent(new CustomEvent(ACCOUNTS_ENTERED_EVENT, { detail: { id: nextActiveId } }));
      toast("キャラクターを削除し、残ったキャラクターへ切り替えました");
      return;
    }
    toast("キャラクターを削除しました。ごみ箱から復元できます。");
  };
  /* 削除のごみ箱。直近1件だけ元に戻せる（state.js のソフト削除）。 */
  const doUndoDelete = async () => {
    const restored = window.LBT_accounts?.undoDeleteAsync
      ? await window.LBT_accounts.undoDeleteAsync()
      : window.LBT_accounts?.undoDelete?.();
    if (!restored) {
      toast("元に戻せませんでした。ごみ箱の内容は保持されています。", "assertive");
      return;
    }
    announceAccountsChanged();
    toast("削除を取り消しました。アカウント一覧に戻っています。");
  };
  const doPurgeTrash = async () => {
    const meta = info.trash;
    if (!meta) return;
    if (!confirm(`ごみ箱のアカウント「${meta.name}」を完全に削除しますか？\nこの操作は取り消せません。`)) return;
    const purged = window.LBT_accounts?.purgeTrashAsync
      ? await window.LBT_accounts.purgeTrashAsync()
      : window.LBT_accounts?.purgeTrash?.();
    if (purged) {
      announceAccountsChanged();
      toast("ごみ箱を空にしました");
    } else {
      toast("完全に削除できませんでした（別タブの処理中、または保存領域の問題）", "assertive");
    }
  };

  return h("div", {
    className: `acct-overlay${closing ? " is-closing" : ""}`,
    onClick: (event) => { if (event.target === event.currentTarget) requestClose(); }
  },
    h("section", { ref: panelRef, className: `acct-panel${editingId || creating ? " is-editing" : ""}`, role: "dialog", "aria-modal": "true", "aria-labelledby": "acct-panel-title" },
      h("div", { className: "acct-panel-head" },
        h("div", null,
          h("div", { className: "acct-kicker", id: "acct-panel-title" }, editingId ? "キャラクターを編集" : creating ? "キャラクターを追加" : "キャラクターを切り替える"),
          h("p", { className: "acct-lead" }, editingId ? "名前を変更できます。用途タグ・アイコンは必要な場合だけ設定します。" : creating ? "名前だけで作成できます。用途タグ・アイコンは後から設定できます。" : "選んだキャラクターのビルド・所持品・リザルトが開きます。新しいキャラクターもここから追加できます。")
        ),
        h("button", { type: "button", className: "acct-close", onClick: requestClose, title: "閉じる (Esc)", "aria-label": "アカウント切替を閉じる" }, h(Icon, { name: "x", size: 16 }))
      ),
      h("div", { className: "acct-panel-layout" },
        h("div", { className: "acct-panel-accounts" },
      total === 0 ? h("div", { className: "acct-empty" }, "端末内への保存が有効なブラウザで開いてください。") : null,
      total > 0 ? h("div", { className: "acct-grid acct-grid--manager" + (editingId || creating ? " is-editing" : "") },
        info.accounts.map((entry, index) => h(AccountCard, {
          key: entry.id,
          entry,
          index,
          active: entry.id === info.activeId,
          editing: editingId === entry.id,
          selecting: selectingId === entry.id,
          draft,
          setDraft,
          icon: info.icons?.[entry.id] || "",
          onSelect: () => doSelect(entry.id),
          onEdit: () => startEdit(entry),
          onRemove: () => doRemove(entry),
          onSave: saveEdit,
          onCancel: cancelForm,
          onPickIcon: () => iconEditor.startPick(entry.id),
          onClearIcon: () => iconEditor.clearIcon(entry.id),
          canRemove: total > 1,
          existingResults,
          onImport: (result) => applyGarasumadoImport(result)
        })),
        creating ? h("div", { className: "acct-card acct-card--form", style: { "--i": total } },
          h("span", { className: "acct-form-kicker" }, "新しいキャラクター"),
          h("label", { className: "acct-field acct-primary-name-field" }, h("span", null, "キャラクター名"), h("input", {
            className: "input", value: draft.name, autoFocus: true, maxLength: 40, placeholder: "キャラクター名",
            onChange: (event) => setDraft({ ...draft, name: event.target.value }),
            onKeyDown: (event) => { if (event.key === "Enter") { event.preventDefault(); saveCreate(); } if (event.key === "Escape") { event.preventDefault(); cancelForm(); } }
          })),
          h("details", { className: "acct-optional-settings" },
            h("summary", null, "用途タグ・アイコン（任意）"),
            h("div", { className: "acct-optional-settings-body" },
              h("label", { className: "acct-field" }, h("span", null, "用途タグ"), h("input", {
                className: "input", value: draft.purpose, maxLength: 40, placeholder: "本番 / 検証 / 配布",
                onChange: (event) => setDraft({ ...draft, purpose: event.target.value }),
                onKeyDown: (event) => { if (event.key === "Enter") { event.preventDefault(); saveCreate(); } if (event.key === "Escape") { event.preventDefault(); cancelForm(); } }
              })),
              h("div", { className: "acct-icon-row" },
                h("span", { className: "acct-icon-row-label" }, "アイコン"),
                h(AccountMark, { icon: pendingIcon, name: draft.name }),
                h("div", { className: "acct-icon-row-actions" },
                  h("button", { type: "button", className: "acct-upload-btn", onClick: () => iconEditor.startPick(PENDING_ACCOUNT_ID) }, "画像を選択"),
                  pendingIcon ? h("button", { type: "button", className: "acct-upload-btn is-clear", onClick: () => setPendingIcon("") }, "解除") : null
                ),
                h("p", { className: "acct-icon-row-note" }, "アイコン画像は後からでも設定できます。")
              )
            )
          ),
          h("div", { className: "acct-form-actions" },
            h(Button, { size: "sm", variant: "primary", icon: "plus", onClick: saveCreate }, "作成して切替"),
            h(Button, { size: "sm", variant: "ghost", onClick: cancelForm }, "キャンセル")
          )
        ) : null,
        !creating ? h("button", {
          type: "button",
          className: "acct-card acct-card--add",
          style: { "--i": total },
          onClick: () => { setSelectingId(null); setEditingId(null); setCreating(true); setDraft({ name: "", purpose: "" }); }
        },
          h("span", { className: "acct-add-plus", "aria-hidden": "true" }, "+"),
          h("span", null, "キャラクターを追加")
        ) : null
      ) : null,
              ),
        total > 0 ? h("aside", { className: "acct-panel-cloud", "aria-label": "オンライン保全・復元" },
          h(window.LBTCloudBackupPanel || "div", { compact: true })
        ) : null
      ),
      info.trash ? h("div", { className: "acct-trash-strip", role: "status" },
        h("span", { className: "acct-trash-label" },
          `ごみ箱: 「${info.trash.name}」を削除済み（直近1件のみ保持）`),
        h("span", { className: "acct-trash-actions" },
          h("button", { type: "button", className: "acct-upload-btn", onClick: doUndoDelete }, "元に戻す"),
          h("button", { type: "button", className: "acct-upload-btn is-clear", onClick: doPurgeTrash }, "完全に削除")
        )
      ) : null,
      h("footer", { className: "acct-panel-foot" },
        h("span", null, total > 0 ? `${total}件のアカウント・この端末内に保存` : "保存領域なし"),
        h("span", { className: "acct-foot-note" }, "切替・作成で他のアカウントは書き換わりません。初回移行時の旧データはバックアップとして残ります。")
      ),
      iconEditor.editor
    )
  );
};
Object.assign(window, { AccountSwitcher, AccountChip, AccountSummary, BalanceChip, ACCOUNTS_CHANGED_EVENT, ACCOUNTS_OPEN_EVENT });

/* 削除直後の Undo 案内。リロードで消える toast を、起動後に一度だけ再表示する
   （2026-12-09 ユーザビリティレビュー F1: ごみ箱帯はスイッチャーを開かないと
   見えないため、削除の事実と Undo の入口を起動直後に届ける）。 */
try {
  const deletedName = sessionStorage.getItem("lbt_deleted_account_name");
  if (deletedName) {
    sessionStorage.removeItem("lbt_deleted_account_name");
    window.setTimeout(() => {
      toast(`「${deletedName}」を削除しました。元に戻すにはアカウント切替のごみ箱から`, "assertive");
    }, 900);
  }
} catch (_) {}

/* ---------------------------------------------------------------------------
   AccountGate — アクセス時のアカウント選択ゲート。

   ページを開いたら最初にこの画面を出し、アカウントを選んでから本体へ入る。
   本体（編集中のビルド）は「どのアカウントのデータか」が決まるまで描画しない。
   これにより、前回の作業状態が別アカウントの画面へ一瞬でも漏れない。

   対象:
     - 選択済みアカウントが無い（初回アクセス・全削除後）
     - アカウントが2件以上ある場合の毎回確認
     1件のみの場合は選ぶ余地が無いので自動で抜ける（gate 不要）。
--------------------------------------------------------------------------- */
const AccountGate = ({ onEditAccount }) => {

  const [info, setInfo] = React.useState(readAccountInfo);
  const [backups, setBackups] = React.useState(readBackupRecords);
  const [creating, setCreating] = React.useState(false);
  const [draft, setDraft] = React.useState({ name: "", purpose: "" });
  const [pendingIcon, setPendingIcon] = React.useState("");
  const [selectingId, setSelectingId] = React.useState(null);
  const selectionTimer = React.useRef(null);


  React.useEffect(() => {
    const onChange = () => { setInfo(readAccountInfo()); setBackups(readBackupRecords()); };
    window.addEventListener(ACCOUNTS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(ACCOUNTS_CHANGED_EVENT, onChange);
  }, []);
  React.useEffect(() => () => {
    if (selectionTimer.current !== null) window.clearTimeout(selectionTimer.current);
    selectionTimer.current = null;
  }, []);

  /* 選んだアカウントで開く。通常の一覧と同じ押下感を表示してから、
     App へ通知し、そのアカウントの保存領域へ切り替える。 */
  const choose = async (id) => {
    if (selectionTimer.current !== null) return;
    const switched = window.LBT_accounts?.switchAsync
      ? await window.LBT_accounts.switchAsync(id)
      : window.LBT_accounts?.switch?.(id);
    if (!switched) {
      toast("アカウントを読み出せませんでした", "assertive");
      return;
    }
    setSelectingId(id);
    selectionTimer.current = window.setTimeout(() => {
      selectionTimer.current = null;
      window.dispatchEvent(new CustomEvent(ACCOUNTS_ENTERED_EVENT, { detail: { id } }));
    }, prefersReducedMotion() ? 0 : 180);
  };
  /* 退避しておいた保存データをアカウントへ戻す。戻す前の現在の本体は
     state 側で退避してから置き換える。 */
  const restore = async (entry) => {
    const result = window.LBT_accounts?.restoreBackupAsync
      ? await window.LBT_accounts.restoreBackupAsync(entry.key)
      : window.LBT_accounts?.restoreBackup?.(entry.key);
    if (!result?.accountId) { toast("バックアップから復旧できませんでした。原本は残しています。", "assertive"); return; }
    toast("バックアップから復旧しました");
    choose(result.accountId);
  };
  /* アイコンは「選ぶ → 円形エディタで構図を決める → 決定後に圧縮して保存」。 */
  const iconEditor = useAccountIconEditor((stored) => {
    if (stored.pending) setPendingIcon(stored.data);
  });
  const create = async () => {
    if (!draft.name.trim()) { toast("キャラクター名を入力してください", "assertive"); return; }
    const created = window.LBT_accounts?.createAsync
      ? await window.LBT_accounts.createAsync(draft.name.trim(), draft.purpose.trim())
      : window.LBT_accounts?.create?.(draft.name.trim(), draft.purpose.trim());
    if (!created) { toast("アカウントを作成できませんでした（保存領域が使用できません）", "assertive"); return; }
    if (pendingIcon) window.LBT_accounts?.setIcon?.(created.id, pendingIcon);
    const switched = window.LBT_accounts?.switchAsync
      ? await window.LBT_accounts.switchAsync(created.id)
      : window.LBT_accounts?.switch?.(created.id);
    if (!switched) { toast("アカウントを作成しました。一覧から選び直してください", "assertive"); return; }
    window.dispatchEvent(new CustomEvent(ACCOUNTS_ENTERED_EVENT, { detail: { id: created.id } }));
  };

  const accounts = info.accounts;
  /* ゲート表示時は最初の操作へキーボードで直接届くようにする
     （2026-12-09 ユーザビリティレビュー F5: 表示直後の activeElement が BODY）。
     初回（0件）は作成ボタン、選択ゲートは先頭カードの「このキャラで開く」。 */
  const gateCreateRef = React.useRef(null);
  React.useEffect(() => {
    if (creating) return;
    if (accounts.length === 0) {
      gateCreateRef.current?.focus?.();
      return;
    }
    const first = document.querySelector(".acct-grid--gate .acct-gate-edit-btn, .acct-grid--gate .acct-card-hit");
    first?.focus?.();
  }, [creating, accounts.length]);
  /* ゲート表示中は本体が出ないので、この画面自身が main ランドマクトになる。
     内側の panel は role=dialog を保ち、ランドマクトとモーダルを両立する。 */
  return h("main", { className: "acct-gate" },
    h("div", { className: "acct-gate-panel", role: "dialog", "aria-modal": "true", "aria-labelledby": "acct-gate-title" },
      h("header", { className: "acct-panel-head" },
        h("div", null,
          h("h1", { className: "acct-kicker acct-gate-title", id: "acct-gate-title" },
            accounts.length === 0 ? "最初のキャラクターを作る" : "作業するキャラクターを選ぶ"
          ),
          h("p", { className: "acct-lead" },
            accounts.length === 0
              ? "名前だけで始められます。人格・立ち絵・スキルは作成後に設定できます。"
              : "キャラクターを選ぶと、そのビルド・所持品・リザルトが開きます。"
          )
        )
      ),
      h("div", { className: "acct-panel-layout" },
        h("div", { className: "acct-panel-accounts" },
      accounts.length === 0 ? h("div", { className: "acct-first-run-note" },
        h("strong", null, "作成後はこの順で進められます"),
        h("span", null, "基本情報 → 人格 → スキル・パッシブ → プレビュー"),
        /* 4種の保存概念の違いを初回に一度だけ提示する
           （2026-12-09 ユーザビリティレビュー F4: 保存/保全/バックアップ/共有の混同防止） */
        h("span", { className: "acct-first-run-save-note" }, "保存は「作業状態（自動）」「所持ライブラリ」「クラウド保全」「共有シート」の4種。使い分けは「使い方」で確認できます")
      ) : null,
      h("div", { className: "acct-grid acct-grid--gate" },
        accounts.map((entry, index) => h("div", { key: entry.id, className: `acct-card acct-card--gate${entry.id === info.activeId ? " is-active" : ""}${entry.id === selectingId ? " is-selecting" : ""}`, style: { "--i": index }, "data-account-id": entry.id },
          h("button", {
            type: "button",
            className: "acct-gate-edit-btn",
            id: `acct-gate-edit-${entry.id}`,
            onClick: (event) => {
              event.stopPropagation();
              onEditAccount?.(entry.id);
            },
            "aria-haspopup": "dialog",
            "aria-label": `${entry.name} のアカウント設定を編集`,
            title: "アカウント設定を編集"
          }, h("span", { "aria-hidden": "true" }, "✎"), h("span", null, "編集")),
          h("button", { type: "button", className: "acct-card-hit", onClick: () => choose(entry.id), "aria-label": `${entry.name} で作業を始める（${entry.purpose ? `用途 ${entry.purpose}・` : ""}最終更新 ${relativeUpdatedAt(entry.updatedAt)}）` }),
          h("div", { className: "acct-card-body" },
            h(AccountMark, { icon: info.icons?.[entry.id], name: entry.name }),
            h("span", { className: "acct-name" }, entry.name),
            entry.purpose ? h("span", { className: "acct-purpose" }, entry.purpose) : null,
            h("span", { className: "acct-meta" }, `最終更新 ${relativeUpdatedAt(entry.updatedAt)}`)
          ),
          h("span", { className: "acct-gate-cta" }, "このキャラで開く")
        )),
        creating ? h("div", { className: "acct-card acct-card--form", style: { "--i": accounts.length } },
          h("span", { className: "acct-form-kicker" }, "新しいキャラクター"),
          h("label", { className: "acct-field acct-primary-name-field" }, h("span", null, "キャラクター名"), h("input", {
            className: "input", value: draft.name, autoFocus: true, maxLength: 40, placeholder: "キャラクター名",
            onChange: (event) => setDraft({ ...draft, name: event.target.value }),
            onKeyDown: (event) => { if (event.key === "Enter") { event.preventDefault(); create(); } }
          })),
          h("details", { className: "acct-optional-settings" },
            h("summary", null, "用途タグ・アイコン（任意）"),
            h("div", { className: "acct-optional-settings-body" },
              h("label", { className: "acct-field" }, h("span", null, "用途タグ"), h("input", {
                className: "input", value: draft.purpose, maxLength: 40, placeholder: "例：本番 / 検証 / 配布",
                onChange: (event) => setDraft({ ...draft, purpose: event.target.value }),
                onKeyDown: (event) => { if (event.key === "Enter") { event.preventDefault(); create(); } }
              })),
              h("div", { className: "acct-icon-row" },
                h("span", { className: "acct-icon-row-label" }, "アイコン"),
                h(AccountMark, { icon: pendingIcon, name: draft.name }),
                h("div", { className: "acct-icon-row-actions" },
                  h("button", { type: "button", className: "acct-upload-btn", onClick: () => iconEditor.startPick(PENDING_ACCOUNT_ID) }, "画像を選択"),
                  pendingIcon ? h("button", { type: "button", className: "acct-upload-btn is-clear", onClick: () => setPendingIcon("") }, "解除") : null
                ),
                h("p", { className: "acct-icon-row-note" }, "アイコン画像は後からでも設定できます。")
              )
            )
          ),
          h("div", { className: "acct-form-actions" },
            h(Button, { size: "sm", variant: "primary", icon: "check", onClick: create }, "作成して開く"),
            h(Button, { size: "sm", variant: "ghost", onClick: () => { setCreating(false); setPendingIcon(""); } }, "キャンセル")
          )
        ) : null,
        !creating ? h("button", {
          type: "button",
          ref: accounts.length === 0 ? gateCreateRef : null,
          className: "acct-card acct-card--add",
          style: { "--i": accounts.length },
          onClick: () => { setCreating(true); setDraft({ name: "", purpose: "" }); setPendingIcon(""); }
        },
          h("span", { className: "acct-add-plus", "aria-hidden": "true" }, "+"),
          h("span", null, accounts.length === 0 ? "キャラクターを作成する" : "キャラクターを追加")
        ) : null
      ),
        backups.length > 0 ? h("section", { className: "acct-backups", "aria-label": "バックアップから復旧" },
          h("div", { className: "acct-backups-head" },
            h("h2", { className: "acct-backups-title" }, "バックアップから復旧"),
            h("p", { className: "acct-backups-note" }, "上書き前に退避した保存データです。戻すときは現在のデータを退避してから置き換えます。")
          ),
          backups.map((entry) => h("div", { key: entry.key, className: "acct-backup-row" },
            h("div", { className: "acct-backup-meta" },
              h("span", { className: "acct-backup-kind" }, backupKindLabel(entry.kind)),
              h("span", { className: "acct-backup-when" }, entry.at ? new Date(entry.at).toLocaleString("ja-JP") : "日付なし"),
              entry.valid
                ? h("span", { className: "acct-backup-detail" }, [entry.charName || entry.personaName || "名前なし", entry.personas ? `人格${entry.personas}件` : "", entry.results ? `リザルト${entry.results}件` : ""].filter(Boolean).join("・"))
                : h("span", { className: "acct-backup-invalid" }, "読めないデータ")
            ),
            h("button", { type: "button", className: "btn btn--quiet", disabled: !entry.valid, onClick: () => restore(entry) }, "この内容で復旧")
          ))
        ) : null
              ),
        h("aside", { className: "acct-panel-cloud", "aria-label": "オンライン保全・復元" },
          h(window.LBTCloudBackupPanel || "div", { compact: true })
        )
      ),
      h("footer", { className: "acct-panel-foot" },
        h("span", null, accounts.length > 0 ? `${accounts.length}件のキャラクター・この端末内に保存` : "キャラクター名だけで開始できます"),
        h("span", { className: "acct-foot-note" }, "ローカル保存はこの端末のブラウザに残ります。別端末で使う場合は、作成後に保存・共有を設定できます。")
      ),
      iconEditor.editor
    )
  );
};
Object.assign(window, { AccountGate });
