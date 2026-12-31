"""Список твоих матчей с FACEIT через официальный Data API. Нужен свой бесплатный ключ.

Сами демки API не отдаёт (для этого FACEIT выдаёт отдельный доступ по заявке),
поэтому программа показывает, каких демок не хватает, а скачиваешь ты их кнопкой в комнате матча.
"""
import json, re, time, urllib.error, urllib.parse, urllib.request

BASE = "https://open.faceit.com/data/v4"
DAYS = 31      # демки на FACEIT хранятся около 30 дней
GAMES = 120    # столько последних игр показываем в окне
ID = re.compile(r"1-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


class NotFound(RuntimeError):
    pass


def match_id(filename):
    m = ID.search(filename.lower())
    return m.group(0) if m else None


def get(path, key, **query):
    url = f"{BASE}{path}?{urllib.parse.urlencode(query)}"
    req = urllib.request.Request(url, headers={"Authorization": f"Bearer {key}", "Accept": "application/json", "User-Agent": "DemoLab/2"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        text = {401: "FACEIT не принял ключ. Проверь, что скопировал его целиком.", 403: "FACEIT не пустил с этим ключом. Нужен ключ типа Server side.",
                404: "FACEIT не нашёл такого игрока.", 429: "Слишком много запросов к FACEIT, попробуй через пару минут."}
        raise (NotFound if e.code == 404 else RuntimeError)(text.get(e.code, f"FACEIT ответил ошибкой {e.code}.")) from None
    except (urllib.error.URLError, TimeoutError, ValueError):
        raise RuntimeError("Не получилось связаться с FACEIT. Проверь интернет.") from None


def room(key, match):
    """Комната матча: среднее эло, шанс на победу до игры и уровни игроков. Личного эло и рейтинга за матч официальный API не отдаёт."""
    try:
        teams = get(f"/matches/{urllib.parse.quote(match)}", key).get("teams") or {}
    except NotFound:
        return dict(teams=[])                # матч удалили: больше не спрашиваем
    out = []
    for t in teams.values():
        s = t.get("stats") or {}
        out.append(dict(elo=s.get("rating"), chance=s.get("winProbability"),
                        levels={p["game_player_id"]: p.get("game_skill_level") for p in t.get("roster") or [] if p.get("game_player_id")}))
    return dict(teams=out)


def note_elo(log, player, elo, matches, now):
    """Дописывает эло в журнал: одна запись на последнюю сыгранную игру. Возвращает True, если журнал изменился."""
    last = max((x["finished"] for x in matches if x.get("finished")), default=0)
    if not elo:
        return False
    prev = next((q for q in reversed(log) if q["player"] == player), None)
    if prev and last <= prev["last"]:
        # Эло на FACEIT обновляется чуть позже самой игры: сразу после неё поправляем запись, потом уже не трогаем
        if elo == prev["elo"] or now - prev["last"] > 1800:
            return False
        prev.update(elo=elo, at=now)
        return True
    log.append(dict(player=player, at=now, elo=elo, last=last))
    return True


def elo_rows(log, player, matches):
    """Журнал эло с изменениями. games = сколько игр прошло между записями, match = какая именно, если она одна."""
    mine, out = [q for q in log if q["player"] == player], []
    for i, q in enumerate(mine):
        row = dict(at=q["at"], last=q["last"], elo=q["elo"], diff=None, games=None, match=None)
        if i:
            between = [x["id"] for x in matches if mine[i - 1]["last"] < (x.get("finished") or 0) <= q["last"]]
            row.update(diff=q["elo"] - mine[i - 1]["elo"], games=len(between) or None, match=between[0] if len(between) == 1 else None)
        out.append(row)
    return out


def sync(key, steam_id):
    """Возвращает эло и матчи: все за последний месяц и не меньше GAMES последних игр."""
    me = get("/players", key, game="cs2", game_player_id=steam_id)
    pid = me["player_id"]
    now = int(time.time())
    out, start = [], now - 365 * 86400       # без from FACEIT отдаёт только последний месяц
    for offset in range(0, 1000, 100):
        items = get(f"/players/{pid}/history", key, game="cs2", offset=offset, limit=100, **{"from": start}).get("items") or []
        for x in items:
            mine = next((f for f, t in (x.get("teams") or {}).items() if any(p.get("player_id") == pid for p in t.get("players") or [])), None)
            win = (x.get("results") or {}).get("winner")
            out.append(dict(id=x["match_id"], started=x.get("started_at"), finished=x.get("finished_at"), won=None if not win or not mine else win == mine,
                            name=x.get("competition_name") or "", url=f"https://www.faceit.com/en/cs2/room/{urllib.parse.quote(x['match_id'])}"))
        enough = len(out) >= GAMES and (out[-1]["finished"] or 0) < now - DAYS * 86400
        if len(items) < 100 or enough:
            break
    return dict(elo=(me.get("games") or {}).get("cs2", {}).get("faceit_elo"), nickname=me.get("nickname"), matches=out, at=int(time.time()))
