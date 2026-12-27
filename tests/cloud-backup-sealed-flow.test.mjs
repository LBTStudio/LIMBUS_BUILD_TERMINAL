import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/* ---------------------------------------------------------------------------
   封緘フローの統合回帰ガード（2026-12-08 攻撃的レビュー P52）:
   モックプロバイダ（fetch）越しに backup → replicate → get → 復号 → 復元までを
   通し、「平文が転送に現れない」「封緘行は鍵なしで復元できない」ことを縛る。
   seal/open の単体は cloud-backup-seal.test.mjs。
--------------------------------------------------------------------------- */

const SOURCE = readFileSync(new URL("../js/cloud-backup.js", import.meta.url), "utf8");
const KEY = "LBT1-abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGH";

function loadModule() {
  const storage = new Map();
  const sentBodies = [];
  const noop = () => {};
  const serverVault = { payload: null, revision: 0, payloadHash: null };
  const localStorage = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(String(k), String(v)),
    removeItem: (k) => storage.delete(String(k)),
    key: (i) => [...storage.keys()][i] ?? null,
    get length() { return storage.size; }
  };
  const fetchMock = async (endpoint, init) => {
    const body = JSON.parse(init.body);
    if (body.action === "backup" || body.action === "create_recovery") {
      sentBodies.push({ action: body.action, payload: body.payload });
      serverVault.payload = body.payload;
      serverVault.revision += 1;
      serverVault.payloadHash = "server-hash-" + serverVault.revision;
      return { ok: true, json: async () => ({ found: true, revision: serverVault.revision, payloadHash: serverVault.payloadHash }) };
    }
    if (body.action === "get") {
      return { ok: true, json: async () => serverVault.payload
        ? { found: true, revision: serverVault.revision, payload: serverVault.payload, payloadHash: serverVault.payloadHash }
        : { found: false, revision: 0 } };
    }
    if (body.action === "head") {
      return { ok: true, json: async () => serverVault.payload
        ? { found: true, revision: serverVault.revision, payloadHash: serverVault.payloadHash, history: [] }
        : { found: false, revision: 0, payloadHash: null, history: [] } };
    }
    return { ok: true, json: async () => ({ found: true, revision: serverVault.revision }) };
  };
  const testSetTimeout = (...args) => {
    const timer = setTimeout(...args);
    timer?.unref?.();
    return timer;
  };
  const window = {
    console, localStorage,
    addEventListener: noop, removeEventListener: noop, dispatchEvent: noop,
    confirm: () => true, location: { reload: noop }, setTimeout: testSetTimeout, clearTimeout,
    crypto: globalThis.crypto, URL, TextEncoder, TextDecoder, Blob, Response, atob, btoa,
    CompressionStream: globalThis.CompressionStream, DecompressionStream: globalThis.DecompressionStream,
    fetch: fetchMock,
    document: {
      createElement: () => ({ click: noop, remove: noop, style: {} }),
      body: { appendChild: noop }, getElementById: () => null
    }
  };
  window.window = window;
  const context = { window, console, localStorage, fetch: fetchMock, ...window };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(SOURCE, context, { filename: "cloud-backup.js" });
  return { api: context.window.LBTCloudBackup, storage, sentBodies, serverVault };
}

test("backup は封緘ペイロードを送り、平文は転送に現れない", async () => {
  const { api, storage, sentBodies } = loadModule();
  storage.set("lbt_v46_state", JSON.stringify({ charName: "転送実験", hp: "105" }));
  await api.backupLocalToCloud({ recoveryKey: KEY, force: true });
  const withPayload = sentBodies.filter((b) => b.payload);
  assert.ok(withPayload.length >= 1, "backup が送信されている");
  for (const sent of withPayload) {
    assert.equal(sent.payload.encrypted, true, "封緘マーカー付き");
    assert.equal(sent.payload.entries.length, 1);
    assert.equal(sent.payload.entries[0].key, "lbt_v46_state.backup.encrypted");
    assert.equal(JSON.stringify(sent.payload).includes("転送実験"), false, "平文は転送に現れない");
  }
});

test("封緘行は復元時に復号され、元の内容が戻る", async () => {
  const { api, storage } = loadModule();
  storage.set("lbt_v46_state", JSON.stringify({ charName: "復元実験", hp: "105" }));
  await api.backupLocalToCloud({ recoveryKey: KEY, force: true });
  storage.set("lbt_v46_state", JSON.stringify({ charName: "別内容", hp: "999" }));
  await api.restoreCloud();
  const state = JSON.parse(storage.get("lbt_v46_state") || "{}");
  assert.equal(state.charName, "復元実験", "復号して元の内容が戻る");
});

test("鍵なしでは封緘行を復元できない（fail-closed）", async () => {
  const { api, storage } = loadModule();
  storage.set("lbt_v46_state", JSON.stringify({ charName: "鍵なし実験" }));
  await api.backupLocalToCloud({ recoveryKey: KEY, force: true });
  // 鍵を消して復元を試みる（RECOVERY_KEY = "lbt_cloud_recovery_key_v1"）
  storage.delete("lbt_cloud_recovery_key_v1");
  await assert.rejects(() => api.restoreCloud(), /復旧キー|暗号化|見つかりません/);
  const state = JSON.parse(storage.get("lbt_v46_state") || "{}");
  assert.equal(state.charName, "鍵なし実験", "端末データは無傷");
});


test("不完全なアカウント索引から復旧キー保管庫を作成しない", async () => {
  const { api, storage, sentBodies, serverVault } = loadModule();
  storage.set("lbt_accounts_index", JSON.stringify({
    version: 1,
    accounts: [{ id: "acc-without-body", name: "本体欠落" }]
  }));
  await assert.rejects(
    () => api.createRecoveryKey(),
    /アカウント一覧と各アカウントの保存データが揃っていない/
  );
  assert.equal(serverVault.revision, 0, "不完全なスナップショットをオンラインへ送らない");
  assert.equal(sentBodies.filter((item) => item.action === "create_recovery").length, 0);
});

test("不完全な端末データで既存クラウド保管庫を手動更新しない", async () => {
  const { api, storage, sentBodies, serverVault } = loadModule();
  storage.set("lbt_accounts_index", JSON.stringify({
    version: 1,
    accounts: [{ id: "acc-without-body", name: "本体欠落" }]
  }));
  await assert.rejects(
    () => api.backupLocalToCloud({ recoveryKey: KEY, force: true }),
    /アカウント一覧と各アカウントの保存データが揃っていない/
  );
  assert.equal(serverVault.revision, 0, "不完全なスナップショットを上書きしない");
  assert.equal(sentBodies.filter((item) => item.action === "backup").length, 0);
});
