import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

/* 人格検索の攻撃属性ソート: 大罪ソート (sin:) と同じく
 * 「その属性の戦術スキルが多い順」に並べる。
 * スキル種別 type には 斬撃反撃 / マッチ可能貫通反撃 のような複合値があるため、
 * 完全一致ではなく属性名を含むかどうかで数える。防御・回避はどの属性にも数えない。 */

const source = readFileSync(new URL("../js/PersonaCodex.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");

test("攻撃属性の並び順定数が定義されている", () => {
  assert.match(source, /const ATTACK_ATTR_ORDER = \["斬撃", "貫通", "打撃"\];/);
});

test("並び替えドロップダウンに攻撃属性ソートがある", () => {
  assert.match(source, /label: "攻撃属性スキル数が多い順"/);
  assert.match(source, /value: `atk:\$\{a\}`/);
});

test("ソート本体が atk: 接頭辞で属性スキル数を数える", () => {
  assert.match(source, /if \(sortKey\.startsWith\("atk:"\)\)/);
  assert.match(source, /countSkillsByAttackAttr\(a\.p\.skills, target\)/);
  assert.match(source, /countSkillsByAttackAttr\(b\.p\.skills, target\)/);
});

test("countSkillsByAttackAttr が反撃複合種別を含み防御・回避を除く", () => {
  const body = /const countSkillsByAttackAttr = \(skills, attr\) => ([\s\S]*?);\n/.exec(source);
  assert.ok(body, "countSkillsByAttackAttr の実体があること");
  const count = new Function("skills", "attr", `return ${body[1].trim().replace(/;$/, "")};`);
  const skills = [
    { type: "斬撃" },
    { type: "斬撃反撃" },
    { type: "マッチ可能斬撃反撃" },
    { type: "貫通" },
    { type: "マッチ可能貫通反撃" },
    { type: "打撃" },
    { type: "防御" },
    { type: "回避" },
    { type: "マッチ可能防御" },
    { type: "" },
    {},
  ];
  assert.equal(count(skills, "斬撃"), 3);
  assert.equal(count(skills, "貫通"), 2);
  assert.equal(count(skills, "打撃"), 1);
  assert.equal(count(null, "斬撃"), 0);
  assert.equal(count(undefined, "打撃"), 0);
});
