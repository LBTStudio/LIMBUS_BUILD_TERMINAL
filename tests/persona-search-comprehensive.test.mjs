import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const searchSource = readFileSync(new URL("../js/PersonaSearch.js", import.meta.url), "utf8");
const codexSource = readFileSync(new URL("../js/PersonaCodex.js", import.meta.url), "utf8");
const db = JSON.parse(readFileSync(new URL("../data/db.json", import.meta.url), "utf8"));
const window = {};
vm.runInNewContext(searchSource, { window });
const search = window.LBT_PersonaSearch;

test("人格検索インデックスは戦術・ダイス・パッシブ・固有効果・自己状態を横断する", () => {
  const persona = {
    name: "横断検索テスト",
    no: 999,
    affiliation: "試験所属",
    keywords: ["保護"],
    self_status: ["烙印"],
    passive_name: "固有パッシブ",
    passive_cond: "自分の烙印が5以上なら発動",
    passive_always: "毎R、烙印1を得る",
    passive_effect: "烙印を2消費してスキル威力+1",
    extra_passives: [{ name: "追加効果", cond: "烙印状態なら", effect: "対象に烙印1を付与" }],
    unique_buffs: [{ name: "温度管理", type: "固有バフ", desc: "温度80以上なら烙印1を獲得" }],
    skills: [{
      rank: "スキル1",
      name: "通常攻撃",
      type: "斬撃",
      sin: "憤怒",
      aoe: "",
      effect: "対象の烙印数に応じてダメージ量が増加",
      dice: [{ roll: "2d6", effect: "過半数的中時、烙印1を付与" }]
    }]
  };

  const fields = search.collectPersonaFields(persona);
  const labels = fields.map((field) => field.label);
  for (const label of [
    "自己管理状態", "パッシブ発動条件", "パッシブ常時効果", "パッシブ効果",
    "追加パッシブ名", "追加パッシブ発動条件", "追加パッシブ効果",
    "固有効果名", "固有効果説明", "スキル効果", "ダイス効果"
  ]) {
    assert.ok(labels.includes(label), "検索対象に " + label + " が含まれる");
  }
  const hits = search.matchPersona(persona, "烙印");
  assert.ok(hits.some((hit) => hit.label === "ダイス効果" && hit.relation === "付与"));
  assert.ok(hits.some((hit) => hit.label === "固有効果説明"));
  assert.ok(hits.some((hit) => hit.label === "追加パッシブ発動条件"));
});

test("実DBでもダイス効果と固有効果から状態異常を検索できる", () => {
  const crow = db.normal_personas.find((persona) => persona.no === 51 && persona.name === "黒獣-酉");
  const courier = db.normal_personas.find((persona) => persona.no === 88 && persona.name === "湯の花運送会社員");
  assert.ok(crow, "実DBの黒獣-酉が存在する");
  assert.ok(courier, "実DBの湯の花運送会社員が存在する");

  const crowHits = search.matchPersona(crow, "烙印");
  assert.ok(crowHits.some((hit) => hit.label === "ダイス効果" && hit.relation === "付与"),
    "黒獣-酉のダイス効果が検出される");

  const courierHits = search.matchPersona(courier, "烙印");
  assert.ok(courierHits.some((hit) => hit.label === "固有効果説明"),
    "湯の花運送会社員の固有効果説明が検出される");
});

test("意味分類は検索語に隣接する操作だけを分類し、別効果への誤帰属を避ける", () => {
  assert.equal(search.classifyEffectRelation("烙印1を付与する", "烙印"), "付与");
  assert.equal(search.classifyEffectRelation("烙印を1得る", "烙印"), "獲得");
  assert.equal(search.classifyEffectRelation("烙印を2消費する", "烙印"), "消費");
  assert.equal(search.classifyEffectRelation("烙印を解除する", "烙印"), "解除・除去");
  assert.equal(search.classifyEffectRelation("烙印を火焔烙印に変換する", "烙印"), "変換");
  assert.equal(search.classifyEffectRelation("対象の烙印が10以上なら、スキル威力+1", "烙印"), "条件・参照");
  assert.equal(search.classifyEffectRelation("対象の烙印数に応じて火傷付与量+1", "烙印"), "条件・参照");
  assert.equal(search.classifyEffectRelation("烙印を参照し、別の効果を発動する", "烙印"), "条件・参照");
});

test("スキル名の文字列一致を状態異常の付与と誤分類しない", () => {
  const persona = { name: "名前一致テスト", skills: [{ name: "烙印を押す", dice: [] }] };
  const hit = search.matchPersona(persona, "烙印")[0];
  assert.equal(hit.label, "スキル名");
  assert.equal(hit.relation, "名称一致");
});

test("全角・半角や括弧表記を正規化して検索する", () => {
  const persona = { name: "表記揺れテスト", skills: [{ name: "［烙印］を与える", dice: [] }] };
  assert.ok(search.matchPersona(persona, "烙印").length > 0);
  assert.equal(search.normalizeSearchText("［烙印］　ＨＰ"), "烙印 hp");
});

test("共通用語辞書は人格キーワードへ追加せず、用語名・定義本文の両方から検索できる", () => {
  const glossary = {
    officialTerms: {
      "烙印": { group: "デバフ", source: "基本ルール p.309", text: "被ダメージ時、火傷の数に応じて固定HPダメージを受ける" }
    },
    packTerms: {
      "抽出パック固有効果": ["バフ", "特定抽出パック第一弾 p.197", "烙印の数を参照する"]
    }
  };

  const byName = search.searchGlossaryTerms("烙印", glossary);
  assert.ok(byName.some((entry) => entry.term === "烙印" && entry.category === "デバフ" && entry.matchType === "用語名一致"));

  const byDefinition = search.searchGlossaryTerms("固定HP", glossary);
  assert.ok(byDefinition.some((entry) => entry.term === "烙印" && entry.matchType === "説明文中に一致"));

  const byPack = search.searchGlossaryTerms("抽出パック固有効果", glossary);
  assert.ok(byPack.some((entry) => entry.dictionary === "抽出パック"));
});

test("人格画面は単一検索欄で用語結果と全フィールド一致理由を表示する", () => {
  assert.match(codexSource, /window\.LBT_PersonaSearch\?\.matchPersona/);
  assert.match(codexSource, /window\.LBT_PersonaSearch\?\.searchGlossaryTerms/);
  assert.match(codexSource, /codex-search-reference/);
  assert.match(codexSource, /p-search-matches/);
  assert.match(codexSource, /人格・スキル効果・状態異常・固有効果を検索/);
});
