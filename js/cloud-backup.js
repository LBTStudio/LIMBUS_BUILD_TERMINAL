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
  const MAX_LOCAL_BYTES = 12 * 1024 * 1024;
  const MAX_JSON_BACKUP_BYTES = 100 * 1024 * 1024;
  const h = (...args) => React.createElement(...args);
  let restoring = false;
  let syncTimer = null;
  let syncPromise = null;
  let initialized = false;
  // The recovery secret and remote payload stay in this closure, never in UI state/events.
  let pendingComparison = null;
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
    comparison: null
  };

  function emit(patch = {}) {
    state = { ...state, ...patch };
    state.hasRecoveryKey = Boolean(readRecoveryKey());
    state.syncEnabled = readStorage(ENABLED_KEY) === "1";
    state.localMeaningful = hasCompleteMeaningfulAccountData();
    try { window.dispatchEvent(new CustomEvent("lbt:cloud-backup-status", { detail: { ...state } })); } catch (_) {}
  }
  function getStatus() { return { ...state, hasRecoveryKey: Boolean(readRecoveryKey()), syncEnabled: readStorage(ENABLED_KEY) === "1", localMeaningful: hasCompleteMeaningfulAccountData() }; }
  function readStorage(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function writeStorage(key, value) { try { localStorage.setItem(key, value); return true; } catch (_) { return false; } }
  function removeStorage(key) { try { localStorage.removeItem(key); } catch (_) {} }
  function isBackupStorageKey(key) {
    if (key === "lbt_v46_state" || key.startsWith("lbt_v46_state.backup.") || key.startsWith("lbt_v46_state.corrupt.")) return true;
    if (key === "lbt_accounts_index" || key === "lbt_account_active" || key === "lbt_accounts_icons") return true;
    if (key.startsWith("lbt_account_") && key !== "lbt_account_active" && key !== "lbt_accounts_icons" && !key.startsWith("lbt_cloud_")) return true;
    if (key.startsWith("lbt_epoch_account_")) return true;
    if (key.startsWith("lbt_revision_account_")) return true;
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
    if (["entries", "results", "gachaLog", "tickets", "draws", "appliedDrawBatchIds",
      "inventory", "initialItems", "customItems"].some((key) => Array.isArray(value[key]) && value[key].length)) return true;
    return false;
  }
  function hasCompleteMeaningfulAccountData(payload = null) {
    /* A semantic load/normalization failure blocks cloud uploads even when JSON parses. */
    if (window.__LBT_SAVE_BLOCKED__) return false;
    let snap;
    try { snap = payload || collectLocalSnapshot({ enforceCloudLimit: false }); } catch (_) { return false; }
    const values = new Map((snap.entries || []).map((entry) => [entry.key, entry.value]));
    let rows = [];
    try {
      const parsed = JSON.parse(values.get("lbt_accounts_index") || "null");
      rows = Array.isArray(parsed?.accounts) ? parsed.accounts : Array.isArray(parsed) ? parsed : [];
    } catch (_) { return false; }
    if (!rows.length) {
      const legacyRaw = values.get("lbt_v46_state");
      if (typeof legacyRaw !== "string") return false;
      try { return meaningfulState(JSON.parse(legacyRaw)); } catch (_) { return false; }
    }
    let meaningful = false;
    const seen = new Set();
    for (const row of rows) {
      const id = String(row?.id || "");
      if (!id || seen.has(id)) return false;
      seen.add(id);
      const raw = values.get("lbt_account_" + id);
      if (typeof raw !== "string") return false;
      let body;
      try {
        body = JSON.parse(raw);
        if (!body || typeof body !== "object" || Array.isArray(body)) return false;
      } catch (_) { return false; }
      if (meaningfulState(body)) meaningful = true;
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

  function writeSyncBaseline(payloadHash, revision) {
    const hash = String(payloadHash || "").toLowerCase();
    if (/^[a-f0-9]{64}$/.test(hash)) writeStorage(BASELINE_HASH_KEY, hash);
    const version = Number(revision);
    if (Number.isSafeInteger(version) && version > 0) writeStorage(REVISION_KEY, String(version));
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
  function normalizeAccountLabel(value) {
    return String(value || "").normalize("NFKC").trim().replace(/\\s+/gu, " ").toLocaleLowerCase();
  }
  async function compareSnapshotVersions(local, remote, recoveryKey) {
    const localHash = await hashSnapshot(local);
    /* 暗号化封緘後、サーバ側の payloadHash は封筒（暗文）に対するものになる。
       内容の比較は必ず平文側の指紋で行う: 復号済み payload があれば再計算し、
       封筒に同梱された plainHash を検証に使う。payload が無い（metadata のみ）
       場合は従来どおりサーバ指紋に落ちる（旧平文行では一致する）。 */
    const remoteHash = (remote && remote.payload)
      ? await hashSnapshot(remote.payload)
      : String(remote.payloadHash || remote.payload_hash || "")
        || await hashSnapshot(remote && remote.payload);
    const hasMatchingVaultBaseline = readRecoveryKey() === recoveryKey;
    const baselineHash = hasMatchingVaultBaseline
      ? String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase() : "";
    const baselineRevision = baselineHash ? Number(readStorage(REVISION_KEY) || 0) : 0;
    const remoteRevision = Number(remote.revision) || 0;
    const localMeaningful = hasCompleteMeaningfulAccountData(local);
    const cloudMeaningful = hasCompleteMeaningfulAccountData(remote.payload);
    let relation = "unknown";
    let title = "新旧を確定できません";
    let explanation = "前回同期した内容の比較基準がありません。世代番号だけでは端末側とクラウド側のどちらが新しいか証明できないため、アカウント単位の一致状況を見て選択してください。";
    if (localHash === remoteHash) {
      relation = "identical";
      title = "ローカルとクラウドは一致しています";
      explanation = "保存対象の全データが一致しています。復元・上書きは不要です。";
    } else if (!localMeaningful && cloudMeaningful) {
      relation = "cloud-only";
      title = "クラウド側に復元対象があります";
      explanation = "この端末に有効なアカウントデータは見つからず、クラウド側にはデータがあります。クラウドからの復元が安全な選択です。";
    } else if (localMeaningful && !cloudMeaningful) {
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
  function mergeSnapshotWithLocal(payload) {
    const merged = new Map();
    const localEntries = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (!key || !isBackupStorageKey(key)) continue;
      const value = localStorage.getItem(key);
      if (typeof value !== "string") continue;
      merged.set(key, value);
      localEntries.push({ key, value });
    }
    const localMap = new Map(localEntries.map((entry) => [entry.key, entry.value]));
    const remoteMap = new Map(payload.entries.map((entry) => [entry.key, entry.value]));
    const localIndexRows = parsedAccountIndex(localMap);
    const remoteIndexRows = parsedAccountIndex(remoteMap);

    /* Remote values win for identical keys; keys/accounts that exist only on
       this device are retained instead of being deleted by an older snapshot. */
    for (const item of payload.entries) merged.set(item.key, item.value);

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
    if (Object.keys(mergedIcons).length) merged.set("lbt_accounts_icons", JSON.stringify(mergedIcons));

    const activeRemote = remoteMap.get("lbt_account_active") || "";
    const activeLocal = localMap.get("lbt_account_active") || "";
    const validIds = new Set(rows.map((row) => row.id));
    const active = validIds.has(activeRemote) ? activeRemote
      : validIds.has(activeLocal) ? activeLocal : (rows[0]?.id || "");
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
  function applySnapshot(payload, options = {}) {
    const valid = validateSnapshot(payload, { enforceCloudLimit: options.enforceCloudLimit !== false });
    const merged = mergeSnapshotWithLocal(valid);
    restoring = true;
    const previous = new Map();
    const writes = [];
    try {
      preserveOverwrittenPrimaryBodies(valid);
      for (const item of merged.entries) {
        previous.set(item.key, localStorage.getItem(item.key));
        writes.push(item.key);
        localStorage.setItem(item.key, item.value);
        if (localStorage.getItem(item.key) !== item.value) throw new Error("保存内容を読み戻せませんでした。");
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
    emit({ remoteExists: true, revision: Number(options.revision) || state.revision, conflict: false, label: "復元済み", message: "バックアップの内容を取り込みました。同じIDのアカウントは復元内容で更新し、端末にしかないアカウントは保持しています。" });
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
    return status === 0 || status === 408 || status === 425 || status === 429 || status >= 500;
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
    try {
      result = await callProvider(RECOVERY_ENDPOINT, outgoing, "supabase");
    } catch (primaryError) {
      const canUseFallback = isServiceUnavailable(primaryError) ||
        (payload.action === "restore_revision" && Number(primaryError.status) === 404);
      if (!canUseFallback) throw primaryError;
      result = await callProvider(CLOUDFLARE_RECOVERY_ENDPOINT, outgoing, "cloudflare");
      result._failover = true;
      /* Best-effort backfill after a failover write. If Supabase is still down,
         the next dual-read will repair it when service returns. */
      if (key && ["create_recovery", "backup", "restore_revision"].includes(payload.action)) {
        result._mirror = await mirrorMutation(payload.action, result, outgoing, key);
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
      const mirrored = await replicateTo("supabase", key, 0, Number(cHead.revision), latest.payload)
        .then(() => true).catch(() => false);
      return {
        ...latest, payload: metadataOnly ? null : await openSealedBackup(latest.payload, key),
        mode: "recovery", provider: "cloudflare",
        mirrorSynced: mirrored, repairPending: !mirrored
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
    const repaired = await replicateTo(
      olderProvider, key, Number(olderHead.revision), Number(newerHead.revision), latest.payload
    ).then(() => true).catch(() => false);
    return {
      ...latest, payload: metadataOnly ? null : await openSealedBackup(latest.payload, key),
      mode: "recovery", provider: newerProvider,
      mirrorSynced: repaired, repairPending: !repaired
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
  /* 保存済みキーが形式不正のまま残っている場合、null と区別して利用者に知らせる。
     これにより「キーがあるのに無い扱い」で新規発行が誤発動する経路を防ぐ。 */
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
    const current = await getRemote({ recoveryKey: selected.key, metadataOnly: true });
    const currentHash = String(current.payloadHash || current.payload_hash || "");
    if (!current.found || Number(current.revision) !== selected.revision
      || (currentHash && currentHash !== selected.remoteHash)) {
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
    if (!selected.localMeaningful && !hasCompleteMeaningfulAccountData(local)) {
      throw new Error("この端末に有効なアカウントデータがないため、空の内容でクラウドを更新できません。");
    }
    if (!hasCompleteMeaningfulAccountData(local)) {
      throw new Error("アカウント本体の欠落・破損または有効データ不足を検出したため、クラウド更新を中止しました。");
    }
    const result = await backupLocalToCloud({ force: true, recoveryKey: selected.key,
      comparedRevision: selected.revision, comparedHash: selected.remoteHash, comparedLocalHash: selected.localHash });
    if (result) { pendingComparison = null; emit({ comparison: null }); }
    return result;
  }
  function setEnabled(enabled) {
    writeStorage(ENABLED_KEY, enabled ? "1" : "0");
    if (!enabled) clearTimeout(syncTimer);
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
      const localRevision = Number(readStorage(REVISION_KEY) || 0);
      const baselineHash = String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase();
      const baselineRevision = Number(readStorage(REVISION_KEY) || 0);
      /* 暗号化封緘後、metadata 応答の payloadHash は封筒（暗文）に対するもので
         平文比較に使えない。代わりに「前回同期時の平文指紋と世代」で一致を判定する:
         端末内容が前回同期から変わっておらず、保全先の世代も前回同期のままであれば
         内容は一致している。ベースラインが無い（初回照合前）場合は一致と判定しない。 */
      const same = baselineHash && baselineRevision > 0
        ? baselineHash === localHash && Number(remote.revision) === baselineRevision
        : (remoteHash => remoteHash ? localHash === remoteHash : sameData(local, remote.payload))(String(remote.payloadHash || remote.payload_hash || ""));
      const conflict = hasMeaningfulLocalData(local) && !same && localRevision > 0 && localRevision !== Number(remote.revision);
      const dualProtected = remote.mirrorSynced !== false && !remote.secondaryUnavailable && !remote.repairPending;
      emit({
        mode: "recovery",
        label: conflict ? "同期競合あり" : dualProtected ? "二重保全を確認" : "保全先の一部が未確認",
        message: conflict
          ? "別の端末または別タブで保全データが更新されています。自動上書きは停止しました。復元する内容を選んでください。"
          : !dualProtected
            ? "データは取得できましたが、Supabase・Cloudflareの両方への保存を確認できていません。利用は継続できますが、JSONバックアップも別途保管してください。"
            : same
              ? "この端末と保全先の内容は一致しています。SupabaseとCloudflareの双方で同じ世代を確認しました。復旧キーは変わりません。"
              : "保全データがあります。端末に別のデータがある場合は、復元またはこの端末からの更新を選んでください。",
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
      throw new Error("端末内のアカウント本体が欠落・破損しているか、有効なデータが確認できないため、クラウドへの保存を中止しました。先に復旧してください。");
    }
    const localHash = await hashSnapshot(payload);
    const key = validRecoveryKey(options.recoveryKey || readRecoveryKey());
    if (options.comparedLocalHash && options.comparedLocalHash !== localHash) {
      throw new Error("照合後にローカルデータが変更されています。再照合してください。");
    }
    const current = await getRemote({ metadataOnly: true, recoveryKey: key });
    const exists = Boolean(current.found);
    const currentHash = String(current.payloadHash || current.payload_hash || "");
    if (Number.isSafeInteger(options.comparedRevision)
      && (!exists || Number(current.revision) !== options.comparedRevision
        || (options.comparedHash && currentHash !== options.comparedHash))) {
      pendingComparison = null;
      emit({ comparison: null, label: "クラウドが更新されました", message: "照合後にクラウド側が更新されました。再照合してください。" });
      throw new Error("照合後にクラウド側が更新されています。再照合してください。");
    }
    /* same の判定は「前回同期の平文指紋＋世代」で行う（暗号化封緘後、metadata の
       サーバ指紋は封筒側なので平文比較に使えない）。ベースラインが無ければ一致としない。 */
    const baselineHashHere = String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase();
    const baselineRevisionHere = Number(readStorage(REVISION_KEY) || 0);
    const same = exists && baselineHashHere === localHash && baselineRevisionHere > 0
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
      if (!options.force && known && known !== Number(current.revision)) {
        emit({ conflict: true, remoteExists: true, revision: Number(current.revision), label: "同期競合あり", message: "クラウド側が別の内容に更新されています。先にクラウドを復元するか、上書きを明示してください。" });
        throw new Error("同期競合のため自動上書きを停止しました。");
      }
      if (!confirm("この端末の全アカウントデータを復旧キーに紐づくオンライン保全先へ保存します。クラウドの現行内容は履歴へ残して更新します。復旧キーは変更されません。続けますか？")) return false;
    } else if (!confirm("この端末に保存された全アカウントデータを、復旧キーに紐づくオンライン保全先へ初回保存します。復旧キーは以後のデータ更新でも変わりません。続けますか？")) {
      return false;
    }
    const latest = await getRemote({ metadataOnly: true, recoveryKey: key });
    const latestHash = String(latest.payloadHash || latest.payload_hash || "");
    if (Number.isSafeInteger(options.comparedRevision)
      && (!latest.found || Number(latest.revision) !== options.comparedRevision
        || (options.comparedHash && latestHash !== options.comparedHash))) {
      pendingComparison = null;
      emit({ comparison: null, label: "クラウドが更新されました", message: "保存確認中にクラウド側が変わりました。再照合してください。" });
      throw new Error("照合後にクラウド側が更新されています。再照合してください。");
    }
    const baselineHashLate = String(readStorage(BASELINE_HASH_KEY) || "").toLowerCase();
    const baselineRevisionLate = Number(readStorage(REVISION_KEY) || 0);
    if (latest.found && baselineHashLate === localHash && baselineRevisionLate > 0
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
    const result = await callRecovery({ action: "backup", expectedRevision, payload, recoveryKey: key });
    if (!result.found) throw new Error("オンライン保存先を確認できませんでした。復旧キーを確認してもう一度お試しください。");
    writeSyncBaseline(localHash, result.revision);
    if (options.recoveryKey) rememberRecoveryKey(key);
    setEnabled(true);
    emit({ remoteExists: true, revision: Number(result.revision), conflict: false,
      label: result._mirror && result._mirror.ok ? "二重保全済み" : "主系保全済み・代替系未確認",
      message: result._mirror && result._mirror.ok
        ? "全アカウントデータをSupabase・Cloudflareの両方へ保存しました。復旧キーは変わりません。"
        : "主保全先への保存は完了しましたが、Cloudflareへの複製を確認できません。ローカル保存は維持されています。復旧キーは変わりません。" });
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
      throw new Error("端末内のアカウント本体が欠落・破損しているか、有効なデータが確認できないため、空の保全庫は作成できません。先に復旧してください。");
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
      label: result._mirror && result._mirror.ok ? "二重保全済み" : "主系へ保全済み・代替系未確認",
      message: result._mirror && result._mirror.ok
        ? "復旧キーとデータをSupabase・Cloudflareの両方へ保存しました。同じキーを継続して使えます。"
        : "復旧キーを発行し、主保全先への保存は完了しました。Cloudflareへの複製は確認できていません。復旧キーとJSONバックアップを別の安全な場所にも保管してください。"
    });
    return true;
  }
  async function restoreWithKey(rawKey) {
    const key = String(rawKey || "").trim();
    if (!/^LBT1-[A-Za-z0-9_-]{40,50}$/.test(key)) throw new Error("復旧キーを「LBT1-」から最後まで入力してください。");
    const remote = await getRemote({ recoveryKey: key });
    if (!remote.found || !remote.payload) throw new Error("この復旧キーに対応するバックアップが見つかりません。");
    if (!confirmRecoveryKeyReplacement(key)) {
      throw new Error("キーの置き換えをキャンセルしました。既存の復旧キーは変更されていません。");
    }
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
    const history = [...byRevision.values()].sort((a, b) => b.revision - a.revision).slice(0, 10);
    emit({ history });
    return history;
  }
  async function restorePayload(payload, revision, recoveryKey = null, guard = null) {
    let local = collectLocalSnapshot({ enforceCloudLimit: false });
    let hasLocal = hasMeaningfulLocalData(local);
    if (hasLocal && !confirm("復元前に現在の全アカウントデータをJSONファイルとしてダウンロードします。同じIDのアカウントはクラウドの内容に更新し、端末にだけある別アカウントは保持します。同じIDの現在データは端末内バックアップにも退避します。続けますか？")) return false;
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
      const latest = await getRemote({ recoveryKey, metadataOnly: true });
      const latestHash = String(latest.payloadHash || latest.payload_hash || "");
      if (!latest.found || Number(latest.revision) !== Number(guard.expectedRemoteRevision)
        || (guard.expectedRemoteHash && latestHash !== guard.expectedRemoteHash)) {
        pendingComparison = null;
        emit({ comparison: null, label: "クラウドが更新されました", message: "確認中にクラウド側が更新されました。端末データは置き換えていません。再照合してください。" });
        throw new Error("クラウド側の世代が変わりました。再照合してください。");
      }
    }
    if (hasLocal) downloadSnapshot(local, "before-cloud-restore");
    if (recoveryKey && !confirmRecoveryKeyReplacement(recoveryKey)) {
      throw new Error("キーの置き換えをキャンセルしました。既存の復旧キーは変更されていません。端末データも復元していません。");
    }
    applySnapshot(valid, { revision, enableSync: true });
    const recoveryKeySaved = recoveryKey ? rememberRecoveryKey(recoveryKey) : true;
    /* rememberRecoveryKey はストレージ書込失敗時にファイルDLへフォールバックし、
       false を返す。呼び出し側は成否をラベルに反映する（既存動作を維持）。 */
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
    if (hasLocal && !confirm("現在の全アカウントデータをJSONファイルへ退避します。同じIDのアカウントは選んだバックアップの内容に更新し、端末にだけある別アカウントは保持します。同じIDの現在データは端末内バックアップにも退避します。続けますか？")) return false;
    if (hasLocal) downloadSnapshot(local, "before-json-restore");
    applySnapshot(payload, { enableSync: false, enforceCloudLimit: false });
    removeStorage(ENABLED_KEY);
    removeStorage(REVISION_KEY);
    removeStorage(BASELINE_HASH_KEY);
    pendingComparison = null;
    emit({ mode: "local", label: "JSONから復元しました", message: "ローカルJSONから復元しました。オンラインへは送信していません。", remoteExists: false, revision: 0, conflict: false, comparison: null });
    announceRestored();
    return true;
  }
  async function restoreRevision(revision) {
    const key = readRecoveryKey();
    if (!key) throw new Error("過去の世代を復元するには復旧キーが必要です。");
    const result = await callRecovery({ action: "restore_revision", revision: Number(revision), recoveryKey: key });
    if (!result.found || !result.payload) throw new Error("指定した世代を復元できませんでした。");
    return await restorePayload(await openSealedBackup(result.payload, key), Number(result.revision), key);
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
    if (syncPromise) return syncPromise;
    const key = readRecoveryKey();
    if (!key) return;
    syncPromise = (async () => {
      const payload = collectLocalSnapshot();
      const localHash = await hashSnapshot(payload);
      if (!hasCompleteMeaningfulAccountData(payload)) {
        emit({ conflict: true, label: "ローカル保存の欠落／空データを検出", message: "有効なアカウント本体がすべて読み取れる状態ではないため、自動同期を停止しました。クラウド側の保全データを上書きしません。復旧または手動照合を行ってください。" });
        return;
      }
      const current = await getRemote({ metadataOnly: true });
      if (!current.found) {
        emit({ label: "同期待ち", message: "オンラインバックアップが見つかりません。手動で初回保存を行ってください。復旧キーは変更されていません。" });
        return;
      }
      const remoteHash = String(current.payloadHash || current.payload_hash || "");
      const known = Number(readStorage(REVISION_KEY) || 0);
      const same = remoteHash ? localHash === remoteHash : sameData(payload, current.payload);
      if (!same && (!known || known !== Number(current.revision))) {
        emit({ conflict: true, remoteExists: true, revision: Number(current.revision), label: "同期基準なし／競合あり", message: "前回同期した世代を確認できないか、クラウド側の更新が検出されました。自動上書きを停止しています。内容を照合してから手動で選択してください。" });
        return;
      }
      if (same) {
        writeSyncBaseline(remoteHash || localHash, current.revision);
        const dualProtected = current.mirrorSynced !== false && !current.secondaryUnavailable && !current.repairPending;
        emit({ conflict: false, remoteExists: true, revision: Number(current.revision),
          label: dualProtected ? "二重保全・同期済み" : "単一保全先で同期済み・要確認",
          mirrorSynced: dualProtected,
          message: dualProtected
            ? "この端末とSupabase・Cloudflareの内容は一致しています。復旧キーは変わりません。"
            : "ローカルと取得できた保全先の内容は一致していますが、もう一方の保全先は未確認です。復旧キーは変わりません。" });
        return;
      }
      const result = await callRecovery({ action: "backup", expectedRevision: Number(current.revision), payload, recoveryKey: key });
      if (result.found) {
        writeSyncBaseline(localHash, result.revision);
        emit({ conflict: false, remoteExists: true, revision: Number(result.revision),
          label: result._mirror && result._mirror.ok ? "二重自動同期済み" : "自動同期済み・代替系未確認",
          message: result._mirror && result._mirror.ok
            ? "ローカル保存・Supabase・Cloudflareの内容を同期しました。復旧キーは変わりません。"
            : "主保全先へ自動同期しましたが、Cloudflareへの複製は確認できません。復旧キーは変わりません。" });
      }
    })().catch((error) => {
      emit({ label: "同期待ち", message: (error.message || "同期に失敗しました。") + " ローカルデータは保存済みです。再接続時に再試行します。復旧キーは変更されていません。" });
    }).finally(() => { syncPromise = null; });
    return syncPromise;
  }
  function scheduleSync() {
    if (restoring || readStorage(ENABLED_KEY) !== "1") return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncAutomatically, 1800);
  }

  async function initialize() {
    if (initialized) return;
    initialized = true;
    await refresh();
  }

  /* React panel: shown in both initial SINNER SELECT and account-management overlay. */
  function CloudBackupPanel({ compact = false } = {}) {
    const [view, setView] = React.useState(getStatus());
    const [recoveryDraft, setRecoveryDraft] = React.useState("");
    const fileInput = React.useRef(null);
    React.useEffect(() => {
      const onStatus = (event) => setView({ ...event.detail });
      window.addEventListener("lbt:cloud-backup-status", onStatus);
      initialize().catch((error) => emit({ label: "オンライン保全を初期化できません", message: error.message || "設定を確認してください。" }));
      return () => window.removeEventListener("lbt:cloud-backup-status", onStatus);
    }, []);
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
    const comparison = view.comparison;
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
      h("p", { className: "lbt-cloud-description" }, "外部ログインは使用せず、復旧キーだけでクラウドへ保全・復元できます。ローカル保存は常に継続し、初回アップロードは明示的な操作が必要です。"),
      h("p", { className: "lbt-cloud-message", role: "status", "aria-live": "polite" }, view.message),
      !hasKey ? h(React.Fragment, null,
        h("p", { className: "lbt-cloud-provider-note" }, "まだ復旧キーがない場合は発行してください。すでにキーを持っている場合は、下の入力欄から復元できます。")
      ) : h("p", { className: "lbt-cloud-account" }, "復旧キーはこの端末に保存されています。バックアップ内容や更新回数が変わっても、同じキーで最新データを取得できます。"),
      h("div", { className: "lbt-cloud-actions" },
        !hasKey && !comparison ? button("復旧キーを発行して保全", () => run(createRecoveryKey), "is-primary") : null,
        button("全アカウントをJSON保存", () => run(async () => exportLocalBackup()))
      ),
      h("div", { className: "lbt-cloud-recovery" },
        h("label", { htmlFor: "lbt-cloud-recovery-key" }, "復旧キーを入力してデータを照合（ログイン不要）"),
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
            button("クラウドの内容でこの端末を復元", () => run(restoreComparedCloud), "is-primary",
              comparison.relation === "identical" || (!comparison.cloudMeaningful && comparison.localMeaningful)),
            comparison.localMeaningful
              ? button("この端末の内容でクラウドを更新", () => run(updateCloudFromComparedLocal), "",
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
      view.remoteExists ? h(React.Fragment, null,
        h("div", { className: "lbt-cloud-actions" },
          hasKey ? button("過去の世代を確認", () => run(loadHistory)) : null
        ),
        Array.isArray(view.history) && view.history.length ? h("div", { className: "lbt-cloud-history" },
          h("strong", null, "復元できる過去の世代"),
          view.history.map((item) => h("div", { className: "lbt-cloud-history-row", key: item.revision },
            h("span", null, "世代 " + item.revision + "・" + new Date(item.saved_at).toLocaleString()),
            button("この世代を復元", () => run(() => restoreRevision(item.revision)))
          ))
        ) : null
      ) : (hasKey && view.localMeaningful && !comparison) ? button("この端末のデータを初回保存", () => run(() => backupLocalToCloud({ force: false })), "is-primary") : null,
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
      }),
      h("div", { className: "lbt-cloud-actions" },
        button("JSONファイルから復元", () => fileInput.current?.click()),
        hasKey ? button("この端末の自動同期を停止", () => run(disableOnline), "is-danger") : null,
        hasKey ? button("この端末から復旧キーを削除", () => run(removeLocalRecoveryKey), "is-danger") : null
      ),
      h("p", { className: "lbt-cloud-footnote" }, "復旧キー自体は保存せずハッシュのみを保持します。クラウドへ保存されるJSON本体は、復旧キーから導出した鍵でアプリ独自の暗号化（AES-256-GCM）を行い、平文は送信しません。暗号化に対応しない環境では平文で送ります。復旧キーはデータ更新・同期・世代変更・保存先切替で変化しません。LBT内に再発行操作はありません。復旧キーを公開チャンネルへ貼らず、別の安全な場所にもJSONバックアップを保管してください。")
      )
    );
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
    removeLocalRecoveryKey,
    restoreFromFile,
    restoreRevision,
    loadHistory,
    backupLocalToCloud,
    exportLocalBackup,
    disableOnline,
    snapshotLocal: collectLocalSnapshot,
    hasMeaningfulLocalData,
    initialize
  };
  window.LBTCloudBackupPanel = CloudBackupPanel;
  window.addEventListener("lbt:backup-source-changed", () => {
    if (pendingComparison) {
      pendingComparison = null;
      emit({ comparison: null, label: "ローカルデータが変更されました", message: "端末内データが変更されたため、以前の比較結果を破棄しました。再照合してください。" });
    }
    scheduleSync();
  });
  window.addEventListener("online", () => { if (readStorage(ENABLED_KEY) === "1") scheduleSync(); });
  /* Local-only mode remains available when both cloud providers are unavailable. */
  initialize().catch((error) => emit({ label: "オンライン保全を初期化できません", message: error.message || "ローカル保存は利用できます。" }));
})();
