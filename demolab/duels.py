"""Дуэли: собирает по каждой положение обоих игроков и сам ищет ситуации, где ты проигрываешь чаще, чем должен."""
import json, os
from itertools import combinations
import numpy as np

FORMAT = 1               # поменял, что записываем про дуэль: подними, файлы в data/duels пересчитаются
HZ, TICK, UNITS = 8, 64, 39.37
FIELDS = ["round", "tick", "sec", "me", "foe", "won", "side", "place", "dist", "gun", "foe_gun", "opening", "planted",
          "mate", "mates", "foes", "off", "foe_off", "move", "foe_move", "hp", "foe_hp", "up", "near", "after", "smoke"]
GUNS = [("rifle", "ak47 m4a1 m4a1_silencer m4a1_silencer_off galilar famas aug sg556|AK-47|M4A4|M4A1-S|Galil AR|FAMAS|AUG|SG 553"),
        ("awp", "awp|AWP"),
        ("pistol", "deagle usp_silencer usp_silencer_off hkp2000 glock p250 tec9 fiveseven cz75a elite revolver|Desert Eagle|USP-S|P2000|Glock-18|P250|Tec-9|Five-SeveN|CZ75-Auto|Dual Berettas|R8 Revolver"),
        ("smg", "mac10 mp9 mp7 mp5sd ump45 p90 bizon|MAC-10|MP9|MP7|MP5-SD|UMP-45|P90|PP-Bizon")]
GUN = {w: g for g, text in GUNS for i, part in enumerate(text.split("|")) for w in (part.split() if i == 0 else [part])}


def about(m, rep):
    """Все дуэли матча: по две строки на каждую, глазами убийцы и глазами жертвы.
    Положение берём за секунду до смерти: в сам момент оно уже зависит от того, кто победил."""
    ids, out = rep["players"], []
    num = {s: i for i, s in enumerate(ids)}
    r1 = lambda x: None if x != x else round(float(x), 1)  # noqa: E731
    plants = []
    for ri, (rd, R) in enumerate(zip(m["rounds"], rep["rounds"]), 1):
        plant = min((b[1] for b in R["bomb"] if b[0] == "planted"), default=None)
        plants.append(plant)
        kills = [k for k in m["kills"] if k["round"] == ri]
        duels = [k for k in kills if k["enemy"] and not k["after_end"] and k["attacker"] in num and k["victim"] in num]
        if not duels:
            continue
        P = np.array([[row[c] for c in ("x", "y", "z", "a", "hp")] for row in R["moves"]], float)       # игрок, что, время
        team = [m["players"][s]["sides"][ri - 1] if s in m["players"] else "?" for s in ids]
        for k in duels:
            t = k["tick"] - rd["start"]
            i = max(min(t // HZ, P.shape[2] - 1) - HZ, 0)
            before = max(i - HZ, 0)
            now, side = P[:, :, i], {}
            for s, e in ((k["attacker"], k["victim"]), (k["victim"], k["attacker"])):
                a, b = num[s], num[e]
                gap = np.linalg.norm(now[:, :3] - now[a, :3], axis=1) / UNITS
                live = now[:, 4] > 0
                mates = [gap[x] for x in range(len(ids)) if x != a and team[x] == team[a] and live[x]]
                foes = [gap[x] for x in range(len(ids)) if team[x] != team[a] and live[x]]
                to = np.degrees(np.arctan2(now[b, 1] - now[a, 1], now[b, 0] - now[a, 0]))
                side[s] = dict(mate=r1(min(mates, default=np.nan)), mates=len(mates), foes=len(foes), off=r1(abs((now[a, 3] - to + 180) % 360 - 180)),
                               move=r1(np.linalg.norm(now[a, :2] - P[a, :2, before]) / UNITS), hp=int(now[a, 4]), up=r1((now[a, 2] - now[b, 2]) / UNITS),
                               near=int(sum(x < 20 for x in foes)), after=any(q["attacker"] == s and q["enemy"] and 0 < k["tick"] - q["tick"] <= 8 * TICK for q in kills),
                               smoke=any(q[0] == "smoke" and q[1] < t < q[2] and np.hypot(q[3] - now[a, 0], q[4] - now[a, 1]) / UNITS < 6 for q in R["things"]))
            gun = {k["attacker"]: GUN.get(k["weapon"], "other"), k["victim"]: GUN.get(k["vweapon"], "other")}
            for s, e in ((k["attacker"], k["victim"]), (k["victim"], k["attacker"])):
                won, x, y = s == k["attacker"], side[s], side[e]
                row = dict(x, round=ri, tick=k["tick"], sec=k["sec"], me=s, foe=e, won=int(won), side="CT" if team[num[s]] == "C" else "T", place=k["aplace"] if won else k["place"],
                           dist=k["dist"], gun=gun[s], foe_gun=gun[e], opening=int(k["opening"]), planted=int(plant is not None and plant <= t),
                           foe_off=y["off"], foe_move=y["move"], foe_hp=y["hp"], after=int(x["after"]), smoke=int(x["smoke"]))
                out.append([row[c] for c in FIELDS])
    return dict(format=FORMAT, plants=plants, rows=out)


def get(folder, m, load_replay):
    """Дуэли матча с диска, а если их ещё нет, то из записи движений. None = записи нет."""
    path = folder / (m["id"] + ".json")
    key = [FORMAT, m["version"], len(m["kills"]), len(m["rounds"])]
    try:
        d = json.loads(path.read_text("utf-8"))
        if d.get("key") == key:
            return d
    except (OSError, ValueError):
        pass
    rep = load_replay(m["id"])
    if not rep or len(rep["rounds"]) != len(m["rounds"]):
        return None
    d = dict(about(m, rep), key=key)
    folder.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(d, separators=(",", ":"), allow_nan=False), "utf-8")
    os.replace(tmp, path)
    return d


# ---------- поиск ----------
MANY = 100               # ситуации, где у тебя меньше дуэлей, не проверяем: ошибиться слишком легко
SPOT = 40                # для «где чаще дерёшься» хватает и меньшего
GAMES = 10               # и в скольких матчах это было
SURE = .03               # с учётом всех проверок сразу. У случайного игрока ложный вывод выходит примерно в 1 случае из 20
HINT = .3                # слабее этого подозрение не показываем: такие выходят и у случайного игрока
SMALL = 5                # разница меньше пяти процентов побед на игру почти не влияет


def table(ms, data):
    """Дуэли многих матчей одной таблицей: столбец -> массив."""
    rows = [(i, *r) for i, m in enumerate(ms) if data.get(m["id"]) for r in data[m["id"]]["rows"]]
    if not rows:
        return None
    T = {}
    for name, col in zip(["match", *FIELDS], zip(*rows)):
        T[name] = np.array(col) if name in ("me", "foe", "side", "place", "gun", "foe_gun") else np.array([np.nan if v is None else v for v in col], float)
    T["match"] = T["match"].astype(int)
    T["map"] = np.array([m["map"] for m in ms])[T["match"]]
    return T


def situations(T):
    """Ситуации для перебора: (группа, раздел, как назвать, совет, где это так). Из одной группы пару не составляем."""
    d, go, foe_go, more = T["dist"], T["move"], T["foe_move"], T["mates"] + 1 - T["foes"]
    S = [("dist", "micro", "ближе 8 м", "", d < 8), ("dist", "micro", "8–15 м", "", (d >= 8) & (d < 15)),
         ("dist", "micro", "15–25 м", "", (d >= 15) & (d < 25)), ("dist", "micro", "дальше 25 м", "Издалека стреляй по 2–3 пули или подойди ближе под смоком.", d >= 25),
         ("move", "micro", "ты стоишь, враг выходит на тебя", "Не держи один и тот же угол долго. Смещайся и иногда выглядывай первым, выходящий видит врага раньше.", (go < .75) & (foe_go > 1.5)),
         ("move", "micro", "ты выходишь, враг стоит", "Выходи с флешкой или вместе со своим.", (go > 1.5) & (foe_go < .75)),
         ("move", "micro", "вы оба двигаетесь", "Остановись до первой пули.", (go > 1.5) & (foe_go > 1.5)),
         ("gun", "micro", "у тебя винтовка", "", T["gun"] == "rifle"), ("gun", "micro", "у тебя AWP", "", T["gun"] == "awp"),
         ("gun", "micro", "у тебя пистолет", "", T["gun"] == "pistol"), ("gun", "micro", "у тебя ПП", "", T["gun"] == "smg"),
         ("foe", "micro", "у врага винтовка", "", T["foe_gun"] == "rifle"), ("foe", "micro", "у врага AWP", "", T["foe_gun"] == "awp"),
         ("foe", "micro", "у врага пистолет", "", T["foe_gun"] == "pistol"), ("foe", "micro", "у врага ПП", "", T["foe_gun"] == "smg"),
         ("off", "pos", "враг не там, куда ты смотрел", "Реже проходи углы не глядя и слушай шаги за спиной.", T["off"] > 45),
         ("side", "pos", "за CT", "", T["side"] == "CT"), ("side", "pos", "за T", "", T["side"] == "T"),
         ("time", "pos", "первые 25 секунд", "Подожди инфу или флешку от своих.", T["sec"] < 25), ("time", "pos", "25–50-я секунда", "", (T["sec"] >= 25) & (T["sec"] < 50)),
         ("time", "pos", "после 50-й секунды", "", T["sec"] >= 50), ("bomb", "pos", "бомба стоит", "", T["planted"] == 1),
         ("mate", "pos", "свой ближе 8 м", "", T["mate"] < 8), ("mate", "pos", "свой в 8–20 м", "", (T["mate"] >= 8) & (T["mate"] < 20)),
         ("mate", "pos", "свой дальше 20 м", "Дерись там, где тебя успеют разменять.", T["mate"] >= 20), ("mate", "pos", "ты остался один", "", T["mates"] == 0),
         ("team", "pos", "ваших больше", "Когда вас больше, пусть враг идёт на вас.", more > 0), ("team", "pos", "ваших меньше", "В меньшинстве не выходи один на один без нужды.", more < 0),
         ("near", "pos", "рядом два врага или больше", "Займи угол, откуда виден только один из них.", T["near"] >= 2),
         ("after", "pos", "ты только что убил", "Уходи с этого места, тебя уже слышали.", T["after"] == 1), ("open", "pos", "первая дуэль раунда", "", T["opening"] == 1),
         ("up", "pos", "ты выше врага", "", T["up"] > 1.5), ("up", "pos", "ты ниже врага", "", T["up"] < -1.5), ("smoke", "pos", "рядом с тобой смок", "", T["smoke"] == 1)]
    return S


def solve(X, y, ridge=3.):
    """Логистическая регрессия: по признакам X предсказывает шанс, что y = 1."""
    b = np.zeros(X.shape[1])
    for _ in range(30):
        p = 1 / (1 + np.exp(-X @ b))
        step = np.linalg.solve((X * (p * (1 - p))[:, None]).T @ X + ridge * np.eye(len(b)), X.T @ (y - p) - ridge * b)
        b += step
        if np.abs(step).max() < 1e-7:
            break
    return b


def features(T, S):
    """По чему предсказываем дуэль: все ситуации, где важна сама обстановка, плюс HP обоих и куда смотрел враг."""
    cols = [q[-1] for q in S if q[0] != "bomb"]
    bomb, ct = T["planted"] == 1, T["side"] == "CT"           # бомба помогает T и мешает CT, поэтому порознь
    return np.c_[np.ones(len(T["won"])), np.array(cols, float).T, bomb & ct, bomb & ~ct, T["hp"] < 50, T["foe_hp"] < 50, T["foe_off"] > 45]


def by_match(T, rows, G):
    """Матрица «матч x моя дуэль»: умножаешь на неё и получаешь суммы по матчам."""
    H = np.zeros((G, len(rows)))
    H[T["match"][rows], np.arange(len(rows))] = 1
    return H


def luck(M, times=5000):
    """M: ситуация x матч. Наугад меняем знак у целых матчей: так видно, какая разница выходит просто от везения.
    Сравниваем с самой большой из всех ситуаций сразу, поэтому перебор не создаёт ложных находок."""
    se = np.sqrt((M ** 2).sum(1))
    t = np.divide(M.sum(1), se, out=np.zeros(len(M)), where=se > 0)
    flips = np.random.default_rng(1).choice([-1., 1.], (times, M.shape[1]))
    top = np.abs(np.divide(flips @ M.T, se, out=np.zeros((times, len(M))), where=se > 0)).max(1)
    return t, (1 + (top[:, None] >= np.abs(t)).sum(0)) / (times + 1), float(np.quantile(top, 1 - SURE))


EMPTY = dict(games=0, need=GAMES, found=[], maybe=[], often=[], tested=0, sees=None, won=None, hope=None)


def find(T, ms, s, times=5000):
    """Перебирает ситуации и их пары. Возвращает доказанное, подозрения и то, где ты дерёшься чаще или реже других."""
    mine = np.flatnonzero(T["me"] == s)
    rest = (T["me"] != s) & (T["foe"] != s)         # твои соперники в дуэлях с тобой это ты же, но наоборот: их не берём
    games = len(set(T["match"][mine]))
    if games < GAMES or rest.sum() < 1000:
        return dict(EMPTY, games=games)
    S, G = situations(T), len(ms)
    X = features(T, S)
    guess = 1 / (1 + np.exp(-X @ solve(X[rest], T["won"][rest])))
    H, won, hope = by_match(T, mine, G), T["won"][mine], guess[mine]
    left, miss = won - hope, (T["won"] - guess)[rest]
    level = left.mean()                              # твой общий уровень: ищем, где ты хуже или лучше самого себя
    masks = [((q,), q[-1]) for q in S] + [((a, b), a[-1] & b[-1]) for a, b in combinations(S, 2) if a[0] != b[0]]
    keep, shift = [], []
    for names, w in masks:                           # отбираем только по числу дуэлей, на победы тут не смотрим
        v = w[mine]
        if v.sum() >= MANY and (H @ v > 0).sum() >= GAMES and v.mean() < .9 and w[rest].any():
            keep.append((names, v))
            shift.append(level + miss[w[rest]].mean())       # второе: на сколько модель ошибается в этой ситуации у остальных
    found, maybe, sees = [], [], None
    if keep:
        V = np.array([v for _, v in keep], float)
        M = (V * (left - np.array(shift)[:, None])) @ H.T
        t, p, need = luck(M, times)
        # какую просадку в обычной ситуации поиск заметил бы в 8 случаях из 10 (запас 5% подобран на искусственных просадках)
        strict = need / np.sqrt(max(1 - need ** 2 / games, .05))       # сама просадка тоже увеличивает разброс
        sees = round(105 * float(np.median([(strict + .84) * np.sqrt((M[i] ** 2).sum()) / v.sum() for i, (_, v) in enumerate(keep)])))
        taken = []
        for i in np.argsort(-np.abs(t)):
            names, v = keep[i]
            gap = 100 * (left[v].mean() - shift[i])
            if abs(t[i]) < 2 or abs(gap) < SMALL:
                continue
            if any((v & u).sum() > .5 * min(v.sum(), u.sum()) for u in taken):       # это почти те же дуэли, что и в прошлой строке
                continue
            taken.append(v)
            lost = [j for j in mine[v] if not T["won"][j]]
            row = dict(area="pos" if any(q[1] == "pos" for q in names) else "micro", what=", ".join(q[2] for q in names), n=int(v.sum()), games=int((H @ v > 0).sum()), won=round(100 * won[v].mean()),
                       hope=round(100 * (hope[v].mean() + shift[i])), gap=round(float(gap), 1), p=round(float(p[i]), 4), bad=bool(gap < 0), tip=next((q[3] for q in names if q[3]), "") if gap < 0 else "",
                       more=max(int(np.ceil(games * (need / abs(t[i])) ** 2)) - games, 1), moments=[moment(T, ms, j) for j in lost] if gap < 0 else [])
            (found if p[i] < SURE else maybe).append(row)
    return dict(games=games, need=GAMES, found=found, maybe=[q for q in maybe if q["bad"] and q["p"] < HINT][:3], often=often(T, ms, s, S, mine, rest, H, times), tested=len(keep), sees=sees, won=round(100 * won.mean()), hope=round(100 * hope.mean()))


def often(T, ms, s, S, mine, rest, H, times):
    """Где ты дерёшься чаще или реже остальных. Сравниваем внутри матча и отдельно за каждую сторону."""
    G = len(ms)
    places = [("place", "pos", f"{mp}|{pl}", "", (T["map"] == mp) & (T["place"] == pl)) for mp, pl in sorted(set(zip(T["map"][mine], T["place"][mine]))) if pl != "?"]
    keep = [q for q in S if q[0] not in ("side", "gun", "foe")] + places
    keep = [q for q in keep if q[-1][mine].sum() >= SPOT and (H @ q[-1][mine] > 0).sum() >= GAMES / 2]
    if not keep:
        return []
    M = np.zeros((len(keep), G))
    count = lambda w: np.bincount(T["match"][w], minlength=G)  # noqa: E731
    me = T["me"] == s
    for side in ("CT", "T"):
        on = T["side"] == side
        a, b = count(me & on), count(rest & on)
        for i, q in enumerate(keep):
            M[i] += count(me & on & q[-1]) - a * np.divide(count(rest & on & q[-1]), b, out=np.zeros(G), where=b > 0)
    t, p, _ = luck(M, times)
    out = []
    for i in np.argsort(p):
        q, n = keep[i], int((me & keep[i][-1]).sum())
        usual = n - M[i].sum()
        if p[i] >= SURE or abs(M[i].sum()) < .15 * max(usual, 1):
            continue
        out.append(dict(area=q[1], what=q[2], place=q[0] == "place", n=n, usual=round(usual), won=round(100 * T["won"][me & q[-1]].mean()), others=round(100 * T["won"][rest & q[-1]].mean()) if (rest & q[-1]).any() else None,
                        p=round(float(p[i]), 4), moments=[moment(T, ms, j) for j in mine if q[-1][j] and not T["won"][j]] if q[0] == "place" else []))
    return out


def moment(T, ms, j):
    m = ms[T["match"][j]]
    return dict(match=m["id"], file=m["file"], map=m["map"], round=int(T["round"][j]), sec=float(T["sec"][j]), tick=int(T["tick"][j]))
