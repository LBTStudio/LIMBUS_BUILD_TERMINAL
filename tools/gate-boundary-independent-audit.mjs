// IN PROGRESS — NOT A PASSING GATE.
// Current differential: afterResolution 60 / excludedRecipient 15 /
// recipientUnresolved 13 mismatches over 2,264 conditional candidates.
// Causes: raw JSON concatenates several skills/passives without newlines, so
// the clause window around a source phrase can contain another effect's timing
// or recipient text. Resolving this requires per-page head reconstruction.
// Independent derivation of afterResolution / excludedRecipient / recipientUnresolved
// from raw JSON clause windows (doc 37/38/84/188-193). No tool flag is used as input.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import { parseEmbeddedJson } from "./embedded-json.mjs";

const html=readFileSync("exports/リンバスTRPG_戦術スキル期待値ランキング.html","utf8");
const data=parseEmbeddedJson(html,"persona-data");
const appendix=parseEmbeddedJson(html,"appendix-data");
const PEOPLE=[...(data.normal_personas||[]),...(data.tokui_personas||[]),...(data.egos||[]),...appendix];
const byName=new Map();for(const p of PEOPLE)if(p.name){const a=byName.get(p.name)||[];a.push(p);byName.set(p.name,a);}

const AFTER=/マッチ勝利時|マッチ敗北時|攻撃後|的中時|敵討伐時|R終了時|ターン終了時|相殺時|被攻撃時|被攻撃前|守備成功時|回避成功時/;
const SELF_EXCLUDE=/(?:自分|自身|本人)(?:以外|を除く|を除き|を除いて|を除いた|を除外|を含まない|を含めない|を含まず)/;
const UNRESOLVED=/(?:ランダム|最も|前方|後方|両隣|任意|[0-9０-９]+名)[^。]{0,24}味方|味方[^。]{0,12}(?:ランダム|最も|前方|後方|両隣|任意)/;

// 原典の構造化テキスト（改行・見出しを保持）をコーパス化する。
function provenanceStrings(){
 const dir="data/provenance",out=[];
 const seen=new Set();
 const add=s=>{const v=String(s||"").replace(/\s/g,"");if(v.length>25&&!seen.has(v)){seen.add(v);out.push(v);}};
 const walk=o=>{
  if(typeof o==="string"){add(o);return;}
  if(Array.isArray(o)){for(const x of o)walk(x);return;}
  if(o&&typeof o==="object")for(const v of Object.values(o))walk(v);
 };
 for(const f of readdirSync(dir)){
  if(!/\.json$/.test(f))continue;
  try{walk(JSON.parse(readFileSync(dir+"/"+f,"utf8")));}catch{}
 }
 return out;
}
const PROV=provenanceStrings();
function rawFields(p){
 const out=[];
 const add=(t)=>{const s=String(t||"").replace(/\s/g,"");if(s)out.push(s);};
 add(p.passive_effect);add(p.passive_always);add(p.passives);
 for(const b of [...(p.unique_buffs||[]),...(p.unique||[])])add(b.desc);
 for(const s of (p.skills||[])){add(s.effect);for(const d of (s.dice||[]))add(d.effect);}
 return out;
}
function pickRaw(persona,record){
 const rolls=(record.dieRows||[]).map(d=>String(d.roll||""));
 for(const p of (byName.get(persona.name)||[])){
  for(const s of (p.skills||[])){
   const rs=(s.dice||[]).map(d=>String(d.roll||""));
   if(rs.length===rolls.length&&rs.every((x,i)=>x===rolls[i]))return p;
  }
 }
 return (byName.get(persona.name)||[])[0]||{};
}
function derive(source,context,persona){
 const src=String(source||"").replace(/\s/g,"");
 const ctx=String(context||"").replace(/\s/g,"");
  const field=ctx,at=Math.max(0,ctx.indexOf(src));
 const clauseStart=Math.max(0,field.lastIndexOf("。",at-1)+1,field.lastIndexOf("\n",at-1)+1);
 const before=field.slice(Math.max(clauseStart,at-80),at);
 const after=field.slice(at+src.length,Math.min(field.length,at+src.length+35));
 const afterResolution=!/次のR|次R/.test(before)&&(AFTER.test(field.slice(clauseStart,at))||AFTER.test(before));
 const grant=/^[、。]?を付与/.test(after);
 const excludedRecipient=grant&&(SELF_EXCLUDE.test(before)||/(?:対象|敵|相手)[^。]{0,20}に/.test(before))||/(?:対象|相手|敵)の(?:マッチ威力|威力|スキル威力)/.test(before);
 const unresolved=/(?:味方|キャラクター|人格)(?:に|へ)/.test(before.slice(-24))&&!/(?:味方全員|全ての味方|すべての味方|自分を含む)/.test(before)&&(SELF_EXCLUDE.test(before)||UNRESOLVED.test(before));
 return {afterResolution,excludedRecipient:!!excludedRecipient,recipientUnresolved:!!unresolved,before:before.slice(-70),after:after.slice(0,40)};
}

const script=html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,{id,type:"text",value:"",checked:["includePassive","includeEffect","includeConditional","condDeferred","condStatus","condResource","condStats","condTeam","condTargetStatus","condTargetStats","condTargetType","condTargetAffiliation","condTrigger","condOther"].includes(id),textContent:"",innerHTML:"",hidden:false,nextElementSibling:{textContent:""},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},dataset:{}});return els.get(id);};
const document={getElementById:id=>(id==="persona-data"||id==="appendix-data")?{textContent:html.match(new RegExp('<script id="'+id+'" type="application\\/json">([\\s\\S]*?)<\\/script>'))[1]}:el(id),querySelector:s=>el(s.replace(/^#/,"")),querySelectorAll:()=>[],createElement:()=>({click(){}})};
const ctx={document};vm.createContext(ctx);
vm.runInContext(script+"\nglobalThis.api={records};",ctx);

let checked=0;const bad={afterResolution:[],excludedRecipient:[],recipientUnresolved:[]};
for(const r of ctx.api.records){
 const persona=pickRaw(r.persona,r);
 for(const field of ["passCandidates","effectCandidates"])for(const x of (r[field]||[])){
  if(!x.conditional)continue;
  checked++;
  const d=derive(x.source,x.context,persona);
  for(const k of ["afterResolution","excludedRecipient","recipientUnresolved"]){
   if(d[k]!==!!x[k]&&bad[k].length<60)bad[k].push({p:r.persona.name,s:r.skill.name,src:x.source,tool:!!x[k],derived:d[k],before:d.before,after:d.after});
  }
 }
}
const out={checked,afterMismatch:bad.afterResolution.length,excludedMismatch:bad.excludedRecipient.length,unresolvedMismatch:bad.recipientUnresolved.length,samples:bad};
writeFileSync("tmp/gate-boundary-independent.json",JSON.stringify(out,null,1),"utf8");
console.log(JSON.stringify({checked,afterMismatch:bad.afterResolution.length,excludedMismatch:bad.excludedRecipient.length,unresolvedMismatch:bad.recipientUnresolved.length}));
