#!/usr/bin/env node
/* 人格・E.G.O の出典（origin）マップを生成する。
   出典は3冊の原文（data/provenance/*.txt）で、人格データブロック
   （名前 + HP / 速度ダイス表記が同じページ）を機械照合して決める。
   優先順位: core > supplement > pack1（core に掲載があるものは基本ルールブック出典）。

   背景: ガチャ抽出の対象を「基本ルールブックのみ / サプリメントを含む」で
   選べるようにするため、DB（data/db.json）には出典情報が無いので
   原文照合から実測で作る。DB 自体は proof（rulesetHash）の材料なので
   変えず、このマップファイル（data/provenance/persona-origins.json）を
   別に読む。

   再生成: node tools/persona-origin-map.mjs */

import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const squash = (s) => String(s || "").replace(/[\s\u3000]/g, "");

const db = JSON.parse(fs.readFileSync(path.join(ROOT, "data/db.json"), "utf8"));
const books = {
  core: fs.readFileSync(path.join(ROOT, "data/provenance/core.txt"), "utf8"),
  supplement: fs.readFileSync(path.join(ROOT, "data/provenance/supplement.txt"), "utf8"),
  pack1: fs.readFileSync(path.join(ROOT, "data/provenance/pack1.txt"), "utf8"),
};

const pageBlocks = {};
for (const [key, text] of Object.entries(books)) {
  const pages = text.split(/===== PAGE (\d+) =====/);
  const blocks = [];
  for (let i = 1; i < pages.length; i += 2) {
    const raw = pages[i + 1] || "";
    blocks.push({ page: Number(pages[i]), raw, flat: squash(raw) });
  }
  pageBlocks[key] = blocks;
}

/* 人格データブロック: 同一ページに「名前」があり、かつ HP 表記か速度ダイス表記
   （\d+d\d+）が同じページにある。E.G.O は「名前 + E.G.O表記/欠片数」を用いる。 */
function pagesFor(book, flatName, extra) {
  if (!flatName) return [];
  const hits = [];
  for (const pg of pageBlocks[book] || []) {
    if (!pg.flat.includes(flatName)) continue;
    const hasHp = /HP[^\d]{0,20}\d{2,3}/.test(pg.raw) || /(^|\s)HP(\s|$)/.test(pg.raw);
    const hasDice = /\d{1,2}d\d{1,2}/.test(pg.raw);
    const hasShards = /欠片/.test(pg.raw);
    const ok = extra === "ego" ? (hasShards || hasHp || hasDice) : (hasHp || hasDice);
    if (ok) hits.push(pg.page);
  }
  return hits;
}

function classify(entries, extra) {
  const out = [];
  const unknown = [];
  for (const item of entries) {
    const flatName = squash(item.name);
    let origin = null, pages = null;
    for (const book of ["core", "supplement", "pack1"]) {
      const hits = pagesFor(book, flatName, extra);
      if (hits.length) { origin = book; pages = hits.slice(0, 4); break; }
    }
    if (origin) out.push({ key: item._key, no: item.no, name: item.name, origin, pages });
    else unknown.push({ no: item.no, name: item.name });
  }
  return { out, unknown };
}

const personas = [
  ...(db.normal_personas || []).map((p) => ({ _key: `n:${p.no}`, no: p.no, name: p.name })),
  ...(db.tokui_personas || []).map((p) => ({ _key: `t:${p.no}`, no: p.no, name: p.name })),
];
const egos = (db.egos || []).map((e) => ({ _key: `ego:${e.rank}:${e.no}`, no: e.no, name: e.name, rank: e.rank }));

const personaResult = classify(personas, "persona");
const egoResult = classify(egos, "ego");

const byKey = {};
for (const r of personaResult.out) byKey[r.key] = { origin: r.origin, name: r.name };
for (const r of egoResult.out) byKey[r.key] = { origin: r.origin, name: r.name };

const counts = {};
for (const v of Object.values(byKey)) counts[v.origin] = (counts[v.origin] || 0) + 1;

const payload = {
  generatedAt: new Date().toISOString(),
  rule: "origin = 最初に人格/E.G.Oデータブロックが見つかった出典。core > supplement > pack1 の順で照合。",
  books: Object.keys(books),
  counts: { ...counts, unknown: personaResult.unknown.length + egoResult.unknown.length },
  map: byKey,
};

const dest = path.join(ROOT, "data/provenance/persona-origins.json");
fs.writeFileSync(dest, JSON.stringify(payload, null, 2), "utf8");
console.log(`wrote ${dest}`);
console.log(`counts: ${JSON.stringify(counts)}`);
for (const u of personaResult.unknown.slice(0, 10)) console.log(`  persona unknown: ${JSON.stringify(u)}`);
for (const u of egoResult.unknown.slice(0, 10)) console.log(`  ego unknown: ${JSON.stringify(u)}`);
