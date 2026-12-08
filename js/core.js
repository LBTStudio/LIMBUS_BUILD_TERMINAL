/* LIMBUS BUILD TERMINAL — core.js
   index.html と share.html の両方が最初に読み込む共通ユーティリティ。
   これまで state.js / share-link.js / generator.js / OtherSections.js に
   分散していた重複実装を一本化し、ページ間の動作乖離を防ぐ。 */

(function () {
  "use strict";

  /* ---- 深クローン ---- */
  function cloneJSON(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  /* ---- ステータスラベル正規化 ----
     過去データの「クイック0」「バリア0」はラベルと初期値の混在なので修復する。 */
  function normalizeStatusLabel(label) {
    const value = String(label ?? "").trim();
    return value.replace(/^(クイック|バリア)0+$/u, "$1");
  }

  /* ---- 基本ルールPDFのバフ（303頁）→デバフ（306〜307頁）→中立バフ（310頁）の掲載順 ----
     人格候補・E.G.O検索・出力で共通して使い、PDF外の弾丸は標準一覧の最後に置く。 */
  const PDF_KEYWORD_ORDER = [
    "パワー", "忍耐", "クイック", "保護", "充電", "呼吸", "ダメージ量増加",
    "虚弱", "武装解除", "束縛", "脆弱", "火傷", "沈潜", "出血", "恐慌", "破裂", "振動", "ダメージ量減少", "毒", "麻痺",
    "バリア", "弾丸"
  ];

  /* ---- キーワードのルールブック定義（ホバー用） ----
     基本ルールPDF「バフ一覧」304〜305頁・「デバフ一覧」307〜308頁・
     「中立バフ」311頁・「最大弾丸数・保有弾丸数」の本文を1行に整えた引用。
     原文は data/provenance/core.txt（303〜312頁）。
     キーワードチップの title がこの辞書を唯一の権威として読む。
     辞書に無い語（DB独自のキーワード）は title を付けない——
     ルール文を捏造しないため。 */
  const KEYWORD_RULE_TEXT = Object.freeze({
    "パワー": "[1R] パワーの数だけ攻撃スキル威力増加（最大10）",
    "忍耐": "[1R] 忍耐の数だけ守備スキル威力増加（最大10）",
    "クイック": "[1R] 速度がクイックの数だけ増加（最大10）",
    "保護": "[1R] 保護の数だけスキルで受けるHPダメージが減少（最大10）",
    "充電": "消費時に特定スキルの能力が上昇。R終了時、充電が1減少（最大20）",
    "呼吸": "攻撃前、（呼吸の数x5）%の確率でクリティカル攻撃となり、スキルの全ダイスのダメージが2増加し、ダイス数x3だけ呼吸が減少する。R終了時、呼吸が1減少（最大99）",
    "ダメージ量増加": "[1R] スキルで与えるダメージ量が数値だけ増加する（最大10）",
    "虚弱": "[1R] 虚弱の数だけ攻撃スキル威力減少（最大10）",
    "武装解除": "[1R] 武装解除の数だけ守備スキル威力減少（最大10）",
    "束縛": "[1R] 速度が束縛の数だけ減少（最大10）",
    "脆弱": "[1R] 脆弱の数だけスキルで受けるHPダメージが増加（最大10）",
    "火傷": "R終了時、火傷の数だけHPダメージを受けて火傷の数を半減（最大99）",
    "沈潜": "R終了時、沈潜の数だけSANダメージを受けて沈潜の数を半減。SANが存在しない、または0なら代わりに沈潜の数の半分だけHPダメージを受けて沈潜の数を半減（最大99）",
    "出血": "[1R] 攻撃スキルのダイスロール時、出血の数だけHPダメージを受ける（最大99）",
    "恐慌": "[1R] 攻撃スキルのダイスロール時、恐慌の数だけSANダメージを受ける（最大99）",
    "破裂": "破裂爆発を受けた時、破裂の数だけHPダメージを受ける。R終了時、1減少（最大99）",
    "振動": "振動爆発を受けた時、振動の数だけSANダメージを受ける。R終了時、1減少（最大99）",
    "ダメージ量減少": "[1R] スキルで与えるダメージ量が数値だけ減少する（最大10）",
    "毒": "R終了時、毒の数だけダメージを受け数値を半減（最大99）",
    "麻痺": "[1R] 麻痺の数÷2だけ、スキルの全ダイスのd値が減少。麻痺の数が1の時は、代わりに1減少（最大10）",
    "バリア": "[1R] バリアの数だけ被ダメージをカットし、カットしたダメージ分バリアが減少（最大1000）",
    /* 煙は DB キーワード（4人格が参照）だが基本ルール p.311「中立バフ」に定義がある。
       2026-12-08 攻撃的レビュー P37 でホバー辞書との差分を検出し、原典
       （data/provenance/core.txt p.311）照合のうえ追加した。 */
    "煙": "煙の数だけ受けるダメージが増加し、与えるダメージが煙÷2だけ増加。R終了時、1減少（最大10）",
    "弾丸": "弾丸を使う人格は、セッション開始時に最大弾丸数だけ弾丸を獲得し、それを保有弾丸数として扱う。保有弾丸数は戦闘終了時に4発だけ回復する（最大弾丸数を超えない）"
  });

  /* ---- 同期ランク正規化 ---- */
  function normalizeSyncRank(raw) {
    const v = String(raw || "");
    return ["0", "00", "000"].includes(v) ? v : null;
  }

  /* ---- 全角→半角変換 ---- */
  function toHalfWidth(value, opts) {
    let s = String(value ?? "");
    s = s.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    if (opts && opts.digitsOnly) return s;
    s = s.replace(/[Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0));
    s = s.replace(/：/g, ":").replace(/＋/g, "+").replace(/－|ー/g, "-");
    s = s.replace(/（/g, "(").replace(/）/g, ")").replace(/　/g, " ");
    return s;
  }

  /* ---- DB 検索ヘルパー ----
     String() coercion で数値/文字列の混在する no を統一的に照合する。
     strict === と String() 比較がファイルごとに混在していたlatentバグの解消。 */
  function findPersona(db, mode, no, name) {
    if (!db) return null;
    const pool = mode === "n" ? db.normal_personas : mode === "t" ? db.tokui_personas : null;
    if (!Array.isArray(pool)) return null;
    const found = pool.find((p) => String(p?.no ?? "") === String(no ?? ""));
    if (!found) return null;
    if (name && String(found.name) !== String(name)) return null;
    return found;
  }

  function findEgo(db, rank, no) {
    if (!db || !Array.isArray(db.egos)) return null;
    return db.egos.find((e) => String(e?.rank ?? "") === String(rank ?? "") && String(e?.no ?? "") === String(no ?? "")) || null;
  }

  function findByName(rows, name) {
    if (!Array.isArray(rows)) return null;
    return rows.find((r) => r?.name === name) || null;
  }

  /* ---- DB 参照データのリフレッシュ ----
     ビルドスナップショットには装備時点の DB コピーが保存される。
     DB が更新（エラッタ等）されると、古いコピーがローカルセーブ・共有リンクの
     両経路から復元され続ける。DB に同名で存在する公式由来レコードのみを最新へ
     更新し、ユーザーが手動追加したもの（DB に無い名前）は保護する。 */
  function refreshUniqueBuffsFromDB(uniqueBuffs, dbBuffs) {
    if (!Array.isArray(uniqueBuffs) || !Array.isArray(dbBuffs)) return uniqueBuffs;
    return uniqueBuffs.map((ub) => {
      const dbBuff = dbBuffs.find((db) => db.name === ub.name);
      if (!dbBuff) return ub;
      return {
        ...ub,
        desc: dbBuff.desc,
        type: dbBuff.type || ub.type,
        initial: ub.initialManual === true ? ub.initial : dbBuff.initial,
        max: ub.maxManual === true ? ub.max : (dbBuff.max || 20),
        place: dbBuff.place || ub.place
      };
    });
  }

  function refreshSupportsFromDB(supports, db) {
    if (!Array.isArray(supports) || !db) return supports;
    const rows = db.support_passives || [];
    return supports.map((s) => {
      const dbRec = findByName(rows, s.name);
      if (!dbRec) return s;
      return { ...s, cond: dbRec.cond, effect: dbRec.effect, lp: dbRec.lp, type: dbRec.type || s.type };
    });
  }

  function refreshDeathSupportFromDB(deathSupport, db) {
    if (!deathSupport?.name || !db) return deathSupport;
    const dbRec = findByName(db.death_passives || [], deathSupport.name);
    if (!dbRec) return deathSupport;
    return { ...deathSupport, cond: dbRec.cond, effect: dbRec.effect, lp: dbRec.lp };
  }

  function refreshEnhancementsFromDB(enhancements, db) {
    if (!Array.isArray(enhancements) || !db) return enhancements;
    const rows = [...(db.normal_enhancements || []), ...(db.special_enhancements || [])];
    return enhancements.map((e) => {
      const dbRec = findByName(rows, e.name);
      if (!dbRec) return e;
      return { ...e, effect: dbRec.effect || e.effect };
    });
  }

  function refreshSpiritFromDB(state, db) {
    if (!state?.spirit || !db) return state;
    const dbSpirit = findByName(db.spirits || [], state.spirit);
    if (!dbSpirit) return state;
    return {
      ...state,
      spiritAlways: dbSpirit.always_effect || "",
      spiritMorale: dbSpirit.morale_effect || "",
      spiritConfuse: dbSpirit.confuse_effect || ""
    };
  }

  /* ---- スキル・固有バフ・ダイスの成形 ----
     EQUIP_PERSONA / draft import / share snapshot / UI 再読込の 8 箇所に
     分散していた成形ロジックを一本化する。 */
  function normalizeDice(d) {
    const dval = d?.dval ?? d?.d ?? "";
    return {
      roll: d?.roll || "",
      dval,
      d: d?.d ?? dval,
      plus: !!(d?.plus ?? d?.dPlus),
      dPlus: !!(d?.dPlus ?? d?.plus),
      dCnt: !!d?.dCnt,
      effect: d?.effect || ""
    };
  }

  function shapeSkillFromDB(sk, i, idPrefix) {
    return {
      id: `${idPrefix || "sk"}-${Date.now()}-${i}`,
      rank: sk.rank || `スキル${i}`,
      derived_from: sk.derived_from || "",
      derived_index: sk.derived_index,
      derived_condition: sk.derived_condition || "",
      type: sk.type || "",
      sin: sk.sin || "",
      aoe: sk.aoe || "",
      aoeCount: sk.aoeCount || "",
      name: sk.name || "",
      effect: sk.effect || "",
      dice: (sk.dice || []).map(normalizeDice),
      quick: ""
    };
  }

  function shapeUniqueBuffFromDB(b, i, idPrefix) {
    return {
      id: `${idPrefix || "ub"}-${Date.now()}-${i}`,
      name: normalizeStatusLabel(b.name || ""),
      type: b.type || "バフ",
      initial: b.initial !== void 0 ? b.initial : 0,
      max: b.max || 20,
      desc: b.desc || "",
      place: b.place || "status",
      noST: b.noST === true
    };
  }

  /* ---- クリップボードコピー ----
     clipboard API → hidden-textarea execCommand フォールバックの統一実装。 */
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return ok;
      } catch (_) {
        return false;
      }
    }
  }

  /* ---- 安全実行ヘルパー ----
     エラーを投得る操作を silent-fail させるための統一インターフェース。
     空の catch ブロックを散らさず、意図が明確な形で失敗を扱う。 */
  function safe(fn, fallback) {
    try { return fn(); } catch (_) { return typeof fallback === "function" ? fallback() : fallback; }
  }

  /* ---- 画像圧縮（共有OGP画像・アカウントアイコンで共有） ----
     同じ ladder を二箇所に書くと、片方だけが改善されて
     「アイコンは軽いが共有画像は重い」というズレが生じる。
     サイズ制限・品質・縦長フォーカスは呼び出し側の options で決める。 */
  const COMPRESS_SIZES = [1200, 1080, 960, 840, 720, 640, 560];
  const COMPRESS_QUALITIES = [0.86, 0.82, 0.78, 0.74, 0.7, 0.66, 0.62, 0.58];
  const COMPRESS_MAX_INPUT_BYTES = 15 * 1024 * 1024;
  function readBlobAsDataURL(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("画像データを読み込めませんでした"));
      reader.onload = () => resolve(String(reader.result || ""));
      reader.readAsDataURL(blob);
    });
  }
  async function compressImageToDataUrl(file, options) {
    const opts = options || {};
    const label = opts.label || "画像";
    const targetBytes = opts.targetBytes || 32 * 1024;
    const aspect = opts.aspect || 630 / 1200;
    const sizes = opts.sizes || COMPRESS_SIZES;
    const qualities = opts.qualities || COMPRESS_QUALITIES;
    const background = opts.background || "#0e0b09";
    if (!file || !/^image\/(png|jpeg|webp)$/i.test(file.type)) throw new Error("PNG・JPEG・WebP画像を選択してください");
    if (file.size > COMPRESS_MAX_INPUT_BYTES) throw new Error(`${label}は15MB以下にしてください`);
    const sourceUrl = URL.createObjectURL(file);
    try {
      const source = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("画像を展開できませんでした"));
        image.src = sourceUrl;
      });
      for (const width of sizes) {
        const height = Math.round(width / aspect);
        const sourceRatio = source.naturalWidth / source.naturalHeight;
        const targetRatio = width / height;
        /* 縦長の立ち絵はcontainだと左右の余白が大きくなり主題が小さく見える。
           OGPでは上半身・顔が読めることを優先してcoverへ切り替え、上寄りへ自動フォーカスする。 */
        const portraitFocus = opts.portraitFocus !== false && sourceRatio < targetRatio * 0.82;
        const scale = portraitFocus
          ? Math.max(width / source.naturalWidth, height / source.naturalHeight)
          : Math.min(width / source.naturalWidth, height / source.naturalHeight);
        const drawWidth = Math.round(source.naturalWidth * scale);
        const drawHeight = Math.round(source.naturalHeight * scale);
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d", { alpha: false });
        context.fillStyle = background;
        context.fillRect(0, 0, width, height);
        context.imageSmoothingEnabled = true;
        context.imageSmoothingQuality = "high";
        const drawX = Math.round((width - drawWidth) / 2);
        const drawY = portraitFocus
          ? Math.round(height * 0.36 - drawHeight * 0.18)
          : Math.round((height - drawHeight) / 2);
        context.drawImage(source, drawX, drawY, drawWidth, drawHeight);
        for (const quality of qualities) {
          const webp = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality));
          if (webp && /^image\/webp$/i.test(webp.type) && webp.size <= targetBytes) {
            return { data: await readBlobAsDataURL(webp), bytes: webp.size, width, height, mime: webp.type };
          }
          const jpeg = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
          if (jpeg && jpeg.size <= targetBytes) {
            return { data: await readBlobAsDataURL(jpeg), bytes: jpeg.size, width, height, mime: jpeg.type };
          }
        }
      }
      throw new Error(`${label}を規定の容量（${Math.floor(targetBytes / 1024)}KB）へ収まりませんでした。別の画像を選んでください`);
    } finally {
      URL.revokeObjectURL(sourceUrl);
    }
  }

  /* ---- 公開 ---- */
  window.LBT_core = Object.freeze({
    cloneJSON,
    normalizeStatusLabel,
    PDF_KEYWORD_ORDER,
    KEYWORD_RULE_TEXT,
    normalizeSyncRank,
    toHalfWidth,
    findPersona,
    findEgo,
    findByName,
    refreshUniqueBuffsFromDB,
    refreshSupportsFromDB,
    refreshDeathSupportFromDB,
    refreshEnhancementsFromDB,
    refreshSpiritFromDB,
    normalizeDice,
    shapeSkillFromDB,
    shapeUniqueBuffFromDB,
    copyText,
    compressImageToDataUrl,
    safe
  });

  /* 下位互換: 既存コードが window.LBT_PDF_KEYWORD_ORDER を直接参照するため。 */
  window.LBT_PDF_KEYWORD_ORDER = PDF_KEYWORD_ORDER;

  /* localStorage キーの単一定義。state.js と OtherSections.js が参照する。
     ハードコードが分散すると、キー名変更時に一部の操作だけが機能しなくなる。 */
  window.LBT_STORAGE_KEYS = Object.freeze({ STATE: "lbt_v46_state" });
})();