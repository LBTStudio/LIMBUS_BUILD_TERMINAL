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
const recovery = read("supabase/functions/lbt-account-recovery/index.ts");
const fallbackWorker = read("cloudflare/recovery-worker/worker.js");
const fallbackSchema = read("cloudflare/recovery-worker/schema.sql");
const shareHtml = read("share.html");

test("復旧キーは任意で、初期化・ローカル保存だけではアップロードしない", () => {
  assert.match(client, /復旧キーは未設定です/);
  assert.match(client, /function scheduleSync\(\)[\s\S]*?readStorage\(ENABLED_KEY\) !== "1"/);
  assert.match(client, /function setEnabled\(enabled\)/);
  assert.match(client, /window\.LBTCloudBackupPanel = CloudBackupPanel/);
  assert.match(ui, /window\.LBTCloudBackupPanel/);
  assert.match(client, /初回アップロードは明示的な操作が必要です/);
});

test("別キーでの照合・復元は保存済みキーの置き換え前に確認する", () => {
  assert.match(client, /function confirmRecoveryKeyReplacement\(newKey\)/);
  assert.match(client, /if \(!confirmRecoveryKeyReplacement\(key\)\)/, "restoreWithKey が確認を呼ぶ");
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
  assert.match(client, /同じIDのアカウントはクラウドの内容に更新し/);
  assert.match(client, /端末にだけある別アカウントは保持します/);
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
  assert.match(recovery, /const HISTORY_LIMIT = 10/);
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
  assert.match(client, /const result = await callRecovery\(\{ action: "backup", expectedRevision, payload, recoveryKey: key \}\)/);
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
  assert.match(client, /button\("復旧キーを発行して保全", \(\) => run\(createRecoveryKey\), "is-primary"\)/);
  assert.match(client, /h\("label", \{ htmlFor: "lbt-cloud-recovery-key" \}, "復旧キーを入力してデータを照合（ログイン不要）"\)/);
  assert.match(client, /クラウドの内容でこの端末を復元/);
  assert.match(client, /この端末の内容でクラウドを更新/);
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
  assert.match(fallbackWorker, /HISTORY_LIMIT = 10/);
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
  assert.ok(client.includes("復旧キーを入力してデータを照合（ログイン不要）"));
  assert.ok(client.includes('button("クラウドの内容でこの端末を復元"'));
  assert.ok(client.includes('button("この端末の内容でクラウドを更新"'));
  assert.ok(client.includes('const BASELINE_HASH_KEY = "lbt_cloud_last_synced_hash_v1"'));
  assert.ok(client.includes("localHash === baselineHash"));
  assert.ok(client.includes("remoteHash === baselineHash"));
  assert.ok(client.includes("identityOverlapPercent"));
  assert.ok(client.includes("contentMatchPercent"));
  assert.ok(client.includes("同名ですがIDが異なるアカウント候補があります（自動統合はしません）"));
  assert.ok(client.includes('!hasKey && !comparison ? button("復旧キーを発行して保全"'));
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
  assert.match(client, /function mergeSnapshotWithLocal\(payload\)/);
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
  assert.match(client, /if \(!hasCompleteMeaningfulAccountData\(payload\)\)[\s\S]*?自動同期を停止しました/);
  assert.match(client, /if \(!same && \(!known \|\| known !== Number\(current\.revision\)\)\)/);
});

test("クラウド復元後にアカウントの起動世代を再取得する", () => {
  assert.match(client, /window\.LBT_accounts\?\.rebaseAfterRestore\?\.\(\)/);
  assert.match(storage, /rebaseAfterRestore: rebaseActiveAccountAfterRestore/);
});


test("正規化失敗で保存停止中のデータは、JSONが読めてもクラウド送信しない", () => {
  assert.match(client, /if \(window\.__LBT_SAVE_BLOCKED__\) return false/);
  assert.match(client, /hasCompleteMeaningfulAccountData\(payload\)/);
  assert.match(client, /function syncAutomatically\(\)[\s\S]*?hasCompleteMeaningfulAccountData/);
  assert.match(client, /async function createRecoveryKey\(\)[\s\S]*?hasCompleteMeaningfulAccountData/);
});

test("復元前の同一アカウント退避は、一覧で日時順に認識できるキー形式を使う", () => {
  assert.match(client, /\.backup\.\$\{Date\.now\(\)\}\.restore\./);
  assert.match(storage, /\.backup\.\$\{Date\.now\(\)\}\.\$\{nonce\}/);
});

test("クラウドとローカルのアカウント索引が異なっても、端末専用アイコンを残す", () => {
  assert.match(client, /const mergedIcons = \{/);
  assert.match(client, /parseIcons\(localMap\.get\("lbt_accounts_icons"\)\)/);
  assert.match(client, /parseIcons\(remoteMap\.get\("lbt_accounts_icons"\)\)/);
});
