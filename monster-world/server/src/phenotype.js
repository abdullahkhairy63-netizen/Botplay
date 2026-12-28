// Deterministic visual phenotype generator for individual monsters.
import { rngFrom } from "./engine.js";
const PALETTES={
 Fire:["#e8503a","#f6a04d","#6f2635"],Water:["#2f8fe0","#8ed9e8","#164b78"],Nature:["#4caf50","#b2d98b","#245b3c"],Earth:["#9a6b3f","#d1ad78","#51402f"],Air:["#8fd3c8","#d7f0e8","#4d8c91"],Electric:["#d6ae16","#fff09a","#6d5c1a"],Ice:["#9cd8f5","#e5f7ff","#4d8cb4"],Shadow:["#5b3f8c","#a18bc7","#29213f"],Light:["#e8cf83","#fff2c7","#9d8747"],Arcane:["#c04bd6","#e9a5f0","#653b9a"]
};
export function generatePhenotype(seed,genes={},element="Water"){
 const rng=rngFrom(String(seed)),gene=k=>Math.max(0,Math.min(31,Number(genes[k])||0))/31,jitter=(b,s)=>b+(rng()*2-1)*s;
 const palette=PALETTES[element]||PALETTES.Water,primary=palette[Math.floor(rng()*palette.length)];
 const secondary=palette[(palette.indexOf(primary)+1+Math.floor(rng()*(palette.length-1)))%palette.length];
 const patterns=["mottled","striped","speckled","crystal-veined","ember-dusted"];
 return {version:1,bodyScale:+Math.max(.82,Math.min(1.22,jitter(.9+gene("vigor")*.22,.035))).toFixed(3),headScale:+Math.max(.84,Math.min(1.2,jitter(.94+gene("guard")*.12,.04))).toFixed(3),wingSpan:+Math.max(.72,Math.min(1.42,jitter(.82+gene("swift")*.45,.08))).toFixed(3),tailLength:+Math.max(.72,Math.min(1.5,jitter(.82+gene("might")*.48,.09))).toFixed(3),spikeCount:2+Math.floor(rng()*4),primaryColor:primary,secondaryColor:secondary,pattern:patterns[Math.floor(rng()*patterns.length)],seedTag:String(seed).slice(-8)};
}
