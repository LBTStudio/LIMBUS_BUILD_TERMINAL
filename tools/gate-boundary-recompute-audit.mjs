// IN PROGRESS — NOT A PASSING GATE.
// 現在の不一致: afterResolution 40 / excludedRecipient 19 /
// recipientUnresolved 10（2,262候補、サンプル上限40）。
// 生JSONの本文が複数効果を改行なしに連結しており、同じ威力句が複数の
// 文脈で出现するため、候補と原文理由の対応付けが一意に定まらない。
// Recompute gate boundary flags from raw JSON text fields without reading the
// stored candidate flags. Uses the rule implementation (doc 37/38/84/188-193)
// extracted from the tool script, applied to raw persona/skill/die text.
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
import { parseEmbeddedJson } from "./embedded-json.mjs";

const html=readFileSync("exports/リンバスTRPG_戦術スキル期待値ランキング.html","utf8");
const script=html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,{id,type:"text",value:"",checked:["includePassive","includeEffect","includeConditional","condDeferred","condStatus","condResource","condStats","condTeam","condTargetStatus","condTargetStats","condTargetType","condTargetAffiliation","condTrigger","condOther"].includes(id),textContent:"",innerHTML:"",hidden:false,nextElementSibling:{textContent:""},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},dataset:{}});return els.get(id);};
const document={getElementById:id=>(id==="persona-data"||id==="appendix-data")?{textContent:html.match(new RegExp('<script id="'+id+'" type="application\\/json">([\\s\\S]*?)<\\/script>'))[1]}:el(id),querySelector:s=>el(s.replace(/^#/,"")),querySelectorAll:()=>[],createElement:()=>({click(){}})};
const ctx={document};vm.createContext(ctx);
vm.runInContext(script+"\nglobalThis.api={records,kindMods,normalizeDbPersona,passiveBonus,skillBonus,deferredSkillBonus};",ctx);
const A=ctx.api;

const data=parseEmbeddedJson(html,"persona-data");
const app=parseEmbeddedJson(html,"appendix-data");
const PEOPLE=[...(data.normal_personas||[]),...(data.tokui_personas||[]),...(data.egos||[]),...app];
const byName=new Map();for(const p of PEOPLE)if(p.name){const a=byName.get(p.name)||[];a.push(p);byName.set(p.name,a);}
const norm=s=>String(s||"").replace(/\s/g,"");

function rawFields(p){
 const out=[p.passive_effect,p.passive_always,p.passives];
 for(const b of [...(p.unique_buffs||[]),...(p.unique||[])])out.push(b.desc);
 for(const s of (p.skills||[])){out.push(s.effect);for(const d of (s.dice||[]))out.push(d.effect);}
 return out.filter(Boolean).map(x=>String(x).replace(/\s/g,""));
}
function pickRaw(persona,record){
 const rolls=(record.dieRows||[]).map(d=>String(d.roll||""));
 for(const p of (byName.get(persona.name)||[]))for(const s of (p.skills||[])){
  const rs=(s.dice||[]).map(d=>String(d.roll||""));
  if(rs.length===rolls.length&&rs.every((x,i)=>x===rs[i]))return p;
 }
 return (byName.get(persona.name)||[])[0]||{};
}
function pickNormalized(raw){
 for(const n of ["通常人格","特異人格","EGO","別冊"]){
  try{const p=A.normalizeDbPersona(raw,n,raw.no||"");if(p&&p.name===raw.name)return p;}catch{}
 }
 return raw;
}

let checked=0;const bad={afterResolution:[],excludedRecipient:[],recipientUnresolved:[]};
for(const r of A.records){
 const raw=pickRaw(r.persona,r);
 const persona=r.persona;
 const skill=r.skill;
 const reasons=[];
 try{reasons.push(...A.passiveBonus(persona,skill).reasons);}catch{}
 try{reasons.push(...A.skillBonus(skill,persona).reasons);}catch{}
 try{reasons.push(...A.deferredSkillBonus(persona,skill).reasons);}catch{}
 for(const text of rawFields(raw)){
  try{for(const x of A.kindMods(text,skill.type,skill.dice,persona,skill).reasons)reasons.push(x);}catch{}
 }
 for(const field of ["passCandidates","effectCandidates"])for(const x of (r[field]||[])){
  if(!x.conditional)continue;
  checked++;
  const src=norm(x.source),xc=norm(x.context);
  const matches=reasons.filter(y=>norm(y.source)===src)
   .sort((a,b)=>{
    const sa=norm(a.context),sb=norm(b.context);
    if(sa===xc&&sb!==xc)return -1;
    if(sb===xc&&sa!==xc)return 1;
    let ca=0,cb=0;
    for(let i=0;i<Math.min(80,xc.length,sa.length);i++){if(xc[i]===sa[i])ca++;else break;}
    for(let i=0;i<Math.min(80,xc.length,sb.length);i++){if(xc[i]===sb[i])cb++;else break;}
    return cb-ca;
   });
  if(!matches.length){
   // 補完系（coexisting/supplement/dice/conditional/deferred）の候補は境界フラグなし。
   for(const k of ["afterResolution","excludedRecipient","recipientUnresolved"])if(!!x[k]&&bad[k].length<40)bad[k].push({p:r.persona.name,s:r.skill.name,src:x.source,stored:!!x[k],recomputed:false,reason:"fallback"});
   continue;
  }
  const y=matches[0];
  for(const k of ["afterResolution","excludedRecipient","recipientUnresolved"]){
   if(!!y[k]!==!!x[k]&&bad[k].length<40)bad[k].push({p:r.persona.name,s:r.skill.name,src:x.source,stored:!!x[k],recomputed:!!y[k],ctx:norm(x.context).slice(0,80)});
  }
 }
}
const out={checked,afterMismatch:bad.afterResolution.length,excludedMismatch:bad.excludedRecipient.length,unresolvedMismatch:bad.recipientUnresolved.length,samples:bad};
writeFileSync("tmp/gate-boundary-recompute.json",JSON.stringify(out,null,1),"utf8");
console.log(JSON.stringify({checked,afterMismatch:bad.afterResolution.length,excludedMismatch:bad.excludedRecipient.length,unresolvedMismatch:bad.recipientUnresolved.length}));
