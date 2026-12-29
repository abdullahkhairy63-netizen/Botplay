// MONSTER WORLD client-only sound and elemental impact effects.
// All tones are synthesized locally; no external audio assets or requests.
(() => {
  const frequencies={Fire:196,Water:392,Nature:294,Earth:130,Air:523,Electric:784,Ice:659,Shadow:110,Light:880,Arcane:494};
  const colors={Fire:"#f06432",Water:"#35a9e8",Nature:"#58b85b",Earth:"#a77a4e",Air:"#a8e8dc",Electric:"#f2d34b",Ice:"#a6e6ff",Shadow:"#7654a8",Light:"#fff0a8",Arcane:"#c65bd8"};
  let enabled=localStorage.getItem("mw_sound")!=="off",masterVolume=Math.max(0,Math.min(1,Number(localStorage.getItem("mw_volume")??"0.65"))),ctx=null;
  const AudioCtx=window.AudioContext||window.webkitAudioContext;
  function context(){if(!AudioCtx)return null;if(!ctx)ctx=new AudioCtx();if(ctx.state==="suspended")ctx.resume().catch(()=>{});return ctx}
  function tone(freq,start,duration,type="sine",volume=.045,slide=0){
    const c=context();if(!c)return;
    const osc=c.createOscillator(),gain=c.createGain(),filter=c.createBiquadFilter();
    osc.type=type;osc.frequency.setValueAtTime(freq,start);if(slide)osc.frequency.exponentialRampToValueAtTime(Math.max(35,freq+slide),start+duration);
    filter.type="lowpass";filter.frequency.setValueAtTime(2600,start);
    gain.gain.setValueAtTime(.0001,start);gain.gain.exponentialRampToValueAtTime(Math.max(.0001,volume*masterVolume),start+.012);gain.gain.exponentialRampToValueAtTime(.0001,start+duration);
    osc.connect(filter);filter.connect(gain);gain.connect(c.destination);osc.start(start);osc.stop(start+duration+.025);
  }
  function play(kind="tap",elements=[]){
    if(!enabled)return;
    const c=context();if(!c)return;
    const now=c.currentTime,els=[...new Set((elements||[]).filter(Boolean))].slice(0,2);
    if(kind==="impact"&&els.length){els.forEach((el,i)=>tone(frequencies[el]||330,now+i*.025,.19,i?"triangle":"sawtooth",.055, -65));tone(90,now,.14,"sine",.035,-35);return}
    if(kind==="attack"){tone(220,now,.12,"triangle",.035,170);return}
    if(kind==="support"){tone(440,now,.15,"sine",.035,220);tone(660,now+.07,.19,"sine",.025,120);return}
    const patterns={tap:[[420,0,.045]],feed:[[330,0,.08],[495,.06,.09]],coin:[[660,0,.08],[880,.07,.12]],hatch:[[260,0,.12],[390,.11,.13],[590,.23,.2]],breed:[[294,0,.1],[392,.1,.12],[587,.2,.18]],magic:[[523,0,.1],[698,.1,.16]],start:[[180,0,.12],[260,.1,.14]],victory:[[392,0,.13],[523,.12,.15],[659,.25,.2],[784,.38,.25]],defeat:[[330,0,.14],[247,.13,.17],[165,.29,.25]]};
    (patterns[kind]||patterns.tap).forEach(([f,delay,dur])=>tone(f,now+delay,dur,"triangle",.04,kind==="defeat"?-20:0));
  }
  function impact(elements=[]){
    const host=document.querySelector("#v");if(!host)return;
    const chosen=[...new Set((elements||[]).filter(Boolean))].slice(0,2);
    const c1=colors[chosen[0]]||"#f5d36a",c2=colors[chosen[1]]||c1;
    const flash=document.createElement("div");flash.className="mw-impact";
    flash.style.background="radial-gradient(circle at 28% 45%, "+c1+"88, transparent 48%),radial-gradient(circle at 72% 55%, "+c2+"88, transparent 48%)";
    host.appendChild(flash);setTimeout(()=>flash.remove(),520);
  }
  function syncButton(){const b=document.querySelector("#sound");if(b){b.textContent=enabled?"🔊":"🔇";b.setAttribute("aria-pressed",String(enabled));b.setAttribute("aria-label",enabled?"Mute game sounds":"Enable game sounds");b.title=enabled?"Sound on":"Sound off"}const slider=document.querySelector("#sound-volume");if(slider)slider.value=String(Math.round(masterVolume*100));const value=document.querySelector("#sound-volume-value");if(value)value.textContent=Math.round(masterVolume*100)+"%"}
  function setVolume(value){masterVolume=Math.max(0,Math.min(1,Number(value)/100));localStorage.setItem("mw_volume",String(masterVolume));syncButton()}
  function toggle(){enabled=!enabled;localStorage.setItem("mw_sound",enabled?"on":"off");syncButton();if(enabled)play("tap")}
  document.addEventListener("DOMContentLoaded",syncButton);document.addEventListener("pointerdown",()=>{if(enabled)context()},{once:true,passive:true});syncButton();
  window.MWFX={play,impact,toggle,syncButton,setVolume,getVolume:()=>Math.round(masterVolume*100),isEnabled:()=>enabled};
})();
