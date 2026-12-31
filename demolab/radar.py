"""Подложка карты: силуэт, высоты и радар. Всё берём из установленной у человека CS2, картинки Valve с программой не раздаём.

Из pak01: overviews/<карта>.txt (где картинка лежит в мире, этажи, точки A и B) и сам радар.
Из maps/<карта>.vpk: сетка ходьбы (.nav), у неё в каждой точке есть высота.
Игры или карты нет: рисуем по клеткам, где ходили игроки. Готовое лежит в data/radars/.
"""
import json, logging, os, re, struct, zlib
from pathlib import Path
import numpy as np
from scipy.ndimage import binary_dilation, binary_erosion, distance_transform_edt, gaussian_filter, label, maximum_filter, minimum_filter

FORMAT = 1                          # поменял рисование или поля: подними, картинки пересоберутся
SIZE = 1024                         # сторона картинки в точках
CELL, CELL_Z = 48, 64               # клетки из parse.py
FLOOR = {"de_nuke": -495, "de_train": -50, "de_vertigo": 11700}      # высота, которая делит этажи, если игры нет
# точки A и B: буква, x, y, на нижнем ли этаже. Середина мест, где в демках ставили бомбу. Остальные карты берём из файлов игры
SITES = {"de_nuke": [["A", 680, -770, False], ["B", 625, -1000, True]], "de_anubis": [["A", 1250, 1920, False], ["B", -1045, 655, False]],
         "de_dust2": [["A", 1128, 2518, False], ["B", -1530, 2650, False]], "de_mirage": [["A", -465, -2178, False], ["B", -2052, 279, False]],
         "de_cache": [["A", -170, 1786, False], ["B", -80, -1250, False]], "de_inferno": [["A", 1977, 408, False], ["B", 390, 2766, False]],
         "de_ancient": [["A", -1366, 850, False], ["B", 1000, 90, False]]}
GAME = "steamapps/common/Counter-Strike Global Offensive/game/csgo"
LOW, HIGH = np.array([38, 46, 60.]), np.array([128, 121, 109.])      # цвет самого низа и самого верха карты


# ---------- файлы игры ----------
def games(steams):
    """Папки csgo во всех библиотеках Steam, свежая игра первой: старых копий на диске бывает несколько."""
    libs = []
    for s in steams:
        libs.append(Path(s))
        try:
            text = (Path(s) / "steamapps/libraryfolders.vdf").read_text("utf-8", "replace")
            libs += [Path(x.replace("\\\\", "\\")) for x in re.findall(r'"path"\s+"([^"]+)"', text)]
        except OSError:
            pass
    found = {}
    for lib in libs:
        pak = lib / GAME / "pak01_dir.vpk"
        try:
            found[os.path.normcase(os.path.normpath(lib))] = (pak.stat().st_mtime, lib / GAME)
        except OSError:
            pass
    return [p for _, p in sorted(found.values(), key=lambda x: -x[0])]


class Vpk:
    """Архив Valve. Читаем только список файлов и нужный кусок."""
    def __init__(self, path):
        self.path = Path(path)
        with open(path, "rb") as f:
            sign, version, size = struct.unpack("<III", f.read(12))
            if sign != 0x55AA1234 or version not in (1, 2):
                raise ValueError("не VPK")
            head = 28 if version == 2 else 12
            f.seek(head)
            b = f.read(size)
        self.base, self.files, o = head + size, {}, 0

        def word():
            nonlocal o
            e = b.index(b"\0", o)
            w, o = b[o:e].decode("latin1"), e + 1
            return w
        while ext := word():
            while folder := word():
                while name := word():
                    _, small, part, at, n, _ = struct.unpack_from("<IHHIIH", b, o)
                    o += 18
                    self.files[(folder + "/" if folder != " " else "") + name + "." + ext] = (b[o:o + small], part, at, n)
                    o += small

    def read(self, name):
        small, part, at, n = self.files[name]
        own = part == 0x7FFF                                # лежит в этом же файле
        with open(self.path if own else self.path.with_name(self.path.name.replace("_dir.vpk", f"_{part:03d}.vpk")), "rb") as f:
            f.seek(at + self.base if own else at)
            return small + f.read(n)


def unlz4(s, size):
    out, i, n = bytearray(), 0, len(s)

    def more(v):
        nonlocal i
        while v >= 15:
            b = s[i]
            i += 1
            v += b
            if b != 255:
                break
        return v
    while i < n and len(out) < size:
        mark = s[i]
        i += 1
        k = more(mark >> 4)
        out += s[i:i + k]
        i += k
        if i >= n:
            break
        back = s[i] | s[i + 1] << 8
        i += 2
        k, p = more(mark & 15) + 4, len(out) - back
        if back == 0 or p < 0:
            raise ValueError("битый LZ4")
        out += out[p:p + k] if back >= k else (out[p:] * (k // back + 1))[:k]
    return bytes(out)


def texture(d):
    """Картинка .vtex_c -> массив SIZE x SIZE x RGBA. Понимаем только то, в чём Valve хранит радары: BGRA без потерь."""
    body, _, _, at, blocks = struct.unpack_from("<IHHII", d)
    o = 8 + at
    for i in range(blocks):
        name, off, _ = struct.unpack_from("<4sII", d, o + 12 * i)
        if name == b"DATA":
            w, h, _, kind = struct.unpack_from("<HHHB", d, o + 12 * i + 4 + off + 20)
            break
    else:
        raise ValueError("нет описания картинки")
    if kind != 28 or (w, h) != (SIZE, SIZE):
        raise ValueError(f"незнакомый вид картинки: {kind}, {w}x{h}")
    raw, need = d[body:], w * h * 4
    if len(raw) != need:
        raw = unlz4(raw, need)
    if len(raw) != need:
        raise ValueError("картинка распаковалась не целиком")
    return np.frombuffer(raw, np.uint8).reshape(h, w, 4)[..., [2, 1, 0, 3]]


def walk(n):
    """Сетка ходьбы .nav -> список многоугольников (точки x, y, z). Начало у неё разное в разных версиях, поэтому список точек ищем и проверяем."""
    if n[:4] != b"\xce\xfa\xed\xfe":
        raise ValueError("не nav")
    for o in range(12, min(8192, len(n) - 4)):
        k, = struct.unpack_from("<I", n, o)
        if not 200 < k < 200000 or o + 4 + 12 * k + 4 > len(n):
            continue
        p = np.frombuffer(n, "<f4", 3 * k, o + 4).reshape(-1, 3)
        if not (np.abs(np.nan_to_num(p, nan=1e9)) < 20000).all() or (np.abs(p) > 1).mean() < .6:
            continue
        o += 4 + 12 * k
        out, (many,) = [], struct.unpack_from("<I", n, o)
        o += 4
        for _ in range(many):
            c = n[o]
            ix = struct.unpack_from(f"<{c}I", n, o + 1)
            if not 3 <= c <= 64 or max(ix) >= k:
                raise ValueError("незнакомая версия nav")
            out.append(p[list(ix)].astype(float))
            o += 1 + 4 * c + 4
        return out
    raise ValueError("в nav нет списка точек")


def overview(text):
    """Описание радара: где он в мире, где делятся этажи, где A и B (в долях картинки)."""
    get = lambda k: float(m[1]) if (m := re.search(rf'"{k}"\s+"(-?[\d.]+)"', text, re.I)) else None      # noqa: E731
    x, y, scale = get("pos_x"), get("pos_y"), get("scale")
    if None in (x, y, scale) or scale <= 0:
        raise ValueError("нет координат радара")
    low = re.search(r'"lower"[^{]*\{[^}]*?"AltitudeMax"\s+"(-?[\d.]+)"', text, re.S)
    sites = [[s, round(x + u * SIZE * scale), round(y - v * SIZE * scale), False] for s in "AB" if (u := get(f"bomb{s}_x")) and (v := get(f"bomb{s}_y"))]
    return dict(x=x, y=y, scale=scale, cut=float(low[1]) if low else None, sites=sites)


# ---------- рисование ----------
def shape(alpha):
    """Силуэт карты без мусора: у некоторых радаров по краю картинки идёт полоска, попадаются и одинокие точки."""
    m = alpha > 128                                         # на нижнем этаже верхний нарисован полупрозрачным, он сюда не попадает
    m[:3], m[-3:], m[:, :3], m[:, -3:] = False, False, False, False
    parts, _ = label(m)
    big = np.bincount(parts.ravel()) >= 150
    big[0] = False
    return big[parts]


def heights(polys, o):
    """Высота пола в каждой точке картинки. Где пола два, виден верхний, как на радаре."""
    z = np.full((SIZE, SIZE), np.nan)
    for p in sorted(polys, key=lambda p: p[:, 2].mean()):
        u, v, w = (p[:, 0] - o["x"]) / o["scale"], (o["y"] - p[:, 1]) / o["scale"], p[:, 2]
        a, b, c, d = max(0, int(u.min())), min(SIZE, int(u.max()) + 2), max(0, int(v.min())), min(SIZE, int(v.max()) + 2)
        if a >= b or c >= d:
            continue
        X, Y = np.meshgrid(np.arange(a, b) + .5, np.arange(c, d) + .5)
        side = [(u[i] - u[i - 1]) * (Y - v[i - 1]) - (v[i] - v[i - 1]) * (X - u[i - 1]) for i in range(len(p))]
        inside = np.all([s >= -.7 for s in side], 0) | np.all([s <= .7 for s in side], 0)
        plane = np.linalg.lstsq(np.c_[u, v, np.ones(len(p))], w, rcond=None)[0]
        z[c:d, a:b][inside] = np.clip(plane[0] * X + plane[1] * Y + plane[2], w.min(), w.max())[inside]
    return z


def spread(z, mask):
    """Щели между многоугольниками и места под ящиками: берём высоту ближайшего соседа."""
    if np.isnan(z).all():
        return np.zeros_like(z)
    near = distance_transform_edt(np.isnan(z), return_distances=False, return_indices=True)
    z = z[tuple(near)]
    w = gaussian_filter(mask.astype(float), 1.5)
    return np.where(mask, gaussian_filter(np.where(mask, z, 0), 1.5) / np.maximum(w, 1e-6), 0)


def relief(mask, z, span, light=None):
    """Тёмная карта: чем выше, тем светлее. Обрывы темнее, край обведён. light: яркость радара, от неё ящики и ступеньки."""
    f = np.clip((z - span[0]) / max(64, span[1] - span[0]), 0, 1)[..., None]
    rgb = LOW + (HIGH - LOW) * f
    drop = np.where(binary_erosion(mask, iterations=2), maximum_filter(z, 3) - minimum_filter(z, 3), 0)
    rgb *= (1 - .45 * np.clip((gaussian_filter(drop, .7) - 14) / 30, 0, 1))[..., None]
    if light is not None:
        w = np.maximum(gaussian_filter(mask.astype(float), 10), 1e-6)
        rgb *= (1 + np.clip((light - gaussian_filter(np.where(mask, light, 0), 10) / w) / 110, -.45, .45))[..., None]
    rgb[mask & ~binary_erosion(mask, iterations=2)] = (150, 156, 166)
    soft = gaussian_filter(mask.astype(float), .6)
    out = np.zeros((SIZE, SIZE, 4))
    out[..., :3] = np.where(binary_dilation(mask)[..., None] & ~mask[..., None], (150, 156, 166), rgb)
    out[..., 3] = 255 * soft
    return np.clip(out, 0, 255).astype(np.uint8)


def png(a):
    h, w = a.shape[:2]
    part = lambda n, d: struct.pack(">I", len(d)) + n + d + struct.pack(">I", zlib.crc32(n + d))      # noqa: E731
    rows = np.c_[np.zeros((h, 1), np.uint8), a.reshape(h, -1)].tobytes()
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + part(b"IDAT", zlib.compress(rows, 6)) + part(b"IEND", b"")


def pack(o, masks, zs, lights=None, plain=None):
    """Собирает картинки обоих этажей и описание для окна."""
    seen = np.concatenate([z[m] for m, z in zip(masks, zs)]) if any(m.any() for m in masks) else np.zeros(1)
    images, spans = {}, []
    for i, (m, z) in enumerate(zip(masks, zs)):
        span = np.percentile(z[m] if m.any() else seen, [2, 98])
        spans.append([int(x) for x in span])
        images[f"dark{i}"] = png(relief(m, z, span, lights and lights[i]))
        if plain:
            images[f"valve{i}"] = png(plain[i])
    ys, xs = np.nonzero(np.any(masks, 0))
    k = o["scale"]
    box = [o["x"] + xs.min() * k, o["y"] - (ys.max() + 1) * k, o["x"] + (xs.max() + 1) * k, o["y"] - ys.min() * k] if len(xs) else [o["x"], o["y"] - SIZE * k, o["x"] + SIZE * k, o["y"]]
    return dict(x=o["x"], y=o["y"], size=SIZE * k, cut=o["cut"], sites=o["sites"], box=[round(v) for v in box], heights=spans, valve=bool(plain)), images


def from_game(game, name):
    """Карта из файлов игры. Нет такой карты: KeyError."""
    pak = Vpk(game / "pak01_dir.vpk")
    o = overview(pak.read(f"resource/overviews/{name}.txt").decode("utf-8", "replace"))
    pics = [texture(pak.read(f"panorama/images/overheadmaps/{name}{x}_radar_psd.vtex_c")) for x in (("",) if o["cut"] is None else ("", "_lower"))]
    polys = walk(Vpk(game / "maps" / f"{name}.vpk").read(f"maps/{name}.nav"))
    if o["cut"] is not None:                                # на каком этаже точка: смотрим, на какой высоте там пол
        for s in o["sites"]:
            near = [p[:, 2].mean() for p in polys if np.hypot(*(p[:, :2].mean(0) - s[1:3])) < 250]
            s[3] = bool(near) and bool(np.median(near) < o["cut"])
    o["sites"] = SITES.get(name, o["sites"])
    whole = heights(polys, o) if o["cut"] is not None else None
    masks = [shape(p[..., 3]) for p in pics]
    zs = []
    for i, m in enumerate(masks):
        mine = polys if o["cut"] is None else [p for p in polys if (p[:, 2].mean() < o["cut"]) == (i == 1)]
        z = heights(mine, o)
        if whole is not None:                               # на Train радар верха показывает всю карту: где пола этого этажа рядом нет, берём настоящий пол другого
            far = distance_transform_edt(np.isnan(z)) > 15
            z[far] = whole[far]
        zs.append(spread(z, m))
    return pack(o, masks, zs, [p[..., :3].astype(float) @ (.3, .59, .11) for p in pics], pics)


def from_cells(name, cells):
    """Карта по клеткам, где ходили игроки: грубее, но работает без игры."""
    c = np.array(cells, float)
    c = c[np.argsort(-c[:, 2], kind="stable")]              # клетки в столбике одна над другой: это прыжки, нужен пол, поэтому он последний
    x0, y0, x1, y1 = c[:, 0].min() - 2, c[:, 1].min() - 2, c[:, 0].max() + 3, c[:, 1].max() + 3
    side = max(x1 - x0, y1 - y0)
    k = SIZE / side                                         # точек на клетку
    o = dict(x=float(x0 * CELL), y=float((y0 + side) * CELL), scale=float(CELL / k), cut=FLOOR.get(name), sites=SITES.get(name, []))
    masks, zs = [], []
    for i in range(1 if o["cut"] is None else 2):
        mine = c if o["cut"] is None else c[(c[:, 2] * CELL_Z < o["cut"]) == (i == 1)]
        z = np.full((SIZE, SIZE), np.nan)
        for a, b, h in mine:
            u, v = (a - x0) * k, (y0 + side - b - 1) * k
            z[int(v):int(np.ceil(v + k)), int(u):int(np.ceil(u + k))] = h * CELL_Z
        m = gaussian_filter((~np.isnan(z)).astype(float), k * .45) > .5      # скругляем лесенку из клеток
        masks.append(m)
        w = np.maximum(gaussian_filter(m.astype(float), k * .9), 1e-6)       # за краем карты нули, без деления они тянут высоту у стен вниз
        zs.append(np.where(m, gaussian_filter(spread(z, m), k * .9) / w, 0))
    return pack(o, masks, zs)


# ---------- готовое ----------
def stamp(game, name):
    """По чему понимаем, что игра обновилась и картинку пора пересобрать."""
    return [FORMAT, *(int((game / f).stat().st_mtime) for f in ("pak01_dir.vpk", f"maps/{name}.vpk"))]


def get(folder, name, steams, cells):
    """(описание, картинки) карты. cells: функция, которая отдаёт клетки. None = рисовать нечего."""
    if not re.fullmatch(r"[A-Za-z0-9_-]+", name):             # название пришло из демки, а мы строим из него путь к файлу
        spots = cells()
        return from_cells(name, spots) if spots else None
    file = folder / f"{name}.json"
    try:
        saved = json.loads(file.read_text("utf-8"))
        ready = {i: (folder / f"{name}-{i}.png").read_bytes() for i in saved["images"]}
        if saved["stamp"][0] != FORMAT or not all(b[:4] == b"\x89PNG" and b[-8:-4] == b"IEND" for b in ready.values()):
            saved = None                                    # другой версии или недописанное: выключили свет посреди записи
    except (OSError, ValueError, KeyError, IndexError, TypeError):
        saved = None
    for game in games(steams):
        try:
            mark = stamp(game, name)
        except OSError:
            continue                                        # в этой копии игры такой карты нет
        if saved and saved["stamp"] == mark:
            break
        try:
            info, images = from_game(game, name)
        except Exception:                                   # Valve поменяла формат: живём на том, что есть
            logging.exception("карта %s не прочиталась из игры", name)
            continue
        try:
            folder.mkdir(parents=True, exist_ok=True)
            file.unlink(missing_ok=True)                    # описание пишем последним: есть оно, значит, картинки к нему подходят
            for i, b in images.items():
                keep(folder / f"{name}-{i}.png", b)
            keep(file, json.dumps(dict(info, stamp=mark, images=list(images))).encode())
        except OSError:                                     # диск полон или файл занят: карта уже в памяти, в другой раз соберём снова
            logging.exception("карта %s не сохранилась", name)
        return info, images
    if saved:                                               # игру удалили или она не читается: прошлые картинки годятся
        return {k: v for k, v in saved.items() if k not in ("stamp", "images")}, ready
    spots = cells()
    return from_cells(name, spots) if spots else None


# ---------- фото и значки карт ----------
PNG = "png", b"\x89PNG\r\n\x1a\n", b"IEND\xaeB`\x82"
ART = {"photo": ("screenshots/720p/{}_png.vtex_c", *PNG), "thumb": ("screenshots/360p/{}_png.vtex_c", *PNG), "badge": ("map_icon_{}.vsvg_c", "svg", b"<svg", b"</svg>")}


def photos(folder, names, steams):
    """Достаёт из игры фото и значок каждой карты в data/radars/. Внутри файлов Valve лежат обычные PNG и SVG, их и вырезаем."""
    names, file = sorted(n for n in names if re.fullmatch(r"[A-Za-z0-9_-]+", n)), folder / "art.json"
    try:
        saved = json.loads(file.read_text("utf-8"))
    except (OSError, ValueError):
        saved = {}
    for game in games(steams):
        try:
            pak = game / "pak01_dir.vpk"
            mark = int(pak.stat().st_mtime)
            if saved.get("stamp") == mark and set(names) <= set(saved.get("names", [])):
                return
            pak = Vpk(pak)
            folder.mkdir(parents=True, exist_ok=True)
            for n in names:
                for kind, (path, ext, head, tail) in ART.items():
                    path = "panorama/images/map_icons/" + path.format(n)
                    if path in pak.files:
                        b = pak.read(path)
                        a, z = b.find(head), b.rfind(tail)
                        if 0 <= a < z:
                            keep(folder / f"{n}-{kind}.{ext}", b[a:z + len(tail)])
            keep(file, json.dumps(dict(stamp=mark, names=names)).encode())
            return
        except Exception:                                   # Valve поменяла формат или диск полон: останется то, что есть, или силуэт
            logging.exception("фото карт не прочитались из игры")


def keep(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(data)
    os.replace(tmp, path)
