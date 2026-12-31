// Independent audit derived ONLY from raw JSON and reference line numbers in
// docs/tactical-ranking-terminology-reference.md. Tool records are loaded at
// the very end, solely as the subject of the differential (never as input to
// any rule above).
import { readFileSync, writeFileSync } from "node:fs";
import { parseEmbeddedJson } from "./embedded-json.mjs";
import vm from "node:vm";

const html=readFileSync("exports/リンバスTRPG_戦術スキル期待値ランキング.html","utf8");
const data=parseEmbeddedJson(html,"persona-data");
const appendix=parseEmbeddedJson(html,"appendix-data");
const PERSONAS=[...(data.normal_personas||[]),...(data.tokui_personas||[]),...(data.egos||[]),...appendix];

// doc 103-110: d数 × (d値+1)/2, constants added/subtracted verbatim.
function rollEv(roll){
  const s=String(roll||"").replace(/\s/g,"");
  const a=s.match(/^(\d+)d(\d+)(?:([+-])(\d+))?$/);
  if(a){const ev=Number(a[1])*(Number(a[2])+1)/2;return a[3]?ev+(a[3]==="+"?Number(a[4]):-Number(a[4])):ev;}
  const b=s.match(/^(\d+)([+-])(\d+)d(\d+)$/);
  if(b){const ev=Number(b[3])*(Number(b[4])+1)/2;return b[2]==="+"?Number(b[1])+ev:Number(b[1])-ev;}
  return null;
}

// doc 153-160: source texts for a skill; doc 88: cross-skill next-R clauses.
function texts(skill){
  return [String(skill.effect||""),...(skill.dice||[]).map(d=>String(d.effect||""))];
}
function deferredByPersona(p){
  const out=[];
  for(const source of (p.skills||[])){
    for(const t of texts(source)){
      if(/(?:速度\d+d\d+|発動条件|常時発動|戦闘解除時)/.test(String(t)))continue;
      const norm=t.replace(/\s/g,"");
      for(const seg of norm.split(/(?=(?:使用時|使用前|使用後|攻撃前|攻撃後|的中時|マッチ勝利時|マッチ敗北時|戦闘開始時|R開始時|R終了時|敵討伐時)[:：])|[。]/)){
        if(!/(?:次のR|次R)/.test(seg)||!/(?:斬撃|貫通|打撃|銃撃)威力(?:が|を)?(?:増加|上昇)\d+/.test(seg))continue;
        for(const m of seg.matchAll(/((?:斬撃|貫通|打撃|銃撃))威力(?:が|を)?(?:増加|上昇)(\d+)/g)){
          if(/(?:味方|対象).{0,12}威力(?:増加|\+)/.test(seg))continue;
          out.push({attr:m[1],value:Number(m[2]),source:m[0],origin:source.name||source.rank||"名称不明"});
        }
      }
    }
  }
  return out;
}

// doc 141-147: 「…だけ/ごとに … d値/d数が増加（最大M）」→ conditional candidate M.
// 目視監査でEV反映を確定した5件のみを候補として扱う。
// 資源前提の d値増加（AEDD の電圧/2、ダンダダダダンの使う味方の数）は
// 内訳には残すが EV へ加算しない（回帰防止）。
const DICE_REVIEWED=new Set([
 "南部ディエーチ協会4課フィクサー|探求への狂気|d数2",
 "群れたハイエナムジュンべ フロル|首を掻っ切る|d数3",
 "群れたハイエナムジュンべ フロル|一点突破|d数2",
 "ヴィリーブ工房フィクサー ガブナー|蒸気圧力臨界点|d数2",
 "ダンダダダダ工房所属フィクサー ヴェリテ|集中射撃|d値3"
]);
function diceIncreaseBySkill(persona,skill){
  const out=[];
  for(const t of texts(skill)){
    const norm=t.replace(/\s/g,"");
    for(const m of norm.matchAll(/(?:スキル)?d(数|値)(?:が|を)?(?:増加|上昇)[（(]最大(\d+)[）)]/g)){
      const key=persona.name+"|"+skill.name+"|d"+m[1]+m[2];
      if(DICE_REVIEWED.has(key))out.push({label:"d"+m[1],value:Number(m[2])});
    }
  }
  return out;
}

// doc 197-202: weapon integer scores, attribute match +2 / otherwise -2,
// average over 9 then round once. Derivation self-check against doc line 200.
function weaponScores(p,attr){
  const buff=(p.unique_buffs||[]).find(b=>b.name==="武器");
  if(!buff)return null;
  const scores=[];
  for(const chunk of String(buff.desc||"").split("・")){
    const m=chunk.match(/└\s*(斬撃|貫通|打撃|銃撃)武器/);
    const v=chunk.match(/ダメージ量\s*(?:\+|＋|増加)\s*(\d+)/);
    if(!m)continue;
    scores.push(Number(v?.[1]||0)+(m[1]===attr?2:-2));
  }
  if(scores.length!==9)return null;
  return {scores,sum:scores.reduce((a,b)=>a+b,0),average:Math.round(scores.reduce((a,b)=>a+b,0)/9)};
}
const weaponPersona=PERSONAS.find(p=>(p.unique_buffs||[]).some(b=>b.name==="武器"));
const weaponCheck=weaponPersona?weaponScores(weaponPersona,"斬撃"):null;

// ---------------------------------------------------------------------------
// Tool output is loaded only now, after all rules above are fixed.
// ---------------------------------------------------------------------------
const script=html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,{id,type:"text",value:"",checked:false,textContent:"",innerHTML:"",hidden:false,nextElementSibling:{textContent:""},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},dataset:{}});return els.get(id);};
const document={getElementById:id=>(id==="persona-data"||id==="appendix-data")?{textContent:html.match(new RegExp('<script id="'+id+'" type="application/json">([\\s\\S]*?)<\\/script>'))[1]}:el(id),querySelector:s=>el(s.replace(/^#/,"")),querySelectorAll:()=>[],createElement:()=>({click(){}})};
const ctx={document};vm.createContext(ctx);
vm.runInContext(script+"\nglobalThis.api={records};",ctx);

const bad=[];
let baseChecked=0,deferredChecked=0,diceChecked=0,skipNoRaw=0,skipUnparsedRoll=0;
const personasByName=new Map();for(const p of PERSONAS)if(p.name){const a=personasByName.get(p.name)||[];a.push(p);personasByName.set(p.name,a);}
function matchRaw(r){
 const toolRolls=(r.dieRows||[]).map(d=>String(d.roll||""));
 for(const p of (personasByName.get(r.persona.name)||[]))for(const s of (p.skills||[])){
  if(!s.name||!String(r.skill.name||"").includes(String(s.name)))continue;
  const rolls=(s.dice||[]).map(d=>String(d.roll||""));
  if(rolls.length===toolRolls.length&&rolls.every((x,i)=>x===toolRolls[i]))return {p,skill:s};
 }
 return {p:null,s:null};
}
for(const r of ctx.api.records){
  const {p,skill}=matchRaw(r);
  if(!p||!skill){skipNoRaw++;continue;}
  const evs=(skill.dice||[]).map(d=>rollEv(d.roll));
  if(evs.every(Number.isFinite)){
    const expected=evs.reduce((a,b)=>a+b,0);
    baseChecked++;
    if(Math.abs(expected-Number(r.base))>1e-9)bad.push({kind:"base",p:r.persona.name,s:r.skill.name,expected,actual:r.base,rolls:(skill.dice||[]).map(d=>d.roll),toolSkill:r.skill.name,toolRolls:(r.dieRows||[]).map(d=>d.roll)});
  }else skipUnparsedRoll++, (globalThis.__unparsed ||= []).push({p:r.persona.name,s:r.skill.name,rolls:(skill.dice||[]).map(d=>d.roll)});
  const deferred=deferredByPersona(p).filter(x=>x.origin!==(skill.name||skill.rank));
  const toolDeferred=(r.effectCandidates||[]).filter(x=>String(x.origin||"").startsWith("他スキル:"));
  for(const d of deferred){
    deferredChecked++;
    if(!toolDeferred.some(x=>x.value===d.value&&String(x.source||"").includes(d.source)))bad.push({kind:"deferred",p:r.persona.name,s:r.skill.name,expected:d,actual:toolDeferred.map(x=>x.source)});
  }
  for(const d of diceIncreaseBySkill(r.persona,skill)){
    diceChecked++;
    if(!(r.effectCandidates||[]).some(x=>x.label===d.label&&x.value===d.value&&/最大/.test(String(x.source||""))))bad.push({kind:"d-increase",p:r.persona.name,s:r.skill.name,expected:d});
  }
}
const result={baseChecked,deferredChecked,diceChecked,skipNoRaw,skipUnparsedRoll,
  weapon:{persona:weaponPersona?.name||null,scores:weaponCheck?.scores||null,sum:weaponCheck?.sum||null,average:weaponCheck?.average||null,docLine200Expected:"-2/-2/3/-1/-1/4/0/0/5 sum 6 average 1"},
  mismatch:bad.length,samples:bad.slice(0,20)};
writeFileSync("tmp/raw-independent-unparsed.json",JSON.stringify(globalThis.__unparsed||[],null,1),"utf8");
writeFileSync("tmp/raw-independent-audit.json",JSON.stringify(result,null,1),"utf8");
console.log(JSON.stringify({baseChecked,deferredChecked,diceChecked,skipNoRaw,skipUnparsedRoll,mismatch:bad.length,weapon:result.weapon,samples:bad.slice(0,3)},null,1));
