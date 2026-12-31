// Просмотр раунда на карте. Движения приходят из /api/replay: 8 точек в секунду, между ними двигаем плавно.
// Время V.t считается в тиках от начала раунда, 64 тика = 1 секунда.
const V = { R: null, m: null, player: "", t: 0, play: false, speed: 1, near: false, ask: 0, last: 0, round: 0, floor: null, ground: {} };      // floor: этаж, null = тот, где ты
const TEAM = { me: "#ffffff", mate: "#338ced", foe: "#eb6263" };
const teamOf = p => p.me ? "me" : p.mate ? "mate" : "foe";
const box = () => $("#replay");

// m = момент: { match, map, file, round, tick }. tick пустой: смотрим раунд с начала
function openReplay(m) {
  V.m = m; V.player = S.player; V.floor = null;
  box().replaceChildren(h("p", { class: "soft" }, "Загружаю…"));
  if (!box().open) box().showModal();
  loadRound(m.round, m.tick);
}

async function loadRound(round, tick) {
  const ask = ++V.ask;
  V.round = round;
  if (V.play) setPlay(false);
  let R;
  try { R = await json("/api/replay?" + new URLSearchParams({ id: V.m.match, player: V.player, round })); } catch { R = null; }
  if (ask !== V.ask || !box().open) return;
  const close = h("button", { onclick: () => box().close() }, "Закрыть");
  if (!R || R.missing) {
    const why = R ? "Записи движений для этого матча пока нет. Она появится, когда программа пересчитает демку. Если файл демки удалён, скачай его заново." : "Не получилось загрузить раунд.";
    box().replaceChildren(h("h3", {}, `${mapName(V.m.map)}, раунд ${round}`), h("p", { class: "note" }, why), demoName(),
      h("div", { class: "row" }, !R && h("button", { onclick: () => loadRound(round, tick) }, "Ещё раз"), tick && commandButton(() => tick - 6 * 64), close));
    return;
  }
  R.round = round;
  R.cut = FLOOR[V.m.map];
  R.hero = R.players.findIndex(p => p.me);
  V.R = R;
  V.t = tick ? Math.max(0, Math.min(R.length, tick - R.start) - 6 * 64) : 0;
  V.ground = ground(R);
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

// ---------- окно ----------
function build(close) {
  const R = V.R, sec = t => `${Math.floor(t / 64 / 60)}:${String(Math.floor(t / 64) % 60).padStart(2, "0")}`;
  const nick = (i, bot) => i === null || i === undefined ? h("span", { class: "soft" }, bot ? "бот" : "сам") : h("span", { style: `color:${TEAM[teamOf(R.players[i])]}` }, R.players[i].name);
  const turn = (d, t) => h("button", { disabled: !(R.round + d >= 1 && R.round + d <= R.rounds), onclick: () => { const n = V.round + d; if (n >= 1 && n <= R.rounds) loadRound(n); } }, t);
  const pick = (key, v, t) => { const b = h("button", { "aria-pressed": String(V[key] === v), onclick: () => { V[key] = key === "near" ? !V.near : key === "floor" && V.floor === v ? null : v; V.ui.picks.forEach(f => f()); paint(); } }, t); V.ui.picks.push(() => b.setAttribute("aria-pressed", String(V[key] === v))); return b; };
  V.ui = { picks: [], sec };
  V.ui.canvas = h("canvas", { width: 1200, height: 1200, role: "img", "aria-label": "Раунд на карте, вид сверху" });
  V.ui.play = h("button", { class: "main", style: "min-width:92px", onclick: () => setPlay(!V.play) });
  V.ui.time = h("span", { class: "soft" });
  V.ui.line = h("input", { type: "range", min: 0, max: R.length, step: 1, "aria-label": "Время раунда", oninput: e => seek(+e.target.value) });
  V.ui.kills = R.kills.map(k => h("button", { class: "kill", onclick: () => { seek(k.t - 3 * 64); setPlay(true); } },
    h("span", { class: "soft" }, sec(k.t) + " "), k.weapon === "planted_c4" ? h("span", { class: "soft" }, "бомба") : nick(k.attacker, k.bot), h("span", { class: "soft" }, ` → `), nick(k.victim), h("small", { class: "soft" }, k.weapon === "planted_c4" ? "" : ` ${k.weapon}${k.hs ? ", в голову" : ""}`)));
  const marks = R.kills.filter(k => k.victim === R.hero || k.attacker === R.hero)
    .map(k => h("i", { style: `left:${100 * k.t / R.length}%;background:var(${k.victim === R.hero ? "--badtext" : "--goodtext"})` }));
  box().replaceChildren(
    h("div", { class: "row", style: "margin-top:0;justify-content:space-between" },
      h("h3", {}, `${mapName(V.m.map)}, раунд ${R.round} за ${R.side}, счёт ${R.score[0]}:${R.score[1]}, `, h("span", { class: R.won ? "up" : "down" }, R.won ? "выиграли" : "проиграли")), close),
    h("div", { class: "watch" },
      V.ui.canvas,
      h("div", {},
        h("div", { class: "line" }, V.ui.line, h("div", { class: "marks" }, marks)),
        h("div", { class: "row", style: "margin:6px 0" }, V.ui.play, h("button", { onclick: () => seek(V.t - 5 * 64) }, "−5 с"), h("button", { onclick: () => seek(V.t + 5 * 64) }, "+5 с"), V.ui.time),
        h("div", { class: "row", style: "margin:6px 0" }, pick("speed", .25, "×¼"), pick("speed", .5, "×½"), pick("speed", 1, "×1"), pick("speed", 2, "×2"), pick("near", true, "Ближе"), R.cut !== undefined && [pick("floor", false, "Верх"), pick("floor", true, "Низ")]),
        h("div", { class: "row", style: "margin:6px 0 12px" }, turn(-1, "← Раунд"), turn(1, "Раунд →"), commandButton(() => R.start + V.t)),
        h("div", { class: "kills" }, V.ui.kills.length ? V.ui.kills : h("p", { class: "soft" }, "В этом раунде никто не умер.")),
        h("div", { class: "legend" }, h("span", {}, h("i", { class: "key", style: "background:#fff" }), "ты"), h("span", {}, h("i", { class: "key", style: `background:${TEAM.mate}` }), "свои"), h("span", {}, h("i", { class: "key", style: `background:${TEAM.foe}` }), "враги"),
          h("span", {}, h("i", { class: "key", style: "background:#8d8d8d" }), "смок"), h("span", {}, h("i", { class: "key", style: "background:#d9822b" }), "огонь")),
        h("p", { class: "soft", style: "font-size:13px;margin-top:8px" }, "Пробел: пауза. Стрелки: на 2 секунды."), R.bots && h("p", { class: "soft", style: "font-size:13px;margin-top:8px" }, "В этом раунде вместо вышедшего играл бот. На карте его не видно: в демке нет его координат."), demoName())));
  V.ui.play.focus();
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
const CELL = 48, PX = 4;                 // клетка карты 48 единиц = 4 пикселя заготовки
function ground(R) {
  const xs = R.cells.map(c => c[0]), ys = R.cells.map(c => c[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs) + 1, y0 = Math.min(...ys), y1 = Math.max(...ys) + 1, G = { x0, x1, y0, y1 };
  for (const low of R.cut === undefined ? [false] : [false, true]) {
    const cv = h("canvas", { width: (x1 - x0) * PX, height: (y1 - y0) * PX }), c = cv.getContext("2d");
    c.fillStyle = "#343434";
    for (const [a, b, z] of R.cells) if (R.cut === undefined || (z * 64 < R.cut) === low) c.fillRect((a - x0) * PX, (y1 - b - 1) * PX, PX, PX);
    G[low] = cv;
  }
  return G;
}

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
  const { R, t, ground: G, ui } = V, c = ui.canvas.getContext("2d"), all = R.players.map((_, i) => placeAt(i, t)), me = all[R.hero];
  const fit = 1120 / Math.max(G.x1 - G.x0, G.y1 - G.y0) / CELL, k = V.near ? fit * 2.4 : fit;
  const cx = V.near && me ? me.x : (G.x0 + G.x1) / 2 * CELL, cy = V.near && me ? me.y : (G.y0 + G.y1) / 2 * CELL;
  const X = x => 600 + (x - cx) * k, Y = y => 600 - (y - cy) * k;
  const low = R.cut !== undefined && (V.floor ?? (!!me && me.z < R.cut)), same = z => R.cut === undefined || z === null || (z < R.cut) === low;      // этаж тот же, что у тебя
  const ring = (x, y, r, fill, line, w = 3) => { c.beginPath(); c.arc(x, y, r, 0, 7); if (fill) { c.fillStyle = fill; c.fill(); } if (line) { c.strokeStyle = line; c.lineWidth = w; c.stroke(); } };
  c.globalAlpha = 1;
  c.clearRect(0, 0, 1200, 1200);
  c.imageSmoothingEnabled = false;
  c.drawImage(G[low], X(G.x0 * CELL), Y(G.y1 * CELL), (G.x1 - G.x0) * CELL * k, (G.y1 - G.y0) * CELL * k);

  for (const [kind, from, to, x, y, z] of R.things) {
    if (t < from || t >= to) continue;
    c.globalAlpha = same(z) ? 1 : .3;
    if (kind === "smoke") ring(X(x), Y(y), 144 * k, "#8d8d8dcc");
    else if (kind === "fire") ring(X(x), Y(y), 130 * k, "#d9822b77", "#d9822b");
    else ring(X(x), Y(y), 20 + 60 * (t - from) / (to - from), null, kind === "flash" ? "#ffffff" : "#f0c541", 5);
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
    c.fillStyle = "#0b0b0b"; c.fillRect(x - 19, y + r + 5, 38, 7);
    c.fillStyle = q.hp > 50 ? "#53c556" : q.hp > 20 ? "#f0c541" : "#eb6263"; c.fillRect(x - 18, y + r + 6, 36 * Math.min(100, q.hp) / 100, 5);
    c.lineWidth = 5; c.strokeStyle = "#0b0b0b"; c.strokeText(R.players[i].name, x, y - r - 9); c.fillStyle = col; c.fillText(R.players[i].name, x, y - r - 9);
  }
  R.kills.filter(q => q.victim === R.hero).forEach(cross);       // твоя смерть видна, даже если на ней стоит убийца
  c.globalAlpha = 1;
  ui.line.value = t;
  ui.time.textContent = `${ui.sec(t)} из ${ui.sec(R.length)}`;
  ui.kills.forEach((b, i) => b.classList.toggle("past", R.kills[i].t <= t));
}

box().onclose = () => { V.play = false; V.ask++; };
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
