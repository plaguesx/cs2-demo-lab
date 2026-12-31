"""Demo Lab: разбор демок CS2 на своём компьютере. Запуск: ярлык Demo Lab, start.bat или python app.py"""
import json, logging, os, re, shutil, signal, socket, subprocess, sys, threading, time, urllib.request, webbrowser, zlib
from concurrent.futures import FIRST_COMPLETED, ProcessPoolExecutor, wait
from concurrent.futures.process import BrokenProcessPool
from datetime import datetime
from pathlib import Path
from statistics import median
from demolab import update

ROOT = Path(__file__).resolve().parent
if __name__ == "__main__" and update.repair(ROOT):           # обновление оборвалось: вернули старые файлы, запускаемся заново уже с ними
    subprocess.Popen([sys.executable, *sys.argv], cwd=ROOT)
    sys.exit()


def no_library(e):
    """Под pythonw нет консоли: без этого окна программа молча бы не открылась."""
    if sys.platform == "win32":
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, f"Не хватает библиотеки: {e.name}.\nОткрой start.bat в папке программы, он её поставит.", "Demo Lab", 0x50010)      # поверх окна с заставкой


def heavy():
    """Всё, что считает (numpy, pandas, scipy), грузится почти секунду. При запуске это делает prepare, пока на экране заставка."""
    global chance, curve, duels, export, faceit, parse, patterns, pros, radar, replay
    from demolab import chance, curve, duels, export, faceit, parse, patterns, pros, radar, replay


try:
    from flask import Flask, Response, abort, jsonify, request, send_from_directory
    from werkzeug.serving import make_server
    from demolab.shortcut import APP_ID
except ImportError as e:
    if __name__ == "__main__":
        no_library(e)
    raise
if __name__ != "__main__":                                   # процессы разбора и проверки: им всё нужно сразу
    heavy()

DEMOS, DATA, CONFIG = ROOT / "demos", ROOT / "data" / "matches", ROOT / "config.json"
FACEIT_FILE, LOG, REPLAYS = ROOT / "data" / "faceit.json", ROOT / "data" / "log.txt", ROOT / "data" / "replays"
DUELS, RADARS = ROOT / "data" / "duels", ROOT / "data" / "radars"
ROOMS_FILE, ELO_FILE = ROOT / "data" / "rooms.json", ROOT / "data" / "elo.json"
EXT = (".dem", ".zst", ".dem.gz", ".dem.bz2")
PORT = int(os.environ.get("DEMO_LAB_PORT", 5077))
URL = f"http://127.0.0.1:{PORT}"
TITLE = "Demo Lab" if PORT == 5077 else f"Demo Lab {PORT}"
# меняется, когда меняется код: так новая версия понимает, что работает старая
BUILD = max(f.stat().st_mtime_ns for f in [ROOT / "app.py", *(ROOT / "demolab").glob("*.py")])
# одна демка занимает около 1,3 ГБ памяти и одно ядро; больше трёх сразу не берём, чтобы комп не тормозил
WORKERS = max(1, min(3, (os.cpu_count() or 2) // 4))

app = Flask(__name__, static_folder=None)
lock = threading.RLock()
wake = threading.Event()
ready = threading.Event()    # матчи прочитаны, первый отчёт посчитан. До этого окно показывает заставку
if __name__ != "__main__":
    ready.set()              # import app из проверок: там prepare никто не зовёт
MATCHES, ERRORS, RUNNING, SIZES = {}, {}, {}, {}
progress = dict(done=0)
alive = dict(idle=0)
fc = dict(busy=False, error="", data=None)
up = dict(busy=False, error="", new=None, at=0)      # обновление программы: что нашли на GitHub
PHOTOS, shooting = set(), threading.Lock()      # карты, фото которых уже искали в игре
BASE, drawing = {}, threading.Lock()      # подложки карт: название -> (сколько матчей было, описание, картинки)
ROOMS, ELO = {}, []          # комнаты матчей FACEIT (эло команд, шанс, уровни) и журнал твоего эло


# ---------- настройки ----------
def write(path, text):
    """Сначала пишем рядом, потом подменяем: выключили посреди записи, а старый файл цел."""
    tmp = path.with_suffix(".tmp")
    tmp.write_text(text, "utf-8")
    os.replace(tmp, path)


def config():
    with lock:
        try:
            return json.loads(CONFIG.read_text("utf-8-sig"))      # Блокнот может добавить в начало невидимую метку
        except (OSError, ValueError):
            return {}


def set_config(**new):
    with lock:
        c = config()
        if not c and CONFIG.exists() and CONFIG.stat().st_size > 2:      # файл испорчен: откладываем, вдруг там ключ
            shutil.copy(CONFIG, CONFIG.with_name("config.bad.json"))
            logging.warning("config.json не читается, старый лежит в config.bad.json")
        write(CONFIG, json.dumps({**c, **new}, ensure_ascii=False, indent=1))


def registry(path, name):
    """Значение из реестра Windows: «Загрузки» и Steam могли перенести на другой диск."""
    try:
        import winreg
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, path) as k:
            return os.path.expandvars(winreg.QueryValueEx(k, name)[0])
    except (ImportError, OSError):
        return None


def steams():
    """Где может стоять Steam. Остальные его библиотеки радар найдёт сам."""
    out = [registry(r"Software\Valve\Steam", "SteamPath")]
    out += [Path(base) / lib for base in (os.environ.get("ProgramFiles(x86)"), "C:/", "D:/", "E:/") if base for lib in ("Steam", "SteamLibrary")]
    return [Path(x) for x in out if x]


def folders():
    """Папки, за которыми следим. Первая своя, остальные можно выключить в настройках."""
    c = config()
    out = [DEMOS]
    if c.get("watch", True):
        moved = registry(r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders", "{374DE290-123F-4565-9164-39C4925E467B}")
        out.append(Path(moved) if moved else Path.home() / "Downloads")
        out += [s / radar.GAME / "replays" for s in steams()]
    out += [Path(x) for x in c.get("folders", [])]
    seen = {}
    for p in out:
        if p.is_dir():
            seen.setdefault(os.path.normcase(os.path.normpath(p)), p)
    return list(seen.values())


# ---------- матчи ----------
def load():
    DATA.mkdir(parents=True, exist_ok=True)
    DEMOS.mkdir(exist_ok=True)
    for f in DATA.glob("*.json"):
        try:
            m = json.loads(f.read_text("utf-8"))
            m.setdefault("files", [[m["file"], m.pop("size", 0)]])
            MATCHES[m["id"]] = parse.repair(m)
        except (ValueError, KeyError):
            logging.exception("не читается %s", f)
    try:
        fc["data"] = json.loads(FACEIT_FILE.read_text("utf-8"))
    except (OSError, ValueError):
        pass
    for f, put in ((ROOMS_FILE, ROOMS.update), (ELO_FILE, ELO.extend)):
        try:
            put(json.loads(f.read_text("utf-8")))
        except FileNotFoundError:
            pass
        except (OSError, ValueError):
            logging.exception("не читается %s", f)
            if f.exists():
                shutil.copy(f, f.with_suffix(".bad.json"))       # журнал эло заново не скачать: испорченный файл откладываем


def save(m):
    write(DATA / (m["id"] + ".json"), json.dumps(m, ensure_ascii=False))
    MATCHES[m["id"]] = m


def every():
    """Все матчи списком: пока мы их перебираем, разбор может добавить новый."""
    return list(MATCHES.values())


def failed():
    """Ошибки разбора. Файл удалили: ошибка больше не нужна."""
    return {os.path.basename(p): e["text"] for p, e in list(ERRORS.items()) if os.path.exists(p)}


def waiting():
    """Неразобранные демки. Файл берём, только когда он докачался: размер не меняется."""
    with lock:
        done = {tuple(x) for m in MATCHES.values() if m["version"] == parse.VERSION and replay.has(REPLAYS, m["id"]) for x in m["files"]}
        busy = set(RUNNING)
        broken = {(p, e["size"]) for p, e in list(ERRORS.items())}      # перекачал файл: размер другой, пробуем снова
    out = []
    for folder in folders():
        try:
            files = list(os.scandir(folder))
        except OSError:
            continue
        for f in files:
            low = f.name.lower()
            if not low.endswith(EXT) or f.path in busy or (low.endswith(".zst") and "dem" not in low and folder != DEMOS):
                continue
            try:
                st = f.stat()
            except OSError:
                continue
            if (f.name, st.st_size) in done or (f.path, st.st_size) in broken:
                continue
            size, since = SIZES.get(f.path, (None, 0))
            if size != st.st_size:
                since = time.time()
                SIZES[f.path] = (st.st_size, since)
            if st.st_size and time.time() - since >= 4:
                out.append((f.path, st.st_size, st.st_mtime))
    return sorted(out, key=lambda x: -x[2])          # свежие сначала


def finish(path, size, mtime, m):
    name = os.path.basename(path)
    replay.save(REPLAYS, m["id"], m.pop("replay"))               # движения большие, поэтому лежат отдельно от матча
    with lock:
        old = MATCHES.get(m["id"], {})
        # одна и та же демка может лежать под разными именами: помним все
        known = old.get("files", []) if old.get("version") == parse.VERSION else []
        m.update(file=name, files=known + [[name, size]] * ([name, size] not in known), date=old.get("date") or datetime.fromtimestamp(mtime).strftime("%Y-%m-%d %H:%M"),
                 date_exact=old.get("date_exact", False))
        fix_dates([m])
        save(m)


def watcher():
    """Главный цикл: ищет новые демки и разбирает их в отдельных процессах."""
    pool, jobs, taken, limit = None, {}, set(), WORKERS
    while True:
        try:
            for path, size, mtime in waiting():
                if len(jobs) >= limit:
                    break
                if (os.path.basename(path), size) in taken:      # такая же уже разбирается
                    continue
                pool = pool or ProcessPoolExecutor(WORKERS)
                try:
                    job = pool.submit(parse.parse_demo, path)
                except BrokenProcessPool:                        # процесс умер: упавших разберём ниже
                    if not jobs:
                        pool = None
                    break
                with lock:
                    RUNNING[path] = time.time()
                taken.add((os.path.basename(path), size))
                jobs[job] = (path, size, mtime)
            if not jobs:
                progress["done"], limit = 0, WORKERS
                if pool:
                    pool.shutdown()                              # отдаём память
                    pool = None
                wake.wait(6)
                wake.clear()
                continue
            for job in wait(jobs, timeout=3, return_when=FIRST_COMPLETED)[0]:
                path, size, mtime = jobs.pop(job)
                taken.discard((os.path.basename(path), size))
                try:
                    finish(path, size, mtime, job.result())
                    ERRORS.pop(path, None)                       # перекачал битую демку, и она разобралась
                except BrokenProcessPool:
                    pool = None
                    if jobs:
                        limit = 1                                # кто из них всё уронил, непонятно: повторим по одной
                    else:
                        ERRORS[path] = dict(text="разбор упал: файл битый или не хватило памяти", size=size)
                    with lock:
                        for p, *_ in jobs.values():
                            RUNNING.pop(p, None)
                    jobs, taken = {}, set()
                    break
                except PermissionError:                          # файл ещё копируется: попробуем позже
                    SIZES[path] = (size, time.time() + 15)
                except Exception as e:
                    logging.exception("разбор %s", os.path.basename(path))
                    ERRORS[path] = dict(text=str(e) or type(e).__name__, size=size)
                finally:
                    with lock:
                        RUNNING.pop(path, None)
                progress["done"] += 1
        except Exception:
            logging.exception("сбой в цикле разбора")
            time.sleep(5)


# ---------- FACEIT ----------
def fix_dates(ms):
    """Ставит матчам, которые нашлись в списке FACEIT, время начала: как на сайте. До версии 1.1 ставили время конца, такие даты исправляем."""
    text = lambda t: datetime.fromtimestamp(t).strftime("%Y-%m-%d %H:%M")  # noqa: E731
    known = {x["id"]: x for x in (fc["data"] or {}).get("matches", []) if x.get("started")}
    changed = []
    for m in ms:
        t = next((known[i] for i in (faceit.match_id(f) for f, _ in m["files"]) if i in known), None)
        if t and (not m.get("date_exact") or t.get("finished") and m["date"] == text(t["finished"]) != text(t["started"])):
            m.update(date=text(t["started"]), date_exact=True)
            changed.append(m)
    return changed


def sync_faceit():
    who = lambda: [config().get(x) for x in ("faceit_key", "player")]  # noqa: E731
    with lock:
        asked = who()
        if fc["busy"] or not all(asked):
            return
        fc.update(busy=True, error="")
    try:
        new = dict(faceit.sync(*asked), player=asked[1])
        with lock:
            if who() == asked:
                fc["data"] = new
                write(FACEIT_FILE, json.dumps(new, ensure_ascii=False))
                if faceit.note_elo(ELO, asked[1], new["elo"], new["matches"], new["at"]):
                    write(ELO_FILE, json.dumps(ELO))
                for m in fix_dates(every()):
                    save(m)
    except RuntimeError as e:
        fc["error"] = str(e)
    except Exception:
        logging.exception("faceit")
        fc["error"] = "FACEIT ответил не так, как ожидалось. Подробности в data/log.txt."
    finally:
        fc["busy"] = False
    if who() != asked:                                       # пока ждали ответ, сменили игрока или ключ
        fc["error"] = ""
        sync_faceit()


def check_update():
    """Есть ли на GitHub версия новее. Ошибку показываем только в настройках: без интернета программа работает как обычно."""
    try:
        up.update(new=update.latest(), error="")
    except RuntimeError as e:
        up["error"] = str(e)
    up["at"] = time.time()


def update_loop():
    while True:
        try:
            if config().get("updates", True) and time.time() - up["at"] > 86400:
                check_update()
        except Exception:
            up["at"] = time.time()
            logging.exception("проверка обновлений")
        time.sleep(60)


def update_view():
    return dict(version=update.VERSION, busy=up["busy"], error=up["error"], checked=bool(up["at"]), page=update.PAGE,
                new=up["new"] and dict(version=up["new"]["version"], notes=up["new"]["notes"], ready=bool(up["new"]["url"])))


def room_id(m):
    return next((i for i in (faceit.match_id(f) for f, _ in m["files"]) if i), None)


rooms_lock = threading.Lock()


def sync_rooms():
    """Докачивает комнаты матчей, у которых они ещё не известны. Один матч = один запрос, поэтому каждую спрашиваем один раз."""
    key = config().get("faceit_key")
    if not key or not rooms_lock.acquire(blocking=False):
        return
    try:
        new = {}
        try:
            for i in {room_id(m) for m in every()} - {None} - set(ROOMS):
                new[i] = faceit.room(key, i)
                time.sleep(.1)
        finally:                                             # оборвалось посередине: что успели, то сохраняем
            if new:
                with lock:
                    ROOMS.update(new)
                    write(ROOMS_FILE, json.dumps(ROOMS))
    finally:
        rooms_lock.release()


def faceit_loop():
    """Пока программа открыта: раз в 10 минут список игр и эло (чем чаще, тем точнее эло по играм), и сразу комнаты новых матчей."""
    synced = tried = 0
    while True:
        if time.time() - synced > 600:
            synced = time.time()
            sync_faceit()
        if time.time() - tried > 600 or not tried:
            try:
                sync_rooms()
            except Exception as e:
                tried = time.time()                          # FACEIT не отвечает: следующая попытка через 10 минут
                logging.warning("комнаты FACEIT: %s", e)
            else:
                tried = 0
        time.sleep(15)


def room_view(m, sid):
    """Комната глазами игрока: сначала его команда, потом соперники."""
    teams = (ROOMS.get(room_id(m)) or {}).get("teams") or []
    mine = next((t for t in teams if sid in t["levels"]), None)
    if not mine or len(teams) != 2:
        return None
    foe = next(t for t in teams if t is not mine)
    return dict(elo=[mine["elo"], foe["elo"]] if mine["elo"] and foe["elo"] else None, chance=None if mine["chance"] is None else round(100 * mine["chance"]),
                levels={**mine["levels"], **foe["levels"]})


def elo_view(sid):
    d = fc["data"] or {}
    return faceit.elo_rows(ELO, sid, d.get("matches", []) if d.get("player") == sid else [])


def faceit_view():
    have = {faceit.match_id(f) for m in every() for f, _ in m["files"]}
    d, me = fc["data"] or {}, config().get("player")
    if d.get("player", me) != me:                            # это эло и матчи прошлого игрока
        d = {}
    games = sorted(d.get("matches", []), key=lambda x: -(x["finished"] or 0))
    fresh = time.time() - faceit.DAYS * 86400
    return dict(key=bool(config().get("faceit_key")), busy=fc["busy"], error=fc["error"], elo=d.get("elo"), at=d.get("at"),
                games=[dict(x, have=x["id"] in have, old=(x["finished"] or 0) < fresh) for x in games[:faceit.GAMES]])


# ---------- сайт ----------
@app.before_request
def only_local():
    # чужие сайты не должны дёргать программу через твой браузер
    if request.host.split(":")[0] not in ("127.0.0.1", "localhost"):
        abort(403)
    if request.method == "POST" and request.headers.get("X-Demo-Lab") != "1":
        abort(403)
    alive["idle"] = 0
    if request.path.startswith("/api/") and request.path != "/api/quit" and not ready.is_set():
        if request.path == "/api/status":                    # отвечаем сразу: по этому ответу нас узнаёт второй запуск, а окно включает заставку
            return jsonify(app="closing" if alive.get("quit") else "demo-lab", build=str(BUILD), pid=os.getpid(), loading=True, motion=config().get("motion"),
                           running=[], done=0, left=0, errors={}, matches=0, update=update_view())      # пустые поля: их ждёт страница, открытая ещё до обновления
        if not ready.wait(120):
            return jsonify(error="Программа ещё загружается."), 503


@app.get("/api/ready")
def is_ready():
    """Отвечает, когда всё загрузилось: ждёт only_local."""
    return jsonify(ok=ready.is_set())


@app.get("/")
def index():
    return send_from_directory(ROOT / "web", "index.html")


@app.get("/web/<path:f>")
def web(f):
    return send_from_directory(ROOT / "web", f)


@app.get("/api/status")
def status():
    left = len(waiting())          # то, что докачалось и ждёт очереди
    with lock:
        now = [os.path.basename(p) for p in RUNNING]
    return jsonify(app="closing" if alive.get("quit") else "demo-lab", build=str(BUILD), pid=os.getpid(), running=now, done=progress["done"], left=left, errors=failed(), matches=len(MATCHES), update=update_view(), motion=config().get("motion"),
                   stamp=f"{len(MATCHES)}-{progress['done']}-{(fc['data'] or {}).get('at')}-{fc['busy']}-{fc['error']}-{len(ROOMS)}")


def chosen(last_first=False):
    """Матчи и игрок с учётом фильтров из адреса. last_first: последние N берём среди всех карт, а не на выбранной."""
    count, names = {}, {}
    for m in sorted(every(), key=lambda m: m["date"]):
        for s, p in m["players"].items():
            count[s] = count.get(s, 0) + 1
            names[s] = p["name"]
    sid = request.args.get("player") or config().get("player")
    if count and sid not in count:
        sid = max(count, key=count.get)
    ms = sorted((m for m in every() if sid in m["players"]), key=lambda m: m["date"])
    last, here = request.args.get("last", type=int) or 0, lambda ms: [m for m in ms if request.args.get("map", "") in ("", m["map"])]  # noqa: E731
    return sid, here(ms[-last:]) if last_first else here(ms)[-last:], count, names


REPORTS = {}                 # готовые отчёты: считаются почти секунду, а нужны при каждом переключении вкладок


def make_report(sid, ms):
    everything = every()
    key = (sid, tuple(m["id"] for m in ms), tuple(sorted((m["id"], m["version"], m["date"], m.get("date_exact", False)) for m in everything)))
    if key not in REPORTS:
        if len(REPORTS) >= 20:
            REPORTS.clear()
        REPORTS[key] = patterns.report(ms, sid, everything)
    return REPORTS.get(key) or patterns.report(ms, sid, everything)      # соседний запрос мог только что всё очистить


@app.get("/api/report")
def get_report():
    sid, ms, count, names = chosen()
    if not count:
        return jsonify(n=0, players=[], maps=[], matches=[], faceit=faceit_view())
    maps = sorted({m["map"] for m in every() if sid in m["players"]})
    players = sorted(({"id": s, "name": names[s], "n": n} for s, n in count.items()), key=lambda x: -x["n"])[:200]
    if sid not in (x["id"] for x in players):                # выбрали из разбора матча, а в список он не поместился
        players.append(dict(id=sid, name=names[sid], n=count[sid]))
    rooms = {m["id"]: dict(r, levels=None, room=room_id(m)) for m in ms if (r := room_view(m, sid))}
    # задержку считаем по всем матчам: фильтр «последние 5» спрятал бы, что было до смены настройки
    net = curve.net([m for m in every() if sid in m["players"]], sid, config().get("net_change") if sid == config().get("player") else None)
    return jsonify(**make_report(sid, ms), net=net, rooms=rooms, elo_log=elo_view(sid), player=sid, saved=config().get("player"), players=players, maps=maps, faceit=faceit_view(),
                   old=sum(m["version"] != parse.VERSION for m in every()))


PATTERNS = {}                # последний ответ вкладки «Паттерны»: перебор ситуаций идёт пару секунд, второй раз не считаем
deep = threading.Lock()


def duel_data():
    """Дуэли всех матчей: матч -> данные. Первый раз собираем из записей движений, потом читаем с диска."""
    out = {}
    for m in every():
        try:
            d = duels.get(DUELS, m, lambda i: replay.load(REPLAYS, i))
        except Exception:
            logging.exception("не собрались дуэли %s", m["id"])
            continue
        if d:
            out[m["id"]] = d
    return out


def find_patterns(sid, ms):
    with deep:                                               # два запроса сразу не считаем дважды
        data = duel_data()                                   # записи движений могли появиться позже матча, поэтому они тоже в ключе
        key = (sid, tuple((m["id"], m["date"]) for m in ms), tuple(sorted((m["id"], m["version"], m["id"] in data) for m in every())))
        if PATTERNS.get("key") != key:
            plants = {i: d["plants"] for i, d in data.items()}
            T = duels.table(ms, data)
            found = duels.find(T, ms, sid) if T else duels.EMPTY
            b = chance.model(every(), plants)
            PATTERNS.update(key=key, value=dict(found, total=len(ms), have=sum(m["id"] in data for m in ms), dear=chance.dear(b, ms, plants, sid), deaths=chance.deaths(b, ms, plants, sid), trades=chance.trades(every(), ms, sid)))
        return PATTERNS["value"]


@app.get("/api/patterns")
def get_patterns():
    sid, ms, *_ = chosen()
    return jsonify(find_patterns(sid, ms))


@app.get("/api/pros")
def get_pros():
    """Игрок рядом с профи. Их цифры зашиты в программу и с матчами из data не смешиваются."""
    sid, ms, *_ = chosen()
    foes = [r["elo"][1] for m in ms if (r := room_view(m, sid)) and r["elo"]]
    return jsonify(pros.view(ms, sid, round(median(foes)) if foes else None))


@app.get("/api/map")
def get_map():
    """Точки смертей и киллов + силуэт карты, собранный из того, где вообще ходили игроки."""
    sid, ms, *_ = chosen(last_first=True)                    # как в таблице карт на том же экране
    side = request.args.get("side")
    pts = []
    for m in ms:
        for k in m["kills"]:
            if k["enemy"] and sid in (k["victim"], k["attacker"]):
                dead = k["victim"] == sid
                if side and patterns.side_of(m, sid, k) != side:
                    continue
                who = m["players"].get(k["attacker"] if dead else k["victim"], {}).get("name", "?")
                pts.append(dict(patterns.moment(m, k), dead=dead, pos=k["vpos"] if dead else k["apos"], foe=k["apos"] if dead else k["vpos"],
                                place=k["place"] if dead else k["aplace"], who=who, weapon=k["weapon"], hs=k["hs"], traded=k["traded"],
                                opening=k["opening"], alive=[k["alive_v"], k["alive_a"]]))
    return jsonify(radar=base_view(request.args.get("map")), points=pts, places=patterns.places(ms, sid, side or None))


@app.get("/api/match")
def get_match():
    """Один матч подробно. Обычные цифры игрока берём из всех его матчей, фильтры тут ни при чём."""
    m, sid = MATCHES.get(request.args.get("id")), request.args.get("player")
    if not m or sid not in m["players"]:
        abort(404)
    with deep:
        plants = {i: d["plants"] for i, d in duel_data().items()}
    price = chance.costs(chance.model(every(), plants), m, plants.get(m["id"]), sid)
    room = room_view(m, sid)
    change = next((q for q in elo_view(sid) if q["match"] and q["match"] == room_id(m)), None)
    return jsonify(dict(patterns.match_view(m, sid, [x for x in every() if sid in x["players"]], price), room=room, elo=change))


@app.get("/api/aim")
def get_aim():
    """Кривые наводки игрока в одном матче."""
    m, sid = MATCHES.get(request.args.get("id")), request.args.get("player")
    if not m or sid not in m["players"]:
        abort(404)
    return jsonify(curve.view(m, sid, replay.load(REPLAYS, m["id"])))


@app.get("/api/replay")
def get_replay():
    """Движения игроков в одном раунде и силуэт карты под них."""
    m, sid, r = MATCHES.get(request.args.get("id")), request.args.get("player"), request.args.get("round", 0, type=int)
    if not m or sid not in m["players"] or not 1 <= r <= len(m["rounds"]):
        abort(404)
    data = replay.load(REPLAYS, m["id"])
    if not data or len(data["rounds"]) != len(m["rounds"]):
        return jsonify(missing=True)
    return jsonify(dict(patterns.replay_view(m, sid, data, r), rounds=len(m["rounds"]), radar=base_view(m["map"])))


def cells_of(name):
    """Силуэт карты: где вообще ходили игроки во всех матчах."""
    return [list(c) for c in {tuple(c) for m in every() if m["map"] == name for c in m["cells"]}]


def base_of(name):
    """Подложка карты: (описание, картинки) или None. Из игры собираем один раз, по клеткам пересобираем, когда прибавились матчи."""
    n = sum(m["map"] == name for m in every())
    if not n:                                                # название приходит из адреса: незнакомое дальше не пускаем
        return None
    with drawing:
        old = BASE.get(name)
        if not old or not (old[1] and old[1][0]["valve"]) and old[0] != n:
            old = BASE[name] = (n, radar.get(RADARS, name, steams(), lambda: cells_of(name)))
        return old[1]


def base_view(name):
    b = base_of(name)
    return b and dict(b[0], map=name, tag=format(zlib.crc32(b"".join(b[1].values())), "x"))


@app.get("/api/radar.png")
def get_radar():
    b = base_of(request.args.get("map"))
    image = b and b[1].get(request.args.get("kind")) or abort(404)
    return Response(image, mimetype="image/png", headers={"Cache-Control": "private, max-age=604800" if request.args.get("tag") else "no-cache"})      # с tag в адресе новая картинка придёт по новому адресу


@app.get("/api/mapart")
def get_mapart():
    """Фото или значок карты из установленной игры. Нет игры или картинки: 404, окно покажет силуэт."""
    name, kind, names = request.args.get("map"), request.args.get("kind"), {m["map"] for m in every()}
    if name not in names or kind not in radar.ART:           # название из адреса: незнакомое дальше не пускаем
        abort(404)
    with shooting:
        if not names <= PHOTOS:
            radar.photos(RADARS, names, steams())
            PHOTOS.update(names)
    ext = radar.ART[kind][1]
    try:
        image = (RADARS / f"{Path(name).name}-{kind}.{ext}").read_bytes()
    except OSError:
        abort(404)
    return Response(image, mimetype="image/svg+xml" if ext == "svg" else "image/png", headers={"Cache-Control": "private, max-age=86400", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'"})


@app.get("/api/lab")
def get_lab():
    return jsonify(patterns.lab(every()))


@app.get("/api/export")
def get_export():
    """Вся стата игрока одним файлом. Ключ FACEIT сюда не попадает."""
    sid, *_ = chosen()
    if not any(sid in m["players"] for m in every()):
        abort(404)
    data = export.build(every(), sid, failed(), find_patterns(sid, sorted((m for m in every() if sid in m["players"]), key=lambda m: m["date"])),
                        {m["id"]: r for m in every() if sid in m["players"] and (r := room_view(m, sid))}, elo_view(sid))
    name = re.sub(r"[^A-Za-z0-9_-]+", "", data["player"]) or "player"
    return Response(json.dumps(data, ensure_ascii=False, separators=(",", ":")), mimetype="application/json",
                    headers={"Content-Disposition": f'attachment; filename="demo-lab-{name}-{data["made"][:10]}.json"'})


@app.get("/api/settings")
def get_settings():
    c = config()
    return jsonify(watch=c.get("watch", True), folders=c.get("folders", []), active=[str(p) for p in folders()], key=bool(c.get("faceit_key")),
                   updates=c.get("updates", True), update=update_view(), motion=c.get("motion"))


@app.post("/api/settings")
def set_settings():
    q = request.json
    if "watch" in q:
        set_config(watch=bool(q["watch"]))
    if "updates" in q:
        set_config(updates=bool(q["updates"]))
    if "motion" in q:                                        # анимация: пока не трогали, слушаемся настройки Windows
        set_config(motion=bool(q["motion"]))
    if "net_change" in q:                                    # когда поменял настройку сети в CS2; пусто = убрать отметку
        try:
            when = q["net_change"] and datetime.strptime(str(q["net_change"])[:16].replace("T", " "), "%Y-%m-%d %H:%M").strftime("%Y-%m-%d %H:%M")
        except ValueError:
            return jsonify(error="Непонятная дата."), 400
        set_config(net_change=when or None)
    if "add" in q:
        p = Path(str(q["add"]).strip().strip('"'))
        if not p.is_absolute() or not p.is_dir():
            return jsonify(error="Такой папки нет. Скопируй путь из адресной строки проводника."), 400
        set_config(folders=sorted({*config().get("folders", []), str(p)}))
    if "remove" in q:
        set_config(folders=[x for x in config().get("folders", []) if x != q["remove"]])
    if "key" in q:
        set_config(faceit_key=str(q["key"]).strip())
        if not q["key"]:
            fc.update(data=None, error="")
            FACEIT_FILE.unlink(missing_ok=True)
        threading.Thread(target=sync_faceit, daemon=True).start()
    wake.set()
    return get_settings()


@app.post("/api/faceit")
def refresh_faceit():
    threading.Thread(target=sync_faceit, daemon=True).start()
    return jsonify(ok=True)


@app.post("/api/open")
def open_room():
    """Открывает комнату матча в обычном браузере: там ты уже залогинен на FACEIT."""
    url = next((x["url"] for x in (fc["data"] or {}).get("matches", []) if x["id"] == request.json.get("id")), None) or abort(404)
    webbrowser.open(url)
    return jsonify(ok=True)


@app.post("/api/scan")
def scan():
    ERRORS.clear()
    wake.set()
    return jsonify(ok=True)


@app.post("/api/upload")
def upload():
    f = re.sub(r"[^\w.\-]+", "_", os.path.basename(request.args.get("name", "")))
    if not f.lower().endswith(EXT):
        return jsonify(error="Нужен файл .dem, .dem.zst, .dem.gz или .dem.bz2"), 400
    full = DEMOS / f
    part = DEMOS / (f + ".part")
    try:
        with open(part, "wb") as h:
            while chunk := request.stream.read(1 << 20):
                h.write(chunk)
        when = request.args.get("time", type=float)
        if when:
            os.utime(part, (when / 1000, when / 1000))
        os.replace(part, full)
    finally:
        part.unlink(missing_ok=True)
    ERRORS.pop(str(full), None)
    wake.set()
    return jsonify(ok=True)


@app.post("/api/player")
def set_player():
    set_config(player=str(request.json["player"]))
    threading.Thread(target=sync_faceit, daemon=True).start()
    return jsonify(ok=True)


@app.post("/api/date")
def set_date():
    m = MATCHES.get(request.json["id"]) or abort(404)
    try:
        when = datetime.strptime(request.json["date"][:16].replace("T", " "), "%Y-%m-%d %H:%M")
    except ValueError:
        abort(400)
    if not 2023 <= when.year <= datetime.now().year:             # CS2 вышла в 2023, раньше матчей быть не могло
        abort(400)
    m.update(date=when.strftime("%Y-%m-%d %H:%M"), date_exact=True)
    with lock:
        save(m)
    return jsonify(ok=True)


@app.post("/api/update/check")
def ask_update():
    check_update()
    return jsonify(update_view())


@app.post("/api/update")
def do_update():
    """Ставит новую версию и перезапускает программу через start.bat: он доставит библиотеки, если список поменялся."""
    with lock:
        if up["busy"] or not up["new"]:
            return jsonify(error="Обновления нет или оно уже ставится."), 400
        up["busy"] = True
    try:
        update.install(ROOT, up["new"])
        if sys.platform == "win32":                          # ждём 3 секунды, чтобы мы успели закрыться и отпустить файлы
            subprocess.Popen('cmd /c "ping -n 4 127.0.0.1 >nul & call .\\start.bat"', cwd=ROOT, creationflags=subprocess.CREATE_NEW_CONSOLE)
    except Exception as e:
        up["busy"] = False
        if not isinstance(e, RuntimeError):
            logging.exception("обновление")
        return jsonify(error=str(e) if isinstance(e, RuntimeError) else "Не получилось обновить. Подробности в data/log.txt."), 500
    alive["quit"] = True
    logging.warning("обновился до %s, перезапускаюсь", up["new"]["version"])
    threading.Timer(1, stop).start()
    return jsonify(ok=True)


@app.post("/api/quit")
def quit_app():
    alive["quit"] = True                                     # новый запуск не должен цепляться к тому, кто уже выключается
    logging.warning("выключаюсь: нажали кнопку или запустили новую версию")
    threading.Timer(.5, stop).start()
    return jsonify(ok=True)


# ---------- запуск ----------
def stop():
    import multiprocessing
    for p in multiprocessing.active_children():
        p.terminate()
    os._exit(0)


def nap():
    """Закрываемся сами: окно закрыто 5 минут и разбирать больше нечего."""
    while True:
        time.sleep(5)
        alive["idle"] = 0 if RUNNING else alive["idle"] + 5
        if alive["idle"] >= 300:
            stop()


def show_opened():
    """Окно уже открыто: достаём его наверх, второе не создаём."""
    if sys.platform != "win32":
        return False
    import ctypes
    from ctypes import wintypes
    user = ctypes.WinDLL("user32")
    user.FindWindowExW.restype = wintypes.HWND
    user.FindWindowExW.argtypes = [wintypes.HWND, wintypes.HWND, wintypes.LPCWSTR, wintypes.LPCWSTR]
    for f in (user.IsIconic, user.IsWindowVisible, user.SetForegroundWindow):
        f.argtypes = [wintypes.HWND]
    user.ShowWindow.argtypes = [wintypes.HWND, ctypes.c_int]
    user.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND] + [ctypes.c_int] * 4 + [wintypes.UINT]
    user.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    w, name = None, ctypes.create_unicode_buffer(100)
    while w := user.FindWindowExW(None, w, None, TITLE):
        user.GetClassNameW(w, name, 100)
        if name.value.startswith("WindowsForms") and user.IsWindowVisible(w):      # такой заголовок может быть и у чужого окна
            if user.IsIconic(w):
                user.ShowWindow(w, 9)                        # 9 = развернуть свёрнутое
            for above in (-1, -2):                           # поверх всех и сразу обратно: иначе Windows может только мигнуть значком
                user.SetWindowPos(w, above, 0, 0, 0, 0, 0x43)
            user.SetForegroundWindow(w)
            return True
    return False


def open_window(opened, guest=False):
    """Своё окно программы. Возвращается, когда его закрыли. Не получилось открыть: показываем в обычном браузере.
    opened вызываем, когда окно появилось. guest = сервер работает в другом процессе."""
    try:
        import ctypes
        import webview
        from webview.platforms import winforms
        if winforms.renderer != "edgechromium":
            raise RuntimeError("в Windows нет WebView2")
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID(APP_ID)      # свой значок на панели задач, а не питона
        webview.settings["ALLOW_DOWNLOADS"] = True           # кнопка «Файл для Claude»
        w = webview.create_window(TITLE, URL, width=1280, height=900, min_size=(700, 500), background_color="#0a0f11", text_select=True, zoomable=True)

        def allow_mouse(sender, args):                       # меню правой кнопкой («Вставить») и Ctrl с плюсом: pywebview их выключает
            if args.IsSuccess:
                sender.CoreWebView2.Settings.AreDefaultContextMenusEnabled = True
                sender.CoreWebView2.Settings.AreBrowserAcceleratorKeysEnabled = True

        def before_show(window):
            window.native.browser.webview.CoreWebView2InitializationCompleted += allow_mouse

        def close_with_server():                             # программу выключили: пустое окно не оставляем
            pid, misses = ask_server().get("pid"), 0
            while misses < 2:
                time.sleep(2)
                misses = 0 if ask_server().get("pid") == pid else misses + 1
            w.destroy()

        w.events.before_show += before_show
        w.events.shown += lambda: opened()
        if guest:
            w.events.shown += lambda: threading.Thread(target=close_with_server, daemon=True).start()
        webview.start(icon=str(ROOT / "web" / "icon.ico"), private_mode=False, storage_path=str(ROOT / "data" / "window"))
        signal.signal(signal.SIGINT, signal.default_int_handler)      # pywebview забирает Ctrl+C себе, возвращаем
    except Exception:
        logging.exception("своё окно не открылось, открываю браузер")
        webbrowser.open(URL)
        opened()


def one_at_a_time():
    """Два быстрых клика по ярлыку: второй запуск ждёт, пока откроется первый. Возвращает функцию «я открылся»."""
    if sys.platform != "win32":
        return lambda: None
    import ctypes
    from ctypes import wintypes
    k = ctypes.WinDLL("kernel32")
    k.CreateSemaphoreW.restype = wintypes.HANDLE
    k.CreateSemaphoreW.argtypes = [wintypes.LPVOID, wintypes.LONG, wintypes.LONG, wintypes.LPCWSTR]
    k.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    k.ReleaseSemaphore.argtypes = [wintypes.HANDLE, wintypes.LONG, wintypes.LPVOID]
    h = k.CreateSemaphoreW(None, 1, 1, f"DemoLab-{PORT}")
    k.WaitForSingleObject(h, 20000)
    return lambda: k.ReleaseSemaphore(h, 1, None)


def port_open():
    with socket.socket() as s:
        s.settimeout(.5)
        return s.connect_ex(("127.0.0.1", PORT)) == 0


def ask_server():
    """Что отвечает работающая программа. Пусто, если её нет или она уже выключается."""
    try:
        with urllib.request.urlopen(URL + "/api/status", timeout=3) as r:
            q = json.load(r)
            return q if q.get("app") == "demo-lab" else {}
    except (OSError, ValueError):
        return {}


def quit_server():
    try:
        urllib.request.urlopen(urllib.request.Request(URL + "/api/quit", data=b"", headers={"X-Demo-Lab": "1"}), timeout=3).close()
    except OSError:
        pass


def tell(text):
    logging.error(text)
    if sys.platform == "win32":
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, text, TITLE, 0x50010)      # поверх окна с заставкой


def prepare():
    """Загрузка под заставкой: библиотеки, матчи, первый отчёт. Потом запускаем фоновую работу."""
    try:
        heavy()
        parse.clean_temp()
        load()
    except ImportError as e:
        logging.exception("не запустилось")
        no_library(e)
        os._exit(1)
    except Exception as e:
        logging.exception("не запустилось")
        tell(f"Demo Lab не запустился: {e}\nПодробности в data/log.txt")
        os._exit(1)
    try:
        with app.test_request_context("/api/report"):        # считаем заранее, чтобы окно получило его сразу
            sid, ms, count, _ = chosen()
            if count:
                make_report(sid, ms)
    except Exception:
        logging.exception("первый отчёт")                     # не страшно: окно спросит ещё раз и покажет ошибку
    ready.set()
    for f in (watcher, faceit_loop, update_loop, nap):
        threading.Thread(target=f, daemon=True).start()


def main():
    LOG.parent.mkdir(exist_ok=True)
    if LOG.exists() and LOG.stat().st_size > 1_000_000:
        LOG.unlink()
    logging.basicConfig(filename=LOG, encoding="utf-8", level=logging.WARNING, format="%(asctime)s %(levelname)s %(message)s")
    if sys.stdout is None:                                   # запуск без чёрного окна: писать некуда
        sys.stdout = sys.stderr = open(os.devnull, "w")
    window = "--no-browser" not in sys.argv
    opened = one_at_a_time()
    wait_until = time.time() + 6                             # прошлая копия может ещё выключаться, это пара секунд
    while port_open():
        running = ask_server()
        if running and running.get("build") != str(BUILD):
            quit_server()                                    # код обновился: старую копию выключаем, недоразобранное разберём сами
        elif running:
            if window and not show_opened():
                open_window(opened, guest=True)
            else:
                opened()
            return
        if time.time() > wait_until:
            tell(f"Порт {PORT} занят другой программой. Закрой её или перезагрузи компьютер и запусти Demo Lab снова.")
            return
        time.sleep(.5)
    logging.getLogger("werkzeug").setLevel(logging.ERROR)
    server = make_server("127.0.0.1", PORT, app, threaded=True)
    for f in (server.serve_forever, prepare):
        threading.Thread(target=f, daemon=True).start()
    print(f"Demo Lab: {URL}")
    if window:
        open_window(opened)                                  # окну нужен главный поток, поэтому сервер работает в соседнем
    else:
        opened()
    while True:                                              # окно закрыли: доделываем разбор, выключит нас nap
        time.sleep(60)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        logging.exception("не запустилось")
        tell(f"Demo Lab не запустился: {e}\nПодробности в data/log.txt")
