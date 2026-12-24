#!/usr/bin/env node
/* Reapply the reviewed affiliation manifest without overwriting existing values.
   Default: dry run. Apply with --write.
*/
import { readFileSync, writeFileSync } from "node:fs";

const ROOT = process.cwd();
const dbPath = ROOT + "/data/db.json";
const sourcePath = ROOT + "/data/provenance/plain_full.txt";
const auditPath = ROOT + "/data/provenance/affiliations.json";
const db = JSON.parse(readFileSync(dbPath, "utf8"));
const source = readFileSync(sourcePath, "utf8");
const audit = JSON.parse(readFileSync(auditPath, "utf8"));
const normalize = (value) => String(value || "").normalize("NFKC").replace(/\s+/g, "").replace(/::/g, ":");
const lists = [{ key: "normal_personas", kind: "normal" }, { key: "tokui_personas", kind: "tokui" }];
const lookup = new Map();

for (const list of lists) {
  for (const persona of db[list.key] || []) {
    const key = normalize(persona.name);
    if (lookup.has(key)) throw new Error("DBの正規化済み人格名が重複: " + persona.name);
    lookup.set(key, { kind: list.kind, no: persona.no, persona });
  }
}

/* 原典の所属行は人格見出しとの順序関係で照合する。部分一致は使わない。 */
const sourceRecords = [];
const lines = source.split(/\r?\n/);
let current = null;
for (let i = 0; i < lines.length; i++) {
  const header = lines[i].trim().match(/^「(.+?)の人格」(?:\s*(?:original|sponsored))?$/);
  if (header) current = header[1];
  const row = lines[i].trim().match(/^所属[：:](.+)$/);
  if (!row) continue;
  if (!current) throw new Error("人格見出しのない所属行: " + (i + 1));
  const hit = lookup.get(normalize(current));
  if (!hit) throw new Error("DBで照合できない人格名: " + current);
  sourceRecords.push({
    kind: hit.kind,
    no: hit.no,
    name: hit.persona.name,
    affiliation: row[1].trim()
  });
}
const explicit = audit.affiliations.filter((entry) => entry.sourceType === "pdf-explicit");
if (sourceRecords.length !== 130 || explicit.length !== sourceRecords.length) {
  throw new Error("原典と所属監査記録の件数が一致しません。");
}
for (const sourceRow of sourceRecords) {
  const record = explicit.find((entry) => entry.kind === sourceRow.kind && entry.no === sourceRow.no);
  if (!record || normalize(record.name) !== normalize(sourceRow.name)
      || normalize(record.affiliation) !== normalize(sourceRow.affiliation)) {
    throw new Error("原典と監査記録が一致しません: " + sourceRow.name);
  }
}

let added = 0;
for (const entry of audit.affiliations) {
  const persona = (entry.kind === "normal" ? db.normal_personas : db.tokui_personas)
    .find((item) => item.no === entry.no);
  if (!persona || normalize(persona.name) !== normalize(entry.name)) {
    throw new Error("DBの人格ID・名称が監査記録と一致しません: " + entry.kind + ":" + entry.no);
  }
  const existing = String(persona.affiliation || "").trim();
  if (existing) {
    if (normalize(existing) !== normalize(entry.affiliation)) {
      const allowed = entry.kind === "normal" && entry.no === 42
        && existing === "マルチクラック事務所"
        && entry.affiliation === "マルチクラック事務所 機械融和生命体";
      if (!allowed) throw new Error("既存所属を上書きしません。不一致: " + entry.name);
    }
    continue;
  }
  persona.affiliation = entry.affiliation;
  added++;
}

const unresolvedKeys = new Set(audit.unmatchedList.map((entry) => entry.kind + ":" + entry.no));
const blank = [
  ...db.normal_personas.filter((persona) => !String(persona.affiliation || "").trim()).map((persona) => ({ ...persona, kind: "normal" })),
  ...db.tokui_personas.filter((persona) => !String(persona.affiliation || "").trim()).map((persona) => ({ ...persona, kind: "tokui" }))
];
for (const persona of blank) {
  if (!unresolvedKeys.has(persona.kind + ":" + persona.no)) {
    throw new Error("監査で保留されていない未設定人格があります: " + persona.name);
  }
}
if (blank.length !== unresolvedKeys.size) throw new Error("未設定人格と監査の保留件数が一致しません。");
if ([...db.normal_personas, ...db.tokui_personas].some((persona) => persona.affiliation === "その他")) {
  throw new Error("汎用ラベル「その他」を所属データに保存できません。");
}

console.log("[persona-affiliation] 新規補完: " + added + "件 / 保留: " + blank.length + "件");
if (!process.argv.includes("--write")) {
  console.log("[persona-affiliation] dry-run: DBは変更していません。適用する場合は --write を指定してください。");
  process.exit(0);
}
writeFileSync(dbPath, JSON.stringify(db), "utf8");
console.log("[persona-affiliation] data/db.json を更新しました。");
