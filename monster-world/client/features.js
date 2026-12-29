(() => {
  const $ = s => document.querySelector(s);
  const tabs = [
    ["monsters","🐾 الوحوش","🐾 Monsters"],["island3d","🏝️ الجزيرة 3D","🏝️ 3D Island"],
    ["farm","🌱 المزرعة","🌱 Farm"],["build","🏗️ المباني","🏗️ Buildings"],
    ["breed","🧬 التزاوج","🧬 Breeding"],["train","🎯 التدريب","🎯 Training"],["cosmos","🌌 العوالم","🌌 Cosmos"]
  ];
  const nav=$("nav"), main=$("#v"), featureNav=document.createElement("div");
  featureNav.className="mw-feature-nav";featureNav.hidden=true;
  featureNav.setAttribute("aria-label","Game features");
  main.parentNode.insertBefore(featureNav,main);

  const style=document.createElement("style");
  style.textContent=".mw-cosmos canvas{display:block;width:100%;height:auto;margin:10px auto;border-radius:10px;background:#07121d;border:1px solid #ffffff22}.mw-cosmos #mw-world-globe{max-width:320px;aspect-ratio:1}.mw-cosmos #mw-world-map{aspect-ratio:16/7}.mw-life{display:grid;grid-template-columns:1fr auto;gap:3px 8px;padding:9px 0;border-bottom:1px solid #ffffff20}.mw-life span{font-size:12px;opacity:.8}.mw-life small{grid-column:1/-1;opacity:.7}.mw-zone-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:9px;margin-top:12px}.mw-zone{border:1px solid #ffffff24;border-radius:12px;padding:10px;background:#101923}.mw-zone p{margin:6px 0}.mw-exp-active{border:1px solid #b98a42;border-radius:12px;padding:12px;margin:12px 0;background:#8b64221c}.mw-exp-history{margin-top:14px;border-top:1px solid #ffffff22;padding-top:10px}.mw-expeditions select{width:100%;margin:8px 0;padding:10px;border-radius:8px}";
  document.head.appendChild(style);

  tabs.forEach(([id,ar,en])=>{const b=document.createElement("button");b.dataset.featureTab=id;b.textContent=window.MW?.getLang?.()==="en"?en:ar;featureNav.appendChild(b)});
  let active="monsters", island=null, jobs=[], selectedPlacementId=null, worldIndex=0, world=null, exploration=null;
  const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const tr=(ar,en)=>window.MW?.getLang?.()==="ar"?ar:en;
  const state=()=>window.MW?.getState?.(), data=()=>window.MW?.getData?.();
  const name=id=>{const s=data()?.species?.[id];return s?(window.MW.getLang()==="ar"?s.ar:s.en):id};
  const btn=(action,label,attrs="")=>'<button class="s" data-x="'+action+'" '+attrs+'>'+label+'</button>';
  async function load(){
    if(!state()||!data()){setTimeout(load,250);return}
    if(active==="farm"||active==="build"||active==="island3d") island=await window.MW.api("island");
    if(active==="train") jobs=(await window.MW.api("training/jobs")).jobs||[];
    if(active==="cosmos"){[world,exploration]=await Promise.all([window.MW.api("cosmos?index="+worldIndex),window.MW.api("exploration")]);}
    render();
  }

  function cosmos(){
    if(!world)return '<section class="card">Loading cosmos…</section>';
    const w=world;
    const creatures=(w.creatures||[]).map(x=>'<div class="mw-life"><b>'+esc(x.name)+'</b><span>'+esc(x.form)+' · '+esc(x.rarity)+'</span><small>'+esc(x.element)+' · '+x.limbs+' limbs · '+(x.bioluminescence?'Bioluminescent':'No glow')+'</small></div>').join("");
    const exp=exploration||{zones:[],availableMonsters:[],history:[]}, activeRun=exp.active;
    const options=(exp.availableMonsters||[]).map(m=>'<option value="'+esc(m.id)+'">'+esc(name(m.species_id))+' · Lv '+m.level+'</option>').join("");
    const zones=(exp.zones||[]).map(z=>'<div class="mw-zone"><div class="row"><b>'+esc(z.ar)+'</b><span class="small">'+esc(z.en)+'</span></div><p class="small">'+tr("العناصر","Elements")+': '+esc(z.elements.join(" / "))+' · '+tr("المستوى","Level")+' '+z.minLevel+' · '+Math.ceil(z.duration/60)+' '+tr("دقيقة","min")+'</p><p class="small">'+tr("المؤن","Supplies")+': '+z.supplyCost+' '+esc(z.supply.replace("food_",""))+' · '+tr("مكافأة ذهب","Gold reward")+': '+z.gold[0]+'–'+z.gold[1]+'</p>'+btn("explore-start",z.unlocked?tr("إرسال بعثة","Start expedition"):tr("مقفلة","Locked"),'data-zone="'+z.id+'" '+(z.unlocked&&options?'':'disabled'))+'</div>').join("");
    const activeHtml=activeRun?'<div class="mw-exp-active"><b>🚩 '+tr("بعثة جارية","Expedition in progress")+'</b><p>'+esc(activeRun.zone?.en||activeRun.zone_id)+' · '+esc(name(activeRun.species_id))+'</p><p class="small">'+(activeRun.ready?tr("اكتملت! ارجع بالمكافآت","Complete! Claim your rewards"):tr("موعد العودة","Returns at")+' '+new Date(activeRun.ready_at*1000).toLocaleTimeString())+'</p>'+btn("explore-claim",tr("استلام المكافآت","Claim rewards"),'data-id="'+activeRun.id+'" '+(activeRun.ready?'':'disabled'))+'</div>':'';
    const history=(exp.history||[]).map(h=>'<div class="row small"><span>'+esc(h.zone_id)+' · '+esc(name(h.species_id))+(h.result?.discovered?' · ✨ '+esc(window.MW.getLang()==="ar"?(h.result.discovered.nameAr||h.result.discovered.name):h.result.discovered.name):'')+'</span><span>+'+(h.result?.reward?.gold||0)+' 🪙</span></div>').join("");
    return '<section class="card mw-cosmos"><div class="row"><b>🌌 '+esc(w.name)+'</b><span class="small">WORLD '+esc(w.worldAddress)+'</span></div><canvas id="mw-world-globe" width="320" height="320" aria-label="Procedural planet globe"></canvas><canvas id="mw-world-map" width="640" height="280" aria-label="Procedural planet terrain"></canvas><div class="row"><span>'+esc(w.type)+'</span><span>'+w.radiusKm.toLocaleString()+' km</span><span>Gravity '+w.gravity+'g</span></div><div class="row small"><span>'+esc(w.primaryBiome.ar)+'</span><span>'+w.moons+' moons</span><span>'+(w.rings?'Rings':'No rings')+'</span></div><p class="small">'+esc(w.climate.atmosphere)+' · '+w.climate.temperatureC+'°C · Life index '+w.lifeScore+'%</p></section><section class="card"><div class="row"><b>🧬 '+tr("كائنات تم توليدها","Procedurally generated lifeforms")+'</b><span class="small">Seed '+esc(w.seed)+'</span></div>'+creatures+'</section><section class="card mw-expeditions"><div class="row"><b>🧭 '+tr("بعثات الاستكشاف","Exploration expeditions")+'</b><span class="small">'+tr("أرسل وحشًا لاكتشاف موارد وكائنات جديدة","Send a monster to find resources and new creatures")+'</span></div>'+activeHtml+(activeRun?'':'<label>'+tr("اختر الوحش","Choose a monster")+' <select id="mw-expedition-monster">'+options+'</select></label>')+'<div class="mw-zone-grid">'+zones+'</div>'+(history.length?'<div class="mw-exp-history"><b>'+tr("آخر الاكتشافات","Recent expeditions")+'</b>'+history+'</div>':'')+'</section><section class="card"><div class="row"><span class="small">'+tr("عنوان العالم ثابت ويمكن الرجوع إليه","World address is stable and reproducible")+'</span><b>'+esc(w.worldAddress)+'</b></div><div class="row">'+btn("cosmos-prev",tr("العالم السابق","Previous world"),worldIndex>0?"":"disabled")+' '+btn("cosmos-next",tr("اكتشف عالمًا آخر","Discover another world"))+'</div><p class="small">'+tr("التضاريس والمناخ والأحياء تُحسب من البذرة الرياضية. خرائط الكواكب الضخمة لا تُخزّن.","Terrain, climate and life are computed from the mathematical seed; giant planet maps are not stored.")+'</p></section>';
  }
  function drawCosmos(){
    if(!world)return;
    const globe=$("#mw-world-globe");
    if(globe){
      const g=globe.getContext("2d"),size=globe.width,cx=size/2,cy=size/2,r=size*.43;
      g.clearRect(0,0,size,size);g.fillStyle="#07121d";g.fillRect(0,0,size,size);
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const nx=(x-cx)/r,ny=(y-cy)/r,d=nx*nx+ny*ny;if(d>1)continue;
        const nz=Math.sqrt(1-d),lon=(Math.atan2(nx,nz)/(Math.PI*2)+.5)*world.terrain.width;
        const lat=(Math.asin(-ny)/Math.PI+.5)*world.terrain.height;
        const ix=Math.max(0,Math.min(world.terrain.width-1,Math.floor(lon))),iy=Math.max(0,Math.min(world.terrain.height-1,Math.floor(lat))),i=iy*world.terrain.width+ix;
        const palette=[[35,107,145],[57,132,92],[199,154,84],[169,76,61],[154,201,223],[144,102,174]],base=palette[world.terrain.biomeMap[i]]||palette[0];
        const light=Math.max(.18,Math.min(1.18,.28+.9*(nx*-.55+ny*-.35+nz*.75))),elev=.72+world.terrain.heightMap[i]/255*.48;
        g.fillStyle="rgb("+Math.min(255,Math.round(base[0]*light*elev))+","+Math.min(255,Math.round(base[1]*light*elev))+","+Math.min(255,Math.round(base[2]*light*elev))+")";g.fillRect(x,y,1,1);
      }
      g.beginPath();g.arc(cx,cy,r,0,Math.PI*2);g.strokeStyle="#d7f0ff99";g.lineWidth=2;g.stroke();
      if(world.rings){g.beginPath();g.ellipse(cx,cy+8,r*1.35,r*.32,-.12,0,Math.PI*2);g.strokeStyle="#d9c28caa";g.lineWidth=5;g.stroke();}
    }
    const canvas=$("#mw-world-map");if(!canvas)return;
    const ctx=canvas.getContext("2d"),w=world.terrain.width,h=world.terrain.height,img=ctx.createImageData(w,h);
    const colors=[[35,107,145],[57,132,92],[199,154,84],[169,76,61],[154,201,223],[144,102,174]];
    for(let i=0;i<w*h;i++){const base=colors[world.terrain.biomeMap[i]]||colors[0],v=.62+world.terrain.heightMap[i]/255*.55;img.data[i*4]=Math.min(255,base[0]*v);img.data[i*4+1]=Math.min(255,base[1]*v);img.data[i*4+2]=Math.min(255,base[2]*v);img.data[i*4+3]=255;}
    const tmp=document.createElement("canvas");tmp.width=w;tmp.height=h;tmp.getContext("2d").putImageData(img,0,0);ctx.imageSmoothingEnabled=false;ctx.drawImage(tmp,0,0,canvas.width,canvas.height);
  }

  function monsters(){
    const roster=state().monsters||[],catalog=data().species||[];
    const parentName=id=>{const parent=roster.find(item=>item.id===id);return parent?name(parent.species_id):tr("غير متاح","Unavailable");};
    return roster.map(m=>{
      const opts=(data().evolutions||[]).filter(e=>e.species===m.species_id&&e.stage===m.stage+1);
      const species=catalog.find(item=>item.id===m.species_id),hybrid=species?.hybrid?'<span> · ✨ '+tr("هجين","Hybrid")+'</span>':"";
      const lineage=m.generation>0?'<div class="small">🧬 '+tr("الجيل ","Generation ")+m.generation+' · '+tr("الأبوان: ","Parents: ")+esc(parentName(m.parent_a))+' × '+esc(parentName(m.parent_b))+'</div>':'<div class="small">🧬 '+tr("السلالة المؤسسة","Founding lineage")+'</div>';
      return '<section class="card"><div class="row"><b>'+esc(name(m.species_id))+hybrid+'</b><span>Lv '+m.level+' · Stage '+m.stage+' · ⭐ '+(m.stars||0)+'</span></div><div class="small">Friendship '+m.friendship+' · '+esc(m.state)+'</div>'+lineage+
        opts.map(e=>btn("evolve","Evolve → "+esc(e.en)+" · Lv "+e.level_req,'data-id="'+m.id+'" data-path="'+e.path+'" '+(m.level<e.level_req?'disabled':''))).join(" ")+
        (m.stage>=3?btn("ascend","Ascend ⭐",'data-id="'+m.id+'"'):"")+'</section>';
    }).join("")||'<section class="card">No monsters yet.</section>';
  }
  function farm(){
    const plots=island.plots||[], now=window.MW.getTime(), free=Array.from({length:island.plotCount},(_,i)=>i).filter(i=>!plots.some(p=>p.slot===i));
    const cropOptions=(data().crops||[]).map(c=>'<option value="'+c.id+'" '+(c.lvl>(island.buildings.farm||1)?'disabled':'')+'>'+esc(c.en)+' · '+c.seed+' gold · '+Math.round(c.grow/60)+' min</option>').join("");
    return '<section class="card"><b>Farm · Lv '+(island.buildings.farm||1)+'</b><p class="small">Storage capacity: '+island.storageCap+'</p>'+
      plots.map(p=>{const c=data().crops.find(x=>x.id===p.crop_id);return '<div class="row"><span>'+esc(c?.en||p.crop_id)+'</span><b>'+(p.ready_at<=now?'Ready':Math.ceil((p.ready_at-now)/60)+' min')+'</b></div>'}).join("")+
      btn("harvest","Harvest ready crops",' '+(plots.some(p=>p.ready_at<=now)?'':'disabled'))+'</section><section class="card"><b>Plant a crop</b><select id="fx-crop" class="field">'+cropOptions+'</select><select id="fx-plot" class="field">'+free.map(i=>'<option value="'+i+'">Plot '+(i+1)+'</option>').join("")+'</select>'+btn("plant","Plant",free.length?'':'disabled')+'</section>';
  }
  function freeSpot(w=1,h=1){
    const used=new Set();
    (island?.placements||[]).forEach(p=>{for(let x=p.x;x<p.x+p.w;x++)for(let y=p.y;y<p.y+p.h;y++)used.add(x+","+y)});
    for(let y=0;y<=island.grid-h;y++)for(let x=0;x<=island.grid-w;x++){
      let free=true;for(let dx=0;dx<w;dx++)for(let dy=0;dy<h;dy++)if(used.has((x+dx)+","+(y+dy)))free=false;
      if(free)return{x,y};
    }
    return null;
  }
  function decorations(){
    const catalog=data().decorations||[], placed=(island?.placements||[]).filter(p=>p.kind==="decor");
    return '<section class="card"><b>🌿 '+tr("زينة الجزيرة","Island decorations")+'</b>'+
      catalog.map(d=>{const count=Number(state().resources?.["decor_"+d.id]||0);return '<div class="row"><span>'+esc(tr(d.ar,d.en))+' · '+d.price+' 🪙 · ×'+count+'</span>'+
        btn("decor-buy",tr("شراء","Buy"),'data-item="'+d.id+'" '+(island.islandLevel<d.unlock?'disabled':''))+
        (count?btn("decor-place",tr("وضع","Place"),'data-item="'+d.id+'"'):"")+'</div>'}).join("")+
      (placed.length?'<div class="small">'+tr("الزينة الموضوعة","Placed decorations")+'</div>'+placed.map(p=>{const d=catalog.find(x=>x.id===p.ref);return '<div class="row"><span>'+esc(d?tr(d.ar,d.en):p.ref)+'</span>'+btn("decor-remove",tr("إزالة","Remove"),'data-id="'+p.id+'')+'</div>'}).join(""):"")+
      '</section>';
  }
  function placementFits(p,x,y,rot){
    rot=Number(rot||0);
    const w=rot%180?p.h:p.w,h=rot%180?p.w:p.h;
    if(x<0||y<0||x+w>island.grid||y+h>island.grid)return false;
    const used=new Set();
    (island.placements||[]).filter(q=>q.id!==p.id).forEach(q=>{
      const qw=q.rot%180?q.h:q.w,qh=q.rot%180?q.w:q.h;
      for(let dx=0;dx<qw;dx++)for(let dy=0;dy<qh;dy++)used.add((q.x+dx)+","+(q.y+dy));
    });
    for(let dx=0;dx<w;dx++)for(let dy=0;dy<h;dy++)if(used.has((x+dx)+","+(y+dy)))return false;
    return true;
  }
  function islandEditor(){
    const placements=island?.placements||[];
    if(!placements.length)return '<section class="card"><b>'+tr("محرر الجزيرة","Island editor")+'</b><p class="small">'+tr("لا توجد عناصر موضوعة بعد.","No placed objects yet.")+'</p></section>';
    return '<style>.mw-placement-row{border:1px solid #ffffff22;border-radius:12px;padding:10px;margin:8px 0}.mw-placement-row.selected{border-color:#ffe07a;background:#ffe07a18;box-shadow:0 0 0 1px #ffe07a55}</style><section class="card"><b>✥ '+tr("محرر الجزيرة","Island editor")+'</b><p class="small">'+tr("اضغط على عنصر في الجزيرة أو اسمه هنا لتحديده، ثم حرّكه أو دوّره. لا يمكن تجاوز الحدود أو التداخل.","Tap an island object or its name here to select it, then move or rotate it. Bounds and collision checks apply.")+'</p>'+
      placements.map(p=>{
        const label=objectLabelForEditor(p);
        const controls=(dir,dx,dy)=>btn("placement-move",dir,'data-id="'+p.id+'" data-x="'+(p.x+dx)+'" data-y="'+(p.y+dy)+'" data-rot="'+currentRot+'" '+(placementFits(p,p.x+dx,p.y+dy,currentRot)?'':'disabled'));
        const currentRot=Number(p.rot||0),nextRot=(currentRot+90)%360;
        return '<div class="mw-placement-row '+(String(p.id)===String(selectedPlacementId)?'selected':'')+'" data-select-placement="'+esc(p.id)+'"><div class="row"><b>'+esc(label)+'</b><span class="small">('+p.x+', '+p.y+')</span></div><div class="row">'+
          controls("↑",0,-1)+controls("↓",0,1)+controls("←",-1,0)+controls("→",1,0)+
          btn("placement-move","↻",'data-id="'+p.id+'" data-x="'+p.x+'" data-y="'+p.y+'" data-rot="'+nextRot+'" '+(placementFits(p,p.x,p.y,nextRot)?'':'disabled'))+
          (p.kind==="decor"?btn("decor-remove",tr("إزالة","Remove"),'data-id="'+p.id+'"'):"")+
          '</div></div>';
      }).join("")+'</section>';
  }
  const objectLabelForEditor=p=>{
    const lang=window.MW?.getLang?.()==="en"?"en":"ar";
    if(p.kind==="decor"){const d=data().decorations?.find(x=>x.id===p.ref);return d?.[lang]||p.ref;}
    const labels={training_center:["مركز التدريب","Training Center"],breeding_center:["مركز التزاوج","Breeding Center"],mine:["المنجم","Mine"],laboratory:["المختبر","Laboratory"],arena:["الساحة","Arena"],market:["السوق","Market"],farm:["المزرعة","Farm"],warehouse:["المخزن","Warehouse"],habitat:["الموطن","Habitat"]};
    return labels[p.ref]?.[lang==="en"?1:0]||p.ref;
  };
  function build(){
    const built=island.buildings||{}, activeJobs=island.constructions||[], mine=island.mine||{level:0,ratePerHour:0,pendingGold:0}, lab=island.laboratory||{level:0,essenceCost:5,evoMatOutput:0}, essence=Number(state().resources?.essence||0), used=new Set();
    (island.placements||[]).forEach(p=>{for(let x=p.x;x<p.x+p.w;x++)for(let y=p.y;y<p.y+p.h;y++)used.add(x+","+y)});
    let spot=null;for(let y=0;y<island.grid-1&&!spot;y++)for(let x=0;x<island.grid-1&&!spot;x++)if([[x,y],[x+1,y],[x,y+1],[x+1,y+1]].every(([a,b])=>!used.has(a+","+b)))spot={x,y};
    const minePanel='<section class="card"><div class="row"><b>⛏️ '+tr("منجم الجزيرة","Island Mine")+'</b><span class="small">'+(mine.level?tr("المستوى ","Lv ")+mine.level:tr("غير مبني","Not built"))+'</span></div>'+(mine.level?'<p class="small">'+tr("الإنتاج","Production")+': '+mine.ratePerHour+' 🪙 / '+tr("ساعة","hour")+' · '+tr("المخزون","Stored")+': <b>'+mine.pendingGold+' 🪙</b></p>'+btn("mine-collect",tr("جمع الذهب","Collect gold"),mine.pendingGold>0?'':'disabled'):'<p class="small">'+tr("ابنِ المنجم ليجمع الذهب تلقائيًا، بحد أقصى 8 ساعات.","Build the mine to generate gold automatically, up to an 8-hour cap.")+'</p>')+'</section>';
    const labPanel='<section class="card"><div class="row"><b>🧪 '+tr("المختبر","Laboratory")+'</b><span class="small">'+(lab.level?tr("المستوى ","Lv ")+lab.level:tr("غير مبني","Not built"))+'</span></div>'+(lab.level?'<p class="small">'+tr("حوّل الجواهر الخام إلى مواد تطور الوحوش.","Convert essence into monster evolution materials.")+'</p><p class="small">'+tr("التكلفة","Cost")+': '+lab.essenceCost+' ✨ · '+tr("الناتج","Output")+': '+lab.evoMatOutput+' 🧬 · '+tr("المتاح","Available")+': '+essence+' ✨</p>'+btn("lab-craft",tr("تصنيع مواد التطور","Craft evolution material"),essence>=lab.essenceCost?'':'disabled'):'<p class="small">'+tr("ابنِ المختبر لفتح تصنيع مواد تطور الوحوش.","Build the laboratory to craft monster evolution materials.")+'</p>')+'</section>';
    const marketData=island.market||{level:0,packSize:5,offers:{}};
    const marketPanel='<section class="card"><div class="row"><b>🛒 '+tr("سوق الجزيرة","Island Market")+'</b><span class="small">'+(marketData.level?tr("المستوى ","Lv ")+marketData.level:tr("غير مبني","Not built"))+'</span></div>'+(marketData.level?'<p class="small">'+tr("اشترِ حزم طعام جاهزة لوحوشك. كل حزمة تحتوي 5 وحدات وتُخصم من سعة المخزن.","Buy ready-to-use food packs for your monsters. Each pack contains 5 units and uses warehouse capacity.")+'</p>'+Object.entries(marketData.offers).map(([food,price])=>{const current=Number(state().resources?.["food_"+food]||0);return '<div class="row"><span>'+tr(({fruit:["فاكهة","Fruit"],grain:["حبوب","Grain"],root:["جذور","Root"],spicy:["حار","Spicy"],fungus:["فطر","Fungus"],rare:["نادر","Rare"]})[food][0],({fruit:["فاكهة","Fruit"],grain:["حبوب","Grain"],root:["جذور","Root"],spicy:["حار","Spicy"],fungus:["فطر","Fungus"],rare:["نادر","Rare"]})[food][1])+' · '+current+' / '+island.storageCap+'</span>'+btn("market-buy",tr("شراء 5","Buy 5"),'data-food="'+food+'" '+(current+marketData.packSize>island.storageCap?'disabled':''))+'<b>'+price+' 🪙</b></div>'}).join(""):'<p class="small">'+tr("ابنِ السوق لشراء حزم الطعام مباشرة.","Build the market to buy food packs directly.")+'</p>')+'</section>';
    return '<section class="card"><b>Island level '+island.islandLevel+'</b><p class="small">Builders: '+activeJobs.length+'/2</p>'+
      activeJobs.map(j=>'<div class="row"><span>'+esc(j.building)+'</span><b>'+Math.max(0,Math.ceil((j.ends_at-window.MW.getTime())/60))+' min</b></div>').join("")+'</section>'+minePanel+labPanel+marketPanel+
      '<section class="card"><b>Your buildings</b>'+Object.entries(built).map(([k,v])=>'<div class="row"><span>'+esc(k)+' · Lv '+v+'</span>'+btn("upgrade","Upgrade",'data-building="'+k+'"')+'</div>').join("")+'</section>'+
      '<section class="card"><b>Build new</b>'+Object.entries(data().unlocks||{}).filter(([k,v])=>!built[k]&&!activeJobs.some(j=>j.building===k)).map(([k,v])=>'<div class="row"><span>'+esc(k)+' · '+v.cost_gold+' gold · island '+v.island_level_req+'</span>'+btn("build","Build",'data-building="'+k+'" '+(island.islandLevel<v.island_level_req||!spot?'disabled':''))+'</div>').join("")+'</section>'+decorations()+islandEditor();
  }
  function breed(){
    const eligible=(state().monsters||[]).filter(m=>m.stage>=2&&m.level>=15&&m.state==="idle");
    return '<section class="card"><b>Breeding Center</b><p class="small">Requires two adult monsters, a Breeding Center, gold and essence. The offspring is sealed until hatch.</p>'+
      '<select class="field" id="fx-a">'+eligible.map(m=>'<option value="'+m.id+'">'+esc(name(m.species_id))+' · Lv '+m.level+'</option>').join("")+'</select>'+
      '<select class="field" id="fx-b">'+eligible.slice(1).map(m=>'<option value="'+m.id+'">'+esc(name(m.species_id))+' · Lv '+m.level+'</option>').join("")+'</select>'+
      btn("breed","Start breeding",eligible.length>=2?'':'disabled')+'</section>';
  }
  function train(){
    const eligible=(state().monsters||[]).filter(m=>m.state==="idle");
    return '<section class="card"><b>Training Center</b><p class="small">One-hour session · 100 gold · XP and elemental affinity.</p>'+
      '<select class="field" id="fx-trainee">'+eligible.map(m=>'<option value="'+m.id+'">'+esc(name(m.species_id))+' · Lv '+m.level+'</option>').join("")+'</select>'+
      '<select class="field" id="fx-element">'+["Fire","Water","Nature","Earth","Air","Electric","Ice","Shadow","Light","Arcane"].map(e=>'<option>'+e+'</option>').join("")+'</select>'+
      btn("train-start","Start training",eligible.length?'':'disabled')+'</section><section class="card"><b>Training sessions</b>'+
      jobs.map(j=>'<div class="row"><span>'+esc(name(j.species_id))+' · +'+j.xp+' XP</span>'+(j.done?'Done':j.ends_at<=window.MW.getTime()?btn("train-collect","Collect",'data-id="'+j.id+'"'):Math.ceil((j.ends_at-window.MW.getTime())/60)+' min')+'</div>').join("")+'</section>';
  }
  function island3d(){
    const ar=window.MW?.getLang?.()!=="en";
    const title=ar?"جزيرة التنانين":"Dragon Island";
    const intro=ar?"اسحب لتدوير الجزيرة، واستخدم إصبعين للتقريب. اضغط على تنين لاختياره، ثم اضغط على العشب أو مبنى ليقترب منه.":"Drag to orbit and pinch to zoom. Tap a dragon to select it, then tap grass or a building to move it nearby.";
    const hint=ar?"اضغط على تنين ثم العشب أو مبنى ليقترب منه":"Tap a dragon, then grass or a building to approach";
    const note=ar?"الجزيرة تعرض مبانيك وزينتك المحفوظة، ويمكنك تحديد العناصر من المشهد أو قائمة المحرر.":"Your saved buildings and decorations appear here. Select objects in the scene or from the editor list.";
    return '<style>.mw3d-wrap{position:relative;height:min(68vh,620px);min-height:390px;overflow:hidden;overscroll-behavior:contain;border-radius:18px;background:linear-gradient(#82c5df,#287e9b);border:2px solid #d2b77d}.mw3d-canvas{width:100%;height:100%;display:block;touch-action:none;outline:none;user-select:none;-webkit-user-select:none}.mw3d-loading,.mw3d-hint{position:absolute;z-index:2;left:10px;right:10px;text-align:center;color:#fff;text-shadow:0 1px 4px #123}.mw3d-loading{top:45%;font-weight:700}.mw3d-hint{bottom:10px;font-size:12px;pointer-events:none}.mw3d-controls{position:absolute;top:58px;left:10px;z-index:3;display:flex;gap:6px;direction:ltr}.mw3d-controls button{width:42px;height:42px;padding:0;border:1px solid #ffffff99;border-radius:12px;background:#142b3bcc;color:#fff;box-shadow:0 2px 5px #1238;font-size:22px;touch-action:manipulation}.mw3d-controls button:active{transform:scale(.94)}</style><section class="card"><div class="row"><b>'+title+'</b><span class="small">'+(ar?"جزيرة تفاعلية ثلاثية الأبعاد":"Interactive 3D island")+'</span></div><p class="small">'+intro+'</p></section><div class="mw3d-wrap" id="mw3d-host"></div><section class="card small">'+note+'</section>';
  }
  function syncPlacementSelection(){
    main.querySelectorAll("[data-select-placement]").forEach(row=>row.classList.toggle("selected",String(row.dataset.selectPlacement)===String(selectedPlacementId)));
  }
  function render(){
    if(!state()||!data())return;
    featureNav.querySelectorAll("button").forEach(b=>{const item=tabs.find(x=>x[0]===b.dataset.featureTab);b.classList.toggle("on",b.dataset.featureTab===active);if(item)b.textContent=window.MW?.getLang?.()==="en"?item[2]:item[1];});
    if(active!=="island3d") window.MWScene3D?.dispose();
    main.innerHTML=({monsters,island3d,farm:()=>island?farm():"Loading…",build:()=>island?build():"Loading…",breed,train:()=>train(),cosmos})[active]();
    if(active==="cosmos")drawCosmos();
    if(active==="island3d") window.MWScene3D?.mount($("#mw3d-host"),(state().monsters||[]).slice(0,3),island,id=>{selectedPlacementId=String(id);syncPlacementSelection();});
  }
  document.addEventListener("click",async e=>{
    const primary=e.target.closest("nav [data-t]");
    if(primary){
      if(primary.dataset.featureTab){featureNav.hidden=false;primary.textContent=window.MW?.getLang?.()==="ar"?"🐉 المزيد":"🐉 More";active=primary.dataset.featureTab;load();}
      else{featureNav.hidden=true;if(active==="island3d")window.MWScene3D?.dispose();}
      return;
    }
    const tab=e.target.closest(".mw-feature-nav [data-feature-tab]");
    if(tab){if(active==="island3d"&&tab.dataset.featureTab!=="island3d")window.MWScene3D?.dispose();active=tab.dataset.featureTab;load();return}
    const b=e.target.closest("[data-x]");
    const placement=e.target.closest("[data-select-placement]");
    if(placement&&!b){selectedPlacementId=String(placement.dataset.selectPlacement);window.MWScene3D?.setSelectedPlacement(selectedPlacementId);syncPlacementSelection();return;}
    if(!b)return;
    b.disabled=true;
    try{
      const a=b.dataset.x, id=b.dataset.id;
      if(a==="cosmos-next"||a==="cosmos-prev"){worldIndex=Math.max(0,worldIndex+(a==="cosmos-next"?1:-1));await load();return;}
      if(a==="explore-start"){await window.MW.act("exploration/start",{zoneId:b.dataset.zone,monsterId:$("#mw-expedition-monster")?.value,worldIndex});window.MWFX?.play("start");await load();return;}
      if(a==="explore-claim"){await window.MW.act("exploration/claim",{runId:id});window.MWFX?.play("coin");await load();return;}
      if(a==="evolve")await window.MW.act("monster/evolve",{monsterId:id,path:b.dataset.path});
      if(a==="ascend")await window.MW.act("monster/ascend",{monsterId:id});
      if(a==="harvest")await window.MW.act("farm/harvest",{});
      if(a==="plant")await window.MW.act("farm/plant",{slot:+$("#fx-plot").value,crop:$("#fx-crop").value});
      if(a==="upgrade")await window.MW.act("island/upgrade",{building:b.dataset.building});
      if(a==="mine-collect")await window.MW.act("mine/collect",{});
      if(a==="lab-craft")await window.MW.act("lab/craft",{});
      if(a==="market-buy")await window.MW.act("market/buy",{food:b.dataset.food});

      if(a==="build"){
        const used=new Set();(island.placements||[]).forEach(p=>{for(let x=p.x;x<p.x+p.w;x++)for(let y=p.y;y<p.y+p.h;y++)used.add(x+","+y)});
        let spot=null;for(let y=0;y<island.grid-1&&!spot;y++)for(let x=0;x<island.grid-1&&!spot;x++)if([[x,y],[x+1,y],[x,y+1],[x+1,y+1]].every(([a,b])=>!used.has(a+","+b)))spot={x,y};
        if(!spot)throw new Error("No free space");
        await window.MW.act("island/build",{building:b.dataset.building,...spot});
      }
      if(a==="decor-buy")await window.MW.act("decor/buy",{item:b.dataset.item});
      if(a==="decor-place"){
        const item=data().decorations.find(d=>d.id===b.dataset.item),spot=item&&freeSpot(item.w,item.h);
        if(!spot)throw new Error("No free space");
        await window.MW.act("decor/place",{item:b.dataset.item,...spot});
      }
      if(a==="decor-remove"){await window.MW.act("decor/remove",{id:b.dataset.id});if(String(selectedPlacementId)===String(b.dataset.id))selectedPlacementId=null;}
      if(a==="placement-move"){
        await window.MW.act("island/move",{id:b.dataset.id,x:Number(b.dataset.x),y:Number(b.dataset.y),rot:Number(b.dataset.rot)});
        selectedPlacementId=String(b.dataset.id);
      }
      if(a==="breed"){await window.MW.act("breed",{a:$("#fx-a").value,b:$("#fx-b").value});window.MWFX?.play("breed");}
      if(a==="train-start")await window.MW.act("training/start",{monsterId:$("#fx-trainee").value,element:$("#fx-element").value});
      if(a==="train-collect"){await window.MW.act("training/collect",{jobId:id});window.MWFX?.play("magic");}
      await window.MW.refresh();await load();
    }catch(err){window.MW.toast(err.error||err.message||"Action failed");b.disabled=false}
  });
  setTimeout(load,200);
})();