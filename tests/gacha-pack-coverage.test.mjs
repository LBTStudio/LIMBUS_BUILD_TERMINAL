import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/* ---------------------------------------------------------------------------
   データカバレッジガード（2026-12-12）:
   P20 回帰テスト（gacha-pack-variant-names.test.mjs）は fixture で
   「表記ゆれの型」しか守らない。実運用で壊れるのは
   「パック定義の追加・更新 × DB の人格名」の組み合わせであり、
   fixture では検出できない。ここで data/ の全パック項目を実データと
   突き合わせ、「1項目 = 1件の所持付与・支出明細なし」を全件立証する。
   解決不能項目が1つ混入すると、チケット経路では支出明細も欠片補償も
   立たず「チケットだけ消えて人格が入らない」に戻る。
--------------------------------------------------------------------------- */

const DB = JSON.parse(readFileSync(new URL("../data/db.json", import.meta.url), "utf8"));
const PACKS = JSON.parse(readFileSync(new URL("../data/gacha-theme-packs.json", import.meta.url), "utf8")).packs;

const window = { DB, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
const context = { window, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
context.globalThis = context;
vm.createContext(context);
for (const f of ["js/ledger-provenance.js", "js/gacha.js", "js/state.js"]) {
  vm.runInContext(readFileSync(new URL("../" + f, import.meta.url), "utf8"), context, { filename: f });
}
const reducer = context.window.appReducer;

const freshState = (packName) => context.window.LBT_normalizeStateShape({
  roster: { personas: [], egos: [], supports: [], spirits: [] },
  results: [{
    id: "res-cov", name: "カバレッジ", date: "2026-12-12",
    income: { lp: 0, shards: 0, tickets: { persona: 0, ego: 0, choice: 0, pack: { [packName]: 2 } } }
  }],
  entries: [], inventory: []
});

const packBatch = (packName, entry) => ({
  schemaVersion: 1,
  ruleset: "core-ticket",
  kind: "themePack",
  count: 1,
  pack: packName,
  commit: `cov-${packName}-${entry.no}`,
  batchHash: `cov-${packName}-${entry.no}`,
  records: [{
    index: 0,
    kind: "themePack",
    method: "ticket",
    pack: packName,
    item: { kind: "themePack", name: entry.name, book: entry.book, page: entry.page, no: entry.no },
    /* チケット経路は cost 0。未解決項目はこの経路だと何も残らない（報告事象）。 */
    cost: { lp: 0, shards: 0 },
    duplicate: false,
    grantedShards: 0
  }]
});

test("全パック項目が実データで所持へ解決される（1項目=1付与・支出明細なし）", () => {
  const total = PACKS.reduce((n, p) => n + p.entries.length, 0);
  assert.equal(total, 156, "パック項目の総数。データ更新で数が変わったら意図を確認してから更新する");
  const failures = [];
  for (const pack of PACKS) {
    /* 同じ人格ページが複数パックに再掲されるのは原典どおり（例:
       「中指末弟・末妹」は 指切りげんまん と 深夜清掃 の両方）。
       検査するのは同一パック内での二重掲載だけ。 */
    const seenKeys = new Set();
    for (const entry of pack.entries) {
      /* チケット経路の実形に合わせる（ticketSpend なしの ticket バッチは
         state.js の検証で ticket-spend-required として拒否される）。 */
      const applied = reducer(freshState(pack.name), {
        type: "APPLY_DRAW_BATCH", resultId: "res-cov",
        batch: packBatch(pack.name, entry),
        ticketSpend: { kind: "pack", pack: pack.name, count: 1 }
      });
      const personas = applied.roster.personas || [];
      const egos = applied.roster.egos || [];
      const gained = personas.length + egos.length;
      const expense = (applied.entries || []).filter((e) => e.kind === "expense").length;
      const uidList = [...personas.map((p) => p.uid), ...egos.map((e) => e.uid)];
      if (gained !== 1 || expense !== 0 || uidList.some((uid) => !String(uid || "").trim())) {
        failures.push(`${pack.name} No.${entry.no}「${entry.name}」 gained=${gained} expense=${expense}`);
        continue;
      }
      const key = personas.length
        ? `persona:${personas[0].mode}:${personas[0].no}`
        : `ego:${egos[0].rank}:${egos[0].no}`;
      if (seenKeys.has(key)) failures.push(`重複解決: ${key}（${pack.name}「${entry.name}」）`);
      seenKeys.add(key);
    }
  }
  assert.deepEqual(failures, [], `解決不能・支出だけ・重複解決の項目: ${failures.join(" / ")}`);
});

test("表示側の照合（LBT_personaNoByName / LBT_egoNoByPackEntryName）も全項目を解決する", () => {
  /* 抽出リストの注記と復元候補の検出はこの窓を通る。所持反映と
     表示で解決能力がずれると、付与されたのに「記録のみ」と嘘になる。 */
  const personaNoByName = context.window.LBT_personaNoByName;
  const egoNoByPackEntryName = context.window.LBT_egoNoByPackEntryName;
  assert.equal(typeof personaNoByName, "function");
  assert.equal(typeof egoNoByPackEntryName, "function");
  const misses = [];
  for (const pack of PACKS) {
    for (const entry of pack.entries) {
      if (!personaNoByName(entry.name) && !egoNoByPackEntryName(entry.name)) {
        misses.push(`${pack.name}「${entry.name}」`);
      }
    }
  }
  assert.deepEqual(misses, [], `表示照合が解決できない項目: ${misses.join(" / ")}`);
});
