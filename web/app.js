// Всё окно программы. Данные приходят с app.py, здесь они только рисуются.
const $ = q => document.querySelector(q);
const POST = { method: "POST", headers: { "X-Demo-Lab": "1", "Content-Type": "application/json" } };
const S = { tab: "home", match: null, back: "matches", fights: "dead", cards: new Map(), broken: false, stale: false, open: null, set: null, player: "", map: "", last: "", R: null, side: "", show: "dead", level: null, uploads: 0, games: 30, opened: new Set() };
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
    h("p", { class: "soft" }, "Матчи, настройки и ключ останутся. Программа закроется и откроется сама.")));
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
// Для каких фильтров нужны цифры прямо сейчас. «Карты» и «Места» всегда берут матчи со всех карт
const need = () => JSON.stringify([S.player, S.tab === "map" || S.tab === "maps" ? "" : S.map, S.last]);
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
  fill($("#mapsel"), [...(S.tab === "map" ? [] : [["", "все"]]), ...S.R.maps.map(m => [m, mapName(m)])], S.map);
  S.map = $("#mapsel").value;
  $("#me").hidden = S.R.saved === S.player;
}
function fill(sel, items, value) {
  sel.replaceChildren(...items.map(([v, t]) => h("option", { value: v }, t)));
  sel.value = items.some(i => i[0] === value) ? value : items[0]?.[0] ?? "";
}

const mark = () => document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-current", b.dataset.tab === (S.tab === "match" ? "matches" : S.tab) ? "page" : "false"));
// Вкладка открывается сразу по клику, даже если цифры для неё ещё считаются
const loading = () => { tip(); mark(); $("#view").replaceChildren(h("p", { class: "soft", style: "margin-top:24px" }, "Загружаю…")); };

function draw() {
  if (!S.R) return loading();                     // первые цифры ещё не пришли
  tip(); mark();
  const has = S.R?.players?.length;
  $("#export").hidden = !has;
  $("#filters").hidden = !has || S.tab === "lab" || S.tab === "settings";
  $("#mapbox").hidden = S.tab === "maps" || S.tab === "match";
  $("#lastbox").hidden = S.tab === "match";
  const rough = S.last && S.tab !== "match" ? (S.R?.matches || []).filter(m => !m.date_exact).length : 0;
  $("#rough").textContent = rough ? `Примерная дата у матчей: ${rough}. Поправь её во вкладке «Матчи».` : "";
  const focus = document.activeElement?.dataset?.k;
  const top = $("#view .tall")?.scrollTop || 0;      // список ссылок не должен прыгать наверх, когда разобралась новая демка
  $("#view").replaceChildren(...[S.tab !== "settings" && !has ? empty() : has && !S.R.n && !["settings", "lab"].includes(S.tab) ? h("p", { class: "soft", style: "margin-top:24px" }, "Для этих фильтров матчей нет.") : VIEWS[S.tab]()].flat(Infinity).filter(Boolean));
  if (top && $("#view .tall")) $("#view .tall").scrollTop = top;
  refocus(focus);
}
// страница рисуется заново: возвращаем выбор с клавиатуры на ту же кнопку
function refocus(k) { if (k) [...document.querySelectorAll("[data-k]")].find(e => e.dataset.k === k)?.focus({ preventScroll: true }); }
const failed = (box, again) => box.replaceChildren(h("p", { class: "soft", style: "margin:24px 0 10px" }, "Не получилось загрузить."), h("button", { onclick: again }, "Ещё раз"));
const empty = () => h("div", { class: "empty" }, h("h2", {}, "Пока нет ни одной демки"),
  h("p", {}, "Скачай демку из комнаты матча на FACEIT: программа сама найдёт её в «Загрузках». Или перетащи файлы прямо сюда."),
  h("button", { class: "main", onclick: () => $("#file").click() }, "Добавить демки"));

// ---------- моменты: посмотреть на карте (сам просмотр в replay.js) ----------
const momentButton = (m, label) => h("button", { title: "Показать на карте", onclick: () => openReplay(m) }, label || `${mapName(m.map)}, раунд ${m.round}`);
const day = d => `${+d.slice(8, 10)}.${d.slice(5, 7)}`;
// Моменты по матчам, свежие сверху. S.cards помнит, сколько матчей раскрыто, чтобы список пережил обновление страницы
function momentList(key, moments) {
  if (!moments.length) return null;
  const by = {}, box = h("div", {});
  for (const m of moments) (by[m.match] ??= []).push(m);
  const games = [...S.R.matches].reverse().filter(m => by[m.id]);
  const show = () => {
    const n = S.cards.get(key), on = n > 0;
    box.replaceChildren(...[
      h("button", { "aria-expanded": String(on), "data-k": "m:" + key, onclick: () => { S.cards.set(key, on ? 0 : 3); show(); refocus("m:" + key); } }, on ? "Скрыть моменты" : `Показать моменты (${moments.length})`),
      on && h("p", { class: "soft", style: "margin-top:8px" }, "Нажми на момент: покажу на карте, начиная за 6 секунд до него."),
      on && games.slice(0, n).map(g => h("div", { class: "game" },
        h("button", { class: "link", title: "Открыть разбор матча", onclick: () => go("match", g.id) }, `${day(g.date)}, ${mapName(g.map)} ${g.score[0]}:${g.score[1]}`), h("small", { class: "soft" }, " " + g.file),
        h("div", { class: "moments" }, by[g.id].map(m => momentButton(m, `раунд ${m.round}, ${Math.round(m.sec)}-я сек` + (m.won === undefined ? "" : m.won ? ", выиграл" : ", проиграл")))))),
      on && games.length > n && h("button", { onclick: () => { S.cards.set(key, 999); show(); } }, `Ещё матчи (${games.length - n})`),
    ].flat(Infinity).filter(Boolean));
  };
  show();
  return box;
}
function insight(i, first) {
  return h("div", { class: `card ins ${i.kind}` }, h("i", {}, { bad: "−", good: "+", info: "•" }[i.kind]), h("div", {},
    first && h("p", { class: "first" }, "Начни с этого"), h("h3", {}, i.title), h("p", {}, i.text), i.tip && h("p", { class: "soft" }, i.tip),
    h("p", { class: "conf" }, { "сильный": "Уверенность высокая", "средний": "Уверенность средняя" }[i.conf]),
    momentList(i.title, i.moments)));
}

// ---------- таблицы: как ты умираешь и клатчи ----------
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
  return [h("h2", {}, "Клатчи: остался один"),
    h("p", { class: "note" }, `Выиграл ${C.won} из ${C.n}. С шансами остальных игроков вышло бы около ${fmt(C.expect, 0)}: ` + (!C.real ? "разница в пределах случайности." : C.won > C.expect ? "ты тащишь чаще остальных." : "ты тащишь реже остальных.")),
    h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Против скольких", "Выиграл", "У остальных"].map(x => h("th", {}, x))),
      C.rows.map(q => h("tr", {}, h("td", {}, `1 против ${q.against}`), h("td", {}, `${q.won} из ${q.n}`), h("td", { class: "soft" }, q.n_o ? `${Math.round(100 * q.won_o / q.n_o)}% (${q.won_o} из ${q.n_o})` : "–"))))),
    h("div", { style: "margin-top:10px" }, momentList("clutch", C.rows.flatMap(q => q.moments).sort((a, b) => a.tick - b.tick)))];
}

// ---------- один матч ----------
function matchPage(M) {
  const m = M.match, won = m.result > 0 ? "победа" : m.result < 0 ? "проигрыш" : "ничья", t = (v, l) => h("div", { class: "tile" }, h("b", {}, v), h("span", {}, l));
  const D = M.fights.filter(f => f.dead), many = (list, f) => list.filter(f).length;
  const notes = f => [f.opening && "первая дуэль раунда", f.dead && f.who && !f.last && (f.traded ? "разменяли" : "без размена"), f.dead && f.last && "ты был последним", f.dead && f.alive[0] > f.alive[1] && "вас было больше",
    f.dead && f.stayed && "остался на месте после килла", f.dead && f.blind && "под флешкой", f.dead && f.reload && "на перезарядке"].filter(Boolean).join(", ");
  const what = f => f.dead ? f.who ? `Тебя убил ${f.who} (${f.weapon}${f.hs ? ", в голову" : ""})` : "Умер не от врага" : `Ты убил ${f.who} (${f.weapon}${f.hs ? ", в голову" : ""})`;
  const price = f => f.chance ? f.chance[0] - f.chance[1] : -1;
  const list = h("div", {});
  const showFights = () => {
    if (S.fights === "dear" && !D.some(f => f.chance)) S.fights = "dead";       // у матча нет записи движений: цену не посчитать
    const btn = (v, x) => h("button", { "data-k": "f:" + v, "aria-pressed": String(S.fights === v), onclick: () => { S.fights = v; showFights(); refocus("f:" + v); } }, x);
    const F = M.fights.filter(f => S.fights === "all" || f.dead === (S.fights !== "kill"));
    if (S.fights === "dear") F.sort((a, b) => price(b) - price(a));
    list.replaceChildren(h("div", { class: "row" }, btn("dead", "Смерти"), D.some(f => f.chance) && btn("dear", "Сначала дорогие смерти"), btn("kill", "Киллы"), btn("all", "Всё")),
      S.fights === "dear" && h("p", { class: "note" }, "Дорогая смерть сильнее всего уменьшила шанс выиграть раунд. Деньги не учтены: в эко-раундах цена завышена."),
      F.length ? h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Раунд", "Когда", "Место", "Что", "Подробности", ""].map(x => h("th", {}, x))),
        F.map(f => h("tr", {}, h("td", {}, `${f.round} `, h("span", { class: "soft" }, f.side)), h("td", {}, `${Math.round(f.sec)}-я сек`), h("td", {}, f.place), h("td", { class: "wrap " + (f.dead ? "down" : "up") }, what(f)),
          h("td", { class: "wrap soft" }, `живых ${f.alive[0]} на ${f.alive[1]}`, notes(f) && ", " + notes(f), f.chance && `, шанс раунда ${f.chance[0]}% → ${f.chance[1]}%`), h("td", {}, momentButton(f, "Смотреть")))))) : h("p", { class: "soft" }, "Ничего не было."));
  };
  showFights();
  const team = (mate, title) => [h("tr", {}, h("th", { colspan: 7 }, title, M.room?.elo && `, среднее эло ${M.room.elo[mate ? 0 : 1]}`)), M.players.filter(p => p.mate === mate).map(p => h("tr", {},
    h("td", {}, p.me ? h("b", {}, p.name) : h("button", { class: "link", title: "Показать цифры этого игрока", onclick: () => { S.player = p.id; refresh(); } }, p.name)),
    M.room && h("td", {}, M.room.levels[p.id] ?? "–"),
    h("td", {}, `${p.k}/${p.d}/${p.a}`), h("td", {}, fmt(p.k / Math.max(p.d, 1))), h("td", {}, fmt(p.adr, 1)), h("td", {}, p.kast + "%"), h("td", {}, `${p.open_k}/${p.open_d}`)))];
  return [
    h("h2", {}, `${mapName(m.map)} ${m.score[0]}:${m.score[1]}, `, h("span", { class: m.result > 0 ? "up" : m.result < 0 ? "down" : "" }, won)),
    h("p", { class: "soft" }, `${m.date_exact ? "" : "~ "}${m.date}, ${m.file}`),
    !m.complete && h("p", { class: "down" }, "В демке не все игроки, цифры неточные."),
    h("div", { class: "tiles" }, t(`${m.k}/${m.d}/${m.a}`, "убил / умер / помог"), t(fmt(m.kd), "K/D"), t(fmt(m.adr, 1), "ADR"), t(m.kast + "%", "KAST"), t(`${m.open_k} / ${m.open_d}`, "первые киллы / смерти"),
      M.room?.elo && t(`${M.room.elo[0]} / ${M.room.elo[1]}`, "среднее эло: вы / соперники"), M.room && M.room.chance !== null && t(M.room.chance + "%", "шанс на победу до игры"), M.elo && t(`${M.elo.elo} (${plus(M.elo.diff)})`, "твоё эло после игры")),
    h("h2", {}, "Раунды"), h("p", { class: "note" }, "Нажми на раунд: посмотришь его на карте."),
    h("div", { class: "rounds" }, M.rounds.map((r, i) => h("button", { onclick: () => openReplay({ match: m.id, map: m.map, file: m.file, round: r.n }), class: (r.won ? "w" : "l") + (i && M.rounds[i - 1].side !== r.side ? " half" : ""), title: `Раунд ${r.n} за ${r.side}: ${r.won ? "выиграли" : "проиграли"}. Киллов ${r.kills}, ${r.dead ? "умер" : "выжил"}.` },
      h("small", {}, r.n), h("b", {}, r.kills || "·"), h("span", { class: "down" }, r.dead ? "✕" : " ")))),
    h("div", { class: "legend" }, h("span", {}, h("b", { class: "up" }, "▔"), " выиграли"), h("span", {}, h("b", { class: "down" }, "▔"), " проиграли"), h("span", {}, "Цифра: твои киллы"), h("span", {}, h("b", { class: "down" }, "✕"), " ты умер")),
    h("h2", {}, "Микра в этом матче"),
    M.micro.length ? [h("p", { class: "note" }, "Один матч это маленькая выборка: не вывод, а повод посмотреть. «Обычно» = середина по остальным твоим матчам."),
      h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Показатель", "В этом матче", "Обычно", "Место из 10", "Примеров"].map(x => h("th", {}, x))),
        M.micro.map(q => h("tr", {}, h("td", {}, q.name), h("td", {}, h("b", {}, `${fmt(q.me, q.digits)} ${q.unit}`)), h("td", { class: "soft" }, q.usual === null ? "–" : `${fmt(q.usual, q.digits)} ${q.unit}`),
          h("td", {}, q.neutral ? h("span", { class: "soft" }, "для сведения") : q.rank === null ? h("span", { class: "soft" }, "мало данных") : fmt(q.rank, 0)), h("td", { class: "soft" }, q.n)))))] : h("p", { class: "soft" }, "Прицел не посчитан: в демке мало кадров."),
    aimBlock(M),
    h("h2", {}, "Позиции: где умер и где убил"),
    h("p", { class: "note" }, `Смертей ${D.length}. Разменяли: ${many(D, f => f.traded)}. Когда ваших было больше: ${many(D, f => f.who && f.alive[0] > f.alive[1])}. Первая смерть раунда: ${many(D, f => f.opening)}. «Смотреть» покажет момент на карте.`),
    list,
    h("h2", {}, "Игроки"),
    h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Ник", M.room && "Уровень", "У/С/А", "K/D", "ADR", "KAST", "Первые К/С"].filter(Boolean).map(x => h("th", {}, x))), team(true, "Твоя команда"), team(false, "Соперники"))),
  ].flat(Infinity).filter(Boolean);
}

// ---------- кривая наводки: как прицел шёл к голове перед первой пулей ----------
function aimCurve(q) {
  const W = 330, H = 170, L = 30, B = 22, T = 10, from = -32, to = 16, top = 8, zero = 32;                 // zero: номер кадра с первой пулей
  const d = q.x.map((x, i) => Math.hypot(x, q.y[i]) / 100), head = Math.atan(4.5 / 39.37 / Math.max(q.dist, 1)) * 180 / Math.PI;
  const X = t => L + (t - from) / (to - from) * (W - L - 8), Y = v => T + (1 - Math.min(v, top) / top) * (H - T - B);
  const way = (a, b, f) => d.slice(a, b).map((_, i) => (i ? "L" : "M") + f(i + a).map(z => z.toFixed(1)).join(" ")).join("");
  const s = h("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `Прицел мимо головы: ${fmt(d[zero], 1)}° в первую пулю` });
  s.append(h("rect", { x: L, width: W - L - 8, y: Y(head), height: Y(0) - Y(head), fill: "#0aac23", opacity: .35 }));
  for (const v of [0, 2, 4, 6, 8]) s.append(h("line", { x1: L, x2: W - 8, y1: Y(v), y2: Y(v), stroke: "#303030" }), h("text", { x: L - 6, y: Y(v) + 4, "text-anchor": "end" }, v + "°"));
  for (const [t, name] of [[-26, "−0,4 с"], [-13, "−0,2"], [0, "пуля"], [13, "+0,2"]]) s.append(h("text", { x: X(t), y: H - 5, "text-anchor": "middle" }, name));
  s.append(h("line", { x1: X(0), x2: X(0), y1: T, y2: Y(0), stroke: "#777", "stroke-dasharray": "3 3" }));
  const at = i => [X(i - zero), Y(d[i])];
  s.append(h("path", { d: way(zero, d.length, at), fill: "none", stroke: "#338ced", opacity: .35, "stroke-width": 2 }), h("path", { d: way(0, zero + 1, at), fill: "none", stroke: "#338ced", "stroke-width": 2.5 }));
  if (q.slip) s.append(h("circle", { cx: X(q.slip[1]), cy: Y(q.slip[3]), r: 5, fill: "none", stroke: "#eb6263", "stroke-width": 2 }));
  s.append(h("circle", { cx: X(0), cy: Y(d[zero]), r: 5, fill: "#efefef" }));
  q.hits.filter(t => d[zero + t] !== undefined).forEach(t => s.append(h("circle", { cx: X(t), cy: Y(d[zero + t]), r: 3.5, fill: "#53c556" })));
  // путь прицела вокруг головы: голова в центре, край поля = 5 градусов
  const Z = 170, k = Z / 10, c = v => Math.max(5, Math.min(Z - 5, Z / 2 + v / 100 * k)), p = i => [c(q.x[i]), c(-q.y[i])], field = h("svg", { viewBox: `0 0 ${Z} ${Z}`, role: "img", "aria-label": "Путь прицела вокруг головы" });
  field.append(h("rect", { width: Z, height: Z, rx: 8, fill: "#101010" }), h("circle", { cx: Z / 2, cy: Z / 2, r: Math.max(head * k, 2.5), fill: "#0aac23", opacity: .6 }), h("path", { d: way(0, zero + 1, p), fill: "none", stroke: "#338ced", "stroke-width": 2 }),
    h("circle", { cx: p(0)[0], cy: p(0)[1], r: 3, fill: "#338ced" }), h("circle", { cx: p(zero)[0], cy: p(zero)[1], r: 5, fill: "#efefef" }));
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
  return [h("h2", {}, "Кривая наводки"), h("p", { class: "note" }, "Слева: на сколько градусов прицел мимо головы за полсекунды до первой пули. Зелёная полоса: прицел на голове. Белая точка: первая пуля, зелёные: попадания, бледное: уже спрей. Красный кружок: прицел был у головы и отъехал. Справа: путь прицела, голова в центре."), box];
}

// ---------- задержка картинки и что дала настройка сети ----------
function netBlock() {
  const N = S.R.net, own = S.R.saved === S.player;
  if (!N) return [h("h2", {}, "Задержка картинки"), h("p", { class: "note" }, "Пока не посчитана: нужны матчи, разобранные новой версией программы.")];
  const ms = v => `${Math.round(v)} мс`, C = N.change, msg = h("p", { class: "down", role: "alert" });
  const mark = async when => {
    const r = await fetch("/api/settings", { ...POST, body: JSON.stringify({ net_change: when }) }).catch(() => null);
    if (r?.ok) refresh(); else msg.textContent = "Не получилось сохранить.";
  };
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16), date = h("input", { type: "datetime-local", "aria-label": "Когда поменял настройку", value: C ? C.at.replace(" ", "T") : now, max: now });
  const move = (q, f, digits) => q.after === null ? "–" : q.p === null ? "мало матчей" : q.p < (f === ms ? .05 : .025) ? h("b", { class: q.after < q.before ? "up" : "down" }, `${q.after < q.before ? "меньше" : "больше"} на ${f(Math.abs(q.after - q.before))}`) : h("span", { class: "soft" }, "разницу пока не видно");
  const row = (name, q, f) => h("tr", {}, h("td", { class: "wrap" }, name), h("td", {}, q.before === null ? "–" : f(q.before)), h("td", {}, q.after === null ? "–" : f(q.after)), h("td", {}, move(q, f)));
  return [
    h("h2", {}, "Задержка картинки"),
    h("p", { class: "note" }, "На сколько позже ты видишь врага, чем он там был на самом деле. Сюда входят пинг, сглаживание движений и буфер сети. Попадания сервер засчитывает с учётом этого, но враг из-за угла увидит тебя раньше. Меряется по твоим попаданиям в движущихся врагов, в одном матче может ошибаться миллисекунд на 30."),
    h("div", { class: "tiles" }, h("div", { class: "tile" }, h("b", {}, ms(N.mine)), h("span", {}, "ты, обычно")), N.others !== null && h("div", { class: "tile" }, h("b", {}, ms(N.others)), h("span", {}, "остальные игроки твоих матчей"))),
    h("div", { class: "card", style: "margin-top:12px;max-width:760px" }, h("h3", {}, "Последние матчи: синим ты, серым остальные"), chart(N.points.slice(-40), 0, " мс")),
    own && h("div", { class: "card", style: "margin-top:12px;max-width:760px" }, h("h3", {}, "Что дала настройка"),
      h("p", { class: "soft" }, "В CS2: Настройки → Игра → Buffering to smooth over packet loss / jitter. Каждый пакет добавляет около 16 мс. None: задержка меньше всего, но на плохом интернете враги могут дёргаться. Поменял? Отметь когда, и программа сравнит матчи, которые начались до и после."),
      h("div", { class: "row", style: "margin-top:10px" }, date, h("button", { onclick: () => date.value ? mark(date.value) : date.focus() }, C ? "Изменить дату" : "Отметить"), C && h("button", { onclick: () => mark("") }, "Убрать отметку")), msg,
      C && h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["", `До (матчей: ${C.old})`, `После (матчей: ${C.new})`, "Вывод"].map(x => h("th", {}, x))), row("Задержка", C, ms), C.aim.map(q => row(q.name, q, v => fmt(v, q.digits) + q.unit)))),
      C && h("p", { class: "soft", style: "margin-top:8px" }, C.new < C.few ? `Сыграй ещё матчей: ${C.few - C.new}. Потом появится первый вывод, а надёжнее смотреть после 10.` : C.p !== null && (C.p < .05 ? "Настоящее изменение, скорее всего, " : "Если изменение и есть, то оно ") + `от ${Math.round(C.lo)} до ${Math.round(C.hi)} мс (минус = задержка стала меньше).`,
        " Наводка могла поменяться и от тренировок, а не только от настройки.")),
  ];
}

// ---------- график: ты против остальных в каждом матче ----------
function chart(points, digits, unit) {
  const W = 480, H = 190, L = 40, B = 24, T = 8, n = points.length;
  const all = points.flatMap(p => [p.me, ...(p.others || [])]);
  const lo0 = Math.min(...all), hi0 = Math.max(...all), pad = (hi0 - lo0) * .08 || .5;
  const lo = Math.max(0, lo0 - pad), hi = hi0 + pad;
  const x = i => n === 1 ? (L + W) / 2 : L + 14 + i * (W - L - 28) / (n - 1), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const s = h("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" });
  for (let i = 0; i < 4; i++) { const v = lo + (hi - lo) * i / 3; s.append(h("line", { x1: L, x2: W, y1: y(v), y2: y(v), stroke: "#303030" }), h("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, v.toFixed(digits))); }
  points.forEach((p, i) => (p.others || []).forEach(v => s.append(h("circle", { cx: x(i), cy: y(v), r: 3.5, fill: "#5e5e5e" }))));
  if (n > 1) s.append(h("path", { d: points.map((p, i) => `${i ? "L" : "M"}${x(i)} ${y(p.me)}`).join(""), fill: "none", stroke: "#338ced", "stroke-width": 2 }));
  points.forEach((p, i) => s.append(h("circle", { cx: x(i), cy: y(p.me), r: 5, fill: "#338ced", stroke: "#191919", "stroke-width": 2 })));
  const step = Math.ceil(n / 5);
  points.forEach((p, i) => { if (i % step === 0) s.append(h("text", { x: x(i), y: H - 4, "text-anchor": "middle" }, n <= 6 ? mapName(p.map) : p.date.slice(8, 10) + "." + p.date.slice(5, 7))); });
  const w = n === 1 ? W - L : (W - L - 28) / (n - 1);
  points.forEach((p, i) => s.append(h("rect", { x: x(i) - w / 2, y: 0, width: w, height: H, fill: "transparent",
    onmousemove: e => tip(e, `${mapName(p.map)}, ${p.date}\nТы: ${fmt(p.me, digits)}${unit}` + (p.rank ? `\nМесто: ${p.rank} из 10` : "")), onmouseleave: () => tip() })));
  return s;
}

// ---------- FACEIT: соперники и твоё эло ----------
const plus = n => n > 0 ? "+" + n : n < 0 ? "−" + -n : "0";
const sign = n => n > 0 ? "up" : n < 0 ? "down" : "soft";
function eloLog() {
  const L = [...S.R.elo_log].reverse();
  if (!L.length) return null;
  const when = t => new Date(t * 1000).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return [h("h2", {}, "Твоё эло"), h("p", { class: "note" }, "Программа записывает эло, пока открыта. Если между записями прошло несколько игр, изменение показано общее."),
    L.length === 1 ? h("p", {}, `Запись началась ${when(L[0].at)}: ${L[0].elo}. Изменения появятся после следующих игр.`)
      : h("div", { class: "scroll tall" }, h("table", {}, h("tr", {}, ["После игры", "Эло", "Изменение", "Игр"].map(x => h("th", {}, x))),
        L.map(q => h("tr", {}, h("td", {}, when(q.last || q.at)), h("td", {}, h("b", {}, q.elo)), h("td", { class: sign(q.diff) }, q.diff === null ? "начало записи" : plus(q.diff)), h("td", {}, q.games ?? "–")))))];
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
    h("div", { class: "list" }, h("span", {}, `Не скачано ${lost.length} из ${games.length}. Открой комнату и нажми Watch Demo: дальше программа сама.`), copy),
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
  const head = h("h2", {}, `Последние ${T.last} матчей против прошлых`);
  if (!T.rows.length) return [head, h("p", { class: "note" }, `Сравнение появится, когда наберётся ${T.need} матчей. Сейчас ${S.R.n}.`)];
  const rough = S.R.matches.filter(m => !m.date_exact).length, v = (x, q) => x === null ? "–" : `${fmt(x, q.digits)}${q.unit === "%" ? "%" : q.unit && " " + q.unit}`;
  const word = q => q.verdict === "better" ? h("b", { class: "up" }, "стало лучше") : q.verdict === "worse" ? h("b", { class: "down" }, "стало хуже") : h("span", { class: "soft" }, "пока неясно");
  const part = (area, title) => { const rows = T.rows.filter(q => q.area === area); return rows.length ? [h("tr", {}, h("th", { colspan: 6 }, title)),
    rows.map(q => h("tr", {}, h("td", { class: "wrap" }, q.name, h("small", { class: "soft" }, q.better === "low" ? " (лучше меньше)" : " (лучше больше)")), h("td", {}, v(q.old, q)), h("td", {}, h("b", {}, v(q.new, q))), h("td", { class: "soft" }, v(q.others, q)), h("td", { class: "soft" }, "от " + v(q.need, q)), h("td", {}, word(q))))] : []; };
  return [head, h("p", { class: "note" }, "Видно, работает ли тренировка. «Нужно» это на сколько цифра должна сдвинуться, чтобы это было не везение. Меньше: «пока неясно».", rough > 0 && ` Примерная дата (со знаком ~) у ${demos(rough)}: порядок матчей может быть неверным.`),
    h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Показатель", `Прошлые ${T.before}`, `Последние ${T.last}`, "Остальные", "Нужно", "Вывод"].map(x => h("th", {}, x))), part("micro", "Микра"), part("pos", "Позиции"), part("result", "Результат")))];
}

// ---------- паттерны: что нашёл автопоиск ----------
function patternsPage(P) {
  const placeName = q => { const [m, p] = q.what.split("|"); return `${mapName(m)}, ${p}`; }, up = s => s[0].toUpperCase() + s.slice(1);
  const found = (area, title) => {
    const sure = P.found.filter(q => q.area === area), maybe = P.maybe.filter(q => q.area === area);
    const show = (q, proven) => h("div", { class: `card ins ${!proven ? "info" : q.bad ? "bad" : "good"}` }, h("i", {}, !proven ? "?" : q.bad ? "−" : "+"), h("div", {},
      h("h3", {}, up(q.what)), h("p", {}, `Выиграл ${q.won}% дуэлей, при твоём обычном уровне вышло бы около ${q.hope}%. Дуэлей ${q.n}, матчей ${q.games}.`), q.tip && h("p", { class: "soft" }, q.tip),
      h("p", { class: "conf" }, proven ? "Доказано с учётом всех проверок" : `Только подозрение. Чтобы проверить, нужно ещё хотя бы ${q.more} ${plural(q.more, "матч", "матча", "матчей")}`), momentList("p:" + q.what, q.moments)));
    return [h("h3", { style: "margin:18px 0 8px" }, title), sure.length + maybe.length ? h("div", { class: "grid" }, sure.map(q => show(q, true)), maybe.map(q => show(q, false))) : h("p", { class: "soft" }, "Ничего доказанного.")];
  };
  const T = P.trades, R = P.often;
  const range = q => q.b > 900 ? `дальше ${q.a} м` : `${q.a}–${q.b} м`;
  return [
    h("h2", {}, "Где ты проигрываешь дуэли чаще обычного"),
    P.games < P.need ? h("p", { class: "note" }, P.have < P.total ? `Поиску нужно ${P.need} матчей с записью движений, а она есть у ${P.have} из ${P.total}. Скачай остальные демки заново: программа их пересчитает.` : `Поиск начнётся с ${P.need} матчей. Сейчас ${P.games}.`) : [
      h("p", { class: "note" }, `Программа сама перебрала ситуаций: ${P.tested}. Это дистанция, оружие, кто двигался, где свои, время раунда и их пары. Каждую сравнила с твоим обычным уровнем и учла, насколько такие дуэли трудные для всех. Всего ты выиграл ${P.won}% дуэлей, обычный игрок в таких же выиграл бы ${P.hope}%.` + (P.found.length ? "" : " Ситуаций, где ты доказанно проседаешь, нет." + (P.sees ? ` Это не значит, что их нет совсем: по стольким матчам поиск уверенно видит только просадки примерно от ${P.sees}%.` : ""))),
      (P.found.length > 0 || P.maybe.length > 0) && [found("micro", "Микра"), found("pos", "Позиции")]],
    R.length > 0 && [h("h2", {}, "Где ты дерёшься чаще или реже остальных"), h("p", { class: "note" }, "Само по себе это не ошибка. Плохо, когда дерёшься там чаще, а выигрываешь меньше."),
      h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Ситуация", "Твоих дуэлей", "Было бы как у всех", "Ты выиграл", "Остальные"].map(x => h("th", {}, x))),
        R.map(q => h("tr", {}, h("td", { class: "wrap" }, q.place ? placeName(q) : up(q.what)), h("td", {}, h("b", {}, q.n)), h("td", {}, q.usual), h("td", {}, q.won + "%"), h("td", { class: "soft" }, q.others === null ? "–" : q.others + "%")))))],
    P.dear.length > 0 && [h("h2", {}, "Самые дорогие смерти" + (S.R.n > 10 ? " за последние 10 матчей" : "")), h("p", { class: "note" }, "Насколько смерть уменьшила шанс выиграть раунд. Считаем по числу живых, времени и бомбе. Деньги не учтены, поэтому в эко-раундах цена завышена. Разменянных смертей тут нет."),
      h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Шанс раунда", "Матч", "Раунд", "Место", "Живых", ""].map(x => h("th", {}, x))),
        P.dear.map(q => h("tr", {}, h("td", {}, `${q.chance[0]}% → `, h("b", { class: "down" }, q.chance[1] + "%")), h("td", {}, h("button", { class: "link", title: "Открыть разбор матча", onclick: () => go("match", q.match) }, `${day(q.date)}, ${mapName(q.map)}`)), h("td", {}, q.round),
          h("td", {}, q.place), h("td", { class: "soft" }, `${q.alive[0]} на ${q.alive[1]}`), h("td", {}, momentButton(q, "Смотреть"))))))],
    T && [h("h2", {}, "Размен"), h("p", { class: "note" }, `Тебя разменяли в ${T.real}% смертей. Обычного игрока с таких же позиций разменяли бы в ${T.hope}%. ` + (T.state === "few" ? "Матчей мало, чтобы судить о разнице." : T.state === "unclear" ? "Есть ли тут разница, по стольким матчам пока не понять." : T.state === "same" ? "То есть почти всё решает, как далеко ты от своих." : T.real < T.hope ? "Дело не только в расстоянии: тиммейты не успевают или не идут за тобой." : "Тиммейты размениваются за тебя лучше обычного.")),
      h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["До ближайшего своего", "Шанс размена", "Твоих смертей", "У остальных"].map(x => h("th", {}, x))),
        T.curve.map(q => h("tr", {}, h("td", {}, range(q)), h("td", {}, h("b", {}, q.others + "%")), h("td", {}, q.mine + "%"), h("td", { class: "soft" }, q.usual + "%")))))],
  ].flat(Infinity).filter(Boolean);
}

// ---------- вкладки ----------
// ---------- ты рядом с профи ----------
function prosPage(V) {
  const soft = t => [h("p", { class: "note", style: "margin-top:24px" }, t)];
  if (V.stale) return soft("Формулы поменялись, а цифры профи ещё по старым. Сравнение вернётся в следующем обновлении.");
  if (!V.n) return soft("Эти матчи разобраны старой версией программы, сравнивать их с профи нельзя. Положи демки в папку demos: они пересчитаются.");
  const val = (v, r) => v ? fmt(v[0], r.digits) + (r.unit === "%" || r.unit === "°" ? "" : " ") + r.unit : "–";
  const names = q => q.length > 1 ? q.slice(0, -1).join(", ") + " и " + q.at(-1) : q[0];
  const card = (r, bad) => {
    const lo = v => fmt(v, r.digits), seen = V.pros.filter((_, i) => r.pros[i]?.sure).map(p => p.name), all = r.pros.filter(Boolean).map(c => c.v[0]);
    return h("div", { class: "card ins " + (bad ? "bad" : "good") }, h("i", {}, bad ? "−" : "+"), h("div", {}, h("h3", {}, r.name),
      h("p", {}, `У тебя ${val(r.me, r)}, у них ${lo(Math.min(...all)) === lo(Math.max(...all)) ? "" : `от ${lo(Math.min(...all))} до `}${val([Math.max(...all)], r)}.`), h("p", { class: "soft" }, r.hint), h("p", { class: "conf" }, `Видно против: ${names(seen)}`)));
  };
  const pick = c => V.rows.filter(r => r.clear === c).sort((a, b) => a.p - b.p), down = pick("down"), up = pick("up");
  const head = t => h("div", { class: "metric pro head" }, h("b", {}, t), h("span", { class: "v" }, "ты"), V.pros.map(p => h("span", { class: "v" }, p.name)), h("span"));
  const range = (v, r) => v && v[1] !== null ? `${fmt(v[1], r.digits)}–${fmt(v[2], r.digits)}` : "мало матчей";
  const line = r => {
    const id = "v:" + r.key, on = S.open === id, cells = r.pros.map(c => c?.v ? c : c && { v: c });
    const people = [["Ты", r.me, V.n], ...V.pros.map((p, i) => [p.name, cells[i]?.v, p.n])];
    return [h("button", { class: "metric pro", "data-k": id, "aria-expanded": String(on), onclick: () => { S.open = on ? null : id; draw(); } },
      h("span", {}, r.name, h("small", {}, r.hint)), h("b", { class: "v " + (r.clear || "") }, val(r.me, r)),
      cells.map(c => h("span", { class: "v" + (c?.sure ? "" : " soft") }, val(c?.v, r))), h("span", { class: "soft" }, on ? "▴" : "▾")),
      on && h("div", { class: "open" }, h("table", {}, h("tr", {}, ["Кто", "В среднем", "Разброс", "Матчей", r.me.length > 3 && "Примеров"].filter(Boolean).map(x => h("th", {}, x))),
        people.map(([who, v, n]) => h("tr", {}, h("td", {}, who), h("td", {}, val(v, r)), h("td", {}, range(v, r)), h("td", {}, n), r.me.length > 3 && h("td", {}, v ? v[3] : 0)))),
        h("p", { class: "soft", style: "margin-top:8px" }, "Разброс: куда среднее попало бы в 9 случаях из 10, если бы матчи выпали другие."))];
  };
  return [
    h("p", { class: "note", style: "margin-top:18px" }, `Твои ${V.n === 1 ? "цифры за 1 матч" : `матчи: ${V.n}`}. У профи: ${V.pros.map(p => `${p.name} ${p.n}`).join(", ")}. Их матчей мало и они удачные, поэтому это ориентир, а не рейтинг.`
      + (V.old ? ` Не вошло твоих матчей, разобранных старой версией: ${V.old}.` : "") + (S.map ? " Карта выбрана только для тебя: у профи тут все карты." : "")),
    h("h2", {}, "Где разрыв точно есть"),
    !down.length && h("p", { class: "note" }, V.n < 20 ? "Пока не видно: на таком числе матчей разницу не отличить от случайности." : "Уверенно ни в чём не видно."),
    down.length > 0 && h("div", { class: "grid" }, down.map(r => card(r, true))),
    up.length > 0 && [h("h2", {}, "Где ты лучше"), h("div", { class: "grid" }, up.map(r => card(r, false)))],
    h("h2", {}, "Микра"), h("p", { class: "note" }, "Белым: разница с этим игроком видна уверенно. Серым: пока не отличить от случайности. Цветом твоя цифра, если разница видна хотя бы с двумя. Нажми на строку: увидишь разброс и число примеров. molodoy чаще играет с AWP, поэтому винтовочных примеров у него меньше."),
    [...new Set(V.rows.map(r => r.group))].map(g => h("div", { class: "block" }, head(g), V.rows.filter(r => r.group === g).map(line))),
    h("h2", {}, "Результат"), h("p", { class: "note" }, `Напрямую не сравнить: соперники разные. ${V.elo ? `У тебя в среднем ${V.elo} эло, у` : "У"} профи ${[...new Set(V.pros.map(p => p.elo))].sort().join("–")}.`),
    h("div", { class: "block" }, head("За матч"), V.base.map(line)),
  ].flat(Infinity).filter(Boolean);
}

const VIEWS = {
  home() {
    const { summary: s, insights, matches, n, min_demos } = S.R;
    const t = (v, l) => h("div", { class: "tile" }, h("b", {}, v), h("span", {}, l));
    const part = (area, title) => {
      const list = insights.filter(i => i.area === area), bad = list.some(i => i.kind === "bad");
      return [h("h2", {}, title), !bad && h("p", { class: "note" }, n < min_demos ? "Мало матчей для выводов." : "Явного слабого места пока не видно."),
        list.length > 0 && h("div", { class: "grid" }, list.map((i, x) => insight(i, !x && i.kind === "bad")))];
    };
    const line = (k, d, u = "") => chart(matches.map(m => ({ me: m[k], map: m.map, date: m.date })), d, u);
    const F = S.R.faceit, fresh = F.games.filter(m => !m.have && !m.old).length;
    return [
      S.R.old > 0 && h("p", { class: "note", style: "margin-top:16px" }, `${demos(S.R.old)} разобрано старой версией программы, часть цифр там могла измениться. Они пересчитаются сами, если файлы лежат в папке demos или «Загрузках». Если удалил, скачай заново.`),
      fresh > 0 && h("div", { class: "card", style: "margin-top:16px;display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap" }, h("span", {}, `Не скачано свежих демок: ${fresh}`), h("button", { onclick: () => { S.games = 120; go("matches"); } }, "Показать")),
      h("div", { class: "tiles" }, F.elo && S.R.saved === S.player && t(F.elo, "эло сейчас"), t(fmt(s.kd), "K/D"), t(fmt(s.adr, 1), "ADR"), t(fmt(s.kast, 0) + "%", "KAST"), t(fmt(s.hs, 0) + "%", "хедшоты"),
        t(`${s.open_k} / ${s.open_d}`, "первые киллы / смерти"), t(`${s.wins} из ${n}`, "победы")),
      n < min_demos && h("p", { class: "note", style: "margin-top:16px" }, `Пока ${demos(n)}. Выводы появятся с ${min_demos}, а нормально верить им можно с 15 и больше.`),
      part("micro", "Микра"), part("pos", "Позиции"),
      h("p", { class: "note", style: "margin-top:14px" }, "Здесь только то, что не похоже на случайность. Остальные цифры во вкладках «Микра» и «Места»."),
      trendTable(),
      clutchTable(),
      n > 1 && h("h2", {}, "K/D и ADR по матчам"), n > 1 && h("p", { class: "note" }, "Скачки от матча к матчу это нормально."),
      n > 1 && h("div", { class: "grid" }, h("div", { class: "card" }, h("h3", {}, "K/D по матчам"), line("kd", 2)), h("div", { class: "card" }, h("h3", {}, "ADR по матчам"), line("adr", 0))),
    ];
  },

  map() {
    const box = h("div", {}); drawMap(box);
    return [box, h("h2", {}, "Как ты умираешь"), h("p", { class: "note" }, `По всем картам и обеим сторонам, смертей: ${S.R.summary.d}. «Как у всех»: разница слишком мала, чтобы влиять на игру. «Пока неясно»: матчей не хватает, чтобы отличить её от случайности.`), habitTable("pos")];
  },

  patterns() {
    // S.R.matches в ключе: разобралась новая демка, значит считаем заново
    const ask = [S.player, S.map, S.last, S.R.matches.map(m => m.id + m.date)].join(), body = h("div", {}, h("p", { class: "soft", style: "margin-top:24px" }, "Перебираю дуэли. Первый раз это несколько секунд…"));
    const had = S.P?.ask === ask ? S.P : null;
    if (had) body.replaceChildren(...patternsPage(had));        // уже считали: рисуем сразу, а сервер пусть проверит, не изменилось ли
    json("/api/patterns?" + new URLSearchParams({ player: S.player, map: S.map, last: S.last })).then(P => { P.ask = ask; S.P = P; if (body.isConnected && JSON.stringify(P) !== JSON.stringify(had)) body.replaceChildren(...patternsPage(P)); })
      .catch(e => { console.error(e); if (!had) failed(body, draw); });
    return body;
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
    const groups = [...new Set(S.R.aim.map(a => a.group))];
    return [
      h("p", { class: "note", style: "margin-top:18px" }, "Место: 1 = лучший из 10 игроков матча, 10 = худший, в среднем по твоим матчам. Нажми на строку: увидишь каждый матч."),
      groups.map(g => h("div", { class: "block" },
        h("div", { class: "metric head" }, h("b", {}, g), h("span", { class: "v" }, "ты"), h("span", { class: "v" }, "остальные"), h("span", {}, "место из 10"), h("span")),
        S.R.aim.filter(a => a.group === g).flatMap(a => {
          const r = a.rank, on = S.open === a.key;
          return [h("button", { class: "metric", "data-k": "a:" + a.key, "aria-expanded": String(on), onclick: () => { S.open = on ? null : a.key; draw(); } },
            h("span", {}, a.name, h("small", {}, a.hint)), h("b", { class: "v" }, `${fmt(a.mine, a.digits)} ${a.unit}`), h("span", { class: "v soft" }, `${fmt(a.others, a.digits)} ${a.unit}`),
            r ? h("span", {}, h("span", { class: "soft" }, fmt(r, 1)), h("div", { class: "strip " + (a.neutral ? "" : r >= 7 ? "down" : r <= 4 ? "up" : ""), style: "margin:7px 7px 4px" }, h("i", { style: `left:${(r - 1) / 9 * 100}%` }))) : h("span", { class: "soft" }, "мало данных"), h("span", { class: "soft" }, on ? "▴" : "▾")),
            on && h("div", { class: "open" }, h("div", { class: "legend", style: "margin:0 0 8px" }, h("span", {}, h("i", { class: "key", style: "background:#338ced" }), "ты"), h("span", {}, h("i", { class: "key", style: "background:#5e5e5e" }), "остальные"), h("span", {}, a.neutral ? `Примеров: ${a.count}.` : `Лучше ${a.better === "low" ? "меньше" : "больше"}. Примеров: ${a.count}.`)),
              h("div", { style: "max-width:720px" }, chart(a.points, a.digits, " " + a.unit)))];
        }))),
      h("h2", {}, "Спрей по пулям"), h("p", { class: "note" }, "Сколько процентов пуль попадает по номеру в очереди. Только винтовки и только когда враг виден."), sprayChart(S.R.spray),
      h("h2", {}, "Как ты умираешь: стрельба"), h("p", { class: "note" }, "«Как у всех»: разница слишком мала, чтобы влиять на игру. «Пока неясно»: матчей не хватает, чтобы отличить её от случайности."), habitTable("micro"),
      netBlock(),
    ];
  },

  maps() {
    const T = S.R.maps_table, names = [...new Set(T.map(q => q.map))], p = (a, b) => b ? Math.round(100 * a / b) : 0;
    const both = m => { const q = T.filter(x => x.map === m), s = k => q.reduce((a, x) => a + x[k], 0); return { map: m, matches: q[0].matches, k: s("k"), d: s("d"), won: s("won"), rounds: s("rounds") }; };
    const cls = (a, b) => Math.abs(a - b) < .001 ? "" : a > b ? "up" : "down";
    return [
      h("div", { class: "tiles" }, names.map(both).sort((a, b) => b.k / Math.max(b.d, 1) - a.k / Math.max(a.d, 1)).map(q => h("div", { class: "tile" }, h("b", {}, fmt(q.k / Math.max(q.d, 1))), h("span", {}, `${mapName(q.map)}, матчей: ${q.matches}`)))),
      h("h2", {}, "По сторонам"), h("p", { class: "note" }, "Рядом серым: остальные игроки тех же матчей. В столбце про 25 секунд их киллы и смерти пересчитаны на столько же раундов. Меньше 20 раундов = ещё рано делать выводы."),
      h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Карта", "Сторона", "Раунды", "Выиграно", "K/D", "Первые 25 с: К/С", "Первые К/С"].map(x => h("th", {}, x))),
        T.map(q => h("tr", { style: q.rounds < 20 ? "opacity:.6" : null }, h("td", {}, mapName(q.map)), h("td", {}, q.side), h("td", {}, q.rounds), h("td", {}, p(q.won, q.rounds) + "%"),
          h("td", {}, h("b", { class: cls(q.kd, q.kd_o) }, fmt(q.kd)), h("span", { class: "soft" }, " / " + fmt(q.kd_o))),
          h("td", {}, h("b", {}, `${q.early_k}/${q.early}`), h("span", { class: "soft" }, ` / ${Math.round(q.early_k_o / q.rounds_o * q.rounds)}/${Math.round(q.early_o / q.rounds_o * q.rounds)}`)),
          h("td", {}, `${q.open_k}/${q.open_d}`))))),
    ];
  },

  matches() {
    const F = S.R.faceit;
    return [
      h("h2", {}, "Каких демок не хватает"),
      !F.key ? h("div", { class: "card" }, h("p", {}, "Добавь ключ FACEIT в настройках: программа даст ссылки на матчи без демок, поставит точные даты и эло."), h("button", { style: "margin-top:10px", onclick: () => go("settings") }, "Открыть настройки"))
        : h("div", { class: "card" }, F.error && h("p", { class: "down" }, F.error),
          h("div", { class: "row", style: "margin-top:0" }, [30, 60, 90, 120].map(n => h("button", { "aria-pressed": String(S.games === n), onclick: () => { S.games = n; draw(); } }, `${n} игр`)),
            h("button", { onclick: async () => { await fetch("/api/faceit", POST); setTimeout(status, 1500); } }, "Обновить")),
          F.busy && h("p", { class: "soft" }, "Спрашиваю FACEIT…"), !(F.busy && !F.games.length) && missingGames(F.games.slice(0, S.games))),
      eloLog(),
      h("h2", {}, "Матчи"), h("p", { class: "note" }, "«Эло команд»: среднее у вас и у соперников. «Шанс»: ваша победа по оценке FACEIT до игры."), h("p", { class: "note" }, "В демке нет даты матча, поэтому сначала стоит дата файла со знаком ~. С ключом FACEIT точная дата ставится сама, без него её можно поправить руками."),
      h("div", { class: "scroll" }, h("table", { class: "wide" }, h("tr", {}, ["", "Дата", "Карта", "Счёт", "Эло команд", "Шанс", "Твоё эло", "У/С/А", "K/D", "ADR", "KAST", "Первые К/С", "Файл"].map(x => h("th", {}, x))),
        [...S.R.matches].reverse().map(m => [m, S.R.rooms[m.id], S.R.elo_log.find(q => q.match && q.match === S.R.rooms[m.id]?.room)]).map(([m, r, e]) => h("tr", {},
          h("td", {}, h("button", { onclick: () => go("match", m.id) }, "Разбор")),
          h("td", {}, m.date_exact ? "" : "~ ", h("input", { type: "datetime-local", "aria-label": "Дата матча", value: m.date.replace(" ", "T"), onkeydown: e => { if (e.key === "Enter") e.target.blur(); }, onblur: e => saveDate(e.target, m.id) })),
          h("td", {}, mapName(m.map)), h("td", { class: m.result > 0 ? "up" : m.result < 0 ? "down" : "" }, `${m.score[0]}:${m.score[1]} ${m.result > 0 ? "победа" : m.result < 0 ? "проигрыш" : "ничья"}`),
          h("td", {}, r?.elo ? `${r.elo[0]} / ${r.elo[1]}` : "–"), h("td", {}, r && r.chance !== null ? r.chance + "%" : "–"), h("td", {}, e ? [`${e.elo} `, h("span", { class: sign(e.diff) }, plus(e.diff))] : "–"),
          h("td", {}, `${m.k}/${m.d}/${m.a}`), h("td", {}, fmt(m.kd)), h("td", {}, fmt(m.adr, 1)), h("td", {}, m.kast + "%"), h("td", {}, `${m.open_k}/${m.open_d}`),
          h("td", { class: "soft wrap" }, m.file, !m.complete && " ⚠ в демке не все игроки, цифры неточные", !m.full_rate && " ⚠ прицел не посчитан: в демке мало кадров")))))];
  },

  lab() {
    const box = h("div", {}, h("p", { class: "soft", style: "margin-top:24px" }, "Считаю…"));
    const ask = () => json("/api/lab").then(L => {
      const few = L.n < 100;
      const rel = r => r.rel === null ? "мало данных" : r.rel >= .8 ? "стабильная" : r.rel >= .6 ? "терпимо" : "шумная";
      const link = (v, r) => v === null ? "–" : Math.abs(v) < r.need ? `${fmt(v)}, не видно` : `${fmt(v)}, ${v > 0 ? "помогает" : "наоборот"}`;
      box.replaceChildren(h("h2", {}, "Работают ли формулы"),
        h("p", { class: "note" }, `Проверяю на всех игроках всех демок: сейчас ${L.demos} × 10 = ${L.n} примеров. ` + (few ? "Этого мало. Закинь хотя бы 10 демок, тогда выводам можно верить." : "")),
        h("div", { class: "scroll" }, h("table", {}, h("tr", {}, ["Показатель", "Стабильность", "Связь с K/D", "Связь с ADR", "Примеров"].map(x => h("th", {}, x))),
          L.rows.map(r => h("tr", {}, h("td", { class: "wrap" }, r.name, r.linked && h("span", { class: "soft" }, " *")), h("td", {}, r.rel === null ? rel(r) : `${fmt(r.rel)}, ${rel(r)}`), h("td", {}, link(r.kd, r)), h("td", {}, link(r.adr, r)), h("td", {}, r.n))))),
        h("p", { class: "note", style: "margin-top:12px" }, "* Это по сути кусок самого K/D, поэтому связь тут будет всегда и ничего не доказывает. Показателей много, так что одна-две слабые связи могут вылезти случайно."),
        h("h2", {}, "Как читать"),
        h("p", { class: "note" }, "Стабильность: я делю матч пополам и смотрю, совпадают ли половинки. 1 = формула меряет что-то настоящее, 0 = просто шум."),
        h("p", { class: "note" }, "Связь: от −1 до 1. Плюс значит, что у кого этот показатель лучше, тот и играет лучше. «Не видно» значит, что связь не отличить от случайности."),
        h("p", { class: "note" }, "Хорошая фишка: стабильная и связана с игрой. Если связи нет даже на 30 демках, на этот показатель можно забить."));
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
      box.replaceChildren(h("h2", {}, "Откуда брать демки"), h("div", { class: "card set" },
          h("label", { class: "check" }, h("input", { type: "checkbox", checked: q.watch, onchange: e => send({ watch: e.target.checked }) }), "Сам искать демки в «Загрузках» и в папке CS2"),
          h("p", { class: "soft" }, "Сейчас слежу за:"), q.active.map(f => h("div", { class: "list" }, h("code", {}, f), q.folders.includes(f) && h("button", { onclick: () => send({ remove: f }) }, "Убрать"))),
          h("form", { onsubmit: e => { e.preventDefault(); if (dir.value) send({ add: dir.value }); } }, dir, h("button", {}, "Добавить папку"))),
        h("h2", {}, "FACEIT"), h("div", { class: "card set" },
          h("p", {}, "С ключом программа видит твои последние матчи: даёт ссылки на те, где нет демки, ставит даты и эло. Это бесплатно."),
          h("ol", {}, h("li", {}, "Зайди на ", h("a", { href: "https://developers.faceit.com", target: "_blank", rel: "noreferrer" }, "developers.faceit.com"), " со своим аккаунтом."), h("li", {}, "В App Studio создай приложение, название любое."), h("li", {}, "Внутри него создай API Key типа Server side и скопируй.")),
          h("form", { onsubmit: e => { e.preventDefault(); if (key.value) send({ key: key.value }); } }, key, h("button", {}, "Сохранить")),
          F.error && h("p", { class: "down" }, F.error), F.key && !F.error && F.at && h("p", { class: "up" }, `Работает. Вижу последних игр: ${F.games.length}.`),
          q.key && h("button", { onclick: () => send({ key: "" }) }, "Удалить ключ"),
          h("p", { class: "soft", style: "margin-top:8px" }, "Ключ лежит только у тебя в config.json. Никому его не скидывай, в «Файл для Claude» он не попадает.")),
        h("h2", {}, "Программа"), h("div", { class: "card set" }, h("p", { class: "soft", style: "margin-bottom:10px" }, "Закроешь окно: программа доделает разбор и через 5 минут выключится сама."),
          h("p", {}, `Версия ${q.update.version}. `, q.update.new ? `Есть новая: ${q.update.new.version}, кнопка сверху.` : q.update.error ? h("span", { class: "down" }, q.update.error) : q.update.checked && h("span", { class: "up" }, "Новее нет.")),
          h("label", { class: "check" }, h("input", { type: "checkbox", checked: q.updates, onchange: e => send({ updates: e.target.checked }) }), "Проверять новую версию на GitHub: при запуске и потом раз в день"),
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
  alertBox("Дата не сохранилась: проверь год и время.");
}

// Открыть вкладку. id нужен только для разбора матча. byBack = нажали «назад» в окне, адрес уже поменялся
function go(t, id, byBack) {
  const all = x => x === "map" || x === "maps", again = all(t) || all(S.tab);
  if (t === "match" && S.tab !== "match") S.back = S.tab;
  S.tab = VIEWS[t] && (t !== "match" || id) ? t : "home"; S.match = id || null;
  scrollTo(0, 0);
  if (!byBack) history.pushState(null, "", "#" + t + (id ? "=" + id : ""));
  if (!again || !S.R?.player) return draw();
  if (t !== "map") S.map = "";
  if (S.R.need === need()) { filters(); draw(); } else { loading(); refresh(); }      // нужные цифры уже есть: сервер не ждём
}
const fromAddress = () => go(...((location.hash.slice(1) || "home").split("=").concat("").slice(0, 2)), true);

// Столбики: твои попадания по номеру пули, серые: остальные. Меньше 5 выстрелов = не рисуем.
function sprayChart(q) {
  const rate = (a, b) => b >= 5 ? 100 * a / b : null, me = q.hits.map((x, i) => rate(x, q.shots[i])), ot = q.hits_o.map((x, i) => rate(x, q.shots_o[i]));
  const n = 12, W = 720, H = 220, L = 40, B = 24, top = Math.max(10, ...me.slice(0, n), ...ot.slice(0, n)) * 1.08, y = v => 8 + (1 - v / top) * (H - B - 8), w = (W - L) / n;
  const s = h("svg", { viewBox: `0 0 ${W} ${H}`, role: "img" });
  for (let i = 0; i < 4; i++) { const v = top * i / 3; s.append(h("line", { x1: L, x2: W, y1: y(v), y2: y(v), stroke: "#303030" }), h("text", { x: L - 6, y: y(v) + 4, "text-anchor": "end" }, Math.round(v) + "%")); }
  for (let i = 0; i < n; i++) {
    const x = L + i * w + w * .18, bw = w * .3;
    [[me[i], "#338ced", 0], [ot[i], "#5e5e5e", bw + 2]].forEach(([v, col, dx]) => v !== null && s.append(h("rect", { x: x + dx, y: y(v), width: bw, height: Math.max(1, H - B - y(v)), rx: 2, fill: col })));
    s.append(h("text", { x: L + i * w + w / 2, y: H - 6, "text-anchor": "middle" }, i + 1),
      h("rect", { x: L + i * w, y: 0, width: w, height: H, fill: "transparent", onmousemove: e => tip(e, `Пуля ${i + 1}\nТы: ${me[i] === null ? "мало данных" : Math.round(me[i]) + "%"} (${q.hits[i]} из ${q.shots[i]})\nОстальные: ${ot[i] === null ? "мало данных" : Math.round(ot[i]) + "%"}`), onmouseleave: () => tip() }));
  }
  return h("div", { class: "card", style: "max-width:760px" }, h("div", { class: "legend", style: "margin:0 0 8px" }, h("span", {}, h("i", { class: "key", style: "background:#338ced" }), "ты"), h("span", {}, h("i", { class: "key", style: "background:#5e5e5e" }), "остальные")), s);
}

// ---------- карта ----------
const FLOOR = { de_nuke: -495, de_train: -50, de_vertigo: 11700 };   // высота, которая делит этажи
async function drawMap(box) {
  const name = S.map || S.R.maps[0], ask = S.player + name + S.side + S.last;
  const M = await json("/api/map?" + new URLSearchParams({ player: S.player, map: name, side: S.side, last: S.last })).catch(() => null);
  if (!M) return failed(box, () => drawMap(box));
  if (S.tab !== "map" || ask !== S.player + (S.map || S.R.maps[0]) + S.side + S.last) return;
  const cut = FLOOR[name], low = z => cut !== undefined && z < cut;
  if (cut === undefined) S.level = null; else S.level ??= "top";
  const on = z => S.level === null || low(z) === (S.level === "low");
  const pts = M.points.filter(p => (S.show === "all" || p.dead === (S.show === "dead")) && on(p.pos[2]));
  const btn = (key, v, t) => h("button", { "data-k": key + v, "aria-pressed": String(S[key] === v), onclick: () => { S[key] = v; drawMap(box); } }, t);

  const cv = h("canvas", { width: 1200, height: 1200, role: "img", "aria-label": "Карта смертей и киллов" }), c = cv.getContext("2d");
  const xs = M.cells.map(q => q[0] * 48), ys = M.cells.map(q => q[1] * 48);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) + 48, y0 = Math.min(...ys), y1 = Math.max(...ys) + 48;
  const k = 1120 / Math.max(x1 - x0, y1 - y0), ox = (1200 - (x1 - x0) * k) / 2, oy = (1200 - (y1 - y0) * k) / 2;
  const X = x => ox + (x - x0) * k, Y = y => 1200 - oy - (y - y0) * k;
  let hot = null;
  const paint = () => {
    c.clearRect(0, 0, 1200, 1200); c.fillStyle = "#343434";
    for (const [a, b, z] of M.cells) if (on(z * 64)) c.fillRect(X(a * 48) - .5, Y(b * 48 + 48) - .5, 48 * k + 1, 48 * k + 1);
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
  cv.onclick = e => { const p = near(e); if (p) picked.replaceChildren(h("div", { class: "card", style: "margin-top:12px;white-space:pre-line" }, about(p), h("div", { class: "moments" }, momentButton(p)))); };
  paint();
  const focus = document.activeElement?.dataset?.k;
  box.replaceChildren(
    h("div", { class: "row" }, btn("show", "dead", "Смерти"), btn("show", "kill", "Киллы"), btn("show", "all", "Всё"), h("span", { style: "width:12px" }),
      btn("side", "", "Обе стороны"), btn("side", "CT", "CT"), btn("side", "T", "T"),
      cut !== undefined && h("span", { style: "width:12px" }), cut !== undefined && btn("level", "top", "Верх"), cut !== undefined && btn("level", "low", "Низ")),
    h("div", { class: "mapwrap" },
      h("div", {}, cv, h("div", { class: "legend" }, h("span", {}, h("b", { class: "down" }, "✕"), " ты умер"), h("span", {}, h("b", { class: "up" }, "○"), " ты убил отсюда"), h("span", {}, "Наведи: покажу, откуда был враг. Нажми: сможешь посмотреть момент."), h("span", {}, "«Итог»: сколько дуэлей ты тут выиграл (+) или проиграл (−) сверх обычного, с поправкой на везение.")), picked),
      h("div", { class: "scroll" }, h("table", {}, h("tr", {}, h("th", {}, "Место"), ["Убил", "Умер", "Итог"].map(x => h("th", { class: "num" }, x))),
        M.places.length ? M.places.map(q => { const d = -q.lost; return h("tr", {}, h("td", {}, q.place, h("span", { class: "soft" }, ` ${q.side}`)), h("td", { class: "num" }, q.k), h("td", { class: "num" }, q.d), h("td", { class: "num " + (d >= 1 ? "up" : d <= -1 ? "down" : "soft"), title: `С поправкой на везение выигрываешь ${q.win}% дуэлей, ждали ${q.base}%` }, (d > 0 ? "+" : "") + fmt(d, 1))); }) : h("tr", {}, h("td", { colspan: 4, class: "soft" }, "Тут пока пусто"))))));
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
fromAddress();
status();
