"""Сравнение с профи. Их цифры лежат в pros.json рядом: собирает tools/make_pros.py, сами демки людям не нужны.

Матчей у профи мало, и выбраны удачные, поэтому здесь нет ни общего балла, ни места: только разница и видно ли её за случайностью."""
import json
from pathlib import Path
import numpy as np
from scipy.stats import ttest_ind
from . import parse
from .metrics import METRICS

FILE = Path(__file__).with_name("pros.json")
MICRO = [k for k, v in METRICS.items() if not v.get("linked")]      # дуэли не берём: там всё решает уровень соперников
BASE = (("kd", "K/D", "убийств на одну смерть", "", 2), ("adr", "ADR", "урон за раунд", "", 0), ("kast", "KAST", "раунды с пользой", "%", 0), ("hs", "Хедшоты", "доля киллов в голову", "%", 0))
ENOUGH = 8           # столько примеров нужно в матче, чтобы он участвовал в проверке
SURE = .005          # ячеек на странице около 50, поэтому порог строгий. Проверено на матчах, где разницы нет


def row(m, s):
    """Один матч игрока: всё, что нужно для сравнения, без ников и номеров."""
    p = m["players"][s]
    aim = {k: [q["all"], q["n"]] for k in MICRO if (q := (p.get("aim") or {}).get(k)) and q.get("all") is not None and q.get("n")}
    return dict(map=m["map"], rounds=len(m["rounds"]), k=p["k"], d=p["d"], hs=p["hs"], adr=p["adr"], kast=p["kast"], aim=aim)


def spread(num, den):
    """Среднее по матчам и разброс (90%): сколько вышло бы, попадись другие матчи. den: вес матча."""
    num, den = np.asarray(num, float), np.asarray(den, float)
    if not len(num) or not den.sum():
        return None
    out = [float(num.sum() / den.sum()), None, None]
    if len(num) >= 3:
        i = np.random.default_rng(1).integers(0, len(num), (400, len(num)))      # зерно постоянное: цифры не прыгают при обновлении
        out[1:] = map(float, np.percentile(num[i].sum(1) / np.maximum(den[i].sum(1), 1e-9), [5, 95]))
    return out


def base(rows, key):
    if key == "kd":
        return spread([r["k"] for r in rows], [r["d"] for r in rows])
    if key == "hs":
        return spread([100 * r["hs"] for r in rows], [r["k"] for r in rows])
    return spread([r[key] * r["rounds"] for r in rows], [r["rounds"] for r in rows])


def micro(rows, key):
    q = [r["aim"][key] for r in rows if key in r["aim"]]
    v = spread([a * n for a, n in q], [n for _, n in q])
    return v and [*v, sum(n for _, n in q)]


def differ(a, b, key):
    """Насколько вероятно, что разница случайна. Проверяем по матчам, а не по выстрелам. None = матчей мало."""
    a, b = ([r["aim"][key][0] for r in x if r["aim"].get(key, [0, 0])[1] >= ENOUGH] for x in (a, b))
    if min(len(a), len(b)) < 4 or min(np.ptp(a), np.ptp(b)) == 0:
        return None
    return float(ttest_ind(a, b, equal_var=False).pvalue)


def compare(mine, pros):
    """mine: матчи игрока, pros: [матчи профи, ...]. Строка «ясная», если разница видна хотя бы с двумя профи и в одну сторону."""
    out = []
    for key in MICRO:
        info, me = METRICS[key], micro(mine, key)
        if not me:
            continue
        cells, sides, ps = [], [], []
        for rows in pros:
            v = micro(rows, key)
            p = differ(mine, rows, key) if v else None
            sure = p is not None and p < SURE
            side = 0 if not sure or info.get("neutral") else 1 if (me[0] < v[0]) == (info["better"] == "low") else -1
            sides.append(side)
            ps.append(1 if p is None else p)
            cells.append(v and dict(v=v, sure=sure))
        total = sum(sides)
        clear = "up" if total >= 2 and -1 not in sides else "down" if total <= -2 and 1 not in sides else None
        out.append(dict({k: info[k] for k in ("name", "group", "unit", "digits", "hint")}, key=key, neutral=info.get("neutral", False), me=me, pros=cells, clear=clear, p=sorted(ps)[1] if len(ps) > 1 else ps[0]))
    return out


def view(ms, s, elo=None):
    """Страница «Профи» для игрока s. elo: среднее эло его соперников."""
    data = json.loads(FILE.read_text("utf-8"))
    if data["version"] != parse.VERSION:
        return dict(stale=True)
    fresh = [row(m, s) for m in ms if m.get("version") == parse.VERSION]      # по старым формулам сравнивать нельзя
    who = [dict(name=p["name"], elo=p["elo"], n=len(p["matches"]), rounds=sum(r["rounds"] for r in p["matches"])) for p in data["pros"]]
    if not fresh:
        return dict(n=0, old=len(ms), pros=who)
    rows = [p["matches"] for p in data["pros"]]
    return dict(n=len(fresh), old=len(ms) - len(fresh), rounds=sum(r["rounds"] for r in fresh), elo=elo, pros=who,
                base=[dict(key=k, name=n, hint=h, unit=u, digits=d, me=base(fresh, k), pros=[base(r, k) for r in rows]) for k, n, h, u, d in BASE],
                rows=compare(fresh, rows))
