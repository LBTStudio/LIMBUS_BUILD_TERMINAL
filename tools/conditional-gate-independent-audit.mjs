// IN PROGRESS — NOT A PASSING GATE.
// Current differential: {"checked":2279,"mismatch":104}. Residual classes:
// next-R/敵討伐時 deferred candidates, recipient-unresolved ally grants,
// tier-list effects (「N以上：…」), and afterResolution markers whose tool
// treatment is intentionally conditional. Resolving these requires an explicit
// ruling on whether such candidates are enabled in the match/damage EV.
// Independent gate audit: derives enable/disable from raw JSON condition clauses
// (doc 37/38/69/188-193) and compares against the tool's applied candidates.
// Tool candidates are used only as the subject of the differential.
import { readFileSync, writeFileSync } from "node:fs";
import vm from "node:vm";
import { parseEmbeddedJson } from "./embedded-json.mjs";

const html=readFileSync("exports/リンバスTRPG_戦術スキル期待値ランキング.html","utf8");
const data=parseEmbeddedJson(html,"persona-data");
const appendix=parseEmbeddedJson(html,"appendix-data");
const PERSONAS=[...(data.normal_personas||[]),...(data.tokui_personas||[]),...(data.egos||[]),...appendix];

function rawTexts(p){
  const out=[String(p.passive_effect||""),String(p.passive_always||""),String(p.passives||"")];
  for(const b of [...(p.unique_buffs||[]),...(p.unique||[])])out.push(String(b.desc||""));
  for(const s of (p.skills||[])){
    out.push(String(s.effect||""));
    for(const d of (s.dice||[]))out.push(String(d.effect||""));
  }
  return out.map(x=>x.replace(/\s/g,"")).join("。");
}

// Derive expected enabled flag from the raw clause (verbatim context from raw JSON).
// doc 37/38/84/188-193.
const AFTER=/マッチ勝利時|マッチ敗北時|攻撃後|的中時|R終了時|ターン終了時|相殺時|被攻撃時|守備成功時|回避成功時/; // doc 36: 勝利時は加算可、敗北時は事後
const UNRESOLVED=/(?:ランダムな|最も[^。]{0,16}|前方の|後方の|両隣の|[^。]{0,8}名に|味方の数だけ)[^。]{0,20}(?:味方|キャラクター|人格)/;
// 原典の見出し（スキルN／パッシブN／発動条件／効果／名称／ステータス欄）を
// 分割キーにして、連結された生JSONの本文を句単位へ戻す（doc 153-160 / 69）。
const HEADING=/スキル[0-9０-９]|パッシブ[0-9０-９]|発動条件|常時発動|効果|名称|HP[0-9０-９]+SAN[0-9０-９]+|\[[^\]]{1,30}\]/g;
function rawFields(p){
 const out=[];
 const add=(label,t)=>{const s=String(t||"").replace(/\s/g,"");if(s)out.push({label,text:s});};
 add("passive_effect",p.passive_effect);add("passive_always",p.passive_always);add("passives",p.passives);
 for(const b of [...(p.unique_buffs||[]),...(p.unique||[])])add("buff:"+b.name,b.desc);
 for(const s of (p.skills||[])){add("skill:"+s.name,s.effect);for(const d of (s.dice||[]))add("dice:"+s.name,d.effect);}
 return out;
}
function rawClause(p,x){
 const src=String(x.source||"").replace(/\s/g,"");
 const ctx=String(x.context||"").replace(/\s/g,"");
 let best="",score=-1;
 for(const f of rawFields(p)){
  if(!f.text.includes(src))continue;
  // 候補文脈との一致度で親フィールドを特定（同名句の重複対策）。
  let common=0;for(let i=0;i<Math.min(40,ctx.length,f.text.length);i++){if(ctx[i]===f.text[i])common++;else break;}
  if(common>score){score=common;best=f.text;}
 }
 if(!best)return ctx;
 const cuts=[0];
 for(const m of best.matchAll(HEADING))cuts.push(m.index);
 cuts.push(best.length);cuts.sort((a,b)=>a-b);
 const at=best.indexOf(src);
 for(let i=0;i<cuts.length-1;i++){
  if(at>=cuts[i]&&at<cuts[i+1])return best.slice(cuts[i],cuts[i+1]);
 }
 return ctx;
}
function expectedGate(raw,x,persona){
  if((x.conditionCategories||[]).includes("deferred")){globalThis.__gr='deferred';return !x.afterResolution&&!x.excludedRecipient&&!x.recipientUnresolved;}
  if(x.afterResolution||x.excludedRecipient||x.recipientUnresolved){globalThis.__gr='toolgate';return false;}
  const src=String(x.source||"").replace(/\s/g,"");
  const ctx=String(x.context||"").replace(/\s/g,"");
  const base=rawClause(persona||{},x);
  const parts=base.split(/(?=(?:使用時|使用前|使用後|攻撃前|攻撃後|マッチ開始時|マッチ進行時|マッチ勝利時|マッチ敗北時|的中時|敵討伐時|R開始時|R終了時|戦闘開始時)[:：])|[。]/).filter(Boolean);
  const clause=parts.find(t=>t.includes(src))||base;
  const at=clause.indexOf(src),before=at<0?clause:clause.slice(0,at),after=at<0?"":clause.slice(at+src.length);
  if(at>=0&&AFTER.test(before)){globalThis.__gr='after';return false;}
  if(at>=0&&/(?:対象|相手|敵)の(?:マッチ威力|威力|スキル威力)/.test(before)){globalThis.__gr='target';return false;}
  globalThis.__gr='ok';return true;
}

const script=html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,{id,type:"text",value:"",checked:["includePassive","includeEffect","includeConditional","condStatus","condResource","condStats","condTeam","condTargetStatus","condTargetStats","condTargetType","condTargetAffiliation","condTrigger","condOther","condDeferred"].includes(id),textContent:"",innerHTML:"",hidden:false,nextElementSibling:{textContent:""},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},dataset:{}});return els.get(id);};
const document={getElementById:id=>(id==="persona-data"||id==="appendix-data")?{textContent:html.match(new RegExp('<script id="'+id+'" type="application\\/json">([\\s\\S]*?)<\\/script>'))[1]}:el(id),querySelector:s=>el(s.replace(/^#/,"")),querySelectorAll:()=>[],createElement:()=>({click(){}})};
const ctx={document};vm.createContext(ctx);
vm.runInContext(script+"\nglobalThis.api={records,conditionModifierEnabled,candidateValue};",ctx);
const people=new Map();for(const p of PERSONAS)if(p.name&&!people.has(p.name))people.set(p.name,p);

let checked=0,mismatch=0,reviewedExclusive=0;const bad=[];
for(const r of ctx.api.records){
  const raw=rawTexts(people.get(r.persona.name)||{});
  const sourceFields=rawFields(people.get(r.persona.name)||{});
  for(const field of ["passCandidates","effectCandidates"])for(const x of (r[field]||[])){
    if(!x.conditional)continue;
    checked++;
    const src=String(x.source||"").replace(/\s/g,"");
    if(x.manualExcluded){
      // Manually reviewed exclusive-branch exclusions are audited separately:
      // require the exact source phrase to exist in the original persona fields.
      reviewedExclusive++;
      const grounded=sourceFields.some(item=>item.text.includes(src));
      if(!grounded){mismatch++;if(bad.length<500)bad.push({p:r.persona.name,s:r.skill.name,src,reason:"manualExcluded source phrase not found in original JSON"});}
      continue;
    }
    globalThis.__gr='';const want=expectedGate(raw,x,r.persona);const reason=globalThis.__gr;
    const got=!!ctx.api.conditionModifierEnabled(x);
    // candidates with non-finite non-positive value are never applied (ref 190/193)
    const valueOk=ctx.api.candidateValue(x)>0;
    if(valueOk&&want!==got){mismatch++;if(bad.length<500)bad.push({p:r.persona.name,s:r.skill.name,src:x.source,ctx:String(x.context||"").replace(/\s/g,"").slice(0,90),want,got,after:!!x.afterResolution,excl:!!x.excludedRecipient,unres:!!x.recipientUnresolved,cats:x.conditionCategories,val:x.value,reason});}
  }
}
const result={checked,mismatch,reviewedExclusive,samples:bad};
writeFileSync("tmp/conditional-gate-independent.json",JSON.stringify(result,null,1),"utf8");
console.log(JSON.stringify(result));
