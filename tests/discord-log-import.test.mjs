import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const DB = JSON.parse(read("../data/db.json"));
DB.items = JSON.parse(read("../data/items.json")); // 本番 index.html と同じく window.DB.items に設定される
DB.specialItems = JSON.parse(read("../data/special-items.json"));

function vmCtx(extraWindow) {
  const ctx = { window: { DB, ...(extraWindow || {}) }, console, module: { exports: {} } };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  return ctx;
}

/* 本番のLedgerルールをそのまま使う（人格購入200LP / 同期50欠片）。 */
const ruleCtx = vmCtx();
vm.runInContext(read("../js/ledger-provenance.js"), ruleCtx);
const acquireCost = ruleCtx.window.LBT_acquireCost;
const provenance = ruleCtx.window.LBT_provenance;

/* 本番の名前解決を作る。 */
const rosterCtx = vmCtx();
vm.runInContext(read("../js/roster-resolver.js"), rosterCtx);
const R = rosterCtx.module.exports;
const nameIndex = R.buildNameIndex(DB, {});
const baseResolve = (name) => R.resolveCandidates(nameIndex, name)?.[0] || null;

/* 新モジュール → 本体の順に読み込む。ブラウザと同じ window 共有。 */
const ctx = vmCtx({
  LBT_buildNameIndex: R.buildNameIndex,
  LBT_resolveCandidates: (name) => baseResolve(name),
  LBT_acquireCost: acquireCost,
  LBT_provenance: provenance
});
vm.runInContext(read("../js/discord-log-import.js"), ctx);
vm.runInContext(read("../js/result-text-import.js"), ctx);
const T = ctx.window.LBT_textImport;
const D = ctx.window.LBT_discordImport;
const FIXTURE = read("../tests/fixtures/result-log-full.txt");

test("Discord形式を検出し、｜区切り形式は本体側に残す", () => {
  assert.equal(D.isDiscordText(FIXTURE), true);
  assert.equal(D.isDiscordText("【A】\n報酬｜LP:150\n購入｜壊し砕く打撃(150LP)"), false);
});

test("本番 parseText が Discord 形式を専用モジュールへ委譲する", () => {
  const out = T.parseText(FIXTURE);
  assert.equal(out.discord, true, "Discordモジュールの結果が返る");
  assert.equal(out.records.length, 225);
  assert.equal(out.skipped.length, 0);
});

test("plan がDB/ルール価格で明細を補完し、未確定の残高・券情報はレビューへ残す", () => {
  const parsed = T.parseText(FIXTURE);
  const plan = T.plan(parsed, { resolve: baseResolve });
  const unexpected = plan.skipped.filter((warning) =>
    !["balance-mismatch", "balance-mismatch-pack", "balance-ambiguous",
      "expense-allocation-review", "expense-total-mismatch"].includes(warning.kind)
    && !/(?:チケット種別|券種|抽出先|交換先|金額の記載がないためDB価格を照合)/.test(warning.reason || "")
  );
  assert.equal(unexpected.length, 0, "未確定の券情報・残高以外に解析エラーを残さない");
  assert.ok(plan.actions.filter((a) => a.note && /DB価格/.test(a.note)).length > 0, "原文に金額の明記が無い明細を価格で補完");
  assert.ok(plan.actions.some((a) => a.type === "ADD_RESULT"));
  assert.ok(plan.actions.some((a) => a.type === "ADD_ENTRY"));
});

test("現在LP：の後続欠片残高を収入に数えない", () => {
  const out = T.parseText([
    "【A】",
    "LP111：現在123",
    "選択式抽出チケットor人格優先着用権",
    "現在LP：3656",
    "欠片：1362"
  ].join("\n"));
  const r = out.records[0];
  assert.equal(r.income.lp, 111);
  assert.equal(r.income.shards, 0);
});

test("｜区切り形式は従来どおり本体が解析する（回帰）", () => {
  const out = T.parseText([
    "【シナリオA】(作：作者名)",
    "報酬｜LP:150/自我の欠片:70",
    "購入｜壊し砕く打撃(150LP)"
  ].join("\n"));
  assert.equal(out.discord, undefined);
  assert.equal(out.records.length, 1);
  assert.equal(out.records[0].income.lp, 150);
  assert.equal(out.records[0].spends.length, 1);
});

test("黒獣筆頭3件の所属は原文通り全候補を保持する", () => {
  const all = [...(DB.normal_personas || []), ...(DB.tokui_personas || [])];
  for (const [name, aff] of [
    ["黒獣-卯 筆頭", "黒獣 黒獣-卯 H社"],
    ["黒獣-酉 筆頭", "黒獣 黒獣-酉 H社"],
    ["黒獣-午 筆頭", "黒獣 黒獣-午 H社"]
  ]) {
    const p = all.find((x) => x.name === name);
    assert.ok(p, `${name} がDBに存在`);
    assert.equal(p.affiliation, aff, `${name} の所属が全候補`);
  }
});


test("チケット＋交換先はチケット収入ではなく、券の消費とDB所持獲得に分ける", () => {
  const parsed = D.parseText([
    "【抽出ログ】",
    "90LP：現在100LP",
    "29欠片：現在39欠片",
    "抽出チケットx1：シュエ家私兵の人格"
  ].join("\n"));
  assert.equal(parsed.records.length, 1);
  const record = parsed.records[0];
  assert.equal(record.tickets.length, 0, "交換済みチケットを獲得在庫にしない");
  assert.equal(record.ticketUses.length, 1);
  assert.equal(record.ticketUses[0].kind, null, "「抽出チケット」だけでは券種を断定せず、交換先DBから計画時に推定する");
  assert.equal(record.ticketUses[0].count, 1);
  assert.equal(record.ticketUses[0].targetName, "シュエ家私兵");

  const plan = T.plan(parsed, {
    resolve: baseResolve,
    ownedPersonas: new Set(),
    ownedEgos: new Set()
  });
  assert.ok(plan.actions.some((action) => action.type === "SPEND_TICKET"
    && action.kind === "persona" && action.count === -1), "人格抽出券を1枚消費");
  assert.ok(plan.actions.some((action) => action.type === "ADD_ROSTER"
    && action.mode === "n" && String(action.no) === "53"), "DBのシュエ家私兵へ所持を帰属");
  assert.ok(plan.identities.some((identity) => identity.name === "シュエ家私兵"
    && identity.viaTicket), "プレビューにもチケット交換先を表示");
});

test("全角枚数・省略表記「抽出チケット１：名前」を意味として解釈する", () => {
  const parsed = D.parseText([
    "【表記ゆれ】",
    "人格抽出チケット１：シュエ家私兵の人格",
    "抽出1：LCE E.G.O:提灯の人格"
  ].join("\n"));
  assert.equal(parsed.records.length, 1);
  const tickets = Array.from(parsed.records[0].ticketUses);
  assert.equal(tickets.length, 2);
  assert.equal(tickets[0].kind, "persona");
  assert.equal(tickets[0].count, 1);
  assert.equal(tickets[0].targetName, "シュエ家私兵");
  assert.equal(tickets[1].kind, null);
  assert.equal(tickets[1].count, 1);
  assert.equal(tickets[1].targetName, "LCE E.G.O:提灯");
});

test("交換先の名前にE.G.Oと含まれても、DBが人格なら人格券として解決する", () => {
  const parsed = D.parseText([
    "【LCE抽出】",
    "抽出1：LCE E.G.O:提灯の人格"
  ].join("\n"));
  assert.equal(parsed.records[0].ticketUses[0].kind, null,
    "抽出元の券種はtarget名から推測しない");
  const plan = T.plan(parsed, { resolve: baseResolve, ownedPersonas: new Set(), ownedEgos: new Set() });
  assert.ok(plan.actions.some((action) => action.type === "SPEND_TICKET"
    && action.kind === "persona" && action.count === -1));
  assert.ok(plan.actions.some((action) => action.type === "ADD_ROSTER"
    && action.mode === "n" && String(action.no) === "78"),
    "DB上のLCEE.G.O:提灯（人格）へ所持を帰属");
});

test("DB一致で券種が無修飾でも人格券へ帰属し、UI用解決情報を返す", () => {
  const parsed = D.parseText([
    "【DB帰属】",
    "抽出チケット1：シュエ家私兵"
  ].join("\n"));
  const plan = T.plan(parsed, {
    resolve: baseResolve,
    ownedPersonas: new Set(),
    ownedEgos: new Set()
  });
  assert.ok(plan.actions.some((action) => action.type === "SPEND_TICKET"
    && action.kind === "persona" && action.count === -1), "DBの実体が人格なので人格券を消費");
  const key = D.ticketResolutionKey(0, parsed.records[0].ticketUses[0]);
  assert.equal(plan.ticketUseResolutions[key]?.kind, "persona");
});

test("E.G.O名をDBで解決した抽出はE.G.O券消費とE.G.O所持追加にする", () => {
  const parsed = D.parseText([
    "【E.G.O抽出】",
    "抽出1：LCE E.G.O:提灯の人格"
  ].join("\n"));
  const egoHit = { name: "提灯：妖精提灯", kinds: [{ kind: "ego", rank: "HE", no: 55 }] };
  const plan = T.plan(parsed, {
    resolve: (name) => name === "LCE E.G.O:提灯" ? egoHit : null,
    ownedPersonas: new Set(),
    ownedEgos: new Set()
  });
  assert.ok(plan.actions.some((action) => action.type === "SPEND_TICKET"
    && action.kind === "ego" && action.count === -1), "E.G.O抽出券を1枚消費");
  assert.ok(plan.actions.some((action) => action.type === "ADD_ROSTER_EGO"
    && action.rank === "HE" && String(action.no) === "55"), "E.G.O所持へDB番号で帰属");
});

test("交換先のない人格抽出チケットは獲得在庫として維持し、消費しない", () => {
  const parsed = D.parseText([
    "【券のみ】",
    "人格抽出チケット"
  ].join("\n"));
  assert.equal(parsed.records[0].tickets.length, 1);
  assert.equal(parsed.records[0].ticketUses.length, 0);
  const plan = T.plan(parsed, { resolve: baseResolve });
  const result = plan.actions.find((action) => action.type === "ADD_RESULT");
  assert.equal(result.income.tickets.persona, 1);
  assert.equal(plan.actions.some((action) => action.type === "SPEND_TICKET"), false);
});


test("前後の現在残高・収入・支出が揃った区間だけLP差分を検証する", () => {
  const matching = D.parseText([
    "【開始】",
    "100LP：現在100LP",
    "【次】",
    "20LP：現在70LP",
    "・支出",
    "名称不明の購入50LP"
  ].join("\n"));
  const ok = T.plan(matching, { resolve: baseResolve });
  assert.equal(ok.skipped.filter((item) => item.kind === "balance-mismatch").length, 0,
    "100 → 70 は +20 -50 = -30 と一致する");

  const mismatch = D.parseText([
    "【開始】",
    "100LP：現在100LP",
    "【次】",
    "20LP：現在80LP",
    "・支出",
    "名称不明の購入50LP"
  ].join("\n"));
  const review = T.plan(mismatch, { resolve: baseResolve });
  const warning = review.skipped.find((item) => item.kind === "balance-mismatch" && item.currency === "lp");
  assert.ok(warning, "実残高 -20 と計算収支 -30 の差を検出する");
  assert.match(warning.reason, /実残高 \-20、収入・支出計算 \-30/);
});

test("残高の片側欠落や未確定支出を挟む区間は、残高ミスとして誤警告しない", () => {
  const parsed = D.parseText([
    "【開始】",
    "100LP：現在100LP",
    "【不明支出】",
    "・支出",
    "名称不明の商品",
    "【次】",
    "20LP：現在70LP"
  ].join("\n"));
  assert.equal(parsed.records[1].spends.length, 1, "支出セクションの金額なし明細を未確定支出として保持");
  assert.equal(parsed.records[1].spends[0].needsDecision, true);
  const plan = T.plan(parsed, { resolve: baseResolve });
  assert.equal(plan.skipped.filter((item) => item.kind === "balance-mismatch").length, 0,
    "費用不明の区間は検証を保留し、LPの誤警告を出さない");
});


test("チケット行ではない獲得名もDBへ直接照合して所持へ帰属する", () => {
  const parsed = D.parseText([
    "【直接獲得】",
    "北部ヂェーヴィチ協会 4 課フィクサー"
  ].join("\n"));
  const plan = T.plan(parsed, {
    resolve: baseResolve,
    ownedPersonas: new Set(),
    ownedEgos: new Set()
  });
  assert.ok(plan.actions.some((action) => action.type === "ADD_ROSTER"),
    "テキスト上の人格名だけでもDB一致を通じて所持へ反映");
  assert.equal(plan.skipped.some((item) => /照合できませんでした/.test(item.reason || "")), false,
    "ただの注記を全件エラーへ変換しない");
});

test("複数対象を列挙した「選択チケで」は枚数を推測せず注記に留める", () => {
  const parsed = D.parseText([
    "【選択券メモ】",
    "貯めてた選択チケで、殺害救済：首吊り風船　彼方の欠片：宇宙の欠片　提灯：妖精提灯"
  ].join("\n"));
  const record = parsed.records[0];
  assert.equal(record.tickets.length, 0);
  assert.equal(record.ticketUses.length, 0);
  assert.ok(record.notes.some((line) => /選択チケで/.test(line)),
    "複数対象の自然文は原文注記として失わない");
});

test("チケット枚数の不正なカンマや小数を切り詰めて計上しない", () => {
  for (const line of [
    "人格抽出チケット×1,20",
    "抽出チケット×2.5：シュエ家私兵の人格"
  ]) {
    const parsed = D.parseText(["【枚数不正】", line].join("\n"));
    const record = parsed.records[0];
    assert.equal(record.tickets.length, 0, line + " を券の収入へ計上しない");
    assert.ok(record.ticketUses.some((ticket) => ticket.error), line + " を要確認にする");
  }
});


test("券種と枚数が明記され交換先だけ不明な場合、券消費は保持して所持追加だけ保留", () => {
  const parsed = D.parseText([
    "【不明な交換先】",
    "人格抽出チケットx1：DBに存在しない人格"
  ].join("\n"));
  const plan = T.plan(parsed, { resolve: () => null });
  assert.ok(plan.actions.some((action) => action.type === "SPEND_TICKET"
    && action.kind === "persona" && action.count === -1), "確定した券消費は保持");
  assert.equal(plan.actions.some((action) => action.type === "ADD_ROSTER"), false,
    "DB照合できない人格を所持へ追加しない");
  assert.ok(plan.skipped.some((warning) => /所持追加は保留/.test(warning.reason || "")),
    "交換先だけが未解決であることを警告");
});


test("種別不明のチケット収入はプレビューで選んだ分類を反映する", () => {
  const parsed = D.parseText(["【手動分類】", "抽出チケットx1"].join("\n"));
  const ticket = parsed.records[0].tickets[0];
  const key = D.ticketResolutionKey(0, ticket);
  const plan = T.plan(parsed, { resolve: baseResolve, ticketResolved: { [key]: { kind: "persona" } } });
  const result = plan.actions.find((action) => action.type === "ADD_RESULT");
  assert.equal(result.income.tickets.persona, 1);
  assert.equal(plan.skipped.some((warning) => /種別・対象パック名/.test(warning.reason || "")), false);
});

test("手動で指定したテーマパック券の対象名と枚数を収入へ保持する", () => {
  const parsed = D.parseText(["【パック券】", "テーマパック抽出チケットx2"].join("\n"));
  const ticket = parsed.records[0].tickets[0];
  const key = D.ticketResolutionKey(0, ticket);
  const plan = T.plan(parsed, {
    resolve: baseResolve,
    ticketResolved: { [key]: { kind: "pack", pack: "本に成った者たちⅠ" } }
  });
  const result = plan.actions.find((action) => action.type === "ADD_RESULT");
  assert.equal(result.income.tickets.pack["本に成った者たちⅠ"], 2);
});


test("ガチャ券で人格名が抽出された履歴は、券種の通称よりDBの交換先を優先する", () => {
  const redeemed = D.parseText([
    "【ガチャ抽出】",
    "抽出ガチャチケット×1「N 社中鎚の人格」"
  ].join("\n"));
  const use = redeemed.records[0].ticketUses[0];
  assert.equal(use.targetName, "N 社中鎚");
  const plan = T.plan(redeemed, { resolve: baseResolve, ownedPersonas: new Set(), ownedEgos: new Set() });
  assert.ok(plan.actions.some((action) => action.type === "SPEND_TICKET"
    && action.kind === "persona" && action.count === -1),
    "交換先が人格DBに一致するので人格券の消費として扱う");
  assert.ok(plan.actions.some((action) => action.type === "ADD_ROSTER"
    && action.mode === "n" && String(action.no) === "60"));

  const ticketOnly = D.parseText(["【ガチャ券だけ】", "抽出ガチャチケット×1"].join("\n"));
  const gainPlan = T.plan(ticketOnly, { resolve: baseResolve });
  const result = gainPlan.actions.find((action) => action.type === "ADD_RESULT");
  assert.equal(result.income.tickets.ego, 1,
    "交換先のない「ガチャ券」は従来の券種分類を維持する");
});


test("抽出チケットを複数枚まとめて使用した記録は消費枚数だけ保持する", () => {
  const parsed = D.parseText([
    "【抽出集計】",
    "抽出チケット38枚数を使用し、35の通常人格を抽出。"
  ].join("\n"));
  const ticketUse = parsed.records[0].ticketUses[0];
  assert.equal(parsed.records[0].tickets.length, 0);
  assert.equal(ticketUse.kind, "persona");
  assert.equal(ticketUse.count, 38);
  assert.equal(ticketUse.targetName, "", "個別の交換先を推測しない");

  const plan = T.plan(parsed, { resolve: baseResolve });
  assert.ok(plan.actions.some((action) => action.type === "SPEND_TICKET"
    && action.kind === "persona" && action.count === -38), "確認できた券消費枚数を記録");
  assert.equal(plan.actions.some((action) => action.type === "ADD_ROSTER"), false,
    "個別の取得人格名が無いため所持追加しない");
});


test("DB名付きテーマパック券は交換先ではなくパック券収入にする", () => {
  const parsed = D.parseText(["【パック報酬】", "テーマパックチケット 『断ち切れない』"].join("\n"));
  const ticket = parsed.records[0].tickets[0];
  assert.equal(ticket.kind, "pack");
  assert.equal(ticket.pack, "断ち切れない");
  const plan = T.plan(parsed, { resolve: baseResolve });
  const result = plan.actions.find((action) => action.type === "ADD_RESULT");
  assert.equal(result.income.tickets.pack["断ち切れない"], 1);
  assert.equal(plan.actions.some((action) => action.type === "SPEND_TICKET"), false);
});

test("選択肢や汎用所持条件の説明文をチケット消費に変換しない", () => {
  const parsed = D.parseText([
    "【説明文】",
    "選択式抽出チケットor人格優先着用権",
    "人格チケット1とガチャチケで特異人格は全て獲得しています"
  ].join("\n"));
  const record = parsed.records[0];
  assert.equal(record.tickets.length, 0);
  assert.equal(record.ticketUses.length, 0);
  assert.equal(record.notes.length, 2);
});


test("条件付きチケット報酬は条件達成が記録されるまで所持数へ加算しない", () => {
  const parsed = D.parseText([
    "【条件付き報酬】",
    "1Tキルボーナス（達成してたら）：人格抽出チケットx1",
    "※もし人格フルコンプの場合はEGOチケ"
  ].join("\n"));
  const record = parsed.records[0];
  assert.equal(record.tickets.length, 0);
  assert.equal(record.ticketUses.length, 0);
  assert.equal(record.notes.length, 2);
});


test("チケット名だけの記録は収入、明示的なx1消費は対象なしの消費として区別する", () => {
  const income = D.parseText(["【券獲得】", "人格抽出チケット"].join("\n"));
  assert.equal(income.records[0].tickets.length, 1);
  assert.equal(income.records[0].ticketUses.length, 0);

  const spent = D.parseText(["【券消費】", "人格抽出チケットx1消費"].join("\n"));
  assert.equal(spent.records[0].tickets.length, 0);
  assert.equal(spent.records[0].ticketUses.length, 1);
  assert.equal(spent.records[0].ticketUses[0].targetName, "");
  const plan = T.plan(spent, { resolve: baseResolve });
  assert.ok(plan.actions.some((action) => action.type === "SPEND_TICKET"
    && action.kind === "persona" && action.count === -1));
  assert.equal(plan.actions.some((action) => action.type === "ADD_ROSTER"), false);
});

test("対象名がチケット表記より前にある保管済み選択券の記録を解釈する", () => {
  const parsed = D.parseText(["【保管券使用】", "ホーネット：女王蜂※保管していた選択チケット"].join("\n"));
  const use = parsed.records[0].ticketUses[0];
  assert.equal(use.kind, "choice");
  assert.equal(use.count, 1);
  assert.equal(use.targetName, "ホーネット:女王蜂", "照合用に全角記号を半角へ正規化する");
});


test("チケット枚数は括弧書き・漢数字・全角数字の表記ゆれを吸収する", () => {
  const cases = [
    ["人格抽出チケット(2枚)", 2],
    ["人格チケ一枚", 1],
    ["人格抽出チケット１枚", 1],
    ["人格抽出チケット（十一枚）", 11]
  ];
  for (const [line, expected] of cases) {
    const parsed = D.parseText(["【枚数ゆれ】", line].join("\n"));
    assert.equal(parsed.records[0].tickets[0]?.count, expected, line);
    assert.equal(parsed.records[0].ticketUses.length, 0, line + " は獲得表記");
  }
});


test("支出節の金額なし品名をDB価格で補完し、プレビュー用の価格解決も返す", () => {
  const parsed = D.parseText([
    "【DB価格補完】",
    "・支出",
    "報酬についての補足メモ",
    "DB照合対象"
  ].join("\n"));
  assert.equal(parsed.records[0].spends.length, 1, "説明行は支出にせず、金額なしの品名だけ拾う");
  assert.equal(parsed.records[0].spends[0].needsDecision, true);
  const plan = T.plan(parsed, {
    resolve: () => ({
      name: "DB照合対象",
      kinds: [{ kind: "spirit", price: { lp: 24, shards: 0 } }]
    })
  });
  const entry = plan.actions.find((action) => action.type === "ADD_ENTRY");
  assert.equal(entry.name, "DB照合対象");
  assert.equal(entry.cost.lp, 24);
  assert.equal(entry.note, "DB価格で補完（原文に金額の明記なし）");
  assert.equal(plan.spendResolutions["0:0"].cost.lp, 24);
  assert.equal(plan.spendResolutions["0:0"].fromDb, true);
  const excluded = T.plan(parsed, {
    resolve: () => ({
      name: "DB照合対象",
      kinds: [{ kind: "spirit", price: { lp: 24, shards: 0 } }]
    }),
    excluded: new Set(["0:0"])
  });
  assert.ok(excluded.spendResolutions["0:0"], "除外中でもプレビューにDB価格を表示できる");
  assert.equal(excluded.actions.some((action) => action.type === "ADD_ENTRY"), false,
    "除外した支出は取り込まない");
});
