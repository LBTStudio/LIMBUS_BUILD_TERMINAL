import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

const database = JSON.parse(readFileSync(new URL("../data/db.json", import.meta.url), "utf8"));

function loadKeywordEnrichers() {
  const context = { window: {}, console, setTimeout, clearTimeout, Blob, URL };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL("../js/core.js", import.meta.url), "utf8"), context);
  vm.runInContext(readFileSync(new URL("../js/state.js", import.meta.url), "utf8"), context);
  return { personas: context.window.LBT_enrichPersonaKeywords, egos: context.window.LBT_enrichEgoKeywords, classify: context.window.LBT_classifyPersonaKeywords };
}

function loadEgoKeywordMatcher() {
  const context = {
    window: { LBT_PDF_KEYWORD_ORDER: [] }, console,
    React: { createElement: () => ({}), useState: () => [null, () => {}], useMemo: (fn) => fn(), useEffect: () => {} },
    setTimeout, clearTimeout, Blob, URL
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL("../js/OtherSections.js", import.meta.url), "utf8"), context);
  return context.window.LBT_egoMatchesKeyword;
}

test("DBの全人格キーワードは分類済みで、空タグからの補完は東部親指ソルダートIIに弾丸を足して冪等", () => {
  const { personas: enrich } = loadKeywordEnrichers();
  const db = JSON.parse(JSON.stringify(database));
  assert.equal(enrich(db).updated.length, 0);

  const stripped = JSON.parse(JSON.stringify(database));
  for (const persona of [...stripped.normal_personas, ...stripped.tokui_personas]) persona.keywords = [];
  const audit = enrich(stripped);
  const eastThumb = stripped.normal_personas.find((persona) => persona.name === "東部親指ソルダートII");

  assert.equal(audit.total, (stripped.normal_personas || []).length + (stripped.tokui_personas || []).length);
  assert.equal(audit.updated.length > 0, true);
  assert.equal(eastThumb.keywords.includes("弾丸"), true);
  assert.equal(enrich(stripped).updated.length, 0);
});

test("state.js の分類器は監査ツールの分類器と全人格で一致する", async () => {
  const { classifyPersonaKeywords } = await import("../tools/persona-keyword-audit.mjs");
  const { classify } = loadKeywordEnrichers();
  assert.equal(typeof classify, "function");
  for (const persona of [...database.normal_personas, ...database.tokui_personas]) {
    // vm境界の配列はプロトタイプが異なるためJSON経由で比較する
    assert.deepEqual(JSON.parse(JSON.stringify(classify(persona))), classifyPersonaKeywords(persona), persona.name);
  }
});

test("全E.G.Oの効果文キーワードを補完し、名称ではなく効果根拠だけを登録する", () => {
  const { egos: enrich } = loadKeywordEnrichers();
  const db = JSON.parse(JSON.stringify(database));
  const audit = enrich(db);
  const tongueCutter = db.egos.find((ego) => ego.name === "魑魅魍魎：舌切り雀");

  assert.equal(audit.total, db.egos.length);
  assert.equal(audit.updated.length > 0, true);
  assert.equal(tongueCutter.keywords.includes("沈潜"), true);
  assert.equal(enrich(db).updated.length, 0);
});

test("E.G.Oの回復キーワードは名称ではなく効果テキストで判定する", () => {
  const matches = loadEgoKeywordMatcher();
  const recoveryOnlyInName = { name: "回復の幻影", kakusei: { effect: "対象へダメージを与える", dice: [] } };
  const recoveryInEffect = { name: "治療の幻影", kakusei: { effect: "HPを5回復する", dice: [] } };

  assert.equal(matches(recoveryOnlyInName, "回復"), false);
  assert.equal(matches(recoveryInEffect, "回復"), true);
});
