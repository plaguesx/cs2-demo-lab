"""Складывает много матчей вместе и ищет повторяющиеся привычки."""
from itertools import groupby
from math import erfc, sqrt
import numpy as np
from scipy.stats import rankdata, spearmanr, ttest_1samp
from .metrics import METRICS
from .parse import TICK

MIN_DEMOS = 5        # с этого числа демок выводам можно начинать верить
EARLY = 25           # первые столько секунд раунда считаем началом
FAR = 15             # с этой дистанции в метрах считаем бой дальним
LAST = 10            # столько последних матчей сравниваем с прошлыми


def rnd(x, n=2):
    return None if x is None or not np.isfinite(x) else round(float(x), n)


def side_of(m, s, k):
    """За какую сторону играл игрок s в раунде, где случилось событие k."""
    x = m["players"][s]["sides"]
    return {"C": "CT", "T": "T"}[x[min(k["round"], len(x)) - 1]]


def key_sides(m, s):
    """Стороны игрока по раундам: 'CT' или 'T'."""
    return ["CT" if x == "C" else "T" for x in m["players"][s]["sides"]]


def report(matches, sid, everything=None):
    ms = [m for m in matches if sid in m["players"]]
    ms.sort(key=lambda m: m["date"])
    if not ms:
        return dict(matches=[], n=0)
    return dict(n=len(ms), rounds=sum(len(m["rounds"]) for m in ms), min_demos=MIN_DEMOS, summary=summary(ms, sid),
                matches=[match_row(m, sid) for m in ms], insights=insights(ms, sid, everything or matches), places=places(ms, sid),
                weapons=weapons(ms, sid), aim=aim(ms, sid), maps_table=maps(ms, sid), spray=spray(ms, sid),
                habits=habits_table(ms, sid), clutches=clutches(ms, sid), trend=trend(ms, sid))


def summary(ms, s):
    p = [m["players"][s] for m in ms]
    r = [len(m["rounds"]) for m in ms]
    k, d, R = sum(x["k"] for x in p), sum(x["d"] for x in p), sum(r)
    return dict(k=k, d=d, a=sum(x["a"] for x in p), kd=rnd(k / max(d, 1)), wins=sum(result(m, s) > 0 for m in ms),
                adr=rnd(sum(x["adr"] * n for x, n in zip(p, r)) / R, 1), kast=rnd(sum(x["kast"] * n for x, n in zip(p, r)) / R, 0),
                hs=rnd(100 * sum(x["hs"] for x in p) / max(k, 1), 0), open_k=sum(x["open_k"] for x in p), open_d=sum(x["open_d"] for x in p),
                dpr=rnd(d / R), kpr=rnd(k / R))


def result(m, s):
    w = m["players"][s]["won"]
    return (w > len(m["rounds"]) - w) - (w < len(m["rounds"]) - w)


def match_row(m, s):
    p = m["players"][s]
    return dict(id=m["id"], file=m["file"], date=m["date"], date_exact=m.get("date_exact", False), map=m["map"], score=[p["won"], len(m["rounds"]) - p["won"]],
                result=result(m, s), k=p["k"], d=p["d"], a=p["a"], kd=rnd(p["k"] / max(p["d"], 1)), adr=p["adr"], kast=p["kast"],
                open_k=p["open_k"], open_d=p["open_d"], full_rate=m["full_rate"], complete=m["complete"])


def mates(m, s):
    """Тиммейты: та же сторона больше чем в половине раундов."""
    mine = m["players"][s]["sides"]
    return [x for x, p in m["players"].items() if x != s and 2 * sum(a == b for a, b in zip(mine, p["sides"])) > len(mine)]


def was_here(m, s, r):
    """Играл ли s в раунде r. В матчах старой версии этого поля нет: считаем, что играл."""
    x = m["players"][s].get("here")
    return not x or x[r - 1] == "1"


def moment(m, k):
    return dict(match=m["id"], file=m["file"], map=m["map"], round=k["round"], sec=k["sec"], tick=k["tick"])


PULL = 60            # столько «обычных» дуэлей подмешиваем к твоим: на паре дуэлей везение решает всё


def places(ms, s, side=None):
    """Точки карты: сколько убил оттуда и сколько раз там умер. lost = сколько лишних дуэлей там проиграно по сравнению с остальными."""
    T, usual = {}, {}
    for m in ms:
        for k in m["kills"]:
            if not k["enemy"]:
                continue
            if s not in (k["victim"], k["attacker"]):
                mine = k["side"]
                for key, won in (((m["map"], mine, k["place"]), 0), ((m["map"], "T" if mine == "CT" else "CT", k.get("aplace", "?")), 1)):
                    q = usual.setdefault(key, [0, 0])
                    q[0] += won
                    q[1] += 1
            if k["victim"] == s:
                key, what = (m["map"], side_of(m, s, k), k["place"]), "d"
            elif k["attacker"] == s:
                key, what = (m["map"], side_of(m, s, k), k.get("aplace", "?")), "k"
            else:
                continue
            if side and key[1] != side:
                continue
            q = T.setdefault(key, dict(map=key[0], side=key[1], place=key[2], k=0, d=0, open_d=0, moments=[]))
            q[what] += 1
            if what == "d":
                q["open_d"] += k["opening"]
                q["moments"].append(moment(m, k))
    level = sum(q["k"] for q in T.values()) / max(sum(q["k"] + q["d"] for q in T.values()), 1)
    for key, q in T.items():
        k, n = usual.get(key, (0, 0))
        base = min(max((k + 10) / (n + 20) + level - .5, .05), .95)       # чего ждать от тебя в этом месте
        n = q["k"] + q["d"]
        q["win"], q["base"] = rnd(100 * (q["k"] + PULL * base) / (n + PULL), 0), rnd(100 * base, 0)
        q["lost"] = rnd(n * (base - (q["k"] + PULL * base) / (n + PULL)), 1)
    return sorted(T.values(), key=lambda q: (-q["lost"], -q["d"]))


GROUPS = [("AWP", {"awp"}), ("Винтовки", {"ak47", "m4a1", "m4a1_silencer", "m4a1_silencer_off", "galilar", "famas", "aug", "sg556"}),
          ("Пистолеты", {"deagle", "usp_silencer", "usp_silencer_off", "hkp2000", "glock", "p250", "tec9", "fiveseven", "cz75a", "elite", "revolver"}),
          ("ПП", {"mac10", "mp9", "mp7", "mp5sd", "ump45", "p90", "bizon"})]
# в руках у жертвы оружие записано «красивым» именем, поэтому нужен отдельный список
HELD = {"AWP": "AWP", "AK-47": "Винтовки", "M4A4": "Винтовки", "M4A1-S": "Винтовки", "Galil AR": "Винтовки", "FAMAS": "Винтовки",
        "AUG": "Винтовки", "SG 553": "Винтовки", "Desert Eagle": "Пистолеты", "USP-S": "Пистолеты", "P2000": "Пистолеты",
        "Glock-18": "Пистолеты", "P250": "Пистолеты", "Tec-9": "Пистолеты", "Five-SeveN": "Пистолеты", "CZ75-Auto": "Пистолеты",
        "Dual Berettas": "Пистолеты", "R8 Revolver": "Пистолеты", "MAC-10": "ПП", "MP9": "ПП", "MP7": "ПП", "MP5-SD": "ПП",
        "UMP-45": "ПП", "P90": "ПП", "PP-Bizon": "ПП"}


def weapons(ms, s):
    """Убил этим оружием и умер с ним в руках. _o = то же у остальных игроков тех же матчей."""
    T = {g: dict(name=g, k=0, d=0, k_o=0, d_o=0) for g in [g for g, _ in GROUPS] + ["Другое"]}
    for m in ms:
        for k in m["kills"]:
            if k["enemy"]:
                T[next((g for g, w in GROUPS if k["weapon"] in w), "Другое")]["k" if k["attacker"] == s else "k_o"] += 1
                T[HELD.get(k["vweapon"], "Другое")]["d" if k["victim"] == s else "d_o"] += 1
    return [q for q in T.values() if q["k"] + q["d"]]


def p_value(a, n, b, m):
    """Насколько вероятно, что разница долей a/n и b/m просто случайна."""
    if min(n, m) == 0:
        return 1
    q = (a + b) / (n + m)
    se = sqrt(q * (1 - q) * (1 / n + 1 / m))
    return 1 if se == 0 else erfc(abs(a / n - b / m) / se / sqrt(2))


def p_mean(values, zero=0):
    """То же для среднего по матчам: насколько вероятно, что оно отличается от zero случайно. None = матчей мало."""
    v = np.asarray(values, float)
    if len(v) < MIN_DEMOS or np.ptp(v) == 0:
        return None
    return float(ttest_1samp(v, zero).pvalue)


def far_spray(k):
    """Умер с винтовкой в дальнем бою: успел ли перед этим зажать. None = бой был ближе или оружие другое."""
    return k["shots"] >= 6 if HELD.get(k["vweapon"]) == "Винтовки" and (k["dist"] or 0) >= FAR else None


# Привычки, которые сравниваем с остальными игроками тех же матчей.
# (раздел, заголовок если у тебя чаще, если реже, что это, условие, совет)
# Раздел: micro = руки и стрельба, pos = где и когда дерёшься. Условие вернуло None = эту смерть не считаем.
# Без заголовков = только строка в таблице «Как ты умираешь», карточки в обзоре не будет.
HABITS = [
    ("pos", "", "", "смертей без размена (когда свои ещё живы)",
     lambda k: None if k["mate_m"] is None else not k["traded"], ""),       # зависит от дистанции до своих: разбор в «Паттернах»
    ("pos", "Умираешь далеко от своих", "Держишься рядом со своими", "смертей, когда ближайший свой дальше 12 м",
     lambda k: None if k["mate_m"] is None else k["mate_m"] > 12, "Держись так, чтобы тиммейт успевал помочь."),
    ("pos", "Убил и остался на месте", "После килла меняешь позицию", "смертей сразу после своего килла на том же месте",
     lambda k: k["stayed"] if k["after_kill"] else None, "После килла сразу смени место, тебя уже спалили."),
    ("pos", "Дохнешь в большинстве", "Не отдаёшь большинство", "смертей, когда ваших было больше",
     lambda k: k["alive_v"] > k["alive_a"], "Когда вас больше, не лезь первым, пусть идут на тебя."),
    ("pos", "", "", f"смертей в первые {EARLY} секунд", lambda k: k["sec"] < EARLY, ""),       # про это карточка early_fights
    ("micro", "Зажимаешь и не уходишь", "Не застреваешь в спрее", "смертей после 6 и более пуль за последние 2 секунды",
     lambda k: k["shots"] >= 6, "Спрячься после 5 пуль без килла и выйди с другого места."),
    ("micro", "Зажимаешь издалека и не уходишь", "Издалека не застреваешь в спрее", f"смертей с винтовкой от {FAR} м после 6 и более пуль",
     far_spray, "Издалека стреляй по 2–3 пули и шагай в сторону. Дальше 5 пуль не зажимай, прячься и выходи с другого места."),
    ("micro", "Умираешь на бегу", "Не умираешь на бегу", "смертей на полном ходу",
     lambda k: (k["speed"] or 0) > 120 if "speed" in k else None, "Подходя к опасному углу, переходи на шаг и держи прицел готовым."),
    ("pos", "Умираешь ослеплённым", "Редко умираешь под флешкой", "смертей под флешкой", lambda k: k.get("blind"),
     "Отворачивайся от флешки или уходи за угол, вслепую позицию не держи."),
    ("micro", "Умираешь на перезарядке", "Не умираешь на перезарядке", "смертей на перезарядке", lambda k: k.get("reload"),
     "Перезаряжайся только за укрытием. Пока осталось 10+ пуль, не трогай R."),
    ("pos", "Умираешь, не успев выстрелить", "Почти всегда успеваешь выстрелить", "смертей без единого выстрела за 2 секунды",
     lambda k: k["shots"] == 0, "Проверь на демке, не было ли врага за спиной, флешки или гранаты в руках."),
]


def shares(ms, s, f):
    """На каждый матч: (мои да/нет, чужие да/нет) по условию f из HABITS."""
    out = []
    for m in ms:
        mine, rest = [], []
        for k in m["kills"]:
            v = f(k) if k["enemy"] else None
            if v is not None:
                (mine if k["victim"] == s else rest).append(bool(v))
        out.append((mine, rest))
    return out


def versus(pairs):
    """Сравнивает долю у тебя и у остальных. pairs: на каждый матч (мои да/нет, чужие да/нет).
    Проверяем по матчам, а не по отдельным смертям: смерти одного матча похожи друг на друга."""
    pairs = [(a, b) for a, b in pairs if a and b]
    diff = [np.mean(a) - np.mean(b) for a, b in pairs]
    a, n, b, q = sum(sum(a) for a, _ in pairs), sum(len(a) for a, _ in pairs), sum(sum(b) for _, b in pairs), sum(len(b) for _, b in pairs)
    edge = 1.96 * np.std(diff, ddof=1) / sqrt(len(diff)) if len(diff) >= MIN_DEMOS else None
    rare = not q or n * min(b / q, 1 - b / q) < 10       # такого и у остальных на твоё число смертей вышло бы меньше 10: рано судить
    return dict(a=a, n=n, b=b, q=q, p=None if rare else p_mean(diff), more=sum(d > 0 for d in diff), total=len(diff),
                mean=float(np.mean(diff)) if diff else 0, edge=edge)


def verdict(r):
    """more / less = чаще или реже остальных, same = как у всех, unclear = разницу пока не разглядеть, few = мало данных.
    Один вывод и для карточек, и для таблицы."""
    if r["p"] is None:
        return "few"
    if r["p"] >= .05 / (len(HABITS) + 1):            # строк в таблице много, поэтому порог строже
        small = max(.2 * min(r["b"] / r["q"], 1 - r["b"] / r["q"]), .03)       # меньше этого на игру не влияет
        return "same" if abs(r["mean"]) + r["edge"] < small else "unclear"
    return "more" if r["a"] / r["n"] > r["b"] / r["q"] else "less"


def real_size(rows):
    """Самые громкие находки всегда немного преувеличены везением. Возвращает для каждой строки (скорее всего, от, до)."""
    z = [r["mean"] / (r["edge"] / 1.96) for r in rows if r["edge"]]
    spread = max(0., np.mean(np.square(z)) - 1) if z else 0.
    w = spread / (1 + spread)
    return [(w * r["mean"], w * r["mean"] - sqrt(w) * r["edge"], w * r["mean"] + sqrt(w) * r["edge"]) if r["edge"] else None for r in rows]


def habits(ms, s):
    out = []
    for area, more, less, what, f, tip in HABITS:
        moments = [moment(m, k) for m in ms for k in m["kills"] if k["enemy"] and k["victim"] == s and f(k)]
        out.append(dict(versus(shares(ms, s, f)), area=area, more_title=more, less_title=less, what=what, tip=tip, moments=moments))
    for r, size in zip(out, real_size(out)):
        r["size"] = size
    return out


def traded_for(m, s):
    """Смерти тиммейтов, пока ты жив: разменял ли ты убийцу за 5 секунд."""
    team, out = set(mates(m, s)), []
    kills = [k for k in m["kills"] if k["enemy"]]
    died = {k["round"]: k["tick"] for k in m["kills"] if k["victim"] == s}
    for i, k in enumerate(kills):
        if k["victim"] in team and was_here(m, s, k["round"]) and died.get(k["round"], 1e12) > k["tick"]:
            out.append(any(q["attacker"] == s and q["victim"] == k["attacker"] and 0 <= q["tick"] - k["tick"] <= 5 * TICK for q in kills[i + 1:]))
    return out


def habits_table(ms, s):
    """Таблица «Как ты умираешь»."""
    rows = [dict(h, better="low") for h in habits(ms, s)]
    pairs = [(traded_for(m, s), [x for o in m["players"] if o != s for x in traded_for(m, o)]) for m in ms]
    rows.append(dict(versus(pairs), area="pos", what="убитых тиммейтов ты разменял", better="high"))
    return [dict({x: r[x] for x in ("area", "what", "a", "n", "b", "q", "better")}, p=rnd(r["p"], 4), edge=rnd(100 * r["edge"], 0) if r["edge"] else None, verdict=verdict(r)) for r in rows if r["n"]]


# Что сравниваем в «последние 10 против прошлых». Строк мало нарочно: чем их больше, тем чаще какая-то «растёт» случайно.
TREND_AIM = ["stopped_seen", "speed_seen", "first_err", "xhair", "first3"]
TREND_HABITS = [("micro", f"Смерти с винтовкой от {FAR} м после 6+ пуль", far_spray),
                ("pos", "Смерти без размена", lambda k: None if k["mate_m"] is None else not k["traded"]),
                ("pos", "Смерти дальше 12 м от своих", lambda k: None if k["mate_m"] is None else k["mate_m"] > 12),
                ("pos", f"Смерти в первые {EARLY} секунд", lambda k: k["sec"] < EARLY)]


def trend(ms, s):
    """Последние LAST матчей против всех прошлых. ms уже по порядку дат.
    Проверка: много раз раздаём матчи в «последние» наугад и смотрим, какая разница выходит просто от везения."""
    if len(ms) < LAST + MIN_DEMOS:
        return dict(last=LAST, need=LAST + MIN_DEMOS, rows=[])
    rows = []                                      # (раздел, название, единица, знаков, что лучше, [(сумма, вес) по матчам], у остальных)
    for key in TREND_AIM:
        info, pts = METRICS[key], [m["players"][s]["aim"].get(key) or {} for m in ms]
        other = [p["aim"][key]["all"] for m in ms for x, p in m["players"].items() if x != s and (p["aim"].get(key) or {}).get("all") is not None]
        rows.append(("micro", info["name"], info["unit"], info["digits"], info["better"],
                     [(p["all"] * max(p["n"], 1), max(p["n"], 1)) if p.get("all") is not None else (0, 0) for p in pts], np.median(other) if other else None))
    for area, name, f in TREND_HABITS:
        pairs = shares(ms, s, f)
        rest = [v for _, b in pairs for v in b]
        rows.append((area, name, "%", 0, "low", [(100 * sum(a), len(a)) for a, _ in pairs], 100 * np.mean(rest) if rest else None))
    size = [len(m["rounds"]) for m in ms]
    rows.append(("result", "ADR", "", 1, "high", [(m["players"][s]["adr"] * n, n) for m, n in zip(ms, size)],
                 np.mean([p["adr"] for m in ms for x, p in m["players"].items() if x != s])))

    rng, out = np.random.default_rng(1), []
    picks = np.argsort(rng.random((5000, len(ms))), axis=1)[:, :LAST]
    for area, name, unit, digits, better, values, others in rows:
        v = np.array(values, float)
        games = [int((v[-LAST:, 1] > 0).sum()), int((v[:-LAST, 1] > 0).sum())]
        if min(games) < MIN_DEMOS:                 # данных об этом почти нет
            continue
        total = v.sum(axis=0)
        new, old = v[-LAST:].sum(axis=0), v[:-LAST].sum(axis=0)
        a, b = v[picks].sum(axis=1), total - v[picks].sum(axis=1)
        ok = (a[:, 1] > 0) & (b[:, 1] > 0)
        luck = np.abs(a[ok, 0] / a[ok, 1] - b[ok, 0] / b[ok, 1])
        diff = new[0] / new[1] - old[0] / old[1]
        need = float(np.quantile(luck, 1 - .05 / len(rows)))       # такую разницу одно везение почти никогда не даёт
        sure = abs(diff) > need
        out.append(dict(area=area, name=name, unit=unit, digits=digits, better=better, old=rnd(old[0] / old[1], digits + 1), new=rnd(new[0] / new[1], digits + 1),
                        others=rnd(others, digits + 1), need=rnd(need, digits + 1), verdict="same" if not sure else "better" if (diff > 0) == (better == "high") else "worse"))
    return dict(last=LAST, before=len(ms) - LAST, need=LAST + MIN_DEMOS, rows=out)


def clutches(ms, s):
    """Остался один против X врагов: сколько раз и сколько выиграл. _o = остальные игроки тех же матчей."""
    T = {}
    for m in ms:
        team = {x: [x, *mates(m, x)] for x in m["players"]}
        dead = {}
        for (r, _), group in groupby(m["kills"], key=lambda k: (k["round"], k["tick"])):
            group = list(group)                      # погибшие в один тик: живых считаем после всех сразу
            gone = dead.setdefault(r, set())
            gone.update(k["victim"] for k in group)
            for side in ("CT", "T"):
                k = next((k for k in group if k["side"] == side), None)
                if not k or k["after_end"]:
                    continue
                lost = sum(x["side"] == side for x in group)
                against = k["alive_a"] - (len(group) - lost)
                left = [x for x in team[k["victim"]] if x not in gone and was_here(m, x, r)]
                if k["alive_v"] - lost != 1 or against < 1 or len(left) != 1:
                    continue
                q = T.setdefault(against, dict(against=against, won=0, n=0, won_o=0, n_o=0, moments=[]))
                won = m["rounds"][r - 1]["winner"] == side
                if left[0] == s:
                    q["n"] += 1
                    q["won"] += won
                    q["moments"].append(dict(moment(m, k), won=won))
                else:
                    q["n_o"] += 1
                    q["won_o"] += won
    rows = [q for _, q in sorted(T.items()) if q["n"]]
    rates = [(q["n"], q["won_o"] / q["n_o"]) for q in rows if q["n_o"]]
    wait, spread = sum(n * r for n, r in rates), sum(n * r * (1 - r) for n, r in rates)
    won = sum(q["won"] for q in rows if q["n_o"])
    return dict(rows=rows, won=sum(q["won"] for q in rows), n=sum(q["n"] for q in rows), expect=rnd(wait, 1),
                real=bool(spread) and erfc(abs(won - wait) / sqrt(2 * spread)) < .05)


def tally(ms, who):
    """Складывает раунды по картам и сторонам. who(m) = чьи раунды брать."""
    T = {}
    for m in ms:
        opened = {k["round"]: k for k in m["kills"] if k.get("opening")}
        for s in who(m):
            sides = key_sides(m, s)
            row = lambda r: T.setdefault((m["map"], sides[min(r, len(sides)) - 1]),  # noqa: E731,B023
                                         dict(rounds=0, k=0, d=0, early=0, early_k=0, open_k=0, open_d=0, won=0))
            for r, x in enumerate(m["rounds"], 1):
                q = row(r)
                q["rounds"] += 1
                q["won"] += x["winner"] == sides[min(r, len(sides)) - 1]
                if r in opened:
                    q["open_k"] += opened[r]["attacker"] == s
                    q["open_d"] += opened[r]["victim"] == s
            for k in m["kills"]:
                if k["enemy"] and k["attacker"] == s:
                    row(k["round"])["k"] += 1
                    row(k["round"])["early_k"] += k["sec"] < EARLY
                if k["enemy"] and k["victim"] == s:
                    row(k["round"])["d"] += 1
                    row(k["round"])["early"] += k["sec"] < EARLY
    return T


def maps(ms, s):
    """Карта и сторона: ты против остальных игроков тех же матчей."""
    me, rest = tally(ms, lambda m: [s]), tally(ms, lambda m: [x for x in m["players"] if x != s])
    out = []
    for key, q in me.items():
        o = rest.get(key)
        if not o:
            continue
        out.append(dict(q, map=key[0], side=key[1], kd=rnd(q["k"] / max(q["d"], 1)), kd_o=rnd(o["k"] / max(o["d"], 1)),
                        early_o=o["early"], early_k_o=o["early_k"], rounds_o=o["rounds"], matches=sum(m["map"] == key[0] for m in ms)))
    return sorted(out, key=lambda q: (q["map"], q["side"]))


def spray(ms, s):
    """Попадания по номеру пули в очереди: ты и остальные."""
    a = np.zeros((4, 15), int)
    for m in ms:
        for x, p in m["players"].items():
            if p.get("spray"):
                i = 0 if x == s else 2
                a[i] += p["spray"]["shots"]
                a[i + 1] += p["spray"]["hits"]
    return dict(shots=a[0].tolist(), hits=a[1].tolist(), shots_o=a[2].tolist(), hits_o=a[3].tolist())


def card(kind, area, title, text, p, n, tip="", moments=(), strong=.005):
    """Карточка обзора. Слабых догадок не показываем: всё, что похоже на случайность, отсекают до вызова."""
    return dict(kind=kind, area=area, title=title, text=text, tip=tip, moments=list(moments), p=rnd(p, 5), n=n,
                conf="сильный" if p < strong and n >= 40 else "средний")


def map_insights(ms, s):
    out, T = [], maps(ms, s)
    names = sorted({q["map"] for q in T})
    K, D = sum(q["k"] for q in T), sum(q["d"] for q in T)
    for mp in names:
        q = [x for x in T if x["map"] == mp]
        k, d, n = sum(x["k"] for x in q), sum(x["d"] for x in q), q[0]["matches"]
        if n < 2 or n == len(ms) or not (K - k + D - d):
            continue
        p = p_value(k, k + d, K - k, K - k + D - d)
        if p >= .05 / len(names):                    # карт несколько, поэтому порог строже
            continue
        kd, other = k / max(d, 1), (K - k) / max(D - d, 1)
        name = mp.replace("de_", "").capitalize()
        out.append(card("bad" if kd < other else "good", "pos", f"{name}: " + ("проседаешь" if kd < other else "твоя карта"),
                        f"K/D {kd:.2f} (матчей: {n}), на остальных картах {other:.2f}.", p, k + d,
                        "На вкладке «Карты» видно, за какую сторону." if kd < other else ""))
    return out


def early_fights(ms, s):
    """Чаще ли остальных дерёшься в начале раунда. Смерти без киллов ничего не говорят, поэтому показываем вместе."""
    out = []
    for side in ("CT", "T"):
        diff, k, d, n, all_o, n_o = [], 0, 0, 0, 0, 0
        for m in ms:
            me = tally([m], lambda m: [s]).get((m["map"], side))
            o = tally([m], lambda m: [x for x in m["players"] if x != s]).get((m["map"], side))
            if not me or not o:
                continue
            diff.append((me["early_k"] + me["early"]) / me["rounds"] - (o["early_k"] + o["early"]) / o["rounds"])
            k, d, n = k + me["early_k"], d + me["early"], n + me["rounds"]
            all_o, n_o = all_o + o["early_k"] + o["early"], n_o + o["rounds"]
        p = p_mean(diff)
        if p is None or p >= .05 / 2 or np.mean(diff) < 0:
            continue
        balance = erfc(abs(k - d) / sqrt(k + d) / sqrt(2)) < .05
        kind = "info" if not balance else "bad" if d > k else "good"
        moments = [moment(m, x) for m in ms for x in m["kills"] if x["enemy"] and x["victim"] == s and x["sec"] < EARLY and side_of(m, s, x) == side]
        out.append(card(kind, "pos", f"За {side} часто дерёшься в начале раунда",
                        f"За первые {EARLY} секунд: киллов {k}, смертей {d} (раундов {n}). Киллов и смертей вместе {k + d}, у остальных за столько же раундов обычно {round(all_o / n_o * n)}.",
                        p, n, {"bad": "Пока ты тут в минусе, первые секунды держи угол и жди инфу.", "info": "Киллов и смертей почти поровну, вывода тут нет."}.get(kind, ""), moments))
    return out


def sure_text(size):
    x, lo, hi = (abs(round(100 * v)) for v in (size if size[0] > 0 else (size[0], size[2], size[1])))
    return f"С поправкой на везение разница около {x}%, скорее всего от {lo} до {hi}."


def insights(ms, s, everything):
    out = map_insights(ms, s) + early_fights(ms, s)

    H = {h["more_title"]: h for h in habits(ms, s)}
    if verdict(H["Зажимаешь издалека и не уходишь"]) == verdict(H["Зажимаешь и не уходишь"]):
        del H["Зажимаешь и не уходишь"]              # про одно и то же: оставляем карточку поточнее
    for h in H.values():
        if not h["more_title"] or verdict(h) not in ("more", "less"):
            continue
        a, b = h["a"] / h["n"], h["b"] / h["q"]
        if abs(a - b) < .2 * min(b, 1 - b):          # отличие есть, но такое маленькое, что на игру не влияет
            continue
        d, (x, lo, hi) = (1 if h["size"][0] > 0 else -1), h["size"]
        if min(d * lo, d * hi) <= 0:                 # с поправкой на везение разницы может и не быть
            continue
        bad, times = a > b, h["more"] if a > b else h["total"] - h["more"]
        out.append(card("bad" if bad else "good", h["area"], h["more_title"] if bad else h["less_title"],
                        f"{round(100 * a)}% {h['what']} ({h['a']} из {h['n']}). У остальных {round(100 * b)}%. "
                        f"{'Чаще' if bad else 'Реже'} остальных в {times} матчах из {h['total']}. " + sure_text(h["size"]),
                        h["p"], h["n"], h["tip"] if bad else "", h["moments"] if bad else []))

    # первые дуэли раунда: в среднем игрок выигрывает половину
    ok, od = (sum(m["players"][s][x] for m in ms) for x in ("open_k", "open_d"))
    p = erfc(abs(ok - od) / sqrt(max(ok + od, 1)) / sqrt(2))
    if p < .05 and ok + od >= 15:
        bad = od > ok
        out.append(card("bad" if bad else "good", "pos", "Проигрываешь первую дуэль раунда" if bad else "Хорошо открываешь раунды",
                        f"Первых киллов {ok}, первых смертей {od}.", p, ok + od, "Не пикай первым без флешки или размена." if bad else "",
                        [moment(m, k) for m in ms for k in m["kills"] if k["enemy"] and k["victim"] == s and k["opening"]] if bad else []))

    W = [q for q in weapons(ms, s) if q["name"] != "Другое"]
    for q in W:
        n, n_o = q["k"] + q["d"], q["k_o"] + q["d_o"]
        p = p_value(q["k"], n, q["k_o"], n_o)
        if n < 15 or p >= .05 / len(W):
            continue
        a, b = q["k"] / n, q["k_o"] / n_o
        out.append(card("bad" if a < b else "good", "micro", f"{q['name']}: " + ("слабее остальных" if a < b else "лучше остальных"),
                        f"Убил: {q['k']}. Умер с этим оружием в руках: {q['d']}. Киллов {round(100 * a)}%, у остальных {round(100 * b)}%.", p, n))

    # микра: место среди игроков матча. Плохим называем только то, что в «Проверке формул» связано с игрой
    link = {r["key"]: r for r in lab(everything)["rows"]}
    for a in aim(ms, s):
        r, q = [x["rank"] for x in a["points"] if x["rank"]], link[a["key"]]
        p = p_mean(r, 5.5)
        if a.get("neutral") or a.get("linked") or (q["rel"] or 0) < .4 or p is None or p >= .003:      # показателей 19, порог строже
            continue
        unit = lambda x: f"{x:.{a['digits']}f}" + ("%" if a["unit"] == "%" else "\u00a0" + a["unit"])  # noqa: E731,B023
        bad, proven = a["rank"] > 5.5, q["kd"] is not None and max(q["kd"], q["adr"]) >= q["need"]
        if bad and not proven:
            continue
        out.append(card("bad" if bad else "good", "micro", a["name"] + (": слабое место" if bad else ": сильная сторона"),
                        f"В среднем {a['rank']:.1f} место из 10 (первое лучшее), матчей {len(r)}. У тебя {unit(a['mine'])}, у остальных обычно {unit(a['others'])}."
                        + ("" if proven else " Влияет ли это на игру, пока не видно."), p, a["count"], a.get("todo") or a["hint"] if bad else ""))
        if len(r) < 15:
            out[-1]["conf"] = "средний"
    order = {"bad": 0, "info": 1, "good": 2}
    return sorted(out, key=lambda q: (order[q["kind"]], q["conf"] != "сильный", q["p"]))


def rank_in(m, s, key):
    """Показатель игрока в одном матче и его место от 1 до 10. Место None = слишком мало примеров."""
    v = {x: p["aim"].get(key, {}).get("all") for x, p in m["players"].items()}
    v = {x: y for x, y in v.items() if y is not None}
    if s not in v or len(v) < 5:
        return None
    names, count = list(v), m["players"][s]["aim"][key]["n"]
    order = rankdata([v[x] if METRICS[key]["better"] == "low" else -v[x] for x in names])
    return dict(me=v[s], rank=rnd(1 + (order[names.index(s)] - 1) * 9 / (len(v) - 1), 1) if count >= 8 else None,
                others=[y for x, y in v.items() if x != s], n=count)


def replay_view(m, s, data, r):
    """Один раунд для просмотра на карте глазами игрока s. data: запись движений из replay.load."""
    team, start = mates(m, s), m["rounds"][r - 1]["start"]
    num = {x: i for i, x in enumerate(data["players"])}
    kills = [dict(t=k["tick"] - start, victim=num.get(k["victim"]), attacker=num.get(k["attacker"]) if k["attacker"] != k["victim"] else None,
                  bot=k["attacker"] is None and k["weapon"] not in ("world", "planted_c4"), weapon=k["weapon"], hs=k["hs"],
                  pos=k["vpos"], sec=k["sec"], place=k["place"]) for k in m["kills"] if k["round"] == r and k["tick"] - start <= data["rounds"][r - 1]["length"]]      # позже только выход из игры
    sides = key_sides(m, s)
    won = [x["winner"] == side for x, side in zip(m["rounds"], sides)]
    return dict(data["rounds"][r - 1], step=data["step"], items=data.get("items"), kills=kills, start=start, end=m["rounds"][r - 1]["end"] - start, side=sides[r - 1], won=won[r - 1], wins=won, sides=sides,
                score=[sum(won[:r - 1]), r - 1 - sum(won[:r - 1])], players=[dict(name=m["players"][x]["name"], me=x == s, mate=x in team) for x in data["players"]])


def match_view(m, s, mine, price=None):
    """Один матч подробно. mine = все матчи этого игрока, чтобы было с чем сравнить. price: (раунд, тик) смерти -> шанс раунда до и после."""
    price = price or {}
    team, sides = mates(m, s), key_sides(m, s)
    rounds = [dict(n=i, side=side, won=r["winner"] == side, kills=0, dead=False) for i, (r, side) in enumerate(zip(m["rounds"], sides), 1)]
    fights = []
    for k in m["kills"]:
        if s not in (k["victim"], k["attacker"]) or not (k["enemy"] or k["victim"] == s):
            continue
        dead = k["victim"] == s
        q = rounds[k["round"] - 1]
        q["dead"] |= dead
        q["kills"] += not dead
        who = m["players"].get(k["attacker"] if dead else k["victim"], {}).get("name") if k["enemy"] else None
        fights.append(dict(moment(m, k), dead=dead, who=who, weapon=k["weapon"], hs=k["hs"], side=side_of(m, s, k), opening=k["opening"], traded=k["traded"],
                           place=k["place"] if dead else k.get("aplace", "?"), alive=[k["alive_v"], k["alive_a"]] if dead else [k["alive_a"], k["alive_v"]],
                           last=k["mate_m"] is None, blind=bool(k.get("blind")), reload=bool(k.get("reload")), stayed=k["stayed"], chance=price.get((k["round"], k["tick"])) if dead else None))
    micro = []
    for key, info in METRICS.items():
        q = rank_in(m, s, key)
        if q:
            usual = [x["players"][s]["aim"].get(key, {}).get("all") for x in mine if x["id"] != m["id"]]
            usual = [x for x in usual if x is not None]
            micro.append(dict(key=key, name=info["name"], group=info["group"], unit=info["unit"], digits=info["digits"], neutral=info.get("neutral", False),
                              better=info["better"], me=q["me"], rank=q["rank"], n=q["n"], usual=rnd(np.median(usual), 3) if usual else None))
    table = [dict({x: p[x] for x in ("name", "k", "d", "a", "adr", "kast", "open_k", "open_d")}, id=i, me=i == s, mate=i == s or i in team) for i, p in m["players"].items()]
    return dict(match=match_row(m, s), rounds=rounds, fights=fights, micro=micro, players=sorted(table, key=lambda p: (not p["mate"], -p["adr"])))


def aim(ms, s):
    out = []
    for key, info in METRICS.items():
        pts = []
        for m in ms:
            q = rank_in(m, s, key)
            if q:
                pts.append(dict(q, match=m["id"], map=m["map"], date=m["date"]))
        if pts:
            ranks = [p["rank"] for p in pts if p["rank"]]
            out.append(dict(key=key, **info, points=pts, rank=rnd(np.mean(ranks), 1) if ranks else None, count=sum(p["n"] for p in pts),
                            mine=round(float(np.average([p["me"] for p in pts], weights=[max(p["n"], 1) for p in pts])), info["digits"]),
                            others=round(float(np.median([y for p in pts for y in p["others"]])), info["digits"])))
    return out


def lab(matches):
    """Проверка формул на всех игроках всех демок."""
    P = [(m, p) for m in matches for p in m["players"].values()]
    rows = []
    for key, info in METRICS.items():
        q = [(p["aim"][key], p["k"] / max(p["d"], 1), p["adr"]) for m, p in P if p["aim"].get(key, {}).get("all") is not None]
        half = [(a["odd"], a["even"]) for a, _, _ in q if a["odd"] is not None and a["even"] is not None]
        r = dict(key=key, name=info["name"], group=info["group"], linked=info.get("linked", False), hint=info["hint"], n=len(q), rel=None, kd=None, adr=None)
        if len(half) >= 10:
            c = spearmanr(*zip(*half))[0]
            r["rel"] = rnd(2 * c / (1 + c)) if np.isfinite(c) and c > 0 else 0
            sign = -1 if info["better"] == "low" else 1     # плюс = «лучше показатель, лучше игра»
            r["kd"] = rnd(sign * spearmanr([a["all"] for a, _, _ in q], [k for _, k, _ in q])[0])
            r["adr"] = rnd(sign * spearmanr([a["all"] for a, _, _ in q], [d for _, _, d in q])[0])
        r["need"] = rnd(2 / sqrt(max(len(q), 1)))           # слабее этого = не отличить от случайности
        rows.append(r)
    return dict(n=len(P), demos=len(matches), rows=rows)
