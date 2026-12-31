import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const stateSource = readFileSync(new URL("../js/state.js", import.meta.url), "utf8");
const personaUiSource = readFileSync(new URL("../js/PersonaCodex.js", import.meta.url), "utf8");
const egoUiSource = readFileSync(new URL("../js/OtherSections.js", import.meta.url), "utf8");

function loadStateReducer(db = {}) {
  const context = {
    window: {
      DB: {
        normal_personas: [],
        tokui_personas: [],
        egos: [],
        default_statuses: [],
        ...db
      }
    },
    console
  };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(stateSource, context, { filename: "state.js" });
  return { reducer: context.window.appReducer, initState: context.window.INIT_STATE };
}

const officialPersona = {
  no: 17,
  name: "同期元人格",
  hp: 120,
  san: 45,
  speed: "1d5",
  bullets: "×",
  res_slash: "普通",
  res_pierce: "抵抗",
  res_blunt: "普通",
  passive_name: "原典パッシブ",
  passive_cond: "",
  passive_always: "",
  passive_effect: "原典の説明",
  skills: [{ rank: "スキル0", name: "原典スキル", type: "斬撃", sin: "傲慢", dice: [{ roll: "2d8", effect: "原典効果" }] }],
  unique_buffs: [],
  keywords: []
};

const originalEgo = {
  no: 1,
  rank: "HE",
  name: "解析元E.G.O",
  resources: "憤怒x2",
  san_cost: 10,
  shards: 60,
  passive_name: "",
  passive_effect: "原典効果",
  unique_buff: "",
  kakusei: { attr: "斬撃", sin: "憤怒", effect: "原典ダイス", dice: [] },
  shinshoku: { attr: "斬撃", sin: "憤怒", effect: "原典侵蝕", dice: [] },
  sub_skills: []
};

test("同期後の保存人格を残したまま、同期前の原典と同期後の版を切り替えられる", () => {
  const { reducer, initState } = loadStateReducer({ normal_personas: [officialPersona] });
  let state = reducer(initState, {
    type: "EQUIP_PERSONA",
    mode: "n",
    no: officialPersona.no,
    src: officialPersona
  });

  state = reducer(state, { type: "PATCH_PERSONA_META", patch: { src: { name: "同期後人格" } } });
  state = reducer(state, { type: "SET_FIELD", field: "hp", value: "240" });
  state = reducer(state, { type: "SAVE_PERSONA_BUILD" });

  const savedBuild = state.roster.personas.find((entry) => entry.mode === "n" && String(entry.no) === "17").build;
  assert.equal(savedBuild.personaSrc.name, "同期後人格");
  assert.equal(savedBuild.hp, "240");

  const sourceView = reducer(state, {
    type: "EQUIP_PERSONA",
    mode: "n",
    no: officialPersona.no,
    src: officialPersona,
    sourceVariant: true
  });
  assert.equal(sourceView.personaViewVariant, "source");
  assert.equal(sourceView.personaSrc.name, "同期元人格");
  assert.equal(sourceView.hp, "120");
  assert.equal(sourceView.roster.personas[0].build.personaSrc.name, "同期後人格");
  assert.equal(sourceView.roster.personas[0].build.hp, "240");

  const savedView = reducer(sourceView, {
    type: "EQUIP_PERSONA",
    mode: "n",
    no: officialPersona.no,
    src: officialPersona
  });
  assert.equal(savedView.personaViewVariant, "saved");
  assert.equal(savedView.personaSrc.name, "同期後人格");
  assert.equal(savedView.hp, "240");
  assert.equal(savedView.roster.personas[0].build.personaSrc.name, "同期後人格");
});

test("原典人格の表示中は、既存の同期後ビルドを直接保存で上書きしない", () => {
  const { reducer, initState } = loadStateReducer({ normal_personas: [officialPersona] });
  const editedBuild = {
    savedAt: 1,
    personaSrc: { ...officialPersona, name: "保持される同期後人格" },
    hp: "230",
    san: "45",
    speed: "1d5",
    skills: [],
    uniqueBuffs: [],
    extraPassives: []
  };
  const base = {
    ...initState,
    roster: {
      ...initState.roster,
      personas: [{ uid: "pr-17", no: 17, mode: "n", build: editedBuild, syncRank: "00", syncMax: false }]
    }
  };
  const sourceView = reducer(base, {
    type: "EQUIP_PERSONA",
    mode: "n",
    no: 17,
    src: officialPersona,
    sourceVariant: true
  });
  const attemptedSave = reducer(sourceView, { type: "SAVE_PERSONA_BUILD" });
  assert.equal(attemptedSave.roster.personas[0].build.personaSrc.name, "保持される同期後人格");
  assert.equal(attemptedSave.roster.personas[0].build.hp, "230");
});

test("解析後E.G.Oと解析前E.G.Oは別々に装備でき、原典を開いても解析後版を失わない", () => {
  const { reducer, initState } = loadStateReducer({ egos: [originalEgo] });
  const analyzedBuild = {
    ...originalEgo,
    name: "解析後E.G.O",
    passive_effect: "編集後の解析効果",
    __variant: "analyzed"
  };
  const base = {
    ...initState,
    roster: {
      ...initState.roster,
      egos: [{ uid: "er-1", no: 1, rank: "HE", analyzed: true, analyzeMax: false, build: analyzedBuild }]
    }
  };

  const sourceView = reducer(base, {
    type: "SET_EGO_SLOT",
    rank: "HE",
    value: { ...originalEgo, __variant: "source" },
    variant: "source"
  });
  assert.equal(sourceView.egoSlots.HE.name, "解析元E.G.O");
  assert.equal(sourceView.egoSlots.HE.__variant, "source");

  const savedView = reducer(sourceView, {
    type: "SET_EGO_SLOT",
    rank: "HE",
    value: originalEgo,
    variant: "analyzed"
  });
  assert.equal(savedView.egoSlots.HE.name, "解析後E.G.O");
  assert.equal(savedView.egoSlots.HE.passive_effect, "編集後の解析効果");
  assert.equal(savedView.egoSlots.HE.__variant, "analyzed");

  const sourceSaveAttempt = reducer(sourceView, { type: "SAVE_EGO_BUILD", rank: "HE" });
  assert.equal(sourceSaveAttempt.roster.egos[0].build.name, "解析後E.G.O");
  assert.equal(sourceSaveAttempt.roster.egos[0].build.passive_effect, "編集後の解析効果");
});

test("解析前E.G.Oを初めて確定保存した場合は、解析後版として所持ライブラリに登録する", () => {
  const { reducer, initState } = loadStateReducer({ egos: [originalEgo] });
  const base = {
    ...initState,
    roster: {
      ...initState.roster,
      egos: [{ uid: "er-1", no: 1, rank: "HE", analyzed: false, analyzeMax: false }]
    },
    egoSlots: { ...initState.egoSlots, HE: { ...originalEgo, __variant: "source", name: "解析元E.G.O" } }
  };
  const saved = reducer(base, { type: "SAVE_EGO_BUILD", rank: "HE" });
  const entry = saved.roster.egos.find((ego) => ego.uid === "er-1");
  assert.equal(entry.analyzed, true);
  assert.equal(entry.build.__variant, "analyzed");
  assert.equal(entry.build.name, "解析元E.G.O");
});

test("UIには人格とE.G.Oの原典／解析後を切り替える選択肢がある", () => {
  assert.match(personaUiSource, /同期前（原典）/);
  assert.match(personaUiSource, /同期後（保存版）/);
  assert.match(personaUiSource, /persona-version-tag/);
  assert.match(personaUiSource, /selectedPersonaVariant === variant/);
  assert.match(personaUiSource, /sourceVariant: variant === "source"/);
  assert.match(personaUiSource, /variant === "source" \? state\.personaViewVariant === "source"/);
  assert.match(personaUiSource, /\(entry\?\.variant \|\| "saved"\) === variant/);
  assert.match(personaUiSource, /const saved = state\.personaViewVariant === "source" \? null/);
  assert.match(egoUiSource, /__variant: "source"/);
  assert.match(egoUiSource, /__variant: "analyzed"/);
  assert.match(egoUiSource, /原典 \/ 解析前/);
  assert.match(egoUiSource, /解析後 \/ 保存版/);
});


test("保存済み人格は原典カードと保存版カードへ分かれ、選択版の情報を維持する", () => {
  const helper = personaUiSource.match(/function expandPersonaVersionEntries\(entries\) \{[\s\S]*?\n\}/);
  assert.ok(helper, "人格カードの版展開ヘルパーが存在する");
  const context = {};
  vm.createContext(context);
  vm.runInContext(`${helper[0]}; globalThis.expand = expandPersonaVersionEntries;`, context);

  const source = { no: 17, name: "原典人格" };
  const saved = { no: 17, name: "保存版人格" };
  const rosterEntry = { build: { personaSrc: saved } };
  const variants = Array.from(context.expand([{ p: saved, source, saved, mode: "n", roster: rosterEntry }]));

  assert.equal(variants.length, 2);
  assert.deepEqual(variants.map((entry) => entry.variant), ["source", "saved"]);
  assert.deepEqual(variants.map((entry) => entry.p.name), ["原典人格", "保存版人格"]);
  assert.equal(variants[0].roster, variants[1].roster);

  const unedited = Array.from(context.expand([{ p: source, mode: "n" }]));
  assert.equal(unedited.length, 1);
  assert.equal(unedited[0].variant, "saved");
  const custom = Array.from(context.expand([{ p: saved, source, saved, mode: "custom", roster: rosterEntry }]));
  assert.equal(custom.length, 1, "カスタム人格は従来どおり一枚だけ");
  assert.equal(custom[0].variant, "saved");
});
