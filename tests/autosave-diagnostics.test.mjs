import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stateSource = readFileSync(new URL("../js/state.js", import.meta.url), "utf8");
const LEGACY_KEY = "lbt_v46_state";
const ACCOUNT_PREFIX = "lbt_account_";

function createStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => map.has(String(key)) ? map.get(String(key)) : null,
    setItem: (key, value) => { map.set(String(key), String(value)); },
    removeItem: (key) => { map.delete(String(key)); },
    key: (index) => Array.from(map.keys())[index] ?? null,
    get length() { return map.size; },
    keys: () => Array.from(map.keys())
  };
}
function loadStateWithWindow(windowObject) {
  const context = {
    window: windowObject, console, setTimeout, clearTimeout, Blob, URL, Date, Math
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(stateSource, context);
  return context;
}
function loadAccounts(storage) {
  return loadStateWithWindow({ localStorage: storage }).window.LBT_accounts;
}
function legacyState() {
  return JSON.stringify({
    schemaVersion: 5,
    charName: "診断テスト",
    roster: { personas: [], egos: [], supports: [], spirits: [] }
  });
}

test("localStorage getter が SecurityError を返した場合、保存領域へのアクセス拒否として記録する", () => {
  const windowObject = {};
  Object.defineProperty(windowObject, "localStorage", {
    configurable: true,
    get() {
      const error = new Error("The operation is insecure.");
      error.name = "SecurityError";
      throw error;
    }
  });
  const context = loadStateWithWindow(windowObject);
  assert.equal(windowObject.LBT_accounts.storageAvailable(), false);
  assert.equal(windowObject.LBT_accounts.getStorageDiagnostic()?.code, "storage-access-denied");
  assert.equal(windowObject.LBT_accounts.getStorageDiagnostic()?.errorName, "SecurityError");
});

test("保存容量超過は revision-write-failed と根本原因の quota を分けて記録し、保存本体を保持する", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyState() });
  const accounts = loadAccounts(storage);
  const activeId = accounts.getActiveId();
  const bodyKey = ACCOUNT_PREFIX + activeId;
  const original = storage.getItem(bodyKey);
  const normalSetItem = storage.setItem.bind(storage);
  storage.setItem = (key, value) => {
    if (String(key) === "lbt_revision_account_" + activeId) {
      const error = new Error("Quota exceeded");
      error.name = "QuotaExceededError";
      throw error;
    }
    return normalSetItem(key, value);
  };

  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "上書きされない" }, activeId), false);
  const diagnostic = accounts.getStorageDiagnostic();
  assert.equal(diagnostic.code, "revision-write-failed");
  assert.equal(diagnostic.causeCode, "storage-quota-exceeded");
  assert.equal(diagnostic.errorName, "");
  assert.equal(storage.getItem(bodyKey), original);
});

test("別タブが先に保存世代を進めた場合、古いタブは上書きせず競合理由を記録する", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyState() });
  const tabA = loadAccounts(storage);
  const tabB = loadAccounts(storage);
  const activeId = tabA.getActiveId();
  tabB.getActiveId();
  const originalBody = storage.getItem(ACCOUNT_PREFIX + activeId);

  assert.equal(tabA.saveActive({ schemaVersion: 5, charName: "タブAの新しい内容" }, activeId), true);
  const afterA = storage.getItem(ACCOUNT_PREFIX + activeId);
  assert.notEqual(afterA, originalBody);
  assert.equal(tabB.saveActive({ schemaVersion: 5, charName: "古いタブBの内容" }, activeId), false);
  assert.equal(tabB.getStorageDiagnostic()?.code, "account-revision-conflict");
  assert.equal(storage.getItem(ACCOUNT_PREFIX + activeId), afterA);
});

test("保存ロック競合は一時的な理由として示し、自動再試行可能にする", async () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyState() });
  const accounts = loadAccounts(storage);
  const activeId = accounts.getActiveId();
  storage.setItem("lbt_write_lock_account_" + activeId, String(Date.now()) + "|other-tab");

  assert.equal(await accounts.saveActiveAsync({ schemaVersion: 5, charName: "競合中" }, activeId), false);
  const diagnostic = accounts.getStorageDiagnostic();
  assert.equal(diagnostic.code, "account-lock-busy");
  assert.equal(diagnostic.retryable, true);
});

test("保存領域の事前診断は一時キーを残さず、読み書き失敗を報告する", () => {
  const storage = createStorage();
  const context = loadStateWithWindow({ localStorage: storage });
  const result = context.window.LBT_storageDiagnostics.probe();
  assert.equal(result.ok, true);
  assert.equal(storage.keys().some((key) => key.startsWith("lbt_storage_probe_")), false);

  const failingStorage = createStorage();
  failingStorage.setItem = () => {
    const error = new Error("Quota exceeded");
    error.name = "QuotaExceededError";
    throw error;
  };
  const failingContext = loadStateWithWindow({ localStorage: failingStorage });
  const failed = failingContext.window.LBT_storageDiagnostics.probe();
  assert.equal(failed.ok, false);
  assert.equal(failed.diagnostic.code, "storage-quota-exceeded");
});


test("ロック情報の読み取り失敗ではロックなしと誤認せず、保存本体を変更しない", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyState() });
  const accounts = loadAccounts(storage), activeId = accounts.getActiveId();
  const bodyKey = ACCOUNT_PREFIX + activeId, lockKey = "lbt_write_lock_account_" + activeId;
  const originalBody = storage.getItem(bodyKey), normalGetItem = storage.getItem.bind(storage);
  let failOnce = true;
  storage.getItem = (key) => { if (String(key) === lockKey && failOnce) { failOnce = false; throw new Error("injected lock read failure"); } return normalGetItem(key); };
  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "lock read failure" }, activeId), false);
  assert.equal(accounts.getStorageDiagnostic()?.code, "storage-read-failed");
  assert.equal(storage.getItem(bodyKey), originalBody);
});

test("保存世代の読み取り失敗では revision 0 と誤認せず、保存本体を変更しない", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyState() });
  const accounts = loadAccounts(storage), activeId = accounts.getActiveId();
  const bodyKey = ACCOUNT_PREFIX + activeId, revisionKey = "lbt_revision_account_" + activeId;
  const originalBody = storage.getItem(bodyKey), normalGetItem = storage.getItem.bind(storage);
  let failOnce = true;
  storage.getItem = (key) => { if (String(key) === revisionKey && failOnce) { failOnce = false; throw new Error("injected revision read failure"); } return normalGetItem(key); };
  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "revision read failure" }, activeId), false);
  assert.equal(accounts.getStorageDiagnostic()?.code, "storage-read-failed");
  assert.equal(storage.getItem(bodyKey), originalBody);
});

test("保存世代キーの破損値はゼロへ丸めず、保存を停止する", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyState() });
  const accounts = loadAccounts(storage), activeId = accounts.getActiveId();
  const bodyKey = ACCOUNT_PREFIX + activeId, revisionKey = "lbt_revision_account_" + activeId;
  const originalBody = storage.getItem(bodyKey);
  storage.setItem(revisionKey, "not-a-revision");
  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "invalid revision" }, activeId), false);
  assert.equal(accounts.getStorageDiagnostic()?.code, "account-revision-invalid");
  assert.equal(storage.getItem(bodyKey), originalBody);
});

test("アカウント世代の読み取り失敗では空世代と誤認せず、保存本体を変更しない", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyState() });
  const accounts = loadAccounts(storage), activeId = accounts.getActiveId();
  const bodyKey = ACCOUNT_PREFIX + activeId, epochKey = "lbt_epoch_account_" + activeId;
  const originalBody = storage.getItem(bodyKey), normalGetItem = storage.getItem.bind(storage);
  let failOnce = true;
  storage.getItem = (key) => { if (String(key) === epochKey && failOnce) { failOnce = false; throw new Error("injected epoch read failure"); } return normalGetItem(key); };
  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "epoch read failure" }, activeId), false);
  assert.equal(accounts.getStorageDiagnostic()?.code, "storage-read-failed");
  assert.equal(storage.getItem(bodyKey), originalBody);
});


test("アカウント索引の読み取り失敗を未作成扱いせず、索引と保存本体を変更しない", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyState() });
  const accounts = loadAccounts(storage);
  const activeId = accounts.getActiveId();
  const indexKey = "lbt_accounts_index";
  const bodyKey = ACCOUNT_PREFIX + activeId;
  const originalIndex = storage.getItem(indexKey);
  const originalBody = storage.getItem(bodyKey);
  const normalGetItem = storage.getItem.bind(storage);
  let failOnce = true;
  storage.getItem = (key) => {
    if (String(key) === indexKey && failOnce) {
      failOnce = false;
      throw new Error("injected index read failure");
    }
    return normalGetItem(key);
  };

  assert.equal(accounts.saveActive({ schemaVersion: 5, charName: "index read failure" }, activeId), false);
  assert.equal(accounts.getStorageDiagnostic()?.code, "storage-read-failed");
  assert.equal(storage.getItem(indexKey), originalIndex);
  assert.equal(storage.getItem(bodyKey), originalBody);
});


test("新規アカウントID候補の読み取り失敗では既存領域へ書き込まない", () => {
  const storage = createStorage({ [LEGACY_KEY]: legacyState() });
  const accounts = loadAccounts(storage);
  const originalSetItem = storage.setItem.bind(storage);
  const bodyWrites = [];
  const originalGetItem = storage.getItem.bind(storage);
  let bodyReads = 0;
  storage.getItem = (key) => {
    if (String(key).startsWith(ACCOUNT_PREFIX)) {
      bodyReads += 1;
      if (bodyReads === 2) throw new Error("injected candidate ID read failure");
    }
    return originalGetItem(key);
  };
  storage.setItem = (key, value) => {
    if (String(key).startsWith(ACCOUNT_PREFIX)) bodyWrites.push(String(key));
    return originalSetItem(key, value);
  };

  assert.equal(accounts.create("candidate read failure", ""), null);
  assert.equal(accounts.getStorageDiagnostic()?.code, "storage-read-failed");
  assert.equal(bodyWrites.length, 0);
});
