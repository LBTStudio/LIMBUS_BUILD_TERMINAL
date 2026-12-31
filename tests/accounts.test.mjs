import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";
import test from "node:test";

/* ---------------------------------------------------------------------------
   アカウント（=キャラクター単位の保存領域）分割の安全性を固定する。

   この機能の最優先仕様は「現行セーブデータを絶対に失さないこと」。
   したがってこのテストは機能の利便性より前に、以下を機械的に保証する:
     1. 初回移行は旧 lbt_v46_state をバックアップへ複製してから新形式を作る
     2. 旧キーは移行後も削除されず、内容も変わらない
     3. 移行は冪等（再実行でアカウントが増えない）
     4. 壊れた旧JSON・壊れたアカウントJSONも上書き前に別キーへ退避される
     5. CRUD（作成・切替・名前変更・削除）は最低1件を保証する
--------------------------------------------------------------------------- */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stateSource = readFileSync(new URL("../js/state.js", import.meta.url), "utf8");
const sectionsSource = readFileSync(new URL("../js/OtherSections.js", import.meta.url), "utf8");
const accountsUiSource = readFileSync(new URL("../js/accounts-ui.js", import.meta.url), "utf8");
const appSource = readFileSync(new URL("../js/App.js", import.meta.url), "utf8");

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: (key) => { map.delete(String(key)); },
    clear: () => map.clear(),
    key: (index) => Array.from(map.keys())[index] ?? null,
    get length() { return map.size; },
    keys: () => Array.from(map.keys()),
    raw: map
  };
}

function loadAccounts(storage, overrides = {}) {
  const win = { localStorage: storage };
  if (Object.hasOwn(overrides, "crypto")) win.crypto = overrides.crypto;
  if (Object.hasOwn(overrides, "navigator")) win.navigator = overrides.navigator;
  if (Object.hasOwn(overrides, "DB")) win.DB = overrides.DB;
  const context = {
    window: win, console, setTimeout, clearTimeout, Blob, URL,
    Date: overrides.Date || Date,
    Math: overrides.Math || Math
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(stateSource, context);
  const accounts = context.window.LBT_accounts;
  Object.defineProperty(accounts, "__testWindow", { value: context.window });
  return accounts;
}

/* useAppState / appReducer を実行するための最小ランタイム。
   setTimeout は即時実行し、自動保存の発火を同期的に観測できるようにする。 */
function loadRuntime(storage) {
  const reactStub = {
    useReducer: (reducer, init, initializer) => [initializer ? initializer(init) : init, () => {}],
    useRef: (initial) => ({ current: initial }),
    useState: (initial) => [typeof initial === "function" ? initial() : initial, () => {}],
    useEffect: (fn) => { fn(); },
    useCallback: (fn) => fn
  };
  const win = {
    localStorage: storage,
    DB: {
      support_passives: [{ name: "ダミー" }], death_passives: [], normal_enhancements: [], special_enhancements: [],
      spirits: [], egos: [], items: [], normal_personas: [], tokui_personas: []
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  };
  const context = {
    window: win,
    console,
    React: reactStub,
    document: { visibilityState: "visible", addEventListener: () => {}, removeEventListener: () => {} },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    Blob, URL
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(stateSource + "\n;globalThis.__normalizeStateShape = normalizeStateShape;", context);
  return context;
}

const LEGACY_KEY = "lbt_v46_state";
const ACCOUNT_PREFIX = "lbt_account_";
const ACTIVE_KEY = "lbt_account_active";
const INDEX_KEY = "lbt_accounts_index";
const BACKUP_PREFIX = `${LEGACY_KEY}.backup.`;

function legacyStateJson() {
  return JSON.stringify({
    schemaVersion: 5,
    charName: "浮き輪のイセン",
    plName: "しゃけ",
    hp: "100",
    roster: { personas: [{ uid: "p1", no: 1, mode: "n" }], egos: [] },
    favorites: ["n:1"]
  });
}


test("アカウントIDが既存ID／孤立保存キーと衝突しても既存データを上書きしない", () => {
  const fixedNow = 1700000000000;
  class FixedDate extends Date { static now() { return fixedNow; } }
  const repeatedCrypto = {
    getRandomValues(bytes) { bytes.fill(7); return bytes; }
  };
  const suffix = "07".repeat(16);
  const collidingId = `acc-${fixedNow.toString(36)}-${suffix}-0`;

  /* 索引に登録済みのアカウントとの衝突 */
  const indexedStorage = createStorage({
    [INDEX_KEY]: JSON.stringify({ version: 1, accounts: [{ id: collidingId, name: "既存", purpose: "" }] }),
    [ACCOUNT_PREFIX + collidingId]: JSON.stringify({ schemaVersion: 5, charName: "既存キャラクター" })
  });
  const indexedAccounts = loadAccounts(indexedStorage, { Date: FixedDate, crypto: repeatedCrypto });
  const created = indexedAccounts.create("新規", "監査テスト");
  assert.ok(created, "再試行で別IDを確保する");
  assert.notEqual(created.id, collidingId);
  assert.equal(JSON.parse(indexedStorage.getItem(ACCOUNT_PREFIX + collidingId)).charName, "既存キャラクター");
  assert.equal(indexedAccounts.list().accounts.length, 2);

  /* 索引にない孤立キーでも、保存先が存在するIDを再利用しない */
  const orphanStorage = createStorage({
    [ACCOUNT_PREFIX + collidingId]: JSON.stringify({ schemaVersion: 5, charName: "孤立データ" })
  });
  const orphanAccounts = loadAccounts(orphanStorage, { Date: FixedDate, crypto: repeatedCrypto });
  const orphanCreate = orphanAccounts.create("新規アカウント", "");
  assert.ok(orphanCreate);
  assert.notEqual(orphanCreate.id, collidingId);
  assert.equal(JSON.parse(orphanStorage.getItem(ACCOUNT_PREFIX + collidingId)).charName, "孤立データ");
});

test("破損したアカウント索引に同じIDが複数あっても一つの保存領域として扱う", () => {
  const duplicateId = "acc-duplicate-key";
  const storage = createStorage({
    [INDEX_KEY]: JSON.stringify({ version: 1, accounts: [
      { id: duplicateId, name: "先行アカウント", purpose: "保存領域A" },
      { id: duplicateId, name: "重複表示", purpose: "別保存領域に見える" }
    ] }),
    [ACCOUNT_PREFIX + duplicateId]: JSON.stringify({ schemaVersion: 5, charName: "唯一の保存領域" })
  });
  const accounts = loadAccounts(storage);
  const listed = accounts.list().accounts;
  assert.equal(listed.length, 1);
  assert.equal(listed[0].name, "先行アカウント");
  assert.equal(accounts.loadActive().charName, "唯一の保存領域");
});

test("破損したアカウント索引から、個別キーに残っている複数の保存を復元する", () => {
  const firstId = "acc-recovery-first";
  const secondId = "acc-recovery-active";
  const corruptIndex = "{broken-json";
  const storage = createStorage({
    [INDEX_KEY]: corruptIndex,
    [ACCOUNT_PREFIX + firstId]: JSON.stringify({ schemaVersion: 5, charName: "復旧キャラクターA" }),
    [ACCOUNT_PREFIX + secondId]: JSON.stringify({ schemaVersion: 5, charName: "復旧キャラクターB" }),
    [ACTIVE_KEY]: secondId
  });
  const accounts = loadAccounts(storage);

  const listed = accounts.list();
  assert.equal(listed.accounts.length, 2, "index破損でアカウント本体を空扱いしない");
  assert.equal(Array.from(listed.accounts, (entry) => entry.id).sort().join("|"), [firstId, secondId].sort().join("|"));
  assert.equal(listed.activeId, secondId, "有効なアクティブIDを維持する");
  assert.equal(accounts.loadActive().charName, "復旧キャラクターB");
  assert.ok(storage.keys().some((key) => key.startsWith(INDEX_KEY + ".corrupt.")), "破損した索引の原文を退避する");
  const repaired = JSON.parse(storage.getItem(INDEX_KEY));
  assert.equal(repaired.accounts.length, 2, "復元した索引を再保存する");
});

test("空または不正な形の索引も、保存済みアカウントがあれば初回状態と誤認しない", () => {
  for (const brokenShape of [
    JSON.stringify({ version: 1, accounts: "not-an-array" }),
    JSON.stringify({ version: 1, accounts: [] })
  ]) {
    const firstId = "acc-recovery-shape-first";
    const secondId = "acc-recovery-shape-second";
    const storage = createStorage({
      [INDEX_KEY]: brokenShape,
      [ACCOUNT_PREFIX + firstId]: JSON.stringify({ schemaVersion: 5, charName: "形状復旧A" }),
      [ACCOUNT_PREFIX + secondId]: JSON.stringify({ schemaVersion: 5, charName: "形状復旧B" })
    });
    const accounts = loadAccounts(storage);
    const listed = accounts.list();
    assert.equal(listed.accounts.length, 2, "indexの形だけが壊れていても本体を復元する");
    assert.equal(accounts.loadActive().charName, "形状復旧A", "選択先がない場合は復旧一覧の先頭を開く");
    assert.equal(JSON.parse(storage.getItem(INDEX_KEY)).accounts.length, 2);
  }
});


test("索引配列の項目がすべて不正でも、保存本体からアカウントを復元する", () => {
  const id = "acc-invalid-index-entries";
  const rawIndex = JSON.stringify({ version: 1, accounts: [null, {}, { id: "" }] });
  const storage = createStorage({
    [INDEX_KEY]: rawIndex,
    [ACCOUNT_PREFIX + id]: JSON.stringify({ schemaVersion: 5, charName: "復元対象" }),
    [ACTIVE_KEY]: id
  });
  const accounts = loadAccounts(storage);
  const listed = accounts.list();

  assert.equal(listed.accounts.length, 1);
  assert.equal(listed.accounts[0].id, id);
  assert.equal(accounts.loadActive().charName, "復元対象");
  assert.equal(JSON.parse(storage.getItem(INDEX_KEY)).accounts.length, 1, "索引を安全に再構築する");
  assert.ok(storage.keys().some((key) => key.startsWith(INDEX_KEY + ".corrupt.")), "元の索引を退避する");
});


test("索引の一部だけ不正でも、索引に無い保存本体を含めて復元する", () => {
  const listedId = "acc-partial-index-listed";
  const hiddenId = "acc-partial-index-unlisted";
  const rawIndex = JSON.stringify({ version: 1, accounts: [
    { id: listedId, name: "索引にあるキャラクター", purpose: "" },
    null
  ] });
  const storage = createStorage({
    [INDEX_KEY]: rawIndex,
    [ACCOUNT_PREFIX + listedId]: JSON.stringify({ schemaVersion: 5, charName: "保存A" }),
    [ACCOUNT_PREFIX + hiddenId]: JSON.stringify({ schemaVersion: 5, charName: "保存B" }),
    [ACTIVE_KEY]: hiddenId
  });
  const accounts = loadAccounts(storage);
  const listed = accounts.list();

  assert.equal(listed.accounts.length, 2, "一部正常な索引だけで復旧完了と判断しない");
  assert.ok(listed.accounts.some((entry) => entry.id === listedId));
  assert.ok(listed.accounts.some((entry) => entry.id === hiddenId), "索引から欠落していた保存本体も戻す");
  assert.equal(listed.activeId, hiddenId, "現アカウントを優先して復元する");
  assert.equal(accounts.loadActive().charName, "保存B");
  assert.equal(JSON.parse(storage.getItem(INDEX_KEY)).accounts.length, 2, "索引も再構築する");
  assert.ok(storage.keys().some((key) => key.startsWith(INDEX_KEY + ".corrupt.")), "元の不正索引は保全する");
});

test("壊れた索引の退避に失敗した場合は、復旧書き込みでも原文を上書きしない", () => {
  const id = "acc-index-backup-failure";
  const rawIndex = "{broken-index";
  const storage = createStorage({
    [INDEX_KEY]: rawIndex,
    [ACCOUNT_PREFIX + id]: JSON.stringify({ schemaVersion: 5, charName: "保存本体は残る" }),
    [ACTIVE_KEY]: id
  });
  const normalSetItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (key.startsWith(INDEX_KEY + ".corrupt.")) throw new Error("quota exceeded");
    return normalSetItem(key, value);
  };

  const accounts = loadAccounts(storage);
  assert.equal(accounts.list().accounts.length, 1, "本体はメモリ上で引き続き復旧可能");
  assert.equal(storage.getItem(INDEX_KEY), rawIndex, "退避できない索引は上書きしない");
  assert.equal(storage.keys().some((key) => key.startsWith(INDEX_KEY + ".corrupt.")), false);
  assert.equal(accounts.create("上書き禁止", ""), null, "新規作成経路からも壊れた索引を上書きしない");
  assert.equal(storage.getItem(INDEX_KEY), rawIndex);
  assert.equal(storage.getItem(ACCOUNT_PREFIX + id), JSON.stringify({ schemaVersion: 5, charName: "保存本体は残る" }));
});

test("索引キー自体が消えても残存する保存本体からアカウントを復元する", () => {
  const activeId = "acc-index-key-missing";
  const storage = createStorage({
    [ACCOUNT_PREFIX + activeId]: JSON.stringify({ schemaVersion: 5, charName: "索引なしのキャラクター" }),
    [ACTIVE_KEY]: activeId
  });
  const accounts = loadAccounts(storage);

  const listed = accounts.list();
  assert.equal(listed.accounts.length, 1, "索引不在を初回訪問と誤認しない");
  assert.equal(listed.accounts[0].id, activeId);
  assert.equal(listed.activeId, activeId);
  assert.equal(accounts.loadActive().charName, "索引なしのキャラクター");
  assert.equal(JSON.parse(storage.getItem(INDEX_KEY)).accounts.length, 1, "索引を再構築して保存する");
});

test("新規アカウントは価格0が明示された精神だけを初期所持にする", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage, {
    DB: {
      spirits: [
        { name: "無料・数値", price: 0 },
        { name: "無料・文字列", price: "0" },
        { name: "有料", price: 10 },
        { name: "価格欠落" },
        { name: "価格null", price: null },
        { name: "価格空欄", price: "" },
        { name: "価格不正", price: "unknown" },
        { name: "価格Boolean", price: false }
      ]
    }
  });
  const account = accounts.create("初期所持確認", "");
  assert.ok(account);
  const saved = JSON.parse(storage.getItem(ACCOUNT_PREFIX + account.id));
  assert.deepEqual(saved.roster.spirits.map((item) => item.name), ["無料・数値", "無料・文字列"]);
});

test("初回移行は旧データをバックアップへ複製し、旧キーを変更・削除しない", () => {
  const legacy = legacyStateJson();
  const storage = createStorage({ [LEGACY_KEY]: legacy });
  const accounts = loadAccounts(storage);

  const before = storage.getItem(LEGACY_KEY);
  const { accounts: list, activeId } = accounts.list();

  assert.equal(list.length, 1, "旧データから1アカウントが作られる");
  assert.equal(list[0].name, "浮き輪のイセン", "アカウント名はキャラクター名から採られる");
  assert.equal(storage.getItem(LEGACY_KEY), before, "旧キーの内容が変わらない");
  assert.ok(storage.keys().includes(LEGACY_KEY), "旧キーが削除されていない");
  const backups = storage.keys().filter((key) => key.startsWith(BACKUP_PREFIX));
  assert.equal(backups.length, 1, "タイムスタンプ付きバックアップが1件できる");
  assert.equal(storage.getItem(backups[0]), legacy, "バックアップが旧キーのバイト列そのもの");
  assert.equal(storage.getItem(ACTIVE_KEY), activeId, "作成アカウントがアクティブになる");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + activeId), legacy, "アカウント本体に旧データがそのまま入る");
});

test("移行は冪等: 再実行してもアカウントもバックアップも増えない", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const first = accounts.list();
  const second = accounts.list();

  assert.equal(first.activeId, second.activeId);
  assert.equal(second.accounts.length, 1);
  assert.equal(storage.keys().filter((key) => key.startsWith(BACKUP_PREFIX)).length, 1);
});

test("アクセス時のゲートは保存領域が使えるときだけ出す", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  assert.equal(accounts.storageAvailable(), true, "localStorage が使えればゲートを出す");

  const denied = new Proxy({}, { get() { throw new Error("denied"); } });
  const blocked = loadAccounts(denied);
  assert.equal(blocked.storageAvailable(), false, "使えない端末では素通し（入口を塞がない）");
});

test("localStorage の取得はできても書き込み拒否される端末を識別する", () => {
  const storage = createStorage();
  storage.setItem = () => {
    throw Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError", code: 22 });
  };
  const accounts = loadAccounts(storage);
  assert.equal(accounts.storageAvailable(), true, "APIが見えることと書き込み可能性は別");
  const result = accounts.testStorageWritable();
  assert.equal(result.ok, false);
  assert.equal(result.code, "storage-quota");
});

test("Web Locks 対応端末ではロック用 localStorage が満杯でも自動保存できる", async () => {
  const id = "acc-tablet-native-lock";
  const original = JSON.stringify({ schemaVersion: 5, charName: "保存前" });
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "ネイティブロック", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id
  });
  const normalSetItem = storage.setItem.bind(storage);
  const backupPrefix = ACCOUNT_PREFIX + id + ".backup.";
  const backupValues = [
    JSON.stringify({ schemaVersion: 5, charName: "古い復旧A" }),
    JSON.stringify({ schemaVersion: 5, charName: "古い復旧B" })
  ];
  storage.setItem(backupPrefix + "100.old.0", backupValues[0]);
  storage.setItem(backupPrefix + "200.old.1", backupValues[1]);
  storage.setItem = (key, value) => {
    if ((key === "lbt_accounts_index_write_lock" || key.startsWith("lbt_write_lock_account_"))
      && storage.keys().filter((item) => item.startsWith(backupPrefix)).length >= 2) {
      throw Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError", code: 22 });
    }
    return normalSetItem(key, value);
  };
  const navigator = {
    locks: {
      request: (_name, _options, callback) => Promise.resolve().then(callback)
    }
  };
  const accounts = loadAccounts(storage, { navigator });
  const next = { schemaVersion: 5, charName: "ネイティブロックで保存" };

  assert.equal(await accounts.saveActiveAsync(next, id), true,
    "Web Locks がある端末では補助ロックキーを書かず本体保存へ進む");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, next.charName);
  assert.equal(storage.getItem("lbt_accounts_index_write_lock"), null);
  assert.equal(storage.getItem("lbt_write_lock_account_" + id), null);
  assert.equal(storage.getItem(backupPrefix + "100.old.0"), null,
    "ロックキーを書けるように最古の重複復旧世代だけ整理する");
  assert.ok(storage.getItem(backupPrefix + "200.old.1"), "最後の復旧コピーは残す");
});

test("Web Locks 非対応端末ではロックキーの容量不足時に重複復旧世代を整理して再試行する", async () => {
  const id = "acc-tablet-fallback-lock";
  const original = JSON.stringify({ schemaVersion: 5, charName: "保存前" });
  const backupPrefix = ACCOUNT_PREFIX + id + ".backup.";
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "代替ロック", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id,
    [backupPrefix + "100.old.0"]: JSON.stringify({ schemaVersion: 5, charName: "古い復旧A" }),
    [backupPrefix + "200.old.1"]: JSON.stringify({ schemaVersion: 5, charName: "古い復旧B" })
  });
  const normalSetItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if ((key === "lbt_accounts_index_write_lock" || key.startsWith("lbt_write_lock_account_"))
      && storage.keys().filter((item) => item.startsWith(backupPrefix)).length >= 2) {
      throw Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError", code: 22 });
    }
    return normalSetItem(key, value);
  };
  const accounts = loadAccounts(storage);
  const next = { schemaVersion: 5, charName: "代替ロックで保存" };

  assert.equal(await accounts.saveActiveAsync(next, id), true,
    "重複復旧世代を一つ整理してロック確保を再試行する");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, next.charName);
  const remainingBackups = storage.keys().filter((key) => key.startsWith(backupPrefix));
  assert.ok(remainingBackups.length >= 1, "最後の復旧コピーは残す");
  assert.ok(remainingBackups.some((key) => storage.getItem(key) === original),
    "保存直前の現行本体を復旧できる");
  assert.equal(storage.getItem(backupPrefix + "100.old.0"), null,
    "最古の重複復旧世代だけを整理する");
});

test("離脱時の同期フラッシュでも壊れた孤立ロックマーカーを回収する", () => {
  const id = "acc-sync-malformed-lock";
  const original = JSON.stringify({ schemaVersion: 5, charName: "保存前" });
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "同期flush", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const lockKey = "lbt_write_lock_account_" + id;
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id,
    [lockKey]: "corrupted-lock-marker"
  });
  const accounts = loadAccounts(storage);
  const next = { schemaVersion: 5, charName: "離脱時の同期フラッシュ成功" };

  assert.equal(accounts.saveActive(next, id), true,
    "同期フラッシュ側でも壊れた時刻不明マーカーを回収する");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, next.charName);
  assert.equal(storage.getItem(lockKey), null,
    "壊れた孤立マーカーを回収してから同期フラッシュを終える");
});

test("唯一の大きな復旧コピーを現行本体で置換してロック取得の容量を確保する", async () => {
  const id = "acc-tablet-lock-single-backup";
  const now = 1_700_000_000_000;
  class ClockDate extends Date { static now() { return now; } }
  const original = JSON.stringify({ schemaVersion: 5, charName: "現行本体", memo: "small" });
  const oldBackup = JSON.stringify({
    schemaVersion: 5, charName: "旧復旧本体", memo: "x".repeat(3000)
  });
  const backupPrefix = ACCOUNT_PREFIX + id + ".backup.";
  const backupKey = backupPrefix + (now - 1000) + ".only.0";
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "最後の復旧枠", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id,
    [backupKey]: oldBackup
  });
  const normalSetItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if ((key === "lbt_accounts_index_write_lock" || key.startsWith("lbt_write_lock_account_"))
      && storage.getItem(backupKey) === oldBackup) {
      throw Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError", code: 22 });
    }
    return normalSetItem(key, value);
  };
  const accounts = loadAccounts(storage, { Date: ClockDate });
  const next = { schemaVersion: 5, charName: "ロック取得後の保存", memo: "small" };

  assert.equal(await accounts.saveActiveAsync(next, id), true,
    "唯一の大きな復旧枠を現行本体で置き換えるとロックキーを書ける");
  assert.equal(storage.getItem(backupKey), original,
    "最後の復旧コピーは旧世代より新しい現行本体を保持する");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, next.charName,
    "ロック取得後に新しいアカウント本体も保存できる");
});

test("時刻が壊れた孤立ロックマーカーは回収して自動保存を続行する", async () => {
  const id = "acc-malformed-tablet-lease";
  const original = JSON.stringify({ schemaVersion: 5, charName: "保存前" });
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "不正lease", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id,
    ["lbt_accounts_index_write_lock"]: "broken-marker"
  });
  const accounts = loadAccounts(storage);
  const next = { schemaVersion: 5, charName: "不正lease回収後" };

  assert.equal(await accounts.saveActiveAsync(next, id), true,
    "時刻不明のマーカーで永続的に保存を止めない");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, next.charName);
});

test("バックグラウンド終了で残ったロックは期限切れ直後に再試行して保存できる", async () => {
  const id = "acc-expired-tablet-lease";
  const now = 1_700_000_000_000;
  let currentTime = now;
  class ClockDate extends Date { static now() { return currentTime; } }
  const original = JSON.stringify({ schemaVersion: 5, charName: "保存前" });
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "期限切れlease", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id,
    ["lbt_accounts_index_write_lock"]: String(now - 29000) + "|orphaned"
  });
  const accounts = loadAccounts(storage, { Date: ClockDate });
  const next = { schemaVersion: 5, charName: "復帰後の保存" };

  assert.equal(await accounts.saveActiveAsync(next, id), false,
    "期限内のロックマーカーを奪わない");
  assert.equal(accounts.__testWindow.__LBT_LOCK_RETRY_AFTER__, now + 1000,
    "実際のロック失効時刻を記録する");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + id), original,
    "ロック回収前に本体を書き換えない");

  currentTime = now + 1001;
  assert.equal(await accounts.saveActiveAsync(next, id), true,
    "期限切れ後は残存leaseを回収して保存できる");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, next.charName);
});

test("ロック待ちの後に古い保存要求が無効化された場合は最新本体を上書きしない", async () => {
  const id = "acc-stale-async-save";
  const original = JSON.stringify({ schemaVersion: 5, charName: "離脱時に同期保存された最新状態" });
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "古い要求の破棄", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id
  });
  let releaseIndexLock;
  const navigator = {
    locks: {
      request(name, _options, callback) {
        if (name === "lbt-accounts-index") {
          return new Promise((resolve, reject) => {
            releaseIndexLock = () => Promise.resolve().then(callback).then(resolve, reject);
          });
        }
        return Promise.resolve().then(callback);
      }
    }
  };
  const accounts = loadAccounts(storage, { navigator });
  const stale = { schemaVersion: 5, charName: "ロック待ち中の古いstate" };
  let effectIsCurrent = true;
  const pendingSave = accounts.saveActiveAsync(stale, id, () => effectIsCurrent);

  assert.equal(typeof releaseIndexLock, "function", "非同期ロック待ちを発生させる");
  effectIsCurrent = false; // React effect cleanup / state generation changed
  await releaseIndexLock();

  assert.equal(await pendingSave, true,
    "古い要求は成功扱いのno-opとして終了する");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + id), original,
    "同期フラッシュで保存された最新本体を古いstateで巻き戻さない");
  assert.equal(storage.getItem("lbt_revision_account_" + id), null,
    "破棄した要求はrevisionを進めない");
});

test("ロック用キーの容量不足を解消できない場合は本体と唯一の復旧コピーを保持する", async () => {
  const id = "acc-tablet-lock-quota-hard-limit";
  const original = JSON.stringify({
    schemaVersion: 5, charName: "唯一の保存本体", memo: "x".repeat(1800)
  });
  const backup = JSON.stringify({ schemaVersion: 5, charName: "唯一の復旧コピー" });
  const backupKey = ACCOUNT_PREFIX + id + ".backup.100.only.0";
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "容量限界", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id,
    [backupKey]: backup
  });
  const normalSetItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (key === "lbt_accounts_index_write_lock" || key.startsWith("lbt_write_lock_account_")) {
      throw Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError", code: 22 });
    }
    return normalSetItem(key, value);
  };
  const accounts = loadAccounts(storage);
  const next = { schemaVersion: 5, charName: "上書きしてはいけない" };

  assert.equal(await accounts.saveActiveAsync(next, id), false,
    "安全にロックを確保できないときは保存成功に見せない");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + id), original, "唯一の本体を変更しない");
  assert.equal(storage.getItem(backupKey), backup, "唯一の復旧コピーを削除しない");
  assert.equal(accounts.__testWindow.__LBT_STORAGE_WRITE_FAILURE__?.code, "storage-quota",
    "ロック段階の容量不足も正しい理由として保持する");
});

test("離脱時の同期保存は一覧leaseを取得してから書き込み、完了後に解放する", () => {
  const id = "acc-sync-index-lease";
  const original = JSON.stringify({ schemaVersion: 5, charName: "保存前" });
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "sync index lease", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id
  });
  const accounts = loadAccounts(storage);
  const next = { schemaVersion: 5, charName: "同期flushの保存後" };

  assert.equal(accounts.saveActive(next, id), true);
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, next.charName);
  assert.equal(storage.getItem("lbt_accounts_index_write_lock"), null,
    "同期保存の成否にかかわらず一覧leaseを解放する");
});

test("離脱時の同期保存は別タブのアカウント一覧ロック中に書き込まない", () => {
  const id = "acc-sync-index-lock-busy";
  const now = 1_700_000_000_000;
  class ClockDate extends Date { static now() { return now; } }
  const original = JSON.stringify({ schemaVersion: 5, charName: "保存前" });
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "index lock", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id,
    ["lbt_accounts_index_write_lock"]: String(now - 1000) + "|other-tab"
  });
  const accounts = loadAccounts(storage, { Date: ClockDate });
  const next = { schemaVersion: 5, charName: "同期flushが迂回してはいけない" };

  assert.equal(accounts.saveActive(next, id), false,
    "account単位のmarkerがまだ無くてもindex lockを尊重する");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + id), original,
    "別タブの一覧操作と同期flushを競合させない");
  assert.equal(accounts.__testWindow.__LBT_LAST_SAVE_FAILURE__, "write-lock-busy");
  assert.equal(accounts.__testWindow.__LBT_LOCK_RETRY_AFTER__, now + 29000);
});

test("Web Locks が存在する環境では拒否後に別ロック方式へ切り替えず競合を防ぐ", async () => {
  const cases = [
    {
      label: "locks getter",
      navigator: Object.defineProperty({}, "locks", {
        get() { throw new Error("Locks API unavailable"); }
      }),
      expected: true,
      failure: null
    },
    {
      label: "request sync throw",
      navigator: { locks: { request() { throw new Error("Locks request unavailable"); } } },
      expected: false,
      failure: "account-lock-failed"
    },
    {
      label: "request reject before callback",
      navigator: {
        locks: {
          request() {
            return Promise.reject(Object.assign(new Error("Locks request aborted"), { name: "AbortError" }));
          }
        }
      },
      expected: false,
      failure: "write-lock-busy"
    }
  ];
  for (const { label, navigator, expected, failure } of cases) {
    const id = "acc-lock-api-domain-" + label.replace(/\W+/g, "-");
    const original = JSON.stringify({ schemaVersion: 5, charName: "保存前" });
    const index = JSON.stringify({ version: 1, accounts: [
      { id, name: label, purpose: "", createdAt: 1, updatedAt: 1 }
    ] });
    const storage = createStorage({
      [INDEX_KEY]: index,
      [ACCOUNT_PREFIX + id]: original,
      [ACTIVE_KEY]: id
    });
    const accounts = loadAccounts(storage, { navigator });
    const next = { schemaVersion: 5, charName: "Web Locks coordination test" };

    assert.equal(await accounts.saveActiveAsync(next, id), expected, label);
    assert.equal(storage.getItem("lbt_accounts_index_write_lock"), null,
      "Web Locks があるとき、失敗後にlocalStorageのindex leaseを取得しない");
    assert.equal(storage.getItem("lbt_write_lock_account_" + id), null,
      "Web Locks があるとき、失敗後にlocalStorageのaccount leaseを取得しない");
    if (expected) {
      assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, next.charName,
        "Web Locks API自体が使えない場合だけ代替lease経由で保存する");
    } else {
      assert.equal(storage.getItem(ACCOUNT_PREFIX + id), original,
        "Web Locks要求が拒否された場合はロック方式を混在させず本体を保持する");
      assert.equal(accounts.__testWindow.__LBT_LAST_SAVE_FAILURE__, failure);
    }
  }
});

test("復旧コピーが上限の状態で容量不足になっても、古い重複世代を整理して保存する", () => {
  const id = "acc-tablet-quota";
  const index = JSON.stringify({ version: 1, accounts: [{ id, name: "タブレット用", purpose: "", createdAt: 1, updatedAt: 1 }] });
  const original = JSON.stringify({ schemaVersion: 5, charName: "更新前の本体" });
  const initial = {
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id
  };
  for (let i = 0; i < 10; i += 1) {
    initial[ACCOUNT_PREFIX + id + ".backup." + (100 + i) + ".old." + i] =
      JSON.stringify({ schemaVersion: 5, charName: "過去の復旧世代" + i });
  }
  const storage = createStorage(initial);
  const setItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    const prefix = ACCOUNT_PREFIX + id + ".backup.";
    if (String(key).startsWith(prefix) && storage.getItem(key) == null
      && storage.keys().filter((item) => item.startsWith(prefix)).length >= 10) {
      throw Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError", code: 22 });
    }
    return setItem(key, value);
  };

  const accounts = loadAccounts(storage);
  const next = { schemaVersion: 5, charName: "タブレットで更新した本体" };
  assert.equal(accounts.saveActive(next, id), true, "旧世代整理後に新しい保存へ進める");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, "タブレットで更新した本体");
  const backups = storage.keys().filter((key) => key.startsWith(ACCOUNT_PREFIX + id + ".backup."));
  assert.equal(backups.length, 10, "復旧コピーの上限を超えない");
  assert.ok(backups.some((key) => storage.getItem(key) === original), "上書き前の本体は復旧コピーとして残す");
});


test("ローカル復旧世代は変更がある場合だけ1時間ごとに増やす", () => {
  const id = "acc-hourly-local-backup";
  const index = JSON.stringify({ version: 1, accounts: [{ id, name: "時間別復旧", purpose: "", createdAt: 1, updatedAt: 1 }] });
  const original = JSON.stringify({ schemaVersion: 5, charName: "起動時" });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id
  });
  let now = 1_700_000_000_000;
  class ClockDate extends Date {
    static now() { return now; }
  }
  const accounts = loadAccounts(storage, { Date: ClockDate });
  const stateAtStart = { schemaVersion: 5, charName: "開始後" };
  assert.equal(accounts.saveActive(stateAtStart, id), true);
  let backups = () => storage.keys().filter((key) => key.startsWith(ACCOUNT_PREFIX + id + ".backup."));
  assert.equal(backups().length, 1, "最初の変更前状態を退避する");

  now += 30 * 60 * 1000;
  /* ページを再読み込みした後でも前回のローカル復旧時刻を参照する。 */
  const reloadedAccounts = loadAccounts(storage, { Date: ClockDate });
  const stateAtHalfHour = { schemaVersion: 5, charName: "30分後" };
  assert.equal(reloadedAccounts.saveActive(stateAtHalfHour, id), true);
  assert.equal(backups().length, 1, "1時間未満・再読み込み後でも復旧世代を増やさない");

  now += 30 * 60 * 1000 + 1;
  const stateAfterHour = { schemaVersion: 5, charName: "1時間後" };
  assert.equal(reloadedAccounts.saveActive(stateAfterHour, id), true);
  assert.equal(backups().length, 2, "1時間経過後の変更で直前状態を追加する");
  assert.ok(backups().some((key) => storage.getItem(key) === JSON.stringify(stateAtHalfHour)),
    "1時間後の保存直前データを復旧できる");

  assert.equal(reloadedAccounts.saveActive(stateAfterHour, id), true);
  assert.equal(backups().length, 2, "差分のない保存では復旧世代を増やさない");
  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "旧タブの上書き" }, id), false,
    "古いタブのrevisionは競合として拒否する");
});

test("人格データ本体が増大して容量超過した場合も、重複復旧世代を整理してから本体を書き込む", () => {
  const id = "acc-tablet-body-growth";
  const index = JSON.stringify({ version: 1, accounts: [{ id, name: "タブレット用", purpose: "", createdAt: 1, updatedAt: 1 }] });
  const original = JSON.stringify({ schemaVersion: 5, charName: "更新前の本体" });
  const initial = {
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id,
    [ACCOUNT_PREFIX + id + ".backup.100.old.0"]: JSON.stringify({ schemaVersion: 5, charName: "さらに古い退避" }),
    [ACCOUNT_PREFIX + id + ".backup.200.old.1"]: JSON.stringify({ schemaVersion: 5, charName: "古い退避" })
  };
  const storage = createStorage(initial);
  const setItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    const backupPrefix = ACCOUNT_PREFIX + id + ".backup.";
    const backupCount = storage.keys().filter((item) => item.startsWith(backupPrefix)).length;
    if (key === ACCOUNT_PREFIX + id && String(value).length > original.length && backupCount >= 3) {
      throw Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError", code: 22 });
    }
    return setItem(key, value);
  };

  const accounts = loadAccounts(storage);
  const next = { schemaVersion: 5, charName: "容量増大後の人格・所持金データ", ledger: "x".repeat(4000) };
  assert.equal(accounts.saveActive(next, id), true, "古い重複バックアップを整理した後に本体保存を再試行する");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, next.charName);
  const backups = storage.keys().filter((key) => key.startsWith(ACCOUNT_PREFIX + id + ".backup."));
  assert.ok(backups.length >= 1, "対象アカウントの最後の復旧コピーを保持する");
  assert.ok(backups.some((key) => storage.getItem(key) === original), "保存直前の現行本体を復旧できる");
});

test("1時間の復旧間隔内に本体だけ増大しても、唯一のバックアップを現行データへ更新して保存する", async () => {
  const id = "acc-tablet-body-growth-single-backup";
  const now = 1_700_000_000_000;
  const original = JSON.stringify({ schemaVersion: 5, charName: "現行", memo: "小さい本体" });
  const oldBackup = JSON.stringify({
    schemaVersion: 5, charName: "古い復旧", memo: "x".repeat(2200)
  });
  const backupKey = ACCOUNT_PREFIX + id + ".backup." + now + ".only.0";
  const index = JSON.stringify({ version: 1, accounts: [
    { id, name: "復旧枠を再利用", purpose: "", createdAt: 1, updatedAt: 1 }
  ] });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id,
    [backupKey]: oldBackup
  });
  const normalSetItem = storage.setItem.bind(storage);
  const usage = () => storage.keys().reduce((total, key) =>
    total + key.length + String(storage.getItem(key) || "").length, 0);
  const quota = usage() + 300;
  storage.setItem = (key, value) => {
    const old = storage.getItem(key);
    const projected = usage() - (old == null ? 0 : key.length + String(old).length)
      + key.length + String(value).length;
    if (projected > quota) {
      throw Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError", code: 22 });
    }
    return normalSetItem(key, value);
  };
  class ClockDate extends Date { static now() { return now; } }
  const accounts = loadAccounts(storage, { Date: ClockDate });
  const next = {
    schemaVersion: 5,
    charName: "更新後",
    memo: "y".repeat(1200)
  };

  assert.equal(await accounts.saveActiveAsync(next, id), true,
    "1時間未満でも、唯一の復旧枠を現行本体に更新して容量を確保する");
  assert.equal(storage.getItem(backupKey), original,
    "退避枠は保存直前の本体を保持する");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, "更新後",
    "容量解消後に拡大した本体を保存する");
});

test("revision書き込みが一時的な容量不足で失敗しても、空き容量回復後に同じ画面から再保存できる", () => {
  const id = "acc-tablet-retry-revision";
  const index = JSON.stringify({ version: 1, accounts: [{ id, name: "タブレット用", purpose: "", createdAt: 1, updatedAt: 1 }] });
  const original = JSON.stringify({ schemaVersion: 5, charName: "更新前" });
  const storage = createStorage({
    [INDEX_KEY]: index,
    [ACCOUNT_PREFIX + id]: original,
    [ACTIVE_KEY]: id
  });
  const setItem = storage.setItem.bind(storage);
  let quotaBlocked = true;
  storage.setItem = (key, value) => {
    if (quotaBlocked && key === "lbt_revision_account_" + id && String(value) === "1") {
      throw Object.assign(new Error("quota exceeded"), { name: "QuotaExceededError", code: 22 });
    }
    return setItem(key, value);
  };

  const accounts = loadAccounts(storage);
  const next = { schemaVersion: 5, charName: "再試行後" };
  assert.equal(accounts.saveActive(next, id), false, "容量不足中は保存成功と扱わない");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + id), original, "保存本体を変更しない");
  quotaBlocked = false;
  assert.equal(accounts.saveActive(next, id), true, "一時的な失敗で永久ブロックしない");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, "再試行後");
});




test("別タブの旧セーブ移行が割り込んでも、両方の作成済み保存本体を索引に残す", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const tabA = loadAccounts(storage);
  const tabB = loadAccounts(storage);
  let interleave = true;
  let migratedByTabB = null;
  const originalSetItem = storage.setItem.bind(storage);

  storage.setItem = (key, value) => {
    /* tab A がバックアップを書いた後、自分の本体を書く直前に tab B の初回移行を走らせる。
       B は先に索引を書き、A が古い空索引で上書きする状況を再現する。 */
    if (interleave && key.startsWith(ACCOUNT_PREFIX) && !key.includes(".corrupt.")) {
      interleave = false;
      migratedByTabB = tabB.list();
    }
    return originalSetItem(key, value);
  };

  const migratedByTabA = tabA.list();
  assert.ok(migratedByTabB);
  assert.equal(migratedByTabB.accounts.length, 1);
  assert.equal(migratedByTabA.accounts.length, 2, "後から終わったタブが先行移行の索引を消さない");
  const ids = new Set(migratedByTabA.accounts.map((entry) => entry.id));
  assert.ok(ids.has(migratedByTabB.activeId), "先に移行したアカウントを保持");
  assert.notEqual(migratedByTabA.activeId, migratedByTabB.activeId, "両タブは異なる保存本体を作った");
  for (const id of ids) {
    assert.ok(storage.getItem(ACCOUNT_PREFIX + id), "索引の各IDに保存本体がある");
  }
});

test("旧セーブを持つ人はゲートでアカウント1を選び、その保存領域が読める", () => {
  const legacy = legacyStateJson();
  const storage = createStorage({ [LEGACY_KEY]: legacy });
  const accounts = loadAccounts(storage);

  const { accounts: list } = accounts.list();
  assert.equal(list.length, 1, "1件だけ作られる（ゲートにこの1件が出る）");
  assert.equal(list[0].name, "浮き輪のイセン", "名前はキャラクター名から採られる");
  /* 利用者がゲートでこれを選ぶと、そのアカウントの保存領域が読める。 */
  assert.equal(accounts.switch(list[0].id), true);
  assert.equal(accounts.loadActive().charName, "浮き輪のイセン", "ビルドデータが読める");
  assert.equal(accounts.loadActive().hp, "100");
  assert.equal(storage.getItem(LEGACY_KEY), legacy, "旧キーは無傷");
});

test("旧データが無い初回訪問は0件のまま（ゲートで作成させる）", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  const { accounts: list, activeId } = accounts.list();

  assert.equal(list.length, 0, "初回は自動採番しない");
  assert.equal(activeId, null);
  assert.equal(storage.getItem(INDEX_KEY), null, "索引も書かない");
  assert.equal(storage.keys().filter((key) => key.startsWith(BACKUP_PREFIX)).length, 0);
  assert.equal(accounts.loadActive(), null);
  assert.equal(accounts.saveActive({ charName: "x" }), false, "アカウントが無ければ保存できない");
});

test("壊れた旧JSONでも失わない: 退避して既定から始める", () => {
  const corrupt = "{charName: 壊れたJSON";
  const storage = createStorage({ [LEGACY_KEY]: corrupt });
  const accounts = loadAccounts(storage);
  const { accounts: list, activeId } = accounts.list();

  assert.equal(list.length, 1, "壊れていてもアカウントは作られる");
  assert.equal(storage.getItem(LEGACY_KEY), corrupt, "壊れた旧キーもそのまま残る");
  const backups = storage.keys().filter((key) => key.startsWith(BACKUP_PREFIX));
  assert.equal(backups.length, 1);
  assert.equal(storage.getItem(backups[0]), corrupt, "壊れた本文もバックアップへ残る");
  assert.equal(accounts.loadActive().schemaVersion, 5, "アカウントは既定状態から始まる");
  assert.ok(activeId);
});

test("壊れたアカウントJSONは上書き前に .corrupt. キーへ退避される", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const { activeId } = accounts.list();
  const corrupt = "not-json-at-all";
  storage.setItem(ACCOUNT_PREFIX + activeId, corrupt);

  const loaded = accounts.loadActive();
  assert.equal(loaded, null, "壊れたアカウントは読み込み失敗として扱う");
  const preserved = storage.keys().filter((key) => key.startsWith(`${ACCOUNT_PREFIX}${activeId}.corrupt.`));
  assert.equal(preserved.length, 1, "壊れた本文が退避されている");
  assert.equal(storage.getItem(preserved[0]), corrupt);

  assert.equal(accounts.saveActive({ charName: "復旧後" }), false, "破損した唯一の本体を自動保存で上書きしない");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + activeId), corrupt, "破損原本は復旧操作までそのまま残す");
  assert.equal(accounts.loadActive(), null);
  assert.equal(storage.getItem(LEGACY_KEY), legacyStateJson(), "旧キーは最後まで無傷");
});


test("破損セーブの退避に失敗したら原本を上書きせず保存を拒否する", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const { activeId } = accounts.list();
  const key = ACCOUNT_PREFIX + activeId;
  const corrupt = "{壊れた保存データ";
  storage.setItem(key, corrupt);

  const normalSetItem = storage.setItem.bind(storage);
  storage.setItem = (target, value) => {
    if (target.startsWith(key + ".corrupt.")) throw new Error("quota exceeded");
    return normalSetItem(target, value);
  };

  assert.equal(accounts.saveActive({ charName: "復旧内容" }, activeId), false, "原本退避に失敗したため保存は拒否");
  assert.equal(storage.getItem(key), corrupt, "唯一の破損原本を上書きしない");
  assert.equal(storage.keys().some((target) => target.startsWith(key + ".corrupt.")), false, "失敗を成功扱いしない");
});


test("別タブでアカウント作成が割り込んでも、先に作成された索引項目を落とさない", () => {
  const storage = createStorage();
  const tabA = loadAccounts(storage);
  const existing = tabA.create("既存", "");
  assert.ok(existing);
  const tabB = loadAccounts(storage);

  let interleave = true;
  let createdByTabB = null;
  const originalSetItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    originalSetItem(key, value);
    if (interleave && key.startsWith(ACCOUNT_PREFIX) && !key.includes(".corrupt.")) {
      interleave = false;
      createdByTabB = tabB.create("先に索引へ入るタブB", "");
    }
  };

  const createdByTabA = tabA.create("後から索引を書くタブA", "");
  assert.ok(createdByTabB && createdByTabA);
  const listed = tabA.list().accounts;
  assert.equal(listed.length, 3, "既存アカウントと両タブの新規アカウントを保持");
  assert.ok(listed.some((entry) => entry.id === createdByTabA.id));
  assert.ok(listed.some((entry) => entry.id === createdByTabB.id));
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + createdByTabB.id)).schemaVersion, 5, "先に作った保存本体も残る");
});

test("アカウント名の更新中に別タブが作成された項目を索引から落とさない", () => {
  const storage = createStorage();
  const tabA = loadAccounts(storage);
  const target = tabA.create("変更対象", "");
  assert.ok(target);
  const tabB = loadAccounts(storage);

  let injected = false;
  let createdByTabB = null;
  const patch = {
    get name() {
      if (!injected) {
        injected = true;
        /* A が古い索引を読んだ後、索引を書き戻す前に B の作成を完了させる。 */
        createdByTabB = tabB.create("変更中に作成", "別タブ");
      }
      return "変更後の名前";
    },
    purpose: "変更テスト"
  };

  assert.equal(tabA.update(target.id, patch), true);
  assert.ok(createdByTabB);
  const listed = tabA.list().accounts;
  assert.equal(listed.length, 2, "更新側が古い索引を書き戻して B を落とさない");
  assert.equal(listed.find((entry) => entry.id === target.id).name, "変更後の名前");
  assert.ok(listed.some((entry) => entry.id === createdByTabB.id));
  assert.ok(storage.getItem(ACCOUNT_PREFIX + createdByTabB.id), "B の保存本体も残る");
});

test("アクティブアカウント削除中に別タブが作成したアカウントを索引に残す", () => {
  const storage = createStorage();
  const tabA = loadAccounts(storage);
  const target = tabA.create("削除対象", "");
  const survivor = tabA.create("残すアカウント", "");
  assert.ok(target && survivor);
  assert.equal(tabA.switch(target.id), true);
  const tabB = loadAccounts(storage);

  let injected = false;
  let createdByTabB = null;
  const originalSetItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (!injected && key === ACTIVE_KEY && value === survivor.id) {
      injected = true;
      /* A のアクティブ切替と索引削除の間に、別タブの作成を完了させる。 */
      createdByTabB = tabB.create("削除中に作成", "別タブ");
    }
    return originalSetItem(key, value);
  };

  assert.equal(tabA.delete(target.id), true);
  assert.ok(createdByTabB);
  const listed = tabA.list().accounts;
  assert.equal(listed.length, 2, "削除側が古い索引を書き戻して B を落とさない");
  assert.ok(listed.some((entry) => entry.id === survivor.id));
  assert.ok(listed.some((entry) => entry.id === createdByTabB.id));
  assert.equal(listed.some((entry) => entry.id === target.id), false);
  assert.equal(storage.getItem(ACCOUNT_PREFIX + target.id), null, "削除対象の保存本体は除去");
  assert.equal(storage.getItem(ACTIVE_KEY), survivor.id, "残った有効なアカウントを選択");
});

test("作成・切替・名前変更・削除: 最低1件を保証し旧キーに触れない", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const first = accounts.list();

  const created = accounts.create("検証用2", "検証");
  assert.ok(created, "2つ目のアカウントが作れる");
  assert.equal(accounts.list().accounts.length, 2);

  assert.equal(accounts.switch(created.id), true);
  assert.equal(storage.getItem(ACTIVE_KEY), created.id);
  assert.equal(accounts.loadActive().schemaVersion, 5, "新規アカウントは空から始まる");

  assert.equal(accounts.update(created.id, { name: "配布用2", purpose: "配布" }), true);
  const renamed = accounts.list().accounts.find((entry) => entry.id === created.id);
  assert.equal(renamed.name, "配布用2");
  assert.equal(renamed.purpose, "配布");

  assert.equal(accounts.delete(created.id), true, "2つ目は削除できる");
  assert.equal(accounts.list().accounts.length, 1);
  assert.equal(storage.getItem(ACTIVE_KEY), first.activeId, "削除後は残った側へ戻る");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + created.id), null, "削除アカウントの保存領域は除去");

  assert.equal(accounts.delete(first.activeId), false, "最後の1件は削除できない");
  assert.equal(accounts.list().accounts.length, 1);
  assert.equal(storage.getItem(LEGACY_KEY), legacyStateJson(), "どの操作でも旧キーは無傷");
});

test("状態保存中に別タブが作成したアカウントを索引から落とさない", () => {
  const storage = createStorage();
  const tabA = loadAccounts(storage);
  const saveTarget = tabA.create("保存対象", "");
  assert.ok(saveTarget);
  const tabB = loadAccounts(storage);

  let interleave = true;
  let createdByTabB = null;
  const originalSetItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    originalSetItem(key, value);
    if (interleave && key === ACCOUNT_PREFIX + saveTarget.id) {
      interleave = false;
      /* A が保存本体を書いた直後、索引更新の前に B がアカウント作成を完了する。 */
      createdByTabB = tabB.create("保存中に作成", "別タブ");
    }
  };

  assert.equal(tabA.saveActive({ charName: "保存後の状態" }, saveTarget.id), true);
  assert.ok(createdByTabB);
  const listed = tabA.list().accounts;
  assert.equal(listed.length, 2, "保存側が古い索引を戻して B を落とさない");
  assert.ok(listed.some((entry) => entry.id === saveTarget.id));
  assert.ok(listed.some((entry) => entry.id === createdByTabB.id));
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + saveTarget.id)).charName, "保存後の状態");
  assert.ok(storage.getItem(ACCOUNT_PREFIX + createdByTabB.id), "B の保存本体も残る");
});

test("切替直後の旧画面保存は起動時束縛IDへ書き、新アカウントへ混入しない", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const first = accounts.list();
  const second = accounts.create("急いで作った2", "");
  accounts.switch(second.id);

  /* 切替後も旧画面の保存効果が発火した状況: 束縛ID（first）を渡して書く。 */
  assert.equal(accounts.saveActive({ charName: "旧画面の追い書き" }, first.activeId), true);
  /* 新アカウントは作成名を charName に持つ（アカウント＝キャラクター）。
     束縛IDの書込が second に入らないことは「作成名のまま」で見る。 */
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + second.id)).charName, "急いで作った2", "切替先へは書かれない（作成名のまま）");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + first.activeId)).charName, "旧画面の追い書き");

  /* 束縛IDを渡さない呼び出しは現在のアクティブ（second）へ書く。 */
  assert.equal(accounts.saveActive({ charName: "新画面の保存" }), true);
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + second.id)).charName, "新画面の保存");
  assert.equal(storage.getItem(LEGACY_KEY), legacyStateJson());
});

test("削除済みアカウントIDへの保存は拒否し、キーを蘇生させない", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  const first = accounts.create("現役", "");
  const second = accounts.create("消える予定", "");
  assert.equal(accounts.delete(second.id), true);

  assert.equal(accounts.saveActive({ charName: "蘇生" }, second.id), false, "索引に無いIDへは書けない");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + second.id), null, "削除済みキーが復活しない");
  assert.equal(accounts.saveActive({ charName: "現役へは書ける" }, first.id), true);
});


test("アカウント本体の削除に失敗したら成功扱いせず、索引とアクティブ選択を戻す", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  const first = accounts.create("残すキャラクター", "");
  const second = accounts.create("削除失敗テスト", "");
  assert.ok(first && second);
  assert.equal(accounts.switch(second.id), true);

  const storageKey = ACCOUNT_PREFIX + second.id;
  const originalSave = storage.getItem(storageKey);
  const normalRemoveItem = storage.removeItem.bind(storage);
  storage.removeItem = (key) => {
    if (key === storageKey) throw new Error("storage removal failed");
    return normalRemoveItem(key);
  };

  assert.equal(accounts.delete(second.id), false, "保存本体を消せなければ削除失敗を返す");
  assert.equal(storage.getItem(storageKey), originalSave, "保存本体はそのまま残る");
  assert.equal(accounts.list().accounts.length, 2, "索引にアカウントを戻す");
  assert.ok(accounts.list().accounts.some((entry) => entry.id === second.id));
  assert.equal(storage.getItem(ACTIVE_KEY), second.id, "削除が失敗したため元の選択を維持");
});


test("完全リセットは旧タブの遅延保存を無効化し、新しいタブの保存は許可する", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const oldTab = loadAccounts(storage);
  const activeId = oldTab.getActiveId();
  assert.ok(activeId);
  assert.equal(oldTab.saveActive({ charName: "リセット前の状態" }, activeId), true);

  const resettingTab = loadAccounts(storage);
  assert.equal(resettingTab.getActiveId(), activeId);
  assert.equal(resettingTab.resetActive(), true);
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + activeId)).charName, undefined, "リセット後の保存本体は空");
  assert.equal(oldTab.resetActive(), false, "古いタブから後続のリセットも実行できない");

  assert.equal(oldTab.saveActive({ charName: "古いタブからの遅延保存" }, activeId), false, "古い世代からは保存できない");
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + activeId)).charName, undefined, "空状態が復活書き込みで上書きされない");

  const newTab = loadAccounts(storage);
  assert.equal(newTab.getActiveId(), activeId);
  assert.equal(newTab.saveActive({ charName: "リセット後の新しい状態" }, activeId), true, "新しい世代では保存できる");
  assert.equal(newTab.loadActive().charName, "リセット後の新しい状態");
});

test("resetActive は現アカウントだけ既定へ戻し、旧キーと他データはそのまま", () => {  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const { activeId } = accounts.list();
  accounts.saveActive({ charName: "書き込んだ" });

  assert.equal(accounts.resetActive(), true);
  assert.equal(accounts.loadActive().charName, undefined, "現アカウントは既定へ戻る");
  assert.equal(storage.getItem(LEGACY_KEY), legacyStateJson());
  assert.ok(storage.keys().some((key) => key.startsWith(BACKUP_PREFIX)), "初回バックアップも残る");
  assert.ok(activeId);
});

/* ---- アイコン（ユーザーアップロード画像） ---- */

function iconDataUri(bytes = 512) {
  return "data:image/webp;base64," + "A".repeat(Math.ceil(bytes / 3) * 4);
}

test("アイコンは索引と別キーに保存され、往復できる", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  const created = accounts.create("アイコン軍", "本番");
  const icon = iconDataUri(1024);

  assert.equal(accounts.setIcon(created.id, icon), true);
  const icons = accounts.icons();
  assert.equal(Object.keys(icons).length, 1, "icons() で読み出せる");
  assert.equal(icons[created.id], icon);
  assert.equal(storage.getItem("lbt_accounts_icons"), JSON.stringify({ [created.id]: icon }), "アイコン専用キーに保存");
  assert.equal(accounts.removeIcon(created.id), true);
  assert.equal(Object.keys(accounts.icons()).length, 0, "解除で空に戻る");
});

test("アイコンは圧縮済みdataURIのみ受け付け、上限超過と他形式を拒否する", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  const created = accounts.create("検証", "");

  assert.equal(accounts.setIcon(created.id, "https://example.com/a.png"), false, "外部URLは拒否");
  assert.equal(accounts.setIcon(created.id, "data:image/png;base64,AAAA"), false, "PNG(dataURI)は拒否（非圧縮形式）");
  assert.equal(accounts.setIcon(created.id, iconDataUri(64 * 1024)), false, "24KB超過は拒否");
  assert.equal(accounts.setIcon(created.id, "not-a-data-uri"), false, "不正形式は拒否");
  assert.equal(accounts.setIcon("acc-ghost", iconDataUri(512)), false, "存在しないアカウントIDは拒否");
  assert.equal(Object.keys(accounts.icons()).length, 0, "一つも保存されていない");
});

test("壊れたアイコンブロブは丸ごと無視して描画を壊さない", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  const created = accounts.create("壊れ試験", "");
  storage.setItem("lbt_accounts_icons", "{壊れたJSON");

  assert.equal(Object.keys(accounts.icons()).length, 0, "壊れていてもエラーにせず空扱い");
  assert.ok(storage.keys().some((key) => key.startsWith("lbt_accounts_icons.corrupt.")), "壊れた本文は退避される");

  /* 不正な値が混入していても、正しい値だけを拾う。 */
  storage.setItem("lbt_accounts_icons", JSON.stringify({ [created.id]: iconDataUri(512), bad: "https://x/y.png" }));
  assert.deepEqual(Object.keys(accounts.icons()), [created.id], "不正な値は間引く");
});

test("アカウント削除はアイコンをごみ箱の間だけ保持し、完全削除で解放する（Undo対応）", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  const first = accounts.create("本体", "");
  const second = accounts.create("消えるキャラ", "");
  accounts.setIcon(second.id, iconDataUri(1024));

  assert.equal(accounts.delete(second.id), true);
  const iconsAfterDelete = accounts.icons();
  assert.equal(Object.hasOwn(iconsAfterDelete, second.id), true, "ごみ箱の間はアイコンを保持する（Undoで復帰）");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + second.id), null, "元の保存領域はごみ箱へ退避する");
  assert.ok(storage.getItem("lbt_account_trash_" + second.id), "ごみ箱に本体がある");
  assert.equal(accounts.saveActive({ charName: "退避後" }, first.id), true, "他アカウントの保存は続く");

  // Undo でアイコン・本体が復帰する
  assert.equal(accounts.undoDelete(), true, "元に戻せる");
  assert.equal(Object.hasOwn(accounts.icons(), second.id), true, "アイコンが復帰する");
  assert.ok(storage.getItem(ACCOUNT_PREFIX + second.id), "本体が復帰する");

  // 再度削除して完全削除すると、アイコンも本体も解放される
  assert.equal(accounts.delete(second.id), true);
  assert.equal(accounts.purgeTrash(), true, "ごみ箱を完全削除");
  assert.equal(Object.hasOwn(accounts.icons(), second.id), false, "完全削除でアイコンも解放される（孤立データを残さない）");
  assert.equal(storage.getItem("lbt_account_trash_" + second.id), null, "ごみ箱本体も消える");
});

test("完全削除は有効な保存値を .corrupt に複製せず、現アカウントの破損退避だけを消す", () => {
  const legacy = legacyStateJson();
  const storage = createStorage({ [LEGACY_KEY]: legacy });
  const accounts = loadAccounts(storage);
  const { activeId } = accounts.list();
  accounts.saveActive({ charName: "削除対象のキャラクター" });
  const key = ACCOUNT_PREFIX + activeId;
  storage.setItem(`${key}.corrupt.older`, JSON.stringify({ charName: "以前の破損退避" }));
  storage.setItem("lbt_account_other.corrupt.older", JSON.stringify({ charName: "別アカウントの退避" }));

  assert.equal(accounts.resetActive(), true);
  assert.equal(accounts.loadActive().charName, undefined, "現アカウントの保存状態をリセットする");
  assert.equal(storage.keys().some((k) => k.startsWith(`${key}.corrupt.`)), false, "現アカウントの破損退避は残さない");
  assert.equal(storage.getItem("lbt_account_other.corrupt.older"), JSON.stringify({ charName: "別アカウントの退避" }), "他アカウントの退避は保護");
  assert.equal(storage.getItem(LEGACY_KEY), legacy, "旧形式の原本は契約どおり保持");
});


test("破損退避の削除に失敗したら、現アカウントの保存本体はリセットしない", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const { activeId } = accounts.list();
  accounts.saveActive({ charName: "削除失敗時も保持する" });
  const key = ACCOUNT_PREFIX + activeId;
  const firstBackup = `${key}.corrupt.first`;
  const failingBackup = `${key}.corrupt.fail`;
  storage.setItem(firstBackup, "first recovery copy");
  storage.setItem(failingBackup, "second recovery copy");
  const normalRemoveItem = storage.removeItem.bind(storage);
  storage.removeItem = (candidate) => {
    if (candidate === failingBackup) throw new Error("remove failed");
    return normalRemoveItem(candidate);
  };

  assert.equal(accounts.resetActive(), false, "退避の掃除に失敗したら操作全体を失敗として返す");
  assert.equal(accounts.loadActive().charName, "削除失敗時も保持する", "本体データを空にしない");
  assert.equal(storage.getItem(firstBackup), "first recovery copy", "先に削除できた退避も戻す");
  assert.equal(storage.getItem(failingBackup), "second recovery copy", "削除失敗した退避は保持");
});

test("resetActive は保存領域だけ空にし、アカウント名・アイコンは保持する", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  const created = accounts.create("初期キャラ", "");
  const icon = iconDataUri(768);
  accounts.setIcon(created.id, icon);
  accounts.saveActive({ charName: "消えるデータ" });

  assert.equal(accounts.resetActive(), true);
  assert.equal(accounts.loadActive().charName, void 0, "state は空");
  assert.equal(accounts.icons()[created.id], icon, "アイコンは保持");
  assert.equal(accounts.list().accounts[0].name, "初期キャラ", "アカウント自体も保持");
});

test("localStorage が使えない環境では安全に失敗し、何も書かない", () => {  /* プライベートモード等では localStorage プロパティへのアクセス自体が例外になる。 */
  const denied = new Proxy({}, { get() { throw new Error("denied"); } });
  const accounts = loadAccounts(denied);
  const listed = accounts.list();
  assert.equal(listed.accounts.length, 0);
  assert.equal(listed.activeId, null);
  assert.equal(accounts.saveActive({ a: 1 }), false);
  assert.equal(accounts.loadActive(), null);
});

/* ---- 静的保証: 旧キーを破壊する経路がコード上に存在しない ---- */

test("初回保存前に既存の本体を退避し、バックアップ一覧から戻せる", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const { activeId } = accounts.list();
  const backupKeys = () => storage.keys().filter((key) => key.startsWith(`${ACCOUNT_PREFIX}${activeId}.backup.`));

  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "v2", roster: { personas: [], egos: [] } }), true);
  assert.equal(backupKeys().length, 1, "初回保存で移行直後の本体が退避される");
  assert.equal(JSON.parse(storage.getItem(backupKeys()[0])).charName, "浮き輪のイセン");

  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "v3", roster: { personas: [], egos: [] } }), true);
  assert.equal(backupKeys().length, 1, "同一セッションの2回目以降は退避しない");

  const records = accounts.listBackups();
  const record = records.find((entry) => entry.key === backupKeys()[0]);
  assert.ok(record, "退避記録が一覧に出る");
  assert.equal(record.kind, "accountBackup");
  assert.equal(record.valid, true);
  assert.equal(record.charName, "浮き輪のイセン");

  const restored = accounts.restoreBackup(record.key);
  assert.equal(restored.accountId, activeId);
  assert.equal(accounts.loadActive().charName, "浮き輪のイセン", "退避内容に戻せる");
  assert.ok(backupKeys().some((key) => JSON.parse(storage.getItem(key)).charName === "v3"), "復旧前の本体（v3）も退避される");
});

test("壊れた本体を起動で読めなくても、初期状態で上書きしない", () => {
  const corrupt = "{壊れた本体";
  const storage = createStorage({
    [INDEX_KEY]: JSON.stringify({ version: 1, accounts: [{ id: "acc-bad", name: "壊れたキャラ", purpose: "", createdAt: 1, updatedAt: 1 }] }),
    [ACCOUNT_PREFIX + "acc-bad"]: corrupt,
    [ACTIVE_KEY]: "acc-bad"
  });
  const rt = loadRuntime(storage);

  rt.window.useAppState();
  assert.equal(storage.getItem(ACCOUNT_PREFIX + "acc-bad"), corrupt, "自動保存が本体を上書きしない");
  assert.equal(rt.window.__LBT_SAVE_BLOCKED__?.accountId, "acc-bad", "保存停止が立っている");
  const records = rt.window.LBT_accounts.listBackups();
  assert.ok(records.some((entry) => entry.kind === "accountCorrupt" && entry.accountId === "acc-bad"), "壊れた本体の退避が一覧に出る");
});

test("正規化は壊れた要素（null サポート等）で例外を投げず間引く", () => {
  const rt = loadRuntime(createStorage());
  const normalized = rt.__normalizeStateShape({
    ...rt.window.INIT_STATE,
    supports: [null, { name: "有効なサポート" }],
    enhancements: [null, { name: "有効な強化" }]
  });
  assert.equal(normalized.supports.map((s) => s.name).join(","), "有効なサポート");
  assert.equal(normalized.enhancements.map((e) => e.name).join(","), "有効な強化");
});

test("アカウントゲートに退避記録から復旧する入口がある", () => {
  assert.match(accountsUiSource, /バックアップから復旧/, "ゲートに復旧見出しがある");
  assert.match(accountsUiSource, /listBackups/, "ゲートが退避記録を読む");
  assert.match(accountsUiSource, /restoreBackup/, "ゲートが退避記録を戻せる");
});

test("旧保存キーを削除するコード経路は存在しない", () => {
  assert.doesNotMatch(stateSource, /removeItem\(\s*STORAGE_KEY\s*\)/, "state.js が旧キーを削除しない");
  assert.doesNotMatch(sectionsSource, /removeItem\(/, "設定UI が localStorage を直接操作しない");
  assert.match(stateSource, /LEGACY_BACKUP_PREFIX = `\$\{STORAGE_KEY\}\.backup\.`/, "バックアップキーが旧キー由来と分かる形で定義されている");
  assert.match(sectionsSource, /window\.LBT_accounts\?\.resetActive\?\.\(\)/, "完全削除は現アカウントのみを対象とする");
});

test("useAppState は旧キーでなくアクティブアカウントを読み書きする", () => {
  assert.match(stateSource, /window\.LBT_accounts\?\.loadActive\?\.\(\)/);
  assert.match(stateSource, /window\.LBT_accounts\?\.saveActiveAsync\?\.\(/, "通常保存はアカウント単位の非同期ロック経由");
  assert.match(stateSource, /window\.LBT_accounts\?\.saveActive\?\.\(/, "離脱時は同期フラッシュを使う");
  assert.match(stateSource, /function withAccountWriteLockAsync/);
  assert.match(stateSource, /lbt-account-save:\$\{id\}/);
  assert.match(stateSource, /__LBT_BOOT_ACCOUNT_ID/, "保存は起動時のアカウントIDへ束縛される");
  assert.match(stateSource, /getActiveId: getActiveAccountId/);
  assert.doesNotMatch(stateSource, /localStorage\.getItem\(STORAGE_KEY\)/, "旧キーの直接読み込みが残っていない");
  assert.doesNotMatch(stateSource, /localStorage\.setItem\(STORAGE_KEY/, "旧キーの直接書き込みが残っていない");
});


/* ---------------------------------------------------------------------------
   2026-12-19 account-loss hardening regressions
--------------------------------------------------------------------------- */

test("索引が残っていても保存本体が欠落しているアカウントへ初期状態を新規保存しない", () => {
  const id = "acc-missing-body";
  const storage = createStorage({
    [INDEX_KEY]: JSON.stringify({ version: 1, accounts: [{ id, name: "欠落", purpose: "", createdAt: 1, updatedAt: 1 }] }),
    [ACTIVE_KEY]: id
  });
  const accounts = loadAccounts(storage);
  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "空で上書き" }, id), false);
  assert.equal(storage.getItem(ACCOUNT_PREFIX + id), null);
});

test("通常保存は退避に失敗した場合に唯一の本体を上書きしない", () => {
  const id = "acc-backup-failure";
  const original = JSON.stringify({ schemaVersion: 5, charName: "保持すべき原本" });
  const storage = createStorage({
    [INDEX_KEY]: JSON.stringify({ version: 1, accounts: [{ id, name: "保持", purpose: "", createdAt: 1, updatedAt: 1 }] }),
    [ACTIVE_KEY]: id,
    [ACCOUNT_PREFIX + id]: original
  });
  const setItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (String(key).startsWith(ACCOUNT_PREFIX + id + ".backup.")) throw new Error("QuotaExceededError");
    return setItem(key, value);
  };
  const accounts = loadAccounts(storage);
  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "上書き禁止" }, id), false);
  assert.equal(storage.getItem(ACCOUNT_PREFIX + id), original);
});

test("作業入力RESETは所持・通帳・抽選記録・お気に入り・履歴を保持する", () => {
  const rt = loadRuntime(createStorage());
  const seed = JSON.parse(JSON.stringify(rt.window.INIT_STATE));
  seed.charName = "消去対象";
  seed.roster.personas = [{ uid: "p1", no: 1, mode: "n" }];
  seed.roster.egos = [{ uid: "e1", no: 1 }];
  seed.tickets = [{ id: "ticket-1", count: 2 }];
  seed.results = [{ id: "result-1", name: "抽選結果" }];
  seed.entries = [{ id: "ledger-1", amount: 100 }];
  seed.draws = [{ id: "draw-1", records: [] }];
  seed.appliedDrawBatchIds = ["batch-1"];
  seed.inventory = [{ uid: "inventory-1", itemId: "heal-bandage", quantity: 3 }];
  seed.initialItems = ["initial-1"];
  seed.customItems = [{ id: "custom-1", name: "検証用カスタムアイテム", category: "その他" }];
  seed.gachaLog = [{ id: "gacha-1" }];
  seed.favorites = ["persona:1"];
  seed.historyRecent = ["n:1"];
  const normalizedSeed = rt.__normalizeStateShape(seed);
  // Pending free-text candidates are intentionally discarded on load. Inject one only
  // after normalization to model a candidate created during the current live session.
  normalizedSeed.selfStatusCandidates = seed.selfStatusCandidates;
  const result = rt.window.appReducer(normalizedSeed, { type: "RESET" });
  assert.equal(result.charName, "");
  for (const key of ["roster", "tickets", "results", "entries", "draws",
    "appliedDrawBatchIds", "inventory", "initialItems", "customItems",
    "gachaLog", "favorites", "historyRecent"]) {
    assert.equal(JSON.stringify(result[key]), JSON.stringify(normalizedSeed[key]), key + " must survive");
  }
});

test("明示的な作業入力クリア用バックアップは保存前の状態を復旧一覧へ残す", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const { activeId } = accounts.list();
  const before = { schemaVersion: 5, charName: "クリア前のキャラクター", roster: { personas: [{ no: 9, mode: "n" }] } };
  assert.equal(accounts.backupActive(before, activeId), true);
  const record = accounts.listBackups().find((entry) => entry.kind === "accountBackup" && entry.charName === before.charName);
  assert.ok(record);
  assert.equal(accounts.restoreBackup(record.key).accountId, activeId);
  assert.equal(accounts.loadActive().charName, before.charName);
});

test("クラウド復元後に保存世代を再取得すれば同じタブからの編集を保存できる", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyStateJson() });
  const accounts = loadAccounts(storage);
  const { activeId } = accounts.list();
  accounts.loadActive();
  storage.setItem("lbt_epoch_account_" + activeId, "restored-epoch");
  storage.setItem("lbt_revision_account_" + activeId, "17");
  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "古い画面" }, activeId), false);
  assert.equal(accounts.rebaseAfterRestore(activeId), true);
  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "復元後の編集" }, activeId), true);
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + activeId)).charName, "復元後の編集");
});

test("削除のロールバック失敗時はごみ箱コピーを残し、復旧一覧から戻せる", () => {
  const storage = createStorage();
  const accounts = loadAccounts(storage);
  const first = accounts.create("削除対象", "");
  const second = accounts.create("残す対象", "");
  assert.ok(first && second);
  const original = { schemaVersion: 5, charName: "唯一の残存コピー" };
  assert.equal(accounts.saveActive(original, first.id), true);
  assert.equal(accounts.switch(first.id), true);

  const setItem = storage.setItem.bind(storage);
  let failPrimaryRollback = false;
  storage.setItem = (key, value) => {
    if (key === "lbt_account_trash") {
      failPrimaryRollback = true;
      throw new Error("QuotaExceededError: trash metadata");
    }
    if (failPrimaryRollback && key === ACCOUNT_PREFIX + first.id) {
      throw new Error("QuotaExceededError: primary rollback");
    }
    return setItem(key, value);
  };

  assert.equal(accounts.delete(first.id), false);
  const trashKey = "lbt_account_trash_" + first.id;
  const envelope = storage.getItem(trashKey);
  assert.ok(envelope, "the only surviving trash copy must not be deleted");
  assert.equal(JSON.parse(envelope).state, JSON.stringify(original));
  assert.ok(accounts.listBackups().some((entry) => entry.kind === "accountTrash" && entry.accountId === first.id));

  storage.setItem = setItem;
  const restored = accounts.restoreBackup(trashKey);
  assert.equal(restored.accountId, first.id);
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + first.id)).charName, original.charName);
});


test("アカウント切替とクラウド復元は前アカウントのUndo/Redo履歴を破棄する", () => {
  assert.match(stateSource, /historyRef\.current = \{ past: \[\], future: \[\] \}/);
  assert.match(stateSource, /sealsRef\.current = \[\]/);
  assert.match(appSource, /resetHistory\(\);[\s\S]*?dispatch\(\{ type: "RELOAD_ACCOUNT" \}\)/);
  assert.match(appSource, /rebaseAfterRestore\?\.\(id\)/);
});

test("作業状態クリアの確認文・操作は所持データ保持と事前バックアップを保証する", () => {
  assert.match(sectionsSource, /所持人格\/E\.G\.O\/精神、所持品、購入・収支記録、抽選記録、お気に入り、履歴は保持されます/);
  assert.match(sectionsSource, /backupActive\?\.\(state/);
  assert.match(sectionsSource, /作業前バックアップを作成できなかったため、クリアを中止しました/);
  assert.match(appSource, /label: "作業入力をクリア"/);
  assert.match(appSource, /作業前バックアップを作成できなかったため、クリアを中止しました/);
});


test("別タブが古いアカウント状態を保存しようとしても新しい本体を上書きしない", () => {
  const id = "acc-two-tabs";
  const original = JSON.stringify({ schemaVersion: 5, charName: "共有中の状態" });
  const storage = createStorage({
    [INDEX_KEY]: JSON.stringify({ version: 1, accounts: [{ id, name: "共有", purpose: "", createdAt: 1, updatedAt: 1 }] }),
    [ACTIVE_KEY]: id,
    [ACCOUNT_PREFIX + id]: original
  });
  const tabA = loadAccounts(storage);
  const tabB = loadAccounts(storage);
  assert.equal(tabA.getActiveId(), id);
  assert.equal(tabB.getActiveId(), id);
  assert.equal(tabA.loadActive().charName, "共有中の状態");
  assert.equal(tabB.loadActive().charName, "共有中の状態");

  assert.equal(tabA.saveActive({ schemaVersion: 5, charName: "タブAの新しい編集" }, id), true);
  assert.equal(tabB.saveActive({ schemaVersion: 5, charName: "タブBの古い編集" }, id), false);
  assert.equal(JSON.parse(storage.getItem(ACCOUNT_PREFIX + id)).charName, "タブAの新しい編集");
});

test("アカウント索引の変更操作は共通Web Lockに集約される", () => {
  assert.match(stateSource, /locks\.request\("lbt-accounts-index"/);
  assert.match(stateSource, /function createAccountAsync/);
  assert.match(stateSource, /function updateAccountAsync/);
  assert.match(stateSource, /function switchAccountAsync/);
  assert.match(stateSource, /lbt_accounts_index_write_lock/);
  assert.match(accountsUiSource, /createAsync/);
  assert.match(accountsUiSource, /updateAsync/);
  assert.match(accountsUiSource, /switchAsync/);
});

test("バックアップからの復旧は非同期ロックで確保した同じ新規IDへ書き込む", () => {
  assert.match(stateSource, /function restoreBackupRecord\(key, targetIdOverride = null\)/);
  assert.match(stateSource, /restoreBackupRecord\(key, id\)/);
});


test("作業入力RESETは所持・収支記録・抽選記録・お気に入り・履歴を保持する", () => {
  const rt = loadRuntime(createStorage());
  const seed = JSON.parse(JSON.stringify(rt.window.INIT_STATE));
  seed.charName = "消去対象";
  seed.roster.personas = [{ uid: "p1", no: 1, mode: "n" }];
  seed.roster.egos = [{ uid: "e1", no: 1 }];
  seed.tickets = [{ id: "ticket-1", count: 2 }];
  seed.results = [{ id: "result-1", name: "抽選結果" }];
  seed.entries = [{ id: "ledger-1", amount: 100 }];
  seed.draws = [{ id: "draw-1", records: [] }];
  seed.appliedDrawBatchIds = ["batch-1"];
  seed.inventory = [{ uid: "inventory-1", itemId: "heal-bandage", quantity: 3 }];
  seed.initialItems = ["initial-1"];
  seed.customItems = [{ id: "custom-1", name: "検証用カスタムアイテム", category: "その他" }];
  seed.enhancements = [{ id: "enhancement-1" }];
  seed.customStatuses = [{ id: "custom-status-1", label: "確認済み状態", initial: 0, max: 3, place: "status" }];
  seed.defaultStatuses = [{ id: "default-status-1", label: "保持確認", initial: 0, max: 3, place: "status" }];
  seed.selfStatusCandidates = [{ id: "candidate-1" }];
  seed.formulas = [{ id: "formula-1", name: "保持確認式", expr: "1+1" }];
  seed.builtinFormulasOverride = { sample: "customized" };
  seed.gachaLog = [{ id: "gacha-1" }];
  seed.favorites = ["persona:1"];
  seed.historyRecent = ["n:1"];

  const normalizedSeed = rt.__normalizeStateShape(seed);
  // Loading intentionally clears legacy candidates. This fixture models a candidate
  // created during the current live session, which RESET must retain.
  normalizedSeed.selfStatusCandidates = seed.selfStatusCandidates;
  const result = rt.window.appReducer(normalizedSeed, { type: "RESET" });
  assert.equal(result.charName, "");
  assert.equal(result.roster.personas[0].uid, "p1");
  assert.equal(result.roster.egos[0].uid, "e1");
  assert.equal(result.tickets[0].id, "ticket-1");
  assert.ok(result.results.some((row) => row.id === "result-1"), "seeded result row survives");
  assert.equal(result.results.find((row) => row.id === "result-1").name, "抽選結果");
  assert.equal(result.entries[0].id, "ledger-1");
  assert.equal(result.entries[0].amount, 100);
  assert.equal(result.draws[0].id, "draw-1");
  assert.equal(JSON.stringify(result.appliedDrawBatchIds), JSON.stringify(["batch-1"]));
  assert.equal(result.inventory[0].uid, "inventory-1");
  assert.equal(result.inventory[0].itemId, "heal-bandage");
  assert.equal(result.inventory[0].quantity, 3);
  assert.equal(result.initialItems[0], "initial-1");
  assert.equal(result.customItems[0].id, "custom-1");
  assert.equal(result.enhancements[0].id, "enhancement-1");
  assert.equal(result.customStatuses[0].id, "custom-status-1");
  assert.ok(result.defaultStatuses.some((row) => row.id === "default-status-1"));
  assert.equal(result.selfStatusCandidates[0].id, "candidate-1");
  assert.equal(result.formulas[0].id, "formula-1");
  assert.equal(result.builtinFormulasOverride.sample, "customized");
  assert.equal(result.gachaLog[0].id, "gacha-1");
  assert.equal(JSON.stringify(result.favorites), JSON.stringify(["persona:1"]));
  assert.equal(JSON.stringify(result.historyRecent), JSON.stringify(["n:1"]));
});