// Deterministic visual phenotype generator for individual monsters.
import { rngFrom } from "./engine.js";
const PALETTES={
 Fire:["#e8503a","#f6a04d","#6f2635"],Water:["#2f8fe0","#8ed9e8","#164b78"],Nature:["#4caf50","#b2d98b","#245b3c"],Earth:["#9a6b3f","#d1ad78","#51402f"],Air:["#8fd3c8","#d7f0e8","#4d8c91"],Electric:["#d6ae16","#fff09a","#6d5c1a"],Ice:["#9cd8f5","#e5f7ff","#4d8cb4"],Shadow:["#5b3f8c","#a18bc7","#29213f"],Light:["#e8cf83","#fff2c7","#9d8747"],Arcane:["#c04bd6","#e9a5f0","#653b9a"]
};
const HORN_STYLES=["crown","swept","short","curved"];
const WING_STYLES=["broad","narrow","ragged"];
const TAIL_STYLES=["spade","fin","club"];
export function generatePhenotype(seed,genes={},element="Water",element2=null){
 const rng=rngFrom(String(seed)),gene=k=>Math.max(0,Math.min(31,Number(genes[k])||0))/31,jitter=(b,s)=>b+(rng()*2-1)*s;
 const palette=PALETTES[element]||PALETTES.Water,secondaryPalette=element2&&PALETTES[element2]?PALETTES[element2]:palette;
 const primary=palette[Math.floor(rng()*palette.length)];
 const secondary=element2&&element2!==element?secondaryPalette[Math.floor(rng()*secondaryPalette.length)]:palette[(palette.indexOf(primary)+1+Math.floor(rng()*(palette.length-1)))%palette.length];
 const patterns=["mottled","striped","speckled","crystal-veined","ember-dusted"];
 const hybridCrest=element2&&element2!==element?{style:["twin","crown","swept"][Math.floor(rng()*3)],primaryColor:palette[0],secondaryColor:secondaryPalette[0]}:null;
 return {version:1,hybridCrest,bodyScale:+Math.max(.82,Math.min(1.22,jitter(.9+gene("vigor")*.22,.035))).toFixed(3),headScale:+Math.max(.84,Math.min(1.2,jitter(.94+gene("guard")*.12,.04))).toFixed(3),wingSpan:+Math.max(.72,Math.min(1.42,jitter(.82+gene("swift")*.45,.08))).toFixed(3),tailLength:+Math.max(.72,Math.min(1.5,jitter(.82+gene("might")*.48,.09))).toFixed(3),spikeCount:2+Math.floor(rng()*4),primaryColor:primary,secondaryColor:secondary,pattern:patterns[Math.floor(rng()*patterns.length)],hornStyle:HORN_STYLES[Math.floor(rng()*HORN_STYLES.length)],wingStyle:WING_STYLES[Math.floor(rng()*WING_STYLES.length)],tailStyle:TAIL_STYLES[Math.floor(rng()*TAIL_STYLES.length)],seedTag:String(seed).slice(-8)};
}
const bounded=(value,min,max)=>Math.max(min,Math.min(max,value));
function readParentPhenotype(parent,seed,genes,element){
 if(parent.phenotype_json){try{const value=JSON.parse(parent.phenotype_json);if(value&&value.version===1)return value;}catch{}}
 return generatePhenotype(seed,genes,element);
}
export function inheritPhenotype(seed,parentA,parentB,genes={},element="Water",element2=null){
 const rng=rngFrom(String(seed)),fallback=generatePhenotype(String(seed)+":base",genes,element,element2);
 const a=readParentPhenotype(parentA,String(seed)+":parent-a",{vigor:parentA.gene_vigor,might:parentA.gene_might,guard:parentA.gene_guard,swift:parentA.gene_swift},element);
 const b=readParentPhenotype(parentB,String(seed)+":parent-b",{vigor:parentB.gene_vigor,might:parentB.gene_might,guard:parentB.gene_guard,swift:parentB.gene_swift},element);
 let mutated=false;
 const trait=(key,min,max,mutation)=>{
  let value=(Number(a[key]??fallback[key])+Number(b[key]??fallback[key]))/2;
  if(rng()<.14){mutated=true;value+=(rng()<.5?-1:1)*(.025+rng()*mutation);}
  return Number(bounded(value,min,max).toFixed(3));
 };
 let spikes=((Number(a.spikeCount)||fallback.spikeCount)+(Number(b.spikeCount)||fallback.spikeCount))/2;
 if(rng()<.14){mutated=true;spikes+=(rng()<.5?-1:1);}
 const pick=(x,y,z)=>{const r=rng();return r<.45?x:r<.9?y:z;};
 const categorical=(key,allowed)=>{
  const inherited=pick(a[key]||fallback[key],b[key]||fallback[key],fallback[key]);
  if(rng()<.08){mutated=true;return allowed[Math.floor(rng()*allowed.length)];}
  return allowed.includes(inherited)?inherited:fallback[key];
 };
 return {version:1,bodyScale:trait("bodyScale",.82,1.22,.10),headScale:trait("headScale",.84,1.20,.09),wingSpan:trait("wingSpan",.72,1.42,.14),tailLength:trait("tailLength",.72,1.50,.14),spikeCount:Math.round(bounded(spikes,2,5)),primaryColor:pick(a.primaryColor||fallback.primaryColor,b.primaryColor||fallback.primaryColor,fallback.primaryColor),secondaryColor:pick(a.secondaryColor||fallback.secondaryColor,b.secondaryColor||fallback.secondaryColor,fallback.secondaryColor),pattern:pick(a.pattern||fallback.pattern,b.pattern||fallback.pattern,fallback.pattern),hybridCrest:fallback.hybridCrest,hornStyle:categorical("hornStyle",HORN_STYLES),wingStyle:categorical("wingStyle",WING_STYLES),tailStyle:categorical("tailStyle",TAIL_STYLES),seedTag:String(seed).slice(-8),mutation:mutated};
}
