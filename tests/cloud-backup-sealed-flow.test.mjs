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
  const serverVault = { payload: null, revision: 0, payloadHash: null, history: [] };
  let failRemoveKey = null;
  const localStorage = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(String(k), String(v)),
    removeItem: (k) => {
      if (failRemoveKey === String(k)) {
        failRemoveKey = null;
        throw new Error("simulated localStorage removal failure");
      }
      storage.delete(String(k));
    },
    key: (i) => [...storage.keys()][i] ?? null,
    get length() { return storage.size; }
  };
  const fetchMock = async (endpoint, init) => {
    const body = JSON.parse(init.body);
    if (body.action === "backup" || body.action === "create_recovery") {
      sentBodies.push({ action: body.action, payload: body.payload });
      if (body.action === "backup" && serverVault.payload) {
        serverVault.history.push({
          revision: serverVault.revision,
          payload: serverVault.payload,
          payloadHash: serverVault.payloadHash,
          saved_at: new Date().toISOString()
        });
      }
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
    if (body.action === "get_revision") {
      const row = serverVault.history.find((item) => item.revision === Number(body.revision));
      return { ok: true, json: async () => row
        ? { found: true, revision: row.revision, payload: row.payload, payloadHash: row.payloadHash, savedAt: row.saved_at }
        : { found: false, revision: Number(body.revision), payload: null } };
    }
    if (body.action === "restore_revision") {
      if (Number(body.expectedRevision) !== serverVault.revision) {
        return { ok: true, json: async () => ({ conflict: true, revision: serverVault.revision }) };
      }
      const row = serverVault.history.find((item) => item.revision === Number(body.revision));
      if (!row) return { ok: true, json: async () => ({ found: false, revision: serverVault.revision }) };
      serverVault.history.push({
        revision: serverVault.revision, payload: serverVault.payload,
        payloadHash: serverVault.payloadHash, saved_at: new Date().toISOString()
      });
      serverVault.payload = row.payload;
      serverVault.revision += 1;
      serverVault.payloadHash = "server-hash-" + serverVault.revision;
      return { ok: true, json: async () => ({
        found: true, revision: serverVault.revision, payload: serverVault.payload,
        payloadHash: serverVault.payloadHash
      }) };
    }
    if (body.action === "head") {
      return { ok: true, json: async () => serverVault.payload
        ? { found: true, revision: serverVault.revision, payloadHash: serverVault.payloadHash,
            history: serverVault.history.map((item) => ({ revision: item.revision, payloadHash: item.payloadHash })) }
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
    __LBT_TEST_HOOKS_ENABLED__: true,
    console,
    addEventListener: noop, removeEventListener: noop, dispatchEvent: noop,
    confirm: () => true, location: { reload: noop }, setTimeout: testSetTimeout, clearTimeout,
    crypto: globalThis.crypto, URL, TextEncoder, TextDecoder, Blob, Response, atob, btoa,
    CompressionStream: globalThis.CompressionStream, DecompressionStream: globalThis.DecompressionStream,
    fetch: fetchMock,
    navigator: { onLine: true },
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
  return {
    api: context.window.LBTCloudBackup,
    mergeThreeWaySnapshots: context.window.__LBT_TEST_HOOKS__?.mergeThreeWaySnapshots,
    applySnapshot: context.window.__LBT_TEST_HOOKS__?.applySnapshot,
    storage, sentBodies, serverVault,
    failRemove: (key) => { failRemoveKey = String(key); }
  };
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

test("過去世代をこの端末だけに取り込み、共有クラウドの現在世代を変更しない", async () => {
  const { api, storage, serverVault } = loadModule();
  storage.set("lbt_v46_state", JSON.stringify({ charName: "端末移行・第1世代", hp: "100" }));
  await api.backupLocalToCloud({ recoveryKey: KEY, force: true });
  storage.set("lbt_v46_state", JSON.stringify({ charName: "端末移行・第2世代", hp: "200" }));
  await api.backupLocalToCloud({ recoveryKey: KEY, force: true });
  const cloudRevision = serverVault.revision;
  storage.set("lbt_v46_state", JSON.stringify({ charName: "端末側の作業中データ", hp: "300" }));

  await api.restoreRevision(1);

  assert.equal(serverVault.revision, cloudRevision, "端末だけの復元では共有クラウド世代を増やさない");
  assert.equal(storage.get("lbt_cloud_local_history_restore_pending_v1"), "1", "意図しない自動共有を保留する");
  assert.equal(JSON.parse(storage.get("lbt_v46_state")).charName, "端末移行・第1世代");
});

test("共有データ全体の過去世代復元は明示APIだけで新しいクラウド世代を作る", async () => {
  const { api, storage, serverVault } = loadModule();
  storage.set("lbt_v46_state", JSON.stringify({ charName: "共有・第1世代", hp: "100" }));
  await api.backupLocalToCloud({ recoveryKey: KEY, force: true });
  storage.set("lbt_v46_state", JSON.stringify({ charName: "共有・第2世代", hp: "200" }));
  await api.backupLocalToCloud({ recoveryKey: KEY, force: true });
  const before = serverVault.revision;

  await api.restoreCloudRevision(1);

  assert.equal(serverVault.revision, before + 1, "クラウド全体の復元は履歴を保持した新しい世代になる");
  assert.equal(JSON.parse(storage.get("lbt_v46_state")).charName, "共有・第1世代");
});

test("三者比較は同一アカウントの別項目変更を自動統合する", () => {
  const { mergeThreeWaySnapshots } = loadModule();
  const makeSnapshot = (body, updatedAt, active = "account-a") => ({
    format: "lbt-account-backup",
    version: 1,
    entries: [
      { key: "lbt_accounts_index", value: JSON.stringify({ version: 1, accounts: [{ id: "account-a", name: "共有アカウント", updatedAt }] }) },
      { key: "lbt_account_active", value: active },
      { key: "lbt_account_account-a", value: JSON.stringify(body) }
    ]
  });
  const base = makeSnapshot({ charName: "共有アカウント", hp: "100", san: "50", roster: { personas: [] } }, 100);
  const local = makeSnapshot({ charName: "共有アカウント", hp: "120", san: "50", roster: { personas: [] } }, 200, "account-a");
  const remote = makeSnapshot({ charName: "共有アカウント", hp: "100", san: "40", roster: { personas: [] } }, 300, "another-active");

  const result = mergeThreeWaySnapshots(base, local, remote);
  assert.ok(result?.snapshot, "統合スナップショットを作成する");
  assert.equal(result.conflicts.length, 0, "別々の項目変更は競合しない");
  const entries = new Map(result.snapshot.entries.map((entry) => [entry.key, entry.value]));
  const body = JSON.parse(entries.get("lbt_account_account-a"));
  const index = JSON.parse(entries.get("lbt_accounts_index"));
  assert.equal(body.hp, "120", "端末側の変更を保持する");
  assert.equal(body.san, "40", "クラウド側の独立変更を取り込む");
  assert.equal(index.accounts[0].updatedAt, 300, "更新時刻は新しい方を保持する");
  assert.equal(entries.get("lbt_account_active"), "account-a", "利用中アカウントはこの端末の選択を維持する");
});

test("アカウント削除は確認対象になり、選択後は対象だけを除いて他アカウントを保持する", () => {
  const { mergeThreeWaySnapshots, applySnapshot, storage } = loadModule();
  const make = (accounts, bodies, icons, active) => ({
    format: "lbt-account-backup",
    version: 1,
    entries: [
      { key: "lbt_accounts_index", value: JSON.stringify({ version: 1, accounts }) },
      { key: "lbt_account_active", value: active },
      { key: "lbt_accounts_icons", value: JSON.stringify(icons) },
      ...Object.entries(bodies).map(([id, body]) => ({
        key: "lbt_account_" + id,
        value: JSON.stringify(body)
      }))
    ]
  });
  const bodyA = { charName: "削除候補", hp: "100" };
  const bodyB = { charName: "保持アカウント", hp: "90" };
  const rowA = { id: "account-a", name: "削除候補", updatedAt: 100 };
  const rowB = { id: "account-b", name: "保持アカウント", updatedAt: 100 };
  const base = make([rowA, rowB], { "account-a": bodyA, "account-b": bodyB },
    { "account-a": "icon-a", "account-b": "icon-b" }, "account-a");
  const local = make([rowA, rowB], { "account-a": bodyA, "account-b": bodyB },
    { "account-a": "icon-a", "account-b": "icon-b" }, "account-a");
  const remote = make([rowB], { "account-b": bodyB }, { "account-b": "icon-b" }, "account-b");

  const preview = mergeThreeWaySnapshots(base, local, remote);
  assert.ok(preview?.conflicts.length, "片方だけのアカウント削除は自動反映しない");
  assert.equal(preview.conflicts.length, 1, "アカウント全体の削除は1つの選択として表示する");
  assert.ok(preview.conflicts.some((item) =>
    item.storageKey === "lbt_accounts_index" && item.accountId === "account-a"
  ), "削除対象のアカウント行を確認対象にする");
  const keepChoices = Object.fromEntries(preview.conflicts.map((item) => [item.id, "local"]));
  const kept = mergeThreeWaySnapshots(base, local, remote, keepChoices);
  assert.ok(kept?.snapshot && !kept.invalid, "削除を拒否した場合も完全なアカウントを保持する");
  assert.equal(kept.conflicts.length, 0);
  assert.deepEqual(JSON.parse(kept.snapshot.entries.find((e) => e.key === "lbt_accounts_index").value).accounts.map((row) => row.id).sort(), ["account-a", "account-b"]);
  assert.ok(kept.snapshot.entries.some((entry) => entry.key === "lbt_account_account-a"
    && JSON.parse(entry.value).charName === "削除候補"), "削除対象の本体も保持する");

  const choices = Object.fromEntries(preview.conflicts.map((item) => [item.id, "remote"]));
  const resolved = mergeThreeWaySnapshots(base, local, remote, choices);
  assert.ok(resolved?.snapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(resolved.removedAccountIds)), ["account-a"]);

  storage.set("lbt_accounts_index", JSON.stringify({
    version: 1, accounts: [rowA, rowB, { id: "account-c", name: "この端末だけ", updatedAt: 50 }]
  }));
  storage.set("lbt_account_active", "account-a");
  storage.set("lbt_account_account-a", JSON.stringify(bodyA));
  storage.set("lbt_account_account-b", JSON.stringify(bodyB));
  storage.set("lbt_account_account-c", JSON.stringify({ charName: "この端末だけ", hp: "80" }));
  storage.set("lbt_epoch_account_account-a", "old-epoch");
  storage.set("lbt_accounts_icons", JSON.stringify({
    "account-a": "icon-a", "account-b": "icon-b", "account-c": "icon-c"
  }));

  assert.equal(applySnapshot(resolved.snapshot, {
    enableSync: true,
    removedAccountIds: resolved.removedAccountIds
  }), true);

  const index = JSON.parse(storage.get("lbt_accounts_index"));
  const icons = JSON.parse(storage.get("lbt_accounts_icons"));
  assert.deepEqual(index.accounts.map((row) => row.id).sort(), ["account-b", "account-c"]);
  assert.equal(storage.has("lbt_account_account-a"), false, "削除対象の本体だけを除く");
  assert.equal(storage.has("lbt_epoch_account_account-a"), false, "削除対象の起動世代も除く");
  assert.ok([...storage.keys()].some((key) =>
    key.startsWith("lbt_account_account-a.backup.") && key.includes(".restore.")
  ), "削除前のアカウント本体を退避する");
  assert.equal(storage.get("lbt_account_account-b"), JSON.stringify(bodyB), "他の共有アカウントを保持する");
  assert.ok(storage.has("lbt_account_account-c"), "端末専用アカウントを保持する");
  assert.equal(icons["account-a"], undefined, "削除対象のアイコンだけを除く");
  assert.equal(icons["account-c"], "icon-c", "端末専用アカウントのアイコンを保持する");
  assert.notEqual(storage.get("lbt_account_active"), "account-a", "削除したアカウントをアクティブにしない");
});

test("アカウント削除適用中に保存領域の削除が失敗したら索引・本体・アイコンをロールバックする", async () => {
  const { applySnapshot, storage, failRemove } = loadModule();
  const rowA = { id: "account-a", name: "対象", updatedAt: 100 };
  const rowB = { id: "account-b", name: "保持", updatedAt: 100 };
  const bodyA = { charName: "対象", hp: "100" };
  const bodyB = { charName: "保持", hp: "90" };
  storage.set("lbt_accounts_index", JSON.stringify({ version: 1, accounts: [rowA, rowB] }));
  storage.set("lbt_account_active", "account-a");
  storage.set("lbt_account_account-a", JSON.stringify(bodyA));
  storage.set("lbt_account_account-b", JSON.stringify(bodyB));
  storage.set("lbt_epoch_account_account-a", "old-epoch");
  storage.set("lbt_accounts_icons", JSON.stringify({ "account-a": "icon-a", "account-b": "icon-b" }));

  const payload = {
    format: "lbt-account-backup",
    version: 1,
    entries: [
      { key: "lbt_accounts_index", value: JSON.stringify({ version: 1, accounts: [rowB] }) },
      { key: "lbt_account_active", value: "account-b" },
      { key: "lbt_accounts_icons", value: JSON.stringify({ "account-b": "icon-b" }) },
      { key: "lbt_account_account-b", value: JSON.stringify(bodyB) }
    ]
  };
  const beforeIndex = storage.get("lbt_accounts_index");
  const beforeIcons = storage.get("lbt_accounts_icons");
  failRemove("lbt_epoch_account_account-a");
  assert.throws(
    () => applySnapshot(payload, { enableSync: true, removedAccountIds: ["account-a"] }),
    /端末への復元に失敗しました/
  );

  assert.equal(storage.get("lbt_accounts_index"), beforeIndex, "索引を元に戻す");
  assert.equal(storage.get("lbt_account_account-a"), JSON.stringify(bodyA), "削除対象本体を元に戻す");
  assert.equal(storage.get("lbt_epoch_account_account-a"), "old-epoch", "起動世代を元に戻す");
  assert.equal(storage.get("lbt_accounts_icons"), beforeIcons, "アイコンを元に戻す");
  assert.equal(storage.get("lbt_account_active"), "account-a", "アクティブ選択を元に戻す");
});

test("通常フィールドの削除は相手側が未変更なら自動反映し、相手側の編集と衝突するときだけ確認する", () => {
  const { mergeThreeWaySnapshots } = loadModule();
  const make = (body) => ({
    format: "lbt-account-backup",
    version: 1,
    entries: [
      { key: "lbt_accounts_index", value: JSON.stringify({ version: 1, accounts: [{ id: "account-a", name: "共有アカウント" }] }) },
      { key: "lbt_account_account-a", value: JSON.stringify(body) }
    ]
  });
  const base = make({ charName: "共有アカウント", hp: "100", memo: "old" });
  const localDelete = make({ charName: "共有アカウント", hp: "100" });
  const unchangedRemote = make({ charName: "共有アカウント", hp: "100", memo: "old" });
  const automatic = mergeThreeWaySnapshots(base, localDelete, unchangedRemote);
  assert.ok(automatic?.snapshot);
  assert.equal(automatic.conflicts.length, 0, "相手側が未変更のフィールド削除は自動反映");
  const body = JSON.parse(automatic.snapshot.entries.find((e) => e.key === "lbt_account_account-a").value);
  assert.equal(Object.hasOwn(body, "memo"), false);

  const changedRemote = make({ charName: "共有アカウント", hp: "100", memo: "remote edit" });
  const conflicting = mergeThreeWaySnapshots(base, localDelete, changedRemote);
  assert.equal(conflicting.conflicts.length, 1, "削除と同じフィールドの編集は競合");
  assert.equal(JSON.stringify(conflicting.conflicts[0].path), JSON.stringify(["memo"]));
});

test("三者比較は同じ項目の競合だけを提示し、選択内容で解決できる", () => {
  const { mergeThreeWaySnapshots } = loadModule();
  const makeSnapshot = (hp, san) => ({
    format: "lbt-account-backup",
    version: 1,
    entries: [
      { key: "lbt_accounts_index", value: JSON.stringify({ version: 1, accounts: [{ id: "account-a", name: "共有アカウント" }] }) },
      { key: "lbt_account_account-a", value: JSON.stringify({ charName: "共有アカウント", hp, san }) }
    ]
  });
  const base = makeSnapshot("100", "50");
  const local = makeSnapshot("120", "50");
  const remote = makeSnapshot("80", "40");
  const preview = mergeThreeWaySnapshots(base, local, remote);
  assert.ok(preview?.snapshot);
  assert.equal(preview.conflicts.length, 1, "hpだけが競合しsanは独立変更として統合される");
  assert.equal(JSON.stringify(preview.conflicts[0].path), JSON.stringify(["hp"]));
  const resolved = mergeThreeWaySnapshots(base, local, remote, {
    [preview.conflicts[0].id]: "remote"
  });
  assert.ok(resolved?.snapshot);
  assert.equal(resolved.conflicts.length, 0);
  const body = JSON.parse(resolved.snapshot.entries.find((entry) => entry.key === "lbt_account_account-a").value);
  assert.equal(body.hp, "80", "選択したクラウド側の値を採用する");
  assert.equal(body.san, "40", "競合していないクラウド側の独立変更も保持する");
});
