"""Собирает всю стату игрока в один файл, который можно скинуть Claude."""
from datetime import datetime
from . import parse, patterns

# столбцы таблицы смертей и киллов: названия пишем один раз, чтобы файл был маленьким
COLS = ["round", "sec", "tick", "victim", "attacker", "assist", "flash_assist", "enemy", "side", "weapon", "hs", "place", "aplace",
        "vweapon", "alive_v", "alive_a", "mate_m", "dist", "opening", "traded", "after_kill", "stayed", "shots", "reload", "blind", "speed", "after_end", "vpos", "apos"]

ABOUT = {
    "что это": "Полная стата из Demo Lab (разбор демок CS2). Файл сделан, чтобы скинуть его Claude для анализа.",
    "me": "номер владельца файла в списке players каждого матча",
    "kills": "таблица: названия столбцов в kill_columns, victim/attacker/assist = номера игроков в players этого матча",
    "side": "сторона жертвы; place = где жертва, aplace = где убийца; vpos/apos = координаты [x, y, z]",
    "alive_v / alive_a": "сколько живых в команде жертвы и убийцы за мгновение до смерти (жертва считается)",
    "mate_m": "метров до ближайшего живого тиммейта жертвы; traded = размен за 5 секунд; stayed = убил и умер на том же месте",
    "reload / blind / speed": "умер на перезарядке / под флешкой / скорость жертвы перед смертью (бег с винтовкой около 215-225)",
    "spray": "попадания по номеру пули в очереди (винтовки, враг виден): shots = выпущено, hits = попало",
    "maps_table": "карта и сторона; поля с _o на конце = остальные игроки тех же матчей; early / early_k = смерти / киллы в первые 25 секунд",
    "habits": "как ты умираешь: a из n у тебя, b из q у остальных, p = вероятность, что разница случайна (проверка по матчам)",
    "trend": "последние last матчей (new) против before прошлых (old); need = какая разница нужна, чтобы это было не везение; others = остальные игроки",
    "patterns": "автопоиск: found = доказано, maybe = подозрения, often = где дерёшься чаще или реже (usual = сколько было бы как у остальных); won / hope = % выигранных дуэлей и сколько ждали при его обычном уровне; sees = какую просадку в процентах поиск вообще способен заметить; dear = самые дорогие смерти, chance = шанс раунда до и после; trades = размен по дистанции",
    "clutches": "остался один против against врагов: won из n у тебя, _o у остальных; expect = сколько побед вышло бы с шансами остальных",
    "sides": "сторона игрока по раундам, C = CT, T = T",
    "here": "был ли игрок в раунде: 1 = играл, 0 = вышел из матча (нет поля: матч разобран старой версией)",
    "aim": "показатели прицела: all = за матч, odd/even = половинки для проверки стабильности, n = сколько примеров",
    "report": "то, что программа показывает на экране: сводка, паттерны, места, оружие",
    "lab": "проверка формул на всех игроках всех демок",
    "faceit": "комната матча: elo = среднее эло [своя команда, соперники], chance = шанс на победу до игры в процентах по оценке FACEIT, levels = уровни игроков в порядке players; null = матч не с FACEIT или данных нет",
    "elo_log": "эло владельца после игр: diff = изменение с прошлой записи, games = сколько игр прошло между записями (больше одной: изменение общее), время в секундах Unix",
    "date_exact": "false = дата взята из файла и может быть неверной",
}


def build(matches, sid, errors, found=None, rooms=None, elo=None):
    ms = sorted((m for m in matches if sid in m["players"]), key=lambda m: m["date"])
    rep = patterns.report(ms, sid, matches)
    for x in rep.get("aim", []):
        x.pop("points")                      # есть в matches, второй раз не нужно
    for x in rep.get("places", []) + rep.get("insights", []) + rep.get("clutches", {}).get("rows", []):
        x["moments"] = [[m["match"], m["round"]] for m in x["moments"]]
    return dict(about=ABOUT, made=datetime.now().strftime("%Y-%m-%d %H:%M"), version=parse.VERSION,
                player=ms[-1]["players"][sid]["name"], report=rep, patterns=short(found or {}), lab=patterns.lab(matches),
                kill_columns=COLS, elo_log=elo or [], matches=[match(m, sid, (rooms or {}).get(m["id"])) for m in ms], failed_files=dict(errors))


def short(found):
    """Моменты в файле только номерами матча и раунда."""
    out = dict(found)
    out.pop("deaths", None)               # те же смерти уже есть в kills
    for name in ("found", "maybe", "often"):
        out[name] = [dict(q, moments=[[m["match"], m["round"]] for m in q["moments"]]) for q in found.get(name, [])]
    return out


def match(m, sid, room=None):
    ids = list(m["players"])
    num = {s: i for i, s in enumerate(ids)}
    rows = []
    for k in m["kills"]:
        row = {**k, **{c: num.get(k.get(c)) for c in ("victim", "attacker", "assist")}}
        rows.append([row.get(c) for c in COLS])
    return dict(id=m["id"], map=m["map"], date=m["date"], date_exact=m.get("date_exact", False), full_rate=m["full_rate"],
                complete=m["complete"], me=num[sid], rounds=m["rounds"], players=[m["players"][s] for s in ids], kills=rows,
                faceit=room and dict(room, levels=[room["levels"].get(s) for s in ids]))
