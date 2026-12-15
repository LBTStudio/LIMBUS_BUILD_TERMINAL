import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/* DBの本文はPDFから転記しているため、二段組みレイアウトや改ページの影響で
   次の型の破損が混入しうる。個別の人格を狙った回帰テストでは同種の再発を
   検出できないため、破損の型そのものをDB全体に対して検査する。
     - ページ見出し「〜の人格」の「人格」が効果本文末尾へ流入する
     - 行折り返しでダイス効果の断片が効果本文へ流入する
     - 文が助詞・活用途中で終わる（本文の途中切断）
     - 見出し語の途中に空白が入る（「一方 攻撃時」「再 使用」） */

const db = JSON.parse(readFileSync(new URL("../data/db.json", import.meta.url), "utf8"));
const sourceCandidates = JSON.parse(readFileSync(new URL("../data/provenance/three-book-audit.json", import.meta.url), "utf8")).candidates;
const allPersonas = [
  ...(db.normal_personas || []).map((persona) => ["通常", persona]),
  ...(db.tokui_personas || []).map((persona) => ["特異点", persona])
];

// 句読点・空白はPDF側のレイアウトで欠落しうるため、比較時は除去する。
const canon = (text) => String(text || "").replace(/[\s。、，,.・：:；;]/g, "");

function collectTexts(persona) {
  const rows = [
    ["パッシブ常時効果", persona.passive_always],
    ["パッシブ効果", persona.passive_effect]
  ];
  (persona.skills || []).forEach((skill) => {
    rows.push([`${skill.rank}効果`, skill.effect]);
    (skill.dice || []).forEach((dice, index) => rows.push([`${skill.rank}ダイス${index + 1}`, dice.effect]));
  });
  (persona.unique_buffs || []).forEach((buff) => rows.push([`固有バフ「${buff.name}」`, buff.desc]));
  return rows;
}

test("効果本文の末尾にページ見出し由来の「人格」が混入していない", () => {
  const problems = [];
  allPersonas.forEach(([mode, persona]) => {
    collectTexts(persona).forEach(([label, text]) => {
      if (String(text || "").trim().endsWith("人格")) {
        problems.push(`${mode}/${persona.name}/${label}: ${String(text).slice(-40)}`);
      }
    });
  });
  assert.deepEqual(problems, []);
});

test("スキル効果本文へ同一スキルのダイス効果の断片が流入していない", () => {
  const problems = [];
  allPersonas.forEach(([mode, persona]) => {
    (persona.skills || []).forEach((skill) => {
      const effect = canon(skill.effect);
      if (!effect) return;
      const diceTexts = (skill.dice || []).map((dice) => canon(dice.effect)).filter(Boolean);
      // A shared suffix is only a heuristic. The source can apply the same
      // status on match loss and on hit (pack p83). Require BOTH complete
      // effect and dice equality with independently extracted PDF cells.
      const sourcePersona = sourceCandidates.find((c) => ["normal_personas", "tokui_personas"].includes(c.kind) && canon(c.data.name) === canon(persona.name));
      const sourceSkill = sourcePersona?.data.skills.find((s) => s.name === skill.name && s.rank === skill.rank);
      const sourceVerified = sourceSkill && canon(sourceSkill.effect) === effect
        && JSON.stringify(sourceSkill.dice.map((d) => [d.roll, canon(d.effect)])) === JSON.stringify((skill.dice || []).map((d) => [d.roll, canon(d.effect)]));
      if (sourceVerified) return;
      for (let length = 8; length < Math.min(effect.length, 60); length++) {
        const tail = effect.slice(-length);
        if (diceTexts.some((diceText) => diceText.endsWith(tail))) {
          problems.push(`${mode}/${persona.name}/${skill.rank}: 重複断片「${tail.slice(0, 40)}」`);
          return;
        }
      }
    });
  });
  assert.deepEqual(problems, []);
});

test("本文が助詞・活用途中で終わる途中切断が残っていない", () => {
  // 「〜を」「〜が」「ク」（クリティカルの切断）などで終わる本文は転記途中で切れている。
  const truncated = /(?:[はがをにでとやのへも]|ク|クリ)$/;

  /* ただし原典がそう組んでいるなら、DBは正しく写している。

       紙面25（パック）「仕立屋 謝肉祭」固有バフ「縫製」
         生地を仕立てる為の工程。素敵な生地を生み出すために   余白49.52pt

       行末に全角8文字ぶんの余白があり、組版の都合で切れたのではない。
       原典の文がそこで終わっている（用語集の紙面197では
       「…生み出すために（最大3）」と続くが、人格の紙面では続かない）。

     助詞で終わるかどうかは切断の「兆候」であって証拠ではない。
     原典の段落と突き合わせて、初めて切断かどうかが決まる。 */
  const sourceParagraphs = new Set();
  for (const key of ["core", "supplement", "pack1"]) {
    const url = new URL(`../data/provenance/${key}.paragraphs.txt`, import.meta.url);
    for (const line of readFileSync(url, "utf8").split("\n")) {
      const flat = canon(line);
      if (flat) sourceParagraphs.add(flat);
    }
  }
  const printedAsIs = (line) => sourceParagraphs.has(canon(line));

  const problems = [];
  allPersonas.forEach(([mode, persona]) => {
    collectTexts(persona).forEach(([label, text]) => {
      const body = String(text || "").trim();
      if (!body) return;
      const lastLine = body.split("\n").pop().trim();
      if (!truncated.test(lastLine)) return;
      if (printedAsIs(lastLine)) return;
      problems.push(`${mode}/${persona.name}/${label}: ...${lastLine.slice(-36)}`);
    });
  });
  assert.deepEqual(problems, []);
});

test("発動タイミング見出しや定型語の途中に空白が入っていない", () => {
  // PDF転記で「一方 攻撃時」「再 使用」のように語中へ空白が入ると、整形処理が見出しを認識できない。
  const words = ["一方攻撃時", "クリティカル的中時", "再使用", "破裂爆発", "振動爆発", "戦闘開始時", "マッチ勝利時", "マッチ敗北時"];
  const serialized = JSON.stringify(db);
  const problems = [];
  words.forEach((word) => {
    const spaced = new RegExp([...word].map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[ \\u3000]*"), "g");
    (serialized.match(spaced) || []).forEach((match) => {
      if (match !== word) problems.push(`${word}: ${JSON.stringify(match)}`);
    });
  });
  assert.deepEqual([...new Set(problems)], []);
});

test("DBの本文はPDF原典と同じ表記の語彙を保持している（既知の修正箇所の固定）", () => {
  // 過去に破損が確認された箇所を、修正後の正しい本文で固定する。
  const find = (name) => allPersonas.map(([, persona]) => persona).find((persona) => persona.name === name);
  // 同一ランクに派生スキルが並ぶ人格があるため、必要に応じてスキル名でも絞り込む。
  const skillOf = (name, rank, skillName) => (find(name)?.skills || [])
    .find((skill) => skill.rank === rank && (!skillName || skill.name === skillName));

  assert.equal(skillOf("黒獣-卯", "スキル2").effect, "自分の速度が対象より3以上高ければスキルd値+1。\n一方攻撃時：破裂2を付与");
  assert.equal(skillOf("バラのスパナ工房B", "スキル4").effect, "対象の振動が10以上ならスキル威力+2");
  assert.equal(skillOf("南部ツヴァイ協会5課フィクサー", "スキル3").effect, "使用時：次のRに挑発値6を得る");
  assert.equal(skillOf("第四銀工房弓派フィクサー", "スキル3").effect, "使用時：呼吸4を得る");
  assert.equal(
    skillOf("第四銀工房弓派フィクサー", "スキル3").dice[0].effect,
    "銃撃。的中時、弾丸を3消費し[破裂爆発]。破裂を4消費。クリティカルダメージ量+3"
  );
  assert.equal(
    skillOf("剣契頭目", "スキル4-2", "骨断").dice[3].effect,
    "的中時、自分の呼吸の数だけ固定ダメ―ジを与える。クリティカルダメージ量+10"
  );
  assert.equal(skillOf("カジノ警備員", "スキル4").effect, "");
});

test("固有バフの上限は効果文から判別してDBに明示する（未指定の既定値に依存しない）", () => {
  /* 上限が無いまま 20 / null / 99 という経路別の既定値に委ねると、同じバフが
     出力先ごとに別の上限を持つ。DB側で効果文を読んで確定し、欠落をtestで塞ぐ。 */
  const buffs = allPersonas.flatMap(([, persona]) => (persona.unique_buffs || []));
  const missing = buffs.filter((b) => !Number.isInteger(b.max) || b.max <= 0);
  assert.deepEqual(missing.map((b) => b.name), [], "上限が数値で明示されていない固有バフ");

  const judged = new Map([
    ["探求した知識", 4],   // 捨てたスキルのランク（原典では 0〜4）に変動する
    ["沈潜-孤独", 99],     // 本文に「（最大99）」と明記
    ["指令の印", 1],       // 「使用されたなら印スキルでなくなる」二値の印
    ["武器", 9]            // 効果文に列挙された武器9種が除外されて減る
  ]);
  for (const [name, max] of judged) {
    const rows = buffs.filter((b) => b.name === name);
    assert.ok(rows.length > 0, `${name} がDBに存在する`);
    for (const row of rows) assert.equal(row.max, max, `${name} の上限は効果文から判別した値`);
  }
});

test("折り返しに割れた文の途中の改行が残っていない（括弧補足・助詞・語の分断）", () => {
  /* 紙面の折り返し位置で改行が入ると、画面では一文が途中で切れて見える。
     検出した型は tools/provenance/repairs.json へ記録して修正済み（2026-12 の全件監査）。
       - 行頭の括弧補足（「（最大6）。…」「（戦闘中1回）。…」）が前文と割れている
       - 読点・助詞（から／まで／ごとに）の直後で割れている
       - 状態名などの語の途中で割れている（「代行／[ヘルメス]」「指令の加／護」）
       - 「対象の／HP」のように連体修飾が次行へ送られている
     条項ごとの改行（前行が用言や句読点で終わり、次行が見出し・条件で始まる）は
     DB の通常の書き方なので、そちらは問題にしない。 */
  const texts = [];
  const collect = (where, text) => { if (typeof text === "string" && text.includes("\n")) texts.push([where, text]); };
  for (const [label, persona] of allPersonas) {
    collectTexts(persona).forEach(([l, text]) => collect(`${label}/${persona.name}/${l}`, text));
  }
  const walkStrings = (value, where) => {
    if (typeof value === "string") collect(where, value);
    else if (Array.isArray(value)) value.forEach((v, i) => walkStrings(v, `${where}[${i}]`));
    else if (value && typeof value === "object") Object.entries(value).forEach(([k, v]) => walkStrings(v, `${where}.${k}`));
  };
  walkStrings(db.egos || [], "E.G.O");
  walkStrings(db.support_passives || [], "サポート");

  const terminator = /[。：；…」』）)!?】\]]$/;
  const timingHead = /^(使用時|攻撃後|攻撃前|攻撃時|一方攻撃時|戦闘開始時|R開始時|R終了時|マッチ勝利時|マッチ敗北時|的中時|被ダメージ時|敵討伐時|クリティカル成功時)[：、]/;
  const problems = [];
  for (const [where, text] of texts) {
    if (text.includes("、、")) problems.push(`${where}: 二重の読点`);
    const lines = text.split("\n");
    for (let i = 0; i < lines.length - 1; i++) {
      const prev = lines[i].trimEnd();
      const next = lines[i + 1];
      if (!next || terminator.test(prev)) continue;
      if (next.startsWith("（")) problems.push(`${where}: 括弧補足の行頭分断 …${prev.slice(-24)} ⏎ ${next.slice(0, 24)}`);
      else if (prev.endsWith("、")) problems.push(`${where}: 読点直後の分断 …${prev.slice(-24)} ⏎ ${next.slice(0, 24)}`);
      else if (/(から|まで|ごとに|によって|により)$/.test(prev) && !timingHead.test(next)) problems.push(`${where}: 助詞直後の分断 …${prev.slice(-24)} ⏎ ${next.slice(0, 24)}`);
      else if (prev.endsWith("の") && /^[0-9A-Za-z]/.test(next)) problems.push(`${where}: 連体修飾の分断 …${prev.slice(-24)} ⏎ ${next.slice(0, 24)}`);
    }
  }
  assert.deepEqual(problems, []);

  // 語の分断: バフ・状態・スキル名や括弧付き状態名が、改行を跨いで割れていないか。
  const terms = new Set();
  const addTerm = (t) => { if (typeof t === "string" && t.trim().length >= 3) terms.add(t.trim()); };
  for (const [, persona] of allPersonas) {
    addTerm(persona.passive_name);
    (persona.unique_buffs || []).forEach((b) => addTerm(b.name));
    (persona.self_status || []).forEach((b) => addTerm(b.name));
    (persona.skills || []).forEach((s) => addTerm(s.name));
  }
  const joined = texts.map(([, t]) => t).join("\n");
  for (const m of joined.matchAll(/\[([^\]\n]{1,24})\]/g)) addTerm(m[1]);
  for (const m of joined.matchAll(/【([^】\n]{1,24})】/g)) addTerm(m[1]);
  const splitTerms = [];
  for (const [where, text] of texts) {
    const lines = text.split("\n");
    for (let i = 0; i < lines.length - 1; i++) {
      const prev = lines[i].trimEnd();
      const next = lines[i + 1];
      if (!next || terminator.test(prev)) continue;
      for (const term of terms) {
        for (let k = 1; k < term.length; k++) {
          if (prev.endsWith(term.slice(0, k)) && next.startsWith(term.slice(k))) {
            splitTerms.push(`${where}: 語「${term}」が分断 …${prev.slice(-20)} ⏎ ${next.slice(0, 20)}`);
            break;
          }
        }
      }
    }
  }
  assert.deepEqual(splitTerms, []);
});
