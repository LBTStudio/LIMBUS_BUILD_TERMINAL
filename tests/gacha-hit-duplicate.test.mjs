import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/* ---------------------------------------------------------------------------
   hitOf が duplicate/grantedShards を落とさないことのガード（2026-12-12）。
   落とすと既所持項目を引いた時にトースト・抽出結果が「抽出しました」だけ
   になり、「チケットだけ消えた」という誤解を生む（報告事象）。
--------------------------------------------------------------------------- */

const DB = { normal_personas: [], tokui_personas: [], egos: [], items: [] };
const window = { DB, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
const context = { window, console, URL, TextEncoder, TextDecoder, setTimeout, clearTimeout };
context.globalThis = context;
vm.createContext(context);
for (const f of ["js/ledger-provenance.js", "js/gacha.js", "js/state.js", "js/gacha-tickets.js"]) {
  vm.runInContext(readFileSync(new URL("../" + f, import.meta.url), "utf8"), context, { filename: f });
}
const hitOf = context.window.LBT_gachaDraw.hitOf;

test("テーマパックの hit に重複フラグと補償欠片が載る", () => {
  const dup = hitOf({ kind: "themePack", pack: "指切りげんまん", item: { kind: "themePack", name: "薬指点描派 スチューデントB", no: 8 }, duplicate: true, grantedShards: 50 });
  assert.equal(dup.type, "themePack");
  assert.equal(dup.duplicate, true);
  assert.equal(dup.grantedShards, 50);
  const fresh = hitOf({ kind: "themePack", pack: "指切りげんまん", item: { kind: "themePack", name: "薬指点描派 スチューデント", no: 7 }, duplicate: false, grantedShards: 0 });
  assert.equal(fresh.duplicate, false);
  assert.equal(fresh.grantedShards, 0);
});

test("人格・E.G.O の hit は従来どおりの形を保つ", () => {
  const persona = hitOf({ kind: "persona", item: { kind: "persona", no: 5 } });
  assert.equal(persona.type, "persona");
  assert.equal(persona.mode, "n");
  assert.equal(persona.no, 5);
  assert.equal(persona.duplicate, undefined, "重複フラグは themePack のみ");
  const ego = hitOf({ kind: "ego", item: { kind: "ego", rank: "TETH", no: 18 } });
  assert.equal(ego.type, "ego");
  assert.equal(ego.rank, "TETH");
  assert.equal(ego.duplicate, undefined);
});
