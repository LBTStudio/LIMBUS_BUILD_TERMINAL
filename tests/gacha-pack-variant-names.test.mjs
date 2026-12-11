import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/* ---------------------------------------------------------------------------
   P20 回帰ガード（2026-12-08 攻撃的レビュー ラウンド5で立証）:
   テーマパックの項目名は DB と表記が揺れている（「ぽんぽん派 構成員」vs
   「ぽんぽん派構成員」「ロボトミーE.G.O::狐雨」vs「ロボトミーE.G.O:狐雨」
   「E.G.O 一生シチュー：バジリスープク」= db.egos No.18）。
   完全一致照合だったため、パック抽選で支払いだけが記録され
   所持が入らない（29件実測: 空白違い8 + コロン違い15 + E.G.O 6）。
   修正: looseEntryNameKey（空白・コロン・E.G.O接頭辞を正規化）で照合し、
   E.G.O ページは db.egos に引いて E.G.O 所持へ入れる。
--------------------------------------------------------------------------- */

const DB = {
  normal_personas: [
    { no: 1, name: "黒雲会組員" },
    { no: 11, name: "ぽんぽん派構成員" },
    { no: 69, name: "ロボトミーE.G.O:狐雨" }
  ],
  tokui_personas: [{ no: 10, name: "ラ・マンチャランド理髪師" }],
  egos: [{ no: 18, rank: "TETH", name: "一生シチュー：バジリスープク", shards: 150 }],
  items: []
};
const window = { DB, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
const context = { window, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
context.globalThis = context;
vm.createContext(context);
for (const f of ["js/ledger-provenance.js", "js/gacha.js", "js/state.js"]) {
  vm.runInContext(readFileSync(new URL("../" + f, import.meta.url), "utf8"), context, { filename: f });
}
const reducer = context.window.appReducer;
const freshState = () => context.window.LBT_normalizeStateShape({
  roster: { personas: [], egos: [], supports: [], spirits: [] }, results: [], entries: [], inventory: []
});

const packBatch = (hash, entryName, opts = {}) => ({
  schemaVersion: 1,
  ruleset: "core",
  kind: "themePack",
  count: 1,
  pack: "テストパック",
  commit: hash,
  batchHash: hash,
  records: [{
    index: 0,
    kind: "themePack",
    method: "currency",
    pack: "テストパック",
    item: { kind: "themePack", name: entryName, book: "core", page: 1, no: 1 },
    /* 初期所持LP（30）で2回引ける額（重複テスト用）。未知項目の支出明細
       検証にも lp>0 が必要。 */
    cost: { lp: 10, shards: 0 },
    duplicate: Boolean(opts.duplicate),
    grantedShards: opts.duplicate ? 50 : 0
  }]
});

test("パック項目の空白表記ゆれ（ぽんぽん派 構成員）は DB 人格へ解決される", () => {
  const applied = reducer(freshState(), {
    type: "APPLY_DRAW_BATCH",
    resultId: "res-initial",
    batch: packBatch("p20-space", "ぽんぽん派 構成員")
  });
  assert.equal(applied.roster.personas.length, 1, "所持へ入る（旧実装では支払いだけだった）");
  assert.equal(applied.roster.personas[0].no, 11);
  assert.equal(applied.roster.personas[0].mode, "n");
  assert.equal(applied.entries.filter((e) => e.kind === "expense").length, 0, "支出の二重計上がない（所持追加が費用を持つ）");
});

test("パック項目のコロン表記ゆれ（ロボトミーE.G.O::狐雨）は DB 人格へ解決される", () => {
  const applied = reducer(freshState(), {
    type: "APPLY_DRAW_BATCH",
    resultId: "res-initial",
    batch: packBatch("p20-colon", "ロボトミーE.G.O::狐雨")
  });
  assert.equal(applied.roster.personas.length, 1);
  assert.equal(applied.roster.personas[0].no, 69);
  assert.equal(applied.entries.filter((e) => e.kind === "expense").length, 0);
});

test("パック項目の E.G.O ページ（E.G.O 一生シチュー：バジリスープク）は db.egos へ解決される", () => {
  const applied = reducer(freshState(), {
    type: "APPLY_DRAW_BATCH",
    resultId: "res-initial",
    batch: packBatch("p20-ego", "E.G.O 一生シチュー：バジリスープク")
  });
  assert.equal(applied.roster.egos.length, 1, "E.G.O 所持へ入る（旧実装では支払いだけだった）");
  assert.equal(applied.roster.egos[0].no, 18);
  assert.equal(applied.roster.egos[0].rank, "TETH");
  assert.equal(applied.entries.filter((e) => e.kind === "expense").length, 0);
});

test("重複フラグは表記ゆれを潰して所持名と照合される（stale-duplicate-state を防ぐ）", () => {
  let s = freshState();
  s = reducer(s, { type: "APPLY_DRAW_BATCH", resultId: "res-initial", batch: packBatch("p20-first", "ロボトミーE.G.O::狐雨") });
  assert.equal(s.roster.personas.length, 1, "前提: 狐雨（No.69）を所持");

  const applied = reducer(s, {
    type: "APPLY_DRAW_BATCH",
    resultId: "res-initial",
    batch: packBatch("p20-dup", "ロボトミーE.G.O::狐雨", { duplicate: true })
  });
  assert.equal(applied.roster.personas.filter((p) => String(p.no) === "69").length, 1, "所持が増殖しない");
  assert.equal(applied.entries.some((e) => e.kind === "expense" && e.name.includes("重複")), true, "重複支出が記録される");
  const initial = s.results.find((r) => r.id === "res-initial");
  const after = applied.results.find((r) => r.id === "res-initial");
  assert.equal((after?.income?.shards || 0) - (initial?.income?.shards || 0), 50, "欠片50の補償が入る");
});

test("所持へ解決できない未所持のパック報酬は消費前に取引を拒否する", () => {
  const before = freshState();
  const transaction = {
    type: "APPLY_DRAW_BATCH",
    resultId: "res-initial",
    batch: packBatch("p20-unknown", "存在しない専用人格"),
    ticketSpend: { kind: "pack", pack: "テストパック", count: 1 }
  };
  const validation = context.window.LBT_validateDrawBatchApplication(before, transaction);
  assert.equal(validation.ok, false);
  assert.equal(validation.reason, "unresolved-theme-pack-item");
  const after = reducer(before, transaction);
  assert.strictEqual(after, before, "報酬を所持へ入れられない取引は丸ごと拒否する");
  assert.equal(after.roster.personas.length, 0);
  assert.equal(after.entries.length, 0, "チケット・LPの支出を残さない");
});
