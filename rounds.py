"""One round per party. No answers, decks or private assignments in static files."""
import secrets
from random import SystemRandom
import decks as d

rng = SystemRandom()
MUSIC = {18, 19, 20, 21, 23, 24, 25, 33}
TURNS = {1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 16, 19, 21, 24, 26, 27, 29, 30, 31, 32, 34, 36, 41}
PAIRS = {2, 6, 30, 32, 41}
HIDDEN = {1, 3, 5, 9, 19, 21, 40, 43, 44}
DECKS = {2: d.SCENES, 12: d.FACTS, 22: d.SONGS, 35: d.STORIES,
         36: d.QUESTIONS, 37: d.PRICES, 40: d.BOXES, 44: d.BOXES, 25: d.MOVES}
COLORS = ["🔴 Красный", "🟢 Зелёный", "🟡 Жёлтый", "🔵 Синий"]
TWISTER = [part + " · " + c for part in ("Левая рука", "Правая рука", "Левая нога", "Правая нога") for c in COLORS]
DECKS[32] = TWISTER
for gid in (18, 19, 20, 23):
    DECKS[gid] = range(len(d.MELODIES))


class BadRequest(Exception):
    def __init__(self, message, status=400):
        self.status = status
        super().__init__(message)


def require(condition, msg="Проверьте введённые данные.", status=400):
    if not condition:
        raise BadRequest(msg, status)


def number(value, lower, upper):
    require(type(value) is int and lower <= value <= upper, f"Нужно целое число от {lower} до {upper}.")
    return value


def short(value):
    require(isinstance(value, str))
    text = " ".join(value.split())
    require(0 < len(text) <= 150 and text.isprintable(), "Введите от 1 до 150 символов.")
    return text


def configure(hints):
    for game, extra in d.EXTRA.items():
        cards = extra.split("|")
        if game == 10:
            cards = ["Я никогда не " + x + "." for x in cards]
        if game in {1, 3, 4, 6, 7, 9, 10, 13, 14, 15, 16, 21, 24, 33, 39, 41, 42, 45}:
            cards += [v.split(" — ")[0].split(". ")[-1] for v in hints[game]]
        DECKS[game] = cards


def draw(s, key, cards):
    bag = s["_play"].setdefault("bags", {}).setdefault(str(key), [])
    if not bag:
        bag.extend(rng.sample(range(len(cards)), len(cards)))
        if len(cards) > 1 and bag[-1] == s["_play"].get("last" + str(key)):
            bag[0], bag[-1] = bag[-1], bag[0]
    index = bag.pop()
    s["_play"]["last" + str(key)] = index
    return cards[index]


def options(r, answer, choices):
    r.update(answer=answer, options=rng.sample(choices, len(choices)))


def reset_timer(s):
    timer = s["timer"]
    timer.update(end=None, left=timer["duration"] * 1000)


def make(s, arg=None):
    arg = arg or {}
    g = s["active"]
    meta = s.setdefault("_play", {})
    old = s.get("round") or {}
    n = old.get("number", 0) + 1
    r = dict(key=secrets.token_hex(6), number=n, prompt="", phase="ready", value=1)
    s["round"] = r
    reset_timer(s)
    people = {p["id"]: p["name"] for p in s["players"]}
    ids = list(people)
    if ids:
        if set(ids) != set(meta.get("order", [])):
            meta["order"] = rng.sample(ids, len(ids))
        order = meta["order"]
        pos = (n-1) % len(ids)
        ids = order[pos:] + order[:pos]
    if ids and g in TURNS:
        r["turn"] = ids[0]
        if g in PAIRS and len(ids) > 1:
            r["partner"] = ids[1]
    if g in {2, 7, 9, 22, 28, 35, 38, 41, 44, 45}:
        r["value"] = 2
    if g in DECKS and g != 36:
        card = draw(s, g, DECKS[g])
    if g == 1:
        r.update(prompt="Передайте сценку без слов", answer=card, line=ids, step=0)
    elif g == 2:
        r.update(prompt=card[0], scene=card[1:])
    elif g == 3:
        r.update(prompt="Чья это походка?", answer=card)
    elif g == 4:
        r.update(prompt=card, extra="Включите в выпуск три слова · " + " · ".join(rng.sample(d.WORDS, 3)))
    elif g == 5:
        r.update(prompt="Угадайте, кого рисуют с закрытыми глазами", answer=people[ids[1]] if len(ids)>1 else card)
    elif g == 6:
        r.update(prompt=card, extra="Рассмешите соперника. Он должен сохранить серьёзное лицо.")
    elif g == 7:
        r.update(prompt=card, extra="Продайте " + rng.choice(["в стиле телемагазина", "как дорогой парфюм", "жителям Луны", "без слова «купить»", "одними вопросами", "как спасение от мороза"]))
    elif g == 8:
        names = "Варежка|Крендель|Олень|Носок|Санки|Лыжи|Медведь|Барабан|Ананас|Авокадо|Будильник|Чайник".split("|")
        r.update(prompt="Что спрятано на картинке?", image=card, answer=names[DECKS[8].index(card)])
    elif g == 9:
        r.update(prompt="Угадайте свою роль за вопросы с ответами «да» и «нет»", answer=card)
    elif g == 10:
        r.update(prompt=card, extra="Поднимите руку, если с вами такое было.")
    elif g == 11:
        r.update(prompt="Правда или действие?")
    elif g == 12:
        r.update(prompt="Где выдумка?")
        options(r, card[0], card)
    elif g == 13:
        r.update(prompt=card, extra="Сделайте прогноз до голосования.")
    elif g in (14, 45):
        order = rng.sample(ids, len(ids))
        cards = [dict(who=people[uid], task=draw(s, g, DECKS[g]),
                      target=people[order[(i+1) % len(order)]] if len(order)>1 else "выберите другого гостя")
                 for i, uid in enumerate(order)]
        r.update(prompt="Миссии розданы. Сохраните свой секрет!", missions=cards or [
            dict(who="Игрок", target="сосед справа", task=card)])
    elif g == 15:
        r.update(prompt=card, extra="Как это сбудется? " + rng.choice(["Разыграйте мини-сценку.", "Дайте интервью из будущего.", "Передайте прогноз как спортивную новость.", "Расскажите как сказку."]))
    elif g == 16:
        r.update(prompt=card, extra="Ответьте за три секунды и совсем не по теме.", questionAt=0)
    elif g == 17:
        r.update(prompt="Нельзя говорить «" + card + "»", extra="Заметили нарушение? Назовите того, кто первым его услышал.")
    elif g in (18, 19, 20, 23):
        title, author = d.MELODIES[card]
        r.update(prompt={18:"Как называется мелодия?", 19:"Угадайте, что напевает исполнитель", 20:"Продолжите мелодию в паузе", 23:"Что звучит задом наперёд?"}[g],
                 track="m"+str(card), author=author, answer=title)
        if g == 20:
            r["length"] = [10.01,12.28,10.95,9.82,10.31,13.4,15.51][card]
        if g in (18, 23):
            options(r, title, [title] + rng.sample([x for x, _ in d.MELODIES if x != title], 3))
    elif g == 21:
        r.update(prompt="Угадайте стиль танца", answer=card)
    elif g == 22:
        r.update(prompt=card[0], answer=card[1], clues=[card[2]])
        other = rng.sample([x[1] for x in d.SONGS if x != card], 3)
        r["variants"] = rng.sample(other + [card[1]], 4)
    elif g == 24:
        r.update(prompt=card, extra="Изобразите концерт под фонограмму. Кто заберёт приз зрителей?")
    elif g == 25:
        r.update(prompt="Повторяйте движения в ритм", moves=[card]+rng.sample([x for x in d.MOVES if x != card], 7))
    elif g == 26:
        r.update(prompt="Сбейте 6 кеглей за два броска", extra="Страйк с первой попытки приносит 7 баллов.")
    elif g == 27:
        r.update(prompt="Пирамида из 10 стаканчиков", extra="Соберите ряды 4 · 3 · 2 · 1 и снова сложите в стопку.")
    elif g == 28:
        group = rng.sample(list(people.values()), len(people))
        r.update(prompt="Сделайте костюм · " + card, teams=[group[::2], group[1::2]])
    elif g == 29:
        r.update(prompt="Попадите в цель пять раз", extra="Один снежок — одна попытка.")
    elif g == 30:
        r.update(prompt="Защитите свой шарик", extra="Выберите победителя дуэли. Тихий вариант — бумажные хвосты.")
    elif g == 31:
        r.update(prompt="Доставьте печенье со лба до губ", extra="Без рук! При падении верните печенье на старт.")
    elif g == 32:
        r.update(prompt=card, extra=f"Команда {(n-1)%5+1} из 5 · займите свободный круг")
        if (n-1)%5 and old.get("partner") in ids and old.get("turn") in ids:
            r.update(turn=old["turn"], partner=old["partner"])
    elif g == 33:
        r.update(prompt=card, extra="Танцуйте до паузы и замрите на пять секунд.", freeze=rng.randint(35, 70))
    elif g == 34:
        r.update(prompt="Распакуйте подарок в варежках", extra="Лента → обёртка → подарок")
    elif g == 35:
        r.update(prompt=card[0], extra="Угадайте, чем закончилась история на карточке.")
        options(r, card[1], card[1:])
    elif g == 36:
        used = meta.setdefault("used", [])
        if len(used) == 9:
            used.clear()
        cell = arg.get("cell")
        if cell is not None:
            number(cell, 0, 8)
            require(cell not in used, "Этот вопрос уже сыгран.")
            used.append(cell)
            _, question, answer = d.QUESTIONS[cell]
            r.update(cell=cell, prompt=question, answer=answer, value=cell%3+1)
        else:
            r.update(prompt="Выберите тему и стоимость")
        r.update(used=used[:], topics=[d.QUESTIONS[i][0] for i in (0, 3, 6)])
    elif g == 37:
        r.update(prompt=card[0], price=card[1], answer=f"{card[1]} ₽", extra="Игровая витрина · от 1 до 2 000 ₽")
    elif g == 38:
        r.update(prompt=card, pic=draw(s, "pics", range(1,46)), extra="Придумайте самую смешную подпись к картинке.")
    elif g == 39:
        r.update(prompt=card, answer=people[ids[0]] if ids else "Выбирает зал", extra="Кто получит награду?")
    elif g in (40,44):
        r.update(prompt="Что в ящике?" if g==40 else "Какой предмет я загадал?", answer=card[0], clues=card[1:])
        if g == 40:
            r["extra"] = card[1]
            r["clues"] = card[2:]
    elif g == 41:
        r.update(prompt=card, questions=rng.sample(["Как проходит ваш день?", "В чём секрет успеха?", "Кто был вашим первым клиентом?", "Какова цена ошибки?", "Чего вы боитесь?", "Что вы скрываете от прессы?"], 2))
    elif g == 42:
        r.update(prompt=card, extra="Ставки в баллах. Побеждает наибольшая ставка.")
    elif g == 43:
        r.update(prompt="Кто говорит?", extra=card, answer=people[ids[0]] if ids else "Сосед слева")
    if g in (21,24,25,33):
        track = 0 if g == 25 else draw(s, "music", range(len(d.DANCES)))
        r.update(track="d"+str(track), song=d.DANCES[track])
    return r


def stage(s, now):
    t = s["timer"]
    if t["end"] is not None:
        return "done" if now >= t["end"] else "playing"
    return s["round"]["phase"]


def clear_attempt(r):
    for name in ("marks", "picked", "paid", "elapsed", "ink", "tries", "matched"):
        r.pop(name, None)
    if "questionAt" in r:
        r["questionAt"] = 0


def timer_change(s, action):
    g, r = s["active"], s["round"]
    if action == "reset":
        clear_attempt(r)
        r["phase"] = "ready"
    elif action == "pause":
        r["phase"] = "paused" if s["timer"]["left"] else "done"
    elif action == "run":
        if g == 36 and "cell" not in r:
            remaining = [i for i in range(9) if i not in r["used"]]
            r = choose_cell(s, remaining[0])
        if g == 11 and "kind" not in r:
            truth(s, "truth")
        if r["phase"] == "done":
            clear_attempt(r)
        r["phase"] = "playing"


def choose_cell(s, i):
    s["round"]["number"] -= 1
    return make(s, {"cell":i})


def truth(s, action):
    truth = action == "truth"
    s["round"].update(kind="Правда" if truth else "Действие",
                      prompt=draw(s, action, d.TRUTH if truth else d.DARE))


def reveal(s, now):
    r, t = s["round"], s["timer"]
    left = max(0, t["end"] - now) if t["end"] else t["left"]
    r.update(phase="done", elapsed=t["duration"]*1000 - left)
    t.update(end=None, left=left)


def normalized(text):
    return "".join(c for c in text.casefold().replace("ё", "е") if c.isalnum())


def action(s, arg, now, award):
    r, g, t = s["round"], s["active"], s["timer"]
    require(arg.get("key") == r["key"], "Карточка сменилась. Повторите действие.", 409)
    cmd = arg.get("action")
    phase = stage(s, now)
    uid = arg.get("player")
    people = {p["id"]:p for p in s["players"]}
    value = arg.get("value")
    if cmd == "next":
        make(s)
        return
    if cmd == "award":
        require(phase == "done" and not r.get("paid"), "Награда уже выдана или раунд ещё идёт.")
        gid = g
        items = r.get("marks", [])
        if gid == 42:
            require(items, "Ставок ещё нет.")
            uid, amount = items[-1]
            require(uid in people and people[uid]["score"] >= amount, "У игрока недостаточно баллов.")
            award(uid, -amount)
        elif gid == 17:
            require(items, "Нарушений ещё нет.")
            for pid in set(uid for uid, _ in items):
                award(pid, sum(x == pid for x, _ in items))
        elif gid == 27 and value == "podium":
            times = s["_play"].get("times", {})
            order = sorted(set(times.values()))
            require(times and not s["_play"].get("podium"))
            for p in people.values():
                if p["name"] in times:
                    place = order.index(times[p["name"]])
                    if place < 3:
                        award(p["id"], 3-place)
            s["_play"]["podium"] = True
        elif gid == 37 and items:
            distance = min(abs(v - r["price"]) for _, v in items)
            for pid, v in items:
                if abs(v-r["price"]) == distance:
                    award(pid, 2 if distance==0 else 1)
        elif gid == 28 and r["teams"][0]:
            team = number(value, 0, 2)
            for p in people.values():
                if team==2 or p["name"] in r["teams"][team]:
                    award(p["id"], 1 if team==2 else 2)
        elif gid == 30 and value == "both":
            award(r.get("turn"), 1)
            award(r.get("partner"), 1)
        else:
            amount = r["value"]
            if gid in (16,26,29,34):
                amount = sum(items) + int(gid==26 and items==[6])
            if gid == 10:
                amount = int(sum(items)==1)
            require(amount, "В этой попытке нет баллов.")
            award(uid, amount)
        r["paid"] = True
        return
    if cmd == "handoff":
        require(g == 1 and r["step"] < len(r["line"])-2)
        r.update(step=r["step"]+1, phase="playing")
        reset_timer(s)
        t["end"] = now + t["left"]
        return
    if cmd == "ink":
        require(g==5 and phase=="playing" and isinstance(value, list) and len(value)<=1000)
        require(all(type(x) is int and -1 <= x < 1000000 for x in value))
        r["ink"] = value
        return
    require(phase != "done", "Раунд уже закончился.", 409)
    if cmd == "show":
        reveal(s, now)
    elif cmd in ("truth", "dare"):
        require(g==11 and phase=="ready")
        truth(s, cmd)
    elif cmd == "cell":
        require(g==36 and phase=="ready" and "cell" not in r)
        choose_cell(s, number(value, 0, 8))
    elif cmd == "custom":
        require(phase == "ready" and g in MUSIC | {2,8,12,15,35,37,38,39,40,43,44})
        if g == 12:
            require(isinstance(value,list) and len(value)==3)
            facts = list(map(short, value))
            require(len(set(facts))==3, "Введите три разных факта.")
            options(r, facts[2], facts)
        elif g == 37:
            price = number(value, 1, 999999)
            r.update(prompt=short(arg.get("label")), price=price, answer=f"{price} ₽", extra="Цена ведущего")
        elif g in (40,44):
            r.update(answer=short(value), clues=[short(arg.get("label"))], extra="Предмет ведущего")
        elif g == 15:
            r.update(answer=short(value), prompt=short(arg.get("label")), extra="Кто автор прогноза?")
        elif g == 39:
            r["answer"] = short(value)
        else:
            r.update(local=True)
            for key in ("options","image","track","scene","pic","author","song","length"):
                r.pop(key, None)
            if g == 20:
                r["length"] = number(arg.get("length"), 1, 18000)
            if g in (8,18,19,20,23,35,43):
                r.update(answer=short(value))
            if g in (2,8,35,43):
                r["prompt"] = {2:"Озвучьте сцену",8:"Кто на фото?",35:"Что было дальше?",43:"Чей голос?"}[g]
                r.pop("extra", None)
    elif cmd == "hint":
        require(r.get("clues") and phase=="playing")
        r.setdefault("opened", []).append(r["clues"].pop(0))
        if g == 22:
            r["value"] = 1
            r["options"] = r.pop("variants")
    elif cmd == "guess":
        require(phase=="playing" and g == 22)
        attempt = normalized(short(value))
        require(attempt, "Введите название песни.")
        if attempt == normalized(r["answer"]):
            r["matched"] = True
            reveal(s, now)
        else:
            r["tries"] = r.get("tries", 0) + 1
    elif cmd == "pick":
        require(phase=="playing" and r.get("options"))
        r["picked"] = r["options"][number(value, 0, len(r["options"])-1)]
        reveal(s, now)
    elif cmd == "predict":
        require(g == 13 and phase=="ready" and isinstance(uid,str) and uid in people)
        r["prediction"] = people[uid]["name"]
    elif cmd in ("mark", "back"):
        require(phase=="playing")
        items = r.setdefault("marks", [])
        if cmd == "back":
            require(items and g != 16)
            items.pop()
            return
        require(len(items)<100, "Достигнут лимит отметок.")
        if g in (13,17,37,38,42):
            require(isinstance(uid,str) and uid in people, "Сначала добавьте участника.")
            if g == 42:
                amount = number(value, 1, 9999)
                require(people[uid]["score"] >= amount, "У игрока недостаточно баллов.")
                require(not items or amount > items[-1][1], "Повысьте ставку.")
            elif g == 38:
                amount = short(value)
            elif g == 37:
                amount = number(value, 0, 999999)
                require(all(x[0] != uid for x in items), "Этот игрок уже ответил.")
            else:
                amount = 1
            items.append([uid,amount])
        elif g in (10,16,26,29,34):
            limit = {10:100,16:5,26:2,29:5,34:3}[g]
            require(len(items)<limit)
            maximum = 6-sum(items) if g==26 else 1
            items.append(number(value,0 if g in (26,29) else 1,maximum))
            if g == 16:
                r["prompt"] = draw(s, 16, DECKS[16])
                r["questionAt"] = t["duration"]*1000 - max(0, t["end"]-now)
            if len(items)==limit or (g==26 and sum(items)==6):
                reveal(s, now)
        else:
            raise BadRequest("В этом конкурсе нет отметок.")
    elif cmd == "finishTime":
        require(g in (27,31) and phase=="playing")
        reveal(s, now)
        record = s["_play"].setdefault("times", {})
        name = people[r["turn"]]["name"] if r.get("turn") in people else "Попытка "+str(r["number"])
        record[name] = min(record.get(name, 3600001), r["elapsed"])
    else:
        raise BadRequest("Нет такого действия раунда.")


def project(s, host, now):
    """Filter the reply after saving. Expiry is derived from the same clock as the timer."""
    meta = s.pop("_play", {})
    r = s.get("round")
    if not r:
        return
    g, t = s["active"], s["timer"]
    r["phase"] = phase = stage(s, now)
    done = phase == "done"
    if done and t["end"]:
        t.update(left=0, end=None)
        r["elapsed"] = t["duration"]*1000
    if g in (27,31):
        r["times"] = sorted(meta.get("times", {}).items(), key=lambda x:x[1])
        r["podium"] = bool(meta.get("podium"))
    if g == 13 and done and r.get("prediction"):
        counts = {}
        for pid, _ in r.get("marks", []):
            counts[pid] = counts.get(pid, 0) + 1
        if counts:
            r["answer"] = ", ".join(p["name"] for p in s["players"]
                                   if counts.get(p["id"]) == max(counts.values()))
            r["correct"] = any(p["name"] == r["prediction"] and counts.get(p["id"]) == max(counts.values())
                               for p in s["players"])
    if not done:
        if host and g in HIDDEN:
            r["secret"] = r.get("answer")
        for key in ("answer","author","price","variants"):
            r.pop(key,None)
        if not host:
            for key in ("missions","prediction","track"):
                r.pop(key,None)
            if g in (37,38):
                r["marks"] = len(r.get("marks", []))
        if phase=="ready" and not host:
            public = {"key","phase","number","used","topics","turn","partner","teams","kind","times","cell"}
            s["round"] = {k:v for k,v in r.items() if k in public}
            return
    r["canHint"] = bool(r.pop("clues", None))
    if not host:
        r.pop("track", None)
    if g == 1 and done and r["step"] < len(r["line"])-2:
        r.pop("answer", None)
