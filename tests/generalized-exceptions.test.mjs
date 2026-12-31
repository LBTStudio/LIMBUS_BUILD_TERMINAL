import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import test from "node:test";

const html = readFileSync(new URL("../exports/リンバスTRPG_戦術スキル期待値ランキング.html", import.meta.url), "utf8");
const script = html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];

function load() {
  const elements = new Map();
  const checkboxIds = new Set([
    "includePassive", "includeEffect", "includeExtra", "excludeCounter", "excludeDefense",
    "excludeNormal", "includeConditional", "condStatus", "condResource", "condStats", "condTeam",
    "condTargetStatus", "condTargetStats", "condTargetType", "condTargetAffiliation",
    "condTrigger", "condOther", "condDeferred"
  ]);
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: checkboxIds.has(id) ? "checkbox" : (id === "critRate" ? "number" : "text"), value: "", checked: true, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {}, add() {}, remove() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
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
  vm.runInContext(script + "\nglobalThis.api={records,flatDamage,selectedFlatDamage,damageValue,deferredSkillBonus,conditionModifierEnabled,damageBreakdown,conditionalBonus,selectedValue,dieDamage};", ctx);
  return Object.assign(ctx.api,{element});
}

const api = load();
const find = (p, s) => api.records.find(r => r.persona.name === p && r.skill.name === s);
const candidates = r => [...(r?.effectCandidates || []), ...(r?.passCandidates || [])];

test("reviewed dice whitelist is scoped and does not inflate every skill", () => {
  // 一般化して全レコードへ適用すると資源前提の d値/d数 が基礎EVへ合算される
  // 回帰が起きたため、EV反映は目視確定した5件に限定する。
  for (const name of ["MANUAL_DEFERRED", "MANUAL_STATE_EXCLUSIONS"]) {
    assert.ok(!html.includes(name), `${name} still hardcodes exceptions`);
  }
  assert.ok(html.includes("MANUAL_DICE_CANDIDATES"), "reviewed dice whitelist must remain");
  assert.ok(/p\.name!==m\.persona\|\|skill\.name!==m\.skill/.test(html), "dice whitelist must be scoped");
  const r = find("ジア家家主候補", "赤鳳");
  api.element("critRate").value = "0";
  assert.equal(api.damageValue(r), 72, "zero critical probability excludes the critical-only component and unrelated d値 clauses");
  api.element("critRate").value = "100";
  assert.equal(api.damageValue(r), 85, "explicit 100% reproduces the former full-critical scenario without admitting unrelated d値 clauses");
  api.element("critRate").value = "0"; // 次の独立ケースへクリティカル前提を持ち越さない。
  const aedd = find("LCE E.G.O::AEDD", "とぐろを巻く");
  assert.equal(api.damageValue(aedd), 16, "resource-dependent d値 must stay out of EV");
});

test("replacement-before clause is excluded by shared scaling pattern", () => {
  const r = api.records.find(x => x.persona.name === "蜘蛛の巣 親指の親方" && x.skill.name === "失せろ！");
  assert.ok(r);
  assert.deepEqual(Array.from(api.flatDamage(r).flatDice), [8, 8], "the unique-buff 呼吸5ごと damage scaler is excluded because resource quantities are not evaluated");
});

test("cross-skill deferred bonuses are collected by the source attribute", () => {
  const cases = [
    ["終止符事務所フィクサー ジェフタ", "次へ", "貫通威力増加2", 2],
    ["送刃事務所フィクサー二対", "牙を避ける", "斬撃威力増加1", 1],
    ["N社握らんとする者", "やめ・・・", "打撃威力増加1", 1]
  ];
  for (const [p, s, source, value] of cases) {
    const hits = candidates(find(p, s)).filter(x => x.source === source);
    assert.equal(hits.length, 1, `${p}/${s}: ${source} missing`);
    assert.equal(hits[0].value, value);
    assert.equal(hits[0].afterResolution, false);
  }
});

test("reviewed d値/d数 candidates are recorded only for the five audited skills", () => {
  const cases = [
    ["南部ディエーチ協会4課フィクサー レヴィ", "探求への狂気", "d数", 2],
    ["群れたハイエナムジュンべ フロル", "首を掻っ切る", "d数", 3],
    ["群れたハイエナムジュンべ フロル", "一点突破", "d数", 2],
    ["ヴィリーブ工房フィクサー ガブナー", "蒸気圧力臨界点", "d数", 2],
    ["ダンダダダダ工房所属フィクサー ヴェリテ", "集中射撃", "d値", 3]
  ];
  for (const [p, s, label, value] of cases) {
    const hits = candidates(find(p, s)).filter(x => x.label === label && Number.isFinite(x.value) && x.value === value && /最大/.test(x.source || ""));
    assert.equal(hits.length, 1, `${p}/${s}: ${label}+${value} missing`);
    assert.equal(!!hits[0].diceCount, label === "d数");
  }
  for (const [p, s] of [["ダンダダダダ工房所属フィクサー", "ダダダダダン"], ["LCE E.G.O::AEDD", "とぐろを巻く"]]) {
    assert.ok(!candidates(find(p, s)).some(x => /^d[数値]$/.test(x.label)), `${p}/${s} must not enter EV`);
  }
});

test("AならB、CならD exclusive branches keep only the later branch", () => {
  const r1 = find("ロボトミーE.G.O:涙で研ぎ澄まされた剣", "アルカナ・ピアース");
  const excluded1 = candidates(r1).filter(x => x.manualExcluded);
  assert.equal(excluded1.length, 1);
  assert.equal(api.conditionModifierEnabled(excluded1[0]), false, "the mutually exclusive earlier branch is excluded by the shared EV gate");
  const r2 = find("南部リウ協会5課フィクサー アニス", "メイド道南部陸式-鼓腹撃壌");
  const excluded2 = candidates(r2).filter(x => x.manualExcluded);
  assert.equal(excluded2.length, 1, "the +3 branch must be excluded: " + JSON.stringify(candidates(r2).map(x => ({source:x.source,label:x.label,context:x.context,value:x.value,manualExcluded:x.manualExcluded}))));
  assert.equal(excluded2[0].source, "マッチ威力+3");
  assert.equal(api.conditionModifierEnabled(excluded2[0]), false, "the +3 branch cannot enter selected EV");
  assert.ok(candidates(r2).some(x => x.source === "マッチ威力+5" && !x.manualExcluded), "the later +5 branch remains active");
  const r3 = find("南部リウ協会6課フィクサー ハンク", "旋炎体脚");
  const hankDValues = candidates(r3).filter(x => /d値/.test(x.label));
  const matchDValue = hankDValues.find(x => x.source === "マッチd値+1");
  const skillDValue = hankDValues.find(x => x.source === "スキルd値+1");
  assert.ok(matchDValue, "感情レベル2〜3の分岐にあるマッチd値+1を検出する");
  assert.ok(skillDValue, "感情レベル4以上の代替分岐にあるスキルd値+1を検出する");
  assert.equal(matchDValue.manualExcluded, true, "「代わりに」以降が成立する場合、先行するマッチd値は排他として除外する");
  assert.notEqual(skillDValue.manualExcluded, true, "後段のスキルd値+1は成立条件に応じて残す");
  assert.equal(hankDValues.filter(x => x.manualExcluded && /d値/.test(x.label)).length, 1);
});

test("Jefta's single-die damage modifiers stay out of match EV and respect their conditions", () => {
  const jefta = find("終止符事務所フィクサー ジェフタ", "高速粉砕");
  assert.ok(jefta, "the reviewed appendix skill exists");
  const fd = api.flatDamage(jefta);
  assert.deepEqual(Array.from(fd.flatDice), [0], "呼吸3ごとのダメージ量+1 is resource-scaled and excluded from the base EV");
  assert.deepEqual(Array.from(fd.critDice), [0], "all three critical bonuses are conditional and stay out of unconditional critDice");
  assert.equal(fd.critCandidates.length, 3, "target, passive and special-ammo critical damage are separate conditional candidates");
  assert.ok(fd.critCandidates.some(x => x.value === 5 && x.origin === "effect" && x.targetConditions.some(y => y.kind === "targetStatus" && y.value === "束縛")));
  assert.ok(fd.critCandidates.some(x => x.value === 3 && x.origin === "passive" && x.conditionCategories.includes("resource")));
  assert.ok(fd.critCandidates.some(x => x.value === 10 && x.origin === "effect" && x.conditionCategories.includes("resource")));

  // A cached effect-only parse must not retain the Persona's +3 passive critical bonus,
  // and the later passive-only parse must not retain the skill's special-ammo +10.
  api.element("includePassive").checked = false;
  api.element("includeEffect").checked = true;
  const effectOnly = api.selectedFlatDamage(jefta);
  assert.ok(effectOnly.critCandidates.some(x => x.origin === "effect" && x.value === 10));
  assert.ok(!effectOnly.critCandidates.some(x => x.origin === "passive"), "passive critical bonuses do not leak into effect-only damage");
  api.element("includePassive").checked = true;
  api.element("includeEffect").checked = false;
  const passiveOnly = api.selectedFlatDamage(jefta);
  assert.ok(passiveOnly.critCandidates.some(x => x.origin === "passive" && x.value === 3));
  assert.ok(!passiveOnly.critCandidates.some(x => x.origin === "effect"), "skill critical bonuses do not leak into passive-only damage");
  api.element("includePassive").checked = false;
  api.element("includeEffect").checked = false;

  api.element("includeConditional").checked = false;
  api.element("critRate").value = "0";
  assert.equal(api.damageValue(jefta), 22, "unconditional damage EV excludes unverified resource and target-state values");
  api.element("critRate").value = "100";
  assert.equal(api.damageValue(jefta), 24, "without the conditional gate, only the universal +2 critical result is applied");

  api.element("includePassive").checked = true;
  api.element("includeEffect").checked = true;
  api.element("includePassive").checked = true;
  api.element("includeEffect").checked = true;
  api.element("includeConditional").checked = true;
  api.element("critRate").value = "0";
  assert.equal(api.damageValue(jefta), 29, "selected conditional skill-power bonuses may apply, but target critical damage only matters on a critical");
  api.element("critRate").value = "100";
  assert.equal(api.damageValue(jefta), 49, "target-bound +5 critical damage is applied only through the conditional gate");

  const headshot = find("終止符事務所フィクサー ジェフタ", "ヘッドショット");
  const headshotDamage = api.flatDamage(headshot);
  assert.equal(headshotDamage.flatDice[0], 15 / 256, "8d2 maximum-value fixed HP damage is probability weighted");
  assert.equal(headshotDamage.maximumHitDamage[0].probability, 1 / 256);
  assert.equal(headshotDamage.maximumHitDamage[0].expected, 15 / 256);

  const reset = find("終止符事務所フィクサー ジェフタ", "リセット");
  assert.equal(reset.conditionalSkill?.name, "高速粉砕");
  assert.ok(!candidates(reset).some(x => /ダメージEV/.test(String(x.label || ""))), "replacement damage must not be inserted into match-power candidates");
  assert.ok(api.damageBreakdown(reset).some(x => x.includes("条件成立時に使用するスキル「高速粉砕」ダメージEV")), "replacement damage remains visible in the damage breakdown");
});

test("conditional HP damage stays out of base damage and match power", () => {
  const cases = [
    ["黒雲会若衆 ショウゴ", "そぉい！！！", [0, 0], 10, /出血/],
    ["黒雲会若衆 カルマ", "曇天", [0], 10, /出血/],
    ["南部親指カポIII ロンド", "衝撃弾", [0, 0], 5.5, /捨てられた/],
    ["南部親指カポIII ロンド", "即決審判", [0, 0, 0], 30, /減少HP/]
  ];
  api.element("includePassive").checked = true;
  api.element("includeEffect").checked = true;
  api.element("includeConditional").checked = true;
  for (const [persona, skill, expectedBase, candidateValue, condition] of cases) {
    const row = find(persona, skill);
    assert.ok(row, persona + "/" + skill + " exists in the embedded source data");
    const flat = api.flatDamage(row);
    assert.deepEqual(Array.from(flat.flatDice), expectedBase,
      persona + "/" + skill + " conditional damage must not be included as unconditional flat damage");
    const candidate = (flat.damageCandidates || []).find(x => x.value === candidateValue && condition.test(String(x.context || "") + " " + String(x.source || "")));
    assert.ok(candidate, persona + "/" + skill + " retains the conditional damage as a separate candidate");
    assert.ok(!candidates(row).some(x => /ダメージ量|固定HPダメージ/.test(String(x.label || "") + " " + String(x.source || ""))),
      persona + "/" + skill + " damage modifiers must not enter match-power candidates");
    const matchBefore = api.selectedValue(row);
    api.element("critRate").value = "100";
    assert.equal(api.selectedValue(row), matchBefore,
      persona + "/" + skill + " critical/damage assumptions cannot alter match EV");
    api.element("critRate").value = "0";
  }

  const gabner = find("南部親指カポII ガブナー", "牽制射撃");
  assert.ok(gabner, "Gabner's source skill exists");
  const received = api.flatDamage(gabner);
  assert.deepEqual(Array.from(received.flatDice), [0, 0],
    "target damage received from bleed is not this skill's own HP damage");
  assert.ok(!(received.damageCandidates || []).some(x => /受ける出血ダメージ量/.test(String(x.context || "") + " " + String(x.source || ""))),
    "damage taken by the target remains outside the user's own HP damage EV");
  assert.ok(!candidates(gabner).some(x => /ダメージ量/.test(String(x.label || "") + String(x.source || ""))),
    "received damage bonuses never enter match-power candidates");
});

test("wrapped critical-damage clauses keep their resource and target conditions", () => {
  const seris = find("黒獣-巳 セリス", "抉り取る");
  assert.ok(seris, "the source-backed Seris skill exists");
  const fd = api.flatDamage(seris);
  assert.deepEqual(Array.from(fd.critDice), [0, 0], "the sum-of-breath-and-rupture +2 is not unconditional");
  assert.ok(fd.critCandidates.some(x =>
    x.value === 2 &&
    x.conditionCategories.includes("resource") &&
    x.targetConditions.some(y => y.value === "破裂の合計")
  ), "the line-wrapped self-resource + target-state +2 remains conditional");
  assert.ok(fd.critCandidates.some(x =>
    x.value === 5 &&
    x.conditionCategories.includes("resource") &&
    x.targetConditions.some(y => y.value === "呪殺【毒】")
  ), "the passive's 暴食x3 gate and target poison condition remain attached to the capped +5");

  api.element("includeConditional").checked = true;
  api.element("condTargetStatus").checked = false;
  assert.ok(fd.critCandidates.every(x => !api.conditionModifierEnabled(x)), "disabling target-status conditions prevents either critical bonus from applying");
  api.element("condTargetStatus").checked = true;
  assert.ok(fd.critCandidates.every(x => api.conditionModifierEnabled(x)), "restoring the target-status filter allows both reviewed candidates");
});

test("appendix passive critical damage preserves its previous activation gate", () => {
  const seris = find("黒獣-巳 セリス", "抉り取る");
  assert.ok(seris, "the appendix Persona and skill exist");
  const fd = api.flatDamage(seris);
  assert.deepEqual(Array.from(fd.critDice), [0, 0], "both critical bonuses depend on conditions");
  const sumGate = fd.critCandidates.find(x => x.value === 2);
  const passiveGate = fd.critCandidates.find(x => x.value === 5);
  assert.ok(sumGate, "呼吸＋対象の破裂10以上の critical +2 is retained");
  assert.ok(sumGate.conditionCategories.includes("resource"));
  assert.ok(sumGate.targetConditions.some(x => x.value === "破裂の合計"));
  assert.ok(passiveGate, "the passive's target-poison critical +5 is retained");
  assert.ok(passiveGate.origin === "passive");
  assert.ok(passiveGate.conditionCategories.includes("resource"));
  assert.ok(passiveGate.targetConditions.some(x => x.value === "呪殺【毒】"));
  assert.match(passiveGate.context, /暴食x3 保有/, "the activation requirement on the preceding line remains attached");
});

test("conditions phrased with 〜との / 対象と are not treated as recipient changes", () => {
  const r = find("カジノ警備員 トウテツ", "もしかして…");
  assert.ok(candidates(r).some(x => x.source === "マッチ威力+2" && x.value === 2));
  const h = find("南部センク協会4課フィクサー ハムレット", "アタックオフォール");
  assert.ok(candidates(h).some(x => x.source === "マッチ威力+1" && x.value === 1));
});

test("match-power candidate labels and source phrases never contain damage modifiers", () => {
  const forbidden = /ダメージ量|クリティカルダメージ|固定(?:HP)?ダメージ|与ダメージ量|被ダメージ量/;
  const samples = [];
  for (const r of api.records) {
    for (const field of ["passCandidates", "effectCandidates"]) {
      for (const candidate of (r[field] || [])) {
        const sourceIdentity = String(candidate.label || "") + " " + String(candidate.source || "");
        if (forbidden.test(sourceIdentity)) {
          samples.push({
            persona: r.persona.name,
            skill: r.skill.name,
            field,
            label: candidate.label,
            source: candidate.source
          });
          if (samples.length >= 10) break;
        }
      }
      if (samples.length >= 10) break;
    }
    if (samples.length >= 10) break;
  }
  assert.equal(samples.length, 0, "damage-only phrases must not enter match candidate identity: " + JSON.stringify(samples));
});

test("raw-JSON-only audit agrees on all base EVs, deferred bonuses and weapon scores", () => {
  const root = new URL("..", import.meta.url);
  const out = execFileSync(process.execPath, ["tools/raw-json-independent-audit.mjs"], { cwd: root, encoding: "utf8" });
  const r = JSON.parse(out);
  assert.equal(r.baseChecked, 2467);
  assert.equal(r.skipUnparsedRoll, 0);
  assert.equal(r.mismatch, 0);
  assert.deepEqual(r.weapon.scores, [-2, -2, 3, -1, -1, 4, 0, 0, 5]);
  assert.equal(r.weapon.sum, 6);
  assert.equal(r.weapon.average, 1);
});

test("conditional gate audit finds no unexplained enable/disable mismatch", () => {
  const root = new URL("..", import.meta.url);
  const out = execFileSync(process.execPath, ["tools/conditional-gate-independent-audit.mjs"], { cwd: root, encoding: "utf8" });
  const r = JSON.parse(out);
  // The 24 skill-replacement damage entries are stored in conditionalSkill metadata,
  // outside the match candidate arrays. The match-side gate therefore checks 2,228 candidates.
  assert.equal(r.checked, 2228);
  assert.ok(r.reviewedExclusive > 0, "manually reviewed exclusive branches are separately grounded against their original phrases");
  assert.equal(r.mismatch, 0, JSON.stringify(r.samples));
});

test("UI condition filters and selected EV agree across all records", () => {
  const root = new URL("..", import.meta.url);
  const out = execFileSync(process.execPath, ["tools/ui-filter-consistency-audit.mjs"], { cwd: root, encoding: "utf8" });
  const r = JSON.parse(out);
  assert.equal(r.checked, 2467);
  assert.equal(r.mismatch, 0, JSON.stringify(r.samples));
});

test("recipient cross-cutting audit finds no misattributed grants", () => {
  const root = new URL("..", import.meta.url);
  const out = execFileSync(process.execPath, ["tools/recipient-audit.mjs"], { cwd: root, encoding: "utf8" });
  const r = JSON.parse(out);
  assert.equal(r.applied, 0);
  assert.equal(r.outsourcedLeaks, 0);
  assert.ok(r.selfExcludeClauses > 0 && r.outsourcedChecked > 0);
});

test("next-round effects have their own condition filter", () => {
  for (const r of api.records) {
    const d = api.deferredSkillBonus(r.persona, r.skill);
    if (!d.candidates.length) continue;
    const c = d.candidates[0];
    assert.ok(c.conditionCategories.includes("deferred"));
    assert.equal(api.conditionModifierEnabled(c), true);
    api.element("condDeferred").checked = false;
    assert.equal(api.conditionModifierEnabled(c), false);
    api.element("condDeferred").checked = true;
    return;
  }
  assert.fail("no deferred candidate found");
});

test("raw-JSON match-power audit finds no missing or extra candidates", () => {
  const root = new URL("..", import.meta.url);
  const out = execFileSync(process.execPath, ["tools/match-power-independent-audit.mjs"], { cwd: root, encoding: "utf8" });
  const r = JSON.parse(out);
  assert.equal(r.checked, 2467);
  assert.equal(r.missing, 0);
  assert.equal(r.extra, 0);
});

test("代わりに exclusive branches exclude opposite match-power candidates", () => {
  const cases = [
    ["ロボトミーE.G.O:涙で研ぎ澄まされた剣", "色褪せた信条", 1],
    ["ロボトミーE.G.O:涙で研ぎ澄まされた剣", "アルカナ・ピアース", 2],
    ["ロボトミーE.G.O::後悔 ハイド", "骸の上でわだかまる悔恨", 3]
  ];
  for (const [p, s, offset] of cases) {
    const r = find(p, s);
    const excluded = candidates(r).filter(x => x.manualExcluded);
    assert.equal(excluded.length, 1, `${p}/${s} excluded candidate`);
    assert.match(excluded[0].label, /マッチ威力/);
    assert.equal(api.conditionModifierEnabled(excluded[0]), false, `${p}/${s} opposite branch is blocked by the shared EV gate`);
  }
});


test("Jefta 高速粉砕 keeps match EV separate from damage and gates passive critical damage by its activation condition", () => {
  const r = find("終止符事務所フィクサー ジェフタ", "高速粉砕");
  assert.ok(r, "the reviewed S4-2 skill is present");
  const set = (id, value) => { api.element(id).checked = value; };
  const rate = value => { api.element("critRate").value = String(value); };

  set("includePassive", false);
  set("includeEffect", false);
  set("includeConditional", false);
  rate(0);
  assert.equal(r.base, 22, "30-1d15 has an expected roll value of 22");
  assert.equal(api.selectedValue(r), 22, "match EV contains only the roll when both modifier sources are off");
  assert.equal(api.damageValue(r), 22, "damage-only critical bonuses are absent when both modifier sources are off");
  rate(100);
  assert.equal(api.selectedValue(r), 22, "changing the critical scenario must not change match EV");
  assert.equal(api.damageValue(r), 24, "the damage view adds only the universal +2 critical result when sources are off");

  set("includeEffect", true);
  rate(100);
  assert.equal(api.selectedValue(r), 22, "the die's +10 critical damage must not enter match EV");
  assert.equal(api.damageValue(r), 24, "special-bullet critical +10 remains resource-gated until its condition is enabled");
  set("includeConditional", true);
  set("condResource", true);
  set("condTrigger", true);
  set("condTargetStatus", false);
  set("condDeferred", false);
  assert.equal(api.selectedValue(r), 22, "turning on the special-bullet condition does not import the unrelated deferred skill bonus");
  assert.equal(api.damageValue(r), 34, "the resource filter enables the skill's special-bullet +10 on the damage side only");

  set("includeEffect", false);
  set("includePassive", true);
  set("includeConditional", false);
  assert.equal(api.selectedValue(r), 22, "passive modifiers remain off until conditional assumptions are enabled");
  assert.equal(api.damageValue(r), 24, "the passive's single-die +3 is not unconditional");

  set("includeConditional", true);
  set("condResource", true);
  set("condTrigger", true);
  set("condTargetStatus", false);
  rate(100);
  assert.equal(api.selectedValue(r), 25, "only the passive's stage-start Pierce Power +3 is enabled; target-bound +2 stays off");
  assert.equal(api.damageValue(r), 30, "the passive critical +3 follows the passive resource gate instead of being baked into critDice");

  set("includeEffect", true);
  set("condTargetStatus", true);
  set("condStatus", true);
  set("condDeferred", true);
  set("condTeam", true);
  set("condStats", true);
  set("condTargetStats", true);
  set("condTargetType", true);
  set("condTargetAffiliation", true);
  set("condOther", true);
  assert.equal(api.selectedValue(r), 29, "match EV contains only the +2 target skill power, +3 passive Pierce Power and +2 deferred Pierce Power");
  assert.equal(api.damageValue(r), 49, "damage EV separately adds +10 special-bullet crit, +3 gated passive crit, +5 target-bound crit and the universal +2");
  const raw = api.flatDamage(r);
  assert.deepEqual(Array.from(raw.critDice), [0], "all three critical bonuses have explicit conditions and are not baked into unconditional critical damage");
  assert.ok(raw.critCandidates.some(x => x.value === 3 && x.origin === "passive" && x.conditionCategories.includes("resource") && /傲慢x4\s*保有/.test(x.context)), "the passive +3 retains its 傲慢x4 resource gate");
  assert.ok(raw.critCandidates.some(x => x.value === 5 && x.origin === "effect" && x.targetConditions.some(y => y.value === "束縛")), "the target-bound +5 remains an effect-side candidate");
  assert.ok(raw.critCandidates.some(x => x.value === 10 && x.origin === "effect" && x.conditionCategories.includes("resource")), "the special-bullet +10 remains a resource-conditioned skill effect");
  assert.ok(!candidates(r).some(x => /ダメージ量|クリティカルダメージ/.test(String(x.label || "") + String(x.source || ""))), "damage-only sources never enter the match modifier candidate arrays");
});
