import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const db = JSON.parse(readFileSync(resolve(ROOT, "data/db.json"), "utf8"));
const coreCorpus = readFileSync(resolve(ROOT, "data/provenance/core.paragraphs.txt"), "utf8");
const packCorpus = readFileSync(resolve(ROOT, "data/provenance/pack1.paragraphs.txt"), "utf8");
const source = readFileSync(resolve(ROOT, "js/InlineEffectGlossary.js"), "utf8");
const audit = JSON.parse(readFileSync(resolve(ROOT, "data/provenance/three-book-audit.json"), "utf8"));
const layoutFull = readFileSync(resolve(ROOT, "data/provenance/layout_full.txt"), "utf8");
const packExtracted = JSON.parse(readFileSync(resolve(ROOT, "data/provenance/pack1-extracted.json"), "utf8"));
const pack1Text = readFileSync(resolve(ROOT, "data/provenance/pack1.txt"), "utf8");
const packExtractedDescriptions = new Map();
for (const group of ["normal_personas", "tokui_personas", "egos", "support_passives", "spirits"]) {
  for (const record of packExtracted[group] || []) {
    for (const buff of record.unique_buffs || []) {
      if (!packExtractedDescriptions.has(buff.name)) packExtractedDescriptions.set(buff.name, []);
      packExtractedDescriptions.get(buff.name).push(buff.desc);
    }
  }
}

function loadGlossary() {
  const sandbox = { window: {} };
  vm.runInNewContext(source, sandbox, { filename: "js/InlineEffectGlossary.js" });
  return sandbox.window.LBTInlineEffectGlossary;
}

test("official status definitions expose their rulebook page and a useful explanation", () => {
  const glossary = loadGlossary().buildGlossary(db);
  const bleeding = glossary.get("出血") || [];
  const smoke = glossary.get("煙") || [];
  const barrier = glossary.get("バリア") || [];

  assert.ok(bleeding.some((entry) => entry.source === "基本ルール p.307" && entry.description.includes("ダイスロール")));
  assert.ok(smoke.some((entry) => entry.source === "基本ルール p.311" && entry.description.includes("与えるダメージ")));
  assert.ok(barrier.some((entry) => entry.source === "基本ルール p.311" && entry.description.includes("被ダメージ")));
  for (const [term, scope, page] of [
    ["出血", "人格スキル:黒雲会若衆", "基本ルール p.307"],
    ["煙", "アイテム効果:試験品", "基本ルール p.311"],
    ["バリア", "E.G.O効果:試験EGO", "基本ルール p.311"]
  ]) {
    const piece = loadGlossary().tokenize(term, db, scope).find((part) => part.term === term);
    assert.equal(piece.entries.length, 1, term + " は共通定義1件だけ");
    assert.equal(piece.entries[0].source, page, term + " はPDF共通定義を使う");
  }
});

test("common rule glossary includes buffs, neutral statuses, accumulations and special terms without bracket notation", () => {
  const api = loadGlossary();
  const text = "バリアと煙。挑発値、電圧、血餐、自己共振回路、破裂爆発、振動爆発。";
  const pieces = api.tokenize(text, db, "人格スキル:検証用人格");
  const terms = pieces.filter((piece) => piece.term);
  for (const term of ["バリア", "煙", "挑発値", "電圧", "血餐", "自己共振回路", "破裂爆発", "振動爆発"]) {
    assert.ok(terms.some((piece) => piece.term === term), term + " は角括弧なしで共通辞典から解決する");
  }
  for (const piece of terms) assert.equal(piece.entries.length, 1, piece.term + " は共通定義を1件だけ表示");
});

test("E.G.O named unique effects open with the recorded description and source", () => {
  const ego = db.egos.find((entry) => String(entry.unique_buff || "").includes("[百足の毒]"));
  assert.ok(ego, "reference E.G.O exists");
  const entries = loadGlossary().buildGlossary(db).get("百足の毒") || [];
  assert.ok(entries.some((entry) => entry.category === "E.G.O固有効果" && entry.source.includes(ego.name) && entry.description.includes("R終了時")));
});

test("persona unique buffs include owner/max metadata when the DB has no separate description", () => {
  const persona = db.normal_personas.find((entry) => (entry.unique_buffs || []).some((buff) => buff.name === "出血保護"));
  assert.ok(persona, "reference identity exists");
  const entries = loadGlossary().buildGlossary(db).get("出血保護") || [];
  assert.ok(entries.some((entry) => entry.category === "固有バフ" && entry.source.includes(persona.name) && entry.description.includes("最大値")));
});

test("角括弧の有無にかかわらず、未登録の任意語を外部定義へ結び付けない", () => {
  const record = {
    name: "同期人格",
    passive_name: "同期専用パッシブ",
    passive_effect: "同期専用の未知語を得る",
    passive_cond: "",
    passive_always: "",
    unique_buffs: [],
    skills: [],
    extra_passives: []
  };
  const api = loadGlossary();
  const plain = api.tokenize("同期専用の未知語", db, "人格パッシブ:同期人格", record);
  const bracketed = api.tokenize("[同期専用の未知語]", db, "人格パッシブ:同期人格", record);
  assert.equal(plain.filter((piece) => piece.term).length, 0, "定義のない語は角括弧なしでもホバー対象にしない");
  assert.equal(bracketed.filter((piece) => piece.term).length, 0, "角括弧を付けても他の定義を探しに行かない");
  assert.equal(plain.map((piece) => piece.text).join(""), "同期専用の未知語");
  assert.equal(bracketed.map((piece) => piece.text).join(""), "[同期専用の未知語]");
});
test("tokenization prefers the longest term belonging to the active persona", () => {
  const api = loadGlossary();
  const persona = db.normal_personas.find((entry) => (entry.unique_buffs || []).some((buff) => buff.name === "出血保護"));
  assert.ok(persona);
  const text = "出血保護3を得る。対象の出血が4以上";
  const pieces = api.tokenize(text, db, "人格スキル:" + persona.name, persona);
  const terms = pieces.filter((piece) => piece.term).map((piece) => piece.term);
  assert.equal(terms[0], "出血保護");
  assert.ok(terms.includes("出血"));
  assert.equal(pieces.map((piece) => piece.text).join(""), text);
});

test("「出血状態」などは状態名だけを参照し、一般語「状態」を独立表示しない", () => {
  const api = loadGlossary();
  const text = "出血状態、火傷状態、混乱保護状態、恐慌状態。状態そのものは一般語。";
  const pieces = api.tokenize(text, db, "人格スキル:検証用人格");
  const terms = pieces.filter((piece) => piece.term).map((piece) => piece.term);
  for (const term of ["出血", "火傷", "混乱保護", "恐慌"]) {
    assert.ok(terms.includes(term), term + " は通常どおり参照できる");
  }
  assert.equal(terms.includes("状態"), false, "状態を独立したホバー用語にしない");
  assert.equal(pieces.map((piece) => piece.text).join(""), text, "表示文字列は変更しない");
});

test("same-named persona unique buffs use only the active owner's explanation", () => {
  const fixture = {
    normal_personas: [
      { name: "人格A", unique_buffs: [{ name: "試験固有", type: "固有バフ", desc: "人格Aだけの説明", max: 4 }], skills: [], keywords: [] },
      { name: "人格B", unique_buffs: [{ name: "試験固有", type: "固有バフ", desc: "人格Bだけの説明", max: 9 }], skills: [], keywords: [] }
    ],
    tokui_personas: [], egos: [], support_passives: [], death_passives: [],
    normal_enhancements: [], special_enhancements: [], spirits: [], items: []
  };
  const api = loadGlossary();
  const a = api.tokenize("試験固有", fixture, "人格固有バフ:人格A").find((piece) => piece.term === "試験固有").entries;
  const b = api.tokenize("試験固有", fixture, "人格固有バフ:人格B").find((piece) => piece.term === "試験固有").entries;
  assert.equal(a.length, 1);
  assert.equal(b.length, 1);
  assert.ok(a[0].description.includes("人格Aだけの説明"));
  assert.ok(b[0].description.includes("人格Bだけの説明"));
  assert.ok(!a[0].source.includes("人格B") && !b[0].source.includes("人格A"));
});

test("PDF-defined named statuses have canonical page references and related-effect samples are absent", () => {
  const glossary = loadGlossary().buildGlossary(db);
  for (const [term, page] of [
    ["武装", "基本ルール p.306"], ["共振", "基本ルール p.306"],
    ["属性威力減少", "基本ルール p.308"], ["振動-灼熱", "基本ルール p.309"],
    ["弾丸-猛虎標弾", "基本ルール p.312"]
  ]) {
    assert.ok(glossary.get(term)?.some((entry) => entry.isRulebook && entry.source === page), term);
  }
  for (const entries of glossary.values()) assert.ok(entries.every((entry) => entry.category !== "関連効果の例"));
  assert.doesNotMatch(source, /下の関連効果|関連効果の例|ほか .* 件の参照があります/);
});

test("mobile contextmenu does not let its follow-up synthetic click close the glossary", () => {
  assert.ok(source.includes("const lastPointerType = React.useRef(null);"));
  assert.ok(source.includes("lastPointerType.current = event.pointerType || null;"));
  assert.ok(source.includes('if (lastPointerType.current === "touch") suppressClick.current = true;'));
  assert.ok(source.includes("if (suppressClick.current) {"));
  assert.ok(source.includes("event.preventDefault();"));
  assert.ok(source.includes("event.stopPropagation();"));
});

test("glossary unmount and cancelled touch gestures clear pending timers and click suppression", () => {
  assert.ok(source.includes("React.useEffect(() => () => {"));
  assert.ok(source.includes("clearTimer(hoverTimer);"));
  assert.ok(source.includes("clearTimer(closeTimer);"));
  assert.ok(source.includes("clearTimer(longPressTimer);"));
  assert.ok(source.includes("const onPointerCancel = () => {"));
  assert.ok(source.includes("suppressClick.current = false;"));
  assert.ok(source.includes("onPointerUp, onPointerCancel,"));
});

test("desktop glossary popover stays near the mouse cursor and flips at viewport edges", () => {
  assert.ok(source.includes("const lastPointerPosition = React.useRef(null);"));
  assert.ok(source.includes("lastPointerPosition.current = { x: event.clientX, y: event.clientY };"));
  assert.ok(source.includes("onPointerMove: trackPointer"));
  assert.ok(source.includes('const pointer = lastPointerType.current === "mouse" ? lastPointerPosition.current : null;'));
  assert.ok(source.includes("let left = pointer.x + gap;"));
  assert.ok(source.includes("left = pointer.x - width - gap;"));
  assert.ok(source.includes("let top = pointer.y + gap;"));
  assert.ok(source.includes("top = pointer.y - estimatedHeight - gap;"));
  assert.ok(source.includes("Keyboard and touch users retain the predictable anchor-based placement."));
});

test("PC hover, keyboard access, tap and long press are available without adding unsafe HTML", () => {
  assert.match(source, /pointerType !== "mouse"/);
  assert.match(source, /pointerType !== "touch"/);
  assert.match(source, /480\)/);
  assert.ok(source.includes('onFocus: (event) => {'));
  assert.ok(source.includes('event.currentTarget.matches(":focus-visible")'));
  assert.ok(source.includes('lastPointerType.current = "keyboard";'));
  assert.match(source, /React\.createElement\("p", null, entry\.description/);
  assert.doesNotMatch(source, /dangerouslySetInnerHTML/);
});

test("persona, E.G.O and item renderers pass their active owner; support passive renderers do not use the glossary", () => {
  const persona = readFileSync(resolve(ROOT, "js/PersonaCodex.js"), "utf8");
  const sections = readFileSync(resolve(ROOT, "js/OtherSections.js"), "utf8");
  const items = readFileSync(resolve(ROOT, "js/ItemCodex.js"), "utf8");
  assert.match(persona, /const glossaryOwner = \{\s*\.\.\.p,\s*__glossaryCollection: mode === "n" \? "normal" : mode === "t" \? "tokui"/);
  assert.match(persona, /LBT_GLOSSARY_TEXT\(p\.passive_effect, "人格パッシブ:" \+ p\.name, glossaryOwner\)/);
  assert.match(persona, /LBT_GLOSSARY_TEXT\(d\.effect, "人格ダイス:" \+ p\.name, glossaryOwner\)/);
  assert.match(sections, /LBT_GLOSSARY_TEXT\(ego\.unique_buff/);
  assert.match(sections, /LBT_GLOSSARY_TEXT\(t, \(scope \|\| "E\.G\.O効果"\) \+ ":" \+ ego\.name, ego\)/);
  assert.match(sections, /LBT_GLOSSARY_TEXT\(pas\.effect, scope \|\| "人格パッシブ", owner\)/);
  assert.doesNotMatch(sections, /LBT_GLOSSARY_TEXT\(spp\.effect/);
  assert.doesNotMatch(sections, /LBT_GLOSSARY_TEXT\(selected\.effect, \(selectedIsDeath/);
  assert.match(items, /LBT_GLOSSARY_TEXT\(selected\.effect, "アイテム効果:" \+ selected\.name, selected\)/);
});
test("the reusable renderer is connected to persona, E.G.O, item and custom-skill effects but not support passives", () => {
  const persona = readFileSync(resolve(ROOT, "js/PersonaCodex.js"), "utf8");
  const sections = readFileSync(resolve(ROOT, "js/OtherSections.js"), "utf8");
  const items = readFileSync(resolve(ROOT, "js/ItemCodex.js"), "utf8");
  const skills = readFileSync(resolve(ROOT, "js/SkillDeck.js"), "utf8");
  assert.match(persona, /LBT_GLOSSARY_TEXT\(p\.passive_effect/);
  assert.match(persona, /LBT_GLOSSARY_TEXT\(d\.effect/);
  assert.match(sections, /LBT_GLOSSARY_TEXT\(ego\.unique_buff/);
  assert.doesNotMatch(sections, /LBT_GLOSSARY_TEXT\(spp\.effect/);
  assert.doesNotMatch(sections, /LBT_GLOSSARY_TEXT\(selected\.effect, \(selectedIsDeath/);
  assert.match(items, /LBT_GLOSSARY_TEXT\(selected\.effect/);
  assert.match(skills, /LBT_GLOSSARY_TEXT\(skill\.effect/);
});
test("表示元が不明な固有効果は別人格の説明を流用せず、ホバー候補にも残さない", () => {
  const fixture = { normal_personas: [
    { name: "オーナーA", unique_buffs: [{ name: "固有印", type: "バフ", desc: "Aだけの効果文", max: 2 }], skills: [], keywords: [] },
    { name: "オーナーB", unique_buffs: [{ name: "固有印", type: "バフ", desc: "Bだけの別効果文", max: 5 }], skills: [], keywords: [] }
  ], tokui_personas: [], egos: [], support_passives: [], death_passives: [], normal_enhancements: [], special_enhancements: [], spirits: [], items: [] };
  const pieces = loadGlossary().tokenize("固有印", fixture);
  assert.equal(pieces.filter((piece) => piece.term).length, 0, "所有元が不明な固有定義を他人格から流用しない");
  assert.equal(pieces.map((piece) => piece.text).join(""), "固有印", "元のテキストは保持する");
});
test("desktop click does not toggle closed a glossary popover already opened by hover", () => {
  assert.ok(source.includes('if (lastPointerType.current === "mouse") {'));
  assert.ok(source.includes('setOpen(true);\n        return;'));
  assert.ok(source.includes("Desktop hover may have opened the popover before the click lands"));
});

test("別人格の固有効果は角括弧で明示された一意引用だけ許可し、同期後の同一人格データは平文で解決する", () => {
  const fixture = {
    normal_personas: [
      { name: "定義元人格", passive_name: "", passive_effect: "", unique_buffs: [
        { name: "深吸変換", type: "特殊処理", desc: "定義元人格だけの説明", max: 1 }
      ], skills: [], keywords: [] },
      { name: "同期前の人格", passive_name: "", passive_effect: "", unique_buffs: [],
        skills: [], keywords: [] },
      { name: "同期後の人格名", passive_name: "旧パッシブ名", passive_effect: "旧DBの説明", unique_buffs: [
        { name: "旧固有名詞", type: "固有バフ", desc: "同期前に登録されていた説明", max: 1 }
      ], skills: [], keywords: [] }
    ],
    tokui_personas: [], egos: [], support_passives: [], death_passives: [],
    normal_enhancements: [], special_enhancements: [], spirits: [], items: []
  };
  const api = loadGlossary();
  const syncedRecord = {
    name: "同期後の人格名",
    passive_name: "同期専用パッシブ",
    passive_effect: "同期専用の固有名詞を得る",
    passive_cond: "",
    passive_always: "",
    unique_buffs: [
      { name: "同期専用の固有名詞", type: "固有バフ", desc: "同期データ側で登録された定義", max: 3 }
    ],
    skills: [],
    extra_passives: []
  };

  const foreignPlain = api.tokenize("深吸変換", fixture, "人格スキル:同期後の人格名", syncedRecord);
  const foreignBracketed = api.tokenize("[深吸変換]", fixture, "人格スキル:同期後の人格名", syncedRecord);
  assert.equal(foreignPlain.filter((piece) => piece.term).length, 0, "他人格の定義は平文でも流用しない");
  assert.equal(foreignBracketed.filter((piece) => piece.term === "深吸変換").length, 1, "一意な他人格固有語は完全一致の角括弧引用に限り参照できる");
  assert.equal(foreignBracketed.find((piece) => piece.term === "深吸変換").entries[0].ownerName, "定義元人格");

  const own = api.tokenize("同期専用の固有名詞を得る", fixture, "人格スキル:同期後の人格名", syncedRecord)
    .find((piece) => piece.term === "同期専用の固有名詞");
  assert.ok(own, "同期後の人格自身が持つ定義は平文から認識する");
  assert.equal(own.entries.length, 1);
  assert.equal(own.entries[0].source, "人格：同期後の人格名");
  assert.ok(own.entries[0].description.includes("同期データ側で登録された定義"));
  const stale = api.tokenize("旧パッシブ名と旧固有名詞", fixture, "人格スキル:同期後の人格名", syncedRecord);
  assert.equal(stale.filter((piece) => piece.term).length, 0, "同期後レコードを渡した場合、古いDB名・説明へ戻らない");
});
test("同名固有効果は表示中の人格自身の定義だけを使う", () => {
  const fixture = {
    normal_personas: [
      { name: "人格A", unique_buffs: [{ name: "同名効果", type: "特殊処理", desc: "Aの意味", max: 1 }], skills: [], keywords: [] },
      { name: "人格B", unique_buffs: [{ name: "同名効果", type: "特殊処理", desc: "Bの意味", max: 2 }], skills: [], keywords: [] }
    ],
    tokui_personas: [], egos: [], support_passives: [], death_passives: [],
    normal_enhancements: [], special_enhancements: [], spirits: [], items: []
  };
  const api = loadGlossary();
  const a = api.tokenize("同名効果を得る", fixture, "人格スキル:人格A", fixture.normal_personas[0])
    .find((piece) => piece.term === "同名効果");
  const b = api.tokenize("同名効果を得る", fixture, "人格スキル:人格B", fixture.normal_personas[1])
    .find((piece) => piece.term === "同名効果");
  assert.ok(a && b);
  assert.equal(a.entries.length, 1);
  assert.equal(b.entries.length, 1);
  assert.ok(a.entries[0].description.includes("Aの意味"));
  assert.ok(b.entries[0].description.includes("Bの意味"));
  assert.ok(!a.entries[0].description.includes("Bの意味") && !b.entries[0].description.includes("Aの意味"));

  const noOwner = api.tokenize("同名効果", fixture, "人格スキル:別人格");
  assert.equal(noOwner.filter((piece) => piece.term).length, 0, "所有者が一致しなければ同名定義を出さない");
});
test("サポートパッシブは辞書にも本文ホバーにも混入しない", () => {
  const fixture = {
    normal_personas: [], tokui_personas: [], egos: [],
    support_passives: [
      { name: "栄光", cond: "怠惰x2 共鳴", effect: "振動爆発時、次のRに混乱保護3を得る" },
      { name: "参照専用パッシブ", cond: "", effect: "自分を[サポート側だけの参照語]へ変える" }
    ],
    death_passives: [], normal_enhancements: [], special_enhancements: [], spirits: [], items: []
  };
  const api = loadGlossary();
  const glossary = api.buildGlossary(fixture);
  assert.equal(glossary.has("栄光"), false, "サポートパッシブ名を全体辞書に登録しない");
  assert.ok(db.support_passives.some((item) => item.name === "栄光"), "実DBにも栄光のサポートパッシブがある");
  const realGloryEntries = api.buildGlossary(db).get("栄光") || [];
  assert.equal(realGloryEntries.some((entry) => entry.category === "サポートパッシブ"), false, "実DBからもサポートパッシブの説明を採用しない");
  assert.equal(glossary.has("サポート側だけの参照語"), false, "サポートパッシブ本文の参照語も登録しない");
  const syncedText = api.tokenize("同期人格の名称：栄光を継ぐ者", fixture, "人格スキル:同期人格");
  assert.equal(syncedText.filter((piece) => piece.term === "栄光").length, 0, "同期人格の本文にサポート側の栄光を混ぜない");
  const supportText = api.tokenize("自分を[サポート側だけの参照語]へ変える", fixture, "サポートパッシブ:参照専用パッシブ");
  assert.equal(supportText.filter((piece) => piece.term).length, 0, "サポートパッシブの本文自体もホバー対象外");
  assert.equal(supportText.map((piece) => piece.text).join(""), "自分を[サポート側だけの参照語]へ変える");
});

test("「集中攻撃」の「集中」は終止符事務所代表のパッシブ説明へ誤接続しない", () => {
  const fixture = {
    normal_personas: [
      { name: "終止符事務所代表", passive_name: "集中", passive_effect: "舞台開始時、最初のRのスキル威力+3。",
        unique_buffs: [], skills: [], keywords: [] },
      { name: "西部センク協会3課フィクサー", passive_name: "クードロア",
        passive_effect: "通常スキルで攻撃的中時、集中攻撃-○○1を付与する。",
        unique_buffs: [], skills: [{ name: "連続攻撃", effect: "集中攻撃-○○を付与する。", dice: [] }], keywords: [] }
    ],
    tokui_personas: [], egos: [], support_passives: [], death_passives: [],
    normal_enhancements: [], special_enhancements: [], spirits: [], items: []
  };
  const api = loadGlossary();
  const text = "集中攻撃-○○を付与する。";
  const scope = "人格スキル:西部センク協会3課フィクサー";
  const pieces = api.tokenize(text, fixture, scope);
  assert.equal(pieces.filter((piece) => piece.term === "集中").length, 0, "複合語の一部をパッシブ名として扱わない");
  assert.equal(pieces.map((piece) => piece.text).join(""), text);

  // 同じ本文内の別の場所に明示参照があっても、複合語の「集中」には適用しない。
  const mixedText = "集中攻撃-○○を付与し、[集中]を別途参照する。";
  const mixed = api.tokenize(mixedText, fixture, scope);
  assert.equal(mixed.filter((piece) => piece.term === "集中").length, 1, "複合語内の部分一致は除外し、角括弧で独立引用された語だけ参照する");
  assert.equal(mixed.find((piece) => piece.term === "集中").entries[0].ownerName, "終止符事務所代表");

  const ownPassive = api.tokenize("集中", fixture, "人格パッシブ:終止符事務所代表").find((piece) => piece.term === "集中");
  assert.ok(ownPassive, "パッシブ名そのものは本人のスコープ内で引き続き解決できる");
  assert.equal(ownPassive.entries[0].source, "人格：終止符事務所代表");

  // リポジトリの実DBを用いた再現確認
  const realSenku = db.normal_personas.find((persona) => persona.name === "西部センク協会3課フィクサー");
  assert.ok(realSenku?.passive_effect.includes("集中攻撃"), "実DBにセンク系の集中攻撃パッシブがある");
  const realPieces = api.tokenize(realSenku.passive_effect, db, "人格パッシブ:" + realSenku.name);
  assert.equal(realPieces.filter((piece) => piece.term === "集中").length, 0, "実DBでも集中攻撃の部分一致から別人格パッシブを表示しない");
});

test("glossary terms have a visible underline and warmer contrast in effect prose", () => {
  const css = readFileSync(resolve(ROOT, "assets/inline-effect-glossary.css"), "utf8");
  assert.match(css, /border-bottom: 1px dotted rgba\(244, 213, 138, \.98\)/);
  assert.match(css, /text-decoration: none/);
  assert.match(css, /background: rgba\(214, 173, 83, \.17\)/);
  assert.match(css, /border-bottom-style: solid/);
  assert.match(css, /border-radius: 2px/);
});


test("DB未登録の同期専用固有名詞は、同期人格内のデータ定義から平文でホバーできる", () => {
  const fixture = {
    normal_personas: [], tokui_personas: [], egos: [], support_passives: [],
    death_passives: [], normal_enhancements: [], special_enhancements: [], spirits: [], items: []
  };
  const record = {
    name: "同期人格",
    passive_name: "同期パッシブ",
    passive_effect: "同期専用の固有名詞を得る。",
    unique_buffs: [{ name: "同期専用の固有名詞", type: "固有バフ", desc: "同期人格にのみ存在する効果", max: 4 }],
    skills: [],
    extra_passives: []
  };
  const api = loadGlossary();
  const text = "自分の状態を同期専用の固有名詞へ変換する。";
  const before = JSON.stringify(record);
  const pieces = api.tokenize(text, fixture, "人格スキル:同期人格", record);
  const termPiece = pieces.find((piece) => piece.term === "同期専用の固有名詞");
  assert.ok(termPiece, "角括弧のない同期固有名詞を現在人格の定義から認識する");
  assert.equal(termPiece.entries.length, 1);
  assert.equal(termPiece.entries[0].source, "人格：同期人格");
  assert.ok(termPiece.entries[0].description.includes("同期人格にのみ存在する効果"));
  assert.equal(api.buildGlossary(fixture).has("同期専用の固有名詞"), false, "同期用定義で共有DBを変更しない");
  assert.equal(JSON.stringify(record), before, "同期データを変更しない");
});
test("共通用語の出典はPDF抽出ページの実在内容に対応する", () => {
  const pageText = (n) => { const s = coreCorpus.indexOf("===== PAGE " + n + " ====="); if (s < 0) return ""; const e = coreCorpus.indexOf("===== PAGE ", s + 5); return coreCorpus.slice(s, e < 0 ? coreCorpus.length : e); };
  const p306 = pageText(306), p311 = pageText(311), glossary = loadGlossary().buildGlossary(db);
  for (const term of ["武装", "あなたの盾", "充電力場", "時間貸与", "狂信", "共振", "振動同化", "紅硬", "知識鍛錬"]) {
    assert.ok(p306.includes(term), term);
    const entry = (glossary.get(term) || []).find((row) => row.isRulebook);
    assert.ok(entry, term); assert.equal(entry.source, "基本ルール p.306", term);
  }
  assert.ok(p311.includes("挑発値") && p311.includes("血餐") && p311.includes("自己共振回路"));
  assert.ok((glossary.get("血餐") || []).some(e => e.isRulebook && e.source === "基本ルール p.311"));
});


test("特定抽出パック第一弾の追加バフ・デバフ・蓄積要素・中立バフ・弾丸・特殊処理を共有辞典から解決する", () => {
  const glossary = loadGlossary().buildGlossary(db);
  const cases = [
    ["緋色の蛾", "特定抽出パック第一弾 p.196"],
    ["野獣派-マスク・ドゥ・シェーヴル-イブー", "特定抽出パック第一弾 p.197"],
    ["懺悔", "特定抽出パック第一弾 p.198"],
    ["予知眼", "特定抽出パック第一弾 p.203"],
    ["底力", "特定抽出パック第一弾 p.205"],
    ["恐水病", "特定抽出パック第一弾 p.205"],
    ["残香", "特定抽出パック第一弾 p.206-207"],
    ["胞子", "特定抽出パック第一弾 p.207"],
    ["電荷針", "特定抽出パック第一弾 p.207"],
    ["矢-死", "特定抽出パック第一弾 p.211"],
    ["組札-松に鶴", "特定抽出パック第一弾 p.211"],
    ["組札-芒に月", "特定抽出パック第一弾 p.211"],
    ["組札-桐に鳳凰", "特定抽出パック第一弾 p.211"],
    ["組札-潤みに桜", "特定抽出パック第一弾 p.211"],
    ["受話器", "特定抽出パック第一弾 p.212"],
    ["爆発する感情", "特定抽出パック第一弾 p.212"],
    ["過充電", "特定抽出パック第一弾 p.212"],
    ["弾丸-孤独", "特定抽出パック第一弾 p.216"],
    ["弾丸-胞子弾", "特定抽出パック第一弾 p.216"],
    ["弾丸-胞子弾[基本]", "特定抽出パック第一弾 p.216"],
    ["弾丸-胞子弾[散弾]", "特定抽出パック第一弾 p.216"],
    ["弾丸-LCA亀裂弾", "特定抽出パック第一弾 p.216"],
    ["野獣派-マスク・ドゥ・シェーヴル-イブー", "特定抽出パック第一弾 p.197"],
    ["野獣派-マスク・ドゥ・ルー", "特定抽出パック第一弾 p.202"],
    ["中指式強化刺青", "特定抽出パック第一弾 p.202"],
    ["中指-怨恨の刺青[長兄・長姉]", "特定抽出パック第一弾 p.203"],
    ["クリティカル成功率上昇", "特定抽出パック第一弾 p.203"],
    ["引き裂かれた色彩[ルージュ]", "特定抽出パック第一弾 p.206"],
    ["代行[ヘルメス]", "特定抽出パック第一弾 p.213"],
    ["ファシア", "特定抽出パック第一弾 p.204"],
    ["摘出", "特定抽出パック第一弾 p.217"],
    ["衝撃広域", "特定抽出パック第一弾 p.217"]
  ];
  const ambiguousSingleCharacter = loadGlossary().tokenize("針を付与する", db, "人格スキル:テスト人格");
  assert.equal(ambiguousSingleCharacter.filter((piece) => piece.term === "針").length, 0,
    "単一文字の一般語は偶然の本文一致を避けるためホバー候補にしない");
  for (const [term, page] of [["針", "p.205"], ["杭", "p.208"], ["傷", "p.208"]]) {
    const quoted = loadGlossary().tokenize("[" + term + "]", db, "人格スキル:テスト人格");
    const entry = quoted.find((piece) => piece.term === term)?.entries[0];
    assert.ok(entry, term + " resolves only when explicitly bracketed");
    assert.ok(entry.source.includes(page), term + " source page");
  }
  for (const [term, sourcePage] of cases) {
    const entry = (glossary.get(term) || []).find((row) => row.isRulebook);
    assert.ok(entry, term + " is registered");
    assert.equal(entry.source, sourcePage, term + " source");
    const pieces = loadGlossary().tokenize("この効果は" + term + "を得る", db, "人格スキル:テスト人格");
    assert.ok(pieces.some((piece) => piece.term === term), term + " resolves without brackets");
  }
  const pageText = (page) => {
    const marker = "===== PAGE " + page;
    const start = packCorpus.indexOf(marker);
    if (start < 0) return "";
    const next = packCorpus.indexOf("===== PAGE ", start + marker.length);
    return packCorpus.slice(start, next < 0 ? packCorpus.length : next);
  };
  for (const [term, page] of [
    ["緋色の蛾", 196], ["懺悔", 198], ["予知眼", 203], ["底力", 205],
    ["針", 205], ["恐水病", 205], ["残香", 206], ["胞子", 207],
    ["電荷針", 207], ["矢-死", 211], ["組札-松に鶴", 211],
    ["爆発する感情", 212], ["過充電", 212], ["弾丸-孤独", 216],
    ["弾丸-胞子弾", 216], ["摘出", 217], ["衝撃広域", 217]
  ]) assert.ok(pageText(page).includes(term), term + " is present in its cited extraction page");
});

test("他人格固有語は完全一致の角括弧引用だけを一意に解決し、部分一致と曖昧な同名参照は拒否する", () => {
  const fixture = {
    normal_personas: [
      { name: "引用元人格", passive_name: "固有の誓約", passive_cond: "憂鬱x3 共鳴", passive_always: "戦闘開始時、速度値+1", passive_effect: "引用元だけの説明",
        unique_buffs: [{ name: "蒼い刻印", type: "固有バフ", desc: "引用元の蒼い刻印の説明", max: 5 }],
        extra_passives: [{ name: "追加の誓い", cond: "色欲x2 保有", always: "R開始時、保護1", effect: "追加パッシブ固有効果" }],
        skills: [{ name: "夜明けの一閃", effect: "引用元スキルの説明", dice: [{ effect: "的中時、固有印を付与" }] }], keywords: [] },
      { name: "表示中人格", passive_name: "別の誓約", passive_effect: "", unique_buffs: [], skills: [], keywords: [] }
    ],
    tokui_personas: [], egos: [], support_passives: [], death_passives: [],
    normal_enhancements: [], special_enhancements: [], spirits: [], items: []
  };
  const api = loadGlossary();
  const plain = api.tokenize("固有の誓約を得る", fixture, "人格スキル:表示中人格");
  assert.equal(plain.filter((piece) => piece.term === "固有の誓約").length, 0, "外部人格の語は平文で横断参照しない");
  const quoted = api.tokenize("効果は[固有の誓約]を参照する", fixture, "人格スキル:表示中人格");
  const quotedPiece = quoted.find((piece) => piece.term === "固有の誓約");
  assert.ok(quotedPiece, "角括弧で完全一致した引用だけを解決する");
  assert.equal(quotedPiece.entries.length, 1);
  assert.equal(quotedPiece.entries[0].ownerName, "引用元人格");
  assert.ok(quotedPiece.entries[0].description.includes("発動条件：憂鬱x3 共鳴"));
  assert.ok(quotedPiece.entries[0].description.includes("常時：戦闘開始時、速度値+1"));
  assert.ok(quotedPiece.entries[0].description.includes("引用元だけの説明"));
  const fullWidthQuoted = api.tokenize("効果は［蒼い刻印］を参照する", fixture, "人格スキル:表示中人格");
  const quotedBuff = fullWidthQuoted.find((piece) => piece.term === "蒼い刻印")?.entries[0];
  assert.equal(quotedBuff?.ownerName, "引用元人格", "全角角括弧による引用も同様に解決する");
  assert.ok(quotedBuff?.description.includes("最大値：5"), "引用先の固有バフ上限も説明へ含める");
  const quotedExtra = api.tokenize("[追加の誓い]", fixture, "人格スキル:表示中人格")
    .find((piece) => piece.term === "追加の誓い")?.entries[0];
  assert.ok(quotedExtra?.description.includes("発動条件：色欲x2 保有"));
  assert.ok(quotedExtra?.description.includes("常時：R開始時、保護1"));
  assert.ok(quotedExtra?.description.includes("追加パッシブ固有効果"));
  const quotedSkill = api.tokenize("［夜明けの一閃］を使用する", fixture, "人格スキル:表示中人格");
  assert.ok(quotedSkill.find((piece) => piece.term === "夜明けの一閃")?.entries[0]?.description.includes("引用元スキルの説明"),
    "人格固有スキル名も完全一致引用で説明へ接続する");

  const substring = api.tokenize("固有の誓約攻撃を行う", fixture, "人格スキル:表示中人格");
  assert.equal(substring.filter((piece) => piece.term === "固有の誓約").length, 0, "複合語の部分一致は参照しない");
  const malformed = api.tokenize("[固有の誓約]攻撃", fixture, "人格スキル:表示中人格");
  assert.ok(malformed.some((piece) => piece.term === "固有の誓約"), "引用語の直後に文字があっても角括弧内の完全一致は有効");

  fixture.normal_personas.push({
    name: "別の引用元", passive_name: "固有の誓約", passive_effect: "別人格の同名説明",
    unique_buffs: [], skills: [], keywords: []
  });
  const ambiguous = api.tokenize("[固有の誓約]", fixture, "人格スキル:表示中人格");
  assert.equal(ambiguous.filter((piece) => piece.term === "固有の誓約").length, 0, "同名定義が複数所有者にある場合は推測しない");
});

test("抽出パックの共有語は同期・カスタム人格にも反映され、現在人格の同名固有定義を優先しない", () => {
  const record = {
    name: "同期人格", passive_name: "", passive_effect: "",
    unique_buffs: [{ name: "緋色の蛾", type: "人格固有バフ", desc: "同期人格固有の同名定義" }],
    skills: [], extra_passives: []
  };
  const pieces = loadGlossary().tokenize("緋色の蛾を得る", db, "人格スキル:同期人格", record);
  const entry = pieces.find((piece) => piece.term === "緋色の蛾")?.entries[0];
  assert.ok(entry);
  assert.equal(entry.source, "特定抽出パック第一弾 p.196", "共有用語辞典の定義を一貫して使用する");
});


test("同期後に表示名が変わった現在人格を、旧DBの他人格引用候補として再利用しない", () => {
  const fixture = {
    normal_personas: [
      { name: "旧人格名", no: 77, passive_name: "旧固有語", passive_effect: "古いDB説明", unique_buffs: [], skills: [] },
      { name: "参照元人格", no: 78, affiliation: "別所属", passive_name: "外部固有語", passive_effect: "外部人格の説明", unique_buffs: [], skills: [] }
    ],
    tokui_personas: [], egos: []
  };
  const live = { name: "同期後の名前", no: 77, __glossaryCollection: "normal", passive_name: "", unique_buffs: [], skills: [] };
  const api = loadGlossary();
  const stale = api.tokenize("[旧固有語]", fixture, "人格スキル:同期後の名前", live);
  assert.equal(stale.filter((piece) => piece.term === "旧固有語").length, 0,
    "同じ番号・所属の旧DB人格は外部引用辞書から除外する");
  const external = api.tokenize("[外部固有語]", fixture, "人格スキル:同期後の名前", live);
  assert.equal(external.find((piece) => piece.term === "外部固有語")?.entries[0]?.ownerName, "参照元人格",
    "別人格の一意な固有語引用は引き続き解決する");
});


test("同名人格が複数いる場合は名前だけで引用元を決めない", () => {
  const fixture = {
    normal_personas: [
      { name: "同名人格", no: 1, affiliation: "同じ所属", passive_name: "共通の固有語", passive_effect: "一人目の説明", unique_buffs: [], skills: [] },
      { name: "同名人格", no: 2, affiliation: "同じ所属", passive_name: "共通の固有語", passive_effect: "二人目の説明", unique_buffs: [], skills: [] },
      { name: "表示中人格", no: 3, affiliation: "別所属", passive_name: "", unique_buffs: [], skills: [] }
    ],
    tokui_personas: [], egos: []
  };
  const quoted = loadGlossary().tokenize("[共通の固有語]", fixture, "人格スキル:表示中人格");
  assert.equal(quoted.filter((piece) => piece.term === "共通の固有語").length, 0,
    "同じ表示名でも別の人格レコードなら曖昧として引用を拒否する");
});


test("現在人格のスキル名とダイス効果を現在人格の辞典から解決する", () => {
  const api = loadGlossary();
  const record = {
    name: "現在人格",
    skills: [{
      name: "同期専用スキル名",
      effect: "同期専用スキル名を使う。",
      dice: [{ effect: "同期専用ダイス効果を付与する。" }]
    }],
    unique_buffs: [],
    extra_passives: []
  };
  const pieces = api.tokenize(
    "同期専用スキル名を使う。",
    { normal_personas: [], tokui_personas: [], egos: [] },
    "人格スキル:現在人格",
    record
  );
  const skill = pieces.find((piece) => piece.term === "同期専用スキル名");
  assert.ok(skill, "現在人格のスキル名を平文でホバーできる");
  assert.equal(skill.entries[0].source, "人格：現在人格");
  assert.ok(skill.entries[0].description.includes("同期専用ダイス効果を付与する。"),
    "現在人格のスキル説明にダイス効果の本文を含める");
});

test("normal と tokui で no が重複し所属が欠ける別人格を、同一人格と誤認して明示引用から除外しない", () => {
  const fixture = {
    normal_personas: [{
      name: "黒雲会組員", no: 1, affiliation: "黒雲会",
      passive_name: "通常人格パッシブ", passive_effect: "通常側の説明",
      skills: [], unique_buffs: [], extra_passives: []
    }],
    tokui_personas: [{
      name: "N社握る者", no: 1,
      passive_name: "特異人格パッシブ", passive_effect: "特異側の説明",
      skills: [], unique_buffs: [], extra_passives: []
    }],
    egos: [], support_passives: [], death_passives: [],
    normal_enhancements: [], special_enhancements: [], spirits: [], items: []
  };
  const active = { ...fixture.normal_personas[0], __glossaryCollection: "normal" };
  const pieces = loadGlossary().tokenize(
    "[特異人格パッシブ]",
    fixture,
    "人格スキル:黒雲会組員",
    active
  );
  const reference = pieces.find((piece) => piece.term === "特異人格パッシブ");
  assert.ok(reference, "no が同じでも別コレクション・所属欠損の別人格を明示引用できる");
  assert.equal(reference.entries.length, 1);
  assert.equal(reference.entries[0].ownerName, "N社握る者");
  assert.ok(reference.entries[0].description.includes("特異側の説明"));
});

test("用語リファレンスの全定義は三者監査の印刷テキストと完全一致する", () => {
  const terms = loadGlossary().officialTerms;
  const expected = new Map(audit.glossary_definitions.map((entry) => [entry.data.name, entry]));
  assert.equal(expected.size, 99, "監査対象の用語数");
  assert.equal(Object.keys(terms).length, expected.size + 5, "監査99語 + p.303の3語 + p.314の2語");

  for (const [name, definition] of expected) {
    const actual = terms[name];
    assert.ok(actual, name + " が用語リファレンスに存在する");
    assert.equal(actual.text, definition.data.desc, name + " の定義文が原文と違う");
    assert.equal(actual.group, definition.printed_category, name + " の分類が原文と違う");
    assert.equal(actual.source, "基本ルール p." + definition.pages.join("／"), name + " の出典ページが違う");
  }
});

test("p.303 の用語は紙面の全文を表示する", () => {
  const terms = loadGlossary().officialTerms;
  const printed = layoutFull.replace(/\s+/gu, "");
  for (const [name, text] of [
    ["状態", "バフ・デバフを1以上持っている場合のことを、そのバフ・デバフ名の後ろに「状態」とつけて呼びます。例：出血状態、火傷状態"],
    ["持ち越し", "「持ち越し」は、[1R]持続のバフ・デバフを指定の数だけ、次のRまで持続させる処理です。"],
    ["中立バフ", "有利・不利両方の効果を併せ持ったものや、それ自体には効果が無いもの、特殊な動作をするものは、バフ・デバフとは別に、中立バフという枠組みに分類されます。"]
  ]) {
    assert.equal(terms[name].text, text, name + " の定義文");
    assert.equal(terms[name].source, "基本ルール p.303", name + " の出典");
    assert.equal(terms[name].group, "用語", name + " の分類");
    assert.ok(printed.includes(text), name + " の定義が紙面に実在する");
  }
});

test("特殊処理の用語は p.314 の印刷テキストと一致する", () => {
  const terms = loadGlossary().officialTerms;
  const lines = layoutFull.split(/\r?\n/u);
  const termIndex = lines.findIndex((line) => /^\s*破裂爆発\s+対象の破裂の数だけHPダメージを与える\s*$/u.test(line));
  assert.ok(termIndex >= 0, "layout_full.txt に破裂爆発の定義行がある");
  let headingIndex = -1;
  for (let index = termIndex; index >= 0; index -= 1) {
    if (lines[index].includes("特殊処理一覧")) { headingIndex = index; break; }
  }
  const pageEnd = lines.findIndex((line, index) => index > termIndex && line.trim() === "314");
  assert.ok(headingIndex >= 0 && pageEnd > headingIndex, "layout_full.txt の p.314 特殊処理一覧を特定できる");
  const p314 = lines.slice(headingIndex, pageEnd).join("").replace(/\s+/gu, "");

  for (const [name, text] of [
    ["破裂爆発", "対象の破裂の数だけHPダメージを与える"],
    ["振動爆発", "対象の振動の数だけSANダメージを与える"]
  ]) {
    assert.equal(terms[name].text, text, name + " の定義文");
    assert.equal(terms[name].source, "基本ルール p.314", name + " の出典");
    assert.equal(terms[name].group, "特殊処理", name + " の分類");
    assert.ok(p314.includes(name + text), name + " の定義が p.314 の紙面に実在する");
  }
});

test("原典にない一般化・捏造した用語を混ぜていない", () => {
  const terms = loadGlossary().officialTerms;
  for (const invented of ["弾丸", "爆発", "混乱", "指令"]) {
    assert.equal(Object.hasOwn(terms, invented), false, invented + " は原典の用語一覧にない");
  }
});

test("DBの長い説明文を切り詰めずに全文表示する", () => {
  const longText = "長文検証用の効果。" + "破裂爆発のダメージ計算を含む詳細な説明。".repeat(30);
  assert.ok(longText.length >= 500, "検証用の説明文は500文字以上");
  const fixture = {
    normal_personas: [{
      name: "検証用人格",
      unique_buffs: [{ name: "長文検証用バフ", desc: longText, type: "バフ", initial: 1, max: 10 }]
    }],
    tokui_personas: [], egos: [], support_passives: [], death_passives: [],
    normal_enhancements: [], special_enhancements: [], spirits: [], items: []
  };
  const api = loadGlossary();
  const entry = (api.buildGlossary(fixture).get("長文検証用バフ") || [])
    .find((row) => row.category === "バフ");
  assert.ok(entry, "固有バフが辞書に載る");
  assert.ok(entry.description.includes(longText), "辞書の説明文に全文が残る");
  assert.ok(entry.description.endsWith("最大値：10"), "末尾のメタデータまで切り詰められない");

  const piece = api.tokenize("長文検証用バフ", fixture, "人格固有バフ:検証用人格", fixture.normal_personas[0])
    .find((part) => part.term === "長文検証用バフ");
  assert.ok(piece, "本文中の用語として解決できる");
  assert.ok(piece.entries[0].description.includes(longText), "ポップアップに渡る説明文に全文が残る");
  assert.ok(piece.entries[0].description.endsWith("最大値：10"), "ポップアップの末尾まで切り詰められない");
  assert.equal(/\bshortText\b/u.test(source), false, "切り詰めヘルパーが残っていない");
});

test("抽出パックの全用語は印刷された効果文をそのまま表示する", () => {
  const terms = loadGlossary().packTerms;
  assert.equal(Object.keys(terms).length, 129, "パック用語数");
  const glossaryPageOverrides = new Set(["狙撃姿勢", "組札", "炎蝶の棺"]);
  const withoutMax = (text) => String(text).replace(/\n?（最大\d+）$/u, "");
  let matched = 0;
  for (const [term, entry] of Object.entries(terms)) {
    const text = entry[2];
    assert.ok(text.trim(), term + " の効果文が空");
    const extracted = packExtractedDescriptions.get(term);
    if (!extracted) continue;
    if (glossaryPageOverrides.has(term)) continue;
    assert.ok(extracted.some((desc) => desc === text || desc === withoutMax(text)),
      term + " の効果文が抽出原文と違う");
    matched += 1;
  }
  assert.equal(matched, 93, "抽出原文と一致する用語数（狙撃姿勢・組札・炎蝶の棺は紙面の用語ページを優先）");
});

test("抽出データにないパック用語も紙面の効果文を使う", () => {
  const terms = loadGlossary().packTerms;
  const flat = (pack1Text + "\n" + packCorpus).replace(/（最大\s*\d+）/gu, "").replace(/\s+/gu, "");
  const normalize = (text) => String(text).replace(/（最大\s*\d+）/gu, "").replace(/\s+/gu, "");
  const combined = {
    "仕返し帳簿": ["[長弟・長妹]", "[末兄・末姉]"],
    "ドッケビの火": ["ムク工房-イェ[鋭]二式抜刀/推力：ドッケビの火"],
    "弾丸-胞子弾": ["[基本]", "[散弾]"]
  };
  for (const [term, entry] of Object.entries(terms)) {
    if (packExtractedDescriptions.has(term)) continue;
    assert.ok(entry[2].trim(), term + " の効果文が空");
    if (combined[term]) {
      for (const heading of combined[term]) assert.ok(entry[2].includes(heading), term + " の見出し " + heading);
      if (term === "ドッケビの火") {
        assert.ok(flat.includes(normalize(entry[2].split("\n").slice(1).join(""))), term + " の本文が紙面に実在する");
      } else {
        for (const part of entry[2].split("\n\n")) {
          assert.ok(flat.includes(normalize(part)), term + " の本文が紙面に実在する");
        }
      }
      continue;
    }
    assert.ok(flat.includes(normalize(entry[2])), term + " の本文が紙面に実在する");
  }
  for (const term of ["狙撃姿勢", "組札", "炎蝶の棺"]) {
    assert.ok(flat.includes(normalize(terms[term][2])), term + " は紙面の用語ページ本文と一致する");
  }
});
