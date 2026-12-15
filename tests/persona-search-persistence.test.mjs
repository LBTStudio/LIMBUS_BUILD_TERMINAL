import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/* 人格検索の入力保持の回帰テスト。
   表示範囲（所持のみ↔全件）の切替やフィルタのリセットで検索文字を消さない。
   文字を消す操作は、検索窓のクリアボタン（明示操作）だけに限る。 */

const codex = readFileSync(new URL("../js/PersonaCodex.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../assets/persona-codex.css", import.meta.url), "utf8");

test("表示範囲の切替は検索文字を消さない", () => {
  assert.doesNotMatch(codex, /setShowAll\((?:true|false)\);\s*dispatch\(\{ type: "SET_UI", ui: \{ searchQuery: "" \} \}\)/);
});

test("フィルタのリセットは検索文字を消さない", () => {
  const m = /const resetFilters = \(\) => \{[\s\S]*?dispatch\(\{ type: "SET_UI", ui: \{([\s\S]*?)\} \}\);/.exec(codex);
  assert.ok(m, "resetFilters の実体があること");
  assert.doesNotMatch(m[1], /searchQuery/);
  assert.match(m[1], /filterSins: \[\]/);
});

test("検索窓にクリアボタンがあり、消去後にフォーカスが戻る", () => {
  assert.match(codex, /codex-search-clear/);
  assert.match(codex, /検索文字をクリア/);
  assert.match(codex, /searchInputRef\.current\?\.focus\(\)/);
  assert.match(css, /\.codex-search-clear\s*\{/);
});

test("粗いポインタでは検索入力が16pxになりモバイルの自動ズームを避ける", () => {
  assert.match(css, /@media \(pointer: coarse\) \{[\s\S]*?\.codex-search input \{[^}]*font-size: 16px/);
});
