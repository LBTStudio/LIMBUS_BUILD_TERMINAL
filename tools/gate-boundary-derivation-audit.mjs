// IN PROGRESS — DIAGNOSTIC, NOT A PASSING GATE.
// Candidate counts, context coverage, and boundary mismatches are emitted per run.
// Zero mismatches applies only to candidates whose source context was reconstructed.
// Unmatched candidates remain unverified; this report must not imply full audit completion.
// Independent derivation of conditional gate boundary flags.
// Uses raw JSON text fields, source/context strings, and provenance corpus;
// stored boundary flags are compared only after deriving the expected flags.
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import vm from "node:vm";

const html=readFileSync("exports/リンバスTRPG_戦術スキル期待値ランキング.html","utf8");
const script=html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,{id,type:"text",value:"",checked:["includePassive","includeEffect","includeConditional","condDeferred","condStatus","condResource","condStats","condTeam","condTargetStatus","condTargetStats","condTargetType","condTargetAffiliation","condTrigger","condOther"].includes(id),textContent:"",innerHTML:"",hidden:false,nextElementSibling:{textContent:""},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},dataset:{}});return els.get(id);};
const document={getElementById:id=>(id==="persona-data"||id==="appendix-data")?{textContent:html.match(new RegExp('<script id="'+id+'" type="application\\/json">([\\s\\S]*?)<\\/script>'))[1]}:el(id),querySelector:s=>el(s.replace(/^#/,"")),querySelectorAll:()=>[],createElement:()=>({click(){}})};
const ctx={document};vm.createContext(ctx);vm.runInContext(script+"\nglobalThis.api={records};",ctx);
const A=ctx.api;
const mrStart=script.indexOf("function modifierRecipient(before,after,persona){");
const mrEnd=script.indexOf("\nfunction ",mrStart+10);
const mrSource=script.slice(mrStart,mrEnd);
vm.runInContext(mrSource+"\nglobalThis.MR=modifierRecipient;",ctx);
const MR=ctx.MR;
for(const fn of ["scopeSlotText","uniqueEffectText","coexistingMatchPower","supplementMatchPower"]){
 const s=script.indexOf("function "+fn+"(");
 const e=script.indexOf("\nfunction ",s+10);
 let src=script.slice(s,e>=0?e:script.length);
 src=src.replace(/const MP_RESOURCE=[^;]+;/g,"");
 vm.runInContext(src+"\nglobalThis."+fn+"="+fn+";",ctx);
}
const scopeSlotText=ctx.scopeSlotText,uniqueEffectText=ctx.uniqueEffectText;

const normAll=s=>String(s||"").replace(/\s/g,"").replace(/＋/g,"+").replace(/[－−]/g,"-");
const norm=s=>String(s||"").replace(/＋/g,"+").replace(/[－−]/g,"-").replace(/\r\n?/g,"\n").split("\n").map(line=>line.replace(/[ \t　]+/g,"")).join("\n");
const flat=s=>String(s||"").replace(/\s/g,"").replace(/＋/g,"+").replace(/[－−]/g,"-");
const joined=s=>norm(s).replace(/(?<=[\u4e00-\u9fff])\n(?=[\u4e00-\u9fff])/g,"").replace(/(?<=[\u3040-\u30ff])\n(?=(?:威力|ダメージ量))/g,"").replace(/マッ\nチ威力/g,"マッチ威力");
const AFTER=/(?:マッチ勝利時|マッチ敗北時|攻撃後|的中時|敵討伐時|R終了時|ターン終了時|相殺時|被攻撃時|被攻撃前|守備成功時|回避成功時)/;
const SELF_EXCLUDE=/(?:自分|自身|本人)(?:以外|を除く|を除き|を除いて|を除いた|を除外(?:して|した)?|を含まない|を含まず|を含めない)/;

function recipient(before,after,persona){
 const source=String(before||""),tail=String(after||"");
 const triggers=[...source.matchAll(/戦闘開始時|R開始時|R終了時|ターン終了時|次のRに|次Rに|使用時|使用前|攻撃前|攻撃後|攻撃時|的中時|マッチ開始時|マッチ進行時|マッチ勝利時|マッチ敗北時|一方攻撃時|敵討伐時|被攻撃時|相殺時|クリティカル/g)];
 const active=source.slice(triggers.length?triggers[triggers.length-1].index:0);
 const excludesSelf=/(?:自分|自身|本人)(?:以外|を除く|を除き|を除いて|を除いた|を除外(?:して|した)?|を含まない|を含まず|を含めない)[^、。]{0,24}味方(?:全体|全員|一人|一名|複数名|[0-9０-９]+名|[0-9０-９]+人|[一二三四五六七八九]+名|[一二三四五六七八九]+人)?(?:に|へ|の(?!数|人数|ごと))/.test(active)||/他の味方(?:全体|全員|一人|一名|複数名|[0-9０-９]+名|[0-9０-９]+人|[一二三四五六七八九]+名|[一二三四五六七八九]+人)?(?:に|へ|の(?!数|人数|ごと))/.test(active)||/自分が付与した[^、。]{0,40}味方/.test(active+" "+tail);
 if(excludesSelf)return {applies:false,unresolved:false};
 const ownAff=String(persona?.affiliation||"").replace(/所属/g,"");
 const shared=active+" "+tail;
 if(/(?:味方全体|味方全員|全ての味方|すべての味方)[^、。]{0,16}(?:の|が)使用(?:している)?スキル/.test(shared))return {applies:true,unresolved:false};
 if(/味方[^、。]{0,24}(?:の使用する|が使用する|が使う|の使用している|が使用している)スキル/.test(shared))return {applies:true,unresolved:true};
 if(/(?:味方全体|味方全員|全ての味方|すべての味方)[^、。]{0,20}の指令の印スキル/.test(active))return {applies:true,unresolved:false};
 if(/(?:ランダムな)?[^、。]{0,20}味方(?:全体|全員|一人|一名|複数名|[0-9０-９]+名|[0-9０-９]+人)?の指令の印スキル/.test(active))return {applies:true,unresolved:true};
 if(/(?:自分|自身|本人)(?:と|及び|、)[^、。]{0,24}(?:味方|キャラクター|フィクサー)/.test(active))return {applies:true,unresolved:false};
 if(/[A-ZＡ-Ｚ]社(?:第[一二三四五六七八九0-9０-９]+群)?|ラ・マンチャランド(?:第[一二三]区画)?|黒雲会|双鉤海賊団|[一-龥ぁ-んァ-ヶー]{1,20}?(?:協会|工房|社|組|支部|チーム|事務所|音楽隊|派)/.test(active.slice(-80)))return {applies:false,unresolved:true};
 if(/(?:自分|自身|本人)を含む/.test(active))return {applies:true,unresolved:false};
 const grant=active.match(/((?:(?:両隣|前方|後方|ランダムな|優先して|優先的に|最も[^、。]{0,20}?)の?)?味方(?:全体|全員|一人|一名|複数名|[0-9０-９]+名|[0-9０-９]+人|[一二三四五六七八九]+名|[一二三四五六七八九]+人)?に)[^、。]{0,24}$/);
 if(grant&&/(?:付与|与える|獲得)/.test(tail)){
  if(/味方(?:全体|全員)|全ての味方|すべての味方/.test(active))return {applies:true,unresolved:false};
  if(/(?:両隣|前方|後方)/.test(grant[1]))return {applies:false,unresolved:false};
  return {applies:true,unresolved:true};
 }
 const beforeRecipient=/(?:(?:ランダムな|最も[^、。]{0,20}?|優先して|優先的に)?味方(?:全体|全員|一人|一名|複数名|[0-9０-９]+名|[0-9０-９]+人|[一二三四五六七八九]+名|[一二三四五六七八九]+人)?|対象|敵|相手|前方|後方|両隣|キャラクター)(?:に|へ|の)$/.test(active);
 const afterRecipient=/^(?:を|が|は)?(?:(?:ランダムな|最も[^、。]{0,20}?|優先して|優先的に)?味方(?:全体|全員|一人|一名|複数名|[0-9０-９]+名|[0-9０-９]+人|[一二三四五六七八九]+名|[一二三四五六七八九]+人)?|対象|敵|相手|前方|後方|両隣|キャラクター)(?:全体|全員|複数名|[0-9０-９]+名|[0-9０-９]+人|[一二三四五六七八九]+名|[一二三四五六七八九]+人)?(?:に|へ)(?:付与|与える|得る|受ける|付く|獲得)?/.test(tail);
 if(beforeRecipient||afterRecipient){
  const c=active+" "+tail;
  if(/(?:対象|相手|敵|前方|後方|両隣)/.test(c))return {applies:false,unresolved:false};
  if(/味方(?:全体|全員)|全ての味方|すべての味方/.test(c))return {applies:true,unresolved:false};
  return {applies:true,unresolved:true};
 }
 return {applies:true,unresolved:false};
}

// 原典コーパス（PDFテキスト／構造化JSON）を見出し・行単位で読み込む。
function provenanceCorpus(){
 const out=[],seen=new Set();
 const add=s=>{
  const v=norm(s);
  if(v.length>20&&!seen.has(v)){seen.add(v);out.push(v);}
 };
 const walk=o=>{
  if(typeof o==="string"){add(o);return;}
  if(Array.isArray(o)){for(const x of o)walk(x);return;}
  if(o&&typeof o==="object")for(const v of Object.values(o))walk(v);
 };
 const dir="data/provenance";
 for(const f of readdirSync(dir)){
  const path=dir+"/"+f;
  if(!statSync(path).isFile())continue;
  if(f.endsWith(".txt"))add(readFileSync(path,"utf8"));
  else if(f.endsWith(".json")){try{walk(JSON.parse(readFileSync(path,"utf8")));}catch{}}
 }
 return out.map(text=>({text,other:false}));
}
const PROV=provenanceCorpus();
function rawTexts(p,skill){
 const out=[];
 if(p.passive_cond||p.passive_effect)out.push({text:String([p.passive_cond,p.passive_effect].filter(Boolean).join("\n")),other:false});
 if(p.passive_always)out.push({text:String(p.passive_always),other:false});
 if(p.passives)out.push({text:String(p.passives),other:false});
 for(const b of [...(p.unique_buffs||[]),...(p.unique||[])]){
  const raw=String(b.desc||"");
  out.push({text:raw,other:false});
   try{
    const u=uniqueEffectText(b);
    out.push({text:u,other:false});
    const u2=u.replace(/(\d)(\d：)/g,"$1。$2").replace(/(\d)(\dR)/g,"$1。$2");
    out.push({text:u2,other:false});
    // 段階表記 N以上：… の改行境界と、人格名連結 [名称] の除去。
    out.push({text:u2.replace(/(\d)(\d以上)/g,"$1。$2"),other:false});
    out.push({text:u2.replace(/([^\n])(?:作品名|パッシブ\d*)[：:]/g,"$1。"),other:false});
    out.push({text:scopeSlotText(u,skill),other:false});
    out.push({text:scopeSlotText(u2,skill),other:false});
   }catch{}
 }
 out.push({text:String(skill.effect||""),other:false});
 for(const d of (skill.dice||[]))out.push({text:String(d.effect||""),other:false});
 for(const s of (p.skills||[])){
  if(s===skill)continue;
  out.push({text:String(s.effect||""),other:true});
  for(const d of (s.dice||[]))out.push({text:String(d.effect||""),other:true});
 }
  // 補完系コンストラクタが生成した本文も候補文脈の根拠になり得る。
  const base=[...out];
  for(const item of base){
   try{
    const dummy=[];
    coexistingMatchPower(item.text,dummy,[],"",()=>{});
    supplementMatchPower(item.text,dummy,[],"",()=>{});
    for(const x of dummy)out.push({text:String(x.context||""),other:item.other});
   }catch{}
  }
 out.push(...PROV);
  const expanded=[];
  for(const x of out){
   expanded.push({text:norm(x.text),other:x.other});
   expanded.push({text:joined(x.text),other:x.other});
   expanded.push({text:flat(x.text),other:x.other});
  }
  return expanded.filter(x=>x.text);
}

function deriveFlags(field,other,clauseStart,at,before,after,persona){
 const nextR=/次のR|次R/.test(field.slice(clauseStart,at)+before);
 const afterResolution=!(nextR&&other)&&(AFTER.test(field.slice(clauseStart,at))||AFTER.test(before));
 const grantExcluded=/^[、。]?(?:追加で[^。]{0,12})?を付与/.test(after)&&(/(?:自分を除く|自分以外|自分を含まない|追加で)/.test(before)||(/対象/.test(before)&&/(?:ランダム|[0-9０-９]+名|追加で)/.test(before)));
 // 「次に行動する味方が使用するスキル」は直前の文脈が主語で、
 // 威力句の受益者がその味方とは限らない。文脈末が「の」で終わる
 // 場合は受益者句として扱わない。
 const beforeTrim=before.replace(/\s/g,"");
 const rec=/味方が(?:使用する|使う|使用している)スキルの$/.test(beforeTrim)
   ? {applies:true,unresolved:false}
   : MR(before,after,persona);
 return {afterResolution,excludedRecipient:!rec.applies||grantExcluded,recipientUnresolved:!!rec.unresolved};
}

function derive(x,persona,skill){
 const src=flat(x.source),xc=flat(x.context);
 const texts=rawTexts(persona,skill);

 // Some candidates store the entire condition clause in context, including
 // the source phrase itself (e.g. 「対象の振動が特殊振動ならマッチ威力+2」).
 // Accept this only when that complete context is an exact substring of a
 // source field; do not use fuzzy or distance-based matching.
 const sourceInContext=xc.indexOf(src);
 if(src&&sourceInContext>=0){
  for(const {text:field,other} of texts){
   const contextAt=field.indexOf(xc);
   if(contextAt<0)continue;
   const at=contextAt+sourceInContext;
   const clauseStart=field.lastIndexOf("。",at-1)+1;
   const before=field.slice(clauseStart,at);
   const lineEnd=field.indexOf("\n",at+src.length),clauseEnd=field.indexOf("。",at+src.length);
   const nextEnd=[lineEnd,clauseEnd].filter(index=>index>=0).reduce((v,i)=>Math.min(v,i),Math.min(field.length,at+src.length+35));
   const after=field.slice(at+src.length,nextEnd);
   return deriveFlags(field,other,clauseStart,at,before,after,persona);
  }
 }

 for(const {text:field,other} of texts){
  let from=0;
  while(true){
   const at=field.indexOf(src,from);
   if(at<0)break;
   const clauseStart=field.lastIndexOf("。",at-1)+1;
   const lineStart=field.lastIndexOf("\n",at-1)+1;
   const previousLineEnd=lineStart-1;
   const previousLineStart=previousLineEnd>clauseStart?field.lastIndexOf("\n",previousLineEnd-1)+1:clauseStart;
   const previousLine=field.slice(previousLineStart,previousLineEnd);
   const completedPowerLine=/(?:スキル|マッチ|ダイス)?威力(?:増加|上昇)?[+-]\d+(?:[（(]最大\d+[）)])?$/.test(previousLine);
   const localStart=completedPowerLine?lineStart:Math.max(clauseStart,at-80);
   const before=field.slice(localStart,at);
   const lineEnd=field.indexOf("\n",at+src.length),clauseEnd=field.indexOf("。",at+src.length);
   const afterEnd=[lineEnd,clauseEnd].filter(index=>index>=0).reduce((v,i)=>Math.min(v,i),Math.min(field.length,at+src.length+35));
   const after=field.slice(at+src.length,afterEnd);
   if((before+after).trim()===xc){
    return deriveFlags(field,other,clauseStart,at,before,after,persona);
   }
   from=at+1;
  }
 }
 return null;
}

let checked=0,matched=0;const bad={afterResolution:[],excludedRecipient:[],recipientUnresolved:[],unmatched:[]};
for(const r of A.records){
 for(const field of ["passCandidates","effectCandidates"])for(const x of (r[field]||[])){
  if(!x.conditional)continue;
  checked++;
  const d=derive(x,r.persona,r.skill);
  if(!d){bad.unmatched.push({p:r.persona.name,s:r.skill.name,src:x.source,ctx:x.context});continue;}
  matched++;
  for(const k of ["afterResolution","excludedRecipient","recipientUnresolved"]){
   if(d[k]!==!!x[k])bad[k].push({p:r.persona.name,s:r.skill.name,src:x.source,stored:!!x[k],derived:d[k],ctx:norm(x.context).slice(0,90)});
  }
 }
}
const out={checked,matched,afterMismatch:bad.afterResolution.length,excludedMismatch:bad.excludedRecipient.length,unresolvedMismatch:bad.recipientUnresolved.length,unmatched:bad.unmatched.length,samples:bad};
writeFileSync("tmp/gate-boundary-derivation.json",JSON.stringify(out,null,1),"utf8");
console.log(JSON.stringify({checked,matched,afterMismatch:bad.afterResolution.length,excludedMismatch:bad.excludedRecipient.length,unresolvedMismatch:bad.recipientUnresolved.length,unmatched:bad.unmatched.length}));
