"use strict";
// Built-in audio is served by this site. Personal files never leave this tab.
const RoundMedia = (() => {
  const songs = [18,19,20,21,23,24,25,33];
  const audioGame = g => songs.includes(g) || g===43;
  let ctx, gain, source, stamp="", generation=0, personal=null;
  let speakTimer, freezeTimer;
  const cache = new Map();
  function unlock(){
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(!Ctx)return;
    if(!ctx){
      ctx=new Ctx();
      gain=ctx.createGain();
      gain.gain.value=.78;
      gain.connect(ctx.destination);
    }
    if(ctx.state==="suspended")ctx.resume().catch(()=>{});
  }
  function stop(){
    ++generation;
    clearTimeout(speakTimer);
    clearTimeout(freezeTimer);
    if(source){try{source.stop()}catch{}source.disconnect();source=null}
    if(personal?.video){
      personal.video.ontimeupdate=null;
      personal.video.pause();
    }
    stamp="";
  }
  function release(){
    stop();
    if(personal?.url)URL.revokeObjectURL(personal.url);
    personal=null;
  }
  function soundError(){
    const hint=$("#audio-error");
    if(hint)hint.textContent="Не удалось включить звук. Нажмите «Воспроизвести» или выберите другой файл.";
  }
  async function load(r){
    if(r.local){
      if(!personal?.buffer || personal.key!==r.key)throw Error();
      return personal.buffer;
    }
    if(!ctx||!r.track)throw Error();
    if(!cache.has(r.track)){
      const buffer=fetch("/"+r.track+".mp3").then(res=>{
        if(!res.ok)throw Error();
        return res.arrayBuffer();
      }).then(data=>ctx.decodeAudioData(data));
      cache.set(r.track,buffer);
      buffer.catch(()=>cache.delete(r.track));
    }
    return cache.get(r.track);
  }
  function backwards(buffer){
    // Keep a long personal track from being reversed in full.
    const length=Math.min(buffer.length,buffer.sampleRate*15);
    const reversed=ctx.createBuffer(buffer.numberOfChannels,length,buffer.sampleRate);
    for(let i=0;i<buffer.numberOfChannels;i++){
      const channel=reversed.getChannelData(i);
      channel.set(buffer.getChannelData(i).subarray(0,length));channel.reverse();
    }
    return reversed;
  }
  const elapsed=()=>Math.max(0,state.timer.duration-(state.timer.end-Date.now()-offset)/1000);
  const pauseStart=()=>Math.min(state.timer.duration-1,Math.max(1,(state.timer.duration-5)*state.round.freeze/100));
  function frozen(){
    const r=state.round;
    if(!r?.freeze || r.phase!=="playing")return false;
    const since=elapsed()-pauseStart();
    return since>=0&&since<5;
  }
  function segment(raw,from,duration,speed=1,loop=false){
    if(!(duration>.02))return;
    if(source){try{source.stop()}catch{}source.disconnect()}
    source=ctx.createBufferSource();
    source.buffer=raw;source.loop=loop;
    source.playbackRate.value=speed;
    source.connect(gain);source.start(0,from%raw.duration);
    source.stop(ctx.currentTime+duration);
  }
  async function play(replay=false){
    const r=state.round,g=state.active,done=r?.phase==="done";
    if(!r || !host || !modal.open || modalMode!=="round")return;
    const expected=r.key+":"+r.phase+":"+state.timer.end;
    if(!replay&&stamp===expected)return;
    stop();stamp=expected;
    const id=generation;
    if(personal?.video && r.local){
      const v=personal.video;
      const slot=$("#media-here");
      if(!slot)return;
      if(!slot.contains(v))slot.replaceChildren(v);
      if(g===35){
        if(!done){v.pause();v.currentTime=personal.cut;return}
        v.currentTime=personal.cut;
      }else if(!done){v.currentTime=replay?0:elapsed()%v.duration}
      else return;
      v.play().catch(()=>{v.controls=true});
      return;
    }
    if(!audioGame(g)||(!r.track&&!r.local))return;
    try{
      const data=await load(r);
      if(id!==generation)return;
      if(ctx.state!=="running")throw Error();
      const hint=$("#audio-error");if(hint)hint.textContent="";
      const at=done||replay?0:elapsed();
      const leftNow=done?data.duration:Math.max(0,(state.timer.end-Date.now()-offset)/1000);
      if(done){
        segment(data,0,Math.min(30,data.duration));
      }else if(g===20){
        // The middle of the phrase is left silent. Resume on the original beat.
        const total=Math.min(data.duration,state.timer.duration);
        const first=total*.4,second=total*.72;
        if(at<first)segment(data,at,Math.min(leftNow,first-at));
        const resume=()=>{if(id===generation)segment(data,Math.max(at,second),Math.min(total-Math.max(at,second),leftNow))};
        if(at<second)speakTimer=setTimeout(resume,(second-at)*1000);
        else resume();
      }else if(g===33){
        const position=elapsed(),a=pauseStart(),b=a+5;
        if(position<a)segment(data,position,a-position,1,true);
        const resume=()=>{if(id===generation)segment(data,Math.max(a,position-5),state.timer.duration-Math.max(b,position),1,true)};
        if(position<b)freezeTimer=setTimeout(resume,(b-position)*1000);
        else resume();
      }else if(g===23){
        const reversed=backwards(data);
        segment(reversed,at,Math.min(leftNow,reversed.duration-at));
      }else if(g===43)segment(data,at*1.35,Math.min(leftNow,data.duration/1.35-at),1.35);
      else if(g===18)segment(data,at,Math.min(6-at,leftNow));
      else segment(data,at,leftNow,1,true);
    }catch{if(generation===id)soundError()}
  }
  async function intro(){
    const video=personal?.video;
    if(!video)throw Error("Заново выберите ролик в следующем раунде.");
    video.currentTime=0;
    video.ontimeupdate=()=>{
      if(video.currentTime>=personal.cut){
        video.ontimeupdate=null;
        video.pause();video.currentTime=personal.cut;
      }
    };
    await video.play();
  }
  function sync(){
    const r=state.round,g=state.active;
    if(personal&&r?.key!==personal.key)release();
    if(!host||!r||!modal.open||modalMode!=="round"||page==="screen"){if(stamp)stop();return}
    if(!r.local && personal)release();
    const slot=$("#media-here");
    if(r.local && slot){
      if(!personal)slot.textContent="Файл остался в другой вкладке. Для нового выбора перейдите к следующему раунду.";
      else if(personal.video)slot.replaceChildren(personal.video);
      else if(personal.image)slot.replaceChildren(personal.image);
    }
    if(r.phase==="playing" || (r.phase==="done"&&[20,23,35,43].includes(g)))play();
    else if(stamp && !stamp.startsWith(r.key+":"+r.phase+":"))stop();
    if(r.phase==="ready"&&r.track&&ctx)load(r).catch(()=>{});
  }
  async function attach(file,key,cut=0){
    if(!file || file.size>120*1024*1024)throw Error("Выберите файл до 120 МБ.");
    const entry={key};
    if(audioGame(state.active)){
      unlock();
      if(!ctx)throw Error("Для звука нужен браузер с Web Audio.");
      try{entry.buffer=await ctx.decodeAudioData(await file.arrayBuffer())}
      catch{throw Error("Аудио не распознано. Попробуйте MP3 или WAV.")}
    }else{
      const video=[2,35].includes(state.active);
      const el=document.createElement(video?"video":"img");
      if(video){
        el.muted=state.active===2;el.loop=state.active===2;el.playsInline=true;
        entry.video=el;
      }else{entry.image=el;el.alt="Картинка для игры"}
      entry.url=URL.createObjectURL(file);
      try{
        await new Promise((ok,no)=>{
          el.onloadedmetadata=el.onload=ok;el.onerror=no;el.src=entry.url;
        });
      }catch{URL.revokeObjectURL(entry.url);throw Error("Браузер не открыл этот файл.")}
      if(video){
        entry.cut=cut>0?Math.max(0,Math.min(el.duration-.15,cut)):el.duration*.55;
        if(state.active===35)el.currentTime=0;
      }
    }
    if(key!==state.round?.key){if(entry.url)URL.revokeObjectURL(entry.url);throw Error("Раунд сменился.")}
    release();personal=entry;
  }
  document.addEventListener("click",event=>{
    if(event.target.closest('[data-do="start"],[data-do="run"],[data-round="audio"],[data-round="next"],[data-round="show"]'))unlock();
  },true);
  document.addEventListener("change",event=>{
    if(event.target.id!=="local-file")return;
    const pending=event.target.files?.[0];
    const label=$("#local-title");
    if(label && pending && ![8,35,43].includes(state.active))label.value=pending.name.replace(/\.[^.]+$/,"").slice(0,150);
  });
  return {sync,stop,release,play,attach,intro,frozen,audioGame,
    audioLength:()=>personal?.buffer?.duration||source?.buffer?.duration||state.timer.duration};
})();
