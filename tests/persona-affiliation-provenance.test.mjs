import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const db = JSON.parse(read("../data/db.json"));
const audit = JSON.parse(read("../data/provenance/affiliations.json"));
const personaSource = read("../js/PersonaCodex.js");

const findPersona = (kind, no) =>
  (kind === "normal" ? db.normal_personas : db.tokui_personas).find((persona) => persona.no === no);
const normalize = (value) =>
  String(value || "").normalize("NFKC").replace(/\s+/g, "").replace(/::/g, ":");

test("原典の所属130件を人格見出しとDB番号で一意に照合している", () => {
  const records = audit.affiliations.filter((entry) => entry.sourceType === "pdf-explicit");
  assert.equal(records.length, 130);
  const keys = new Set();
  for (const entry of records) {
    const key = entry.kind + ":" + entry.no;
    assert.equal(keys.has(key), false, key + " is duplicated");
    keys.add(key);
    const persona = findPersona(entry.kind, entry.no);
    assert.ok(persona, key + " exists in the DB");
    if (entry.kind === "normal" && entry.no === 42) {
      assert.equal(persona.affiliation, "マルチクラック事務所");
      assert.equal(entry.affiliation, "マルチクラック事務所 機械融和生命体");
      assert.equal(entry.canonicalPreserved, true);
    } else {
      assert.equal(normalize(persona.affiliation), normalize(entry.affiliation), key);
    }
    assert.ok(entry.page > 0, key + " retains its source page");
    assert.ok(entry.line > 0, key + " retains its source line");
  }
});

test("既存の所属推定ルールで確定できる人格は、画面表示と同じ所属値をDBに保持する", () => {
  const start = personaSource.indexOf("function inferAffiliation");
  const end = personaSource.indexOf("function decoratePersona", start);
  assert.ok(start >= 0 && end > start, "PersonaCodex.inferAffiliation exists");
  const inferAffiliation = vm.runInNewContext(
    "(() => { " + personaSource.slice(start, end) + "; return inferAffiliation; })()"
  );
  const records = audit.affiliations.filter((entry) => entry.sourceType === "existing-inference-rule");
  assert.equal(records.length, 49);
  for (const entry of records) {
    assert.equal(inferAffiliation(entry.name), entry.affiliation, entry.name);
    assert.equal(findPersona(entry.kind, entry.no)?.affiliation, entry.affiliation, entry.name);
  }
});

test("人格名と固有説明で裏付けられる14件の所属を補完している", () => {
  const records = audit.affiliations.filter((entry) => entry.sourceType === "curated-name-and-description");
  assert.equal(records.length, 14);
  for (const entry of records) {
    assert.ok(entry.reason, entry.name + " needs a rationale");
    assert.equal(findPersona(entry.kind, entry.no)?.affiliation, entry.affiliation, entry.name);
  }
});

test("根拠不足の3件は誤分類せず、未設定として監査記録に残す", () => {
  const expected = ["normal:115", "normal:116", "tokui:28"];
  const actual = audit.unmatchedList.map((entry) => entry.kind + ":" + entry.no).sort();
  assert.deepEqual(actual, expected);
  for (const entry of audit.unmatchedList) {
    assert.equal(findPersona(entry.kind, entry.no)?.affiliation || "", "");
    assert.ok(entry.reason);
  }
});

test("所属の補完件数と最終未設定件数が一致し、汎用「その他」を保存しない", () => {
  assert.deepEqual(audit.summary, {
    totalPersonas: 199,
    populatedBefore: 65,
    populatedAfter: 196,
    explicitSourceRecords: 130,
    explicitAdded: 68,
    explicitPreserved: 62,
    inferenceRuleAdded: 49,
    curatedAdded: 14,
    totalAdded: 131,
    unresolved: 3
  });
  const all = [...db.normal_personas, ...db.tokui_personas];
  assert.equal(all.filter((entry) => String(entry.affiliation || "").trim()).length, 196);
  assert.equal(all.filter((entry) => !String(entry.affiliation || "").trim()).length, 3);
  assert.equal(all.some((entry) => entry.affiliation === "その他"), false);
});
