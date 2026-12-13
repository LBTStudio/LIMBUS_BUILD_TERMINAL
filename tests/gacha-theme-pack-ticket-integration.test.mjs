import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const PACK_NAME = "テストパック";
const PERSONA_NAME = "試験人格";

function loadRuntime(entryName = PERSONA_NAME) {
  const DB = {
    normal_personas: [{ no: 77, name: PERSONA_NAME }],
    tokui_personas: [],
    egos: [],
    items: []
  };
  const window = {
    DB,
    LBT_GACHA_PACKS: {
      packs: [{
        name: PACK_NAME,
        die: 1,
        lp: 50,
        entries: [{ no: 1, name: entryName, book: "core", page: 1 }]
      }]
    },
    console,
    URL,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout
  };
  const context = { window, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
  context.globalThis = context;
  vm.createContext(context);
  for (const file of ["js/ledger-provenance.js", "js/gacha.js", "js/gacha-tickets.js", "js/state.js"]) {
    vm.runInContext(readFileSync(new URL("../" + file, import.meta.url), "utf8"), context, { filename: file });
  }
  return context;
}

function stateWithPackTicket(context, options = {}) {
  const w = context.window;
  const roster = {
    personas: options.ownedPersona ? [{
      uid: "owned-persona-77",
      no: 77,
      mode: "n",
      equipped: false
    }] : [],
    egos: [],
    supports: [],
    spirits: []
  };
  /* Reducer の確定経路へ、既存リザルトIDを持つ実状態を直接渡す。
     normalizer による移行ではなく、現在の状態からの一取引を検証する。 */
  return {
    ...JSON.parse(JSON.stringify(w.INIT_STATE)),
    roster,
    results: [{
      id: "res-theme-pack",
      name: "テーマパック報酬",
      date: "2026-12-12",
      createdAt: 1797033600000,
      updatedAt: 1797033600000,
      income: {
        lp: 0,
        shards: 0,
        tickets: { persona: 0, ego: 0, choice: 0, pack: { [PACK_NAME]: 1 } }
      },
      exchange: { lp: 0, shards: 0 },
      note: ""
    }],
    entries: [],
    inventory: [],
    draws: [],
    gachaLog: []
  };
}

function prepareTicketDraw(context, state, seed) {
  const w = context.window;
  /* UI の select が渡す実際の型はパック名 string。 */
  const out = w.LBT_gachaDraw.drawN("pack", state, {
    pay: "ticket",
    pack: PACK_NAME,
    times: 1,
    seed
  });
  assert.equal(out.hits.length, 1, "パック名から定義を解決して抽選できる");
  const batch = w.LBT_gachaDraw.sealBatch(out);
  assert.ok(batch, "抽選結果を封緘できる");
  return {
    batch,
    transaction: {
      type: "APPLY_DRAW_BATCH",
      batch,
      ticketSpend: { kind: "pack", pack: PACK_NAME, count: 1 },
      resultId: "res-theme-pack"
    }
  };
}

test("テーマパックチケット抽出はUIのパック名から抽選し、人格所持とチケット消費を同時に確定する", () => {
  const context = loadRuntime();
  const w = context.window;
  const before = stateWithPackTicket(context);
  const { transaction } = prepareTicketDraw(context, before, "theme-pack-ticket-new-persona");
  const validation = w.LBT_validateDrawBatchApplication(before, transaction);
  assert.equal(validation.ok, true, JSON.stringify(validation));

  const after = w.appReducer(before, transaction);
  assert.equal(after.roster.personas.length, 1, "抽選した人格が所持ライブラリに追加される");
  assert.equal(after.roster.personas[0].no, 77);
  assert.equal(w.LBT_computeTicketBalance(after.results, after.entries).pack[PACK_NAME], 0,
    "対応するパックチケットを1枚だけ消費する");
  assert.equal(after.entries.filter((entry) => entry.kind === "ticket").length, 1,
    "チケット消費明細は1件だけ");
  assert.equal(after.entries.filter((entry) => entry.kind === "persona").length, 1,
    "人格取得明細は1件だけ");
});

test("既所持人格が出た場合はパックチケットを消費し、所持を増殖させず欠片50を付与する", () => {
  const context = loadRuntime();
  const w = context.window;
  const before = stateWithPackTicket(context, { ownedPersona: true });
  const shardsBefore = Number(before.results[0].income.shards) || 0;
  const { transaction } = prepareTicketDraw(context, before, "theme-pack-ticket-duplicate");
  assert.equal(transaction.batch.records[0].duplicate, true, "所持済み報酬を重複として記録する");

  const validation = w.LBT_validateDrawBatchApplication(before, transaction);
  assert.equal(validation.ok, true, JSON.stringify(validation));
  const after = w.appReducer(before, transaction);
  assert.equal(after.roster.personas.length, 1, "既存人格の所持行を増やさない");
  assert.equal(w.LBT_computeTicketBalance(after.results, after.entries).pack[PACK_NAME], 0);
  assert.equal((Number(after.results[0].income.shards) || 0) - shardsBefore, 50,
    "重複報酬の規定補償を付与する");
});

test("所持へ解決できないパック報酬は、チケット消費を含めて確定前に拒否する", () => {
  const context = loadRuntime("DBに存在しない報酬名");
  const w = context.window;
  const before = stateWithPackTicket(context);
  const { transaction } = prepareTicketDraw(context, before, "theme-pack-ticket-unresolved");
  const validation = w.LBT_validateDrawBatchApplication(before, transaction);
  assert.equal(validation.ok, false);
  assert.equal(validation.reason, "unresolved-theme-pack-item");

  const after = w.appReducer(before, transaction);
  assert.strictEqual(after, before, "人格追加にもチケット消費にも部分適用しない");
  assert.equal(after.roster.personas.length, 0);
  assert.equal(w.LBT_computeTicketBalance(after.results, after.entries).pack[PACK_NAME], 1,
    "拒否された抽選でパックチケットを失わない");
  assert.equal(after.entries.length, 0, "拒否された抽選の支出明細を残さない");
});
