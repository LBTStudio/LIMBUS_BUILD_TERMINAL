import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/* ---------------------------------------------------------------------------
   暗号化保全の回帰ガード（2026-12-08 攻撃的レビュー P18 の解消）:
   - クラウドへ送るペイロードは復旧キーから導出した AES-256-GCM で封緘する
   - 封筒はサーバ検証（format=lbt-account-backup / entries 許可キー / 12MB）に適合する
   - 封筒には平文指紋（plainHash）を同梱し、復号時に改変を検出する
   - 旧形式（平文 lbt-account-backup）はそのまま通す（既存バックアップ互換）
   - crypto.subtle / CompressionStream が無い環境では従来どおり平文で送る
--------------------------------------------------------------------------- */

const SOURCE = readFileSync(new URL("../js/cloud-backup.js", import.meta.url), "utf8");

function loadModule({ withCrypto = true } = {}) {
  const storage = new Map();
  const noop = () => {};
  const localStorage = {
    getItem: (k) => storage.get(k) ?? null,
    setItem: (k, v) => storage.set(String(k), String(v)),
    removeItem: (k) => storage.delete(String(k)),
    key: (i) => [...storage.keys()][i] ?? null,
    get length() { return storage.size; }
  };
  const testSetTimeout = (...args) => {
    const timer = setTimeout(...args);
    timer?.unref?.();
    return timer;
  };
  const window = {
    console, localStorage,
    addEventListener: noop, removeEventListener: noop, dispatchEvent: noop,
    confirm: () => true, location: { reload: noop },
    setTimeout: testSetTimeout, clearTimeout,
    crypto: withCrypto ? globalThis.crypto : undefined,
    URL, TextEncoder, TextDecoder, Blob, Response, atob, btoa,
    CompressionStream: withCrypto ? globalThis.CompressionStream : undefined,
    DecompressionStream: withCrypto ? globalThis.DecompressionStream : undefined
  };
  window.window = window;
  const context = { window, console, localStorage, ...window };
  context.globalThis = context;
  vm.createContext(context);
  // seal/open/hash は IIFE 内の非公開関数。LBTCloudBackup の代入位置に割り込んで露出する。
  const instrumented = SOURCE.replace(
    "window.LBTCloudBackup = {",
    "window.__seal = sealPayloadForCloud; window.__open = openSealedBackup; window.__hash = hashSnapshot;\nwindow.LBTCloudBackup = {"
  );
  vm.runInContext(instrumented, context, { filename: "cloud-backup.js" });
  return { api: context.window.LBTCloudBackup, storage, seal: context.window.__seal, open: context.window.__open, hash: context.window.__hash, storageMap: storage };
}

const KEY = "LBT1-abcdefghijklmnopqrstuvwxyz012345";
const payload = (name) => ({
  format: "lbt-account-backup", version: 1, capturedAt: "2026-12-08T00:00:00Z",
  entries: [{ key: "lbt_v46_state", value: JSON.stringify({ charName: name, hp: "105" }) }]
});

test("封緘ペイロードはサーバ検証の形に適合し、平文を含まない", async () => {
  const { seal } = loadModule();
  const sealed = await seal(payload("暗号化実験"), KEY);
  assert.equal(sealed.format, "lbt-account-backup");
  assert.equal(sealed.version, 1);
  assert.equal(sealed.encrypted, true);
  assert.equal(sealed.entries.length, 1);
  assert.equal(sealed.entries[0].key, "lbt_v46_state.backup.encrypted");
  const blob = JSON.parse(sealed.entries[0].value);
  assert.equal(blob.v, 1);
  assert.equal(blob.cipher, "AES-256-GCM");
  // 平文の charName が封筒のどこにも出ない
  assert.equal(JSON.stringify(sealed).includes("暗号化実験"), false);
});

test("封緘→復号の往復で内容が復元される", async () => {
  const { seal, open } = loadModule();
  const original = payload("往復実験");
  const sealed = await seal(original, KEY);
  const opened = await open(sealed, KEY);
  // vm 領土の違いでプロトタイプが異なるため、JSON 文字列で比較する。
  assert.equal(JSON.stringify(opened), JSON.stringify(original));
});

test("改変した封筒は指紋不一致で拒否される（fail-closed）", async () => {
  const { seal, open } = loadModule();
  const sealed = await seal(payload("改変実験"), KEY);
  const blob = JSON.parse(sealed.entries[0].value);
  // 暗号文の末尾ビットを差し替える（base64 の末尾はパディング ビットのこともあるため、
  // GCM 認証タグと平文指紋のどちらで検出されてもよい。どちらも fail-closed）。
  const flipped = blob.data.slice(0, -2) + (blob.data.endsWith("AA") ? "AB" : "AA");
  const tampered = JSON.parse(JSON.stringify(sealed));
  tampered.entries[0].value = JSON.stringify({ ...blob, data: flipped });
  await assert.rejects(() => open(tampered, KEY), /復号できませんでした|指紋と一致しません/);
  // 指紋だけ書き換えた場合も拒否される
  const tampered2 = JSON.parse(JSON.stringify(sealed));
  const blob2 = JSON.parse(tampered2.entries[0].value);
  tampered2.entries[0].value = JSON.stringify({ ...blob2, plainHash: "0".repeat(64) });
  await assert.rejects(() => open(tampered2, KEY), /復号できませんでした|指紋と一致しません/);
});

test("誤った復旧キーでは復号に失敗する", async () => {
  const { seal, open } = loadModule();
  const sealed = await seal(payload("キー実験"), KEY);
  await assert.rejects(async () => {
    try {
      await open(sealed, "LBT1-zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz");
    } catch (error) {
      // メッセージの文字化け（CP932出力）に左右されないよう、失敗の種類だけを見る。
      assert.match(String(error?.message || ""), /復号|キー/);
      throw error;
    }
  });
});

test("旧形式（平文バックアップ）はそのまま通る（既存互換）", async () => {
  const { open } = loadModule();
  const legacy = payload("旧形式");
  const opened = await open(legacy, KEY);
  assert.deepEqual(opened, legacy);
});

test("crypto.subtle が無い環境では平文のまま送る（現行動作の維持）", async () => {
  const { seal } = loadModule({ withCrypto: false });
  const original = payload("環境なし");
  const sealed = await seal(original, KEY);
  assert.deepEqual(sealed, original, "封緘されず平文のまま");
});

test("平文指紋は hashSnapshot と同一の計算で一致する", async () => {
  const { seal, hash } = loadModule();
  const original = payload("指紋実験");
  const sealed = await seal(original, KEY);
  const blob = JSON.parse(sealed.entries[0].value);
  assert.equal(blob.plainHash, await hash(original));
});
