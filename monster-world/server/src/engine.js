// MONSTER WORLD engine: pure, deterministic, shared rules. No I/O.
export const RARITIES = ["Common","Uncommon","Rare","Epic","Legendary","Mythic"];
export const RARITY_MULT = { Common:1, Uncommon:1.08, Rare:1.18, Epic:1.3, Legendary:1.45, Mythic:1.65 };
export const INCOME_PER_H = { Common:20, Uncommon:28, Rare:40, Epic:60, Legendary:90, Mythic:130 }; // habitat gold/hour (draft)
export const HABITAT_CAP_H = 8;
// Egg odds in basis points (10000 = 100%). These are the PUBLISHED odds, identical for every player.
export const EGGS = {
  starter:   { gold:0,    gems:0,   inc:0,     odds:{ Common:10000 } },
  wild:      { gold:200,  gems:0,   inc:1800,  odds:{ Common:7000, Uncommon:2400, Rare:550, Epic:50 } },
  elemental: { gold:1000, gems:0,   inc:14400, odds:{ Common:4500, Uncommon:3300, Rare:1700, Epic:450, Legendary:50 } },
  mystic:    { gold:0,    gems:150, inc:28800, odds:{ Common:2000, Uncommon:3500, Rare:3000, Epic:1200, Legendary:270, Mythic:30 } },
};
const STRONG = { Fire:["Ice","Nature"], Water:["Fire","Earth"], Earth:["Fire","Electric"], Air:["Earth","Nature"], Electric:["Water","Air"],
  Ice:["Air","Electric"], Nature:["Water","Ice"], Light:["Shadow"], Shadow:["Arcane"], Arcane:["Light"] };
export const elemMult = (a, d) => STRONG[a]?.includes(d) ? 1.5 : STRONG[d]?.includes(a) ? 0.67 : 1;

// seeded RNG (xmur3 + mulberry32) so every roll is replayable from its logged seed
export function rngFrom(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); }
  let a = (h = Math.imul(h ^ (h >>> 16), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) ^ (h >>> 16);
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const randSeed = () => crypto.randomUUID();
export function rollBp(odds, rng) { // returns [key, roll]
  const roll = Math.floor(rng() * 10000); let acc = 0;
  for (const [k, bp] of Object.entries(odds)) { acc += bp; if (roll < acc) return [k, roll]; }
  throw new Error("odds do not sum to 10000");
}
export function pickSpecies(species, rarity, element, rng) {
  let pool = species.filter(s => !s.hybrid && s.r === rarity && (!element || s.el === element));
  if (!pool.length) pool = species.filter(s => !s.hybrid && s.r === rarity);          // documented fallback: same rarity, any element
  return pool[Math.floor(rng() * pool.length)];
}
export const rollGenes = rng => ({ vigor: Math.floor(rng()*32), might: Math.floor(rng()*32), guard: Math.floor(rng()*32), swift: Math.floor(rng()*32) });

export const xpToNext = L => Math.floor(40 * Math.pow(L, 1.6));
export const levelCap = (stage, stars = 0) => 20 * stage + 4 * stars;
export function addXp(m, gain) { // returns {level, xp}; no automatic leveling beyond the stage cap
  let { level, xp } = m; const cap = levelCap(m.stage, m.stars || 0);
  xp += gain;
  while (level < cap && xp >= xpToNext(level)) { xp -= xpToNext(level); level++; }
  if (level >= cap) xp = Math.min(xp, xpToNext(level) - 1);
  return { level, xp };
}
export function stats(sp, m) {
  const g = x => 1 + ((x - 15.5) / 31) * 0.16, star = 1 + 0.03 * (m.stars || 0), lv = 1 + 0.06 * (m.level - 1), st = [1, 1.25, 1.5][m.stage - 1] ?? 1;
  const f = (b, ge) => Math.floor(b * lv * RARITY_MULT[sp.r] * g(ge) * st * star);
  return { hp: f(sp.s[0]*3, m.gene_vigor), atk: f(sp.s[1], m.gene_might), def: f(sp.s[2], m.gene_guard), spd: f(sp.s[3], m.gene_swift) };
}
export const PERSONALITIES = ["playful", "lazy", "greedy", "brave", "sturdy", "curious"]; // effects: friendship x2 / slower hunger / +20% favorite food / +10% ATK / +10% DEF / +10% XP
export function satietyNow(m, now) { return Math.max(0, m.satiety - (now - m.satiety_ts) / 3600 * (m.personality === "lazy" ? 0.75 : 1)); }
export const happinessNow = (m, now) => Math.max(0, m.happiness - (now - m.happy_ts) / 3600 * 2);
export function mood(m, now) { const s = satietyNow(m, now), h = happinessNow(m, now); return s < 20 ? "hungry" : h >= 60 ? "happy" : s < 50 ? "peckish" : "content"; }
export const FOOD_GAIN = { fav: 10, neutral: 5, dis: 2.5 };

// ── battle (1 active unit per side; team of up to 3, auto-switch on faint) ──
export function makeUnit(sp, m, abilities) {
  const s = stats(sp, m);
  return { id: m.id, sp: sp.id, el: sp.el, el2: sp.el2 || null, name: sp.en, level: m.level, hp: s.hp, maxhp: s.hp, atk: Math.floor(s.atk * (m.personality === "brave" ? 1.1 : 1)), def: Math.floor(s.def * (m.personality === "sturdy" ? 1.1 : 1)), spd: s.spd,
    abil: sp.ab.map(n => abilities.find(a => a.en === n)).filter(Boolean), cd: {}, burn: 0, shield: 0, statuses: { poison: 0, stun: 0, freeze: 0, defDown: 0, atkUp: 0, defUp: 0, spdUp: 0, regen: 0, regenPct: 3 } };
}
export function teamSynergy(team) {
  const elements = [...new Set(team.map(u => u.el))];
  if (elements.length >= 3) return { tier: "prismatic", elements, attackBonus: 0.07, defenseBonus: 0.05 };
  if (elements.length === 2) return { tier: "balanced", elements, attackBonus: 0.04, defenseBonus: 0.02 };
  return { tier: "focused", elements, attackBonus: 0, defenseBonus: 0 };
}
export function newBattle(seed, player, enemy) {
  const synergy = teamSynergy(player);
  for (const u of player) { u.atk = Math.floor(u.atk * (1 + synergy.attackBonus)); u.def = Math.floor(u.def * (1 + synergy.defenseBonus)); }
  return { seed, turn: 0, player, enemy, pi: 0, ei: 0, over: false, winner: null, log: [], synergy };
}
const alive = u => u.hp > 0;
function hit(att, def, power, rng, ab) {
  const em = elemMult(att.el, def.el), stab = ab && (ab.el === att.el || (att.el2 && ab.el === att.el2)) ? 1.2 : 1, crit = rng() < 0.08 ? 1.5 : 1;
  const atk = att.atk * (att.statuses?.atkUp ? 1.2 : 1);
  const defense = def.def * (def.statuses?.defDown ? 0.7 : def.statuses?.defUp ? 1.2 : 1);
  const raw = Math.max(1, Math.floor(atk * (power/100) * (100/(100+defense)) * em * stab * crit * (0.95 + rng()*0.1)));
  const absorbed = Math.min(def.shield || 0, raw);
  if (def.shield) def.shield = Math.max(0, def.shield - absorbed);
  const dmg = raw - absorbed; def.hp = Math.max(0, def.hp - dmg);
  return { dmg, absorbed, em, crit: crit > 1 };
}
const SUPPORTED_SUPPORT = /heal_(?:self|ally|team):\d+|shield_(?:self|ally|team|ally_pair):\d+pct_maxhp|atk_up_(?:self|team):\d+:\d+|def_up_(?:self|team):\d+:\d+|spd_up_team:\d+:\d+|haste_ally:\d+|cleanse_(?:ally|team)|regen_team:\d+pct:\d+|dmg_reduce_team:\d+:\d+/;
export function usable(u) { return u.abil.filter(a => (a.power > 0 || SUPPORTED_SUPPORT.test(a.effect || "")) && !u.cd[a.id]); }
function act(att, def, who, choice, rng, log, allies = [att]) {
  if (!alive(att) || !alive(def)) return;
  if (att.statuses?.stun > 0 || att.statuses?.freeze > 0) {
    const status = att.statuses.stun > 0 ? "stunned" : "frozen";
    if (att.statuses.stun > 0) att.statuses.stun--;
    if (att.statuses.freeze > 0) att.statuses.freeze--;
    log.push({ who, status }); return;
  }
  const a = choice && choice !== "attack" ? att.abil.find(x => x.id === choice) : null;
  if (a && !usable(att).includes(a)) throw new Error("ability_unavailable");
  if (a && a.power === 0) {
    const targets = /_(?:team)(?::|,)/.test(a.effect) ? allies.filter(alive) : [att];
    const heal = a.effect.match(/heal_(?:self|ally|team):(\d+)/);
    const shield = a.effect.match(/shield_(?:self|ally|team|ally_pair):(\d+)pct_maxhp/);
    const atkUp = a.effect.match(/atk_up_(?:self|team):(\d+):(\d+)/);
    const defUp = a.effect.match(/def_up_(?:self|team):(\d+):(\d+)/);
    const spdUp = a.effect.match(/(?:spd_up_team|haste_ally):(\d+)(?::(\d+))?/);
    const regen = a.effect.match(/regen_team:(\d+)pct:(\d+)/);
    const reduce = a.effect.match(/dmg_reduce_team:(\d+):(\d+)/);
    const cleanse = /cleanse_(?:ally|team)/.test(a.effect);
    for (const u of targets) {
      if (heal) u.hp = Math.min(u.maxhp,u.hp+Math.floor(u.maxhp*+heal[1]/100));
      if (shield) u.shield=(u.shield||0)+Math.floor(u.maxhp*+shield[1]/100);
      if (atkUp) u.statuses.atkUp=+atkUp[2];
      if (defUp) u.statuses.defUp=+defUp[2];
      if (reduce) u.statuses.defUp=+reduce[2];
      if (spdUp) u.statuses.spdUp=+(spdUp[2]||2);
      if (regen) {u.statuses.regen=+regen[2];u.statuses.regenPct=+regen[1];}
      if (cleanse) {u.burn=0;for(const k of ["poison","stun","freeze","defDown"])u.statuses[k]=0;}
    }
    att.cd[a.id]=a.cd+1;
    log.push({who,move:a.en,heal:!!heal,shield:!!shield,buff:!!(atkUp||defUp||reduce||spdUp||regen),cleanse});return;
  }
  const r=hit(att,def,a?a.power:100,rng,a);
  if(a){
    att.cd[a.id]=a.cd+1;
    const burn=a.effect.match(/burn:(\d+)/);if(burn&&alive(def)&&rng()*100<+burn[1])def.burn=3;
    const poison=a.effect.match(/poison:(\d+)_stack/);if(poison&&alive(def))def.statuses.poison=Math.min(3,(def.statuses.poison||0)+ +poison[1]*3);
    const stun=a.effect.match(/stun:(\d+)/);if(stun&&alive(def)&&rng()*100<+stun[1])def.statuses.stun=1;
    const freeze=a.effect.match(/freeze:(\d+)/);if(freeze&&alive(def)&&rng()*100<+freeze[1])def.statuses.freeze=1;
    const defDown=a.effect.match(/def_down:(\d+):(\d+)/);if(defDown&&alive(def))def.statuses.defDown=+defDown[2];
    const haste=a.effect.match(/haste_self:(\d+)/);if(haste)att.statuses.spdUp=+haste[1];
    const life=a.effect.match(/lifesteal:(\d+)/);if(life)att.hp=Math.min(att.maxhp,att.hp+Math.floor(r.dmg*+life[1]/100));
  }
  log.push({who,move:a?a.en:"attack",...r});
}
export function step(b, choice) { // advances ONE round; pure given (state, choice)
  if (b.over) throw new Error("battle_over");
  const rng = rngFrom(b.seed + ":" + b.turn), p = b.player[b.pi], e = b.enemy[b.ei], log = [];
  const ready = usable(e); const ec = ready.length && rng() < 0.4 ? ready[Math.floor(rng()*ready.length)].id : "attack";
  const ps=p.spd*(p.statuses?.spdUp?1.2:1),es=e.spd*(e.statuses?.spdUp?1.2:1);
  const pf=ps>es||(ps===es&&rng()<0.5);
  const seq = pf ? [["p",p,e,choice],["e",e,p,ec]] : [["e",e,p,ec],["p",p,e,choice]];
  for (const [w, a, d, c] of seq) act(a,d,w,c,rng,log,w==="p"?b.player:b.enemy);
  for (const u of [p, e]) {
    if (alive(u) && u.burn > 0) { u.hp = Math.max(0,u.hp-Math.max(1,Math.floor(u.maxhp*0.05)));u.burn--;log.push({who:u===p?"p":"e",burn:true}); }
    if (alive(u) && u.statuses?.poison > 0) { u.hp=Math.max(0,u.hp-Math.max(1,Math.floor(u.maxhp*0.03)));u.statuses.poison--;log.push({who:u===p?"p":"e",poison:true}); }
    if (alive(u) && u.statuses?.regen > 0) { u.hp=Math.min(u.maxhp,u.hp+Math.max(1,Math.floor(u.maxhp*(u.statuses.regenPct||3)/100)));u.statuses.regen--;log.push({who:u===p?"p":"e",regen:true}); }
    for (const k of ["defDown","atkUp","defUp","spdUp"]) if (u.statuses?.[k] > 0) u.statuses[k]--;
    for (const k in u.cd) if (u.cd[k] > 0) u.cd[k]--;
  }
  if (!alive(b.player[b.pi])) { const n = b.player.findIndex(alive); if (n >= 0) b.pi = n; }
  if (!alive(b.enemy[b.ei])) { const n = b.enemy.findIndex(alive); if (n >= 0) b.ei = n; }
  b.turn++; b.log.push(...log);
  const pa = b.player.some(alive), ea = b.enemy.some(alive);
  if (!pa || !ea || b.turn >= 20) {
    b.over = true;
    if (!pa || !ea) b.winner = pa ? "player" : "enemy";
    else { const pct = t => t.reduce((s,u)=>s+u.hp,0)/t.reduce((s,u)=>s+u.maxhp,0); b.winner = pct(b.player) >= pct(b.enemy) ? "player" : "enemy"; }
  }
  return log;
}
export const rewards = enemyLevel => ({ gold: 30 + 8 * enemyLevel, xp: 20 + 6 * enemyLevel });
