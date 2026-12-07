import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/* ---------------------------------------------------------------------------
   blocker 回帰ガード（2026-12-08 攻撃的レビュー2で立証）:
   選択チケット（choice）・パックチケット（pack）での初回人格取得時に、
   対象チケットに加えて初期作成用人格チケットまで重ねて消費されていた。

   旧判定: skip = ticketSpend?.kind === "persona" || 通貨>0
   → choice/pack チケット（kind≠persona かつ cost 0）はどちらにも当たらず
     二重消費になる。修正後は「チケット払いなら何であれ skip」。
   通貨払い（cost 0 の無料初回を含む）は初期チケットを消費する仕様を維持
   （tests/tickets.test.mjs「人格チケット以外で初回人格を取得した場合は
   初期チケットを消費する」）。
--------------------------------------------------------------------------- */

const DB = { normal_personas: [{ no: 1, name: "黒雲会組員" }], tokui_personas: [{ no: 1, name: "特異人格テスト" }], egos: [], items: [] };
const window = { DB, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
const context = { window, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
context.globalThis = context;
vm.createContext(context);
for (const f of ["js/ledger-provenance.js", "js/state.js"]) {
  vm.runInContext(readFileSync(new URL("../" + f, import.meta.url), "utf8"), context, { filename: f });
}
const reducer = context.window.appReducer;
const ticketBalance = (s) => context.window.LBT_computeTicketBalance(s.results, s.entries);
const freshState = () => context.window.LBT_normalizeStateShape({
  roster: { personas: [], egos: [], supports: [], spirits: [] }, results: [], entries: [], inventory: []
});

const batch = (method, kind) => ({
  schemaVersion: 1,
  ruleset: method === "ticket" ? "core-ticket" : "core",
  kind,
  count: 1,
  commit: `initial-${method}-${kind}-commit`,
  batchHash: `initial-${method}-${kind}-hash`,
  records: [{
    index: 0,
    kind,
    method,
    item: { kind: kind === "ego" ? "ego" : "persona", mode: kind === "special" ? "t" : undefined, no: 1, name: kind === "ego" ? "E.G.O" : "黒雲会組員" },
    cost: { lp: 0, shards: 0 },
    duplicate: false,
    grantedShards: 0
  }]
});

test("選択チケット（choice）での初回取得は選択チケット1枚だけを消費する", () => {
  // 初期チケット1枚＋選択チケット1枚を持つ状態
  let s = freshState();
  s = reducer(s, { type: "GRANT_TICKET", kind: "choice", count: 1, resultId: "res-initial" });
  assert.equal(ticketBalance(s).choice, 1, "前提: 選択チケット1枚");
  assert.equal(ticketBalance(s).persona, 1, "前提: 初期チケット1枚");

  const applied = reducer(s, {
    type: "APPLY_DRAW_BATCH",
    resultId: "res-initial",
    batch: batch("ticket", "persona"),
    ticketSpend: { kind: "choice", count: 1 }
  });
  assert.equal(ticketBalance(applied).choice, 0, "選択チケットが1枚消える");
  assert.equal(ticketBalance(applied).persona, 1, "初期チケットは重ねて消えない（旧実装ではここが0になった）");
  assert.equal(applied.roster.personas.length, 1, "人格は所持へ入る");
});

test("通貨払い（cost 0 の無料初回）では初期チケットを消費する（仕様維持）", () => {
  const s = freshState();
  assert.equal(ticketBalance(s).persona, 1, "前提: 初期チケット1枚");
  const applied = reducer(s, {
    type: "APPLY_DRAW_BATCH",
    resultId: "res-initial",
    batch: batch("draw", "persona")
  });
  assert.equal(ticketBalance(applied).persona, 0, "通貨払い（無料含む）では初期チケットを消費する");
});

test("人格抽出チケット払いでは初期チケットを重ねて消費しない（仕様維持）", () => {
  const applied = reducer(freshState(), {
    type: "APPLY_DRAW_BATCH",
    resultId: "res-initial",
    batch: batch("ticket", "persona"),
    ticketSpend: { kind: "persona", count: 1 }
  });
  assert.equal(ticketBalance(applied).persona, 0, "persona チケット払いで1枚消費（初期分を兼ねる）");
  assert.equal(applied.roster.personas.length, 1);
});
