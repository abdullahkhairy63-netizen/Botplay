// Server-authoritative expeditions across deterministic procedural worlds.
import { GameError, atomicWith } from "./service.js";
import { randSeed, rngFrom, rollGenes, PERSONALITIES } from "./engine.js";
import { generatePhenotype } from "./phenotype.js";

const uid=()=>crypto.randomUUID();
export const EXPEDITION_ZONES=[
  {id:"verdant_basin",ar:"حوض الغابة الحية",en:"Verdant Basin",biome:"forest",elements:["Nature","Earth"],minLevel:1,duration:180,supply:"food_root",supplyCost:2,gold:[55,95],food:"food_fruit",foodRange:[1,3],evoChance:.04,essenceChance:.02,discovery:.16},
  {id:"abyssal_shelf",ar:"رف الأعماق",en:"Abyssal Shelf",biome:"ocean",elements:["Water"],minLevel:2,duration:240,supply:"food_fruit",supplyCost:2,gold:[75,125],food:"food_fungus",foodRange:[1,3],evoChance:.07,essenceChance:.04,discovery:.18},
  {id:"cinder_rift",ar:"صدع الجمر",en:"Cinder Rift",biome:"volcanic",elements:["Fire"],minLevel:3,duration:300,supply:"food_spicy",supplyCost:2,gold:[95,155],food:"food_root",foodRange:[1,3],evoChance:.12,essenceChance:.04,discovery:.19},
  {id:"frostveil_expanse",ar:"امتداد الصقيع",en:"Frostveil Expanse",biome:"ice",elements:["Ice","Water"],minLevel:5,duration:420,supply:"food_fruit",supplyCost:3,gold:[125,195],food:"food_rare",foodRange:[1,2],evoChance:.18,essenceChance:.08,discovery:.21},
  {id:"hollowdeep",ar:"هاوية المجهول",en:"Hollowdeep",biome:"alien",elements:["Shadow","Arcane","Light"],minLevel:7,duration:600,supply:"food_fungus",supplyCost:3,gold:[165,255],food:"food_rare",foodRange:[1,2],evoChance:.24,essenceChance:.16,discovery:.24}
];
const byZone=Object.fromEntries(EXPEDITION_ZONES.map(z=>[z.id,z]));
const ledger=(db,u,type,delta,reason,ref,now)=>db.prepare("INSERT INTO ledger (user_id,type,delta,reason,ref_id,created_at) VALUES (?,?,?,?,?,?)").bind(u,type,delta,reason,ref,now);
const credit=(db,u,type,amount)=>db.prepare("INSERT INTO resources (user_id,type,amount) VALUES (?,?,?) ON CONFLICT(user_id,type) DO UPDATE SET amount=amount+excluded.amount").bind(u,type,amount);

function chooseSpecies(pool,rng){
  const weight={Common:5,Uncommon:3,Rare:1.5,Epic:.45,Legendary:.12,Mythic:.03};
  const total=pool.reduce((n,s)=>n+(weight[s.r]||0),0);let roll=rng()*total;
  for(const s of pool){roll-=weight[s.r]||0;if(roll<=0)return s;}
  return pool[pool.length-1];
}
export function expeditionOutcome(run,zone,species,owned,rng=rngFrom(run.seed)){
  const between=(a,b)=>a+Math.floor(rng()*(b-a+1));
  const reward={gold:between(...zone.gold),[zone.food]:between(...zone.foodRange),evo_mat:rng()<zone.evoChance?1:0,essence:rng()<zone.essenceChance?1:0};
  let discovered=null;
  if(rng()<zone.discovery){
    let pool=species.filter(s=>!s.hybrid&&zone.elements.includes(s.el)&&["Common","Uncommon","Rare","Epic","Legendary"].includes(s.r)&&!owned.has(s.id));
    if(!pool.length)pool=species.filter(s=>!s.hybrid&&["Common","Uncommon","Rare"].includes(s.r)&&!owned.has(s.id));
    if(pool.length)discovered=chooseSpecies(pool,rng);
    else reward.gold+=75;
  }
  return {reward,discovered};
}

export function createExploration(db,{species}){
  const atomic=(...args)=>atomicWith(db,...args);
  return {
    async board(userId,now){
      const [active,history,owned,availableMonsters]=await Promise.all([
        db.prepare("SELECT r.id,r.world_index,r.zone_id,r.monster_id,r.started_at,r.ready_at,m.species_id FROM exploration_runs r JOIN monsters m ON m.id=r.monster_id WHERE r.user_id=? AND r.status='active' LIMIT 1").bind(userId).first(),
        db.prepare("SELECT r.id,r.world_index,r.zone_id,r.started_at,r.ready_at,r.claimed_at,r.result_json,m.species_id FROM exploration_runs r JOIN monsters m ON m.id=r.monster_id WHERE r.user_id=? AND r.status='claimed' ORDER BY r.claimed_at DESC LIMIT 8").bind(userId).all(),
        db.prepare("SELECT species_id,level FROM monsters WHERE owner_id=?").bind(userId).all(),
        db.prepare("SELECT m.id,m.species_id,m.level,m.satiety,m.condition FROM monsters m WHERE m.owner_id=? AND m.state='idle' ORDER BY m.level DESC,m.created_at LIMIT 30").bind(userId).all()
      ]);
      const ids=new Set(owned.results.map(x=>x.species_id));
      const maxLevel=owned.results.reduce((n,m)=>Math.max(n,m.level),0);
      return {zones:EXPEDITION_ZONES.map(z=>({...z,unlocked:maxLevel>=z.minLevel,description:z.ar+" · "+z.elements.join("/")})),
        active:active?{...active,ready:active.ready_at<=now,zone:byZone[active.zone_id]||null}:null,
        history:history.results.map(x=>{let result={};try{result=JSON.parse(x.result_json||"{}")}catch{}return {...x,result};}),
        availableMonsters:availableMonsters.results,
        ownedSpecies:[...ids]};
    },
    async start(userId,{zoneId,monsterId,worldIndex=0,key},now){
      const zone=byZone[zoneId];if(!zone)throw new GameError("invalid_expedition_zone");
      worldIndex=Number(worldIndex);if(!Number.isInteger(worldIndex)||worldIndex<0||worldIndex>4294967295)throw new GameError("invalid_world");
      const monster=await db.prepare("SELECT id,species_id,level,state,condition,satiety FROM monsters WHERE id=? AND owner_id=?").bind(monsterId,userId).first();
      if(!monster)throw new GameError("not_found");
      if(monster.state!=="idle")throw new GameError("monster_locked");
      if(monster.condition==="injured")throw new GameError("monster_injured");
      if(monster.level<zone.minLevel)throw new GameError("expedition_level_required");
      if(monster.satiety<20)throw new GameError("monster_hungry");
      const runId=uid(),seed=randSeed(),readyAt=now+zone.duration,ref=runId;
      const response={runId,zoneId,monsterId,worldIndex,startedAt:now,readyAt,duration:zone.duration};
      const statements=[
        db.prepare("DELETE FROM monster_locks WHERE expires_at<?").bind(now),
        db.prepare("INSERT INTO exploration_runs (id,user_id,monster_id,world_index,zone_id,seed,status,started_at,ready_at) VALUES (?,?,?,?,?,?,'active',?,?)").bind(runId,userId,monsterId,worldIndex,zoneId,seed,now,readyAt),
        db.prepare("INSERT INTO monster_locks (monster_id,ref,expires_at) VALUES (?,?,?)").bind(monsterId,ref,readyAt+300),
        db.prepare("UPDATE monsters SET state='expedition',state_ref=?,state_until=?,version=version+1 WHERE id=? AND owner_id=? AND state='idle'").bind(runId,readyAt,monsterId,userId),
        db.prepare("INSERT OR IGNORE INTO resources (user_id,type,amount) VALUES (?,?,0)").bind(userId,zone.supply),
        db.prepare("UPDATE resources SET amount=amount-? WHERE user_id=? AND type=?").bind(zone.supplyCost,userId,zone.supply),
        ledger(db,userId,zone.supply,-zone.supplyCost,"expedition_supply",runId,now)
      ];
      return atomic(userId,key,response,statements,now);
    },
    async claim(userId,{runId,key},now){
      const run=await db.prepare("SELECT * FROM exploration_runs WHERE id=? AND user_id=?").bind(runId,userId).first();
      if(!run)throw new GameError("not_found");
      if(run.status!=="active")throw new GameError("expedition_claimed");
      if(run.ready_at>now)throw new GameError("not_ready");
      const zone=byZone[run.zone_id];if(!zone)throw new GameError("invalid_expedition_zone");
      const ownedRows=await db.prepare("SELECT species_id FROM monsters WHERE owner_id=?").bind(userId).all();
      const owned=new Set(ownedRows.results.map(x=>x.species_id));
      const outcome=expeditionOutcome(run,zone,species,owned);
      const discovered=outcome.discovered;
      const monsterId=discovered?uid():null;
      const genes=discovered?rollGenes(rngFrom(run.seed+":genes")):null;
      const personality=discovered?PERSONALITIES[Math.floor(rngFrom(run.seed+":personality")()*PERSONALITIES.length)]:null;
      const phenotype=discovered?generatePhenotype(run.seed+":phenotype",genes,discovered.el):null;
      const result={runId,zoneId:zone.id,reward:outcome.reward,discovered:discovered?{monsterId,speciesId:discovered.id,name:discovered.en,nameAr:discovered.ar,rarity:discovered.r,element:discovered.el,phenotype}:null};
      const statements=[
        db.prepare("INSERT INTO exploration_claims (run_id,user_id,claimed_at) VALUES (?,?,?)").bind(runId,userId,now),
        db.prepare("UPDATE exploration_runs SET status='claimed',claimed_at=?,result_json=? WHERE id=? AND user_id=? AND status='active'").bind(now,JSON.stringify(result),runId,userId),
        db.prepare("UPDATE monsters SET state='idle',state_ref=NULL,state_until=NULL,version=version+1 WHERE id=? AND owner_id=? AND state_ref=?").bind(run.monster_id,userId,runId),
        db.prepare("DELETE FROM monster_locks WHERE monster_id=? AND ref=?").bind(run.monster_id,runId)
      ];
      for(const [type,amount] of Object.entries(outcome.reward))if(amount>0){statements.push(credit(db,userId,type,amount),ledger(db,userId,type,amount,"expedition_reward",runId,now));}
      if(discovered){
        statements.push(db.prepare("INSERT INTO monsters (id,owner_id,species_id,gene_vigor,gene_might,gene_guard,gene_swift,satiety_ts,origin,created_at,collect_ts,personality,hue,shiny,phenotype_json) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
          .bind(monsterId,userId,discovered.id,genes.vigor,genes.might,genes.guard,genes.swift,now,"expedition",now,now,personality,Math.floor(rngFrom(run.seed+":hue")()*61)-30,0,JSON.stringify(phenotype)));
      }
      return atomic(userId,key,result,statements,now);
    }
  };
}
