import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/* ---------------------------------------------------------------------------
   未付与抽選の検出（drawOwnershipGaps）と復元（REPAIR_DRAW_OWNERSHIP）。
   2026-12-08以前の不具合（表記ゆれ項目が所持へ入らず支払いだけが残る）で
   喪失した抽選を、封緘済み証明（draws）から見つけて明示復元できるようにする。
   - 重複変換（duplicate）は欠片50の補償が効いているので候補にしない
   - themePack 以外のレコードは番号ベースで付与されていたので候補にしない
   - reducer 側で gaps を再計算して突き合わせる（偽の追加を弾く）
   - 復元で所持が入るので gaps が空になり、2回目は no-op（冪等）
--------------------------------------------------------------------------- */

const DB = {
  normal_personas: [
    { no: 9, name: "薬指点描派スチューデント" },
    { no: 120, name: "薬指点描派 スチューデントB" }
  ],
  tokui_personas: [],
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
const gapsOf = (state) => context.window.LBT_drawOwnershipGaps(state);

const baseState = () => context.window.LBT_normalizeStateShape({
  roster: { personas: [], egos: [], supports: [], spirits: [] }, results: [], entries: [], inventory: []
});

const packBatch = (hash, records) => ({
  schemaVersion: 1,
  ruleset: "core-ticket",
  kind: "themePack",
  count: records.length,
  pack: "指切りげんまん",
  commit: hash,
  batchHash: hash,
  records: records.map((r, i) => ({
    index: i,
    kind: "themePack",
    method: "ticket",
    pack: "指切りげんまん",
    item: { kind: "themePack", name: r.name, book: "core", page: 113, no: r.no },
    cost: { lp: 0, shards: 0 },
    duplicate: !!r.dup,
    grantedShards: r.dup ? 50 : 0
  }))
});

test("未付与の表記ゆれ項目が gaps に上がり、復元で所持と明細が入る", () => {
  let state = baseState();
  state = { ...state, draws: [packBatch("rep-1", [{ name: "薬指点描派 スチューデント", no: 7 }])] };
  const gaps = gapsOf(state);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].type, "persona");
  assert.equal(String(gaps[0].no), "9");
  assert.equal(gaps[0].mode, "n");

  const repaired = reducer(state, {
    type: "REPAIR_DRAW_OWNERSHIP",
    adds: gaps.map((gap) => ({ type: gap.type, no: gap.no, mode: gap.mode, rank: gap.rank }))
  });
  assert.equal(repaired.roster.personas.length, 1);
  assert.equal(String(repaired.roster.personas[0].no), "9");
  const grant = repaired.entries.find((e) => e.kind === "persona");
  assert.ok(grant, "復元は通帳に明細を1行立てる");
  assert.equal(grant.cost.lp, 0, "復元で費用を請求しない");
  assert.equal(gapsOf(repaired).length, 0, "復元後は候補が空になる");
  const again = reducer(repaired, {
    type: "REPAIR_DRAW_OWNERSHIP",
    adds: gaps.map((gap) => ({ type: gap.type, no: gap.no, mode: gap.mode, rank: gap.rank }))
  });
  assert.equal(again.roster.personas.length, 1, "2回目は no-op（冪等）");
});

test("重複変換レコードと themePack 以外は候補にしない", () => {
  let state = baseState();
  state = { ...state, draws: [packBatch("rep-2", [
    { name: "薬指点描派 スチューデント", no: 7, dup: true },
    { name: "薬指点描派 スチューデントB", no: 8 }
  ])] };
  state = { ...state, roster: { ...state.roster, personas: [{ uid: "pr-seed-9", no: 9, mode: "n", equipped: false, syncRank: null, syncMax: false, notes: "" }] } };
  const gaps = gapsOf(state);
  assert.equal(gaps.length, 1, "重複（no=9）は補償済みとして除外し、未所持の no=120 だけが候補");
  assert.equal(String(gaps[0].no), "120");

  const personaRoute = reducer(baseState(), {
    type: "APPLY_DRAW_BATCH", resultId: null,
    batch: { schemaVersion: 1, ruleset: "core", kind: "persona", count: 1, commit: "rep-3", batchHash: "rep-3",
      records: [{ index: 0, kind: "persona", method: "ticket", cost: { lp: 0, shards: 0 }, item: { kind: "persona", no: 9 } }] }
  });
  assert.equal(gapsOf(personaRoute).length, 0, "人格抽出のレコードは番号ベースで付与されるため候補にしない");
});

test("reducer は gaps に無い追加を弾く（偽の所持増殖を防ぐ）", () => {
  let state = baseState();
  state = { ...state, draws: [packBatch("rep-4", [{ name: "薬指点描派 スチューデント", no: 7 }])] };
  const forged = reducer(state, {
    type: "REPAIR_DRAW_OWNERSHIP",
    adds: [{ type: "persona", no: 120, mode: "n" }]
  });
  assert.equal(forged.roster.personas.length, 0, "gaps に無い項目の復元要求は無視される");
});
