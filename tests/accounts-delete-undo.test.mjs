import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/* ---------------------------------------------------------------------------
   アカウント削除Undoの回帰ガード（2026-12-08）:
   - 削除は本体を lbt_account_trash_<id> へ退避するソフト削除に変わり、
     直近1件だけ元に戻せる
   - 元に戻すと索引（元の位置）・本体・アイコンが復帰する
   - 新しい削除のたびに前のごみ箱は完全削除される（保持1件）
   - 索引復旧（recoverAccountsFromStorage）はごみ箱キーを走査しない
--------------------------------------------------------------------------- */

const DB = { normal_personas: [{ no: 1, name: "黒雲会組員" }], tokui_personas: [], egos: [], items: [] };

function loadState() {
  const storage = new Map();
  const storageApi = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(String(k), String(v)),
    removeItem: (k) => storage.delete(String(k)),
    key: (i) => [...storage.keys()][i] ?? null,
    get length() { return storage.size; }
  };
  const window = { DB, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout, localStorage: storageApi };
  window.globalThis = window;
  const context = { window, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout, Blob, localStorage: storageApi };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL("../js/core.js", import.meta.url), "utf8"), context, { filename: "core.js" });
  vm.runInContext(readFileSync(new URL("../js/state.js", import.meta.url), "utf8"), context, { filename: "state.js" });
  return { accounts: context.window.LBT_accounts, storage, reducer: context.window.appReducer, normalize: context.window.LBT_normalizeStateShape };
}

test("削除はソフト削除になり、直近1件だけ元に戻せる", () => {
  const { accounts, storage } = loadState();
  const a = accounts.create("アカウントA", "本番");
  const b = accounts.create("アカウントB", "");
  assert.ok(a && b, "前提: 2アカウント作成");
  // A に状態を保存してから削除する
  assert.equal(accounts.saveActive({ charName: "Aのキャラ" }, a.id), true, "前提: Aへ保存");
  assert.equal(accounts.switch(a.id), true, "前提: Aをアクティブ化");

  assert.equal(accounts.delete(a.id), true, "削除できる");
  assert.equal(accounts.list().accounts.some((e) => e.id === a.id), false, "一覧から消える");
  assert.equal(storage.has("lbt_account_" + a.id), false, "本体キーは退避される");
  assert.equal(storage.has("lbt_account_trash_" + a.id), true, "ごみ箱に本体がある");
  const trash = accounts.getTrash();
  assert.equal(trash?.id, a.id, "ごみ箱メタが対象を指す");
  assert.equal(trash?.name, "アカウントA");

  // Undo
  assert.equal(accounts.undoDelete(), true, "元に戻せる");
  const restored = accounts.list().accounts.find((e) => e.id === a.id);
  assert.ok(restored, "一覧に戻る");
  assert.equal(restored.name, "アカウントA", "名前が保持される");
  const blob = JSON.parse(storage.get("lbt_account_" + a.id) || "{}");
  assert.equal(blob.charName, "Aのキャラ", "本体データが復帰する");
  assert.equal(accounts.getTrash(), null, "ごみ箱は空になる");
  assert.equal(accounts.undoDelete(), false, "ごみ箱が空のときのUndoは失敗する");
});

test("新しい削除のたびに前のごみ箱は完全削除される（保持1件）", () => {
  const { accounts, storage } = loadState();
  const a = accounts.create("アカウントA", "");
  const b = accounts.create("アカウントB", "");
  const c = accounts.create("アカウントC", "");
  assert.ok(a && b && c, "前提: 3アカウント");
  assert.equal(accounts.delete(a.id), true, "Aを削除");
  assert.equal(accounts.getTrash()?.id, a.id);
  assert.equal(accounts.delete(b.id), true, "Bを削除（前のごみ箱Aは完全削除される）");
  assert.equal(accounts.getTrash()?.id, b.id, "ごみ箱はBを指す");
  assert.equal(storage.has("lbt_account_trash_" + a.id), false, "Aのごみ箱本体は消えている");
  assert.equal(storage.has("lbt_account_" + a.id), false, "Aのデータは復元できない");
  // 残るのは C のみ（Bはごみ箱、Aは完全削除）。vm領土差を避けるため文字列で比較。
  assert.equal(accounts.list().accounts.map((e) => e.id).join(","), c.id, "A以外の表示は C のみ");
  assert.equal(accounts.undoDelete(), true, "Bだけ元に戻せる");
  assert.ok(accounts.list().accounts.some((e) => e.id === b.id), "Bが戻る");
});

test("索引が壊れても削除済みのごみ箱は一覧に蘇らない", () => {
  const { accounts, storage } = loadState();
  const a = accounts.create("アカウントA", "");
  const b = accounts.create("アカウントB", "");
  assert.ok(a && b);
  assert.equal(accounts.delete(a.id), true, "Aを削除");
  // 索引を破壊する（本体走査による復旧が走る状態）
  storage.set("lbt_accounts_index", "{not json");
  const list = accounts.list();
  assert.equal(list.accounts.some((e) => e.id === a.id), false, "削除済みAは蘇らない");
  assert.ok(list.accounts.some((e) => e.id === b.id), "Bは残る");
});

test("削除したアカウントへの保存は拒否され、元に戻したアカウントには保存できる", () => {
  const { accounts } = loadState();
  const a = accounts.create("アカウントA", "");
  const b = accounts.create("アカウントB", "");
  assert.ok(a && b);
  assert.equal(accounts.delete(a.id), true);
  assert.equal(accounts.saveActive({ charName: "残骸" }, a.id), false, "削除済みIDへの保存は拒否");
  assert.equal(accounts.undoDelete(), true);
  assert.equal(accounts.saveActive({ charName: "戻ったキャラ" }, a.id), true, "復元後は保存できる");
  // 復元後は2件に戻るので、通常の削除も再度できる（二重のUndoは不可: 保持1件）
  assert.equal(accounts.delete(a.id), true, "通常どおり削除できる");
  assert.equal(accounts.getTrash()?.id, a.id, "ごみ箱に再び入る");
});
