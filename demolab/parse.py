"""Превращает одну демку в словарь с цифрами по всем игрокам."""
import bz2, gc, gzip, hashlib, os, shutil, tempfile
from collections import Counter
import numpy as np
import pandas as pd
from scipy.signal import butter, sosfiltfilt
from . import curve, replay

VERSION = 7          # подними число, если поменял формулы: старые матчи разберутся заново
TICK = 64            # тиков в секунду
UNITS_PER_M = 39.37  # игровых единиц в метре

RIFLES = {"weapon_" + w for w in "ak47 m4a1_silencer m4a1 galilar famas aug sg556".split()}
GUNS = RIFLES | {"weapon_" + w for w in (
    "awp ssg08 g3sg1 scar20 deagle revolver usp_silencer hkp2000 glock p250 tec9 fiveseven cz75a elite "
    "mac10 mp9 mp7 mp5sd ump45 p90 bizon").split()}
NADES = {"weapon_" + w for w in "flashbang smokegrenade hegrenade molotov incgrenade decoy".split()}


def unpack(path):
    """Возвращает путь к .dem. Второе значение True, если файл временный и его надо удалить."""
    low = path.lower()
    if low.endswith(".dem"):
        return path, False
    fd, tmp = tempfile.mkstemp(prefix="demolab_", suffix=".dem")
    try:
        with os.fdopen(fd, "wb") as out:
            if low.endswith(".zst"):
                import zstandard
                with open(path, "rb") as f:
                    zstandard.ZstdDecompressor().copy_stream(f, out)
            else:
                opener = gzip.open if low.endswith(".gz") else bz2.open
                with opener(path, "rb") as f:
                    shutil.copyfileobj(f, out, 1 << 20)
    except Exception:
        os.unlink(tmp)
        raise
    return tmp, True


def demo_id(dem_path):
    h = hashlib.sha1(str(os.path.getsize(dem_path)).encode())
    with open(dem_path, "rb") as f:
        h.update(f.read(1 << 20))
        f.seek(os.path.getsize(dem_path) // 2)
        h.update(f.read(1 << 20))
    return h.hexdigest()[:12]


def check_whole(dem_path):
    """В начале демки записано, где лежит её конец. Если файл короче, он обрезан и половины раундов в нём нет."""
    with open(dem_path, "rb") as f:
        head = f.read(16)
    if len(head) < 16 or head[:8] != b"PBDEMS2\0":
        raise ValueError("это не демка CS2 или файл битый")
    # 0 или -1 значит, что запись не закрыли как надо: такую не отбрасываем, раунды в ней могут быть
    if int.from_bytes(head[8:12], "little", signed=True) >= os.path.getsize(dem_path):
        raise ValueError("демка скачалась не целиком, скачай её ещё раз")


def wrap(a):
    return (a + 180) % 360 - 180


def num(x, digits=3):
    """Число для JSON; пустое значение превращается в None."""
    if x is None:
        return None
    x = float(x)
    return None if not np.isfinite(x) else round(x, digits)


def med(a):
    a = np.asarray(a, float)
    a = a[np.isfinite(a)]
    return float(np.median(a)) if len(a) else None


def split(values, fn=med):
    """Итог по всем значениям + отдельно чётные и нечётные. Половинки нужны для проверки формулы."""
    v = list(values)
    return dict(all=num(fn(v)), odd=num(fn(v[::2])), even=num(fn(v[1::2])), n=len(v))


def pct(a):
    return 100 * float(np.mean(a)) if len(a) else None


def event(p, name, start, **kw):
    try:
        d = p.parse_event(name, **kw)
    except Exception:
        return pd.DataFrame()
    if not isinstance(d, pd.DataFrame) or d.empty or "tick" not in d:
        return pd.DataFrame()
    d = d[d.tick >= start].sort_values("tick").reset_index(drop=True)
    for c in d.columns:
        if "steamid" in c:
            d[c] = d[c].astype(str)
    return d


def as_bot(d, who="user"):
    """Кто в этот момент управлял ботом вышедшего игрока. Игра такое на человека не пишет, а в записи он стоит на месте своего трупа."""
    c = f"{who}_is_controlling_bot"
    return (d[c] == True).values if c in d else np.zeros(len(d), bool)  # noqa: E712


def bot_damage(hurt, round_of):
    """Урон по ботам: их здоровья в записи нет, поэтому берём то, что осталось после прошлого попадания в этом раунде."""
    real, left = [], {}
    for x, bot in zip(hurt.itertuples(), as_bot(hurt) | ~hurt.user_steamid.str.isdigit() | (hurt.user_steamid == "0")):
        r = round_of(x.tick)
        real.append(min(x.dmg_health, left.get(r, 100)) if bot else np.nan)
        if bot:
            left[r] = x.health or 100
    return hurt.assign(bot_dmg=np.array(real, float))


def parse_demo(path, step=lambda text: None):
    step("распаковываю")
    dem, temp = unpack(path)
    try:
        check_whole(dem)
        return _parse(dem, step)
    except BaseException as e:
        if isinstance(e, (Exception, KeyboardInterrupt, SystemExit)):
            raise
        # падение внутри demoparser2 (PanicException) нельзя передать между процессами: меняем на обычную ошибку
        raise ValueError("файл демки битый, прочитать не получилось") from e
    finally:
        if temp:
            gc.collect()          # Windows не даёт удалить файл, пока его держит парсер
            try:
                os.unlink(dem)
            except OSError:
                pass              # уберём при следующем запуске, см. clean_temp


def clean_temp():
    folder = tempfile.gettempdir()
    for f in os.listdir(folder):
        if f.startswith("demolab_") and f.endswith(".dem"):
            try:
                os.unlink(os.path.join(folder, f))
            except OSError:
                pass


def _parse(dem, step):
    from demoparser2 import DemoParser
    p = DemoParser(dem)
    step("читаю события")
    ms = event(p, "round_announce_match_start", 0)
    start = int(ms.tick.max()) if len(ms) else 0
    ends = event(p, "round_end", start)
    freeze = event(p, "round_freeze_end", start)
    if ends.empty or freeze.empty:
        raise ValueError("в демке не нашлось раундов")
    ends = ends[ends.winner.isin(["CT", "T"])].drop_duplicates("tick")
    fe = freeze.tick.values
    rounds = []
    for r in ends.itertuples():
        before = fe[fe < r.tick]
        if len(before):
            rounds.append(dict(start=int(before.max()), end=int(r.tick), winner=r.winner))
    # раунд, который переиграли, встретится дважды с одним началом: берём последний
    rounds = list({r["start"]: r for r in rounds}.values())
    starts = np.array([r["start"] for r in rounds])
    last_tick = rounds[-1]["end"]

    def round_of(tick):
        return int(np.searchsorted(starts, tick, side="right")) - 1

    pos = ["X", "Y", "Z", "team_num"]
    bot = "is_controlling_bot"
    deaths = event(p, "player_death", start, player=pos + ["last_place_name", "active_weapon_name", bot])
    hurt = event(p, "player_hurt", start, player=["team_num", bot])
    fire = event(p, "weapon_fire", start, player=["velocity_X", "velocity_Y", bot])
    blind = event(p, "player_blind", start, player=["team_num", bot])
    reload_ = event(p, "weapon_reload", start, player=[bot])
    bullets = event(p, "fire_bullets", start, player=[bot])
    # раунды, где вместо вышедшего играл бот: на карте его не видно, координат ботов в демке нет
    bots = {round_of(x) for d in (deaths, hurt, fire) if len(d) for x in d.tick[as_bot(d) | ~d.user_steamid.str.isdigit() | (d.user_steamid == "0")]}
    if len(hurt):
        hurt = bot_damage(hurt, round_of)
    hurt = hurt[~as_bot(hurt, "attacker")]
    blind = blind[~as_bot(blind) & ~as_bot(blind, "attacker")]
    fire, reload_, bullets = [d[~as_bot(d)] for d in (fire, reload_, bullets)]

    step("читаю движения прицела")
    t = p.parse_ticks(["X", "Y", "Z", "pitch", "yaw", "is_alive", "team_num", "health", "duck_amount",
                       "approximate_spotted_by"])
    t = t[(t.tick >= start) & (t.tick <= last_tick + 5 * TICK)]
    t = t.assign(sid=t.steamid.astype(str))
    ticks = np.sort(t.tick.unique())
    full_rate = len(ticks) > 1 and np.median(np.diff(ticks)) == 1
    P = {}
    for s, g in t.groupby("sid"):
        if g.team_num.isin([2, 3]).sum() < 60 * TICK:      # зрители и тренеры. Кто вышел посреди матча, остаётся
            continue
        P[s] = g.drop_duplicates("tick").set_index("tick").reindex(ticks)
    if len(P) < 2:
        raise ValueError("в демке нет других игроков")
    name = t.groupby("sid").name.last().to_dict()

    def at(s, tick):
        i = min(np.searchsorted(ticks, tick), len(ticks) - 1)
        return P[s].iloc[i]

    live = np.zeros(len(ticks), bool)
    for r in rounds:
        live |= (ticks >= r["start"]) & (ticks <= r["end"])

    step("разбираю смерти")
    kills = build_kills(deaths, fire, blind, reload_, P, rounds, round_of, at, last_tick)

    step("считаю прицел")
    spotted = spotted_table(t, ticks)
    players, lines = {}, {}
    for s, g in P.items():
        st = basic_stats(s, kills, deaths, hurt, blind, fire, P, rounds, at, round_of)
        st.update(name=str(name.get(s, s)))
        st["aim"], st["spray"] = {}, None
        if full_rate:
            st["aim"], st["spray"], lines[s], st["lag"] = aim_stats(s, g, P, fire, bullets, hurt, kills, live, ticks, spotted, round_of)
        players[s] = st

    cells = set()
    for s, g in P.items():
        ok = (g.is_alive == True).values & live  # noqa: E712
        q = g[ok].iloc[::8]
        cells |= set(zip((q.X // 48).astype(int), (q.Y // 48).astype(int), (q.Z // 64).astype(int)))
    step("запоминаю движения")
    moves = replay.record(P, ticks, rounds, fire[fire.weapon.isin(GUNS)], lambda name: event(p, name, start), bots, *extras(p, ticks, rounds))
    moves["aim"] = lines                                    # кривые наводки большие, поэтому лежат рядом с движениями
    header = p.parse_header()
    return repair(dict(version=VERSION, id=demo_id(dem), map=header.get("map_name", "?"), rounds=rounds,
                players=players, kills=kills, cells=sorted([int(a), int(b), int(c)] for a, b, c in cells),
                full_rate=bool(full_rate), complete=len(P) >= 10, replay=moves))


def extras(p, ticks, rounds):
    """Оружие, деньги и полёты гранат для просмотра раунда. Нет их в демке: просмотр обойдётся без них."""
    want = np.concatenate([np.arange(a, b, replay.STEP) for a, b in replay.spans(rounds)])
    want = np.unique(ticks[np.minimum(np.searchsorted(ticks, want), len(ticks) - 1)])
    try:
        gear = p.parse_ticks(replay.GEAR, ticks=want.tolist())
    except Exception:
        gear = None
    try:
        nades = p.parse_grenades()
    except Exception:
        nades = None
    return gear, nades


def repair(m):
    """Чинит то, что ломает вышедший игрок: сторону в раундах без него и пустое оружие. Старым матчам тоже помогает."""
    P = list(m["players"].values())
    whole = [p["sides"] for p in P if "?" not in p["sides"]] or [P[0]["sides"].replace("?", "C")]
    one = Counter(whole).most_common(1)[0][0]
    two = one.translate(str.maketrans("CT", "TC"))            # вторая команда всегда на другой стороне
    for p in P:
        if p["sides"] not in (one, two):
            p["sides"] = max((one, two), key=lambda x: sum(a == b for a, b in zip(x, p["sides"])))  # noqa: B023
            p["won"] = sum(r["winner"][0] == x for r, x in zip(m["rounds"], p["sides"]))
    for k in m["kills"]:
        if not isinstance(k["vweapon"], str):                 # NaN в файле для Claude ломает JSON
            k["vweapon"] = None
    return m


def build_kills(deaths, fire, blind, reload_, P, rounds, round_of, at, last_tick):
    out = []
    for x in deaths[~as_bot(deaths)].itertuples():
        v, a = x.user_steamid, x.attacker_steamid
        if getattr(x, "attacker_is_controlling_bot", False) == True:  # noqa: E712
            a = None      # убил бот, пусть им и управлял человек
        if v not in P:
            continue
        enemy = a in P and a != v and x.attacker_team_num != x.user_team_num
        if x.tick > last_tick and not enemy:
            continue  # отключения после конца матча не считаем смертями
        rn = round_of(x.tick)
        if rn < 0:
            continue
        me = at(v, x.tick - 1)
        mates, alive_v, alive_a = [], 0, 0
        for s in P:
            o = at(s, x.tick - 1)
            if o.is_alive != True:  # noqa: E712
                continue
            if o.team_num == x.user_team_num:
                alive_v += 1
                if s != v:
                    mates.append(np.sqrt((o.X - me.X) ** 2 + (o.Y - me.Y) ** 2 + (o.Z - me.Z) ** 2) / UNITS_PER_M)
            else:
                alive_a += 1
        assist = getattr(x, "assister_steamid", "0")
        k = dict(tick=int(x.tick), round=rn + 1, sec=round((x.tick - rounds[rn]["start"]) / TICK, 1),
                 after_end=bool(x.tick > rounds[rn]["end"]),
                 victim=v, attacker=a if a in P else None, enemy=bool(enemy), assist=assist if assist in P else None,
                 flash_assist=bool(getattr(x, "assistedflash", False)),
                 side="T" if x.user_team_num == 2 else "CT", weapon=x.weapon, hs=bool(x.headshot),
                 place=x.user_last_place_name or "?", vpos=[num(me.X, 0), num(me.Y, 0), num(me.Z, 0)],
                 vweapon=x.user_active_weapon_name, alive_v=alive_v, alive_a=alive_a,
                 mate_m=num(min(mates), 1) if mates else None, dist=num(x.distance, 1))
        if a in P:
            q = at(a, x.tick)
            k.update(aplace=x.attacker_last_place_name or "?", apos=[num(q.X, 0), num(q.Y, 0), num(q.Z, 0)])
        out.append(k)
    first = set()
    for i, k in enumerate(out):
        if not k["enemy"]:
            k.update(opening=False, traded=False, after_kill=False, stayed=False, shots=0, reload=False, blind=False, speed=None)
            continue
        k["opening"] = k["round"] not in first
        first.add(k["round"])
        # размен: твоего убийцу убили за 5 секунд
        k["traded"] = any(q["enemy"] and q["victim"] == k["attacker"] and q["side"] != k["side"]
                          and 0 <= q["tick"] - k["tick"] <= 5 * TICK for q in out[i + 1:])
        # остался на месте: сам убил за 5 секунд до смерти и отошёл меньше чем на 3 метра
        mine = [q for q in out[:i] if q["enemy"] and q["attacker"] == k["victim"]
                and q["round"] == k["round"] and k["tick"] - q["tick"] <= 5 * TICK]
        k["after_kill"] = bool(mine)
        k["stayed"] = bool(mine) and float(np.hypot(mine[-1]["apos"][0] - k["vpos"][0],
                                                    mine[-1]["apos"][1] - k["vpos"][1])) < 3 * UNITS_PER_M
        f = fire[(fire.user_steamid == k["victim"]) & (fire.tick <= k["tick"]) & (fire.tick > k["tick"] - 2 * TICK)]
        guns = f[f.weapon.isin(GUNS)]
        k["shots"] = len(guns)
        # перезаряжался: начал за 2,5 секунды до смерти и после этого не стрелял
        k["reload"] = False
        if len(reload_):
            q = reload_[(reload_.user_steamid == k["victim"]) & (reload_.tick <= k["tick"]) & (reload_.tick > k["tick"] - 2.5 * TICK)]
            k["reload"] = bool(len(q)) and not (guns.tick > q.tick.max()).any()
        # ослеплён: с начала сильной флешки прошло меньше 70% её времени
        k["blind"] = False
        if len(blind) and "blind_duration" in blind:
            q = blind[(blind.user_steamid == k["victim"]) & (blind.tick <= k["tick"]) & (blind.blind_duration > 1)]
            k["blind"] = bool((q.tick + q.blind_duration * TICK * .7 > k["tick"]).any())
        a, b = at(k["victim"], k["tick"] - 5), at(k["victim"], k["tick"] - 1)
        k["speed"] = num(np.hypot(b.X - a.X, b.Y - a.Y) / 4 * TICK, 0)
    return out


def basic_stats(s, kills, deaths, hurt, blind, fire, P, rounds, at, round_of):
    n = len(rounds)
    K = [k for k in kills if k["attacker"] == s and k["enemy"]]
    # киллы и ассисты считаем как табло в игре: боты вместо вышедших тоже идут в счёт
    q = deaths[(deaths.tick >= rounds[0]["start"]) & (deaths.user_steamid != s)]
    kb = q[(q.attacker_steamid == s) & ~as_bot(q, "attacker") & (q.attacker_team_num != q.user_team_num)]
    useful = {round_of(t) + 1 for t in kb.tick}
    ab = q.iloc[:0]
    if "assister_steamid" in q:
        ab = q[(q.assister_steamid == s) & (q.assister_team_num != q.user_team_num) & (q.attacker_steamid != q.user_steamid)]
        if "assistedflash" in ab:
            ab = ab[ab.assistedflash != True]  # noqa: E712
    useful |= {round_of(t) + 1 for t in ab.tick}
    D = [k for k in kills if k["victim"] == s]
    begin = [at(s, r["start"]) for r in rounds]
    sides = [{2: "T", 3: "CT"}.get(x.team_num, "?") for x in begin]      # ? = вышел из матча, см. repair
    here = [x.is_alive == True for x in begin]  # noqa: E712
    h = hurt[(hurt.attacker_steamid == s) & (hurt.attacker_team_num != hurt.user_team_num)]
    dmg = 0
    for x in h.itertuples():  # урон не может быть больше, чем было здоровья
        if x.bot_dmg == x.bot_dmg:
            dmg += x.bot_dmg
        elif x.user_steamid in P:
            hp = at(x.user_steamid, x.tick - 1).health
            dmg += min(x.dmg_health, hp if np.isfinite(hp) else 100)
    kast = 0
    for i in range(1, n + 1):
        d = [k for k in D if k["round"] == i]
        kast += (i in useful or (not d and here[i - 1]) or any(k["traded"] for k in d))
    f = fire[fire.user_steamid == s]
    fl = 0
    if len(blind) and "blind_duration" in blind:
        b = blind[(blind.attacker_steamid == s) & (blind.user_team_num != blind.attacker_team_num)]
        fl = int((b.blind_duration > 1).sum())
    return dict(k=len(kb), d=len(D), a=len(ab), adr=round(dmg / n, 1), hs=int(kb.headshot.sum()),
                kast=round(100 * kast / n), open_k=sum(k["opening"] for k in K), open_d=sum(k["opening"] for k in D),
                nades=int(f.weapon.isin(NADES).sum()), flashed=fl, sides="".join(x[0] for x in sides), here="".join("1" if x else "0" for x in here),
                won=sum(r["winner"] == x for r, x in zip(rounds, sides)))


def spotted_table(t, ticks):
    """Для каждой пары (кто видит, кого видно) собирает номера тиков."""
    seen = {}
    q = t[["tick", "sid", "approximate_spotted_by"]]
    q = q[[hasattr(v, "__len__") and len(v) > 0 for v in q.approximate_spotted_by]]
    idx = np.searchsorted(ticks, q.tick.values)
    for i, target, who in zip(idx, q.sid.values, q.approximate_spotted_by.values):
        for w in who:
            seen.setdefault((str(w), target), []).append(i)
    return seen


def aim_stats(s, g, P, fire, bullets, hurt, kills, live, ticks, spotted, round_of):
    yaw = np.rad2deg(np.unwrap(np.deg2rad(g.yaw.ffill().bfill().values)))
    pitch = g.pitch.ffill().bfill().values
    alive = (g.is_alive == True).values  # noqa: E712
    out = {}

    # ---------- рука ----------
    # пропускаем только быстрые колебания, 5-12 раз в секунду: плавные повороты отсекаются
    sos = butter(3, (5, 12), "band", fs=TICK, output="sos")
    shake2 = sosfiltfilt(sos, yaw) ** 2 + sosfiltfilt(sos, pitch) ** 2
    speed = np.hypot(np.diff(yaw, prepend=yaw[0]), np.diff(pitch, prepend=pitch[0])) * TICK
    f = fire[(fire.user_steamid == s) & fire.weapon.isin(GUNS)]
    first = f.tick.diff().fillna(999).values > TICK // 2      # первая пуля после паузы 0,5 с
    ix = np.searchsorted(ticks, f.tick.values[first])
    ix = np.array([i for i in ix if 40 < i < len(ticks) and live[i]], int)
    out["duel_shake"] = split([np.sqrt(shake2[i - 16:i + 1].mean()) for i in ix])
    out["shot_speed"] = split([speed[i - 3:i + 1].mean() for i in ix])
    sm = pd.Series(speed).rolling(17, center=True).mean().values
    sh = np.sqrt(pd.Series(shake2).rolling(17, center=True).mean().values)
    calm = alive & live & (sm > 5) & (sm < 50)
    odd = np.searchsorted(ticks[live], ticks) // (20 * TICK) % 2 == 1   # чередуем куски по 20 секунд
    out["calm_shake"] = dict(all=num(med(sh[calm])), odd=num(med(sh[calm & odd])), even=num(med(sh[calm & ~odd])),
                             n=int(calm.sum() // TICK))

    # ---------- углы до врагов ----------
    my_eye = g.Z.values + 64 - 18 * g.duck_amount.fillna(0).values      # глаза опускаются плавно, пока приседаешь

    h = hurt[(hurt.attacker_steamid == s) & (hurt.attacker_team_num != hurt.user_team_num)]
    gun = {w[7:] for w in GUNS}
    hg = h[h.weapon.isin(gun)]
    lag, lag_n = curve.delay(g, P, hg, ticks)

    def miss(e, i, up=62):
        """На сколько градусов прицел мимо врага e в кадре i: (всего, по высоте). up = высота точки: 62 голова, 45 грудь.
        Врага берём там, где его видел игрок: из-за сети это на lag тиков раньше."""
        ge, j = P[e], max(i - lag, 0)
        dx, dy = ge.X.values[j] - g.X.values[i], ge.Y.values[j] - g.Y.values[i]
        low = 16 * np.nan_to_num(ge.duck_amount.values[j])
        dz = ge.Z.values[j] + up - low - my_eye[i]
        dyaw = abs(wrap(np.degrees(np.arctan2(dy, dx)) - g.yaw.values[i]))
        dp = -np.degrees(np.arctan2(dz, np.hypot(dx, dy))) - g.pitch.values[i]
        return float(np.hypot(dyaw, dp)), abs(float(dp)), dyaw

    enemy_seen = {}
    for e, ge in P.items():
        if e == s or (s, e) not in spotted:
            continue
        on = np.array(spotted[(s, e)], int)
        on = on[(ge.is_alive.values[on] == True) & (ge.team_num.values[on] != g.team_num.values[on])]  # noqa: E712
        if len(on):
            enemy_seen[e] = on

    def aimed(i):
        """На сколько градусов прицел мимо ближайшего видимого врага в кадре i и кто это. 99 = рядом никого не видно (прострел, смок)."""
        best = 99, None
        for e, on in enemy_seen.items():
            j = np.searchsorted(on, i - 16)
            if j < len(on) and on[j] <= i + 24:
                best = min(best, (min(miss(e, i, 45)[0], miss(e, i, 62)[0]), e), key=lambda q: q[0])
        return best

    # то же дрожание и скорость прицела, но только по видимому врагу: прострелы сюда не попадают
    real = [i for i in ix if aimed(i)[0] <= 10]
    out["shake_seen"] = split([np.sqrt(shake2[i - 16:i + 1].mean()) for i in real])
    out["speed_seen"] = split([speed[i - 3:i + 1].mean() for i in real])

    shot_ix = np.searchsorted(ticks, f.tick.values)

    # ---------- кривые наводки: по одной на каждую первую пулю по видимому врагу ----------
    lines, gun_of = [], dict(zip(shot_ix, f.weapon.values))
    for i in real:
        e = aimed(i)[1]
        q = curve.line(g, P[e], i, lag)
        if q:
            r = round_of(ticks[i])
            hit_at = np.searchsorted(ticks, hg[hg.user_steamid == e].tick.values) - i
            lines.append(dict(q, foe=e, round=r + 1, tick=int(ticks[i]), gun=gun_of.get(i, "?")[7:], hits=[int(x) for x in hit_at if 0 <= x <= curve.AFTER]))

    # ---------- встреча с врагом ----------
    meet = []
    for e, on in enemy_seen.items():
        dmg = np.searchsorted(ticks, hg[hg.user_steamid == e].tick.values)
        for i in on[np.diff(on, prepend=-999) > TICK]:        # не видел его хотя бы секунду
            if not (alive[i] and live[i]):
                continue
            total, height, dyaw = miss(e, i)
            if dyaw >= 45:
                continue
            a = shot_ix[(shot_ix >= i) & (shot_ix < i + 96)]
            react = None
            if len(a) and miss(e, min(a[0], len(ticks) - 1), 45)[0] < 10:
                react = (a[0] - i) * 1000 / TICK
            b = dmg[(dmg >= i) & (dmg < i + 128)]
            meet.append((i, total, height, react, (b[0] - i) * 1000 / TICK if len(b) else None))
    meet.sort()
    out["xhair"] = split([m[1] for m in meet])
    out["xhair_h"] = split([m[2] for m in meet])
    out["react"] = split([m[3] for m in meet if m[3] is not None])
    out["ttd"] = split([m[4] for m in meet if m[4] is not None])

    # ---------- винтовки: движение, первая пуля, спрей ----------
    r = fire[(fire.user_steamid == s) & fire.weapon.isin(RIFLES)]
    v = np.hypot(r.user_velocity_X, r.user_velocity_Y).values
    new = r.tick.diff().fillna(999).values > 20
    out["stopped"] = split(v[new] < 75, pct)
    out["run_shots"] = split(v > 75, pct)
    if len(bullets) and "inaccuracy" in bullets:
        inac = bullets[bullets.user_steamid == s].drop_duplicates("tick").set_index("tick").inaccuracy
        q = inac.reindex(r.tick.values[new]).dropna().values
        out["steady"] = split(q < .02, pct)
    rh = h[h.weapon.isin({w[7:] for w in RIFLES})]
    ht = set(rh.tick)
    hit = np.array([(x in ht) or (x + 1 in ht) for x in r.tick.values], bool)
    out["acc"] = split(hit, pct)

    # боевые очереди: рядом с прицелом был видимый враг (спам в смок сюда не попадает)
    ri = np.searchsorted(ticks, r.tick.values)
    burst = np.cumsum(new)
    shots, hits = np.zeros(15, int), np.zeros(15, int)
    lens, start_hits, late_hits, err, still = [], [], [], [], []
    for b in np.unique(burst):
        w = np.flatnonzero(burst == b)
        best = aimed(min(ri[w[0]], len(ticks) - 1))[0]
        if best > 10:
            continue
        err.append(best)
        still.append(v[w[0]] < 75)
        lens.append(len(w))
        start_hits += list(hit[w[:3]])
        late_hits += list(hit[w[3:10]])
        n = min(len(w), 15)
        shots[:n] += 1
        hits[:n] += hit[w[:n]]
    out["first_err"] = split(err)
    out["stopped_seen"] = split(still, pct)
    out["first3"] = split(start_hits, pct)
    out["spray"] = split(late_hits, pct)
    out["burst"] = split(lens, lambda a: float(np.mean(a)) if len(a) else None)
    if "hitgroup" in hg:
        out["head"] = split((hg.hitgroup == "head").values, pct)

    # ---------- кто первым попал в дуэли ----------
    both = hurt[hurt.weapon.isin(gun) & ((hurt.attacker_steamid == s) | (hurt.user_steamid == s))
                & (hurt.attacker_team_num != hurt.user_team_num)]
    last, won = {}, []
    ends = [k for k in kills if k["enemy"] and s in (k["attacker"], k["victim"])]
    for x in both.itertuples():
        mine = x.attacker_steamid == s
        e = x.user_steamid if mine else x.attacker_steamid
        fresh = x.tick - last.get(e, -999) > 5 * TICK         # новая дуэль с этим врагом
        last[e] = x.tick
        if not fresh:
            continue
        end = next((k for k in ends if e in (k["attacker"], k["victim"]) and 0 <= k["tick"] - x.tick <= 5 * TICK), None)
        if end:
            won.append((mine, end["attacker"] == s))
    out["first_hit"] = split([a for a, _ in won], pct)
    out["finish"] = split([b for a, b in won if a], pct)
    out["comeback"] = split([b for a, b in won if not a], pct)
    return out, dict(shots=shots.tolist(), hits=hits.tolist()), lines, dict(ticks=lag, n=lag_n)
