import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ui = read("../js/ui.js");
const sections = read("../js/OtherSections.js");
const codex = read("../js/PersonaCodex.js");
const ds = read("../assets/design-system.css");

/* ---------------------------------------------------------------------------
   data-tip カスタムtooltipのガード。

   title 属性のネイティブtooltipは、表示中にスクロールすると対象がカーソル下を
   移動するたびに消え点きを繰り返す。固有バフ・キーワード定義のような長文を
   確認している最中にウィンドウがちらつき、満足に読めない（2026-12-07 実測）。
   そのため長文説明は title ではなく data-tip で運び、ui.js の委任ハンドラが
   wheel/touchmove/scroll の時点で即座に隠す。元へ戻すとちらつきが再発する。
--------------------------------------------------------------------------- */

test("長文ホバー説明は data-tip で運ばれる（title ネイティブに戻さない）", () => {
  /* 固有バフカード: 名前と説明の両方がカーソルで読める対象。 */
  assert.match(sections, /className: "ubc-name", "data-tip": b\.desc \|\| b\.name/);
  assert.match(sections, /className: "ubc-desc", "data-tip": b\.desc/);
  /* ステータス順の固有行（HP/SANの連動行でない固有ステータス）。 */
  assert.match(sections, /item\.uniqueBuff\?\.desc \? \{ "data-tip": item\.uniqueBuff\.desc \}/);
  /* キーワードチップ（詳細ダイアログと装備パネル）。辞書に無い語は付かない。 */
  assert.match(codex, /className: "chip is-sm", "data-tip": window\.LBT_core\.KEYWORD_RULE_TEXT\?\.\[k\]/);
  assert.match(codex, /className: "es-kw-tag", "data-tip": window\.LBT_core\.KEYWORD_RULE_TEXT\?\.\[k\]/);
  /* ネイティブへの回帰を落とす。 */
  assert.doesNotMatch(sections, /className: "ubc-name", title:/);
  assert.doesNotMatch(codex, /className: "chip is-sm", title:/);
});

test("tooltip はスクロールで即座に隠れる（ちらつき源を塞ぐ本体）", () => {
  /* 委任ハンドラは document に1度だけ張られる（window.__lbtTipWired）。 */
  assert.match(ui, /window\.__lbtTipWired/);
  assert.equal((ui.match(/document\.addEventListener\("mouseover"/g) || []).length, 1);
  /* wheel / touchmove / scroll の3経路で隠す。これが無いと表示を維持して
     カーソル下の再評価が走り、消え点きが戻る。 */
  for (const ev of ["wheel", "touchmove", "scroll"]) {
    assert.match(ui, new RegExp(`for \\(const ev of \\["wheel", "touchmove", "scroll"\\]\\)`), "hide loop exists");
  }
  assert.match(ui, /document\.addEventListener\(ev, lbtTipHide, \{ passive: true, capture: true \}\)/);
});

test(".lbt-tip は design-system トークンで描かれ、reduced-motion 配慮を持つ", () => {
  assert.match(ds, /--z-tip:\s+600;/);
  assert.match(ds, /\.lbt-tip \{[\s\S]*?position: fixed;/);
  assert.match(ds, /\.lbt-tip \{[\s\S]*?pointer-events: none;/);
  assert.match(ds, /@keyframes lbt-tip-in/);
});
