"""Запись движений для просмотра раундов на карте. Лежит отдельно от матча: data/replays/<id>.json.gz"""
import gzip, json, os, zlib
import numpy as np

STEP = 8          # запоминаем каждый восьмой тик, это 8 раз в секунду. Между ними окно двигает точки плавно
AFTER = 7 * 64    # сколько тиков показываем после конца раунда: ещё могут убить
# что начинается, чем кончается, сколько тиков живёт, если конец не записан
AREAS = [("smoke", "smokegrenade_detonate", "smokegrenade_expired", 22 * 64), ("fire", "inferno_startburn", "inferno_expire", 7 * 64)]
POPS = [("flash", "flashbang_detonate"), ("he", "hegrenade_detonate")]
FLIGHTS = {"CSmokeGrenadeProjectile": "smoke", "CFlashbangProjectile": "flash", "CHEGrenadeProjectile": "he", "CMolotovProjectile": "fire", "CIncendiaryGrenadeProjectile": "fire", "CDecoyProjectile": "decoy"}
# названия как в демке. Всего, чего тут нет, это ножи: у каждого скина ножа своё имя
ITEMS = ["Knife", *"""AK-47|M4A4|M4A1-S|Galil AR|FAMAS|AUG|SG 553|AWP|SSG 08|G3SG1|SCAR-20|Desert Eagle|R8 Revolver|USP-S|P2000|Glock-18|P250|Tec-9|Five-SeveN|CZ75-Auto|Dual Berettas
MAC-10|MP9|MP7|MP5-SD|UMP-45|P90|PP-Bizon|Nova|XM1014|MAG-7|Sawed-Off|M249|Negev|Zeus x27|C4 Explosive
Flashbang|Smoke Grenade|High Explosive Grenade|Molotov|Incendiary Grenade|Decoy Grenade""".replace("\n", "|").split("|")]
GEAR = ["active_weapon_name", "inventory", "balance", "armor_value", "has_helmet", "has_defuser", "current_equip_value"]
BOMB = [("planted", "bomb_planted"), ("defused", "bomb_defused"), ("exploded", "bomb_exploded")]


def ints(a):
    return [None if v != v else int(v) for v in np.round(np.asarray(a, float))]


def spans(rounds):
    """С какого по какой тик записан каждый раунд."""
    return [(r["start"], min([r["end"] + AFTER] + [q["start"] for q in rounds[i + 1:i + 2]])) for i, r in enumerate(rounds)]


def changes(rows):
    """Строка на каждые STEP тиков -> только те, где что-то поменялось: [тик от начала раунда, ...]."""
    out = []
    for i, r in enumerate(rows):
        if r is not None and (not out or out[-1][1:] != r):
            out.append([i * STEP, *r])
    return out


def gear_rows(g, ix):
    """Что у игрока с собой: held = [тик, предмет в руках], bag = [тик, деньги, броня (0, 1, 2 со шлемом), щипцы, цена всего, предметы]. Предметы это номера в ITEMS."""
    num = {n: i for i, n in enumerate(ITEMS)}
    held, bag = [], []
    for i in ix:
        r = g.get(i)
        if r is None:
            held.append(None)
            bag.append(None)
            continue
        gun, things, money, armor, helmet, kit, worth = r
        held.append([num.get(gun, 0)] if isinstance(gun, str) else None)
        if money != money or worth != worth:                  # вышел из игры: вместо чисел пусто
            bag.append(None)
            continue
        things = [] if things is None or isinstance(things, float) else [num[x] for x in things if x in num]
        bag.append([int(money), 0 if not armor > 0 else 2 if helmet == True else 1, int(kit == True), int(worth), sorted(things)])  # noqa: E712
    return dict(held=changes(held), bag=changes(bag))


def flights(d, num):
    """Полёты гранат: [что, тик броска, кто, тик падения, [x...], [y...], [z...]], точка раз в STEP тиков. Номера у гранат повторяются, поэтому делим ещё и по пропускам во времени."""
    out = []
    if d is None or not len(d):
        return out
    d = d[d.grenade_type.isin(list(FLIGHTS))].dropna(subset=["x", "y", "z"]).sort_values(["grenade_entity_id", "tick"])
    new = (d.grenade_entity_id.diff() != 0) | (d.tick.diff() > 16) | (d.grenade_type != d.grenade_type.shift())
    for _, g in d.groupby(new.cumsum().values):
        q, t = g[["x", "y", "z"]].values, g.tick.values
        far = np.flatnonzero(np.abs(q - q[-1]).max(1) > 2)            # смок после раскрытия лежит в записи до конца: берём, пока летел
        end = min(far[-1] + 1, len(q) - 1) if len(far) else 0
        if end < 4:
            continue
        ix = np.unique(np.r_[np.searchsorted(t, np.arange(t[0], t[end], STEP)), end])
        out.append([FLIGHTS[g.grenade_type.iloc[0]], int(t[0]), num.get(str(g.steamid.iloc[0])), int(t[end]), *([int(v) for v in np.round(q[ix, k])] for k in range(3))])
    return sorted(out, key=lambda x: x[1])


def on_ground(dropped, taken, carry, spans, place):
    """Бомба лежит на земле, по раундам: [с какого тика, по какой, x, y, z]. carry: тики, когда она у кого-то с собой (подбор в демке иногда не записан).
    place(игрок, тик) -> [x, y, z]. Сама бомба в демку не пишется: берём место, где её подняли, а если не подняли, где выронили."""
    falls, picks = (d.tick.values if len(d) else np.zeros(0, int) for d in (dropped, taken))
    out = []
    for i, (a, b) in enumerate(spans):
        rows, first = [], spans[i - 1][1] if i else 0        # упала до начала раунда и всё ещё лежит: тоже показываем
        for e in dropped[(dropped.tick >= first) & (dropped.tick < b)].itertuples() if len(dropped) else ():
            up, again, seen = (int(q[q > e.tick].min(initial=b)) for q in (picks, falls, carry))
            stop, pos = min(b, up, again, seen), None
            if stop <= a:
                continue
            if up == stop < b:
                pos = place(taken.user_steamid[picks == up].iloc[0], up)
            pos = pos or place(e.user_steamid, e.tick - 1)   # тиком раньше: сброс при смерти приходит вместе с ней
            if pos:
                rows.append([max(0, int(e.tick - a)), int(stop - a), *pos])
        out.append(rows)
    return out


def record(P, ticks, rounds, shots, events, bots=(), gear=None, nades=None):
    """P: игрок -> таблица по тикам. shots: выстрелы. events(название) -> таблица событий. bots: номера раундов с ботами. gear: таблица GEAR, nades: parse_grenades."""
    ids = list(P)
    num = {s: i for i, s in enumerate(ids)}
    cols = {s: {c: g[c].values for c in ("X", "Y", "Z", "yaw", "health")} | {"alive": (g.is_alive == True).values} for s, g in P.items()}  # noqa: E712
    tables = {name: events(name) for _, a, b, _ in AREAS for name in (a, b)} | {name: events(name) for _, name in POPS + BOMB}

    def inside(d, a, b):
        return d[(d.tick >= a) & (d.tick < b)].itertuples() if len(d) else ()

    out, thrown, own = [], flights(nades, num), {}
    if gear is not None and len(gear):
        for s, g in gear.groupby(gear.steamid.astype(str)):
            own[s] = dict(zip(g.tick.values.tolist(), zip(*(g[c].values.tolist() if c != "inventory" else g[c].values for c in GEAR))))

    def place(who, tick):
        c, j = cols.get(str(who)), min(np.searchsorted(ticks, tick), len(ticks) - 1)
        return c and ints([c["X"][j], c["Y"][j], c["Z"][j]])

    carry = np.array(sorted({t for g in own.values() for t, r in g.items() if isinstance(r[1], (list, np.ndarray)) and "C4 Explosive" in r[1]}), int)
    lost = on_ground(events("bomb_dropped"), events("bomb_pickup"), carry, spans(rounds), place)
    for i, (a, b) in enumerate(spans(rounds)):
        ix = np.minimum(np.searchsorted(ticks, np.arange(a, b, STEP)), len(ticks) - 1)
        moves = []
        for s in ids:
            c, live = cols[s], cols[s]["alive"][ix]
            row = {k: ints(np.where(live, c[v][ix].astype(float), np.nan)) for k, v in (("x", "X"), ("y", "Y"), ("z", "Z"), ("a", "yaw"))}
            if s in own:
                row.update(gear_rows(own[s], ticks[ix].tolist()))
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
        fly = [[k, t - a, who, end - a, x, y, z] for k, t, who, end, x, y, z in thrown if a <= t < b]
        fired = [[int(e.tick - a), num[e.user_steamid]] for e in inside(shots, a, b) if e.user_steamid in num]
        out.append(dict(length=int(b - a), moves=moves, shots=fired, things=things, bomb=sorted(bomb, key=lambda x: x[1]), lost=lost[i], fly=fly, bots=i in bots))
    return dict(step=STEP, players=ids, items=ITEMS, rounds=out)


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
