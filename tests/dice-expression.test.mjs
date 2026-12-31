import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

function loadGenerator() {
  const context = { window: {}, console, setTimeout, clearTimeout, Blob, URL };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL("../js/generator.js", import.meta.url), "utf8"), context);
  return context.window.LBT_gen;
}

function assertNear(actual, expected, message) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-6,
    message || `expected ${expected}, got ${actual}`);
}


function compileBcdiceIntegerExpression(expression, buffName) {
  const jsExpression = String(expression)
    .replaceAll(`{${buffName}}`, "x")
    .replace(/(\([^()]*\)|x)\/(\d+)F/g, "Math.floor(($1)/$2)");
  return new Function("x", "return " + jsExpression);
}

function createState() {
  return {
    charName: "式検証", plName: "", color: "#c8a84b", hp: 100, san: 45, speed: "1d5", bullets: "×", resS: "普通", resP: "普通", resB: "普通", initiative: 0,
    personaSrc: null, supports: [], enhancements: [], defaultStatuses: null, uniqueBuffs: [], customStatuses: [], egoSlots: {}, pas: { name: "", cond: "", always: "", effect: "" }, pas2Enabled: false, pas2: { name: "", cond: "", effect: "" }, deathSupport: null,
    spirit: "", spiritAlways: "", spiritMorale: "", spiritConfuse: "", formulas: [], builtinFormulasOverride: {}, autoFml: true, moraleLine: "12", extraCmd: "", outputExclude: {}, ui: {}, inventory: [],
    skills: []
  };
}

test("d値・d数は中括弧付きCCFOLIA式を二重化せず、そのまま補正へ出力する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.skills = [{ rank: "スキル1", name: "式スキル", type: "打撃", effect: "", dPlus: true, dCnt: true, dPlusLabel: "{強化値}/10", dCntLabel: "{追加数}/10", dVarPlace: "status", dice: [{ roll: "2d6", effect: "" }] }];

  const palette = generator.buildPalette(state);
  const json = generator.buildCcfoliaJSON(state);
  const statusLabels = json.data.status.map((entry) => entry.label);

  assert.match(palette, /\(2\+\{追加数\}\/10\)d\(6-\{強化値\}\/10-\(\{麻痺\}\*4\+5\)\/9\)/);
  assert.equal(palette.includes("{{強化値}/10}"), false);
  assert.equal(palette.includes("{{追加数}/10}"), false);
  assert.equal(statusLabels.includes("{強化値}/10"), false);
  assert.equal(statusLabels.includes("{追加数}/10"), false);
});

test("中括弧付きの単純変数は二重化せず、JSONでは中身の変数名として登録する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.skills = [{ rank: "スキル1", name: "変数スキル", type: "打撃", effect: "", dPlus: true, dPlusLabel: "{補正値}", dVarPlace: "status", dice: [{ roll: "1d4", effect: "" }] }];

  const palette = generator.buildPalette(state);
  const json = generator.buildCcfoliaJSON(state);
  const statusLabels = json.data.status.map((entry) => entry.label);

  assert.match(palette, /1d\(4\+\{補正値\}-\(\{麻痺\}\*4\+5\)\/9\)/);
  assert.equal(palette.includes("{{補正値}}"), false);
  assert.equal(statusLabels.includes("補正値"), true);
  assert.equal(statusLabels.includes("{補正値}"), false);
});

test("変数名決定欄の従来どおりの単純な変数名は自動で中括弧化され、JSONへ登録する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.skills = [{ rank: "スキル1", name: "従来変数スキル", type: "打撃", effect: "", dPlus: true, dCnt: true, dPlusLabel: "補正値", dCntLabel: "追加数", dVarPlace: "status", dice: [{ roll: "2d6", effect: "" }] }];

  const palette = generator.buildPalette(state);
  const json = generator.buildCcfoliaJSON(state);
  const statusLabels = json.data.status.map((entry) => entry.label);

  assert.match(palette, /\(2\+\{追加数\}\)d\(6\+\{補正値\}-\(\{麻痺\}\*4\+5\)\/9\)/);
  assert.equal(statusLabels.includes("補正値"), true);
  assert.equal(statusLabels.includes("追加数"), true);
});

test("d値・d数の中括弧付き式は除数を固定せず、入力した数値のまま出力する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.skills = [{ rank: "スキル1", name: "任意除数スキル", type: "打撃", effect: "", dPlus: true, dCnt: true, dPlusLabel: "{威力補正}/3", dCntLabel: "{追加数}/20", dVarPlace: "status", dice: [{ roll: "4d8", effect: "" }] }];

  const palette = generator.buildPalette(state);

  assert.match(palette, /\(4\+\{追加数\}\/20\)d\(8-\{威力補正\}\/3-\(\{麻痺\}\*4\+5\)\/9\)/);
  assert.equal(palette.includes("/10"), false);
});

test("d値のCCFOLIA式は加算・減算を明示選択できる", () => {
  const generator = loadGenerator();
  const state = createState();
  state.skills = [{ rank: "スキル1", name: "加減算スキル", type: "打撃", effect: "", dPlus: true, dPlusLabel: "{補正値}/3", dPlusOp: "plus", dVarPlace: "status", dice: [{ roll: "2d6", effect: "" }] }];

  const added = generator.buildPalette(state);
  state.skills[0].dPlusOp = "minus";
  const subtracted = generator.buildPalette(state);

  assert.match(added, /2d\(6\+\{補正値\}\/3-\(\{麻痺\}\*4\+5\)\/9\)/);
  assert.match(subtracted, /2d\(6-\{補正値\}\/3-\(\{麻痺\}\*4\+5\)\/9\)/);
});

test("戦術スキル効果の複数段落は実改行で分断せず、CCFOLIAの\\n挿入として一つのコマンドに保持する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.skills = [{
    rank: "スキル1", name: "改行検証", type: "打撃",
    effect: "使用時：パワーを1得る\nマッチ勝利時：保護を1得る",
    dice: [{ roll: "1d6", effect: "" }]
  }];

  const palette = generator.buildPalette(state);
  assert.match(palette, /効果：▶︎使用時：パワーを1得る\\n▶︎マッチ勝利時：保護を1得る/);
  assert.doesNotMatch(palette, /効果：▶︎使用時：パワーを1得る\n▶︎マッチ勝利時：保護を1得る/);
});


test("固有バフ由来の自動代入式は四則演算だけで出力し、閾値比較・floorを生成しない", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{
    name: "指令の加護",
    max: 9,
    desc: "数値/3だけダメージ量増加。数値が9ならマッチ威力+1"
  }];

  const formulas = generator.resolveFormulas(state);
  const dm = formulas.find((formula) => formula.name === "DM");
  const mt = formulas.find((formula) => formula.name === "MT");
  const mdt = formulas.find((formula) => formula.name === "MDT");

  assert.match(dm.expr, /\(\{指令の加護\}\/3F\)/);
  assert.doesNotMatch(dm.expr, /floor|>=|<=|>|</);
  // 最大値9との完全一致は、整数入力0〜9で9のときだけ1になる。
  const exactMatch = generator.collectOwnUniqueScales(state).find((entry) => entry.buff === "指令の加護" && entry.kind === "match");
  const evaluateMatch = compileBcdiceIntegerExpression(exactMatch.expr, "指令の加護");
  for (let value = 0; value <= 9; value++) {
    assertNear(evaluateMatch(value), value === 9 ? 1 : 0, "固有値=" + value);
  }
  assert.doesNotMatch(mt.expr, /floor|>=|<=|>|</);
  assert.doesNotMatch(mdt.expr, /floor|>=|<=|>|</);
});


test("他ステータスを分子に持つスケーリング記述は固有バフの式へ注入しない", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name: "別分子", max: 20, desc: "自分の呼吸/5だけダメージ量増加。自分の電圧3ごとにマッチ威力+1" }];

  const formulas = generator.resolveFormulas(state);
  const mt = formulas.find((f) => f.name === "MT");
  const dm = formulas.find((f) => f.name === "DM");
  assert.equal(mt.expr.includes("別分子"), false);
  assert.equal(dm.expr.includes("別分子"), false);
});

test("固有バフ名を分子にしたスケーリング記述はそのバフの変数を式へ注入する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name: "指令の加護", max: 9, desc: "指令の加護/3だけダメージ量増加" }];

  const dm = generator.resolveFormulas(state).find((f) => f.name === "DM");
  assert.match(dm.expr, /\(\{指令の加護\}\/3F\)/);
});

test("上限が閾値の2倍以上ある固有バフも、整数全域で正確な0/1条件にする", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name: "呼吸加護", max: 20, desc: "数値が3以上ならマッチ威力+1" }];

  const parsed = generator.collectOwnUniqueScales(state).find((entry) => entry.buff === "呼吸加護" && entry.kind === "match");
  assert.ok(parsed);
  const evaluate = compileBcdiceIntegerExpression(parsed.expr, "呼吸加護");
  for (let value = 0; value <= 20; value++) {
    assertNear(evaluate(value), value >= 3 ? 1 : 0, "固有値=" + value);
  }
});


test("被ダメージ量のスケーリングは守備判定のDTへ注入せず、カルマ等をDTから除く", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name: "カルマ", max: 20, desc: "数値/2だけ被ダメージ量増加（最大10）" }];

  const formulas = generator.resolveFormulas(state);
  const dt = formulas.find((formula) => formula.name === "DT");

  assert.doesNotMatch(dt.expr, /カルマ/);
  assert.equal(formulas.some((formula) => /カルマ/.test(formula.expr)), false);
});


test("代入式のfloor・切り捨て関数はCCFOLIA・BCDICE互換の括弧付き四則演算へ正規化する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.builtinFormulasOverride = { DT: "{共鳴}+floor({忍耐}/2)+floor(({守備威力}+1)/3)" };
  state.formulas = [{ id: "f1", name: "SP", expr: "切り捨て({パワー}/4)" }];

  const formulas = generator.resolveFormulas(state);
  const dt = formulas.find((formula) => formula.name === "DT");
  const sp = formulas.find((formula) => formula.name === "SP");

  assert.equal(dt.expr, "{共鳴}+({忍耐}/2)+(({守備威力}+1)/3)");
  assert.equal(sp.expr, "({パワー}/4)");
  assert.doesNotMatch(generator.buildPalette(state), /floor|切り捨て/);
});


test("守備威力は「進むべき守備」を得たときだけ DT が参照し、得ていなければ params にも出さない", () => {
  const generator = loadGenerator();
  const state = createState();

  const json = generator.buildCcfoliaJSON(state);
  const paramLabels = json.data.params.map((entry) => entry.label);
  const dt = generator.resolveFormulas(state).find((formula) => formula.name === "DT");
  const mdt = generator.resolveFormulas(state).find((formula) => formula.name === "MDT");

  /* 補強が無いのに守備威力を引く式を持たない。0 で補完すると
     「使うことのないラベル」が利用者をurve 表示AMA ため、参照もラベルも出さない。 */
  assert.equal(dt.expr.includes("{守備威力}"), false, "補強が無いのに DT が守備威力を参照する");
  assert.equal(mdt.expr.includes("{守備威力}"), false, "補強が無いのに MDT が守備威力を参照する");
  assert.equal(paramLabels.includes("守備威力"), false, "補強が無いのに params へ守備威力が出る");

  /* 参照ラベルは必ず定義されている、という安全網は残す。 */
  const known = new Set([...json.data.status.map((e) => e.label), ...paramLabels]);
  generator.resolveFormulas(state).forEach((formula) => {
    (formula.expr.match(/\{[^{}]+\}/g) || []).forEach((token) => {
      assert.equal(known.has(token.slice(1, -1)), true, `${formula.name} の参照ラベルが未定義`);
    });
  });
});

test("「進むべき守備」を得ると DT が守備威力を参照し、ラベルも出る", () => {
  const generator = loadGenerator();
  const state = createState();
  state.enhancements = [...(state.enhancements || []), { name: "進むべき守備", rank: 0, level: 3, slot: "normal" }];

  const json = generator.buildCcfoliaJSON(state);
  const dt = generator.resolveFormulas(state).find((formula) => formula.name === "DT");
  const mdt = generator.resolveFormulas(state).find((formula) => formula.name === "MDT");
  assert.equal(dt.expr.includes("{守備威力}"), true, "補強があれば DT が守備威力を引く");
  assert.equal(mdt.expr.includes("{守備威力}"), true, "補強があれば MDT も守備威力を引く");
  assert.equal(json.data.params.find((entry) => entry.label === "守備威力") !== undefined, true, "ラベルも出る");
});


test("自動代入式のPALETTE・CCFOLIA JSON出力にも非対応演算子を残さない", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{
    name: "人差し指の加護",
    max: 10,
    desc: "数値/10だけダメージ量増加。数値が10ならダメージ量増加+1"
  }];

  const palette = generator.buildPalette(state);
  const json = generator.buildCcfoliaJSON(state);
  const encoded = JSON.stringify(json);

  assert.ok(palette.includes("//DM=") && palette.includes("{人差し指の加護}/10"));
  assert.doesNotMatch(palette, /floor|>=|<=|>/);
  assert.doesNotMatch(encoded, /floor|>=|<=|>/);
});


test("指令の加護は計算式の互換化後も固有バフ本体と出力へ残る", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{
    name: "指令の加護",
    type: "バフ",
    initial: 0,
    max: 9,
    desc: "数値/3だけダメージ量増加、数値が9ならマッチ威力+1",
    place: "status"
  }];

  const json = generator.buildCcfoliaJSON(state);
  const palette = generator.buildPalette(state);
  const status = json.data.status.find((entry) => entry.label === "指令の加護");

  assert.equal(status?.label, "指令の加護");
  assert.equal(status?.value, 0);
  assert.equal(status?.max, 9);
  assert.match(palette, /【指令の加護】/);
  assert.match(palette, /数値\/3だけダメージ量増加/);
  assert.match(palette, /指令の加護\+1/);
  assert.match(palette, /指令の加護-1/);
});

/* 組込式は generator.js の DEF_FMLS と OtherSections.js の DEFAULT_FMLs に
   二重に定義されている。片方だけ直すと、設定画面の表示と実際の出力が
   食い違う（この不具合で一度取りこぼした）。同じ内容に保たせる。 */
test("通常守備とマッチ可能守備でDT/MDTを使い分け、マッチ威力補正を限定適用する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.skills = [
    { rank: "スキル0", name: "通常防御", type: "防御", effect: "", dice: [{ roll: "1d6", effect: "" }] },
    { rank: "スキル1", name: "通常反撃", type: "斬撃反撃", effect: "", dice: [{ roll: "1d6", effect: "" }] },
    { rank: "スキル2", name: "マッチ可能防御", type: "マッチ可能防御", effect: "", dice: [{ roll: "1d6", effect: "" }] },
    { rank: "スキル3", name: "マッチ可能反撃", type: "マッチ可能斬撃反撃", effect: "", dice: [{ roll: "1d6", effect: "" }] },
    { rank: "スキル4", name: "条件付きマッチ防御", type: "防御", effect: "使用時：防御態勢ならこのスキルをマッチ可能防御に変更", dice: [{ roll: "1d6", effect: "" }] }
  ];
  state.uniqueBuffs = [{ name: "マッチ補正の加護", max: 9, desc: "数値/3だけマッチ威力" }];
  state.supports = [{ name: "E.G.O同化", effect: "" }];
  state.egoSlots = { ZAYIN: { sub_skills: [
    { no: 1, name: "同化マッチ防御", attr: "マッチ可能防御", effect: "", dice: [{ roll: "1d6", effect: "" }] },
    { no: 2, name: "同化条件付き防御", attr: "防御", effect: "防御態勢ならマッチ可能防御に変更", dice: [{ roll: "1d6", effect: "" }] }
  ] } };

  const formulas = generator.resolveFormulas(state);
  const dt = formulas.find((formula) => formula.name === "DT");
  const mdt = formulas.find((formula) => formula.name === "MDT");
  const palette = generator.buildPalette(state);

  assert.ok(dt.expr.includes("{スキル威力}"));
  assert.ok(mdt.expr.includes("{スキル威力}"));
  assert.equal(dt.expr.includes("{マッチ威力増加}"), false);
  assert.equal(dt.expr.includes("{マッチ威力低下}"), false);
  assert.match(mdt.expr, /\{マッチ威力増加\}/);
  assert.match(mdt.expr, /\{マッチ威力低下\}/);
  assert.match(mdt.expr, /\(\{マッチ補正の加護\}\/3F\)/);
  assert.ok(palette.includes("+{DT} 0：判定"));
  assert.ok(palette.includes("+{DT} 1：判定"));
  assert.ok(palette.includes("+{MDT} 2：判定"));
  assert.ok(palette.includes("+{MDT} 3：判定"));
  assert.ok(palette.includes("+{DT} 4：判定（通常時）"));
  assert.ok(palette.includes("+{MDT} 4：判定（条件成立時）"));
  assert.ok(palette.includes("+{MDT} 同化1：判定"));
  assert.ok(palette.includes("+{DT} 同化2：判定（通常時）"));
  assert.ok(palette.includes("+{MDT} 同化2：判定（条件成立時）"));
});
test("設定画面の組込式と生成器の DEF_FMLS が一致する", () => {
  const fs = readFileSync(new URL("../js/generator.js", import.meta.url), "utf8");
  const os = readFileSync(new URL("../js/OtherSections.js", import.meta.url), "utf8");
  const grab = (src, marker) => {
    const body = src.slice(src.indexOf(marker));
    const names = ["MT", "DM", "DT", "MDT", "QB"];
    return names.map((n) => {
      const i = body.indexOf(`name: "${n}"`);
      return body.slice(i, i + 260).match(/expr:\s*"([^"]+)"/)?.[1] || "";
    });
  };
  assert.deepEqual(grab(os, "const DEFAULT_FMLs = ["), grab(fs, "const DEF_FMLS = ["));
});



test("自分の固有値を参照するスキル効果は、そのスキル専用の代入式へ反映する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"あなたの盾", max:10, initial:0, desc:"" }];
  state.skills = [
    { rank:"スキル1", name:"盾を用いる一撃", type:"斬撃", effect:"自分のあなたの盾が5以上ならスキル威力+2", dice:[{ roll:"1d6", effect:"" }] },
    { rank:"スキル2", name:"通常攻撃", type:"斬撃", effect:"", dice:[{ roll:"1d6", effect:"" }] }
  ];

  const formulas = generator.resolveFormulas(state);
  const skillOneMatch = formulas.find((formula) => formula.name === "MT_S1");
  const skillOneDamage = formulas.find((formula) => formula.name === "DM_S1");

  assert.ok(skillOneMatch, "参照したスキルには専用マッチ式を生成する");
  assert.ok(skillOneDamage, "参照したスキルには専用ダメージ式を生成する");
  assert.match(skillOneMatch.expr, /あなたの盾/);
  assert.match(skillOneDamage.expr, /あなたの盾/);
  assert.equal(formulas.some((formula) => formula.name === "MT_S2"), false,
    "参照していない別スキルへ補正を広げない");

  const palette = generator.buildPalette(state);
  assert.match(palette, /\{MT_S1\} 1：マッチ/);
  assert.match(palette, /\{DM_S1\} 1：ダメージ/);
  assert.match(palette, /\{MT\} 2：マッチ/);
});

test("固有値を参照するダイス本文のd値補正は指定ダイスだけへ反映する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"デリバリーキャリア", max:20, initial:0, desc:"" }];
  state.skills = [{
    rank:"スキル4", name:"配達補助", type:"斬撃", effect:"",
    dice:[
      { roll:"1d8", effect:"" },
      { roll:"1d8", effect:"自分のデリバリーキャリア10ごとにスキルd値+1" }
    ]
  }];

  const parsed = generator.collectOwnUniqueScales(state);
  assert.ok(parsed.some((entry) => entry.kind === "dPlus" && entry.buff === "デリバリーキャリア" && entry.scope.die === 2), "2個目のダイス効果をパーサーが取得する: " + JSON.stringify(parsed));
  const formulas = generator.resolveFormulas(state);
  assert.ok(formulas.some((formula) => formula.name === "DPLUS_S4_D2"),
    "2個目のダイス用d値式を作る");
  assert.equal(formulas.some((formula) => formula.name === "DPLUS_S4_D1"), false,
    "1個目のダイスには適用しない");

  const palette = generator.buildPalette(state);
  assert.match(palette, /1d\(8\+\{DPLUS_S4_D2\}-/);
  assert.doesNotMatch(palette, /1d\(8\+\{DPLUS_S4_D1\}-/);
});

test("敵・味方・対象など外部の固有状態は自分の攻撃式へ取り込まない", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"あなたの盾", max:10, initial:0, desc:"" }];
  state.skills = [
    { rank:"スキル1", name:"対象状態参照", type:"斬撃", effect:"対象のあなたの盾が5以上ならスキル威力+2", dice:[{ roll:"1d6", effect:"" }] },
    { rank:"スキル2", name:"敵状態参照", type:"斬撃", effect:"敵のあなたの盾が5以上ならダメージ量+3", dice:[{ roll:"1d6", effect:"" }] }
  ];
  state.supports = [{ name:"支援効果", effect:"自分のあなたの盾が5以上ならスキル威力+9" }];

  const formulas = generator.resolveFormulas(state);
  assert.equal(formulas.some((formula) => /^(?:MT|DM)_S[12]$/.test(formula.name)), false);
  assert.doesNotMatch(formulas.find((formula) => formula.name === "DM").expr, /あなたの盾/);
});

test("装備中人格のパッシブが参照する自己固有値は共通式へ反映する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"巳腕", max:3, initial:0, desc:"" }];
  state.pas.effect = "対象に呪殺【毒】があるなら、自分の巳腕1ごとにダメージ量+1";
  // 対象側の状態条件が混在する文は外部条件を含むため、本人の共通式へ入れない。
  const unsafe = generator.resolveFormulas(state);
  assert.doesNotMatch(unsafe.find((formula) => formula.name === "DM").expr, /巳腕/);

  state.pas.effect = "自分の巳腕1ごとにダメージ量+1";
  const parsed = generator.collectOwnUniqueScales(state);
  assert.ok(parsed.some((entry) => entry.buff === "巳腕" && entry.kind === "damage"), "自己固有を参照するパッシブを抽出する: " + JSON.stringify(parsed));
  const safe = generator.resolveFormulas(state);
  assert.match(safe.find((formula) => formula.name === "DM").expr, /巳腕/);
});


test("敵という文字を含む固有名称でも、自分の固有として参照していれば適用する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"敵陣走破", max:5, initial:0, desc:"" }];
  state.skills = [{
    rank:"スキル3", name:"月刀撃", type:"斬撃",
    effect:"自分の敵陣走破の数だけダメージ量+1（最大5）",
    dice:[{ roll:"1d6", effect:"" }]
  }];

  const parsed = generator.collectOwnUniqueScales(state);
  assert.ok(parsed.some((entry) => entry.buff === "敵陣走破" && entry.kind === "damage"), "名称に敵を含む自己固有を外部対象として誤除外しない: " + JSON.stringify(parsed));
  const formulas = generator.resolveFormulas(state);
  const scopedDamage = formulas.find((formula) => formula.name === "DM_S3");
  assert.ok(scopedDamage, "自分の敵陣走破を参照したスキルには専用式ができる");
  assert.match(scopedDamage.expr, /敵陣走破/);
});


test("自分の固有状態なら条件は参照スキルだけに適用する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"守る剣", max:1, initial:0, desc:"" }];
  state.skills = [
    { rank:"スキル1", name:"守る剣の一撃", type:"斬撃", effect:"自分が守る剣状態ならマッチ威力+1", dice:[{ roll:"1d6", effect:"" }] },
    { rank:"スキル2", name:"通常の一撃", type:"斬撃", effect:"", dice:[{ roll:"1d6", effect:"" }] }
  ];
  const formulas = generator.resolveFormulas(state);
  assert.match(formulas.find((f)=>f.name==="MT_S1").expr,/守る剣/);
  assert.equal(formulas.some((f)=>f.name==="MT_S2"),false);
});

test("自分の固有値から一定値を引いた補正を差し引き式として計算する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"探求した知識", max:4, initial:0, desc:"" }];
  state.skills = [{ rank:"スキル3", name:"知識を開く", type:"打撃", effect:"自分の探求した知識-1だけスキル威力増加", dice:[{roll:"1d6",effect:""}] }];
  const formula = generator.resolveFormulas(state).find((f)=>f.name==="MT_S3");
  assert.ok(formula);
  assert.match(formula.expr,/\(\{探求した知識\}-1\)/);
});

test("ダイス威力の補正はd値として指定ダイスだけに反映する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"戦闘感覚", max:3, initial:0, desc:"" }];
  state.skills = [{
    rank:"スキル4-1",name:"火炎弾",type:"斬撃",effect:"",
    dice:[{roll:"1d6",effect:"自分の戦闘感覚1ごとにダイス威力+1"} ,{roll:"1d6",effect:""}]
  }];
  const formula = generator.resolveFormulas(state).find((f)=>f.name==="DPLUS_S4_1_D1");
  assert.ok(formula);
  assert.match(formula.expr,/戦闘感覚/);
  assert.equal(generator.resolveFormulas(state).some((f)=>f.name==="DPLUS_S4_1_D2"),false);
});

test("最初・最後のダイス指定は該当ダイスだけに固有補正を適用する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{name:"血炎",max:3,initial:0,desc:""}];
  state.skills = [{
    rank:"スキル4",name:"血炎乱舞",type:"斬撃",effect:"自分が血炎を持つ状態なら最後のダイスのダメージ量+2",
    dice:[{roll:"1d6",effect:""},{roll:"1d6",effect:""}]
  }];
  const formulas = generator.resolveFormulas(state);
  const lastDieFormula=formulas.find((f)=>f.name==="DM_S4_D2");
  assert.ok(lastDieFormula,"最後のダイス専用DM式を作る");
  assert.match(lastDieFormula.expr,/血炎/);
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="血炎"&&entry.kind==="damage");
  assert.ok(parsed);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr, "血炎");
  assertNear(evaluate(0),0,"状態がないとき補正しない");
  for(let value=1;value<=3;value++)assertNear(evaluate(value),2,"状態を保有中は+2");
  assert.equal(formulas.some((f)=>f.name==="DM_S4_D1"),false,"最初のダイスには波及しない");
});

test("複数補正が同じ文章にある場合は、固有値参照の後ろにある対象だけに倍率を適用する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{name:"生体材料",max:20,initial:0,desc:""}];
  state.skills = [{
    rank:"スキル4-1",name:"ティビア",type:"斬撃",
    effect:"自分の生体材料を最大20まで消費し、消費した生体材料3ごとにダメージ量+1（最大7）。スキル威力+2",
    dice:[{roll:"1d8",effect:""}]
  }];
  const formulas = generator.resolveFormulas(state);
  assert.equal(formulas.some((f)=>f.name==="MT_S4_1"),false,"先に記述された固定スキル威力+2を、生体材料の倍率として拾わない");
  const damage = formulas.find((f)=>f.name==="DM_S4_1");
  assert.ok(damage,"固有値参照が付いているダメージ補正は対象スキルだけに作る");
  assert.match(damage.expr,/生体材料/);
});


test("このスキルが固有フラグ付きスキルなら、同名接頭辞の別固有を重複適用しない", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [
    { name:"指令", max:1, initial:0, desc:"" },
    { name:"指令の印", max:1, initial:0, desc:"" }
  ];
  state.skills = [{
    rank:"スキル4",name:"指令の印の一撃",type:"斬撃",
    effect:"このスキルが指令の印スキルならスキル威力+2",
    dice:[{roll:"1d6",effect:""}]
  }];
  const parsed = generator.collectOwnUniqueScales(state);
  assert.equal(parsed.filter((entry)=>entry.kind==="skill").length,1);
  assert.equal(parsed[0].buff,"指令の印");
  const formula = generator.resolveFormulas(state).find((entry)=>entry.name==="MT_S4");
  assert.ok(formula);
  assert.match(formula.expr,/指令の印/);
});

test("外部対象の条件の後ろにある自己固有名があっても攻撃式へ混入しない", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{name:"生体材料",max:20,initial:0,desc:""}];
  state.skills = [{
    rank:"スキル4",name:"外部条件の後ろの自己固有",type:"斬撃",
    effect:"対象の出血が6以上なら、自分の生体材料3ごとにダメージ量+1",
    dice:[{roll:"1d6",effect:""}]
  }];
  const parsed = generator.collectOwnUniqueScales(state);
  assert.equal(parsed.length,0);
  const formulas = generator.resolveFormulas(state);
  assert.equal(formulas.some((entry)=>entry.name==="DM_S4"),false);
});


test("固有欄の「数値」は、その説明文の所有者自身の値として自動計算する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{
    name:"指令の加護",max:9,initial:0,
    desc:"数値/3だけダメージ量増加。数値が9ならマッチ威力+1"
  }];
  const parsed=generator.collectOwnUniqueScales(state);
  assert.ok(parsed.some((entry)=>entry.buff==="指令の加護"&&entry.kind==="damage"));
  assert.ok(parsed.some((entry)=>entry.buff==="指令の加護"&&entry.kind==="match"));
  const formulas=generator.resolveFormulas(state);
  const damage=formulas.find((f)=>f.name==="DM");
  const match=formulas.find((f)=>f.name==="MT");
  assert.equal((damage.expr.match(/\{指令の加護\}\/3F/g)||[]).length,1,"既存共通解析と重複して加算しない");
  assert.match(match.expr,/\{指令の加護\}/);
});


test("固有欄の静的効果は、固有値を1以上保有する条件付きで計算する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"自家発電",max:20,initial:0,desc:"スキル威力+2"}];
  const formulas=generator.resolveFormulas(state);
  const mt=formulas.find((f)=>f.name==="MT");
  const dm=formulas.find((f)=>f.name==="DM");
  assert.match(mt.expr,/自家発電/);
  assert.match(dm.expr,/自家発電/);
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="自家発電"&&entry.kind==="skill");
  assert.ok(parsed);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr, "自家発電");
  for(let value=0;value<=20;value++)assertNear(evaluate(value),value>=1?2:0,"固有値="+value);
});

test("固有欄の段階表記1以上・指定値を、それぞれ閾値条件として扱う", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{
    name:"作品名：ティビア",max:10,initial:0,
    desc:"数値によって下記の効果を得る\n1以上：スキル威力+1\n5：ダメージ量+2"
  }];
  const formulas=generator.resolveFormulas(state);
  const mt=formulas.find((f)=>f.name==="MT");
  const dm=formulas.find((f)=>f.name==="DM");
  assert.match(mt.expr,/作品名：ティビア/);
  assert.match(dm.expr,/作品名：ティビア/);
  const parsed=generator.collectOwnUniqueScales(state);
  const atLeastOne=parsed.find((entry)=>entry.buff==="作品名：ティビア"&&entry.kind==="skill");
  const exactlyFive=parsed.find((entry)=>entry.buff==="作品名：ティビア"&&entry.kind==="damage");
  const evalAtLeastOne=compileBcdiceIntegerExpression(atLeastOne.expr, "作品名：ティビア");
  const evalExactlyFive=compileBcdiceIntegerExpression(exactlyFive.expr, "作品名：ティビア");
  for(let value=0;value<=10;value++){
    assertNear(evalAtLeastOne(value),value>=1?1:0,"1以上の閾値、固有値="+value);
    assertNear(evalExactlyFive(value),value===5?2:0,"5との完全一致、固有値="+value);
  }
});

test("固有説明文のS1・S2指定と句点後の補正を各スキル式へ継承する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"狙撃姿勢", max:1, initial:0, desc:"S1：スキル威力+1。ダメージ量+2\nS2：スキル威力+1。ダメージ量+4" }];
  state.skills = [1,2,3].map((rank) => ({ rank:"スキル"+rank, name:"狙撃"+rank, type:"貫通", effect:"", dice:[{roll:"1d6",effect:""}] }));
  const formulas = generator.resolveFormulas(state);
  for (const rank of [1,2]) {
    const mt = formulas.find((formula) => formula.name === "MT_S"+rank);
    const dm = formulas.find((formula) => formula.name === "DM_S"+rank);
    assert.ok(mt, "S"+rank+"のスキル威力式を生成する");
    assert.ok(dm, "S"+rank+"の句点後ダメージ式を生成する");
    assert.match(mt.expr,/狙撃姿勢/);
    assert.match(dm.expr,/狙撃姿勢/);
    assert.ok(dm.expr.includes(rank===1?"*2":"*4"));
  }
  assert.equal(formulas.some((formula) => formula.name === "MT_S3" || formula.name === "DM_S3"), false, "指定されていないS3へ固有補正を広げない");
  assert.doesNotMatch(formulas.find((formula) => formula.name === "MT").expr,/狙撃姿勢/,"スキル限定の固有効果を共通マッチ式へ混ぜない");
  assert.doesNotMatch(formulas.find((formula) => formula.name === "DM").expr,/狙撃姿勢/,"スキル限定の固有効果を共通ダメージ式へ混ぜない");
});

test("固有説明文の複数ランク表記S1S2は両スキルだけへ適用する", () => {
  const generator = loadGenerator();
  const state = createState();
  state.uniqueBuffs = [{ name:"演技集中", max:3, initial:0, desc:"S1S2のダメージ量が数値1ごとに1増加\nS3のスキル威力+1。数値1ごとにダメージ量+1（最大3）" }];
  state.skills = [1,2,3,4].map((rank) => ({ rank:"スキル"+rank, name:"演技"+rank, type:"斬撃", effect:"", dice:[{roll:"1d6",effect:""}] }));
  const formulas = generator.resolveFormulas(state);
  for (const rank of [1,2]) {
    const dm = formulas.find((formula) => formula.name === "DM_S"+rank);
    assert.ok(dm, "S"+rank+"にダメージ式を生成する");
    assert.match(dm.expr,/演技集中/);
    const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="演技集中"&&entry.kind==="damage"&&entry.scope.ranks);
    assert.ok(parsed,"S1/S2だけに固有値補正を抽出する");
    const evaluate=compileBcdiceIntegerExpression(parsed.expr, "演技集中");
    for(let value=0;value<=3;value++)assertNear(evaluate(value),value,"固有値="+value);
  }
  assert.ok(formulas.some((formula) => formula.name === "MT_S3" && formula.expr.includes("演技集中")));
  assert.ok(formulas.some((formula) => formula.name === "DM_S3" && formula.expr.includes("演技集中")));
  assert.equal(formulas.some((formula) => formula.name === "DM_S4"), false, "指定されていないS4には適用しない");
  assert.doesNotMatch(formulas.find((formula) => formula.name === "DM").expr,/演技集中/,"複数ランク指定を共通式に漏らさない");
});


test("対象との速度・状態比較を含む式は自己固有値計算に使わない", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"探求した知識",max:4,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル4",name:"対象比較",type:"斬撃",
    effect:"自分の探求した知識が対象より高ければスキル威力+2",
    dice:[{roll:"1d6",effect:""}]
  }];
  assert.equal(generator.collectOwnUniqueScales(state).length,0);
  assert.equal(generator.resolveFormulas(state).some((f)=>f.name==="MT_S4"),false);
});


test("固有欄の最大値条件は、数値が上限値と一致する場合だけ加算する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"敵陣走破",max:5,initial:0,desc:"最大値の場合、スキル威力+1"}];
  const parsed=generator.collectOwnUniqueScales(state);
  assert.ok(parsed.some((entry)=>entry.buff==="敵陣走破"&&entry.kind==="skill"));
  const formula=generator.resolveFormulas(state).find((entry)=>entry.name==="MT");
  assert.ok(formula);
  assert.ok(formula.expr.includes("敵陣走破"));
  const exact=parsed.find((entry)=>entry.buff==="敵陣走破"&&entry.kind==="skill");
  const evaluate=compileBcdiceIntegerExpression(exact.expr, "敵陣走破");
  for(let value=0;value<=5;value++)assertNear(evaluate(value),value===5?1:0,"固有値="+value);
});

test("固有印スキル条件は、印の付いた特定スキル式だけへ反映する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"指令",max:9,initial:0,desc:""}];
  state.skills=[
    {rank:"スキル1",name:"指令の印",type:"斬撃",effect:"このスキルが指令の印スキルならスキル威力+2",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル2",name:"通常攻撃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const formulas=generator.resolveFormulas(state);
  assert.match(formulas.find((entry)=>entry.name==="MT_S1").expr,/指令/);
  assert.equal(formulas.some((entry)=>entry.name==="MT_S2"),false);
  assert.doesNotMatch(formulas.find((entry)=>entry.name==="MT").expr,/指令/);
});


test("固有値に固定値を足した自己補正を、指定された派生スキルだけへ反映する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"戦闘感覚",max:3,initial:0,desc:"S4-2、S0-2のダメージ量が数値+1だけ増加"}];
  state.skills=[
    {rank:"スキル4-2",name:"派生攻撃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル4-1",name:"別派生",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル0-2",name:"基本派生",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const formulas=generator.resolveFormulas(state);
  const first=formulas.find((f)=>f.name==="DM_S4_2");
  const second=formulas.find((f)=>f.name==="DM_S0_2");
  assert.ok(first);
  assert.ok(second);
  assert.ok(first.expr.includes("{戦闘感覚}+1"));
  assert.ok(second.expr.includes("{戦闘感覚}+1"));
  assert.equal(formulas.some((f)=>f.name==="DM_S4_1"),false);
});

test("属性別の自己固有ダメージ補正は同属性スキルにだけ適用する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"憤怒加護",max:3,initial:0,desc:"数値だけ憤怒ダメージ量増加"}];
  state.skills=[
    {rank:"スキル1",name:"憤怒攻撃",type:"斬撃",sin:"憤怒",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル2",name:"色欲攻撃",type:"斬撃",sin:"色欲",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const formulas=generator.resolveFormulas(state);
  const rage=formulas.find((f)=>f.name==="DM_S1");
  assert.ok(rage);
  assert.ok(rage.expr.includes("{憤怒加護}"));
  assert.equal(formulas.some((f)=>f.name==="DM_S2"),false);
});


test("一つのダイスだけに固有d値補正があっても、他ダイスの既存d値自動検出を維持する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"デリバリーキャリア",max:20,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル4",name:"複合d値検証",type:"斬撃",
    effect:"このスキルのd値+1",
    dice:[
      {roll:"1d6",effect:""},
      {roll:"1d6",effect:"自分のデリバリーキャリア10ごとにスキルd値+1"}
    ]
  }];
  const palette=generator.buildPalette(state);
  assert.match(palette,/S4d値/,"d2限定固有補正があってもスキル共通の既存d値変数を残す");
  assert.match(palette,/DPLUS_S4_D2/,"固有d値補正は2個目のダイスにだけ足す");
});


test("一つの固有説明文に複数補正が読点で続いても、それぞれの条件を独立して解析する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{
    name:"指令の加護",max:9,initial:0,
    desc:"数値/3だけダメージ量増加、数値が9ならマッチ威力+1"
  }];
  const parsed=generator.collectOwnUniqueScales(state);
  const division=parsed.find((entry)=>entry.kind==="damage");
  const exact=parsed.find((entry)=>entry.kind==="match");
  assert.ok(division&&division.expr.includes("{指令の加護}/3F"),"数値/3だけは直接除算を維持する");
  assert.ok(exact,"9との完全一致式を生成する");
  const evaluateExact=compileBcdiceIntegerExpression(exact.expr, "指令の加護");
  for(let value=0;value<=9;value++)assertNear(evaluateExact(value),value===9?1:0,"完全一致、固有値="+value);
  const formulas=generator.resolveFormulas(state);
  const dm=formulas.find((f)=>f.name==="DM");
  const mt=formulas.find((f)=>f.name==="MT");
  assert.ok(dm.expr.includes("{指令の加護}/3F"));
  assert.ok(mt.expr.includes("{指令の加護}"));
  assert.doesNotMatch(mt.expr,/\{指令の加護\}\/3F/,"前段の直接除算をマッチ威力へ再利用しない");
});

test("固有説明文でスキル名を指定した追加効果は、そのスキル専用式だけへ反映する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"正午",max:1,initial:0,desc:"燃えたぎる一撃に下記の効果を追加\nダメージ量+5\n攻撃的中時、[振動爆発]"}];
  state.skills=[
    {rank:"スキル3",name:"茜さす剣",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル4-2",name:"燃えたぎる一撃",type:"斬撃",effect:"",dice:[{roll:"1d8",effect:""}]}
  ];
  const formulas=generator.resolveFormulas(state);
  const namedSkill=formulas.find((formula)=>formula.name==="DM_S4_2");
  assert.ok(namedSkill,"スキル名で指定された追加効果の専用式を生成する");
  assert.match(namedSkill.expr,/正午/);
  assert.match(namedSkill.expr,/\*5/);
  assert.equal(formulas.some((formula)=>formula.name==="DM_S3"),false,"別スキルには適用しない");
  assert.doesNotMatch(formulas.find((formula)=>formula.name==="DM").expr,/正午/,"全体ダメージ式にも混ぜない");
});

test("敵の印という名前の固有状態も、自分の値なら外部対象と誤認しない", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"敵の印",max:3,initial:0,desc:""}];
  state.skills=[{rank:"スキル2",name:"敵の印を使う",type:"斬撃",effect:"自分の敵の印1ごとにスキル威力+1",dice:[{roll:"1d6",effect:""}]}];
  const parsed=generator.collectOwnUniqueScales(state);
  assert.ok(parsed.some((entry)=>entry.buff==="敵の印"&&entry.kind==="skill"));
  const formula=generator.resolveFormulas(state).find((entry)=>entry.name==="MT_S2");
  assert.ok(formula);
  assert.match(formula.expr,/敵の印/);
});


test("固有欄の斬撃威力補正は斬撃スキルの式だけへ反映する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"研磨",max:10,initial:0,desc:"研磨が10以上の時、斬撃威力+1"}];
  state.skills=[
    {rank:"スキル1",name:"斬撃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル2",name:"横薙ぎ",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル3",name:"穿つ",type:"貫通",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const formulas=generator.resolveFormulas(state);
  assert.ok(formulas.some((f)=>f.name==="MT_S1"&&f.expr.includes("研磨")));
  assert.ok(formulas.some((f)=>f.name==="MT_S2"&&f.expr.includes("研磨")),"別名の斬撃スキルにも適用する");
  assert.equal(formulas.some((f)=>f.name==="MT_S3"),false,"貫通スキルに斬撃補正を広げない");
  assert.doesNotMatch(formulas.find((f)=>f.name==="MT").expr,/研磨/,"斬撃限定補正を共通式へ混ぜない");
});

test("補正文の後半に敵・対象の条件がある場合も、その文章全体を自己固有計算から除外する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"あなたの盾",max:10,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル1",name:"対象条件を含む攻撃",type:"斬撃",
    effect:"自分のあなたの盾が5以上ならスキル威力+2、対象の出血が6以上ならダメージ量+1",
    dice:[{roll:"1d6",effect:""}]
  }];
  assert.equal(generator.collectOwnUniqueScales(state).length,0);
  const formulas=generator.resolveFormulas(state);
  assert.equal(formulas.some((f)=>f.name==="MT_S1"||f.name==="DM_S1"),false);
});

test("固有欄内の自分の速度条件を、別の弾丸固有値の条件として誤参照しない", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{
    name:"弾丸-灼熱推進弾",max:20,initial:0,
    desc:"弾丸を消費するダイスのダメージ量+2。自分の速度が6以上なら追加でダメージ量+3"
  }];
  state.skills=[{
    rank:"スキル4",name:"弾丸攻撃",type:"斬撃",effect:"",
    dice:[{roll:"1d6",effect:"弾丸を1消費して攻撃"}]
  }];
  const parsed=generator.collectOwnUniqueScales(state);
  assert.equal(parsed.length,1,"速度条件の+3は弾丸の数値に結び付けない");
  assert.equal(parsed[0].scope.dieEffectContains,"弾丸");
  assert.ok(parsed[0].expr.includes("*2"));
});


test("固有欄の「20以上なら」は固有値20以上の条件として解釈する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{
    name:"デリバリーキャリア",max:20,initial:0,
    desc:"20以上ならマッチ威力増加1、斬撃ダメージ量増加2を得る"
  }];
  state.skills=[
    {rank:"スキル1",name:"一閃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル2",name:"貫通突き",type:"貫通",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const parsed=generator.collectOwnUniqueScales(state);
  const matchBonus=parsed.find((entry)=>entry.kind==="match");
  const slashDamage=parsed.find((entry)=>entry.kind==="damage");
  assert.ok(matchBonus&&matchBonus.expr.includes("デリバリーキャリア"));
  assert.equal(matchBonus.scope.type,"","斬撃ダメージ量の属性指定をマッチ威力へ漏らさない");
  assert.ok(slashDamage&&slashDamage.expr.includes("デリバリーキャリア"));
  assert.equal(slashDamage.scope.type,"斬撃");
  const matchEval=compileBcdiceIntegerExpression(matchBonus.expr, "デリバリーキャリア");
  const damageEval=compileBcdiceIntegerExpression(slashDamage.expr, "デリバリーキャリア");
  for(let value=0;value<=20;value++){
    assertNear(matchEval(value),value===20?1:0,"マッチ補正、固有値="+value);
    assertNear(damageEval(value),value===20?2:0,"斬撃ダメージ補正、固有値="+value);
  }
  const formulas=generator.resolveFormulas(state);
  assert.ok(formulas.find((entry)=>entry.name==="MT").expr.includes("デリバリーキャリア"));
  assert.ok(formulas.find((entry)=>entry.name==="DM_S1").expr.includes("デリバリーキャリア"));
  assert.equal(formulas.some((entry)=>entry.name==="DM_S2"),false,"斬撃ダメージ補正を貫通スキルへ適用しない");
  assert.doesNotMatch(formulas.find((entry)=>entry.name==="DM").expr,/デリバリーキャリア/);
});


test("スキル共通の固有d値・d数補正は、追加のダイス限定補正と共に指定ダイス式へ継承する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[
    {name:"全体D値",max:5,initial:0,desc:""},
    {name:"全体D数",max:5,initial:0,desc:""},
    {name:"限定D値",max:5,initial:0,desc:""},
    {name:"限定D数",max:5,initial:0,desc:""}
  ];
  state.skills=[{
    rank:"スキル4",name:"共通・個別d値テスト",type:"斬撃",
    effect:"自分の全体D値1ごとにスキルd値+1。自分の全体D数1ごとにスキルd数+1",
    dice:[
      {roll:"1d6",effect:""},
      {roll:"1d6",effect:"自分の限定D値1ごとにスキルd値+2。自分の限定D数1ごとにスキルd数+2"}
    ]
  }];
  const formulas=generator.resolveFormulas(state);
  const sharedPlus=formulas.find((f)=>f.name==="DPLUS_S4");
  const diePlus=formulas.find((f)=>f.name==="DPLUS_S4_D2");
  const sharedCount=formulas.find((f)=>f.name==="DCNT_S4");
  const dieCount=formulas.find((f)=>f.name==="DCNT_S4_D2");
  assert.ok(sharedPlus&&sharedPlus.expr.includes("全体D値"));
  assert.ok(diePlus&&diePlus.expr.includes("全体D値")&&diePlus.expr.includes("限定D値"));
  assert.ok(sharedCount&&sharedCount.expr.includes("全体D数"));
  assert.ok(dieCount&&dieCount.expr.includes("全体D数")&&dieCount.expr.includes("限定D数"));
  assert.doesNotMatch(sharedPlus.expr,/限定D値/);
  assert.doesNotMatch(sharedCount.expr,/限定D数/);
  const palette=generator.buildPalette(state);
  assert.match(palette,/DPLUS_S4_D2/);
  assert.match(palette,/DCNT_S4_D2/);
});


test("属性限定の固有値倍率は旧式の共通注入へ漏らさず、該当属性だけの式へ反映する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{
    name:"戦闘感覚",max:9,initial:0,
    desc:"斬撃スキル使用時、数値/3だけダメージ量増加"
  }];
  state.skills=[
    {rank:"スキル1",name:"一閃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル2",name:"穿つ",type:"貫通",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const formulas=generator.resolveFormulas(state);
  assert.ok(formulas.find((f)=>f.name==="DM_S1")?.expr.includes("戦闘感覚"));
  assert.equal(formulas.some((f)=>f.name==="DM_S2"),false);
  assert.doesNotMatch(formulas.find((f)=>f.name==="DM").expr,/戦闘感覚/,"共通DMへ漏らさない");
});


test("一つの固有説明文にS1とS2の補正が続く場合、それぞれのスキル式だけへ振り分ける", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"固有値",max:10,initial:0,desc:"S1のダメージ量+1、S2のダメージ量+2"}];
  state.skills=[
    {rank:"スキル1",name:"一閃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル2",name:"二閃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル3",name:"三閃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const formulas=generator.resolveFormulas(state);
  assert.ok(formulas.find((f)=>f.name==="DM_S1")?.expr.includes("固有値"));
  assert.ok(formulas.find((f)=>f.name==="DM_S2")?.expr.includes("固有値"));
  assert.equal(formulas.some((f)=>f.name==="DM_S3"),false);
  const parsed=generator.collectOwnUniqueScales(state).filter((entry)=>entry.buff==="固有値"&&entry.kind==="damage"&&entry.scope.ranks);
  const s1=parsed.find((entry)=>entry.scope.ranks.some((rank)=>rank.slot===1));
  const s2=parsed.find((entry)=>entry.scope.ranks.some((rank)=>rank.slot===2));
  assert.ok(s1&&s2,"S1とS2の補正をそれぞれ別に抽出する");
  const evaluate1=compileBcdiceIntegerExpression(s1.expr, "固有値");
  const evaluate2=compileBcdiceIntegerExpression(s2.expr, "固有値");
  assertNear(evaluate1(0),0);
  assertNear(evaluate1(1),1);
  assertNear(evaluate2(0),0);
  assertNear(evaluate2(1),2);
  assert.doesNotMatch(formulas.find((f)=>f.name==="DM").expr,/固有値/);
});

test("一つの固有説明文に斬撃・貫通ダメージ補正が続く場合、各属性の式だけへ振り分ける", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"固有値",max:10,initial:0,desc:"斬撃ダメージ量+1、貫通ダメージ量+2"}];
  state.skills=[
    {rank:"スキル1",name:"一閃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル2",name:"穿つ",type:"貫通",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const formulas=generator.resolveFormulas(state);
  assert.ok(formulas.find((f)=>f.name==="DM_S1")?.expr.includes("固有値"));
  assert.ok(formulas.find((f)=>f.name==="DM_S2")?.expr.includes("固有値"));
  assert.equal(formulas.find((f)=>f.name==="DM_S1").expr.includes("*2"),false);
  assert.equal(formulas.find((f)=>f.name==="DM_S2").expr.includes("*2"),true);
  assert.doesNotMatch(formulas.find((f)=>f.name==="DM").expr,/固有値/);
});


test("固有欄でスキル名と固有名の両方を指定した条件は、そのスキル専用式へ限定する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"連携",max:5,initial:0,desc:"燃えたぎる一撃に、連携が3以上ならダメージ量+1"}];
  state.skills=[
    {rank:"スキル4-2",name:"燃えたぎる一撃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル3",name:"別の一撃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const formulas=generator.resolveFormulas(state);
  assert.ok(formulas.find((f)=>f.name==="DM_S4_2")?.expr.includes("連携"));
  assert.equal(formulas.some((f)=>f.name==="DM_S3"),false);
  assert.doesNotMatch(formulas.find((f)=>f.name==="DM").expr,/連携/);
});


test("対象補正に付いた斬撃指定を、後続の別種別補正へ引き継がない", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"戦闘感覚",max:9,initial:0,desc:"斬撃ダメージ量+1、マッチ威力+2"}];
  state.skills=[
    {rank:"スキル1",name:"一閃",type:"斬撃",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル2",name:"穿つ",type:"貫通",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const parsed=generator.collectOwnUniqueScales(state);
  const damage=parsed.find((entry)=>entry.kind==="damage");
  const match=parsed.find((entry)=>entry.kind==="match");
  assert.equal(damage.scope.type,"斬撃");
  assert.equal(match.scope.type,"","斬撃ダメージの指定を後続のマッチ威力へ持ち越さない");
  const formulas=generator.resolveFormulas(state);
  assert.ok(formulas.find((entry)=>entry.name==="DM_S1")?.expr.includes("戦闘感覚"));
  assert.equal(formulas.some((entry)=>entry.name==="DM_S2"),false);
  assert.ok(formulas.find((entry)=>entry.name==="MT")?.expr.includes("戦闘感覚"));
});

test("スキル属性条件は同じ条件句に属する複数の補正へ共有する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"戦闘感覚",max:9,initial:0,desc:"斬撃スキルなら、ダメージ量+1、マッチ威力+2"}];
  const parsed=generator.collectOwnUniqueScales(state);
  assert.equal(parsed.length,2);
  assert.ok(parsed.every((entry)=>entry.scope.type==="斬撃"));
});


test("一つの固有説明に複数属性のダメージ補正がある場合、属性ごとに別のスキルへ適用する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"戦闘感覚",max:3,initial:0,desc:"数値だけ憤怒ダメージ量増加2、暴食ダメージ量増加1"}];
  state.skills=[
    {rank:"スキル1",name:"憤怒攻撃",type:"斬撃",sin:"憤怒",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル2",name:"暴食攻撃",type:"斬撃",sin:"暴食",effect:"",dice:[{roll:"1d6",effect:""}]},
    {rank:"スキル3",name:"色欲攻撃",type:"斬撃",sin:"色欲",effect:"",dice:[{roll:"1d6",effect:""}]}
  ];
  const parsed=generator.collectOwnUniqueScales(state).filter((entry)=>entry.buff==="戦闘感覚"&&entry.kind==="damage");
  assert.ok(parsed.some((entry)=>entry.scope.sin==="憤怒"));
  assert.ok(parsed.some((entry)=>entry.scope.sin==="暴食"));
  const formulas=generator.resolveFormulas(state);
  assert.ok(formulas.some((entry)=>entry.name==="DM_S1"&&entry.expr.includes("戦闘感覚")));
  assert.ok(formulas.some((entry)=>entry.name==="DM_S2"&&entry.expr.includes("戦闘感覚")));
  assert.equal(formulas.some((entry)=>entry.name==="DM_S3"),false);
});


test("Nごとの固有値補正は小数でなく段階数を整数全域で正確に返す", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"段階試験",max:20,desc:"数値3ごとにダメージ量+1（最大7）"}];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="段階試験"&&entry.kind==="damage");
  assert.ok(parsed);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr, "段階試験");
  for(let value=0;value<=20;value++){
    assertNear(evaluate(value),Math.min(Math.floor(value/3),7),"固有値="+value);
  }
});

test("上限99の中間閾値も短い整数除算式で全域を正確に判定する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"広域段階",max:99,desc:"数値が50以上ならスキル威力+1"}];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="広域段階"&&entry.kind==="skill");
  assert.ok(parsed);
  assert.ok(parsed.expr.length < 40, "巨大な補間式を生成しない");
  const evaluate=compileBcdiceIntegerExpression(parsed.expr,"広域段階");
  for(let value=0;value<=99;value++){
    assertNear(evaluate(value),value>=50?1:0,"固有値="+value);
  }
});


test("上限が明記されないNごとの固有値補正も整数段階数として計算する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"段階上昇",max:12,desc:"数値4ごとにダメージ量+2"}];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="段階上昇"&&entry.kind==="damage");
  assert.ok(parsed);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr, "段階上昇");
  for(let value=0;value<=12;value++){
    assertNear(evaluate(value),Math.floor(value/4)*2,"固有値="+value);
  }
});

test("大きな最大値でも端点から数段階以内の閾値は正確な整数判定にする", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"大型端点",max:99,desc:"数値が3以上ならマッチ威力+1"}];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="大型端点"&&entry.kind==="match");
  assert.ok(parsed);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr, "大型端点");
  for(let value=0;value<=99;value++){
    assertNear(evaluate(value),value>=3?1:0,"固有値="+value);
  }
});


test("固有説明文のダメージ量減少は負の補正として保有中だけ適用する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"錆び",max:1,initial:0,desc:"ダメージ量減少3と振動付与量減少1を得る"}];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="錆び"&&entry.kind==="damage");
  assert.ok(parsed);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr, "錆び");
  assertNear(evaluate(0),0);
  assertNear(evaluate(1),-3);
  const dm=generator.resolveFormulas(state).find((entry)=>entry.name==="DM");
  assert.ok(dm.expr.includes("{錆び}"));
});

test("段階に比例する自己固有の威力補正は段階数に応じて上限まで増加する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"血染めの鋏の刃",max:3,initial:0,desc:"使用時：自分の血染めの鋏の刃の段階に比例し、マッチ威力+1（最大3）"}];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="血染めの鋏の刃"&&entry.kind==="match");
  assert.ok(parsed);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr, "血染めの鋏の刃");
  for(let value=0;value<=3;value++)assertNear(evaluate(value),value);
});


test("上限99の10ごとの段階式も短い整数閾値式で全域を正確に計算する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"デリバリーキャリア",max:99,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル4",name:"高上限d値補正",type:"斬撃",effect:"",
    dice:[{roll:"1d8",effect:"自分のデリバリーキャリア10ごとにスキルd値+1"}]
  }];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="デリバリーキャリア"&&entry.kind==="dPlus");
  assert.ok(parsed);
  assert.ok(parsed.expr.length < 500, "段階ごとに巨大な補間式を繰り返さない");
  const evaluate=compileBcdiceIntegerExpression(parsed.expr,"デリバリーキャリア");
  for(let value=0;value<=99;value++){
    assertNear(evaluate(value),Math.floor(value/10),"固有値="+value);
  }
  const formula=generator.resolveFormulas(state).find((entry)=>entry.name==="DPLUS_S4_D1");
  assert.ok(formula);
  assert.ok(formula.expr.length < 600);
});


test("上限24の段階補正は整数の各値で厳密な段階数を返す", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"二十四段階",max:24,desc:"数値5ごとにダメージ量+3（最大9）"}];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="二十四段階"&&entry.kind==="damage");
  assert.ok(parsed);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr, "二十四段階");
  for(let value=0;value<=24;value++)assertNear(evaluate(value),Math.min(Math.floor(value/5)*3,9),"固有値="+value);
});

test("湯の花運送会社員の温度10以上補正は短い式でダイス別に出力する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{
    name:"温度",max:99,initial:0,
    desc:"温度が10以上の時、火傷を付与するダイスのダメージ量+1"
  }];
  state.skills=[{
    rank:"スキル4",name:"熱湯オーバーヒート",type:"打撃",effect:"",
    dice:[{roll:"2d9",effect:"的中時、火傷4を付与"}]
  }];

  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>
    entry.buff==="温度"&&entry.kind==="damage"&&entry.scope.dieEffectContains==="火傷");
  assert.ok(parsed,"火傷を付与するダイス限定のダメージ補正を抽出する");
  assert.equal(parsed.expr,"(({温度}+89)/99F)");
  const formula=generator.resolveFormulas(state).find((entry)=>entry.name==="DM_S4_D1");
  assert.ok(formula,"該当ダイス専用のDM式を生成する");
  assert.ok(formula.expr.length < 200,"DM式を巨大な補間式で膨らませない");
  const palette=generator.buildPalette(state);
  assert.match(palette,/\/\/DM_S4_D1=/);
  assert.ok(palette.length < 2500,"チャットパレットへ巨大な数式を展開しない");
  assert.doesNotMatch(palette,/\{温度\}-\d+\)\/-\d+/);
});

test("上限99の段階補正は整数除算1回で表し、全値域で上限を正確に適用する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"圧縮段階",max:99,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル1",name:"上限つき段階補正",type:"斬撃",effect:"自分の圧縮段階3ごとにダメージ量+2（最大10）",
    dice:[{roll:"1d6",effect:""}]
  }];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="圧縮段階"&&entry.kind==="damage");
  assert.ok(parsed);
  assert.ok(parsed.expr.length<160,"段階数に比例して式が伸びない");
  assert.match(parsed.expr,/\/\d+F/,"段階計算に切り捨てを明示する");
  const evaluate=compileBcdiceIntegerExpression(parsed.expr,"圧縮段階");
  for(let value=0;value<=99;value++){
    assertNear(evaluate(value),Math.min(Math.floor(value/3)*2,10),"固有値="+value);
  }
});

test("上限99の上限付き除算は値域に関係なく補正を保持し、短い式で飽和する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"割算検証",max:99,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル1",name:"上限つき除算",type:"斬撃",effect:"自分の割算検証/3だけダメージ量+2（最大10）",
    dice:[{roll:"1d6",effect:""}]
  }];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="割算検証"&&entry.kind==="damage");
  assert.ok(parsed,"上限20を超えても補正を捨てない");
  assert.ok(parsed.expr.length<180,"上限付き除算を補間多項式へ展開しない");
  const evaluate=compileBcdiceIntegerExpression(parsed.expr,"割算検証");
  for(let value=0;value<=99;value++){
    assertNear(evaluate(value),Math.min(Math.floor(value/3)*2,10),"固有値="+value);
  }
});

test("複合条件の「60以上」はゲームシステム依存の除算にせず全整数値で厳密に判定する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"複合条件値",max:99,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル1",name:"複合条件",type:"斬撃",
    effect:"自分の複合条件値が60以上なら、複合条件値3ごとにスキル威力+1（最大2）",
    dice:[{roll:"1d6",effect:""}]
  }];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="複合条件値"&&entry.kind==="skill");
  assert.ok(parsed);
  assert.match(parsed.expr,/\/99F/,"複合条件ゲートに切り捨てを指定する");
  const evaluate=compileBcdiceIntegerExpression(parsed.expr,"複合条件値");
  for(let value=0;value<=99;value++){
    assertNear(evaluate(value),value>=60?2:0,"固有値="+value);
  }
});

test("上限なしのNごと補正も短い整数除算式で表す", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"無上限段階",max:99,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル1",name:"上限なし段階",type:"斬撃",effect:"自分の無上限段階10ごとにダメージ量+1",
    dice:[{roll:"1d6",effect:""}]
  }];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>entry.buff==="無上限段階"&&entry.kind==="damage");
  assert.ok(parsed);
  assert.ok(parsed.expr.length<60);
  assert.match(parsed.expr,/\/10F/);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr,"無上限段階");
  for(let value=0;value<=99;value++){
    assertNear(evaluate(value),Math.floor(value/10),"固有値="+value);
  }
});

test("上限なしの「数値/3だけ」は「3ごと」と同じ整数切り捨てで計算する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"三ごと検証",max:99,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル1",name:"数値割算",type:"斬撃",effect:"自分の三ごと検証/3だけダメージ量増加",
    dice:[{roll:"1d6",effect:""}]
  }];
  const division=generator.collectOwnUniqueScales(state).find((entry)=>
    entry.buff==="三ごと検証"&&entry.kind==="damage");
  assert.ok(division);
  assert.match(division.expr,/\/3F/);
  assert.ok(division.expr.length<40);
  const evaluateDivision=compileBcdiceIntegerExpression(division.expr,"三ごと検証");

  state.skills=[{
    rank:"スキル1",name:"ごと表記",type:"斬撃",effect:"自分の三ごと検証3ごとにダメージ量+1",
    dice:[{roll:"1d6",effect:""}]
  }];
  const perStep=generator.collectOwnUniqueScales(state).find((entry)=>
    entry.buff==="三ごと検証"&&entry.kind==="damage");
  assert.ok(perStep);
  const evaluatePerStep=compileBcdiceIntegerExpression(perStep.expr,"三ごと検証");
  for(let value=0;value<=99;value++){
    const expected=Math.floor(value/3);
    assertNear(evaluateDivision(value),expected,"数値/3だけ="+value);
    assertNear(evaluatePerStep(value),expected,"3ごと="+value);
  }
});

test("上限付きの「数値/3だけ」は整数段階を倍率後に上限適用する", () => {
  const generator=loadGenerator();
  const state=createState();
  state.uniqueBuffs=[{name:"三ごと倍率",max:99,initial:0,desc:""}];
  state.skills=[{
    rank:"スキル1",name:"数値割算上限",type:"斬撃",effect:"自分の三ごと倍率/3だけダメージ量+2（最大10）",
    dice:[{roll:"1d6",effect:""}]
  }];
  const parsed=generator.collectOwnUniqueScales(state).find((entry)=>
    entry.buff==="三ごと倍率"&&entry.kind==="damage");
  assert.ok(parsed);
  const evaluate=compileBcdiceIntegerExpression(parsed.expr,"三ごと倍率");
  for(let value=0;value<=99;value++){
    assertNear(evaluate(value),Math.min(Math.floor(value/3)*2,10),"上限付き数値/3="+value);
  }
});
