// CURRENT AUTOMATED DIAGNOSTIC — SOURCE-ROW HAND AUDIT REMAINS OPEN.
// Latest main-integrated CI run 46308305799 (head 5c0bfcf135a9eeaed9d6d2b1e8d6879470921d7d):
// 2,252 checked; 2,223 contexts reconstructed; 5 explicit general-rule candidates and
// 24 structural transitions classified separately; 0 unmatched numeric contexts.
// afterResolution / excludedRecipient / recipientUnresolved mismatches = 0 / 0 / 0.
// Input forms: raw 2,087; kindMods-normalized 19; joined 117; norm/flat 0.
// This is a candidate-context audit, not a line-by-line manual audit of all 2,467 records.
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
const flatPrefix=(s,start=0,limit=90)=>{
 const source=String(s||"");
 let out="";
 for(let i=start;i<source.length&&out.length<limit;i++){
  const ch=source[i];
  if(/\s/.test(ch))continue;
  out+=ch==="＋"?"+":ch==="－"||ch==="−"?"-":ch;
 }
 return out;
};
const joined=s=>norm(s).replace(/(?<=[\u4e00-\u9fff])\n(?=[\u4e00-\u9fff])/g,"").replace(/(?<=[\u3040-\u30ff])\n(?=(?:威力|ダメージ量))/g,"").replace(/マッ\nチ威力/g,"マッチ威力");
const kindInput=s=>String(s||"").replace(/[＋]/g,"+").replace(/[－−]/g,"-").replace(/\r\n?/g,"\n").split("\n").map(line=>line.replace(/[ \t\u3000]+/g,"").replace(/(^|[。\n])[-・](?=[^\d\s])/g,"$1").replace(/(?<=[\d、。])[-−]+(?=[^\d\s])/g,"")).join("\n");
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
 const add=(text,origin,other=false)=>{
  const value=String(text||"");
  if(value)out.push({text:value,other,origin});
 };
 // Mirror passiveBonus(): the passive condition and its combined effect are
 // separated by a sentence boundary, not by a soft-wrap newline.
 add([p.passive_cond,p.passive_effect].filter(Boolean).join("。"),"normalized:passive");
 add(p.passive_always,"normalized:passive-always");
 add(p.passives,"normalized:appendix-passives");
 for(const b of [...(p.unique_buffs||[]),...(p.unique||[])]){
  const name=String(b.name||"unnamed");
  add(b.desc,"normalized:unique:"+name);
  try{
   const u=uniqueEffectText(b);
   add(u,"normalized:unique-text:"+name);
   const u2=u.replace(/(\d)(\d：)/g,"$1。$2").replace(/(\d)(\dR)/g,"$1。$2");
   add(u2,"normalized:unique-split:"+name);
   add(u2.replace(/(\d)(\d以上)/g,"$1。$2"),"normalized:unique-tier:"+name);
   add(u2.replace(/([^\n])(?:作品名|パッシブ\d*)[：:]/g,"$1。"),"normalized:unique-heading:"+name);
   add(scopeSlotText(u,skill),"normalized:unique-slot:"+name);
   add(scopeSlotText(u2,skill),"normalized:unique-slot-split:"+name);
  }catch{}
 }
 add(skill.effect,"normalized:skill:"+String(skill.name||"")+" :effect");
 (skill.dice||[]).forEach((d,i)=>add(d.effect,"normalized:skill:"+String(skill.name||"")+":die"+(i+1)));
 for(const otherSkill of (p.skills||[])){
  if(otherSkill===skill)continue;
  const label=String(otherSkill.name||otherSkill.rank||"unknown");
  add(otherSkill.effect,"normalized:sibling:"+label+":effect",true);
  (otherSkill.dice||[]).forEach((d,i)=>add(d.effect,"normalized:sibling:"+label+":die"+(i+1),true));
  // deferredSkillBonus strips whitespace and parses each timing/period segment
  // independently before calling kindMods(); reconstruct those exact segments.
  const deferredSplit=/(?=(?:使用時|使用後|使用前|マッチ勝利時|マッチ敗北時|マッチ開始時|攻撃後|攻撃前|敵討伐時|R終了時|R開始時|戦闘開始時|回避時|回避成功時|防御時|守備時)[:：])|[。]/;
  const effectSegments=String(otherSkill.effect||"").replace(/\s/g,"").split(deferredSplit).filter(Boolean);
  effectSegments.forEach((segment,i)=>add(segment,"deferred-source:"+label+":effect:"+i,true));
  (otherSkill.dice||[]).forEach((die,dieIndex)=>{
   const segments=String(die.effect||"").replace(/\s/g,"").split(deferredSplit).filter(Boolean);
   segments.forEach((segment,i)=>add(segment,"deferred-source:"+label+":die"+(dieIndex+1)+":"+i,true));
  });
 }
 // Keep the source JSON alongside its normalized view. This is especially
 // important where normalizeSkillSet or appendix recovery changes line-wraps,
 // labels, or derived-skill metadata before candidates are constructed.
 const raw=p.raw&&typeof p.raw==="object"?p.raw:null;
 if(raw){
  const rawPassiveEffect=[raw.passive_effect,raw.passive_always].filter(Boolean).join("\n");
  add([raw.passive_cond,rawPassiveEffect].filter(Boolean).join("。"),"raw-json:passive");
  add(raw.passive_always,"raw-json:passive-always");
  add(raw.passives,"raw-json:appendix-passives");
  for(const b of [...(raw.unique_buffs||[]),...(raw.unique||[])]){
   add(b?.desc,"raw-json:unique:"+String(b?.name||"unnamed"));
  }
  const rawSkills=Array.isArray(raw.skills)?raw.skills:[];
  const rawSkill=rawSkills.find(x=>String(x?.name||"")===String(skill.name||"")&&(!skill.rank||!x.rank||String(x.rank)===String(skill.rank)))
    ||rawSkills.find(x=>skill.rank&&x.rank&&String(x.rank)===String(skill.rank));
  if(rawSkill){
   const label=String(rawSkill.name||rawSkill.rank||skill.name||"current");
   add(rawSkill.effect,"raw-json:skill:"+label+":effect");
   (rawSkill.dice||[]).forEach((d,i)=>add(d.effect,"raw-json:skill:"+label+":die"+(i+1)));
  }
  for(const otherSkill of rawSkills){
   if(otherSkill===rawSkill)continue;
   const label=String(otherSkill?.name||otherSkill?.rank||"unknown");
   add(otherSkill?.effect,"raw-json:sibling:"+label+":effect",true);
   (otherSkill?.dice||[]).forEach((d,i)=>add(d.effect,"raw-json:sibling:"+label+":die"+(i+1),true));
  }
 }
 // Helper-generated candidate prefixes are part of the actual parser input too.
 const base=[...out];
 for(const item of base){
  try{
   const dummy=[];
   coexistingMatchPower(item.text,dummy,[],"",()=>{});
   supplementMatchPower(item.text,dummy,[],"",()=>{});
   for(const x of dummy)add(String(x.context||""),"helper-context:"+item.origin,item.other);
  }catch{}
 }
 out.push(...PROV.map(x=>({...x,origin:"provenance-corpus"})));
 const expanded=[];
 for(const x of out){
  // Preserve raw source for coexistingMatchPower's first-90-character context.
  expanded.push({...x,text:x.text,variant:"raw"});
  // kindMods strips bullet markers/formatting before deriving local context.
  expanded.push({...x,text:kindInput(x.text),variant:"kind"});
  expanded.push({...x,text:norm(x.text),variant:"norm"});
  expanded.push({...x,text:joined(x.text),variant:"joined"});
  expanded.push({...x,text:flat(x.text),variant:"flat"});
 }
 return expanded.filter(x=>x.text);
}

function derive(x,persona,skill){
 const src=flat(x.source),xc=flat(x.context);
 const sourceHits=new Set();
 for(const {text:field,other,origin="normalized:unknown",variant="norm"} of rawTexts(persona,skill)){
  // The global provenance corpus is supporting evidence only. Search it with
  // native indexOf; never allocate a character-position map for book-sized text.
  if(origin==="provenance-corpus"){
   if(field.includes(src))sourceHits.add(origin);
   continue;
  }
  // Preserve source line boundaries while finding phrases that may themselves
  // contain soft-wrap whitespace. The index map lets us inspect the original
  // line/timing structure after a whitespace-insensitive source match.
  if(variant==="flat")continue;
  const positions=[],compact=[];
  for(let i=0;i<field.length;i++){
   const ch=field[i];
   if(/\s/.test(ch))continue;
   positions.push(i);
   compact.push(ch==="＋"?"+":ch==="－"||ch==="−"?"-":ch);
  }
  const compactText=compact.join("");
  let from=0;
  while(true){
   const atFlat=compactText.indexOf(src,from);
   if(atFlat<0)break;
   const at=positions[atFlat],endAt=positions[atFlat+src.length-1]+1;
   sourceHits.add(origin);
   const clauseStart=field.lastIndexOf("。",at-1)+1;
   const lineStart=field.lastIndexOf("\n",at-1)+1;
   const previousLineEnd=lineStart-1;
   const previousLineStart=previousLineEnd>clauseStart?field.lastIndexOf("\n",previousLineEnd-1)+1:clauseStart;
   const previousLine=field.slice(previousLineStart,previousLineEnd);
   const completedPowerLine=/(?:スキル|マッチ|ダイス)?威力(?:増加|上昇)?[+-]\d+(?:[（(]最大\d+[）)])?$/.test(previousLine);
   const currentLine=field.slice(lineStart,at);
   const startsNewTrigger=/^(?:舞台開始時|戦闘開始時|R開始時|R終了時|ターン終了時|使用時|使用前|使用後|攻撃前|攻撃後|攻撃時|的中時|敵討伐時|マッチ開始時|マッチ進行時|マッチ勝利時|マッチ敗北時|一方攻撃時|被攻撃時|相殺時|守備成功時|回避成功時|クリティカル|混乱効果)/.test(currentLine);
   const previousContinues=/(?:なら|ならば|であれば|の場合|ごとに|につき|数だけ|数の|だけ|\/\d+|／\d+|以上|以下|未満|スキ|ダイス|威力|増加|上昇|減少|変更)[、、：:]*$/.test(previousLine.trim())
     ||(/[ぁ-んァ-ヶー]$/.test(previousLine.trim())&&/^[ぁ-んァ-ヶー]/.test(currentLine.trim()));
   const fallbackLocalStart=startsNewTrigger?Math.max(clauseStart,lineStart,at-80)
     :previousContinues?Math.max(clauseStart,previousLineStart)
     :Math.max(clauseStart,at-80);
   const timingContextMatches=[...field.slice(clauseStart,at).matchAll(/(?:舞台開始時|戦闘開始時|R開始時|R終了時|ターン終了時|使用前|使用時|使用後|攻撃前|攻撃後|攻撃時|的中時|敵討伐時|マッチ開始時|マッチ進行時|マッチ勝利時|マッチ敗北時|一方攻撃時|被攻撃時|相殺時|守備成功時|回避成功時|クリティカル|混乱効果)\s*[:：]/g)];
   const timingContextStart=timingContextMatches.length
     ?clauseStart+timingContextMatches[timingContextMatches.length-1].index
     :fallbackLocalStart;
   const localStart=completedPowerLine?lineStart:Math.max(clauseStart,timingContextStart);
   const before=field.slice(localStart,at);
   const lineEnd=field.indexOf("\n",endAt),clauseEnd=field.indexOf("。",endAt);
   const afterEnd=[lineEnd,clauseEnd].filter(index=>index>=0).reduce((v,i)=>Math.min(v,i),Math.min(field.length,endAt+35));
   const after=field.slice(endAt,afterEnd);
   const localContext=(before+after).trim();
   let contextForm=localContext===xc?"local":flat(joined(before+after))===xc?"localNormalized":null;
   let helperOriginStart=localStart,helperOriginEnd=afterEnd;
   if(!contextForm){
    // coexistingMatchPower stores the first 90 raw characters. Its saved
    // context is independently matched against the same original field.
    if(flat(field.slice(0,90))===xc){
     contextForm="helperWholePrefix";
     helperOriginStart=0;
     helperOriginEnd=Math.min(field.length,90);
    }else{
     // supplementMatchPower removes whitespace, then splits at timing markers
     // and sentence boundaries. Its prefix ends at the next split, not always
     // at character 90: short clauses therefore include the complete source phrase.
     const whole=flat(field);
     const clauseBoundary=Math.max(whole.lastIndexOf("。",atFlat-1)+1,whole.lastIndexOf("\n",atFlat-1)+1);
     const splitTrigger=/(?:使用時|使用前|使用後|攻撃前|攻撃後|マッチ開始時|マッチ進行時|マッチ勝利時|マッチ敗北時|的中時|敵討伐時|R開始時|R終了時|戦闘開始時)[:：]/g;
     const prefix=whole.slice(clauseBoundary,atFlat);
     const triggers=[...prefix.matchAll(splitTrigger)];
     const helperStart=triggers.length?clauseBoundary+triggers[triggers.length-1].index:clauseBoundary;
     const rest=whole.slice(helperStart+1);
     const nextTrigger=[...rest.matchAll(splitTrigger)][0];
     const nextTriggerStart=nextTrigger?helperStart+1+nextTrigger.index:-1;
     const nextPeriod=whole.indexOf("。",helperStart);
     const helperEnd=[nextTriggerStart,nextPeriod].filter(v=>v>=0).reduce((a,b)=>Math.min(a,b),whole.length);
     const helperPrefix=whole.slice(helperStart,Math.min(helperEnd,helperStart+90));
     if(helperPrefix===xc){
      contextForm="helperClausePrefix";
      helperOriginStart=positions[helperStart]??0;
      helperOriginEnd=helperEnd<positions.length?positions[helperEnd]:field.length;
     }
    }
   }
   if(contextForm){
    // Helper contexts are only a matching representation. They may include
    // earlier clauses (coexistingMatchPower stores the first 90 characters).
    // Derive timing and recipient from the candidate's own local source clause,
    // exactly as kindMods does; never let a helper's broad prefix leak old triggers.
    const semanticBefore=joined(before);
    const semanticAfter=joined(after);
    const contextPrefix=field.slice(clauseStart,at)+semanticBefore;
    const nextR=/次のR|次R/.test(contextPrefix);
    const afterResolution=!(nextR&&other)
      &&(AFTER.test(field.slice(clauseStart,at))||AFTER.test(semanticBefore));
    const grantExcluded=/^[、。]?を付与/.test(semanticAfter)
      &&(/(?:自分を除く|自分以外|自分を含まない)/.test(semanticBefore)
        ||(/対象/.test(semanticBefore)&&/(?:ランダム|[0-9０-９]+名)/.test(semanticBefore)));
    const previousClauseStart=Math.max(field.lastIndexOf("。",clauseStart-2)+1,field.lastIndexOf("\n",clauseStart-2)+1);
    const previousClause=field.slice(previousClauseStart,clauseStart);
    const inheritedExcludedAllyGrant=/(?:自分|自身|本人)(?:以外|を除く|を除き|を除いて|を除いた|を除外(?:して|した)?)[^、。\n]{0,24}味方(?:全体|全員|一人|一名|複数名|[0-9０-９]+名|[0-9０-９]+人)?(?:に|へ)[^。\n]{0,50}(?:増加|威力\s*[+-])[^。\n]{0,24}付与/.test(previousClause)
      &&/(?:追加で|さらに)/.test(semanticBefore)&&/(?:付与|与える)/.test(semanticAfter);
    const rec=inheritedExcludedAllyGrant?{applies:false,unresolved:false}:MR(semanticBefore,semanticAfter,persona);
    return {afterResolution,excludedRecipient:inheritedExcludedAllyGrant||!rec.applies||grantExcluded,recipientUnresolved:!!rec.unresolved,contextForm,origin,inputVariant:variant};
   }
   from=atFlat+1;
  }
 }
 return {unmatchedReason:sourceHits.size?"source-found-context-mismatch":"source-not-found",sourceHits:[...sourceHits].slice(0,12)};
}

let checked=0,matched=0,structuralTransitions=0,manualRuleCandidates=0;
const matchedByContextForm={local:0,localNormalized:0,helperWholePrefix:0,helperClausePrefix:0};
const matchedByInputVariant={raw:0,kind:0,norm:0,joined:0,flat:0};
const candidateGenerationSamples={kindMods:[],coexistingMatchPower:[],supplementMatchPower:[]};
const boundaryMismatchesByGeneration={
 kindMods:{afterResolution:0,excludedRecipient:0,recipientUnresolved:0},
 coexistingMatchPower:{afterResolution:0,excludedRecipient:0,recipientUnresolved:0},
 supplementMatchPower:{afterResolution:0,excludedRecipient:0,recipientUnresolved:0}
};
const structuralSamples=[],manualRuleSamples=[];
const bad={afterResolution:[],excludedRecipient:[],recipientUnresolved:[],unmatched:[]};
for(const r of A.records){
 if(r.conditionalSkill?.name){
  checked++;
  structuralTransitions++;
  structuralSamples.push({p:r.persona.name,s:r.skill.name,src:"「"+r.conditionalSkill.name+"」に変更",ctx:"",kind:"damage-only-replacement",damageEV:r.conditionalSkill.damageEV});
 }

 for(const field of ["passCandidates","effectCandidates"])for(const x of (r[field]||[])){
  if(!x.conditional)continue;
  checked++;
  // Skill replacement phrases are structural transformations, not numeric modifier
  // candidates. Keep them visible in a separate bucket instead of treating their
  // intentionally empty context as a failed numeric-boundary reconstruction.
  if(!String(x.context||"").trim()&&/^「[^」]+」に変更$/.test(String(x.source||""))){
   structuralTransitions++;
   structuralSamples.push({p:r.persona.name,s:r.skill.name,src:x.source,ctx:x.context||""});
   continue;
  }
  const d=derive(x,r.persona,r.skill);
  if(d.unmatchedReason){
   const details={p:r.persona.name,s:r.skill.name,src:x.source,ctx:x.context||"",candidateOrigin:x.origin||null,candidateLabel:x.label||"",candidateValue:Number.isFinite(x.value)?x.value:null,candidateFlags:{afterResolution:!!x.afterResolution,excludedRecipient:!!x.excludedRecipient,recipientUnresolved:!!x.recipientUnresolved},conditionCategories:x.conditionCategories||[],reason:d.unmatchedReason,sourceHits:d.sourceHits};
   // These five candidates are explicit general-rule applications from the
   // terminology reference, not auto-generated local-context candidates.
   // Keep them visible in their own evidence bucket only when their source
   // phrase is independently present in this exact skill's text.
   if(x.origin==="リファレンス141-147 (一般規則)"&&d.sourceHits?.some(hit=>hit.startsWith("normalized:skill:")||hit.startsWith("raw-json:skill:"))){
    manualRuleCandidates++;
    manualRuleSamples.push(details);
    continue;
   }
   bad.unmatched.push(details);
   continue;
  }
  matched++;
  matchedByContextForm[d.contextForm]=(matchedByContextForm[d.contextForm]||0)+1;
  matchedByInputVariant[d.inputVariant]=(matchedByInputVariant[d.inputVariant]||0)+1;
  const generator=d.contextForm==="helperWholePrefix"?"coexistingMatchPower"
    :d.contextForm==="helperClausePrefix"?"supplementMatchPower":"kindMods";
  if(candidateGenerationSamples[generator].length<6)candidateGenerationSamples[generator].push({
   p:r.persona.name,s:r.skill.name,src:x.source,contextForm:d.contextForm,inputVariant:d.inputVariant
  });
  for(const k of ["afterResolution","excludedRecipient","recipientUnresolved"]){
   if(d[k]!==!!x[k]){
    boundaryMismatchesByGeneration[generator][k]++;
    bad[k].push({p:r.persona.name,s:r.skill.name,src:x.source,stored:!!x[k],derived:d[k],generator,contextForm:d.contextForm,ctx:norm(x.context).slice(0,90)});
   }
  }
 }
}
const gateCandidates=matched+manualRuleCandidates+bad.unmatched.length;
const unmatchedReasons={},unmatchedByOrigin={};
for(const x of bad.unmatched){
 unmatchedReasons[x.reason]=(unmatchedReasons[x.reason]||0)+1;
 const key=x.candidateOrigin||"(origin missing)";
 unmatchedByOrigin[key]=(unmatchedByOrigin[key]||0)+1;
}
const gateBoundaryAfter=/マッチ勝利時|マッチ敗北時|攻撃後|的中時|敵討伐時|R終了時|ターン終了時|相殺時|被攻撃時|守備成功時|回避成功時/;
const excludedRecipientCue=/自分以外|自分を除く|自分を含まない|自分を含まず|自分を含めない|対象[^。]{0,24}(?:を付与|に付与)|ランダム[^。]{0,24}味方[^。]{0,16}付与/;
const candidateGeneration={
 kindMods:matchedByContextForm.local+matchedByContextForm.localNormalized,
 coexistingMatchPower:matchedByContextForm.helperWholePrefix,
 supplementMatchPower:matchedByContextForm.helperClausePrefix,
 manualDefinition:manualRuleCandidates
};
const manualRuleBoundaryValidation={
 checked:manualRuleSamples.length,
 exactSkillSource:manualRuleSamples.filter(x=>x.sourceHits.some(hit=>hit.startsWith("normalized:skill:")||hit.startsWith("raw-json:skill:"))).length,
 actionTimingOnly:manualRuleSamples.filter(x=>x.ctx==="使用時").length,
 clearStoredFlags:manualRuleSamples.filter(x=>!x.candidateFlags.afterResolution&&!x.candidateFlags.excludedRecipient&&!x.candidateFlags.recipientUnresolved).length,
 noAfterResolutionCue:manualRuleSamples.filter(x=>!gateBoundaryAfter.test(String(x.src)+" "+String(x.ctx))).length,
 noExcludedRecipientCue:manualRuleSamples.filter(x=>!excludedRecipientCue.test(String(x.src)+" "+String(x.ctx))).length,
 statedCapMatchesValue:manualRuleSamples.filter(x=>{
  const cap=String(x.src||"").match(/最大\s*(\d+)/);
  return !!cap&&Number(cap[1])===Number(x.candidateValue);
 }).length
};
const out={checked,gateCandidates,matched,manualRuleCandidates,structuralTransitions,matchedByContextForm,matchedByInputVariant,candidateGeneration,candidateGenerationSamples,boundaryMismatchesByGeneration,manualRuleBoundaryValidation,afterMismatch:bad.afterResolution.length,excludedMismatch:bad.excludedRecipient.length,unresolvedMismatch:bad.recipientUnresolved.length,unmatched:bad.unmatched.length,unmatchedReasons,unmatchedByOrigin,samples:bad,structuralSamples,manualRuleSamples};
writeFileSync("tmp/gate-boundary-derivation.json",JSON.stringify(out,null,1),"utf8");
console.log(JSON.stringify({checked,gateCandidates,matched,manualRuleCandidates,structuralTransitions,matchedByContextForm,matchedByInputVariant,candidateGeneration,boundaryMismatchesByGeneration,manualRuleBoundaryValidation,afterMismatch:bad.afterResolution.length,excludedMismatch:bad.excludedRecipient.length,unresolvedMismatch:bad.recipientUnresolved.length,unmatched:bad.unmatched.length,unmatchedReasons,unmatchedByOrigin}));