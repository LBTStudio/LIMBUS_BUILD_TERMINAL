import { readFileSync } from "node:fs";
import vm from "node:vm";

const db = JSON.parse(readFileSync(new URL("../data/db.json", import.meta.url), "utf8"));
const context = { window: {}, console, setTimeout, clearTimeout, Blob, URL };
context.globalThis = context;
vm.createContext(context);
vm.runInContext(readFileSync(new URL("../js/generator.js", import.meta.url), "utf8"), context);
const generator = context.window.LBT_gen;

function createState(persona, egoSlots = {}) {
  return {
    charName: persona.name, plName: "", color: "#c8a84b",
    hp: persona.hp, san: persona.san, speed: persona.speed || "1d5", bullets: persona.bullets || "×",
    resS: persona.res_slash || "普通", resP: persona.res_pierce || "普通", resB: persona.res_blunt || "普通",
    initiative: 0, personaSrc: persona, supports: [], enhancements: [], defaultStatuses: null,
    uniqueBuffs: (persona.unique_buffs || []).map((buff, index) => ({
      id: `ub-${index}`, name: buff.name, type: buff.type,
      initial: buff.initial ?? 0, max: buff.max ?? 0, desc: buff.desc || "", place: buff.place || "status"
    })),
    customStatuses: [], egoSlots,
    pas: { name: persona.passive_name || "", cond: persona.passive_cond || "", always: persona.passive_always || "", effect: persona.passive_effect || "" },
    pas2Enabled: false, pas2: { name: "", cond: "", always: "", effect: "" }, deathSupport: null,
    spirit: "", spiritAlways: "", spiritMorale: "", spiritConfuse: "",
    formulas: [], builtinFormulasOverride: {}, autoFml: true, moraleLine: "", extraCmd: "",
    outputExclude: {}, ui: {}, inventory: [],
    skills: (persona.skills || []).map((skill) => ({ ...skill, dice: (skill.dice || []).map((die) => ({ ...die })) }))
  };
}

const personas = [
  ...(db.normal_personas || []).map((persona) => ["通常", persona]),
  ...(db.tokui_personas || []).map((persona) => ["特異点", persona])
];
const egoByRank = {};
for (const ego of db.egos || []) {
  const rank = String(ego.rank || "").toUpperCase();
  if (!egoByRank[rank]) egoByRank[rank] = ego;
}
const representativeEgos = Object.fromEntries(Object.entries(egoByRank));
const cases = [
  ...personas.flatMap(([kind, persona]) => [
    { label: `${kind}/${persona.name}/E.G.O未装備`, state: createState(persona) },
    { label: `${kind}/${persona.name}/代表E.G.O装備`, state: createState(persona, representativeEgos) }
  ])
];
const basePersona = personas[0]?.[1];
for (const ego of db.egos || []) {
  const rank = String(ego.rank || "").toUpperCase();
  cases.push({
    label: `E.G.O/${rank}/${ego.name}`,
    state: createState(basePersona, { [rank]: ego })
  });
}

const records = new Map();
function add(kind, expression, contextLabel) {
  const expr = String(expression ?? "").trim();
  if (!expr) return;
  const key = `${kind}\0${expr}`;
  const found = records.get(key);
  if (found) {
    found.uses++;
    if (found.contexts.length < 4 && !found.contexts.includes(contextLabel)) found.contexts.push(contextLabel);
  } else {
    records.set(key, { kind, expression: expr, uses: 1, contexts: [contextLabel] });
  }
}

let stateCount = 0;
for (const item of cases) {
  stateCount++;
  const { label, state } = item;
  for (const formula of generator.resolveFormulas(state) || []) {
    add("arithmetic", formula.expr, `${label}/${formula.name}`);
  }
  const palette = generator.buildPalette(state) || "";
  for (const line of palette.split("\n")) {
    if (line.startsWith("//")) {
      const assignment = line.match(/^\/\/([^\s=]+)=(.*)$/);
      if (assignment) add("arithmetic", assignment[2], `${label}/palette:${assignment[1]}`);
      continue;
    }
    const token = line.trim().split(/\s+/, 1)[0];
    // Validate emitted additive-dice commands as commands, not as standalone arithmetic.
    if (/^[sS]?(?:\d|\().*[dD]/.test(token)) {
      add("add-dice", token, `${label}/palette-dice`);
    }
  }
}

const output = {
  bcdiceVersion: "3.17.0",
  scenarioCount: stateCount,
  expressionCount: [...records.values()].filter((r) => r.kind === "arithmetic").length,
  diceCommandCount: [...records.values()].filter((r) => r.kind === "add-dice").length,
  records: [...records.values()]
};
process.stdout.write(JSON.stringify(output));
