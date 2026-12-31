// Просмотр раунда на карте. Движения приходят из /api/replay: 8 точек в секунду, между ними двигаем плавно.
// Время V.t считается в тиках от начала раунда, 64 тика = 1 секунда.
// floor: этаж, null = тот, где игрок who. who: за кем следим. near: камера едет за ним. zoom, cx, cy: колёсико и перетаскивание
const V = { R: null, m: null, player: "", t: 0, play: false, speed: 1, near: false, zoom: 1, cx: null, cy: null, who: 0, ask: 0, last: 0, round: 0, floor: null, base: null };
const ROUND = 115, FUSE = 40;            // секунд в раунде и на таймере бомбы. Сам взрыв в демке ещё на секунду позже
const TEAM = { me: "#ffffff", mate: "#338ced", foe: "#eb6263" };
const NADE = { smoke: ["#a9a9a9", "смок"], flash: ["#ffffff", "флешка"], he: ["#f0c541", "хае"], fire: ["#d9822b", "молотов"], decoy: ["#6f6f6f", "обманка"] };
const KIND = { "Smoke Grenade": "smoke", Flashbang: "flash", "High Explosive Grenade": "he", Molotov: "fire", "Incendiary Grenade": "fire", "Decoy Grenade": "decoy" };
const itemName = n => n === "Knife" ? "нож" : n === "C4 Explosive" ? "C4" : KIND[n] ? NADE[KIND[n]][1] : n;
const dollars = n => "$" + String(n).replace(/\B(?=(\d{3})+$)/g, "\u00a0");
// что у игрока с собой в момент t. null: матч разобран старой версией или игрок вышел
function gearAt(i, t) {
  const q = V.R.moves[i], now = a => { let r = null; for (const x of a || []) { if (x[0] > t) break; r = x; } return r; }, bag = now(q.bag), held = now(q.held);
  if (!bag) return null;
  const things = bag[5].map(x => V.R.items[x]);
  return { gun: held ? itemName(V.R.items[held[1]]) : "", money: bag[1], armor: bag[2], kit: !!bag[3], worth: bag[4], things, nades: things.map(x => KIND[x]).filter(Boolean).sort(), c4: things.includes("C4 Explosive") };
}
const teamOf = p => p.me ? "me" : p.mate ? "mate" : "foe";
const box = () => $("#replay");

// m = момент: { match, map, file, round, tick }. tick пустой: смотрим раунд с начала.
// list = список, из которого его открыли: тогда в окне есть «Следующий»
function openReplay(m, list) {
  if (!m) return;                         // второй быстрый клик по «Следующий», а список уже кончился
  V.list = list?.length > 1 ? list : null; V.at = V.list ? list.indexOf(m) : 0;
  if (m.tick) S.seen.add(m.match + ":" + m.tick);
  const shown = box().open && V.R;
  if (shown && V.play) setPlay(false);     // листаем очередь: прошлый раунд остаётся на экране, пока грузится следующий
  V.m = m; V.player = S.player; V.floor = null; V.near = false; V.zoom = 1; V.cx = V.cy = null; V.fresh = true;
  if (!shown) { V.R = null; box().replaceChildren(h("p", { class: "soft" }, "Загружаю…")); }
  if (!box().open) box().showModal();
  loadRound(m.round, m.tick);
}

async function loadRound(round, tick) {
  const ask = ++V.ask;
  V.round = round;
  if (V.play) setPlay(false);
  let R;
  let base = null;
  try { R = await json("/api/replay?" + new URLSearchParams({ id: V.m.match, player: V.player, round })); base = R.missing ? null : await loadBase(R.radar); } catch { R = null; }
  if (ask !== V.ask || !box().open) return;
  const close = h("button", { onclick: () => box().close() }, "Закрыть");
  if (!R || R.missing) {
    const why = R ? "Записи движений для этого матча пока нет. Она появится, когда программа пересчитает демку. Если файл демки удалён, скачай его заново." : "Не получилось загрузить раунд.";
    V.R = null;
    box().replaceChildren(h("h3", {}, `${mapName(V.m.map)}, раунд ${round}`), h("p", { class: "note" }, why), demoName(),
      h("div", { class: "row" }, !R && h("button", { onclick: () => loadRound(round, tick) }, "Ещё раз"), tick && commandButton(() => tick - 6 * 64), queue(), close));
    return;
  }
  R.round = round;
  R.cut = base?.cut ?? undefined;
  R.hero = R.players.findIndex(p => p.me);
  if (!V.R || V.fresh) V.who = R.hero;            // другой раунд того же матча: следим за тем же, порядок игроков не меняется
  V.R = R; V.fresh = false;
  V.t = tick ? Math.max(0, Math.min(R.length, tick - R.start) - 6 * 64) : 0;
  V.base = base;
  if (V.near && !here(V.who)) { loose(); V.zoom = 1; V.cx = V.cy = null; }      // следили за тем, кого в этом раунде уже нет
  build(close);
  setPlay(true);
}

const demoName = () => h("p", { class: "soft", style: "font-size:13px;margin:8px 0;overflow-wrap:anywhere" }, `Демка: ${V.m.file}`);

function commandButton(tick) {
  const text = "Команда для CS2";
  const b = h("button", { title: `Открой в CS2 демку ${V.m.file}, нажми ~ и вставь`, onclick: async () => {
    const cmd = `demo_gototick ${Math.max(0, Math.round(tick()))}`;
    try { await navigator.clipboard.writeText(cmd); b.textContent = "Скопировано"; } catch { b.textContent = cmd; }
    setTimeout(() => b.textContent = text, 2500);
  } }, text);
  return b;
}

// ---------- очередь ----------
const queue = () => V.list && h("span", { class: "queue" }, h("button", { disabled: !V.at, onclick: () => openReplay(V.list[V.at - 1], V.list) }, "Предыдущий"),
  h("span", { class: "soft" }, `${V.at + 1} из ${V.list.length}`), h("button", { disabled: V.at + 1 >= V.list.length, onclick: () => openReplay(V.list[V.at + 1], V.list) }, "Следующий"));

// ---------- окно ----------
function build(close) {
  const R = V.R, sec = t => `${Math.floor(t / 64 / 60)}:${String(Math.floor(t / 64) % 60).padStart(2, "0")}`;
  const nick = (i, bot) => i === null || i === undefined ? h("span", { class: "soft" }, bot ? "бот" : "сам") : h("span", { style: `color:${TEAM[teamOf(R.players[i])]}` }, R.players[i].name);
  const strip = h("div", { class: "rounds small" }, R.wins.map((won, i) => h("button", { class: (won ? "w" : "") + (i && R.sides[i] !== R.sides[i - 1] ? " half" : ""), "aria-current": i + 1 === R.round && "true", title: `Раунд ${i + 1} за ${R.sides[i]}, ${won ? "выиграли" : "проиграли"}`, onclick: () => loadRound(i + 1) }, i + 1)));
  const pick = (key, v, t) => { const b = h("button", { "aria-pressed": String(V[key] === v), onclick: () => { V[key] = V[key] === v ? null : v; pressed(); paint(); } }, t); V.ui.picks.push(() => b.setAttribute("aria-pressed", String(V[key] === v))); return b; };
  V.ui = { picks: [], sec };
  V.ui.canvas = h("canvas", { width: 1200, height: 1200, role: "img", "aria-label": "Раунд на карте, вид сверху" });
  camera(V.ui.canvas);
  V.ui.clock = h("b", {}); V.ui.left = h("span", {});
  V.ui.men = []; V.ui.sums = [];
  V.ui.ramp = V.base && heightKey();
  const man = i => {
    const p = R.players[i], bar = h("i", {}), hp = h("span", { class: "num" }), gun = h("span", { class: "gun" });
    const b = h("button", { class: "man", disabled: !here(i), title: here(i) ? "Следить за игроком" : "Вышел из игры", onclick: () => follow(i, !(V.near && V.who === i)) }, h("span", { class: "who", style: `color:${TEAM[teamOf(p)]}` }, p.name), gun, hp, h("span", { class: "hp" }, bar));
    V.ui.men.push({ i, b, bar, hp, gun, seen: "" });
    return b;
  };
  const team = mate => { const ids = R.players.map((_, i) => i).filter(i => (R.players[i].me || R.players[i].mate) === mate).sort((a, b) => (b === R.hero) - (a === R.hero)); const sum = h("div", { class: "sum" }); V.ui.sums.push(sum); return h("div", {}, R.items && sum, ids.map(man)); };
  const SPEEDS = [[1, "×1"], [2, "×2"], [.25, "×¼"], [.5, "×½"]], at = () => SPEEDS.findIndex(q => q[0] === V.speed);
  V.ui.speed = h("button", { style: "min-width:52px", title: "Скорость", onclick: () => { V.speed = SPEEDS[(at() + 1) % 4][0]; V.ui.speed.textContent = SPEEDS[at()][1]; } }, SPEEDS[at()][1]);
  V.ui.wide = h("button", { onclick: () => { wide(); V.ui.play.focus(); } }, "Вся карта");
  V.ui.play = h("button", { class: "main", style: "min-width:92px", onclick: () => setPlay(!V.play) });
  V.ui.time = h("span", { class: "soft" });
  V.ui.line = h("input", { type: "range", min: 0, max: R.length, step: 1, "aria-label": "Время раунда", oninput: e => seek(+e.target.value) });
  V.ui.kills = R.kills.map(k => h("button", { class: "kill", onclick: () => { seek(k.t - 3 * 64); setPlay(true); } },
    h("span", { class: "soft" }, sec(k.t) + " "), k.weapon === "planted_c4" ? h("span", { class: "soft" }, "бомба") : nick(k.attacker, k.bot), h("span", { class: "soft" }, ` → `), nick(k.victim), h("small", { class: "soft" }, k.weapon === "planted_c4" ? "" : ` ${k.weapon}${k.hs ? ", в голову" : ""}`)));
  const ours = i => i !== null && i !== undefined && (R.players[i].me || R.players[i].mate);
  const marks = [...R.kills.map(k => h("i", { class: k.victim === R.hero || k.attacker === R.hero ? "" : "low", style: `left:${100 * k.t / R.length}%;background:var(${ours(k.victim) ? "--badtext" : "--goodtext"})` })),
    ...R.bomb.filter(b => b[0] === "planted").map(b => h("i", { style: `left:${100 * b[1] / R.length}%;background:#f0c541` }))];
  box().replaceChildren(
    h("div", { class: "row", style: "margin-top:0;justify-content:space-between" },
      h("h3", {}, `${mapName(V.m.map)}, раунд ${R.round} за ${R.side}, счёт ${R.score[0]}:${R.score[1]}, `, h("span", { class: R.won ? "up" : "down" }, R.won ? "выиграли" : "проиграли")), h("span", { class: "row", style: "margin:0" }, queue(), close)),
    h("div", { class: "top" }, strip, h("div", { class: "clock" }, V.ui.clock, V.ui.left)),
    h("div", { class: "watch" },
      V.ui.canvas,
      h("div", {},
        h("div", { class: "line" }, V.ui.line, h("div", { class: "marks" }, marks)),
        h("div", { class: "row", style: "margin:6px 0 14px" }, V.ui.play, V.ui.speed, R.cut !== undefined && [pick("floor", false, "Верх"), pick("floor", true, "Низ")], V.ui.time, V.ui.wide),
        h("div", { class: "men" }, team(true), team(false)),
        h("div", { class: "kills" }, V.ui.kills.length ? V.ui.kills : h("p", { class: "soft" }, "В этом раунде никто не умер.")),
        h("details", { class: "help", open: V.more, ontoggle: e => { V.more = e.target.open; } }, h("summary", {}, "Вид карты и подсказки"),
          V.base?.valve && h("div", { class: "row", style: "margin:10px 0" }, styleButtons(() => paint())),
          h("div", { class: "legend" }, h("span", {}, h("i", { class: "key", style: "background:#fff;border-radius:50%" }), "ты"), h("span", {}, h("i", { class: "key", style: `background:${TEAM.mate};border-radius:50%` }), "свои"), h("span", {}, h("i", { class: "key", style: `background:${TEAM.foe};border-radius:50%` }), "враги"),
          ...["smoke", "flash", "he", "fire"].map(k => h("span", {}, h("i", { class: "key", style: `background:${NADE[k][0]}` }), NADE[k][1])), V.ui.ramp),
          h("p", {}, "Колёсико: приблизить, мышкой можно двигать карту. По клику на игрока в списке камера поедет за ним. «+3 м» у ника: он выше тебя (или того, за кем следишь), «−3 м»: ниже. При наведении там же видно гранаты, броню, деньги и киллы. Жёлтый квадрат на карте: бомба. Белая дуга на смоке: сколько ему ещё стоять. Пробел: пауза. Стрелки: на 2 секунды."), R.bots && h("p", { class: "soft", style: "font-size:13px;margin-top:8px" }, "В этом раунде вместо вышедшего играл бот. На карте его не видно: в демке нет его координат."), demoName(), commandButton(() => R.start + V.t)))));
  V.ui.play.focus({ preventScroll: true });
}

const pressed = () => V.ui.picks.forEach(f => f());
const here = i => V.R.moves[i].x.some(x => x !== null);      // вышел из игры: координат нет весь раунд
function loose() { V.near = false; V.who = V.R.hero; }        // камера никого не держит: этаж и «+3 м» снова считаем от тебя
function follow(i, on) { V.who = on ? i : V.R.hero; V.near = on; V.zoom = on ? Math.max(V.zoom, 2.4) : 1; V.cx = V.cy = null; pressed(); paint(); }
function wide() { loose(); V.zoom = 1; V.cx = V.cy = null; pressed(); paint(); }

// что видно: середина и сколько точек холста в одной единице карты
function view(me) {
  const [x0, y0, x1, y1] = V.base ? V.base.box : [-2000, -2000, 2000, 2000], k = 1140 / Math.max(x1 - x0, y1 - y0) * V.zoom;
  return V.near && me ? { cx: me.x, cy: me.y, k } : { cx: V.cx ?? (x0 + x1) / 2, cy: V.cy ?? (y0 + y1) / 2, k };
}
function camera(cv) {
  const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * 1200 / r.width - 600, (e.clientY - r.top) * 1200 / r.height - 600]; };
  const now = () => view(placeAt(V.who, V.t));
  let from = null;                       // где взялись за карту
  const hold = (x, y) => { const [x0, y0, x1, y1] = V.base.box; V.cx = Math.max(x0, Math.min(x1, x)); V.cy = Math.max(y0, Math.min(y1, y)); };     // карту нельзя увезти из окна
  cv.addEventListener("wheel", e => {
    if (!V.base || V.zoom === 1 && e.deltaY >= 0) return;       // отдалять некуда: пусть крутится само окно
    e.preventDefault();
    const q = now(), [a, b] = at(e), zoom = Math.max(1, Math.min(8, V.zoom * Math.exp(-e.deltaY * (e.deltaMode ? .05 : .0015)))), k = q.k * zoom / V.zoom;
    V.zoom = zoom;
    if (zoom === 1) { loose(); V.cx = V.cy = null; pressed(); }
    else if (!V.near) hold(q.cx + a / q.k - a / k, q.cy - b / q.k + b / k);       // место под мышкой остаётся под мышкой
    if (from) from = zoom === 1 ? null : { p: [a, b], q: now() };
    paint();
  }, { passive: false });
  cv.onpointerdown = e => { if (e.button || !V.base || V.zoom === 1) return; from = { p: at(e), q: now() }; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = e => {
    if (!from) return;
    const [a, b] = at(e), { p, q } = from;
    if (V.near && Math.hypot(a - p[0], b - p[1]) < 8) return;
    if (V.near) { loose(); pressed(); }
    hold(q.cx - (a - p[0]) / q.k, q.cy + (b - p[1]) / q.k);
    paint();
  };
  cv.onpointerup = cv.onpointercancel = () => { from = null; };
}

function setPlay(on) {
  if (on && V.t >= V.R.length) V.t = 0;
  V.play = on;
  V.ui.play.textContent = on ? "Пауза" : "Играть";
  V.last = performance.now();
  if (on) requestAnimationFrame(tickOn); else paint();
}
function seek(t) { V.t = Math.max(0, Math.min(V.R.length, t)); paint(); }

let running = false;                     // чтобы два нажатия подряд не запустили два хода времени
function tickOn(now) {
  if (running) return;
  running = true;
  const step = now => {
    if (!V.play || !box().open) { running = false; return; }
    V.t += Math.max(0, Math.min(250, now - V.last)) / 1000 * 64 * V.speed;
    V.last = now;
    if (V.t >= V.R.length) { V.t = V.R.length; running = false; setPlay(false); return; }
    paint();
    requestAnimationFrame(step);
  };
  step(now);
}

// ---------- рисование ----------
// где игрок p в момент t. dead: показываем последнее место, где он был жив
function placeAt(p, t) {
  const q = V.R.moves[p], n = q.x.length, i = Math.min(n - 1, Math.floor(t / V.R.step)), f = Math.min(1, t / V.R.step - i), j = Math.min(n - 1, i + 1);
  if (q.x[i] === null) {
    let k = i; while (k >= 0 && q.x[k] === null) k--;
    return k < 0 ? null : { x: q.x[k], y: q.y[k], z: q.z[k], dead: true };
  }
  const mix = a => a[j] === null ? a[i] : a[i] + (a[j] - a[i]) * f;
  const turn = q.a[j] === null ? 0 : ((q.a[j] - q.a[i] + 540) % 360 - 180) * f;
  return { x: mix(q.x), y: mix(q.y), z: mix(q.z), a: q.a[i] + turn, hp: q.hp[i] };
}

function paint() {
  const { R, t, base: B, ui } = V, c = ui.canvas.getContext("2d"), all = R.players.map((_, i) => placeAt(i, t)), me = all[V.who];
  const { cx, cy, k } = view(me);
  const X = x => 600 + (x - cx) * k, Y = y => 600 - (y - cy) * k;
  const low = R.cut !== undefined && (V.floor ?? (!!me && me.z < R.cut)), same = z => R.cut === undefined || z === null || (z < R.cut) === low;      // этаж тот же, что у тебя
  const ring = (x, y, r, fill, line, w = 3) => { c.beginPath(); c.arc(x, y, r, 0, 7); if (fill) { c.fillStyle = fill; c.fill(); } if (line) { c.strokeStyle = line; c.lineWidth = w; c.stroke(); } };
  c.globalAlpha = 1;
  c.clearRect(0, 0, 1200, 1200);
  if (B) { drawBase(c, B, low, X, Y, k); setKey(ui.ramp, B, low); }

  for (const [kind, from, to, x, y, z] of R.things) {
    if (t < from || t >= to) continue;
    c.globalAlpha = same(z) ? 1 : .3;
    if (kind === "smoke") {
      const end = to >= R.length ? Math.max(to, from + 22 * 64) : to;      // запись кончилась раньше смока
      ring(X(x), Y(y), 144 * k, "#9a9a9ab0");
      c.beginPath(); c.arc(X(x), Y(y), 144 * k - 3, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * (end - t) / (end - from)); c.strokeStyle = "#e4e4e4"; c.lineWidth = 4; c.stroke();     // сколько ещё простоит
    }
    else if (kind === "fire") ring(X(x), Y(y), 130 * k, "#d9822b77", "#d9822b");
    else ring(X(x), Y(y), 20 + 60 * (t - from) / (to - from), null, kind === "flash" ? "#ffffff" : "#f0c541", 5);
  }
  for (const [kind, from, , end, xs, ys, zs] of R.fly || []) {      // полёт гранаты: след и сама граната, после падения след гаснет за секунду
    const age = (t - from) / R.step, done = t >= end, fade = done ? 1 - (t - end) / 64 : 1;
    if (age < 0 || fade <= 0) continue;
    const n = Math.min(xs.length - 1, Math.floor(age)), f = done ? 0 : Math.min(1, age - n), at = done ? xs.length - 1 : n, j = Math.min(xs.length - 1, at + 1);
    const hx = X(xs[at] + (xs[j] - xs[at]) * f), hy = Y(ys[at] + (ys[j] - ys[at]) * f);
    c.globalAlpha = (same(zs[at]) ? .8 : .3) * fade; c.strokeStyle = NADE[kind][0]; c.lineWidth = 3; c.lineJoin = "round";
    c.beginPath(); for (let i = 0; i <= at; i++) c.lineTo(X(xs[i]), Y(ys[i])); c.lineTo(hx, hy); c.stroke();
    if (!done) { c.globalAlpha = same(zs[at]) ? 1 : .4; ring(hx, hy, 8, NADE[kind][0], "#0b0b0b", 3); }
  }
  const cross = q => {
    if (t < q.t) return;
    const a = X(q.pos[0]), b = Y(q.pos[1]), r = 11, by = q.attacker === null || q.attacker === undefined ? null : placeAt(q.attacker, q.t);
    c.globalAlpha = same(q.pos[2]) ? .75 : .25;
    c.strokeStyle = TEAM[teamOf(R.players[q.victim])]; c.lineWidth = 5;
    c.beginPath(); c.moveTo(a - r, b - r); c.lineTo(a + r, b + r); c.moveTo(a + r, b - r); c.lineTo(a - r, b + r); c.stroke();
    if (by && !by.dead && t - q.t < 96) { c.lineWidth = 3; c.setLineDash([10, 8]); c.strokeStyle = TEAM[teamOf(R.players[q.attacker])]; c.beginPath(); c.moveTo(X(by.x), Y(by.y)); c.lineTo(a, b); c.stroke(); c.setLineDash([]); }
  };
  R.kills.filter(q => q.victim !== R.hero).forEach(cross);
  const bomb = R.bomb.filter(q => q[1] <= t && q[2] !== null).pop();
  if (bomb) {
    c.globalAlpha = 1; c.font = "bold 24px Segoe UI, sans-serif"; c.textAlign = "center";
    const spot = R.bomb[0][2] === null ? bomb : R.bomb[0], word = { planted: "C4", defused: "разминировали", exploded: "взорвалась" }[bomb[0]];
    c.fillStyle = bomb[0] === "defused" ? "#53c556" : "#f0c541"; c.fillRect(X(spot[2]) - 9, Y(spot[3]) - 9, 18, 18); c.fillText(word, X(spot[2]), Y(spot[3]) + 34);
  }
  const gear = R.players.map((_, i) => gearAt(i, t));
  const lies = !bomb && !gear.some((g, i) => g?.c4 && all[i] && !all[i].dead) && (R.lost || []).filter(q => q[0] <= t && t < q[1] && q[2] !== null).pop();
  if (lies) {                                                     // бомба лежит на земле
    const [, , x, y, z] = lies;
    c.globalAlpha = same(z) ? 1 : .4; c.font = "bold 20px Segoe UI, sans-serif"; c.textAlign = "center"; c.fillStyle = "#f0c541"; c.fillRect(X(x) - 8, Y(y) - 8, 16, 16);
    c.lineWidth = 5; c.strokeStyle = "#0b0b0b"; c.strokeText("C4", X(x), Y(y) + 28); c.fillText("C4", X(x), Y(y) + 28);
  }
  c.strokeStyle = "#ffe08a"; c.lineWidth = 3;
  for (const [from, p] of R.shots) {
    const q = all[p];
    if (t < from || t - from > 7 || !q || q.dead) continue;
    const a = -q.a * Math.PI / 180;
    c.globalAlpha = .9; c.beginPath(); c.moveTo(X(q.x) + 18 * Math.cos(a), Y(q.y) + 18 * Math.sin(a)); c.lineTo(X(q.x) + 110 * Math.cos(a), Y(q.y) + 110 * Math.sin(a)); c.stroke();
  }
  c.font = "24px Segoe UI, sans-serif"; c.textAlign = "center";
  const order = R.players.map((_, i) => i).sort((a, b) => (a === R.hero) - (b === R.hero));     // тебя рисуем поверх всех
  for (const i of order) {
    const q = all[i], team = teamOf(R.players[i]), col = TEAM[team];
    if (!q || q.dead) continue;
    const x = X(q.x), y = Y(q.y), a = -q.a * Math.PI / 180, r = team === "me" ? 15 : 13;
    c.globalAlpha = same(q.z) ? .3 : .1; c.fillStyle = col; c.beginPath(); c.moveTo(x, y); c.arc(x, y, 62, a - .45, a + .45); c.fill();     // куда смотрит
    c.globalAlpha = same(q.z) ? 1 : .35;
    ring(x, y, r, col, "#0b0b0b", 4);
    if (q.hp < 100) {                                             // целый: полоска не нужна
      c.fillStyle = "#0b0b0b"; c.fillRect(x - 19, y + r + 5, 38, 7);
      c.fillStyle = q.hp > 50 ? "#53c556" : q.hp > 20 ? "#f0c541" : "#eb6263"; c.fillRect(x - 18, y + r + 6, 36 * q.hp / 100, 5);
    }
    c.lineWidth = 5; c.strokeStyle = "#0b0b0b"; 
    const up = me && !me.dead && i !== V.who ? (q.z - me.z) * .0254 : 0, name = R.players[i].name + (Math.abs(up) >= 3 ? ` ${up > 0 ? "+" : "−"}${Math.round(Math.abs(up))} м` : "");
    c.strokeText(name, x, y - r - 9); c.fillStyle = col; c.fillText(name, x, y - r - 9);
    if (gear[i]?.c4) { c.fillStyle = "#f0c541"; c.fillRect(x + r + 3, y - 6, 12, 12); }       // несёт бомбу
    if (gear[i]?.gun && V.zoom >= 2) { c.font = "19px Segoe UI, sans-serif"; c.strokeText(gear[i].gun, x, y + r + 32); c.fillStyle = "#d6d6d6"; c.fillText(gear[i].gun, x, y + r + 32); c.font = "24px Segoe UI, sans-serif"; }
  }
  R.kills.filter(q => q.victim === R.hero).forEach(cross);       // твоя смерть видна, даже если на ней стоит убийца
  c.globalAlpha = 1;
  ui.line.value = t;
  ui.time.textContent = `${ui.sec(t)} из ${ui.sec(R.length)}`;
  const plant = R.bomb.find(q => q[0] === "planted"), over = t >= R.end, left = plant && t >= plant[1] ? FUSE - (t - plant[1]) / 64 : ROUND - t / 64;
  ui.clock.textContent = over ? "Конец" : ui.sec(Math.max(0, Math.ceil(left)) * 64);
  ui.clock.style.color = !over && plant && t >= plant[1] ? "#f0c541" : "";
  ui.wide.hidden = V.zoom === 1 && !V.near;
  const alive = [0, 0], team = [0, 1].map(() => ({ worth: 0, money: 0 }));
  for (const man of ui.men) {
    const { i, b, bar, hp } = man;
    const q = all[i], on = !!q && !q.dead, n = R.kills.filter(x => x.attacker === i && x.t <= t && (R.players[x.victim].me || R.players[x.victim].mate) !== (R.players[i].me || R.players[i].mate)).length;
    alive[R.players[i].me || R.players[i].mate ? 0 : 1] += on;
    b.classList.toggle("dead", !on); b.setAttribute("aria-pressed", String(V.near && V.who === i));
    hp.textContent = on ? q.hp : "";
    bar.style.width = (on ? Math.min(100, q.hp) : 0) + "%"; bar.style.background = on && q.hp > 50 ? "#53c556" : on && q.hp > 20 ? "#f0c541" : "#eb6263";
    if (!R.items) continue;
    const g = gear[i], T = team[R.players[i].me || R.players[i].mate ? 0 : 1], key = g ? `${on}|${n}|${g.gun}|${g.money}|${g.armor}|${g.kit}|${g.things}` : "";
    if (g) T.money += g.money;
    if (g && on) T.worth += g.worth;
    if (key === man.seen) continue;                             // меняем строку, только когда что-то поменялось
    man.seen = key;
    man.gun.textContent = g && on ? g.gun : "";
    b.title = !here(i) ? "Вышел из игры" : !g || !on ? "Следить за игроком" : [g.things.filter(x => x !== "Knife").map(itemName).join(", "), ["без брони", "броня без шлема", "броня и шлем"][g.armor], g.kit && "щипцы", `деньги ${dollars(g.money)}`, n && `убил ${n}`].filter(Boolean).join("\n");
  }
  if (R.items) team.forEach((T, n) => { ui.sums[n].textContent = `Вещи ${dollars(T.worth)}, деньги ${dollars(T.money)}`; });
  const gone = [0, 0];                    // бота вместо вышедшего не видно, и жив ли он, демка не говорит
  if (R.bots) for (const { i } of ui.men) gone[R.players[i].me || R.players[i].mate ? 0 : 1] += !here(i);
  ui.left.textContent = alive.map((n, i) => n + (gone[i] ? " + бот" : "")).join(" на ");
  ui.canvas.style.touchAction = V.zoom === 1 ? "pan-y" : "none";
  ui.kills.forEach((b, i) => b.classList.toggle("past", R.kills[i].t <= t));
}

box().onclose = () => { V.play = false; V.ask++; document.querySelectorAll("[data-shot]").forEach(b => b.classList.toggle("seen", S.seen.has(b.dataset.shot))); };
box().onmousedown = e => {                                            // нажал мимо окна. Второй щелчок двойного не считаем
  const r = box().getBoundingClientRect();
  if (e.target === box() && e.detail < 2 && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box().close();
};
box().onclick = e => { if (e.detail && e.target.closest("button") && V.ui && box().contains(V.ui.play)) V.ui.play.focus(); };      // после мыши пробел снова ставит паузу
box().onkeydown = e => {
  if (!V.R || !V.ui || !box().contains(V.ui.canvas)) return;
  if (e.key === " " && (e.target === V.ui.play || e.target.tagName !== "BUTTON")) { e.preventDefault(); if (!e.repeat) setPlay(!V.play); }
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); seek(V.t + (e.key === "ArrowLeft" ? -128 : 128)); }
};
