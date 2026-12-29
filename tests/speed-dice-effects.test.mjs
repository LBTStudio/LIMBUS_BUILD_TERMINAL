import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function loadGenerator() {
  const context = { window: {}, console, setTimeout, clearTimeout, Blob, URL };
  context.globalThis = context;
  context.window.DB = db;
  vm.createContext(context);
  vm.runInContext(readFileSync(new URL("../js/generator.js", import.meta.url), "utf8"), context);
  return context;
}

const db = JSON.parse(readFileSync(new URL("../data/db.json", import.meta.url), "utf8"));

function createState(persona, overrides = {}) {
  return {
    charName: persona?.name || "速度検証",
    plName: "",
    color: "#c8a84b",
    hp: persona?.hp ?? 100,
    san: persona?.san ?? 45,
    speed: persona?.speed || "1d5",
    bullets: persona?.bullets || "×",
    resS: persona?.res_slash || "普通",
    resP: persona?.res_pierce || "普通",
    resB: persona?.res_blunt || "普通",
    initiative: 0,
    personaSrc: persona || null,
    supports: [],
    enhancements: [],
    defaultStatuses: null,
    uniqueBuffs: (persona?.unique_buffs || []).map((buff, index) => ({
      id: "ub-" + index,
      name: buff.name,
      type: buff.type || "バフ",
      initial: buff.initial ?? 0,
      max: buff.max ?? 10,
      desc: buff.desc || "",
      place: buff.place || "status",
      noST: buff.noST === true
    })),
    customStatuses: [],
    egoSlots: {},
    pas: {
      name: persona?.passive_name || "",
      cond: persona?.passive_cond || "",
      always: persona?.passive_always || "",
      effect: persona?.passive_effect || ""
    },
    pas2Enabled: false,
    pas2: { name: "", cond: "", always: "", effect: "" },
    extraPassives: [],
    deathSupport: null,
    spirit: "",
    spiritAlways: "",
    spiritMorale: "",
    spiritConfuse: "",
    skills: (persona?.skills || []).map((skill) => ({ ...skill })),
    formulas: [],
    builtinFormulasOverride: {},
    autoFml: true,
    moraleLine: "",
    extraCmd: "",
    outputExclude: {},
    ui: {},
    inventory: [],
    ...overrides
  };
}

test("人格のパッシブにある蓄積値ごとの速度d値補正を、対応する固有蓄積の式として出力する", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = db.normal_personas.find((entry) => entry.name === "歯車の教団信者");
  assert.ok(persona);
  const state = createState(persona);
  const result = generator.resolvePersonaSpeedDice(state);

  assert.equal(result.base, "2d2");
  assert.match(result.expression, /2d/);
  assert.match(result.expression, /\{煙\}\/4/);
  assert.ok(result.requiredLabels.includes("煙"));

  const json = generator.buildCcfoliaJSON(state);
  const smokeStatus = json.data.status.find((entry) => entry.label === "煙");
  const smokeParam = json.data.params.find((entry) => entry.label === "煙");
  assert.ok(smokeStatus || smokeParam, "煙の蓄積を式から参照できる出力項目が必要");
});

test("選択中の固有バフの蓄積値が0より大きい場合だけ速度d値を補正する", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = db.tokui_personas.find((entry) => entry.name === "ワザリングハイツ・ワイルドハント");
  const state = createState(persona);
  const result = generator.resolvePersonaSpeedDice(state);

  assert.match(result.expression, /\{デュラハン\}/);
  assert.ok(result.requiredLabels.includes("デュラハン"));
  const json = generator.buildCcfoliaJSON(state);
  assert.ok(json.data.status.some((entry) => entry.label === "デュラハン"));
});

test("固有蓄積の閾値（20以上）を四則演算だけの0/1式へ変換する", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = {
    name: "閾値検証", hp: 100, san: 45, speed: "1d6",
    unique_buffs: [{
      name: "仕返し帳簿",
      type: "バフ",
      max: 30,
      desc: "数値によって次のRに効果を得る\n・20～：速度値+1、パワー1を得る",
      place: "status"
    }]
  };
  const result = generator.resolvePersonaSpeedDice(createState(persona));

  assert.match(result.expression, /\{仕返し帳簿\}\/20/);
  assert.ok(result.requiredLabels.includes("仕返し帳簿"));
});

test("速度ダイス変更は、選択中の人格固有バフの保有値を優先順位付きで参照する", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = {
    name: "切替検証", hp: 100, san: 45, speed: "1d6",
    unique_buffs: [
      { name: "剛気", type: "バフ", max: 1, desc: "速度が1d8に変更", place: "status" },
      { name: "剛気-心", type: "バフ", max: 1, desc: "速度が4d2に変更", place: "status" }
    ]
  };
  const result = generator.resolvePersonaSpeedDice(createState(persona));

  assert.ok(result.active);
  assert.match(result.expression, /\{剛気\}/);
  assert.match(result.expression, /\{剛気-心\}/);
  assert.doesNotMatch(result.expression, /\+\(\(\(0\)\*/);
});

test("精神の常時効果は選択中の精神に限って速度ダイスへ反映する", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = { name: "精神検証", hp: 100, san: 45, speed: "3d2", unique_buffs: [] };
  const selected = createState(persona, {
    spirit: "真っ直ぐ立てる意志",
    spiritAlways: "速度d値+1。本来の速度ダイスのd値が2なら代わりに速度d数+1"
  });
  assert.equal(generator.resolvePersonaSpeedDice(selected).expression, "4d2");

  const notSelected = createState(persona, {
    spirit: "",
    spiritAlways: "速度d値+1。本来の速度ダイスのd値が2なら代わりに速度d数+1"
  });
  assert.equal(generator.resolvePersonaSpeedDice(notSelected).expression, "3d2");
});

test("精神の士気低下時補正はSANから自動判定し、混乱時補正だけ切替パラメータを使う", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = { name: "青い砂検証", hp: 100, san: 45, speed: "3d2", unique_buffs: [] };
  const state = createState(persona, {
    spirit: "青い砂",
    spiritMorale: "速度d値-1。速度d値が2なら代わりに速度d数-1",
    spiritConfuse: "全ての耐性が脆弱になる。速度d値-2。速度d値が2なら代わりに速度d数-2"
  });
  const result = generator.resolvePersonaSpeedDice(state);
  assert.match(result.expression, /\{SAN\}/);
  assert.match(result.expression, /\{混乱中\}/);
  assert.equal(result.moraleConditional, true);
  assert.deepEqual(Array.from(result.conditionFlags).sort(), ["混乱中"]);
  const moraleGate = (san) => 1 - Math.trunc((san + 45 - 11) / 46);
  assert.equal(moraleGate(0), 1);
  assert.equal(moraleGate(11), 1);
  assert.equal(moraleGate(12), 0);
  assert.equal(moraleGate(45), 0);

  const json = generator.buildCcfoliaJSON(state);
  assert.equal(json.data.params.some((entry) => entry.label === "士気低下中"), false, "士気低下はSANから式で自動判定する");
  assert.equal(json.data.params.find((entry) => entry.label === "混乱中")?.value, "0");
});

test("精神の「d値が2なら代わりにd数」条件は、変更後のd値を四則演算で判定する", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = {
    name: "変更後判定", hp: 100, san: 45, speed: "1d6",
    unique_buffs: [{ name: "変更状態", type: "バフ", max: 1, desc: "速度が4d2に変更", place: "status" }]
  };
  const state = createState(persona, {
    spirit: "青い砂",
    spiritMorale: "速度d値-1。速度d値が2なら代わりに速度d数-1"
  });
  const result = generator.resolvePersonaSpeedDice(state);
  assert.match(result.expression, /\{変更状態\}/);
  assert.match(result.expression, /\{SAN\}/);
  assert.match(result.expression, /1\/\(/);
});

test("ランダム分岐のうち一つにだけ書かれた速度補正は、枝を特定できないため自動適用しない", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = [...db.normal_personas, ...db.tokui_personas].find((entry) => entry.name === "デッドラビッツ ボス");
  assert.ok(persona);
  const result = generator.resolvePersonaSpeedDice(createState(persona));
  assert.equal(result.active, false);
  assert.equal(result.expression, persona.speed);
});

test("サポートパッシブ・E.G.O・未選択人格の効果を速度ダイスへ混入させない", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = { name: "対象限定", hp: 100, san: 45, speed: "1d6", unique_buffs: [] };
  const state = createState(persona, {
    supports: [{ name: "速度支援", effect: "速度d値+9" }],
    egoSlots: { HE: { passive_effect: "速度ダイスが5d2に変更" } }
  });
  assert.equal(generator.resolvePersonaSpeedDice(state).expression, "1d6");

  const notEquipped = createState(null, {
    speed: "1d6",
    pas: { name: "未装備のパッシブ", cond: "", always: "", effect: "速度d値+3" },
    uniqueBuffs: [{ name: "未装備固有", type: "バフ", place: "status", desc: "速度が4d2に変更" }]
  });
  assert.equal(generator.resolvePersonaSpeedDice(notEquipped).expression, "1d6");
});

test("外部効果による速度ダイス変動を禁止する人格では精神の外部速度補正を適用しない", () => {
  const { window } = loadGenerator();
  const generator = window.LBT_gen;
  const persona = {
    name: "外部変動禁止", hp: 100, san: 45, speed: "1d4",
    passive_always: "速度ダイスが外部効果で変動しない",
    unique_buffs: []
  };
  const state = createState(persona, {
    spirit: "真っ直ぐ立てる意志",
    spiritAlways: "速度d値+1",
    uniqueBuffs: [{ name: "自己固有", type: "バフ", place: "status", desc: "速度d値+1" }]
  });
  const result = generator.resolvePersonaSpeedDice(state);
  assert.match(result.expression, /\{自己固有\}/);
  assert.doesNotMatch(result.expression, /4\+1/);
});
