"""Запись движений для просмотра раундов на карте. Лежит отдельно от матча: data/replays/<id>.json.gz"""
import gzip, json, os, zlib
import numpy as np

STEP = 8          # запоминаем каждый восьмой тик, это 8 раз в секунду. Между ними окно двигает точки плавно
AFTER = 7 * 64    # сколько тиков показываем после конца раунда: ещё могут убить
# что начинается, чем кончается, сколько тиков живёт, если конец не записан
AREAS = [("smoke", "smokegrenade_detonate", "smokegrenade_expired", 22 * 64), ("fire", "inferno_startburn", "inferno_expire", 7 * 64)]
POPS = [("flash", "flashbang_detonate"), ("he", "hegrenade_detonate")]
BOMB = [("planted", "bomb_planted"), ("defused", "bomb_defused"), ("exploded", "bomb_exploded")]


def ints(a):
    return [None if v != v else int(v) for v in np.round(np.asarray(a, float))]


def record(P, ticks, rounds, shots, events, bots=()):
    """P: игрок -> таблица по тикам. shots: выстрелы. events(название) -> таблица событий. bots: номера раундов с ботами."""
    ids = list(P)
    num = {s: i for i, s in enumerate(ids)}
    cols = {s: {c: g[c].values for c in ("X", "Y", "Z", "yaw", "health")} | {"alive": (g.is_alive == True).values} for s, g in P.items()}  # noqa: E712
    tables = {name: events(name) for _, a, b, _ in AREAS for name in (a, b)} | {name: events(name) for _, name in POPS + BOMB}

    def inside(d, a, b):
        return d[(d.tick >= a) & (d.tick < b)].itertuples() if len(d) else ()

    out = []
    for i, r in enumerate(rounds):
        a, b = r["start"], r["end"] + AFTER
        if i + 1 < len(rounds):
            b = min(b, rounds[i + 1]["start"])
        ix = np.minimum(np.searchsorted(ticks, np.arange(a, b, STEP)), len(ticks) - 1)
        moves = []
        for s in ids:
            c, live = cols[s], cols[s]["alive"][ix]
            row = {k: ints(np.where(live, c[v][ix].astype(float), np.nan)) for k, v in (("x", "X"), ("y", "Y"), ("z", "Z"), ("a", "yaw"))}
            row["hp"] = [v or 0 for v in ints(np.where(live, c["health"][ix].astype(float), 0))]
            moves.append(row)
        things = []
        for kind, on, off, life in AREAS:
            for e in inside(tables[on], a, b):
                end = tables[off]
                end = end[(end.entityid == e.entityid) & (end.tick >= e.tick)].tick.min() if len(end) else np.nan
                end = min(end if end == end else e.tick + life, b)
                things.append([kind, int(e.tick - a), int(end - a), *ints([e.x, e.y, e.z])])
        for kind, on in POPS:
            things += [[kind, int(e.tick - a), int(e.tick - a) + 24, *ints([e.x, e.y, e.z])] for e in inside(tables[on], a, b)]
        bomb = []
        for kind, on in BOMB:
            for e in inside(tables[on], a, b):
                c = cols.get(str(e.user_steamid))
                j = min(np.searchsorted(ticks, e.tick), len(ticks) - 1)
                bomb.append([kind, int(e.tick - a), *(ints([c["X"][j], c["Y"][j], c["Z"][j]]) if c else [None] * 3)])
        fired = [[int(e.tick - a), num[e.user_steamid]] for e in inside(shots, a, b) if e.user_steamid in num]
        out.append(dict(length=int(b - a), moves=moves, shots=fired, things=things, bomb=sorted(bomb, key=lambda x: x[1]), bots=i in bots))
    return dict(step=STEP, players=ids, rounds=out)


def save(folder, match_id, data):
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / (match_id + ".json.gz")
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(gzip.compress(json.dumps(data, separators=(",", ":"), allow_nan=False).encode(), 6))
    os.replace(tmp, path)


def has(folder, match_id):
    return (folder / (match_id + ".json.gz")).exists()


def load(folder, match_id):
    """None = записи нет: матч разобран старой версией или файл пропал."""
    path = folder / (match_id + ".json.gz")
    try:
        raw = path.read_bytes()
    except OSError:
        return None
    try:
        return json.loads(gzip.decompress(raw))
    except (OSError, ValueError, EOFError, zlib.error):
        path.unlink(missing_ok=True)      # файл битый: удаляем, тогда демка разберётся заново
        return None
