// UI/filter consistency audit across all records.
// Toggles each condition filter and checks that the displayed selected EV
// changes exactly by the sum of the candidates in that category.
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";

const html=readFileSync("exports/リンバスTRPG_戦術スキル期待値ランキング.html","utf8");
const script=html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const FILTERS={status:"condStatus",resource:"condResource",stats:"condStats",team:"condTeam",targetStatus:"condTargetStatus",targetStat:"condTargetStats",targetType:"condTargetType",targetAffiliation:"condTargetAffiliation",trigger:"condTrigger",other:"condOther",deferred:"condDeferred"};
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,{id,type:"text",value:"",checked:["includePassive","includeEffect","includeConditional",...Object.values(FILTERS)].includes(id),textContent:"",innerHTML:"",hidden:false,nextElementSibling:{textContent:""},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},dataset:{}});return els.get(id);};
const document={getElementById:id=>(id==="persona-data"||id==="appendix-data")?{textContent:html.match(new RegExp('<script id="'+id+'" type="application\\/json">([\\s\\S]*?)<\\/script>'))[1]}:el(id),querySelector:s=>el(s.replace(/^#/,"")),querySelectorAll:()=>[],createElement:()=>({click(){}})};
const ctx={document};vm.createContext(ctx);
vm.runInContext(script+"\nglobalThis.api={records,conditionalPerDie,conditionalBonus,dieMetric,candidateValue,conditionModifierEnabled};",ctx);
const A=ctx.api;

let checked=0,mismatch=0;const bad=[];
for(const r of A.records){
 checked++;
 const idx=0;
 const first=A.dieMetric(r,idx).selected;
 const all=A.conditionalPerDie(r,idx,"all","both");
 for(const [cat,id] of Object.entries(FILTERS)){
  const node=el(id),was=node.checked;
  node.checked=false;
  const after=A.dieMetric(r,idx).selected;
  node.checked=was;
  // 期待: このカテゴリの候補のうち他カテゴリ全部ONで有効なものの合計
  let expected=0;
  for(const field of ["passCandidates","effectCandidates"])for(const x of (r[field]||[])){
   if(!x.conditional||x.manualExcluded||!(x.conditionCategories||["other"]).includes(cat))continue;
   if(!(x.targets||[]).includes(idx))continue;
   if(!A.conditionModifierEnabled(x))continue;
   const v=A.candidateValue(x);
   const roll=String(r.dieRows[idx]?.roll||"");
   const sub=roll.match(/-(\d*)d(\d+)/i),add=roll.match(/(\d*)d(\d+)/i);
   if(x.diceValue){const count=Number((sub||add||[])[1]||1);expected+=v*count*(sub?-0.5:0.5);}
   else if(x.diceCount){
    if(sub)expected-=v*(Number(sub[2])+1)/2;
    else if(add)expected+=v*(Number(add[2])+1)/2;
   }else expected+=v;
  }
  if(Math.abs((first-after)-expected)>0.051){
   mismatch++;
   if(bad.length<40)bad.push({p:r.persona.name,s:r.skill.name,cat,delta:first-after,expected,first,after});
  }
 }
 // 全ON時の selected は base+passive+effect+conditional と一致するはず
 const d0=r.dieRows[0];const want=d0.base+d0.passive+d0.effect+all;
 if(Math.abs(first-want)>0.051){mismatch++;if(bad.length<40)bad.push({p:r.persona.name,s:r.skill.name,cat:"all-on",delta:first-want});}
}
const out={checked,mismatch,samples:bad};
writeFileSync("tmp/ui-filter-consistency.json",JSON.stringify(out,null,1),"utf8");
console.log(JSON.stringify(out));
