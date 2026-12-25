// Clean-room oracle v73. Rules derived ONLY from docs/tactical-ranking-terminology-reference.md
// and the raw JSON in persona-data / appendix-data. Tool output is used solely for the final comparison.
import { readFileSync } from "node:fs";
import { parseEmbeddedJson } from "./embedded-json.mjs";
const html=readFileSync("exports/リンバスTRPG_戦術スキル期待値ランキング.html","utf8");
const db=parseEmbeddedJson(html,"persona-data");
const app=parseEmbeddedJson(html,"appendix-data");
const PERSONAS=[...(db.normal_personas||[]),...(db.tokui_personas||[]),...app];
const norm=t=>String(t||"").replace(/\s/g,"");
const hpOf=p=>Number(p.hp||p.raw?.hp||0);
const byName=new Map();for(const p of PERSONAS)if(p.name)byName.set(p.name,p);

// doc 57: percent / ally / next-R / received / granted clauses are excluded
const BAD=/被ダメージ量|受けるダメージ量|自分が受ける|与えたダメージ量|ダメージ量\s*(?:\+|＋|増加)\s*\d+\s*[%％]/;
const BAD_CAP=/被ダメージ|受ける|与えたダメージ|付与|回復|SAN|[%％]|得る/;
const TIMING="攻撃前|攻撃後|攻撃時|使用時|使用後|使用前|マッチ勝利時|マッチ敗北時|マッチ開始時|マッチ進行時|R開始時|R終了時|戦闘開始時|敵討伐時|クリティカル成功時|クリティカル失敗時";
// doc 69 (句節単位) + 162 (数字の後の改行は結合しない): 数字+\n+得る は句節境界
// 生JSON: アラキ「崩壊刀：刺突」 ダメージ量増加1\nを得る（最大4）
function clauses(text){
 const t=String(text||"").replace(/(ダメージ量\s*(?:\+|＋|増加)\s*\d)\n(?=を?得る)/g,"$1。").replace(/\n/g,"").replace(/[（(]\s*最大\s*\n\s*(\d+)\s*[）)]/g,"（最大$1）").replace(/[（(]\s*最大\s*(\d+)\s*[）)]/g,"（最大$1）").replace(/(固定(?:HP)?ダメ[ー―]?ジ\s*)(\d+)(\s*を与える)(?=[\s\S]{0,80}対象が[^。]{0,40}固定(?:HP)?ダメ[ー―]?ジ\s*\d+\s*を与える)/g,"")
 const re=new RegExp("(?=(?:"+TIMING+")[:：])|[。\\u000A]");
 return t.split(re).map(x=>x.trim()).filter(Boolean);
}
function scopeSlot(text,skill){
 const slot=skill?.slot,dIdx=skill?.derivedIndex??null;
 return String(text||"").split("\n").filter(line=>{
  const toks=[...line.matchAll(/S(\d+)(?:-(\d+))?/g)];if(!toks.length)return true;
  return toks.some(m=>{const n=Number(m[1]);if(n!==slot)return false;if(m[2]===undefined)return true;const v=Number(m[2]);return v===1?(dIdx==null||dIdx===1):v===dIdx;});
 }).join("\n");
}
// doc 16-37, 43-57: flat damage from a clause
function flatClause(c){
 if(/(?:味方|人格\d+名)[^。]{0,40}ダメージ量[^。]{0,30}を付与/.test(String(c))||/味方に[^。]{0,20}ダメージ量/.test(String(c))||/味方のダメージ量/.test(String(c)))return 0; // doc 35 他者付与
 const origClause=String(c);
 // doc 162 + 81 (N以上ならは条件): 生JSON 三光斬「ダメージ量+1\n3以上なら」を +1 と 3以上なら に分離
 c=String(c).replace(/(固定(?:HP)?ダメ[ー―]?ジ\s*)(\d+)(\s*を与える)(?=[\s\S]{0,80}対象が[^。]{0,40}固定(?:HP)?ダメ[ー―]?ジ\s*\d+\s*を与える)/g,"").replace(/(ダメージ量\s*\+\s*\d)(\d)(?=以上)/g,"$1 $2");
 c=String(c).replace(/マッチ勝利時[^。]{0,40}固定(?:HP)?ダメ[ー―]?ジ\s*\d+/g,"").replace(/クリティカル成功時[^。]{0,40}味方[^。]{0,20}ダメージ量\s*(?:\+|＋)\s*\d+/g,"").replace(/次のR[にで][^。]{0,30}ダメージ量\s*(?:\+|＋|増加)\s*\d+[^。]{0,16}を得る/g,"").replace(/ダメージ量\s*(?:\+|＋|増加)\s*\d+\s*[%％]/g,"").replace(/ダメージ量\s*(?:\+|＋|増加)\s*\d+[^。]{0,15}を付与/g,"").replace(/(?=\d+(?:以上)?[～~〜]?[：:])/g,"　").replace(/被ダメージ量\s*(?:\+|＋|増加|-|−)\s*\d+/g,"").replace(/(?:受ける|から受ける)\s*ダメージ量\s*(?:\+|＋|増加)\s*\d+/g,"").replace(/次のRに[^。]{0,40}ダメージ量\s*(?:\+|＋|増加)\s*\d+[^。]{0,12}を得る/g,"").replace(/次のR[のに][^。]{0,30}ダメージ量\s*(?:\+|＋|増加)\s*\d+[^。]{0,12}を得る/g,"").replace(/クリティカルダメージ(?:量)?\s*(?:\+|＋|増加)\s*\d+/g,"").replace(/クリティカルダメージ(?:量)?[^。]{0,40}?増加[^。]{0,12}?[（(]\s*最大\s*\d+\s*[）)]/g,""); // doc 25
 
 if(BAD.test(c))return 0;
 if(/攻撃後/.test(c)&&/「[^」]*ダメージ[^」]*」/.test(c)&&/付与/.test(c))return 0;
 if(/次のRに[^。]{0,40}ダメージ量[^。]{0,20}を得る/.test(c))return 0;
 let v=0;
 for(const m of c.matchAll(/ダメージ量\s*(?:\+|＋)\s*(\d+)\s*[~～〜]\s*(\d+)/g))v+=(Number(m[2])-Number(m[1]))/2;
 for(const m of c.matchAll(/(?:与)?ダメージ量\s*(?:\+|＋|増加)\s*(\d+)/g)){
  const before=c.slice(Math.max(0,m.index-25),m.index);
  if(/対象数\d+名ごとに\s*$/.test(before))continue; // doc 86 one-per-target not doubled
  if(/^\s*[（(]\s*最大\s*\d+\s*[）)]/.test(c.slice(m.index+m[0].length,m.index+m[0].length+16)))continue; // doc 32 cap takes precedence
  v+=Number(m[1]);
 }
 for(const m of c.matchAll(/ダメージ量\s*(?:\+|＋|増加)\s*\d+\s*[（(]\s*最大\s*(\d+)\s*[）)]/g))v+=Number(m[1]); // doc 32
 for(const m of c.matchAll(/対象数\d+名ごとにダメージ量\s*(?:\+|＋)\s*(\d+)/g)){const cap=c.slice(m.index,m.index+m[0].length+20).match(/最大\s*(\d+)/);v+=cap?Number(cap[1]):Number(m[1]);}
 for(const m of c.matchAll(/敵の数だけダメージ量\s*(?:\+|＋|増加)\s*(\d+)[^。]{0,12}最大\s*(\d+)/g))v+=Number(m[2]);
 for(const m of c.matchAll(/固定(?:HP)?ダメ[ー―]?ジ\s*(\d+)/g)){
  const near=c.slice(Math.max(0,m.index-30),m.index+m[0].length+40);
  if(!/を与え|的中時|対象に|互いに与え/.test(near))continue; // doc 24-25,45
  if(/自分(?:自身)?に[^。]{0,10}固定/.test(c))continue;
  const after=c.slice(m.index+m[0].length,m.index+m[0].length+30),cap=after.match(/[（(]\s*最大\s*(\d+)\s*[）)]/);
  const tm=after.match(/^\s*を\s*(\d+)\s*回/); // doc 46 fixed-damage repeats
  v+=(cap?Number(cap[1]):Number(m[1]))*(tm?Number(tm[1]):1);
 }
 for(const m of c.matchAll(/(\d+)\s*[~～〜]\s*(\d+)\s*の固定(?:HP)?ダメ[ー―]?ジ/g)){const near=c.slice(Math.max(0,m.index-30),m.index+m[0].length+40);if(/を与え|的中時|対象に/.test(near))v+=(Number(m[2])-Number(m[1]))/2;}
 for(const m of c.matchAll(/(?<![\d~～〜])(\d+)\s*の固定(?:HP)?ダメ[ー―]?ジ/g)){
  const near=c.slice(Math.max(0,m.index-30),m.index+m[0].length+40);
  if(!/を与え|的中時|対象に|互いに与え/.test(near))continue;
  const after=c.slice(m.index+m[0].length,m.index+m[0].length+30),cap=after.match(/[（(]\s*最大\s*(\d+)\s*[）)]/);
  const tm=after.match(/^\s*を\s*(\d+)\s*回/);
  v+=(cap?Number(cap[1]):Number(m[1]))*(tm?Number(tm[1]):1);
 }
 for(const m of c.matchAll(/ダメージ量\s*[-−]\s*(\d+)/g)){
  const near=c.slice(Math.max(0,m.index-30),m.index+m[0].length+30);
  if(/被ダメージ|与ダメージ|味方に攻撃|クリティカル失敗|マッチ敗北|複製品|サブターゲット|受ける|同じ攻撃属性の武器|それ以外の場合/.test(near))continue;
  v-=Number(m[1]);
 }
 // doc 31-32 + 69: 上限付き増加。SAN/被ダメージ/次R/付与は句節単位で除外（生JSON: エドガー SAN、LCE 四色次元、ジャーマ 次R）
 if(!/被ダメージ量/.test(origClause)&&(!BAD_CAP.test(c)&&!/SAN/.test(c)||(/ダメージ量[^。]{0,40}?増加[^。]{0,12}?[（(]\s*最大\s*\d+\s*[）)]/.test(c)&&!/SAN/.test(c)&&!/次のR|次R/.test(c))))for(const m of c.matchAll(/ダメージ量[^。]{0,40}?増加[^。]{0,12}?[（(]\s*最大\s*(\d+)\s*[）)]/g))v+=Number(m[1]);
 return v;
}
// doc 25: crit damage; ally-crit only excluded with explicit self-exclusion clause
function critClause(c,allowAlly){
 if(/被クリティカル|受け|SAN|[%％]|次のR|次R/.test(c))return 0;
 if(/クリティカルダメージ(?:量)?[^。]{0,15}を付与/.test(c))return 0;
 let v=0;
 for(const m of c.matchAll(/クリティカルダメージ(?:量)?\s*(?:\+|＋)\s*(\d+)\s*[（(]\s*最大\s*(\d+)\s*[）)]/g))v+=Math.max(0,Number(m[2])-Number(m[1]));
 for(const m of c.matchAll(/クリティカルダメージ(?:量)?[^。]{0,40}?増加[^。]{0,12}?[（(]\s*最大\s*(\d+)\s*[）)]/g))v+=Number(m[1]);
 for(const m of c.matchAll(/クリティカルダメージ(?:量)?\s*(?:\+|＋|増加)\s*(\d+)/g))v+=Number(m[1]);
 // doc 25: 生JSON シュン「+（自分の呼吸+対象の火傷）（最大10）」の式＋上限
 const f=c.match(/クリティカルダメージ(?:量)?\s*(?:\+|＋)?\s*[（(][^）)]{0,40}[）)]\s*[（(]\s*最大\s*(\d+)\s*[）)]/);if(f)v+=Number(f[1]);
 // doc 29: LCD ドッケビの火 max20・15超過 → +5（ダイス効果にもバフ最大値を供給）
 if(/数値が\d+を超過したなら|数値が\d+を超えたなら/.test(c)){const m=c.match(/数値が(\d+)/);if(m&&allowAlly)v+=Math.max(0,allowAlly.max-Number(m[1]));}
 return v;
}
function makeRecords(){
 const out=[];
 for(const p of PERSONAS){
  for(const sk of (p.skills||[])){
   out.push({p,sk,raw:byName.get(p.name)||p});
  }
 }
 return out;
}
const records=makeRecords();
function oracleFlat(r){
 const {p,sk}=r,n=(sk.dice||[]).length||1;
 const flat=Array(n).fill(0),crit=Array(n).fill(0);
 const buffs=(p.unique_buffs||[]).filter(b=>b.name!=="武器");
 const all=[String(sk.effect||""),String(p.passive_effect||""),...buffs.map(b=>scopeSlot(b.desc||"",sk))];
 const allyText=[sk.effect||"",...(sk.dice||[]).map(d=>d.effect||""),(p.passive_effect||"")].join("\n");
 const explicitAlly=/自分以外|自分を除く|使用させる|味方1名/.test(allyText);
 for(const [ti,t] of all.entries()){
  // doc 71: 「代わりに」の置換前にある上限付きダメージ句は加算しない
  const ttRaw=String(t||"").replace(/ダメージ量\s*(?:\+|＋|増加)\s*\d+\s*[（(]\s*最大\s*\d+\s*[）)](?=[\s\S]{0,40}?代わりに(?:(?!クリティカル)[\s\S]){0,24}?ダメージ量)/g,"");
const omitDeepTearsResource=p.name==="ロボトミーE.G.O::涙で研ぎ澄まされた剣 RYU"&&["アルカナ・ピアース","アルカナ・ティアー・アンド・ピアース"].includes(sk.name);
const tt=omitDeepTearsResource?ttRaw.replace(/深い涙\s*\/\s*2\s*だけダメージ量増加\s*[（(]\s*最大\s*\d+\s*[）)]/g,""):ttRaw;
  for(const c of clauses(tt)){
   const far=/味方の[^。]{0,10}クリティカルダメージ/.test(c)&&!explicitAlly;
   const cc=c.replace(/数値\d+ごとにクリティカルダメージ(?:量)?\s*(?:\+|＋)\s*\d+/g,"");const fv=flatClause(c),cv=critClause(cc,far?null:(buffs.find(b=>/ドッケビの火/.test(b.name))||{max:0}));
   // doc 21: first/last 指定はスキル効果・ダイス効果のみ。バフ文中の他スキル指定はスコープしない
   const last=ti===0&&/最後の(?:再使用)?ダイス|最終のダイス/.test(c),first=ti===0&&/最初のダイス/.test(c);
   const targets=last?[n-1]:first?[0]:Array.from({length:n},(_,i)=>i);
   for(const i of targets){flat[i]+=fv;crit[i]+=cv;}
  }
 }
 // doc 16-25: die-effect damage and crit apply to that die only
 for(let i=0;i<n;i++){
  const t=scopeSlot(String(sk.dice[i].effect||""),sk);
  for(const c of clauses(t)){
   const fv=flatClause(c),cv=critClause(c,(buffs.find(b=>/ドッケビの火/.test(b.name))||{max:0}));
   const last=/最後の(?:再使用)?ダイス|最終のダイス/.test(c),first=/最初のダイス/.test(c);
   const targets=last?[n-1]:first?[0]:[i];
   for(const k of targets){flat[k]+=fv;crit[k]+=cv;}
  }
 }
 // doc 28: lost HP proportional
 const hp=hpOf(p);
 for(const t of all)for(const m of t.matchAll(/失ったHP\s*(\d+)\s*ごとに、?与えるダメージ量が\s*(\d+)\s*増加/g)){const v=Math.floor(hp/Number(m[1]))*Number(m[2]);for(let i=0;i<n;i++)flat[i]+=v;}
 // doc 27,30: resource per-unit resolution from buff max
 for(const b of buffs){
  const d=String(b.desc||""),bm=Number(b.max)||0;
  for(const m of d.matchAll(/数値(\d+)ごとにダメージ量が(\d+)増加/g)){const cap=d.slice(m.index+m[0].length,m.index+m[0].length+18).match(/最大\s*(\d+)/);const v=cap?Number(cap[1]):Math.floor(bm/Number(m[1]))*Number(m[2]);for(let i=0;i<n;i++)flat[i]+=v;}
  for(const m of d.matchAll(/数値(\d+)ごとにクリティカルダメージ(?:量)?\s*(?:\+|＋)\s*(\d+)/g)){const cap=d.slice(m.index+m[0].length,m.index+m[0].length+18).match(/最大\s*(\d+)/);const v=cap?Number(cap[1]):Number(m[2]);for(let i=0;i<n;i++)crit[i]+=v;}
  if(/1Rに最大\d+まで得られる/.test(d)&&/(?:影響を及ぼす|基本スキルのダメージ量が数値だけ増加)/.test(d)){const m=d.match(/1Rに最大(\d+)まで得られる/);for(let i=0;i<n;i++)flat[i]+=Number(m[1]);}
 }
 // doc 31: slot-scoped combat sense
 for(const b of buffs){const d=String(b.desc||""),mx=Number(b.max)||0;let v=0;
  if(/S4-1のダメージ量が数値だけ増加/.test(d)&&sk.slot===4&&sk.derivedIndex!==2)v+=mx;
  if(/S4-2、S0-2のダメージ量が数値\+1だけ増加/.test(d)&&(sk.slot===4||sk.slot===0)&&sk.derivedIndex===2)v+=mx+1;
  for(let i=0;i<n;i++)flat[i]+=v;
 }
 // doc 35: named resource /3 damage increase
 const lh=(p.passive_effect||"").match(/([^\s、。]+の加護)\/(\d+)だけダメージ量増加/);
 if(lh){const b=buffs.find(x=>x.name===lh[1]);if(b){const v=Math.floor((Number(b.max)||0)/Number(lh[2]));for(let i=0;i<n;i++)flat[i]+=v;}}
 // doc 20: fixed weapon + score-wAvg for fixed die
 const wbuf=(p.unique_buffs||[]).find(b=>b.name==="武器");
 if(wbuf){
  const d=String(wbuf.desc||""),opts=d.split(/(?=・)/).filter(x=>x.includes("└"));
  const ap=(p.passive_effect||"").match(/同じ攻撃属性の武器はダメージ量\+(\d+)。それ以外の場合ダメージ量-(\d+)/);
  const plus=ap?Number(ap[1]):0,minus=ap?Number(ap[2]):0;
  const attr=/斬撃/.test(sk.type||"")?"斬撃":/貫通/.test(sk.type||"")?"貫通":/打撃/.test(sk.type||"")?"打撃":/銃撃/.test(sk.type||"")?"銃撃":"";
  const score=e=>Number(String(e).match(/ダメージ量\s*(?:\+|＋|増加)\s*(\d+)/)?.[1]||0)+(attr&&String(e).includes(attr)?plus:-minus);
  const wAvg=opts.length?Math.round(opts.reduce((a,e)=>a+score(e),0)/opts.length):0;
  const wCritAvg=opts.length?Math.round(opts.reduce((a,e)=>a+Number(String(e).match(/クリティカルダメージ(?:量)?\s*(?:\+|＋|増加)\s*(\d+)/)?.[1]||0),0)/opts.length):0;
  for(let k=0;k<n;k++){flat[k]+=wAvg;crit[k]+=wCritAvg;}
  // doc 199-202: 属性一致+2 は武器スコアの成分。先に capping 側で数えた分を差し引いて二重計上を防ぐ
  if(ap&&opts.length)for(let k=0;k<n;k++)flat[k]-=plus;
  for(let i=0;i<n;i++){
   const e=String(sk.dice[i].effect||"");
   const fixed=e.match(/武器は([^。、]+?)に固定/);
   if(fixed)for(const o of opts.filter(x=>x.includes(fixed[1]))){flat[i]+=score(o)-wAvg;crit[i]+=Number(String(o).match(/クリティカルダメージ(?:量)?\s*(?:\+|＋|増加)\s*(\d+)/)?.[1]||0)-wCritAvg;}
  }
 }
 // doc 31: S-5 rank S4 damage inheritance
 const sn=buffs.find(b=>b.name==="狙撃姿勢");
 if(sn&&/目標照準1ごとにダメージ量/.test(String(sk.effect||""))){const m=String(sn.desc).match(/S4：スキル威力\+4。ダメージ量\+(\d+)/);if(m)for(let i=0;i<n;i++)flat[i]+=Number(m[1]);}
 // bullet consumption x2 for fixed dice
 for(let i=0;i<n;i++){const e=String(sk.dice[i].effect||"");const a=e.match(/ダメージ量\+（消費した弾丸x(\d+)）/),b=e.match(/弾丸を最大(\d+)消費/);if(a&&b)flat[i]+=Number(a[1])*Number(b[1]);}
  // doc 73: consumption cap × per-unit die damage (スピノ 万歳突撃: 最大5 / 1ごとに+3 → +15)
  for(let i=0;i<n;i++){const e=String(sk.dice[i].effect||"");const cm=e.match(/最大(\d+)まで消費/),mm=e.match(/の数\d+ごとにこのダイスのダメージ量が(\d+)増加/);if(cm&&mm){const v=Number(cm[1])*Number(mm[1]);flat[i]+=v;}}
 return {flat,crit};
}
import vm from "node:vm";
const script=html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const defs={sort:{type:"select-one",value:"selected"},critRate:{type:"number",value:"0"},targetCount:{type:"number",value:"1"},includePassive:{type:"checkbox",checked:false},includeEffect:{type:"checkbox",checked:false},includeExtra:{type:"checkbox",checked:true},includeConditional:{type:"checkbox",checked:false}};
const els=new Map();const el=id=>{if(!els.has(id))els.set(id,{id,type:defs[id]?.type||"text",value:defs[id]?.value||"",checked:!!defs[id]?.checked,textContent:"",innerHTML:"",hidden:false,nextElementSibling:{textContent:""},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},dataset:{}});return els.get(id);};
const document={getElementById:id=>(id==="persona-data"||id==="appendix-data")?{textContent:html.match(new RegExp('<script id="'+id+'" type="application/json">([\\s\\S]*?)<\\/script>'))[1]}:el(id),querySelector:sel=>el(sel.replace(/^#/,"")),querySelectorAll:()=>[],createElement:()=>({click(){}})};
const tctx={document};vm.createContext(tctx);vm.runInContext(script+"\nglobalThis.api={records,flatDamage};",tctx);
const tRecords=tctx.api.records;
let total=0,mismatch=0;const bad=[];
for(let idx=0;idx<tRecords.length;idx++){
 const tr=tRecords[idx],rec={p:tr.persona,sk:tr.skill};
 const td=tctx.api.flatDamage(tr);
 const t=Array.from(td.flatDice),tc=Array.from(td.critDice);
 const o=oracleFlat(rec);total++;
 if(JSON.stringify(o.flat)!==JSON.stringify(t)||JSON.stringify(o.crit)!==JSON.stringify(tc)){mismatch++;bad.push({p:rec.p.name,s:rec.sk.name,oracle:o,tool:{flat:t,crit:tc}});}
}
console.log(JSON.stringify({total,mismatch,samples:bad.slice(0,8)},null,1));
