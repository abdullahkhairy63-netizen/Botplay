// Deterministic procedural cosmos: value noise + fractal Brownian motion + domain warping.
// A world is addressed by (player seed, 32-bit world index); it is never stored as a giant map.
const fract = x => x - Math.floor(x);
const hash2 = (x,y,seed) => fract(Math.sin(x*127.1+y*311.7+seed*74.7)*43758.5453123);
const smooth = t => t*t*(3-2*t);
function noise(x,y,seed){
  const ix=Math.floor(x),iy=Math.floor(y),fx=smooth(fract(x)),fy=smooth(fract(y));
  const a=hash2(ix,iy,seed),b=hash2(ix+1,iy,seed),c=hash2(ix,iy+1,seed),d=hash2(ix+1,iy+1,seed);
  return (a+(b-a)*fx)*(1-fy)+(c+(d-c)*fx)*fy;
}
function fbm(x,y,seed,octaves=5){
  let sum=0,amp=.5,norm=0,freq=1;
  for(let i=0;i<octaves;i++){sum+=noise(x*freq,y*freq,seed+i*19.19)*amp;norm+=amp;amp*=.5;freq*=2.03;}
  return sum/norm;
}
function hashString(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
const pick=(a,n)=>a[n%a.length];
const syllables=["Aru","Vex","Oma","Kyr","Zan","Ith","Elo","Nym","Qor","Ula","Thar","Mira","Xen","Or"];
const word=(n)=>pick(syllables,n)+pick(syllables,Math.floor(n/7)+3)+pick([""," Prime"," Reach"," IX"," Minor"," Expanse"],Math.floor(n/13)+1);
const BIOMES=[
  {id:"ocean",ar:"محيط",en:"Ocean",color:"#236b91",creature:"abyssal"},
  {id:"forest",ar:"غابة حيوية",en:"Verdant",color:"#39845c",creature:"moss"},
  {id:"desert",ar:"صحراء بلورية",en:"Crystal desert",color:"#c79a54",creature:"shard"},
  {id:"volcanic",ar:"أرض بركانية",en:"Volcanic",color:"#a94c3d",creature:"magma"},
  {id:"ice",ar:"سهول جليدية",en:"Glacial",color:"#9ac9df",creature:"frost"},
  {id:"alien",ar:"أرض غريبة",en:"Xenobiotic",color:"#9066ae",creature:"void"}
];
const CREATURES={
  abyssal:["Lumenfin","Gloomray","Tide Maw"],moss:["Thornback","Mossling","Root Stalker"],
  shard:["Prismite","Glasshorn","Dunewyrm"],magma:["Cindervex","Basaltjaw","Embercoil"],
  frost:["Cryowing","Paleclaw","Snow Warden"],void:["Nullfin","Orbitusk","Strangelet"]
};
export function generateWorld(ownerSeed,index=0,width=64,height=28){
  index=Math.max(0,Math.min(4294967295,Math.floor(Number(index)||0)));
  const seed=hashString(String(ownerSeed)+":"+index);let randomState=seed;const rng=()=>{let t=randomState+=0x6d2b79f5;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};
  const warpX=rng()*1000,warpY=rng()*1000,sea=.43+rng()*.12,rough=.72+rng()*.8;
  const heightMap=[],biomeMap=[],counts=Array(BIOMES.length).fill(0);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const nx=x/width,ny=y/height,lat=Math.abs(ny-.5)*2;
    const wx=fbm(nx*3+warpX,ny*3+warpY,seed+7,3)-.5,wy=fbm(nx*3+warpY,ny*3+warpX,seed+17,3)-.5;
    const continent=fbm((nx+wx*.13)*3.2,(ny+wy*.13)*2.4,seed+31,5);
    const ridge=1-Math.abs(fbm(nx*9+warpX,ny*9+warpY,seed+53,4)*2-1);
    const h=Math.max(0,Math.min(1,continent*.72+ridge*.18*rough+(fbm(nx*18,ny*18,seed+89,2)-.5)*.1));
    const moisture=fbm(nx*4+warpY,ny*4+warpX,seed+101,4),temp=1-lat*.8+(fbm(nx*2,ny*2,seed+131,3)-.5)*.35;
    let bi;
    if(h<sea)bi=0;else if(temp<.28)bi=4;else if(temp>.72&&moisture<.38)bi=2;else if(h>.78&&temp>.58)bi=3;else if(moisture>.61)bi=1;else bi=5;
    heightMap.push(Math.round(h*255));biomeMap.push(bi);counts[bi]++;
  }
  const dominant=counts.indexOf(Math.max(...counts)),primary=BIOMES[dominant],secondary=BIOMES[counts.map((v,i)=>[v,i]).sort((a,b)=>b[0]-a[0])[1][1]];
  const planetType=pick(["terrestrial","oceanic","volcanic","ice giant","anomalous"],seed%5);
  const radius=3500+Math.floor(rng()*92000),gravity=+(0.35+rng()*2.1).toFixed(2),moons=Math.floor(rng()*8),rings=rng()<.24;
  const creatureSeed=hashString(seed+":life"),creatureBase=CREATURES[primary.creature];
  const creatures=Array.from({length:3},(_,i)=>{
    const n=(creatureSeed+i*97)>>>0,form=pick(["quadruped","serpentine","winged","crystalline","floating","burrowing"],n);
    return {id:"life-"+i,name:pick(creatureBase,n>>>3),form,rarity:pick(["Common","Uncommon","Rare","Epic","Legendary"],n>>>7),
      limbs:2+(n%7),horns:(n>>>4)%5,bioluminescence:((n>>>9)%100)<38,element:pick(["Fire","Water","Earth","Air","Electric","Ice","Nature","Shadow","Arcane"],n>>>12)};
  });
  return {index,seed:seed.toString(16).padStart(8,"0"),name:word(seed),type:planetType,radiusKm:radius,gravity,moons,rings,
    climate:{temperatureC:Math.round(-110+rng()*190),atmosphere:pick(["Nitrogen-rich","Methane haze","Thin oxygen","Ammonia clouds","Dense carbon dioxide"],seed>>>5)},
    primaryBiome:primary,secondaryBiome:secondary,lifeScore:Math.round((1-counts[0]/(width*height))*100),
    terrain:{width,height,heightMap,biomeMap},creatures,worldAddress:index.toString(36).toUpperCase()+"-"+seed.toString(36).toUpperCase()};
}
export const WORLD_COUNT=4294967296;
