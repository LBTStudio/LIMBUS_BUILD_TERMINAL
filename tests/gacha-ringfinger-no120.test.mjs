import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const db = JSON.parse(readFileSync(new URL("../data/db.json", import.meta.url), "utf8"));
const packData = JSON.parse(readFileSync(new URL("../data/gacha-theme-packs.json", import.meta.url), "utf8"));
const PACK_NAME = "指切りげんまん";
const TARGET_NAME = "薬指点描派 スチューデントB";
const TARGET_NO = 120;

function loadRuntime() {
  const window = {
    DB: db,
    LBT_GACHA_PACKS: packData,
    console,
    URL,
    TextEncoder,
    TextDecoder,
    setTimeout,
    clearTimeout,
    React: {
      useReducer: () => {},
      useRef: () => ({ current: null }),
      useState: () => [null, () => {}],
      useEffect: () => {}
    }
  };
  const context = { window, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
  context.globalThis = context;
  vm.createContext(context);
  for (const file of ["js/ledger-provenance.js", "js/gacha.js", "js/gacha-tickets.js", "js/state.js"]) {
    vm.runInContext(readFileSync(new URL("../" + file, import.meta.url), "utf8"), context, { filename: file });
  }
  return context;
}

function stateWithTicket(w) {
  return {
    ...JSON.parse(JSON.stringify(w.INIT_STATE)),
    roster: { personas: [], egos: [], supports: [], spirits: [] },
    results: [{
      id: "result-ringfinger-ticket",
      name: "指切りげんまんの抽出券",
      date: "2026-12-12",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      income: {
        lp: 0,
        shards: 0,
        tickets: { persona: 0, ego: 0, choice: 0, pack: { [PACK_NAME]: 1 } }
      },
      exchange: { lp: 0, shards: 0 },
      note: ""
    }],
    entries: [],
    draws: [],
    gachaLog: [],
    inventory: []
  };
}

test("実データ: 指切りげんまんの薬指点描派 スチューデントB（DB No.120）はパック券抽出で所持へ入る", () => {
  const context = loadRuntime();
  const w = context.window;
  const pack = w.LBT_gachaDraw.findPack(PACK_NAME);
  assert.ok(pack, "現行パック定義に指切りげんまんが存在する");
  const entry = pack.entries.find((item) => item.name === TARGET_NAME);
  assert.ok(entry, "パック No.8 が対象人格名で登録されている");
  assert.equal(entry.no, 8);

  const dbPersona = db.normal_personas.find((persona) => String(persona.no) === String(TARGET_NO));
  assert.equal(dbPersona?.name, TARGET_NAME, "パックの報酬名とDB No.120 が完全一致する");

  const before = stateWithTicket(w);
  let out = null;
  /* 実プールからこの項目が出る seed を決定的に探す。抽選処理そのものは改変しない。 */
  for (let i = 0; i < 2000; i += 1) {
    const candidate = w.LBT_gachaDraw.drawN("pack", before, {
      pay: "ticket",
      pack: PACK_NAME,
      times: 1,
      seed: "ringfinger-no120-" + i
    });
    if (candidate.hits?.[0]?.name === TARGET_NAME) {
      out = candidate;
      break;
    }
  }
  assert.ok(out, "実パックの抽選で No.120 を引く seed が見つかる");
  assert.equal(out.hits[0].no, entry.no, "UI 側の出目はパック内 No.8");
  const batch = w.LBT_gachaDraw.sealBatch(out);
  assert.ok(batch, "抽選証明を封緘できる");
  assert.equal(batch.records[0].kind, "themePack");
  assert.equal(batch.records[0].item.name, TARGET_NAME);
  assert.equal(batch.records[0].duplicate, false, "空の所持状態では重複ではない");

  const transaction = {
    type: "APPLY_DRAW_BATCH",
    batch,
    ticketSpend: { kind: "pack", pack: PACK_NAME, count: 1 },
    resultId: "result-ringfinger-ticket"
  };
  const validation = w.LBT_validateDrawBatchApplication(before, transaction);
  assert.equal(validation.ok, true, JSON.stringify(validation));

  const committed = w.appReducer(before, transaction);
  assert.equal(committed.roster.personas.filter((persona) =>
    String(persona.no) === String(TARGET_NO) && persona.mode === "n"
  ).length, 1, "DB No.120 の人格を所持へ登録する");
  assert.equal(w.LBT_computeTicketBalance(committed.results, committed.entries).pack[PACK_NAME], 0,
    "パックチケットは1枚だけ消費される");
  assert.equal(committed.entries.filter((entry) => entry.kind === "ticket").length, 1);
  assert.equal(committed.entries.filter((entry) => entry.kind === "persona" && entry.name === TARGET_NAME).length, 1,
    "No.120 の取得明細を残す");

  const recorded = w.appReducer(committed, {
    type: "ADD_DRAW_RECORD",
    __sealed: true,
    batch,
    entry: { id: "draw-ringfinger-no120", at: new Date().toISOString(), hits: [{ name: TARGET_NAME }] }
  });
  assert.equal(recorded.draws.length, 1, "抽選証明を履歴へ残す");
  assert.equal(recorded.gachaLog.length, 1, "決定ログを履歴へ残す");
});
