import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import test from "node:test";

const html = readFileSync(new URL("../exports/リンバスTRPG_戦術スキル期待値ランキング.html", import.meta.url), "utf8");
const script = html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const arr = value => Array.from(value);

/* flatDamage is self-contained: only regexes, local helpers and the record. */
function loadFlatDamage() {
  const start = script.indexOf("function flatDamage(");
  const end = script.indexOf("function dieDamage(", start);
  assert.ok(start >= 0 && end > start, "flatDamage source exists");
  const context = {};
  vm.createContext(context);
  const helpers = `const flatCache=new WeakMap();
function roundDie(x){return Math.round(x);}
function weaponScore(option,plus=0,minus=0,attr=""){return Number(option.match(/ダメージ量\\s*(?:\\+|＋|増加)\\s*(\\d+)/)?.[1]||0)+(attr&&option.includes(attr)?plus:-minus);}
function weaponExpectedDamage(options,plus=0,minus=0,attr=""){return options.length?Math.round(options.reduce((a,o)=>a+weaponScore(o,plus,minus,attr),0)/options.length):0;}
function weaponExpectedCrit(options){return options.length?Math.round(options.reduce((a,o)=>a+Number(o.match(/クリティカルダメージ(?:量)?\\s*(?:\\+|＋|増加)\\s*(\\d+)/)?.[1]||0),0)/options.length):0;}
function attributeExpectedBonus(matched,total){return total?Math.round((matched*2-(total-matched)*2)/total):0;}
function scopeSlotText(text,skill){
  const slot=skill?.slot,dIdx=skill?.derivedIndex??null;
  const lines=String(text||"").split("\\n");
  const replacement=slot===5&&lines.some(l=>/S1[～~〜]4[^。\\n]{0,40}S-5に置き換わる/.test(l));
  const keep=new Set();
  lines.forEach((line,i)=>{
    const toks=[...line.matchAll(/S(\\d+)(?:-(\\d+))?/g)];
    if(!toks.length){keep.add(i);return;}
    const ok=toks.some(m=>{
      const n=Number(m[1]);
      if(replacement&&n>=1&&n<=4)return true;
      if(n!==slot)return false;
      if(m[2]===undefined)return true;
      const v=Number(m[2]);
      return v===1?(dIdx==null||dIdx===1):v===dIdx;
    });
    if(ok)keep.add(i);
  });
  if(replacement){
    const rankIdx=lines.map((l,i)=>({l,i})).filter(({l})=>/^\\s*S[1-4]\\s*[：:]/.test(l)).map(x=>x.i);
    if(rankIdx.length){
      const score=i=>{const l=lines[i];return Math.max(Number(l.match(/ダメージ量\\s*\\+\\s*(\\d+)/)?.[1]||0),Number(l.match(/威力\\s*\\+\\s*(\\d+)/)?.[1]||0));};
      const best=rankIdx.reduce((a,b)=>score(b)>score(a)?b:a);
      for(const i of rankIdx)if(i!==best)keep.delete(i);
      const desc=lines.findIndex(l=>/S1[～~〜]4[^。\\n]{0,40}S-5に置き換わる/.test(l));
      if(desc>=0)keep.delete(desc);
    }
  }
  return lines.filter((_,i)=>keep.has(i)).join("\\n");
}
`;
  const targetStart=script.indexOf("function targetConditionDetails(");
  const resourceStart=script.indexOf("function resourceScalingDetails(",targetStart);
  const resourceEnd=script.indexOf("\nfunction resourceConditionDetails(",resourceStart);
  const conditionStart=script.indexOf("function conditionClasses(");
  const conditionEnd=script.indexOf("\nfunction ",conditionStart+12);
  assert.ok(targetStart>=0&&resourceStart>targetStart&&resourceEnd>resourceStart&&conditionStart>resourceEnd&&conditionEnd>conditionStart,"conditional damage helpers exist");
  const conditionalHelpers=script.slice(targetStart,resourceStart)+script.slice(resourceStart,resourceEnd)+script.slice(conditionStart,conditionEnd);
  vm.runInContext(helpers + conditionalHelpers + script.slice(start, end) + "\nglobalThis.flatDamage = flatDamage;", context);
  return context.flatDamage;
}
const flatDamage = loadFlatDamage();

const record = (dieEffects, skillEffect = "", persona = {}) => {
  const dice = Array.isArray(dieEffects) ? dieEffects : [dieEffects];
  return {
    skill: { effect: skillEffect, type: "斬撃", dice: dice.map(effect => ({ effect })) },
    persona: { passive_effect: "", passive_always: "", unique_buffs: [], ...persona },
    dieRows: dice.map(() => ({}))
  };
};

test("クリティカルダメージ+N without 量 is crit damage, not normal damage", () => {
  const fd = flatDamage(record(["クリティカルダメージ+2"]));
  assert.deepEqual(arr(fd.critDice), [2]);
  assert.deepEqual(arr(fd.flatDice), [0], "must not be double-counted as ダメージ量");
});

test("固定HPダメージNを与える is counted on the die that states it", () => {
  assert.deepEqual(arr(flatDamage(record(["的中時、固定HPダメージ5を与える"])).flatDice), [5]);
  const two = flatDamage(record(["的中時、固定HPダメージ5を与える", "的中時、固定HPダメージ5を与える"]));
  assert.deepEqual(arr(two.flatDice), [5, 5], "two dice each stating +5 must total 5 each, not 10 each");
});

test("newline-split クリティカル keyword is still detected", () => {
  assert.deepEqual(arr(flatDamage(record(["このダイスはサブターゲットのみ。ク\nリティカルダメージ+5。"])).critDice), [5]);
});

test("OCR splits after クリ without admitting cumulative-bullet critical scaling into EV", () => {
  const wrapped = record(["", ""], "", {
    passives: [
      "人生賛歌",
      "傲慢x3 保有",
      "舞台開始時、最初のRのスキル威力+2。弾丸が0の間、",
      "銃撃を撤廃。呼吸が10以上の時、クリティカル判定が",
      "呼吸x5から呼吸x10になる。合計消費弾丸6につきクリ",
      "ティカルダメージ量+1（最大3）"
    ].join("\n")
  });
  const wrappedResult = flatDamage(wrapped);
  assert.deepEqual(arr(wrappedResult.critDice), [0, 0], "cumulative-bullet critical increase must not enter unconditional critical damage");
  assert.equal(wrappedResult.critCandidates.length, 0, "resource quantities are not evaluated, so per-6-bullets critical scaling stays out of EV entirely");

  const plain = record(["", ""], "", {
    passives: "合計消費弾丸6につきクリティカルダメージ量+1（最大3）"
  });
  const plainResult = flatDamage(plain);
  assert.deepEqual(arr(plainResult.critDice), [0, 0]);
  assert.equal(plainResult.critCandidates.length, 0, "the unwrapped form is excluded by the same resource-scaling rule");
});

test("OCR line wrapping preserves target gates and cumulative bullet scaling for critical damage", () => {
  const gated = record([""], "戦闘開始時：指令の加護が6以上なら、このスキルの全ダイスが破\n壊不能ダイスに変更され、最後のダイスのクリティカルダメージ量\n+8");
  const gatedResult = flatDamage(gated);
  assert.deepEqual(arr(gatedResult.flatDice), [0]);
  assert.deepEqual(arr(gatedResult.critDice), [0], "指令の加護6以上という条件付き+8 must not become unconditional");
  assert.equal(gatedResult.critCandidates.length, 1);
  assert.equal(gatedResult.critCandidates[0].value, 8);
  assert.equal(gatedResult.critCandidates[0].conditional, true);
  assert.match(gatedResult.critCandidates[0].context, /指令の加護が6以上なら/);

  const cumulative = record(["", ""], "", {
    passives: [
      "人生賛歌",
      "なし",
      "舞台開始時、呼吸が10以上の時、クリティカル判定が呼吸x5から呼吸x10になる。合計消費弾丸10ごと",
      "にクリティカルダメージ量+1（最大3）"
    ].join("\n")
  });
  const cumulativeResult = flatDamage(cumulative);
  assert.deepEqual(arr(cumulativeResult.critDice), [0, 0], "合計消費弾丸6につき+1は資源未評価のため無条件ダメージにしない");
  assert.equal(cumulativeResult.critCandidates.length, 0, "resource-scaled critical damage stays outside EV until ammunition consumption is modeled");
});

test("formula-based critical damage with an explicit cap is counted in crit only", () => {
  const formula = flatDamage(record(["クリティカルダメージ量+（自分の呼吸+対象の火傷）（最大6）"]));
  assert.deepEqual(arr(formula.critDice), [0], "a formula involving breath and target burn is not an unconditional critical bonus");
  assert.deepEqual(arr(formula.flatDice), [0]);
  assert.equal(formula.critCandidates.length, 1);
  assert.equal(formula.critCandidates[0].value, 6);
  assert.ok(formula.critCandidates[0].conditionCategories.includes("resource"));
  const scaling = flatDamage(record(["クリティカルダメージ量が対象の火傷の数だけ増加（最大10）"]));
  assert.deepEqual(arr(scaling.critDice), [0], "target-state critical damage is not unconditional");
  assert.equal(scaling.critCandidates.length, 1);
  assert.equal(scaling.critCandidates[0].value, 10);
  assert.equal(scaling.critCandidates[0].targetConditions[0].value, "火傷");
});

test("ダメージ量+Nを付与 (ally / next-round grant) is excluded", () => {
  assert.deepEqual(arr(flatDamage(record(["的中時、次のRにランダムなキャラクター2名にダメージ量増加1を付与"])).flatDice), [0]);
  assert.deepEqual(arr(flatDamage(record(["対象の出血4ごとにダメージ量+2"])).flatDice), [2], "own damage bonus must still be counted");
});

test("attack-timing passive critical bonuses remain conditional", () => {
  const r = record(["", ""], "", {
    passives: "前のRとは違う対象を攻撃時、クリティカルダメージ量+3"
  });
  const fd = flatDamage(r);
  assert.deepEqual(arr(fd.critDice), [0, 0], "an attack-timing bonus must not be treated as unconditional");
  assert.equal(fd.critCandidates.length, 1);
  assert.equal(fd.critCandidates[0].value, 3);
  assert.ok(fd.critCandidates[0].conditionCategories.includes("trigger"));
});

test("conditional last-die critical damage stays gated and scoped to the last die", () => {
  const conditional = flatDamage(record(["", ""], "戦闘開始時：指令の加護が6以上なら、このスキルの全ダイスが破壊不能ダイスに変更され、最後のダイスのクリティカルダメージ量+8"));
  assert.deepEqual(arr(conditional.critDice), [0, 0], "a gated last-die +8 must not be copied into unconditional critical damage");
  assert.equal(conditional.critCandidates.length, 1);
  assert.equal(conditional.critCandidates[0].value, 8);
  assert.deepEqual(arr(conditional.critCandidates[0].targets), [1], "the conditional candidate affects only the final die");

  const unconditional = flatDamage(record(["", ""], "最後のダイスのクリティカルダメージ量+4"));
  assert.deepEqual(arr(unconditional.critDice), [0, 4], "an unconditional last-die bonus still moves to the final die");
});

test("die-specific ダメージ量+N is scoped per die", () => {
  assert.deepEqual(arr(flatDamage(record(["最初のダイスのダメージ量+3", "最後のダイスのダメージ量+7"])).flatDice), [3, 7]);
});

test("unconditional own ダメージ量-N is applied; received/conditional negatives are excluded", () => {
  assert.deepEqual(arr(flatDamage(record(["ダメージ量-8。的中時、自分の激熱の数だけ火傷を得る"])).flatDice), [-8]);
  assert.deepEqual(arr(flatDamage(record(["敵味方識別不可。味方に攻撃する時、ダメージ量-5"])).flatDice), [0]);
  assert.deepEqual(arr(flatDamage(record(["被ダメージ量-2"])).flatDice), [0]);
  assert.deepEqual(arr(flatDamage(record(["クリティカル失敗時：ダメージ量-44"])).flatDice), [0]);
});

test("与ダメージ量+N is own damage; 与ダメージ量-N on another target is excluded", () => {
  assert.deepEqual(arr(flatDamage(record(["破裂爆発で与える与ダメージ量+3"])).flatDice), [3]);
  assert.deepEqual(arr(flatDamage(record(["被ダメージ量+3"])).flatDice), [0], "damage received increase is not own damage");
  assert.deepEqual(arr(flatDamage(record(["ラ・マンチャランド所属人格への与ダメージ量-5"])).flatDice), [0]);
});

test("最大値的中時の固定HPダメージ is probability weighted by the roll maximum", () => {
  const r = record(["銃撃。最大値的中時、固定HPダメージ15を与える"]);
  r.skill.dice[0].roll = "8d2";
  r.dieRows[0].roll = "8d2";
  const fd = flatDamage(r);
  assert.equal(fd.flatDice[0], 15 / 256);
  assert.deepEqual(JSON.parse(JSON.stringify(fd.maximumHitDamage.map(x => ({ roll:x.roll, amount:x.amount, probability:x.probability, expected:x.expected })))), [
    { roll:"8d2", amount:15, probability:1/256, expected:15/256 }
  ]);
  const two = record(["最大値的中時、固定HPダメージ15を与える"]);
  two.skill.dice[0].roll = "2d8";
  two.dieRows[0].roll = "2d8";
  assert.equal(flatDamage(two).flatDice[0], 15 / 64);
});

test("fixed damage written as Nの固定ダメージ is counted, received form is not", () => {
  assert.deepEqual(arr(flatDamage(record(["的中時、7の固定HPダメージを与える"])).flatDice), [7]);
  assert.deepEqual(arr(flatDamage(record(["的中時、0~3の固定ダメ―ジを与える"])).flatDice), [1.5], "range midpoint");
  assert.deepEqual(arr(flatDamage(record(["的中時、5の固定HPダメージを受ける"])).flatDice), [0]);
});

test("slot-scoped buff damage applies only to the named skill rank", () => {
  const buff = { name: "演技集中", max: 3, desc: "S1のダメージ量が数値1ごとに1増加（最大3）\nS3のダメージ量+2" };
  const mk = slot => ({ ...record([""]), skill: { ...record([""]).skill, slot } });
  assert.deepEqual(arr(flatDamage({ ...mk(0), persona: { ...mk(0).persona, unique_buffs: [buff] } }).flatDice), [0], "S0 gets no S1/S3 effect");
  assert.deepEqual(arr(flatDamage({ ...mk(1), persona: { ...mk(1).persona, unique_buffs: [buff] } }).flatDice), [3], "S1 gets the capped scaling");
  assert.deepEqual(arr(flatDamage({ ...mk(3), persona: { ...mk(3).persona, unique_buffs: [buff] } }).flatDice), [2], "S3 gets its own numeric bonus only");
});

test("buff numeric scaling resolves from buff max, capped forms are not doubled", () => {
  const mk = (desc, max = 10) => {
    const r = record([""]);
    r.persona.unique_buffs = [{ name: "狂信", max, desc }];
    return r;
  };
  assert.deepEqual(arr(flatDamage(mk("数値2ごとにダメージ量が1増加")).flatDice), [5]);
  assert.deepEqual(arr(flatDamage(mk("数値1ごとにダメージ量が1増加（最大3）")).flatDice), [3], "capped form must not be added twice");
  const scoped = (slot, derivedIndex = null) => {
    const r = record([""]);
    r.skill.slot = slot;
    r.skill.derivedIndex = derivedIndex;
    r.persona.unique_buffs = [{ name: "戦闘感覚", max: 3, desc: "S4-1のダメージ量が数値だけ増加\nS4-2、S0-2のダメージ量が数値+1だけ増加" }];
    return r;
  };
  assert.deepEqual(arr(flatDamage(scoped(4)).flatDice), [3], "S4-1 is the base form");
  assert.deepEqual(arr(flatDamage(scoped(4, 2)).flatDice), [4], "S4-2 is the derived form");
  assert.deepEqual(arr(flatDamage(scoped(0, 2)).flatDice), [4], "S0-2 is the derived form");
});

test("parenthesized die damage formula resolves from the stated consumption cap", () => {
  assert.deepEqual(arr(flatDamage(record(["銃撃。弾丸を最大2消費。的中時、ダメージ量+（消費した弾丸x2）。恐慌2を付与"])).flatDice), [4]);
});

test("per-resource die damage increase uses the stated consumption cap", () => {
  const r = record(["消費した刺突爆雷の数1ごとにこのダイスのダメージ量が3増加。互いに固定ダメージ10を与えて火傷8を付与"]);
  r.skill.effect = "使用時：刺突爆雷を最大5まで消費し、消費した刺突爆雷の数/3だけHPダメージ量増加（最大10）";
  assert.deepEqual(arr(flatDamage(r).flatDice), [35], "10 skill cap + 15 die scaling + 10 fixed damage");
});

test("line-break caps and received-damage formulas still resolve their cap", () => {
  assert.deepEqual(arr(flatDamage(record(["使用時：あなたの盾を全て消費しその数だけダメージ量増加（最大\n5）"])).flatDice), [5]);
  assert.deepEqual(arr(flatDamage(record(["使用時：(20-直前に受けたダメージ)だけダメージ量増加（最大5）"])).flatDice), [5]);
});

test("lost-HP scaling resolves from max HP; received damage is not counted", () => {
  const r = record([""]);
  r.skill.effect = "自分の失ったHP10ごとに、与えるダメージ量が1増加";
  r.persona.raw = { hp: 125 };
  assert.deepEqual(arr(flatDamage(r).flatDice), [12]);
  const received = record([""]);
  received.persona.unique_buffs = [{ name: "好餌妖精", max: 5, desc: "自分が受けるダメージ量+5" }];
  assert.deepEqual(arr(flatDamage(received).flatDice), [0]);
});

test("critical excess over a resource threshold uses the resource maximum", () => {
  const r = record(["自分のドッケビの火の数値が15を超過したなら、超過した数値だけクリティカルダメージ量増加"]);
  r.persona.unique_buffs = [{ name: "ドッケビの火", max: 20, desc: "" }];
  assert.deepEqual(arr(flatDamage(r).critDice), [5]);
});

test("S-5 replacement resolves to the highest original rank effect", () => {
  const buff = { name: "狙撃姿勢", max: 1, desc: "このバフがある時、S1～4がすべてS-5に置き換わる\nS1：ダメージ量+2\nS4：ダメージ量+12" };
  const mk = slot => {
    const r = record([""]);
    r.skill.slot = slot;
    r.persona.unique_buffs = [buff];
    return r;
  };
  assert.deepEqual(arr(flatDamage(mk(4)).flatDice), [12]);
  assert.deepEqual(arr(flatDamage(mk(5)).flatDice), [12], "S-5 inherits the S4 rank effect");
});

test("die-scoped capped increase stays on its own die", () => {
  assert.deepEqual(arr(flatDamage(record(["最後のダイスのダメージ量が増加（最大4）", ""])).flatDice), [0, 4]);
  assert.deepEqual(arr(flatDamage(record(["", "このダイスのダメージ量が増加（最大7）"])).flatDice), [0, 7]);
});

test("capped non-numeric damage increase is counted; grants/received damage are not", () => {
  assert.deepEqual(arr(flatDamage(record(["自分の電圧だけダメージ量増加（最大4）"])).flatDice), [4]);
  assert.deepEqual(arr(flatDamage(record(["嫉妬共鳴数だけダメージ量が増加（最大6）"])).flatDice), [6]);
  assert.deepEqual(arr(flatDamage(record(["次のRにダメージ量増加（最大3）を得る"])).flatDice), [0]);
  assert.deepEqual(arr(flatDamage(record(["被ダメージ量が数値1ごとに1増加（最大5）"])).flatDice), [0]);
});

test("documented exclusions are confirmed against source text", () => {
  assert.deepEqual(arr(flatDamage(record(["ダメージ量+50%"])).flatDice), [0], "percentage modifier is not a flat value");
  assert.deepEqual(arr(flatDamage(record(["的中時、固定SANダメージ7を与える"])).flatDice), [0], "SAN damage is not HP damage EV");
  assert.deepEqual(arr(flatDamage(record(["マッチ勝利時：対象の出血の数/2だけ斬撃HPダメージを与える（最大10）"])).flatDice), [0], "formula-only HP damage has no ダメージ量/固定ダメージ amount to add");
  const derived = flatDamage(record(["自分の出血/3だけダメージ量+1（最大5）"]));
  assert.deepEqual(arr(derived.flatDice), [5], "status-derived value is counted at its stated cap as a candidate");
  const critRate = flatDamage(record(["攻撃前：クリティカル発動率+25%"]));
  assert.deepEqual(arr(critRate.flatDice), [0]);
  assert.deepEqual(arr(critRate.critDice), [0], "crit rate is supplied by the user input, not baked into damage");
  assert.deepEqual(arr(flatDamage(record(["自分の振動が8以上なら振動爆発ダメージ+2"])).flatDice), [0], "separate vibration-explosion system");
});

test("real dataset regressions keep their corrected values", () => {
  const defaults = { critRate: { type: "number", value: "0" }, targetCount: { type: "number", value: "1" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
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
  vm.runInContext(script + "\nglobalThis.api={records,flatDamage};", ctx);
  const find = (p, s) => ctx.api.records.find(r => r.persona.name === p && r.skill.name === s);
  const rose = find("剣契殺手 ロゼ", "殺主");
  assert.deepEqual(arr(ctx.api.flatDamage(rose).critDice), [2, 2, 3, 4]);
  const cherry = find("中指末姉 チェリク", "十倍返し");
  assert.deepEqual(arr(ctx.api.flatDamage(cherry).flatDice), [5, 5]);
  const ncorp = find("N社E.G.O::凶弾 ロゼ", "血塗れの弾丸");
  assert.equal(arr(ctx.api.flatDamage(ncorp).critDice)[1], 5);
  const furioso = find("蜘蛛の巣 人差し指の親方", "Furioso-Replica");
  const fd = ctx.api.flatDamage(furioso);
  assert.equal(arr(fd.flatDice)[8], 16, "鎌 fixed die keeps +3 damage and +2 attribute");
  assert.equal(arr(fd.critDice)[8], 8, "鎌 +2 and the die's stated +6");
});

test("intra-word CJK newline does not hide power bonuses, clause boundaries stay intact", () => {
  const defaults = { critRate: { type: "number", value: "0" }, targetCount: { type: "number", value: "1" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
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
  vm.runInContext(script + "\nglobalThis.api={records};", ctx);
  const find = (p, s) => ctx.api.records.find(r => r.persona.name === p && r.skill.name === s);
  const anis = find("南部シ協会4課部長 アニス", "飛閃剣撃");
  assert.ok([...(anis.effectCandidates || []), ...(anis.passCandidates || [])].some(x => x.value === 3 && /スキル威力\+3/.test(x.source || "")), "split スキル威\\n力+3 must be detected");
  const spino = find("メリアニア工房代表 スピノ", "支援");
  const penalty = (spino.effectCandidates || []).find(x => /スキル威力-15/.test(x.source || ""));
  assert.ok(penalty, "after-resolution -15 must still be detected");
  assert.equal(penalty.value, -15);
  assert.equal(penalty.afterResolution, true, "clause boundary before マッチ敗北時 must stay intact");
});

test("attribute-match rule does not treat an absent skill attribute as a match", () => {
  const weapon = { name: "武器", desc: "・手斧\n└打撃。ダメージ+0\n・バスタードソード\n└斬撃。ダメージ量+1\n・大剣\n└斬撃。ダメージ量+2\n・鎌\n└斬撃。ダメージ量+3\n・レイピア\n└貫通。ダメージ量+1\n・ランス\n└貫通。ダメージ量+2\n・スティレット\n└貫通。ダメージ+0\n・ハンマー\n└打撃。ダメージ量+1\n・鞭\n└打撃。ダメージ量+2" };
  const passive = "同じ攻撃属性の武器はダメージ量+2。それ以外の場合ダメージ量-2";
  const make = type => ({ skill: { effect: "", type, dice: [{ effect: "" }] }, persona: { passive_effect: passive, passive_always: "", unique_buffs: [weapon] }, dieRows: [{}] });
  const slashing = arr(flatDamage(make("斬撃")).flatDice)[0];
  const evasive = arr(flatDamage(make("回避")).flatDice)[0];
  assert.ok(Number.isInteger(slashing) && Number.isInteger(evasive), "weapon/attribute expectations must be integers: " + slashing + "/" + evasive);
  assert.ok(slashing > evasive, "matching attribute must not be treated the same as no match");
});

test("grants with intervening text and next-round buffs are excluded", () => {
  assert.deepEqual(arr(flatDamage({ skill: { effect: "", type: "斬撃", dice: [{ effect: "" }] }, persona: { passive_effect: "被ダメージ時、対象にダメージ量増加1脆弱2を付与", passive_always: "", unique_buffs: [] }, dieRows: [{}] }).flatDice), [0]);
  assert.deepEqual(arr(flatDamage({ skill: { effect: "", type: "斬撃", dice: [{ effect: "" }] }, persona: { passive_effect: "次のRにダメージ量増加2を得る", passive_always: "", unique_buffs: [] }, dieRows: [{}] }).flatDice), [0]);
  const boss = flatDamage(record(["爆発する憤怒スキルならダメージ量+3。嫉妬スキルならダメージ量+3。憂鬱スキルならダメージ量+3。被ダメージ時、対象にダメージ量増加1脆弱2を付与"]));
  assert.deepEqual(arr(boss.flatDice), [9], "three random options x +3; grants excluded");
});

test("newline between digits and mutual grant phrasing do not corrupt values", () => {
  const split = flatDamage({ skill: { effect: "", type: "斬撃", dice: [{ effect: "" }] }, persona: { passive_effect: "数値1ごとに以下の効果を得る\n1～：ダメージ量+1\n2～：被ダメージ量-1\n3～：充電+1", passive_always: "", unique_buffs: [] }, dieRows: [{}] });
  assert.deepEqual(arr(split.flatDice), [1], "1\\n2 must not be read as 12");
  const mutual = flatDamage(record(["的中時、固定HPダメージ1を互いに与える（最大30）"]));
  assert.deepEqual(arr(mutual.flatDice), [30], "互いに与える must count the base as well as the cap");
  const mutualPlain = flatDamage(record(["的中時、固定HPダメージ1を互いに与える"]));
  assert.deepEqual(arr(mutualPlain.flatDice), [1]);
});

test("switching views preserves the chosen sort mode", () => {
  const elements = new Map();
  const make = (id, extra = {}) => ({ id, type: "text", value: "", checked: false, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {}, add() {}, remove() {} }, addEventListener(type, fn) { (this.handlers ||= {})[type] = fn; }, setAttribute() {}, dataset: {}, ...extra });
  const element = id => { if (!elements.has(id)) elements.set(id, make(id, { sort: { value: "single" } }[id] || {})); return elements.get(id); };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: sel => sel === ".view-tab" ? (elements.get("__tabs") || (elements.set("__tabs", [make("tabMatch", { dataset: { view: "match" } }), make("tabDamage", { dataset: { view: "damage" } })]), elements.get("__tabs"))) : [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={getView:()=>viewMode};", ctx);
  document.querySelectorAll(".view-tab")[1].handlers.click();
  assert.equal(ctx.api.getView(), "damage");
  assert.equal(element("sort").value, "single", "the user's sort choice must survive the view switch");
});

test("critical probability uses the scenario input, AoE remains per-target, and unquantified formulas are explicitly audited", () => {
  const defaults = { critRate: { type: "number", value: "0" }, targetCount: { type: "number", value: "1" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,critRateValue,targetCountValue,formatModifierReason,friendFoe,damageValue,conditionModifierEnabled};", ctx);
  const fur = ctx.api.records.find(r => r.skill.name === "Furioso-Replica");
  assert.equal(ctx.api.critRateValue(fur), 0, "keyword presence must not assume a guaranteed critical");
  const plain = ctx.api.records.find(r => !/呼吸|クリティカル/.test([r.skill.effect, ...r.skill.dice.map(d => d.effect), r.persona.passive_effect, ...(r.persona.unique_buffs || []).map(b => b.desc)].join(" ")));
  assert.equal(ctx.api.critRateValue(plain), 0, "default scenario rate is zero");
  element("critRate").value = "25";
  assert.equal(ctx.api.critRateValue(fur), 0.25, "25% input is used regardless of skill keywords");
  assert.equal(ctx.api.critRateValue(plain), 0.25, "the scenario probability applies consistently");
  element("critRate").value = "100";
  assert.equal(ctx.api.critRateValue(fur), 1);
  element("critRate").value = "150";
  assert.equal(ctx.api.critRateValue(fur), 1, "values above 100 are clamped");
  element("critRate").value = "-5";
  assert.equal(ctx.api.critRateValue(fur), 0, "values below zero are clamped");
  assert.equal(ctx.api.targetCountValue(), 1, "AoE is not multiplied by target count");
  assert.ok(ctx.api.records.filter(x => ctx.api.friendFoe(x)).length > 10, "friend/foe effects are detected for annotation");
  const unresolvedBreakdowns = [];
  for (const r of ctx.api.records) for (const k of ["passCandidates", "effectCandidates"]) for (const x of r[k] || []) {
    const formatted = ctx.api.formatModifierReason(x);
    if (/数値未確定|条件式・実効値未確定/.test(formatted)) {
      unresolvedBreakdowns.push([
        r.persona?.name || "",
        r.skill?.name || "",
        k,
        String(x.source || "").replace(/\s+/g, " ").trim(),
        String(x.context || "").replace(/\s+/g, " ").trim()
      ]);
    }
  }
  const rondoRankFormula=unresolvedBreakdowns.find(x=>x[0]==="南部親指カポIII ロンド"&&x[1]==="火力集中"&&x[3]==="スキル威力増加");
  assert.ok(rondoRankFormula, "the random discarded-skill rank formula remains explicitly unquantified");
  for (const r of ctx.api.records) for (const k of ["passCandidates","effectCandidates"]) for (const x of r[k]||[]) {
    if (!/数値未確定・EV対象外/.test(ctx.api.formatModifierReason(x))) continue;
    assert.equal(ctx.api.conditionModifierEnabled(x), false, r.persona.name+"/"+r.skill.name+" unknown formula must not enter selected EV: "+x.source);
  }
  assert.ok(html.includes(".diceconf,.diceev{white-space:nowrap"), "dice and EV columns share alignment");
  assert.ok(html.includes(".diceconf .dierow,.diceev .dierow{display:block"), "each die is one row in both columns");
  const confCell = html.match(/<td class="diceconf">([\s\S]{0,420}?)<\/td>/)?.[1] || "";
  const evCell = html.match(/<td class="diceev">([\s\S]{0,420}?)<\/td>/)?.[1] || "";
  assert.ok((confCell.match(/class="dierow"/g) || []).length === 2, "dice cells render one dierow per die in both modes");
  assert.ok((evCell.match(/class="dierow"/g) || []).length === 2, "EV cells render one dierow per die in both modes");
});

test("critical damage bonuses are probability weighted by the explicit scenario rate", () => {
  const defaults = { critRate: { type: "number", value: "100" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: true }, includeEffect: { type: "checkbox", checked: true }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,critRateValue,flatDamage,dieDamage};", ctx);
  const fur = ctx.api.records.find(r => r.skill.name === "Furioso-Replica");
  assert.equal(ctx.api.critRateValue(fur), 1);
  const fd = ctx.api.flatDamage(fur);
  assert.ok(arr(fd.critDice)[8] >= 8, "the stated +6 and 鎌 +2 must be counted as crit damage");
  const withCrit = ctx.api.dieDamage(fur, 8);
  assert.ok(withCrit > arr(fd.flatDice)[8] + 9, "crit +2 and the stated crit bonus must raise the die EV");
});

test("weapon-based additions are integers while dice EV may keep .5", () => {
  const defaults = { sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,flatDamage,dieDamage,damageValue,weaponExpectedDamage,weaponExpectedCrit,attributeExpectedBonus};", ctx);
  for (const r of ctx.api.records) {
    const weapon = (r.persona.unique_buffs || []).find(b => b.name === "武器");
    if (weapon) {
      const opts = String(weapon.desc || "").replace(/\n/g, "").split("・").filter(x => x.includes("└"));
      assert.ok(Number.isInteger(ctx.api.weaponExpectedDamage(opts)), "weapon expectation must be an integer: " + r.persona.name);
      assert.ok(Number.isInteger(ctx.api.weaponExpectedCrit(opts)), "weapon crit expectation must be an integer: " + r.persona.name);
      assert.ok(Number.isInteger(ctx.api.attributeExpectedBonus(3, 9)), "attribute expectation must be an integer");
    }
    const fd = ctx.api.flatDamage(r);
    assert.ok(fd.critDice.every(Number.isInteger) || r.persona.name !== "蜘蛛の巣 人差し指の親方", "weapon-derived crit must be integer");
    assert.ok(r.dieRows.every((_, i) => ctx.api.dieDamage(r, i) >= 0), "damage EV must be non-negative");
  }
  const fur = ctx.api.records.find(r => r.skill.name === "Furioso-Replica");
  assert.ok(Number.isInteger(ctx.api.damageValue(fur)), "Furioso must be an integer despite .5 elsewhere");
});

test("attainable buff thresholds resolve while unrelated clauses stay unresolved", () => {
  const defaults = { sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,conditionModifierEnabled,conditionalPerDie};", ctx);
  const A = ctx.api;
  const fur = A.records.find(r => r.skill.name === "Furioso-Replica");
  const grant = fur.passCandidates.find(x => x.source === "マッチ威力+1" && /指令の加護/.test(String(x.origin || "")));
  assert.ok(grant, "Furioso must expose the 指令の加護 match-power candidate");
  assert.equal(grant.value, 1, "the buff max equals the stated threshold, so +1 is attainable");
  assert.equal(grant.unresolved, false);
  assert.equal(grant.conditional, true);

  for (const id of ["includeConditional", "includePassive", "includeEffect", "condStatus", "condResource", "condStats", "condTeam", "condTargetStatus", "condTargetStats", "condTargetType", "condTargetAffiliation", "condTrigger", "condOther", "condDeferred"]) element(id).checked = true;
  assert.ok(A.conditionModifierEnabled(grant), "the resolved candidate is applied when the condition checkbox is on");
  assert.ok(A.conditionalPerDie(fur, 0) >= 1, "the +1 reaches the die EV");

  const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const counts = {};
  for (const r of A.records) {
    const buffs = [...(r.persona.unique_buffs || []), ...(r.persona.unique || [])].filter(b => b.name && Number.isFinite(b.max) && b.max > 0);
    for (const field of ["passCandidates", "effectCandidates"]) for (const x of (r[field] || [])) {
      const before = String(x.context || "");
      for (const b of buffs) {
        const m = before.match(new RegExp(escape(b.name) + "\\s*が\\s*(\\d+)\\s*(以上)?なら[^。\\n]{0,6}$"));
        if (!m || Number(m[1]) > b.max) continue;
        assert.equal(x.unresolved, false, "attainable threshold must not stay unresolved: " + r.persona.name + "/" + r.skill.name + " " + x.source);
        const amount = Number(String(x.source || "").match(/[+＋]\s*(\d+)/)?.[1] || 0);
        if (amount > 0) counts[b.name + "|" + x.source] = (counts[b.name + "|" + x.source] || 0) + 1;
        break;
      }
    }
  }
  // 同一原文句の重複候補を1つに統合したため、旧下限36→35（EVの二重加算を解消）。
  for (const [key, minimum] of [["指令の加護|マッチ威力+1", 35], ["花びら|マッチ威力+1", 6], ["敬意|マッチ威力+1", 7], ["復讐対象|スキル威力+5", 1]])
    assert.ok((counts[key] || 0) >= minimum, "expected attainable-threshold group " + key + ", got " + (counts[key] || 0));

  for (const [skill, source] of [["階律が乱れぬように", "スキル威力+2"], ["馬人走破", "マッチ威力+1（最大3）"], ["閃弓", "スキル威力+2（最大10）"], ["落星一殺", "スキル威力+1"]]) {
    const r = A.records.find(x => x.skill.name === skill);
    const candidate = [...(r.effectCandidates || []), ...(r.passCandidates || [])].find(x => x.source === source);
    assert.ok(candidate && candidate.unresolved, "condition in a different clause must stay unresolved: " + skill);
  }
});

test("unresolved positive conditional bonuses are added as maximum candidates", () => {
  const defaults = { sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,conditionModifierEnabled,candidateValue,conditionalPerDie,formatModifierReason};", ctx);
  const A = ctx.api;
  for (const id of ["includeConditional", "includePassive", "includeEffect", "condStatus", "condResource", "condStats", "condTeam", "condTargetStatus", "condTargetStats", "condTargetType", "condTargetAffiliation", "condTrigger", "condOther", "condDeferred"]) element(id).checked = true;

  let newlyEnabled = 0, unboundedExcluded = 0;
  for (const r of A.records) for (const field of ["passCandidates", "effectCandidates"]) for (const x of (r[field] || [])) {
    if (x.unresolved && !Number.isFinite(x.value) && x.resourceScaling && !/最大\s*\d+/.test(String(x.source || ""))) {
      assert.equal(A.candidateValue(x), 0, "a per-unit +N without a stated maximum is not itself an upper bound: " + x.source);
      assert.match(A.formatModifierReason(x), /数値未確定・EV対象外/, "unbounded per-unit formulas remain explicitly unquantified: " + x.source);
      assert.equal(A.conditionModifierEnabled(x), false, "unbounded per-unit formulas stay out of selected EV: " + x.source);
      unboundedExcluded++;
      continue;
    }
    if (!A.conditionModifierEnabled(x)) continue;
    if (x.unresolved && !Number.isFinite(x.value)) {
      assert.ok(A.candidateValue(x) > 0, "only explicit positive maximum candidates are added: " + x.source);
      assert.ok(!x.afterResolution && !x.excludedRecipient && !x.recipientUnresolved, "post-resolution and other-recipient effects stay excluded");
      newlyEnabled++;
    }
  }
  assert.ok(unboundedExcluded > 0, "real unbounded per-unit formulas are found and excluded without a numeric ceiling");
  assert.ok(newlyEnabled + unboundedExcluded >= 600, "the audit covers both explicit maximum candidates and unbounded formulas intentionally excluded from EV: " + newlyEnabled + " / " + unboundedExcluded);

  const fur = A.records.find(r => r.skill.name === "Furioso-Replica");
  assert.equal(A.conditionalPerDie(fur, 0), 3, "Furioso gains +1 指令の加護 and +2 skill effect; the d-value/d-count conversion has no supply");
  const negative = A.records.flatMap(r => [...(r.passCandidates || []), ...(r.effectCandidates || [])]).find(x => x.source === "マッチ威力-1（最大5）");
  assert.ok(negative && A.candidateValue(negative) < 0 && !A.conditionModifierEnabled(negative), "a negative source with a cap must not become a positive addition");
});

test("critical scenario rate, target counters and phrase normalization stay consistent", () => {
  const defaults = { critRate: { type: "number", value: "37.5" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,critRateValue,targetConditionalStats,candidateValue,conditionModifierEnabled};", ctx);
  const A = ctx.api;

  for (const r of A.records) {
    assert.equal(A.critRateValue(r), 0.375, "scenario rate must not depend on keywords or leak across skills: " + r.persona.name + "/" + r.skill.name);
  }
  element("critRate").value = "0";
  assert.equal(A.critRateValue(A.records[0]), 0);
  element("critRate").value = "100";
  assert.equal(A.critRateValue(A.records[0]), 1);

  for (const id of ["includeConditional", "includePassive", "includeEffect", "condStatus", "condResource", "condStats", "condTeam", "condTargetStatus", "condTargetStats", "condTargetType", "condTargetAffiliation", "condTrigger", "condOther", "condDeferred"]) element(id).checked = true;
  const rows = A.records.slice(0, 100);
  let cand = 0, applied = 0;
  for (const r of rows) for (const [field, toggle] of [["passCandidates", "includePassive"], ["effectCandidates", "includeEffect"]]) for (const x of (r[field] || [])) {
    if (!x.conditional || !A.candidateValue(x) || !(x.conditionCategories || []).some(k => String(k).startsWith("target"))) continue;
    const hits = (x.targets || []).length;
    if (A.conditionModifierEnabled(x, false)) cand += A.candidateValue(x) * hits;
    if (element(toggle).checked && A.conditionModifierEnabled(x, true)) applied += A.candidateValue(x) * hits;
  }
  const stats = A.targetConditionalStats(rows);
  assert.ok(Math.abs(stats.cand - cand) < 1e-9 && Math.abs(stats.applied - applied) < 1e-9, "target-condition counters must use the same resolved value as the EV");

  for (const [skill, source] of [["盲信", "マッチ威力+2"], ["デリバリーキャリア-崩壊アクス", "マッチ威力+2"], ["後悔懺悔", "マッチ威力+2"]]) {
    const r = A.records.find(x => x.skill.name === skill);
    assert.ok((r.effectCandidates || []).some(x => x.source === source), "a match-power bonus followed by a later timing clause or a kana line break must be detected: " + skill);
  }
});

test("damage EV follows checkbox changes instead of returning a stale cache", () => {
  const defaults = { critRate: { type: "number", value: "0" }, targetCount: { type: "number", value: "1" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: true }, includeEffect: { type: "checkbox", checked: true }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,damageValue,dieDamage,dieMetric,flatDamage,matchPowerPerDie,matchOnlyDicePerDie,conditionalPerDie,conditionModifierEnabled};", ctx);
  const A = ctx.api;
  const fur = A.records.find(r => r.skill.name === "Furioso-Replica");
  assert.equal(A.damageValue(fur), 202, "default 0% critical probability excludes all critical-only additions");
  assert.equal(fur.dieRows.reduce((sum, _, i) => sum + A.dieDamage(fur, i), 0), 202);
  element("critRate").value = "100";
  assert.equal(A.damageValue(fur), 228, "100% reproduces the fully critical scenario");
  element("critRate").value = "25";
  assert.equal(A.damageValue(fur), 208.5, "critical additions are probability weighted");
  for (const id of ["includeConditional", "includePassive", "includeEffect", "condStatus", "condResource", "condStats", "condTeam", "condTargetStatus", "condTargetStats", "condTargetType", "condTargetAffiliation", "condTrigger", "condOther", "condDeferred"]) element(id).checked = true;
  assert.equal(A.damageValue(fur), 208.5, "match-power conditions do not leak into damage EV");
  assert.equal(fur.dieRows.reduce((sum, _, i) => sum + A.dieDamage(fur, i), 0), 208.5);
  assert.equal(A.conditionalPerDie(fur, 0), 3, "the d-value/d-count conversion has no supply, so only the two match-power bonuses remain");
  assert.equal(A.matchPowerPerDie(fur, 0), 3, "two match-power bonuses (+1 and +2) must not enter the damage EV");

  const hank = A.records.find(r => r.persona.name === "南部リウ協会6課フィクサー ハンク" && r.skill.name === "旋炎体脚");
  assert.ok(hank, "Hank's skill exists in the embedded supplement");
  const baseEV = hank.dieRows.reduce((sum, die) => sum + die.base, 0);
  element("critRate").value = "0"; // Furioso's 25% scenario must not leak into Hank's independent case.
  const matchBranch = [...(hank.passCandidates||[]),...(hank.effectCandidates||[])].find(x=>x.source==="マッチd値+1");
  const skillBranch = [...(hank.passCandidates||[]),...(hank.effectCandidates||[])].find(x=>x.source==="スキルd値+1");
  assert.ok(matchBranch?.manualExcluded, "the earlier match-only branch is retained as an excluded reason");
  assert.equal(A.conditionModifierEnabled(matchBranch), false, "the excluded branch is blocked by the same gate as all selected EV");
  assert.ok(skillBranch&&!skillBranch.manualExcluded, "the replacement skill d-value branch remains active");
  for (let i = 0; i < hank.dieRows.length; i++) {
    const expectedDValue = Number(hank.dieRows[i].roll.match(/^(\d*)d/i)?.[1]||1)/2;
    assert.equal(A.matchOnlyDicePerDie(hank, i), 0, "the replaced match-only branch is excluded from this state");
    assert.equal(A.dieMetric(hank, i).selected, hank.dieRows[i].base + expectedDValue, "at 感情レベル4+, only the replacement スキルd値+1 remains");
  }
  const expectedSkillIncrease = hank.dieRows.reduce((sum,die)=>sum+Number(die.roll.match(/^(\d*)d/i)?.[1]||1)/2,0);
  const hankDebug = {baseEV,expectedSkillIncrease,damageEV:A.damageValue(hank),manualMatchOffset:hank.manualMatchOffset||0,dice:hank.dieRows.map((die,i)=>({base:die.base,selected:A.dieMetric(hank,i).selected,flat:A.flatDamage(hank).flatDice[i]??A.flatDamage(hank).flat,matchOnly:A.matchOnlyDicePerDie(hank,i),matchPower:A.matchPowerPerDie(hank,i),damage:A.dieDamage(hank,i)}))};
  assert.equal(A.damageValue(hank), baseEV + expectedSkillIncrease, "マッチd値 does not increase post-match damage; スキルd値 changes the full d-count: "+JSON.stringify(hankDebug));
});

test("a per-N consumption bonus uses the stated consumption cap", () => {
  const defaults = { sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,conditionalPerDie,candidateValue,formatModifierReason};", ctx);
  const A = ctx.api;
  for (const id of ["includeConditional", "includePassive", "includeEffect", "condStatus", "condResource", "condStats", "condTeam", "condTargetStatus", "condTargetStats", "condTargetType", "condTargetAffiliation", "condTrigger", "condOther", "condDeferred"]) element(id).checked = true;
  const r = A.records.find(x => x.skill.name === "アルカナ・ティアー・アンド・ピアース");
  assert.ok(r, "the derived tear skill exists");

  assert.equal(r.effectCandidates.some(x => /深い涙/.test(String(x.source || "") + " " + String(x.context || ""))), false, "deep-tears-based damage and skill-power scaling are excluded from candidate evaluation");
  assert.equal(A.conditionalPerDie(r, 0), 3, "only the target Sinking condition remains; deep-tears consumption is outside ranking scope");

  const bloodMeal = A.records.find(x => x.persona.name === "ラ・マンチャランド第二区画血鬼 クロム" && x.skill.name === "耐え難きに耐え");
  assert.ok(bloodMeal, "the Crohm blood-meal consumption skill exists");
  const bloodMealConsumption = bloodMeal.effectCandidates.find(x => x.resourceScaling && /血餐/.test(String(x.resourceName || "")) && /消費した血餐25ごとに/.test(String(x.context || "")));
  assert.ok(bloodMealConsumption, "the blood-meal per-25 consumption formula is detected");
  assert.equal(bloodMealConsumption.value, 2, "maximum 50 consumed / 25 = +2 even when the source omits まで");
  assert.equal(bloodMealConsumption.unresolved, true, "the source states a maximum of 50, not a guaranteed consumption of 50");
  assert.ok(A.formatModifierReason(bloodMealConsumption).includes("上限候補 +2 / 実効値未確定"));
  assert.equal(A.conditionalPerDie(bloodMeal, 0), 2, "the resolved +2 applies to each die");
});

test("a kana line break inside マッチ威力 is joined before detection", () => {
  const defaults = { sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={skillBonus};", ctx);
  const skill = { effect: "マッチ開始時：自分の味方の数/2だけマッ\nチ威力増加（最大3）", type: "斬撃", dice: [{ effect: "" }] };
  const out = ctx.api.skillBonus(skill, { passive_effect: "", passive_always: "", unique_buffs: [] });
  const sources = out.candidates.map(x => String(x.source || "").replace(/\s/g, ""));
  assert.ok(sources.some(s => s.includes("マッチ威力増加")), "split マッ/チ威力 must be detected: " + sources.join(","));
});

test("AoE badges identify the area type and target count", () => {
  const defaults = { critRate: { type: "number", value: "0" }, targetCount: { type: "number", value: "1" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: () => [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document }; vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,aoeLabel};", ctx);
  const find = (p, s) => ctx.api.records.find(r => r.persona.name === p && r.skill.name === s);
  assert.equal(ctx.api.aoeLabel(find("蜘蛛の巣 人差し指の親方", "Furioso-Replica")), "広域乱射 対象7体");
  assert.equal(ctx.api.aoeLabel(find("ロボトミーE.G.O::ホーネット【変調】", "臨床実験-粉塵灼熱")), "広域指定 対象2体");
  const kinds = new Map();
  for (const r of ctx.api.records) { const l = ctx.api.aoeLabel(r); if (l) kinds.set(l.split(" ")[0], (kinds.get(l.split(" ")[0]) || 0) + 1); }
  assert.ok(kinds.get("広域乱射") > 20 && kinds.get("広域指定") > 40, "both area types must be distinguished: " + JSON.stringify([...kinds]));
});

test("every ignored match-power phrase is explained by an upstream rule", () => {
  const defaults = { critRate: { type: "number", value: "0" }, targetCount: { type: "number", value: "1" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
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
  vm.runInContext(script + "\nglobalThis.api={records,kindMods};", ctx);
  const { records, kindMods } = ctx.api;
  const re = /マッチ威力\s*(?:\+|＋|増加)\s*\d+/g;
  const resource = /[一-龥]{1,10}(?:が|は)\s*\d+\s*以上|\d+\s*ごと|数値|次のR|得る|消費|比例|だけ|増加効果を受けず/;
  const target = /味方|対象の|後方|両隣|ランダム|の敵|状態の/;
  let ignored = 0, unexplained = 0;
  for (const r of records) {
    const fields = [["skill", r.skill.effect || ""], ...r.skill.dice.map(d => d.effect || ""), ["passive", r.persona.passive_effect || ""], ...(r.persona.unique_buffs || []).map(b => b.desc || "")];
    for (const [where, t] of fields) {
      const flat = String(t).replace(/\n/g, "");
      for (const m of flat.matchAll(re)) {
        const a = JSON.stringify(kindMods(flat, r.skill.type || "", r.skill.dice || [], r.persona, r.skill));
        const b = JSON.stringify(kindMods(flat.replace(m[0], ""), r.skill.type || "", r.skill.dice || [], r.persona, r.skill));
        if (a !== b) continue; // detected by differential
        ignored++;
        const clause = flat.slice(Math.max(0, m.index - 50), m.index + m[0].length + 30);
        if (!resource.test(clause) && !target.test(clause) && !where.startsWith("buff")) unexplained++;
      }
    }
  }
  // 排他与分岐规则の一般化で従来「未検出」だった句が候補化されたため,
  // 未検出件数は 63 に減少した（detected の増加は改善方向）。
  assert.ok(ignored >= 63, "the exclusion set should be exercised: " + ignored);
  assert.equal(unexplained, 0, "every ignored match-power phrase must match a documented upstream rule");
});

test("first/last die scope and numeric ranges are applied correctly", () => {
  assert.deepEqual(arr(flatDamage(record(["", ""], "最後のダイスのダメージ量+5")).flatDice), [0, 5]);
  assert.deepEqual(arr(flatDamage(record(["", ""], "最初のダイスのダメージ量+4")).flatDice), [4, 0]);
  const ranged = flatDamage(record(["ダメージ量+1～4"]));
  assert.deepEqual(arr(ranged.flatDice), [2.5], "range uses the expected midpoint, not the lower bound");
});

test("damage-view sorting uses damage EV, match-view sorting stays unchanged", () => {
  const defaults = { critRate: { type: "number", value: "0" }, targetCount: { type: "number", value: "1" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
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
  vm.runInContext(script + "\nglobalThis.api={records,sortValue,damageValue,selectedValue};", ctx);
  const r = ctx.api.records.find(x => x.skill.name === "Furioso-Replica");
  vm.runInContext("viewMode='match'", ctx);
  assert.equal(ctx.api.sortValue(r, "selected", false), ctx.api.selectedValue(r));
  assert.ok(ctx.api.sortValue(r, "die", false) <= 100);
  vm.runInContext("viewMode='damage'", ctx);
  assert.equal(ctx.api.sortValue(r, "selected", false), ctx.api.damageValue(r), "damage column must sort by damage EV");
  assert.equal(ctx.api.sortValue(r, "die", false), ctx.api.damageValue(r), "per-die column must sort by damage EV in damage view");
});

test("a cap is associated only with the damage phrase it follows directly", () => {
  assert.deepEqual(arr(flatDamage(record(["心2ごとにダメージ量+1（最大5）出血/3ごとにダメージ量+1（最大10）血餐20ごとにダメージ量+1（最大5）"])).flatDice), [15], "Bloodmeal is resource-derived and excluded; Heart and Bleed stacks remain");
  assert.deepEqual(arr(flatDamage(record(["ダメージ量+1（最大5）使用時：血餐を最大50まで消費する"])).flatDice), [5], "unrelated resource cap must not be used as a damage cap");
  assert.deepEqual(arr(flatDamage(record(["自分の呼吸3ごとにダメージ量+1（最大10）"])).flatDice), [0], "own resource scaling is not assigned its stated max");
  assert.deepEqual(arr(flatDamage(record(["対象の出血3ごとにダメージ量+1（最大10）"])).flatDice), [10], "target status stacks are not mistaken for consumable resources");
  assert.deepEqual(arr(flatDamage(record(["クリティカルダメージ量+1（最大5）"])).critDice), [5]);
  assert.deepEqual(arr(flatDamage(record(["的中時、振動6ごとに固定ダメージ1を与える（最大5）"])).flatDice), [5]);
});

test("single-die damage view shows per-die damage, not the whole skill", () => {
  const elements = new Map();
  const make = (id, extra = {}) => ({
    id, type: "text", value: "", checked: false, textContent: "", innerHTML: "", hidden: false,
    nextElementSibling: { textContent: "" }, classList: { toggle() {}, add() {}, remove() {} },
    addEventListener(type, fn) { (this.handlers ||= {})[type] = fn; }, setAttribute() {}, dataset: {}, ...extra
  });
  const element = id => {
    if (!elements.has(id)) elements.set(id, make(id, {
      critRate: { value: "0" }, targetCount: { value: "1" }, sort: { value: "single" },
      includePassive: { checked: false }, includeEffect: { checked: false }, includeExtra: { checked: true }, includeConditional: { checked: false }
    }[id] || {}));
    return elements.get(id);
  };
  const document = {
    getElementById: id => (id === "persona-data" || id === "appendix-data") ? { textContent: html.match(new RegExp('<script id="' + id + '" type="application/json">([\\s\\S]*?)</script>'))[1] } : element(id),
    querySelector: sel => element(sel.replace(/^#/, "")),
    querySelectorAll: sel => sel === ".view-tab"
      ? (elements.get("__tabs") || (elements.set("__tabs", [make("tabMatch", { dataset: { view: "match" } }), make("tabDamage", { dataset: { view: "damage" } })]), elements.get("__tabs")))
      : [],
    createElement: () => ({ click() {} })
  };
  const ctx = { document };
  vm.createContext(ctx);
  vm.runInContext(script + "\nglobalThis.api={records,render};", ctx);
  const tabs = document.querySelectorAll(".view-tab");
  tabs[1].handlers.click(); // switch to damage view (the handler resets sort to "selected")
  element("sort").value = "single";
  element("q").value = "Furioso";
  ctx.api.render();
  const rows = element("rows").innerHTML.match(/<tr>[\s\S]*?<\/tr>/g) || [];
  const furiosoRows = rows.filter(row => row.includes("Furioso-Replica"));
  assert.ok(furiosoRows.length > 1, "single mode expands Furioso into one row per die");
  const values = furiosoRows.map(row => {
    const cells = row.match(/<td[^>]*>/g) || [];
    assert.equal(cells.length, 12);
    const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)];
    return Number(tds[tds.length - 1][1].replace(/<[^>]+>/g, "").trim());
  });
  assert.ok(values.every(v => Number.isFinite(v) && v < 50), "each die row must show its own damage (not the 199+ whole-skill total): " + JSON.stringify(values));
});

test("exclusions hold on real dataset records, not just synthetic strings", () => {
  const defaults = { critRate: { type: "number", value: "0" }, targetCount: { type: "number", value: "1" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, { id, type: defaults[id]?.type || "text", value: defaults[id]?.value || "", checked: !!defaults[id]?.checked, textContent: "", innerHTML: "", hidden: false, nextElementSibling: { textContent: "" }, classList: { toggle() {} }, addEventListener() {}, setAttribute() {}, dataset: {} });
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
  vm.runInContext(script + "\nglobalThis.api={records,flatDamage};", ctx);
  const find = (p, s) => ctx.api.records.find(r => r.persona.name === p && r.skill.name === s);
  const flat = (p, s) => arr(ctx.api.flatDamage(find(p, s)).flatDice);
  const crit = (p, s) => arr(ctx.api.flatDamage(find(p, s)).critDice);

  assert.deepEqual(flat("南部親指カポIII ロンド", "衝撃弾"), [0, 5.5], "固定SANダメージ7 is excluded; only the quoted last-die 1~12 fixed HP damage midpoint counts");
  assert.deepEqual(crit("南部親指カポIII ロンド", "衝撃弾"), [0, 0]);
  assert.deepEqual(flat("剣契殺手 ロゼ", "刺法"), [0, 0, 0], "クリティカル発動率+25% is not a damage bonus");
  assert.deepEqual(flat("20区ユロージヴィ団長 モモ", "変形杖戦闘術"), [0, 0, 0], "振動爆発ダメージ+2 is a separate system");
  assert.deepEqual(flat("南部シ協会4課部長 アニス", "決死の境界線"), [0], "クリティカル失敗時-44 must not be applied");
  assert.deepEqual(flat("ロボトミーE.G.O:愛と憎悪の名の下に", "短期詠唱"), [0], "味方攻撃時-5 must not be applied");
  assert.deepEqual(flat("ジャーマ工房所属フィクサー サマー", "……やめてくれ"), [-8], "unconditional own -8 must be applied");
  assert.deepEqual(flat("ラ・マンチャランド 王子", "硬血式グレイブ"), [1, 1], "演技集中 is S1S2/S3/S4 scoped, so S0 gets no bonus; 与ダメージ-5 / 被ダメージ+3 on others must not enter own damage");
});


test("critical-only cap formula is not added to normal damage and target condition remains conditional", () => {
  const r = record([""]);
  r.skill.effect = "対象の束縛の数だけクリティカルダメージ量増加（最大5）";
  const fd = flatDamage(r);
  assert.deepEqual(arr(fd.flatDice), [0]);
  assert.deepEqual(arr(fd.critDice), [0], "target-bound critical damage is not unconditional");
  assert.equal(fd.critCandidates.length, 1);
  assert.equal(fd.critCandidates[0].value, 5);
  assert.equal(fd.critCandidates[0].targetConditions[0].value, "束縛");
});


test("full-width percent damage change is excluded", () => {
  assert.deepEqual(arr(flatDamage(record(["対象が振幅変換状態ならこのダイスのダメージ量+50％"])).flatDice), [0]);
  assert.deepEqual(arr(flatDamage(record(["このダイスのダメージ量+50%"])).flatDice), [0]);
});


test("match-win quoted fixed damage grant is not added to HP damage EV", () => {
  const r = record([""]);
  r.persona.unique_buffs = [{ name: "貫く剣", max: 1, desc: "[1R]マッチ勝利時、全ダイスに「的中時、固定HPダメージ2を与える」を付与" }];
  assert.deepEqual(arr(flatDamage(r).flatDice), [0]);
});


test("conditional skill usage exposes that skill's damage EV", () => {
  const defaults = { critRate: { type: "number", value: "0" }, targetCount: { type: "number", value: "1" }, sort: { type: "select-one", value: "selected" }, includePassive: { type: "checkbox", checked: false }, includeEffect: { type: "checkbox", checked: false }, includeExtra: { type: "checkbox", checked: true }, includeConditional: { type: "checkbox", checked: false } };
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
  vm.runInContext(script + "\nglobalThis.api={records,flatDamage,damageValue,damageBreakdown};", ctx);
  const row = ctx.api.records.find(r => r.persona.name.includes("涙で研ぎ澄まされた剣") && r.skill.name === "アルカナ・ピアース" && r.conditionalSkill);
  assert.ok(row, "条件成立時に使用するスキルが検出される");
  assert.equal(row.conditionalSkill.name, "アルカナ・ティアー・アンド・ピアース");
  const derived = ctx.api.records.find(r => r.persona.name === row.persona.name && r.skill.name === "アルカナ・ティアー・アンド・ピアース");
  assert.ok(derived, "派生先スキル自体もランキング行として存在する");
  assert.deepEqual(Array.from(ctx.api.flatDamage(row).flatDice), [0, 0, 0], "最大7の深い涙比例ダメージは通常補正にしない");
  assert.deepEqual(Array.from(ctx.api.flatDamage(derived).flatDice), [0, 0, 0], "最大8の深い涙比例ダメージも通常補正にしない");
  assert.equal(ctx.api.damageValue(derived), 42, "25-2d10を3回振る基礎EV42だけを資源未考慮の値として示す");
  assert.equal(row.conditionalSkill.damageEV, 42);
  assert.ok(ctx.api.damageBreakdown(row).some(x => x.includes("条件成立時に使用するスキル「アルカナ・ティアー・アンド・ピアース」ダメージEV +42")), "replacement damage remains visible in the damage view");
  assert.ok(!row.effectCandidates.some(x => /ダメージEV/.test(String(x.label || ""))), "replacement damage cannot be a match-power candidate");
});
