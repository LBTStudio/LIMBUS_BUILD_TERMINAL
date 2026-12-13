import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { auditPersonaKeywords, classifyPersonaKeywords, CLASSIFY_KEYWORD_ORDER, detectPersonaKeywordCandidates, loadPersonaDb } from "../tools/persona-keyword-audit.mjs";

/* Windows では new URL().pathname が /C:/... を返し resolve で C:\C:\ に壊れる。
   fileURLToPath が正しい絶対パスを返すので全プラットフォームでこれを使う。 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const db = loadPersonaDb();
const personas = [...db.normal_personas, ...db.tokui_personas];

test("smoke detector finds concrete operations and conditions rather than name-only mentions", () => {
  const expected = [
    ["normal", 18, "笑う顔たち"],
    ["normal", 92, "ヴィリーブ工房フィクサーA"],
    ["normal", 93, "ヴィリーブ工房フィクサーB"],
    ["normal", 117, "歯車の教団信者"]
  ];
  for (const [mode, no, name] of expected) {
    const pool = mode === "normal" ? db.normal_personas : db.tokui_personas;
    const persona = pool.find((entry) => entry.no === no && entry.name === name);
    assert.ok(persona, "fixture exists: " + name);
    assert.ok(detectPersonaKeywordCandidates(persona).has("煙"), "detector should identify smoke operations for " + name);
    assert.ok(persona.keywords.includes("煙"), "reviewed smoke tag is explicitly present for " + name);
  }
});

test("a broad random-status mention is not expanded into five unsupported tags", () => {
  const persona = {
    passive_effect: "ランダムで火傷・出血・振動・破裂・沈潜のうちランダムに1種を2付与する",
    keywords: []
  };
  const detected = detectPersonaKeywordCandidates(persona);
  for (const keyword of ["火傷", "出血", "振動", "破裂", "沈潜"]) {
    assert.equal(detected.has(keyword), false, "random-list mention must not auto-classify " + keyword);
  }
  assert.deepEqual(persona.keywords, [], "detector must never mutate source tags");
});

test("an explicit repeated-status relationship is surfaced as a candidate without mutating tags", () => {
  const persona = { skills: [{ effect: "対象の煙2ごとにダメージ量+1", dice: [] }], keywords: [] };
  const detected = detectPersonaKeywordCandidates(persona);
  assert.ok(detected.has("煙"));
  assert.equal(persona.keywords.length, 0);
  assert.ok(detected.get("煙")[0].excerpt.includes("煙"));
});

test("audit distinguishes uncovered candidates from tagged rows lacking strong text evidence", () => {
  const report = auditPersonaKeywords(db);
  assert.equal(report.personaCount, personas.length);
  assert.equal(report.byKeyword["煙"].tagged, 4);
  assert.equal(report.missingTagCandidates.some((row) => row.keyword === "煙"), false);
  assert.ok(Array.isArray(report.taggedWithoutStrongEvidence));
});

/* 夜明事務所代表（tokui #20）の旧DBタグ ["出血","振動","沈潜","火傷","破裂"] は
   PDF p241 原文に無い語まで含んでいた（原文の状態は火傷のみ）。
   DBの keywords は全人格について生産分類器（classifyPersonaKeywords）の
   出力と一致しなければならず、根拠のないタグが再混入しないことをガードする。 */
test("DB keywords equal the production classifier output for every persona", () => {
  const offenders = [];
  for (const persona of personas) {
    const expected = classifyPersonaKeywords(persona);
    const actual = (persona.keywords || []).filter((keyword) => CLASSIFY_KEYWORD_ORDER.includes(keyword));
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      offenders.push(persona.name + " db=" + JSON.stringify(actual) + " classified=" + JSON.stringify(expected));
    }
    const fullText = [
      persona?.passive_name, persona?.passive_cond, persona?.passive_always, persona?.passive_effect,
      ...(persona?.unique_buffs || []).flatMap((buff) => [buff?.name, buff?.desc]),
      ...(persona?.skills || []).flatMap((skill) => [
        skill?.name, skill?.effect,
        ...(skill?.dice || []).flatMap((die) => [die?.roll, die?.effect])
      ])
    ].filter(Boolean).join("\n");
    for (const keyword of (persona.keywords || [])) {
      if (!CLASSIFY_KEYWORD_ORDER.includes(keyword) && !fullText.includes(keyword)) {
        offenders.push(persona.name + " custom[" + keyword + "]");
      }
    }
  }
  assert.deepEqual(offenders, []);
});

test("夜明事務所代表 keeps only evidence-backed keywords", () => {
  const persona = db.tokui_personas.find((entry) => entry.no === 20 && entry.name === "夜明事務所代表");
  assert.ok(persona, "fixture exists: 夜明事務所代表");
  assert.deepEqual(persona.keywords, ["保護", "脆弱", "火傷"]);
  assert.deepEqual(persona.self_status, []);
});

test("no self_status entry lacks any textual evidence", () => {
  const offenders = [];
  for (const persona of personas) {
    const text = [
      persona?.passive_name, persona?.passive_cond, persona?.passive_always, persona?.passive_effect,
      ...(persona?.unique_buffs || []).flatMap((buff) => [buff?.name, buff?.desc]),
      ...(persona?.skills || []).flatMap((skill) => [
        skill?.name, skill?.effect,
        ...(skill?.dice || []).flatMap((die) => [die?.roll, die?.effect])
      ])
    ].filter(Boolean).join("\n");
    for (const status of (persona.self_status || [])) {
      if (!text.includes(status)) offenders.push(persona.name + " [" + status + "]");
    }
  }
  assert.deepEqual(offenders, []);
});

test("filter UI does not truncate tags and exposes OR/AND and affiliation controls", () => {
  const codex = readFileSync(resolve(ROOT, "js/PersonaCodex.js"), "utf8");
  assert.doesNotMatch(codex, /allKws\.slice\(0,\s*PDF_KEYWORD_ORDER\.length\)/);
  assert.match(codex, /ui\.filterMatch === "all"/);
  assert.match(codex, /いずれか一致/);
  assert.match(codex, /すべて一致/);
  assert.match(codex, /type: "search"[\s\S]*?aria-label": "所属で絞り込み"/);
  assert.match(codex, /affiliationCandidates = React\.useMemo/);
  assert.match(codex, /visibleAffiliationCandidates = affiliationCandidates\.slice\(0, 12\)/);
  assert.match(codex, /ui\.filterAffs\.map\(\(aff\)/);
  assert.doesNotMatch(codex, /affiliations\.map\(\(aff\)/);
  assert.doesNotMatch(codex, /countKeywordInPool|このタグを持つ人格:/);
  assert.match(codex, /allKws\.map\(\(keyword\)/);
  assert.match(codex, /PERSONA_FIXED_KEYWORD_OPTIONS\.forEach/);
  assert.match(codex, /ui\.rosterBuildFilter !== "all"/);
  assert.match(codex, /rosterBuildFilter: "all"/);
});