(() => {
  const state = { engine: null, scene: null, canvas: null, frame: 0, loading: null };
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
      horn.position.set(side*0.27, 2.02, -0.55); horn.rotation.z = side*-0.28; horn.material = hornMat; horn.parent = root;
      const wing = BABYLON.MeshBuilder.CreateSphere("dragon-wing", {diameter:1, segments:16}, scene);
      wing.scaling.set(0.78, 0.08, 0.52); wing.position.set(side*0.67, 1.42, 0.02);
      wing.rotation.z = side*-0.22; wing.rotation.y = side*0.48; wing.material = bodyMat; wing.parent = root;
      wing.metadata = { wing: true, side };
      const leg = BABYLON.MeshBuilder.CreateSphere("dragon-leg", {diameter:0.32, segments:12}, scene);
      leg.scaling.y = 1.25; leg.position.set(side*0.42, 0.67, -0.25); leg.material = bodyMat; leg.parent = root;
    });
    const tail = BABYLON.MeshBuilder.CreateCylinder("dragon-tail", {height:0.9, diameterTop:0.05, diameterBottom:0.28, tessellation:12}, scene);
    tail.position.set(0, 0.98, 0.9); tail.rotation.x = Math.PI/2.35; tail.material = bodyMat; tail.parent = root;
    root.position.y = 0.1;
    return root;
  };
  const build = (canvas, monster = null) => {
    const engine = new BABYLON.Engine(canvas, true, { preserveDrawingBuffer:false, stencil:true, antialias:true, adaptToDeviceRatio:true });
    // Cap effective pixel density to keep the scene responsive on mid-range Android phones.
    engine.setHardwareScalingLevel(Math.max(1, Math.min(2, (window.devicePixelRatio || 1) / 1.35)));
    const scene = new BABYLON.Scene(engine);
    scene.clearColor = new BABYLON.Color4(0.48, 0.76, 0.88, 1);
    const camera = new BABYLON.ArcRotateCamera("island-camera", -Math.PI/2, 1.12, 12.5, new BABYLON.Vector3(0,0.6,0), scene);
    camera.lowerRadiusLimit = 8; camera.upperRadiusLimit = 17;
    camera.lowerBetaLimit = 0.72; camera.upperBetaLimit = 1.42;
    camera.wheelPrecision = 65; camera.panningSensibility = 0;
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
    const shore = BABYLON.MeshBuilder.CreateCylinder("sand-shore", {diameter:9.35, height:0.42, tessellation:64}, scene);
    shore.position.y = 0.48; shore.material = sandMat;
    const land = BABYLON.MeshBuilder.CreateCylinder("green-island", {diameter:8.95, height:0.36, tessellation:64}, scene);
    land.position.y = 0.78; land.material = grassMat;
    const water = BABYLON.MeshBuilder.CreateGround("water", {width:200,height:200}, scene);
    water.position.y = -0.78; water.material = waterMat;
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
    const elementColors={Fire:"#e8503a",Water:"#2f8fe0",Nature:"#4caf50",Earth:"#9a6b3f",Air:"#8fd3c8",Electric:"#d6ae16",Ice:"#9cd8f5",Shadow:"#5b3f8c",Light:"#e8cf83",Arcane:"#c04bd6"};
    const owned=Array.isArray(monster)?monster.slice(0,3):(monster?[monster]:[]);
    const dragons=(owned.length?owned:[null]).map((entry,index)=>{
      const species=entry?window.MW?.getData?.()?.species?.[entry.species_id]:null;
      const root=makeDragon(scene,elementColors[species?.el]||"#2f91bd");
      root.metadata={ownedMonster:entry};
      root.position.x=index===1?-2:index===2?2:0;
      root.position.z=index===0?0.45:0.9;
      if(index>0)root.scaling.setAll(0.72);
      return {root,wings:root.getChildMeshes().filter(m=>m.metadata?.wing),phase:index*1.65};
    });
    scene.onPointerObservable.add(pointerInfo=>{
      if(pointerInfo.type!==BABYLON.PointerEventTypes.POINTERPICK||!pointerInfo.pickInfo?.hit)return;
      let node=pointerInfo.pickInfo.pickedMesh;
      while(node&&!node.metadata?.ownedMonster)node=node.parent;
      const selected=node?.metadata?.ownedMonster;
      if(selected){
        const selectedSpecies=window.MW?.getData?.()?.species?.[selected.species_id];
        const selectedName=selectedSpecies?(window.MW?.getLang?.()==="en"?selectedSpecies.en:selectedSpecies.ar):selected.species_id;
        window.MW?.toast?.(selectedName+" · Lv "+selected.level);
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
      dragons.forEach(({root,wings,phase})=>{
        root.position.y=0.12+Math.sin(t*1.8+phase)*0.09;
        root.rotation.y=Math.sin(t*0.42+phase)*0.13;
        wings.forEach(w=>{w.rotation.x=Math.sin(t*3.1+phase)*0.22;});
      });
    });
    const render=()=>{if(!scene.isDisposed)scene.render();};
    engine.runRenderLoop(render);
    const resize=()=>engine.resize();
    const visibility=()=>{if(document.hidden)engine.stopRenderLoop(render);else engine.runRenderLoop(render);};
    window.addEventListener("resize",resize);
    document.addEventListener("visibilitychange",visibility);
    return {engine,scene,dispose(){window.removeEventListener("resize",resize);document.removeEventListener("visibilitychange",visibility);engine.stopRenderLoop(render);scene.dispose();engine.dispose();}};
  };
  window.MWScene3D = {
    async mount(host, monster = null) {
      if (state.scene && state.canvas && host.contains(state.canvas)) return;
      this.dispose();
      const owned=Array.isArray(monster)?monster.slice(0,3):(monster?[monster]:[]);
      const first=owned[0]||null;
      const species=first?window.MW?.getData?.()?.species?.[first.species_id]:null;
      const ar=window.MW?.getLang?.()!=="en";
      const dragonName=species?(ar?species.ar:species.en):(ar?"تنين البداية":"Starter Dragon");
      host.innerHTML='<div class="mw3d-loading">'+(ar?"جاري تجهيز الجزيرة…":"Loading island…")+'</div><canvas class="mw3d-canvas" aria-label="'+(ar?"جزيرة التنانين ثلاثية الأبعاد":"Dragon island 3D")+'"></canvas><div class="mw3d-info"></div><div class="mw3d-hint">'+(ar?"اسحب لتدوير الجزيرة · قرّب بإصبعين · اضغط على تنين":"Drag to rotate · Pinch to zoom · Tap a dragon")+'</div>';
      const info=host.querySelector(".mw3d-info");
      info.textContent=first?dragonName+" · Lv "+first.level+(owned.length>1?(ar?" · +"+(owned.length-1)+" تنين":" · +"+(owned.length-1)+" dragons"):""):(ar?"تنين البداية · ابدأ بجمع التنانين":"Starter Dragon · Hatch your first dragon");
      info.style.cssText="position:absolute;top:10px;right:10px;z-index:2;padding:7px 11px;border-radius:12px;background:#142b3bcc;color:#fff;font-weight:700;font-size:13px";
      const canvas=host.querySelector("canvas");
      try {
        await loadBabylon();
        if(!host.isConnected) return;
        const built=build(canvas,monster); state.engine=built.engine; state.scene=built.scene; state.canvas=canvas; state.frame=built;
        host.querySelector(".mw3d-loading")?.remove();
      } catch(error) {
        host.innerHTML='<div class="card">تعذر تشغيل المشهد ثلاثي الأبعاد. تحقق من اتصال الإنترنت ثم أعد فتح الجزيرة.</div>';
        console.error("MONSTER WORLD 3D:",error);
      }
    },
    dispose() {
      if(state.frame){state.frame.dispose();state.frame=null;}
      state.engine=null;state.scene=null;state.canvas=null;
    }
  };
})();