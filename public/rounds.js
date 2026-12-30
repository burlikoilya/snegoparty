"use strict";
const RoundUI=(()=>{
  let nextPoll=0,localChoice=null,lastKey="",ink=[],dirty=false,inkVersion=0,penDown=false;
  const btn=(cmd,text,value="",style="muted",disabled=false)=>
    `<button type="button" class="btn ${style}" data-round="${cmd}" data-value="${esc(value)}" ${disabled?"disabled":""}>${text}</button>`;
  const note=text=>`<p class="play-note">${text}</p>`;
  const row=html=>`<div class="play-row">${html}</div>`;
  const name=id=>esc(player(id)?.name||"Игрок");
  const dynamic=(id,initial="")=>`<strong class="big-cue" id="${id}">${initial}</strong>`;
  const list=(label,items)=>`<div class="r-line"><small>${label}</small><b>${items}</b></div>`;
  const respond=(action,params={})=>act("round",{game:state.active,key:state.round.key,action,...params});
  const running=()=>state.round?.phase==="playing";
  const getSeconds=()=>Math.max(0,state.timer.duration-(state.timer.end?Math.max(0,state.timer.end-Date.now()-offset):state.timer.left)/1000);
  const playerPicker=(id,preferred)=>`<select aria-label="Участник" id="${id}">${state.players.map(p=>`<option value="${p.id}" ${p.id===preferred?"selected":""}>${esc(p.name)}</option>`).join("")}</select>`;
  const field=(id,label,type="text",attrs="")=>`<label class="r-field">${label}<input type="${type}" id="${id}" maxlength="150" ${attrs}></label>`;
  const guide={
    1:"Первый игрок смотрит секрет. Передавайте сценку по цепочке без слов.",
    2:"Озвучьте героев в трёх сценах. Сюжет меняется автоматически.",
    3:"Покажите актёру секрет на телефоне. Остальные угадывают по походке.",
    4:"Прочитайте срочную новость и вплетите в неё три случайных слова.",
    5:"Покажите художнику задание. После старта рисуйте пальцем на экране.",
    6:"Один игрок смешит, второй держит серьёзное лицо. Нажмите кнопку при первом смешке.",
    7:"Рекламируйте предмет в заданном стиле. Зрители выбирают лучший ролик.",
    8:"Добавьте фото друга или угадайте спрятанный предмет по фрагменту.",
    9:"Покажите роль всем, кроме того, кто угадывает. На вопросы отвечайте «да» или «нет».",
    10:"Читайте фразу и отмечайте каждую поднятую руку. Ровно одна рука приносит балл.",
    11:"Выберите правду или действие. Задание откроется после старта.",
    12:"Найдите выдумку в трёх фактах. Можно добавить свои факты до старта.",
    13:"Выберите тайный прогноз и посчитайте голоса гостей.",
    14:"Добавьте гостей, раздайте миссии по одному и включите общий отсчёт.",
    15:"Предскажите будущее по карточке или добавьте записку от гостя.",
    16:"Засчитывайте только быстрые ответы не по теме. Пять ответов за ход.",
    17:"За каждое нарушение отмечайте того, кто его первым заметил.",
    18:"Слушайте шесть секунд. Ответьте вслух или выберите название.",
    19:"Подключите наушники исполнителю. Он напевает тему, зал угадывает.",
    20:"Продолжите мелодию, когда музыка стихнет. Попадите в такт, когда она вернётся.",
    21:"Танцор смотрит секрет, зал угадывает стиль под музыку.",
    22:"Угадайте название песни. Подсказка откроет четыре варианта и снизит награду до одного балла.",
    23:"Угадайте запись задом наперёд. После ответа прозвучит обычная версия.",
    24:"Сыграйте концерт под музыку с неожиданным условием.",
    25:"Каждые несколько секунд на экране будет новое движение. Повторяйте все вместе!",
    26:"Отмечайте число сбитых кеглей после каждого броска. Страйк даёт бонус.",
    27:"Соберите пирамиду и верните стаканы в стопку. Нажмите «Финиш» и сравните время.",
    28:"Жеребьёвка разделит гостей на команды. Создайте костюм по теме.",
    29:"Пять бросков. Отмечайте попадания и промахи по очереди.",
    30:"Сохраните свой шарик или бумажный хвост. Остановите дуэль при первой потере.",
    31:"На счёт три положите печенье на лоб. Нажмите «Финиш», как только оно коснётся губ.",
    32:"Рулетка выберет часть тела и цвет. Дайте паре пять команд.",
    33:"Танцуйте под музыку. При внезапной паузе замрите на пять секунд!",
    34:"Наденьте варежки и разверните подарок. Отмечайте каждый этап.",
    35:"Выберите развязку истории или поставьте своё видео на паузу в нужном месте.",
    36:"Выберите ячейку, затем запустите отсчёт. Стоимость вопроса определяет приз.",
    37:"Соберите версии игроков. Точное попадание даёт два балла, ближайшее — один.",
    38:"Придумайте подписи к картинке. Ведущий вводит их, гости выбирают лучшую.",
    39:"Угадайте лауреата номинации. Победитель произносит благодарственную речь.",
    40:"Угадайте предмет по описанию. Открывайте подсказки по одной.",
    41:"Гость говорит на выдуманном языке, переводчик отвечает за него. Вопрос поменяется в середине интервью.",
    42:"Ставьте заработанные баллы. После торгов подтвердите списание у победителя.",
    43:"Добавьте запись друга или покажите тайную роль чтецу. Остальные закрывают глаза.",
    44:"Предскажите спрятанный предмет. Если трудно, открывайте приметы по одной.",
    45:"Покажите каждому только его задание. За выполнение незаметной миссии — два балла."
  };
  function setup(g,r){
    if(r.local)return note("Файл выбран. Показывайте его на этом устройстве.")+
      (g===35?'<div id="media-here"></div>'+row(btn("intro","Показать начало"))+note("После остановки ролика нажмите «Старт»."):"");
    let title="",body="";
    if(RoundMedia.audioGame(g)||[2,8,35,38].includes(g)){
      const mode=RoundMedia.audioGame(g)?"audio":[2,35].includes(g)?"video":"image";
      title=mode==="audio"?(g===43?"Запись друга":"Своя музыка"):mode==="image"?"Своё фото":"Своё видео";
      body=field("local-file","Выберите файл","file",`accept="${mode}/*"`);
      if([8,18,19,20,23,35,43].includes(g))body+=field("local-title",[8,43].includes(g)?"Имя для ответа":g===35?"Что случится дальше?":"Название для ответа");
      if(g===35)body+=field("cut","Остановить на секунде (пусто — середина)","number",'min="0" step="0.1"');
      body+=note("Файл остаётся в этой вкладке. На табло попадёт только введённый ответ. Проверьте его перед стартом.");
    }else if(g===12){
      title="Свои факты";body=field("a","Первая правда")+field("b","Вторая правда")+field("c","Выдумка")+note("Факты перемешаются.");
    }else if([15,37,39,40,44].includes(g)){
      title={15:"Записка гостя",37:"Свой товар",39:"Выбрать лауреата",40:"Свой предмет",44:"Свой предмет"}[g];
      if(g!==39)body=field("label",g===15?"Предсказание":g===37?"Название товара":"Подсказка");
      body+=field("answer",g===15?"Автор":g===37?"Цена, ₽":g===39?"Имя":"Секретный ответ",g===37?"number":"text");
    }else return "";
    return `<details class="r-custom"><summary>${title} ${icon("down",16)}</summary>${body}${btn("custom","Использовать в раунде")}</details>`;
  }
  function board(r,control){
    return `<div class="quiz-board">${r.topics.map((v,k)=>`<b>${esc(v)}</b>${[0,1,2].map(n=>{
      const i=k*3+n,used=r.used.includes(i);
      return btn("cell",used&&r.cell!==i?"✓":n+1,i,r.cell===i?"primary":"muted",used||!control||r.cell!==undefined);
    }).join("")}`).join("")}</div>`;
  }
  function secret(r){
    if(!r.secret || (state.active===1 && r.step>0))return "";
    const title={9:"Показать всем, кроме игрока",40:"Предмет в ящике",44:"Посмотреть предмет",43:"Кто читает фразу"}[state.active]||"Открыть секрет игроку";
    return `<details class="r-secret"><summary>${title}</summary><strong>${esc(r.secret)}</strong>${note("Закройте карточку, прежде чем передать телефон.")}</details>`;
  }
  function missions(r,done){
    return (r.missions||[]).map((m,i)=>{
      const data=`<b>${esc(m.target)}</b><p>${esc(m.task)}</p>`;
      return done?list(esc(m.who),data):`<details name="mission" class="r-secret"><summary>${i+1}. ${esc(m.who)}</summary>${data}</details>`;
    }).join("");
  }
  function choices(r,control,done){
    if(!r.options)return "";
    return `<div class="r-options">${r.options.map((x,i)=>{
      const chosen=r.picked===x||(!control&&localChoice===x);
      const style=done&&r.answer===x?"correct":chosen?(done?"wrong":"primary"):"muted";
      return btn(control?"pick":"guess",`<small>${"АБВГ"[i]}</small>${esc(x)}`,i,style,!running()||(!control&&!!localChoice));
    }).join("")}</div>`;
  }
  function marks(g,r,control,done){
    let out="";
    const m=r.marks||[],playing=control&&running();
    if([10,16,26,29,34].includes(g)){
      const sum=m.reduce((n,x)=>n+x,0);
      if(g===26)out+=`<div class="rack">${Array.from({length:6},(_,i)=>`<i class="${i<sum?'down':''}">🎳</i>`).join("")}</div>`;
      if(g===29)out+=`<div class="rack">${Array.from({length:5},(_,i)=>m[i]===1?"🟢":m[i]===0?"🔴":"⚪").join(" ")}</div>`;
      out+=list({10:"Поднято рук",16:"Удачных ответов",26:"Сбито кеглей",29:"Попаданий",34:"Пройдено этапов"}[g],
         sum+({10:"",16:" / 5",26:" / 6",29:" / 5",34:" / 3"}[g])+(g===26&&m[0]===6?" · Страйк!":""));
      if(playing){
        if(g===26)out+=row(Array.from({length:7-sum},(_,i)=>btn("mark",String(i),i)).join(""));
        else if(g===29)out+=row(btn("mark","Попал",1,"primary")+btn("mark","Мимо",0));
        else out+=row(btn("mark",g===34?["Лента снята","Обёртка снята","Подарок открыт"][sum]:g===16?"Зачёт и новый вопрос":"+ Поднятая рука",1,"primary"));
        if(g!==16&&m.length)out+=btn("back","Отменить отметку");
      }
    }
    if([13,17,37,38,42].includes(g)){
      if(playing && state.players.length){
        const label={13:"Голос",17:"Заметил",37:"Ответ",38:"Подписать",42:"Ставка"}[g];
        const input=[37,38,42].includes(g)?`<input id="amount" aria-label="${label}" maxlength="150" type="${g===38?"text":"number"}" placeholder="${g===38?"Подпись":g===37?"Цена, ₽":"Баллы"}">`:"";
        out+=row(playerPicker("marker")+input+btn("entry",label,"","primary"));
      }else if(playing)out+=note("Добавьте участников для записи результатов.");
      if([13,17].includes(g)){
        const tally=new Map();
        for(const [id] of m)tally.set(id,(tally.get(id)||0)+1);
        for(const [id,v] of [...tally].sort((a,b)=>b[1]-a[1]))out+=list(name(id),v);
        if(done&&g===13&&r.prediction)out+=list("Прогноз",esc(r.prediction)+(r.correct?" · Угадано!":""));
      }else if(g===42 && m.length){
        const [id,v]=m.at(-1);out+=list("Лидирует",name(id)+" · "+points(v));
      }else if([37,38].includes(g)){
        out+=note("Принято ответов · "+(Array.isArray(m)?m.length:m));
        if(done){
          const ordered=g===37?[...m].sort((a,b)=>Math.abs(a[1]-r.price)-Math.abs(b[1]-r.price)):m;
          for(const [id,v] of ordered)out+=list(name(id),esc(v)+(g===37?" ₽ · разница "+Math.abs(v-r.price):""));
        }
      }
      if(playing&&m.length)out+=btn("back","Отменить последнюю запись");
    }
    return out;
  }
  function award(g,r){
    if(r.paid)return note("Баллы учтены в рейтинге ✓");
    if(!state.players.length)return "";
    if(g===13 && r.prediction && !r.correct)return note("Прогноз не совпал с выбором гостей.");
    if(g===17)return r.marks?.length?row(btn("award","Начислить за все отметки")):"";
    if(g===27&&r.times?.length)return r.podium?note("Победители уже награждены."):row(btn("award","Наградить тройку лучших","podium"));
    if(g===42)return r.marks?.length?row(btn("award","Списать ставку победителя")):"";
    if(g===37&&r.marks?.length)return row(btn("award","Наградить по близости цены"));
    if(g===28&&r.teams[0].length)return row(btn("award","Команда 1",0)+btn("award","Команда 2",1)+btn("award","Ничья",2));
    let n=r.value;
    if([16,26,29,34].includes(g))n=(r.marks||[]).reduce((a,b)=>a+b,0)+(g===26&&r.marks?.[0]===6?1:0);
    if(g===10 && r.marks?.length!==1)n=0;
    if(!n)return "";
    const target=g===6&&r.elapsed>=state.timer.duration*1000?r.partner:r.turn;
    return row(playerPicker("winner",target)+btn("award","+"+points(n),"","primary")+
      (g===30&&r.partner?btn("award","Обоим","both"):""));
  }
  function stage(control){
    const g=state.active,r=state.round;
    if(!r)return "";
    if(r.phase==="ready")localChoice=null;
    if(r.key!==lastKey){
      lastKey=r.key;localChoice=null;ink=[];dirty=false;penDown=false;inkVersion++;
    }
    const done=r.phase==="done",prep=r.phase==="ready",play=r.phase==="playing";
    const audible=!!(r.track||(r.local&&RoundMedia.audioGame(g)));
    const who=r.turn?`<span>${name(r.turn)}${r.partner?" × "+name(r.partner):""}</span>`:"";
    let out=`<div class="play-cap"><span>Раунд ${r.number}</span>${who}<span>${{ready:"Подготовка",paused:"Пауза",playing:"В игре",done:"Итоги"}[r.phase]}</span></div>`;
    if(prep){
      out+=`<div class="play-ready"><div class="r-art">${art(byId[g])}</div><div>${note(control?guide[g]:"Ведущий готовит задание. Приготовьтесь!")}
        ${control&&audible?`<small>${icon("music",16)} ${r.song?esc(r.song):"Музыка готова"} · звук у ведущего</small>`:""}</div></div>`;
      if(g===36)out+=board(r,control);
      if(g===28)out+=teams(r);
      if(control){
        if(g===11)out+=row(btn("truth","Правда","",r.kind==="Правда"?"primary":"muted")+btn("dare","Действие","",r.kind==="Действие"?"primary":"muted"));
        if(g===13&&state.players.length)out+=list("Вопрос",esc(r.prompt))+row(playerPicker("marker")+btn("predict",r.prediction?"Прогноз сохранён ✓":"Записать прогноз"));
        if([14,45].includes(g))out+=note("Сначала внесите всех гостей. Изменение состава до старта заменит задания.")+missions(r,false);
        out+=secret(r)+setup(g,r);
      }
    }else{
      const answer=r.answer;
      const title=g===22?"emoji-line":"";
      out+=`<div class="challenge ${play?"live":""}"><div class="r-meter"><i></i></div>`;
      if(r.kind)out+=`<small>${esc(r.kind)}</small>`;
      if(r.local&&!control)out+=note("Файл воспроизводится на устройстве ведущего.");
      if(r.local&&control)out+='<div id="media-here"></div>';
      if(r.pic)out+=`<div class="meme">${art(byId[r.pic])}</div>`;
      if(r.image)out+=`<div class="puzzle ${done?"solved":""}"><span>${esc(r.image)}</span></div>`;
      if(r.scene)out+=`<div class="scene">${r.scene.slice(0,3).map(x=>"<span>"+esc(x)+"</span>").join("")}</div>`;
      if(g===27)out+='<div class="cups">🥤<br>🥤🥤<br>🥤🥤🥤<br>🥤🥤🥤🥤</div>';
      if(g===36)out+=`<small>${esc(r.topics[Math.floor(r.cell/3)])} · ${points(r.value)}</small>`;
      if(g===1&&r.line.length>=2)out+=note(name(r.line[r.step])+" → "+name(r.line[r.step+1]));
      if([18,19,20,23,24,25,33,43].includes(g))out+=`<div class="equalizer">${"123456789012345".split("").map((_,i)=>`<i style="--i:${i}"></i>`).join("")}</div>`;
      out+=`<div class="play-prompt ${title}">${esc(r.prompt)}</div>`;
      if([2,8,16,20,25,33,41].includes(g)&&!done)out+=dynamic("cue");
      if(r.extra)out+=note(esc(r.extra));
      if(g===28)out+=teams(r);
      if(r.opened)out+=r.opened.map(x=>`<div class="r-hint">${esc(x)}</div>`).join("");
      if(g===5)out+=`<canvas id="portrait" width="840" height="420" aria-label="Рисунок" class="${control&&play?"draw":""}"></canvas>`;
      if(done && answer){
        const picked=control?r.picked:(localChoice||r.picked);
        const label=r.matched?"Верно!":picked?picked===answer?"Верно!":"Правильный ответ":g===39?"Победитель":g===15?"Автор":"Ответ";
        out+=`<div class="r-answer"><small>${label}</small><strong>${esc(answer)}</strong>${r.author?note(esc(r.author)):""}</div>`;
      }else if(done)out+=`<div class="r-answer"><strong>${r.elapsed>=state.timer.duration*1000?"Время вышло":"Раунд остановлен"}</strong></div>`;
      if(control&&play&&g===22&&!r.options){
        out+=row('<input id="guess-song" type="text" placeholder="Название песни" aria-label="Название песни" maxlength="150" autocomplete="off">'+btn("check-song","Проверить","","primary"));
        if(r.tries)out+=note("Пока не угадали. Попробуйте ещё или откройте подсказку.");
      }
      out+=choices(r,control,done);
      if(!done && r.options&&!control)out+=note(localChoice?"Ваш вариант сохранён на этом экране.":"Можно выбрать свой вариант для самопроверки.");
      out+="</div>";
      if(g===5&&play&&control)out+=row(btn("erase","Отменить линию")+btn("clear","Чистый лист"));
      if(g===36 && done)out+=board(r,false);
      if([14,45].includes(g)&&(control||done))out+=missions(r,done);
      if(control&&!done)out+=secret(r);
      out+=marks(g,r,control,done);
      if([27,31].includes(g)){
        if(control && play)out+=row(btn("finishTime","Финиш!","","primary"));
        out+=(r.times||[]).map(([who,ms],i)=>list((i+1)+". "+esc(who),(ms/1000).toFixed(2)+" с")).join("");
      }
      if(control&&audible&&(play||done)){
        out+=row(btn("audio",icon("play",15)+(done?"Воспроизвести оригинал":"Воспроизвести заново"))+btn("silence","Стоп"));
        out+='<div class="error" id="audio-error" role="status"></div>';
      }
      if(control&&play&&r.canHint)out+=row(btn("hint",g===22?"Подсказка и варианты · −1 балл":"Открыть подсказку"));
      if(control&&g===1 && r.step<r.line.length-2)out+=row(btn("handoff","Передать следующему","","primary"));
      if(control&&done)out+=award(g,r);
    }
    if(control){
      const label={6:"Засмеялся!",11:"Выполнено",13:"Завершить голосование",16:"Заминка",30:"Завершить дуэль",42:"Продано!"}[g] ||
        ([1,3,5,8,9,12,15,18,19,20,21,22,23,35,36,37,39,40,43,44].includes(g)?"Открыть ответ":"Закончить раунд");
      const nextLabel={11:"Пропустить",14:"Перераздать",28:"Новые команды",32:"Крутить ещё",36:r.used?.length===9?"Новое поле":"К выбору темы",42:"Следующий лот",45:"Перераздать"}[g]||"Дальше";
      const next=btn("next",nextLabel+" "+icon("arrow",16),"",done?"primary":"muted");
      out+=row((!prep&&!done&&!(g===1&&r.step<r.line.length-2)?btn("show",label):"")+(g===36&&prep&&r.cell===undefined?"":next));
    }
    return `<section class="play-box" data-key="${r.key}">${out}</section>`;
  }
  function teams(r){
    return r.teams.map((team,i)=>list("Команда "+(i+1),team.map(esc).join(", ")||"Выберите гостей")).join("");
  }
  function paint(canvas,data){
    const c=canvas.getContext("2d");c.clearRect(0,0,canvas.width,canvas.height);
    c.strokeStyle="#153464";c.lineWidth=7;c.lineCap=c.lineJoin="round";
    c.beginPath();let fresh=true;
    for(const k of data){
      if(k===-1){fresh=true;continue}
      const x=k%1000,y=Math.floor(k/1000);
      if(fresh){c.moveTo(x,y);fresh=false}
      c.lineTo(x+.1,y);
    }
    c.stroke();
  }
  async function pushInk(){
    if(!dirty||writing||!running()||state.active!==5||!host)return;
    const rev=inkVersion;
    dirty=false;
    const ok=await respond("ink",{value:ink.slice()});
    if(rev===inkVersion&&!ok)dirty=true;
  }
  function bindCanvas(){
    const canvas=$("#portrait");
    if(!canvas)return;
    if(!dirty&&!penDown)ink=[...(state.round.ink||[])];
    paint(canvas,ink);
    if(!canvas.classList.contains("draw")||canvas.onpointerdown)return;
    function point(e){
      if(!penDown||ink.length>=1000)return;
      const b=canvas.getBoundingClientRect();
      const x=Math.min(839,Math.max(0,Math.round((e.clientX-b.left)*840/b.width)));
      const y=Math.min(419,Math.max(0,Math.round((e.clientY-b.top)*420/b.height)));
      const k=x+y*1000;
      if(Math.abs(x-ink.at(-1)%1000)+Math.abs(y-Math.floor(ink.at(-1)/1000))<4&&ink.at(-1)!==-1)return;
      ink.push(k);dirty=true;inkVersion++;paint(canvas,ink);
    }
    canvas.onpointerdown=e=>{
      if(ink.length>=999){report("Холст заполнен. Отмените линию или очистите его.");return}
      penDown=true;canvas.setPointerCapture(e.pointerId);ink.push(-1);point(e);
    };
    canvas.onpointermove=point;
    canvas.onpointerup=canvas.onpointercancel=()=>{penDown=false;pushInk()};
  }
  function mount(){
    bindCanvas();
    RoundMedia.sync();
    tick();
  }
  function tick(){
    const r=state.round,t=state.timer,g=state.active;
    if(!r)return;
    const elapsed=getSeconds(),part=Math.min(1,elapsed/t.duration);
    const meter=$(".r-meter i");
    if(meter)meter.style.transform=`scaleX(${1-part})`;
    if(r.phase==="playing" && !left() && Date.now()>nextPoll){
      nextPoll=Date.now()+650;poll();
    }
    if(dirty&&running()&&!penDown)pushInk();
    const cue=$("#cue");
    if(!cue)return;
    let line="";
    if(g===16){
      const seconds=Math.max(0,Math.ceil(3-(elapsed-r.questionAt/1000)));
      line=seconds?"На ответ · "+seconds+" с":"Время ответа истекло";
    }
    if(r.scene)line=r.scene[3+Math.min(2,Math.floor(part*3))];
    if(r.moves)line=r.moves[Math.min(7,Math.floor(part*8))];
    if(r.questions)line=r.questions[part<.5?0:1];
    if(g===33){
      const frozen=RoundMedia.frozen();
      cue.classList.toggle("freeze",frozen);
      line=frozen?"Замри!":"Танцуем!";
    }
    if(g===20){
      const ratio=elapsed/Math.min(t.duration,r.length||RoundMedia.audioLength());
      line=ratio<.4?"Слушайте":ratio<.72?"Теперь вы!":"Сверяем ритм";
    }
    const tile=$(".puzzle span");
    if(tile)tile.style.transform=`scale(${4.6-part*3.35}) translate(${(1-part)*12}%,${(part-1)*9}%)`;
    if(r.phase==="paused")line="Пауза";
    if(cue.textContent!==line)cue.textContent=line;
  }
  async function custom(){
    const g=state.active, val=id=>$("#"+id)?.value.trim();
    let value=val("answer"),label=val("label");
    if(g===12)value=["a","b","c"].map(val);
    else if(g===37)value=Number(value);
    else if(RoundMedia.audioGame(g)||[2,8,35,38].includes(g)){
      const file=$("#local-file").files[0];
      if(!file)throw Error("Сначала выберите файл.");
      value=val("local-title");
      if($("#local-title")&&!value)throw Error("Введите ответ для показа после раунда.");
      await RoundMedia.attach(file,state.round.key,Number(val("cut")));
    }
    if(await respond("custom",{value,label,length:Math.max(1,Math.round(RoundMedia.audioLength()))}))toast("Карточка готова");
  }
  document.addEventListener("keydown",e=>{
    if(e.key==="Enter" && e.target.id==="guess-song" && !e.isComposing){
      e.preventDefault();document.querySelector('[data-round="check-song"]')?.click();
    }
  });
  document.addEventListener("click",async e=>{
    const button=e.target.closest("[data-round]");
    if(!button||button.disabled||!state.round)return;
    const cmd=button.dataset.round,v=button.dataset.value,g=state.active;
    if(cmd==="guess"){
      localChoice=state.round.options[Number(v)];
      render();
      if(modal.open)refreshModal();
      return;
    }
    if(!host||page==="screen"||!modal.open||modalMode!=="round")return;
    if(cmd==="audio"){RoundMedia.play(true);return}
    if(cmd==="silence"){RoundMedia.stop();return}
    if(cmd==="erase"||cmd==="clear"){
      ink=cmd==="erase"?ink.slice(0,Math.max(0,ink.lastIndexOf(-1))):[];
      dirty=true;inkVersion++;paint($("#portrait"),ink);pushInk();return;
    }
    if(writing)return;
    button.disabled=true;
    try{
      if(cmd==="custom"){await custom();return}
      if(cmd==="check-song"){
        const guess=$("#guess-song").value.trim();
        if(!guess)throw Error("Введите название или нажмите «Открыть ответ».");
        if(await respond("guess",{value:guess}))$("#guess-song")?.focus({preventScroll:true});
        return;
      }
      if(cmd==="intro"){await RoundMedia.intro();return}
      if(cmd==="next" && [14,45].includes(g)&&state.round.phase!=="done"&&!confirm("Заменить все задания новыми?"))return;
      const params={value:["both","podium"].includes(v)?v:Number(v)};
      if(cmd==="entry"){
        const entry=$("#amount")?.value.trim();
        if($("#amount")&&!entry)throw Error("Заполните поле ответа.");
        params.value=g===38?entry:Number(entry||1);
      }
      if(cmd==="entry"||cmd==="predict")params.player=$("#marker")?.value;
      if(cmd==="award")params.player=$("#winner")?.value;
      if(await respond(cmd==="entry"?"mark":cmd,params)){
        if(cmd==="next"||cmd==="cell")modal.scrollTop=0;
        if(cmd==="award")toast("Баллы учтены");
      }
    }catch(error){report(error.message)}
    finally{button.disabled=false}
  });
  function update(){
    const target=$("#interactive");
    if(!target)return;
    const r=state.round;
    const preserve=target.querySelector(".play-box")?.dataset.key===r?.key;
    const canvas=preserve&&target.querySelector("canvas.draw");
    const drafts=preserve?[...target.querySelectorAll("input,select")].filter(el=>!["amount","guess-song"].includes(el.id)): [];
    const editing=preserve&&target.querySelector(".r-custom[open]");
    target.innerHTML=stage(host);
    if(canvas&&running()&&target.querySelector("canvas.draw"))target.querySelector("canvas.draw").replaceWith(canvas);
    if(editing&&target.querySelector(".r-custom"))target.querySelector(".r-custom").replaceWith(editing);
    for(const input of drafts){
      const el=target.querySelector("#"+input.id);
      if(el&&el!==input&&input.type!=="file"&&input.value&&(el.tagName!=="SELECT"||player(input.value)))el.value=input.value;
    }
    mount();
  }
  return {stage,tick,update,mount,guide};
})();
