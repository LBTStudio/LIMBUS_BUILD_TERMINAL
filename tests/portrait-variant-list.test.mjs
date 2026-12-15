import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/* 立ち絵差分一覧の回帰テスト（本番main向け移植）。
   - プレビュー一覧は入力に合わせて即時同期する（編集欄を閉じるまで凍結しない）。
     入力途中の不正URLは safeImagePreviewUrl と失敗フォールバックが受ける。
   - 一覧の項目はURLで作り直され（key）、URLが変われば読み直される。
   - 一覧右上の赤い×で、そのURLの行をURL欄からも取り除く（双方向連動）。 */

const source = readFileSync(new URL("../js/OtherSections.js", import.meta.url), "utf8");
const base = source.slice(source.indexOf("const BaseSection"), source.indexOf("const PassiveCard"));
const css = readFileSync(new URL("../assets/v71-unified-visual.css", import.meta.url), "utf8");

test("プレビュー一覧は編集中も即時同期する（閉じるまで凍結しない）", () => {
  assert.doesNotMatch(base, /if \(!editOpen\) setPreviewImgList/);
  assert.match(base, /setPreviewImgList\(imgList\)/);
  assert.match(base, /プレビューは入力に合わせて更新されます/);
});

test("プレビュー画像はURLが変わると作り直され、遅延読み込みにしない", () => {
  assert.match(base, /key: index \+ ":" \+ src/);
  assert.match(base, /key: selectedImagePreviewUrl/);
  assert.doesNotMatch(base, /loading: "lazy"/);
});

test("差分一覧に削除ボタン（赤い×）があり、URL欄の該当行を取り除く", () => {
  assert.match(base, /piece-url-preview-del/);
  assert.match(base, /onClick: \(\) => removePreviewImage\(index\)/);
  assert.match(base, /label \+ "を削除"/);
  assert.match(base, /removePortraitLinesByUrl\(imgUrlsDraft, src\)/);
});

test("removePortraitLinesByUrl は正規化一致する行だけを取り除く", () => {
  const start = source.indexOf("const normalizePortraitLine");
  const end = source.indexOf("const BaseSection");
  assert.ok(start >= 0 && end > start, "ヘルパーの実体があること");
  const remove = new Function("imgUrls", "url",
    `${source.slice(start, end)}\nreturn removePortraitLinesByUrl(imgUrls, url);`);
  assert.equal(remove("a\nb\nc", "b"), "a\nc");
  assert.equal(remove("a\nb\na", "a"), "b");
  assert.equal(remove("<a>\nb", "a"), "b");
  assert.equal(remove("![x](a)\nb", "a"), "b");
  assert.equal(remove("a\n\nb", "a"), "\nb");
  assert.equal(remove("a", "z"), "a");
  assert.equal(remove("", "a"), "");
});

test("削除ボタンは右上の赤い×として样式付けされている", () => {
  assert.match(css, /\.piece-url-preview-del\s*\{[^}]*background:\s*var\(--err\)/);
  assert.match(css, /\.piece-url-preview-del\s*\{[^}]*position:\s*absolute/);
  assert.match(css, /\.piece-url-preview-wrap\s*\{[^}]*position:\s*relative/);
});
