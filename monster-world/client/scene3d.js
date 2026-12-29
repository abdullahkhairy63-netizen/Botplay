(() => {
  const state = { engine: null, scene: null, canvas: null, frame: 0, loading: null, selectedPlacementId: null };
  const loadBabylon = () => {
    if (window.BABYLON) return Promise.resolve();
    if (state.loading) return state.loading;
    state.loading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://cdn.babylonjs.com/babylon.js";
      script.onload = resolve;
      script.onerror = () => { state.loading = null; script.remove(); reject(new Error("تعذر تحميل محرك العرض ثلاثي الأبعاد")); };
      document.head.appendChild(script);
    });
    return state.loading;
  };
  const mat = (scene, name, color, roughness = 0.9) => {
    const m = new BABYLON.StandardMaterial(name, scene);
    m.diffuseColor = BABYLON.Color3.FromHexString(color);
    m.specularColor = new BABYLON.Color3(0.16, 0.16, 0.16);
    m.roughness = roughness;
    return m;
  };
  const buildPatternTexture = (scene, phenotype) => {
    const validColor=value=>/^#[0-9a-f]{6}$/i.test(value||"")?value:"#2f91bd";
    const primary=validColor(phenotype.primaryColor),secondary=validColor(phenotype.secondaryColor);
    const texture=new BABYLON.DynamicTexture("dragon-pattern-"+String(phenotype.seedTag||"seed"),{width:128,height:128},scene,false);
    const ctx=texture.getContext();
    ctx.fillStyle=primary;ctx.fillRect(0,0,128,128);
    ctx.strokeStyle=secondary;ctx.fillStyle=secondary;ctx.lineWidth=9;ctx.globalAlpha=0.68;
    let seed=String(phenotype.seedTag||"monster").split("").reduce((n,ch)=>Math.imul(n^ch.charCodeAt(0),16777619)>>>0,2166136261);
    const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    const pattern=phenotype.pattern||"mottled";
    if(pattern==="striped"){
      ctx.save();ctx.translate(-64,0);
      for(let x=-128;x<256;x+=25){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x+72,128);ctx.stroke();}
      ctx.restore();
    }else if(pattern==="speckled"||pattern==="ember-dusted"){
      for(let i=0;i<46;i++){
        const x=random()*128,y=random()*128,r=pattern==="ember-dusted"?1.5+random()*3:1+random()*4;
        ctx.globalAlpha=pattern==="ember-dusted"?.42+random()*.4:.35+random()*.4;
        ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
      }
    }else if(pattern==="crystal-veined"){
      ctx.lineWidth=2.4;ctx.globalAlpha=.78;
      for(let i=0;i<7;i++){
        const x=random()*128,y=random()*128;
        ctx.beginPath();ctx.moveTo(x,y);
        for(let j=0;j<4;j++)ctx.lineTo(x+(random()-.5)*48,y+(random()-.5)*48);
        ctx.stroke();
      }
    }else{
      for(let i=0;i<12;i++){
        ctx.globalAlpha=.18+random()*.2;
        ctx.beginPath();ctx.ellipse(random()*128,random()*128,8+random()*18,5+random()*13,random()*Math.PI,0,Math.PI*2);ctx.fill();
      }
    }
    ctx.globalAlpha=1;texture.update(false);
    return texture;
  };
  const makeDragon = (scene, dragonColor = "#2f91bd") => {
    const root = new BABYLON.TransformNode("starter-dragon", scene);
    const bodyMat = mat(scene, "dragon-azure", dragonColor, 0.55);
    const bellyMat = mat(scene, "dragon-belly", "#e7c88e");
    const hornMat = mat(scene, "dragon-horns", "#f4e6c2");
    const eyeMat = mat(scene, "dragon-eyes", "#fff7dc");
    const pupilMat = mat(scene, "dragon-pupils", "#142b3b");
    const body = BABYLON.MeshBuilder.CreateSphere("dragon-body", {diameter:1, segments:24}, scene);
    body.scaling.set(0.78, 0.68, 1.05); body.position.y = 1.08; body.material = bodyMat; body.parent = root;
    const chest = BABYLON.MeshBuilder.CreateSphere("dragon-chest", {diameter:1, segments:20}, scene);
    chest.scaling.set(0.5, 0.48, 0.3); chest.position.set(0, 0.94, -0.48); chest.material = bellyMat; chest.parent = root;
    const head = BABYLON.MeshBuilder.CreateSphere("dragon-head", {diameter:1, segments:24}, scene);
    head.scaling.set(0.57, 0.52, 0.57); head.position.set(0, 1.62, -0.68); head.material = bodyMat; head.parent = root;
    const muzzle = BABYLON.MeshBuilder.CreateSphere("dragon-muzzle", {diameter:1, segments:16}, scene);
    muzzle.scaling.set(0.42, 0.23, 0.32); muzzle.position.set(0, 1.48, -1.03); muzzle.material = bellyMat; muzzle.parent = root;
    [-1,1].forEach(side => {
      const eye = BABYLON.MeshBuilder.CreateSphere("dragon-eye", {diameter:0.16, segments:12}, scene);
      eye.position.set(side*0.22, 1.72, -1.04); eye.material = eyeMat; eye.parent = root;
      const pupil = BABYLON.MeshBuilder.CreateSphere("dragon-pupil", {diameter:0.075, segments:10}, scene);
      pupil.position.set(side*0.22, 1.72, -1.11); pupil.material = pupilMat; pupil.parent = root;
      const horn = BABYLON.MeshBuilder.CreateCylinder("dragon-horn", {height:0.34, diameterTop:0, diameterBottom:0.14, tessellation:10}, scene);
      horn.position.set(side*0.27, 2.02, -0.55); horn.rotation.z = side*-0.28; horn.material = hornMat; horn.parent = root; horn.metadata={horn:true,side};
      const wing = new BABYLON.Mesh("dragon-wing-membrane",scene);
      const sign=side;
      const positions=[sign*0.48,1.48,0.12, sign*1.12,1.72,0.34, sign*1.42,1.34,0.72, sign*0.92,1.22,0.88, sign*0.56,1.31,0.56];
      const indices=side>0?[0,1,4,1,2,4,2,3,4]:[0,4,1,1,4,2,2,4,3];
      const normals=[];BABYLON.VertexData.ComputeNormals(positions,indices,normals);
      const wingData=new BABYLON.VertexData();wingData.positions=positions;wingData.indices=indices;wingData.normals=normals;wingData.uvs=[0,0,1,0,1,1,0.72,1,0,0.35];wingData.applyToMesh(wing);
      wing.material=bodyMat;wing.parent=root;wing.metadata={wing:true,side};
      const rib=BABYLON.MeshBuilder.CreateCylinder("dragon-wing-rib",{height:0.92,diameter:0.045,tessellation:7},scene);
      rib.position.set(side*0.94,1.49,0.47);rib.rotation.z=side*-0.24;rib.material=bellyMat;rib.parent=root;
      const leg = BABYLON.MeshBuilder.CreateSphere("dragon-leg", {diameter:0.32, segments:12}, scene);
      leg.scaling.y = 1.25; leg.position.set(side*0.42, 0.67, -0.25); leg.material = bodyMat; leg.parent = root;
      for(let toe=0;toe<3;toe++){const claw=BABYLON.MeshBuilder.CreateSphere("dragon-claw",{diameter:0.09,segments:8},scene);claw.scaling.set(0.7,0.7,1.5);claw.position.set(side*0.42+(toe-1)*0.1,0.55,-0.39);claw.material=hornMat;claw.parent=root;}
    });
    const tail = BABYLON.MeshBuilder.CreateCylinder("dragon-tail", {height:0.9, diameterTop:0.05, diameterBottom:0.28, tessellation:12}, scene);
    tail.position.set(0, 0.98, 0.9); tail.rotation.x = Math.PI/2.35; tail.material = bodyMat; tail.parent = root;
    const tailTip=BABYLON.MeshBuilder.CreateSphere("dragon-tail-tip",{diameter:0.28,segments:10},scene);
    tailTip.position.set(0,0.78,1.32);tailTip.scaling.set(1,0.7,1.3);tailTip.material=hornMat;tailTip.parent=root;tailTip.metadata={tailTip:true};
    for(let i=0;i<4;i++){const spike=BABYLON.MeshBuilder.CreateCylinder("dragon-back-spike",{height:0.24,diameterTop:0,diameterBottom:0.13,tessellation:7},scene);spike.position.set(0,1.62-i*0.16,0.12+i*0.3);spike.rotation.x=Math.PI/2;spike.material=hornMat;spike.parent=root;}
    root.position.y = 0.1;
    root.metadata = { ...(root.metadata||{}), bodyMaterial: bodyMat, hornMaterial: hornMat };
    return root;
  };
  const applyMonsterPhenotype = (root, entry) => {
    let phenotype=entry?.phenotype_json||entry?.phenotype;
    if(typeof phenotype==="string"){try{phenotype=JSON.parse(phenotype);}catch{phenotype=null;}}
    if(!phenotype||typeof phenotype!=="object")return;
    const clamp=(v,min,max)=>Math.max(min,Math.min(max,Number(v)||1));
    const parts=root.getChildMeshes();
    const body=parts.find(m=>m.name==="dragon-body"),head=parts.find(m=>m.name==="dragon-head"),tail=parts.find(m=>m.name==="dragon-tail");
    if(body)body.scaling.x*=clamp(phenotype.bodyScale,.82,1.22);
    if(head)head.scaling.setAll(clamp(phenotype.headScale,.84,1.2));
    for(const wing of parts.filter(m=>m.metadata?.wing))wing.scaling.x=clamp(phenotype.wingSpan,.72,1.42);
    if(tail)tail.scaling.z=clamp(phenotype.tailLength,.72,1.5);
    const horns=parts.filter(m=>m.metadata?.horn);
    for(const horn of horns){
      const side=horn.metadata.side||1;
      const style=phenotype.hornStyle||"crown";
      horn.scaling.set(style==="short"?.72:style==="swept"?1.18:1,style==="curved"?1.18:1,1);
      horn.rotation.z=side*(style==="swept"?-0.78:style==="curved"?-0.05:-0.28);
      horn.rotation.x=style==="curved"?side*0.32:0;
    }
    const tip=parts.find(m=>m.metadata?.tailTip);
    if(tip){
      const style=phenotype.tailStyle||"spade";
      tip.scaling.set(style==="fin"?1.65:style==="club"?1.18:1,style==="fin"?.34:style==="club"?1.12:.7,style==="fin"?.55:style==="club"?.95:1.3);
    }
    for(const wing of parts.filter(m=>m.metadata?.wing)){
      const style=phenotype.wingStyle||"broad";
      wing.scaling.y=style==="narrow"?.78:style==="ragged"?1.12:1;
      wing.scaling.z=style==="narrow"?.82:style==="ragged"?1.18:1;
    }
    parts.filter(m=>m.name==="dragon-back-spike").forEach((spike,index)=>spike.setEnabled(index<clamp(phenotype.spikeCount,2,5)));
    const patternTexture=buildPatternTexture(root.getScene(),phenotype);
    root.metadata.patternTexture=patternTexture;
    root.metadata.bodyMaterial.diffuseTexture=patternTexture;
    root.metadata.bodyMaterial.diffuseColor=BABYLON.Color3.White();
    if(/^#[0-9a-f]{6}$/i.test(phenotype.secondaryColor||""))root.metadata.hornMaterial.diffuseColor=BABYLON.Color3.FromHexString(phenotype.secondaryColor);
    if(phenotype.mutation===true&&/^#[0-9a-f]{6}$/i.test(phenotype.secondaryColor||"")){
      const glow=BABYLON.Color3.FromHexString(phenotype.secondaryColor);
      root.metadata.bodyMaterial.emissiveColor=new BABYLON.Color3(glow.r*0.11,glow.g*0.11,glow.b*0.11);
      root.metadata.mutated=true;
    }
    const crest=phenotype.hybridCrest;
    if(crest&&/^#[0-9a-f]{6}$/i.test(crest.primaryColor||"")&&/^#[0-9a-f]{6}$/i.test(crest.secondaryColor||"")){
      const scene=root.getScene();
      const addGem=(name,color,x,y,z,rotation=0)=>{
        const gemMat=mat(scene,name+"-material",color,0.28);
        const glow=BABYLON.Color3.FromHexString(color);
        gemMat.emissiveColor=new BABYLON.Color3(glow.r*0.22,glow.g*0.22,glow.b*0.22);
        const gem=BABYLON.MeshBuilder.CreateSphere(name,{diameter:0.23,segments:8},scene);
        gem.scaling.set(0.62,1.35,0.62);gem.position.set(x,y,z);gem.rotation.z=rotation;
        gem.material=gemMat;gem.parent=root;gem.isPickable=false;
      };
      const swept=crest.style==="swept";
      addGem("hybrid-crest-primary",crest.primaryColor,-0.15,2.12,-0.72,swept?0.48:-0.12);
      addGem("hybrid-crest-secondary",crest.secondaryColor,0.15,2.12,-0.72,swept?-0.48:0.12);
      if(crest.style==="crown")addGem("hybrid-crest-crown",crest.secondaryColor,0,2.25,-0.7);
    }
  };
  const buildingPalette = {
    training_center:"#c58b45",breeding_center:"#8d73b7",mine:"#737f88",
    laboratory:"#4b9caa",arena:"#b65b4d",market:"#d2a34f",farm:"#6b9d55",
    warehouse:"#8b6a4c",habitat:"#5d9a76"
  };
  const objectLabel = (kind, ref) => {
    const lang=window.MW?.getLang?.()==="en"?"en":"ar";
    const d=window.MW?.getData?.()||{};
    if(kind==="decor") return d.decorations?.find(x=>x.id===ref)?.[lang]||ref;
    const labels={training_center:["مركز التدريب","Training Center"],breeding_center:["مركز التزاوج","Breeding Center"],mine:["المنجم","Mine"],laboratory:["المختبر","Laboratory"],arena:["الساحة","Arena"],market:["السوق","Market"],farm:["المزرعة","Farm"],warehouse:["المخزن","Warehouse"],habitat:["الموطن","Habitat"]};
    return labels[ref]?.[lang==="en"?1:0]||ref;
  };
  const makeIslandObject = (scene, placement, grid, underConstruction=false) => {
    const root=new BABYLON.TransformNode("island-"+placement.kind+"-"+placement.ref,scene);
    const spacing=6.2/grid, center=(grid-1)/2;
    root.position.set((placement.x+(placement.w||1)/2-center-0.5)*spacing,0.98,(placement.y+(placement.h||1)/2-center-0.5)*spacing);
    root.rotation.y=(placement.rot||0)*Math.PI/180;
    root.scaling.setAll(spacing/0.72);
    const baseMat=mat(scene,"object-"+placement.ref,placement.kind==="building"?(buildingPalette[placement.ref]||"#a17a50"):"#7a9b62");
    const trim=mat(scene,"object-trim-"+placement.ref,"#e7d1a1");
    const dark=mat(scene,"object-dark-"+placement.ref,"#584638");
    const box=(name,w,h,d,y,material,x=0,z=0)=>{const m=BABYLON.MeshBuilder.CreateBox(name,{width:w,height:h,depth:d},scene);m.position.set(x,y,z);m.material=material;m.parent=root;return m;};
    const sphere=(name,diameter,y,material,x=0,z=0)=>{const m=BABYLON.MeshBuilder.CreateSphere(name,{diameter,segments:10},scene);m.position.set(x,y,z);m.material=material;m.parent=root;return m;};
    if(placement.kind==="building"){
      const wide=placement.w>1?1.18:0.86, deep=placement.h>1?1.18:0.86;
      box("building-foundation",wide,0.16,deep,0.08,dark);
      box("building-body",wide*0.84,0.78,deep*0.82,0.52,baseMat);
      const roof=BABYLON.MeshBuilder.CreateCylinder("building-roof",{height:0.62,diameterTop:0,diameterBottom:Math.max(wide,deep)*1.12,tessellation:4},scene);
      roof.rotation.y=Math.PI/4;roof.position.y=1.18;roof.material=trim;roof.parent=root;
      box("building-door",0.2,0.4,0.035,0.35,dark,0,-deep*0.42);
      box("building-sign",0.38,0.13,0.035,0.86,trim,0,-deep*0.43);
      if(placement.ref==="breeding_center"||placement.ref==="laboratory"){
        const dome=BABYLON.MeshBuilder.CreateSphere("building-dome",{diameter:0.72,segments:12},scene);
        dome.scaling.y=0.72;dome.position.set(0,1.18,0);dome.material=mat(scene,"building-dome-"+placement.ref,placement.ref==="laboratory"?"#8bd9e8":"#c5a8ed",0.3);dome.parent=root;
      } else if(placement.ref==="training_center"||placement.ref==="arena"){
        for(let side=-1;side<=1;side+=2){const tower=BABYLON.MeshBuilder.CreateCylinder("building-tower",{height:1.02,diameter:0.2,tessellation:8},scene);tower.position.set(side*wide*0.43,0.72,0);tower.material=trim;tower.parent=root;}
      } else if(placement.ref==="mine"){
        const chimney=BABYLON.MeshBuilder.CreateCylinder("mine-vent",{height:0.62,diameter:0.28,tessellation:8},scene);chimney.position.set(0,1.1,0.18);chimney.material=dark;chimney.parent=root;
      } else if(placement.ref==="farm"){
        const silo=BABYLON.MeshBuilder.CreateCylinder("farm-silo",{height:0.8,diameter:0.36,tessellation:12},scene);silo.position.set(wide*0.3,0.56,0.18);silo.material=trim;silo.parent=root;
      } else if(placement.ref==="market"){
        for(let i=0;i<3;i++){const awning=box("market-awning",0.26,0.16,0.46,0.94,trim,(i-1)*0.3,-deep*0.5);awning.rotation.z=0.08;}
      }
      if(underConstruction){
        const poleMat=mat(scene,"scaffold-"+placement.ref,"#d9c18e");
        [[-wide/2,-deep/2],[wide/2,-deep/2],[-wide/2,deep/2],[wide/2,deep/2]].forEach(([x,z])=>{
          const pole=BABYLON.MeshBuilder.CreateCylinder("scaffold-pole",{height:1.5,diameter:0.055,tessellation:6},scene);
          pole.position.set(x,0.76,z);pole.material=poleMat;pole.parent=root;
        });
      }
    } else {
      const id=placement.ref;
      if(id==="oak_tree"||id==="palm_tree"){
        const trunk=BABYLON.MeshBuilder.CreateCylinder("decor-trunk",{height:0.9,diameterTop:0.12,diameterBottom:0.2,tessellation:7},scene);
        trunk.position.y=0.48;trunk.material=dark;trunk.parent=root;
        const crown=sphere("decor-crown",id==="oak_tree"?1.05:0.82,1.15,baseMat);
        if(id==="palm_tree"){crown.scaling.set(1.15,0.28,1.15);for(let i=0;i<5;i++){const leaf=box("palm-frond",0.18,0.07,0.95,1.42,baseMat,Math.cos(i*1.256)*0.38,Math.sin(i*1.256)*0.38);leaf.rotation.y=i*1.256;}}
      } else if(id==="bush"){sphere("berry-bush",0.82,0.38,baseMat);[-1,1].forEach(v=>sphere("berry",0.12,0.58,trim,v*0.2,0.1));}
      else if(id==="flower_bed"){box("flower-bed",0.85,0.12,0.85,0.08,dark);for(let i=0;i<5;i++)sphere("flower",0.16,0.28,trim,(i-2)*0.15,Math.sin(i)*0.2);}
      else if(id==="stone_path"){for(let i=0;i<3;i++)box("path-stone",0.28,0.08,0.28,0.08,trim,(i-1)*0.3,0);}
      else if(id==="wood_fence"){for(let i=0;i<3;i++)box("fence-post",0.1,0.55,0.1,0.28,dark,(i-1)*0.32,0);box("fence-rail",0.95,0.09,0.09,0.42,trim);}
      else if(id==="fountain"||id==="waterfall_pond"){const pool=BABYLON.MeshBuilder.CreateCylinder("decor-pool",{diameter:1.2,height:0.18,tessellation:24},scene);pool.position.y=0.12;pool.material=mat(scene,"pool-water","#55b9d0");pool.parent=root;if(id==="fountain"){const jet=BABYLON.MeshBuilder.CreateCylinder("fountain-jet",{height:0.65,diameterTop:0.05,diameterBottom:0.14,tessellation:10},scene);jet.position.y=0.48;jet.material=trim;jet.parent=root;}}
      else if(id==="crystal_lamp"){const stem=BABYLON.MeshBuilder.CreateCylinder("lamp-stem",{height:0.65,diameter:0.1},scene);stem.position.y=0.36;stem.material=dark;stem.parent=root;const crystalMat=mat(scene,"crystal","#8bd9f4",0.3);crystalMat.emissiveColor=BABYLON.Color3.FromHexString("#398bb5");sphere("lamp-crystal",0.38,0.82,crystalMat);}
      else if(id==="guardian_statue"){box("statue-base",0.75,0.22,0.75,0.12,dark);sphere("guardian-statue",0.72,0.72,trim);const wings=box("guardian-wings",1.05,0.16,0.3,0.78,baseMat);wings.rotation.z=0.2;}
      else sphere("decor-generic",0.7,0.35,baseMat);
    }
    const selectionRing=BABYLON.MeshBuilder.CreateTorus("placement-selection",{diameter:Math.max(1.35,Math.max(placement.w||1,placement.h||1)*1.12),thickness:0.075,tessellation:32},scene);
    selectionRing.rotation.x=Math.PI/2;selectionRing.position.y=0.055;
    selectionRing.material=mat(scene,"placement-selection-material","#ffe07a",0.35);
    selectionRing.isPickable=false;selectionRing.parent=root;selectionRing.setEnabled(false);
    root.metadata={islandObject:true,id:String(placement.id),label:objectLabel(placement.kind,placement.ref),kind:placement.kind,ref:placement.ref,w:placement.w||1,h:placement.h||1,selectionRing};
    return root;
  };
  const build = (canvas, monster = null, island = null, onPlacementSelect = null) => {
    const engine = new BABYLON.Engine(canvas, true, { preserveDrawingBuffer:false, stencil:true, antialias:true, adaptToDeviceRatio:true });
    // Cap effective pixel density to keep the scene responsive on mid-range Android phones.
    engine.setHardwareScalingLevel(Math.max(1, Math.min(2, (window.devicePixelRatio || 1) / 1.35)));
    const scene = new BABYLON.Scene(engine);
    scene.clearColor = new BABYLON.Color4(0.48, 0.76, 0.88, 1);
    const camera = new BABYLON.ArcRotateCamera("island-camera", -Math.PI/2, 1.12, 12.5, new BABYLON.Vector3(0,0.6,0), scene);
    camera.lowerRadiusLimit = 8; camera.upperRadiusLimit = 17;
    camera.lowerBetaLimit = 0.72; camera.upperBetaLimit = 1.42;
    camera.wheelPrecision = 65; camera.panningSensibility = 0;
    camera.angularSensibilityX = 900; camera.angularSensibilityY = 900;
    camera.pinchDeltaPercentage = 0.012; camera.inertia = 0.82;
    camera.attachControl(canvas, true);
    const hemi = new BABYLON.HemisphericLight("sky-light", new BABYLON.Vector3(0,1,0), scene);
    hemi.intensity = 0.86;
    const sun = new BABYLON.DirectionalLight("sun", new BABYLON.Vector3(-0.5,-1,0.35), scene);
    sun.position = new BABYLON.Vector3(5,9,-5); sun.intensity = 1.05;
    const waterMat = mat(scene, "deep-water", "#287e9b");
    const grassMat = mat(scene, "island-grass", "#6b9d55");
    const sandMat = mat(scene, "warm-sand", "#d8bb7d");
    const rockMat = mat(scene, "island-rock", "#6d7773");
    const platform = BABYLON.MeshBuilder.CreateCylinder("island-rock-base", {diameter:9.5, height:1.1, tessellation:64}, scene);
    platform.position.y = -0.18; platform.material = rockMat;
    const undersideMat=mat(scene,"island-underside","#4f5d5c");
    for(let i=0;i<7;i++){
      const angle=i*Math.PI*2/7, radius=2.5+(i%2)*0.55;
      const shard=BABYLON.MeshBuilder.CreateCylinder("floating-rock-shard",{height:1.35+(i%3)*0.28,diameterTop:0.05,diameterBottom:0.92,tessellation:6},scene);
      shard.position.set(Math.cos(angle)*radius,-0.95-(i%2)*0.12,Math.sin(angle)*radius);
      shard.rotation.z=Math.cos(angle)*0.16;shard.rotation.x=Math.sin(angle)*0.16;shard.material=undersideMat;
    }
    const shore = BABYLON.MeshBuilder.CreateCylinder("sand-shore", {diameter:9.35, height:0.42, tessellation:64}, scene);
    shore.position.y = 0.48; shore.material = sandMat;
    const land = BABYLON.MeshBuilder.CreateCylinder("green-island", {diameter:8.95, height:0.36, tessellation:64}, scene);
    land.position.y = 0.78; land.material = grassMat;
    const water = BABYLON.MeshBuilder.CreateGround("water", {width:200,height:200}, scene);
    water.position.y = -0.78; water.material = waterMat;
    // A few translucent shoreline rings add gentle water motion without a costly shader.
    const rippleMat=mat(scene,"shore-ripple","#8ed9e8",0.25);rippleMat.alpha=0.28;rippleMat.emissiveColor=BABYLON.Color3.FromHexString("#28677a");
    const waterRipples=Array.from({length:4},(_,i)=>{const ring=BABYLON.MeshBuilder.CreateTorus("water-ripple",{diameter:1.15,thickness:0.025,tessellation:24},scene);const a=i*Math.PI/2+0.35;ring.position.set(Math.cos(a)*(5.35+(i%2)*0.5),-0.7,Math.sin(a)*(5.35+(i%2)*0.5));ring.rotation.x=Math.PI/2;ring.material=rippleMat;ring.isPickable=false;return{mesh:ring,phase:i*1.7};});
    const moteMat=mat(scene,"island-firefly","#f5df8b",0.25);moteMat.emissiveColor=BABYLON.Color3.FromHexString("#b68b36");
    const ambientMotes=Array.from({length:5},(_,i)=>{const mote=BABYLON.MeshBuilder.CreateSphere("island-firefly",{diameter:0.075,segments:6},scene);const a=i*2.399;const radius=1.9+(i%3)*0.48;mote.position.set(Math.cos(a)*radius,1.5+(i%2)*0.35,Math.sin(a)*radius);mote.material=moteMat;mote.isPickable=false;return{mesh:mote,phase:i*1.25,baseY:mote.position.y};});
    const trunkMat = mat(scene, "palm-trunk", "#8b633e"), leafMat = mat(scene, "palm-leaves", "#397b50");
    const palm = (x,z,scale=1) => {
      const trunk = BABYLON.MeshBuilder.CreateCylinder("palm-trunk", {height:1.8*scale,diameterTop:0.12*scale,diameterBottom:0.22*scale,tessellation:8}, scene);
      trunk.position.set(x,1.55*scale,z); trunk.material=trunkMat;
      for(let i=0;i<5;i++){
        const leaf = BABYLON.MeshBuilder.CreateSphere("palm-leaf", {diameter:1,segments:8}, scene);
        leaf.scaling.set(0.18*scale,0.08*scale,0.75*scale);
        leaf.position.set(x+Math.cos(i*1.256)*0.42*scale,2.38*scale,z+Math.sin(i*1.256)*0.42*scale);
        leaf.rotation.y=-i*1.256; leaf.rotation.x=-0.35; leaf.material=leafMat;
      }
    };
    palm(-3.1,-1.9,0.9); palm(3.2,-1.7,0.82); palm(-3.15,2.05,0.72);
    const nestMat=mat(scene,"nest","#9a6b3d");
    const nest=BABYLON.MeshBuilder.CreateTorus("dragon-nest",{diameter:2.1,thickness:0.22,tessellation:32},scene);
    nest.position.set(0,1.02,0.6); nest.rotation.x=Math.PI/2; nest.material=nestMat;
    const placements=Array.isArray(island?.placements)?island.placements:[];
    const constructionNames=new Set((island?.constructions||[]).map(j=>j.building));
    const placementNodes=new Map();
    placements.forEach(p=>{const node=makeIslandObject(scene,p,island?.grid||10,p.kind==="building"&&constructionNames.has(p.ref));placementNodes.set(String(p.id),node);});
    const applySelection=id=>{state.selectedPlacementId=id==null?null:String(id);placementNodes.forEach((node,key)=>node.metadata.selectionRing?.setEnabled(key===state.selectedPlacementId));};
    applySelection(state.selectedPlacementId);
    const elementColors={Fire:"#e8503a",Water:"#2f8fe0",Nature:"#4caf50",Earth:"#9a6b3f",Air:"#8fd3c8",Electric:"#d6ae16",Ice:"#9cd8f5",Shadow:"#5b3f8c",Light:"#e8cf83",Arcane:"#c04bd6"};
    const owned=Array.isArray(monster)?monster.slice(0,3):(monster?[monster]:[]);
    const dragons=(owned.length?owned:[null]).map((entry,index)=>{
      const species=entry?window.MW?.getData?.()?.species?.[entry.species_id]:null;
      const root=makeDragon(scene,elementColors[species?.el]||"#2f91bd");
      applyMonsterPhenotype(root,entry);
      root.metadata={...(root.metadata||{}),ownedMonster:entry};
      root.position.x=index===1?-2:index===2?2:0;
      root.position.z=index===0?0.45:0.9;
      if(index>0)root.scaling.setAll(0.72);
      const parts=root.getChildMeshes();
      return {root,wings:parts.filter(m=>m.metadata?.wing),head:parts.find(m=>m.name==="dragon-head"),tail:parts.find(m=>m.name==="dragon-tail"),phase:index*1.65,reaction:0};
    });
    let activeDragon=dragons[0]||null;
    scene.onPointerObservable.add(pointerInfo=>{
      if(pointerInfo.type!==BABYLON.PointerEventTypes.POINTERPICK||!pointerInfo.pickInfo?.hit)return;
      const picked=pointerInfo.pickInfo.pickedMesh;
      let node=picked;
      while(node&&!node.metadata?.ownedMonster&&!node.metadata?.islandObject)node=node.parent;
      if(node?.metadata?.islandObject){
        applySelection(node.metadata.id);onPlacementSelect?.(node.metadata.id);
        if(activeDragon){
          const origin=node.position;
          const awayX=activeDragon.root.position.x-origin.x,awayZ=activeDragon.root.position.z-origin.z;
          const baseAngle=Math.atan2(awayZ,awayX);
          const ownRadius=Math.max(node.metadata.w,node.metadata.h)*0.55+0.58;
          const candidates=Array.from({length:8},(_,i)=>{
            const angle=baseAngle+i*Math.PI/4;
            return new BABYLON.Vector3(origin.x+Math.cos(angle)*ownRadius,activeDragon.root.position.y,origin.z+Math.sin(angle)*ownRadius);
          }).sort((a,b)=>BABYLON.Vector3.DistanceSquared(a,activeDragon.root.position)-BABYLON.Vector3.DistanceSquared(b,activeDragon.root.position));
          const spot=candidates.find(point=>{
            if(Math.hypot(point.x,point.z)>3.12)return false;
            return Array.from(placementNodes.values()).every(other=>{
              const dx=point.x-other.position.x,dz=point.z-other.position.z;
              const radius=Math.max(other.metadata.w||1,other.metadata.h||1)*(other.metadata.kind==="building"?0.62:0.48)+0.42;
              return Math.hypot(dx,dz)>radius;
            });
          });
          if(spot){activeDragon.moveTarget=spot;activeDragon.reaction=1;window.MW?.toast?.(node.metadata.label);}
          else window.MW?.toast?.(window.MW?.getLang?.()==="en"?"No clear space beside this object":"مفيش مساحة فاضية جنب العنصر ده");
        }else window.MW?.toast?.(node.metadata.label);
        return;
      }
      const selected=node?.metadata?.ownedMonster;
      if(selected){
        const dragon=dragons.find(item=>item.root===node);
        if(dragon){activeDragon=dragon;dragon.reaction=1;dragon.moveTarget=null;}
        const selectedSpecies=window.MW?.getData?.()?.species?.[selected.species_id];
        const selectedName=selectedSpecies?(window.MW?.getLang?.()==="en"?selectedSpecies.en:selectedSpecies.ar):selected.species_id;
        window.MW?.toast?.(selectedName+" · Lv "+selected.level);
        return;
      }
      if(picked===land&&pointerInfo.pickInfo.pickedPoint&&activeDragon){
        const point=pointerInfo.pickInfo.pickedPoint;
        const radius=Math.hypot(point.x,point.z);
        if(radius>3.15){window.MW?.toast?.(window.MW?.getLang?.()==="en"?"Choose a spot closer to the island center":"اختار مكان أقرب لوسط الجزيرة");return;}
        const blocked=Array.from(placementNodes.values()).some(item=>{
          const p=item.position, footprint=item.metadata;
          const size=Math.max(footprint?.kind==="building"?1.05:0.65,0.65);
          return Math.hypot(point.x-p.x,point.z-p.z)<size+0.48;
        });
        if(blocked){window.MW?.toast?.(window.MW?.getLang?.()==="en"?"That spot is occupied":"المكان ده مشغول");return;}
        activeDragon.moveTarget=new BABYLON.Vector3(point.x,activeDragon.root.position.y,point.z);
        activeDragon.reaction=1;
      }
    });
    for(let i=0;i<10;i++){
      const stone=BABYLON.MeshBuilder.CreateSphere("shore-stone",{diameter:0.45+((i%3)*0.12),segments:8},scene);
      const a=i*Math.PI*2/10; stone.position.set(Math.cos(a)*4.0,0.95,Math.sin(a)*4.0);
      stone.scaling.y=0.55; stone.material=rockMat;
    }
    let t=0;
    scene.onBeforeRenderObservable.add(()=>{
      t+=engine.getDeltaTime()/1000;
      waterRipples.forEach(({mesh,phase})=>{const pulse=(Math.sin(t*1.15+phase)+1)/2;const scale=0.82+pulse*0.52;mesh.scaling.set(scale,scale,scale);mesh.visibility=0.35+pulse*0.35;});
      ambientMotes.forEach(({mesh,phase,baseY})=>{mesh.position.y=baseY+Math.sin(t*1.35+phase)*0.22;const pulse=(Math.sin(t*2+phase)+1)/2;mesh.visibility=0.25+pulse*0.75;});
      placementNodes.forEach(node=>{if(node.metadata.ref!=="crystal_lamp")return;const crystal=node.getChildMeshes().find(mesh=>mesh.name==="lamp-crystal");if(!crystal)return;const pulse=(Math.sin(t*2.2+node.position.x*1.7+node.position.z)+1)/2;const scale=0.94+pulse*0.13;crystal.scaling.set(scale,scale,scale);if(crystal.material)crystal.material.emissiveColor=BABYLON.Color3.Lerp(BABYLON.Color3.FromHexString("#286b8d"),BABYLON.Color3.FromHexString("#8bd9f4"),0.35+pulse*0.55);});
      dragons.forEach(dragon=>{
        const {root,wings,head,tail,phase}=dragon;
        const idle=Math.sin(t*1.8+phase);
        const dt=Math.min(0.05,engine.getDeltaTime()/1000);
        dragon.reaction=Math.max(0,dragon.reaction-dt*1.7);
        const response=dragon.reaction;
        let moving=false;
        if(dragon.moveTarget){
          const dx=dragon.moveTarget.x-root.position.x,dz=dragon.moveTarget.z-root.position.z;
          const distance=Math.hypot(dx,dz);
          if(distance<0.12){dragon.moveTarget=null;}
          else{
            moving=true;
            const step=Math.min(1,dt*1.65/Math.max(distance,0.001));
            root.position.x+=dx*step;root.position.z+=dz*step;
            dragon.facing=Math.atan2(dx,-dz);
          }
        }
        const flight= moving?Math.sin(t*10+phase)*0.16+0.12:0;
        root.position.y=0.12+idle*0.09+response*0.16+flight;
        const idleFacing=Math.sin(t*0.42+phase)*0.13;
        root.rotation.y=dragon.facing==null?idleFacing:dragon.facing+idleFacing*0.25;
        if(head)head.rotation.x=-0.08-response*0.28+(moving?-0.08:0)+Math.sin(t*1.1+phase)*0.035;
        if(tail)tail.rotation.y=Math.sin(t*1.7+phase)*0.12+response*0.34+(moving?Math.sin(t*5+phase)*0.16:0);
        wings.forEach(w=>{w.rotation.x=Math.sin(t*(moving?8:3.1)+phase)*(moving?0.58:0.22)-response*0.3;});
      });
    });
    const render=()=>{if(!scene.isDisposed)scene.render();};
    engine.runRenderLoop(render);
    const resize=()=>engine.resize();
    const visibility=()=>{if(document.hidden)engine.stopRenderLoop(render);else engine.runRenderLoop(render);};
    window.addEventListener("resize",resize);
    document.addEventListener("visibilitychange",visibility);
    return {engine,scene,camera,selectPlacement:applySelection,dispose(){window.removeEventListener("resize",resize);document.removeEventListener("visibilitychange",visibility);engine.stopRenderLoop(render);scene.dispose();engine.dispose();}};
  };
  window.MWScene3D = {
    async mount(host, monster = null, island = null, onPlacementSelect = null) {
      if (state.scene && state.canvas && host.contains(state.canvas)) return;
      this.dispose();
      const owned=Array.isArray(monster)?monster.slice(0,3):(monster?[monster]:[]);
      const first=owned[0]||null;
      const species=first?window.MW?.getData?.()?.species?.[first.species_id]:null;
      const ar=window.MW?.getLang?.()!=="en";
      const dragonName=species?(ar?species.ar:species.en):(ar?"تنين البداية":"Starter Dragon");
      host.innerHTML='<div class="mw3d-loading">'+(ar?"جاري تجهيز الجزيرة…":"Loading island…")+'</div><canvas class="mw3d-canvas" aria-label="'+(ar?"جزيرة التنانين ثلاثية الأبعاد":"Dragon island 3D")+'"></canvas><div class="mw3d-info"></div><div class="mw3d-controls" aria-label="'+(ar?"أدوات الكاميرا":"Camera controls")+'"><button type="button" data-camera="zoom-in" aria-label="'+(ar?"تقريب":"Zoom in")+'">+</button><button type="button" data-camera="zoom-out" aria-label="'+(ar?"إبعاد":"Zoom out")+'">−</button><button type="button" data-camera="reset" aria-label="'+(ar?"إعادة زاوية الكاميرا":"Reset camera")+'">↺</button></div><div class="mw3d-hint">'+(ar?"اسحب لتدوير الجزيرة · قرّب بإصبعين أو بالأزرار · اضغط على تنين ثم العشب أو مبنى ليقترب منه":"Drag to rotate · Pinch or use controls to zoom · Tap a dragon, then tap open ground or an object to move it nearby")+'</div>';
      const info=host.querySelector(".mw3d-info");
      info.textContent=first?dragonName+" · Lv "+first.level+(owned.length>1?(ar?" · +"+(owned.length-1)+" تنين":" · +"+(owned.length-1)+" dragons"):""):(ar?"تنين البداية · ابدأ بجمع التنانين":"Starter Dragon · Hatch your first dragon");
      info.style.cssText="position:absolute;top:10px;right:10px;z-index:2;padding:7px 11px;border-radius:12px;background:#142b3bcc;color:#fff;font-weight:700;font-size:13px";
      const canvas=host.querySelector("canvas");
      try {
        await loadBabylon();
        if(!host.isConnected) return;
        const built=build(canvas,monster,island,onPlacementSelect);
        const controls=Array.from(host.querySelectorAll("[data-camera]"));
        const cameraAction=event=>{
          event.stopPropagation();
          const action=event.currentTarget.dataset.camera;
          if(action==="zoom-in")built.camera.radius=Math.max(built.camera.lowerRadiusLimit,built.camera.radius-1.25);
          else if(action==="zoom-out")built.camera.radius=Math.min(built.camera.upperRadiusLimit,built.camera.radius+1.25);
          else{
            built.camera.alpha=-Math.PI/2;built.camera.beta=1.12;built.camera.radius=12.5;
            built.camera.setTarget(new BABYLON.Vector3(0,0.6,0));
            built.camera.inertialAlphaOffset=0;built.camera.inertialBetaOffset=0;built.camera.inertialRadiusOffset=0;
          }
        };
        controls.forEach(control=>control.addEventListener("click",cameraAction));
        const disposeBuilt=built.dispose;
        built.dispose=()=>{controls.forEach(control=>control.removeEventListener("click",cameraAction));disposeBuilt();};
        state.engine=built.engine; state.scene=built.scene; state.canvas=canvas; state.frame=built;
        host.querySelector(".mw3d-loading")?.remove();
      } catch(error) {
        host.innerHTML='<div class="card">تعذر تشغيل المشهد ثلاثي الأبعاد. تحقق من اتصال الإنترنت ثم أعد فتح الجزيرة.</div>';
        console.error("MONSTER WORLD 3D:",error);
      }
    },
    setSelectedPlacement(id) { state.selectedPlacementId=id==null?null:String(id); state.frame?.selectPlacement?.(state.selectedPlacementId); },
    dispose() {
      if(state.frame){state.frame.dispose();state.frame=null;}
      state.engine=null;state.scene=null;state.canvas=null;
    }
  };
})();