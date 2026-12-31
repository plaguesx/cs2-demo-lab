"""Кривая наводки: как прицел шёл к голове врага перед первой пулей. Записываем при разборе демки (лежит рядом с движениями), рисует web/app.js.

Время считаем от первой пули назад, а не от появления врага: игра отмечает врага поздно, когда прицел уже почти на месте."""
import numpy as np
from scipy.stats import ttest_ind

TICK = 64
BEFORE, AFTER = 32, 16       # сколько тиков записываем до и после первой пули
NEAR, SLIP = 1.5, 1.5        # был ближе NEAR градусов к голове и отъехал хотя бы на SLIP: отмечаем


def wrap(a):
    return (a + 180) % 360 - 180


def angles(dx, dy, dz):
    return np.degrees(np.arctan2(dy, dx)), -np.degrees(np.arctan2(dz, np.hypot(dx, dy)))


USUAL, LONGEST = 6, 16       # обычная задержка в тиках и самая большая, какую проверяем
POINT = {"head": 62, "chest": 50, "stomach": 40}


def delay(g, P, hits, ticks):
    """На сколько тиков позже игрок видит врага: пинг и сглаживание. Сервер это учитывает, когда засчитывает попадание, поэтому
    ищем сдвиг, при котором прицел в момент попаданий ближе всего к врагу. hits: попадания игрока. Возвращает (тиков, по скольким попаданиям)."""
    rows = []
    for e, tick, part in zip(hits.user_steamid, hits.tick, hits.hitgroup) if "hitgroup" in hits else ():
        i = int(np.searchsorted(ticks, tick))
        if e not in P or part not in POINT or not 32 <= i < len(ticks):
            continue
        ge, j = P[e], i - np.arange(LONGEST + 1)
        x, y, z = (ge[c].values[j].astype(float) for c in "XYZ")
        if not np.isfinite(x).all() or np.hypot(x[0] - x[-1], y[0] - y[-1]) / LONGEST * TICK < 60:      # враг стоял: сдвиг ничего не меняет
            continue
        eye = g.Z.values[i] + 64 - 18 * np.nan_to_num(g.duck_amount.values[i])
        to, up = angles(x - g.X.values[i], y - g.Y.values[i], z + POINT[part] - 16 * np.nan_to_num(ge.duck_amount.values[j]) - eye)
        rows.append(np.minimum(np.hypot(wrap(to - g.yaw.values[i]) * np.cos(np.radians(up)), up - g.pitch.values[i]), 6))
    return (int(np.argmin(np.mean(rows, axis=0))) if len(rows) >= 10 else USUAL), len(rows)


def line(g, ge, i, lag):
    """Прицел игрока g вокруг головы врага ge возле тика i, градусы: x вправо, y вверх. lag: на столько тиков позже игрок видит врага.
    slip: прицел был у головы и отъехал. [когда был, когда отъехал, сколько было, сколько стало, вклад мышки, своего шага, врага]"""
    w = np.arange(i - BEFORE, min(i + AFTER + 1, len(g)))
    if w[0] < lag:
        return None
    j = w - lag
    X, Y, Z = (g[c].values[w].astype(float) for c in "XYZ")
    x, y, z = (ge[c].values[j].astype(float) for c in "XYZ")
    Z = Z + 64 - 18 * np.nan_to_num(g.duck_amount.values[w])
    z = z + 62 - 16 * np.nan_to_num(ge.duck_amount.values[j])
    yaw, pitch = g.yaw.values[w].astype(float), g.pitch.values[w].astype(float)
    to, up = angles(x - X, y - Y, z - Z)
    cx, cy = wrap(to - yaw) * np.cos(np.radians(up)), up - pitch
    ok = np.isfinite(cx) & np.isfinite(cy)
    if not ok[:BEFORE + 1].all():
        return None
    n = len(w) if ok.all() else int(np.argmin(ok))
    d = np.hypot(cx, cy)[:BEFORE + 1]
    slip, best = None, SLIP
    for v in range(1, BEFORE + 1):
        u = int(np.argmin(d[:v]))
        if d[u] <= NEAR and d[v] - d[u] >= best:
            best = d[v] - d[u]
            k = np.cos(np.radians(up[v]))
            way = np.array([cx[v], cy[v]]) / d[v]                       # куда отъехал
            mid = angles(x[u] - X[v], y[u] - Y[v], z[u] - Z[v])         # враг стоит, шагнул только ты
            part = lambda a, b: float(np.dot(way, [wrap(b[0] - a[0]) * k, b[1] - a[1]]))  # noqa: E731
            slip = [u - BEFORE, v - BEFORE, *(round(float(q), 1) for q in (d[u], d[v], part((yaw[v], pitch[v]), (yaw[u], pitch[u])),
                    part((to[u], up[u]), mid), part(mid, (to[v], up[v]))))]
    whole = lambda a: [int(q) for q in np.round(a[:n] * 100)]  # noqa: E731
    return dict(x=whole(cx), y=whole(cy), dist=round(float(np.hypot(x[BEFORE] - X[BEFORE], y[BEFORE] - Y[BEFORE]) / 39.37), 1), slip=slip)


def view(m, s, data):
    """Дуэли игрока s в матче для страницы матча. None = демка разобрана старой версией."""
    rows = (data or {}).get("aim")
    if rows is None:
        return None
    out = []
    for q in rows.get(s, []):
        end = next((k for k in m["kills"] if k["enemy"] and 0 <= k["tick"] - q["tick"] < 3 * TICK and {k["attacker"], k["victim"]} == {s, q["foe"]}), None)
        out.append(dict({k: v for k, v in q.items() if k != "foe"}, who=m["players"].get(q["foe"], {}).get("name", "?"), won=None if not end else end["attacker"] == s,
                        match=m["id"], sec=round((q["tick"] - m["rounds"][q["round"] - 1]["start"]) / TICK, 1), file=m["file"], map=m["map"]))
    return out


FEW, LONG = 5, 30            # столько матчей нужно после смены настройки и столько последних берём до неё
AIM = (("first_err", "Промах первой пули", "°", 2), ("xhair", "Прицел мимо головы при встрече", "°", 1))


def ms_of(m, s):
    """Задержка игрока в матче, миллисекунды. None = попаданий по движущимся врагам мало или матч разобран старой версией."""
    q = m["players"][s].get("lag") or {}
    return q["ticks"] * 1000 / TICK if q.get("n", 0) >= 10 else None


def shift(a, b):
    """Средние до и после, разница с разбросом 95% и вероятность, что это случайность. Проверяем по матчам."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    out = dict(before=float(a.mean()) if len(a) else None, after=float(b.mean()) if len(b) else None, p=None, lo=None, hi=None)
    if min(len(a), len(b)) >= FEW and np.ptp(a) > 0:
        t = ttest_ind(b, a)                  # разброс у обеих сторон общий: по пяти матчам отдельно его не оценить
        out.update(p=float(t.pvalue), lo=float(t.confidence_interval().low), hi=float(t.confidence_interval().high))
    return out


def net(ms, s, change=None):
    """Блок «Задержка картинки»: по матчам, рядом с остальными, и до/после смены настройки сети (change: "2026-12-31 19:30")."""
    ms = sorted((m for m in ms if s in m["players"]), key=lambda m: m["date"])
    points = []
    for m in ms:
        me = ms_of(m, s)
        if me is not None:
            points.append(dict(me=me, others=[v for o in m["players"] if o != s and (v := ms_of(m, o)) is not None], match=m["id"], map=m["map"], date=m["date"]))
    if not points:
        return None
    others = [v for p in points for v in p["others"]]
    out = dict(points=points, mine=float(np.median([p["me"] for p in points])), others=float(np.median(others)) if others else None, change=None)
    if change:
        old, new = [m for m in ms if m["date"] <= change][-LONG:], [m for m in ms if m["date"] > change]
        val = lambda q, f: [v for m in q if (v := f(m)) is not None]  # noqa: E731
        lag = [val(q, lambda m: ms_of(m, s)) for q in (old, new)]
        aim = []
        for key, name, unit, digits in AIM:
            a, b = (val(q, lambda m: (m["players"][s]["aim"].get(key) or {}).get("all") if m["players"][s].get("lag") else None) for q in (old, new))
            aim.append(dict(shift(a, b), name=name, unit=unit, digits=digits))
        out["change"] = dict(shift(*lag), at=change, old=len(lag[0]), new=len(lag[1]), few=FEW, aim=aim)
    return out
