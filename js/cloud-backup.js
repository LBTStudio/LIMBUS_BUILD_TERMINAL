/* Optional online account backup for LIMBUS BUILD TERMINAL.
   Local storage remains the primary workspace. No account data is uploaded unless the
   user explicitly enables cloud backup or creates a recovery key. */
(() => {
  "use strict";
  const SUPABASE_URL = "https://hobntjcrzybqsiobrpsz.supabase.co";
  const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_oLFnTRhkTCxTrI6qxHN6HA_4tsP4eCa";
  const RECOVERY_ENDPOINT = SUPABASE_URL + "/functions/v1/lbt-account-recovery";
  const CLOUDFLARE_RECOVERY_ENDPOINT = "https://lbt-recovery.lbtstudio-share.workers.dev/api/v1/recovery";
  const RECOVERY_KEY = "lbt_cloud_recovery_key_v1";
  const ENABLED_KEY = "lbt_cloud_sync_enabled";
  const REVISION_KEY = "lbt_cloud_last_revision_v1";
  const BASELINE_HASH_KEY = "lbt_cloud_last_synced_hash_v1";
  const BASELINE_KIND_KEY = "lbt_cloud_last_synced_hash_kind_v1";
  const LAST_SYNC_CHECK_KEY = "lbt_cloud_last_sync_check_at_v1";
  const LAST_VERIFIED_AT_KEY = "lbt_cloud_last_verified_at_v1";
  const LAST_VERIFIED_KEY_HASH_KEY = "lbt_cloud_last_verified_key_hash_v1";
  const LOCAL_HISTORY_RESTORE_PENDING_KEY = "lbt_cloud_local_history_restore_pending_v1";
  const VERIFY_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;
  const SYNC_INTERVAL_MS = 60 * 60 * 1000;
  const SYNC_RETRY_MS = 15 * 60 * 1000;
  const HISTORY_LIMIT = 78;
  const MAX_PRIMARY_PAYLOAD_BYTES = 1024 * 1024;
  const MAX_LOCAL_BYTES = 12 * 1024 * 1024;
  const MAX_JSON_BACKUP_BYTES = 100 * 1024 * 1024;
  const h = (...args) => React.createElement(...args);
  let restoring = false;
  let syncTimer = null;
  let syncPromise = null;
  let initialized = false;
  // The recovery secret and remote payload stay in this closure, never in UI state/events.
  let pendingComparison = null;
  let pendingMerge = null;
  let state = {
    mode: "local",
    label: "ローカル保存",
    message: "オンライン保全は任意です。何も連携しなくても、この端末内で今まで通り利用できます。",
    busy: false,
    remoteExists: false,
    revision: 0,
    conflict: false,
    history: [],
    hasRecoveryKey: false,
    recoveryKeyEnabled: false,
    syncEnabled: false,
    localMeaningful: false,
    comparison: null,
    mergeReview: null,
    localHistoryRestorePending: false
  };

  function emit(patch = {}) {
    state = { ...state, ...patch };
    state.hasRecoveryKey = Boolean(readRecoveryKey());
    state.syncEnabled = readStorage(ENABLED_KEY) === "1";
    state.localHistoryRestorePending = readStorage(LOCAL_HISTORY_RESTORE_PENDING_KEY) === "1";
    state.localMeaningful = hasMeaningfulLocalData();
    try { window.dispatchEvent(new CustomEvent("lbt:cloud-backup-status", { detail: { ...state } })); } catch (_) {}
  }
  function getStatus() { return { ...state, hasRecoveryKey: Boolean(readRecoveryKey()), syncEnabled: readStorage(ENABLED_KEY) === "1", localHistoryRestorePending: readStorage(LOCAL_HISTORY_RESTORE_PENDING_KEY) === "1", localMeaningful: hasMeaningfulLocalData() }; }
  function readStorage(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function writeStorage(key, value) { try { localStorage.setItem(key, value); return true; } catch (_) { return false; } }
  function removeStorage(key) { try { localStorage.removeItem(key); } catch (_) {} }
  function isBackupStorageKey(key) {
    if (key === "lbt_v46_state" || key.startsWith("lbt_v46_state.backup.") || key.startsWith("lbt_v46_state.corrupt.")) return true;
    if (key === "lbt_accounts_index" || key === "lbt_account_active" || key === "lbt_accounts_icons") return true;
    if (key.startsWith("lbt_account_") && key !== "lbt_account_active" && key !== "lbt_accounts_icons" && !key.startsWith("lbt_cloud_")) return true;
    if (key.startsWith("lbt_epoch_account_")) return true;
    return false;
  }
  function collectLocalSnapshot({ enforceCloudLimit = true } = {}) {
    const entries = [];
    try {
      for (let i = 0; i < localStorage.length; i += 1) {
        const key = localStorage.key(i);
        if (key && isBackupStorageKey(key)) {
          const value = localStorage.getItem(key);
          if (typeof value === "string") entries.push({ key, value });
        }
      }
    } catch (error) {
      throw new Error("ブラウザーの保存領域を読み取れません。ブラウザーの設定を確認してください。");
    }
    entries.sort((a, b) => a.key.localeCompare(b.key));
    const payload = {
      format: "lbt-account-backup",
      version: 1,
      capturedAt: new Date().toISOString(),
      entries
    };
    const size = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
    const limit = enforceCloudLimit ? MAX_LOCAL_BYTES : MAX_JSON_BACKUP_BYTES;
    if (size > limit) {
      throw new Error(enforceCloudLimit
        ? "オンライン保全は12MBまでです。端末内の全アカウントJSONは100MBまで保存できます。"
        : "全アカウントJSONバックアップが100MBを超えています。不要な画像や古いバックアップを整理してください。");
    }
    return payload;
  }
  function validateSnapshot(payload, { enforceCloudLimit = true } = {}) {
    if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
        payload.format !== "lbt-account-backup" || payload.version !== 1 ||
        !Array.isArray(payload.entries) || payload.entries.length > 1500) {
      throw new Error("LBTの全アカウントバックアップ形式ではありません。");
    }
    const size = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
    const limit = enforceCloudLimit ? MAX_LOCAL_BYTES : MAX_JSON_BACKUP_BYTES;
    if (size > limit) throw new Error(enforceCloudLimit ? "オンラインバックアップは12MBを超えています。" : "JSONバックアップは100MBを超えています。");
    const seenKeys = new Set();
    for (const item of payload.entries) {
      if (!item || typeof item.key !== "string" || typeof item.value !== "string" || !isBackupStorageKey(item.key)) {
        throw new Error("バックアップ内に許可されていない項目があります。復元を中止しました。");
      }
      if (seenKeys.has(item.key)) throw new Error("バックアップ内で保存キーが重複しています。復元を中止しました。");
      seenKeys.add(item.key);
    }
    return payload;
  }
  function hasMeaningfulLocalData(payload = null) {
    let snap;
    try { snap = payload || collectLocalSnapshot({ enforceCloudLimit: false }); } catch (_) { return true; }
    for (const entry of snap.entries || []) {
      if (!isBackupStorageKey(entry.key)) continue;
      let value;
      try { value = JSON.parse(entry.value); } catch (_) { return true; }
      if (!value || typeof value !== "object") continue;
      if (entry.key === "lbt_v46_state" || entry.key.startsWith("lbt_v46_state.backup.")) {
        if (meaningfulState(value)) return true;
      } else if (entry.key.startsWith("lbt_account_") && entry.key !== "lbt_account_active" && entry.key !== "lbt_accounts_icons") {
        if (meaningfulState(value)) return true;
      } else if (entry.key === "lbt_accounts_icons") {
        if (Object.keys(value).length > 0) return true;
      }
    }
    return false;
  }
  function meaningfulState(value) {
    if (["charName", "plName", "imgUrls"].some((key) => String(value[key] || "").trim())) return true;
    if (value.personaSrc || value.personaNo || value.personaMode) return true;
    const roster = value.roster || {};
    if (["personas", "egos", "supports", "spirits"].some((key) => Array.isArray(roster[key]) && roster[key].length > 0)) return true;
    if (Array.isArray(value.customPersonas) && value.customPersonas.length) return true;
    if (Array.isArray(value.customEgos) && value.customEgos.length) return true;
    if (Array.isArray(value.entries) && value.entries.length) return true;
    if (Array.isArray(value.gachaLog) && value.gachaLog.length) return true;
    return false;
  }
  function hasCompleteMeaningfulAccountData(payload = null) {
    if (window.__LBT_SAVE_BLOCKED__) return false;
    let snapshot;
    try { snapshot = payload || collectLocalSnapshot({ enforceCloudLimit: false }); }
    catch (_) { return false; }
    const values = new Map((Array.isArray(snapshot?.entries) ? snapshot.entries : [])
      .filter((item) => item && typeof item.key === "string" && typeof item.value === "string")
      .map((item) => [item.key, item.value]));
    const rows = accountRowsFromSnapshot(snapshot);
    const seenIds = new Set();
    if (!rows.length) {
      const legacyRaw = values.get("lbt_v46_state");
      if (typeof legacyRaw !== "string") return false;
      try {
        const legacy = JSON.parse(legacyRaw);
        return Boolean(legacy && typeof legacy === "object" && !Array.isArray(legacy) && meaningfulState(legacy));
      } catch (_) { return false; }
    }
    let meaningful = false;
    for (const row of rows) {
      const rowId = String(row?.id || "");
      if (!rowId || seenIds.has(rowId)) return false;
      seenIds.add(rowId);
      const raw = values.get("lbt_account_" + row.id);
      if (typeof raw !== "string") return false;
      let account;
      try { account = JSON.parse(raw); } catch (_) { return false; }
      if (!account || typeof account !== "object" || Array.isArray(account)) return false;
      if (meaningfulState(account)) meaningful = true;
    }
    return meaningful;
  }

  function sameData(a, b) {
    if (!a || !b || !Array.isArray(a.entries) || !Array.isArray(b.entries)) return false;
    const normalize = (payload) => payload.entries
      .filter((item) => isBackupStorageKey(item.key))
      .slice().sort((x, y) => x.key.localeCompare(y.key))
      .map((item) => [item.key, item.value]);
    return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
  }
  async function hashSnapshot(payload) {
    const entries = (payload && Array.isArray(payload.entries) ? payload.entries : [])
      .filter((item) => item && isBackupStorageKey(item.key))
      .slice()
      .sort((a, b) => String(a.key).localeCompare(String(b.key)))
      .map((item) => [item.key, item.value]);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(entries)));
    return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  /* ---- 保全ペイロードの暗号化（2026-12-08 攻撃的レビュー P18 の解消） ----
     従来は全アカウントJSONを平文のまま Supabase/Cloudflare に送り、復旧キーは
     「取得資格」としてしか機能していなかった。ここからは gzip 圧縮した本文を
     AES-256-GCM で封緘し、サーバ検証（format / entries の許可キー / 12MB）に
     適合する形で lbt_v46_state.backup.encrypted の1項目に収めて送る。
     封筒には平文指紋（plainHash）を同梱し、復号時に改変を検出する。
     crypto.subtle や CompressionStream が無い環境では従来どおり平文で送る。 */
  const SEALED_ENTRY_KEY = "lbt_v46_state.backup.encrypted";
  const PBKDF2_ITERATIONS = 210000;
  function b64uFromBytes(bytes) {
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  function b64uToBytes(text) {
    const padded = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
    const binary = atob(padded + "=".repeat((4 - padded.length % 4) % 4));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  async function gzipText(text) {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  async function gunzipBytes(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new TextDecoder().decode(await new Response(stream).arrayBuffer());
  }
  function sealSupported() {
    return typeof crypto !== "undefined" && crypto.subtle && crypto.getRandomValues
      && typeof CompressionStream === "function" && typeof DecompressionStream === "function"
      && typeof Blob === "function" && typeof Response === "function";
  }
  async function deriveSealKey(recoveryKey, saltBytes) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(recoveryKey)), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: saltBytes, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }
  async function sealPayloadForCloud(plaintext, recoveryKey) {
    if (!plaintext || typeof plaintext !== "object" || !Array.isArray(plaintext.entries)) return plaintext;
    if (!recoveryKey || !sealSupported()) return plaintext;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveSealKey(recoveryKey, salt);
    const gz = await gzipText(JSON.stringify(plaintext));
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, gz);
    const blob = JSON.stringify({
      v: 1, kdf: "PBKDF2-SHA256", iterations: PBKDF2_ITERATIONS, cipher: "AES-256-GCM", comp: "gzip",
      salt: b64uFromBytes(salt), iv: b64uFromBytes(iv),
      plainHash: await hashSnapshot(plaintext),
      data: b64uFromBytes(new Uint8Array(cipher))
    });
    /* サーバ検証（format=lbt-account-backup / entries の許可キー / 12MB）に適合する
       形で封緘 blob を1項目に収める。平文の entries はクライアントから出ない。
       ciphertext は IV ごとに変わるため、サーバの payloadHash（封筒側）は
       世代ごとに変わる——内容の一致判定はクライアントの平文指紋で行う。 */
    return {
      format: "lbt-account-backup", version: 1, encrypted: true,
      capturedAt: new Date().toISOString(),
      entries: [{ key: SEALED_ENTRY_KEY, value: blob }]
    };
  }
  function sealedBlobOf(payload) {
    if (!payload || payload.encrypted !== true || !Array.isArray(payload.entries)) return null;
    const entry = payload.entries.find((item) => item && item.key === SEALED_ENTRY_KEY);
    if (!entry || typeof entry.value !== "string") return null;
    try { return JSON.parse(entry.value); } catch (_) { return null; }
  }
  async function openSealedBackup(payload, recoveryKey) {
    const blob = sealedBlobOf(payload);
    if (!blob) {
      /* encrypted マーカーがあるのに封緘 blob が読めない（破損・改変・版違い）場合は
         平文として素通ししない。素通しすると「空 entries の復元」や無検証の
         本文が validateSnapshot に届きうる（2026-12-08 攻撃的レビュー P51）。 */
      if (payload && payload.encrypted === true) {
        throw new Error("暗号化バックアップの封筒が壊れています。復元を中止しました。JSONバックアップから復元してください。");
      }
      return payload;
    }
    if (!recoveryKey) throw new Error("この保全先のデータは暗号化されています。復旧キーを入力してから復元してください。");
    if (!sealSupported()) throw new Error("このブラウザーは暗号化バックアップの復号に対応していません。Chrome・Edge・Firefox・Safari の最新版をお試しください。");
    if (blob.v !== 1 || blob.kdf !== "PBKDF2-SHA256" || blob.cipher !== "AES-256-GCM" || blob.comp !== "gzip") {
      throw new Error("暗号化バックアップの形式が未知です。アプリを最新版に更新してから再試行してください。");
    }
    const key = await deriveSealKey(recoveryKey, b64uToBytes(blob.salt));
    let gz;
    try {
      gz = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64uToBytes(blob.iv) }, key, b64uToBytes(blob.data));
    } catch (_) {
      throw new Error("復旧キーが一致しないため、暗号化バックアップを復号できませんでした。キーを確認してください。");
    }
    const decrypted = JSON.parse(await gunzipBytes(new Uint8Array(gz)));
    /* 封筒に同梱した平文指紋と突き合わせ、改変（暗号の再封緘）を検出する。 */
    const expectedHash = String(blob.plainHash || "").toLowerCase();
    if (expectedHash) {
      const actualHash = await hashSnapshot(decrypted);
      if (actualHash !== expectedHash) {
        throw new Error("復号したバックアップの内容が指紋と一致しません。保全データが改変された可能性があります。JSONバックアップから復元してください。");
      }
    }
    return decrypted;
  }

  function markSyncCheck() {
    writeStorage(LAST_SYNC_CHECK_KEY, String(Date.now()));
  }
  function writeSyncBaseline(payloadHash, revision) {
    const hash = String(payloadHash || "").toLowerCase();
    if (/^[a-f0-9]{64}$/.test(hash)) {
      writeStorage(BASELINE_HASH_KEY, hash);
      writeStorage(BASELINE_KIND_KEY, "plaintext-v1");
    }
    const version = Number(revision);
    if (Number.isSafeInteger(version) && version > 0) writeStorage(REVISION_KEY, String(version));
    markSyncCheck();
  }
  async function hashRecoveryKey(key) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(key || "")));
    return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  async function verifyRemoteSnapshotIfDue(recoveryKey, expectedHash, expectedRevision) {
    const keyHash = await hashRecoveryKey(recoveryKey);
    const savedKeyHash = String(readStorage(LAST_VERIFIED_KEY_HASH_KEY) || "");
    const lastVerified = savedKeyHash === keyHash ? Number(readStorage(LAST_VERIFIED_AT_KEY) || 0) : 0;
    if (lastVerified > 0 && Date.now() - lastVerified < VERIFY_INTERVAL_MS) return false;
    const remote = await getRemote({ recoveryKey });
    if (!remote.found || !remote.payload) throw new Error("定期バックアップ検証のためのデータを取得できませんでした。");
    if (Number(remote.revision) !== Number(expectedRevision)) {
      const error = new Error("検証中にクラウド側の世代が更新されました。次回の照合で再確認します。");
      error.status = 409;
      throw error;
    }
    const verifiedPayload = validateSnapshot(remote.payload, { enforceCloudLimit: false });
    const actualHash = await hashSnapshot(verifiedPayload);
    if (actualHash !== expectedHash) {
      const error = new Error("定期バックアップ検証で内容の不一致を検出しました。自動上書きを停止しました。過去の世代を確認してください。");
      error.status = 409;
      throw error;
    }
    writeStorage(LAST_VERIFIED_KEY_HASH_KEY, keyHash);
    writeStorage(LAST_VERIFIED_AT_KEY, String(Date.now()));
    return true;
  }

  function stableValue(value) {
    if (Array.isArray(value)) return value.map(stableValue);
    if (!value || typeof value !== "object") return value;
    return Object.keys(value).sort().reduce((result, key) => {
      result[key] = stableValue(value[key]);
      return result;
    }, {});
  }
  function stableJson(value) {
    try { return JSON.stringify(stableValue(JSON.parse(String(value)))); }
    catch (_) { return String(value ?? ""); }
  }
  function accountRowsFromSnapshot(payload) {
    const values = new Map((Array.isArray(payload?.entries) ? payload.entries : [])
      .filter((item) => item && typeof item.key === "string" && typeof item.value === "string")
      .map((item) => [item.key, item.value]));
    const indexed = new Map();
    try {
      const parsed = JSON.parse(values.get("lbt_accounts_index") || "null");
      const list = Array.isArray(parsed?.accounts) ? parsed.accounts : Array.isArray(parsed) ? parsed : [];
      for (const entry of list) {
        const id = String(entry?.id || "");
        if (!id || indexed.has(id)) continue;
        indexed.set(id, { id, name: String(entry?.name || "").trim() || id });
      }
    } catch (_) {}
    const prefix = "lbt_account_";
    for (const key of values.keys()) {
      if (!key.startsWith(prefix) || key === "lbt_account_active"
        || key === "lbt_accounts_icons" || key === "lbt_account_trash"
        || key.startsWith("lbt_account_trash_") || key.startsWith("lbt_cloud_")) continue;
      const id = key.slice(prefix.length);
      if (!id || id.includes(".corrupt.") || id.includes(".backup.")) continue;
      if (!indexed.has(id)) indexed.set(id, { id, name: id });
    }
    return [...indexed.values()].map((row) => {
      const raw = values.get(prefix + row.id) ?? "";
      let parsed = null;
      try { parsed = JSON.parse(raw); } catch (_) {}
      return {
        ...row,
        name: row.name === row.id
          ? (String(parsed?.charName || parsed?.personaSrc?.name || row.id).trim() || row.id)
          : row.name,
        normalized: stableJson(raw)
      };
    }).sort((a, b) => a.id.localeCompare(b.id));
  }
  function mergeUnambiguousSnapshots(local, remote, { preferCloudChanges = false } = {}) {
    try {
      const localEntries = new Map((local?.entries || []).map((item) => [item.key, item.value]));
      const remoteEntries = new Map((remote?.entries || []).map((item) => [item.key, item.value]));
      if (!localEntries.size || !remoteEntries.size) return null;
      const localRows = accountRowsFromSnapshot(local);
      const remoteRows = accountRowsFromSnapshot(remote);
      if (!hasCompleteMeaningfulAccountData(local) || !hasCompleteMeaningfulAccountData(remote)) return null;

      const deletedAccountId = (entries) => {
        const raw = entries.get("lbt_account_trash");
        if (!raw) return "";
        try {
          const value = JSON.parse(raw);
          return String(value?.id || "");
        } catch (_) {
          return null;
        }
      };
      const localDeletedId = deletedAccountId(localEntries);
      const remoteDeletedId = deletedAccountId(remoteEntries);
      if (localDeletedId === null || remoteDeletedId === null) return null;
      if (localDeletedId && (localRows.some((row) => row.id === localDeletedId)
        || remoteRows.some((row) => row.id === localDeletedId))) return null;
      if (remoteDeletedId && (remoteRows.some((row) => row.id === remoteDeletedId)
        || localRows.some((row) => row.id === remoteDeletedId))) return null;

      const localBodies = new Map(localRows.map((row) => [row.id, localEntries.get("lbt_account_" + row.id)]));
      const remoteBodies = new Map(remoteRows.map((row) => [row.id, remoteEntries.get("lbt_account_" + row.id)]));
      for (const [id, value] of localBodies) {
        if (remoteBodies.has(id) && remoteBodies.get(id) !== value && !preferCloudChanges) return null;
      }

      const parseIndex = (entries, rows) => {
        const raw = entries.get("lbt_accounts_index");
        let parsed = null;
        if (raw != null) {
          try { parsed = JSON.parse(raw); } catch (_) { return null; }
          const list = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.accounts) ? parsed.accounts : null;
          if (!list) return null;
        }
        const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.accounts) ? parsed.accounts : [];
        const byId = new Map();
        list.forEach((entry) => {
          const id = String(entry?.id || "");
          if (id) byId.set(id, { ...entry, id });
        });
        rows.forEach((row) => {
          if (!byId.has(row.id)) byId.set(row.id, {
            id: row.id, name: row.name, purpose: "", createdAt: 0, updatedAt: 0
          });
        });
        return [...byId.values()];
      };
      const localIndex = parseIndex(localEntries, localRows);
      const remoteIndex = parseIndex(remoteEntries, remoteRows);
      if (!localIndex || !remoteIndex) return null;
      const accountsById = new Map();
      remoteIndex.forEach((entry) => accountsById.set(entry.id, entry));
      localIndex.forEach((entry) => {
        const previous = accountsById.get(entry.id);
        if (!previous || (!preferCloudChanges
          && (Number(entry.updatedAt) || 0) >= (Number(previous.updatedAt) || 0))) {
          accountsById.set(entry.id, entry);
        }
      });
      const accounts = [...accountsById.values()];
      const accountIds = new Set(accounts.map((entry) => entry.id));
      const merged = new Map(localEntries);

      // Merge all non-conflicting body/archive values. A same-ID body conflict or
      // any unknown same-key disagreement is deliberately left for manual comparison.
      for (const [key, value] of remoteEntries) {
        if (key === "lbt_accounts_index" || key === "lbt_account_active" || key === "lbt_accounts_icons") continue;
        if (merged.has(key) && merged.get(key) !== value) {
          if (!preferCloudChanges) return null;
          merged.set(key, value);
        } else if (!merged.has(key)) merged.set(key, value);
      }

      const parseIcons = (entries) => {
        const raw = entries.get("lbt_accounts_icons");
        if (raw == null) return {};
        const value = JSON.parse(raw);
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid account icon map");
        return value;
      };
      const icons = preferCloudChanges
        ? { ...parseIcons(localEntries), ...parseIcons(remoteEntries) }
        : { ...parseIcons(remoteEntries), ...parseIcons(localEntries) };
      merged.set("lbt_accounts_index", JSON.stringify({ version: 1, accounts }));
      const activeLocal = String(localEntries.get("lbt_account_active") || "");
      const activeRemote = String(remoteEntries.get("lbt_account_active") || "");
      const active = preferCloudChanges && accountIds.has(activeRemote) ? activeRemote
        : accountIds.has(activeLocal) ? activeLocal
          : accountIds.has(activeRemote) ? activeRemote : (accounts[0]?.id || "");
      if (active) merged.set("lbt_account_active", active);
      else merged.delete("lbt_account_active");
      if (Object.keys(icons).length) merged.set("lbt_accounts_icons", JSON.stringify(icons));
      else merged.delete("lbt_accounts_icons");

      const snapshot = {
        format: "lbt-account-backup",
        version: 1,
        capturedAt: new Date().toISOString(),
        entries: [...merged.entries()].map(([key, value]) => ({ key, value })).sort((a, b) => a.key.localeCompare(b.key))
      };
      validateSnapshot(snapshot);
      if (!hasCompleteMeaningfulAccountData(snapshot)) return null;
      return snapshot;
    } catch (_) {
      return null;
    }
  }

  const DIFF_MISSING = Object.freeze({ missing: true });
  function diffState(present, value) { return present ? { present: true, value } : { present: false }; }
  function sameDiffState(a, b) {
    if (!a.present || !b.present) return a.present === b.present;
    return stableJson(JSON.stringify(a.value)) === stableJson(JSON.stringify(b.value));
  }
  function isDiffRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }
  function diffPreview(state) {
    if (!state.present) return "（削除）";
    let value = "";
    try { value = typeof state.value === "string" ? state.value : JSON.stringify(state.value); }
    catch (_) { value = String(state.value); }
    return value.length > 100 ? value.slice(0, 97) + "…" : value;
  }
  function mergeDiffNode(base, local, remote, context, path, choices, conflicts) {
    if (sameDiffState(local, remote)) return local;

    if (sameDiffState(local, base)) return remote;
    if (sameDiffState(remote, base)) return local;

    const leaf = path[path.length - 1];
    if (context.storageKey === "lbt_accounts_index" && leaf === "updatedAt"
      && local.present && remote.present) {
      const localTime = Number(local.value) || 0;
      const remoteTime = Number(remote.value) || 0;
      return diffState(true, Math.max(localTime, remoteTime));
    }

    if (local.present && remote.present && isDiffRecord(local.value) && isDiffRecord(remote.value)
      && (!base.present || isDiffRecord(base.value))) {
      const merged = {};
      const baseObject = base.present ? base.value : {};
      const keys = new Set([...Object.keys(baseObject), ...Object.keys(local.value), ...Object.keys(remote.value)]);
      for (const key of keys) {
        const value = mergeDiffNode(
          diffState(Object.prototype.hasOwnProperty.call(baseObject, key), baseObject[key]),
          diffState(Object.prototype.hasOwnProperty.call(local.value, key), local.value[key]),
          diffState(Object.prototype.hasOwnProperty.call(remote.value, key), remote.value[key]),
          context,
          [...path, key],
          choices,
          conflicts
        );
        if (value.present) merged[key] = value.value;
      }
      return diffState(true, merged);
    }

    const id = context.storageKey + "::" + JSON.stringify(path);
    const choice = choices && choices[id];
    if (choice === "local") return local;
    if (choice === "remote") return remote;
    conflicts.push({
      id,
      storageKey: context.storageKey,
      accountId: context.accountId || "",
      path: [...path],
      label: context.label || context.storageKey,
      basePreview: diffPreview(base),
      localPreview: diffPreview(local),
      remotePreview: diffPreview(remote)
    });
    return local.present ? local : remote;
  }

  function parseIndexSnapshot(value) {
    try {
      const parsed = JSON.parse(String(value || ""));
      const arrayForm = Array.isArray(parsed);
      const list = arrayForm ? parsed : Array.isArray(parsed?.accounts) ? parsed.accounts : null;
      if (!list) return null;
      return {
        arrayForm,
        metadata: arrayForm ? {} : Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== "accounts")),
        rows: list.filter((row) => row && typeof row.id === "string" && row.id)
      };
    } catch (_) { return null; }
  }

  function mergeAccountIndex(baseValue, localValue, remoteValue, choices, conflicts) {
    const base = parseIndexSnapshot(baseValue);
    const local = parseIndexSnapshot(localValue);
    const remote = parseIndexSnapshot(remoteValue);
    if (!local || !remote || (baseValue !== undefined && !base)) {
      const merged = mergeDiffNode(
        diffState(baseValue !== undefined, baseValue),
        diffState(localValue !== undefined, localValue),
        diffState(remoteValue !== undefined, remoteValue),
        { storageKey: "lbt_accounts_index", label: "アカウント一覧" },
        [],
        choices,
        conflicts
      );
      return merged.present ? merged.value : undefined;
    }

    const metadata = mergeDiffNode(
      diffState(Boolean(base), base?.metadata || {}),
      diffState(true, local.metadata),
      diffState(true, remote.metadata),
      { storageKey: "lbt_accounts_index", label: "アカウント一覧の設定" },
      ["metadata"],
      choices,
      conflicts
    );
    const baseRows = new Map((base?.rows || []).map((row) => [row.id, row]));
    const localRows = new Map(local.rows.map((row) => [row.id, row]));
    const remoteRows = new Map(remote.rows.map((row) => [row.id, row]));
    const order = [...local.rows.map((row) => row.id), ...remote.rows.map((row) => row.id), ...(base?.rows || []).map((row) => row.id)];
    const ids = [...new Set(order)];
    const accounts = [];
    for (const id of ids) {
      const baseRow = baseRows.get(id);
      const localRow = localRows.get(id);
      const remoteRow = remoteRows.get(id);
      const rowContext = {
        storageKey: "lbt_accounts_index",
        accountId: id,
        label: "アカウント情報: " + String(
          localRows.find((row) => row.id === id)?.name
            || remoteRows.find((row) => row.id === id)?.name
            || baseRows.find((row) => row.id === id)?.name
            || id
        )
      };
      let row;
      if (baseRow && Boolean(localRow) !== Boolean(remoteRow)) {
        const conflictId = "lbt_accounts_index::" + JSON.stringify(["accounts", id]);
        const selected = choices && choices[conflictId];
        if (selected === "local") row = diffState(Boolean(localRow), localRow);
        else if (selected === "remote") row = diffState(Boolean(remoteRow), remoteRow);
        else {
          conflicts.push({
            id: conflictId,
            storageKey: "lbt_accounts_index",
            accountId: id,
            path: ["accounts", id],
            label: rowContext.label,
            basePreview: diffPreview(diffState(true, baseRow)),
            localPreview: diffPreview(diffState(Boolean(localRow), localRow)),
            remotePreview: diffPreview(diffState(Boolean(remoteRow), remoteRow))
          });
          row = diffState(Boolean(localRow), localRow);
        }
      } else {
        row = mergeDiffNode(
          diffState(Boolean(baseRow), baseRow),
          diffState(Boolean(localRow), localRow),
          diffState(Boolean(remoteRow), remoteRow),
          rowContext,
          ["accounts", id],
          choices,
          conflicts
        );
      }
      if (row.present) accounts.push(row.value);
    }
    if (local.arrayForm && remote.arrayForm && (!base || base.arrayForm)) return accounts;
    const mergedMetadata = metadata.present && isDiffRecord(metadata.value) ? metadata.value : {};
    return { ...mergedMetadata, accounts };
  }

  function mergeThreeWaySnapshots(baseSnapshot, localSnapshot, remoteSnapshot, choices = {}) {
    try {
      const entriesOf = (snapshot) => new Map((snapshot?.entries || []).map((entry) => [entry.key, entry.value]));
      const baseEntries = entriesOf(baseSnapshot);
      const localEntries = entriesOf(localSnapshot);
      const remoteEntries = entriesOf(remoteSnapshot);
      if (!baseEntries.size || !localEntries.size || !remoteEntries.size) return null;

      const baseIndex = parseIndexSnapshot(baseEntries.get("lbt_accounts_index"));
      const localIndex = parseIndexSnapshot(localEntries.get("lbt_accounts_index"));
      const remoteIndex = parseIndexSnapshot(remoteEntries.get("lbt_accounts_index"));
      const baseIndexIds = new Set((baseIndex?.rows || []).map((row) => row.id));
      const localIndexIds = new Set((localIndex?.rows || []).map((row) => row.id));
      const remoteIndexIds = new Set((remoteIndex?.rows || []).map((row) => row.id));
      /* Account deletion is decided once at the account-index row. Its body,
         epoch and icon follow the same selected side, avoiding contradictory
         per-field choices for a single account. */
      const oneSidedDeletedIds = new Set([...baseIndexIds].filter((id) =>
        localIndexIds.has(id) !== remoteIndexIds.has(id)
      ));

      const conflicts = [];
      const merged = new Map();
      const keys = new Set([...baseEntries.keys(), ...localEntries.keys(), ...remoteEntries.keys()]);
      const baseRows = accountRowsFromSnapshot(baseSnapshot);
      const localRows = accountRowsFromSnapshot(localSnapshot);
      const remoteRows = accountRowsFromSnapshot(remoteSnapshot);
      const accountName = (id) => localRows.find((row) => row.id === id)?.name
        || baseRows.find((row) => row.id === id)?.name
        || remoteRows.find((row) => row.id === id)?.name || id;
      const accountChoiceId = (id) => "lbt_accounts_index::" + JSON.stringify(["accounts", id]);
      const parseIcons = (entries) => {
        const raw = entries.get("lbt_accounts_icons");
        if (raw == null) return {};
        const value = JSON.parse(raw);
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid account icon map");
        return value;
      };

      for (const key of keys) {
        if (key === "lbt_account_active") {
          const active = localEntries.has(key) ? localEntries.get(key) : remoteEntries.get(key);
          if (active !== undefined) merged.set(key, active);
          continue;
        }
        if (key === "lbt_accounts_index") {
          const value = mergeAccountIndex(
            baseEntries.has(key) ? baseEntries.get(key) : undefined,
            localEntries.has(key) ? localEntries.get(key) : undefined,
            remoteEntries.has(key) ? remoteEntries.get(key) : undefined,
            choices,
            conflicts
          );
          if (value !== undefined) merged.set(key, JSON.stringify(value));
          continue;
        }
        if (key === "lbt_accounts_icons") {
          const baseIcons = parseIcons(baseEntries);
          const localIcons = parseIcons(localEntries);
          const remoteIcons = parseIcons(remoteEntries);
          const icons = {};
          const iconIds = new Set([...Object.keys(baseIcons), ...Object.keys(localIcons), ...Object.keys(remoteIcons)]);
          for (const id of iconIds) {
            if (oneSidedDeletedIds.has(id)) {
              const selectedSide = choices && choices[accountChoiceId(id)];
              const chosen = selectedSide === "remote" ? remoteIcons : selectedSide === "local" ? localIcons
                : Object.prototype.hasOwnProperty.call(localIcons, id) ? localIcons : remoteIcons;
              if (Object.prototype.hasOwnProperty.call(chosen, id)) icons[id] = chosen[id];
              continue;
            }
            const value = mergeDiffNode(
              diffState(Object.prototype.hasOwnProperty.call(baseIcons, id), baseIcons[id]),
              diffState(Object.prototype.hasOwnProperty.call(localIcons, id), localIcons[id]),
              diffState(Object.prototype.hasOwnProperty.call(remoteIcons, id), remoteIcons[id]),
              { storageKey: key, accountId: id, label: accountName(id) + " のアイコン" },
              [id],
              choices,
              conflicts
            );
            if (value.present) icons[id] = value.value;
          }
          if (Object.keys(icons).length) merged.set(key, JSON.stringify(icons));
          continue;
        }

        const accountId = key.startsWith("lbt_account_") && !key.startsWith("lbt_account_trash")
          ? key.slice("lbt_account_".length)
          : key.startsWith("lbt_epoch_account_") ? key.slice("lbt_epoch_account_".length) : "";
        if (accountId && oneSidedDeletedIds.has(accountId)) {
          const choice = choices && choices[accountChoiceId(accountId)];
          const source = choice === "remote" ? remoteEntries : choice === "local" ? localEntries
            : localEntries.has(key) ? localEntries : remoteEntries;
          if (source.has(key)) merged.set(key, source.get(key));
          continue;
        }

        const parse = (map) => {
          if (!map.has(key)) return diffState(false);
          const raw = map.get(key);
          try { return diffState(true, JSON.parse(raw)); }
          catch (_) { return diffState(true, raw); }
        };
        const value = mergeDiffNode(
          parse(baseEntries), parse(localEntries), parse(remoteEntries),
          { storageKey: key, accountId, label: accountId ? accountName(accountId) : key },
          [],
          choices,
          conflicts
        );
        if (value.present) merged.set(key, typeof value.value === "string" ? value.value : JSON.stringify(value.value));
      }

      const finalIndex = parseIndexSnapshot(merged.get("lbt_accounts_index"));
      if (baseIndex && !finalIndex) return { snapshot: null, conflicts, invalid: true, removedAccountIds: [] };
      const finalIds = new Set((finalIndex?.rows || []).map((row) => row.id));
      const removedAccountIds = [...baseIndexIds].filter((id) => !finalIds.has(id));
      for (const id of removedAccountIds) {
        merged.delete("lbt_account_" + id);
        merged.delete("lbt_epoch_account_" + id);
      }
      if (removedAccountIds.length && merged.has("lbt_accounts_icons")) {
        try {
          const icons = JSON.parse(merged.get("lbt_accounts_icons") || "{}");
          if (!icons || typeof icons !== "object" || Array.isArray(icons)) {
            throw new Error("Invalid account icon map");
          }
          removedAccountIds.forEach((id) => delete icons[id]);
          if (Object.keys(icons).length) merged.set("lbt_accounts_icons", JSON.stringify(icons));
          else merged.delete("lbt_accounts_icons");
        } catch (_) {
          return { snapshot: null, conflicts, invalid: true, removedAccountIds };
        }
      }

      const filteredConflicts = conflicts.filter((item) => {
        if (!item.accountId || !removedAccountIds.includes(item.accountId)) return true;
        if (item.storageKey === "lbt_account_" + item.accountId
          || item.storageKey === "lbt_epoch_account_" + item.accountId) return false;
        if (item.storageKey === "lbt_accounts_icons"
          && item.path?.length === 1 && item.path[0] === item.accountId) return false;
        return true;
      });
      const snapshot = {
        format: "lbt-account-backup",
        version: 1,
        capturedAt: new Date().toISOString(),
        entries: [...merged.entries()].map(([key, value]) => ({ key, value })).sort((a, b) => a.key.localeCompare(b.key))
      };
      const valid = validateSnapshot(snapshot);
      if (!hasCompleteMeaningfulAccountData(valid)) {
        return { snapshot: null, conflicts: filteredConflicts, invalid: true, removedAccountIds };
      }
      return { snapshot: valid, conflicts: filteredConflicts, invalid: false, removedAccountIds };
    } catch (error) {
      if (window.__LBT_TEST_HOOKS_ENABLED__ === true) throw error;
      return null;
    }
  }

  function normalizeAccountLabel(value) {
    return String(value || "").normalize("NFKC").trim().replace(/\\s+/gu, " ").toLocaleLowerCase();
  }
  async function compareSnapshotVersions(local, remote, recoveryKey) {
    const localHash = await hashSnapshot(local);
    // Only compare plaintext snapshots. The server payloadHash fingerprints the encrypted envelope.
    const remoteHash = remote && remote.payload ? await hashSnapshot(remote.payload) : "";
    const hasMatchingVaultBaseline = readRecoveryKey() === recoveryKey;
    const baselineHash = hasMatchingVaultBaseline && readStorage(BASELINE_KIND_KEY) === "plaintext-v1"
      ? String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase() : "";
    const baselineRevision = baselineHash ? Number(readStorage(REVISION_KEY) || 0) : 0;
    const remoteRevision = Number(remote.revision) || 0;
    const localMeaningful = hasMeaningfulLocalData(local);
    const cloudMeaningful = remote && remote.payload ? hasMeaningfulLocalData(remote.payload) : null;
    let relation = "unknown";
    let title = "新旧を確定できません";
    let explanation = "前回同期した内容の比較基準がありません。世代番号だけでは端末側とクラウド側のどちらが新しいか証明できないため、アカウント単位の一致状況を見て選択してください。";
    if (remoteHash && localHash === remoteHash) {
      relation = "identical";
      title = "ローカルとクラウドは一致しています";
      explanation = "保存対象の全データが一致しています。復元・上書きは不要です。";
    } else if (cloudMeaningful === true && !localMeaningful) {
      relation = "cloud-only";
      title = "クラウド側に復元対象があります";
      explanation = "この端末に有効なアカウントデータは見つからず、クラウド側にはデータがあります。クラウドからの復元が安全な選択です。";
    } else if (cloudMeaningful === false && localMeaningful) {
      relation = "local-only";
      title = "この端末側にのみ有効なデータがあります";
      explanation = "クラウド側には有効なアカウントデータが見つかりません。この端末の内容をクラウドに保存する場合は、明示的に更新を選択してください。";
    } else if (baselineHash && localHash === baselineHash && remoteHash !== baselineHash) {
      relation = "cloud-newer";
      title = "クラウド側が前回同期後に更新されています";
      explanation = "この端末の内容は最後に同期した時点から変わっておらず、クラウド側だけに新しい変更があります。クラウドからの復元を推奨します。";
    } else if (baselineHash && remoteHash === baselineHash && localHash !== baselineHash) {
      relation = "local-newer";
      title = "この端末側に未同期の変更があります";
      explanation = "クラウドは最後に同期した内容のままで、この端末側だけに変更があります。この端末の内容をクラウドに保存するのが自然ですが、変更内容を確認して選択してください。";
    } else if (baselineHash) {
      relation = "diverged";
      title = "双方に別々の変更があります";
      explanation = "この端末とクラウドの両方が最後に同期した内容から変わっています。どちらも自動統合せず、アカウント単位の差分を確認してから復元先を選んでください。";
    } else if (baselineRevision > 0 && remoteRevision > baselineRevision) {
      relation = "cloud-ahead-unverified";
      title = "クラウドに新しい世代がありますが、端末側の変更は未確定です";
      explanation = "クラウド世代はこの端末が最後に確認した世代より進んでいます。ただし前回同期した内容の指紋がないため、端末側にも変更がないとは断定できません。比較結果を確認して選択してください。";
    }
    const localRows = accountRowsFromSnapshot(local);
    const cloudRows = accountRowsFromSnapshot(remote.payload);
    const localById = new Map(localRows.map((row) => [row.id, row]));
    const cloudById = new Map(cloudRows.map((row) => [row.id, row]));
    const localOnly = localRows.filter((row) => !cloudById.has(row.id));
    const cloudOnly = cloudRows.filter((row) => !localById.has(row.id));
    const changed = localRows.filter((row) => cloudById.has(row.id)
      && row.normalized !== cloudById.get(row.id).normalized);
    const exact = localRows.filter((row) => cloudById.has(row.id)
      && row.normalized === cloudById.get(row.id).normalized);
    const unionCount = new Set([...localById.keys(), ...cloudById.keys()]).size;
    const commonCount = localRows.filter((row) => cloudById.has(row.id)).length;
    const identityOverlapPercent = unionCount ? Math.round(commonCount / unionCount * 100) : 100;
    const contentMatchPercent = unionCount ? Math.round(exact.length / unionCount * 100) : 100;
    const cloudNames = new Map();
    for (const row of cloudOnly) {
      const name = normalizeAccountLabel(row.name);
      if (name) cloudNames.set(name, [...(cloudNames.get(name) || []), row]);
    }
    const localNames = new Map();
    for (const row of localOnly) {
      const name = normalizeAccountLabel(row.name);
      if (name) localNames.set(name, [...(localNames.get(name) || []), row]);
    }
    const sameNameDifferentId = [];
    for (const [name, rows] of localNames) {
      const other = cloudNames.get(name) || [];
      if (rows.length === 1 && other.length === 1) {
        sameNameDifferentId.push({ localName: rows[0].name, cloudName: other[0].name });
      }
    }
    return {
      found: true, relation, title, explanation, localMeaningful, cloudMeaningful,
      localHash, remoteHash, localKnownRevision: baselineRevision, remoteRevision,
      remoteUpdatedAt: String(remote.updatedAt || remote.updated_at || ""),
      hasBaseline: Boolean(baselineHash),
      localAccountCount: localRows.length, cloudAccountCount: cloudRows.length,
      sameIdCount: commonCount, sameContentCount: exact.length, changedCount: changed.length,
      localOnlyCount: localOnly.length, cloudOnlyCount: cloudOnly.length,
      identityOverlapPercent, contentMatchPercent,
      localOnlyAccounts: localOnly.slice(0, 5).map((row) => row.name),
      cloudOnlyAccounts: cloudOnly.slice(0, 5).map((row) => row.name),
      changedAccounts: changed.slice(0, 5).map((row) => row.name),
      sameNameDifferentId: sameNameDifferentId.slice(0, 5)
    };
  }

  function downloadText(name, text, type = "application/json") {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function downloadSnapshot(payload = null, suffix = "full-account-backup") {
    const value = validateSnapshot(payload || collectLocalSnapshot({ enforceCloudLimit: false }), { enforceCloudLimit: false });
    const date = new Date().toISOString().replace(/[:.]/g, "-");
    /* Compact JSON keeps exported files importable under the same 100MB limit. */
    downloadText("LBT_" + suffix + "_" + date + ".json", JSON.stringify(value));
  }
  function exportLocalBackup() {
    const snap = collectLocalSnapshot({ enforceCloudLimit: false });
    downloadSnapshot(snap, "all-accounts");
    emit({ message: "全アカウントのJSONバックアップを保存しました。クラウド停止時に備え、別の場所にも保管してください。", label: "JSONバックアップ作成済み" });
    return true;
  }
  function parsedAccountIndex(entries) {
    const raw = entries.get("lbt_accounts_index") || "";
    try {
      const parsed = JSON.parse(raw);
      const rows = Array.isArray(parsed?.accounts) ? parsed.accounts : Array.isArray(parsed) ? parsed : [];
      return rows.filter((row) => row && typeof row.id === "string" && row.id)
        .map((row) => ({ ...row }));
    } catch (_) { return []; }
  }
  function primaryAccountBodyKey(key) {
    return typeof key === "string" && key.startsWith("lbt_account_")
      && key !== "lbt_account_active" && key !== "lbt_accounts_icons"
      && key !== "lbt_account_trash" && !key.startsWith("lbt_account_trash_")
      && !key.includes(".backup.") && !key.includes(".corrupt.")
      && !key.startsWith("lbt_cloud_");
  }
  function mergeSnapshotWithLocal(payload, options = {}) {
    const removedIds = new Set((Array.isArray(options.removedAccountIds) ? options.removedAccountIds : [])
      .map((id) => String(id || "")).filter(Boolean));
    const isSelectedForRemoval = (key) => {
      for (const id of removedIds) {
        if (key === "lbt_account_" + id || key === "lbt_epoch_account_" + id) return true;
      }
      return false;
    };
    const merged = new Map();
    const localEntries = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !isBackupStorageKey(key) || isSelectedForRemoval(key)) continue;
      const value = localStorage.getItem(key);
      if (typeof value !== "string") continue;
      merged.set(key, value);
      localEntries.push({ key, value });
    }
    const localMap = new Map(localEntries.map((entry) => [entry.key, entry.value]));
    const remoteMap = new Map(payload.entries.map((entry) => [entry.key, entry.value]));
    const localIndexRows = parsedAccountIndex(localMap).filter((row) => !removedIds.has(row.id));
    const remoteIndexRows = parsedAccountIndex(remoteMap).filter((row) => !removedIds.has(row.id));

    /* Remote values win for identical keys; keys/accounts that exist only on
       this device are retained instead of being deleted by an older snapshot. */
    for (const item of payload.entries) {
      if (!isSelectedForRemoval(item.key)) merged.set(item.key, item.value);
    }

    const rows = [];
    const seen = new Set();
    for (const row of [...remoteIndexRows, ...localIndexRows]) {
      if (!row.id || seen.has(row.id)) continue;
      seen.add(row.id);
      /* Keep indexed rows even when the body is missing. The incomplete state must
         remain visible and block automatic sync/save until explicitly recovered. */
      rows.push(row);
    }
    for (const key of merged.keys()) {
      if (!primaryAccountBodyKey(key)) continue;
      const id = key.slice("lbt_account_".length);
      if (!id || seen.has(id)) continue;
      let body = null;
      try { body = JSON.parse(merged.get(key)); } catch (_) {}
      rows.push({
        id,
        name: String(body?.charName || body?.personaSrc?.name || id),
        purpose: "",
        createdAt: Date.now(),
        updatedAt: Date.now()
      });
      seen.add(id);
    }
    merged.set("lbt_accounts_index", JSON.stringify({ version: 1, accounts: rows }));

    /* Account icons live outside account bodies; merge them by ID so an older
       remote snapshot cannot drop icons belonging to local-only accounts. */
    const parseIcons = (raw) => {
      try {
        const value = JSON.parse(raw || "{}");
        return value && typeof value === "object" && !Array.isArray(value) ? value : {};
      } catch (_) { return {}; }
    };
    const mergedIcons = {
      ...parseIcons(localMap.get("lbt_accounts_icons")),
      ...parseIcons(remoteMap.get("lbt_accounts_icons"))
    };
    removedIds.forEach((id) => delete mergedIcons[id]);
    if (Object.keys(mergedIcons).length) merged.set("lbt_accounts_icons", JSON.stringify(mergedIcons));
    else merged.delete("lbt_accounts_icons");

    const activeRemote = remoteMap.get("lbt_account_active") || "";
    const activeLocal = localMap.get("lbt_account_active") || "";
    const validIds = new Set(rows.map((row) => row.id));
    /* lbt_account_active is terminal-local UI state, not a shared account edit. */
    const active = validIds.has(activeLocal) ? activeLocal
      : validIds.has(activeRemote) ? activeRemote : (rows[0]?.id || "");
    if (active) merged.set("lbt_account_active", active);
    else merged.delete("lbt_account_active");

    return validateSnapshot({
      format: "lbt-account-backup",
      version: 1,
      capturedAt: new Date().toISOString(),
      entries: [...merged.entries()].map(([key, value]) => ({ key, value }))
        .sort((x, y) => x.key.localeCompare(y.key))
    }, { enforceCloudLimit: false });
  }
  function preserveOverwrittenPrimaryBodies(payload) {
    const incoming = new Map(payload.entries.map((entry) => [entry.key, entry.value]));
    const toPreserve = [];
    for (const [key, value] of incoming) {
      if (!primaryAccountBodyKey(key)) continue;
      const previous = localStorage.getItem(key);
      if (typeof previous === "string" && previous !== value) toPreserve.push({ key, value: previous });
    }
    for (const item of toPreserve) {
      let backupKey = null;
      for (let attempt = 0; attempt < 32; attempt += 1) {
        const nonce = Math.random().toString(36).slice(2, 10) || String(attempt);
        const candidate = `${item.key}.backup.${Date.now()}.restore.${nonce}.${attempt}`;
        if (localStorage.getItem(candidate) == null) { backupKey = candidate; break; }
      }
      if (!backupKey) throw new Error("復元前バックアップのキーを確保できませんでした。");
      localStorage.setItem(backupKey, item.value);
      if (localStorage.getItem(backupKey) !== item.value) {
        throw new Error("復元前バックアップを検証できませんでした。");
      }
    }
  }
  function preserveRemovedAccountBodies(accountIds = []) {
    const keys = [];
    for (const value of accountIds) {
      const id = String(value || "");
      if (!id) continue;
      keys.push("lbt_account_" + id, "lbt_epoch_account_" + id);
    }
    const backups = [];
    for (const key of keys) {
      const value = localStorage.getItem(key);
      if (typeof value !== "string") continue;
      let backupKey = null;
      for (let attempt = 0; attempt < 32; attempt += 1) {
        const nonce = Math.random().toString(36).slice(2, 10) || String(attempt);
        const candidate = `${key}.backup.${Date.now()}.restore.${nonce}.${attempt}`;
        if (localStorage.getItem(candidate) == null) {
          backupKey = candidate;
          break;
        }
      }
      if (!backupKey) throw new Error("削除対象アカウントの復元用バックアップを確保できませんでした。");
      localStorage.setItem(backupKey, value);
      if (localStorage.getItem(backupKey) !== value) {
        throw new Error("削除対象アカウントの復元用バックアップを検証できませんでした。");
      }
      backups.push({ key: backupKey, value });
    }
    return backups;
  }

  function applySnapshot(payload, options = {}) {
    const valid = validateSnapshot(payload, { enforceCloudLimit: options.enforceCloudLimit !== false });
    const removedAccountIds = [...new Set((Array.isArray(options.removedAccountIds) ? options.removedAccountIds : [])
      .map((id) => String(id || "")).filter(Boolean))];
    const merged = mergeSnapshotWithLocal(valid, { removedAccountIds });
    restoring = true;
    const previous = new Map();
    const writes = [];
    try {
      preserveOverwrittenPrimaryBodies(valid);
      preserveRemovedAccountBodies(removedAccountIds);
      for (const item of merged.entries) {
        const before = localStorage.getItem(item.key);
        if (before === item.value) continue;
        previous.set(item.key, before);
        writes.push(item.key);
        localStorage.setItem(item.key, item.value);
        if (localStorage.getItem(item.key) !== item.value) throw new Error("保存内容を読み戻せませんでした。");
      }
      for (const id of removedAccountIds) {
        for (const key of ["lbt_account_" + id, "lbt_epoch_account_" + id]) {
          const before = localStorage.getItem(key);
          if (before == null) continue;
          previous.set(key, before);
          writes.push(key);
          localStorage.removeItem(key);
          if (localStorage.getItem(key) != null) throw new Error("削除対象アカウントの保存領域を整理できませんでした。");
        }
      }
      writeStorage(ENABLED_KEY, options.enableSync === false ? "0" : "1");
      if (Number.isSafeInteger(options.revision) && options.revision > 0) writeStorage(REVISION_KEY, String(options.revision));
    } catch (error) {
      /* Roll back only keys written by this restore. Local-only keys were never removed. */
      for (const key of writes.reverse()) {
        try {
          const before = previous.get(key);
          if (before == null) localStorage.removeItem(key);
          else localStorage.setItem(key, before);
        } catch (_) {}
      }
      throw new Error("端末への復元に失敗しました。元のデータは可能な範囲で元に戻しました。保存容量またはブラウザーの設定を確認してください。 " + (error?.message || ""));
    } finally {
      restoring = false;
    }
    window.LBT_accounts?.rebaseAfterRestore?.();
    try { window.dispatchEvent(new CustomEvent("lbt:accounts-changed")); } catch (_) {}
    emit({ remoteExists: true, revision: Number(options.revision) || state.revision, conflict: false,
      label: "復元済み",
      message: removedAccountIds.length
        ? "選択した差分を取り込み、削除を選んだアカウントの本体・索引・アイコンを整理しました。削除前の本体は端末内バックアップへ退避しています。"
        : "バックアップの内容を取り込みました。同じIDのアカウントは復元内容で更新し、端末にしかないアカウントは保持しています。"
    });
    return true;
  }
  function getActiveAccountId() {
    try { return window.LBT_accounts?.list?.().activeId || null; } catch (_) { return null; }
  }
  function announceRestored() {
    const id = getActiveAccountId();
    try {
      window.dispatchEvent(new CustomEvent("lbt:accounts-changed"));
      window.dispatchEvent(new CustomEvent("lbt:accounts-entered", { detail: { id } }));
    } catch (_) {}
  }
  function randomToken(byteLength = 32) {
    const bytes = new Uint8Array(byteLength);
    crypto.getRandomValues(bytes);
    let binary = "";
    bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  }
  async function callProvider(endpoint, payload, provider) {
    const headers = { "content-type": "application/json" };
    if (provider === "supabase") headers.apikey = SUPABASE_PUBLISHABLE_KEY;
    let response;
    try {
      response = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(payload) });
    } catch (cause) {
      const error = new Error("オンライン保全先へ接続できません。");
      error.status = 0;
      error.provider = provider;
      error.cause = cause;
      throw error;
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || data.message || "オンライン保全に失敗しました。");
      error.status = response.status;
      error.provider = provider;
      throw error;
    }
    return { ...data, _provider: provider };
  }
  function isServiceUnavailable(error) {
    const status = Number(error && error.status || 0);
    // A 429 is an explicit rate-limit decision, not an availability failure.
    // Do not bypass the Supabase per-IP recovery-key creation limit via failover.
    return status === 0 || status === 408 || status === 425 || status >= 500;
  }
  async function replicateTo(provider, recoveryKey, expectedRevision, targetRevision, payload) {
    const endpoint = provider === "supabase" ? RECOVERY_ENDPOINT : CLOUDFLARE_RECOVERY_ENDPOINT;
    return await callProvider(endpoint, {
      action: "replicate", recoveryKey, expectedRevision: Number(expectedRevision) || 0,
      targetRevision: Number(targetRevision), payload
    }, provider);
  }
  async function mirrorMutation(action, source, payload, recoveryKey) {
    const targetProvider = source._provider === "supabase" ? "cloudflare" : "supabase";
    let expectedRevision;
    let targetRevision;
    let nextPayload = payload.payload;
    if (action === "create_recovery") {
      expectedRevision = 0;
      targetRevision = Number(source.revision) || 1;
    } else if (action === "backup") {
      expectedRevision = Number(payload.expectedRevision) || 0;
      targetRevision = Number(source.revision) || (expectedRevision + 1);
    } else if (action === "restore_revision" && source.payload) {
      targetRevision = Number(source.revision);
      expectedRevision = targetRevision - 1;
      nextPayload = source.payload;
    } else {
      return { ok: true, skipped: true };
    }
    try {
      await replicateTo(targetProvider, recoveryKey, expectedRevision, targetRevision, nextPayload);
      return { ok: true, provider: targetProvider };
    } catch (error) {
      return { ok: false, provider: targetProvider, error: error.message || "複製に失敗しました。" };
    }
  }
  async function callRecovery(payload) {
    const key = payload.recoveryKey || readRecoveryKey();
    /* ペイロードはここで一度だけ封緘する。主系・複製（mirrorMutation）の
       両方に同じ封筒を送るため、両保管先のバイト列と指紋が一致する。 */
    let outgoing = payload;
    if (payload && payload.payload && key) {
      outgoing = { ...payload, payload: await sealPayloadForCloud(payload.payload, key) };
    }
    let result;
    const mutatingAction = key && ["backup", "restore_revision"].includes(payload.action);
    const outgoingPayloadBytes = outgoing && outgoing.payload
      ? new TextEncoder().encode(JSON.stringify(outgoing.payload)).byteLength : 0;
    // Once a per-vault snapshot exceeds Supabase's server-side cap, write directly
    // to the D1 fallback instead of repeating a predictable 413 every checkpoint.
    if (mutatingAction && (payload.preferCloudflare === true || outgoingPayloadBytes > MAX_PRIMARY_PAYLOAD_BYTES)) {
      result = await callProvider(CLOUDFLARE_RECOVERY_ENDPOINT, outgoing, "cloudflare");
      result._failover = true;
      result._capacityFallback = true;
      result._mirror = { ok: false, skipped: true, provider: "supabase", reason: "per-vault-payload-limit" };
      return result;
    }
    try {
      result = await callProvider(RECOVERY_ENDPOINT, outgoing, "supabase");
    } catch (primaryError) {
      const canUseFallback = isServiceUnavailable(primaryError)
        || Number(primaryError.status) === 413
        || (payload.action === "restore_revision" && Number(primaryError.status) === 404);
      if (!canUseFallback) throw primaryError;
      result = await callProvider(CLOUDFLARE_RECOVERY_ENDPOINT, outgoing, "cloudflare");
      result._failover = true;
      /* Best-effort backfill after a failover write. If Supabase is still down,
         the next dual-read will repair it when service returns. */
      if (key && ["create_recovery", "backup", "restore_revision"].includes(payload.action)) {
        result._mirror = Number(primaryError.status) === 413
          ? { ok: false, skipped: true, provider: "supabase", reason: "per-vault-payload-limit" }
          : await mirrorMutation(payload.action, result, outgoing, key);
      }
      return result;
    }
    if (key && ["create_recovery", "backup", "restore_revision"].includes(payload.action) &&
        (result.ok || result.found)) {
      result._mirror = await mirrorMutation(payload.action, result, outgoing, key);
    }
    return result;
  }
  async function getProviderHead(provider, recoveryKey) {
    const endpoint = provider === "supabase" ? RECOVERY_ENDPOINT : CLOUDFLARE_RECOVERY_ENDPOINT;
    return await callProvider(endpoint, { action: "head", recoveryKey }, provider);
  }
  async function getProviderPayload(provider, recoveryKey) {
    const endpoint = provider === "supabase" ? RECOVERY_ENDPOINT : CLOUDFLARE_RECOVERY_ENDPOINT;
    const data = await callProvider(endpoint, { action: "get", recoveryKey }, provider);
    if (!data.found || !data.payload) throw new Error("選択した保全先に復元可能なデータがありません。");
    return data;
  }
  function historyHashForRevision(head, revision) {
    const row = (Array.isArray(head && head.history) ? head.history : [])
      .find((item) => Number(item.revision) === Number(revision));
    return String(row && (row.payloadHash || row.payload_hash) || "");
  }
  async function getProviderHead(provider, recoveryKey) {
    const endpoint = provider === "supabase" ? RECOVERY_ENDPOINT : CLOUDFLARE_RECOVERY_ENDPOINT;
    return await callProvider(endpoint, { action: "head", recoveryKey }, provider);
  }
  async function getProviderPayload(provider, recoveryKey) {
    const endpoint = provider === "supabase" ? RECOVERY_ENDPOINT : CLOUDFLARE_RECOVERY_ENDPOINT;
    const data = await callProvider(endpoint, { action: "get", recoveryKey }, provider);
    if (!data.found || !data.payload) throw new Error("選択した保全先に復元可能なデータがありません。");
    return data;
  }
  function historyHashForRevision(head, revision) {
    const row = (Array.isArray(head && head.history) ? head.history : [])
      .find((item) => Number(item.revision) === Number(revision));
    return String(row && (row.payloadHash || row.payload_hash) || "");
  }
  async function getRemote(options = {}) {
    const key = options.recoveryKey || readRecoveryKey();
    const metadataOnly = options.metadataOnly === true;
    if (!key) return { found: false, revision: 0, payload: null, mode: "local" };

    // Metadata-first reads avoid downloading two large JSON payloads just to
    // discover that the replicas already agree. Full payloads are fetched only
    // for restores, legacy hashless records, or an actual replica repair.
    const results = await Promise.all([
      getProviderHead("supabase", key).then((data) => ({ ok: true, data })).catch((error) => ({ ok: false, error })),
      getProviderHead("cloudflare", key).then((data) => ({ ok: true, data })).catch((error) => ({ ok: false, error }))
    ]);
    const [primary, fallback] = results;
    if (!primary.ok && !fallback.ok) {
      const error = new Error("SupabaseとCloudflareのどちらからも保全情報を取得できません。接続を確認して再試行してください。");
      error.cause = primary.error || fallback.error;
      throw error;
    }
    if (!primary.ok || !fallback.ok) {
      const available = primary.ok ? primary.data : fallback.data;
      const availableProvider = primary.ok ? "supabase" : "cloudflare";
      const unavailable = primary.ok ? fallback.error : primary.error;
      if (!available.found) {
        throw new Error("一方の保全先に接続できず、もう一方にはデータが見つかりません。バックアップが存在しないとは判断できないため、再接続後に再試行してください。");
      }
      if (metadataOnly) {
        return {
          ...available, payload: null, mode: "recovery", provider: availableProvider,
          mirrorSynced: false, secondaryUnavailable: true,
          providerError: unavailable && (unavailable.message || String(unavailable))
        };
      }
      const payload = await getProviderPayload(availableProvider, key);
      return {
        ...payload, mode: "recovery", provider: availableProvider,
        mirrorSynced: false, secondaryUnavailable: true,
        providerError: unavailable && (unavailable.message || String(unavailable))
      };
    }

    const sHead = primary.data;
    const cHead = fallback.data;
    if (!sHead.found && !cHead.found) {
      return { found: false, revision: 0, payload: null, mode: "recovery", mirrorSynced: true };
    }

    // Only one provider has a vault: fetch the current payload once and seed
    // the empty provider at exactly the existing revision.
    if (sHead.found && !cHead.found) {
      const latest = await getProviderPayload("supabase", key);
      const mirrored = await replicateTo("cloudflare", key, 0, Number(sHead.revision), latest.payload)
        .then(() => true).catch(() => false);
      return {
        ...latest, payload: metadataOnly ? null : await openSealedBackup(latest.payload, key),
        mode: "recovery", provider: "supabase",
        mirrorSynced: mirrored, repairPending: !mirrored
      };
    }
    if (!sHead.found && cHead.found) {
      const latest = await getProviderPayload("cloudflare", key);
      const primaryCapacityBlocked = Number(cHead.payloadBytes || 0) > MAX_PRIMARY_PAYLOAD_BYTES;
      const mirrored = primaryCapacityBlocked ? false
        : await replicateTo("supabase", key, 0, Number(cHead.revision), latest.payload)
          .then(() => true).catch(() => false);
      return {
        ...latest, payload: metadataOnly ? null : await openSealedBackup(latest.payload, key),
        mode: "recovery", provider: "cloudflare",
        mirrorSynced: mirrored, repairPending: !mirrored && !primaryCapacityBlocked,
        primaryCapacityBlocked
      };
    }

    const sRevision = Number(sHead.revision) || 0;
    const cRevision = Number(cHead.revision) || 0;
    const sHash = String(sHead.payloadHash || sHead.payload_hash || "");
    const cHash = String(cHead.payloadHash || cHead.payload_hash || "");

    if (sRevision === cRevision) {
      if (sHash && cHash && sHash !== cHash) {
        throw new Error("SupabaseとCloudflareの同じ世代に異なるデータがあります。自動上書きを停止しました。復旧先を選ぶ前にバックアップを退避してください。");
      }
      if (sHash && cHash && sHash === cHash) {
        if (metadataOnly) {
          return {
            ...sHead, payload: null, mode: "recovery", provider: "supabase",
            payloadHash: sHash, mirrorSynced: true
          };
        }
        const latest = await getProviderPayload("supabase", key);
        return { ...latest, payload: await openSealedBackup(latest.payload, key), mode: "recovery", provider: "supabase", mirrorSynced: true };
      }
      // Legacy records without fingerprints require a one-time full comparison.
      const [sData, cData] = await Promise.all([
        getProviderPayload("supabase", key),
        getProviderPayload("cloudflare", key)
      ]);
      if (!sameData(sData.payload, cData.payload)) {
        throw new Error("SupabaseとCloudflareの同じ世代に異なるデータがあります。安全のため自動同期を停止しました。");
      }
      const payloadHash = sData.payloadHash || cData.payloadHash || await hashSnapshot(sData.payload);
      return {
        ...sData, payload: metadataOnly ? null : await openSealedBackup(sData.payload, key),
        mode: "recovery", provider: "supabase", payloadHash, mirrorSynced: true
      };
    }

    const newerProvider = sRevision > cRevision ? "supabase" : "cloudflare";
    const olderProvider = sRevision > cRevision ? "cloudflare" : "supabase";
    const newerHead = sRevision > cRevision ? sHead : cHead;
    const olderHead = sRevision > cRevision ? cHead : sHead;
    const newerHash = sRevision > cRevision ? sHash : cHash;
    const olderHash = sRevision > cRevision ? cHash : sHash;
    const ancestorHash = historyHashForRevision(newerHead, Number(olderHead.revision));

    // A revision number alone is not proof of ancestry: both stores may have
    // accepted different writes during an outage. Repair only when the newer
    // provider proves that its own history includes this exact older payload.
    if (!newerHash || !olderHash || !ancestorHash || ancestorHash !== olderHash) {
      throw new Error("SupabaseとCloudflareの世代が分岐しているか、古い世代との系譜を検証できません。データを自動上書きせず、JSONバックアップを退避してから手動で復旧先を選んでください。");
    }
    const latest = await getProviderPayload(newerProvider, key);
    const primaryCapacityBlocked = olderProvider === "supabase" && newerProvider === "cloudflare"
      && Number(newerHead.payloadBytes || 0) > MAX_PRIMARY_PAYLOAD_BYTES;
    const repaired = primaryCapacityBlocked ? false : await replicateTo(
      olderProvider, key, Number(olderHead.revision), Number(newerHead.revision), latest.payload
    ).then(() => true).catch(() => false);
    return {
      ...latest, payload: metadataOnly ? null : await openSealedBackup(latest.payload, key),
      mode: "recovery", provider: newerProvider,
      mirrorSynced: repaired, repairPending: !repaired && !primaryCapacityBlocked,
      primaryCapacityBlocked
    };
  }
  function readRecoveryKey() {
    const key = readStorage(RECOVERY_KEY);
    return key && /^LBT1-[A-Za-z0-9_-]{40,50}$/.test(key) ? key : null;
  }
  function validRecoveryKey(value) {
    const key = String(value || "").trim();
    if (!/^LBT1-[A-Za-z0-9_-]{40,50}$/.test(key)) throw new Error("復旧キーを「LBT1-」から最後まで入力してください。");
    return key;
  }
  function rememberRecoveryKey(key) {
    if (writeStorage(RECOVERY_KEY, key)) return true;
    downloadRecoveryKeyFile(key);
    return false;
  }
  function readStoredRecoveryKeyStatus() {
    const stored = readStorage(RECOVERY_KEY);
    if (stored == null) return { state: "none" };
    if (/^LBT1-[A-Za-z0-9_-]{40,50}$/.test(stored)) return { state: "valid", key: stored };
    return { state: "malformed", stored: true };
  }
  /* 別の復旧キーでこの端末の保存キーを置き換える前に、既存キーの喪失を明示する。
     復旧キーの FILE を保管していない利用者が誤って旧データへ到達できなくなる事態
     を防ぐのが目的。キャンセルすれば既存キーはそのまま残る。 */
  function confirmRecoveryKeyReplacement(newKey) {
    const stored = readRecoveryKey();
    if (!stored || stored === newKey) return true;
    return confirm(
      "この端末には別の復旧キーが保存されています。\n\n" +
      "入力したキーで保存すると、保存済みのキーは上書きされ、\n" +
      "旧キーに紐づくクラウドデータにはこの端末からアクセスできなくなります\n" +
      "（旧キーのファイルを保管していれば再入力で復帰できます）。\n\n" +
      "続けてキーを置き換えますか？"
    );
  }
  /* この端末から復旧キーを削除する。クラウド上のデータは消さない。
     端末譲渡・共用PCで残り続けた鍵を意図的に外すための導線。 */
  function removeLocalRecoveryKey() {
    const stored = readRecoveryKey();
    if (!stored) return false;
    if (!confirm(
      "この端末から復旧キーを削除しますか？\n\n" +
      "クラウド上の保全データは削除されません。\n" +
      "ただし、この端末では自動同期が停止し、\n" +
      "復旧キーのファイルを保管していない限り復元できなくなります。\n\n" +
      "続けますか？"
    )) return false;
    removeStorage(RECOVERY_KEY);
    setEnabled(false);
    emit({ mode: "local", label: "復旧キーを削除しました", hasRecoveryKey: false,
      message: "この端末から復旧キーを削除しました。クラウド上のデータは残っています。復旧キーのファイルがあれば、キーを入力して再度照合できます。" });
    return true;
  }
  async function compareLocalAndCloud(rawKey = null) {
    const key = validRecoveryKey(rawKey || readRecoveryKey());
    const local = collectLocalSnapshot({ enforceCloudLimit: false });
    const localHash = await hashSnapshot(local);
    const remote = await getRemote({ recoveryKey: key });
    if (!remote.found || !remote.payload) {
      pendingComparison = null;
      emit({ comparison: { found: false,
        title: "この復旧キーに対応する保管庫が見つかりません",
        explanation: "入力ミスか、まだクラウド保全が作成されていない可能性があります。既存データを自動で作成・上書きしません。復旧キーを確認してください。"
      }, remoteExists: false, conflict: false, revision: 0,
      label: "保管庫を確認できません", message: "復旧キーを確認してください。ローカルデータは変更していません。" });
      return false;
    }
    const report = await compareSnapshotVersions(local, remote, key);
    pendingComparison = { key, payload: remote.payload, revision: Number(remote.revision) || 0,
      remoteHash: report.remoteHash, localHash, localMeaningful: report.localMeaningful };
    const { localHash: _localHash, remoteHash: _remoteHash, ...visibleReport } = report;
    emit({ comparison: visibleReport, remoteExists: true, revision: Number(remote.revision) || 0,
      conflict: !["identical", "cloud-only", "local-only", "cloud-newer", "local-newer"].includes(report.relation),
      label: report.title, message: report.explanation });
    return visibleReport;
  }
  async function restoreComparedCloud() {
    const selected = pendingComparison;
    if (!selected) throw new Error("先にローカルとクラウドを照合してください。");
    const local = collectLocalSnapshot({ enforceCloudLimit: false });
    if (await hashSnapshot(local) !== selected.localHash) {
      pendingComparison = null;
      emit({ comparison: null, label: "ローカルデータが変更されました", message: "比較後に端末内データが変わりました。再照合してください。" });
      throw new Error("ローカルデータが比較後に変更されています。再照合してください。");
    }
    const current = await getRemote({ recoveryKey: selected.key });
    const currentPlainHash = current.found && current.payload ? await hashSnapshot(current.payload) : "";
    if (!current.found || !current.payload || Number(current.revision) !== selected.revision
      || (selected.remoteHash && currentPlainHash !== selected.remoteHash)) {
      pendingComparison = null;
      emit({ comparison: null, label: "クラウドが更新されました", message: "比較後にクラウド側が更新されました。再照合してください。" });
      throw new Error("比較後にクラウド側が更新されています。再照合してください。");
    }
    const result = await restorePayload(selected.payload, selected.revision, selected.key, {
      expectedRemoteRevision: selected.revision, expectedRemoteHash: selected.remoteHash,
      expectedLocalHash: selected.localHash
    });
    if (result) { pendingComparison = null; emit({ comparison: null }); }
    return result;
  }
  async function updateCloudFromComparedLocal() {
    const selected = pendingComparison;
    if (!selected) throw new Error("先にローカルとクラウドを照合してください。");
    const local = collectLocalSnapshot({ enforceCloudLimit: false });
    if (await hashSnapshot(local) !== selected.localHash) {
      pendingComparison = null;
      emit({ comparison: null, label: "ローカルデータが変更されました", message: "比較後に端末内データが変わりました。再照合してください。" });
      throw new Error("ローカルデータが比較後に変更されています。再照合してください。");
    }
    if (!selected.localMeaningful && !hasMeaningfulLocalData(local)) {
      throw new Error("この端末に有効なアカウントデータがないため、空の内容でクラウドを更新できません。");
    }
    const result = await backupLocalToCloud({ force: true, recoveryKey: selected.key,
      comparedRevision: selected.revision, comparedHash: selected.remoteHash, comparedLocalHash: selected.localHash });
    if (result) { pendingComparison = null; emit({ comparison: null }); }
    return result;
  }
  function setEnabled(enabled) {
    writeStorage(ENABLED_KEY, enabled ? "1" : "0");
    if (!enabled) {
      clearTimeout(syncTimer);
      syncTimer = null;
    } else {
      const trustedBaseline = readStorage(BASELINE_KIND_KEY) === "plaintext-v1"
        && /^[a-f0-9]{64}$/.test(String(readStorage(BASELINE_HASH_KEY) || ""))
        && Number(readStorage(REVISION_KEY) || 0) > 0;
      if (!trustedBaseline || !Number(readStorage(LAST_SYNC_CHECK_KEY) || 0)) {
        writeStorage(LAST_SYNC_CHECK_KEY, String(Date.now() - SYNC_INTERVAL_MS));
      }
      scheduleSync();
    }
    emit({ syncEnabled: Boolean(enabled) });
  }
  async function refresh() {
    try {
      const key = readRecoveryKey();
      if (!key) {
        emit({
          mode: "local",
          label: "ローカル保存",
          message: "復旧キーは未設定です。データはこの端末内だけに保存され、クラウドへの送信は行われていません。",
          remoteExists: false, revision: 0, conflict: false, recoveryKeyEnabled: false
        });
        return getStatus();
      }
      const local = collectLocalSnapshot({ enforceCloudLimit: false });
      const localHash = await hashSnapshot(local);
      const remote = await getRemote({ metadataOnly: true });
      if (!remote.found) {
        emit({
          mode: "recovery",
          label: "復旧キー設定済み・クラウド未検出",
          message: "この端末には復旧キーがありますが、対応するクラウド保全データが見つかりません。キーを確認するか、手動で初回保存してください。",
          remoteExists: false, revision: 0, conflict: false, recoveryKeyEnabled: false,
          hasRecoveryKey: true
        });
        return getStatus();
      }
      const baselineHash = String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase();
      const baselineRevision = Number(readStorage(REVISION_KEY) || 0);
      const hasBaseline = readStorage(BASELINE_KIND_KEY) === "plaintext-v1"
        && /^[a-f0-9]{64}$/.test(baselineHash) && baselineRevision > 0;
      const localChanged = hasBaseline && baselineHash !== localHash;
      const remoteChanged = hasBaseline && Number(remote.revision) !== baselineRevision;
      // A changed revision is only a hint. Decrypt the actual payload before showing a
      // conflict, because mirrored/repaired generations can contain identical plaintext.
      let same = hasBaseline && !localChanged && !remoteChanged;
      let conflict = hasMeaningfulLocalData(local) && hasBaseline && localChanged && remoteChanged;
      let cloudAhead = hasBaseline && !localChanged && remoteChanged;
      let localPending = hasBaseline && localChanged && !remoteChanged;
      if (hasBaseline && remoteChanged) {
        const decrypted = await getRemote({ recoveryKey: key });
        if (decrypted.found && decrypted.payload) {
          const remotePlainHash = await hashSnapshot(decrypted.payload);
          if (remotePlainHash === localHash) {
            writeSyncBaseline(localHash, decrypted.revision);
            same = true;
            conflict = false;
            cloudAhead = false;
            localPending = false;
          } else if (remotePlainHash === baselineHash) {
            same = false;
            conflict = false;
            cloudAhead = false;
            localPending = localChanged;
          } else {
            same = false;
            cloudAhead = !localChanged;
            localPending = false;
            conflict = localChanged;
          }
        }
      }
      const baselineNeedsReview = !hasBaseline;
      const dualProtected = remote.mirrorSynced !== false && !remote.secondaryUnavailable && !remote.repairPending;
      const label = conflict ? "同期競合あり"
        : baselineNeedsReview ? "同期基準の確認が必要"
          : cloudAhead ? "クラウドに新しい世代あり"
            : localPending ? "端末の変更を次回保全予定"
              : remote.primaryCapacityBlocked ? "Cloudflare D1へ保全中（Supabase容量上限）"
                : dualProtected ? "二重保全を確認" : "保全先の一部が未確認";
      emit({
        mode: "recovery",
        label,
        message: conflict
          ? "前回同期後に端末とクラウドの両方が別々に更新されています。自動上書きは停止しました。保全パネルで内容を比較し、復元する側を選んでください。"
          : remote.primaryCapacityBlocked
            ? "この保管庫はSupabaseの1MiB上限を超えているため、Cloudflare D1を主な保全先として使っています。履歴は復旧キーごとの12MiB予算内で保持されます。"

          : baselineNeedsReview
            ? "この端末には信頼できる同期基準がありません。暗号文ハッシュでは一致判定せず、初回の復号照合後に同期基準を登録します。自動上書きは行いません。"
            : cloudAhead
              ? "前回同期以降にクラウド側だけで新しい世代が作られています。端末データは自動上書きせず、保全パネルで内容を比較してください。"
              : localPending
                ? "この端末のローカルデータだけが前回保全後に変更されています。端末内の保存は済んでおり、次の1時間チェックでクラウドへ保全します。"
                : same
                  ? dualProtected
                    ? "この端末と保全先の同期基準は一致しています。SupabaseとCloudflareの双方で同じ世代を確認しました。"
                    : "端末と取得できた保全先は一致していますが、二重保全は未確認です。JSONバックアップも別途保管してください。"
                  : "データは取得できましたが、Supabase・Cloudflareの両方への保存を確認できていません。JSONバックアップも別途保管してください。",
        remoteExists: true,
        revision: Number(remote.revision) || 0,
        conflict,
        hasRecoveryKey: true,
        recoveryKeyEnabled: Boolean(remote.recoveryKeyEnabled),
        mirrorSynced: dualProtected
      });
      if (same) writeSyncBaseline(localHash, remote.revision);
      return getStatus();
    } catch (error) {
      emit({ label: "オンライン保全に接続できません", message: (error.message || "接続に失敗しました。") + " ローカル保存は引き続き利用できます。復旧キー自体は変更されていません。" });
      return getStatus();
    }
  }
  async function backupLocalToCloud(options = {}) {
    const payload = collectLocalSnapshot();
    if (!hasCompleteMeaningfulAccountData(payload)) {
      throw new Error("アカウント一覧と各アカウントの保存データが揃っていないか、保存処理が停止中のため、オンライン保全を中止しました。JSONバックアップで退避し、アカウントの状態を確認してください。");
    }
    const localHash = await hashSnapshot(payload);
    const key = validRecoveryKey(options.recoveryKey || readRecoveryKey());
    if (options.comparedLocalHash && options.comparedLocalHash !== localHash) {
      throw new Error("照合後にローカルデータが変更されています。再照合してください。");
    }
    const current = await getRemote({ metadataOnly: true, recoveryKey: key });
    const exists = Boolean(current.found);
    let currentPlainHash = "";
    if (exists && options.comparedHash) {
      const decryptedCurrent = await getRemote({ recoveryKey: key });
      if (!decryptedCurrent.found || !decryptedCurrent.payload) {
        throw new Error("比較対象のクラウドデータを復号できません。上書きを中止しました。");
      }
      currentPlainHash = await hashSnapshot(decryptedCurrent.payload);
    }
    if (Number.isSafeInteger(options.comparedRevision)
      && (!exists || Number(current.revision) !== options.comparedRevision
        || (options.comparedHash && currentPlainHash !== options.comparedHash))) {
      pendingComparison = null;
      emit({ comparison: null, label: "クラウドが更新されました", message: "照合後にクラウド側が更新されました。再照合してください。" });
      throw new Error("照合後にクラウド側が更新されています。再照合してください。");
    }
    /* same の判定は「前回同期の平文指紋＋世代」で行う（暗号化封緘後、metadata の
       サーバ指紋は封筒側なので平文比較に使えない）。ベースラインが無ければ一致としない。 */
    const baselineHashHere = String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase();
    const baselineRevisionHere = Number(readStorage(REVISION_KEY) || 0);
    const same = exists && readStorage(BASELINE_KIND_KEY) === "plaintext-v1"
      && baselineHashHere === localHash && baselineRevisionHere > 0
      && Number(current.revision) === baselineRevisionHere;
    if (exists && same) {
      writeSyncBaseline(localHash, current.revision);
      if (options.recoveryKey) rememberRecoveryKey(key);
      setEnabled(true);
      const dualProtected = current.mirrorSynced !== false && !current.secondaryUnavailable && !current.repairPending;
      emit({ remoteExists: true, revision: Number(current.revision), conflict: false,
        label: dualProtected ? "二重保全・同期済み" : "単一保全先で一致・要確認",
        mirrorSynced: dualProtected,
        message: dualProtected
          ? "この端末とSupabase・Cloudflareの内容が一致しています。復旧キーは変わりません。"
          : "この端末と取得できた保全データは一致していますが、もう一方の保全先は未確認です。JSONバックアップも保管してください。" });
      return true;
    }
    if (exists) {
      const known = Number(readStorage(REVISION_KEY) || 0);
      if (!options.force && (!known || known !== Number(current.revision))) {
        emit({ conflict: true, remoteExists: true, revision: Number(current.revision), label: "同期競合あり", message: "クラウド側が別の内容に更新されています。先にクラウドを復元するか、上書きを明示してください。" });
        throw new Error("同期競合のため自動上書きを停止しました。");
      }
      if (!confirm("この端末の全アカウントデータを復旧キーに紐づくオンライン保全先へ保存します。クラウドの現行内容は履歴へ残して更新します。復旧キーは変更されません。続けますか？")) return false;
    } else if (!confirm("この端末に保存された全アカウントデータを、復旧キーに紐づくオンライン保全先へ初回保存します。復旧キーは以後のデータ更新でも変わりません。続けますか？")) {
      return false;
    }
    const latest = await getRemote({ metadataOnly: true, recoveryKey: key });
    let latestPlainHash = "";
    if (latest.found && options.comparedHash) {
      const decryptedLatest = await getRemote({ recoveryKey: key });
      if (!decryptedLatest.found || !decryptedLatest.payload) {
        throw new Error("保存直前のクラウドデータを復号できません。上書きを中止しました。");
      }
      latestPlainHash = await hashSnapshot(decryptedLatest.payload);
    }
    if (Number.isSafeInteger(options.comparedRevision)
      && (!latest.found || Number(latest.revision) !== options.comparedRevision
        || (options.comparedHash && latestPlainHash !== options.comparedHash))) {
      pendingComparison = null;
      emit({ comparison: null, label: "クラウドが更新されました", message: "保存確認中にクラウド側が変わりました。再照合してください。" });
      throw new Error("照合後にクラウド側が更新されています。再照合してください。");
    }
    const baselineHashLate = String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase();
    const baselineRevisionLate = Number(readStorage(REVISION_KEY) || 0);
    if (latest.found && readStorage(BASELINE_KIND_KEY) === "plaintext-v1"
      && baselineHashLate === localHash && baselineRevisionLate > 0
      && Number(latest.revision) === baselineRevisionLate) {
      writeSyncBaseline(localHash, latest.revision);
      if (options.recoveryKey) rememberRecoveryKey(key);
      setEnabled(true);
      const dualProtected = latest.mirrorSynced !== false && !latest.secondaryUnavailable && !latest.repairPending;
      emit({ remoteExists: true, revision: Number(latest.revision), conflict: false,
        label: dualProtected ? "二重保全済み" : "単一保全先で保全済み・要確認",
        mirrorSynced: dualProtected,
        message: dualProtected
          ? "全アカウントデータはSupabase・Cloudflareの双方に保存済みです。復旧キーは変わりません。"
          : "取得できた保全先には全アカウントデータが保存済みですが、もう一方への複製は確認できません。復旧キーは変わりません。" });
      return true;
    }
    const expectedRevision = latest.found ? Number(latest.revision) : 0;
    const result = await callRecovery({
      action: "backup", expectedRevision, payload, recoveryKey: key,
      preferCloudflare: current.primaryCapacityBlocked === true
    });
    if (!result.found) throw new Error("オンライン保存先を確認できませんでした。復旧キーを確認してもう一度お試しください。");
    writeSyncBaseline(localHash, result.revision);
    if (options.recoveryKey) rememberRecoveryKey(key);
    setEnabled(true);
    const dualProtected = result._mirror && result._mirror.ok;
    const cloudflareOnly = result._provider === "cloudflare" && !dualProtected;
    emit({ remoteExists: true, revision: Number(result.revision), conflict: false,
      label: dualProtected ? "二重保全済み"
        : cloudflareOnly ? "Cloudflare D1へ保全済み・Supabase容量上限"
          : "Supabase保全済み・Cloudflare複製未確認",
      message: dualProtected
        ? "全アカウントデータをSupabase・Cloudflareの両方へ保存しました。復旧キーは変わりません。"
        : cloudflareOnly
          ? "この保管庫はSupabaseの1MiB上限を超えたため、Cloudflare D1へ保存しました。D1には最大12MiBの現行データを保管できます。Supabaseへの複製は容量上限により行っていません。"
          : "Supabaseへの保存は完了しましたが、Cloudflareへの複製を確認できません。ローカル保存は維持されています。復旧キーは変わりません。" });
    return true;
  }
  function downloadRecoveryKeyFile(key, suffix = "recovery-key") {
    const recoveryFile = [
      "LIMBUS BUILD TERMINAL — 復旧キー",
      "",
      "復旧キー: " + key,
      "",
      "このキーを知っている人は、オンライン保全データを復元・更新できます。",
      "安全な場所へ保管してください。LBTの画面共有や公開チャンネルには貼り付けないでください。",
      "データを保存・更新しても、このキーは変更・失効しません。",
      "このキーはデータ更新・端末追加・保存先切替で変化しません。LBT内に再発行操作はありません。",
      "ファイル保管日: " + new Date().toISOString(),
      ""
    ].join("\n");
    downloadText("LBT-" + suffix + ".txt", recoveryFile, "text/plain;charset=utf-8");
  }
  async function createRecoveryKey() {
    const storedStatus = readStoredRecoveryKeyStatus();
    if (storedStatus.state === "valid") throw new Error("この端末には復旧キーが設定済みです。既存キーを使ってください。");
    if (storedStatus.state === "malformed") {
      throw new Error("この端末には復旧キーが保存されていますが、形式が不正なため読み取れません。復旧キーのファイルから正しいキーを入力して照合するか、設定からキーを削除してから再発行してください。");
    }
    const payload = collectLocalSnapshot();
    if (!hasCompleteMeaningfulAccountData(payload)) {
      throw new Error("アカウント一覧と各アカウントの保存データが揃っていないか、保存処理が停止中のため、オンライン保全を中止しました。JSONバックアップで退避し、アカウントの状態を確認してください。");
    }
    const localHash = await hashSnapshot(payload);
    if (!confirm("復旧キーを発行し、この端末の全アカウントデータをオンラインへ初回保存します。復旧キーのファイルは別の安全な場所に保管してください。データ更新でキーは変わりませんが、キーを紛失すると復元できません。続けますか？")) return false;
    const key = "LBT1-" + randomToken(32);
    const result = await callRecovery({ action: "create_recovery", recoveryKey: key, payload });
    if (!writeStorage(RECOVERY_KEY, key)) {
      downloadRecoveryKeyFile(key);
      throw new Error("復旧キーのファイルをダウンロードしましたが、この端末の保存領域には保存できませんでした。ファイルを安全に保管し、次回もキーを入力してください。");
    }
    writeSyncBaseline(localHash, result.revision || 1);
    setEnabled(true);
    downloadRecoveryKeyFile(key);
    emit({
      mode: "recovery",
      remoteExists: true,
      revision: Number(result.revision) || 1,
      recoveryKeyEnabled: true,
      conflict: false,
      label: result._mirror && result._mirror.ok ? "二重保全済み"
        : result._provider === "cloudflare" ? "Cloudflare D1へ保全済み・Supabase容量上限"
          : "Supabaseへ保全済み・Cloudflare複製未確認",
      message: result._mirror && result._mirror.ok
        ? "復旧キーとデータをSupabase・Cloudflareの両方へ保存しました。同じキーを継続して使えます。"
        : result._provider === "cloudflare"
          ? "このデータはSupabaseの1MiB上限を超えたため、Cloudflare D1へ保存しました。復旧キーは変わりません。JSONバックアップも別途保管してください。"
          : "復旧キーを発行し、Supabaseへの保存は完了しましたが、Cloudflareへの複製は確認できません。復旧キーとJSONバックアップを別の安全な場所にも保管してください。"
    });
    return true;
  }
  async function restoreWithKey(rawKey) {
    const key = String(rawKey || "").trim();
    if (!/^LBT1-[A-Za-z0-9_-]{40,50}$/.test(key)) throw new Error("復旧キーを「LBT1-」から最後まで入力してください。");
    const remote = await getRemote({ recoveryKey: key });
    if (!remote.found || !remote.payload) throw new Error("この復旧キーに対応するバックアップが見つかりません。");
    const restored = await restorePayload(remote.payload, Number(remote.revision), key);
    if (restored && (remote.mirrorSynced === false || remote.secondaryUnavailable || remote.repairPending)) {
      emit({ label: "復元済み・二重保全は未確認", message: "データを復元しましたが、両方の保全先が同じ最新世代であることは確認できていません。JSONバックアップも保管してください。" });
    }
    return Boolean(restored);
  }
  async function restoreCloud() {
    const remote = await getRemote();
    if (!remote.found || !remote.payload) throw new Error("復元できるオンラインバックアップが見つかりません。復旧キーを確認してください。");
    const restored = await restorePayload(remote.payload, Number(remote.revision), readRecoveryKey());
    if (restored && (remote.mirrorSynced === false || remote.secondaryUnavailable || remote.repairPending)) {
      emit({ label: "復元済み・二重保全は未確認", message: "データを復元しましたが、両方の保全先が同じ最新世代であることは確認できていません。JSONバックアップも保管してください。" });
    }
    return Boolean(restored);
  }
  async function loadHistory() {
    const key = readRecoveryKey();
    if (!key) throw new Error("過去のバックアップ世代を取得するには復旧キーが必要です。");
    const results = await Promise.all([
      callProvider(RECOVERY_ENDPOINT, { action: "history", recoveryKey: key }, "supabase")
        .then((data) => ({ ok: true, data })).catch((error) => ({ ok: false, error })),
      callProvider(CLOUDFLARE_RECOVERY_ENDPOINT, { action: "history", recoveryKey: key }, "cloudflare")
        .then((data) => ({ ok: true, data })).catch((error) => ({ ok: false, error }))
    ]);
    const usable = results.filter((item) => item.ok && item.data.found).map((item) => item.data);
    if (!usable.length) {
      const present = results.some((item) => item.ok);
      if (present) return [];
      throw new Error("過去のバックアップ世代を取得できませんでした。");
    }
    const byRevision = new Map();
    usable.forEach((data) => (data.history || []).forEach((item) => {
      const revision = Number(item.revision);
      if (Number.isSafeInteger(revision) && revision > 0) {
        const previous = byRevision.get(revision);
        const payloadHash = String(item.payloadHash || item.payload_hash || "");
        const previousHash = String(previous && (previous.payloadHash || previous.payload_hash) || "");
        if (previousHash && payloadHash && previousHash !== payloadHash) {
          throw new Error("同じ世代番号の履歴に異なる内容があります。履歴の自動統合を停止しました。");
        }
        const savedAt = String(item.saved_at || item.updated_at || "");
        if (!previous || (!previousHash && payloadHash) || savedAt > String(previous.saved_at || "")) {
          byRevision.set(revision, { ...item, revision, payloadHash: payloadHash || previousHash });
        }
      }
    }));
    const history = [...byRevision.values()].sort((a, b) => b.revision - a.revision).slice(0, HISTORY_LIMIT);
    emit({ history });
    return history;
  }
  async function restorePayload(payload, revision, recoveryKey = null, guard = null) {
    if (recoveryKey && !confirmRecoveryKeyReplacement(recoveryKey)) {
      throw new Error("キーの置き換えをキャンセルしました。既存の復旧キーは変更されていません。端末データも復元していません。");
    }
    let local = collectLocalSnapshot({ enforceCloudLimit: false });
    let hasLocal = hasMeaningfulLocalData(local);
    if (hasLocal && !confirm("現在の端末にもデータがあります。復元前に現在の全アカウントデータをJSONファイルとしてダウンロードし、その後クラウドの内容で端末データを置き換えます。続けますか？")) return false;
    const valid = validateSnapshot(payload);
    if (guard && recoveryKey && guard.expectedLocalHash) {
      local = collectLocalSnapshot({ enforceCloudLimit: false });
      hasLocal = hasMeaningfulLocalData(local);
      if (await hashSnapshot(local) !== guard.expectedLocalHash) {
        pendingComparison = null;
        emit({ comparison: null, label: "ローカルデータが変更されました", message: "確認ダイアログを開いている間に端末内データが変わりました。復元を中止しました。再照合してください。" });
        throw new Error("確認後にローカルデータが変更されています。再照合してください。");
      }
    }
    if (guard && recoveryKey) {
      const latest = await getRemote({ recoveryKey });
      const latestPlainHash = latest.found && latest.payload ? await hashSnapshot(latest.payload) : "";
      if (!latest.found || !latest.payload || Number(latest.revision) !== Number(guard.expectedRemoteRevision)
        || (guard.expectedRemoteHash && latestPlainHash !== guard.expectedRemoteHash)) {
        pendingComparison = null;
        emit({ comparison: null, label: "クラウドが更新されました", message: "確認中にクラウド側が更新されました。端末データは置き換えていません。再照合してください。" });
        throw new Error("クラウド側の世代が変わりました。再照合してください。");
      }
    }
    if (hasLocal) downloadSnapshot(local, "before-cloud-restore");
    removeStorage(LOCAL_HISTORY_RESTORE_PENDING_KEY);
    applySnapshot(valid, { revision, enableSync: true });
    const recoveryKeySaved = recoveryKey ? rememberRecoveryKey(recoveryKey) : true;
    writeSyncBaseline(await hashSnapshot(valid), revision);
    setEnabled(true);
    emit({
      remoteExists: true, revision, conflict: false,
      label: recoveryKey && !recoveryKeySaved ? "復元済み・キーを別途保管してください" : "バックアップを復元しました",
      message: recoveryKey && !recoveryKeySaved
        ? "データを復元しましたが、この端末には復旧キーを保存できませんでした。ダウンロードしたキーのファイルを安全に保管してください。"
        : "バックアップを端末へ復元しました。アカウント選択画面から作業を再開できます。"
    });
    announceRestored();
    return true;
  }
  async function restoreFromFile(file) {
    if (!file) return false;
    if (Number(file.size) > MAX_JSON_BACKUP_BYTES) {
      throw new Error("JSONバックアップは100MBまでです。ファイルの大きさを確認してください。");
    }
    const text = await file.text();
    let payload;
    try { payload = JSON.parse(text); } catch (_) { throw new Error("JSONファイルを読み取れませんでした。"); }
    validateSnapshot(payload, { enforceCloudLimit: false });
    const local = collectLocalSnapshot({ enforceCloudLimit: false });
    const hasLocal = hasMeaningfulLocalData(local);
    if (hasLocal && !confirm("現在の全アカウントデータをJSONファイルへ退避し、選んだバックアップで置き換えます。続けますか？")) return false;
    if (hasLocal) downloadSnapshot(local, "before-json-restore");
    applySnapshot(payload, { enableSync: false, enforceCloudLimit: false });
    removeStorage(ENABLED_KEY);
    removeStorage(REVISION_KEY);
    removeStorage(BASELINE_HASH_KEY);
    removeStorage(BASELINE_KIND_KEY);
    removeStorage(LAST_SYNC_CHECK_KEY);
    removeStorage(LAST_VERIFIED_AT_KEY);
    removeStorage(LAST_VERIFIED_KEY_HASH_KEY);
    removeStorage(LOCAL_HISTORY_RESTORE_PENDING_KEY);
    pendingComparison = null;
    emit({ mode: "local", label: "JSONから復元しました", message: "ローカルJSONから復元しました。オンラインへは送信していません。", remoteExists: false, revision: 0, conflict: false, comparison: null });
    announceRestored();
    return true;
  }
  async function getHistoricalSnapshot(revision, recoveryKey = null) {
    const key = validRecoveryKey(recoveryKey || readRecoveryKey());
    const wanted = Number(revision);
    if (!Number.isSafeInteger(wanted) || wanted < 1) throw new Error("取得する過去世代を選んでください。");
    const results = await Promise.all([
      callProvider(RECOVERY_ENDPOINT, { action: "get_revision", revision: wanted, recoveryKey: key }, "supabase")
        .then((data) => ({ ok: true, data })).catch((error) => ({ ok: false, error })),
      callProvider(CLOUDFLARE_RECOVERY_ENDPOINT, { action: "get_revision", revision: wanted, recoveryKey: key }, "cloudflare")
        .then((data) => ({ ok: true, data })).catch((error) => ({ ok: false, error }))
    ]);
    const available = results.filter((item) => item.ok && item.data.found && item.data.payload);
    if (!available.length) {
      const errors = results.filter((item) => !item.ok).map((item) => item.error?.message || "");
      throw new Error(errors.join(" / ") || "指定した過去世代は保管されていないか、保持期間を過ぎています。");
    }
    const hashes = available.map((item) => String(item.data.payloadHash || item.data.payload_hash || ""));
    if (hashes.length > 1 && hashes[0] && hashes[1] && hashes[0] !== hashes[1]) {
      throw new Error("SupabaseとCloudflareの同じ過去世代に異なるデータがあります。安全のため取得を停止しました。");
    }
    const selected = available[0].data;
    const opened = await openSealedBackup(selected.payload, key);
    const payload = validateSnapshot(opened, { enforceCloudLimit: false });
    return {
      payload,
      revision: wanted,
      payloadHash: await hashSnapshot(payload),
      provider: available[0].data._provider || "supabase",
      mirrorAvailable: available.length === 2
    };
  }

  async function restoreRevision(revision) {
    const key = readRecoveryKey();
    if (!key) throw new Error("過去の世代を取り込むには復旧キーが必要です。");
    const currentHead = await getRemote({ metadataOnly: true, recoveryKey: key });
    if (!currentHead.found) throw new Error("オンライン保全データが見つかりません。");
    const selected = await getHistoricalSnapshot(revision, key);
    const latestHead = await getRemote({ metadataOnly: true, recoveryKey: key });
    if (!latestHead.found || Number(latestHead.revision) !== Number(currentHead.revision)) {
      const error = new Error("過去世代の取得中にクラウドの最新状態が変わりました。再確認してください。");
      error.status = 409;
      throw error;
    }
    const local = collectLocalSnapshot({ enforceCloudLimit: false });
    const localHash = await hashSnapshot(local);
    const syncWasEnabled = readStorage(ENABLED_KEY) === "1";
    if (hasMeaningfulLocalData(local)
      && !confirm("選択した過去世代をこの端末だけに取り込みます。クラウドの最新世代と他端末のデータは変更しません。現在の端末データはJSONファイルにも退避します。続けますか？")) return false;
    if (hasMeaningfulLocalData(local)) downloadSnapshot(local, "before-local-history-restore");
    if (await hashSnapshot(collectLocalSnapshot({ enforceCloudLimit: false })) !== localHash) {
      throw new Error("確認中にこの端末のデータが変更されたため、取り込みを中止しました。");
    }
    applySnapshot(selected.payload, { enableSync: syncWasEnabled, enforceCloudLimit: false });
    writeStorage(LOCAL_HISTORY_RESTORE_PENDING_KEY, "1");
    emit({
      localHistoryRestorePending: true,
      remoteExists: true,
      revision: Number(latestHead.revision),
      conflict: false,
      label: "過去世代をこの端末へ取り込みました",
      message: "世代 " + selected.revision + " の内容をこの端末だけに取り込みました。共有データへの自動反映は一時停止中です。共有する場合は「この端末の復元内容を共有」を選択してください。"
    });
    announceRestored();
    return true;
  }

  async function publishLocalHistoryRestore() {
    if (readStorage(LOCAL_HISTORY_RESTORE_PENDING_KEY) !== "1") return false;
    if (!confirm(
      "この端末に取り込んだ過去世代の内容を共有データへ反映します。\n\n" +
      "他端末にも変更が伝わります。最新の共有内容と比較し、安全に統合できない項目があれば選択を求めます。\n\n続けますか？"
    )) return false;
    removeStorage(LOCAL_HISTORY_RESTORE_PENDING_KEY);
    writeStorage(LAST_SYNC_CHECK_KEY, String(Date.now() - SYNC_INTERVAL_MS));
    setEnabled(true);
    emit({ localHistoryRestorePending: false, label: "復元内容を共有する準備ができました", message: "端末と共有データを比較しています。" });
    await syncAutomatically();
    return true;
  }

  async function restoreCloudRevision(revision) {
    const key = readRecoveryKey();
    if (!key) throw new Error("共有データ全体を過去世代へ戻すには復旧キーが必要です。");
    const currentHead = await getRemote({ metadataOnly: true, recoveryKey: key });
    if (!currentHead.found) throw new Error("オンライン保全データが見つかりません。");
    const selected = await getHistoricalSnapshot(revision, key);
    const local = collectLocalSnapshot({ enforceCloudLimit: false });
    const localHash = await hashSnapshot(local);
    if (!confirm(
      "共有データ全体を世代 " + selected.revision + " に戻します。\n\n" +
      "この操作はクラウドの最新世代を新しい世代として更新し、同じ復旧キーを使う他端末にも影響します。\n" +
      "現在のクラウド世代は履歴に残します。現在の端末データもJSONへ退避します。\n\n続けますか？"
    )) return false;
    if (hasMeaningfulLocalData(local)) downloadSnapshot(local, "before-shared-history-restore");
    const latestHead = await getRemote({ metadataOnly: true, recoveryKey: key });
    if (!latestHead.found || Number(latestHead.revision) !== Number(currentHead.revision)) {
      throw new Error("確認中にクラウドの最新世代が変わりました。共有データの復元を中止しました。");
    }
    const result = await callRecovery({
      action: "restore_revision",
      revision: Number(selected.revision),
      expectedRevision: Number(currentHead.revision),
      recoveryKey: key
    });
    if (!result.found || !result.payload) throw new Error("共有データ全体の復元に失敗しました。");
    const opened = validateSnapshot(await openSealedBackup(result.payload, key), { enforceCloudLimit: false });
    const restoredHash = await hashSnapshot(opened);
    if (restoredHash !== selected.payloadHash) {
      throw new Error("クラウドの復元結果が選択した過去世代と一致しません。クラウド履歴を保持しているため、最新状態を再照合してください。");
    }
    if (await hashSnapshot(collectLocalSnapshot({ enforceCloudLimit: false })) !== localHash) {
      emit({
        label: "クラウド全体を復元・端末への反映は保留",
        message: "共有クラウドは世代 " + selected.revision + " の内容で新しい世代へ更新しましたが、処理中にこの端末の編集が発生したため端末への反映は行っていません。端末データは残っています。再照合してください。"
      });
      return false;
    }
    removeStorage(LOCAL_HISTORY_RESTORE_PENDING_KEY);
    applySnapshot(opened, { revision: Number(result.revision), enableSync: true, enforceCloudLimit: false });
    writeSyncBaseline(restoredHash, Number(result.revision));
    setEnabled(true);
    emit({
      remoteExists: true,
      revision: Number(result.revision),
      conflict: false,
      label: "共有データ全体を過去世代へ復元しました",
      message: "世代 " + selected.revision + " の内容を新しいクラウド世代として保存しました。次回同期から他端末にも反映されます。"
    });
    announceRestored();
    return true;
  }
  async function disableOnline() {
    if (!confirm("この端末の自動同期を停止します。保存済みクラウドデータも復旧キーも削除されません。手動での復元や同期は引き続き利用できます。続けますか？")) return false;
    setEnabled(false);
    emit({
      mode: readRecoveryKey() ? "recovery" : "local",
      label: "自動同期停止中",
      message: "この端末の自動同期を停止しました。復旧キーとクラウドデータはそのまま有効です。復旧キーは変更・再発行されません。データ更新でも同じキーを使い続けます。"
    });
    return true;
  }
  async function syncAutomatically() {
    if (readStorage(ENABLED_KEY) !== "1" || restoring || !navigator.onLine) return;
    if (readStorage(LOCAL_HISTORY_RESTORE_PENDING_KEY) === "1") {
      emit({
        localHistoryRestorePending: true,
        label: "過去世代の共有は保留中",
        message: "この端末だけに取り込んだ過去世代は共有クラウドへ自動反映しません。共有する場合は明示的に実行してください。"
      });
      return;
    }
    if (pendingMerge) return;
    if (syncPromise) return syncPromise;
    const key = readRecoveryKey();
    if (!key) return;
    let retryAfterFailure = false;
    syncPromise = (async () => {
      // Do not advance the persisted checkpoint until this run finishes. If the tab or
      // browser closes mid-upload, the next open must retry immediately rather than wait another hour.
      // Capture the complete current browser-local account set only when a checkpoint is due.
      const payload = collectLocalSnapshot();
      const localHash = await hashSnapshot(payload);
      if (!hasCompleteMeaningfulAccountData(payload)) {
        emit({
          conflict: false,
          label: "自動保全を保留中",
          message: "ローカルのアカウント索引または本体が不足・破損している可能性があるため、不完全な内容の自動アップロードを停止しました。端末内データは変更していません。JSON退避と内容確認を行ってください。"
        });
        return;
      }
      const current = await getRemote({ metadataOnly: true });
      if (!current.found) {
        emit({ label: "同期待ち", message: "オンライン保全が見つかりません。復旧キーと初回保存を確認してください。ローカルの最新データはこの端末に保存されています。" });
        return;
      }
      const known = Number(readStorage(REVISION_KEY) || 0);
      const baselineHash = String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase();
      const baselineTrusted = readStorage(BASELINE_KIND_KEY) === "plaintext-v1"
        && /^[a-f0-9]{64}$/.test(baselineHash) && known > 0;
      const same = Boolean(baselineTrusted && baselineHash === localHash
        && known === Number(current.revision));

      if (!baselineTrusted || !known || known !== Number(current.revision)) {
        // Existing clients can carry a stale/untagged baseline. Re-read and decrypt the
        // current vault, then merge disjoint account sets instead of perpetuating a false conflict.
        const latest = await getRemote({ recoveryKey: key });
        if (!latest.found || !latest.payload) throw new Error("最新のオンライン保全データを復号できませんでした。");
        const latestHash = await hashSnapshot(latest.payload);
        if (latestHash === localHash) {
          writeSyncBaseline(localHash, latest.revision);
          const dualProtected = latest.mirrorSynced !== false && !latest.secondaryUnavailable && !latest.repairPending;
          emit({
            conflict: false, remoteExists: true, revision: Number(latest.revision),
            label: dualProtected ? "二重保全・同期済み" : "保全先の一部が未確認",
            mirrorSynced: dualProtected,
            message: "既存の同期競合表示を解消しました。暗号化バックアップを復号して端末の内容と照合した結果、一致したため同期基準だけを更新しました。"
          });
          return;
        }

        let threeWay = null;
        if (baselineTrusted && known > 0 && known < Number(latest.revision)) {
          try {
            const base = await getHistoricalSnapshot(known, key);
            if (base && await hashSnapshot(base.payload) === baselineHash) {
              threeWay = mergeThreeWaySnapshots(base.payload, payload, latest.payload);
            }
          } catch (_) {
            /* A pruned/missing common generation falls back to the conservative legacy merge. */
          }
        }
        if (threeWay && threeWay.invalid) {
          emit({
            conflict: true,
            remoteExists: true,
            revision: Number(latest.revision),
            label: "同期データの完全性を確認できません",
            message: "三者比較の統合結果を完全なアカウントデータとして検証できませんでした。自動反映を止めています。JSON退避後に手動で照合してください。"
          });
          return;
        }
        if (threeWay && threeWay.conflicts.length) {
          pendingMerge = {
            key,
            base: null,
            local: payload,
            remote: latest.payload,
            localHash,
            remoteHash: latestHash,
            revision: Number(latest.revision),
            baseRevision: known,
            conflicts: threeWay.conflicts
          };
          emit({
            mergeReview: threeWay.conflicts,
            conflict: true,
            remoteExists: true,
            revision: Number(latest.revision),
            label: "一部の項目で確認が必要",
            message: "変更が重ならない項目は自動統合できますが、同じ項目に異なる変更があります。該当項目だけ選択してください。未解決の間は自動上書きを停止します。"
          });
          return;
        }
        const merged = threeWay?.snapshot || mergeUnambiguousSnapshots(payload, latest.payload, {
          preferCloudChanges: baselineTrusted && baselineHash === localHash
        });
        if (merged) {
          const mergedHash = await hashSnapshot(merged);
          const stillCurrent = await hashSnapshot(collectLocalSnapshot({ enforceCloudLimit: false })) === localHash;
          if (!stillCurrent) {
            writeStorage(LAST_SYNC_CHECK_KEY, String(Date.now() - SYNC_INTERVAL_MS));
            emit({ conflict: false, label: "ローカル更新を検出", message: "照合中に端末データが更新されました。最新内容を次のチェックで保全します。古いスナップショットは送信していません。" });
            return;
          }
          const latestHead = await getRemote({ metadataOnly: true });
          if (!latestHead.found || Number(latestHead.revision) !== Number(latest.revision)) {
            const changedError = new Error("照合中にクラウド側の世代が更新されました。再照合してください。");
            changedError.status = 409;
            throw changedError;
          }
          let savedRevision = Number(latest.revision);
          let result = null;
          if (mergedHash !== latestHash) {
            result = await callRecovery({
              action: "backup", expectedRevision: Number(latest.revision), payload: merged, recoveryKey: key
            });
            if (result.conflict) {
              const conflictError = new Error("同期中にクラウド側が更新されました。再照合してください。");
              conflictError.status = 409;
              throw conflictError;
            }
            if (!result.found) throw new Error("統合したオンライン保全データを保存できませんでした。");
            savedRevision = Number(result.revision);
          }
          const localStillCurrent = await hashSnapshot(collectLocalSnapshot({ enforceCloudLimit: false })) === localHash;
          if (!localStillCurrent) {
            /* Keep the pre-merge baseline. The next run must three-way merge
               the extra local edits against the just-written cloud generation. */
            writeStorage(LAST_SYNC_CHECK_KEY, String(Date.now() - SYNC_INTERVAL_MS + SYNC_RETRY_MS));
            retryAfterFailure = true;
            emit({
              conflict: false,
              remoteExists: true,
              revision: savedRevision,
              label: "クラウド統合済み・端末に追加編集あり",
              message: "安全な差分をクラウドへ統合しました。処理中にこの端末へ追加編集が発生したため、その編集は保持し、前回の共通基準を維持して15分後に再比較します。"
            });
            return;
          }
          if (mergedHash !== localHash) {
            applySnapshot(merged, {
              enableSync: true,
              revision: savedRevision,
              removedAccountIds: threeWay?.removedAccountIds || []
            });
            announceRestored();
          }
          writeSyncBaseline(mergedHash, savedRevision);
          const dualProtected = result
            ? Boolean(result._mirror && result._mirror.ok)
            : latest.mirrorSynced !== false && !latest.secondaryUnavailable && !latest.repairPending;
          emit({
            conflict: false, mergeReview: null, remoteExists: true, revision: savedRevision,
            label: dualProtected ? "差分を統合・二重保全済み" : "差分を統合・保全済み",
            mirrorSynced: dualProtected,
            message: mergedHash === latestHash
              ? "クラウド側だけの変更をこの端末へ反映しました。クラウドの世代は増やしていません。"
              : "前回の共通世代から三者比較し、競合しない項目だけを統合して新しい保全世代を作成しました。変更のない項目は書き換えていません。"
          });
          return;
        }

        const actualDivergence = baselineTrusted && baselineHash !== localHash;
        emit({
          conflict: actualDivergence,
          remoteExists: true,
          revision: Number(latest.revision),
          label: actualDivergence ? "同期競合あり" : "同期内容の確認が必要",
          message: actualDivergence
            ? "同じアカウントIDの内容が端末とクラウドで異なり、双方に変更がある可能性があります。自動統合はせず、保全パネルで差分を確認してください。"
            : "旧バージョンの同期基準がない状態で同じアカウントの内容が異なっています。誤った側で上書きしないよう自動更新を止めました。保全パネルで差分を確認してください。"
        });
        return;
      }

      if (same) {
        const verified = await verifyRemoteSnapshotIfDue(key, localHash, current.revision);
        const dualProtected = current.mirrorSynced !== false && !current.secondaryUnavailable && !current.repairPending;
        emit({ conflict: false, remoteExists: true, revision: Number(current.revision),
          label: dualProtected ? "二重保全・同期済み" : "単一保全先で同期済み・要確認",
          mirrorSynced: dualProtected,
          message: verified
            ? "月次のバックアップ整合性検証が完了しました。暗号化バックアップを実際に取得・復号し、保存内容とハッシュを確認しました。次回は1時間後に確認します。"
            : "ローカルの内容は前回保全時から変わっていません。新しい世代は作成せず、次回は1時間後に確認します。" });
        return;
      }

      // Same known revision means only the local snapshot may have changed. Compare
      // decrypted content first to repair legacy ciphertext-hash baselines without duplicates.
      const latest = await getRemote({ recoveryKey: key });
      if (!latest.found || !latest.payload) throw new Error("最新のオンライン保全データを復号できませんでした。");
      const latestHash = await hashSnapshot(latest.payload);
      if (latestHash === localHash) {
        writeSyncBaseline(localHash, latest.revision);
        emit({ conflict: false, remoteExists: true, revision: Number(latest.revision),
          label: "二重保全・同期済み",
          message: "復号した保全データとローカルの最新データが一致しました。重複した世代は作成しません。" });
        return;
      }
      if (Number(latest.revision) !== Number(current.revision)) {
        emit({ conflict: true, remoteExists: true, revision: Number(latest.revision),
          label: "同期競合あり",
          message: "照合中にクラウド側の世代が更新されました。安全のため自動アップロードを停止しました。再照合してください。" });
        return;
      }

      const result = await callRecovery({
        action: "backup", expectedRevision: Number(current.revision), payload, recoveryKey: key,
        preferCloudflare: current.primaryCapacityBlocked === true
      });
      if (result.conflict) {
        const conflictError = new Error("同期競合が発生しました。最新状態を再読込して比較してください。");
        conflictError.status = 409;
        throw conflictError;
      }
      if (!result.found) throw new Error("オンライン保存先を確認できませんでした。");
      writeSyncBaseline(localHash, result.revision);
      const dualProtected = result._mirror && result._mirror.ok;
      const cloudflareOnly = result._provider === "cloudflare" && !dualProtected;
      emit({ conflict: false, remoteExists: true, revision: Number(result.revision),
        label: dualProtected ? "二重保全済み"
          : cloudflareOnly ? "Cloudflare D1へ保全済み・Supabase容量上限"
            : "Supabase保全済み・Cloudflare複製未確認",
        message: dualProtected
          ? "この時点の最新ローカル全アカウントデータをSupabase・Cloudflareへ保全しました。前の世代は履歴に残っています。次回は1時間後に確認します。"
          : cloudflareOnly
            ? "Supabaseの1MiB上限を超えたためCloudflare D1へ最新データを保全しました。前の世代はD1の履歴に残しています。次回は1時間後に確認します。"
            : "最新ローカル全アカウントデータをSupabaseへ保存しましたが、Cloudflareへの複製は未確認です。次の確認は1時間後です。" });
    })().catch((error) => {
      const message = error.message || "同期に失敗しました。";
      const conflict = Number(error.status) === 409 || /同期競合|世代が分岐|同じ世代に異なる/.test(message);
      if (conflict) markSyncCheck();
      else {
        writeStorage(LAST_SYNC_CHECK_KEY, String(Date.now() - SYNC_INTERVAL_MS + SYNC_RETRY_MS));
        retryAfterFailure = true;
      }
      emit({
        conflict,
        label: conflict ? "同期競合あり" : "同期待ち",
        message: conflict
          ? message + " 自動上書きは停止しました。ローカルデータはこの端末に残っています。"
          : message + " ローカルデータは保存済みです。15分後に再試行します。"
      });
    }).finally(() => {
      if (!retryAfterFailure) markSyncCheck();
      syncPromise = null;
      scheduleSync({ reset: true });
    });
    return syncPromise;
  }
  function scheduleSync(options = {}) {
    if (restoring || readStorage(ENABLED_KEY) !== "1") return;
    const immediate = options.immediate === true;
    const reset = options.reset === true;
    if (syncTimer && !reset && !immediate) return;
    if (syncTimer) {
      clearTimeout(syncTimer);
      syncTimer = null;
    }
    let lastCheck = Number(readStorage(LAST_SYNC_CHECK_KEY) || 0);
    if (!Number.isFinite(lastCheck) || lastCheck <= 0) {
      markSyncCheck();
      lastCheck = Number(readStorage(LAST_SYNC_CHECK_KEY) || Date.now());
    }
    const delay = immediate ? 0 : Math.max(0, lastCheck + SYNC_INTERVAL_MS - Date.now());
    syncTimer = setTimeout(() => {
      syncTimer = null;
      syncAutomatically();
    }, delay);
  }

  async function initialize() {
    if (initialized) return;
    initialized = true;
    await refresh();
    if (readStorage(ENABLED_KEY) === "1") {
      const trustedBaseline = readStorage(BASELINE_KIND_KEY) === "plaintext-v1"
        && /^[a-f0-9]{64}$/.test(String(readStorage(BASELINE_HASH_KEY) || ""))
        && Number(readStorage(REVISION_KEY) || 0) > 0;
      if (!trustedBaseline || !Number(readStorage(LAST_SYNC_CHECK_KEY) || 0)) {
        writeStorage(LAST_SYNC_CHECK_KEY, String(Date.now() - SYNC_INTERVAL_MS));
      }
      scheduleSync();
    }
  }

  /* React panel: shown in both initial SINNER SELECT and account-management overlay. */
  function CloudBackupPanel({ compact = false } = {}) {
    const [view, setView] = React.useState(getStatus());
    const [recoveryDraft, setRecoveryDraft] = React.useState("");
    const [showRecoveryKey, setShowRecoveryKey] = React.useState(false);
    const [mergeChoices, setMergeChoices] = React.useState({});
    const fileInput = React.useRef(null);
    React.useEffect(() => {
      const onStatus = (event) => setView({ ...event.detail });
      window.addEventListener("lbt:cloud-backup-status", onStatus);
      initialize().catch((error) => emit({ label: "オンライン保全を初期化できません", message: error.message || "設定を確認してください。" }));
      return () => window.removeEventListener("lbt:cloud-backup-status", onStatus);
    }, []);
    React.useEffect(() => { setMergeChoices({}); }, [view.mergeReview]);
    const run = async (fn) => {
      emit({ busy: true });
      try { await fn(); }
      catch (error) { emit({ busy: false, label: "処理を完了できませんでした", message: error.message || "処理に失敗しました。ローカルデータはそのままです。" }); }
      finally { emit({ busy: false }); }
    };
    const button = (label, onClick, extraClass = "", disabled = false) => h("button", {
      type: "button",
      className: "acct-upload-btn lbt-cloud-btn " + extraClass,
      disabled: view.busy || disabled,
      onClick,
    }, label);
    const hasKey = Boolean(view.hasRecoveryKey);
    const currentRecoveryKey = hasKey ? readRecoveryKey() : null;
    const comparison = view.comparison;
    const copyRecoveryKey = async () => {
      const key = readRecoveryKey();
      if (!key) throw new Error("この端末には復旧キーが保存されていません。保管している復旧キーのファイルから入力してください。");
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(key);
      } else {
        const field = document.createElement("textarea");
        field.value = key;
        field.setAttribute("readonly", "readonly");
        field.style.position = "fixed";
        field.style.opacity = "0";
        document.body.appendChild(field);
        field.select();
        const copied = Boolean(document.execCommand?.("copy"));
        field.remove();
        if (!copied) throw new Error("このブラウザーでは自動コピーできません。表示した復旧キーを選択してコピーしてください。");
      }
      emit({ message: "復旧キーをコピーしました。共有先や公開チャンネルへ貼り付けないよう注意してください。" });
    };
    const comparisonTime = (value) => {
      const date = new Date(value || "");
      return Number.isNaN(date.getTime()) ? "不明" : date.toLocaleString();
    };
    return h("details", { className: "lbt-cloud-panel" + (compact ? " is-compact" : ""), "aria-label": "オンライン保全（復旧キー方式）" },
      h("summary", { className: "lbt-cloud-summary" },
        h("div", { className: "lbt-cloud-heading" },
          h("strong", null, "オンライン保全（復旧キー方式）"),
          h("span", { className: "lbt-cloud-state" }, view.label || "ローカル保存")
        ),
        h("span", { className: "lbt-cloud-chevron", "aria-hidden": "true" }, "⌄")
      ),
      h("div", { className: "lbt-cloud-content" },
      h("p", { className: "lbt-cloud-description" }, "編集内容はこの端末へ自動保存されます。オンライン保全は1時間ごとに最新の変更をまとめて保存し、他端末との引継ぎにも使えます。"),
      h("p", { className: "lbt-cloud-message", role: "status", "aria-live": "polite" }, view.message),
      h("section", { className: "lbt-cloud-section", "aria-label": "この端末を引継ぎ元にする" },
        h("h3", null, "この端末を引継ぎ元にする"),
        !hasKey ? h("p", { className: "lbt-cloud-provider-note" }, "初回だけオンライン保全を設定します。発行した復旧キーを別端末でも使います。")
          : h("p", { className: "lbt-cloud-account" }, "この端末はオンライン保全に接続されています。復旧キーは他端末への引継ぎにも使えます。"),
      hasKey ? h("section", { className: "lbt-cloud-key-access", "aria-label": "保存済み復旧キー" },
        h("div", { className: "lbt-cloud-actions" },
          button(showRecoveryKey ? "復旧キーを隠す" : "復旧キーを表示",
            () => setShowRecoveryKey((visible) => !visible)),
          button("復旧キーをコピー", () => run(copyRecoveryKey))
        ),
        showRecoveryKey ? h("code", { className: "lbt-cloud-key-value" },
          currentRecoveryKey || "この端末に復旧キーが保存されていません"
        ) : null,
        h("p", { className: "lbt-cloud-key-note" },
          "この端末に保存された復旧キーを表示・コピーします。表示したキーは他人に知られると保全データへアクセスされるため、画面共有や公開チャンネルへの貼り付けに注意してください。"
        )
      ) : null,
      h("div", { className: "lbt-cloud-actions" },
        !hasKey && !comparison ? button("オンライン保全を開始", () => run(createRecoveryKey), "is-primary") : null
      ),
      h("p", { className: "lbt-cloud-key-note" }, "別端末へ引き継ぐときは、この端末に表示・保存された復旧キーを新しい端末へ入力してください。"),
      ),
      h("section", { className: "lbt-cloud-section", "aria-label": "別端末から引き継ぐ" },
        h("h3", null, "別端末から引き継ぐ"),
        h("p", { className: "lbt-cloud-section-note" }, "引継ぎ先の端末で復旧キーを入力すると、変更内容を照合して取り込みます。"),
      view.localHistoryRestorePending ? h("div", { className: "lbt-cloud-merge-review" },
        h("strong", null, "過去世代をこの端末だけに取り込みました"),
        h("p", null, "共有データへの自動反映は停止しています。共有する操作を行うまで、他端末の内容は変更されません。"),
        button("この端末の復元内容を共有", () => run(publishLocalHistoryRestore), "is-primary")
      ) : null,
      h("div", { className: "lbt-cloud-recovery" },
        h("label", { htmlFor: "lbt-cloud-recovery-key" }, "引継ぎ元の復旧キー"),
        h("div", { className: "lbt-cloud-recovery-row" },
          h("input", {
            id: "lbt-cloud-recovery-key",
            type: "text",
            value: recoveryDraft,
            maxLength: 56,
            autoComplete: "off",
            spellCheck: false,
            placeholder: "LBT1-…",
            onChange: (event) => setRecoveryDraft(event.target.value)
          }),
          button(recoveryDraft.trim() ? "このキーを照合" : hasKey ? "ローカル・クラウドを比較" : "このキーを照合",
            () => run(() => compareLocalAndCloud(recoveryDraft.trim() || null)), "is-primary")
        )
      ),
      Array.isArray(view.mergeReview) && view.mergeReview.length ? h("section", { className: "lbt-cloud-merge-review", "aria-label": "競合した項目の選択" },
        h("div", { className: "lbt-cloud-compare-heading" },
          h("strong", null, "競合した項目だけ選択してください"),
          h("span", null, view.mergeReview.length + "件")
        ),
        h("p", null, "変更が重ならない項目は自動統合済みです。以下の項目だけ、この端末かクラウドのどちらを残すか選択します。"),
        view.mergeReview.map((item, index) => h("div", { className: "lbt-cloud-conflict-row", key: item.id },
          h("strong", null, item.label + (item.path?.length
            ? " / " + (item.storageKey === "lbt_accounts_index" && item.path[0] === "accounts"
              ? "アカウントの追加・削除" : item.path.join(" › "))
            : "")),
          h("div", { className: "lbt-cloud-conflict-values" },
            h("div", null, h("span", null, "この端末"), h("code", null, item.localPreview)),
            h("div", null, h("span", null, "クラウド"), h("code", null, item.remotePreview))
          ),
          h("label", { htmlFor: "lbt-sync-conflict-" + index }, "残す内容"),
          h("select", {
            id: "lbt-sync-conflict-" + index,
            value: mergeChoices[item.id] || "",
            onChange: (event) => setMergeChoices((previous) => ({ ...previous, [item.id]: event.target.value }))
          },
            h("option", { value: "" }, "選択してください"),
            h("option", { value: "local" }, item.localPreview === "（削除）" ? "この端末側の削除" : "この端末の内容"),
            h("option", { value: "remote" }, item.remotePreview === "（削除）" ? "クラウド側の削除" : "クラウドの内容")
          )
        )),
        button("選択した内容で差分を同期", () => run(() => resolvePendingMerge(mergeChoices)), "is-primary",
          view.mergeReview.some((item) => !mergeChoices[item.id]))
      ) : null,
      comparison ? h("section", { className: "lbt-cloud-compare", "aria-label": "ローカルとクラウドの比較結果", role: "region" },
        h("div", { className: "lbt-cloud-compare-heading" },
          h("strong", null, comparison.title || "比較結果"),
          h("span", null, comparison.found ? "比較済み" : "未検出")
        ),
        h("p", null, comparison.explanation || ""),
        comparison.found ? h(React.Fragment, null,
          h("div", { className: "lbt-cloud-compare-grid" },
            h("div", { className: "lbt-cloud-compare-side" },
              h("strong", null, "この端末"),
              h("span", null, "アカウント数: " + comparison.localAccountCount),
              h("span", null, "最終同期世代: " + (comparison.localKnownRevision || "不明")),
              h("span", null, comparison.localMeaningful ? "有効なアカウントデータあり" : "有効なアカウントデータなし")
            ),
            h("div", { className: "lbt-cloud-compare-side" },
              h("strong", null, "クラウド"),
              h("span", null, "アカウント数: " + comparison.cloudAccountCount),
              h("span", null, "保全世代: " + comparison.remoteRevision),
              h("span", null, "最終更新: " + comparisonTime(comparison.remoteUpdatedAt))
            )
          ),
          h("p", { className: "lbt-cloud-compare-metrics" },
            "アカウントID一致率 ", comparison.identityOverlapPercent, "% ・ 内容一致率 ", comparison.contentMatchPercent, "% ・ 同一ID ", comparison.sameIdCount, "件 / 内容一致 ", comparison.sameContentCount, "件 / 内容変更 ", comparison.changedCount, "件"
          ),
          comparison.localOnlyCount ? h("p", null, "端末側だけのアカウント（最大5件）: " + comparison.localOnlyAccounts.join("、") + (comparison.localOnlyCount > 5 ? " ほか" : "")) : null,
          comparison.cloudOnlyCount ? h("p", null, "クラウド側だけのアカウント（最大5件）: " + comparison.cloudOnlyAccounts.join("、") + (comparison.cloudOnlyCount > 5 ? " ほか" : "")) : null,
          comparison.changedCount ? h("p", null, "内容が異なる同一IDのアカウント: " + comparison.changedAccounts.join("、") + (comparison.changedCount > 5 ? " ほか" : "")) : null,
          comparison.sameNameDifferentId?.length ? h("p", { className: "lbt-cloud-compare-warning" },
            "同名ですがIDが異なるアカウント候補があります（自動統合はしません）: ",
            comparison.sameNameDifferentId.map((item) => item.localName).join("、")
          ) : null,
          h("div", { className: "lbt-cloud-actions lbt-cloud-compare-actions" },
            comparison.relation === "identical" ? h("p", { className: "lbt-cloud-compare-equal" }, "すでに一致しているため、更新操作は不要です。") : null,
            button("クラウド側の変更をこの端末へ取り込む", () => run(restoreComparedCloud), "is-primary",
              comparison.relation === "identical" || (!comparison.cloudMeaningful && comparison.localMeaningful)),
            comparison.localMeaningful
              ? button("この端末の変更を共有データへ反映", () => run(updateCloudFromComparedLocal), "",
                comparison.relation === "identical")
              : h("p", { className: "lbt-cloud-compare-warning" }, "この端末に有効なデータがないため、空の内容でクラウドを上書きする操作は表示しません。")
          )
        ) : button("比較結果を閉じる", () => run(async () => {
          pendingComparison = null;
          setRecoveryDraft("");
          await refresh();
          emit({ comparison: null, label: "照合結果を閉じました", message: "ローカルデータは変更していません。保存先の状態を再確認しました。" });
        }))
      ) : null,
      ),
      h("section", { className: "lbt-cloud-section", "aria-label": "JSONファイルで退避・復旧" },
        h("h3", null, "JSONファイルで退避・復旧"),
        h("p", { className: "lbt-cloud-section-note" }, "オンライン保全とは別に、全アカウントをファイルへ保存できます。端末移行や緊急時の独立バックアップに使います。"),
        h("div", { className: "lbt-cloud-actions" },
          button("全アカウントをJSON保存", () => run(async () => exportLocalBackup())),
          button("JSONファイルから取り込む", () => fileInput.current?.click())
        ),
        h("input", {
          ref: fileInput,
          type: "file",
          accept: "application/json,.json",
          hidden: true,
          onChange: (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) run(() => restoreFromFile(file));
          }
        })
      ),
      h("details", { className: "lbt-cloud-advanced" },
        h("summary", null, "過去の世代・詳細設定"),
      view.remoteExists ? h(React.Fragment, null,
        h("div", { className: "lbt-cloud-actions" },
          hasKey ? button("過去の世代を確認", () => run(loadHistory)) : null
        ),
        Array.isArray(view.history) && view.history.length ? h("div", { className: "lbt-cloud-history" },
          h("strong", null, "復元できる過去の世代（Supabase: 毎時48＋日次14／Cloudflare: 毎時48＋日次30）"),
          view.history.map((item) => h("div", { className: "lbt-cloud-history-row", key: item.revision },
            h("span", null, "世代 " + item.revision + "・" + new Date(item.saved_at).toLocaleString()),
            button("この端末に取り込む", () => run(() => restoreRevision(item.revision)), "is-primary"),
            button("共有データ全体を戻す", () => run(() => restoreCloudRevision(item.revision)), "is-danger")
          ))
        ) : null
      ) : (hasKey && view.localMeaningful && !comparison) ? button("この端末のデータを初回保存", () => run(() => backupLocalToCloud({ force: false })), "is-primary") : null,
      h("div", { className: "lbt-cloud-actions" },
        hasKey ? button("この端末の自動同期を停止", () => run(disableOnline), "is-danger") : null,
        hasKey ? button("この端末から復旧キーを削除", () => run(removeLocalRecoveryKey), "is-danger") : null
      ),
      h("p", { className: "lbt-cloud-footnote" }, "復旧キー自体は保存せずハッシュのみを保持します。クラウドへ保存されるJSON本体は、復旧キーから導出した鍵でアプリ独自の暗号化（AES-256-GCM）を行い、平文は送信しません。暗号化に対応しない環境では平文で送ります。復旧キーはデータ更新・同期・世代変更・保存先切替で変化しません。LBT内に再発行操作はありません。公開チャンネルへ貼らず、別の安全な場所にもJSONバックアップを保管してください。")
      )
      )
    );
  }

  async function resolvePendingMerge(choices = {}) {
    const pending = pendingMerge;
    if (!pending) throw new Error("確認が必要な同期差分はありません。");
    const localNow = collectLocalSnapshot({ enforceCloudLimit: false });
    if (await hashSnapshot(localNow) !== pending.localHash) {
      pendingMerge = null;
      emit({ mergeReview: null, conflict: true, label: "端末データが更新されました", message: "差分確認後に端末データが変更されたため、古い比較結果を破棄しました。再照合してください。" });
      throw new Error("差分確認後に端末データが変更されています。再照合してください。");
    }
    const currentRemote = await getRemote({ recoveryKey: pending.key });
    const currentRemoteHash = currentRemote.found && currentRemote.payload
      ? await hashSnapshot(currentRemote.payload) : "";
    if (!currentRemote.found || Number(currentRemote.revision) !== pending.revision
      || currentRemoteHash !== pending.remoteHash) {
      pendingMerge = null;
      emit({ mergeReview: null, conflict: true, label: "クラウドが更新されました", message: "差分確認中にクラウドが更新されたため、古い比較結果を破棄しました。再照合してください。" });
      throw new Error("差分確認後にクラウド側が更新されています。再照合してください。");
    }
    const baseResult = await getHistoricalSnapshot(pending.baseRevision, pending.key);
    if (await hashSnapshot(baseResult.payload) !== String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase()) {
      pendingMerge = null;
      emit({ mergeReview: null, conflict: true, label: "共通基準を確認できません", message: "比較に使用した共通世代が一致しなくなりました。再照合してください。" });
      throw new Error("三者比較の共通基準が変わりました。再照合してください。");
    }
    const merged = mergeThreeWaySnapshots(baseResult.payload, localNow, currentRemote.payload, choices);
    if (!merged || merged.invalid || !merged.snapshot) throw new Error("統合データを安全に検証できませんでした。");
    if (merged.conflicts.length) {
      pendingMerge = { ...pending, conflicts: merged.conflicts };
      emit({ mergeReview: merged.conflicts, conflict: true, label: "未選択の競合があります", message: "すべての競合項目で、この端末かクラウドのどちらを残すか選択してください。" });
      throw new Error("未選択の競合項目があります。");
    }
    if (merged.removedAccountIds?.length) {
      const names = merged.removedAccountIds.map((id) =>
        accountRowsFromSnapshot(baseResult.payload).find((row) => row.id === id)?.name || id
      );
      if (!confirm(
        "次のアカウントを共有データから削除します: " + names.join("、") + "\n\n" +
        "削除前のこの端末の全アカウントデータをJSONへ退避します。削除を選択すると、共有先とこの端末のアカウント一覧から対象が外れます。\n\n続けますか？"
      )) return false;
      downloadSnapshot(localNow, "before-account-sync-delete");
    }

    /* Re-check both sides after any confirmation dialog and immediately before
       writing. A stale comparison must never publish an older selection. */
    const localBeforeWrite = collectLocalSnapshot({ enforceCloudLimit: false });
    if (await hashSnapshot(localBeforeWrite) !== pending.localHash) {
      pendingMerge = null;
      emit({ mergeReview: null, conflict: true, label: "端末データが更新されました", message: "確認中に端末データが変更されたため、古い比較結果を破棄しました。再比較します。" });
      scheduleSync({ immediate: true });
      throw new Error("差分の確認後に端末データが変更されています。再照合してください。");
    }
    const remoteBeforeWrite = await getRemote({ recoveryKey: pending.key });
    const remoteBeforeWriteHash = remoteBeforeWrite.found && remoteBeforeWrite.payload
      ? await hashSnapshot(remoteBeforeWrite.payload) : "";
    if (!remoteBeforeWrite.found || Number(remoteBeforeWrite.revision) !== pending.revision
      || remoteBeforeWriteHash !== pending.remoteHash) {
      pendingMerge = null;
      emit({ mergeReview: null, conflict: true, label: "クラウドが更新されました", message: "確認中にクラウドが更新されたため、古い比較結果を破棄しました。再比較します。" });
      scheduleSync({ immediate: true });
      throw new Error("差分の確認後にクラウド側が更新されています。再照合してください。");
    }
    const mergedHash = await hashSnapshot(merged.snapshot);
    let revision = Number(currentRemote.revision);
    let result = null;
    if (mergedHash !== currentRemoteHash) {
      result = await callRecovery({
        action: "backup",
        expectedRevision: Number(currentRemote.revision),
        payload: merged.snapshot,
        recoveryKey: pending.key
      });
      if (result.conflict || !result.found) {
        const error = new Error("統合内容を保存する直前にクラウドの世代が変わりました。再照合してください。");
        error.status = 409;
        throw error;
      }
      revision = Number(result.revision);
    }
    const localAfterSave = collectLocalSnapshot({ enforceCloudLimit: false });
    const localStillAtComparedVersion = await hashSnapshot(localAfterSave) === pending.localHash;
    if (!localStillAtComparedVersion) {
      /* The cloud write succeeded, but newer local edits arrived while it was in
         flight. Do not advance the checkpoint: the next run needs the old base. */
      pendingMerge = null;
      writeStorage(LAST_SYNC_CHECK_KEY, String(Date.now() - SYNC_INTERVAL_MS));
      emit({
        mergeReview: null,
        conflict: false,
        remoteExists: true,
        revision,
        label: "共有データを更新・端末の追加編集あり",
        message: "選択した差分は共有データへ保存しました。処理中にこの端末へ追加編集が発生したため、端末の内容はそのまま保持し、前回の共通基準からすぐに再比較します。"
      });
      scheduleSync({ immediate: true });
      return true;
    }
    if (mergedHash !== pending.localHash) {
      applySnapshot(merged.snapshot, {
        enableSync: true,
        revision,
        removedAccountIds: merged.removedAccountIds || []
      });
      announceRestored();
    }
    writeSyncBaseline(mergedHash, revision);
    pendingMerge = null;
    const dualProtected = result
      ? Boolean(result._mirror && result._mirror.ok)
      : currentRemote.mirrorSynced !== false && !currentRemote.secondaryUnavailable && !currentRemote.repairPending;
    emit({
      mergeReview: null,
      conflict: false,
      remoteExists: true,
      revision,
      label: dualProtected ? "競合を解決・二重保全済み" : "競合を解決・保全済み",
      mirrorSynced: dualProtected,
      message: "選択した項目だけを統合して新しい保全世代を作成しました。反映対象外のデータは維持しています。"
    });
    return true;
  }

  window.LBTCloudBackup = {
    getStatus,
    refresh,
    createRecoveryKey,
    restoreWithKey,
    compareLocalAndCloud,
    restoreComparedCloud,
    updateCloudFromComparedLocal,
    restoreCloud,
    restoreFromFile,
    restoreRevision,
    publishLocalHistoryRestore,
    restoreCloudRevision,
    getHistoricalSnapshot,
    resolvePendingMerge,
    loadHistory,
    backupLocalToCloud,
    exportLocalBackup,
    disableOnline,
    removeLocalRecoveryKey,
    snapshotLocal: collectLocalSnapshot,
    hasMeaningfulLocalData,
    initialize
  };
  window.LBTCloudBackupPanel = CloudBackupPanel;
  if (window.__LBT_TEST_HOOKS_ENABLED__ === true) {
    window.__LBT_TEST_HOOKS__ = Object.freeze({ mergeThreeWaySnapshots, applySnapshot });
  }
  window.addEventListener("lbt:backup-source-changed", () => {
    if (pendingMerge) {
      pendingMerge = null;
      emit({ mergeReview: null, conflict: true, label: "端末データが更新されました", message: "差分確認中に端末データが更新されたため、古い比較結果を破棄しました。再照合してください。" });
    }
    if (pendingComparison) {
      pendingComparison = null;
      emit({ comparison: null, label: "ローカルデータが変更されました", message: "端末内データが変更されたため、以前の比較結果を破棄しました。再照合してください。" });
    }
    scheduleSync();
  });
  window.addEventListener("online", () => { if (readStorage(ENABLED_KEY) === "1") scheduleSync({ immediate: true }); });
  window.addEventListener("focus", () => { if (readStorage(ENABLED_KEY) === "1") scheduleSync({ reset: true }); });
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && readStorage(ENABLED_KEY) === "1") scheduleSync({ reset: true });
    });
  }
  /* Local-only mode remains available when both cloud providers are unavailable. */
  initialize().catch((error) => emit({ label: "オンライン保全を初期化できません", message: error.message || "ローカル保存は利用できます。" }));
})();
