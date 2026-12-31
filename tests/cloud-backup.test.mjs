import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import test from "node:test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (name) => readFileSync(path.join(ROOT, name), "utf8");
const client = read("js/cloud-backup.js");
const storage = read("js/state.js");
const ui = read("js/accounts-ui.js");
const html = read("index.html");
const cloudCss = read("assets/cloud-backup.css");
const doc = read("docs/optional-account-cloud-backup.md");
const migration = read("supabase/migrations/20261025211015_lbt_account_vaults.sql");
const hardeningMigration = read("supabase/migrations/20261025212903_lbt_account_vault_access_hardening.sql");
const anonymousMigration = read("supabase/migrations/202610260002_reject_anonymous_vault_access.sql");
const historyBudgetMigration = read("supabase/migrations/20261223120000_lbt_account_vault_history_budget.sql");
const recovery = read("supabase/functions/lbt-account-recovery/index.ts");
const fallbackWorker = read("cloudflare/recovery-worker/worker.js");
const fallbackSchema = read("cloudflare/recovery-worker/schema.sql");
const shareHtml = read("share.html");

test("復旧キーは任意で、初期化・ローカル保存だけではアップロードしない", () => {
  assert.match(client, /復旧キーは未設定です/);
  assert.match(client, /function scheduleSync\(options = \{\}\)[\s\S]*?readStorage\(ENABLED_KEY\) !== "1"/);
  assert.match(client, /function setEnabled\(enabled\)/);
  assert.match(client, /window\.LBTCloudBackupPanel = CloudBackupPanel/);
  assert.match(ui, /window\.LBTCloudBackupPanel/);
  assert.match(client, /復旧キーを発行し、この端末の全アカウントデータをオンラインへ初回保存します/);
});

test("保存済み復旧キーは保全パネルから任意に表示・コピーできる", () => {
  const start = client.indexOf("function CloudBackupPanel");
  const end = client.indexOf("window.LBTCloudBackup =", start);
  const panel = client.slice(start, end);
  assert.match(panel, /const \[showRecoveryKey, setShowRecoveryKey\] = React\.useState\(false\)/, "初期状態は非表示");
  assert.match(panel, /button\(showRecoveryKey \? "復旧キーを隠す" : "復旧キーを表示"/);
  assert.match(panel, /button\("復旧キーをコピー", \(\) => run\(copyRecoveryKey\)\)/);
  assert.match(panel, /navigator\.clipboard\?\.writeText/);
  assert.match(panel, /className: "lbt-cloud-key-value"/);
  assert.match(panel, /currentRecoveryKey \|\| "この端末に復旧キーが保存されていません"/);
});

test("別キーでの照合・復元は保存済みキーの置き換え前に確認する", () => {
  assert.match(client, /function confirmRecoveryKeyReplacement\(newKey\)/);
  assert.match(client, /const restored = await restorePayload\(remote\.payload, Number\(remote\.revision\), key\)/, "restoreWithKey は共通復元処理へキーを渡す");
  assert.match(client, /if \(recoveryKey && !confirmRecoveryKeyReplacement\(recoveryKey\)\)/, "restorePayload も確認を呼ぶ");
  assert.match(client, /旧キーに紐づくクラウドデータにはこの端末からアクセスできなくなります/);
  /* キャンセル時はエラーを投げて既存キーとデータを両方保持する */
  assert.match(client, /キーの置き換えをキャンセルしました/);
});

test("既存キーが正しい場合は確認なしでそのまま使う（復旧経路を塞がない）", () => {
  assert.match(client, /if \(!stored \|\| stored === newKey\) return true;/);
});

test("形式不正の保存済みキーは新規発行を停止し、復旧案内を出す", () => {
  assert.match(client, /function readStoredRecoveryKeyStatus\(\)/);
  assert.match(client, /storedStatus\.state === "malformed"/);
  assert.match(client, /形式が不正なため読み取れません/);
  assert.match(client, /復旧キーのファイルから正しいキーを入力して照合/);
});

test("この端末からキーを削除する導線があり、クラウドデータは消さない", () => {
  assert.match(client, /function removeLocalRecoveryKey\(\)/);
  assert.match(client, /removeStorage\(RECOVERY_KEY\)/);
  assert.match(client, /クラウド上の保全データは削除されません/);
  assert.match(client, /removeLocalRecoveryKey,$/m, "API として公開");
  assert.match(client, /この端末から復旧キーを削除/, "UI に導線がある");
});

test("クラウドへ送るスナップショットはアカウント保存キーに限定し、認証・復旧キーを含めない", () => {
  assert.match(client, /function isBackupStorageKey\(key\)/);
  assert.match(client, /!key\.startsWith\("lbt_cloud_"\)/);
  assert.match(client, /function collectLocalSnapshot\(\{ enforceCloudLimit = true \} = \{\}\)/);
  assert.match(client, /format: "lbt-account-backup"/);
  assert.match(client, /function validateSnapshot\(payload, \{ enforceCloudLimit = true \} = \{\}\)/);
  assert.doesNotMatch(client, /localStorage\.clear\(/);
  assert.match(storage, /announceBackupSourceChanged\(key, "write"\)/);
  assert.match(storage, /announceBackupSourceChanged\(key, "remove"\)/);
});

test("クラウド復元・JSON復元はいずれも現在のデータを確認して保護する", () => {
  assert.match(client, /復元前に現在の全アカウントデータをJSONファイルとしてダウンロード/);
  assert.match(client, /同じIDのアカウントは復元内容で更新し/);
  assert.match(client, /端末にしかないアカウントは保持しています/);
  assert.match(client, /downloadSnapshot\(local, "before-cloud-restore"\)/);
  assert.match(client, /downloadSnapshot\(local, "before-json-restore"\)/);
  assert.match(client, /async function restoreWithKey/);
  assert.match(client, /async function compareLocalAndCloud/);
  assert.match(client, /async function restoreComparedCloud/);
  assert.match(client, /async function restoreCloud/);
  assert.match(client, /async function restoreFromFile/);
});

test("同期競合では古いデータを自動上書きせず、更新履歴を復元できる", () => {
  assert.match(client, /const known = Number\(readStorage\(REVISION_KEY\) \|\| 0\)/);
  assert.match(client, /getRemote\(\{ metadataOnly: true \}\)/);
  assert.match(client, /async function hashSnapshot\(payload\)/);
  assert.match(client, /同期競合のため自動上書きを停止しました/);
  assert.match(client, /async function loadHistory\(\)/);
  assert.match(client, /async function restoreRevision\(revision\)/);
  assert.match(recovery, /expectedRevision/);
  assert.match(recovery, /async function addHistory\(vault(?:: any)?\)/);
  assert.match(recovery, /const HISTORY_LIMIT = 62/);
});

test("バックアップテーブルは所有者単位のRLSで保護される", () => {
  assert.match(migration, /alter table public\.lbt_account_vaults enable row level security/i);
  assert.match(migration, /alter table public\.lbt_account_vault_versions enable row level security/i);
  assert.match(migration, /using \(\(select auth\.uid\(\)\) = user_id\)/i);
  assert.match(migration, /with check \(\(select auth\.uid\(\)\) = user_id\)/i);
  assert.match(migration, /revoke all on table public\.lbt_account_vaults from public, anon, authenticated/i);
  assert.match(migration, /grant select, insert, update, delete on table public\.lbt_account_vaults to service_role/i);
  assert.doesNotMatch(migration, /grant [^;]+ on table public\.lbt_account_vaults to authenticated/i);
});

test("オンライン保全の説明はローカル保存とクラウド保存を混同せず、暗号化範囲を開示する", () => {
  assert.match(ui, /ローカル保存はこの端末のブラウザに残ります/);
  assert.doesNotMatch(ui, /データはこの端末のブラウザ内にのみ保存されます/);
  assert.match(client, /クラウドへ保存されるJSON本体は、復旧キーから導出した鍵でアプリ独自の暗号化（AES-256-GCM）を行い、平文は送信しません/);
  assert.match(client, /復旧キー自体は保存せずハッシュのみを保持します/);
  assert.match(doc, /クラウドへ保存されるJSON本体は、復旧キーから導出した鍵でアプリ独自の暗号化（AES-256-GCM・PBKDF2-SHA256）を行います/);
  assert.match(doc, /端末内JSONの保存・読込はオンライン容量と分離し/);
});

test("復旧キーは十分な乱数を使い、サーバー側ではSHA-256だけを検索キーとして保存する", () => {
  assert.match(client, /function randomToken\(byteLength = 32\)/);
  assert.match(client, /"LBT1-" \+ randomToken\(32\)/);
  assert.match(recovery, /async function hashRecoveryKey\(key: string\)/);
  assert.match(recovery, /recovery_hash=eq/);
  assert.match(recovery, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(client, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(recovery, /MAX_PAYLOAD_BYTES = 12 \* 1024 \* 1024/);
});

test("アカウント選択ゲートと管理画面の双方に保全UIを提供する", () => {
  assert.equal((ui.match(/h\(window\.LBTCloudBackupPanel \|\| "div"/g) || []).length, 2);
  assert.match(html, /assets\/cloud-backup\.css\?v=[a-f0-9]{8}/);
  assert.match(html, /js\/cloud-backup\.js\?v=[a-f0-9]{8}/);
  assert.ok(html.indexOf("js/state.js") < html.indexOf("js/cloud-backup.js"));
  assert.ok(html.indexOf("js/cloud-backup.js") < html.indexOf("js/accounts-ui.js"));
});

test("復旧キーは不変で、再発行APIを公開せず、保存先間の複製を許可する", () => {
  assert.doesNotMatch(client, /rotateRecoveryKey|rotate_recovery|復旧キーを再発行/);
  assert.doesNotMatch(recovery, /rotate_recovery|newRecoveryKey/);
  assert.doesNotMatch(fallbackWorker, /rotate_recovery|newRecoveryKey/);
  assert.match(client, /async function getRemote\(options = \{\}\)/);
  assert.match(client, /同じ世代に異なるデータがあります/);
  assert.match(recovery, /action === "replicate"/);
  assert.match(fallbackWorker, /action === "replicate"/);
});

test("復旧キーだけでの保管庫作成にはレート制限を設ける", () => {
  assert.match(recovery, /async function enforceRecoveryCreateLimit\(req: Request\)/);
  assert.match(recovery, /p_limit: 10/);
  assert.match(recovery, /async function handle\(body: any, req: Request\)/);
  assert.match(migration, /lbt_consume_recovery_rate_limit/);
  assert.match(anonymousMigration, /lbt_account_recovery_rate_limits_service_role/);
  assert.match(anonymousMigration, /for all to service_role/);
});

test("復旧キーはデータ更新・履歴復元で失効せず、同じキーから最新版を取得できる", () => {
  const updateBlock = recovery.slice(recovery.indexOf("async function updateVault"), recovery.indexOf("async function handle"));
  assert.match(recovery, /recovery_hash=eq/);
  assert.match(recovery, /async function getVaultByHash\(hash: string\)/);
  assert.doesNotMatch(updateBlock, /recovery_hash\s*:/);
  assert.match(updateBlock, /payload_hash: payloadHash/);
  assert.match(updateBlock, /revision: currentRevision \+ 1/);
  assert.match(updateBlock, /async function updateVault/);
  assert.match(client, /復旧キーはデータ更新・同期・世代変更・保存先切替で変化しません/);
  assert.match(client, /const expectedRevision = latest\.found \? Number\(latest\.revision\) : 0[\s\S]*?action: "backup", expectedRevision, payload, recoveryKey: key/);
  assert.match(client, /async function restoreRevision\(revision\)[\s\S]*?recoveryKey: key/);
  assert.doesNotMatch(client, /startOAuth|handleOAuthCallback|access_token|Googleと連携|Xと連携/);
});

test("DB移行SQLの関数・トリガーが完結しており、レート制限関数の実行権限を制限する", () => {
  assert.equal((migration.match(/\$\$/g) || []).length % 2, 0);
  assert.match(migration, /create or replace function public\.lbt_consume_recovery_rate_limit/i);
  assert.match(migration, /security invoker/i);
  assert.match(migration, /revoke all on function public\.lbt_consume_recovery_rate_limit\(text, integer, integer\) from public, anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.lbt_consume_recovery_rate_limit\(text, integer, integer\) to service_role/i);
  assert.match(migration, /create trigger lbt_prepare_vaults_before_auth_user_delete/i);
});


test("オンライン保管庫テーブルをブラウザーから直接アクセスできず、Edge Function経由に限定する", () => {
  assert.match(hardeningMigration, /drop policy if exists lbt_account_vaults_select_own/i);
  assert.match(hardeningMigration, /drop policy if exists lbt_account_vaults_insert_own/i);
  assert.match(hardeningMigration, /drop policy if exists lbt_account_vaults_update_own/i);
  assert.match(hardeningMigration, /drop policy if exists lbt_account_vaults_delete_own/i);
  assert.match(hardeningMigration, /drop policy if exists lbt_account_vault_versions_select_own/i);
  assert.match(hardeningMigration, /drop policy if exists lbt_account_vault_versions_insert_own/i);
  assert.match(hardeningMigration, /drop policy if exists lbt_account_vault_versions_delete_own/i);
  assert.match(doc, /20261025212903_lbt_account_vault_access_hardening\.sql/);
});


test("オンライン保全UIはGoogle/Xではなく復旧キーだけに一本化する", () => {
  assert.match(client, /button\("オンライン保全を開始", \(\) => run\(createRecoveryKey\), "is-primary"\)/);
  assert.match(client, /h\("label", \{ htmlFor: "lbt-cloud-recovery-key" \}, "引継ぎ元の復旧キー"\)/);
  assert.match(client, /クラウド側の変更をこの端末へ取り込む/);
  assert.match(client, /この端末の変更を共有データへ反映/);
  assert.match(client, /この端末を引継ぎ元にする/);
  assert.match(client, /別端末から引き継ぐ/);
  assert.match(client, /JSONファイルで退避・復旧/);
  assert.match(client, /復旧キー方式/);
  assert.doesNotMatch(client, /startOAuth|handleOAuthCallback|Googleと連携|Xと連携|signInWithOAuth/);
  assert.doesNotMatch(client, /古いキーは無効化|キーを再発行した場合/);
  assert.match(client, /復旧キー自体は保存せずハッシュのみを保持します/);
  assert.match(doc, /GoogleアカウントやXアカウントとの連携は実装しません/);
  assert.match(doc, /復旧キーは初回発行後、利用者の操作・データ更新・履歴復元・保存先切替によって変化しません/);
});

test("端末内JSONバックアップはクラウド12MB上限と分離し、100MBまで扱える", () => {
  assert.match(client, /const MAX_LOCAL_BYTES = 12 \* 1024 \* 1024/);
  assert.match(client, /const MAX_JSON_BACKUP_BYTES = 100 \* 1024 \* 1024/);
  assert.match(client, /function collectLocalSnapshot\(\{ enforceCloudLimit = true \} = \{\}\)/);
  assert.match(client, /function validateSnapshot\(payload, \{ enforceCloudLimit = true \} = \{\}\)/);
  assert.match(client, /collectLocalSnapshot\(\{ enforceCloudLimit: false \}\)/);
  assert.match(client, /validateSnapshot\(payload, \{ enforceCloudLimit: false \}\)/);
  assert.match(client, /applySnapshot\(payload, \{ enableSync: false, enforceCloudLimit: false \}\)/);
  assert.match(client, /Number\(file\.size\) > MAX_JSON_BACKUP_BYTES/);
  assert.match(client, /async function restorePayload\(payload, revision, recoveryKey = null(?:, guard = null)?\)[\s\S]*?collectLocalSnapshot\(\{ enforceCloudLimit: false \}\)/);
  assert.match(client, /downloadText\("LBT_" \+ suffix \+ "_" \+ date \+ "\.json", JSON\.stringify\(value\)\)/);
});

test("保全APIはOAuthセッションではなく復旧キーのみを受け付ける", () => {
  assert.match(recovery, /async function getVaultForRequest\(body: any\)/);
  assert.match(recovery, /const key = normalizeRecoveryKey\(body\.recoveryKey\)/);
  assert.doesNotMatch(recovery, /verifiedUser|accessToken|rotate_recovery|newRecoveryKey|\/auth\/v1\/user/);
  assert.match(anonymousMigration, /auth\.jwt\(\) ->> 'is_anonymous'/);
  assert.equal((anonymousMigration.match(/coalesce\(\(select auth\.jwt\(\) ->> 'is_anonymous'\), 'false'\) <> 'true'/g) || []).length, 8);
  assert.match(anonymousMigration, /lbt_account_recovery_rate_limits_service_role/);
  assert.match(anonymousMigration, /for all to service_role/);
});


test("Cloudflareの独立保管先は12MiBのチャンク保存・10世代履歴を備え、ページ解析を扱わない", () => {
  assert.match(fallbackWorker, /MAX_PAYLOAD_BYTES = 12 \* 1024 \* 1024/);
  assert.match(fallbackWorker, /CHUNK_CHARS = 350000/);
  assert.match(fallbackWorker, /HISTORY_LIMIT = 78/);
  assert.match(fallbackSchema, /CREATE TABLE IF NOT EXISTS vault_chunks/);
  assert.match(fallbackSchema, /CREATE TABLE IF NOT EXISTS vault_version_chunks/);
  assert.doesNotMatch(fallbackSchema, /site_counters/);
  assert.doesNotMatch(fallbackWorker, /handleCounter|site_counters|stats|COUNTER_RATE_LIMIT|cf-connecting-ip/);
  assert.match(fallbackWorker, /payload_hash/);
  assert.match(fallbackWorker, /history: \(ancestors\.results/);
  assert.match(recovery, /history: lineage\.map/);
  assert.match(recovery, /payload_hash: payloadHash/);
});

test("アクセス解析はCloudflare Web Analyticsに集約し、利用者向けカウンターを置かない", () => {
  assert.ok(html.includes("static.cloudflareinsights.com/beacon.min.js"));
  assert.ok(shareHtml.includes("static.cloudflareinsights.com/beacon.min.js"));
  assert.ok(html.includes("data-cf-beacon="));
  assert.ok(shareHtml.includes("data-cf-beacon="));
  assert.doesNotMatch(html + shareHtml, /access-counter|lbt-access-counter|総アクセス/);
  assert.ok(!html.includes("/api/stats/view") && !shareHtml.includes("/api/stats/view"));
  assert.ok(!fallbackWorker.includes("/api/stats/view"));
  assert.doesNotMatch(fallbackWorker, /handleCounter|site_counters|COUNTER_RATE_LIMIT|cf-connecting-ip/);
  assert.doesNotMatch(fallbackSchema, /site_counters/);
});


test("端末間復元はログイン不要の復旧キーで照合してから選択式で実行する", () => {
  assert.ok(client.includes("async function compareLocalAndCloud(rawKey = null)"));
  assert.ok(client.includes("const remote = await getRemote({ recoveryKey: key })"));
  assert.ok(client.includes("pendingComparison = { key, payload: remote.payload"));
  assert.ok(client.includes('h("label", { htmlFor: "lbt-cloud-recovery-key" }, "引継ぎ元の復旧キー")'));
  assert.ok(client.includes('button("クラウド側の変更をこの端末へ取り込む"'));
  assert.ok(client.includes('button("この端末の変更を共有データへ反映"'));
  assert.ok(client.includes('const BASELINE_HASH_KEY = "lbt_cloud_last_synced_hash_v1"'));
  assert.ok(client.includes("localHash === baselineHash"));
  assert.ok(client.includes("remoteHash === baselineHash"));
  assert.ok(client.includes("identityOverlapPercent"));
  assert.ok(client.includes("contentMatchPercent"));
  assert.ok(client.includes("同名ですがIDが異なるアカウント候補があります（自動統合はしません）"));
  assert.ok(client.includes('!hasKey && !comparison ? button("オンライン保全を開始"'));
  assert.ok(client.includes('hasKey && view.localMeaningful && !comparison'));
  assert.ok(client.includes('button("比較結果を閉じる"'));
});

test("比較後にローカルまたはクラウドが変わったら古い比較結果では上書きしない", () => {
  assert.ok(client.includes("照合後にローカルデータが変更されています"));
  assert.ok(client.includes("照合後にクラウド側が更新されています"));
  assert.ok(client.includes("expectedRemoteRevision: selected.revision"));
  assert.ok(client.includes("expectedRemoteHash: selected.remoteHash"));
  assert.ok(client.includes("expectedLocalHash: selected.localHash"));
  assert.ok(client.includes("確認後にローカルデータが変更されています"));
  assert.ok(client.includes("options.comparedRevision"));
  assert.ok(client.includes("options.comparedHash"));
});

test("復元前にJSONを退避し、復元・同期後に基準ハッシュを更新する", () => {
  assert.ok(client.includes('downloadSnapshot(local, "before-cloud-restore")'));
  assert.ok(client.includes("writeSyncBaseline(await hashSnapshot(valid), revision)"));
  assert.ok(client.includes("removeStorage(BASELINE_HASH_KEY)"));
});


test("復元スナップショットは端末ローカルだけのアカウントを削除せず統合する", () => {
  assert.match(client, /function mergeSnapshotWithLocal\(payload, options = \{\}\)/);
  assert.match(client, /localIndexRows/);
  assert.match(client, /remoteIndexRows/);
  assert.match(client, /端末にしかないアカウントは保持しています/);
  assert.doesNotMatch(client, /keysToRemove\.forEach\(\(key\) => localStorage\.removeItem\(key\)\)/);
  assert.match(client, /preserveOverwrittenPrimaryBodies\(valid\)/);
});

test("クラウド比較はごみ箱本体をアカウント行として数えない", () => {
  const rows = client.slice(client.indexOf("function accountRowsFromSnapshot"), client.indexOf("function normalizeAccountLabel"));
  assert.match(rows, /key\.startsWith\("lbt_account_trash_"\)/);
  assert.match(rows, /key === "lbt_account_trash"/);
});

test("空のローカルデータまたは同期基準のない差分では自動同期がクラウドを上書きしない", () => {
  assert.match(client, /if \(!hasCompleteMeaningfulAccountData\(payload\)\)[\s\S]*?不完全な内容の自動アップロードを停止しました/);
  assert.match(client, /const baselineTrusted = readStorage\(BASELINE_KIND_KEY\) === "plaintext-v1"[\s\S]*?const same = Boolean\(baselineTrusted && baselineHash === localHash[\s\S]*?known === Number\(current\.revision\)\)/);
  assert.ok(client.includes("if (!baselineTrusted || !known || known !== Number(current.revision)) {"), "同期基準が無い・古い場合は専用の再照合経路へ入る");
  assert.ok(client.includes("const latest = await getRemote({ recoveryKey: key });"), "旧同期基準の保管庫を復号してから実際のデータを比較する");
  assert.match(client, /threeWay = mergeThreeWaySnapshots\(base\.payload, payload, latest\.payload\)/, "共通世代・端末・クラウドで三者比較する");
  assert.match(client, /const merged = threeWay\?\.snapshot \|\| mergeUnambiguousSnapshots\(payload, latest\.payload/);
  assert.match(client, /pendingMerge = \{[\s\S]*?conflicts: threeWay\.conflicts/);
  assert.match(client, /const actualDivergence = baselineTrusted && baselineHash !== localHash/);
  assert.ok(client.includes("自動統合はせず、保全パネルで差分を確認してください"), "同一IDの実競合は自動統合せず手動確認へ送る");
});

test("クラウド復元後にアカウントの起動世代を再取得する", () => {
  assert.match(client, /window\.LBT_accounts\?\.rebaseAfterRestore\?\.\(\)/);
  assert.match(storage, /rebaseAfterRestore: rebaseActiveAccountAfterRestore/);
});


test("不完全な端末データは初回保全・手動更新・自動同期の全経路でアップロードしない", () => {
  assert.match(client, /if \(window\.__LBT_SAVE_BLOCKED__\) return false/);
  const createStart = client.indexOf("async function createRecoveryKey()");
  const createEnd = client.indexOf("async function restoreWithKey", createStart);
  const createBlock = client.slice(createStart, createEnd);
  assert.match(createBlock, /hasCompleteMeaningfulAccountData\(payload\)/, "初回キー発行の直前に完全性を検証する");
  const backupStart = client.indexOf("async function backupLocalToCloud(options = {})");
  const backupEnd = client.indexOf("function downloadRecoveryKeyFile", backupStart);
  const backupBlock = client.slice(backupStart, backupEnd);
  assert.match(backupBlock, /hasCompleteMeaningfulAccountData\(payload\)/, "手動のクラウド更新も完全性を検証する");
  const automaticStart = client.indexOf("async function syncAutomatically()");
  const automaticEnd = client.indexOf("function scheduleSync", automaticStart);
  const automaticBlock = client.slice(automaticStart, automaticEnd);
  assert.match(automaticBlock, /hasCompleteMeaningfulAccountData\(payload\)/, "自動同期も完全性を検証する");
});


test("復元前の同一アカウント退避は、一覧で日時順に認識できるキー形式を使う", () => {
  assert.match(client, /\.backup\.\$\{Date\.now\(\)\}\.restore\./);
  assert.match(storage, /let timestamp = Date\\.now\\(\\);/, "既存世代の日時より新しい値を決める");
  assert.match(storage, /const candidate = ACCOUNT_PREFIX \\+ accountId/, "アカウント別の復旧キーを作る");
  assert.match(storage, /\\+ timestamp \\+ "\\."/, "単調増加する日時をキーへ含める");
  assert.match(storage, /\\+ nonce/, "同一時刻の衝突をnonceで避ける");
});

test("クラウドとローカルのアカウント索引が異なっても、端末専用アイコンを残す", () => {
  assert.match(client, /const mergedIcons = \{/);
  assert.match(client, /parseIcons\(localMap\.get\("lbt_accounts_icons"\)\)/);
  assert.match(client, /parseIcons\(remoteMap\.get\("lbt_accounts_icons"\)\)/);
});


test("自動保全は毎時実行し、履歴は復旧キー単位の容量予算内に保持する", () => {
  assert.ok(client.includes("const SYNC_INTERVAL_MS = 60 * 60 * 1000;"));
  assert.ok(client.includes("function scheduleSync(options = {})"));
  assert.ok(client.includes("if (syncTimer && !reset && !immediate) return"));
  assert.ok(client.includes("scheduleSync({ reset: true })"));
  assert.ok(client.includes("const HISTORY_LIMIT = 78;"));
  assert.ok(client.includes("const SYNC_RETRY_MS = 15 * 60 * 1000;"));
  assert.ok(client.includes("15分後に再試行します"));
  assert.ok(client.includes("オンライン保全は1時間ごとに最新の変更をまとめて保存し"));
  assert.ok(client.includes("Supabaseの1MiB上限を超えているため"));
  assert.ok(client.includes("const VERIFY_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;"));
  assert.ok(client.includes("Number(primaryError.status) === 413"));
  assert.ok(client.includes("payload.preferCloudflare === true || outgoingPayloadBytes > MAX_PRIMARY_PAYLOAD_BYTES"));
  assert.ok(client.includes("primaryCapacityBlocked = Number(cHead.payloadBytes || 0) > MAX_PRIMARY_PAYLOAD_BYTES"));
  assert.ok(client.includes('olderProvider === "supabase" && newerProvider === "cloudflare"'));
  assert.ok(client.includes("preferCloudflare: current.primaryCapacityBlocked === true"));
  assert.ok(client.includes("Supabaseの1MiB上限を超えているため"));
  assert.ok(client.includes("履歴は復旧キーごとの12MiB予算内で保持されます"));

  assert.ok(client.includes('const mutatingAction = key && ["backup", "restore_revision"].includes(payload.action)'));
  assert.ok(client.includes('result._mirror = Number(primaryError.status) === 413'));
  assert.ok(recovery.indexOf("await enforceRecoveryCreateLimit(req);", recovery.indexOf('if (action === "create_recovery")'))
    < recovery.indexOf("validatePayload(body.payload", recovery.indexOf('if (action === "create_recovery")')));

  assert.ok(!client.includes("status === 429 || status >= 500"));
  assert.ok(client.includes("async function verifyRemoteSnapshotIfDue"));
  assert.ok(client.includes("mergeUnambiguousSnapshots(payload, latest.payload"));
  assert.ok(client.includes('baselineTrusted = readStorage(BASELINE_KIND_KEY) === "plaintext-v1"'));
  assert.ok(client.includes("クラウドに新しい世代あり"));
  assert.ok(client.includes("端末の変更を次回保全予定"));
  assert.ok(!client.includes("setTimeout(syncAutomatically, 1800)"));
  assert.ok(recovery.includes("const HISTORY_LIMIT = 62;"));
  assert.ok(recovery.includes("const HISTORY_BYTES_LIMIT = 1536 * 1024;"));
  assert.ok(recovery.includes("p_vault_id: String(vault.id)"));
  assert.ok(recovery.includes("const MAX_PRIMARY_PAYLOAD_BYTES = 1024 * 1024;"));
  const createBlock = recovery.slice(recovery.indexOf('if (action === "create_recovery")'), recovery.indexOf('if (action === "head")'));
  assert.equal((createBlock.match(/enforceRecoveryCreateLimit\(req\)/g) || []).length, 1);
  assert.ok(createBlock.indexOf("enforceRecoveryCreateLimit(req)") < createBlock.indexOf("validatePayload(body.payload"));
  assert.ok(fallbackWorker.includes("const HISTORY_LIMIT = 78;"));
  assert.ok(fallbackWorker.includes("const HISTORY_BYTES_LIMIT = 12 * 1024 * 1024;"));
});

test("復旧キーごとに履歴容量を分離し、他ユーザーの世代を削除しない", () => {
  assert.ok(historyBudgetMigration.includes("create or replace function public.lbt_prune_account_vault_history("));
  assert.ok(historyBudgetMigration.includes("where vault_id = p_vault_id"));
  assert.ok(historyBudgetMigration.includes("pg_column_size(versions.payload)"));
  assert.ok(historyBudgetMigration.includes("p_max_bytes"));
  assert.ok(historyBudgetMigration.includes("security invoker"));
  assert.ok(historyBudgetMigration.includes("to service_role;"));
  assert.ok(!historyBudgetMigration.includes("delete from public.lbt_account_vault_versions;"));
  assert.ok(recovery.includes("const HISTORY_BYTES_LIMIT = 1536 * 1024;"));
  assert.ok(recovery.includes("p_vault_id: String(vault.id)"));
  assert.ok(client.includes("Number(primaryError.status) === 413"));
  assert.ok(client.includes("const MAX_PRIMARY_PAYLOAD_BYTES = 1024 * 1024;"));
});

test("削除済みアカウントの退避キーは生存アカウントとして数えず、削除と再追加の分岐は自動統合しない", () => {
  assert.match(client, /key === "lbt_account_trash"\s*\|\| key\.startsWith\("lbt_account_trash_"\)/);
  assert.match(client, /const deletedAccountId = \(entries\) =>/);
  assert.match(client, /localRows\.some\(\(row\) => row\.id === localDeletedId\)/);
  assert.match(client, /remoteRows\.some\(\(row\) => row\.id === remoteDeletedId\)/);
});

test("旧同期基準の端末は初回照合し、競合しないアカウントだけを統合する", () => {
  assert.match(client, /BASELINE_KIND_KEY\) === "plaintext-v1"/);
  assert.match(client, /既存の同期競合表示を解消しました/);
  assert.match(client, /function mergeUnambiguousSnapshots\(local, remote, \{ preferCloudChanges = false \} = \{\}\)/);
  assert.match(client, /if \(remoteBodies\.has\(id\) && remoteBodies\.get\(id\) !== value && !preferCloudChanges\) return null/);
  assert.match(client, /同じアカウントIDの内容が端末とクラウドで異なり/);
});

test("暗号化されたクラウドとの手動比較・上書き・復元は復号後の平文ハッシュで再確認する", () => {
  assert.match(client, /const decryptedCurrent = await getRemote\(\{ recoveryKey: key \}\)/);
  assert.match(client, /currentPlainHash = await hashSnapshot\(decryptedCurrent\.payload\)/);
  assert.match(client, /const decryptedLatest = await getRemote\(\{ recoveryKey: key \}\)/);
  assert.match(client, /latestPlainHash = await hashSnapshot\(decryptedLatest\.payload\)/);
  assert.match(client, /const latestPlainHash = latest\.found && latest\.payload \? await hashSnapshot\(latest\.payload\) : ""/);
  assert.match(client, /const currentPlainHash = current\.found && current\.payload \? await hashSnapshot\(current\.payload\) : ""/);
  assert.doesNotMatch(client, /currentHash !== options\.comparedHash|latestHash !== options\.comparedHash|currentHash !== selected\.remoteHash|latestHash !== guard\.expectedRemoteHash/);
});

test("クラウドへの比較済み更新と復元は暗号文ハッシュではなく復号済みの内容を比較する", () => {
  assert.match(client, /currentPlainHash = await hashSnapshot\(decryptedCurrent\.payload\)/);
  assert.match(client, /latestPlainHash = await hashSnapshot\(decryptedLatest\.payload\)/);
  assert.match(client, /const latestPlainHash = latest\.found && latest\.payload \? await hashSnapshot\(latest\.payload\) : ""/);
  assert.match(client, /const currentPlainHash = current\.found && current\.payload \? await hashSnapshot\(current\.payload\) : ""/);
  assert.match(client, /if \(!retryAfterFailure\) markSyncCheck\(\)/);
  assert.match(client, /retryAfterFailure = true/);
  assert.doesNotMatch(client, /currentHash !== options\.comparedHash|latestHash !== options\.comparedHash|currentHash !== selected\.remoteHash|latestHash !== guard\.expectedRemoteHash/);
});

test("毎時の自動保全チェックは、平文差分がなければ新しい世代を作成しない", () => {
  const start = client.indexOf("async function syncAutomatically()");
  const end = client.indexOf("function scheduleSync(", start);
  assert.ok(start >= 0 && end > start, "自動同期関数を取得できる");
  const sync = client.slice(start, end);
  const unchangedStart = sync.indexOf("if (same) {");
  const unchangedEnd = sync.indexOf("// Same known revision", unchangedStart);
  assert.ok(unchangedStart >= 0 && unchangedEnd > unchangedStart, "無変更分岐を取得できる");
  const unchanged = sync.slice(unchangedStart, unchangedEnd);
  assert.match(unchanged, /verifyRemoteSnapshotIfDue/, "無変更時は月次の整合性検証だけ行う");
  assert.doesNotMatch(unchanged, /callRecovery\(\s*\{\s*action:\s*["']backup/,
    "無変更時はバックアップAPIを呼び出さず世代を追加しない");
});

test("過去世代の端末復元は読取専用で、共有クラウド全体の復元とは別操作", () => {
  const localRestoreStart = client.indexOf("async function restoreRevision(revision)");
  const localRestoreEnd = client.indexOf("async function restoreCloudRevision", localRestoreStart);
  const localRestore = client.slice(localRestoreStart, localRestoreEnd);
  const sharedRestoreStart = client.indexOf("async function restoreCloudRevision(revision)");
  const sharedRestoreEnd = client.indexOf("async function disableOnline", sharedRestoreStart);
  const sharedRestore = client.slice(sharedRestoreStart, sharedRestoreEnd);
  assert.match(client, /action: "get_revision"/);
  assert.match(localRestore, /getHistoricalSnapshot/);
  assert.match(localRestore, /この端末だけに取り込みました/);
  assert.doesNotMatch(localRestore, /action: "restore_revision"/);
  assert.match(sharedRestore, /action: "restore_revision"/);
  assert.match(sharedRestore, /expectedRevision: Number\(currentHead\.revision\)/);
  assert.match(sharedRestore, /共有データ全体を世代/);
  assert.match(localRestore, /LOCAL_HISTORY_RESTORE_PENDING_KEY/);
  assert.match(client, /async function publishLocalHistoryRestore\(\)/);
  assert.match(client, /過去世代の共有は保留中/);
  assert.match(client, /この端末の復元内容を共有/);
  assert.match(client, /if \(readStorage\(LOCAL_HISTORY_RESTORE_PENDING_KEY\) === "1"\)/);
  assert.match(client, /button\("この端末に取り込む"/);
  assert.match(client, /button\("共有データ全体を戻す"/);
});

test("同期で共有アカウントを取り込んでも、端末ごとの現在選択アカウントは切り替えない", () => {
  const start = client.indexOf("function mergeSnapshotWithLocal(payload, options = {})");
  const end = client.indexOf("function preserveOverwrittenPrimaryBodies", start);
  const merge = client.slice(start, end);
  assert.match(merge, /const active = validIds\.has\(activeLocal\) \? activeLocal/);
  assert.match(merge, /validIds\.has\(activeRemote\) \? activeRemote/);
  assert.match(merge, /lbt_account_active is terminal-local UI state/);
});

test("三者比較の適用前にローカル・クラウドを再検査し、同時編集時は共通基準を維持する", () => {
  const syncStart = client.indexOf("async function syncAutomatically()");
  const syncEnd = client.indexOf("function scheduleSync(", syncStart);
  const sync = client.slice(syncStart, syncEnd);
  const autoRaceStart = sync.indexOf("if (!localStillCurrent)");
  const autoRaceEnd = sync.indexOf("if (mergedHash !== localHash)", autoRaceStart);
  const autoRace = sync.slice(autoRaceStart, autoRaceEnd);
  assert.match(autoRace, /retryAfterFailure = true/);
  assert.doesNotMatch(autoRace, /writeSyncBaseline\(/);
  const resolveStart = client.indexOf("async function resolvePendingMerge(choices = {})");
  const resolveEnd = client.indexOf("window.LBTCloudBackup =", resolveStart);
  const resolve = client.slice(resolveStart, resolveEnd);
  assert.match(resolve, /const localBeforeWrite = collectLocalSnapshot/);
  assert.match(resolve, /const remoteBeforeWrite = await getRemote/);
  assert.match(resolve, /if \(!localStillAtComparedVersion\)/);
  assert.match(resolve, /前回の共通基準からすぐに再比較します/);
  assert.match(resolve, /scheduleSync\(\{ immediate: true \}\)/);
});

test("片側だけのアカウント削除は必ず確認し、選択後に本体・世代・アイコンを対象ID単位で除く", () => {
  assert.match(client, /baseRow && Boolean\(localRow\) !== Boolean\(remoteRow\)/);
  assert.match(client, /removedAccountIds = \[\.\.\.baseIndexIds\]\.filter\(\(id\) => !finalIds\.has\(id\)\)/);
  assert.match(client, /preserveRemovedAccountBodies\(removedAccountIds\)/);
  assert.match(client, /key of \["lbt_account_" \+ id, "lbt_epoch_account_" \+ id\]/);
  assert.match(client, /removedIds\.forEach\(\(id\) => delete mergedIcons\[id\]\)/);
  assert.match(client, /before-account-sync-delete/);
  assert.match(client, /この端末側の削除/);
  assert.match(client, /クラウド側の削除/);
});

test("三者比較は別項目の変更を統合し、競合項目だけに選択を要求する", () => {
  assert.match(client, /function mergeThreeWaySnapshots\(baseSnapshot, localSnapshot, remoteSnapshot, choices = \{\}\)/);
  assert.match(client, /function resolvePendingMerge\(choices = \{\}\)/);
  assert.match(client, /pendingMerge = \{/);
  assert.match(client, /mergeReview: threeWay\.conflicts/);
  assert.match(client, /変更が重ならない項目は自動統合できますが、同じ項目に異なる変更があります/);
  assert.match(client, /button\("選択した内容で差分を同期"/);
  assert.match(client, /if \(before === item\.value\) continue/);
  assert.match(client, /照合中に端末データが更新されました/);
});
