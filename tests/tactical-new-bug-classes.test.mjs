import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const html = readFileSync(new URL("../exports/リンバスTRPG_戦術スキル期待値ランキング.html", import.meta.url), "utf8");
const script = html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const arr = value => Array.from(value, n => Math.round(n * 100) / 100);
const defaults = {
  sort: { type: "select-one", value: "selected" },
  critRate: { type: "number", value: "0" },
  targetCount: { type: "number", value: "1" },
  includePassive: { type: "checkbox", checked: true },
  includeEffect: { type: "checkbox", checked: true },
  includeExtra: { type: "checkbox", checked: true },
  includeConditional: { type: "checkbox", checked: true },
  condStatus: { type: "checkbox", checked: true },
  condResource: { type: "checkbox", checked: true },
  condStats: { type: "checkbox", checked: true },
  condTeam: { type: "checkbox", checked: true },
  condTargetStatus: { type: "checkbox", checked: true },
  condTargetStats: { type: "checkbox", checked: true },
  condTargetType: { type: "checkbox", checked: true },
  condTargetAffiliation: { type: "checkbox", checked: true },
  condTrigger: { type: "checkbox", checked: true },
    condDeferred: { type: "checkbox", checked: true },
  condOther: { type: "checkbox", checked: true }
};

function load() {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document };
  vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,flatDamage,conditionalPerDie,conditionalBonus,dieMetric,candidateValue,conditionModifierEnabled};", ctx);
  return { ctx, element };
}

const find = (api, p, s) => api.records.find(r => r.persona.name === p && r.skill.name === s);

test("速度d値 is not applied to skill dice", () => {
  const { ctx } = load();
  const A = ctx.api;
  for (const r of A.records) {
    for (const field of ["passCandidates", "effectCandidates"]) {
      for (const x of (r[field] || [])) {
        if (!A.conditionModifierEnabled(x, true)) continue;
        assert.ok(!/^速度d値/.test(String(x.source || "")), `${r.persona.name}/${r.skill.name} still applies 速度d値`);
      }
    }
  }
});

test("対象数1名ごとにダメージ量+4 is counted once, not doubled by generic dmg regex", () => {
  const { ctx } = load();
  const r = find(ctx.api, "蜘蛛の巣 小指の子方", "落星一殺");
  assert.ok(r);
  assert.deepEqual(arr(ctx.api.flatDamage(r).flatDice), [4]);
});

test("d数-1 on a subtractive die adds half the die face; 守る剣/貫く剣 are exclusive", () => {
  const { ctx } = load();
  const r = find(ctx.api, "ロボトミーE.G.O:涙で研ぎ澄まされた剣", "アルカナ・ピアース");
  assert.ok(r);
  const per = Array.from(r.dieRows, (_, i) => ctx.api.dieMetric(r, i).all);
  // 目視監査: この人格の平坦ダメージは貫く剣側（悲痛の宿る剣 固定HPダメージ7x2）を採用。
  // 守る剣側のマッチ威力+2 は排他のため加算しない（従来の 20.5 は両方を数えていた）。
  assert.deepEqual(per, [18.5, 18.5, 18.5]);
});

test("conditional skill replacement damage stays in damage data, not match EV", () => {
  const { ctx, element } = load();
  const r = find(ctx.api, "ワザリングハイツ・ワイルドハント", "レクイエム");
  assert.ok(r?.conditionalSkill);
  assert.equal(r.conditionalSkill.name, "死ぬまで走れ、デュラハンよ");
  assert.equal(r.conditionalSkill.damageEV, 80, "the source-backed replacement's damage EV remains available as damage data");
  // Even at 100% critical success, the replacement damage must not alter match-die values.
  element("critRate").value = "100";
  const per = Array.from(r.dieRows, (_, i) => ctx.api.dieMetric(r, i).all);
  assert.deepEqual(per, [10.5, 10.5]);
  const allCandidates = [...(r.passCandidates || []), ...(r.effectCandidates || [])];
  assert.ok(!allCandidates.some(x => /ダメージEV/.test(String(x.label || ""))), "damage EV must not enter match candidates");
});

test("no excluded clause leaks into enabled candidates", () => {
  const { ctx } = load();
  const A = ctx.api;
  // doc 35: 除外されるのは「味方への威力付与」。味方の数だけ自分を強化する効果は対象外。
  const excluded = [/^速度d値/, /^(?:次のR|次R)/, /味方(?:に|の)(?:威力|ダメージ量|クリティカル)/, /マッチ勝利時[^\u3002]{0,40}固定/, /受ける/, /被ダメージ/, /[%％]/, /回復/, /SAN/];
  for (const r of A.records) {
    for (const field of ["passCandidates", "effectCandidates"]) {
      for (const x of (r[field] || [])) {
        if (!A.conditionModifierEnabled(x, true)) continue;
        const src = String(x.source || "");
        assert.ok(!excluded.some(re => re.test(src)), `${r.persona.name}/${r.skill.name}: excluded ${src}`);
      }
    }
  }
});
