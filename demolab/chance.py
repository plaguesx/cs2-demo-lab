"""Шанс выиграть раунд по числу живых и бомбе: сколько стоила каждая смерть. И шанс, что смерть разменяют."""
from itertools import groupby
import numpy as np
from .duels import TICK, solve
from .patterns import p_mean


def features(ct, t, sec, planted, since):
    """since = сколько секунд стоит бомба. Экономики в данных нет, поэтому эко-раунд выглядит дороже, чем есть."""
    ct, t, sec, planted, since = (np.asarray(x, float) for x in (ct, t, sec, planted, since))
    d, early = t - ct, (1 - planted) * sec / 115
    return np.c_[np.ones(len(d)), d, np.log(t / ct), planted, planted * d, planted * since / 40, early, early ** 2]


def steps(m, plants):
    """По раундам: каждая группа смертей в один тик и сколько было живых до неё. plants: тик установки в каждом раунде."""
    for i, r in enumerate(m["rounds"], 1):
        live = {"CT": 0, "T": 0}
        for p in m["players"].values():
            if (p.get("here") or "1" * i)[i - 1] == "1":
                live["CT" if p["sides"][i - 1] == "C" else "T"] += 1
        plant = plants[i - 1]
        kills = sorted((k for k in m["kills"] if k["round"] == i and not k["after_end"]), key=lambda k: k["tick"])
        for tick, group in groupby(kills, key=lambda k: k["tick"]):
            group, before, tick = list(group), dict(live), tick - r["start"]
            for k in group:
                live[k["side"]] = max(live[k["side"]] - 1, 0)
            down = plant is not None and plant <= tick
            yield dict(round=i, kills=group, before=before, after=dict(live), sec=tick / TICK, planted=down, since=(tick - plant) / TICK if down else 0, won=r["winner"])


def model(matches, plants):
    """Учится на раундах всех матчей. Состояния берём до и после каждой смерти."""
    rows, won = [], []
    for m in matches:
        if not plants.get(m["id"]):
            continue
        for x in steps(m, plants[m["id"]]):
            for live in (x["before"], x["after"]):
                if live["CT"] and live["T"]:
                    rows.append((live["CT"], live["T"], x["sec"], x["planted"], x["since"]))
                    won.append(x["won"] == "T")
    return solve(features(*zip(*rows)), np.array(won, float), 1.) if len(rows) > 500 else None


def t_wins(b, live, x):
    """Шанс T выиграть раунд. Когда сторона перебита, решает бомба."""
    if not live["CT"]:
        return 1.
    if not live["T"]:
        # спецназу ещё надо разминировать: чем дольше стоит бомба, тем реже он успевает (посчитано по раундам из демок)
        return float(np.interp(x["since"], [0, 20, 25, 32, 36], [0, 0, .18, .7, 1])) if x["planted"] else 0.
    return float(1 / (1 + np.exp(-(features([live["CT"]], [live["T"]], [x["sec"]], [x["planted"]], [x["since"]]) @ b)[0])))


def costs(b, m, plants, s):
    """Смерти игрока s: (раунд, тик) -> [шанс его команды до, после], в процентах."""
    out = {}
    if b is None or not plants:
        return out
    for x in steps(m, plants):
        for k in x["kills"]:
            if k["victim"] != s:
                continue
            after = dict(x["before"])
            after[k["side"]] = max(after[k["side"]] - 1, 0)          # только его смерть, даже если в этот тик умер кто-то ещё
            pair = [t_wins(b, x["before"], x), t_wins(b, after, x)]
            was, now = (v if k["side"] == "T" else 1 - v for v in pair)
            out[(k["round"], k["tick"])] = [round(100 * was), round(100 * min(was, now))]        # своя смерть шанс не поднимает
    return out


NEAR = [(0, 4), (4, 8), (8, 12), (12, 16), (16, 24), (24, 40), (40, 999)]


def dear(b, ms, plants, s, last=10, top=8):
    """Самые дорогие смерти за последние матчи. Разменянные не берём: там потерю тут же вернули."""
    out = []
    for m in ms[-last:]:
        price = costs(b, m, plants.get(m["id"]), s)
        for k in m["kills"]:
            c = price.get((k["round"], k["tick"]))
            if k["victim"] == s and k["enemy"] and not k["traded"] and c and c[0] > c[1]:
                out.append(dict(match=m["id"], file=m["file"], map=m["map"], date=m["date"], round=k["round"], sec=k["sec"], tick=k["tick"], chance=c, alive=[k["alive_v"], k["alive_a"]], place=k["place"]))
    return sorted(out, key=lambda q: q["chance"][1] - q["chance"][0])[:top]


def deaths(b, ms, plants, s):
    """Каждая смерть игрока для списка раундов: матч -> тик -> место, живые, оружие, метры, голова, шанс до и после (None, если не посчитать)."""
    out = {}
    for m in ms:
        price = costs(b, m, plants.get(m["id"]), s)
        out[m["id"]] = {k["tick"]: dict(place=k["place"], alive=[k["alive_v"], k["alive_a"]], weapon=k["weapon"], dist=k.get("dist"), hs=k["hs"], chance=price.get((k["round"], k["tick"])))
                        for k in m["kills"] if k["victim"] == s and k["enemy"]}
    return out


def trades(matches, ms, s):
    """Почему тебя разменивают или нет: дело в том, где ты умираешь, или в тиммейтах."""
    def rows(source, ok):
        K = [(i, k) for i, m in enumerate(source) for k in m["kills"] if k["enemy"] and not k["after_end"] and k["mate_m"] is not None and ok(k)]
        d = np.array([k["mate_m"] for _, k in K], float)
        X = np.c_[np.ones(len(K)), np.minimum(d, 50) / 10, np.log1p(d), [k["alive_v"] for _, k in K], [k["alive_a"] for _, k in K], [k["side"] == "CT" for _, k in K], [k["sec"] / 60 for _, k in K]]
        return np.array([i for i, _ in K], int), d, X, np.array([k["traded"] for _, k in K], float)
    _, od, OX, oy = rows(matches, lambda k: k["victim"] != s)
    if len(oy) < 500:
        return None
    b = solve(OX, oy, 1.)
    i, d, X, y = rows(ms, lambda k: k["victim"] == s)
    if len(y) < 50:
        return None
    hope = 1 / (1 + np.exp(-X @ b))
    gap = [(y - hope)[i == g].mean() for g in sorted(set(i))]
    p, state = p_mean(gap), "few"
    if p is not None:
        edge = 1.96 * np.std(gap, ddof=1) / np.sqrt(len(gap))
        state = "differs" if p < .01 else "same" if abs(np.mean(gap)) + edge < .04 else "unclear"
    real, usual, spot = 100 * y.mean(), 100 * hope.mean(), 100 * oy.mean()
    curve = [dict(a=a, b=z, others=round(100 * oy[(od >= a) & (od < z)].mean()), mine=round(100 * ((d >= a) & (d < z)).mean()), usual=round(100 * ((od >= a) & (od < z)).mean())) for a, z in NEAR if ((od >= a) & (od < z)).any()]
    return dict(n=len(y), real=round(real), hope=round(usual), others=round(spot), state=state, curve=curve)
