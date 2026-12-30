"use strict";
const $ = selector => document.querySelector(selector);
const modal = $("#modal"), auth = $("#auth");
const pages = {games:["games","Игры"],players:["people","Участники"],rank:["trophy","Рейтинг"],saved:["heart","Избранное"]};
const types = [["grid","Все игры"],["smile","Смешные"],["glass","За столом"],["music","Музыкальные"],["bolt","Активные"],["stars","Необычные"]];
const read = (key, fallback) => {try{return JSON.parse(localStorage.getItem(key)) ?? fallback}catch{return fallback}};
const save = (key, value) => {try{localStorage.setItem(key,JSON.stringify(value))}catch{}};
let favorites = new Set(read("sneg-fav",[]));
let token = read("sneg-session",""), host = false, offset = 0;
let state = {rev:-1, players:[], active:null, played:[], history:[]}, games = [], byId = {};
let page = "games", category = 0, pendingAuth, noticeTimeout, ready = false, writing = false, polling = false;
let hints=null, queue=Promise.resolve(), protectedSite=false;
const guestView = () => protectedSite && !host;
const esc = s => String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const plural = (n, one, few, many) => n%100>=11 && n%100<=14 ? many : n%10===1 ? one : n%10>=2 && n%10<=4 ? few : many;
const persons = n => n+" "+plural(n,"участник","участника","участников");
const points = n => n+" "+plural(Math.abs(n),"балл","балла","баллов");
const signed = n => n>0 ? "+"+n : String(n);
const player = id => state.players.find(p=>p.id===id);
const normalize = s => s.toLowerCase().replaceAll("ё","е").trim();
const closeButton = `<button type="button" class="close" data-do="close" aria-label="Закрыть">${icon('x')}</button>`;
function toast(message){
  clearTimeout(noticeTimeout);
  $("#toast").textContent=message;
  $("#toast").hidden=false;
  noticeTimeout=setTimeout(()=>$("#toast").hidden=true,3200);
}
function report(msg){
  const area=modal.open && modal.querySelector(".error");
  if(area) {area.textContent=msg;area.scrollIntoView({block:"nearest"})}
  else toast(msg);
}
async function request(path,data){
  const headers={};
  if(page==="screen") headers["X-Screen"]="1";
  else if(token && !protectedSite) headers.Authorization="Bearer "+token;
  if(data) headers["Content-Type"]="application/json";
  let res;
  try{
    res=await fetch(path,{headers,method:data?"POST":"GET",body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(9000)});
  }catch{throw Error("Нет связи с сервером. Проверьте подключение и счёт перед повтором.")}
  const result=await res.json();
  if(!res.ok){
    if(res.status===401 && result.login){location.reload()}
    if(res.status===401 && !protectedSite){token="";save("sneg-session","");host=false}
    const err=Error(result.error || "Ошибка сервера.");err.status=res.status;throw err;
  }
  return result;
}
function accept(response,force=false){
  $("#offline").hidden=true;
  const {state:next,now}=response;
  if(next.rev<state.rev)return;
  offset=now-Date.now();
  if(next.rev===state.rev && host===response.host && next.round?.phase===state.round?.phase && !force)return;
  const oldHost=host;
  if(next.round?.key!==state.round?.key)RoundMedia.release();
  state=next;
  protectedSite=!!response.protected;
  host=response.host;
  if(oldHost && !host){RoundMedia.release();if(modal.open)modal.close()}
  if(!host)hints=null;
  if(ready){
    render();
    if(modal.open) refreshModal();
  }
}
async function poll(){
  if(!ready||writing||polling||auth.open)return;
  polling=true;
  const session=token, source=page;
  try{
    const reply=await request("/api/state");
    if(!writing && token===session && page===source && !auth.open)accept(reply);
  }catch{$("#offline").hidden=false}
  finally{polling=false}
}
function asHost(){
  if(host)return Promise.resolve(true);
  if(auth.open)return Promise.resolve(false);
  $("#loginForm").reset();$("#auth .error").textContent="";
  auth.showModal();
  return new Promise(resolve=>{pendingAuth=resolve});
}
auth.addEventListener("close",()=>{if(pendingAuth)pendingAuth(false);pendingAuth=null});
$("#loginForm").onsubmit=async e=>{
  e.preventDefault();
  const btn=e.target.querySelector("[type=submit]");
  btn.disabled=true;
  try{
    const r=await request("/api/login",{code:e.target.elements.code.value.trim()});
    if(!auth.open)return;
    if(r.token){token=r.token;save("sneg-session",token)}
    auth.close();e.target.reset();accept(r,true);
    if(pendingAuth)pendingAuth(true);pendingAuth=null;
  }catch(err){$("#auth .error").textContent=err.message}
  finally{btn.disabled=false}
};
function act(op,params={}){
  if(writing && op!=="score")return Promise.resolve(false);
  queue=queue.then(()=>applyAction(op,params),()=>applyAction(op,params));
  return queue;
}
async function applyAction(op,params){
  if(!(await asHost()))return false;
  writing=true;
  try{
    const r=await request("/api/action",{op,rev:state.rev,...params});
    accept(r);return true;
  }catch(err){
    if(err.status===409||err.status===401){
      try{accept(await request("/api/state"),true)}catch{}
    }
    report(err.message);return false;
  }finally{writing=false}
}
function getPage(){
  const target=location.hash.slice(1);
  return Object.hasOwn(pages,target)||target==="screen"?target:"games";
}
function navigate(){
  if(!ready)return;
  if(modal.open)modal.close();if(auth.open)auth.close();
  page=getPage();
  document.body.classList.toggle("tv",page==="screen");
  document.title=page==="games"?"Снегопати — Новогодние игры":(pages[page]?.[1]||"Табло")+" · Снегопати";
  render();window.scrollTo(0,0);
  poll();
}
function render(){
  const catalog=page==="games";
  document.body.classList.toggle("guest",guestView());
  $("#top").hidden=page==="screen";
  $("#catalog").hidden=!catalog;$("#other").hidden=catalog;
  $("#nav").innerHTML=Object.entries(pages).map(([name,[ic,title]])=>`<a href="#${name}" ${page===name?'aria-current="page"':''}>${icon(ic)}${title}</a>`).join("");
  if(catalog){
    $("#stats").innerHTML=`<span>${icon("games")}${games.length} игр</span><b></b><span>${icon("people")}${persons(state.players.length)}</span><b></b><span>${icon("done")}${state.played.length} сыграно</span>`;
    $("#current").innerHTML=current();
    renderGrid();
  }else if(page==="saved"){
    $("#other").innerHTML=heading("Избранное","Ваши игры на этом устройстве")+
      (favorites.size?`<div class="grid">${games.filter(g=>favorites.has(g.id)).map(card).join("")}</div>`:
        empty("heart","Здесь пока нет игр","Нажмите на сердечко на обложке игры, чтобы добавить её в избранное.",'<a href="#games" class="btn primary">Выбрать игры</a>'));
  }else if(page==="players"){
    if(guestView())$("#other").innerHTML=heading("Участники",persons(state.players.length),screenLink())+current()+rankings(true);
    else $("#other").innerHTML=heading("Участники",persons(state.players.length),addButton()) + current() +
      (state.players.length ? `<section class="panel">${scoreRows(true)}</section>${historyMarkup()}` :
      empty("people","Добавьте первых участников","Можно ввести сразу всю компанию через запятую.",addButton()));
  }else if(page==="rank"){
    $("#other").innerHTML=heading("Рейтинг","Общий счёт за весь вечер",screenLink())+current()+rankings(false);
  }else if(page==="screen"){
    renderScreen();
  }
  tick();
}
function current(){
  const g=byId[state.active];if(!g)return "";
  return `<button class="current" data-do="game" data-id="${g.id}"><span class="pulse"></span><span class="current-title">Сейчас играем <strong>${esc(g.title)}</strong></span><strong class="timer"></strong>${icon('right')}</button>`;
}
function filtered(){
  const q=normalize($("#query").value);
  return games.filter(g=>(!category||g.cat===category)&&normalize(g.title+" "+(g.alias||"")).includes(q));
}
function renderGrid(){
  $("#filters").innerHTML=types.map(([ic,text],i)=>`<button data-do="type" data-id="${i}" aria-pressed="${category===i}">${icon(ic,18)}${text}</button>`).join("");
  const list=filtered();
  $("#grid").innerHTML=list.length?list.map(card).join(""):empty("search","Игры не найдены","Попробуйте другое название или категорию.",'<button class="btn muted" data-do="clear">Сбросить фильтры</button>');
  $('[data-do="random"]').disabled=!list.length;
}
function art(g){
  const n=games.indexOf(g),pos=n%9;
  return `<span class="art" style="--sheet:url('/${'abcde'[Math.floor(n/9)]}.webp');--x:${[1,50,99][pos%3]}%;--y:${[1,50,99][Math.floor(pos/3)]}%"></span>`;
}
function favorite(g){
  const on=favorites.has(g.id);
  return `<button class="favorite" aria-label="${on?'Убрать из избранного':'В избранное'} · ${esc(g.title)}" aria-pressed="${on}" data-do="favorite" data-id="${g.id}">${icon("heart",19)}</button>`;
}
const meta = g => `<span class="meta"><span>${icon("clock",16)}${g.minutes} мин</span><span>${icon("people",17)}от ${g.min} чел.</span></span>`;
function card(g){
  const status=state.active===g.id?"Идёт игра":state.played.includes(g.id)?"Сыграно":"";
  return `<article class="card">
    <button class="card-btn" data-do="game" data-id="${g.id}">
      <span class="cover">${art(g)}${status?'<span class="badge">'+icon(state.active===g.id?'play':'check',14)+status+'</span>':''}</span>
      <span class="card-body"><strong>${esc(g.title)}</strong>${meta(g)}${icon("right",19)}</span>
    </button>${favorite(g)}</article>`;
}
function randomGame(){
  const matching=filtered();
  const list=matching.filter(g=>!state.played.includes(g.id)&&state.active!==g.id);
  const pool=list.length?list:matching;
  if(pool.length)openGame(pool[Math.floor(Math.random()*pool.length)].id);
}
function heading(title,sub,extra=""){
  return `<div class="heading"><div><h1>${title}</h1><p>${sub}</p></div>${extra}</div>`;
}
function empty(ic,title,text,action=""){
  return `<div class="empty"><div class="emblem">${icon(ic,32)}</div><h2>${title}</h2><p>${text}</p>${action}</div>`;
}
function addButton(){return `<button class="btn primary" data-do="add">${icon("userplus")}Добавить участника</button>`}
function screenLink(){return `<a class="btn muted" href="#screen" target="_blank" rel="noopener">${icon("screen")}Открыть табло</a>`}
const avatar = p => `<span class="avatar" style="--h:${parseInt(p.id.slice(0,4),16)%360}">${esc(Array.from(p.name)[0].toUpperCase())}</span>`;
function scoreRows(editable=false){
  return state.players.map(p=>`<div class="person">${avatar(p)}<strong class="name">${esc(p.name)}</strong>
    <div class="adjust">
      <button title="−1" aria-label="Вычесть балл, ${esc(p.name)}" data-do="minus" data-id="${p.id}">${icon("minus",18)}</button>
      <button class="score" data-do="score" data-id="${p.id}" title="Изменить счёт на любую сумму" aria-label="Изменить счёт, ${esc(p.name)}, ${points(p.score)}">${p.score}</button>
      <button title="+1" aria-label="Добавить балл, ${esc(p.name)}" data-do="plus" data-id="${p.id}">${icon("plus",18)}</button>
    </div>
    ${editable?`<button class="edit" aria-label="Изменить участника ${esc(p.name)}" data-do="edit" data-id="${p.id}">${icon("edit",17)}</button>`:""}
    </div>`).join("");
}
function historyMarkup(){
  if(!host||!state.history.length)return "";
  return `<section class="panel history"><h2>${icon("history")}История баллов</h2>${state.history.map(h=>{
    const time=new Date(h.at).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"});
    return `<div class="person"><div class="name"><strong>${esc(player(h.player)?.name||"")}</strong><small>${time} · ${esc(byId[h.game]?.title||"Вне игры")}</small></div><b class="delta">${signed(h.delta)}</b><button data-do="undo" data-id="${h.id}" class="link">${icon("undo",16)}Отменить</button></div>`
  }).join("")}</section>`;
}
function rankings(tv){
  const rows=[...state.players].sort((a,b)=>b.score-a.score);
  if(!rows.length)return empty("trophy","Табло ждёт игроков",(tv||guestView())?"Ведущий добавит участников на своём устройстве.":"Добавьте участников и начисляйте баллы за конкурсы.",(tv||guestView())?"":addButton());
  let place=0;
  return `<section class="panel ranking">${rows.map((p,i)=>{
    if(!i||p.score!==rows[i-1].score)place=i+1;
    return `<div class="person place${p.score>0?place:0}"><span class="place">${place}</span>${avatar(p)}<strong class="name">${esc(p.name)}</strong>${place===1&&p.score>0?icon("trophy",23):""}<strong class="result">${p.score}</strong><span class="unit">${plural(Math.abs(p.score),"балл","балла","баллов")}</span></div>`;
  }).join("")}</section>`;
}
function renderScreen(){
  const g=byId[state.active];
  $("#other").innerHTML=`<div class="tv-bar"><a class="brand" href="#games"><img alt="" src="/snow.svg" width="38">Снегопати</a><span>Сыграно ${state.played.length} из ${games.length}</span><button data-do="expand" class="gear" title="Полный экран" aria-label="Полный экран">${icon("expand")}</button></div>
    <div class="tv-board ${g?'withgame':''}"><div class="tv-game">${g?`<div class="r-tv-heading"><h1>${esc(g.title)}</h1><strong class="timer"></strong></div>${RoundUI.stage(false)}`:'<h1>Новогодние игры</h1>'}</div>
    <div><h2>${icon("trophy",29)} Таблица лидеров</h2>${rankings(true)}</div></div>`;
  RoundUI.mount();
}


let modalMode="", contextId=null, returnGame=null;
function show(mode,content,id=null){
  if(mode!=="round")RoundMedia.stop();
  modalMode=mode;contextId=id;
  modal.className="dialog-"+mode;
  modal.innerHTML=closeButton+content;
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
  modal.querySelector('[autofocus]')?.focus({preventScroll:true});
  tick();
}
function standard(title,contents){
  return `<h2 id="modal-title">${esc(title)}</h2>${contents}<p class="error" role="alert"></p>`;
}
function hintsFor(g){
  if(guestView())return "";
  if(!host || !hints)return `<button class="link" data-do="hints" data-id="${g.id}">Подсказки ведущему ${icon('down',18)}</button>`;
  return `<details class="hints"><summary>Подсказки ведущему${icon('down',18)}</summary>
    ${hints[g.id].map(t=>`<p>${esc(t)}</p>`).join("")}</details>`;
}
function rules(g){
  return `<p class="intro">${esc(g.about)}</p><h3>Что понадобится</h3><p>${esc(g.need)}</p>
    <h3>Как играть</h3><ol>${g.steps.map(step=>`<li>${esc(step)}</li>`).join("")}</ol>
    <div class="award"><h3>${icon("trophy",19)}Как начислять баллы</h3><p>${esc(g.score)}</p></div>
    <div class="hintslot">${hintsFor(g)}</div>`;
}
function openGame(id){
  const g=byId[id];if(!g)return;
  returnGame=null;
  if(state.active===id){openRound(g);return}
  show("game",`<div class="game-top"><div class="thumb">${art(g)}</div><div><span class="kicker">${types[g.cat][1]}</span><h2 id="modal-title">${esc(g.title)}</h2>${meta(g)}</div></div>
    <div class="inside-round"><b>${icon("play",13)} Игровой раунд</b>${esc(RoundUI.guide[g.id])}</div>
    ${rules(g)}<div class="foot"><div class="error" role="alert"></div>${guestView()?screenLink():state.active?
    `<button class="btn muted full" data-do="game" data-id="${state.active}">К текущей игре ${icon("arrow")}</button>`:
    `<button data-do="start" data-id="${id}" class="btn primary full">${icon("play",17)}${state.played.includes(id)?"Сыграть ещё раз":"Начать игру"}</button>`}</div>`,id);
}
function left(){
  const t=state.timer;
  return !t?0:Math.ceil(Math.max(0,t.end?t.end-Date.now()-offset:t.left)/1000);
}
const fmt = n => `${String(Math.floor(n/60)).padStart(2,"0")}:${String(n%60).padStart(2,"0")}`;
function tick(){
  if(!state.timer)return;
  const n=left();
  RoundUI.tick();
  document.querySelectorAll(".timer").forEach(el=>{
    el.textContent=n?fmt(n):"Время!";
    el.classList.toggle("end",!n);
  });
}
function controls(){
  if(!host)return `<div class="timer-panel"><strong class="timer"></strong>${protectedSite?"":'<button class="btn muted" data-do="join">Я ведущий</button>'}</div>`;
  const r=state.round,live=r.phase==="playing",done=r.phase==="done";
  const choose=(state.active===36&&r.cell===undefined)||(state.active===11&&!r.kind);
  return `<div class="timer-panel">
    <strong class="timer"></strong>
    ${done?'<span class="kicker">Раунд окончен</span>':`<button class="btn ${live?"muted":"primary"}" data-do="${live?'pause':'run'}" ${choose?'disabled':''}>${live?icon("pause",16)+"Пауза":icon("play",16)+(r.phase==="paused"?"Продолжить":"Старт")}</button>`}
    <button class="gear" data-do="rewind" title="Повторить задание" aria-label="Повторить задание">${icon("reset",19)}</button>
    <button class="gear" data-do="duration" title="Изменить время" aria-label="Изменить время">${icon("edit",17)}</button>
  </div>`;
}
function openRound(g){
  show("round",`<span class="kicker">Сейчас играем</span><h2 id="modal-title">${esc(g.title)}</h2>
  <div id="clockControls">${controls()}</div>
  <div id="interactive">${RoundUI.stage(host)}</div>
  <details class="round-rules"><summary>Правила игры ${icon('down',18)}</summary>${rules(g)}</details>
  ${host?`<div class="row"><h3>Баллы</h3><button data-do="add" class="link">${icon('userplus',18)}Добавить</button></div>
  <div id="round-list">${roundRows()}</div>
  <div class="foot"><div class="error" role="alert"></div><div class="actions"><button data-do="cancel" class="btn muted">Отменить игру</button><button data-do="finish" class="btn primary">${icon("check",18)}Завершить</button></div></div>`:screenLink()}`,g.id);
  RoundUI.mount();
}
modal.addEventListener("close",()=>{if(!modal.open)RoundMedia.stop()});
function roundRows(){
  return state.players.length?
  `<p class="note">Нажмите на счёт, чтобы изменить его на любое число.</p>${scoreRows()}`:
  '<p>Пока нет участников. Добавьте их, чтобы начислять баллы.</p>';
}
function refreshModal(){
  if(modalMode==="round"){
    if(state.active!==contextId){modal.close();return}
    const y=modal.scrollTop;
    $("#clockControls").innerHTML=controls();
    if(!!$("#round-list")!==host){openRound(byId[contextId]);return}
    if(host)$("#round-list").innerHTML=roundRows();
    RoundUI.update();
    modal.scrollTop=y;tick();
  }else if(modalMode==="game")openGame(contextId);
  else if(modalMode==="settings")settings();
  else if(["score","edit","remove"].includes(modalMode)&&!player(contextId))modal.close();
}
function form(title,body,button,mode,id){
  const back=returnGame?'<button class="btn muted" type="button" data-do="return">Назад</button>':"";
  show(mode,`<form id="action-form"><h2 id="modal-title">${esc(title)}</h2>${body}<div class="error" role="alert"></div><div class="actions">${back}<button type="submit" class="btn primary">${button}</button></div></form>`,id);
}
function goBack(){
  if(returnGame && state.active===returnGame)openGame(returnGame);
  else modal.close();
  returnGame=null;
}
function settings(){
  if(protectedSite){
    const who=host?"Вы вошли как ведущий. Вы можете управлять играми и менять счёт.":"Вы вошли как гость. Можно смотреть правила и результаты.";
    const manage=host?
      '<h3>Новая вечеринка</h3><p>Обнулить баллы, историю и сыгранные игры. Имена можно оставить.</p><button class="btn muted full" data-do="reset">Начать заново</button>':
      '<button class="btn primary full" data-do="login">Войти как ведущий</button>';
    show("settings",standard("Настройки",`<p>${who}</p>
      ${manage}
      <h3>Табло для гостей</h3><p>На другом устройстве откройте ссылку и введите только гостевой код.</p>
      <input class="url" aria-label="Адрес табло" readonly value="${esc(location.origin + '/#screen')}">
      ${screenLink()}
      <h3>Завершить сеанс</h3><p>Выход закроет доступ во всех вкладках этого браузера.</p>
      <button class="btn muted full" data-do="logout">Выйти</button>`));
    return;
  }
  show("settings",standard("Настройки",`<p>${host?"Вы вошли как ведущий. Ваши изменения сохраняются на сервере.":"Игры и рейтинг доступны всем. Для управления вечеринкой нужен код ведущего."}</p>
  <button class="btn ${host?'muted':'primary'} full" data-do="${host?'logout':'login'}">${icon("key",17)}${host?'Выйти из режима ведущего':'Войти как ведущий'}</button>
  <h3>Табло для гостей</h3><p>Откройте этот адрес на телевизоре или другом устройстве в вашей сети.</p>
  <input class="url" aria-label="Адрес табло" readonly value="${esc(location.origin + location.pathname+'#screen')}">
  ${screenLink()}
  <h3>Новая вечеринка</h3><p>Обнулить баллы, историю и сыгранные игры. Список участников можно оставить.</p>
  <button class="btn muted full" data-do="reset">${icon('reset',17)}Начать заново</button>`));
}
function scoreForm(id){
  const p=player(id);if(!p)return;
  form("Изменить счёт",`<p>${esc(p.name)} · сейчас ${points(p.score)}</p>
    <div class="presets">${[-5,-1,1,3,5,10].map(n=>`<button type="button" data-do="preset" data-id="${n}">${signed(n)}</button>`).join("")}</div>
    <label class="field">Сколько прибавить или вычесть<input type="number" name="delta" min="-9999" max="9999" step="1" value="1" required autofocus></label>
    <p class="note">Для вычитания введите число со знаком минус.</p>`,"Применить","score",id);
  modal.querySelector("input").select();
}
function editForm(id){
  const p=player(id);if(!p)return;
  form("Изменить участника",`<label class="field">Имя<input name="name" maxlength="32" required value="${esc(p.name)}" autofocus></label>
    <button type="button" class="link danger" data-do="remove" data-id="${id}">Удалить участника</button>`,"Сохранить","edit",id);
}
modal.addEventListener("submit",async e=>{
  e.preventDefault();
  const data=Object.fromEntries(new FormData(e.target)),id=contextId;
  let ok=false;
  switch(modalMode){
    case "add":{
      const names=data.names.split(/[,\n;]+/).map(x=>x.trim()).filter(Boolean);
      if(!names.length){report("Введите хотя бы одно имя.");return}
      ok=await act("add",{names});
      if(ok)toast("Добавлено: "+names.length);
      break;
    }
    case "edit":ok=await act("rename",{player:id,name:data.name});break;
    case "score":ok=await act("score",{player:id,delta:Number(data.delta),game:returnGame||state.active});break;
    case "duration":ok=await act("timer",{action:"reset",game:id,duration:Number(data.duration)});break;
    case "reset":ok=await act("reset",{clear:data.clear==="on",confirm:true});break;
    case "remove":ok=await act("remove",{player:id});break;
  }
  if(ok)goBack();
});
document.addEventListener("click", async e=>{
  const b=e.target.closest("[data-do]");
  if(!b||b.disabled||!ready)return;
  const action=b.dataset.do,id=b.dataset.id,n=Number(id);
  switch(action){
    case "close":modal.close();break;
    case "noauth":auth.close();break;
    case "join":if(await asHost())openGame(state.active);break;
    case "login":if(await asHost())settings();break;
    case "logout":
      if(protectedSite){
        try{await request("/api/logout",{});location.reload()}
        catch(error){report(error.message)}
        break;
      }
      token="";save("sneg-session","");host=false;hints=null;state.history=[];modal.close();render();toast("Вы вышли из режима ведущего");break;
    case "hints":
      if(await asHost()){
        try{
          hints=await request("/api/hints");
          const slot=modal.querySelector(".hintslot");
          if(slot&&contextId===n&&host){
            slot.innerHTML=hintsFor(byId[n]);
            slot.querySelector("details").open=true;
            slot.scrollIntoView({block:"center"});
          }
        }catch(error){report(error.message)}
      }
      break;
    case "settings":settings();break;
    case "type":category=n;renderGrid();break;
    case "clear":category=0;$("#query").value="";renderGrid();break;
    case "game":openGame(n);break;
    case "favorite":
      if(favorites.has(n))favorites.delete(n);else favorites.add(n);
      save("sneg-fav",[...favorites]);
      if(page==="saved")render();else b.outerHTML=favorite(byId[n]);
      break;
    case "random":randomGame();break;
    case "start":
      if(await act("start",{game:n}) && modal.open && modalMode!=="round")openGame(n);
      break;
    case "finish":
      if(await act("finish",{game:contextId})){modal.close();toast("Игра завершена. Баллы сохранены.");}
      break;
    case "cancel":
      if(confirm("Остановить игру без отметки «Сыграно»? Все начисленные баллы сохранятся."))await act("cancel",{game:contextId});
      break;
    case "run":case "pause":case "rewind":
      await act("timer",{game:contextId,action:action==="rewind"?"reset":action,duration:state.timer?.duration});break;
    case "duration":
      returnGame=contextId;
      form("Таймер раунда",`<label class="field">Время в секундах<input name="duration" type="number" min="1" max="3600" value="${state.timer.duration}" autofocus required></label><p class="note">Таймер остановится и вернётся к новому значению.</p>`,"Установить","duration",returnGame);break;
    case "add":case "edit":case "score":{
      const game=modal.open&&modalMode==="round"?contextId:null;
      if(!(await asHost()))break;
      returnGame=game;
      if(action==="edit")editForm(id);
      if(action==="score")scoreForm(id);
      if(action==="add")form("Добавить участников",`<label class="field">Имя или список имён<textarea name="names" rows="3" placeholder="Например, Илья, Даша, Саша" required autofocus maxlength="3400"></textarea></label><p class="note">Разделите имена запятыми или впишите каждое с новой строки.</p>`,"Добавить","add");
      break;
    }
    case "preset":modal.querySelector("input").value=id;break;
    case "return":goBack();break;
    case "plus":case "minus":
      await act("score",{player:id,delta:action==="plus"?1:-1,game:state.active});break;
    case "undo":if(await act("undo",{entry:id}))toast("Изменение отменено");break;
    case "remove":
      form("Удалить участника?",`<p>Из списка исчезнет ${esc(player(id).name)}. Счёт и история этого участника будут удалены безвозвратно.</p>`,"Удалить","remove",id);break;
    case "reset":
      if(await asHost()){
        returnGame=null;
        form("Начать заново?",'<p>Баллы, история и отметки об играх будут удалены безвозвратно. Текущая игра остановится.</p><label class="check"><input type="checkbox" name="clear">Удалить и всех участников</label>',"Обнулить результаты","reset");
      }break;
    case "expand":
      try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
      catch{toast("Откройте полный экран в меню браузера.")}break;
  }
});
for(const dlg of [modal,auth]){
  dlg.addEventListener("click",e=>{
    if(e.target!==dlg)return;
    const r=dlg.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close();
  });
}
$("#query").addEventListener("input",renderGrid);
window.addEventListener("hashchange",navigate);
window.addEventListener("storage",e=>{
  if(e.key==="sneg-fav"){favorites=new Set(read("sneg-fav",[]));render()}
  if(!protectedSite && e.key==="sneg-session"){token=read("sneg-session","");poll()}
});
document.addEventListener("visibilitychange",()=>{if(!document.hidden)poll()});
async function init(){
  page=getPage();
  try{
    games=await request("/games.json");
    byId=Object.fromEntries(games.map(g=>[g.id,g]));
    accept(await request("/api/state"));
    ready=true;navigate();
    setInterval(tick,250);
    setInterval(()=>{if(!document.hidden)poll()},1000);
  }catch(err){
    console.error(err);
    $("#offline").hidden=false;
    setTimeout(init,3500);
  }
}
init();

