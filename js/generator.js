function normalizeMultiline(s) {
  if (!s) return "";
  return String(s).replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
}
function normalizeImageUrls(value) {
  const urls = [];
  const seen = new Set();
  const visited = new WeakSet();
  const addText = (text) => {
    String(text ?? "").split(/\r\n|\r|\n/).forEach((line) => {
      let url = line.trim();
      if (!url) return;
      if ((url.startsWith("<") && url.endsWith(">"))) url = url.slice(1, -1).trim();
      const markdownImage = url.match(/^!?\[[^\]]*\]\((.+)\)$/);
      if (markdownImage) url = markdownImage[1].trim().replace(/^<|>$/g, "");
      url = url.replace(/&amp;/gi, "&");
      if (url && !seen.has(url)) {
        seen.add(url);
        urls.push(url);
      }
    });
  };
  const append = (entry) => {
    if (typeof entry === "string") {
      const text = entry.trim();
      // Older exports sometimes persist the complete CCFOLIA image object as JSON text.
      // Decode only object/array-shaped strings; ordinary URLs and Markdown stay untouched.
      if (/^[\[{]/.test(text)) {
        try {
          const parsed = JSON.parse(text);
          if (parsed && typeof parsed === "object") {
            append(parsed);
            return;
          }
        } catch (_) { /* Treat malformed JSON as a normal URL/text line. */ }
      }
      addText(entry);
      return;
    }
    if (Array.isArray(entry)) {
      entry.forEach(append);
      return;
    }
    if (!entry || typeof entry !== "object" || visited.has(entry)) return;
    visited.add(entry);
    if (entry.data && typeof entry.data === "object") append(entry.data);
    const primary = entry.iconUrl ?? entry.icon_url ?? entry.url ?? entry.src ??
      entry.imageUrl ?? entry.image_url ?? entry.externalUrl;
    if (typeof primary === "string") addText(primary);
    for (const key of ["faces", "urls", "images", "imageUrls", "imgUrls"]) {
      if (entry[key] != null) append(entry[key]);
    }
  };
  append(value);
  return urls;
}
function sanitizeInline(s) {
  if (!s) return "";
  return String(s).replace(/\r\n|\r|\n/g, " ").replace(/\s+/g, " ").trim();
}
function formatAoe(aoe, aoeCount) {
  const a = sanitizeInline(aoe);
  if (!a) return "";
  const n = sanitizeInline(aoeCount);
  return n ? `${a} ${n}\u540D` : a;
}
/* 発動タイミング見出しの語彙。
   正規表現の選択肢は左から順に評価されるため、「攻撃時」を「一方攻撃時」より先に置くと
   長い語の途中で一致し「一方 / 攻撃時」と誤って分断される（黒獣-卯 S2・夜明事務所代表 S2 等）。
   語の並び順に依存しないよう、正規表現の組み立て時に必ず長い語から評価させる。 */
const TIMING_MARKER_WORDS = [
  "\u4F7F\u7528\u6642", "\u6226\u95D8\u958B\u59CB\u6642", "\u30DE\u30C3\u30C1\u958B\u59CB\u6642",
  "\u30DE\u30C3\u30C1\u52DD\u5229\u6642", "\u30DE\u30C3\u30C1\u6557\u5317\u6642", "\u30DE\u30C3\u30C1\u7D42\u4E86\u6642",
  "\u4E00\u65B9\u653B\u6483\u6642", "\u653B\u6483\u6642", "\u653B\u6483\u5F8C", "\u88AB\u30C0\u30E1\u30FC\u30B8\u6642",
  "\u6575\u8A0E\u4F10\u6642", "\u30AF\u30EA\u30C6\u30A3\u30AB\u30EB\u7684\u4E2D\u6642", "\u7684\u4E2D\u6642",
  "R\u958B\u59CB\u6642", "R\u7D42\u4E86\u6642", "\\d+R", "R\\d+\u958B\u59CB\u6642", "R\\d+\u7D42\u4E86\u6642",
  "\u821E\u53F0\u958B\u59CB\u6642", "\u6B7B\u4EA1\u6642", "\u518D\u88C5\u586B\u6642", "\u5224\u5B9A\u6642",
  "\u56DE\u907F\u6210\u529F\u6642", "\u56DE\u907F\u5931\u6557\u6642", "\u9632\u5FA1\u6210\u529F\u6642", "\u9632\u5FA1\u5931\u6557\u6642",
  "\u30DE\u30C3\u30C1\u6642", "\u30B3\u30B9\u30C8\uFF1A", "\u30B3\u30B9\u30C8:", "\u30B3\u30B9\u30C8",
  /* 原典のコーパスを走査して、段落の先頭に立つ「〜時 / 〜前 / 〜後」を数え、
     語彙に無かったものを補った。件数は core + supplement + pack1 の合計。

       攻撃前 57 / 使用前 26 / 常時 20 / 使用後 9 / クリティカル成功時 6
       被攻撃前 3 / 混乱時 3 / 成功時 3 / 対象討伐時 3 / 攻撃終了時 2
       失敗時 2 / 味方討伐時 2 / マッチ進行時 2
       被ダメージ直前 1 / スキル終了時 1 / 敵討伐失敗時 1

     語彙から漏れていると二つの害がある。
       1. 出力で行が分かれず、前の文と一続きに表示される
       2. 段落監査が「組版から一意に定まらない位置」を判定できず、
          原典が改段しているのに連結を見逃す
          （マッチロック工房フィクサー S4「…（最大1回）敵討伐失敗時：…」）

     長短の語が混在しても、`TIMING_MARKER` は組み立て時に長い語から評価し、
     `TIMING_MARKER_GUARD` が語中一致を禁じるため、並び順に依存しない。 */
  "\u653B\u6483\u524D", "\u4F7F\u7528\u524D", "\u5E38\u6642", "\u4F7F\u7528\u5F8C",
  "\u30AF\u30EA\u30C6\u30A3\u30AB\u30EB\u6210\u529F\u6642", "\u88AB\u653B\u6483\u524D", "\u6DF7\u4E71\u6642",
  "\u6210\u529F\u6642", "\u5931\u6557\u6642", "\u5BFE\u8C61\u8A0E\u4F10\u6642", "\u5473\u65B9\u8A0E\u4F10\u6642",
  "\u653B\u6483\u7D42\u4E86\u6642", "\u30B9\u30AD\u30EB\u7D42\u4E86\u6642", "\u30DE\u30C3\u30C1\u9032\u884C\u6642",
  "\u88AB\u30C0\u30E1\u30FC\u30B8\u76F4\u524D", "\u6575\u8A0E\u4F10\u5931\u6557\u6642"
];
/* PDFから転記した本文には「一方 攻撃時」のように語中へ空白が入る例がある。
   見出し語の文字間に任意の空白を許容し、データ側の表記揺れに依存せず同じ見出しとして扱う。
   `\d+R` のような正規表現トークンを含む語は文字分解できないため、そのまま用いる。
   また長い語を先に評価し、短い語が長い語の内部で先に一致するのを防ぐ。 */
const TIMING_WORD_HAS_REGEXP_TOKEN = /[\\[\]{}()+*?|^$]/;
const timingWordPattern = (word) => (
  TIMING_WORD_HAS_REGEXP_TOKEN.test(word) ? word : [...word].join("\\s{0,3}")
);
const TIMING_MARKER = `(?:${[...TIMING_MARKER_WORDS].sort((a, b) => b.length - a.length).map(timingWordPattern).join("|")})`;
/* 分割位置は文字列を走査して個別に判定するため、語順だけでは
   「一方|攻撃時」「クリティカル|的中時」のような語中一致を防げない。
   ある見出し語が別の見出し語の末尾に含まれる場合、その差分（一方・クリティカル）を
   直前に持つ位置では分割を禁止する。PDF由来の「一方 攻撃時」のような
   語中の空白も同一の見出しとして扱う。 */
const TIMING_MARKER_GUARD_PREFIXES = [...new Set(
  TIMING_MARKER_WORDS.flatMap((shortWord) => TIMING_MARKER_WORDS
    .filter((longWord) => longWord !== shortWord && longWord.endsWith(shortWord))
    .map((longWord) => longWord.slice(0, longWord.length - shortWord.length)))
)];
const TIMING_MARKER_GUARD = TIMING_MARKER_GUARD_PREFIXES.map((prefix) => `(?<!${prefix}\\s{0,3})`).join("");
window.LBT_TIMING_MARKER_WORDS = TIMING_MARKER_WORDS;
window.LBT_TIMING_MARKER_GUARD_PREFIXES = TIMING_MARKER_GUARD_PREFIXES;
/* 影響などのラウンド進行は `1R：全ての…` のように独立した段落として記載される。
   ただし `\d+R` は段落見出し以外でも本文中に現れ、次のものは段落の境界ではない。
     - 状態表記   : `[1R] 虚弱の数だけ攻撃スキル威力減少`（1ラウンド持続の宣言）
     - 回数制限   : `視線1を付与（1Rに2回）`（発動回数の上限）
     - 持続期間   : `自分に怠惰保護2を3Rの間付与する`（効果が続く長さ）
     - 開始時期   : `このパッシブを得てから3Rの間、あらゆるデバフが除去される`

   前二者は括弧の内側にあるため括弧の深さで除けるが、後二者は文中に素で現れる。
   原典の段落をすべて数えると、`\d+R` が段落の先頭に立つのは
   47件中44件が `\d+R：` の形で、括弧外の `\d+R` が見出しになるのは
   `1Rとなって` `2Rまで自分` `3R以降、戦` の3件に限られる。
   一方 `Rの間` `R以降` のような持続表記は段落の途中に現れる。

   そこで区切り記号 `：` を伴う場合だけをラウンド見出しとして扱う。
   これを満たさない `\d+R` で分割すると、原典が一文で書いた本文を切ることになる
   （例: `怠惰保護2を` / `3Rの間付与する`）。 */
const ROUND_STAGE_MARKER = "\\d+R\\s{0,2}[\uFF1A:]";
/* 段落境界の候補を探す走査は、引用符と括弧の深度が0の位置だけを対象とする。
   T21: 引用符「」『』の内側のタイミング語は本文の一部であり、段落区切りではない。
   ラウンド表記も同様に、[ ]（ ）【 】( ) の内側では段落区切りとみなさない。
   これを守らないと `[1R]` が `[` と `1R] …` に、
   `（1Rに2回）` が `（` と `1Rに2回）` に分断される。 */
const PARAGRAPH_OPEN_CHARS = "\u300C\u300E[\uFF08\u3010(\uFF3B";
const PARAGRAPH_CLOSE_CHARS = "\u300D\u300F]\uFF09\u3011)\uFF3D";
/* 紙面の見出しと箇条書きは `-血染めの鋏の刃Ⅰ-` `-温度が10以上…-` のように
   区切りハイフンで囲まれ、そのままDBへ転記されている。DBは原典の写しなので
   本文は変えず、段落の先頭・末尾に残った区切りだけを表示時に外す。
   残すと `…振動爆発ダメージ量+5-\n消費…` のように行末のハイフンが
   CCFOLIAのコマンド区切りと紛れ、改段が崩れる。
   段落の途中のハイフン（`弾丸-虎標弾` `解禁-Ⅰ` `中指-怨恨`）は名前の一部なので触らない。 */
function stripSeparatorDashes(paragraph) {
  const trimmed = String(paragraph).trim();
  const body = trimmed.replace(/^-+/, "").replace(/-+$/, "").trim();
  return body || trimmed;
}
function scanEffectParagraphs(text) {
  const normalized = normalizeMultiline(text);
  if (!normalized) return [];
  const lines = normalized.split("\n").map((l) => l.trim()).filter(Boolean);
  // Sticky regexes test only the current index. Avoid line.slice(i) and repeated
  // growing-buffer regex scans, which made long chained effects quadratic.
  const markerRe = new RegExp(TIMING_MARKER + "(?:\\uFF1A|:)", "y");
  const guardRe = new RegExp("(?:"
    + TIMING_MARKER_GUARD_PREFIXES.join("|") + ")\\\\s{0,3}$");
  const maxGuardLength = Math.max(0, ...TIMING_MARKER_GUARD_PREFIXES.map((prefix) => prefix.length)) + 3;
  const roundMarkerRe = new RegExp(ROUND_STAGE_MARKER, "y");
  const commaMarkerRe = new RegExp(TIMING_MARKER + "、", "y");
  const out = [];
  for (const line of lines) {
    let segmentStart = 0;
    let depth = 0;
    let lastNonWhitespace = "";
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (PARAGRAPH_OPEN_CHARS.includes(ch)) depth++;
      else if (PARAGRAPH_CLOSE_CHARS.includes(ch)) depth = Math.max(0, depth - 1);
      let hasMarker = false;
      if (depth === 0 && i > segmentStart) {
        markerRe.lastIndex = i;
        roundMarkerRe.lastIndex = i;
        const isTiming = markerRe.test(line);
        const isRound = roundMarkerRe.test(line);
        let isCommaTiming = false;
        if (lastNonWhitespace === "。") {
          commaMarkerRe.lastIndex = i;
          isCommaTiming = commaMarkerRe.test(line);
        }
        if (isTiming || isRound || isCommaTiming) {
          const guardStart = Math.max(segmentStart, i - maxGuardLength);
          const guarded = guardRe.test(line.slice(guardStart, i));
          hasMarker = !guarded;
        }
      }
      if (hasMarker) {
        out.push(line.slice(segmentStart, i));
        segmentStart = i;
        lastNonWhitespace = "";
      }
      if (!/\\s/u.test(ch)) lastNonWhitespace = ch;
    }
    const tail = line.slice(segmentStart);
    if (tail.trim()) out.push(tail);
  }
  return out.map((s) => stripSeparatorDashes(s.trim())).filter(Boolean);
}
/* 効果段落の頭に付ける▶︎（U+25B6 U+FE0E）。出力書式の設定で外せる。 */
const EFFECT_ARROW = "\u25B6\uFE0E";
/* 段落へ▶︎を付けるかは呼び出し側が決める。既定は付ける（従来の表示）。 */
function prefixEffectArrow(paragraphs, bullet) {
  if (!bullet) return paragraphs;
  return paragraphs.map((s) => s.startsWith(EFFECT_ARROW) ? s : EFFECT_ARROW + s);
}
function splitEffectLines(text, bullet = true) {
  return prefixEffectArrow(scanEffectParagraphs(text), bullet);
}
function splitEffectLinesPlain(text) {
  return scanEffectParagraphs(text);
}
function formatEffectLines(text) {
  const lines = splitEffectLinesPlain(text);
  return lines.join("\n");
}
window.formatEffectLines = formatEffectLines;
window.splitEffectLinesPlain = splitEffectLinesPlain;
window.LBT_stripSeparatorDashes = stripSeparatorDashes;
function toArrowLines(text, bullet = true) {
  return splitEffectLines(text, bullet);
}
/* ダイス効果の本文を、ロール表記と組んで1行の表示へまとめる。

   ダイス効果もスキル効果と同じく、原典が発動タイミングで改段している本文がある。

     30-6d5：的中時、対象の出血が5以上なら火傷7を付与。
     敵討伐時、次のRに打撃威力増加1を得る        ← 原典は紙面206でここで改行している

   以前はここで sanitizeInline() を使って改行を空白へ潰していたため、
   CCFOLIA上で `…火傷7を付与。 敵討伐時、…` と一続きに表示されていた。
   段落分割器を通し、2段落目以降を経路ごとの改行表現で連結する。

   ロール表記は先頭の段落にだけ付ける。各段落へ付けると
   同じダイスを何度も振るように読めてしまう。 */
function formatDiceEffectDisplay(roll, effect, lineBreak) {
  const paragraphs = splitEffectLinesPlain(effect);
  if (!paragraphs.length) return roll;
  const head = roll ? `${roll}\uFF1A${paragraphs[0]}` : paragraphs[0];
  if (paragraphs.length === 1) return head;
  return head + lineBreak + paragraphs.slice(1).join(lineBreak);
}
/* ダイス効果の先頭に付く `1：` `2-1：` のような番号は、紙面の行番号であって本文ではない。
   本文として扱うと表示が重複するため、段落分割の前に取り除く。 */
function stripDiceIndexPrefix(effect) {
  const text = String(effect == null ? "" : effect);
  // 冒頭の「：」はロール表記との連結子（roll：本文）由来であって本文ではない。
  // 残していると表示の組立で「roll：：本文」と二重に付くため取り除く。
  const body = text.startsWith("\uFF1A") ? text.slice(1).trim() : text;
  const colon = body.indexOf("\uFF1A");
  if (colon > 0) {
    const head = body.slice(0, colon).trim();
    if (/^\d[\d-]*$/.test(head)) return body.slice(colon + 1).trim();
    return body;
  }
  if (/^\d[\d-]*$/.test(body.trim())) return "";
  return body;
}
/* 戦術スキルのダイス行を「マッチ → ダメージ」の順に並べる。
   ダイスごとに2行を push すると
   「2-1：マッチ / 2-1：ダメージ / 2-2：マッチ / 2-2：ダメージ」と交互になり、
   どのダイスが高度Mbps を読めない。マッチ行を全部集めてから
   ダメージ行を並べる。各行のラベルは 2-1 のように元のまま残る。 */
function pushExecRows(out, mahi, label, isDefense, defenseFormula = "DT", conditionalMatchable = false, formulaNames = null) {
  if (isDefense) {
    const normal = formulaNames?.DT || defenseFormula;
    const match = formulaNames?.MDT || "MDT";
    out.push({ kind:"dt", text:`${mahi}+{${normal}} ${label}：判定${conditionalMatchable ? "（通常時）" : ""}` });
    if (conditionalMatchable) out.push({ kind:"dt", text:`${mahi}+{${match}} ${label}：判定（条件成立時）` });
    return;
  }
  out.push({ kind:"mt", text:`${mahi}+{${formulaNames?.MT || "MT"}} ${label}：マッチ` });
  out.push({ kind:"dm", text:`${mahi}+{${formulaNames?.DM || "DM"}} ${label}：ダメージ` });
}
function flushExecRows(out, rows, transform) {
  const map = (kind) => rows.filter((r) => r.kind === kind).map((r) => (transform ? transform(r.text) : r.text));
  [...map("dt"), ...map("mt"), ...map("dm")].forEach((t) => out.push(t));
}

function buildLabeledBlock(header, text, bullet = true) {  const lines = toArrowLines(text, bullet);
  if (!lines.length) return "";
  const first = lines[0];
  const rest = lines.slice(1);
  // チャットパレット内の効果段落は CCFOLIA の文字列改行 `\n` として
  // 一つのコマンドに保持する。実改行にすると後続段落が別コマンドへ分断される。
  if (rest.length) return header + first + "\\n" + rest.join("\\n");
  return header + first;
}
/* メモの効果欄を、段落ごとに1行ずつ積む。

   メモは実改行で段落を表すため、段落分割器の結果をそのまま行として並べる。
   以前はDBの改行でのみ行を分けていたので、原典が改段していても
   DB側が1行で持っている本文はメモでも1行になり、パレットと食い違っていた。
   段落の判定を分割器に集約し、どの経路でも同じ段落になるようにする。 */
function pushMemoEffect(lines, label, text) {
  const paragraphs = splitEffectLinesPlain(text);
  paragraphs.forEach((paragraph, index) => {
    lines.push(`\u3000\u3000${index === 0 ? label : ""}${paragraph}`);
  });
}
/* 固有バフの説明は、発動タイミングごとに分岐する戦術スキル効果とは違い、
   バフ自体の常時的な性質を述べた一つの文章である。
   全段落へ▶︎を付けると箇条書きに見えて読みにくいため、冒頭にだけ▶︎を置き、
   改行を含む説明は以降の段落を素のまま連結する。 */
function buildProseBlock(header, text, bullet = true) {
  const lines = splitEffectLinesPlain(text);
  if (!lines.length) return "";
  return `${header}${bullet ? EFFECT_ARROW : ""}${lines.join("\\n")}`;
}
/* CCFOLIA・BCDICEの代入式は四則演算と括弧だけを解釈し、floor()のような関数呼び出しは処理できない。
   一方でBCDICEの除算「/」は既定で小数点以下を切り捨てるため、floor(a/b) は (a/b) と等価である。
   DB本文や利用者入力にfloor・切り捨て表記が混ざっていても出力できるよう、
   関数表記をここで括弧付きの四則演算へ畳み込む。ceilなどの切り上げ関数は等価変換できないため触らない。 */
const ARITHMETIC_FUNC_RE = /(?:floor|int|trunc|truncate|\u5207\u308A\u6368\u3066|\u5207\u6368)\s*\(/i;
function normalizeArithmeticExpr(value) {
  const raw = String(value == null ? "" : value);
  if (!raw || !ARITHMETIC_FUNC_RE.test(raw)) return raw;
  let out = raw;
  for (let guard = 0; guard < 64; guard++) {
    const head = out.search(ARITHMETIC_FUNC_RE);
    if (head < 0) break;
    const open = head + out.slice(head).indexOf("(");
    let depth = 0;
    let close = -1;
    for (let i = open; i < out.length; i++) {
      if (out[i] === "(") depth++;
      else if (out[i] === ")") {
        depth--;
        if (depth === 0) { close = i; break; }
      }
    }
    // 括弧が閉じていない書きかけの入力は、原文のまま保持して壊さない。
    if (close < 0) break;
    out = `${out.slice(0, head)}(${out.slice(open + 1, close)})${out.slice(close + 1)}`;
  }
  return out;
}
window.LBT_normalizeArithmeticExpr = normalizeArithmeticExpr;
// d値/d数欄は「変数名」だけでなく CCFOLIA 式も受け付ける。
// 単純な変数名は従来どおり {変数名} に補うが、{変数名}/10 のように
// 中括弧を含む式はそのまま通し、{{変数名}} の二重化を防ぐ。
function normalizeDiceVarExpr(value) {
  const raw = normalizeArithmeticExpr(sanitizeInline(value));
  if (!raw) return "";
  if (/[{}]/.test(raw) || /[+\-*/()]/.test(raw)) return raw;
  return `{${raw}}`;
}
/* 自動生成する変数名は、派生スキルや複数ダイスで「S4-2d値」のようにハイフンを含む。
   素の文字列で渡すと減算式と誤解釈され、ダイス式へ生値が混入してJSONにも登録されない。
   生成時点で中括弧を付け、変数名一つであることを明示する。 */
function autoDiceVarName(name) {
  const raw = sanitizeInline(name);
  if (!raw) return "";
  return /^\{.*\}$/.test(raw) ? raw : `{${raw}}`;
}
function isDiceVarExpression(value) {
  const raw = normalizeArithmeticExpr(sanitizeInline(value));
  if (!raw) return false;
  // {変数名}だけは従来の変数名入力として扱う。
  // {変数名}/10のような中括弧付き式は、CCFOLIA向けにダイス面から引く。
  if (/^\{[^{}]+\}$/.test(raw)) return false;
  return /[{}+\-*/()]/.test(raw);
}
function resolveDiceDPlusOp(value, dPlusOp) {
  if (dPlusOp === "minus") return "minus";
  if (dPlusOp === "plus") return "plus";
  // 選択肢のない旧データは、これまでの出力規則を保持する。
  return isDiceVarExpression(value) ? "minus" : "plus";
}
// JSONへ初期値0の変数を追加できるのは、単純な変数名だけである。
// 式は既存ステータスを参照するため、式全体をラベルとして追加してはならない。
// ただし中括弧で囲まれた入力は、記号を含んでいても変数名一つを明示した指定である。
// 自動生成名の「S4-2d値」「S1-2d数」はハイフンを含むため、
// 中括弧付きで受け取った場合は式と誤判定せず、そのまま変数名として扱う。
function diceVarStatusLabel(value) {
  const raw = normalizeArithmeticExpr(sanitizeInline(value));
  if (!raw) return "";
  const wrapped = raw.match(/^\{([^{}]+)\}$/);
  if (wrapped) return wrapped[1].trim();
  const label = raw.trim();
  return /^[^{}+\-*/()]+$/.test(label) ? label : "";
}
function buildMahiFormula(roll, dval, fix, dPlusVar, dCntVar, dPlusOp) {
  roll = sanitizeInline(roll);
  dval = sanitizeInline(dval);
  fix = sanitizeInline(fix);
  if (!roll && !dval) return roll || "";
  const ex = fix || "";
  const mahi = "({麻痺}*4+5)/9";
  const dPlusExpr = normalizeDiceVarExpr(dPlusVar);
  const dCntExpr = normalizeDiceVarExpr(dCntVar);
  const subtractDPlus = dPlusExpr && resolveDiceDPlusOp(dPlusVar, dPlusOp) === "minus";
  const wrapN = (nExpr) => dCntExpr ? `(${nExpr}+${dCntExpr})` : nExpr;
  const buildDside = (vExpr) => {
    const withPlus = dPlusExpr ? (subtractDPlus ? `${vExpr}-${dPlusExpr}` : `${vExpr}+${dPlusExpr}`) : vExpr;
    return `(${withPlus}-${mahi})`;
  };
  const varDM = roll.match(/^(\d+)d\(([^)]+)\)(.*)$/);
  if (varDM) {
    const dieExpr = dPlusExpr ? (subtractDPlus ? `${varDM[2]}-${dPlusExpr}` : `${varDM[2]}+${dPlusExpr}`) : varDM[2];
    return `${wrapN(varDM[1])}d(${dieExpr}-${mahi})${varDM[3]}${ex}`;
  }
  const specN = roll.match(/^\(([^)]+)\)d(\d+)(.*)$/);
  if (specN) {
    const d = dval || specN[2];
    const inner = dCntVar ? `${specN[1]}+{${dCntVar}}` : specN[1];
    return `(${inner})d${buildDside(d)}${specN[3]}${ex}`;
  }
  const specM = roll.match(/^(\d+)-(\d+)d(\d+)(.*)$/);
  if (specM) {
    const d = dval || specM[3];
    return `${specM[1]}-${wrapN(specM[2])}d${buildDside(d)}${specM[4]}${ex}`;
  }
  const normM = roll.match(/^(\d+)d(\d+)(.*)$/);
  if (normM) {
    const d = dval || normM[2];
    return `${wrapN(normM[1])}d${buildDside(d)}${normM[3]}${ex}`;
  }
  if (dval) return `${wrapN("1")}d${buildDside(dval)}${ex}`;
  return roll;
}
function detectSkillDiceVariance(effectTextOrSkill) {
  if (typeof effectTextOrSkill === "string") {
    const t2 = String(effectTextOrSkill).replace(/\s+/g, "");
    if (!t2) return { dPlus: false, dCnt: false };
    const dPlusRe2 = /d値(?:[+＋\-−―ー]\d+|(?:が|は|も)?(?:増加|減少|上昇|低下|強化|増やす|減らす))/;
    const dCntRe2 = /d数(?:[+＋\-−―ー]\d+|(?:が|は|も)?(?:増加|減少|上昇|低下|強化|増やす|減らす))/;
    return { dPlus: dPlusRe2.test(t2), dCnt: dCntRe2.test(t2) };
  }
  const sk = effectTextOrSkill || {};
  if (sk.dPlus === true || sk.dCnt === true) {
    return { dPlus: !!sk.dPlus, dCnt: !!sk.dCnt };
  }
  const t = String(sk.effect || "").replace(/\s+/g, "");
  if (!t) return { dPlus: false, dCnt: false };
  const dPlusRe = /d値(?:[+＋\-−―ー]\d+|(?:が|は|も)?(?:増加|減少|上昇|低下|強化|増やす|減らす))/;
  const dCntRe = /d数(?:[+＋\-−―ー]\d+|(?:が|は|も)?(?:増加|減少|上昇|低下|強化|増やす|減らす))/;
  return { dPlus: dPlusRe.test(t), dCnt: dCntRe.test(t) };
}
const DEF_FMLS = [
  { name: "MT", expr: "{\u30D1\u30EF\u30FC}-{\u865A\u5F31}+{\u5171\u9CF4}+{\u30B9\u30AD\u30EB\u5A01\u529B}+{\u30DE\u30C3\u30C1\u5A01\u529B\u5897\u52A0}-{\u30DE\u30C3\u30C1\u5A01\u529B\u4F4E\u4E0B}", builtin: true },
  { name: "DM", expr: "{\u30D1\u30EF\u30FC}-{\u865A\u5F31}+{\u5171\u9CF4}+{\u30B9\u30AD\u30EB\u5A01\u529B}+{\u30C0\u30E1\u30FC\u30B8\u91CF\u5897\u52A0}-{\u30C0\u30E1\u30FC\u30B8\u91CF\u6E1B\u5C11}", builtin: true },
  { name: "DT", expr: "{\u5171\u9CF4}+{\u5FCD\u8010}-{\u6B66\u88C5\u89E3\u9664}+{\u30B9\u30AD\u30EB\u5A01\u529B}", builtin: true },
  /* マッチ可能な守備スキルだけ、通常の守備補正にマッチ威力を加える。 */
  { name: "MDT", expr: "{共鳴}+{忍耐}-{武装解除}+{スキル威力}+{マッチ威力増加}-{マッチ威力低下}", builtin: true },
  { name: "QB", expr: "{\u30AF\u30A4\u30C3\u30AF}-{\u675F\u7E1B}", builtin: true }
];
const DEFAULT_STATUS_LIST = [
  { label: "HP", initial: 0, max: "hp" },
  { label: "SAN", initial: 0, max: "san" },
  { label: "\u5171\u9CF4", initial: 0, max: 5 },
  { label: "\u30D1\u30EF\u30FC", initial: 0, max: 10 },
  { label: "\u865A\u5F31", initial: 0, max: 10 },
  { label: "\u30B9\u30AD\u30EB\u5A01\u529B", initial: 0, max: 10 },
  { label: "\u30DE\u30C3\u30C1\u5A01\u529B\u5897\u52A0", initial: 0, max: 10 },
  { label: "\u30DE\u30C3\u30C1\u5A01\u529B\u4F4E\u4E0B", initial: 0, max: 10 },
  { label: "\u30C0\u30E1\u30FC\u30B8\u91CF\u5897\u52A0", initial: 0, max: 10 },
  { label: "\u30C0\u30E1\u30FC\u30B8\u91CF\u6E1B\u5C11", initial: 0, max: 10 },
  { label: "\u9EBB\u75FA", initial: 0, max: 10 },
  { label: "\u5FCD\u8010", initial: 0, max: 10 },
  { label: "\u6B66\u88C5\u89E3\u9664", initial: 0, max: 10 },
  { label: "\u30AF\u30A4\u30C3\u30AF", initial: 0, max: 10 },
  { label: "\u675F\u7E1B", initial: 0, max: 10 }
];
// 囚人人格は同期人格でもあり得るため、同期時の対象外は通常人格用だけに限定する。
const UNSYNC_ONLY_ENHANCEMENT_CATEGORIES = new Set(["persona"]);
function enhancementCategory(entry) {
  if (entry?.category) return String(entry.category);
  const rows = [...(window.DB?.normal_enhancements || []), ...(window.DB?.special_enhancements || [])];
  return String(rows.find((row) => row?.name === entry?.name)?.category || "");
}
function isUnsyncedOnlyEnhancement(entry) {
  return UNSYNC_ONLY_ENHANCEMENT_CATEGORIES.has(enhancementCategory(entry));
}
function isEnhancementActiveForState(state, entry) {
  return !(state?.syncedManual && isUnsyncedOnlyEnhancement(entry));
}
function getActiveEnhancements(state) {
  return (state?.enhancements || []).filter((entry) => isEnhancementActiveForState(state, entry));
}
function stateWithActiveEnhancements(state) {
  return { ...state, enhancements: getActiveEnhancements(state) };
}
/* UIのスロット表示と同じ条件で、出力に含めるサポート・死亡後パッシブを切り詰める。
   拡張解除でUIから消えた3つ目のサポートや死亡後スロットが、
   パレット・メモ・JSON・共有シートにだけ残留するのを防ぐ。 */
function stateWithVisibleSupports(state) {
  const p = stateWithActiveEnhancements(state);
  const enh = p.enhancements || [];
  // 共有データ等で enhancements に null エントリが含まれる場合に
  // e.name へのアクセスが TypeError になるのを防ぐ。
  const maxSupports = enh.some((e) => (e?.name || "").includes("サポートスロット追加")) ? 3 : 2;
  const hasDeathSlot = enh.some((e) => (e?.name || "").includes("死亡後パッシブ追加"));
  return {
    ...p,
    supports: (Array.isArray(p.supports) ? p.supports : []).slice(0, maxSupports),
    deathSupport: hasDeathSlot ? p.deathSupport : null
  };
}
window.LBT_isUnsyncedOnlyEnhancement = isUnsyncedOnlyEnhancement;
window.LBT_isEnhancementActiveForState = isEnhancementActiveForState;
window.LBT_getActiveEnhancements = getActiveEnhancements;

/* supports を読む関数は stateWithVisibleSupports を必ず通す。raw state を
   直読みすると拡張で消えたスロットが判定に残り、共有データに supports が
   無いとき .some が TypeError になる。 */
function detectMTMods(state) {
  const visible = stateWithVisibleSupports(state);
  const hasSPP = (kw) => visible.supports.some((s) => (s.name || "").includes(kw));
  const hasENH = (kw) => getActiveEnhancements(visible).some((e) => (e?.name || "").includes(kw));
  const atkModLabel = hasSPP("\u58CA\u3057\u7815\u304F\u6253\u6483") ? "\u6253\u6483\u88DC\u6B63" : hasSPP("\u5207\u308A\u4F0F\u305B\u308B\u65AC\u6483") ? "\u65AC\u6483\u88DC\u6B63" : hasSPP("\u523A\u3057\u8CAB\u304F\u8CAB\u901A") ? "\u8CAB\u901A\u88DC\u6B63" : null;
  const hasVigor = hasENH("\u71C3\u3048\u4E0A\u304C\u308B\u95D8\u5FD7");
  const hasDefMod = hasENH("\u9032\u3080\u3079\u304D\u5B88\u5099");
  return { atkModLabel, hasVigor, hasDefMod };
}

/* 装備中人格の自身の固有値だけを参照する補正。スキル本文の参照はそのスキルに限定する。 */
function ownUniqueScaleRank(skill) {
  const m = String(skill && skill.rank || "").match(/(?:スキル|S)?\s*(\d+)(?:[-－](\d+))?/u);
  return m ? { slot:Number(m[1]), sub:m[2] == null ? null : Number(m[2]), key:"S"+m[1]+(m[2] ? "_"+m[2] : "") } : null;
}
function ownUniqueScaleClauses(text) {
  return String(text || "").replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0)-0xFEE0))
    .replace(/[＋]/g,"+").replace(/[－−―]/g,"-").split(/[。\n；;]/u).map((v)=>v.trim()).filter(Boolean);
}
const OWN_UNIQUE_MAX_EXACT_RANGE = 20;
const OWN_UNIQUE_MAX_LARGE_RANGE = 120;
const OWN_UNIQUE_MAX_LAGRANGE_TERMS = 16;
const OWN_UNIQUE_MAX_GATE_FORMULA_LENGTH = 20000;
const OWN_UNIQUE_MAX_FORMULA_LENGTH = 20000;
function ownUniqueScaleNewton(variable, values) {
  let row=values.map((value)=>Number(value));
  const coefficients=[];
  while(row.length){
    coefficients.push(row[0]);
    const next=[];
    for(let index=0;index<row.length-1;index++)next.push(row[index+1]-row[index]);
    row=next;
  }
  let inner=String(coefficients[coefficients.length-1]||0);
  for(let order=coefficients.length-2;order>=1;order--){
    inner="("+coefficients[order]+"+("+variable+"-"+order+")/"+(order+1)+"*"+inner+")";
  }
  return "("+coefficients[0]+"+"+variable+"*("+inner+"))";
}
function ownUniqueScaleLagrangeNode(variable, node, max) {
  const factors=[];
  for(let value=0;value<=max;value++){
    if(value===node)continue;
    const numerator=value===0?variable:"("+variable+"-"+value+")";
    factors.push("("+numerator+"/"+(node-value)+")");
  }
  return factors.length ? "("+factors.join("*")+")" : "1";
}
function ownUniqueScaleGate(variable, threshold, max) {
  const n=Math.floor(Number(threshold)),upper=Math.floor(Number(max));
  if(!Number.isFinite(n)||!Number.isFinite(upper)||upper<=0)return "";
  if(n<=0)return "1";
  if(n>upper)return "0";
  if(upper<=OWN_UNIQUE_MAX_EXACT_RANGE){
    const values=Array.from({length:upper+1},(_,value)=>value>=n?1:0);
    return ownUniqueScaleNewton(variable,values);
  }
  // 高次数の中間閾値は巨大・不安定な式になるため、端点から4段階以内だけ補間する。
  const lowerCount=n,upperCount=upper-n+1,terms=Math.min(lowerCount,upperCount);
  if(upper>OWN_UNIQUE_MAX_LARGE_RANGE||terms>OWN_UNIQUE_MAX_LAGRANGE_TERMS)return "";
  if(lowerCount<=upperCount){
    const excluded=[];
    for(let node=0;node<n;node++)excluded.push(ownUniqueScaleLagrangeNode(variable,node,upper));
    const formula="(1-("+excluded.join("+")+"))";
    return formula.length<=OWN_UNIQUE_MAX_GATE_FORMULA_LENGTH?formula:"";
  }
  const included=[];
  for(let node=n;node<=upper;node++)included.push(ownUniqueScaleLagrangeNode(variable,node,upper));
  const formula="("+included.join("+")+")";
  return formula.length<=OWN_UNIQUE_MAX_GATE_FORMULA_LENGTH?formula:"";
}
function ownUniqueScaleEquality(variable, threshold, max) {
  const n=Math.floor(Number(threshold));
  const at=ownUniqueScaleGate(variable,n,max);
  if(!at)return "";
  if(n>Number(max))return "0";
  const above=ownUniqueScaleGate(variable,n+1,max);
  if(!above)return "";
  return "("+at+"-"+above+")";
}
function ownUniqueScaleStep(variable, step, amount, cap, max, sourceMax=max) {
  const stride=Math.max(1,Math.floor(Number(step)||1)),unit=Math.abs(Number(amount)),limit=Math.floor(Number(cap));
  const upper=Math.min(max,Math.max(0,Number(sourceMax)||0));
  if(!max||!unit||!limit||!upper)return "0";
  if(max<=OWN_UNIQUE_MAX_EXACT_RANGE){
    const values=Array.from({length:max+1},(_,value)=>{
      const steps=Math.floor(Math.min(value,upper)/stride);
      return Math.sign(Number(amount))*Math.min(steps*unit,limit);
    });
    return ownUniqueScaleNewton(variable,values);
  }
  const terms=[];
  for(let n=1;n*stride<=upper&&(n-1)*unit<limit;n++){
    const delta=Math.min(n*unit,limit)-Math.min((n-1)*unit,limit);
    const gate=ownUniqueScaleGate(variable,n*stride,max);
    if(!gate)return "";
    if(delta&&gate!=="0")terms.push((amount<0?"-":"")+delta+"*"+gate);
  }
  if(!terms.length)return "0";
  const formula="("+terms.join("+").replace(/\+\-/g,"-")+")";
  return formula.length<=OWN_UNIQUE_MAX_FORMULA_LENGTH?formula:"";
}
function ownUniqueScaleParse(buff, clause, sourceSkill, sourceDie, implicit=false) {
  const name=String(buff && buff.name || "").trim(), compact=name.replace(/\s/g,"");
  let text=String(clause || "").replace(/\s/g,"");
  if(!compact || (!text.includes(compact) && !(implicit && (/(?:数値|数だけ|数ごと|数につき|最大値(?:の場合|なら|の時|のとき))/u.test(text) || /(?:^|[・-])\d+(?:以上)?[：:]/u.test(text) || /(?:マッチ威力|スキル威力|(?:斬撃|貫通|打撃|銃撃)威力|ダイス威力|スキルd値|d値|スキルd数|d数|ダメージ量|与ダメージ量)(?:[+-]\d+|\d+増加|増加\d+|減少\d+)/u.test(text))))) return [];
  if(sourceSkill && !ownUniqueScaleRank(sourceSkill)) return [];
  const externalRe=/(?:対象(?:の|に|が|へ|から|を|より|と)|敵(?:の|に|が|へ|から|全体|討伐|を|より|と)|味方(?:の|に|が|へ|全体|より|と)|相手(?:の|に|が|へ|から|より|と)|自分以外|メインターゲット|サブターゲット|全対象|全てのキャラクター|被ダメージ|受ける|次のR|次R|前のR|前R|攻撃後|R終了時|HPダメージ|固定ダメージ|SAN|クリティカル|破裂爆発|振動爆発|爆発ダメージ量|％|%)/u;
  const escaped=compact.replace(/[.*+?^$()|[\]\\]/g,"\\$&");
  const subject="(?:"+escaped+"|数値|数)";
  const targetRe=/(マッチ威力|スキル威力|(?:斬撃|貫通|打撃|銃撃)威力|ダイス威力|スキルd値|d値|スキルd数|d数|ダメージ量|与ダメージ量)/gu;
  const targets=Array.from(text.matchAll(targetRe));
  if(!targets.length)return [];
  const rawMax=Number(buff.max), max=Number.isFinite(rawMax)&&rawMax>0?Math.floor(rawMax):0;
  const rank=ownUniqueScaleRank(sourceSkill);
  const output=[];
  targets.forEach((m,index)=>{
    // 外部対象条件より後ろにある補正は自己完結できないため計算しない。
    const before=text.slice(0,m.index);
    // 固有名自体に「敵の」「対象の」等が含まれても、所有者自身の状態名を外部対象と誤認しない。
    const externalProbe=text.replace(new RegExp(escaped,"gu"),"");
    if(externalRe.test(externalProbe))return;
    const previousTarget=index>0?targets[index-1]:null;
    const localPrefix=text.slice(previousTarget?previousTarget.index+previousTarget[0].length:0,m.index);
    const inheritedPrefix=text.slice(0,targets[0].index);
    const localHasCondition=/(?:ごとに|ごと|につき|[/÷]\d+だけ|-(?:\d+)だけ|(?:が)?(?:最大値|最大|\d+)(?:以上)?(?:なら|の場合|の時|のとき|であれば)|状態(?:があるなら|なら|の時)|スキルなら|数値(?:だけ|[+-]\d+だけ))/u.test(localPrefix);
    const effectPrefix=localHasCondition?localPrefix:inheritedPrefix;
    const nextTarget=index+1<targets.length?targets[index+1].index:text.length;
    const targetText=text.slice(m.index,nextTarget);
    const segment=targetText.slice(m[0].length);
    const scopePrefix=text.slice(0,m.index+m[0].length);
    const localRankTokens=Array.from(localPrefix.matchAll(/S(\d+)(?:-(\d+))?/gu));
    const rankTokens=localRankTokens.length?localRankTokens:Array.from(scopePrefix.matchAll(/S(\d+)(?:-(\d+))?/gu));
    const explicitRanks=rankTokens.map((token)=>({slot:Number(token[1]),sub:token[2]==null?null:Number(token[2])}));
    const explicit=explicitRanks.length===1?explicitRanks[0]:null;
    const lastIndexFor=(source,terms)=>Math.max(-1,...terms.map((term)=>source.lastIndexOf(term)));
    const localQualifierPrefix=localPrefix+targetText;
    const localType=["斬撃","貫通","打撃","銃撃"].map((value)=>({value,index:lastIndexFor(localQualifierPrefix,[value+"スキル",value+"ダメージ量",value+"威力"])}))
      .filter((item)=>item.index>=0).sort((a,b)=>b.index-a.index)[0]?.value||"";
    const sharedType=["斬撃","貫通","打撃","銃撃"].map((value)=>({value,index:lastIndexFor(inheritedPrefix,[value+"属性のスキル",value+"スキル"])}))
      .filter((item)=>item.index>=0).sort((a,b)=>b.index-a.index)[0]?.value||"";
    const scopedType=localType||sharedType;
    const localSin=["憤怒","怠惰","傲慢","暴食","色欲","憂鬱","嫉妬"].map((value)=>({value,index:lastIndexFor(localQualifierPrefix,[value+"属性のスキル",value+"ダメージ量"])}))
      .filter((item)=>item.index>=0).sort((a,b)=>b.index-a.index)[0]?.value||"";
    const sharedSin=["憤怒","怠惰","傲慢","暴食","色欲","憂鬱","嫉妬"].map((value)=>({value,index:lastIndexFor(inheritedPrefix,[value+"属性のスキル"])}))
      .filter((item)=>item.index>=0).sort((a,b)=>b.index-a.index)[0]?.value||"";
    const scopedSin=localSin||sharedSin;
    const step=effectPrefix.match(new RegExp("(?:消費した)?"+subject+"(?:の数値|の数)?(\\d+)(?:ごとに|ごと|につき)","u"));
    const stepAfter=segment.match(/(?:数値|数)(\d+)(?:ごとに|ごと|につき)(?:\d+)?増加/u);
    const div=effectPrefix.match(new RegExp(subject+"(?:の数値)?[/÷](\\d+)だけ","u"));
    const decrement=effectPrefix.match(new RegExp(subject+"-(\\d+)だけ","u"));
    const threshold=effectPrefix.match(new RegExp(subject+"(?:の数値)?が(最大値|最大|\\d+)(以上)?(?:なら|の時|のとき|であれば)","u"))
      || (implicit && /(?:数値)?(?:が)?最大値(?:の場合|なら|の時|のとき)/u.test(effectPrefix) ? ["", "最大値", ""] : null);
    const tableThreshold=implicit?effectPrefix.match(/(?:^|[・-])(\d+)(以上)?(?:[：:]|なら|の場合|の時|のとき)/u):null;
    const presence=effectPrefix.match(new RegExp("(?:このスキルが"+escaped+"(?:の印|の)?スキルなら|"+escaped+"(?:(?:を持つ|を保有する)?状態)?(?:があるなら|なら|の時|のとき|であれば))","u"));
    const dynamicAfterMatch=segment.match(new RegExp("(?:"+escaped+"|数値|数)([+-]\\d+)?だけ(?:増加)?","u"));
    const dynamicAfter=!!dynamicAfterMatch;
    // 自分の速度・HP・SAN・他の一般状態など、固有ステータス以外に依存する条件は計算に混ぜない。
    const conditionPrefix=(effectPrefix+localPrefix).replace(new RegExp(escaped,"gu"),"");
    const unsupportedSelfCondition=!/数値/u.test(conditionPrefix)
      && /(?:速度|HP|SAN|電圧|呼吸|火傷|破裂|出血|沈潜|振動|武装|共鳴)(?:が|は|の数|の合計|以上|以下|[/÷]|\d+(?:ごとに|ごと|につき))/u.test(conditionPrefix);
    if(unsupportedSelfCondition)return;
    // 効果量が別ステータス（例: 電圧/2）で決まる場合は、固有値だけで代用しない。
    const ownRatio=new RegExp("(?:数値|数|"+escaped+")(?:の数値)?[/÷]\\d+だけ","u").test(targetText);
    if(/[^、。()（）]+[/÷]\d+だけ/u.test(targetText)&&!ownRatio)return;
    const dynamicBeforeMatch=effectPrefix.match(new RegExp(subject+"([+-]\\d+)だけ","u"));
    const proportional=new RegExp(escaped+"の段階に比例","u").test(effectPrefix)||/数値の段階に比例/u.test(effectPrefix);
    const linear=new RegExp(subject+"(?:の数|の数値)?だけ","u").test(effectPrefix) || dynamicAfter || !!dynamicBeforeMatch || proportional;
    const implicitStatic=implicit && !step && !div && !decrement && !threshold && !tableThreshold && !presence && !linear
      && /(?:マッチ威力|スキル威力|(?:斬撃|貫通|打撃|銃撃)威力|ダイス威力|スキルd値|d値|スキルd数|d数|ダメージ量|与ダメージ量)(?:[+-]\d+|\d+増加|増加\d+|減少\d+)/u.test(targetText);
    if(!before.includes(compact) && !(implicit && (/(?:数値|数だけ|数ごと|数につき)/u.test(effectPrefix) || tableThreshold || implicitStatic || stepAfter || threshold || presence || div || decrement || linear || dynamicAfter)))return;
    // 「過熱燃料状態なら消費した燃料Nごと」のように、別資源の消費量を参照する文は自己固有だけでは計算できない。
    if(before.includes("消費した")&&!step&&!new RegExp(escaped+"(?:の数|の数値)?だけ","u").test(before))return;
    let mode="";
    if(decrement)mode="decrement";
    else if(step||stepAfter)mode="step";
    else if(div)mode="div";
    else if(threshold||tableThreshold||presence||implicitStatic)mode="threshold";
    else if(linear)mode="linear";
    if(!mode || (mode==="threshold" && !max))return;
    const capMatch=targetText.match(/[（(](?:最大|上限)(\d+)[）)]/u);
    const cap=capMatch?Number(capMatch[1]):null;
    if(cap!=null&&!max)return;
    const consumeMaxMatch=before.match(new RegExp(escaped+"を?最大(\\d+)(?:まで)?消費","u"));
    const consumeMax=consumeMaxMatch?Number(consumeMaxMatch[1]):null;
    const variable="{"+name+"}";
    const sign=segment.match(/([+-])(\d+)/u);
    const inc=segment.match(/(?:増加|減少)(\d+)/u);
    const numBeforeInc=targetText.match(/(?:威力|d値|d数|ダメージ量)(?:が)?(\d+)(?:増加|減少)/u);
    const amount=sign?Number(sign[2])*(sign[1]==="-"?-1:1):
      inc?Number(inc[1])*(/減少/u.test(segment)?-1:1):
      numBeforeInc?Number(numBeforeInc[1])*(/減少/u.test(targetText)?-1:1):1;
    const exprs=[];
    if(mode==="decrement"){
      exprs.push("("+variable+"-"+Number(decrement[1])+")");
    } else if(mode==="step"){
      const stride=Number(step?step[1]:stepAfter[1]);
      if(consumeMax!=null){
        const steps=Math.floor(consumeMax/Math.max(1,stride));
        const inferredCap=cap==null?steps*Math.abs(amount):cap;
        exprs.push(ownUniqueScaleStep(variable,stride,amount,inferredCap,max,consumeMax));
      } else if(cap!=null){
        exprs.push(ownUniqueScaleStep(variable,stride,amount,cap,max,max));
      } else {
        // 「Nごとに」は整数段階数。上限省略時も最大取り得る値までの段階表を四則演算で補間する。
        const inferredCap=Math.floor(max/stride)*Math.abs(amount);
        exprs.push(ownUniqueScaleStep(variable,stride,amount,inferredCap,max,max));
      }
    } else if(mode==="div"){
      // 「数値/ Nだけ」は商そのもの。Nごとの整数段階数とは意味が異なる。
      if(cap!=null){
        if(max>OWN_UNIQUE_MAX_EXACT_RANGE)return [];
        const divisor=Number(div[1]);
        const values=Array.from({length:max+1},(_,value)=>Math.sign(amount)*Math.min(value/divisor* Math.abs(amount),cap));
        exprs.push(ownUniqueScaleNewton(variable,values));
      } else {
        const divisor=Number(div[1]);
        const multiplier=amount==null?1:amount;
        exprs.push(multiplier===1?"("+variable+"/"+divisor+")":"(("+variable+"/"+divisor+")*"+multiplier+")");
      }
    } else if(mode==="linear"){
      if(dynamicAfter||dynamicBeforeMatch){
        const rawOffset=dynamicAfterMatch && dynamicAfterMatch[1] ? dynamicAfterMatch[1] : dynamicBeforeMatch ? dynamicBeforeMatch[1] : "";
        const offset=rawOffset?Number(rawOffset):0;
        exprs.push("("+variable+(offset>0?"+"+offset:offset<0?String(offset):"")+")");
      } else exprs.push(cap!=null?ownUniqueScaleStep(variable,1,amount,cap,max):variable+(amount===1?"":"*"+amount));
    } else if(mode==="threshold"){
      const value=threshold?(threshold[1]==="最大"||threshold[1]==="最大値"?max:Number(threshold[1])):tableThreshold?Number(tableThreshold[1]):1;
      let gate="";
      if((presence||implicitStatic)&&!threshold&&!tableThreshold)gate=ownUniqueScaleGate(variable,1,max);
      else if((threshold&&threshold[2])||(tableThreshold&&tableThreshold[2]))gate=ownUniqueScaleGate(variable,value,max);
      else gate=ownUniqueScaleEquality(variable,value,max);
      if(gate&&gate!=="0"){
        if(dynamicAfter||dynamicBeforeMatch){
          const rawOffset=dynamicAfterMatch && dynamicAfterMatch[1] ? dynamicAfterMatch[1] : dynamicBeforeMatch ? dynamicBeforeMatch[1] : "";
          const offset=rawOffset?Number(rawOffset):0;
          const scaled=variable+(offset>0?"+"+offset:offset<0?String(offset):"");
          exprs.push("("+gate+"*("+scaled+"))");
        } else exprs.push(amount===1?gate:gate+"*"+amount);
      } else exprs.push(gate);
    }
    let expr=exprs.filter(Boolean).join("+");
    // 複合条件（例: 固有値が10以上かつ3ごと）では、段階補正にも閾値条件を掛ける。
    if(expr && mode!=="threshold" && threshold && max){
      const conditionValue=threshold[1]==="最大"||threshold[1]==="最大値"?max:Number(threshold[1]);
      const conditionGate=threshold[2]
        ? (max<conditionValue*2 ? "("+variable+"/"+conditionValue+")" : ownUniqueScaleGate(variable,conditionValue,max))
        : (conditionValue===max ? "("+variable+"/"+conditionValue+")" : ownUniqueScaleEquality(variable,conditionValue,max));
      if(!conditionGate||conditionGate==="0")return;
      expr="("+expr+"*"+conditionGate+")";
    }
    if(!expr)return;
    const scope={
      key:rank&&!explicitRanks.length?rank.key:"",
      slot:explicit?explicit.slot:null,
      sub:explicit?explicit.sub:null,
      ranks:explicitRanks.length?explicitRanks:null,
      die:sourceDie||null,
      first:/最初のダイス/u.test(scopePrefix),
      last:/最後のダイス/u.test(scopePrefix),
      dieEffectContains:/火傷を付与するダイス/u.test(scopePrefix)?"火傷":/銃撃ダイス/u.test(scopePrefix)?"銃撃":/弾丸を消費するダイス/u.test(scopePrefix)?"弾丸":"",
      basic:/基本(?:攻撃)?スキル/u.test(scopePrefix),
      sin:scopedSin,
      type:scopedType
    };
    const kind=/マッチ威力/u.test(m[1])?"match":
      /(?:スキル威力|(?:斬撃|貫通|打撃|銃撃)威力)/u.test(m[1])?"skill":
      /ダイス威力/u.test(m[1])?"dPlus":
      /(?:スキルd値|d値)/u.test(m[1])?"dPlus":
      /(?:スキルd数|d数)/u.test(m[1])?"dCnt":"damage";
    output.push({buff:name,kind,expr,scope});
  });
  return output;
}
function ownUniqueScaleHasNamedSkillReference(text, skill) {
  const name=String(skill && skill.name || "").trim();
  if(!name)return false;
  const source=String(text || "");
  const index=source.indexOf(name);
  if(index<0)return false;
  const before=source.slice(0,index);
  const after=source.slice(index+name.length);
  // 名前の直後に対象指定の助詞・専用表記がある場合だけ「スキル名の参照」とみなす。
  if(/^(?:[」』】])?(?:に|へ|の|が|を|では|なら|専用|として)/u.test(after))return true;
  // 「スキル『名称』」のような明示的なラベル表記も許可する。
  return /(?:スキル|技)(?:名)?[「『【]$/u.test(before) && /^(?:[」』】])?(?:に|へ|の|が|を|では|なら|専用)/u.test(after);
}

function ownUniqueScaleCollect(state) {
  const buffs=(Array.isArray(state && state.uniqueBuffs)?state.uniqueBuffs:[])
    .filter((b)=>b && b.name && (b.place||"status")==="status" && b.noST!==true);
  const out=[];
  const scan=(text,skill,die,implicit=false,implicitOwner=null)=>ownUniqueScaleClauses(text).forEach((clause)=>{
    const compact=clause.replace(/\s/g,"");
    // 固有欄の「数値」は、その説明文の所有者自身の値を指す。
    const candidates=implicitOwner?[implicitOwner]:buffs.filter((buff)=>compact.includes(String(buff.name||"").replace(/\s/g,"")));
    const longest=candidates.reduce((maxName,buff)=>Math.max(maxName,String(buff.name||"").replace(/\s/g,"").length),0);
    candidates.forEach((buff)=>{
      const name=String(buff.name||"").replace(/\s/g,"");
      // 「指令の印」を参照する文から、接頭辞だけ一致する「指令」を重複適用しない。
      if(!implicitOwner&&name.length<longest && candidates.some((other)=>String(other.name||"").replace(/\s/g,"").length>name.length
        && String(other.name||"").replace(/\s/g,"").includes(name)))return;
      out.push(...ownUniqueScaleParse(buff,clause,skill,die,implicit));
    });
  });
  // 固有説明文は、その固有欄自身が参照元。S1等のランク指定と、スキル名で指定された適用先を継承する。
  buffs.forEach((owner)=>{
    let rankContext="";
    let skillContext=[];
    ownUniqueScaleClauses(owner.desc).forEach((rawClause)=>{
      const rankMatches=Array.from(rawClause.matchAll(/S(\d+)(?:-(\d+))?/gu));
      if(rankMatches.length){
        rankContext=rankMatches.map((m)=>"S"+m[1]+(m[2]==null?"":"-"+m[2])).join("");
        skillContext=[];
      }
      const skillCandidates=(Array.isArray(state && state.skills)?state.skills:[])
        .filter((skill)=>ownUniqueScaleHasNamedSkillReference(rawClause,skill));
      if(skillCandidates.length){
        const longest=skillCandidates.reduce((n,skill)=>Math.max(n,String(skill.name).length),0);
        skillContext=skillCandidates.filter((skill)=>String(skill.name).length===longest);
        rankContext="";
      }
      const clause=rankMatches.length||!rankContext?rawClause:rankContext+rawClause;
      const compact=clause.replace(/\s/g,"");
      const explicitCandidates=buffs.filter((buff)=>compact.includes(String(buff.name||"").replace(/\s/g,"")));
      const hasMetric=/(?:マッチ威力|スキル威力|ダイス威力|スキルd値|d値|スキルd数|d数|ダメージ量|与ダメージ量)/u.test(rawClause);
      if(explicitCandidates.length){
        const longest=explicitCandidates.reduce((maxName,buff)=>Math.max(maxName,String(buff.name||"").replace(/\s/g,"").length),0);
        explicitCandidates.forEach((buff)=>{
          const name=String(buff.name||"").replace(/\s/g,"");
          if(name.length<longest&&explicitCandidates.some((other)=>String(other.name||"").replace(/\s/g,"").includes(name)))return;
          if(skillContext.length&&hasMetric){
            skillContext.forEach((skill)=>out.push(...ownUniqueScaleParse(buff,clause,skill,null,false)));
          } else {
            out.push(...ownUniqueScaleParse(buff,clause,null,null,false));
          }
        });
      } else if(skillContext.length&&hasMetric){
        // 「燃えたぎる一撃に下記の効果を追加」の次行にある補正は、そのスキルの式にだけ置く。
        skillContext.forEach((skill)=>out.push(...ownUniqueScaleParse(owner,rawClause,skill,null,true)));
      } else {
        out.push(...ownUniqueScaleParse(owner,clause,null,null,true));
      }
      if(skillContext.length&&!hasMetric&&!/下記の効果を追加/u.test(rawClause))skillContext=[];
    });
  });
  // 装備中人格のパッシブ・追加パッシブ・戦術スキルだけを走査する。サポート／E.G.O／他人格は含めない。
  scan(state && state.pas && state.pas.always,null,null);
  scan(state && state.pas && state.pas.effect,null,null);
  personaExtraPassives(state||{}).forEach((passive)=>{
    scan(passive && passive.always,null,null);
    scan(passive && passive.effect,null,null);
  });
  (Array.isArray(state && state.skills)?state.skills:[]).forEach((skill)=>{
    scan(skill && skill.effect,skill,null);
    (Array.isArray(skill && skill.dice)?skill.dice:[]).forEach((die,index)=>scan(die && die.effect,skill,index+1));
  });
  return out.filter((v,i,a)=>a.findIndex((x)=>x.buff===v.buff&&x.kind===v.kind&&x.expr===v.expr&&JSON.stringify(x.scope)===JSON.stringify(v.scope))===i);
}

function ownUniqueScaleResolve(state, base) {
  const mods=ownUniqueScaleCollect(state||{}), formulas=base.map((v)=>({...v})), byName=new Map(formulas.map((v)=>[v.name,v]));
  const global=(m)=>!m.scope.key&&m.scope.slot==null&&!m.scope.ranks&&!m.scope.basic&&!m.scope.die&&!m.scope.first&&!m.scope.last&&!m.scope.dieEffectContains&&!m.scope.sin&&!m.scope.type;
  const globalMods=mods.filter(global);
  const add=(formula,expr)=>{if(!formula||formula.expr.includes(expr))return;const next=formula.expr+"+"+expr;if(next.length<=OWN_UNIQUE_MAX_FORMULA_LENGTH)formula.expr=next;};
  globalMods.forEach((m)=>{
    const targets=m.kind==="match"?["MT","MDT"]:m.kind==="skill"?["MT","DM","DT","MDT"]:m.kind==="damage"?["DM"]:[];
    targets.forEach((name)=>add(byName.get(name),m.expr));
  });
  const skills=Array.isArray(state && state.skills)?state.skills:[];
  skills.forEach((skill)=>{
    const rank=ownUniqueScaleRank(skill); if(!rank) return;
    const applicable=mods.filter((m)=>!global(m)&&(!m.scope.key||m.scope.key===rank.key)&&
      (m.scope.slot==null||m.scope.slot===rank.slot)&&(m.scope.sub==null||m.scope.sub===rank.sub)&&
      (!m.scope.ranks||m.scope.ranks.some((r)=>r.slot===rank.slot&&(r.sub==null||r.sub===rank.sub)))&&
      (!m.scope.basic||rank.slot<=4)&&(!m.scope.sin||String(skill.sin||"").includes(m.scope.sin))&&
      (!m.scope.type||String(skill.type||"").includes(m.scope.type)));
    const dice=Array.isArray(skill.dice)?skill.dice:[];
    const addSet=(entries,suffix)=>{
      const grouped=new Map();
      entries.forEach((m)=>{if(!grouped.has(m.kind))grouped.set(m.kind,[]);grouped.get(m.kind).push(m.expr);});
      grouped.forEach((exprs,kind)=>{
        const targets=kind==="match"?["MT","MDT"]:kind==="skill"?["MT","DM","DT","MDT"]:kind==="damage"?["DM"]:[];
        targets.forEach((target)=>{
          const baseFormula=byName.get(target+"_"+rank.key)||byName.get(target); if(!baseFormula)return;
          const name=target+"_"+rank.key+suffix; let formula=byName.get(name);
          if(!formula){formula={name,expr:baseFormula.expr,builtin:false};byName.set(name,formula);}
          exprs.forEach((expr)=>add(formula,expr));
        });
      });
      ["dPlus","dCnt"].forEach((kind)=>{
        const exprs=grouped.get(kind); if(!exprs)return;
        const prefix=kind==="dPlus"?"DPLUS_":"DCNT_", name=prefix+rank.key+suffix;
        let formula=byName.get(name);
        if(!formula){
          // ダイス限定のd値/d数式にも、同一スキルの共通d値/d数補正を継承する。
          const parent=byName.get(prefix+rank.key);
          formula={name,expr:parent?parent.expr:"0",builtin:false};
          byName.set(name,formula);
        }
        exprs.forEach((expr)=>add(formula,expr));
      });
    };
    // 全体パッシブ由来のd値／d数補正は各スキルへ個別変数として反映する。
    addSet(globalMods.filter((m)=>m.kind==="dPlus"||m.kind==="dCnt"), "");
    addSet(applicable.filter((m)=>!m.scope.die&&!m.scope.first&&!m.scope.last&&!m.scope.dieEffectContains), "");
    dice.forEach((die,index)=>{
      const n=index+1;
      addSet(applicable.filter((m)=>(m.scope.die===n||m.scope.first&&n===1||m.scope.last&&n===dice.length||m.scope.dieEffectContains&&(String(die.effect||"").includes(m.scope.dieEffectContains)||m.scope.dieEffectContains==="銃撃"&&String(skill.type||"").includes("銃撃")))), "_D"+n);
    });
  });
  return Array.from(byName.values());
}

function resolveFormulas(state) {
  const custom = (state.formulas || []).filter((f) => f.name && f.expr);
  const { atkModLabel, hasVigor, hasDefMod } = detectMTMods(state);
  const ov = state.builtinFormulasOverride || {};
  const out = [];
  DEF_FMLS.forEach((f) => {
    if (Object.prototype.hasOwnProperty.call(ov, f.name) && ov[f.name] === null) return;
    let expr = typeof ov[f.name] === "string" ? ov[f.name] : f.expr;
    if (f.name === "MT" || f.name === "DM") {
      if (hasVigor && !expr.includes("{\u95D8\u5FD7}")) expr += "+{\u95D8\u5FD7}";
      if (atkModLabel && !expr.includes("{" + atkModLabel + "}")) expr += "+{" + atkModLabel + "}";
    }
    /* 守備威力は「進むべき守備」を得たときだけDT/MDTへ足す。守備のないキャラクターが
       定義のないラベルを引く式を持たないよう、既定の両式には入れない。 */
    if ((f.name === "DT" || f.name === "MDT") && hasDefMod && !expr.includes("{\u5B88\u5099\u5A01\u529B}")) {
      expr += "+{\u5B88\u5099\u5A01\u529B}";
    }
    out.push({ name: f.name, expr, builtin: true, overridden: typeof ov[f.name] === "string" });
  });
  /* 固有値参照の補正は ownUniqueScaleResolve に一本化する。
     旧式の説明文スキャンで共通式へ直接注入すると、スキル・属性・ダイス範囲を失うため併用しない。 */
  custom.forEach((f) => {
    const i = out.findIndex((o) => o.name === f.name);
    if (i >= 0) out[i] = { name: f.name, expr: f.expr, builtin: false };
    else out.push({ name: f.name, expr: f.expr, builtin: false });
  });
  const withOwnUnique = ownUniqueScaleResolve(state || {}, out);
  custom.forEach((formula) => {
    const index = withOwnUnique.findIndex((item) => item.name === formula.name);
    if (index >= 0) withOwnUnique[index] = { name:formula.name, expr:formula.expr, builtin:false };
    else withOwnUnique.push({ name:formula.name, expr:formula.expr, builtin:false });
  });
  return withOwnUnique.map((formula) => ({ ...formula, expr: normalizeArithmeticExpr(formula.expr) }));
}
// CCFOLIAのSAN検索をE.G.O本文が占有しないよう、パレット内のE.G.Oブロックだけ表記を分離する。
// 実データ、編集画面、メモ、CCFOLIAのSANステータスは変更しない。
function redactEgoSanFromPalette(text) {
  return String(text || "").replace(/SAN/gu, "精神力");
}
/* 「指令対象」「仕返し対象」「獲物の印」などは、自分が保持する値ではなく敵へ付与する目印である。
   自分のシートのステータスやラベルに置くと、卓上で自分の値として増減できてしまい誤操作を招く。
   DBは noST:true でこれを明示しているため、その宣言に従って自分の数値管理からは除外し、
   固有バフの説明（パレット・MEMO・共有HTML）には従来どおり残して参照できるようにする。 */
function isForeignTargetBuff(buff) {
  return !!buff && buff.noST === true;
}
/* 士気低下ラインは「SANが最大値の25%以下」（基本ルールPDF 39頁）で決まる派生値である。
   基準となるSANは強化によるSAN上昇を含めた最大値なので、算出根拠を一箇所へ集約し、
   パレット・MEMO・JSONのどこでも同じ値になるようにする。
   moraleLine に数値が入力されている場合だけ、その明示指定を優先する。 */
function computeMoraleLine(state, sanMax) {
  const manual = String(state?.moraleLine ?? "").trim();
  if (manual !== "") return manual;
  const san = Number.isFinite(sanMax) ? sanMax : 0;
  return String(Math.floor(san * 0.25));
}
// 「捨てた枚数」は、能動的にスキルを捨てる人格だけが使う戦術選択用の変数。
// 固有名詞や「捨てられたなら」といった受動効果は誤検出しない。
const SUTE_ACTIVE = /(?:ランダムな)?スキルを[^。\n]{0,8}?捨てる|捨てたスキルの数|捨てた枚数/;
/* 人格パッシブは pas が根。2件目以降は extraPassives（上限なし）で、
   旧保存データの pas2 も同じ列に合流させる。 */
function personaExtraPassives(p) {
  const list = (Array.isArray(p.extraPassives) ? p.extraPassives : [])
    .filter((entry) => entry && (entry.name || entry.effect || entry.always));
  if (p.pas2Enabled && p.pas2?.name) {
    const dup = list.some((entry) => String(entry.name || "") === String(p.pas2.name || "")
      && String(entry.effect || "") === String(p.pas2.effect || ""));
    if (!dup) list.push(p.pas2);
  }
  return list;
}
function hasActiveSkillDiscard(state) {
  const p = state || {};
  const dump = [p.pas?.always, p.pas?.effect, ...personaExtraPassives(p).flatMap((entry) => [entry.always || "", entry.effect || ""]), ...(p.skills || []).map((sk) => (sk.effect || "") + " " + (sk.dice || []).map((d) => d.effect || "").join(" "))].join(" ");
  return SUTE_ACTIVE.test(dump);
}
function buildPalette(state) {
  const p = stateWithVisibleSupports(state);
  const resolvedFormulas = resolveFormulas(p);
  const resolvedFormulaNames = new Set(resolvedFormulas.map((formula) => formula.name));
  const sanBase = p.san === "" || p.san == null ? 50 : parseInt(p.san, 10);
  const san = sanBase + computeEnhancementBonuses(p).san;
  const speed = sanitizeInline(p.speed) || "2d4";
  const spirit = sanitizeInline(p.spirit);
  const morale = computeMoraleLine(p, san);
  const L = [];
  /* 呼吸チェック・挑発判定の有無は、人格が実際にその値を管理するかで決まる。
     従来はパッシブ・精神・サポート・強化の本文だけを見ており、
     戦術スキル本文・DBのキーワードタグ・self_status を参照していなかったため、
     呼吸をスキルで得る人格（人差し指遂行者・黒獣-巳・ピークォド号航海士など）で
     判定行が生成されなかった。判定の根拠を、値の管理を示す全経路へ揃える。 */
  const allEffectText = [
    p.pas.always,
    p.pas.effect,
    ...personaExtraPassives(p).flatMap((entry) => [entry.always || "", entry.effect || ""]),
    p.spiritMorale,
    p.spiritConfuse,
    p.spiritAlways,
    ...p.supports.map((s) => s.effect),
    p.deathSupport?.effect || "",
    ...(p.enhancements || []).map((e) => e.effect),
    // 戦術スキルの効果・ダイス効果も、呼吸などの自己管理値を得る主要な経路である。
    ...(p.skills || []).map((sk) => `${sk.effect || ""} ${(sk.dice || []).map((d) => d.effect || "").join(" ")}`),
    ...(p.uniqueBuffs || []).map((b) => b.desc || "")
  ].join(" ");
  // DBのキーワードタグとself_statusは、人格がその値を管理することのDB上の明示宣言である。
  const declaredStatusLabels = new Set([
    ...(p.personaSrc?.keywords || []),
    ...(p.personaSrc?.self_status || [])
  ].map((label) => String(label || "").trim()).filter(Boolean));
  const hasVar = (kw) => declaredStatusLabels.has(kw) || allEffectText.includes(kw) || (p.uniqueBuffs || []).some((b) => b.name === kw && (b.place || "status") === "status") || (p.customStatuses || []).some((c) => c.label === kw && (c.place || "status") === "status");
  const hasTaunt = hasVar("\u6311\u767A\u5024");
  const hasBreath = hasVar("\u547C\u5438");
  const personaSync = getCurrentPersonaSyncState(p);
  const showSyncRankInOutput = p.shareOptions?.showSyncRankInOutput === true;
  /* 効果段落の▶︎は表示書式の設定。共有リンクへ持ち込まない端末設定として
     state に持ち、パレット生成の入口で一度だけ読む。 */
  const effectBullet = p.paletteOptions?.effectBullet !== false;
  if (showSyncRankInOutput && p.personaSrc && personaSync.syncRank) {
    L.push("───────────────");
    L.push("### ■ 人格情報");
    L.push(`人格：${formatPersonaDisplayName(p)}`);
    L.push(`同期ランク：${personaSync.syncRank}`);
    L.push("");
  }
  L.push("### \u25A0 \u5224\u5B9A\u30FB\u901F\u5EA6");
  L.push(`${speed}+{QB} \u3010\u901F\u5EA6\u3011\u5224\u5B9A`);
  const hasSute = hasActiveSkillDiscard(p);
  if (hasSute) {
    L.push(`2b(4-{\u6368\u3066\u305F\u679A\u6570}) \u3010\u6226\u8853\u3011\u9078\u629E`);
    L.push(`3b(4-{\u6368\u3066\u305F\u679A\u6570}) \u3010\u611F\u60C5\u6226\u8853\u3011\u9078\u629E`);
  } else {
    L.push(`2b4 \u3010\u6226\u8853\u3011\u9078\u629E`);
    L.push(`3b4 \u3010\u611F\u60C5\u6226\u8853\u3011\u9078\u629E`);
  }
  if (hasBreath) L.push(`1d100<={\u547C\u5438}*5 \u547C\u5438\u30C1\u30A7\u30C3\u30AF\uFF08\u51FA\u76EE\u2264\u547C\u5438\xD75\u3067\u6210\u529F\uFF09`);
  if (hasTaunt) L.push(`1d100<={\u6311\u767A\u5024}*5 \u6311\u767A\u5224\u5B9A`);
  /* 士気低下は「SANが最大値の25%以下」（基本ルールPDF 39頁）で判定する常用の閾値である。
     JSONのラベルには出力していたが、実際に卓で参照するパレットとMEMOには出ていなかった。
     現在SANと閾値を突き合わせる行を、他の判定行と同じ場所へ出力する。 */
  L.push(`\u58EB\u6C17\u4F4E\u4E0B\u30E9\u30A4\u30F3\uFF1A${morale}\uFF08SAN\u304C${morale}\u4EE5\u4E0B\u3067\u58EB\u6C17\u4F4E\u4E0B\uFF09`);
  L.push("");
  if (spirit) {
    L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
    L.push(`### \u25A0 \u7CBE\u795E\uFF1A${spirit}`);
    const parts = [`\u7CBE\u795E\u3010${spirit}\u3011`];
    const alwaysBlk = buildLabeledBlock("\u5E38\u6642\u767A\u52D5\uFF1A", p.spiritAlways, effectBullet);
    if (alwaysBlk) parts.push(alwaysBlk);
    const moraleBlk = buildLabeledBlock("\u58EB\u6C17\u4F4E\u4E0B\u52B9\u679C\uFF1A", p.spiritMorale, effectBullet);
    if (moraleBlk) parts.push(moraleBlk);
    const confuseBlk = buildLabeledBlock("\u6DF7\u4E71\u52B9\u679C\uFF1A", p.spiritConfuse, effectBullet);
    if (confuseBlk) parts.push(confuseBlk);
    L.push(parts.join("\\n"));
    const spiritQuickText = `${p.spiritAlways || ""} ${p.spiritMorale || ""} ${p.spiritConfuse || ""}`;
    const seenQ = /* @__PURE__ */ new Set();
    const kws = "(\u30AF\u30A4\u30C3\u30AF|\u675F\u7E1B|\u30D1\u30EF\u30FC|\u4FDD\u8B77|\u5FCD\u8010|\u865A\u5F31|\u8106\u5F31|\u6B66\u88C5\u89E3\u9664|\u5171\u9CF4|\u30B9\u30AD\u30EB\u5A01\u529B|\u95D8\u5FD7|\u30DE\u30C3\u30C1\u5A01\u529B(?:\u5897\u52A0|\u4F4E\u4E0B)?|\u30C0\u30E1\u30FC\u30B8\u91CF(?:\u5897\u52A0|\u6E1B\u5C11)?|\u547C\u5438|\u632F\u52D5|\u51FA\u8840|\u7834\u88C2|\u5145\u96FB|\u706B\u50B7|\u9EBB\u75FA|\u6050\u614C|\u6DF7\u4E71|\u6C88\u6F5C|\u7206\u767A|\u6BD2|\u6307\u4EE4)";
    const gainRe = new RegExp(kws + "(\\d+)(?:\u3092(?:\u6B21\u306ER\u306B)?)?(?:\u3092)?(?:\u5F97\u308B|\u81EA\u5206\u306B\u4ED8\u4E0E|\u81EA\u5206\u81EA\u8EAB\u306B\u4ED8\u4E0E|\u81EA\u8EAB\u306B\u4ED8\u4E0E)", "g");
    let qm;
    while ((qm = gainRe.exec(spiritQuickText)) !== null) {
      const cmd = `:${qm[1]}+${qm[2]}`;
      if (!seenQ.has(cmd)) {
        seenQ.add(cmd);
        L.push(cmd);
      }
    }
    L.push("");
  }
  const extraPassives = personaExtraPassives(p);
  if (p.pas.name || extraPassives.length) {
    L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
    L.push("### \u25A0 \u30D1\u30C3\u30B7\u30D6");
    if (p.pas.name) {
      const parts = [`\u4EBA\u683C\u30D1\u30C3\u30B7\u30D6\u3010${p.pas.name}\u3011`, `\u767A\u52D5\u6761\u4EF6\uFF1A${p.pas.cond || ""}`];
      const alwaysBlk = buildLabeledBlock("\u5E38\u6642\u52B9\u679C\uFF1A", p.pas.always, effectBullet);
      if (alwaysBlk) parts.push(alwaysBlk);
      const effBlk = buildLabeledBlock("\u52B9\u679C\uFF1A", p.pas.effect, effectBullet);
      if (effBlk) parts.push(effBlk);
      L.push(parts.join("\\n"));
      if (p.pas.quick) {
        p.pas.quick.split(/\s+/).filter((s) => s.startsWith(":")).forEach((cmd) => L.push(sanitizeInline(cmd)));
      }
    }
    extraPassives.forEach((extra) => {
      const extraParts = [`\u4EBA\u683C\u30D1\u30C3\u30B7\u30D6\u3010${extra.name}\u3011`, `\u767A\u52D5\u6761\u4EF6\uFF1A${extra.cond || ""}`];
      const extraAlways = buildLabeledBlock("\u5E38\u6642\u52B9\u679C\uFF1A", extra.always, effectBullet);
      if (extraAlways) extraParts.push(extraAlways);
      const extraEff = buildLabeledBlock("\u52B9\u679C\uFF1A", extra.effect, effectBullet);
      if (extraEff) extraParts.push(extraEff);
      L.push(extraParts.join("\\n"));
      if (extra.quick) {
        extra.quick.split(/\s+/).filter((s) => s.startsWith(":")).forEach((cmd) => L.push(sanitizeInline(cmd)));
      }
    });
    L.push("");
  }
  if (p.supports.length) {
    L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
    L.push("### \u25A0 \u30B5\u30DD\u30FC\u30C8\u30D1\u30C3\u30B7\u30D6");
    p.supports.forEach((s) => {
      const parts = [`\u30B5\u30DD\u30FC\u30C8\u30D1\u30C3\u30B7\u30D6\u540D ${s.name}`, `\u767A\u52D5\u6761\u4EF6\uFF1A${s.cond || ""}`];
      const isAlways = /\u5E38\u6642|\u5E38\u99D0/.test(s.cond || "");
      const effBlk = buildLabeledBlock(isAlways ? "\u5E38\u6642\u52B9\u679C\uFF1A" : "\u52B9\u679C\uFF1A", s.effect, effectBullet);
      if (effBlk) parts.push(effBlk);
      L.push(parts.join("\\n"));
    });
    L.push("");
  }
  if (p.deathSupport && (p.deathSupport.name || p.deathSupport.effect)) {
    L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
    L.push("### \u25A0 \u6B7B\u4EA1\u5F8C\u5C02\u7528\u30B5\u30DD\u30FC\u30C8\u30D1\u30C3\u30B7\u30D6");
    const ds = p.deathSupport;
    const parts = [`\u30B5\u30DD\u30FC\u30C8\u30D1\u30C3\u30B7\u30D6\u540D ${ds.name || ""}`, `\u767A\u52D5\u6761\u4EF6\uFF1A${ds.cond || ""}`];
    const effBlk = buildLabeledBlock("\u52B9\u679C\uFF1A", ds.effect, effectBullet);
    if (effBlk) parts.push(effBlk);
    L.push(parts.join("\\n"));
    L.push("");
  }
  if ((p.enhancements || []).length) {
    L.push("───────────────");
    L.push("### ■ 特殊強化");
    p.enhancements.forEach((e) => {
      const effBlk = buildLabeledBlock("効果：", e.effect, effectBullet);
      // 行頭の【名称】はプレビューの出力カテゴリとして分割されるため、
      // 特殊強化は一つのカテゴリ内の箇条書きとしてまとめる。
      L.push(effBlk ? `・【${e.name}】\n${effBlk}` : `・【${e.name}】`);
    });
    L.push("");
  }
  if ((p.uniqueBuffs || []).length) {
    L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
    L.push("### \u25A0 \u56FA\u6709\u30D0\u30D5\u30FB\u30B9\u30C6\u30FC\u30BF\u30B9");
    p.uniqueBuffs.forEach((b) => {
      if (!b.name) return;
      /* 対象へ付与する目印は自分のシートに数値を持たないため、増減コマンドを出すと
         存在しないSTを操作することになる。説明は残し、付与先が対象であることを明記する。 */
      const foreignTarget = isForeignTargetBuff(b);
      const head = `\u3010${b.name}\u3011\uFF08${b.type || "\u56FA\u6709\u30D0\u30D5"}\uFF09 ${foreignTarget ? `\u5BFE\u8C61\u306B\u4ED8\u4E0E${b.max !== void 0 && b.max !== "" ? ` / \u6700\u5927${b.max}` : ""}` : `\u521D\u671F${b.initial ?? 0}${b.max !== void 0 && b.max !== "" ? ` / \u6700\u5927${b.max}` : ""}`}`;
      const parts = [head];
      if (b.desc) {
        // 固有バフの説明は一つの文章として扱い、冒頭にだけ▶︎を付ける。
        const effBlk = buildProseBlock("\u52B9\u679C\uFF1A", b.desc, effectBullet);
        if (effBlk) parts.push(effBlk);
      }
      L.push(parts.join("\\n"));
      if (!foreignTarget) {
        L.push(`:${b.name}+1`);
        L.push(`:${b.name}-1`);
      }
    });
    L.push("");
  }
  if (p.skills.length) {
    L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
    L.push("### \u25A0 \u6226\u8853\u30B9\u30AD\u30EB");
    p.skills.forEach((sk, skIdx) => {
      const rnk = sk.rank || `\u30B9\u30AD\u30EB${skIdx}`;
      const typ = sk.type || "\u6253\u6483";
      const sin = sk.sin || "";
      const name = sanitizeInline(sk.name);
      const aoe = formatAoe(sk.aoe, sk.aoeCount);
      const eff = sk.effect || "";
      const rn = String(rnk).replace("\u30B9\u30AD\u30EB", "") || String(skIdx);
      const isMatchableDefense = typ.startsWith("\u30DE\u30C3\u30C1\u53EF\u80FD");
      const isDefense = isMatchableDefense || typ === "\u9632\u5FA1" || typ === "\u56DE\u907F" || typ.includes("\u53CD\u6483");
      const defenseFormula = isMatchableDefense ? "MDT" : "DT";
      const isConditionalMatchable = !isMatchableDefense && isDefense
        && `${eff} ${(sk.dice || []).map((d) => d.effect || "").join(" ")}`.includes("マッチ可能");
      const hasPerDicePlus = (sk.dice || []).some((d) => d.dPlus);
      const hasPerDiceCnt = (sk.dice || []).some((d) => d.dCnt);
      const auto = detectSkillDiceVariance(sk);
      const uniqueRank = ownUniqueScaleRank(sk);
      // スキル全体に作用する専用式がある場合だけ、汎用d値/d数プレースホルダーを省く。
      // 特定ダイスだけの固有補正は、他ダイスの既存d値/d数自動検出を妨げない。
      const uniqueDPlus = !!uniqueRank && resolvedFormulaNames.has("DPLUS_" + uniqueRank.key);
      const uniqueDCnt = !!uniqueRank && resolvedFormulaNames.has("DCNT_" + uniqueRank.key);
      const skDPlusVar = !hasPerDicePlus && auto.dPlus && !uniqueDPlus ? sk.dPlusLabel || autoDiceVarName(`S${rn}d値`) : null;
      const skDCntVar = !hasPerDiceCnt && auto.dCnt && !uniqueDCnt ? sk.dCntLabel || autoDiceVarName(`S${rn}d数`) : null;
      const headParts = [`戦術${rn}：${name}`, `${typ}${sin ? "：" + sin : ""}${aoe ? "　広域：" + aoe : ""}`];
      const effBlk = buildLabeledBlock("効果：", eff, effectBullet);
      if (effBlk) headParts.push(effBlk);
      const displayDice = [];
      const execRows = [];
      const effectiveDiceCount = (sk.dice || []).filter((d) => d.roll || d.dval).length;
      const useDiceIdx = effectiveDiceCount > 1;
      (sk.dice || []).forEach((d, did0) => {
        const did = did0 + 1;
        const roll = sanitizeInline(d.roll);
        const dval = sanitizeInline(d.dval || "");
        if (!roll && !dval) return;
        // 原典が改段しているダイス効果は、パレット内の改行 `\n` として保持する。
        displayDice.push(formatDiceEffectDisplay(roll, stripDiceIndexPrefix(d.effect), "\\n"));
	        let dPlusVar = d.dPlus ? d.dPlusLabel || autoDiceVarName(`S${rn}-${did}d値`) : !hasPerDicePlus && skDPlusVar ? skDPlusVar : null;
let dCntVar = d.dCnt ? d.dCntLabel || autoDiceVarName(`S${rn}-${did}d数`) : !hasPerDiceCnt && skDCntVar ? skDCntVar : null;
let dPlusOp = d.dPlus ? d.dPlusOp : !hasPerDicePlus && skDPlusVar ? sk.dPlusOp : null;
const uniqueRefs = {};
["MT","DM","DT","MDT"].forEach((kind) => {
  const dieName = kind + "_" + (uniqueRank?.key || "") + "_D" + did;
  const skillName = kind + "_" + (uniqueRank?.key || "");
  if (resolvedFormulaNames.has(dieName)) uniqueRefs[kind] = dieName;
  else if (resolvedFormulaNames.has(skillName)) uniqueRefs[kind] = skillName;
});
const uniquePlusName = "DPLUS_" + (uniqueRank?.key || "") + "_D" + did;
const uniquePlusSkill = "DPLUS_" + (uniqueRank?.key || "");
const uniquePlusRef = resolvedFormulaNames.has(uniquePlusName) ? "{" + uniquePlusName + "}" : resolvedFormulaNames.has(uniquePlusSkill) ? "{" + uniquePlusSkill + "}" : "";
const uniqueCountName = "DCNT_" + (uniqueRank?.key || "") + "_D" + did;
const uniqueCountSkill = "DCNT_" + (uniqueRank?.key || "");
const uniqueCountRef = resolvedFormulaNames.has(uniqueCountName) ? "{" + uniqueCountName + "}" : resolvedFormulaNames.has(uniqueCountSkill) ? "{" + uniqueCountSkill + "}" : "";
if (uniquePlusRef) {
  const baseExpr = normalizeDiceVarExpr(dPlusVar);
  if (baseExpr) {
    const op = resolveDiceDPlusOp(dPlusVar, dPlusOp);
    dPlusVar = op === "minus" ? "(" + baseExpr + "-" + uniquePlusRef + ")" : "(" + baseExpr + "+" + uniquePlusRef + ")";
    dPlusOp = op;
  } else { dPlusVar = uniquePlusRef; dPlusOp = "plus"; }
}
if (uniqueCountRef) {
  const baseExpr = normalizeDiceVarExpr(dCntVar);
  dCntVar = baseExpr ? "(" + baseExpr + "+" + uniqueCountRef + ")" : uniqueCountRef;
}
const mahi = buildMahiFormula(roll, dval, "", dPlusVar, dCntVar, dPlusOp);
        if (isDefense) {
          const defLabel = useDiceIdx ? `${rn}-${did}` : `${rn}`;
          pushExecRows(execRows, mahi, defLabel, true, defenseFormula, isConditionalMatchable, uniqueRefs);
        } else {
          const label = useDiceIdx ? `${rn}-${did}` : `${rn}`;
          pushExecRows(execRows, mahi, label, false, defenseFormula, false, uniqueRefs);
        }
      });
      if (displayDice.length) headParts.push(displayDice.join("\\n"));
      L.push(headParts.join("\\n"));
      flushExecRows(L, execRows);
      L.push("");
    });
  }
  const hasDokaSupport = (p.supports || []).some((s) => (s.name || "").includes("E.G.O\u540C\u5316"));
  if (hasDokaSupport) {
    const dokaEgos = Object.entries(p.egoSlots || {}).filter(([, e]) => e && (e.sub_skills || []).length > 0);
    if (dokaEgos.length) {
      L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
      L.push("### \u25A0 \u540C\u5316\u30B9\u30AD\u30EB (E.G.O\u540C\u5316)");
      dokaEgos.forEach(([rank, e]) => {
        (e.sub_skills || []).forEach((sk, skIdx) => {
          const rn = String(sk.no ?? skIdx + 1);
          const rnk = `\u540C\u5316S${rn}`;
          const typ = sk.attr || "\u6253\u6483";
          const sin = sk.sin || "";
          const name = sanitizeInline(sk.name);
          const aoe = formatAoe(sk.aoe, sk.aoeCount);
          const eff = sk.effect || "";
          const isMatchableDefense = typ.startsWith("\u30DE\u30C3\u30C1\u53EF\u80FD");
          const isDefense = isMatchableDefense || typ === "\u9632\u5FA1" || typ === "\u56DE\u907F" || typ.includes("\u53CD\u6483");
          const defenseFormula = isMatchableDefense ? "MDT" : "DT";
          const isConditionalMatchable = !isMatchableDefense && isDefense
            && `${eff} ${(sk.dice || []).map((d) => d.effect || "").join(" ")}`.includes("マッチ可能");
          const headParts = [
            `\u3010\u540C\u5316\uFF5C${rank}\u3011${rnk}\uFF1A${name}`,
            `${typ}${sin ? "\uFF1A" + sin : ""}${aoe ? "\u3000\u5E83\u57DF\uFF1A" + aoe : ""}`
          ];
          const effBlk = buildLabeledBlock("\u52B9\u679C\uFF1A", eff, effectBullet);
          if (effBlk) headParts.push(effBlk);
          const displayDice = [];
          const execRows = [];
          const effectiveDiceCount = (sk.dice || []).filter((d) => d.roll || d.dval).length;
          const useDiceIdx = effectiveDiceCount > 1;
          (sk.dice || []).forEach((d, did0) => {
            const did = did0 + 1;
            const roll = sanitizeInline(d.roll);
            const dval = sanitizeInline(d.dval || "");
            if (!roll && !dval) return;
            displayDice.push(formatDiceEffectDisplay(roll, stripDiceIndexPrefix(d.effect), "\\n"));
            const mahi = buildMahiFormula(roll, dval, "", null, null);
            if (isDefense) {
              const defLabel = useDiceIdx ? `同化${rn}-${did}` : `同化${rn}`;
              pushExecRows(execRows, mahi, defLabel, true, defenseFormula, isConditionalMatchable);
            } else {
              const label = useDiceIdx ? `同化${rn}-${did}` : `同化${rn}`;
              pushExecRows(execRows, mahi, label, false);
            }
          });
          if (displayDice.length) headParts.push(displayDice.join("\\n"));
          L.push(redactEgoSanFromPalette(headParts.join("\\n")));
          flushExecRows(L, execRows, redactEgoSanFromPalette);
          L.push("");
        });
      });
    }
  }
  const egoEntries = Object.entries(p.egoSlots || {}).filter(([, v]) => v);
  let egoPaletteStart = -1;
  if (egoEntries.length) {
    egoPaletteStart = L.length;
    L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
    L.push("### \u25A0 E.G.O");
    egoEntries.forEach(([rank, e]) => {
      const kSk = e.kakusei || {};
      const sSk = e.shinshoku || {};
      const kLabel = kSk.kind === "影響" ? "覚醒影響" : "覚醒";
      const sLabel = sSk.kind === "影響" ? "侵蝕影響" : "侵蝕";
      const cost = sanitizeInline(e.resources || "");
      const nameBase = (e.name || "").replace(/^覚醒-|^侵蝕-/, "");
      if (kSk.effect || (kSk.dice || []).length) {
        // CCFOLIAではSANの操作候補を最優先で呼び出すため、E.G.OコストのSAN表記はパレットに出さない。
        // E.G.O名・資源コスト・効果・ダイスは残し、SANコストはE.G.O編集画面とメモで確認する。
        const kParts = [`\u3010\u899A\u9192\uFF5C${rank}\u3011${e.name || nameBase}`, cost ? `\u30B3\u30B9\u30C8\uFF1A${cost}` : ""];
        if (kSk.attr || kSk.sin || kSk.aoe) {
          kParts.push(`${kSk.attr || ""}${kSk.sin ? "\uFF1A" + kSk.sin : ""}${kSk.aoe ? "\u3000\u5E83\u57DF\uFF1A" + kSk.aoe : ""}`);
        }
        // PDF記述順: パッシブは覚醒効果より先に記載される
        if (e.passive_name) {
          const passBlk = buildLabeledBlock(`E.G.O\u30D1\u30C3\u30B7\u30D6\u3010${e.passive_name}\u3011\uFF1A`, e.passive_effect, effectBullet);
          if (passBlk) kParts.push(passBlk);
          if (e.passive_cond) kParts.push(`発動条件：${e.passive_cond}`);
        }
        const kEff = buildLabeledBlock("\u899A\u9192\u52B9\u679C\uFF1A", kSk.effect, effectBullet);
        if (kEff) kParts.push(kEff);
        const kDisplayDice = (kSk.dice || []).map((d) => formatDiceEffectDisplay(d.roll, stripDiceIndexPrefix(d.effect), "\\n")).filter(Boolean);
        if (kDisplayDice.length) kParts.push(kDisplayDice.join("\\n"));
        L.push(redactEgoSanFromPalette(kParts.join("\\n")));
        (kSk.dice || []).forEach((d, di) => {
          if (!d.roll) return;
          const mahi = buildMahiFormula(d.roll, "", "", null, null);
          const suf = (kSk.dice || []).length > 1 ? String(di + 1) : "";
          L.push(`${mahi}+{MT} \u899A\u9192\uFF5C${nameBase}\uFF1A\u30DE\u30C3\u30C1${suf}`);
          L.push(`${mahi}+{DM} \u899A\u9192\uFF5C${nameBase}\uFF1A\u30C0\u30E1\u30FC\u30B8${suf}`);
        });
      }
      // 覚醒の派生スキル（任意数）。表示順は親→派生の追加順。
      (kSk.derived || []).forEach((dk, di) => {
        if (!dk || (!dk.effect && !(dk.dice || []).length)) return;
        const label = `覚醒${di + 2}`;
        const parts = [`【${label}|${rank}】${dk.name || nameBase}`];
        if (cost) parts.push(`コスト：${cost}`);
        if (dk.attr || dk.sin || dk.aoe) {
          parts.push(`${dk.attr || ""}${dk.sin ? "：" + dk.sin : ""}${dk.aoe ? "　広域：" + dk.aoe : ""}`);
        }
        const eff = buildLabeledBlock("覚醒効果：", dk.effect, effectBullet);
        if (eff) parts.push(eff);
        const diceLines = (dk.dice || []).map((d) => formatDiceEffectDisplay(d.roll, stripDiceIndexPrefix(d.effect), "\\n")).filter(Boolean);
        if (diceLines.length) parts.push(diceLines.join("\\n"));
        L.push(redactEgoSanFromPalette(parts.join("\\n")));
        (dk.dice || []).forEach((d, i) => {
          if (!d.roll) return;
          const mahi = buildMahiFormula(d.roll, "", "", null, null);
          const suf = (dk.dice || []).length > 1 ? String(i + 1) : "";
          L.push(`${mahi}+{MT} ${label}\uFF5C${nameBase}\uFF1A\u30DE\u30C3\u30C1${suf}`);
          L.push(`${mahi}+{DM} ${label}\uFF5C${nameBase}\uFF1A\u30C0\u30E1\u30FC\u30B8${suf}`);
        });
      });
      if (sSk.effect || (sSk.dice || []).length) {
        const sParts = [`\u3010\u4FB5\u8755\uFF5C${rank}\u3011${nameBase}`, cost ? `\u30B3\u30B9\u30C8\uFF1A${cost}` : ""];
        if (sSk.attr || sSk.sin || sSk.aoe) {
          sParts.push(`${sSk.attr || ""}${sSk.sin ? "\uFF1A" + sSk.sin : ""}${sSk.aoe ? "\u3000\u5E83\u57DF\uFF1A" + sSk.aoe : ""}`);
        }
        const sBlk = buildLabeledBlock("\u4FB5\u8755\u52B9\u679C\uFF1A", sSk.effect, effectBullet);
        if (sBlk) sParts.push(sBlk);
        const sDisplayDice = (sSk.dice || []).map((d) => formatDiceEffectDisplay(d.roll, stripDiceIndexPrefix(d.effect), "\\n")).filter(Boolean);
        if (sDisplayDice.length) sParts.push(sDisplayDice.join("\\n"));
        L.push(redactEgoSanFromPalette(sParts.join("\\n")));
        (sSk.dice || []).forEach((d, di) => {
          if (!d.roll) return;
          const mahi = buildMahiFormula(d.roll, "", "", null, null);
          const suf = (sSk.dice || []).length > 1 ? String(di + 1) : "";
          L.push(`${mahi}+{MT} \u4FB5\u8755\uFF5C${nameBase}\uFF1A\u30DE\u30C3\u30C1${suf}`);
          L.push(`${mahi}+{DM} \u4FB5\u8755\uFF5C${nameBase}\uFF1A\u30C0\u30E1\u30FC\u30B8${suf}`);
        });
      }
      // 侵蝕の派生スキル（任意数）。
      (sSk.derived || []).forEach((dk, di) => {
        if (!dk || (!dk.effect && !(dk.dice || []).length)) return;
        const label = `侵蝕${di + 2}`;
        const parts = [`【${label}|${rank}】${dk.name || nameBase}`];
        if (cost) parts.push(`コスト：${cost}`);
        if (dk.attr || dk.sin || dk.aoe) {
          parts.push(`${dk.attr || ""}${dk.sin ? "：" + dk.sin : ""}${dk.aoe ? "　広域：" + dk.aoe : ""}`);
        }
        const eff = buildLabeledBlock("侵蝕効果：", dk.effect, effectBullet);
        if (eff) parts.push(eff);
        const diceLines = (dk.dice || []).map((d) => formatDiceEffectDisplay(d.roll, stripDiceIndexPrefix(d.effect), "\\n")).filter(Boolean);
        if (diceLines.length) parts.push(diceLines.join("\\n"));
        L.push(redactEgoSanFromPalette(parts.join("\\n")));
        (dk.dice || []).forEach((d, i) => {
          if (!d.roll) return;
          const mahi = buildMahiFormula(d.roll, "", "", null, null);
          const suf = (dk.dice || []).length > 1 ? String(i + 1) : "";
          L.push(`${mahi}+{MT} ${label}\uFF5C${nameBase}\uFF1A\u30DE\u30C3\u30C1${suf}`);
          L.push(`${mahi}+{DM} ${label}\uFF5C${nameBase}\uFF1A\u30C0\u30E1\u30FC\u30B8${suf}`);
        });
      });
      if (e.unique_buff) {
        const buffBlock = buildProseBlock("固有バフ：", e.unique_buff, effectBullet);
        L.push(redactEgoSanFromPalette(`E.G.O【${e.name}】\\n${buffBlock}`));
      }
      L.push("");
    });
  }
  L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
  L.push("### \u25A0 \u4EE3\u5165\u5F0F");
  // E.G.O名とダイス実行ラベルを含め、E.G.Oブロック内にSAN文字列を残さない。
  if (egoPaletteStart >= 0) {
    for (let i = egoPaletteStart; i < L.length; i++) L[i] = redactEgoSanFromPalette(L[i]);
  }
  const fmls = resolvedFormulas;
  fmls.forEach((f) => {
    L.push(`//${f.name}=${f.expr}`);
  });
  L.push("");
  const KW_LABELS = { "\u6307\u4EE4": "\u6307\u4EE4\u306E\u52A0\u8B77" };
  // 基本ルールPDFのバフ（303頁）→デバフ（306〜307頁）→中立バフ（310頁）の掲載順。
  // PDF外の弾丸と既存DBの指令は標準一覧の後ろへ安定して配置する。
  const KW_CANDIDATES = [...(window.LBT_PDF_KEYWORD_ORDER || ["\u30D1\u30EF\u30FC", "\u5FCD\u8010", "\u30AF\u30A4\u30C3\u30AF", "\u4FDD\u8B77", "\u5145\u96FB", "\u547C\u5438", "\u30C0\u30E1\u30FC\u30B8\u91CF\u5897\u52A0", "\u865A\u5F31", "\u6B66\u88C5\u89E3\u9664", "\u675F\u7E1B", "\u8106\u5F31", "\u706B\u50B7", "\u6C88\u6F5C", "\u51FA\u8840", "\u6050\u614C", "\u7834\u88C2", "\u632F\u52D5", "\u30C0\u30E1\u30FC\u30B8\u91CF\u6E1B\u5C11", "\u6BD2", "\u9EBB\u75FA", "\u30D0\u30EA\u30A2", "\u5F3E\u4E38"]), "\u6307\u4EE4"];
  const kwSet = /* @__PURE__ */ new Set();
  (p.uniqueBuffs || []).forEach((b) => {
    const n = (b.name || "").trim();
    // 対象へ付与する目印は自分のSTに存在しないため、増減コマンドの対象にしない。
    if (n && (b.place || "status") === "status" && !isForeignTargetBuff(b)) kwSet.add(n);
  });
  (p.customStatuses || []).forEach((c) => {
    const n = (c.label || "").trim();
    if (n && (c.place || "status") === "status") kwSet.add(n);
  });
  if (p.personaSrc && Array.isArray(p.personaSrc.keywords)) {
    p.personaSrc.keywords.forEach((k) => {
      const lbl = KW_LABELS[k] || k;
      if (KW_CANDIDATES.includes(k)) kwSet.add(lbl);
    });
  }
  // 空の追加パッシブはキーワード自動コマンドの走査対象から外す。
  // 名前も効果も無い行の状態語が :火傷+1 等のコマンドとして残ると、
  // 管理していないステータスを操作する行がパレットに混入する。
  const effectDump = [p.pas.always, p.pas.effect, ...personaExtraPassives(p).flatMap((entry) => [entry.always || "", entry.effect || ""]), ...(p.skills || []).map((s) => (s.effect || "") + (s.dice || []).map((d) => d.effect).join(" ")), p.spiritAlways, p.spiritMorale, p.spiritConfuse, ...(p.supports || []).map((s) => s.effect), ...(p.enhancements || []).map((e) => e.effect || "")].join(" ");
  KW_CANDIDATES.forEach((k) => {
    const lbl = KW_LABELS[k] || k;
    if (effectDump.includes(k) || effectDump.includes(lbl)) kwSet.add(lbl);
  });
  /* キーワードタグや本文一致で拾い直した名称にも、対象付与専用の値が混ざり得る。
     自分のSTに存在しない値の増減コマンドは常に無効なので、最後に一括で取り除く。 */
  (p.uniqueBuffs || []).forEach((b) => {
    if (isForeignTargetBuff(b)) kwSet.delete((b.name || "").trim());
  });
  const outputKeywordOrder = new Map(KW_CANDIDATES.map((keyword, index) => [KW_LABELS[keyword] || keyword, index]));
  const orderedKeywordLabels = [...kwSet].sort((a, b) => {
    const ia = outputKeywordOrder.has(a) ? outputKeywordOrder.get(a) : Number.MAX_SAFE_INTEGER;
    const ib = outputKeywordOrder.has(b) ? outputKeywordOrder.get(b) : Number.MAX_SAFE_INTEGER;
    return ia !== ib ? ia - ib : a.localeCompare(b, "ja");
  });
  const autoCmds = [];
  orderedKeywordLabels.forEach((lbl) => {
    if (lbl.endsWith("\u4FDD\u8B77")) return;
    autoCmds.push(`:${lbl}+1`);
    autoCmds.push(`:${lbl}-1`);
  });
  const manualCmd = (p.extraCmd || "").trim();
  if (autoCmds.length) {
    L.push("\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC\u30FC");
    L.push("### \u25A0 \u30D0\u30D5\u30FB\u30C7\u30D0\u30D5\u7BA1\u7406");
    autoCmds.forEach((c) => L.push(c));
    if (manualCmd) {
      L.push("");
      normalizeMultiline(manualCmd).split("\n").forEach((l) => L.push(l));
    }
  } else if (manualCmd) {
    L.push("───────────────");
    L.push("### \u25A0 \u8FFD\u52A0\u30B3\u30DE\u30F3\u30C9");
    normalizeMultiline(manualCmd).split("\n").forEach((l) => L.push(l));
  }
  // 標準出力では所持品を必ず最終カテゴリへ置く。プレビューで明示的に手動順を設定済みの場合は、
  // ui.previewSectionOrder が見出しを保持しているため、その順序が優先される。
  const paletteItems = getOwnedItemEntries(p).filter(({ entry }) => entry.palette !== false);
  if (paletteItems.length) {
    L.push("───────────────");
    L.push("### ■ 所持品");
    paletteItems.forEach(({ entry, item }) => {
      L.push(`【所持品】${item.name} ×${entry.quantity}`);
      const itemEffect = buildLabeledBlock("効果：", item.palette || item.effect, effectBullet);
      if (itemEffect) L.push(itemEffect);
      L.push("");
    });
  }
  const filtered = [];
  let prevEmpty = false;
  for (const line of L) {
    const isEmpty = line === "";
    if (isEmpty && prevEmpty) continue;
    filtered.push(line);
    prevEmpty = isEmpty;
  }
  while (filtered.length && filtered[filtered.length - 1] === "") filtered.pop();
  return filtered.join("\n");
}
function getCurrentPersonaSyncState(state) {
  const entry = (state?.roster?.personas || []).find((persona) => persona.mode === state?.personaMode && String(persona.no) === String(state?.personaNo));
  const rawSyncRank = String(entry?.syncRank || "");
  return { syncRank: ["0", "00", "000"].includes(rawSyncRank) ? rawSyncRank : null, syncMax: entry?.syncMax === true };
}
function formatPersonaDisplayName(state) {
  const name = String(state?.personaSrc?.name || "");
  return getCurrentPersonaSyncState(state).syncMax && !/\s*\[MAX\]\s*$/i.test(name) ? `${name} [MAX]` : name;
}
function getOwnedItemEntries(state) {
  const records = [
    ...(Array.isArray(window.DB?.items) ? window.DB.items : []),
    ...(Array.isArray(window.DB?.specialItems) ? window.DB.specialItems : []),
    ...(Array.isArray(state?.customItems) ? state.customItems : [])
  ];
  const byId = new Map(records.map((item) => [String(item.id), item]));
  return (state?.inventory || []).map((entry) => ({ entry, item: byId.get(String(entry?.itemId)) })).filter(({ item }) => !!item);
}
function buildMemo(state) {
  const p = stateWithVisibleSupports(state);
  const L = [];
  L.push(`\u3010PC\u3011${p.charName || "\u30AD\u30E3\u30E9\u30AF\u30BF\u30FC"}${p.plName ? `\u3000\u3010PL\u3011${p.plName}` : ""}`);
  L.push("");
  L.push("\u3010\u30B9\u30C6\u30FC\u30BF\u30B9\u3011");
  if (p.personaSrc) L.push(`\u4EBA\u683C\uFF1A${formatPersonaDisplayName(p)}`);
  if (p.shareOptions?.showSyncRankInOutput === true) {
    const personaSync = getCurrentPersonaSyncState(p);
    if (p.personaSrc && personaSync.syncRank) L.push(`\u540C\u671F\u30E9\u30F3\u30AF\uFF1A${personaSync.syncRank}`);
  }
  const _eb = computeEnhancementBonuses(p);
  const _hpV = p.hp === "" || p.hp == null ? "?" : String((parseInt(p.hp, 10) || 0) + _eb.hp);
  const _sanV = p.san === "" || p.san == null ? "?" : String((parseInt(p.san, 10) || 0) + _eb.san);
  L.push(`HP\uFF1A${_hpV}   SAN\uFF1A${_sanV}   \u901F\u5EA6\uFF1A${p.speed || "?"}${p.bullets && p.bullets !== "\xD7" ? `   \u5F3E\u4E38\uFF1A${p.bullets}` : ""}`);
  /* 士気低下ラインはSAN最大値の25%（基本ルールPDF 39頁）から決まる常用の閾値なので、
     参照元のSANと同じ場所で確認できるようにMEMOへも出力する。 */
  if (_sanV !== "?") L.push(`\u58EB\u6C17\u4F4E\u4E0B\u30E9\u30A4\u30F3\uFF1A${computeMoraleLine(p, parseInt(_sanV, 10))}`);
  L.push(`\u65AC\u6483\uFF1A${p.resS}   \u8CAB\u901A\uFF1A${p.resP}   \u6253\u6483\uFF1A${p.resB}`);
  if (p.spirit) {
    L.push(`\u7CBE\u795E\uFF1A${p.spirit}`);
    if (p.spiritAlways) L.push(`\u3000\u5E38\u6642\uFF1A${p.spiritAlways.trim()}`);
    if (p.spiritMorale && p.spiritMorale !== "\u306A\u3057") L.push(`\u3000\u58EB\u6C17\u4F4E\u4E0B\uFF1A${p.spiritMorale.trim()}`);
    if (p.spiritConfuse) L.push(`\u3000\u6DF7\u4E71\uFF1A${p.spiritConfuse.trim()}`);
  }
  L.push("");
  const memoExtras = personaExtraPassives(p);
  if (p.pas.name || memoExtras.length) {
    L.push("\u25A0 \u4EBA\u683C\u30D1\u30C3\u30B7\u30D6");
    if (p.pas.name) {
      L.push(`\u3000${p.pas.name}\uFF08${p.pas.cond || "\u5E38\u6642"}\uFF09`);
      pushMemoEffect(L, "\u5E38\u6642\uFF1A", p.pas.always);
      pushMemoEffect(L, "\u52B9\u679C\uFF1A", p.pas.effect);
    }
    memoExtras.forEach((extra) => {
      L.push(`\u3000${extra.name}\uFF08${extra.cond || ""}\uFF09`);
      pushMemoEffect(L, "\u5E38\u6642\uFF1A", extra.always);
      pushMemoEffect(L, "\u52B9\u679C\uFF1A", extra.effect);
    });
    L.push("");
  }
  if (p.supports.length) {
    L.push("\u25A0 \u30B5\u30DD\u30FC\u30C8\u30D1\u30C3\u30B7\u30D6");
    p.supports.forEach((s, i) => {
      L.push(`\u3000${i + 1}. ${s.name}\uFF08${s.cond || ""}\uFF09  LP${s.lp || ""}`);
      const isAlways = /\u5E38\u6642|\u5E38\u99D0/.test(s.cond || "");
      pushMemoEffect(L, isAlways ? "\u5E38\u6642\u52B9\u679C\uFF1A" : "\u52B9\u679C\uFF1A", s.effect);
    });
    L.push("");
  }
  if (p.deathSupport && (p.deathSupport.name || p.deathSupport.effect)) {
    L.push("\u25A0 \u6B7B\u4EA1\u5F8C\u5C02\u7528\u30B5\u30DD\u30FC\u30C8\u30D1\u30C3\u30B7\u30D6");
    const ds = p.deathSupport;
    // 原典の死亡後パッシブはLP（精神コスト）を持たない。値のない「LP」だけが
    // 浮くのを防ぎ、LPを持つ自作レコードのときだけ表示する。
    L.push(`\u3000${ds.name || ""}\uFF08${ds.cond || ""}\uFF09${ds.lp ? `  LP${ds.lp}` : ""}`);
    pushMemoEffect(L, "\u52B9\u679C\uFF1A", ds.effect);
    L.push("");
  }
  if ((p.uniqueBuffs || []).length) {
    L.push("■ 固有バフ・ステータス");
    p.uniqueBuffs.forEach((b) => {
      // MEMOの固有一覧はルールブック/草案インポートと同じ見出し形式にする。
      // 初期値0は標準表記から省き、DB拡張値だけを必要時に明示する。
      const foreignTarget = isForeignTargetBuff(b);
      const hasMax = b.max !== void 0 && b.max !== null && b.max !== "";
      const initial = Number(b.initial ?? 0);
      const initialMeta = !foreignTarget && Number.isFinite(initial) && initial !== 0 ? ` 初期${initial}` : "";
      const placeMeta = b.place === "params" ? " パラメータ側" : b.place === "none" ? " 登録先なし" : "";
      const targetMeta = foreignTarget ? " 対象に付与" : "";
      const head = `　[${b.name}]${hasMax ? ` 最大${b.max}` : ""} ${b.type || "固有バフ"}${initialMeta}${placeMeta}${targetMeta}`;
      L.push(head);
      if (b.desc) pushMemoEffect(L, "", b.desc);
    });
    L.push("");
  }
  if ((p.enhancements || []).length) {
    L.push("■ 特殊強化");
    p.enhancements.forEach((e) => L.push(`　・${e.name}（欠片${e.shards || "-"}）：${e.effect || ""}`));
    L.push("");
  }
  const egoEntries = Object.entries(p.egoSlots || {}).filter(([, v]) => v);
  if (egoEntries.length) {
    L.push("\u25A0 \u88C5\u5099E.G.O");
    egoEntries.forEach(([rank, e]) => {
      // T17: E.G.O名称は「：」を含むため「ランク：名称」表記は使わず、
      // 【ランク】『名称』の括弧構造でメタデータと名称を分離する（名称文字列は不変）。
      const parts = [`\u3010${rank}\u3011\u300E${e.name}\u300F`];
      if (e.resources) parts.push(e.resources);
      if (e.san_cost) parts.push(`SAN-${e.san_cost}`);
      L.push(`\u3000${parts.join("\u3000")}`);
    });
    L.push("");
  }
  const memoItems = getOwnedItemEntries(p).filter(({ entry }) => entry.memo !== false);
  if (memoItems.length) {
    L.push("■ 所持品");
    memoItems.forEach(({ entry, item }) => L.push(`　・${item.name} ×${entry.quantity}${item.effect ? `：${item.effect}` : ""}`));
    L.push("");
  }
  const filtered = [];
  let prevEmpty = false;
  for (const line of L) {
    const isEmpty = line === "";
    if (isEmpty && prevEmpty) continue;
    filtered.push(line);
    prevEmpty = isEmpty;
  }
  while (filtered.length && filtered[filtered.length - 1] === "") filtered.pop();
  return filtered.join("\n");
}
function computeEnhancementBonuses(state) {
  const bonus = { hp: 0, san: 0 };
  const list = getActiveEnhancements(state);
  for (const e of list) {
    // 原典の強化本文には「人格のSANを５上昇させる。」のように全角数字が使われる。
    // ASCII `\d` は全角に一致しないため、数値抽出の前に半角へ正規化する。
    const t = String(e.effect || "").replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    let m;
    const reHp = /HPを(\d+)上昇/g;
    while ((m = reHp.exec(t)) !== null) bonus.hp += parseInt(m[1], 10);
    const reSan = /SANを(\d+)上昇/g;
    while ((m = reSan.exec(t)) !== null) bonus.san += parseInt(m[1], 10);
    const reHpP = /HP\+(\d+)/g;
    while ((m = reHpP.exec(t)) !== null) bonus.hp += parseInt(m[1], 10);
    const reSanP = /SAN\+(\d+)/g;
    while ((m = reSanP.exec(t)) !== null) bonus.san += parseInt(m[1], 10);
  }
  return bonus;
}
window.computeEnhancementBonuses = computeEnhancementBonuses;

// T15: D値/D数変動で生成される変数ラベルを buildPalette と同一規則で収集する。
// UI表示とJSON出力の単一情報源とし、解釈の二重化を防ぐ。
function collectSkillDiceVars(state) {
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  (state.skills || []).forEach((sk, skIdx) => {
    const rnk = sk.rank || `\u30B9\u30AD\u30EB${skIdx}`;
    const rn = String(rnk).replace("\u30B9\u30AD\u30EB", "") || String(skIdx);
    const auto = detectSkillDiceVariance(sk);
    const hasPerDicePlus = (sk.dice || []).some((d) => d.dPlus);
    const hasPerDiceCnt = (sk.dice || []).some((d) => d.dCnt);
    const skDPlusVar = !hasPerDicePlus && auto.dPlus ? sk.dPlusLabel || autoDiceVarName(`S${rn}d\u5024`) : null;
    const skDCntVar = !hasPerDiceCnt && auto.dCnt ? sk.dCntLabel || autoDiceVarName(`S${rn}d\u6570`) : null;
    const skDPlusLabel = diceVarStatusLabel(skDPlusVar);
    const skDCntLabel = diceVarStatusLabel(skDCntVar);
    if (skDPlusLabel && !seen.has(skDPlusLabel)) { seen.add(skDPlusLabel); out.push({ label: skDPlusLabel, place: sk.dVarPlace || "status" }); }
    if (skDCntLabel && !seen.has(skDCntLabel)) { seen.add(skDCntLabel); out.push({ label: skDCntLabel, place: sk.dVarPlace || "status" }); }
    (sk.dice || []).forEach((d, did0) => {
      const did = did0 + 1;
      if (d.dPlus) {
        const l = d.dPlusLabel || autoDiceVarName(`S${rn}-${did}d値`);
        const label = diceVarStatusLabel(l);
        if (label && !seen.has(label)) { seen.add(label); out.push({ label, place: sk.dVarPlace || "status" }); }
      }
      if (d.dCnt) {
        const l = d.dCntLabel || autoDiceVarName(`S${rn}-${did}d数`);
        const label = diceVarStatusLabel(l);
        if (label && !seen.has(label)) { seen.add(label); out.push({ label, place: sk.dVarPlace || "status" }); }
      }
    });
  });
  if (hasActiveSkillDiscard(state) && !seen.has("捨てた枚数")) {
    seen.add("捨てた枚数");
    out.push({ label: "捨てた枚数", place: "status", initial: 0, max: 4, source: "戦術選択" });
  }
  return out;
}
window.LBT_collectSkillDiceVars = collectSkillDiceVars;

// T18/T19: テキストを見出しセクションへ分割する（LivePreview と共有する単一情報源）。
// メモは「■ X」「【X】」、パレットは「### ■ X」見出しを区切りとする。
function splitOutputSections(text) {
  if (!text) return [];
  const lines = String(text).split("\n");
  const sections = [];
  let cur = null;
  const SEP_RE = /^\u30FC{5,}$/;
  const HEAD_RE = /^(?:###\s*\u25A0?\s*(.+?)\s*$|\u3010(.+?)\u3011\s*$|\u25A0\s*(.+?)\s*$)/;
  for (const raw of lines) {
    if (SEP_RE.test(raw.trim())) continue;
    const m = raw.match(HEAD_RE);
    if (m) {
      if (cur) sections.push(cur);
      cur = { title: m[1] || m[2] || m[3] || "", body: [] };
      continue;
    }
    if (!cur) cur = { title: "", body: [] };
    cur.body.push(raw);
  }
  if (cur) sections.push(cur);
  return sections.filter((s) => s.title || s.body.some((l) => l.trim()));
}
// 除外タイトル集合に基づきセクションを落として再結合する。
function filterOutputSections(text, excluded) {
  if (!excluded || !Object.keys(excluded).length) return text;
  const secs = splitOutputSections(text);
  return secs.filter((s) => !s.title || !excluded[s.title])
    .map((s) => (s.title ? "\u25A0 " + s.title + "\n" : "") + s.body.join("\n"))
    .join("\n");
}
window.LBT_splitOutputSections = splitOutputSections;
function buildCcfoliaJSON(state, opts) {
  const p = stateWithVisibleSupports(state);
  const charName = p.charName || "\u30AD\u30E3\u30E9\u30AF\u30BF\u30FC";
  const plName = p.plName || "";
  const color = p.color || "#c8a84b";
  const initiative = Number.isFinite(Number(p.initiative)) ? Number(p.initiative) : 0;
  const _enhBonus = computeEnhancementBonuses(p);
  const hp = (p.hp === "" || p.hp == null ? 100 : parseInt(p.hp, 10)) + _enhBonus.hp;
  const san = (p.san === "" || p.san == null ? 50 : parseInt(p.san, 10)) + _enhBonus.san;
  const morale = computeMoraleLine(p, san);
  const { atkModLabel, hasVigor, hasDefMod } = detectMTMods(p);
  const normalizeLabel = (label) => window.LBT_normalizeStatusLabel ? window.LBT_normalizeStatusLabel(label) : String(label || "").trim().replace(/クイック0$/g, "").replace(/バリア0$/g, "").trim();
  // 設定画面とJSON出力は必ず同じ根拠集合を使う。バリアだけの特例は持たない。
  const managedEntries = window.LBT_getStateSelfManagedStatusEntries ? window.LBT_getStateSelfManagedStatusEntries(p) : [];
  const managedByLabel = new Map(managedEntries.map((entry) => [normalizeLabel(entry.label), entry]));
  const baseList = p.defaultStatuses || DEFAULT_STATUS_LIST;
  const status = [];
  const statusByLabel = new Map();
  baseList.forEach((f) => {
    const label = normalizeLabel(f.label);
    const isAutoManaged = f.source === "self_status" || f.auto === true;
    if (!label || (isAutoManaged && !managedByLabel.has(label)) || (label === "バリア" && !managedByLabel.has("バリア")) || statusByLabel.has(label)) return;
    if (label === "HP") { status.push({ label, value: hp, max: hp }); statusByLabel.set(label, status[status.length - 1]); return; }
    if (label === "SAN") { status.push({ label, value: san, max: san }); statusByLabel.set(label, status[status.length - 1]); return; }
    let max = f.max;
    if (max === "hp") max = hp;
    if (max === "san") max = san;
    if (typeof max === "string") max = parseInt(max) || 10;
    const item = { label, value: f.initial ?? 0, max };
    status.push(item);
    statusByLabel.set(label, item);
  });
  const DEF_ST = new Set(statusByLabel.keys());
  // サポートパッシブ・強化由来の補正（打撃/斬撃/貫通補正、守備威力、闘志）は
  // CCFOLIAでは数値を管理するSTではなく、代入式から参照するラベルとしてのみ出力する。
  // 自動検出: 人格が自分で管理する状態異常（紅炎殺の火傷など）をデフォルトステータスへ常に統合する。
  // defaultStatuses未設定（工場出荷状態）でも JSON 出力へ反映されるよう、ここで最終統合する。
  // DB指定または自己付与の文面根拠がある状態だけを最終統合する。
  // defaultStatuses未設定でも、設定画面と同じ上限値でJSONへ出力される。
  managedEntries.forEach((entry) => {
    const label = normalizeLabel(entry.label);
    if (!label || DEF_ST.has(label)) return;
    /* 初期付与（舞台開始時にN得る／弾丸＝bullets等）が検出されている場合は初期値を反映する */
    status.push({ label, value: entry.initial ?? 0, max: entry.max ?? 99 });
    statusByLabel.set(label, status[status.length - 1]);
    DEF_ST.add(label);
  });
  const UB_ST = /* @__PURE__ */ new Set();
  (p.uniqueBuffs || []).forEach((b) => {
    const label = normalizeLabel(b.name);
    /* 中立バフでも数値管理が必要なもの（max>0、またはdescに数値参照がある）はstatusへ反映する。
       従来の一律除外では「12区産燃料」「過熱燃料」等の資源管理バフが落ちていた。 */
    const _ubMax = parseInt(b.max, 10);
    const _ubHasNumeric = (!isNaN(_ubMax) && _ubMax > 0) || /(?:\u6570\u5024|\u6570)(?:[/\u00F7]|\u304C\d|\u3092\d*\u6D88\u8CBB)/.test(b.desc || "");
    if (!label || (b.place || "status") !== "status") return;
    // 対象へ付与する目印は自分の管理値ではないため、STへ登録しない。
    if (isForeignTargetBuff(b)) return;
    if (b.type === "中立バフ" && !_ubHasNumeric) return;
    const canonical = statusByLabel.get(label);
    // 固有値は同名デフォルト項目へ統合し、JSON側で二重登録しない。
    if (canonical) {
      if (b.initial !== void 0 && b.initial !== "") canonical.value = b.initial;
      if (b.max !== void 0 && b.max !== "") canonical.max = b.max;
      return;
    }
    if (UB_ST.has(label)) return;
    UB_ST.add(label);
    const item = { label, value: b.initial ?? 0, max: b.max ?? 10 };
    status.push(item);
    statusByLabel.set(label, item);
  });
  (p.customStatuses || []).forEach((c) => {
    const label = normalizeLabel(c.label);
    if (!label || (c.place || "status") !== "status") return;
    if (statusByLabel.has(label) || UB_ST.has(label)) return;
    const item = { label, value: c.initial ?? 0, max: c.max ?? 10 };
    status.push(item);
    statusByLabel.set(label, item);
  });
  // T15: D値/D数の可変変数を JSON へ伝播（place=status → ST、place=params → ラベル、none → 出力しない）
  collectSkillDiceVars(p).forEach((v) => {
    if (!v.label || v.place === "none") return;
    if (v.place !== "status") return;
    const label = normalizeLabel(v.label);
    if (!label || statusByLabel.has(label) || UB_ST.has(label)) return;
    UB_ST.add(label);
    const item = { label, value: v.initial ?? 0, max: v.max ?? 99 };
    status.push(item);
    statusByLabel.set(label, item);
  });
  // V05: 全体ソート整形 — ui.statusOrder（ラベル配列）があれば status をその順に並べ替える。
  // 指定のない項目は末尾に既存順で残す（デフォルト→固有→カスタム→変数）。
  const _stOrder = (p.ui && p.ui.statusOrder) || (state.ui && state.ui.statusOrder) || null;
  if (Array.isArray(_stOrder) && _stOrder.length) {
    const _rank = new Map(_stOrder.map((lb, i) => [lb, i]));
    status.sort((a, b) => {
      const ra = _rank.has(a.label) ? _rank.get(a.label) : 1e9;
      const rb = _rank.has(b.label) ? _rank.get(b.label) : 1e9;
      return ra - rb;
    });
  }
  // CCFOLIAのparams.valueは文字列として扱う。同名ラベルを重複出力すると参照先が曖昧に
  // なるため、数値補正は一つのparamsへ合算してから出力する。
  const params = [];
  const paramsByLabel = new Map();
  const addParam = (rawLabel, rawValue) => {
    const label = normalizeLabel(rawLabel);
    if (!label) return;
    const value = rawValue === void 0 || rawValue === null || rawValue === "" ? "" : String(rawValue);
    const existing = paramsByLabel.get(label);
    if (!existing) {
      const item = { label, value };
      params.push(item);
      paramsByLabel.set(label, item);
      return;
    }
    const existingNumber = Number(existing.value);
    const incomingNumber = Number(value);
    const bothNumeric = existing.value.trim() !== "" && value.trim() !== "" && Number.isFinite(existingNumber) && Number.isFinite(incomingNumber);
    if (bothNumeric) existing.value = String(existingNumber + incomingNumber);
    else if (existing.value === "" && value !== "") existing.value = value;
  };
  addParam("\u58EB\u6C17\u4F4E\u4E0B\u30E9\u30A4\u30F3", morale);
  if (atkModLabel) addParam(atkModLabel, 1);
  if (hasVigor) addParam("\u95D8\u5FD7", 1);
  if (hasDefMod) addParam("\u5B88\u5099\u5A01\u529B", 1);
  (p.uniqueBuffs || []).forEach((b) => {
    const label = normalizeLabel(b.name);
    if (!label || (b.place || "status") !== "params") return;
    // 対象へ付与する目印は自分の参照値ではないため、ラベルにも出さない。
    if (isForeignTargetBuff(b)) return;
    // 人格固有の補正ラベルも、DBで定義した初期値をparamsへ引き継ぐ。
    // これにより「斬撃補正: 2」のような常時補正をstatusへ誤配置せず参照できる。
    addParam(label, b.initial);
  });
  (p.customStatuses || []).forEach((c) => {
    const label = normalizeLabel(c.label);
    if (!label || (c.place || "status") !== "params") return;
    addParam(label, c.initial);
  });
  collectSkillDiceVars(p).forEach((v) => {
    if (!v.label || v.place !== "params") return;
    addParam(v.label, "");
  });
  /* 組込式のDTは「進むべき守備」を取得したときだけ{守備威力}を参照する。
     強化が無いキャラクターに定義のないラベルを抱えさせない。
     hasDefMod は detectMTMods が返し、resolveFormulas が後段で足す。
     残る未解決ラベルは値0として補完し、式が必ず評価できる状態にする。 */
  const outputFormulas = resolveFormulas(p);
  const formulaNames = new Set(outputFormulas.map((formula) => normalizeLabel(formula.name)));
  outputFormulas.forEach((formula) => {
    (String(formula.expr || "").match(/\{[^{}]+\}/g) || []).forEach((token) => {
      const label = normalizeLabel(token.slice(1, -1));
      // 式名（MT/DM等）同士の参照と、既にST・ラベルで管理済みの項目は補完しない。
      if (!label || statusByLabel.has(label) || paramsByLabel.has(label) || formulaNames.has(label)) return;
      addParam(label, 0);
    });
  });
  // T18/T19: プレビューの項目別チェック（outputExclude）を JSON の memo/commands へ直接反映する。
  // 「表示＝出力」と混同しないよう、除外された項目は JSON からのみ除く。
  const excl = p.outputExclude || {};
  const commands = filterOutputSections(opts?.palette ?? buildPalette(state), excl.palette);
  const memo = filterOutputSections(opts?.memo ?? buildMemo(state), excl.memo);
  const imgs = normalizeImageUrls(p.imgUrls);
  const imgFields = imgs.length ? {
    iconUrl: imgs[0],
    faces: imgs.map((u, i) => ({ iconUrl: u, label: i === 0 ? charName : `${charName} \u5DEE\u5206${i}` })),
    externalUrl: imgs[0]
  } : {};
  const obj = {
    kind: "character",
    data: {
      name: charName,
      playerName: plName,
      color,
      initiative,
      status,
      params,
      commands,
      memo,
      ...imgFields
    }
  };
  return obj;
}
function buildShareSheetHTML(state) {
  const p = stateWithVisibleSupports(state);
  const personaSync = getCurrentPersonaSyncState(p);
  const personaName = formatPersonaDisplayName(p);
  const showSyncRank = p.shareOptions?.showSyncRank !== false;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  // 外部HTMLホストへ発行したページは、Discord等のクローラーが実行前のheadだけを読む。
  // そのため、ページごとに確定した文言をここでOGPタグへ埋め込む。
  const clipShareMeta = (text, max = 56) => {
    const chars = Array.from(String(text || "").trim());
    return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : chars.join("");
  };
  const sharedPersonaName = p.personaSrc ? clipShareMeta(personaName) : "";
  const sharedAffiliation = p.personaSrc?.affiliation ? clipShareMeta(p.personaSrc.affiliation, 32) : "";
  const sharedPcName = clipShareMeta(p.charName || "PC", 36);
  // メモは共有トークンに含めず、シート内容から作ったローカルキーで端末内にだけ保存する。
  const noteIdentity = JSON.stringify({
    charName: p.charName || "", plName: p.plName || "", personaMode: p.personaMode || "",
    personaNo: p.personaNo ?? "", personaSrc: p.personaSrc || null,
    hp: p.hp ?? "", san: p.san ?? "", speed: p.speed ?? "", bullets: p.bullets ?? "",
    skills: p.skills || [], supports: p.supports || [], deathSupport: p.deathSupport || null,
    egoSlots: p.egoSlots || {}, enhancements: p.enhancements || [], spirit: p.spirit || "",
    pas: p.pas || null, extraPassives: p.extraPassives || [], inventory: p.inventory || []
  });
  let noteHash = 2166136261;
  for (let i = 0; i < noteIdentity.length; i++) {
    noteHash ^= noteIdentity.charCodeAt(i);
    noteHash = Math.imul(noteHash, 16777619);
  }
  const shareNoteKey = "lbt-share-note-v1-" + (noteHash >>> 0).toString(16);
  const shareEnhancements = computeEnhancementBonuses(p);
  // 公式人格の基礎値は現行DBを優先し、カスタム人格は personaSrc を使う。
  // stateに明示された編集値はどちらの場合も最優先。OGP preview の解決順と揃える。
  const sharePersonaMode = String(p.personaMode || p.personaRef?.mode || "");
  const sharePersonaNo = p.personaNo ?? p.personaRef?.no;
  const shareOfficialRows = sharePersonaMode === "t" ? window.DB?.tokui_personas
    : sharePersonaMode === "n" ? window.DB?.normal_personas : null;
  const shareOfficialPersona = Array.isArray(shareOfficialRows)
    ? shareOfficialRows.find((entry) => String(entry?.no) === String(sharePersonaNo)) || null
    : null;
  const shareStatusBase = (field) => {
    const candidates = shareOfficialPersona
      ? [p[field], shareOfficialPersona[field]]
      : [p[field], p.personaSrc?.[field]];
    return candidates.find((value) => value !== "" && value !== null && value !== undefined);
  };
  const shareHpBase = shareStatusBase("hp");
  const shareSanBase = shareStatusBase("san");
  const shareHp = shareHpBase === undefined ? "—" : String((parseInt(String(shareHpBase), 10) || 0) + shareEnhancements.hp);
  const shareSan = shareSanBase === undefined ? "—" : String((parseInt(String(shareSanBase), 10) || 0) + shareEnhancements.san);
  const syncLabel = p.personaSrc && showSyncRank && personaSync.syncRank ? `・同期${personaSync.syncRank}${personaSync.syncMax ? " MAX" : ""}` : "";
  // 人格データがある共有では、Discordの小さなタイトル枠で最初に人格名を読めることを最優先する。
  const shareTitle = sharedPersonaName ? `【人格】${sharedPersonaName}｜LBT` : `${sharedPcName}｜LIMBUS BUILD TERMINAL キャラクターシート`;
  const affiliationLabel = sharedAffiliation ? `所属：${sharedAffiliation}` : "";
  const shareDescription = sharedPersonaName
    ? `共有人格プリセット：${sharedPersonaName}${affiliationLabel ? ` / ${affiliationLabel}` : ""}${syncLabel}。PC ${sharedPcName} / HP ${shareHp} / SAN ${shareSan} / 速度 ${p.speed || "—"}。CCFOLIA用キャラクターシート`
    : `LIMBUS BUILD TERMINALで作成されたキャラクターシート。HP ${shareHp} / SAN ${shareSan} / 速度 ${p.speed || "—"}。CCFOLIA用TRPGキャラクターシート`;
  // Base infoで設定した共有画像は自己完結HTMLでは直接OGPメタにも使える。
  // 静的share.htmlのDiscordカードはサーバー側動的headが必要なため、既定カードを維持する。
  const embeddedShareImage = /^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(String(p.shareImageData || "")) && String(p.shareImageData).length <= 48000 ? String(p.shareImageData) : "";
  const shareImage = embeddedShareImage || "https://lbtstudio.github.io/LIMBUS_BUILD_TERMINAL/assets/lbt-share-card.png";
  const shareImageType = embeddedShareImage.startsWith("data:image/webp") ? "image/webp"
    : embeddedShareImage.startsWith("data:image/jpeg") ? "image/jpeg" : "image/png";
  const shareVisualHTML = embeddedShareImage ? `<figure class="share-visual"><img src="${embeddedShareImage}" alt="${esc(p.charName || "共有シート画像")}"><figcaption>SHARE IMAGE / 共有シート画像</figcaption></figure>` : "";
  /* 共有シートは段落分割器を通さない項目（固有バフ・所持品）があるため、
     ここでも区切りハイフンを外して他の出力と揃える。 */
  const nl = (s) => esc(String(s ?? "").split("\n").map(stripSeparatorDashes).join("\n")).replace(/\n/g, "<br>");
  const fmt = (t) => {
    if (!t) return "";
    const normalized = formatEffectLines(t);
    return esc(normalized).replace(/(【[^】]+】)/g, '<br><b class="tim">$1</b> ').replace(/(◆[^\n]+)/g, '<br><b class="tim">$1</b> ').replace(/^<br>/, "").replace(/\n/g, "<br>");
  };
  const eqEgos = ["ZAYIN", "TETH", "HE", "WAW", "ALEPH"].map((rk) => p.egoSlots[rk] ? { ...p.egoSlots[rk], _rank: rk } : null).filter(Boolean);
  const diceHTML = (dice) => (dice || []).map((d, i) => `
    <div class="dice-row">
      <span class="dice-idx">${i + 1}</span>
      <span class="dice-roll">${esc(d.roll || "-")}</span>
      <span class="dice-eff">${nl(d.effect || "")}</span>
    </div>
  `).join("");
  const tacticalScopeBadges = (sk) => {
    const source = `${sk.name || ""}\n${sk.effect || ""}\n${sk.type || ""}`;
    const isBarrage = /広域乱射|乱射/.test(source);
    const isArea = Boolean(sk.aoe) || Number(sk.aoeCount || 0) > 1 || /広域|対象\s*\d+\s*体/.test(source);
    return `<span class="scope-tag ${isArea ? "scope-area" : "scope-single"}">${isArea ? "広域" : "通常"}</span>${isBarrage ? '<span class="scope-tag scope-barrage">乱射</span>' : ""}`;
  };
  const skillsHTML = p.skills.length ? `
    <section class="sec"><h2>TACTICAL SKILLS / \u6226\u8853\u30B9\u30AD\u30EB</h2>
      <div class="grid-skills">
        ${p.skills.map((sk) => `
          <article class="skl" data-sin="${esc(sk.sin)}">
            <div class="skl-h">
              <span class="skl-rank">${esc(sk.rank || "")}</span>
              <span class="skl-name">${esc(sk.name || "")}</span>
            </div>
            <div class="skl-meta">${sk.type ? `<span class="attr-tag">${esc(sk.type)}</span>` : ""}${sk.sin ? `<b class="sin-tag" data-sin="${esc(sk.sin)}">${esc(sk.sin)}</b>` : ""}${tacticalScopeBadges(sk)}${sk.aoe ? `<span class="aoe-tag">${esc(formatAoe(sk.aoe, sk.aoeCount))}</span>` : ""}</div>
            ${sk.effect ? `<div class="skl-e">${fmt(sk.effect)}</div>` : ""}
            ${(sk.dice || []).length ? `<div class="dice-title">DICE / \u30C0\u30A4\u30B9</div><div class="dice-block">${diceHTML(sk.dice)}</div>` : ""}
          </article>
        `).join("")}
      </div>
    </section>` : "";
  const joinedEffectHTML = (always, effect) => {
    const parts = [];
    if (always) parts.push(`<b class="eff-label">常時:</b> ${fmt(always)}`);
    if (effect) parts.push(`<b class="eff-label">効果:</b> ${fmt(effect)}`);
    return parts.length ? `<div class="eff eff-joined">${parts.join('<span class="eff-sep"> / </span>')}</div>` : "";
  };
  const deathSpp = p.deathSupport && (p.deathSupport.name || p.deathSupport.effect) ? `
        <div class="spp is-death">
          <div class="spp-h"><b>${esc(p.deathSupport.name)}</b><span class="cond death">\u6B7B\u4EA1\u5F8C\u5C02\u7528</span>${p.deathSupport.lp ? `<span class="cond lp">LP${esc(p.deathSupport.lp)}</span>` : ""}${p.deathSupport.cond ? `<span class="cond">${esc(p.deathSupport.cond)}</span>` : ""}</div>
          ${joinedEffectHTML(p.deathSupport.always || p.deathSupport.always_effect, p.deathSupport.effect)}
        </div>` : "";
  const supportHTML = p.supports.length || deathSpp ? `
    <section class="sec"><details class="fold"><summary><h2>SUPPORT PASSIVES / \u30B5\u30DD\u30FC\u30C8\u30D1\u30C3\u30B7\u30D6 <span class="section-count">${p.supports.length + (deathSpp ? 1 : 0)}件</span></h2></summary>
      ${p.supports.map((s) => `
        <div class="spp">
          <div class="spp-h"><b>${esc(s.name)}</b>${s.lp ? `<span class="cond lp">LP${esc(s.lp)}</span>` : ""}${s.cond ? `<span class="cond">${esc(s.cond)}</span>` : ""}</div>
          ${joinedEffectHTML(s.always || s.always_effect, s.effect)}
        </div>
      `).join("")}
      ${deathSpp}
    </details></section>` : "";
  const egoSkillHTML = (label, sk, cls) => {
    if (!sk || !sk.effect && !(sk.dice || []).length) return "";
    return `
      <div class="ego-sk ${cls}">
        <div class="ego-sk-h">
          <u>${label}</u>
          ${sk.attr ? `<span class="ego-sk-attr">${esc(sk.attr)}</span>` : ""}
          ${sk.sin ? `<span class="sin-tag" data-sin="${esc(sk.sin)}">${esc(sk.sin)}</span>` : ""}
          ${sk.aoe ? `<span class="aoe-tag">${esc(formatAoe(sk.aoe, sk.aoeCount))}</span>` : ""}
        </div>
        ${sk.effect ? `<div class="eff">${fmt(sk.effect)}</div>` : ""}
        ${(sk.dice || []).length ? `<div class="dice-title">DICE / \u30C0\u30A4\u30B9</div><div class="dice-block">${diceHTML(sk.dice)}</div>` : ""}
      </div>
    `;
  };
  const egosHTML = eqEgos.length ? `
    <section class="sec"><details class="fold"><summary><h2>E.G.O EQUIPMENT / E.G.O \u88C5\u5099 <span class="section-count">${eqEgos.length}件</span></h2></summary>
      ${eqEgos.map((e) => `
        <article class="ego" data-rank="${esc(e._rank)}">
          <div class="ego-h">
            <span class="ego-rank">${esc(e._rank)}</span>
            <span class="ego-name">${esc(e.name)}</span>
            <span class="ego-cost">SAN ${esc(e.san_cost)} \xB7 \u6B20\u7247 ${esc(e.shards)}</span>
          </div>
          ${e.resources ? `<div class="ego-res">${esc(e.resources)}</div>` : ""}
          ${e.passive_name ? `<div class="ego-p"><b>${esc(e.passive_name)}</b>${e.passive_cond ? ` <span class="cond">${esc(e.passive_cond)}</span>` : ""}<div class="eff">${fmt(e.passive_effect || "")}</div></div>` : ""}
          ${egoSkillHTML("\u899A\u9192\u52B9\u679C", e.kakusei, "kakusei")}
          ${(e.kakusei?.derived || []).map((skill, index) => egoSkillHTML(`\u899A\u9192${index + 2}${skill.name ? "\uFF1A" + esc(skill.name) : ""}`, skill, "kakusei")).join("")}
          ${egoSkillHTML("\u4FB5\u8755\u52B9\u679C", e.shinshoku, "shinshoku")}
          ${(e.shinshoku?.derived || []).map((skill, index) => egoSkillHTML(`\u4FB5\u8755${index + 2}${skill.name ? "\uFF1A" + esc(skill.name) : ""}`, skill, "shinshoku")).join("")}
          ${(e.sub_skills || []).map((skill, index) => egoSkillHTML(`同化S${skill.no ?? index + 1}：${esc(skill.name || "")}`, skill, "douka")).join("")}
          ${e.unique_buff ? `<div class="eff"><u>\u56FA\u6709\u30D0\u30D5</u><br>${nl(e.unique_buff)}</div>` : ""}
        </article>
      `).join("")}
    </details></section>` : "";
  const _shareAuto = (window.LBT_getStateSelfManagedStatusEntries ? window.LBT_getStateSelfManagedStatusEntries(p) : [])
    .map((entry) => entry.label)
    .filter((kw) => !(p.uniqueBuffs || []).some((u) => (u.name || "") === kw) && !(p.customStatuses || []).some((c) => (c.label || "") === kw));
  const uniqueHTML = ((p.uniqueBuffs || []).length || _shareAuto.length) ? `
    <section class="sec"><h2>UNIQUE / \u56FA\u6709\u30D0\u30D5\u30FB\u30B9\u30C6\u30FC\u30BF\u30B9</h2>
      <div class="panel">${p.uniqueBuffs.map((u) => `
        <div class="share-unique">
          <div class="u-head">
            <b>${esc(u.name)}</b>
            <span class="u-type u-${esc(u.type || "\u56FA\u6709\u30D0\u30D5")}">${esc(u.type || "\u56FA\u6709\u30D0\u30D5")}</span>
            <span class="u-val">\u521D\u671F ${esc(u.initial ?? 0)}</span>
            ${u.max !== void 0 && u.max !== "" ? `<span class="u-val">\u6700\u5927 ${esc(u.max)}</span>` : ""}
          </div>
          ${u.desc ? `<div class="eff">${nl(u.desc)}</div>` : ""}
        </div>`).join("")}
        ${_shareAuto.map((kw) => `
        <div class="share-unique">
          <div class="u-head">
            <b>${esc(kw)}</b>
            <span class="u-type">\u81EA\u52D5\u691C\u51FA</span>
          </div>
          <div class="eff">\u4EBA\u683C\u306E\u52B9\u679C\u30C6\u30AD\u30B9\u30C8\u304B\u3089\u691C\u51FA\u3055\u308C\u305F\u81EA\u5DF1\u7BA1\u7406\u30B9\u30C6\u30FC\u30BF\u30B9\u3002JSON\u51FA\u529B\u306E\u30B9\u30C6\u30FC\u30BF\u30B9\u306B\u3082\u542B\u307E\u308C\u307E\u3059\u3002</div>
        </div>`).join("")}
      </div>
    </section>` : "";
  const spiritHTML = p.spirit ? `
    <section class="sec"><h2>SPIRIT / \u7CBE\u795E</h2>
      <div class="panel">
        <div class="spirit-h"><b>${esc(p.spirit)}</b></div>
        ${p.spiritAlways ? `<div class="eff"><u>\u5E38\u6642</u> ${fmt(p.spiritAlways)}</div>` : ""}
        ${p.spiritMorale ? `<div class="eff"><u>\u58EB\u6C17\u4F4E\u4E0B</u> ${fmt(p.spiritMorale)}</div>` : ""}
        ${p.spiritConfuse ? `<div class="eff"><u>\u6DF7\u4E71</u> ${fmt(p.spiritConfuse)}</div>` : ""}
      </div>
    </section>` : "";
  const ownedItems = getOwnedItemEntries(p);
  const inventoryHTML = ownedItems.length ? `
    <section class="sec"><h2>INVENTORY / \u6240\u6301\u30A2\u30A4\u30C6\u30E0 <span class="section-count">${ownedItems.length}\u7A2E</span></h2>
      <div class="panel share-inventory">
        ${ownedItems.map(({ entry, item }) => `<article class="share-item">
          <div class="share-item-h"><b>${esc(item.name)}</b><span class="item-count">\xD7${esc(entry.quantity ?? 1)}</span>${item.category ? `<span class="item-category">${esc(item.category)}</span>` : ""}</div>
          ${item.effect ? `<div class="eff">${nl(item.effect)}</div>` : ""}
        </article>`).join("")}
      </div>
    </section>` : "";
  const specialEnhancementNames = new Set((window.DB?.special_enhancements || []).map((entry) => entry.name));
  const enhHTML = (p.enhancements || []).length ? `
    <section class="sec"><h2>ENHANCEMENTS / \u5F37\u5316</h2>
      ${p.enhancements.map((e) => specialEnhancementNames.has(e.name) ? `<details class="spp special-enhancement-fold">
        <summary class="spp-h"><b>${esc(e.name)}</b><span class="cond">\u7279\u6B8A\u5F37\u5316</span>${e.shards ? `<span class="cond">\u6B20\u7247${esc(e.shards)}</span>` : ""}</summary>
        <div class="eff">${nl(e.effect)}</div>
      </details>` : `<div class="spp"><div class="spp-h"><b>${esc(e.name)}</b><span class="cond">\u6B20\u7247${esc(e.shards)}</span></div><div class="eff">${nl(e.effect)}</div></div>`).join("")}
    </section>` : "";
  const pasExtraHTML = personaExtraPassives(p).map((extra) => `<div class="panel"><div class="pas-h"><b>${esc(extra.name)}</b>${extra.cond ? `<span class="cond">${esc(extra.cond)}</span>` : ""}</div>${extra.always ? `<div class="eff always">\u5E38\u6642\uFF1A${fmt(extra.always)}</div>` : ""}${extra.effect ? `<div class="eff">${fmt(extra.effect)}</div>` : ""}</div>`).join("");
  const pasHTML = p.pas.name || pasExtraHTML ? `
    <section class="sec"><h2>PASSIVE / \u30D1\u30C3\u30B7\u30D6</h2>
      ${p.pas.name ? `<div class="panel">
        <div class="pas-h"><b>${esc(p.pas.name)}</b>${p.pas.cond ? `<span class="cond">${esc(p.pas.cond)}</span>` : ""}</div>
        ${p.pas.always ? `<div class="eff always">\u5E38\u6642\uFF1A${fmt(p.pas.always)}</div>` : ""}
        ${p.pas.effect ? `<div class="eff">${fmt(p.pas.effect)}</div>` : ""}
      </div>` : ""}
      ${pasExtraHTML}
    </section>` : "";
	return `<!DOCTYPE html>
	<html lang="ja"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
	<title>${esc(shareTitle)}</title>
	<meta name="description" content="${esc(shareDescription)}">
	<meta name="theme-color" content="#0e0b09">
	<meta property="og:title" content="${esc(shareTitle)}">
	<meta property="og:description" content="${esc(shareDescription)}">
	<meta property="og:type" content="website">
	<meta property="og:site_name" content="LIMBUS BUILD TERMINAL">
	<meta property="og:locale" content="ja_JP">
	<meta property="og:image" content="${shareImage}">
	<meta property="og:image:secure_url" content="${shareImage}">
	<meta property="og:image:type" content="${shareImageType}">
	<meta property="og:image:width" content="1200">
	<meta property="og:image:height" content="630">
	<meta property="og:image:alt" content="LIMBUS BUILD TERMINAL CHARACTER SHEET">
	<meta name="twitter:card" content="summary_large_image">
	<meta name="twitter:title" content="${esc(shareTitle)}">
	<meta name="twitter:description" content="${esc(shareDescription)}">
	<meta name="twitter:image" content="${shareImage}">
	<link href="https://fonts.googleapis.com/css2?family=Rajdhani:wght@400;500;600;700&family=Cormorant+Garamond:wght@500;600;700&family=Noto+Sans+JP:wght@400;500;700&family=Noto+Serif+JP:wght@500;700&family=Share+Tech+Mono&family=IBM+Plex+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
/* 共有シートもアプリと同じ書体を使う。コーポレート・ロゴ ver3（LOGOTYPE.JP / OFL 1.1）の
   woff2 は Pages に置いてあるので絶対 URL で参照する。fontsSettled を挟まずに
   読むと swap 中の代替書体で撮れるため、書体の確定を待ってから撮ること。 */
@font-face{font-family:'CorporateLogo';src:url('https://lbtstudio.github.io/LIMBUS_BUILD_TERMINAL/assets/fonts/corporate-logo-bold-subset.woff2') format('woff2');font-weight:700;font-style:normal;font-display:swap}
@font-face{font-family:'CorporateLogo';src:url('https://lbtstudio.github.io/LIMBUS_BUILD_TERMINAL/assets/fonts/corporate-logo-medium-subset.woff2') format('woff2');font-weight:500;font-style:normal;font-display:swap}
/* v55: \u5171\u6709\u30B7\u30FC\u30C8\u3092\u300CDANTE HOMAGE\u300D\u914D\u8272\u3078\u66F4\u65B0\u3002
   \u7DE8\u96C6\u753B\u9762 (v55-dante.css) \u3068\u540C\u4E00\u306E\u8A2D\u8A08\u8A00\u8A9E\u3067\u7D71\u4E00\u3059\u308B:
     \u57FA\u8ABF=\u6696\u307F\u306E\u30C1\u30E3\u30B3\u30FC\u30EB\u9ED2 / \u30A2\u30AF\u30BB\u30F3\u30C8=\u6DF1\u7D05\u30AF\u30EA\u30E0\u30BE\u30F3+\u30B4\u30FC\u30EB\u30C9 /
     \u5927\u7F6A\u8272=\u30B2\u30FC\u30E0\u5185\u30B7\u30F3\u30A2\u30A4\u30B3\u30F3\u53C2\u7167\u6E96\u62E0 / \u80CC\u666F=\u6642\u8A08\u30FB\u6B6F\u8ECA\u30FB\u30C1\u30A7\u30FC\u30F3\u306E\u900F\u304B\u3057
   \uFF08\u900F\u304B\u3057\u306F\u72EC\u81EA\u751F\u6210\u306E\u5E7E\u4F55\u5B66 SVG\u3002\u516C\u5F0F\u7D20\u6750\u4E0D\u4F7F\u7528\uFF09 */
:root{
  --bg:#0e0b09;             /* \u6696\u307F\u306E\u30C1\u30E3\u30B3\u30FC\u30EB\uFF08\u713C\u3051\u305F\u91D1\u5C5E\u611F\uFF09 */
  --panel:#1a1715;          /* --surface-1 */
  --panel2:#211d1a;         /* --surface-2 */
  --line:#3d342c;           /* line \u76F8\u5F53 */
  --line2:#211d1a;
  --gold:#d4af5f;           /* \u6642\u8A08\u91DD\u30FB\u6B6F\u8ECA\u306E\u91D1\u5C5E\u30B4\u30FC\u30EB\u30C9 */
  --gold-hi:#eecf8a;
  --accent:#c8352b;         /* \u6DF1\u7D05\u30AF\u30EA\u30E0\u30BE\u30F3\uFF08\u5916\u8F2A\u30FB\u30CD\u30AF\u30BF\u30A4\uFF09 */
  --accent-hi:#e85c4a;
  --amber:#e8963c;          /* \u4E2D\u592E\u6A5F\u69CB\u306E\u7425\u73C0\u767A\u5149 */
  --tx:#f2ece1;             /* \u30A2\u30A4\u30DC\u30EA\u30FC\uFF08\u30B7\u30E3\u30C4\u306E\u767D\u307F\uFF09 */
  --tx2:#d9d0c0;
  --tx3:#a89e8c;
  --mono:'Share Tech Mono','IBM Plex Mono',monospace; --head:'CorporateLogo','Noto Sans JP',sans-serif;
  /* \u5927\u7F6A\u8272 v55\uFF1A\u516C\u5F0F\u30B7\u30F3\u30A2\u30A4\u30B3\u30F3\u53C2\u7167\u6E96\u62E0\uFF08\u6697\u80CC\u666F\u7528\u306B\u8F1D\u5EA6\u306E\u307F\u5FAE\u5897\uFF09\u3002 */
  --sin-\u61A4\u6012:#c13b31; --sin-\u8272\u6B32:#c96424; --sin-\u6020\u60F0:#e29a20; --sin-\u66B4\u98DF:#7a9b40;
  --sin-\u6182\u9B31:#35808d; --sin-\u50B2\u6162:#2d5a99; --sin-\u5AC9\u59AC:#90509b; --sin-\u7279\u6B8A:#9a989b;
  --rank-ZAYIN:#6ea555; --rank-TETH:#4a9fe0; --rank-HE:#c9c650; --rank-WAW:#d97e3a; --rank-ALEPH:#b83a3a;
  /* \u30C0\u30F3\u30C6\u30E2\u30C1\u30FC\u30D5\u900F\u304B\u3057\uFF08\u72EC\u81EASVG\uFF09 */
  --dante-gear:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120' viewBox='0 0 120 120'%3E%3Cg fill='none' stroke='%23d4af5f' stroke-opacity='0.5'%3E%3Ccircle cx='60' cy='60' r='26' stroke-width='3'/%3E%3Ccircle cx='60' cy='60' r='10' stroke-width='3'/%3E%3Cg stroke-width='7' stroke-linecap='round'%3E%3Cpath d='M60 26v12M60 82v12M26 60h12M82 60h12M36 36l9 9M75 75l9 9M84 36l-9 9M45 75l-9 9'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E");
  --dante-clock:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160' viewBox='0 0 160 160'%3E%3Cg fill='none' stroke='%23c8352b' stroke-opacity='0.45'%3E%3Ccircle cx='80' cy='80' r='52' stroke-width='3'/%3E%3Ccircle cx='80' cy='80' r='44' stroke-width='1.5' stroke-opacity='0.3'/%3E%3Cg stroke-width='4' stroke-linecap='round'%3E%3Cpath d='M80 34v8M80 118v8M34 80h8M118 80h8M54 49l6 6M106 103l6 6M49 106l6-6M103 54l6-6'/%3E%3C/g%3E%3Cpath d='M80 80V50M80 80l22 14' stroke='%23d4af5f' stroke-opacity='0.6' stroke-width='4' stroke-linecap='round'/%3E%3Ccircle cx='80' cy='80' r='5' fill='%23d4af5f' fill-opacity='0.6' stroke='none'/%3E%3C/g%3E%3C/svg%3E");
  --dante-chain:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='60' viewBox='0 0 60 60'%3E%3Cg fill='none' stroke='%23a89e8c' stroke-opacity='0.28' stroke-width='3'%3E%3Cpath d='M-10 30 Q 5 18 20 30 T 50 30 T 80 30'/%3E%3Cpath d='M-10 46 Q 5 34 20 46 T 50 46 T 80 46' stroke-opacity='0.18'/%3E%3C/g%3E%3C/svg%3E");
}
*{box-sizing:border-box}
body{margin:0;color:var(--tx);font-family:'CorporateLogo','Noto Sans JP',sans-serif;font-size:14px;line-height:1.7;padding:24px;
  /* T20: 装飾背景は情報可読性の妨げになるとの現場報告を受け、単色化。
     視認の主役をパネルと文字に戻し、スクショ・印刷・モバイルでのムラを排除する */
  background:var(--bg);
}
.wrap{max-width:960px;margin:0 auto}
/* v52: \u30C6\u30FC\u30DE\u5207\u66FF\u30DC\u30BF\u30F3\u5EC3\u6B62\u3002\u30C0\u30FC\u30AF\u4E00\u672C\u5316 */
.theme-btn{display:none}

/* T22+V12: 共有シートの折り畳みセクション — 開閉状態を明確に識別できるデザイン */
details.fold>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;padding:8px 12px;user-select:none;-webkit-tap-highlight-color:transparent;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);border-radius:4px;transition:background .15s ease,border-color .15s ease}
details.fold>summary::-webkit-details-marker{display:none}
details.fold>summary h2{margin:0;flex:1;pointer-events:none}
details.fold>summary::before{content:'\\25B6';display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;flex:none;font-size:11px;color:var(--gold);border:1px solid var(--gold);border-radius:3px;background:rgba(200,168,75,.10);transition:transform .18s ease}
details.fold[open]>summary::before{transform:rotate(90deg)}
details.fold>summary::after{content:'クリックで展開';font-size:10.5px;letter-spacing:.04em;color:var(--tx3,#888);border:1px dashed rgba(255,255,255,.25);padding:3px 8px;border-radius:99px;flex:none;font-family:var(--mono,monospace)}
details.fold[open]>summary::after{content:'クリックで折りたたむ';color:var(--gold);border-style:solid;border-color:var(--gold)}
details.fold>summary:focus-visible{outline:2px solid var(--gold);outline-offset:3px;border-radius:4px}
details.fold:not([open])>summary{opacity:.9}
details.fold[open]>summary{background:rgba(200,168,75,.08);border-color:var(--gold)}
details.fold>summary:hover{background:rgba(200,168,75,.12)}
details.fold>summary:hover h2{color:var(--gold-hi)}
@keyframes lbt-copy-pop{0%{transform:translateY(-8px);opacity:0}100%{transform:translateY(0);opacity:1}}
/* prefers-reduced-motion: reduce — 生成される共有シートは独立ドキュメントで
   assets/*.css を継承しないため、ここで自前のガードを持つ必要がある。
   折り畳み矢印の回転そのものは開閉状態的表达なので残し、補間だけを止める。 */
@media (prefers-reduced-motion: reduce){
  *,*::before,*::after{transition-duration:.01ms !important;animation-duration:.01ms !important;animation-iteration-count:1 !important}
}

/* --- Header: PC/PL/\u4EBA\u683C\u540D \u306E\u8996\u8A8D\u6027\u3092\u6700\u5927\u5316 --- */
.hd{border-bottom:2px solid var(--gold);padding-bottom:18px;margin-bottom:24px}
.hd-plpc{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:10px;font-size:11px;font-family:var(--mono);letter-spacing:0.14em}
.hd-plpc span b{color:var(--gold);margin-right:6px;font-weight:normal}
.hd-plpc span{color:var(--tx2)}
.hd h1{font-family:var(--head);font-weight:700;letter-spacing:0.04em;font-size:38px;margin:0 0 6px;color:var(--tx);line-height:1.1;min-width:0;overflow-wrap:anywhere}
.hd-plpc span,.hd .persona-line .val{min-width:0;overflow-wrap:anywhere}
.hd .persona-line{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:8px}
.hd .persona-line .lbl{font-family:var(--mono);font-size:10px;letter-spacing:0.2em;color:var(--tx3);text-transform:uppercase;padding:3px 10px;background:rgba(212,175,95,0.1);border:1px solid rgba(212,175,95,0.4);border-radius:2px}
.hd .persona-line .val{font-family:var(--head);font-weight:700;font-size:24px;color:var(--gold-hi);letter-spacing:0.02em}
	.hd .persona-line .sync-max{background:rgba(200,53,43,.18);border-color:rgba(232,92,74,.72);color:#ffd4cf}
	.share-visual{margin:0 0 20px;border:1px solid var(--line);background:var(--panel);padding:8px;border-radius:3px}
	.share-visual img{display:block;width:100%;max-height:460px;object-fit:contain;border-radius:2px;background:#0e0b09}
	.share-visual figcaption{font:10px var(--mono);letter-spacing:.15em;color:var(--tx3);padding:7px 3px 0;text-transform:uppercase}


 /* In-sheet search reads closed details without changing their open state. */
 .share-search{margin:0 0 22px;padding:12px 14px;background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:3px}
 .share-search-title{display:block;margin:0 0 7px;color:var(--gold-hi);font-size:14px;font-weight:700}
 .share-search-controls{display:flex;gap:8px;align-items:stretch}
 #share-search-input{flex:1;min-width:0;padding:10px 12px;border:1px solid var(--line);border-radius:3px;background:var(--bg);color:var(--tx);font:inherit;font-size:14px}
 #share-search-input:focus-visible,.share-search button:focus-visible{outline:2px solid var(--gold-hi);outline-offset:2px}
 .share-search-clear,.share-search-open{flex:none;padding:8px 12px;border:1px solid var(--gold);border-radius:3px;background:rgba(212,175,95,.08);color:var(--gold-hi);font:inherit;font-size:13px;cursor:pointer}
 .share-search-help,.share-search-status{margin:7px 0 0;color:var(--tx3);font-size:12px;line-height:1.6}
 .share-search-results{margin:10px 0 0;padding:0;list-style:none}
 .share-search-result{padding:10px 0;border-top:1px solid var(--line)}
 .share-search-result-head{display:flex;flex-wrap:wrap;align-items:baseline;gap:6px;margin-bottom:4px}
 .share-search-category{color:var(--gold);font-size:11px;font-family:var(--mono)}
 .share-search-name{color:var(--tx);font-size:14px;font-weight:700;overflow-wrap:anywhere}
 .share-search-snippet{margin:0 0 7px;color:var(--tx2);font-size:13px;line-height:1.7;overflow-wrap:anywhere}
 .share-search-snippet mark{background:#f0d58d;color:#17120d;padding:0 1px;border-radius:2px}
 .wrap .is-search-hit{outline:2px solid var(--gold);outline-offset:3px}
 .share-search-results[hidden]{display:none!important}
 @media(max-width:640px){.share-search{padding:10px}.share-search-clear,.share-search-open{padding:8px 10px}.share-search-snippet{font-size:13.5px}}
 @media print{.share-search{display:none!important}}


/* 個人メモは閲覧者の端末にだけ保存。共有ペイロードには含めない。 */
.share-private-notes{margin:0 0 22px;padding:12px 14px;background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:3px}
.share-private-notes-title{display:block;margin:0 0 7px;color:var(--gold-hi);font-size:14px;font-weight:700}
.share-private-notes textarea{display:block;width:100%;min-height:116px;resize:vertical;padding:10px 12px;border:1px solid var(--line);border-radius:3px;background:var(--bg);color:var(--tx);font:inherit;font-size:14px;line-height:1.7}
.share-private-notes textarea:focus-visible,.share-private-notes button:focus-visible{outline:2px solid var(--gold-hi);outline-offset:2px}
.share-private-notes-actions{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-top:7px}
.share-private-notes-status,.share-private-notes-help{margin:0;color:var(--tx3);font-size:12px;line-height:1.6}
.share-private-notes-clear{flex:none;padding:7px 10px;border:1px solid var(--line);border-radius:3px;background:transparent;color:var(--tx2);font:inherit;font-size:12px;cursor:pointer}
.share-private-notes-clear:hover{border-color:var(--gold);color:var(--gold-hi)}
@media(max-width:640px){.share-private-notes{padding:10px}.share-private-notes textarea{font-size:16px}.share-private-notes-clear{box-sizing:border-box;min-height:40px;padding:8px 10px}}
@media print{.share-private-notes{display:none!important}}

/* --- Stats --- */
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:18px}
.stat{padding:10px 14px;background:var(--panel2);border:1px solid var(--line);border-radius:2px}
.stat .lbl{font-family:var(--mono);font-size:10px;letter-spacing:0.14em;color:var(--tx3);text-transform:uppercase;margin-bottom:2px}
.stat .val{font-family:var(--head);font-weight:700;font-size:22px;color:var(--tx)}

/* --- Resistance (\u5927\u304D\u304F\u3059\u308B) --- */
.res-title{font-family:var(--head);font-weight:700;letter-spacing:0.18em;font-size:13px;color:var(--gold);margin-bottom:10px;text-transform:uppercase}
.res-row{display:flex;gap:10px;margin-bottom:26px;flex-wrap:wrap}
.res{padding:12px 22px;font-family:var(--head);font-size:20px;font-weight:800;letter-spacing:0.08em;border:2px solid;border-radius:4px;display:inline-flex;align-items:center;gap:12px;min-width:150px;box-shadow:0 2px 6px rgba(0,0,0,0.28)}
.res .attr{font-size:16px;font-weight:700;opacity:1;padding-right:12px;border-right:1px solid rgba(255,255,255,0.35);letter-spacing:0.04em}
/* v55: \u8010\u6027\u8272\u3092\u30C0\u30F3\u30C6\u914D\u8272 (v55-dante.css --res-*) \u3068\u540C\u4E00\u5024\u3078\u66F4\u65B0\u3002
   \u30B0\u30EC\u30FC\u7CFB(\u666E\u901A)\u306F\u6E29\u304B\u307F\u306E\u3042\u308B\u77F3\u8272\u3078\u7F6E\u63DB\u3057\u30D6\u30E9\u30F3\u30C9\u8ABF\u548C\u3092\u4FDD\u3064 */
.res[data-r="\u8106\u5F31"]{background:#8f3a33;color:#f4e2e0;border-color:#66281f}
.res[data-r="\u5F31\u70B9"]{background:#a06430;color:#fff;border-color:#754a1e}
.res[data-r="\u666E\u901A"]{background:#7a7060;color:#fff;border-color:#57493c}
.res[data-r="\u62B5\u6297"]{background:#4e7a52;color:#fff;border-color:#36573a}
.res[data-r="\u8010\u6027"]{background:#3f6d85;color:#e2ecf2;border-color:#2b4c5e}
.res[data-r="\u514D\u75AB"]{background:#6b5a8a;color:#eae4f2;border-color:#4b3f63}

/* --- Sections v52: h2\u306B\u30B4\u30FC\u30EB\u30C9\u5E2F\u3092\u4F34\u3046\u5927\u898B\u51FA\u3057\uFF0F\u30D1\u30CD\u30EB\u306B\u5185\u90E8\u30BB\u30D1\u30EC\u30FC\u30BF --- */
.sec{margin-bottom:32px;position:relative}
.sec h2{font-family:var(--head);font-weight:700;letter-spacing:0.22em;font-size:15px;color:var(--gold);margin:0 0 14px;padding:8px 0 8px 14px;border-left:4px solid var(--gold);background:linear-gradient(90deg,rgba(212,175,95,0.10),transparent 60%);text-transform:uppercase;position:relative}
.sec h2::after{content:'';position:absolute;left:0;right:0;bottom:-6px;height:1px;background:linear-gradient(90deg,var(--gold),transparent 40%)}
.panel{padding:14px 16px;background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:2px;margin-bottom:12px}

/* --- Skills --- */
.grid-skills{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px}
.skl{padding:12px 14px;background:var(--panel);border:1px solid var(--line);border-top:3px solid var(--sin-color,var(--tx3));border-radius:0 0 2px 2px;box-shadow:0 1px 0 rgba(0,0,0,0.4),0 2px 8px rgba(0,0,0,0.15)}
.skl[data-sin="\u61A4\u6012"]{--sin-color:var(--sin-\u61A4\u6012)} .skl[data-sin="\u8272\u6B32"]{--sin-color:var(--sin-\u8272\u6B32)}
.skl[data-sin="\u6020\u60F0"]{--sin-color:var(--sin-\u6020\u60F0)} .skl[data-sin="\u66B4\u98DF"]{--sin-color:var(--sin-\u66B4\u98DF)}
.skl[data-sin="\u6182\u9B31"]{--sin-color:var(--sin-\u6182\u9B31)} .skl[data-sin="\u50B2\u6162"]{--sin-color:var(--sin-\u50B2\u6162)}
.skl[data-sin="\u5AC9\u59AC"]{--sin-color:var(--sin-\u5AC9\u59AC)} .skl[data-sin="\u7279\u6B8A"]{--sin-color:var(--sin-\u7279\u6B8A)}
.skl-h{display:flex;align-items:baseline;gap:8px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--line2);flex-wrap:wrap}
.skl-rank{font-family:var(--head);font-weight:700;font-size:11px;letter-spacing:0.14em;color:var(--gold);padding:2px 8px;background:rgba(212,175,95,0.1);border:1px solid rgba(212,175,95,0.4)}
.skl-name{font-family:var(--head);font-weight:700;font-size:16px;color:var(--tx)}
.skl-meta{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:-4px 0 10px;padding-bottom:8px;border-bottom:1px solid var(--line2)}
.attr-tag{display:inline-block;padding:2px 8px;font-family:var(--head);font-size:11px;font-weight:700;letter-spacing:0.1em;color:var(--tx2);background:var(--panel2);border:1px solid var(--line);border-radius:2px}
.skl-name{overflow-wrap:anywhere;line-height:1.25}
.skl-h{display:flex;align-items:baseline;gap:8px;margin-bottom:8px;padding-bottom:8px;border-bottom:none;flex-wrap:wrap}
.skl-e{font-size:13px;color:var(--tx);line-height:1.75;margin-bottom:6px;padding:8px 10px;background:rgba(0,0,0,0.20);border-left:2px solid var(--gold);border-radius:2px}

/* v52: \u30C0\u30A4\u30B9\u30BB\u30AF\u30B7\u30E7\u30F3\u306E\u533A\u5207\u308A\u5F37\u5316 */
.dice-title{font-family:var(--head);font-size:11px;letter-spacing:0.28em;color:var(--gold);text-transform:uppercase;margin:12px 0 8px;padding:4px 8px;background:linear-gradient(90deg,rgba(212,175,95,0.15),transparent 70%);border-left:2px solid var(--gold);font-weight:700}
.dice-block{display:flex;flex-direction:column;gap:4px;padding:6px;background:rgba(0,0,0,0.25);border:1px solid var(--line);border-radius:3px}
.dice-row{display:grid;grid-template-columns:20px minmax(64px,max-content) 1fr;gap:8px;align-items:baseline;font-size:13.5px;padding:5px 8px;background:var(--panel2);border:1px solid var(--line);border-left:3px solid var(--gold-hi);border-radius:2px}
.dice-row + .dice-row{margin-top:0}
.dice-idx{font-family:var(--mono);font-size:12px;font-weight:700;color:var(--gold-hi);text-align:center;line-height:1.4;background:rgba(212,175,95,0.15);border:1px solid var(--gold);border-radius:2px;padding:2px 0}
.dice-roll{font-family:var(--mono);color:var(--gold-hi);font-weight:700;font-size:13.5px;letter-spacing:0.04em;padding-right:8px;border-right:1px dashed var(--line2);white-space:nowrap}
.dice-eff{color:var(--tx);line-height:1.7;min-width:0;word-break:break-word;font-size:13.5px}

/* --- \u5927\u7F6A\u30AB\u30E9\u30FC\u30BF\u30B0 --- */
.sin-tag{display:inline-block;padding:2px 10px;font-family:var(--head);font-size:11px;font-weight:700;letter-spacing:0.08em;border-radius:2px;background:var(--sin-color,var(--panel2));color:#fff;text-shadow:0 1px 2px rgba(0,0,0,0.55),0 0 2px rgba(0,0,0,0.35);border:1px solid rgba(0,0,0,0.25)}
/* v51: \u5927\u7F6A\u30D9\u30BF\u5857\u308A\u30BF\u30B0\u306E\u524D\u666F\u8272\u3002\u660E\u5EA6\u304C\u9AD8\u3044\u8272 (\u6020\u60F0:\u9EC4, \u66B4\u98DF:\u7DD1, \u50B2\u6162:teal, \u7279\u6B8A:\u7070) \u306F
   \u9ED2\u30C6\u30AD\u30B9\u30C8+\u5F71\u306A\u3057\u3067\u53EF\u8AAD\u6027\u78BA\u4FDD\u3001\u305D\u308C\u4EE5\u5916\u306F\u767D\u30C6\u30AD\u30B9\u30C8+\u9ED2\u5F71 */
.sin-tag[data-sin="\u61A4\u6012"]{--sin-color:var(--sin-\u61A4\u6012)}
.sin-tag[data-sin="\u8272\u6B32"]{--sin-color:var(--sin-\u8272\u6B32)}
.sin-tag[data-sin="\u6020\u60F0"]{--sin-color:var(--sin-\u6020\u60F0)}
.sin-tag[data-sin="\u66B4\u98DF"]{--sin-color:var(--sin-\u66B4\u98DF)}
.sin-tag[data-sin="\u6182\u9B31"]{--sin-color:var(--sin-\u6182\u9B31)}
.sin-tag[data-sin="\u50B2\u6162"]{--sin-color:var(--sin-\u50B2\u6162)}
.sin-tag[data-sin="\u5AC9\u59AC"]{--sin-color:var(--sin-\u5AC9\u59AC)}
.sin-tag[data-sin="\u7279\u6B8A"]{--sin-color:var(--sin-\u7279\u6B8A)}
/* WCAG text contrast: lighter sin colors use a dark foreground instead of white text+shadow. */
.sin-tag[data-sin="色欲"],.sin-tag[data-sin="怠惰"],.sin-tag[data-sin="暴食"],.sin-tag[data-sin="特殊"]{color:#17120d;text-shadow:none}
.aoe-tag{display:inline-block;padding:1px 8px;font-family:var(--head);font-size:10px;color:var(--gold);border:1px solid var(--gold);border-radius:2px;letter-spacing:0.12em;font-weight:700}

/* --- EGO --- */
.ego{padding:14px 16px;margin-bottom:14px;background:var(--panel);border:1px solid var(--line);border-top:3px solid var(--rank-color);box-shadow:0 2px 8px rgba(0,0,0,0.2)}
.ego[data-rank="ZAYIN"]{--rank-color:var(--rank-ZAYIN)} .ego[data-rank="TETH"]{--rank-color:var(--rank-TETH)}
.ego[data-rank="HE"]{--rank-color:var(--rank-HE)} .ego[data-rank="WAW"]{--rank-color:var(--rank-WAW)}
.ego[data-rank="ALEPH"]{--rank-color:var(--rank-ALEPH)}
.ego-h{display:flex;align-items:baseline;gap:12px;margin-bottom:8px;flex-wrap:wrap}
.ego-rank{font-family:var(--head);font-weight:700;font-size:12px;letter-spacing:0.22em;color:var(--rank-color)}
.ego-name{font-family:var(--head);font-weight:700;font-size:18px;color:var(--tx)}
.ego-cost{font-family:var(--mono);font-size:11px;color:var(--tx3);margin-left:auto}
.ego-res{font-family:var(--mono);font-size:11px;color:var(--tx2);margin-bottom:8px}
.ego-p{margin-top:10px;padding-top:8px;border-top:1px dashed var(--line2)}
.ego-sk{margin-top:14px;padding:12px 14px;background:rgba(0,0,0,0.25);border:1px solid var(--line);border-radius:3px;position:relative}
.ego-sk.kakusei{border-left:3px solid var(--gold)}
.ego-sk.shinshoku{border-left:3px solid #b83a3a}
.ego-sk-h{display:flex;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap}
.ego-sk-h u{color:var(--gold);text-decoration:none;font-family:var(--head);font-size:12px;letter-spacing:0.16em;font-weight:700;text-transform:uppercase}
.ego-sk.shinshoku .ego-sk-h u{color:#e5a0a0}
.ego-sk-attr{font-family:var(--mono);font-size:10px;color:var(--tx3);padding:1px 6px;background:var(--panel2);border:1px solid var(--line2);border-radius:2px}

/* --- Support Passives, Enh, Unique, Spirit --- */
.spp{padding:10px 14px;margin-bottom:10px;background:var(--panel);border:1px solid var(--line);border-left:3px solid var(--gold);border-radius:2px}
.spp-h{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px}
.spp b{font-family:var(--head);font-size:14px;color:var(--tx);letter-spacing:0.02em;font-weight:700}
.spp .cond{padding:2px 8px;font-family:var(--mono);font-size:10px;color:var(--tx3);border:1px solid var(--line2)}
.spp .cond.lp{color:var(--gold);border-color:rgba(212,175,95,0.4)}
.spp.is-death{border-left:3px solid var(--accent-hi);}
.cond.death{background:rgba(232,92,74,0.14);border-color:rgba(232,92,74,0.45);color:#fff;}
.spp .eff{margin-top:4px;font-size:13.5px;color:var(--tx2);line-height:1.8}
.special-enhancement-fold{padding:0}
.special-enhancement-fold>summary{list-style:none;cursor:pointer;padding:10px 14px;margin:0;user-select:none;-webkit-tap-highlight-color:transparent}
.special-enhancement-fold>summary::-webkit-details-marker{display:none}
.special-enhancement-fold>summary::after{content:'▶ 展開';margin-left:auto;color:var(--gold);font-size:10px;font-family:var(--mono)}
.special-enhancement-fold[open]>summary::after{content:'▼ 折り畳み'}
.special-enhancement-fold>.eff{padding:0 14px 12px;margin-top:0;border-top:1px solid var(--line)}
.special-enhancement-fold>summary:focus-visible{outline:2px solid var(--gold);outline-offset:-2px}
.section-count{font:10px var(--mono);color:var(--gold);border:1px solid rgba(212,175,95,.4);padding:2px 6px;margin-left:7px;vertical-align:middle}
.share-inventory{padding-bottom:4px}
.share-item{padding:9px 0 10px;border-bottom:1px solid var(--line)}
.share-item:last-child{border-bottom:0}
.share-item-h{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.share-item-h b{font-family:var(--head);font-size:14px;color:var(--tx)}
.item-count{font:12px var(--mono);color:var(--gold-hi);margin-left:auto}
.item-category{font:10px var(--mono);color:var(--tx3);border:1px solid var(--line2);padding:1px 6px}
.scope-tag{font:10px var(--mono);letter-spacing:.04em;border:1px solid var(--line2);padding:2px 6px;white-space:nowrap}
.scope-single{color:var(--tx3)}
.scope-area{color:#edb57a;border-color:rgba(237,181,122,.55);background:rgba(237,181,122,.08)}
.scope-barrage{color:#ff917f;border-color:rgba(255,145,127,.62);background:rgba(255,145,127,.10)}
.share-unique{border:1px solid var(--line);border-left:3px solid var(--gold);padding:10px 12px;margin-bottom:10px;background:var(--panel2);border-radius:2px}
.share-unique .u-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.share-unique b{font-family:var(--head);font-size:15px;color:var(--tx);letter-spacing:0.02em;font-weight:700}
.share-unique .u-type{display:inline-block;font-family:var(--mono);font-size:10px;padding:1px 7px;border:1px solid var(--gold);color:var(--gold);letter-spacing:0.08em}
.share-unique .u-type.u-\u30D0\u30D5{border-color:#9dd764;color:#9dd764}
.share-unique .u-type.u-\u30C7\u30D0\u30D5{border-color:#e5786f;color:#e5786f}
.share-unique .u-type.u-\u4E2D\u7ACB\u30D0\u30D5{border-color:#dfc06a;color:#dfc06a}
.share-unique .u-val{margin-left:auto;font-family:var(--mono);color:var(--gold-hi);font-size:12px}
.spirit-h b{font-family:var(--head);font-weight:700;font-size:16px;color:var(--tx)}
.pas-h b{font-family:var(--head);font-weight:700;font-size:16px;color:var(--tx)}
.pas-h .cond{margin-left:10px;font-family:var(--mono);font-size:11px;color:var(--tx3)}
.eff{font-size:13.5px;color:var(--tx2);line-height:1.8;margin-top:6px}
.eff.always{padding:6px 10px;background:rgba(212,175,95,0.06);border-left:2px solid var(--gold);margin-bottom:6px}
.eff-joined{padding:7px 10px;background:rgba(212,175,95,0.045);border-left:2px solid var(--gold)}
.eff-label{color:var(--gold);font-family:var(--head);font-size:12px;letter-spacing:.04em}
.eff-sep{color:var(--tx3);padding:0 5px}
.eff u{color:var(--gold);text-decoration:none;font-family:var(--head);font-size:12px;letter-spacing:0.08em;text-transform:uppercase;font-weight:700}
.tim{color:var(--gold);font-family:var(--head);font-size:12.5px;letter-spacing:0.04em;font-weight:700}
.foot{margin-top:36px;padding-top:16px;border-top:1px solid var(--line2);font-family:var(--mono);font-size:10px;color:var(--tx3);letter-spacing:0.1em;text-align:center}
@media print{
  :root{--bg:#fff;--panel:#fff;--panel2:#f6f4ef;--line:#bcb5a8;--line2:#ddd7cb;--gold:#73520d;--gold-hi:#634800;--tx:#111;--tx2:#222;--tx3:#444}
  @page{margin:12mm}
  body{background:#fff!important;color:#111!important;padding:0;font-size:10.5pt;line-height:1.55;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  .wrap{max-width:none}
  .sec,.skl,.ego,.ego-sk,.spp,.panel,.share-unique,.stat,.res,.dice-row,.share-item{break-inside:avoid}
  .sec h2,.dice-title,.hd{break-after:avoid}
  .skl,.ego,.ego-sk,.spp,.panel,.share-unique,.stat,.dice-block,.dice-row{box-shadow:none}
  /* 閉じた折り畳みの本文は、このCSSでは出せない（Chromium は閉じた details の内容抑制を
     display で上書かせない）。印刷時の本文は beforeprint ハンドラで全展開して出す。 */
  details.fold>summary::before,details.fold>summary::after,.special-enhancement-fold>summary::after{display:none!important}
}
@media (max-width:640px){ body{padding:12px;font-size:13px} .stats{grid-template-columns:repeat(2,1fr)} .hd h1{font-size:28px} .res{min-width:120px;padding:9px 16px;font-size:17px} }
</style></head><body>
<div class="wrap">
	  <header class="hd">
    ${p.personaSrc ? `<div class="persona-line share-at-a-glance"><span class="lbl">\u4EBA\u683C</span><span class="val">${esc(personaName)}</span>${sharedAffiliation ? `<span class="lbl affiliation-label">所属 ${esc(sharedAffiliation)}</span>` : ""}${p.personaMode === "t" ? '<span class="lbl" style="background:rgba(212,175,95,0.2)">\u7279\u7570</span>' : ""}<span class="lbl">HP ${esc(shareHp)}</span><span class="lbl">SAN ${esc(shareSan)}</span>${showSyncRank && personaSync.syncRank ? `<span class="lbl">\u540C\u671F${esc(personaSync.syncRank)}</span>` : ""}${personaSync.syncMax ? '<span class="lbl sync-max">\u540C\u671FMAX</span>' : ""}</div>` : ""}
    <div class="hd-plpc">
      <span><b>\u3010PC\u3011</b>${esc(p.charName || "\u2014")}</span>
      ${p.plName ? `<span><b>\u3010PL\u3011</b>${esc(p.plName)}</span>` : ""}
    </div>
	    <h1>${esc(p.charName || "PC")}</h1>
	  </header>
  <main id="share-main">
	  ${shareVisualHTML}
  <section class="share-search" aria-labelledby="share-search-title">
    <label id="share-search-title" class="share-search-title" for="share-search-input">このシート内を検索</label>
    <div class="share-search-controls">
      <input id="share-search-input" type="search" placeholder="効果名・状態名・キーワード" autocomplete="off" aria-describedby="share-search-help">
      <button id="share-search-clear" type="button" class="share-search-clear">クリア</button>
    </div>
    <p id="share-search-help" class="share-search-help">閉じた項目も検索します。検索では自動展開せず、結果の「この項目を開く」で必要なものだけ展開できます。</p>
    <p id="share-search-status" class="share-search-status" role="status" aria-live="polite"></p>
    <ol id="share-search-results" class="share-search-results" hidden></ol>
  </section>
  <section class="share-private-notes" data-storage-key="${shareNoteKey}" aria-labelledby="share-private-notes-title">
    <label id="share-private-notes-title" class="share-private-notes-title" for="share-private-notes-input">個人メモ（このブラウザに保存）</label>
    <textarea id="share-private-notes-input" maxlength="5000" rows="4" placeholder="このシートについてのメモ、確認事項、作戦案など…" aria-describedby="share-private-notes-help share-private-notes-status"></textarea>
    <p id="share-private-notes-help" class="share-private-notes-help">メモはこのブラウザ内にのみ保存され、共有URLや他の閲覧者には送信されません。</p>
    <div class="share-private-notes-actions">
      <p id="share-private-notes-status" class="share-private-notes-status" role="status" aria-live="polite">メモを読み込んでいます…</p>
      <button id="share-private-notes-clear" type="button" class="share-private-notes-clear">この端末のメモを消去</button>
    </div>
  </section>
  <div class="stats">
    <div class="stat"><div class="lbl">HP</div><div class="val">${esc(shareHp)}</div></div>
    <div class="stat"><div class="lbl">SAN</div><div class="val">${esc(shareSan)}</div></div>
    <div class="stat"><div class="lbl">\u901F\u5EA6</div><div class="val">${esc(p.speed || "\u2014")}</div></div>
    <div class="stat"><div class="lbl">\u5F3E\u4E38</div><div class="val">${esc(p.bullets || "\xD7")}</div></div>
    ${shareSan === "\u2014" ? "" : `<div class="stat"><div class="lbl">\u58EB\u6C17\u4F4E\u4E0B</div><div class="val">${esc(computeMoraleLine(p, parseInt(shareSan, 10)))}</div></div>`}
  </div>
  <div class="res-title">\u8010\u6027 / RESISTANCE</div>
  <div class="res-row">
    <span class="res" data-r="${esc(p.resS)}"><span class="attr">\u65AC\u6483</span><span>${esc(p.resS)}</span></span>
    <span class="res" data-r="${esc(p.resP)}"><span class="attr">\u8CAB\u901A</span><span>${esc(p.resP)}</span></span>
    <span class="res" data-r="${esc(p.resB)}"><span class="attr">\u6253\u6483</span><span>${esc(p.resB)}</span></span>
  </div>
  ${pasHTML}
  ${spiritHTML}
  ${skillsHTML}
  ${egosHTML}
  ${supportHTML}
  ${uniqueHTML}
  ${enhHTML}
  ${inventoryHTML}
  </main>
  <footer class="foot">LIMBUS BUILD TERMINAL ${esc(window.LBT_VERSION || "v64r45")} \xB7 Character Sheet \xB7 Generated ${(/* @__PURE__ */ new Date()).toLocaleString("ja-JP")}</footer>
 <script>
 (() => {
   const input = document.getElementById("share-search-input");
   const clear = document.getElementById("share-search-clear");
   const status = document.getElementById("share-search-status");
   const results = document.getElementById("share-search-results");
   const sheet = document.querySelector(".wrap");
   if (!input || !clear || !status || !results || !sheet) return;

   const searchableSelector = ".hd,.skl,.ego,.spp,.share-unique,.share-item,.panel,.stat,.res,.foot";
   let activeBlocks = [];
   const getDisplayText = (element) => (element.textContent || "").replace(/\s+/g, " ").trim();
   const getTitle = (element) => {
     const heading = element.querySelector(".skl-name,.ego-name,.spp-h b,.u-head b,.share-item-h b,.pas-h b,.spirit-h b");
     return heading ? getDisplayText(heading) : getDisplayText(element).slice(0, 90);
   };
   const getCategory = (element) => {
     const section = element.closest(".sec");
     const heading = section && section.querySelector("h2");
     return heading ? getDisplayText(heading) : "基本情報";
   };
   const clearHighlights = () => {
     activeBlocks.forEach((element) => element.classList.remove("is-search-hit"));
     activeBlocks = [];
   };
   const openOnRequest = (element) => {
     let parent = element;
     while (parent && parent !== sheet) {
       if (parent.tagName === "DETAILS") parent.open = true;
       parent = parent.parentElement;
     }
     element.classList.add("is-search-hit");
     activeBlocks.push(element);
     element.scrollIntoView({
       behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
       block: "center"
     });
   };
   const renderResults = () => {
     clearHighlights();
     results.replaceChildren();
     const query = input.value.trim().toLocaleLowerCase("ja-JP");
     if (!query) {
       results.hidden = true;
       status.textContent = "折り畳み内も検索対象です。検索だけではセクションは開きません。";
       return;
     }

     const blocks = Array.from(sheet.querySelectorAll(searchableSelector)).filter((element) => {
       if (element.classList.contains("panel") && element.querySelector(".share-unique,.share-item")) return false;
       return getDisplayText(element).toLocaleLowerCase("ja-JP").includes(query);
     });
     const visibleBlocks = blocks.slice(0, 50);
     visibleBlocks.forEach((element) => {
       const text = getDisplayText(element);
       const lower = text.toLocaleLowerCase("ja-JP");
       const at = lower.indexOf(query);
       const start = Math.max(0, at - 48);
       const finish = Math.min(text.length, at + query.length + 88);
       const snippet = (start > 0 ? "…" : "") + text.slice(start, finish) + (finish < text.length ? "…" : "");

       const item = document.createElement("li");
       item.className = "share-search-result";
       const head = document.createElement("div");
       head.className = "share-search-result-head";
       const category = document.createElement("span");
       category.className = "share-search-category";
       category.textContent = getCategory(element);
       const name = document.createElement("b");
       name.className = "share-search-name";
       name.textContent = getTitle(element);
       head.append(category, name);

       const excerpt = document.createElement("p");
       excerpt.className = "share-search-snippet";
       const pos = snippet.toLocaleLowerCase("ja-JP").indexOf(query);
       if (pos >= 0) {
         excerpt.append(document.createTextNode(snippet.slice(0, pos)));
         const mark = document.createElement("mark");
         mark.textContent = snippet.slice(pos, pos + query.length);
         excerpt.append(mark, document.createTextNode(snippet.slice(pos + query.length)));
       } else {
         excerpt.textContent = snippet;
       }

       const open = document.createElement("button");
       open.type = "button";
       open.className = "share-search-open";
       open.textContent = "この項目を開く";
       open.addEventListener("click", () => openOnRequest(element));
       item.append(head, excerpt, open);
       results.appendChild(item);
     });

     results.hidden = visibleBlocks.length === 0;
     status.textContent = blocks.length
       ? blocks.length + "件見つかりました。折り畳みは自動で開きません。" + (blocks.length > visibleBlocks.length ? "先頭50件を表示しています。" : "")
       : "一致する項目はありません。";
   };

   input.addEventListener("input", renderResults);
   clear.addEventListener("click", () => {
     input.value = "";
     renderResults();
     input.focus();
   });
   // ブラウザ標準のページ内検索（Ctrl+F / Cmd+F）は無効化しない。専用検索は並存する追加の手段。
   // 印刷時は閉じた折り畳みの本文も出す。閉じた <details> の内容抑制は CSS では
   // 上書けないため、印刷前に全て開き、印刷後に元の開閉状態へ戻す。
   let printOpenStates = null;
   window.addEventListener("beforeprint", () => {
     printOpenStates = [...sheet.querySelectorAll("details")].map((d) => [d, d.open]);
     sheet.querySelectorAll("details").forEach((d) => { d.open = true; });
   });
   window.addEventListener("afterprint", () => {
     if (printOpenStates) printOpenStates.forEach(([d, wasOpen]) => { d.open = wasOpen; });
     printOpenStates = null;
   });
   status.textContent = "折り畳み内も検索対象です。検索だけではセクションは開きません。";
 })();
 </script>

 <script>
 (() => {
   const input = document.getElementById("share-private-notes-input");
   const clear = document.getElementById("share-private-notes-clear");
   const status = document.getElementById("share-private-notes-status");
   const panel = document.querySelector(".share-private-notes");
   const storageKey = panel && panel.dataset.storageKey;
   if (!input || !clear || !status || !storageKey) return;
   let storageAvailable = true;
   try {
     input.value = localStorage.getItem(storageKey) || "";
     status.textContent = "このブラウザに保存されています。入力内容は自動保存されます。";
   } catch (_) {
     storageAvailable = false;
     status.textContent = "この環境では保存できません。入力内容はページを開いている間だけ保持されます。";
   }
   input.addEventListener("input", () => {
     if (!storageAvailable) return;
     try {
       if (input.value.length) localStorage.setItem(storageKey, input.value);
       else localStorage.removeItem(storageKey);
       status.textContent = "このブラウザに保存済み";
     } catch (_) {
       storageAvailable = false;
       status.textContent = "保存できません。入力内容はページを開いている間だけ保持されます。";
     }
   });
   clear.addEventListener("click", () => {
     input.value = "";
     try {
       localStorage.removeItem(storageKey);
       storageAvailable = true;
       status.textContent = "この端末のメモを消去しました。";
     } catch (_) {
       status.textContent = "保存データを消去できませんでした。";
     }
     input.focus();
   });
 })();
 </script>
</div></body></html>`;
}
// 通常はURL fragmentに圧縮して保持する。Discord実用長を超える場合は分散トークン保存を使い、
// LBT共有ページを最初の到達先として完全共有ビューアを自動復元する。
const LBT_SHARE_VIEWER_URL = "https://lbtstudio.github.io/LIMBUS_BUILD_TERMINAL/share.html";
async function openShareSheet(state) {
  const html = buildShareSheetHTML(state);
  const previouslyFocused = document.activeElement;
  const filename = `${(state.charName || "character").replace(/[^\w\-一-龥ぁ-んァ-ヴ]/g, "_") || "character"}_sheet.html`;
  const prev = document.getElementById("lbt-share-modal-root");
  if (prev) prev.remove();
  const root = document.createElement("div");
  root.id = "lbt-share-modal-root";
  root.innerHTML = `
    <style>/* 共有モーダル: 進行中ステータスのローラー表示 */.share-opt-status.is-progress::before{content:'';display:inline-block;width:10px;height:10px;margin-right:6px;border:2px solid var(--gold-line,rgba(212,175,95,0.4));border-top-color:var(--gold,#c8a84b);border-radius:50%;animation:lbtShareSpin 0.8s linear infinite;vertical-align:-1px}@keyframes lbtShareSpin{to{transform:rotate(360deg)}}
/* 回転は「送信中」であることだけを示す。動き続けても情報量が増えないため、
   reduced motion では固定した環に差し替える。色は gold を保ったまま。 */
@media (prefers-reduced-motion: reduce){.share-opt-status.is-progress::before{animation:none;border-top-color:var(--gold,#c8a84b);opacity:.9}}</style>
    <div class="share-modal-backdrop" data-close>
      <div class="share-modal" role="dialog" aria-modal="true" tabindex="-1" aria-labelledby="lbt-share-title">
        <div class="share-modal-head">
          <div class="share-modal-title" id="lbt-share-title">\u25C8 \u5171\u6709\u30B7\u30FC\u30C8 \u2014 \u767A\u884C\u65B9\u6CD5\u3092\u9078\u629E</div>
          <button class="share-modal-close" data-close aria-label="\u9589\u3058\u308B">\u2715</button>
        </div>
        <div class="share-modal-desc">
          \u6574\u5F62\u30B7\u30FC\u30C8\uFF08\u7DE8\u96C6\u753B\u9762\u3068\u540C\u3058\u30C0\u30FC\u30AF\uFF0B\u30B4\u30FC\u30EB\u30C9\uFF09\u306E\u5171\u6709\u624B\u6BB5\u3092\u9078\u3093\u3067\u304F\u3060\u3055\u3044\u3002<br>
          <b>他者へURLで見せるなら①「Discord対応URLを発行」が最適です。</b>発行後に表示される「Discordへ貼るURL」を、そのまま貼り付けてください。
        </div>
        <div class="share-opt-list">
          <button class="share-opt is-recommended" data-act="publish">
            <span class="share-opt-icon">\u2460</span>
            <span class="share-opt-body">
	              <span class="share-opt-title">Discord対応URLを発行</span>
	              <span class="share-opt-desc">GitHub Pagesの完全シートを直接開くURLを発行します。長文も最初からLBT共有ページで自動復元します。アカウント作成・ログインは不要で、発行後は主URLを自動コピー・手動コピーできます。</span>
              <span class="share-opt-status" data-status="publish"></span>
            </span>
          </button>
          <button class="share-opt" data-act="download">
            <span class="share-opt-icon">\u2461</span>
            <span class="share-opt-body">
              <span class="share-opt-title">HTML\u30D5\u30A1\u30A4\u30EB\u3068\u3057\u3066\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9</span>
              <span class="share-opt-desc">${filename} \u540D\u3067\u4FDD\u5B58\u3002\u76F8\u624B\u306B\u30D5\u30A1\u30A4\u30EB\u3092\u76F4\u63A5\u6E21\u3059\u5834\u5408\u3084\u30AA\u30D5\u30E9\u30A4\u30F3\u3067\u306E\u4FDD\u7BA1\u306B\u3002\u6700\u3082\u78BA\u5B9F\u306A\u624B\u6BB5\u3067\u3059\u3002</span>
              <span class="share-opt-status" data-status="download"></span>
            </span>
          </button>
          <button class="share-opt" data-act="tab">
            <span class="share-opt-icon">\u2462</span>
            <span class="share-opt-body">
              <span class="share-opt-title">\u65B0\u898F\u30BF\u30D6\u3067\u81EA\u5206\u3060\u3051\u30D7\u30EC\u30D3\u30E5\u30FC</span>
              <span class="share-opt-desc">\u3053\u306E\u7AEF\u672B\u3067\u5185\u5BB9\u3092\u78BA\u8A8D\u3059\u308B\u3060\u3051\u306E\u7528\u9014\u3002\u4ED6\u8005\u306F\u958B\u3051\u307E\u305B\u3093\uFF08\u30DD\u30C3\u30D7\u30A2\u30C3\u30D7\u30D6\u30ED\u30C3\u30AF\u3067\u5931\u6557\u3059\u308B\u3053\u3068\u304C\u3042\u308A\u307E\u3059\uFF09\u3002</span>
              <span class="share-opt-status" data-status="tab"></span>
            </span>
          </button>
        </div>
        <div class="share-publish-results" aria-live="polite"></div>
        <div class="share-modal-foot">
          LBT ${window.LBT_VERSION || "v64r45"} \u2014 Shift+Escape \u3067\u3082\u9589\u3058\u3089\u308C\u307E\u3059
        </div>
      </div>
    </div>
  `;
  document.body.appendChild(root);
  const dialog = root.querySelector(".share-modal");
  const focusableSelector = 'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
  const close = () => {
    root.remove();
    document.removeEventListener("keydown", onKey);
    if (previouslyFocused && previouslyFocused.isConnected && typeof previouslyFocused.focus === "function") previouslyFocused.focus();
  };
  const onKey = (e) => {
    if (e.key === "Escape") {
      close();
      return;
    }
    if (e.key !== "Tab" || !dialog) return;
    const focusable = Array.from(dialog.querySelectorAll(focusableSelector)).filter((el) => !el.disabled && el.getAttribute("aria-hidden") !== "true");
    if (!focusable.length) {
      e.preventDefault();
      dialog.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      e.preventDefault();
      first.focus();
    }
  };
  document.addEventListener("keydown", onKey);
  root.querySelector('[data-act="publish"]')?.focus();
  root.querySelectorAll("[data-close]").forEach((el) => {
    el.addEventListener("click", (e) => {
      // 背景そのものを押した時だけ閉じる。currentTarget は子要素のクリックでも
      // 常に背景になるため、共有発行・URLコピーの結果表示を消してしまう。
      if (e.target === el) close();
    });
  });
  const setStatus = (act, cls, msg) => {
    const el = root.querySelector(`[data-status="${act}"]`);
    if (!el) return;
    el.className = "share-opt-status " + (cls || "");
    el.textContent = msg || "";
  };
  const setDisabled = (act, on) => {
    const btn = root.querySelector(`[data-act="${act}"]`);
    if (btn) btn.disabled = !!on;
  };
  const actions = {
    async tab() {
      setStatus("tab", "is-progress", "\u8D77\u52D5\u4E2D\u2026");
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      let win = null;
      try {
        // "noopener" を付けると仕様上 window.open は常に null を返し、成否を
        // 判定できずタブが開いても「ブロックされました」と誤表示される。
        // 成否は戻り値で判定するため、ここでは付けない。
        win = window.open(url, "_blank");
      } catch (e) {
      }
      await new Promise((r) => setTimeout(r, 120));
      if (win && !win.closed) {
        setTimeout(() => {
          try {
            URL.revokeObjectURL(url);
          } catch (e) {
          }
        }, 6e4);
        setStatus("tab", "is-ok", "\u2713 \u65B0\u898F\u30BF\u30D6\u3067\u958B\u304D\u307E\u3057\u305F");
      } else {
        try {
          URL.revokeObjectURL(url);
        } catch (e) {
        }
        setStatus("tab", "is-err", "\u2717 \u30DD\u30C3\u30D7\u30A2\u30C3\u30D7\u304C\u30D6\u30ED\u30C3\u30AF\u3055\u308C\u307E\u3057\u305F\u3002\u2461\u301C\u2463\u3092\u8A66\u3057\u3066\u304F\u3060\u3055\u3044");
      }
    },
    async download() {
      setStatus("download", "is-progress", "\u751F\u6210\u4E2D\u2026");
      try {
        const blob = new Blob([html], { type: "text/html;charset=utf-8" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => {
          try {
            URL.revokeObjectURL(a.href);
          } catch (e) {
          }
        }, 1e3);
        setStatus("download", "is-ok", `\u2713 ${filename} \u3092\u4FDD\u5B58`);
      } catch (e) {
        setStatus("download", "is-err", "\u2717 \u30C0\u30A6\u30F3\u30ED\u30FC\u30C9\u5931\u6557");
      }
    },
    async publish() {
      setStatus("publish", "is-progress", "\u516C\u958B\u3092\u958B\u59CB\u3057\u307E\u3059\u2026");
      try {
        if (!window.LBT_shareLink?.createPublishedUrl) throw new Error("\u5171\u6709URL\u751F\u6210\u30E2\u30B8\u30E5\u30FC\u30EB\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u30DA\u30FC\u30B8\u3092\u518D\u8AAD\u307F\u8FBC\u307F\u3057\u3066\u304F\u3060\u3055\u3044");
        const shareImageCheck = window.LBT_shareLink.validateShareImageForPublish?.(state);
        if (shareImageCheck && !shareImageCheck.ok) throw new Error(shareImageCheck.message);
        const r = await window.LBT_shareLink.createPublishedUrl(state, LBT_SHARE_VIEWER_URL);
        const routeLabel = r.strategy === "cloudflare-kv" ? "Cloudflare共有HTML（OGP対応）" : r.strategy === "rentry" || r.strategy === "telegraph" ? "LBT共有ページで自動復元" : "自己完結URL";
        const tag = `${routeLabel}\uFF08${r.length.toLocaleString()}\u6587\u5B57\uFF09${r.reused ? "\u30FB\u76F4\u8FD1URL\u3092\u518D\u5229\u7528" : ""}`;
        // 非同期処理後でも自動コピーを試みる。ブラウザが拒否しても、下の入力欄と
        // ボタンで同じURLを手動コピーできるため、共有結果を失わない。
        let copied = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(r.url);
            copied = true;
          }
        } catch (e) {
          copied = false;
        }
        if (!copied) {
          try {
            const ta = document.createElement("textarea");
            ta.value = r.url;
            ta.style.cssText = "position:fixed;opacity:0;pointer-events:none";
            document.body.appendChild(ta);
            ta.focus();
            ta.select();
            copied = !!(document.execCommand && document.execCommand("copy"));
            ta.remove();
          } catch (e) {
            copied = false;
          }
        }
        setStatus("publish", "is-ok", copied
          ? `✓ ${r.reused ? "直近の共有URLを再利用してコピーしました" : "共有URLをコピーしました"}。Discordへそのまま貼り付けてください。 ${tag}`
          : `${r.reused ? "直近の共有URLを再利用しました" : "共有URLを発行しました"}。下の「Discordへ貼るURLをコピー」を押してください。 ${tag}`);
        // 主URLはDiscordへ貼る対象として常に最初に見せ、手動コピーもここで完結させる。
        const statusEl = root.querySelector('[data-status="publish"]');
        if (statusEl) {
          const resultArea = root.querySelector(".share-publish-results");
          resultArea.querySelectorAll(".share-url-field,.share-url-backups,.share-publish-card").forEach((el) => el.remove());
          const preview = r.preview || {};
          const summary = document.createElement("div");
          summary.className = "share-publish-card";
          const cardTitle = document.createElement("div");
          cardTitle.className = "share-publish-card-title";
          cardTitle.textContent = copied ? "共有内容を確認 — コピー済み" : "共有内容を確認 — 手動コピー待ち";
          const persona = document.createElement("div");
          persona.className = "share-publish-card-persona";
          persona.textContent = preview.personaName || state.personaSrc?.name || state.charName || "名称未設定";
          const stats = document.createElement("div");
          stats.className = "share-publish-card-stats";
          stats.textContent = `HP ${preview.hp || "?"} / SAN ${preview.san || "?"} / SPD ${state.speed || "?"}`;
          const syncText = preview.syncMax ? `${preview.syncRank ? `同期${preview.syncRank} / ` : ""}MAX` : preview.syncRank ? `同期${preview.syncRank}` : "同期未設定";
          const meta = document.createElement("div");
          meta.className = "share-publish-card-meta";
          meta.textContent = `${r.reused ? "直近URLを再利用" : "新しい共有URLを発行"} · ${syncText} · OGP: ${state.shareImageData ? "手動画像" : "自動生成カード"}`;
          summary.append(cardTitle, persona, stats, meta);
          resultArea.appendChild(summary);
          const addUrlField = (parent, entry, primary) => {
            const wrap = document.createElement("div");
            wrap.className = "share-url-field";
            wrap.style.cssText = primary ? "margin-top:8px;padding:8px;border:1px solid rgba(200,168,75,.55);background:rgba(200,168,75,.06)" : "display:flex;gap:6px;margin-top:6px";
            const label = document.createElement("div");
            label.textContent = entry.label;
            label.style.cssText = primary ? "font-size:11px;font-weight:700;color:var(--gold,#c8a84b);margin-bottom:5px" : "align-self:center;font-size:10px;white-space:nowrap;color:var(--muted,#a59d8a)";
            const row = document.createElement("div");
            row.style.cssText = "display:flex;gap:6px;min-width:0";
            const inp = document.createElement("input");
            inp.className = "input";
            inp.readOnly = true;
            inp.value = entry.url;
            inp.style.cssText = "flex:1;min-width:0;font-family:var(--f-mono);font-size:11px";
            inp.addEventListener("click", () => { inp.select(); });
            const cpBtn = document.createElement("button");
            cpBtn.className = "btn btn-sm";
            cpBtn.textContent = primary ? "Discordへ貼るURLをコピー" : "予備URLをコピー";
            cpBtn.addEventListener("click", async () => {
              inp.select();
              let ok = false;
              try { await navigator.clipboard.writeText(inp.value); ok = true; } catch (e) {
                try { ok = document.execCommand && document.execCommand("copy"); } catch (e2) {}
              }
              cpBtn.textContent = ok ? "✓ コピー済" : "選択済み：Ctrl+Cでコピー";
              if (!ok) inp.focus();
              setTimeout(() => { cpBtn.textContent = primary ? "Discordへ貼るURLをコピー" : "予備URLをコピー"; }, 2200);
            });
            if (primary) wrap.appendChild(label); else row.appendChild(label);
            row.appendChild(inp);
            row.appendChild(cpBtn);
            wrap.appendChild(row);
            parent.appendChild(wrap);
          };
          addUrlField(resultArea, { label: copied ? "Discordへ貼るURL（コピー済み）" : "Discordへ貼るURL", url: r.url }, true);
          if ((r.backups || []).length) {
            const backups = document.createElement("details");
            backups.className = "share-url-backups";
            backups.style.cssText = "margin-top:6px;font-size:11px;color:var(--muted,#a59d8a)";
            const summary = document.createElement("summary");
            summary.textContent = "予備URL（通常は使いません）";
            summary.style.cssText = "cursor:pointer;color:var(--muted,#a59d8a)";
            backups.appendChild(summary);
            const help = document.createElement("div");
            help.textContent = "主URLが開けない場合だけ、こちらをコピーして使ってください。";
            help.style.cssText = "margin:5px 0 2px";
            backups.appendChild(help);
            (r.backups || []).forEach((entry) => addUrlField(backups, { label: `${entry.source} 予備URL`, url: entry.url }, false));
            resultArea.appendChild(backups);
          }
        }
      } catch (e) {
        const message = e.message || "\u516C\u958B\u5931\u6557";
        root.querySelector(".share-publish-results")?.querySelectorAll(".share-url-field,.share-url-backups,.share-publish-card").forEach((el) => el.remove());
        const retry = /\u5171\u6709\u753B\u50CF.*(?:\u898F\u5B9A\u91CF|\u518D\u30A2\u30C3\u30D7\u30ED\u30FC\u30C9|\u5F62\u5F0F)/.test(message)
          ? "\u2014 Base info\u3067\u5171\u6709\u753B\u50CF\u3092\u518D\u30A2\u30C3\u30D7\u30ED\u30FC\u30C9\u3057\u3066\u304B\u3089\u3001\u3082\u3046\u4E00\u5EA6\u5171\u6709\u30EA\u30F3\u30AF\u3092\u767A\u884C\u3057\u3066\u304F\u3060\u3055\u3044"
          : "\u2014 \u2460\u30C0\u30A6\u30F3\u30ED\u30FC\u30C9\u304B\u3001\u6642\u9593\u3092\u7F6E\u3044\u3066\u518D\u8A66\u884C\u3057\u3066\u304F\u3060\u3055\u3044";
        setStatus("publish", "is-err", "\u2717 " + message + " " + retry);
      }
    }
    // v52 (I): copyhtml アクションは廃止（用途と食い違うため）
  };
  root.querySelectorAll("[data-act]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const act = btn.dataset.act;
      if (actions[act]) {
        setDisabled(act, true);
        try {
          await actions[act]();
        } finally {
          setDisabled(act, false);
        }
      }
    });
  });
}
function downloadShareSheet(state) {
  const html = buildShareSheetHTML(state);
  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${state.charName || "character"}_sheet.html`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1e3);
}
window.LBT_gen = {
  buildMemo,
  buildPalette,
  buildCcfoliaJSON,
  buildShareSheetHTML,
  openShareSheet,
  downloadShareSheet,
  resolveFormulas,
  collectOwnUniqueScales: ownUniqueScaleCollect,
  detectMTMods,
  computeMoraleLine,
  getActiveEnhancements,
  normalizeImageUrls,
  DEFAULT_STATUS_LIST,
  DEF_FMLS
};
