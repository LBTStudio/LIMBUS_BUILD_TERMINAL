/* ---------------------------------------------------------------------------
   PersonaSearch.js
   人格の文章検索と、共通ルール用語辞書の検索を同じ入力から提供する。
   元DBの keywords は編集・再分類せず、検索時だけ全フィールドを横断する。
--------------------------------------------------------------------------- */
(function (global) {
  "use strict";

  function normalizeSearchText(value) {
    return String(value == null ? "" : value)
      .normalize("NFKC")
      .toLocaleLowerCase("ja")
      .replace(/[［］【】「」『』\[\]]/gu, " ")
      .replace(/\s+/gu, " ")
      .trim();
  }

  function queryTokens(query) {
    return normalizeSearchText(query).split(/\s+/u).filter(Boolean);
  }

  function fieldText(value) {
    if (value == null) return "";
    if (typeof value === "string" || typeof value === "number") return String(value).trim();
    if (Array.isArray(value)) return value.map(fieldText).filter(Boolean).join(" ");
    if (typeof value === "object") {
      const keys = ["name", "label", "value", "text", "desc", "description", "effect", "type", "cond", "condition", "always", "rank", "roll"];
      return keys.map((key) => fieldText(value[key])).filter(Boolean).join(" ");
    }
    return "";
  }

  function collectPersonaFields(persona) {
    const rows = [];
    if (!persona || typeof persona !== "object") return rows;

    const add = (label, value, kind, source) => {
      const text = fieldText(value);
      if (!text) return;
      rows.push({ label, value: text, kind: kind || "meta", source: source || "" });
    };

    add("人格名", persona.name, "identity");
    add("人格番号", persona.no, "meta");
    add("所属", persona.affiliation, "meta");
    add("弾丸", persona.bullets, "meta");

    (Array.isArray(persona.keywords) ? persona.keywords : []).forEach((value) => add("キーワード", value, "keyword"));
    (Array.isArray(persona.self_status) ? persona.self_status : Array.isArray(persona.selfStatus) ? persona.selfStatus : [])
      .forEach((value) => add("自己管理状態", value, "effect"));

    add("パッシブ名", persona.passive_name, "name");
    add("パッシブ発動条件", persona.passive_cond, "effect", "パッシブ");
    add("パッシブ常時効果", persona.passive_always, "effect", "パッシブ");
    add("パッシブ効果", persona.passive_effect, "effect", "パッシブ");

    const extraPassives = [
      ...(Array.isArray(persona.extra_passives) ? persona.extra_passives : []),
      ...(Array.isArray(persona.extraPassives) ? persona.extraPassives : [])
    ];
    extraPassives.forEach((passive, index) => {
      if (!passive || typeof passive !== "object") return;
      const source = passive.name || ("追加パッシブ" + (index + 1));
      add("追加パッシブ名", passive.name, "name", source);
      add("追加パッシブ発動条件", passive.cond || passive.condition, "effect", source);
      add("追加パッシブ常時効果", passive.always, "effect", source);
      add("追加パッシブ効果", passive.effect || passive.desc || passive.description, "effect", source);
    });

    const uniqueBuffs = [
      ...(Array.isArray(persona.unique_buffs) ? persona.unique_buffs : []),
      ...(Array.isArray(persona.uniqueBuffs) ? persona.uniqueBuffs : [])
    ];
    uniqueBuffs.forEach((buff, index) => {
      if (!buff || typeof buff !== "object") return;
      const source = buff.name || ("固有効果" + (index + 1));
      add("固有効果名", buff.name, "name", source);
      add("固有効果種別", buff.type, "meta", source);
      add("固有効果説明", buff.desc || buff.effect || buff.description, "effect", source);
    });

    (Array.isArray(persona.skills) ? persona.skills : []).forEach((skill, index) => {
      if (!skill || typeof skill !== "object") return;
      const source = skill.name || skill.rank || ("戦術スキル" + (index + 1));
      add("スキル名", skill.name, "name", source);
      add("スキル番号", skill.rank, "meta", source);
      add("スキル種別", skill.type, "meta", source);
      add("スキル属性", skill.sin, "meta", source);
      add("広域情報", skill.aoe, "meta", source);
      add("スキル効果", skill.effect, "effect", source);
      (Array.isArray(skill.dice) ? skill.dice : []).forEach((die, dieIndex) => {
        if (!die || typeof die !== "object") return;
        const dieSource = source + " / ダイス" + (dieIndex + 1);
        add("ダイス威力", die.roll, "meta", dieSource);
        add("ダイス効果", die.effect, "effect", dieSource);
      });
    });

    return rows;
  }

  function matchingClause(value, query) {
    const token = queryTokens(query)[0] || "";
    const clauses = String(value || "").split(/[\n。！？；;]/u).map((part) => part.trim()).filter(Boolean);
    return clauses.find((part) => normalizeSearchText(part).includes(token)) || String(value || "");
  }

  /*
   * 効果の意味分類は、検索語の直後にある動詞・条件だけを根拠にする。
   * 同じ文に別の状態異常への付与が書かれているだけでは「付与」と誤判定しない。
   */
  function classifyEffectRelation(value, query) {
    const token = queryTokens(query)[0] || "";
    if (!token) return "効果文一致";
    const clause = normalizeSearchText(matchingClause(value, query));
    const at = clause.indexOf(token);
    if (at < 0) return "効果文一致";

    const after = clause.slice(at + token.length, at + token.length + 32);
    if (/^付与量/u.test(after)) return "付与量補正";

    const directAction = after.match(/^\s*(?:状態)?\s*(?:[0-9０-９]+)?\s*(?:を|が|は|に|へ)?\s*(?:(?:自分|自身|対象|敵|味方|メインターゲット)\s*(?:に|へ)?)?\s*(?:[0-9０-９]+)?\s*(付与|与える|得る|獲得|消費|解除|除去|変換|蓄積|減少)/u);
    if (directAction) {
      const action = directAction[1];
      if (action === "付与" || action === "与える") return "付与";
      if (action === "得る" || action === "獲得") return "獲得";
      if (action === "蓄積") return "蓄積";
      if (action === "消費") return "消費";
      if (action === "解除" || action === "除去") return "解除・除去";
      if (action === "減少") return "減少";
      if (action === "変換") return "変換";
    }
    if (/^を[^、，。]{1,12}(?:に)?変換/u.test(after)) return "変換";

    if (/(?:の数|数値|が[0-9０-９]*(?:以上|以下|未満|なら|の場合|の時)|(?:以上|以下|未満)|ごとに|保有|所持|参照|状態なら|がある|が無い|がない|に応じて|条件)/u.test(after)
        || /(?:保有|所持|参照|に応じて|条件)/u.test(clause.slice(Math.max(0, at - 12), at))) {
      return "条件・参照";
    }
    return "効果文一致";
  }

  function makeExcerpt(value, query, limit = 132) {
    const compact = String(value || "").replace(/\s+/gu, " ").trim();
    if (compact.length <= limit) return compact;
    const token = queryTokens(query).sort((a, b) => b.length - a.length)[0] || "";
    const index = compact.indexOf(token);
    if (index < 0) return compact.slice(0, limit - 1) + "…";
    const start = Math.max(0, index - Math.floor((limit - token.length) / 2));
    const end = Math.min(compact.length, start + limit);
    return (start > 0 ? "…" : "") + compact.slice(start, end) + (end < compact.length ? "…" : "");
  }

  function matchPersona(persona, query) {
    const tokens = queryTokens(query);
    if (!tokens.length) return [];
    const matches = collectPersonaFields(persona).filter((field) => {
      const haystack = normalizeSearchText(field.value);
      return tokens.every((token) => haystack.includes(token));
    }).map((field) => ({
      ...field,
      relation: field.kind === "effect"
        ? classifyEffectRelation(field.value, query)
        : field.kind === "name" || field.kind === "identity" ? "名称一致"
          : field.kind === "keyword" ? "キーワード一致" : "情報一致",
      excerpt: makeExcerpt(field.value, query)
    }));

    const priority = { identity: 0, effect: 1, name: 2, keyword: 3, meta: 4 };
    matches.sort((a, b) => (priority[a.kind] ?? 5) - (priority[b.kind] ?? 5));
    const seen = new Set();
    return matches.filter((match) => {
      const key = [match.label, match.source, match.value].join("\u0000");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function searchGlossaryTerms(query, glossaryApi) {
    const tokens = queryTokens(query);
    if (!tokens.length || !glossaryApi) return [];
    const rows = [];
    const official = glossaryApi.officialTerms || {};
    Object.entries(official).forEach(([term, entry]) => {
      if (!entry) return;
      rows.push({
        term,
        category: entry.group || "用語",
        source: entry.source || "ルールブック",
        description: entry.text || "",
        dictionary: "基本ルール"
      });
    });
    const pack = glossaryApi.packTerms || {};
    Object.entries(pack).forEach(([term, entry]) => {
      if (!Array.isArray(entry)) return;
      rows.push({
        term,
        category: entry[0] || "用語",
        source: entry[1] || "抽出パック",
        description: entry[2] || "",
        dictionary: "抽出パック"
      });
    });

    return rows.map((entry) => {
      const termText = normalizeSearchText(entry.term);
      const detailText = normalizeSearchText([entry.category, entry.source, entry.description].join(" "));
      const nameMatch = tokens.every((token) => termText.includes(token));
      const detailMatch = tokens.every((token) => detailText.includes(token));
      return nameMatch || detailMatch ? {
        ...entry,
        matchType: nameMatch ? "用語名一致" : "説明文中に一致",
        rank: nameMatch ? (termText === tokens.join(" ") ? 0 : 1) : 2
      } : null;
    }).filter(Boolean)
      .sort((a, b) => a.rank - b.rank || a.term.localeCompare(b.term, "ja") || a.source.localeCompare(b.source, "ja"));
  }

  global.LBT_PersonaSearch = Object.freeze({
    normalizeSearchText,
    collectPersonaFields,
    classifyEffectRelation,
    makeExcerpt,
    matchPersona,
    searchGlossaryTerms
  });
})(window);
