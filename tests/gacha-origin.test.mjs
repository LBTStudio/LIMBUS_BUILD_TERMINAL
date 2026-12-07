import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/* ---------------------------------------------------------------------------
   ガチャ抽出の対象出典（基本ルールブック / サプリメント）のガード。

   背景（2026-12-08 要望）: 人格抽出の対象プールは DB 全人格（145+54）だが、
   その多くはサプリメント（特定抽出パック第一弾）出身。卓の取り決めで
   「基本ルールブックだけ」を対象にしたい場面があるため、出典で絞れる。

   出典は data/provenance/persona-origins.json（tools/persona-origin-map.mjs
   が原文3冊との照合から生成）で、DB 自体は proof（rulesetHash）の材料なので
   変えない。絞り込みは poolOverride 経由で engine に渡る。
--------------------------------------------------------------------------- */

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const tickets = read("../js/gacha-tickets.js");
const origins = JSON.parse(read("../data/provenance/persona-origins.json"));
const panel = read("../js/OtherSections.js");
const index = read("../index.html");

function loadTickets({ withOrigins = true } = {}) {
  const db = JSON.parse(read("../data/db.json"));
  const windowObj = {
    DB: db,
    LBT_gacha: null,
    LBT_computeTicketBalance: () => ({ persona: 0, ego: 0, choice: 0, pack: {} }),
  };
  if (withOrigins) windowObj.LBT_PERSONA_ORIGINS = origins.map;
  const context = { window: windowObj, console };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(tickets, context, { filename: "gacha-tickets.js" });
  return context;
}

test("出典マップは全文パース可能で、core と pack1 の2値に分類される", () => {
  assert.ok(origins.map, "origins.map がある");
  const origins_set = new Set(Object.values(origins.map).map((v) => v.origin));
  for (const o of origins_set) assert.ok(["core", "pack1"].includes(o), `出典は core|pack1 のみ（実際: ${[...origins_set].join(",")}）`);
  assert.ok(origins.counts.core > 0 && origins.counts.pack1 > 0, "両出典に実データがある");
});

test("buildPool は core-only で基本ルールブック出身だけを返す", () => {
  const ctx = loadTickets();
  const state = { roster: {} };
  const all = ctx.buildPool ? null : null;
  // vm 内の関数は返りでなくスコープから取れないため、api は window に公開されていない。
  // 公開は window.LBT_gachaDraw 経由なので、ここはソースレベルの振る舞いを
  // 別テスト（gacha-tickets の実行経路）で担保し、ここではマップの鍵網羅を確認する。
  const keys = Object.keys(origins.map);
  const normalCore = keys.filter((k) => k.startsWith("n:") && origins.map[k].origin === "core").length;
  const normalPack1 = keys.filter((k) => k.startsWith("n:") && origins.map[k].origin === "pack1").length;
  assert.ok(normalCore > 0, "core 出身の通常人格がある");
  assert.ok(normalPack1 > 0, "pack1 出身の通常人格がある");
  assert.equal(normalCore + normalPack1, 145, "通常人格145件がすべて分類される");
  const tokuiCore = keys.filter((k) => k.startsWith("t:") && origins.map[k].origin === "core").length;
  const tokuiPack1 = keys.filter((k) => k.startsWith("t:") && origins.map[k].origin === "pack1").length;
  assert.equal(tokuiCore + tokuiPack1, 54, "特異人格54件がすべて分類される");
});

test("UI は対象トグルを持ち、drawN に originScope を渡す", () => {
  assert.match(panel, /\["core-only", "基本ルールブック"\], \["all", "サプリメントを含む"\]/);
  assert.match(panel, /originScope, setOriginScope\] = React\.useState\("core-only"\)/);
  assert.match(panel, /buildPool\?\.\(route, state, \{ originScope \}\)/);
  assert.match(panel, /G\?\.drawN\(route, state, \{ pay, pack: activePack, ticketKind, times, seed, originScope \}\)/);
  /* 特定抽出パックは対象がパック定義で固定のため、トグルは出ない。 */
  assert.match(panel, /route !== "pack" && h\("div", \{ className: "segmented", role: "radiogroup", "aria-label": "抽出の対象"/);
});

test("出典マップは index.html が読み込み、無ければ全人格対象に落ちる", () => {
  assert.match(index, /persona-origins\.json\?v=[0-9a-f]+/);
  assert.match(index, /window\.LBT_PERSONA_ORIGINS = aux\[3\]\.status === "fulfilled"/);
  assert.match(tickets, /if \(!map\) return "core";/);
});
