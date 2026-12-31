// Всё окно программы. Данные приходят с app.py, здесь они только рисуются.
const $ = q => document.querySelector(q);
const POST = { method: "POST", headers: { "X-Demo-Lab": "1", "Content-Type": "application/json" } };
const S = { tab: "home", match: null, back: "matches", fights: "dead", cards: new Map(), broken: false, stale: false, open: null, set: null, player: "", map: "", last: "", R: null, side: "", show: "dead", level: null, uploads: 0, games: 30, opened: new Set(), folds: new Set(), picks: {}, part: "fights", line: "kd", seen: new Set() };
const json = async u => { const r = await fetch(u); if (!r.ok) throw Error(r.status); return r.json(); };

// h("div", {class: "x", onclick: fn}, "текст", другойЭлемент): создаёт элемент страницы.
// Текст вставляется безопасно: ник вида <script> ничего не сломает.
function h(tag, props = {}, ...kids) {
  const svg = ["svg", "line", "circle", "path", "text", "g", "rect"].includes(tag);
  const e = svg ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith("on")) e[k] = v; else if (v !== null && v !== undefined && v !== false) e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
const mapName = m => { const x = m.replace(/^(de|cs)_/, ""); return x[0].toUpperCase() + x.slice(1); };
const fmt = (x, d = 2) => x === null || x === undefined ? "–" : Number(x).toFixed(d);
function plural(n, one, few, many) {
  const a = n % 10, b = n % 100;
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
}
const demos = n => `${n} ${plural(n, "демка", "демки", "демок")}`;

function tip(ev, text) {
  const t = $("#tip");
  if (!text) { t.hidden = true; return; }
  t.textContent = text; t.hidden = false;
  t.style.left = Math.max(8, Math.min(ev.clientX + 14, innerWidth - t.offsetWidth - 8)) + "px";
  t.style.top = Math.max(8, Math.min(ev.clientY + 14, innerHeight - t.offsetHeight - 8)) + "px";
}

// ---------- загрузка и статус ----------
async function send(files) {
  S.uploads += files.length;
  for (const f of files) {
    status();
    try {
      const r = await fetch(`/api/upload?name=${encodeURIComponent(f.name)}&time=${f.lastModified}`, { method: "POST", headers: { "X-Demo-Lab": "1" }, body: f });
      if (!r.ok) alertBox(`${f.name}: ${(await r.json().catch(() => ({}))).error || "не загрузилось"}`);
    } catch { alertBox(`${f.name}: не загрузилось. Программа запущена?`); }
    S.uploads--;
  }
  status();
}
const boxes = [];
function alertBox(t) { boxes.push(t); setTimeout(() => { boxes.shift(); status(); }, 12000); status(); }

// ---------- новая версия программы ----------
let later = null, updating = false;
function newVersion(u) {
  const box = $("#update"), N = u?.new;
  if (updating || !u) return;
  box.hidden = !N || later === N.version;
  if (box.hidden || box.dataset.v === N.version) return;      // уже нарисовано: не дёргаем, вдруг человек читает
  box.dataset.v = N.version;
  box.replaceChildren(h("div", { class: "card" },
    h("div", { class: "list" }, h("span", {}, h("b", {}, `Вышла версия ${N.version}`), h("span", { class: "soft" }, `, у тебя ${u.version}`)),
      h("span", { class: "row", style: "margin:0" }, N.ready ? h("button", { class: "main", onclick: () => install(N.version) }, "Обновить") : h("a", { href: u.page, target: "_blank", rel: "noreferrer" }, "Скачать"),
        h("button", { onclick: () => { later = N.version; box.hidden = true; } }, "Позже"))),
    N.notes && h("details", {}, h("summary", {}, "Что нового"), h("div", { class: "notes" }, N.notes.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/<[^>]*>|\*\*|`/g, "").replace(/^#+ */gm, "").replace(/\n{3,}/g, "\n\n").trim())),
    h("p", { class: "soft" }, "Программа перезапустится. Матчи, настройки и ключ останутся.")));
}
async function install(version) {
  const box = $("#update");
  updating = true;
  box.replaceChildren(h("div", { class: "card" }, `Ставлю версию ${version}. Окно закроется и откроется само, это может занять пару минут.`));
  const r = await fetch("/api/update", POST).catch(() => null), q = r ? await r.json().catch(() => ({})) : {};
  if (r?.ok) return clearTimeout(timer);
  updating = false; delete box.dataset.v;
  alertBox(q.error || "Не получилось обновить, попробуй ещё раз.");
}

let timer, seen = null;
async function status() {
  clearTimeout(timer);
  let s;
  try { s = await json("/api/status"); } catch { s = { running: [], left: 0, done: 0, errors: { "Demo Lab": "программа закрыта, открой её ярлыком ещё раз" }, stamp: seen }; }
  if (s.loading) { timer = setTimeout(status, 1000); return; }      // программу перезапустили, а страница осталась открытой: ждём
  const n = s.running.length, total = s.done + n + s.left, b = $("#busy");
  b.replaceChildren(
    ...(S.uploads ? [h("div", {}, `Копирую файлы: осталось ${S.uploads}`)] : []),
    ...(n ? [h("div", {}, `Разбираю демки: готово ${s.done} из ${total}. Можно пользоваться, цифры обновятся сами.`, h("div", { class: "bar" }, h("i", { style: `width:${Math.max(3, 100 * s.done / total)}%` })))] : []),
    ...Object.entries(s.errors).map(([f, e]) => h("div", { class: "err" }, `Не получилось: ${f}. ${e} `, f !== "Demo Lab" && h("button", { onclick: async () => { await fetch("/api/scan", POST); status(); } }, "Ещё раз"))),
    ...(S.broken ? [h("div", { class: "err" }, "Не получилось обновить цифры, пробую ещё раз")] : []),
    ...boxes.map(t => h("div", { class: "err" }, t)));
  b.hidden = !b.children.length;
  newVersion(s.update);
  if ((seen !== s.stamp || S.broken || S.stale) && !typing()) {      // пока ты что-то вводишь, страницу не трогаем
    try { S.stale = false; await load(true); seen = s.stamp; S.broken = false; } catch (e) { console.error(e); S.broken = true; }
  }
  clearTimeout(timer);
  timer = setTimeout(status, n || s.left || S.uploads ? 1500 : 5000);
}

const typing = () => [...document.querySelectorAll("#view input:not([type=checkbox])")].some(i => i === document.activeElement || i.value !== i.defaultValue);
const refresh = quiet => load(quiet).catch(e => { console.error(e); S.broken = true; status(); });

let asked = 0;
// Для каких фильтров нужны цифры прямо сейчас. «Карты» всегда берут матчи со всех карт
const need = () => JSON.stringify([S.player, S.tab === "maps" ? "" : S.map, S.last]);
// quiet = обновление само по себе, а не по твоему клику: если ты начал вводить, пока шёл ответ, рисуем позже
async function load(quiet) {
  const my = ++asked, want = need(), map = JSON.parse(want)[1];
  const R = await json("/api/report?" + new URLSearchParams({ player: S.player, map, last: S.last }));
  if (my !== asked) return;                       // пока ждали ответ, выбрали уже другое
  if (want !== need()) return load(quiet);        // за это время открыли вкладку, которой нужны другие цифры
  if (quiet && typing()) { S.stale = true; return; }
  S.R = R;
  if (R.player) {
    S.player = R.player;
    R.need = JSON.stringify([S.player, map, S.last]);
    filters();
    if (!R.n && map) return load(quiet);               // этот игрок на выбранной карте не играл: показываем все карты
  }
  draw();
}
function filters() {
  fill($("#player"), S.R.players.slice(0, 300).map(p => [p.id, `${p.name} (${demos(p.n)})`]), S.player);
  if (S.tab === "maps") S.map = S.R.maps_table.some(q => q.map === S.map) ? S.map : busiest();      // на «Картах» всегда выбрана одна, сначала самая частая
  fill($("#mapsel"), [["", "все"], ...S.R.maps.map(m => [m, mapName(m)])], S.map);
  S.map = $("#mapsel").value;
  $("#me").hidden = S.R.saved === S.player;
}
const busiest = () => [...S.R.maps_table].sort((a, b) => b.matches - a.matches)[0]?.map ?? S.R.maps[0] ?? "";
function fill(sel, items, value) {
  sel.replaceChildren(...items.map(([v, t]) => h("option", { value: v }, t)));
  sel.value = items.some(i => i[0] === value) ? value : items[0]?.[0] ?? "";
}

// Вкладки внутри вкладок: в меню слева только первая из каждой группы
const GROUPS = [[["micro", "Ты и остальные"], ["pros", "Ты и профи"]], [["settings", "Настройки"], ["lab", "Проверка формул"]], [["matches", ""], ["match", ""]]];
const groupOf = t => GROUPS.find(g => g.some(q => q[0] === t));
const mark = () => document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-current", b.dataset.tab === (groupOf(S.tab)?.[0][0] ?? S.tab) ? "page" : "false"));
const subTabs = () => { const g = groupOf(S.tab); return g && g[0][1] ? h("div", { class: "row sub" }, g.map(([t, name]) => h("button", { "data-k": "t:" + t, "aria-pressed": String(S.tab === t), onclick: () => { go(t); refocus("t:" + t); } }, name))) : null; };
// Вкладка открывается сразу по клику, даже если цифры для неё ещё считаются
const loading = () => { tip(); mark(); $("#view").replaceChildren(...[subTabs(), h("p", { class: "soft", style: "margin-top:24px" }, "Загружаю…")].filter(Boolean)); };

// ---------- чтобы не перегружать страницу ----------
// Строка, которая раскрывается по клику. brief: главное одной фразой. body: функция, подробности рисуются только когда открыли.
// S.folds помнит открытые строки, чтобы они не закрывались при обновлении страницы
function fold(key, title, brief, body, sign) {
  const box = h("div", { class: "open" });
  const fillBox = () => { if (!box.children.length) box.append(...[body()].flat(Infinity).filter(Boolean)); };
  const e = h("details", { class: "fold " + (sign?.kind || ""), open: S.folds.has(key) }, h("summary", { "data-k": "o:" + key },
    sign && h("i", {}, sign.mark), h("span", { class: "name" }, h("b", {}, title), sign && brief && h("small", {}, brief)), !sign && brief && h("span", { class: "brief" }, brief), sign?.tag && h("span", { class: "first" }, sign.tag), h("span", { class: "chev" }, "›")), box);
  if (e.open) fillBox();
  e.ontoggle = () => { if (e.open) { S.folds.add(key); fillBox(); } else S.folds.delete(key); };
  return e;
}
const folds = (...list) => { const all = list.flat(Infinity).filter(Boolean); return all.length ? h("div", { class: "block folds" }, all) : null; };
// Список во всю ширину, подробности открываются под выбранной строкой, открыта только одна.
// groups = [[заголовок, строки], ...], строка = { id, row, cls }. S.picks помнит выбор: null значит, что строку закрыли
function openList(key, groups, detail, first) {
  const all = groups.flatMap(g => g[1]), panel = h("div", { class: "under" }), rows = new Map(), box = h("div", { class: "openlist" });
  const show = id => {
    rows.forEach((b, k) => b.setAttribute("aria-expanded", String(k === id)));
    if (!rows.has(id)) return panel.remove();
    panel.replaceChildren(...[detail(id)].flat(Infinity).filter(Boolean));
    rows.get(id).after(panel);
  };
  box.append(...groups.flatMap(([t, items]) => [t, ...items.map(q => { const b = h("button", { class: "pickrow " + (q.cls || ""), "data-k": key + ":" + q.id, onclick: () => { S.picks[key] = S.picks[key] === q.id ? null : q.id; tip(); show(S.picks[key]); } }, q.row); rows.set(q.id, b); return b; })]));
  if (S.picks[key] === undefined || S.picks[key] !== null && !rows.has(S.picks[key])) S.picks[key] = rows.has(first) ? first : all[0]?.id;
  show(S.picks[key]);
  return box;
}
// Заголовок, у которого пояснение спрятано за «Что это?»
function head2(title, ...note) {
  const key = "q:" + title, p = h("p", { class: "note", hidden: !S.folds.has(key) }, note);
  const b = h("button", { class: "link ask", "data-k": key, "aria-expanded": String(!p.hidden), onclick: () => { p.hidden = !p.hidden; b.setAttribute("aria-expanded", String(!p.hidden)); S.folds[p.hidden ? "delete" : "add"](key); } }, "Что это?");
  return [h("div", { class: "head2" }, h("h2", {}, title), b), p];
}

// фото и значок карты программа берёт из установленной CS2. Нет игры: показываем силуэт карты
const mapArt = (m, kind) => h("img", { class: "art " + kind, alt: "", loading: "lazy", decoding: "async", draggable: "false", src: "/api/mapart?" + new URLSearchParams({ map: m, kind }),
  onerror: e => { const i = e.target; if (i.classList.contains("shape")) return i.remove(); i.className = "art shape"; i.src = "/api/radar.png?" + new URLSearchParams({ map: m, kind: "dark0" }); } });
// Шапка страницы: картинка справа, слева одна большая цифра и ряд поменьше. stats = [[цифра, подпись], ...]
const hero = (kind, art, [big, name, cls], notes, stats) => h("header", { class: "hero " + kind }, art,
  h("h2", { class: "big" }, h("b", {}, big), " ", h("span", { class: cls }, name)), notes,
  h("dl", { class: "stats" }, stats.filter(Boolean).map(([v, l]) => h("div", {}, h("dt", {}, l), h("dd", {}, v)))));

// Полёт пули в шапке «Обзора» (tools/art/fly.py). Ролик один на всё окно: страница рисуется заново, а он летит дальше.
// Стоит, пока его не видно или окно не в фокусе: в игре ни одного лишнего кадра
// Анимация: null = как в Windows (там её часто выключают ради скорости), true и false = так выбрали в «Настройках»
let motion = null;
const still = matchMedia("(prefers-reduced-motion:reduce)"), calm = () => motion === null ? still.matches : !motion;
const flight = (() => {
  const v = h("video", { class: "fly", loop: true, playsinline: true, preload: "auto", poster: "/web/art/fly.webp", src: "/web/art/fly.mp4", tabindex: -1, "aria-hidden": "true" });
  let seen = false, awake = true, hover = false;
  const go = () => { if (seen && (awake || splash) && !calm() && !v.dataset.wait) v.play().catch(() => { }); else v.pause(); }, wake = on => () => { awake = on; hover = false; go(); };
  v.muted = true;
  new IntersectionObserver(q => { seen = q.at(-1).isIntersecting; go(); }).observe(v);
  addEventListener("blur", wake(false)); addEventListener("focus", wake(true)); 
  document.addEventListener("pointermove", () => { if (!awake) { wake(true)(); hover = true; } });      // навёл мышь на окно без фокуса: летит, увёл: снова стоит
  document.documentElement.addEventListener("pointerleave", () => hover && wake(false)());
  still.addEventListener("change", go); v.check = go;
  return v;
})();

// ---------- заставка: пуля влетает, пока программа грузится, и вместе с роликом садится в шапку «Обзора» ----------
let splash = false;                      // пока true, ролик занят заставкой, а в шапке пустое место под него
const nextTo = (box, v) => box.moveBefore && v.isConnected ? box.moveBefore(v, box.firstChild) : box.prepend(v);      // moveBefore переносит ролик, не останавливая его
async function boot() {
  const s = await json("/api/status").catch(() => ({})), box = $("#splash"), stage = $("#splash .stage");
  motion = s.motion ?? null;
  document.body.classList.toggle("calm", calm());
  if (!s.loading || !box) { document.body.classList.remove("boot"); box?.remove(); fromAddress(); return status(); }
  splash = true; box.hidden = false;
  const under = document.querySelectorAll("body > header, section"), say = $("#splash .words span");
  under.forEach(e => e.inert = true);      // под заставкой ничего не нажать и клавиатурой
  stage.append(flight);
  const shown = new Promise(ok => {      // вылет: отдельный ролик, он кончается ровно тем кадром, с которого начинается круг
    if (calm()) return ok();
    const v = h("video", { class: "fly in", src: "/web/art/fly-in.mp4", playsinline: true, preload: "auto" }), end = () => { flight.currentTime = 0; delete flight.dataset.wait; flight.play().catch(() => { }); requestAnimationFrame(() => requestAnimationFrame(() => v.remove())); ok(); };
    flight.dataset.wait = 1; flight.pause();
    v.muted = true; v.onended = end; v.onerror = end; setTimeout(() => v.isConnected && end(), 4000);
    stage.append(v); v.play().catch(end);
  });
  const slow = setTimeout(() => say.textContent = "Почти готово. Первый запуск после включения компьютера дольше обычного…", 7000);
  for (let gone = 0; ;) {
    try { await json("/api/ready"); break; } catch (e) { gone = e instanceof TypeError ? gone + 1 : 0; }      // TypeError: сервер не отвечает совсем, иначе просто долго грузится
    if (gone > 3) { clearTimeout(slow); say.textContent = "Программа закрыта. Открой её ярлыком ещё раз."; }
    await new Promise(ok => setTimeout(ok, 1000));
  }
  document.body.classList.remove("boot");
  fromAddress();
  await Promise.all([status(), shown]);
  clearTimeout(slow);
  under.forEach(e => e.inert = false);
  land(box, stage);
}
function land(box, stage) {
  const spot = $(".hero.tube"), done = () => {
    splash = false;
    const now = $(".hero.tube");         // пока летели, страница могла нарисоваться заново или открылась другая вкладка
    if (now) { const empty = $(".hero.tube > .fly"); nextTo(now, flight); empty?.remove(); now.classList.add("landed"); }
    box.remove();
    flight.check();                      // окно могли свернуть ещё во время заставки
  };
  box.classList.add("bye");
  if (!spot || calm()) return setTimeout(done, calm() ? 0 : 350);
  const from = stage.getBoundingClientRect(), to = spot.getBoundingClientRect(), px = r => ({ left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  stage.animate([{ ...px(from), borderRadius: "0px" }, { ...px(to), borderRadius: "16px" }], { duration: 650, easing: "cubic-bezier(.65,0,.2,1)", fill: "forwards" }).onfinish = done;
}

function draw() {
  if (!S.R) return loading();                     // первые цифры ещё не пришли
  tip(); mark();
  const has = S.R?.players?.length;
  $("#export").hidden = !has;
  $("#who").hidden = !has;
  $("#filters").hidden = !has || ["lab", "settings", "match"].includes(S.tab);
  $("#mapbox").hidden = S.tab === "maps";
  const rough = S.last && S.tab !== "match" ? (S.R?.matches || []).filter(m => !m.date_exact).length : 0;
  $("#rough").textContent = rough ? `Примерная дата у матчей: ${rough}. Поправь её в разборе матча.` : "";
  const focus = document.activeElement?.dataset?.k;
  const top = $("#view .tall")?.scrollTop || 0;      // список ссылок не должен прыгать наверх, когда разобралась новая демка
  $("#view").replaceChildren(...[subTabs(), S.tab !== "settings" && !has ? empty() : has && !S.R.n && !["settings", "lab"].includes(S.tab) ? h("p", { class: "soft", style: "margin-top:24px" }, "Для этих фильтров матчей нет.") : VIEWS[S.tab]()].flat(Infinity).filter(Boolean));
  if (top && $("#view .tall")) $("#view .tall").scrollTop = top;
  refocus(focus);
}
// страница рисуется заново: возвращаем выбор с клавиатуры на ту же кнопку
function refocus(k) { if (k) [...document.querySelectorAll("[data-k]")].find(e => e.dataset.k === k)?.focus({ preventScroll: true }); }
const failed = (box, again) => box.replaceChildren(h("p", { class: "soft", style: "margin:24px 0 10px" }, "Не получилось загрузить."), h("button", { onclick: again }, "Ещё раз"));
const empty = () => h("div", { class: "empty start" }, h("h2", {}, "Пока нет ни одной демки"),
  h("p", {}, "Скачай демку из комнаты матча на FACEIT, и программа увидит её в «Загрузках». Файлы можно и перетащить сюда."),
  h("button", { class: "main", onclick: () => $("#file").click() }, "Добавить демки"));

// ---------- моменты: посмотреть на карте (сам просмотр в replay.js) ----------
const momentButton = (m, label) => h("button", { title: "Показать на карте", onclick: () => openReplay(m) }, label);
const day = d => `${+d.slice(8, 10)}.${d.slice(5, 7)}`;

// Вывод рядом с цифрами. Показатель прицела узнаём по названию: в выводе он стоит до двоеточия.
const aimOf = i => S.R.aim.filter(a => i.title.startsWith(a.name + ": ")).sort((a, b) => b.name.length - a.name.length)[0];
const unit = (v, a) => fmt(v, a.digits) + (a.unit === "%" || a.unit === "°" ? "" : " ") + a.unit;
const rankCls = a => a.neutral ? "" : a.rank >= 7 ? "down" : a.rank <= 4 ? "up" : "";
const strip = a => h("span", { class: "strip " + rankCls(a) }, h("i", { style: `left:${(a.rank - 1) / 9 * 100}%` }));
const RECENT = 40;
const byGames = a => [h("div", { class: "legend" }, h("span", {}, h("i", { class: "key", style: "background:var(--blue)" }), "ты"), h("span", {}, h("i", { class: "key", style: "background:var(--grey)" }), "остальные"), a.points.length > RECENT && h("span", {}, `последние ${RECENT} матчей`)),
  chart(a.points.slice(-RECENT), a.digits, " " + a.unit, { W: 860, H: 220 })];
const insightName = i => aimOf(i)?.name ?? i.title;
const pair = i => { const a = aimOf(i), T = i.text.match(/^(\d+%)[^]*?У остальных (\d+%)/); return a ? [unit(a.mine, a), unit(a.others, a)] : T ? [T[1], T[2]] : []; };
// Куда ведёт вывод: показатель прицела в «Микру», раунды в «Паттерны», вывод про карту в «Карты»
function whereTo(i) {
  const a = aimOf(i), map = S.R.maps.find(m => i.title.startsWith(mapName(m) + ": "));
  if (a) return ["График по матчам", () => { S.picks.micro = a.key; go("micro"); $(".under")?.previousSibling.scrollIntoView({ block: "center" }); }];
  if (i.moments.length) return ["Посмотреть раунды", () => { S.picks.why = "i:" + i.title; go("patterns"); }];
  if (map) return ["Открыть карту", () => { S.map = map; go("maps"); }];
  return null;
}
function insightRow(i) {
  const [me, all] = pair(i), to = whereTo(i);
  return h(to ? "button" : "div", { class: "pickrow find", "data-k": "home:" + i.title, title: [i.text, to?.[0]].filter(Boolean).join("\n\n"), onclick: to?.[1] },
    h("span", { class: "name" }, h("b", {}, insightName(i)), h("small", {}, i.tip || (me ? "" : i.text))),
    me && h("span", { class: "vs" }, h("b", { class: { bad: "down", good: "up" }[i.kind] }, me), h("small", {}, "у остальных " + all)));
}

// ---------- раунды, которые можно пересмотреть ----------
const GUNS = { ak47: "AK-47", m4a1_silencer: "M4A1-S", m4a1_silencer_off: "M4A1-S", m4a1: "M4A4", awp: "AWP", ssg08: "SSG 08", galilar: "Galil AR", famas: "FAMAS", aug: "AUG", sg556: "SG 553", g3sg1: "G3SG1", scar20: "SCAR-20",
  deagle: "Deagle", revolver: "R8", usp_silencer: "USP-S", usp_silencer_off: "USP-S", hkp2000: "P2000", glock: "Glock-18", p250: "P250", fiveseven: "Five-SeveN", tec9: "Tec-9", cz75a: "CZ75", elite: "Dual Berettas",
  mp9: "MP9", mac10: "MAC-10", mp7: "MP7", mp5sd: "MP5-SD", ump45: "UMP-45", p90: "P90", bizon: "PP-Bizon", nova: "Nova", xm1014: "XM1014", mag7: "MAG-7", sawedoff: "Sawed-Off", m249: "M249", negev: "Negev",
  hegrenade: "Хае", inferno: "Огонь", molotov: "Огонь", incgrenade: "Огонь", flashbang: "Флешка", smokegrenade: "Смок", taser: "Zeus" };
const gunName = w => GUNS[w] || (/knife|bayonet/.test(w) ? "Нож" : w);
const placeName = p => !p || p === "?" ? "–" : p.replace(/([a-z])(of)([A-Z])/, "$1 of $3").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^([A-Z]+)([A-Z][a-z])/, "$1 $2");
const clock = s => { const t = Math.floor(s); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
const shotId = q => q.match + ":" + q.tick;
const drop = q => q.chance ? q.chance[0] - q.chance[1] : -1;
// К моменту добавляем счёт и дату матча и подробности смерти. Сервер старой версии их не присылает, тогда в строке прочерки
function fullShots(moments, P) {
  const games = new Map(S.R.matches.map(m => [m.id, m]));
  return moments.map(q => { const g = games.get(q.match); return { ...q, ...(P?.deaths?.[q.match]?.[q.tick] || {}), ...(q.against ? { alive: [1, q.against], place: null, weapon: null, chance: null } : {}), date: g?.date ?? q.date, score: g?.score }; })
    .sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : b.tick - a.tick);
}
const oddsBar = q => q.chance && h("span", { class: "price", title: `Шанс выиграть раунд был ${q.chance[0]}%, стал ${q.chance[1]}%` }, h("i", { style: `width:${q.chance[1]}%` }), h("u", { style: `width:${q.chance[0] - q.chance[1]}%` }));
const odds = q => h("span", { class: "odds" }, q.won !== undefined && q.against ? h("b", { class: q.won ? "up" : "down" }, q.won ? "выиграл" : "проиграл") : q.chance ? [`${q.chance[0]} → `, h("b", {}, q.chance[1] + "%")] : "");
const gameLine = q => q.score ? `${day(q.date)}, счёт ${q.score[0]}:${q.score[1]}` : day(q.date);
const shotBase = (q, list, cls) => ({ class: cls + (S.seen.has(shotId(q)) ? " seen" : ""), "data-shot": shotId(q), "data-k": cls + shotId(q), title: "Открыть раунд на карте", onclick: () => openReplay(q, list) });
const shotRow = (q, list) => h("button", shotBase(q, list, "shot"), mapArt(q.map, "thumb"),
  h("span", {}, h("b", {}, mapName(q.map)), h("small", {}, gameLine(q))), h("span", {}, h("b", {}, `Раунд ${q.round}`), h("small", {}, "на " + clock(q.sec))),
  h("span", {}, h("b", {}, q.against ? `1 против ${q.against}` : placeName(q.place)), h("small", {}, q.against || !q.alive ? "" : `${q.alive[0]} на ${q.alive[1]}`)),
  h("span", {}, h("b", {}, q.weapon ? gunName(q.weapon) : ""), h("small", {}, q.dist ? `${Math.round(q.dist)} м` : "")), oddsBar(q) || h("span"), odds(q));
const shotList = (list, name, n = 999) => h("div", { class: "shots" }, h("div", { class: "cols" }, [name, "Раунд и время", list[0]?.against ? "Расклад" : "Место и живые", list[0]?.against ? "" : "Чем убили", list[0]?.against ? "Итог" : "Шанс выиграть раунд до и после"].map(t => h("span", {}, t))), list.slice(0, n).map(q => shotRow(q, list)));
// Короткая строка для «Обзора»
const shotSmall = (q, list) => h("button", shotBase(q, list, "shot small"), mapArt(q.map, "thumb"), h("span", {}, h("b", {}, `${mapName(q.map)}, раунд ${q.round}`), h("small", {}, `${placeName(q.place)}, ${q.alive[0]} на ${q.alive[1]}`)), odds(q));

// Ответ автопоиска нужен и «Обзору», и «Паттернам». Нарисованное раньше показываем сразу, а сервер пусть проверит, не изменилось ли
function withPatterns(body, render) {
  const ask = [S.player, S.map, S.last, S.R.matches.map(m => m.id + m.date)].join(), had = S.P?.ask === ask ? S.P : null;
  const show = P => body.replaceChildren(...[render(P)].flat(Infinity).filter(Boolean));
  if (had) show(had);
  json("/api/patterns?" + new URLSearchParams({ player: S.player, map: S.map, last: S.last })).then(P => { P.ask = ask; S.P = P; if (body.isConnected && JSON.stringify(P) !== JSON.stringify(had)) show(P); })
    .catch(e => { console.error(e); if (!had && body.isConnected) failed(body, draw); });
  return body;
}

// ---------- таблицы: как ты умираешь и клатчи ----------
const HABIT_NOTE = "«Как у всех»: разница слишком мала, чтобы влиять на игру. «Пока неясно»: матчей не хватает, чтобы отличить её от случайности.";
function habitTable(area) {
  const rows = S.R.habits.filter(q => q.area === area), p = (a, b) => b ? Math.round(100 * a / b) + "%" : "–";
  const word = { same: "как у всех", few: "мало данных", more: "чаще остальных", less: "реже остальных" };
  const cls = q => ["same", "few", "unclear"].includes(q.verdict) ? "soft" : (q.verdict === "more") === (q.better === "high") ? "up" : "down";
  return h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Что", "Ты", "Остальные", "Вывод"].map(x => h("th", {}, x))),
    rows.map(q => h("tr", {}, h("td", { class: "wrap" }, q.what[0].toUpperCase() + q.what.slice(1)), h("td", {}, h("b", {}, p(q.a, q.n)), h("span", { class: "soft" }, ` (${q.a} из ${q.n})`)),
      h("td", {}, p(q.b, q.q)), h("td", { class: cls(q) + " wrap" }, q.verdict !== "unclear" ? word[q.verdict] : q.p !== null && q.p < .05 ? `возможно, ${q.a / q.n > q.b / q.q ? "чаще" : "реже"}, но пока не доказано` : `пока неясно, точность ±${q.edge}%`)))));
}
function clutchTable() {
  const C = S.R.clutches;
  if (!C.n) return null;
  const p = (a, b) => Math.round(100 * a / b);
  return h("div", {}, h("div", { class: "clutch" }, C.rows.map(q => h("div", { title: q.n_o ? `Остальные: ${q.won_o} из ${q.n_o}` : null }, h("span", {}, `1 против ${q.against}`),
      h("span", { class: "meter" }, h("i", { style: `width:${q.n ? p(q.won, q.n) : 0}%` }), q.n_o > 0 && h("u", { style: `left:${p(q.won_o, q.n_o)}%` })), h("b", {}, q.won), h("span", { class: "soft" }, `из ${q.n}`)))),
    h("div", { class: "legend", style: "margin-bottom:28px" }, h("span", {}, h("i", { class: "key", style: "background:var(--blue)" }), "твои выигранные"), h("span", {}, h("i", { class: "key thin" }), "у остальных")));
}

// ---------- один матч ----------
function matchPage(M) {
  const m = M.match, won = m.result > 0 ? "победа" : m.result < 0 ? "проигрыш" : "ничья";
  const D = M.fights.filter(f => f.dead), many = (list, f) => list.filter(f).length;
  const notes = f => [f.opening && "первая дуэль раунда", f.dead && f.who && !f.last && (f.traded ? "разменяли" : "без размена"), f.dead && f.last && "ты был последним", f.dead && f.alive[0] > f.alive[1] && "вас было больше",
    f.dead && f.stayed && "остался на месте после килла", f.dead && f.blind && "под флешкой", f.dead && f.reload && "на перезарядке"].filter(Boolean).join(", ");
  const what = f => f.dead ? f.who ? `Тебя убил ${f.who} (${f.weapon}${f.hs ? ", в голову" : ""})` : "Умер не от врага" : `Ты убил ${f.who} (${f.weapon}${f.hs ? ", в голову" : ""})`;
  const price = f => f.chance ? f.chance[0] - f.chance[1] : -1;
  const list = h("div", {}), FEW = 8;
  let whole = false;
  const showFights = () => {
    if (S.fights === "dear" && !D.some(f => f.chance)) S.fights = "dead";       // у матча нет записи движений: цену не посчитать
    const btn = (v, x) => h("button", { "data-k": "f:" + v, "aria-pressed": String(S.fights === v), onclick: () => { S.fights = v; whole = false; showFights(); refocus("f:" + v); } }, x);
    const F = M.fights.filter(f => S.fights === "all" || f.dead === (S.fights !== "kill"));
    if (S.fights === "dear") F.sort((a, b) => price(b) - price(a));
    list.replaceChildren(h("div", { class: "row" }, btn("dead", "Смерти"), D.some(f => f.chance) && btn("dear", "Сначала дорогие смерти"), btn("kill", "Киллы"), btn("all", "Всё")),
      S.fights !== "dear" ? "" : h("p", { class: "note" }, "Дорогая смерть сильнее всего уменьшила шанс выиграть раунд. Деньги не учтены, поэтому в эко-раундах цена завышена."),
      F.length ? h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Раунд", "Когда", "Место", "Что", "Подробности", ""].map(x => h("th", {}, x))),
        F.slice(0, whole ? 999 : FEW).map(f => h("tr", {}, h("td", {}, `${f.round} `, h("span", { class: "soft" }, f.side)), h("td", {}, `${Math.round(f.sec)}-я сек`), h("td", {}, f.place), h("td", { class: "wrap " + (f.dead ? "down" : "up") }, what(f)),
          h("td", { class: "wrap soft" }, `живых ${f.alive[0]} на ${f.alive[1]}`, notes(f) && ", " + notes(f), f.chance && `, шанс раунда ${f.chance[0]}% → ${f.chance[1]}%`), h("td", {}, momentButton(f, "Смотреть")))))) : h("p", { class: "soft" }, "Ничего не было."),
      !whole && F.length > FEW ? h("button", { style: "margin-top:10px", onclick: () => { whole = true; showFights(); } }, `Ещё ${F.length - FEW}`) : "");
  };
  showFights();
  const team = (mate, title) => [h("tr", {}, h("th", { colspan: 7 }, title, M.room?.elo && `, среднее эло ${M.room.elo[mate ? 0 : 1]}`)), M.players.filter(p => p.mate === mate).map(p => h("tr", {},
    h("td", {}, p.me ? h("b", {}, p.name) : h("button", { class: "link", title: "Показать цифры этого игрока", onclick: () => { S.player = p.id; refresh(); } }, p.name)),
    M.room && h("td", {}, M.room.levels[p.id] ?? "–"),
    h("td", {}, `${p.k}/${p.d}/${p.a}`), h("td", {}, fmt(p.k / Math.max(p.d, 1))), h("td", {}, fmt(p.adr, 1)), h("td", {}, p.kast + "%"), h("td", {}, `${p.open_k}/${p.open_d}`)))];
  const room = M.room && [M.room.elo && `Среднее эло: вы ${M.room.elo[0]}, соперники ${M.room.elo[1]}`, M.room.chance !== null && `шанс на победу до игры ${M.room.chance}%`].filter(Boolean).join(", ");
  const edit = h("button", { class: "link", onclick: () => {
    let open = true;                                  // поле убираем сразу: пока оно на странице, цифры сами не обновляются
    const close = save => { if (!open) return; open = false; i.replaceWith(edit); if (save) saveDate(i, m.id); };
    const i = h("input", { type: "datetime-local", "aria-label": "Дата матча", value: m.date.replace(" ", "T"), onkeydown: e => { if (e.key === "Enter" || e.key === "Escape") close(e.key === "Enter"); }, onblur: () => close(true) });
    edit.replaceWith(i); i.focus();
  } }, "Изменить дату");
  const PARTS = {
    fights: ["Дуэли", () => [h("p", { class: "soft" }, `Смертей ${D.length}. Разменяли: ${many(D, f => f.traded)}. Когда ваших было больше: ${many(D, f => f.who && f.alive[0] > f.alive[1])}. Первая смерть раунда: ${many(D, f => f.opening)}.`), list]],
    players: ["Игроки", () => h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Ник", M.room && "Уровень", "У/С/А", "K/D", "ADR", "KAST", "Первые К/С"].filter(Boolean).map(x => h("th", {}, x))), team(true, "Твоя команда"), team(false, "Соперники")))],
    micro: ["Микра", () => M.micro.length ? [h("p", { class: "note" }, "Одного матча мало для выводов. В столбце «Обычно» стоит середина по остальным твоим матчам."),
      h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Показатель", "В этом матче", "Обычно", "Место из 10", "Примеров"].map(x => h("th", {}, x))),
        M.micro.map(q => h("tr", {}, h("td", {}, q.name), h("td", {}, h("b", {}, `${fmt(q.me, q.digits)} ${q.unit}`)), h("td", { class: "soft" }, q.usual === null ? "–" : `${fmt(q.usual, q.digits)} ${q.unit}`),
          h("td", {}, q.neutral ? h("span", { class: "soft" }, "для сведения") : q.rank === null ? h("span", { class: "soft" }, "мало данных") : fmt(q.rank, 0)), h("td", { class: "soft" }, q.n)))))] : h("p", { class: "soft" }, "Прицел не посчитан: в демке мало кадров.")],
    aim: ["Кривая наводки", () => aimBlock(M)],
  };
  const parts = h("div", {}), showPart = () => parts.replaceChildren(h("div", { class: "tabs" }, Object.entries(PARTS).map(([k, [name]]) => h("button", { "data-k": "part:" + k, "aria-pressed": String(S.part === k), onclick: () => { S.part = k; showPart(); refocus("part:" + k); } }, name))),
    ...[PARTS[S.part][1]()].flat(Infinity).filter(Boolean));
  showPart();
  return [
    hero("game", mapArt(m.map, "photo"), [`${m.score[0]}:${m.score[1]}`, `${mapName(m.map)}, ${won}`, m.result > 0 ? "up" : m.result < 0 ? "down" : ""],
      [h("p", { class: "soft", title: m.file }, `${m.date_exact ? "" : "~ "}${m.date} `, edit), room && h("p", { class: "soft" }, room), !m.complete && h("p", { class: "down" }, "В демке не все игроки, цифры неточные.")],
      [[`${m.k}/${m.d}/${m.a}`, "убил / умер / помог"], [fmt(m.kd), "K/D"], [fmt(m.adr, 1), "ADR"], [m.kast + "%", "KAST"], M.elo && [`${M.elo.elo} (${plus(M.elo.diff)})`, "твоё эло после игры"]]),
    h("h2", {}, "Раунды"),
    h("div", { class: "rounds" }, M.rounds.map((r, i) => h("button", { onclick: () => openReplay({ match: m.id, map: m.map, file: m.file, round: r.n }), class: (r.won ? "w" : "l") + (i && M.rounds[i - 1].side !== r.side ? " half" : ""), title: `Раунд ${r.n} за ${r.side}: ${r.won ? "выиграли" : "проиграли"}. Киллов ${r.kills}, ${r.dead ? "умер" : "выжил"}.` },
      h("small", {}, r.n), h("b", {}, r.kills || "·"), h("span", { class: "down" }, r.dead ? "✕" : " ")))),
    h("div", { class: "legend" }, h("span", {}, "Клик по раунду включает просмотр"), h("span", {}, "цифра – твои киллы"), h("span", {}, h("b", { class: "down" }, "✕"), " ты умер")),
    parts,
  ].flat(Infinity).filter(Boolean);
}

// ---------- кривая наводки: как прицел шёл к голове перед первой пулей ----------
function aimCurve(q) {
  const W = 330, H = 170, L = 30, B = 22, T = 10, from = -32, to = 16, top = 8, zero = 32;                 // zero: номер кадра с первой пулей
  const d = q.x.map((x, i) => Math.hypot(x, q.y[i]) / 100), head = Math.atan(4.5 / 39.37 / Math.max(q.dist, 1)) * 180 / Math.PI;
  const X = t => L + (t - from) / (to - from) * (W - L - 8), Y = v => T + (1 - Math.min(v, top) / top) * (H - T - B);
  const way = (a, b, f) => d.slice(a, b).map((_, i) => (i ? "L" : "M") + f(i + a).map(z => z.toFixed(1)).join(" ")).join("");
  const s = h("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Прицел мимо головы: ${fmt(d[zero], 1)}° в первую пулю` });
  s.append(h("rect", { x: L, width: W - L - 8, y: Y(head), height: Y(0) - Y(head), fill: "var(--good)", opacity: .35 }));
  for (const v of [0, 2, 4, 6, 8]) s.append(h("line", { x1: L, x2: W - 8, y1: Y(v), y2: Y(v), stroke: "var(--line)" }), h("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end" }, v + "°"));
  for (const [t, name] of [[-26, "−0,4 с"], [-13, "−0,2"], [0, "пуля"], [13, "+0,2"]]) s.append(h("text", { x: X(t), y: H - 5, "text-anchor": "middle" }, name));
  s.append(h("line", { x1: X(0), x2: X(0), y1: T, y2: Y(0), stroke: "var(--axis)", "stroke-dasharray": "3 3" }));
  const at = i => [X(i - zero), Y(d[i])];
  s.append(h("path", { d: way(zero, d.length, at), fill: "none", stroke: "var(--blue)", opacity: .35, "stroke-width": 2 }), h("path", { d: way(0, zero + 1, at), fill: "none", stroke: "var(--blue)", "stroke-width": 2.5 }));
  if (q.slip) s.append(h("circle", { cx: X(q.slip[1]), cy: Y(q.slip[3]), r: 5, fill: "none", stroke: "var(--badtext)", "stroke-width": 2 }));
  s.append(h("circle", { cx: X(0), cy: Y(d[zero]), r: 5, fill: "var(--ink)" }));
  q.hits.filter(t => d[zero + t] !== undefined).forEach(t => s.append(h("circle", { cx: X(t), cy: Y(d[zero + t]), r: 3.5, fill: "var(--goodtext)" })));
  // путь прицела вокруг головы: голова в центре, край поля = 5 градусов
  const Z = 170, k = Z / 10, c = v => Math.max(5, Math.min(Z - 5, Z / 2 + v / 100 * k)), p = i => [c(q.x[i]), c(-q.y[i])], field = h("svg", { viewBox: `0 0 ${Z} ${Z}`, role: "img", "aria-label": "Путь прицела вокруг головы" });
  field.append(h("rect", { width: Z, height: Z, rx: 8, fill: "var(--page)" }), h("circle", { cx: Z / 2, cy: Z / 2, r: Math.max(head * k, 2.5), fill: "var(--good)", opacity: .6 }), h("path", { d: way(0, zero + 1, p), fill: "none", stroke: "var(--blue)", "stroke-width": 2 }),
    h("circle", { cx: p(0)[0], cy: p(0)[1], r: 3, fill: "var(--blue)" }), h("circle", { cx: p(zero)[0], cy: p(zero)[1], r: 5, fill: "var(--ink)" }));
  return h("div", { class: "aimcurve" }, s, field);
}
function slipText(q) {
  if (!q.slip) return null;
  const [, , was, now, mouse, step, foe] = q.slip, max = Math.max(mouse, step, foe);
  const why = max < .6 * (now - was) ? "всего понемногу" : max === mouse ? "увёл мышкой" : max === foe ? "враг сдвинулся" : "ты сам шагнул";
  return `Прицел был в ${fmt(was, 1)}° от головы и отъехал до ${fmt(now, 1)}°: ${why}.`;
}
function aimBlock(M) {
  const box = h("div", {}, h("p", { class: "soft" }, "Загружаю…")), key = M.match.id + S.player;
  const show = Q => {
    if (!Q) return box.replaceChildren(h("p", { class: "soft" }, "Этот матч разобран старой версией. Кривые появятся, когда демка пересчитается."));
    const F = Q.filter(q => S.aim === "all" || q.won !== null), btn = (v, t) => h("button", { "data-k": "c:" + v, "aria-pressed": String((S.aim || "end") === v), onclick: () => { S.aim = v; show(Q); refocus("c:" + v); } }, t);
    box.replaceChildren(h("div", { class: "row" }, btn("end", "С киллом или смертью"), btn("all", `Все (${Q.length})`)),
      F.length ? h("div", { class: "grid" }, F.map(q => h("div", { class: "card" }, h("p", {}, h("b", {}, `Раунд ${q.round}`), h("span", { class: "soft" }, `, ${q.gun}, ${fmt(q.dist, 0)} м, `), h("span", { class: q.won === null ? "soft" : q.won ? "up" : "down" }, q.won === null ? `разошлись с ${q.who}` : q.won ? `убил ${q.who}` : `тебя убил ${q.who}`)),
        aimCurve(q), h("p", { class: "soft" }, `Первая пуля мимо головы на ${fmt(Math.hypot(q.x[32], q.y[32]) / 100, 1)}°. `, slipText(q)), h("div", { style: "margin-top:8px" }, momentButton(q, "Смотреть"))))) : h("p", { class: "soft" }, "Таких дуэлей не нашлось."));
  };
  if (S.C?.key === key) show(S.C.rows);
  else json("/api/aim?" + new URLSearchParams({ id: M.match.id, player: S.player })).then(rows => { S.C = { key, rows }; show(rows); }).catch(e => { console.error(e); box.replaceChildren(h("p", { class: "soft" }, "Не получилось загрузить.")); });
  return [h("p", { class: "note" }, "Слева: на сколько градусов прицел мимо головы за полсекунды до первой пули. Зелёная полоса: прицел на голове. Белая точка: первая пуля, зелёные: попадания, бледное: уже спрей. Красный кружок: прицел был у головы и отъехал. Справа: путь прицела, голова в центре."), box];
}

// ---------- задержка картинки и что дала настройка сети ----------
function netBlock() {
  const N = S.R.net, own = S.R.saved === S.player;
  if (!N) return [h("p", { class: "note" }, "Пока не посчитана: нужны матчи, разобранные новой версией программы.")];
  const ms = v => `${Math.round(v)} мс`, C = N.change, msg = h("p", { class: "down", role: "alert" });
  const mark = async when => {
    const r = await fetch("/api/settings", { ...POST, body: JSON.stringify({ net_change: when }) }).catch(() => null);
    if (r?.ok) refresh(); else msg.textContent = "Не получилось сохранить.";
  };
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16), date = h("input", { type: "datetime-local", "aria-label": "Когда поменял настройку", value: C ? C.at.replace(" ", "T") : now, max: now });
  const move = (q, f, digits) => q.after === null ? "–" : q.p === null ? "мало матчей" : q.p < (f === ms ? .05 : .025) ? h("b", { class: q.after < q.before ? "up" : "down" }, `${q.after < q.before ? "меньше" : "больше"} на ${f(Math.abs(q.after - q.before))}`) : h("span", { class: "soft" }, "разницу пока не видно");
  const row = (name, q, f) => h("tr", {}, h("td", { class: "wrap" }, name), h("td", {}, q.before === null ? "–" : f(q.before)), h("td", {}, q.after === null ? "–" : f(q.after)), h("td", {}, move(q, f)));
  return [
    h("p", { class: "note" }, "На сколько позже ты видишь врага, чем он там был на самом деле. Сюда входят пинг, сглаживание движений и буфер сети. Попадания сервер засчитывает с учётом этого, но враг из-за угла увидит тебя раньше. Меряется по твоим попаданиям в движущихся врагов, в одном матче может ошибаться миллисекунд на 30."),
    h("div", { class: "tiles" }, h("div", { class: "tile" }, h("b", {}, ms(N.mine)), h("span", {}, "ты, обычно")), N.others !== null && h("div", { class: "tile" }, h("b", {}, ms(N.others)), h("span", {}, "остальные игроки твоих матчей"))),
    h("div", { class: "card", style: "margin-top:12px;max-width:760px" }, h("h3", {}, "Последние матчи: синим ты, серым остальные"), chart(N.points.slice(-40), 0, " мс")),
    own && h("div", { class: "card", style: "margin-top:12px;max-width:760px" }, h("h3", {}, "Что дала настройка"),
      h("p", { class: "soft" }, "В CS2: Настройки → Игра → Buffering to smooth over packet loss / jitter. Каждый пакет добавляет около 16 мс. None: задержка меньше всего, но на плохом интернете враги могут дёргаться. Отметь время, когда поменял настройку, и программа сравнит матчи, которые начались до и после."),
      h("div", { class: "row", style: "margin-top:10px" }, date, h("button", { onclick: () => date.value ? mark(date.value) : date.focus() }, C ? "Изменить дату" : "Отметить"), C && h("button", { onclick: () => mark("") }, "Убрать отметку")), msg,
      C && h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["", `До (матчей: ${C.old})`, `После (матчей: ${C.new})`, "Вывод"].map(x => h("th", {}, x))), row("Задержка", C, ms), C.aim.map(q => row(q.name, q, v => fmt(v, q.digits) + q.unit)))),
      C && h("p", { class: "soft", style: "margin-top:8px" }, C.new < C.few ? `Сыграй ещё матчей: ${C.few - C.new}. Потом появится первый вывод, а надёжнее смотреть после 10.` : C.p !== null && (C.p < .05 ? "Настоящее изменение, скорее всего, " : "Если изменение и есть, то оно ") + `от ${Math.round(C.lo)} до ${Math.round(C.hi)} мс (с минусом, если задержка стала меньше).`,
        " Наводка могла поменяться и от тренировок.")),
  ];
}

// ---------- график: ты против остальных в каждом матче ----------
function chart(points, digits, unit, { W = 480, H = 190, base } = {}) {
  const L = 40, B = 24, T = 8, n = points.length;
  const all = points.flatMap(p => [p.me, ...(p.others || [])]);
  const lo0 = Math.min(...all), hi0 = Math.max(...all), pad = (hi0 - lo0) * .08 || .5;
  const lo = Math.max(0, lo0 - pad), hi = hi0 + pad;
  const x = i => n === 1 ? (L + W) / 2 : L + 14 + i * (W - L - 28) / (n - 1), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const s = h("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" });
  for (let i = 0; i < 4; i++) { const v = lo + (hi - lo) * i / 3; s.append(h("line", { x1: L, x2: W, y1: y(v), y2: y(v), stroke: "var(--line)" }), h("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, v.toFixed(digits))); }
  if (base > lo && base < hi) s.append(h("line", { x1: L, x2: W, y1: y(base), y2: y(base), stroke: "var(--axis)", "stroke-dasharray": "4 4" }));
  points.forEach((p, i) => (p.others || []).forEach(v => s.append(h("circle", { cx: x(i), cy: y(v), r: 3.5, fill: "var(--grey)" }))));
  if (n > 1) s.append(h("path", { d: points.map((p, i) => `${i ? "L" : "M"}${x(i)} ${y(p.me)}`).join(""), fill: "none", stroke: points[0].color ? "var(--axis)" : "var(--blue)", "stroke-width": 2 }));
  points.forEach((p, i) => s.append(h("circle", { cx: x(i), cy: y(p.me), r: n > 60 ? 4 : 5, fill: p.color || "var(--blue)", stroke: "var(--card)", "stroke-width": 2 })));
  const step = Math.ceil(n / (W > 600 ? 10 : 5));
  points.forEach((p, i) => { if (i % step === 0) s.append(h("text", { x: x(i), y: H - 4, "text-anchor": "middle" }, n <= 6 && p.map ? mapName(p.map) : p.date.slice(8, 10) + "." + p.date.slice(5, 7))); });
  const w = n === 1 ? W - L : (W - L - 28) / (n - 1);
  points.forEach((p, i) => s.append(h("rect", { x: x(i) - w / 2, y: 0, width: w, height: H, fill: "transparent", style: p.match && "cursor:pointer", onclick: () => p.match && go("match", p.match),
    onmousemove: e => tip(e, p.tip || `${mapName(p.map)}, ${p.date}\nТы: ${fmt(p.me, digits)}${unit}` + (p.rank ? `\nМесто: ${p.rank} из 10` : "")), onmouseleave: () => tip() })));
  return s;
}

// ---------- FACEIT: соперники и твоё эло ----------
const plus = n => n > 0 ? "+" + n : n < 0 ? "−" + -n : "0";
const sign = n => n > 0 ? "up" : n < 0 ? "down" : "soft";
function eloLog() {
  const L = [...S.R.elo_log].reverse();
  if (!L.length) return null;
  const when = t => new Date(t * 1000).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }), iso = t => new Date(t * 1000 - new Date().getTimezoneOffset() * 6e4).toISOString();
  return h("div", {}, h("h2", {}, "Эло"), h("p", { class: "now" }, h("b", {}, L[0].elo), L[0].diff ? h("span", { class: sign(L[0].diff) }, plus(L[0].diff)) : ""),
    L.length > 1 && chart([...L].reverse().map(q => ({ me: q.elo, date: iso(q.last || q.at), tip: `${when(q.last || q.at)}\nЭло ${q.elo}` + (q.diff ? `, ${plus(q.diff)}` : "") + (q.games > 1 ? `\nИгр: ${q.games}` : "") })), 0, "", { W: 340, H: 170 }),
    h("p", { class: "soft small" }, L.length > 1 ? "Эло записывается, пока программа открыта. Если между записями было несколько игр, виден общий итог." : `Запись началась ${when(L[0].at)}. График появится после следующей игры.`));
}

// ---------- каких демок не хватает ----------
function missingGames(games) {
  const when = t => new Date(t * 1000).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const lost = games.filter(m => !m.have), old = lost.filter(m => m.old).length;
  if (!games.length) return h("p", { class: "soft" }, "FACEIT пока не прислал ни одной игры.");
  if (!lost.length) return h("p", { class: "up" }, `Все демки на месте, игр: ${games.length}.`);
  const copy = h("button", { onclick: async () => {
    try { await navigator.clipboard.writeText(lost.map(m => m.url).join("\n")); copy.textContent = "Скопировано"; } catch { copy.textContent = "Не получилось скопировать"; }
    setTimeout(() => copy.textContent = "Скопировать ссылки", 2500);
  } }, "Скопировать ссылки");
  const open = async (e, m) => {
    e.preventDefault();
    const a = e.target, r = await fetch("/api/open", { ...POST, body: JSON.stringify({ id: m.id }) }).catch(() => null);
    if (r?.ok) { S.opened.add(m.id); a.textContent = "Открыто"; } else alertBox("Не получилось открыть комнату. Скопируй ссылку кнопкой сверху.");
  };
  return [
    h("p", { class: "small" }, `Не скачано ${lost.length} из ${games.length}. Открой комнату и нажми Watch Demo, файл из «Загрузок» подхватится.`), h("div", { class: "row" }, copy),
    old > 0 && h("p", { class: "soft" }, `Старше месяца: ${old}. FACEIT мог их уже удалить.`),
    h("div", { class: "tall" }, lost.map(m => h("div", { class: "list" },
      h("span", {}, m.started || m.finished ? when(m.started || m.finished) : "без даты", " ", m.won !== null && h("span", { class: m.won ? "up" : "down" }, m.won ? "победа" : "проигрыш"), h("span", { class: "soft" }, " " + m.name, m.old && ", старше месяца")),
      h("a", { href: m.url, target: "_blank", rel: "noreferrer", onclick: e => open(e, m) }, S.opened.has(m.id) ? "Открыто" : "Открыть комнату")))),
  ];
}

// ---------- последние 10 матчей против прошлых ----------
function trendTable() {
  const T = S.R.trend;
  if (!T) return null;                             // окно новее программы: обновится после перезапуска
  const name = `Последние ${T.last} матчей против прошлых`, names = v => T.rows.filter(q => q.verdict === v).map(q => q.name.toLowerCase()).join(", ");
  if (!T.rows.length) return h("p", { class: "after" }, `Сравнение последних матчей с прошлыми появится, когда наберётся ${T.need} матчей. Сейчас ${S.R.n}.`);
  const brief = [names("better") && "лучше: " + names("better"), names("worse") && "хуже: " + names("worse")].filter(Boolean).join("; ") || "изменений пока не видно", on = S.folds.has("trend");
  const rough = S.R.matches.filter(m => !m.date_exact).length, v = (x, q) => x === null ? "–" : `${fmt(x, q.digits)}${q.unit === "%" ? "%" : q.unit && " " + q.unit}`;
  const word = q => q.verdict === "better" ? h("b", { class: "up" }, "стало лучше") : q.verdict === "worse" ? h("b", { class: "down" }, "стало хуже") : h("span", { class: "soft" }, "пока неясно");
  const part = (area, title) => { const rows = T.rows.filter(q => q.area === area); return rows.length ? [h("tr", {}, h("th", { colspan: 5, class: "group" }, title)),
    rows.map(q => h("tr", {}, h("td", { class: "wrap" }, q.name, h("small", { class: "soft" }, q.better === "low" ? "лучше меньше" : "лучше больше")), h("td", {}, v(q.old, q)), h("td", {}, h("b", {}, v(q.new, q))), h("td", { class: "soft" }, v(q.others, q)), h("td", {}, word(q), h("small", { class: "soft" }, ", нужно от " + v(q.need, q)))))] : []; };
  const line = h("p", { class: "after" }, `${name}: ${brief}. `, h("button", { class: "link", "data-k": "trend", "aria-expanded": String(on), onclick: () => { S.folds[on ? "delete" : "add"]("trend"); draw(); } }, on ? "Убрать сравнение" : "Показать сравнение"));
  return h("div", {}, line, on && h("p", { class: "note", style: "margin-top:12px" }, "«Нужно» показывает сдвиг, который уже не объяснить везением. Если цифра сдвинулась меньше, вывод «пока неясно».", rough > 0 && ` Примерная дата (со знаком ~) у ${demos(rough)}: порядок матчей может быть неверным.`),
    on && h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Показатель", `Прошлые ${T.before}`, `Последние ${T.last}`, "Остальные", "Вывод"].map(x => h("th", {}, x))), part("micro", "Микра"), part("pos", "Позиции"), part("result", "Результат"))));
}

// ---------- паттерны: один список раундов, строка сверху выбирает, почему они в нём ----------
// Ситуации автопоиска названы длинно, для строки выбора нужны короткие имена (сами ситуации в duels.situations)
const SHORT = [["ты стоишь, враг выходит на тебя", "ты стоишь"], ["ты выходишь, враг стоит", "ты выходишь"], ["вы оба двигаетесь", "оба на ходу"], ["враг не там, куда ты смотрел", "враг сбоку"], ["рядом два врага или больше", "рядом двое"], ["первые 25 секунд", "до 25-й сек"], ["ты только что убил", "после килла"], ["первая дуэль раунда", "первая дуэль"], ["рядом с тобой смок", "у смока"],
  ["у врага винтовка", "против винтовки"], ["у врага AWP", "против AWP"], ["у врага пистолет", "против пистолета"], ["у врага ПП", "против ПП"], ["у тебя винтовка", "с винтовкой"], ["у тебя AWP", "с AWP"], ["у тебя пистолет", "с пистолетом"], ["у тебя ПП", "с ПП"]];
const up = s => s[0].toUpperCase() + s.slice(1);
function whys(P) {
  const list = [], C = S.R.clutches, games = n => `${n} ${plural(n, "матч", "матча", "матчей")}`, shots = q => fullShots(q.moments, P);
  const add = q => q.shots.length && list.push(q);
  const best = Object.values(P.dear.reduce((a, q) => ((a[q.match] ??= []).push(q), a), {})).sort((a, b) => b.length - a.length)[0], g = best && S.R.matches.find(m => m.id === best[0].match);
  add({ id: "dear", group: "", name: "Дорогие смерти", title: "Самые дорогие смерти" + (S.R.n > 10 ? " за последние 10 матчей" : ""), shots: fullShots(P.dear, P).sort((a, b) => drop(b) - drop(a)),
    tip: best?.length > 2 && g && S.R.n > 1 ? [`${best.length} из ${P.dear.length} пришлись на один матч, `, h("button", { class: "link", title: "Открыть разбор матча", onclick: () => go("match", g.id) }, `${mapName(g.map)} ${day(g.date)}, ${g.score[0]}:${g.score[1]}`), "."] : "После них шанс выиграть раунд упал сильнее всего.",
    sure: "Шанс считается по числу живых, времени и бомбе. Деньги не учтены, поэтому в эко-раундах цена завышена. Разменянных смертей тут нет." });
  if (C.n) add({ id: "clutch", group: "", name: "Клатчи", title: `Клатчи: выиграл ${C.won} из ${C.n}`, tip: `С шансами остальных вышло бы около ${fmt(C.expect, 0)}.`, sure: !C.real ? "Разница в пределах случайности." : C.won > C.expect ? "Ты тащишь чаще остальных." : "Ты тащишь реже остальных.",
    extra: clutchTable, shots: fullShots(C.rows.flatMap(q => q.moments.map(m => ({ ...m, against: q.against }))), P) });
  for (const i of S.R.insights) if (i.moments.length) { const [me, all] = pair(i); add({ id: "i:" + i.title, group: i.area === "micro" ? "Микра" : "Позиции", name: { "Умираешь на перезарядке": "Перезарядка", "За CT часто дерёшься в начале раунда": "Начало за CT", "За T часто дерёшься в начале раунда": "Начало за T" }[i.title] ?? i.title,
    title: i.title + (me ? `: ${me} смертей, у остальных ${all}` : ""), tip: i.tip, sure: [{ "сильный": "Уверенность высокая. ", "средний": "Уверенность средняя. " }[i.conf], i.text], shots: shots(i) }); }
  const short = s => { const t = up(SHORT.reduce((a, [x, y]) => a.replace(x, y), s)); return t; };
  for (const [q, sure] of [...P.found.map(q => [q, true]), ...P.maybe.map(q => [q, false])]) add({ id: "s:" + q.what, group: !sure ? "Подозрения" : q.area === "micro" ? "Микра" : "Позиции", name: short(q.what), title: (sure ? "" : "Подозрение: ") + (sure ? up(q.what) : q.what), tip: q.tip, shots: shots(q),
    sure: `${q.area === "micro" ? "Микра" : "Позиции"}. Выиграл ${q.won}% дуэлей, при твоём обычном уровне вышло бы около ${q.hope}%. Дуэлей ${q.n}, матчей ${q.games}. ` + (sure ? "Доказано с учётом всех проверок." : `Пока не доказано, для проверки нужно ещё хотя бы ${games(q.more)}.`) });
  for (const q of P.often) if (q.place && q.n > q.usual && q.others !== null && q.won < q.others) { const [m, p] = q.what.split("|"); add({ id: "o:" + q.what, group: "Позиции", name: placeName(p), title: `${mapName(m)}, ${placeName(p)}: дерёшься чаще остальных, а выигрываешь реже`, shots: shots(q),
    tip: `Дуэлей ${q.n}, у остальных за столько же раундов вышло бы ${q.usual}. Ты выиграл ${q.won}%, остальные ${q.others}%.`, sure: "На случайность не похоже только то, как часто ты там дерёшься. Слабое ли это место, пока не доказано." }); }
  return list;
}
function patternsPage(P) {
  const W = whys(P), T = P.trades, R = P.often, box = h("div", {}), FEW = 8;
  const range = q => q.b > 900 ? `дальше ${q.a} м` : `${q.a}–${q.b} м`;
  const show = () => {
    const w = W.find(q => q.id === S.picks.why) ?? W[0], key = "why:" + w.id, n = S.cards.get(key) || FEW;
    const pick = q => h("button", { "data-k": "w:" + q.id, "aria-pressed": String(q === w), title: q.title, onclick: () => { S.picks.why = q.id; show(); refocus("w:" + q.id); } }, q.name);
    box.replaceChildren(...[h("div", { class: "why" }, ["", "Микра", "Позиции", "Подозрения"].map(g => { const q = W.filter(x => x.group === g); return q.length > 0 && h("div", {}, g && h("span", {}, g), q.map(pick)); })),
      h("div", { class: "say" }, h("div", {}, h("h2", {}, w.title), w.tip && h("p", {}, w.tip), h("p", { class: "soft small" }, w.sure)), h("button", { class: "main", onclick: () => openReplay(w.shots[0], w.shots) }, "Смотреть подряд")),
      w.extra?.(), shotList(w.shots, w.id === "dear" ? "Сверху самые дорогие" : w.shots.length > n ? `Свежие ${n} из ${w.shots.length}` : "Свежие сверху", n),
      w.shots.length > n && h("button", { "data-k": "more", style: "margin-top:12px", onclick: () => { S.cards.set(key, n + 20); show(); refocus("more"); } }, "Показать ещё")].flat(Infinity).filter(Boolean));
  };
  if (W.length) show();
  const more = S.folds.has("stats"), flip = () => { S.folds[more ? "delete" : "add"]("stats"); draw(); refocus("stats"); };
  const search = P.games < P.need ? P.have < P.total ? `Поиску слабых мест нужно ${P.need} матчей с записью движений, а она есть у ${P.have} из ${P.total}. Скачай остальные демки заново, и программа их пересчитает.` : `Поиск слабых мест начнётся с ${P.need} матчей. Сейчас ${P.games}.`
    : [`Ты выиграл ${P.won}% дуэлей, обычный игрок в таких же выиграл бы ${P.hope}%. `, !P.found.length && "Доказанных слабых мест в дуэлях нет. "];
  return [
    W.length ? box : h("p", { class: "note", style: "margin-top:24px" }, "Пересматривать пока нечего."),
    h("p", { class: "after" }, search, T && ` Разменивают тебя в ${T.real}% смертей, с тех же позиций обычно в ${T.hope}%. `, (T || R.length > 0) && h("button", { class: "link", "data-k": "stats", "aria-expanded": String(more), onclick: flip }, more ? "Убрать таблицы" : "Показать таблицы")),
    more && h("div", { class: "split tables" },
      T && h("div", {}, h("h2", {}, "Размен"), h("p", { class: "note" }, T.state === "few" ? "Матчей мало, чтобы судить о разнице." : T.state === "unclear" ? "Есть ли тут разница, по стольким матчам пока не понять." : T.state === "same" ? "Почти всё решает, как далеко ты от своих." : T.real < T.hope ? "Одним расстоянием это не объяснить. Тиммейты не успевают или не идут за тобой." : "Тиммейты размениваются за тебя лучше обычного."),
        h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["До ближайшего своего", "Шанс размена", "Твоих смертей", "У остальных"].map(x => h("th", {}, x))),
          T.curve.map(q => h("tr", {}, h("td", {}, range(q)), h("td", {}, h("b", {}, q.others + "%")), h("td", {}, q.mine + "%"), h("td", { class: "soft" }, q.usual + "%")))))),
      R.length > 0 && h("div", {}, h("h2", {}, "Где дерёшься чаще или реже остальных"), h("p", { class: "note" }, "Плохо, когда дерёшься там чаще, а выигрываешь меньше."),
        h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Ситуация", "Твоих дуэлей", "Было бы как у всех", "Ты выиграл", "Остальные"].map(x => h("th", {}, x))),
          R.map(q => h("tr", {}, h("td", { class: "wrap" }, q.place ? `${mapName(q.what.split("|")[0])}, ${placeName(q.what.split("|")[1])}` : up(q.what)), h("td", {}, h("b", {}, q.n)), h("td", {}, q.usual), h("td", {}, q.won + "%"), h("td", { class: "soft" }, q.others === null ? "–" : q.others + "%"))))))),
    more && P.games >= P.need && h("p", { class: "note", style: "margin-top:18px" }, `Проверено ситуаций: ${P.tested}. Это дистанция, оружие, кто двигался, где свои, время раунда и их пары. Каждую поиск сравнил с твоим обычным уровнем и учёл, насколько такие дуэли трудные для всех.` + (P.sees ? ` По стольким матчам поиск уверенно видит только просадки примерно от ${P.sees}%.` : "")),
  ].flat(Infinity).filter(Boolean);
}

// ---------- «Обзор»: последние игры и форма ----------
const eloAfter = m => S.R.elo_log.find(q => q.match && q.match === S.R.rooms[m.id]?.room);
const resultCls = m => m.result > 0 ? "up" : m.result < 0 ? "down" : "";
const lastGames = matches => h("div", { class: "recent" }, matches.slice(-6).reverse().map(m => { const e = eloAfter(m); return h("button", { "data-k": "r:" + m.id, title: "Открыть разбор", onclick: () => go("match", m.id) }, mapArt(m.map, "thumb"),
  h("span", { class: "when" }, `${m.date_exact ? "" : "~ "}${day(m.date)}, ${mapName(m.map)}`), h("b", { class: resultCls(m) }, `${m.score[0]}:${m.score[1]}`), h("span", {}, `${m.k}/${m.d}/${m.a}`, e?.diff ? [" ", h("span", { class: sign(e.diff) }, plus(e.diff))] : "")); }));
function formChart(matches, s) {
  if (matches.length < 2) return null;
  const box = h("div", {}), show = () => {
    const k = S.line, btn = (v, t) => h("button", { "data-k": "l:" + v, "aria-pressed": String(k === v), onclick: () => { S.line = v; show(); refocus("l:" + v); } }, t);
    box.replaceChildren(h("div", { class: "head2" }, h("h2", {}, "Каждый матч"), h("span", { class: "tabs mini" }, btn("kd", "K/D"), btn("adr", "ADR")),
      h("span", { class: "legend" }, h("span", {}, h("i", { class: "key", style: "background:var(--good)" }), "победа"), h("span", {}, h("i", { class: "key", style: "background:var(--bad)" }), "проигрыш"), h("span", {}, k === "kd" ? "пунктир – K/D 1.00" : `пунктир – твой средний ADR ${fmt(s.adr, 1)}`))),
      chart(matches.map(m => ({ me: m[k], map: m.map, date: m.date, match: m.id, color: m.result > 0 ? "var(--good)" : m.result < 0 ? "var(--bad)" : "var(--grey)" })), k === "kd" ? 2 : 0, "", { W: 1180, H: 230, base: k === "kd" ? 1 : s.adr }),
      h("p", { class: "soft small" }, `Хедшоты ${fmt(s.hs, 0)}%, первые киллы ${s.open_k}, первые смерти ${s.open_d}. По точке открывается разбор матча.`));
  };
  show();
  return box;
}

// ---------- вкладки ----------
// ---------- ты рядом с профи ----------
function prosPage(V) {
  const soft = t => [h("p", { class: "note", style: "margin-top:24px" }, t)];
  if (V.stale) return soft("Формулы поменялись, а цифры профи ещё по старым. Сравнение вернётся в следующем обновлении.");
  if (!V.n) return soft("Эти матчи разобраны старой версией программы, сравнивать их с профи нельзя. Положи демки в папку demos, чтобы программа их пересчитала.");
  const val = (v, r) => v ? fmt(v[0], r.digits) + (r.unit === "%" || r.unit === "°" ? "" : " ") + r.unit : "–";
  const pick = c => V.rows.filter(r => r.clear === c).sort((a, b) => a.p - b.p), down = pick("down"), up = pick("up");
  const head = t => h("div", { class: "metric pro head" }, h("h3", {}, t), h("span", { class: "v" }, "ты"), V.pros.map(p => h("span", { class: "v" }, p.name)));
  const range = (v, r) => v && v[1] !== null ? `${fmt(v[1], r.digits)}–${fmt(v[2], r.digits)}` : "мало матчей";
  const cellsOf = r => r.pros.map(c => c?.v ? c : c && { v: c });
  const line = r => ({ id: r.key, cls: "metric pro", row: [h("span", {}, r.name), h("b", { class: "v " + (r.clear || "") }, val(r.me, r)), cellsOf(r).map(c => h("span", { class: "v" + (c?.sure ? "" : " soft") }, val(c?.v, r)))] });
  const about = key => {
    const r = [...V.rows, ...V.base].find(q => q.key === key), cells = cellsOf(r), people = [["Ты", r.me, V.n], ...V.pros.map((p, i) => [p.name, cells[i]?.v, p.n])];
    return [h("p", {}, r.hint), h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Кто", "В среднем", "Разброс", "Матчей", r.me.length > 3 && "Примеров"].filter(Boolean).map(x => h("th", {}, x))),
      people.map(([who, v, n]) => h("tr", {}, h("td", {}, who), h("td", {}, val(v, r)), h("td", {}, range(v, r)), h("td", {}, n), r.me.length > 3 && h("td", {}, v ? v[3] : 0))))),
      h("p", { class: "soft small", style: "margin-top:12px" }, "Разброс: куда среднее попало бы в 9 случаях из 10, если бы матчи выпали другие.")];
  };
  const list = q => q.map(r => r.name.toLowerCase()).join(", ");
  return [
    head2("Ты рядом с профи", `Твои ${V.n === 1 ? "цифры за 1 матч" : `матчи: ${V.n}`}. У профи: ${V.pros.map(p => `${p.name} ${p.n}`).join(", ")}. Их матчей мало и они удачные, поэтому сравнение грубое. Белая цифра значит, что разница с этим игроком видна уверенно, серая пока не отличается от случайности. Твоя цифра цветная, если разница видна хотя бы с двумя. molodoy чаще играет с AWP, поэтому винтовочных примеров у него меньше.`),
    (V.old > 0 || S.map) && h("p", { class: "note" }, (V.old ? `Не вошло твоих матчей, разобранных старой версией: ${V.old}. ` : "") + (S.map ? "Карта выбрана только для тебя, а у профи тут все карты." : "")),
    h("p", {}, down.length ? [h("b", { class: "down" }, "Точно слабее: "), list(down) + "."] : h("span", { class: "soft" }, V.n < 20 ? "Разрыва пока не видно: на таком числе матчей его не отличить от случайности." : "Уверенного разрыва ни в чём не видно.")),
    up.length > 0 && h("p", {}, h("b", { class: "up" }, "Точно лучше: "), list(up) + "."),
    h("div", { style: "height:18px" }),
    openList("pros", [...[...new Set(V.rows.map(r => r.group))].map(g => [head(g), V.rows.filter(r => r.group === g).map(line)]), [head("За матч"), V.base.map(line)]], about, down[0]?.key),
    h("p", { class: "note", style: "margin-top:14px" }, `«За матч» напрямую не сравнить, соперники разные. ${V.elo ? `У тебя в среднем ${V.elo} эло, у` : "У"} профи ${[...new Set(V.pros.map(p => p.elo))].sort().join("–")}.`),
  ].flat(Infinity).filter(Boolean);
}

const VIEWS = {
  home() {
    const { summary: s, insights, matches, n, min_demos } = S.R;
    const part = (area, title) => {
      const list = insights.filter(i => i.area === area), bad = list.some(i => i.kind === "bad");
      return [h("h3", { class: "part" }, title), !bad && h("p", { class: "soft none" }, n < min_demos ? "Мало матчей для выводов." : "Явного слабого места пока не видно."), list.map(insightRow)];
    };
    const rewatch = withPatterns(h("div", {}, h("p", { class: "soft" }, "Ищу раунды…")), P => { const q = fullShots(P.dear, P).sort((a, b) => drop(b) - drop(a)); return q.length ? [q.slice(0, 7).map(x => shotSmall(x, q)), h("button", { class: "link", onclick: () => { S.picks.why = "dear"; go("patterns"); } }, "Все раунды")] : h("p", { class: "soft" }, "Пока нечего пересматривать."); });
    const F = S.R.faceit, elo = F.elo && S.R.saved === S.player, fresh = F.games.filter(m => !m.have && !m.old).length;
    return [
      S.R.old > 0 && h("p", { class: "note", style: "margin-top:16px" }, `Разобрано старой версией программы: ${demos(S.R.old)}, часть цифр там могла измениться. Они пересчитаются сами, если файлы лежат в папке demos или «Загрузках». Если удалил, скачай заново.`),
      hero("tube", splash ? h("div", { class: "fly" }) : flight, elo ? [F.elo, "эло сейчас"] : [fmt(s.kd), "K/D"], null, [elo && [fmt(s.kd), "K/D"], [fmt(s.adr, 1), "ADR"], [fmt(s.kast, 0) + "%", "KAST"], [`${s.wins} из ${n}`, "победы"]]),
      lastGames(matches),
      n < min_demos && h("p", { class: "note", style: "margin-top:16px" }, `Пока ${demos(n)}. Выводы появятся с ${min_demos}, а нормально верить им можно с 15 и больше.`),
      fresh > 0 && h("p", { class: "soft", style: "margin-top:12px" }, `Не скачано свежих демок: ${fresh}. `, h("button", { class: "link", onclick: () => { S.games = 120; go("matches"); } }, "Показать")),
      h("div", { class: "split home" },
        h("div", {}, head2("Над чем работать", "Сюда попадает то, что не похоже на случайность. По клику откроется график или раунды."), part("micro", "Микра"), part("pos", "Позиции")),
        h("div", {}, head2("Какие раунды пересмотреть", "Смерти, после которых шанс выиграть раунд упал сильнее всего, за последние 10 матчей. Справа шанс до и после."), rewatch)),
      trendTable(),
    ];
  },

  patterns() {
    return withPatterns(h("div", {}, h("p", { class: "soft", style: "margin-top:24px" }, "Перебираю дуэли. Первый раз это несколько секунд…")), patternsPage);
  },

  pros() {
    const ask = [S.player, S.map, S.last, S.R.matches.map(m => m.id + m.date)].join(), body = h("div", {}, h("p", { class: "soft", style: "margin-top:24px" }, "Считаю…"));
    if (S.V?.ask === ask) { body.replaceChildren(...prosPage(S.V)); return body; }
    json("/api/pros?" + new URLSearchParams({ player: S.player, map: S.map, last: S.last })).then(V => { V.ask = ask; S.V = V; if (body.isConnected) body.replaceChildren(...prosPage(V)); })
      .catch(e => { console.error(e); failed(body, draw); });
    return body;
  },

  match() {
    const ask = S.match + S.player, box = h("div", {}), body = h("div", {}, h("p", { class: "soft", style: "margin-top:24px" }, "Загружаю…"));
    let shown = null;
    const show = M => { const text = JSON.stringify(M); if (text !== shown) { shown = text; body.replaceChildren(...matchPage(M)); } };
    box.append(h("button", { style: "margin-top:18px", onclick: () => go(S.back) }, "← Назад"), body);
    if (S.M?.ask === ask) show(S.M);                // уже открывали: рисуем сразу, без мигания
    json("/api/match?" + new URLSearchParams({ id: S.match, player: S.player })).then(M => { M.ask = ask; S.M = M; show(M); })
      .catch(e => e.message === "404" ? body.replaceChildren(h("p", { class: "soft", style: "margin-top:24px" }, "Этого игрока в матче не было.")) : failed(body, draw));
    return box;
  },

  micro() {
    if (!S.R.aim.length) return h("p", { class: "soft", style: "margin-top:24px" }, "Для этих матчей данных о прицеле нет.");
    const groups = [...new Set(S.R.aim.map(a => a.group))], worst = S.R.aim.filter(a => a.rank && !a.neutral).sort((a, b) => b.rank - a.rank)[0]?.key;
    const head = (g, i) => h("div", { class: "metric head" }, h("h3", {}, g), !i && [h("span", { class: "v" }, "ты"), h("span", { class: "v" }, "остальные"), h("span", {}, "место из 10, левее лучше")]);
    const row = a => ({ id: a.key, cls: "metric", row: [h("span", {}, a.name), h("b", { class: "v" }, unit(a.mine, a)), h("span", { class: "v soft" }, unit(a.others, a)),
      a.rank ? h("span", { class: "place" }, h("span", { class: "soft" }, fmt(a.rank, 1)), strip(a)) : h("span", { class: "soft" }, "мало данных")] });
    const about = key => { const a = S.R.aim.find(q => q.key === key), i = S.R.insights.find(x => aimOf(x) === a); return h("div", { class: "metricmore" },
      h("div", {}, h("p", {}, a.hint), i?.tip && h("p", { style: "margin-top:10px" }, i.tip), h("p", { class: "soft small", style: "margin-top:10px" }, i && { "сильный": "Уверенность высокая. ", "средний": "Уверенность средняя. " }[i.conf], a.neutral ? `Примеров: ${a.count}.` : `Лучше ${a.better === "low" ? "меньше" : "больше"}. Примеров: ${a.count}.`)), h("div", {}, byGames(a))); };
    return [
      openList("micro", groups.map((g, i) => [head(g, i), S.R.aim.filter(a => a.group === g).map(row)]), about, worst),
      h("div", { class: "split" },
        h("div", {}, h("h2", {}, "Спрей по пулям"), h("p", { class: "note" }, "Сколько процентов пуль попадает по номеру в очереди. Только винтовки и только когда враг виден."), sprayChart(S.R.spray)),
        h("div", {}, head2("Как ты умираешь", HABIT_NOTE), habitTable("micro"))),
      formChart(S.R.matches, S.R.summary),
      h("div", { style: "margin-top:32px" }, folds(fold("net", "Задержка картинки", S.R.net ? `ты ${Math.round(S.R.net.mine)} мс` + (S.R.net.others !== null ? `, остальные ${Math.round(S.R.net.others)} мс` : "") : "пока не посчитана", netBlock))),
    ];
  },

  maps() {
    const T = S.R.maps_table, names = [...new Set(T.map(q => q.map))], p = (a, b) => b ? Math.round(100 * a / b) : 0;
    const both = m => { const q = T.filter(x => x.map === m), s = k => q.reduce((a, x) => a + x[k], 0); return { map: m, matches: q[0].matches, k: s("k"), d: s("d"), won: s("won"), rounds: s("rounds") }; };
    const now = S.map || busiest(), box = h("div", {}); drawMap(box);
    return [
      h("div", { class: "maprow" }, names.map(both).sort((a, b) => b.matches - a.matches).map(q => h("button", { "data-k": "map:" + q.map, "aria-pressed": String(q.map === now), onclick: () => { S.map = q.map; S.level = null; S.places = false; draw(); } },
        mapArt(q.map, "thumb"), h("b", {}, mapName(q.map)), h("span", {}, `K/D ${fmt(q.k / Math.max(q.d, 1))}`), h("small", {}, `${q.matches} ${plural(q.matches, "матч", "матча", "матчей")}, ${p(q.won, q.rounds)}% раундов`)))),
      box,
      head2("Как ты умираешь", `По всем картам и обеим сторонам, смертей: ${S.R.summary.d}. ${HABIT_NOTE}`), habitTable("pos"),
    ];
  },

  matches() {
    const F = S.R.faceit, seen = F.games.slice(0, S.games), all = [...S.R.matches].reverse(), n = S.cards.get("matches") || 20;
    const days = [];
    for (const m of all.slice(0, n)) { const d = m.date.slice(0, 10); if (days.at(-1)?.d !== d) days.push({ d, list: [] }); days.at(-1).list.push(m); }
    const dayName = d => new Date(d + "T12:00").toLocaleDateString("ru", { day: "numeric", month: "long", ...(d.slice(0, 4) === all[0].date.slice(0, 4) ? {} : { year: "numeric" }) });
    const total = q => {                                // последний день показан не целиком: итог по нему был бы неверным
      const full = all.filter(m => m.date.startsWith(q.d)), es = full.map(m => eloAfter(m)?.diff), won = full.filter(m => m.result > 0).length, sum = es.reduce((a, b) => a + b, 0);
      return [h("span", { class: "soft" }, full.length > 1 ? `${won} ${plural(won, "победа", "победы", "побед")} из ${full.length}` : ""), full.length > 1 && es.every(x => typeof x === "number") && h("span", { class: sign(sum) }, `${plus(sum)} эло`)];
    };
    const demosBox = h("div", {}, h("h2", {}, "Каких демок не хватает"),
      !F.key ? [h("p", { class: "small" }, "С ключом FACEIT тут появятся ссылки на матчи без демок."), h("button", { style: "margin-top:10px", onclick: () => go("settings") }, "Добавить ключ")]
        : [F.error && h("p", { class: "down" }, F.error), h("div", { class: "row", style: "margin-top:0" }, h("span", { class: "tabs mini" }, [30, 60, 90, 120].map(n => h("button", { "data-k": "g:" + n, "aria-pressed": String(S.games === n), title: `Последние ${n} игр`, onclick: () => { S.games = n; draw(); refocus("g:" + n); } }, n))), h("span", { class: "soft small" }, "последних игр"),
            h("button", { class: "link small", onclick: async () => { await fetch("/api/faceit", POST); setTimeout(status, 1500); } }, "Обновить")),
          F.busy && h("p", { class: "soft" }, "Спрашиваю FACEIT…"), !(F.busy && !F.games.length) && missingGames(seen)]);
    return h("div", { class: "split list" },
      h("div", { class: "games" }, days.map(q => [h("h3", { class: "day" }, dayName(q.d), total(q)), q.list.map(m => { const e = eloAfter(m); return h("button", { class: "mrow", "data-k": "g:" + m.id, title: m.file, onclick: () => go("match", m.id) },
          mapArt(m.map, "thumb"), h("span", { class: "where" }, h("b", {}, mapName(m.map)), h("small", {}, (m.date_exact ? "" : "~ ") + m.date.slice(11, 16), !m.complete && h("span", { class: "down" }, ", не все игроки"), !m.full_rate && ", без прицела")),
          h("b", { class: "score " + resultCls(m) }, `${m.score[0]}:${m.score[1]}`), h("span", {}, `${m.k}/${m.d}/${m.a}`), h("span", {}, h("b", {}, fmt(m.kd)), h("small", {}, "K/D")), h("span", {}, h("b", {}, fmt(m.adr, 1)), h("small", {}, "ADR")),
          h("span", {}, e ? [h("b", {}, e.elo), h("small", { class: sign(e.diff) }, e.diff === null ? "эло" : plus(e.diff))] : "")); })]),
        all.length > n && h("button", { style: "margin-top:16px", onclick: () => { S.cards.set("matches", n + 40); draw(); } }, `Ещё матчи (${all.length - n})`),
        all.some(m => !m.date_exact) && h("p", { class: "soft small", style: "margin-top:12px" }, "Знак ~ стоит, когда точной даты матча нет и взята дата файла. Её можно поправить в разборе матча.")),
      h("div", {}, eloLog(), demosBox));
  },

  lab() {
    const box = h("div", {}, h("p", { class: "soft", style: "margin-top:24px" }, "Считаю…"));
    const ask = () => json("/api/lab").then(L => {
      const few = L.n < 100;
      const rel = r => r.rel === null ? "мало данных" : r.rel >= .8 ? "стабильная" : r.rel >= .6 ? "терпимо" : "шумная";
      const link = (v, r) => v === null ? "–" : Math.abs(v) < r.need ? `${fmt(v)}, не видно` : `${fmt(v)}, ${v > 0 ? "помогает" : "наоборот"}`;
      box.replaceChildren(...head2("Работают ли формулы", "Стабильность: матч делится пополам, и видно, совпадают ли половинки. При 1 формула меряет что-то настоящее, при 0 в ней один шум. Связь: от −1 до 1. Плюс значит, что у кого этот показатель лучше, тот и играет лучше. «Не видно»: связь не отличить от случайности. Хороший показатель стабильный и связан с игрой. Если связи нет даже на 30 демках, на него можно забить. Показателей много, так что одна-две слабые связи могут вылезти случайно."),
        h("p", { class: "note" }, `Проверка на всех игроках всех демок: ${L.demos} × 10 = ${L.n} примеров. ` + (few ? "Этого мало. Закинь хотя бы 10 демок, тогда выводам можно верить." : "")),
        h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Показатель", "Стабильность", "Связь с K/D", "Связь с ADR", "Примеров"].map(x => h("th", {}, x))),
          L.rows.map(r => h("tr", {}, h("td", { class: "wrap" }, r.name, r.linked && h("span", { class: "soft" }, " *")), h("td", {}, r.rel === null ? rel(r) : `${fmt(r.rel)}, ${rel(r)}`), h("td", {}, link(r.kd, r)), h("td", {}, link(r.adr, r)), h("td", {}, r.n))))),
        h("p", { class: "soft", style: "margin-top:12px" }, "* По сути кусок самого K/D, поэтому связь будет всегда и ничего не доказывает."));
    }).catch(() => failed(box, ask));
    ask();
    return box;
  },

  settings() {
    const box = h("div", {});
    const send = async body => {
      const r = await fetch("/api/settings", { ...POST, body: JSON.stringify(body) }), q = await r.json();
      if (r.ok) show(q); else alertBox(q.error);
      setTimeout(status, 1200);
    };
    const show = q => {
      const key = h("input", { type: "password", placeholder: q.key ? "ключ сохранён" : "вставь ключ сюда", autocomplete: "off", "aria-label": "Ключ FACEIT" });
      const dir = h("input", { placeholder: "например, D:\\Demos", "aria-label": "Папка с демками" });
      const F = S.R?.faceit || {};
      box.replaceChildren(h("h2", {}, "Откуда брать демки"), h("div", { class: "set" },
          h("label", { class: "check" }, h("input", { type: "checkbox", checked: q.watch, onchange: e => send({ watch: e.target.checked }) }), "Сам искать демки в «Загрузках» и в папке CS2"),
          h("p", { class: "soft" }, "Сейчас слежу за:"), q.active.map(f => h("div", { class: "list" }, h("code", {}, f), q.folders.includes(f) && h("button", { onclick: () => send({ remove: f }) }, "Убрать"))),
          h("form", { onsubmit: e => { e.preventDefault(); if (dir.value) send({ add: dir.value }); } }, dir, h("button", {}, "Добавить папку"))),
        h("h2", {}, "FACEIT"), h("div", { class: "set" },
          !q.key && h("p", {}, "С ключом у последних матчей появятся точные даты, эло и ссылки на недостающие демки. Ключ бесплатный."),
          !q.key && h("ol", {}, h("li", {}, "Зайди на ", h("a", { href: "https://developers.faceit.com", target: "_blank", rel: "noreferrer" }, "developers.faceit.com"), " со своим аккаунтом."), h("li", {}, "В App Studio создай приложение, название любое."), h("li", {}, "Внутри него создай API Key типа Server side и скопируй.")),
          h("form", { onsubmit: e => { e.preventDefault(); if (key.value) send({ key: key.value }); } }, key, h("button", {}, "Сохранить")),
          F.error && h("p", { class: "down" }, F.error), F.key && !F.error && F.at && h("p", { class: "up" }, `Работает. Вижу последних игр: ${F.games.length}.`),
          q.key && h("button", { onclick: () => send({ key: "" }) }, "Удалить ключ"),
          h("p", { class: "soft", style: "margin-top:8px" }, "Ключ лежит только у тебя в config.json. Никому его не скидывай, в «Файл для Claude» он не попадает.")),
        h("h2", {}, "Программа"), h("div", { class: "set" }, h("p", { class: "soft", style: "margin-bottom:10px" }, "Окно можно закрыть до конца разбора. Программа доделает его и через 5 минут выключится."),
          h("p", {}, `Версия ${q.update.version}. `, q.update.new ? `Есть новая: ${q.update.new.version}, кнопка сверху.` : q.update.error ? h("span", { class: "down" }, q.update.error) : q.update.checked && h("span", { class: "up" }, "Новее нет.")),
          h("label", { class: "check" }, h("input", { type: "checkbox", checked: q.updates, onchange: e => send({ updates: e.target.checked }) }), "Проверять новую версию на GitHub: при запуске и потом раз в день"),
          h("label", { class: "check" }, h("input", { type: "checkbox", checked: !calm(), onchange: e => { motion = e.target.checked; document.body.classList.toggle("calm", calm()); flight.check(); send({ motion }); } }), "Анимация: заставка и полёт пули"),
          h("button", { onclick: async e => { e.target.disabled = true; e.target.textContent = "Проверяю…"; later = null; await fetch("/api/update/check", POST).catch(() => null); ask(); status(); } }, "Проверить сейчас"), " ",
          h("button", { onclick: async () => { await fetch("/api/quit", POST); document.body.replaceChildren(h("div", { class: "empty" }, h("h2", {}, "Выключено"), h("p", {}, "Окно можно закрыть."))); clearTimeout(timer); } }, "Выключить сейчас")));
    };
    const ask = () => json("/api/settings").then(show).catch(() => failed(box, ask));
    ask();
    return box;
  },
};
async function saveDate(input, id) {
  if (input.value === input.defaultValue) return;
  const r = input.value && await fetch("/api/date", { ...POST, body: JSON.stringify({ id, date: input.value }) }).catch(() => null);
  if (r?.ok) { input.defaultValue = input.value; return refresh(true); }
  input.value = input.defaultValue;
  alertBox("Дата не сохранилась. Проверь год и время.");
}

// Открыть вкладку. id нужен только для разбора матча. byBack = нажали «назад» в окне, адрес уже поменялся
function go(t, id, byBack) {
  if (t === "map") t = "maps";                     // старый адрес «Мест»
  const again = t === "maps" || S.tab === "maps", from = S.tab;
  if (t === "match" && S.tab !== "match") S.back = S.tab;
  S.tab = VIEWS[t] && (t !== "match" || id) ? t : "home"; S.match = id || null;
  scrollTo(0, 0);
  if (!byBack) history.pushState(null, "", "#" + t + (id ? "=" + id : ""));
  if (!again || !S.R?.player) return draw();
  if (t !== "maps" && from === "maps") S.map = "";
  if (S.R.need === need()) { filters(); draw(); } else { loading(); refresh(); }      // нужные цифры уже есть: сервер не ждём
}
const fromAddress = () => go(...((location.hash.slice(1) || "home").split("=").concat("").slice(0, 2)), true);

// Столбики: твои попадания по номеру пули, серые: остальные. Меньше 5 выстрелов = не рисуем.
function sprayChart(q) {
  const rate = (a, b) => b >= 5 ? 100 * a / b : null, me = q.hits.map((x, i) => rate(x, q.shots[i])), ot = q.hits_o.map((x, i) => rate(x, q.shots_o[i]));
  const n = 12, W = 720, H = 220, L = 40, B = 24, top = Math.max(10, ...me.slice(0, n), ...ot.slice(0, n)) * 1.08, y = v => 8 + (1 - v / top) * (H - B - 8), w = (W - L) / n;
  const s = h("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" });
  for (let i = 0; i < 4; i++) { const v = top * i / 3; s.append(h("line", { x1: L, x2: W, y1: y(v), y2: y(v), stroke: "var(--line)" }), h("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, Math.round(v) + "%")); }
  for (let i = 0; i < n; i++) {
    const x = L + i * w + w * .18, bw = w * .3;
    [[me[i], "var(--blue)", 0], [ot[i], "var(--grey)", bw + 2]].forEach(([v, col, dx]) => v !== null && s.append(h("rect", { x: x + dx, y: y(v), width: bw, height: Math.max(1, H - B - y(v)), rx: 2, fill: col })));
    s.append(h("text", { x: L + i * w + w / 2, y: H - 6, "text-anchor": "middle" }, i + 1),
      h("rect", { x: L + i * w, y: 0, width: w, height: H, fill: "transparent", onmousemove: e => tip(e, `Пуля ${i + 1}\nТы: ${me[i] === null ? "мало данных" : Math.round(me[i]) + "%"} (${q.hits[i]} из ${q.shots[i]})\nОстальные: ${ot[i] === null ? "мало данных" : Math.round(ot[i]) + "%"}`), onmouseleave: () => tip() }));
  }
  return h("div", {}, h("div", { class: "legend", style: "margin:0 0 8px" }, h("span", {}, h("i", { class: "key", style: "background:var(--blue)" }), "ты"), h("span", {}, h("i", { class: "key", style: "background:var(--grey)" }), "остальные")), s);
}

// ---------- карта ----------
// Подложка приходит с сервера: тёмная карта с высотами и, если CS2 стоит на этом компьютере, радар из игры
const pics = new Map();
const picture = src => { if (!pics.has(src)) pics.set(src, new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => { pics.delete(src); ok(null); }; i.src = src; })); return pics.get(src); };
async function loadBase(q) {
  if (!q) return null;
  const kinds = (q.cut === null ? [0] : [0, 1]).flatMap(i => q.valve ? ["dark" + i, "valve" + i] : ["dark" + i]);
  const got = await Promise.all(kinds.map(k => picture("/api/radar.png?" + new URLSearchParams({ map: q.map, kind: k, tag: q.tag }))));
  return { ...q, pics: Object.fromEntries(kinds.map((k, i) => [k, got[i]])) };
}
let style = "dark";                      // браузер может запретить хранилище: тогда выбор живёт до закрытия
try { style = localStorage.getItem("mapstyle") === "valve" ? "valve" : "dark"; } catch { }
const mapStyle = () => style;
function styleButtons(done) {
  const all = [["dark", "Высоты"], ["valve", "Радар CS2"]].map(([v, t]) => h("button", { "aria-pressed": String(mapStyle() === v), onclick: () => { style = v; try { localStorage.setItem("mapstyle", v); } catch { } all.forEach((b, i) => b.setAttribute("aria-pressed", String((i ? "valve" : "dark") === v))); done(); } }, t));
  return all;
}
const heightKey = () => h("span", {}, h("i", { class: "key ramp" }), "ниже, выше");
function setKey(key, B, low) {           // у радара CS2 свои цвета, шкала высот к нему не относится
  const [a, b] = B.heights[low ? 1 : 0];
  key.hidden = B.valve && mapStyle() === "valve"; key.title = `Перепад на карте: ${Math.round((b - a) * .0254)} м`;
}
// X, Y: из координат игры в точки холста, k: точек в одной единице
function drawBase(c, B, low, X, Y, k) {
  const pic = B.pics[(B.valve ? mapStyle() : "dark") + (low ? 1 : 0)];
  c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
  if (pic) c.drawImage(pic, X(B.x), Y(B.y), B.size * k, B.size * k);
  c.font = "bold 46px Segoe UI, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.lineWidth = 6; c.strokeStyle = "#0b0b0b80"; c.fillStyle = "#f2a65acc";
  for (const [name, x, y, down] of B.sites) if (down === low) { c.strokeText(name, X(x), Y(y)); c.fillText(name, X(x), Y(y)); }
  c.textBaseline = "alphabetic";
}
// Стороны на выбранной карте. Серым рядом остальные игроки тех же матчей
function sidesTable(map) {
  const cls = (a, b) => Math.abs(a - b) < .001 ? "" : a > b ? "up" : "down", less = (x, q) => Math.round(x / q.rounds_o * q.rounds);
  return [h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["", "Раунды", "K/D", "До 25-й с", "Первые"].map(x => h("th", {}, x))), S.R.maps_table.filter(q => q.map === map).map(q => h("tr", { style: q.rounds < 20 ? "opacity:.6" : null },
    h("td", {}, h("b", {}, q.side)), h("td", {}, `${Math.round(100 * q.won / Math.max(q.rounds, 1))}%`, h("span", { class: "soft" }, ` из ${q.rounds}`)), h("td", {}, h("b", { class: cls(q.kd, q.kd_o) }, fmt(q.kd)), h("span", { class: "soft" }, " / " + fmt(q.kd_o))),
    h("td", { title: `Остальные за столько же раундов: ${less(q.early_k_o, q)}/${less(q.early_o, q)}` }, `${q.early_k}/${q.early}`), h("td", {}, `${q.open_k}/${q.open_d}`))))),
    h("p", { class: "soft small", style: "margin:8px 0 18px" }, "Раунды – сколько выиграно. После черты K/D остальных. Дальше киллы и смерти за первые 25 секунд и первые в раунде. До 20 раундов выводы делать рано.")];
}
async function drawMap(box) {
  const name = S.map || busiest(), ask = S.player + name + S.side + S.last;
  const M = await json("/api/map?" + new URLSearchParams({ player: S.player, map: name, side: S.side, last: S.last })).catch(() => null);
  if (!M) return failed(box, () => drawMap(box));
  const B = await loadBase(M.radar);
  if (S.tab !== "maps" || ask !== S.player + (S.map || busiest()) + S.side + S.last) return;
  const cut = B?.cut ?? undefined, low = z => cut !== undefined && z < cut;
  if (cut === undefined) S.level = null; else S.level ??= "top";
  const on = z => S.level === null || low(z) === (S.level === "low");
  const pts = M.points.filter(p => (S.show === "all" || p.dead === (S.show === "dead")) && on(p.pos[2]));
  const btn = (key, v, t) => h("button", { "data-k": key + v, "aria-pressed": String(S[key] === v), onclick: () => { S[key] = v; drawMap(box); } }, t);

  const cv = h("canvas", { width: 1200, height: 1200, role: "img", "aria-label": "Карта смертей и киллов" }), c = cv.getContext("2d");
  const [x0, y0, x1, y1] = B ? B.box : [-2000, -2000, 2000, 2000];
  const k = 1120 / Math.max(x1 - x0, y1 - y0), ox = (1200 - (x1 - x0) * k) / 2, oy = (1200 - (y1 - y0) * k) / 2;
  const X = x => ox + (x - x0) * k, Y = y => 1200 - oy - (y - y0) * k;
  const ramp = heightKey();
  let hot = null;
  const paint = () => {
    c.clearRect(0, 0, 1200, 1200);
    if (B) { drawBase(c, B, S.level === "low", X, Y, k); setKey(ramp, B, S.level === "low"); }
    if (hot) { c.strokeStyle = "#efefef"; c.lineWidth = 2; c.setLineDash([8, 8]); c.beginPath(); c.moveTo(X(hot.pos[0]), Y(hot.pos[1])); c.lineTo(X(hot.foe[0]), Y(hot.foe[1])); c.stroke(); c.setLineDash([]); }
    for (const p of pts) {
      const a = X(p.pos[0]), b = Y(p.pos[1]), r = p === hot ? 14 : 10;
      for (const [w, col] of [[9, "#191919"], [4.5, p.dead ? "#eb6263" : "#0aac23"]]) {
        c.lineWidth = w; c.strokeStyle = col; c.beginPath();
        if (p.dead) { c.moveTo(a - r, b - r); c.lineTo(a + r, b + r); c.moveTo(a + r, b - r); c.lineTo(a - r, b + r); } else c.arc(a, b, r, 0, 7);
        c.stroke();
      }
    }
  };
  const near = e => {
    const q = cv.getBoundingClientRect(), x = (e.clientX - q.left) * 1200 / q.width, y = (e.clientY - q.top) * 1200 / q.height;
    let best = null, d = 32;
    for (const p of pts) { const r = Math.hypot(X(p.pos[0]) - x, Y(p.pos[1]) - y); if (r < d) { d = r; best = p; } }
    return best;
  };
  const about = p => `${p.dead ? "Тебя убил" : "Ты убил"} ${p.who} (${p.weapon}${p.hs ? ", в голову" : ""})\n${p.place}, раунд ${p.round}, ${Math.round(p.sec)}-я секунда` +
    `\nЖивых: ${p.dead ? `ваших ${p.alive[0]}, врагов ${p.alive[1]}` : `ваших ${p.alive[1]}, врагов ${p.alive[0]}`}` + (p.dead ? `\n${p.traded ? "Тебя разменяли" : "Без размена"}` : "") + (p.opening ? "\nПервая дуэль раунда" : "");
  const picked = h("div", {});
  cv.onmousemove = e => { const p = near(e); if (p !== hot) { hot = p; paint(); } cv.style.cursor = p ? "pointer" : ""; tip(e, p && about(p)); };
  cv.onmouseleave = () => { hot = null; paint(); tip(); };
  cv.onclick = e => { const p = near(e); if (p) picked.replaceChildren(h("div", { class: "card", style: "margin-top:12px;white-space:pre-line" }, about(p), h("div", { class: "moments" }, momentButton(p, "Смотреть")))); };
  paint();
  // Мест бывает больше тридцати: сначала только худшие и лучшие, остальные по кнопке
  const place = q => { const d = -q.lost; return h("tr", {}, h("td", {}, q.place, h("span", { class: "soft" }, ` ${q.side}`)), h("td", { class: "num" }, q.k), h("td", { class: "num" }, q.d), h("td", { class: "num " + (d >= 1 ? "up" : d <= -1 ? "down" : "soft"), title: `С поправкой на везение выигрываешь ${q.win}% дуэлей, ждали ${q.base}%` }, (d > 0 ? "+" : "") + fmt(d, 1))); };
  const side = h("div", {}), short = M.places.length > 10, title = t => h("tr", {}, h("th", { colspan: 4 }, t));
  const showPlaces = () => side.replaceChildren(h("div", { class: "scroll" }, h("table", {}, h("tr", {}, h("th", {}, "Место"), ["Убил", "Умер", "Итог"].map(x => h("th", { class: "num" }, x))),
    !M.places.length ? h("tr", {}, h("td", { colspan: 4, class: "soft" }, "Тут пока пусто")) : short && !S.places ? [title("Хуже всего"), M.places.slice(0, 5).map(place), title("Лучше всего"), M.places.slice(-5).reverse().map(place)] : M.places.map(place))),
    h("p", { class: "soft", style: "margin:10px 0" }, "Итог: сколько дуэлей ты тут выиграл или проиграл сверх обычного, с поправкой на везение."),
    short ? h("button", { "data-k": "places", onclick: () => { S.places = !S.places; showPlaces(); refocus("places"); } }, S.places ? "Только худшие и лучшие" : `Все места (${M.places.length})`) : "");
  showPlaces();
  const focus = document.activeElement?.dataset?.k;
  box.replaceChildren(
    h("div", { class: "row" }, btn("show", "dead", "Смерти"), btn("show", "kill", "Киллы"), btn("show", "all", "Всё"), h("span", { style: "width:12px" }),
      btn("side", "", "Обе стороны"), btn("side", "CT", "CT"), btn("side", "T", "T"),
      cut !== undefined && h("span", { style: "width:12px" }), cut !== undefined && btn("level", "top", "Верх"), cut !== undefined && btn("level", "low", "Низ"),
      B?.valve && h("span", { class: "row right" }, styleButtons(() => paint()))),
    h("div", { class: "mapwrap" },
      h("div", {}, cv, h("div", { class: "legend" }, h("span", {}, h("b", { class: "down" }, "✕"), " ты умер"), h("span", {}, h("b", { class: "up" }, "○"), " ты убил отсюда"), B && ramp, h("span", {}, "По отметке открывается момент")), picked),
      h("div", {}, sidesTable(name), side)));
  refocus(focus);
}

// ---------- кнопки ----------
$("#tabs").onclick = e => { if (e.target.dataset.tab) go(e.target.dataset.tab); };
$("#player").onchange = e => { S.player = e.target.value; refresh(); };
$("#mapsel").onchange = e => { S.map = e.target.value; S.level = null; refresh(); };
$("#last").onchange = e => { S.last = e.target.value; refresh(); };
$("#me").onclick = async () => { await fetch("/api/player", { ...POST, body: JSON.stringify({ player: S.player }) }); refresh(); };
$("#export").onclick = () => { const a = h("a", { href: "/api/export?player=" + encodeURIComponent(S.player), download: "" }); document.body.append(a); a.click(); a.remove(); };
$("#pick").onclick = () => $("#file").click();
$("#file").onchange = e => { send([...e.target.files]); e.target.value = ""; };
let depth = 0;
addEventListener("dragenter", e => { e.preventDefault(); depth++; $("#drop").hidden = false; });
addEventListener("dragleave", () => { if (--depth <= 0) { depth = 0; $("#drop").hidden = true; } });
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", e => { e.preventDefault(); depth = 0; $("#drop").hidden = true; send([...e.dataTransfer.files]); });
onpopstate = fromAddress;
boot();
