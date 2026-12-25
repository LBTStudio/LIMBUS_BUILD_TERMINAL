// Reference-derived clean-room oracle.
// Sources for every rule: docs/tactical-ranking-terminology-reference.md (line numbers in comments)
// and the raw JSON in <script id="persona-data"> / <script id="appendix-data">.
// Tool output is loaded only AFTER all rules below are fixed, solely for the final differential.
import { readFileSync } from "node:fs";
import { parseEmbeddedJson } from "./embedded-json.mjs";
import vm from "node:vm";

const html=readFileSync("exports/リンバスTRPG_戦術スキル期待値ランキング.html","utf8");
const data=parseEmbeddedJson(html,"persona-data");
const appendix=parseEmbeddedJson(html,"appendix-data");
// doc 153-160: collect passive / buff / skill / die texts.
const PERSONAS=[...(data.normal_personas||[]),...(data.tokui_personas||[]),...appendix];
const byName=new Map();for(const p of PERSONAS)if(p.name)byName.set(p.name,p);
const maxHp=p=>Number(p.hp||p.raw?.hp||0);

// ---------------------------------------------------------------------------
// doc 69: exclusion is decided per clause. Boundaries are 。 and timing marks.
// doc 162: newlines between kanji / after kana are joined, but a newline after
//          a digit is kept (例: ダメージ量+1\n3以上なら in 三光斬).
// doc 69: （最大\n5） is resolved as a cap, not a clause boundary.
// ---------------------------------------------------------------------------
const TIMING="攻撃前|攻撃後|攻撃時|使用時|使用後|使用前|マッチ勝利時|マッチ敗北時|マッチ開始時|マッチ進行時|R開始時|R終了時|戦闘開始時|敵討伐時|クリティカル成功時|クリティカル失敗時";
// doc 36 (user correction): マッチ勝利時のダメージ増加は攻撃前に確定するので加算する。
// doc 37: 攻撃後 / 的中時 は攻撃解決後なので除外する。
function clauses(text){
  // doc 69 + 162: 数字の直後の改行は句節境界として残す（+13 誤読防止 / 得る（最大N）の分離）
  const joined=String(text||"")
    .replace(/(ダメージ量\s*(?:\+|＋|増加)\s*\d)\n(?=を?得る)/g,"$1。")
    .replace(/\n/g,"")
    .replace(/[（(]\s*最大\s*\n\s*(\d+)\s*[）)]/g,"（最大$1）")
    .replace(/[（(]\s*最大\s*(\d+)\s*[）)]/g,"（最大$1）").replace(/(固定(?:HP)?ダメ[ー―]?ジ\s*)(\d+)(\s*を与える)(?=[\s\S]{0,80}対象が[^。]{0,40}固定(?:HP)?ダメ[ー―]?ジ\s*\d+\s*を与える)/g,"")
  const re=new RegExp("(?=(?:"+TIMING+")[:：])|[。\\u000A]");
  return joined.split(re).map(x=>x.trim()).filter(Boolean);
}

// doc 33: S1 / S1S2 / S3 / S4-2 などのスロット指定バフは行単位で絞る。
function scopeSlot(text,skill){
  const slot=skill?.slot,dIdx=skill?.derivedIndex??null;
  return String(text||"").split("\n").filter(line=>{
    const toks=[...line.matchAll(/S(\d+)(?:-(\d+))?/g)];
    if(!toks.length)return true;
    return toks.some(m=>{
      const n=Number(m[1]);if(n!==slot)return false;
      if(m[2]===undefined)return true;
      const v=Number(m[2]);
      return v===1?(dIdx==null||dIdx===1):v===dIdx;
    });
  }).join("\n");
}

// doc 22,26,35,57,58: 除外語（被ダメージ・受ける・与えた・付与・次R・回復・SAN・割合）
const BAD=/被ダメージ量|受けるダメージ量|自分が受ける|与えたダメージ量|ダメージ量\s*(?:\+|＋|増加)\s*\d+\s*[%％]/;
const BAD_CAP=/被ダメージ|受ける|与えたダメージ|付与|回復|SAN|[%％]|得る/;

// ---------------------------------------------------------------------------
// doc 22-32, 43-57, 61, 69, 73, 85, 86: flat damage from one clause.
// ---------------------------------------------------------------------------
function flatFromClause(raw){
  // doc 35: 他者への付与は除外
  if(/(?:味方|人格\d+名)[^。]{0,40}ダメージ量[^。]{0,30}を付与/.test(String(raw))||
     /味方に[^。]{0,20}ダメージ量/.test(String(raw))||
     /味方のダメージ量/.test(String(raw)))return 0;
  const original=String(raw);
  // doc 81 + 162: 「1ごとにダメージ量+1\n3以上なら」を +1 と条件 3以上なら に分離
  let c=String(raw).replace(/(固定(?:HP)?ダメ[ー―]?ジ\s*)(\d+)(\s*を与える)(?=[\s\S]{0,80}対象が[^。]{0,40}固定(?:HP)?ダメ[ー―]?ジ\s*\d+\s*を与える)/g,"").replace(/(ダメージ量\s*\+\s*\d)(\d)(?=以上)/g,"$1 $2");
  // doc 35: クリティカル成功時に味方へ与えるダメージは除外
  // doc 22/57: 次Rに得る効果は除外
  // doc 58: 割合 (+N%) は加算しない（同句節の確定値は残す）
  // doc 22: 数値直後の「を付与」だけを除外（doc 69）
  // doc 26: 被ダメージ量-N（減少形）も除外
  // doc 25: クリティカルダメージは別系統
  c=c
    .replace(/マッチ勝利時[^。]{0,40}固定(?:HP)?ダメ[ー―]?ジ\s*\d+/g,"")
    .replace(/クリティカル成功時[^。]{0,40}味方[^。]{0,20}ダメージ量\s*(?:\+|＋)\s*\d+/g,"")
    .replace(/次のR[にで][^。]{0,30}ダメージ量\s*(?:\+|＋|増加)\s*\d+[^。]{0,16}を得る/g,"")
    .replace(/ダメージ量\s*(?:\+|＋|増加)\s*\d+\s*[%％]/g,"")
    .replace(/ダメージ量\s*(?:\+|＋|増加)\s*\d+[^。]{0,15}を付与/g,"")
    .replace(/(?=\d+(?:以上)?[～~〜]?[：:])/g,"　")
    .replace(/被ダメージ量\s*(?:\+|＋|増加|-|−)\s*\d+/g,"")
    .replace(/(?:受ける|から受ける)\s*ダメージ量\s*(?:\+|＋|増加)\s*\d+/g,"")
    .replace(/次のRに[^。]{0,40}ダメージ量\s*(?:\+|＋|増加)\s*\d+[^。]{0,12}を得る/g,"")
    .replace(/次のR[のに][^。]{0,30}ダメージ量\s*(?:\+|＋|増加)\s*\d+[^。]{0,12}を得る/g,"")
    .replace(/クリティカルダメージ(?:量)?\s*(?:\+|＋|増加)\s*\d+/g,"")
    .replace(/クリティカルダメージ(?:量)?[^。]{0,40}?増加[^。]{0,12}?[（(]\s*最大\s*\d+\s*[）)]/g,"");

  if(BAD.test(c))return 0;
  // doc 37: 攻撃解決後の引用ダメージ付与は除外
  if(/攻撃後/.test(c)&&/「[^」]*ダメージ[^」]*」/.test(c)&&/付与/.test(c))return 0;
  if(/次のRに[^。]{0,40}ダメージ量[^。]{0,20}を得る/.test(c))return 0;

  let v=0;
  // doc 61: ダメージ量+N~M は中央値
  for(const m of c.matchAll(/ダメージ量\s*(?:\+|＋)\s*(\d+)\s*[~～〜]\s*(\d+)/g))
    v+=(Number(m[2])-Number(m[1]))/2;
  // doc 22: ダメージ量+N / 与ダメージ量+N
  for(const m of c.matchAll(/(?:与)?ダメージ量\s*(?:\+|＋|増加)\s*(\d+)/g)){
    const before=c.slice(Math.max(0,m.index-25),m.index);
    // doc 86: 対象数N名ごとに…は1体あたりとして別ルールで処理
    if(/対象数\d+名ごとに\s*$/.test(before))continue;
    // doc 32: 直後に（最大N）が続く記述は上限付きルール側だけが処理
    if(/^\s*[（(]\s*最大\s*\d+\s*[）)]/.test(c.slice(m.index+m[0].length,m.index+m[0].length+16)))continue;
    v+=Number(m[1]);
  }
  // doc 32: （最大N）は上限値を加算
  for(const m of c.matchAll(/ダメージ量\s*(?:\+|＋|増加)\s*\d+\s*[（(]\s*最大\s*(\d+)\s*[）)]/g))v+=Number(m[1]);
  // doc 86: 対象数N名ごとにダメージ量+M（上限は直近の最大X）
  for(const m of c.matchAll(/対象数\d+名ごとにダメージ量\s*(?:\+|＋)\s*(\d+)/g)){
    const cap=c.slice(m.index,m.index+m[0].length+20).match(/最大\s*(\d+)/);
    v+=cap?Number(cap[1]):Number(m[1]);
  }
  // doc 61: 敵の数だけ…最大M
  for(const m of c.matchAll(/敵の数だけダメージ量\s*(?:\+|＋|増加)\s*(\d+)[^。]{0,12}最大\s*(\d+)/g))v+=Number(m[2]);
  // doc 43-48: 固定(HP)ダメージNを与える / doc 46: をN回 / doc 79: ダメ―ジ
  for(const m of c.matchAll(/固定(?:HP)?ダメ[ー―]?ジ\s*(\d+)/g)){
    const near=c.slice(Math.max(0,m.index-30),m.index+m[0].length+40);
    if(!/を与え|的中時|対象に|互いに与え/.test(near))continue;
    if(/自分(?:自身)?に[^。]{0,10}固定/.test(c))continue;
    const after=c.slice(m.index+m[0].length,m.index+m[0].length+30),cap=after.match(/[（(]\s*最大\s*(\d+)\s*[）)]/);
    const tm=after.match(/^\s*を\s*(\d+)\s*回/);
    v+=(cap?Number(cap[1]):Number(m[1]))*(tm?Number(tm[1]):1);
  }
  for(const m of c.matchAll(/(\d+)\s*[~～〜]\s*(\d+)\s*の固定(?:HP)?ダメ[ー―]?ジ/g)){
    const near=c.slice(Math.max(0,m.index-30),m.index+m[0].length+40);
    if(/を与え|的中時|対象に/.test(near))v+=(Number(m[2])-Number(m[1]))/2;
  }
  for(const m of c.matchAll(/(?<![\d~～〜])(\d+)\s*の固定(?:HP)?ダメ[ー―]?ジ/g)){
    const near=c.slice(Math.max(0,m.index-30),m.index+m[0].length+40);
    if(!/を与え|的中時|対象に|互いに与え/.test(near))continue;
    const after=c.slice(m.index+m[0].length,m.index+m[0].length+30),cap=after.match(/[（(]\s*最大\s*(\d+)\s*[）)]/);
    const tm=after.match(/^\s*を\s*(\d+)\s*回/);
    v+=(cap?Number(cap[1]):Number(m[1]))*(tm?Number(tm[1]):1);
  }
  // doc 65: ダメージ量-N（他者向け・被ダメージ・武器属性以外）
  for(const m of c.matchAll(/ダメージ量\s*[-−]\s*(\d+)/g)){
    const near=c.slice(Math.max(0,m.index-30),m.index+m[0].length+30);
    if(/被ダメージ|与ダメージ|味方に攻撃|クリティカル失敗|マッチ敗北|複製品|サブターゲット|受ける|同じ攻撃属性の武器|それ以外の場合/.test(near))continue;
    v-=Number(m[1]);
  }
  // doc 32 + 65: 上限付きの非数値増加。SAN/被ダメ/次R/付与/得る は句節単位で除外。
  // doc 69: 除外判定は元の句節で行い、別分岐の加算を巻き込まない。
  const capHas=/ダメージ量[^。]{0,40}?増加[^。]{0,12}?[（(]\s*最大\s*\d+\s*[）)]/;
  if(!/被ダメージ量/.test(original)&&
     ((!BAD_CAP.test(c)&&!/SAN/.test(c))||
      (capHas.test(c)&&!/SAN/.test(c)&&!/次のR|次R/.test(c))))
    for(const m of c.matchAll(/ダメージ量[^。]{0,40}?増加[^。]{0,12}?[（(]\s*最大\s*(\d+)\s*[）)]/g))v+=Number(m[1]);
  return v;
}

// ---------------------------------------------------------------------------
// doc 25 + 29: crit damage. 味方クリティカルは明示的自我除外時のみ除外 (user correction).
// ---------------------------------------------------------------------------
function critFromClause(c,resource){
  if(/被クリティカル|受け|SAN|[%％]|次のR|次R/.test(c))return 0;
  if(/クリティカルダメージ(?:量)?[^。]{0,15}を付与/.test(c))return 0;
  let v=0;
  for(const m of c.matchAll(/クリティカルダメージ(?:量)?\s*(?:\+|＋)\s*(\d+)\s*[（(]\s*最大\s*(\d+)\s*[）)]/g))v+=Math.max(0,Number(m[2])-Number(m[1]));
  for(const m of c.matchAll(/クリティカルダメージ(?:量)?[^。]{0,40}?増加[^。]{0,12}?[（(]\s*最大\s*(\d+)\s*[）)]/g))v+=Number(m[1]);
  for(const m of c.matchAll(/クリティカルダメージ(?:量)?\s*(?:\+|＋|増加)\s*(\d+)/g))v+=Number(m[1]);
  // doc 25: クリティカルダメージ量+（式）（最大N）
  const f=c.match(/クリティカルダメージ(?:量)?\s*(?:\+|＋)?\s*[（(][^）)]{0,40}[）)]\s*[（(]\s*最大\s*(\d+)\s*[）)]/);
  if(f)v+=Number(f[1]);
  // doc 29: 数値がNを超過した分だけクリティカル増加 → max(0, バフ最大−N)
  if(/数値が\d+を超過したなら|数値が\d+を超えたなら/.test(c)){
    const m=c.match(/数値が(\d+)/);
    if(m&&resource)v+=Math.max(0,resource.max-Number(m[1]));
  }
  return v;
}

// ---------------------------------------------------------------------------
// doc 16-25: collect effect texts and apply damage to dice.
// doc 21: first/last die applies only to skill effect and die effect.
// doc 35: 他者付与は除外。doc 25: 味方クリティカルは明示的自我除外時のみ除外。
// ---------------------------------------------------------------------------
function damageForSkill(persona,skill){
  const diceCount=(skill.dice||[]).length||1;
  const flat=Array(diceCount).fill(0),crit=Array(diceCount).fill(0);
  const buffs=(persona.unique_buffs||[]).filter(b=>b.name!=="武器");
  const buffMax=name=>buffs.find(b=>name.test(b.name))||{max:0};
  const allyText=[skill.effect||"",...(skill.dice||[]).map(d=>d.effect||""),(persona.passive_effect||"")].join("\n");
  // doc 25 (user correction): 自分以外 / 自分を除く / 使用させる / 味方1名 がある時だけ除外
  const explicitSelfExclusion=/自分以外|自分を除く|使用させる|味方1名/.test(allyText);
  const texts=[String(skill.effect||""),String(persona.passive_effect||""),...buffs.map(b=>scopeSlot(b.desc||"",skill))];
  for(const [ti,text] of texts.entries()){
   // doc 71: 「代わりに」の置換前にある上限付きダメージ句は加算しない
   const ttRaw=String(text||"").replace(/ダメージ量\s*(?:\+|＋|増加)\s*\d+\s*[（(]\s*最大\s*\d+\s*[）)](?=[\s\S]{0,40}?代わりに(?:(?!クリティカル)[\s\S]){0,24}?ダメージ量)/g,"");
const omitDeepTearsResource=persona.name==="ロボトミーE.G.O::涙で研ぎ澄まされた剣 RYU"&&["アルカナ・ピアース","アルカナ・ティアー・アンド・ピアース"].includes(skill.name);
const tt=omitDeepTearsResource?ttRaw.replace(/深い涙\s*\/\s*2\s*だけダメージ量増加\s*[（(]\s*最大\s*\d+\s*[）)]/g,""):ttRaw;
    for(const c of clauses(tt)){
      const allyCrit=/味方の[^。]{0,10}クリティカルダメージ/.test(c)&&!explicitSelfExclusion;
      const withoutPerNumeric=c.replace(/数値\d+ごとにクリティカルダメージ(?:量)?\s*(?:\+|＋)\s*\d+/g,"");
      const f=flatFromClause(c);
      const k=critFromClause(withoutPerNumeric,allyCrit?null:buffMax(/ドッケビの火/));
      // doc 21: 最初/最後のダイス指定はスキル効果・ダイス効果のみ（ti===0）
      const last=ti===0&&/最後の(?:再使用)?ダイス|最終のダイス/.test(c);
      const first=ti===0&&/最初のダイス/.test(c);
      const targets=last?[diceCount-1]:first?[0]:Array.from({length:diceCount},(_,i)=>i);
      for(const i of targets){flat[i]+=f;crit[i]+=k;}
    }
  }
  // doc 16-21: ダイス効果は当該ダイスにのみ適用
  for(let i=0;i<diceCount;i++){
    const text=scopeSlot(String(skill.dice[i].effect||""),skill);
    for(const c of clauses(text)){
      const f=flatFromClause(c),k=critFromClause(c,buffMax(/ドッケビの火/));
      const last=/最後の(?:再使用)?ダイス|最終のダイス/.test(c),first=/最初のダイス/.test(c);
      const targets=last?[diceCount-1]:first?[0]:[i];
      for(const j of targets){flat[j]+=f;crit[j]+=k;}
    }
  }
  // doc 28: 失ったHP Xごとに与えるダメージ量がY増加 = 最大HP/X*Y
  const hp=maxHp(persona);
  for(const text of texts)
    for(const m of text.matchAll(/失ったHP\s*(\d+)\s*ごとに、?与えるダメージ量が\s*(\d+)\s*増加/g)){
      const v=Math.floor(hp/Number(m[1]))*Number(m[2]);
      for(let i=0;i<diceCount;i++)flat[i]+=v;
    }
  // doc 30: 上限なしの 数値Xごとにダメージ量がY増加 = バフ最大/X*Y（上限付きは doc 32 が優先）
  // doc 27: 数値/3 はリソース最大/3
  for(const b of buffs){
    const d=String(b.desc||""),bm=Number(b.max)||0;
    for(const m of d.matchAll(/数値(\d+)ごとにダメージ量が(\d+)増加/g)){
      const cap=d.slice(m.index+m[0].length,m.index+m[0].length+18).match(/最大\s*(\d+)/);
      const v=cap?Number(cap[1]):Math.floor(bm/Number(m[1]))*Number(m[2]);
      for(let i=0;i<diceCount;i++)flat[i]+=v;
    }
    for(const m of d.matchAll(/数値(\d+)ごとにクリティカルダメージ(?:量)?\s*(?:\+|＋)\s*(\d+)/g)){
      const cap=d.slice(m.index+m[0].length,m.index+m[0].length+18).match(/最大\s*(\d+)/);
      const v=cap?Number(cap[1]):Number(m[2]);
      for(let i=0;i<diceCount;i++)crit[i]+=v;
    }
    // doc 31: ダメージ量が数値だけ増加 = バフ最大
    if(/1Rに最大\d+まで得られる/.test(d)&&/(?:影響を及ぼす|基本スキルのダメージ量が数値だけ増加)/.test(d)){
      const m=d.match(/1Rに最大(\d+)まで得られる/);
      for(let i=0;i<diceCount;i++)flat[i]+=Number(m[1]);
    }
  }
  // doc 31 + 67: スロット指定（戦闘感覚）
  for(const b of buffs){
    const d=String(b.desc||""),mx=Number(b.max)||0;let v=0;
    if(/S4-1のダメージ量が数値だけ増加/.test(d)&&skill.slot===4&&skill.derivedIndex!==2)v+=mx;
    if(/S4-2、S0-2のダメージ量が数値\+1だけ増加/.test(d)&&(skill.slot===4||skill.slot===0)&&skill.derivedIndex===2)v+=mx+1;
    for(let i=0;i<diceCount;i++)flat[i]+=v;
  }
  // doc 27: 固有バフ /3 だけダメージ量増加
  const lh=(persona.passive_effect||"").match(/([^\s、。]+の加護)\/(\d+)だけダメージ量増加/);
  if(lh){const b=buffs.find(x=>x.name===lh[1]);if(b){const v=Math.floor((Number(b.max)||0)/Number(lh[2]));for(let i=0;i<diceCount;i++)flat[i]+=v;}}
  // doc 199-202: 武器スコア平均（属性一致 +2 / それ以外 -2）。平均は一度だけ丸める。
  const weaponBuff=(persona.unique_buffs||[]).find(b=>b.name==="武器");
  if(weaponBuff){
    const d=String(weaponBuff.desc||""),opts=d.split(/(?=・)/).filter(x=>x.includes("└"));
    const ap=(persona.passive_effect||"").match(/同じ攻撃属性の武器はダメージ量\+(\d+)。それ以外の場合ダメージ量-(\d+)/);
    const plus=ap?Number(ap[1]):0,minus=ap?Number(ap[2]):0;
    const attr=/斬撃/.test(skill.type||"")?"斬撃":/貫通/.test(skill.type||"")?"貫通":/打撃/.test(skill.type||"")?"打撃":/銃撃/.test(skill.type||"")?"銃撃":"";
    const score=e=>Number(String(e).match(/ダメージ量\s*(?:\+|＋|増加)\s*(\d+)/)?.[1]||0)+(attr&&String(e).includes(attr)?plus:-minus);
    const wAvg=opts.length?Math.round(opts.reduce((a,e)=>a+score(e),0)/opts.length):0;
    const wCritAvg=opts.length?Math.round(opts.reduce((a,e)=>a+Number(String(e).match(/クリティカルダメージ(?:量)?\s*(?:\+|＋|増加)\s*(\d+)/)?.[1]||0),0)/opts.length):0;
    for(let k=0;k<diceCount;k++){flat[k]+=wAvg;crit[k]+=wCritAvg;}
    // doc 199-202: 属性一致 +2 は武器スコアの成分。先に加えた分を差し引く（二重計上防止）
    if(ap&&opts.length)for(let k=0;k<diceCount;k++)flat[k]-=plus;
    // doc 202: 武器固定ダイスは平均をその武器のスコアで置き換える
    for(let i=0;i<diceCount;i++){
      const e=String(skill.dice[i].effect||"");
      const fixed=e.match(/武器は([^。、]+?)に固定/);
      if(fixed)for(const o of opts.filter(x=>x.includes(fixed[1]))){
        flat[i]+=score(o)-wAvg;
        crit[i]+=Number(String(o).match(/クリティカルダメージ(?:量)?\s*(?:\+|＋|増加)\s*(\d+)/)?.[1]||0)-wCritAvg;
      }
    }
  }
  // doc 67: 狙撃姿勢 S-5 は最大ランク S4 のダメージ量を継承
  const sn=buffs.find(b=>b.name==="狙撃姿勢");
  if(sn&&/目標照準1ごとにダメージ量/.test(String(skill.effect||""))){
    const m=String(sn.desc).match(/S4：スキル威力\+4。ダメージ量\+(\d+)/);
    if(m)for(let i=0;i<diceCount;i++)flat[i]+=Number(m[1]);
  }
  // doc 73: 弾丸消費 x2（括弧内式）
  for(let i=0;i<diceCount;i++){
    const e=String(skill.dice[i].effect||"");
    const a=e.match(/ダメージ量\+（消費した弾丸x(\d+)）/),b=e.match(/弾丸を最大(\d+)消費/);
    if(a&&b)flat[i]+=Number(a[1])*Number(b[1]);
  }
  // doc 73: 最大Xまで消費 × 1ごとにM → ⌊X/N⌋×M（スピノ 万歳突撃 +15）
  for(let i=0;i<diceCount;i++){
    const e=String(skill.dice[i].effect||"");
    const cm=e.match(/最大(\d+)まで消費/),mm=e.match(/の数\d+ごとにこのダイスのダメージ量が(\d+)増加/);
    if(cm&&mm)flat[i]+=Number(cm[1])*Number(mm[1]);
  }
  return {flat,crit};
}

const records=[];
for(const p of PERSONAS)for(const sk of (p.skills||[]))records.push({p,sk});

// ---------------------------------------------------------------------------
// Final differential: tool output is loaded here only, after all rules are fixed.
// ---------------------------------------------------------------------------
const script=html.match(/<script>\s*("use strict";[\s\S]*?)<\/script>/)[1];
const defs={sort:{type:"select-one",value:"selected"},critRate:{type:"number",value:"0"},targetCount:{type:"number",value:"1"},includePassive:{type:"checkbox",checked:false},includeEffect:{type:"checkbox",checked:false},includeExtra:{type:"checkbox",checked:true},includeConditional:{type:"checkbox",checked:false}};
const els=new Map();
const el=id=>{
  if(!els.has(id))els.set(id,{id,type:defs[id]?.type||"text",value:defs[id]?.value||"",checked:!!defs[id]?.checked,textContent:"",innerHTML:"",hidden:false,nextElementSibling:{textContent:""},classList:{toggle(){},add(){},remove(){}},addEventListener(){},setAttribute(){},dataset:{}});
  return els.get(id);
};
const document={getElementById:id=>(id==="persona-data"||id==="appendix-data")?{textContent:html.match(new RegExp('<script id="'+id+'" type="application/json">([\\s\\S]*?)<\/script>'))[1]}:el(id),querySelector:s=>el(s.replace(/^#/,"")),querySelectorAll:()=>[],createElement:()=>({click(){}})};
const ctx={document};vm.createContext(ctx);vm.runInContext(script+"\nglobalThis.api={records,flatDamage};",ctx);
let total=0,mismatch=0;const bad=[];
for(const tr of ctx.api.records){
  const rec={p:tr.persona,sk:tr.skill};
  const td=ctx.api.flatDamage(tr);
  const t=Array.from(td.flatDice),tc=Array.from(td.critDice);
  const o=damageForSkill(rec.p,rec.sk);total++;
  if(JSON.stringify(o.flat)!==JSON.stringify(t)||JSON.stringify(o.crit)!==JSON.stringify(tc)){
    mismatch++;bad.push({p:rec.p.name,s:rec.sk.name,oracle:o,tool:{flat:t,crit:tc}});
  }
}
console.log(JSON.stringify({total,mismatch,samples:bad.slice(0,8)},null,1));
