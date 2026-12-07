#!/usr/bin/env node
/* worktree 衛生チェック。
   背景（2026-12-07 実測）: 隔離 worktree で作業している間に origin/main が
   1741 コミット進み、成果の統合が「113 コミット全体の機械的マージ」では
   不可能になった。また、ディレクトリだけ消えた worktree のメタデータが
   12 件も積もっていた。このスクリプトは両方を機械化する:

   - prunable（実体のないメタデータ）は毎回自動掃除する
   - 各 worktree の main 未統合コミット数（ahead）と未コミット WIP を出す
   - ahead=0 かつ WIP=0 の worktree を「統合済み・削除可能」として列挙する
     （--clean を付けるとそれらを実削除する。WIP や未統合コミットがある
      worktree は決して触らない）

   使い方:
     node tools/worktree-hygiene.mjs            # 状態表示 + prunable 掃除
     node tools/worktree-hygiene.mjs --clean    # 統合済み・空の worktree を削除

   作業契約: worktree 作業の「開始時」に behind を確認し、「終了時」に
   --clean を実行する。behind が増えていたら成果の移植コストが増える前に
   統合する。 */

import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const REPO = process.cwd();
const git = (args) => execSync(`git -C "${REPO}" ${args}`, { encoding: "utf8", windowsHide: true }).trim();
const clean = process.argv.includes("--clean");

// prunable 掃除（実体のないメタデータ。常に安全）
let pruned = "";
try { pruned = git("worktree prune -v"); } catch (e) { pruned = String(e.stderr ?? e); }

// 一覧をパース
const entries = [];
let cur = null;
for (const line of git("worktree list --porcelain").split("\n")) {
  if (line.startsWith("worktree ")) { cur = { dir: line.slice(9) }; entries.push(cur); }
  else if (line.startsWith("branch ")) cur.branch = line.slice(7).replace("refs/heads/", "");
}
const mainBranch = (() => { try { return git("rev-parse --abbrev-ref origin/HEAD").replace("origin/", ""); } catch { return "main"; } })();
const mainTip = git(`rev-parse origin/${mainBranch}`);

const rows = [];
// 実行中のスクリプトが属する worktree は削除候補から除外する（--clean で
// 自分自身を消すと以後の操作が壊れる。実測 2026-12-07: 候補列挙に出現した）。
const selfReal = fs.realpathSync(process.cwd()).toLowerCase();
for (const e of entries) {
  const selfSame = (() => { try { return fs.realpathSync(e.dir).toLowerCase() === selfReal; } catch { return false; } })();
  const isMain = selfSame || e.dir.toLowerCase() === path.resolve(REPO).toLowerCase();
  let ahead = 0, behind = 0, wip = 0, note = "";
  if (selfSame) { note = "self"; }
  if (e.branch) {
    try { behind = Number(git(`rev-list --count ${e.branch}..origin/${mainBranch}`)); } catch { note = "no-upstream"; }
    try { ahead = Number(git(`rev-list --count origin/${mainBranch}..${e.branch}`)); } catch {}
  }
  try {
    wip = execSync(`git -C "${e.dir}" status --porcelain`, { encoding: "utf8", windowsHide: true }).split("\n").filter((l) => l.trim()).length;
  } catch { note = "unreadable"; }
  rows.push({ ...e, ahead, behind, wip, isMain, note });
}

console.log(`=== worktree ${rows.length} 件（main = origin/${mainBranch} @ ${mainTip.slice(0, 8)}） ===`);
for (const r of rows) {
  const label = r.isMain ? "(main checkout)" : "";
  console.log(`  behind=${String(r.behind).padStart(5)} ahead=${String(r.ahead).padStart(4)} wip=${String(r.wip).padStart(3)} ${note(r)} ${path.basename(r.dir)} [${r.branch ?? "-"}] ${label}`);
}
function note(r) { return r.note ? `⚠${r.note}` : "         "; }

if (pruned.trim()) {
  console.log("\n=== prunable 掃除済み ===");
  for (const l of pruned.split("\n")) console.log(`  ${l.trim()}`);
}

const removable = rows.filter((r) => !r.isMain && !r.note && r.ahead === 0 && r.wip === 0);
if (removable.length) {
  console.log("\n=== 統合済み・空の worktree（削除候補）===");
  for (const r of removable) {
    if (clean) {
      try { git(`worktree remove "${r.dir}"`); console.log(`  removed: ${r.dir}`); }
      catch (e) { console.log(`  FAILED: ${r.dir} — ${String(e.stderr ?? e).split("\n")[0]}`); }
    } else {
      console.log(`  ${r.dir}`);
    }
  }
  if (!clean) console.log("  → 削除するには: node tools/worktree-hygiene.mjs --clean");
}

const behinds = rows.filter((r) => !r.isMain && !r.note && r.behind > 200);
if (behinds.length) {
  console.log("\n=== 乖離が大きい worktree（統合コストが増える前に main を反映せよ） ===");
  for (const r of behinds) console.log(`  behind=${r.behind}  ${path.basename(r.dir)} [${r.branch}]`);
}
