// Cross-cutting audit of explicit self-exclusion / other-recipient grants.
// Derives risk clauses from raw JSON only, then checks applied tool candidates.
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
import { parseEmbeddedJson } from "./embedded-json.mjs";

const html=readFileSync("exports/リンバスTRPG_戦術スキル期待値ランキング.html","utf8");
const data=parseEmbeddedJson(html,"persona-data");
const app=parseEmbeddedJson(html,"appendix-data");
const P=[...(data.normal_personas||[]),...(data.tokui_personas||[]),...(data.egos||[]),...app];
const people=new Map();for(const p of P)if(p.name&&!people.has(p.name))people.set(p.name,p);

const SELF_EXCLUDE=/(?:自分|自身|本人)(?:以外|を除く|を除き|を除いて|を除いた|を除外|を含まない|を含めない|を含まず)/;
const GRANT=/(?:に|へ)[^。]{0,40}(?:付与|与える|使用させる)|(?:付与|与える|使用させる)/;
const TARGET_GRANT=/(?:対象|敵)[^。]{0,20}に[^。]{0,30}を(?:付与|与える)|(?:味方|人格)[^。]{0,20}に[^。]{0,30}(?:威力|スキル威力|マッチ威力|ダメージ量)[^。]{0,16}(?:を)?(?:付与|与える)/;

function clauses(p){
 const out=[];
 const push=(label,t)=>{for(const c of String(t||"").replace(/\s/g,"").split(/(?=(?:使用時|使用前|使用後|攻撃前|攻撃後|マッチ開始時|マッチ勝利時|マッチ敗北時|的中時|戦闘開始時|R開始時|R終了時)[:：])|[。]/).filter(Boolean))out.push({label,text:c});};
 push("passive_effect",p.passive_effect);push("passive_always",p.passive_always);push("passives",p.passives);
 for(const b of [...(p.unique_buffs||[]),...(p.unique||[])])push("buff:"+b.name,b.desc);
 for(const s of (p.skills||[])){push("skill:"+s.name,s.effect);for(const d of (s.dice||[]))push("dice:"+s.name,d.effect);}
 return out;
}

const script=html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,{id,type:"text",value:"",checked:["includePassive","includeEffect","includeConditional","condDeferred","condStatus","condResource","condStats","condTeam","condTargetStatus","condTargetStats","condTargetType","condTargetAffiliation","condTrigger","condOther"].includes(id),textContent:"",innerHTML:"",hidden:false,nextElementSibling:{textContent:""},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},dataset:{}});return els.get(id);};
const document={getElementById:id=>(id==="persona-data"||id==="appendix-data")?{textContent:html.match(new RegExp('<script id="'+id+'" type="application\\/json">([\\s\\S]*?)<\\/script>'))[1]}:el(id),querySelector:s=>el(s.replace(/^#/,"")),querySelectorAll:()=>[],createElement:()=>({click(){}})};
const ctx={document};vm.createContext(ctx);
vm.runInContext(script+"\nglobalThis.api={records,conditionModifierEnabled,candidateValue};",ctx);

let clausesScanned=0,selfExcludeClauses=0,targetGrantClauses=0,applied=0;
const bad=[];
for(const r of ctx.api.records){
 const p=people.get(r.persona.name);
 if(!p)continue;
 const cs=clauses(p);
 clausesScanned+=cs.length;
 selfExcludeClauses+=cs.filter(c=>SELF_EXCLUDE.test(c.text)&&GRANT.test(c.text)).length;
 targetGrantClauses+=cs.filter(c=>TARGET_GRANT.test(c.text)).length;
 const appliedCands=(r.passCandidates||[]).concat(r.effectCandidates||[]).filter(x=>ctx.api.conditionModifierEnabled(x)&&ctx.api.candidateValue(x)>0);
 for(const x of appliedCands){
  const src=String(x.source||"").replace(/\s/g,"");
  const xc=String(x.context||"").replace(/\s/g,"");
  const parts=xc.split(/(?=(?:使用時|使用前|使用後|攻撃前|攻撃後|マッチ開始時|マッチ勝利時|マッチ敗北時|的中時|戦闘開始時|R開始時|R終了時)[:：])|[。]/).filter(Boolean);
  const own=parts.find(t=>t.includes(src))||xc;
  const grantClause=parts.find(t=>(SELF_EXCLUDE.test(t)||TARGET_GRANT.test(t))&&GRANT.test(t));
  if(!grantClause)continue;
  // 同一句、または付与句の直後に威力句が続く場合のみ真正。
  const ownIsGrant=SELF_EXCLUDE.test(own)||TARGET_GRANT.test(own);
  const same=(ownIsGrant&&own.includes(src))||grantClause.includes(src);
  if(!same)continue;
  applied++;
  if(bad.length<60)bad.push({kind:SELF_EXCLUDE.test(grantClause)?"self-exclude":"target-grant",p:r.persona.name,s:r.skill.name,src:x.source,val:ctx.api.candidateValue(x),clause:grantClause.slice(0,120)});
 }
}
// 他者へ付与される固有バフ/パッシブが本人の候補に残っていないか。
let outsourcedChecked=0,outsourcedLeaks=0;
for(const r of ctx.api.records){
 const p=people.get(r.persona.name);
 if(!p)continue;
 const selfText=[p.passive_effect,p.passive_always,p.passives].filter(Boolean).join("。").replace(/\s/g,"");
 const grantNames=new Set();
 for(const m of selfText.matchAll(/(?:自分を除く|自分以外|自分を含まない)[^。]{0,80}?([^、。\s]{2,20})\s*\d*\s*を付与/g))grantNames.add(m[1]);
 for(const name of grantNames){
  if(!name)continue;
  outsourcedChecked++;
  for(const f of ["passCandidates","effectCandidates"])for(const x of (r[f]||[])){
   if(String(x.origin||"").includes(name)&&ctx.api.conditionModifierEnabled(x)&&ctx.api.candidateValue(x)>0){
    outsourcedLeaks++;
    if(bad.length<60)bad.push({kind:"outsourced-buff",p:r.persona.name,s:r.skill.name,src:x.source,val:ctx.api.candidateValue(x),name});
   }
  }
 }
}
const out={clausesScanned,selfExcludeClauses,targetGrantClauses,applied,outsourcedChecked,outsourcedLeaks,flagged:bad.length,samples:bad};
writeFileSync("tmp/recipient-audit.json",JSON.stringify(out,null,1),"utf8");
console.log(JSON.stringify({clausesScanned,selfExcludeClauses,targetGrantClauses,applied,outsourcedChecked,outsourcedLeaks,flagged:bad.length}));
