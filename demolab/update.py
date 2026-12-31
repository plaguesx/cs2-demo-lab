"""Обновление программы с GitHub. Проверяем при запуске и потом раз в день, ставим только по кнопке.

Берём файл DemoLab-*.zip из последнего релиза, сверяем контрольную сумму и меняем файлы программы.
Папки и файлы из KEEP (стата, демки, библиотеки, ключ) обновление не трогает. Старые файлы остаются в data/update/old.
"""
import hashlib, http.client, json, os, re, shutil, urllib.error, urllib.request, zipfile
from pathlib import Path, PurePosixPath

VERSION = "1.2.0"                            # подними перед релизом: тег на GitHub должен быть таким же, с буквой v
REPO = "plaguesx/cs2-demo-lab"
API = f"https://api.github.com/repos/{REPO}/releases/latest"
FILES = f"https://github.com/{REPO}/releases/download/"
PAGE = f"https://github.com/{REPO}/releases"
KEEP = ("data", "demos", "venv", "config.json", "config.bad.json", ".git", ".gitignore", ".gitattributes", ".claude")
MARK = "swapping.json"                       # лежит в data/update, пока идёт подмена файлов
MUST = ("app.py", "start.bat", "requirements.txt", "demolab/update.py", "web/index.html", "web/app.js")
LIMIT = 60_000_000                           # больше программа не весит: значит, скачалось что-то не то


def number(text):
    """«v1.2.0» -> (1, 2, 0). Непонятная версия -> None."""
    m = re.fullmatch(r"v?(\d+)\.(\d+)(?:\.(\d+))?", str(text).strip())
    return tuple(int(x or 0) for x in m.groups()) if m else None


def get(url, limit):
    req = urllib.request.Request(url, headers={"User-Agent": "DemoLab", "Accept": "application/vnd.github+json" if url == API else "*/*"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = r.read(limit + 1)
    except urllib.error.HTTPError as e:
        raise RuntimeError("На GitHub пока нет ни одного релиза." if e.code == 404 else "GitHub просит подождать, попробуй через час." if e.code in (403, 429)
                           else f"GitHub ответил ошибкой {e.code}.") from None
    except (OSError, http.client.HTTPException):
        raise RuntimeError("Не получилось связаться с GitHub. Проверь интернет.") from None
    if len(data) > limit:
        raise RuntimeError("Файл обновления слишком большой, не ставлю.")
    return data


def latest():
    """Новая версия, если она есть: version, notes, url, sha. Нет новой: None."""
    try:
        d = json.loads(get(API, 2_000_000))
        tag, assets = number(d["tag_name"]), d.get("assets") or []
    except (ValueError, KeyError, TypeError):
        raise RuntimeError("GitHub ответил непонятно, попробуй позже.") from None
    if not tag or tag <= number(VERSION):
        return None
    a = next((a for a in assets if re.fullmatch(r"DemoLab-[\d.]+\.zip", a.get("name", "")) and str(a.get("browser_download_url")).startswith(FILES)
              and str(a.get("digest")).startswith("sha256:")), None)
    return dict(version=".".join(map(str, tag)), notes=str(d.get("body") or "")[:4000], url=a and a["browser_download_url"], sha=a and a["digest"][7:])


def unpack(data, new, version):
    """Распаковать в папку new и проверить, что это целая программа нужной версии."""
    with zipfile.ZipFile(data) as z:
        for i in z.infolist():
            p = PurePosixPath(i.filename)
            if i.is_dir():
                continue
            if "\\" in i.filename or ":" in i.filename or p.is_absolute() or ".." in p.parts or any(x[-1] in ". " for x in p.parts) or i.file_size > LIMIT:
                raise RuntimeError("В обновлении странные пути, не ставлю.")
            if p.parts[0].lower() not in KEEP:
                f = new / p
                f.parent.mkdir(parents=True, exist_ok=True)
                f.write_bytes(z.read(i))
    if not all((new / f).is_file() for f in MUST):
        raise RuntimeError("В обновлении не хватает файлов, не ставлю.")
    for f in new.rglob("*.py"):              # битый код не ставим: программа бы не открылась
        compile(f.read_text("utf-8"), f.name, "exec")
    m = re.search(r'^VERSION = "([\d.]+)"', (new / "demolab/update.py").read_text("utf-8"), re.M)
    if not m or number(m.group(1)) != number(version):
        raise RuntimeError("Версия внутри обновления не та, не ставлю.")


def clean(folder):
    """Удалить папку вместе с файлами «только для чтения»."""
    for f in folder.rglob("*") if folder.exists() else ():
        try:
            f.chmod(0o700)
        except OSError:
            pass
    shutil.rmtree(folder, ignore_errors=True)
    if folder.exists():
        raise RuntimeError(f"Не получилось очистить папку {folder}. Удали её и попробуй ещё раз.")


def put(src, dst):
    """Подменить файл целиком: наполовину записанным он не останется."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    tmp = dst.with_name(dst.name + ".new")
    shutil.copyfile(src, tmp)                # время файла новое: по нему программа понимает, что код поменялся
    os.replace(tmp, dst)


def restore(root, old, files):
    """Вернуть старые файлы. Не вышло с одним: возвращаем остальные. Ответ: что вернуть не удалось."""
    bad = []
    for f in files:
        try:
            (root / f).with_name(Path(f).name + ".new").unlink(missing_ok=True)
            if (old / f).exists():
                put(old / f, root / f)
            else:
                (root / f).unlink(missing_ok=True)       # этого файла раньше не было
        except OSError:
            bad.append(str(f))
    return bad


def swap(root, new, work):
    """Подменить файлы программы. Что-то пошло не так: возвращаем всё, как было."""
    # app.py и сам update.py (в нём номер версии) последними: прерванное обновление не выглядит готовым
    files = sorted((f.relative_to(new) for f in new.rglob("*") if f.is_file()), key=lambda f: (f.as_posix() == "demolab/update.py", f.as_posix() == "app.py", f.as_posix()))
    old, mark, fresh = work / "old", work / MARK, work / "old.new"
    clean(fresh)
    fresh.mkdir()
    for f in files:                          # копия всех старых файлов, и только потом убираем копию прошлого раза
        if (root / f).exists():
            (fresh / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(root / f, fresh / f)
    clean(old)
    os.replace(fresh, old)
    mark.write_text(json.dumps([f.as_posix() for f in files]), "utf-8")
    try:
        for f in files:
            put(new / f, root / f)
    except OSError:
        if bad := restore(root, old, files):
            raise RuntimeError(f"Обновление сорвалось, и часть файлов не вернулась: {', '.join(bad[:3])}. Закрой программу и скопируй всё из data/update/old в папку программы.") from None
        mark.unlink(missing_ok=True)
        raise RuntimeError("Не получилось заменить файлы, оставил старую версию. Проверь, что папка программы открыта для записи.") from None
    mark.unlink()


def repair(root):
    """Прошлое обновление оборвалось посередине (выключили свет): возвращаем старую версию. True = файлы поменялись, нужен перезапуск."""
    work = Path(root) / "data" / "update"
    try:
        files = json.loads((work / MARK).read_text("utf-8"))
    except (OSError, ValueError):
        return False
    if restore(Path(root), work / "old", files):
        return False                         # файл занят: попробуем при следующем запуске
    (work / MARK).unlink(missing_ok=True)
    return True


def install(root, info):
    """Скачать, проверить и подменить файлы. После этого программу надо перезапустить через start.bat."""
    root = Path(root)
    if (root / ".git").exists():
        raise RuntimeError("Это папка разработчика. Обновляй её через git, иначе пропадут твои правки.")
    if not info.get("url"):
        raise RuntimeError("В этом релизе нет файла для автообновления. Скачай его со страницы релизов.")
    work = root / "data" / "update"
    new, file = work / "new", work / "new.zip"
    clean(new)
    new.mkdir(parents=True)
    data = get(info["url"], LIMIT)
    if hashlib.sha256(data).hexdigest() != info["sha"]:
        raise RuntimeError("Обновление скачалось с ошибкой, попробуй ещё раз.")
    file.write_bytes(data)
    try:
        unpack(file, new, info["version"])
    except (zipfile.BadZipFile, SyntaxError, ValueError):
        raise RuntimeError("Файл обновления битый, не ставлю.") from None
    finally:
        file.unlink(missing_ok=True)
    swap(root, new, work)
    shutil.rmtree(new, ignore_errors=True)
