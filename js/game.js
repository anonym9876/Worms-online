const WIDTH = 1000;
const HEIGHT = 600;
const GRAVITY = 240;
const MAX_TURNS = 30;
const TURN_ORDER = [0, 2, 1, 3];
const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d", { alpha: false });
const terrainCanvas = document.createElement("canvas");
terrainCanvas.width = WIDTH;
terrainCanvas.height = HEIGHT;
const terrainCtx = terrainCanvas.getContext("2d", { willReadFrequently: true });
let terrainSurface = new Uint16Array(WIDTH);

const teams = [
  { name: "Sunny Side", color: "#ff886d", dark: "#b84d43", worms: ["Pip", "Marmalade"] },
  { name: "Moon Beans", color: "#70c4e7", dark: "#397c9b", worms: ["Noodle", "Pickle"] }
];
let worms = [];
let current = 0;
let shot = null;
let turn = 0;
let gameOver = false;
let wind = 8;
let lastFrame = 0;
let aim = -0.75;
let power = 0.72;
let moving = 0;
let aimDirection = 0;
let celebration = 0;
let craters = [];
let multiplayer = null;
let peer = null;
let connection = null;
let localTeam = 0;
let isGuest = false;
let remoteAction = false;
const remoteControls = new Set();
let lastSnapshot = 0;

const ui = {
  round: document.querySelector("#round"),
  wind: document.querySelector("#wind"),
  phase: document.querySelector("#phase"),
  status: document.querySelector("#status"),
  power: document.querySelector("#power-label"),
  powerFill: document.querySelector("#power-fill"),
  fire: document.querySelector("#fire"),
  result: document.querySelector("#result"),
  resultTitle: document.querySelector("#result-title"),
  resultCopy: document.querySelector("#result-copy"),
  matchMode: document.querySelector("#match-mode"),
  multiplayer: document.querySelector("#multiplayer"),
  dialog: document.querySelector("#multiplayer-dialog"),
  lobbyMenu: document.querySelector("#lobby-menu"),
  lobbyStatus: document.querySelector("#lobby-status"),
  lobbyStatusText: document.querySelector("#lobby-status-text"),
  roomCode: document.querySelector("#room-code"),
  copyRoom: document.querySelector("#copy-room")
};

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function makeTerrain() {
  const image = terrainCtx.createImageData(WIDTH, HEIGHT);
  const heights = new Float32Array(WIDTH);
  for (let x = 0; x < WIDTH; x++) {
    heights[x] = 356 + Math.sin(x * 0.009) * 47 + Math.sin(x * 0.024 + 2.2) * 25
      + Math.sin(x * 0.051 + 0.8) * 9 + Math.sin(x * 0.14) * 3;
  }
  for (let y = 0; y < HEIGHT; y++) {
    for (let x = 0; x < WIDTH; x++) {
      const offset = (y * WIDTH + x) * 4;
      if (y >= heights[x]) {
        const depth = y - heights[x];
        const grain = Math.sin(x * 1.7 + y * 0.91) * 4 + Math.sin(x * 0.28 + y * 0.41) * 3;
        if (depth < 8) {
          image.data[offset] = 91 + grain; image.data[offset + 1] = 151 + grain; image.data[offset + 2] = 76 + grain;
        } else if (depth < 20) {
          image.data[offset] = 115 + grain; image.data[offset + 1] = 105 + grain; image.data[offset + 2] = 66 + grain;
        } else {
          image.data[offset] = 135 + grain; image.data[offset + 1] = 99 + grain; image.data[offset + 2] = 63 + grain;
        }
        image.data[offset + 3] = 255;
      }
    }
  }
  terrainCtx.putImageData(image, 0, 0);
  for (let x = 0; x < WIDTH; x++) terrainSurface[x] = Math.max(0, Math.min(HEIGHT - 1, Math.ceil(heights[x])));
}

function surfaceY(x) {
  const px = Math.max(0, Math.min(WIDTH - 1, Math.round(x)));
  return terrainSurface[px] < HEIGHT ? terrainSurface[px] : HEIGHT - 20;
}

function newMatch() {
  makeTerrain();
  craters = [];
  localTeam = 0;
  moving = 0;
  aimDirection = 0;
  remoteAction = false;
  remoteControls.clear();
  worms = [
    { team: 0, name: "Pip", x: 180, hp: 100, angle: -0.72, alive: true, phase: 0 },
    { team: 0, name: "Marmalade", x: 278, hp: 100, angle: -0.8, alive: true, phase: 0 },
    { team: 1, name: "Noodle", x: 725, hp: 100, angle: Math.PI - 0.76, alive: true, phase: 0 },
    { team: 1, name: "Pickle", x: 817, hp: 100, angle: Math.PI - 0.83, alive: true, phase: 0 }
  ];
  worms.forEach((worm) => { worm.y = surfaceY(worm.x) - 13; });
  current = 0;
  shot = null;
  turn = 0;
  gameOver = false;
  wind = Math.round(randomBetween(-12, 12));
  aim = worms[current].angle;
  celebration = 0;
  ui.result.hidden = true;
  setStatus("TAKE YOUR SHOT");
  updateHud();
}

function setStatus(text) {
  ui.status.textContent = text;
}

function updateHud() {
  ui.round.textContent = String(Math.floor(turn / TURN_ORDER.length) + 1).padStart(2, "0");
  ui.wind.textContent = `${wind < 0 ? "←" : "→"} ${String(Math.abs(wind)).padStart(2, "0")}`;
  const activeTeam = worms[current]?.team ?? 0;
  const isPlayersTurn = !multiplayer || activeTeam === localTeam;
  ui.phase.textContent = shot ? "PROJECTILE IN FLIGHT" : multiplayer
    ? (isPlayersTurn ? "YOUR TURN" : "FRIEND'S TURN")
    : `${teams[activeTeam].name.toUpperCase()} TURN`;
  ui.fire.disabled = !canLocalAct();
  ui.power.textContent = `${Math.round(power * 100)}%`;
  ui.powerFill.style.width = `${Math.round(power * 100)}%`;
  for (let team = 0; team < 2; team++) {
    const active = team === activeTeam && !gameOver;
    const teamTurn = document.querySelector(`#team-turn-${team}`);
    teamTurn.textContent = active
      ? (!multiplayer || team === localTeam ? "YOUR TURN" : "FRIEND'S TURN")
      : "RIVALS";
    document.querySelector(`#team-card-${team}`).classList.toggle("is-current", active);
    const list = document.querySelector(`#team-${team}`);
    list.replaceChildren(...worms.filter(worm => worm.team === team).map(worm => {
      const row = document.createElement("div");
      row.className = `worm-row${worm.alive ? "" : " is-out"}${worm === worms[current] && !gameOver ? " is-active" : ""}`;
      const name = document.createElement("span");
      name.className = "worm-name";
      name.textContent = worm.name;
      const track = document.createElement("span");
      track.className = "health-track";
      const bar = document.createElement("span");
      bar.style.width = `${worm.hp}%`;
      track.append(bar);
      const health = document.createElement("span");
      health.className = "health-value";
      health.textContent = `${worm.hp}`;
      row.append(name, track, health);
      return row;
    }));
  }
  document.querySelectorAll("[data-power]").forEach(button => { button.disabled = !canLocalAct(); });
}

function activeWorm() {
  return worms[current];
}

function canAct() {
  return !gameOver && !shot && activeWorm()?.alive;
}

function canLocalAct() {
  return canAct() && (!multiplayer || activeWorm()?.team === localTeam
    || (multiplayer === "host" && activeWorm()?.team === 1 && (remoteAction || remoteControls.size > 0)));
}

function sendAction(action, data = {}) {
  if (connection?.open) connection.send({ type: "action", action, ...data });
}

function fire() {
  if (!canLocalAct()) return;
  if (isGuest) {
    sendAction("fire");
    return;
  }
  const worm = activeWorm();
  const muzzleX = worm.x + Math.cos(aim) * 19;
  const muzzleY = worm.y - 5 + Math.sin(aim) * 19;
  const speed = 245 + power * 365;
  shot = {
    x: muzzleX, y: muzzleY,
    vx: Math.cos(aim) * speed,
    vy: Math.sin(aim) * speed,
    life: 0,
    color: worm.team === 0 ? "#ffc264" : "#b2f3ff"
  };
  setStatus("HERE COMES THE BOOM!");
  updateHud();
}

function adjustPower(amount) {
  if (!canLocalAct()) return;
  if (isGuest) {
    sendAction("power", { amount });
    return;
  }
  power = Math.max(0.35, Math.min(1, Math.round((power + amount) * 100) / 100));
  updateHud();
}

function explode(x, y) {
  const radius = 62;
  craters.push({ x, y, radius });
  const bounds = terrainCtx.getImageData(
    Math.max(0, Math.floor(x - radius)), Math.max(0, Math.floor(y - radius)),
    Math.min(WIDTH, Math.ceil(x + radius)) - Math.max(0, Math.floor(x - radius)),
    Math.min(HEIGHT, Math.ceil(y + radius)) - Math.max(0, Math.floor(y - radius))
  );
  const left = Math.max(0, Math.floor(x - radius));
  const top = Math.max(0, Math.floor(y - radius));
  for (let py = 0; py < bounds.height; py++) {
    for (let px = 0; px < bounds.width; px++) {
      const worldX = left + px;
      const worldY = top + py;
      if ((worldX - x) ** 2 + (worldY - y) ** 2 < radius ** 2) {
        const offset = (py * bounds.width + px) * 4;
        bounds.data[offset + 3] = 0;
      }
    }
  }
  terrainCtx.putImageData(bounds, left, top);
  for (let px = 0; px < bounds.width; px++) {
    const worldX = left + px;
    const wasSurface = terrainSurface[worldX];
    if (wasSurface < top || wasSurface >= top + bounds.height) continue;
    let surface = HEIGHT;
    for (let py = Math.max(0, wasSurface - top); py < bounds.height; py++) {
      if (bounds.data[(py * bounds.width + px) * 4 + 3] > 0) {
        surface = top + py;
        break;
      }
    }
    terrainSurface[worldX] = surface;
  }
  for (const worm of worms) {
    if (!worm.alive) continue;
    const dx = worm.x - x;
    const dy = (worm.y - 7) - y;
    const distance = Math.hypot(dx, dy);
    if (distance < radius + 15) {
      const damage = Math.max(8, Math.round((1 - distance / (radius + 15)) * 62));
      worm.hp = Math.max(0, worm.hp - damage);
      worm.x = Math.max(30, Math.min(WIDTH - 30, worm.x + (dx / (distance || 1)) * (radius - distance) * 0.35));
      if (worm.hp === 0) worm.alive = false;
    }
  }
  for (const worm of worms) {
    if (worm.alive) worm.y = surfaceY(worm.x) - 13;
  }
  celebration = 0.6;
  shot = null;
  advanceTurn();
}

function finishMatchIfOver() {
  const livingTeams = new Set(worms.filter(worm => worm.alive).map(worm => worm.team));
  if (livingTeams.size > 1) return false;
  gameOver = true;
  const winner = livingTeams.size ? teams[[...livingTeams][0]].name : "Nobody";
  ui.resultTitle.textContent = livingTeams.size ? `${winner.toUpperCase()} WINS!` : "A DRAW!";
  ui.resultCopy.textContent = livingTeams.size ? "The island belongs to your team." : "Everybody got a little too excited.";
  ui.result.hidden = false;
  setStatus("MATCH COMPLETE");
  updateHud();
  return true;
}

function nextLivingWorm(startIndex) {
  const orderIndex = TURN_ORDER.indexOf(startIndex);
  for (let offset = 1; offset <= TURN_ORDER.length; offset++) {
    const candidate = TURN_ORDER[(orderIndex + offset) % TURN_ORDER.length];
    if (worms[candidate].alive) return candidate;
  }
  return startIndex;
}

function advanceTurn() {
  moving = 0;
  aimDirection = 0;
  remoteAction = false;
  remoteControls.clear();
  if (finishMatchIfOver()) return;
  current = nextLivingWorm(current);
  localTeam = 0;
  turn++;
  wind = Math.round(randomBetween(-15, 15));
  aim = worms[current].angle;
  setStatus(turn >= MAX_TURNS ? "THE ISLAND IS GETTING CROWDED!" : "TAKE YOUR SHOT");
  if (turn >= MAX_TURNS) {
    for (const worm of worms.filter(item => item.alive)) worm.hp = Math.max(0, worm.hp - 4);
    for (const worm of worms.filter(item => item.alive && item.hp === 0)) worm.alive = false;
    if (finishMatchIfOver()) return;
    if (!activeWorm()?.alive) current = nextLivingWorm(current);
  }
  updateHud();
}

function drawBackground(time) {
  const sky = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  sky.addColorStop(0, "#83c8d3");
  sky.addColorStop(.58, "#c8e2c6");
  sky.addColorStop(1, "#e0d6a5");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const sun = ctx.createRadialGradient(760, 117, 12, 760, 117, 82);
  sun.addColorStop(0, "#fff0bcdd");
  sun.addColorStop(1, "#fff0bc00");
  ctx.fillStyle = sun;
  ctx.fillRect(678, 35, 164, 164);
  ctx.fillStyle = "#fff3c9";
  ctx.beginPath();
  ctx.arc(760, 117, 25, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#aacfc5";
  ctx.beginPath();
  ctx.moveTo(0, 389); ctx.lineTo(115, 270); ctx.lineTo(218, 384); ctx.lineTo(351, 243);
  ctx.lineTo(517, 389); ctx.lineTo(689, 277); ctx.lineTo(850, 389); ctx.lineTo(940, 302); ctx.lineTo(1000, 354);
  ctx.lineTo(1000, 480); ctx.lineTo(0, 480); ctx.fill();
  ctx.fillStyle = "#d1dfbd";
  ctx.beginPath();
  ctx.moveTo(0, 422); ctx.lineTo(179, 331); ctx.lineTo(302, 424); ctx.lineTo(489, 320);
  ctx.lineTo(638, 421); ctx.lineTo(805, 335); ctx.lineTo(1000, 415); ctx.lineTo(1000, 510); ctx.lineTo(0, 510); ctx.fill();
  ctx.fillStyle = "#87c7cd";
  ctx.fillRect(0, 445, WIDTH, 155);
  for (let i = 0; i < 10; i++) {
    const x = ((i * 129 + time * (8 + i % 4)) % (WIDTH + 180)) - 90;
    const y = 52 + (i % 5) * 43;
    drawCloud(x, y, 0.56 + (i % 3) * .13);
  }
  ctx.fillStyle = "#d9f6e735";
  for (let i = 0; i < 15; i++) {
    const x = ((i * 89 + time * 10) % (WIDTH + 90)) - 45;
    ctx.fillRect(x, 476 + (i % 4) * 23, 24 + i % 5 * 7, 2);
  }
}

function drawCloud(x, y, scale) {
  ctx.fillStyle = "#f4faedbf";
  ctx.beginPath();
  ctx.ellipse(x, y, 36 * scale, 9 * scale, 0, 0, Math.PI * 2);
  ctx.ellipse(x - 15 * scale, y - 5 * scale, 14 * scale, 10 * scale, 0, 0, Math.PI * 2);
  ctx.ellipse(x + 2 * scale, y - 10 * scale, 17 * scale, 13 * scale, 0, 0, Math.PI * 2);
  ctx.ellipse(x + 19 * scale, y - 4 * scale, 14 * scale, 10 * scale, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawWorm(worm, time) {
  if (!worm.alive) return;
  const team = teams[worm.team];
  const active = worm === activeWorm() && !gameOver;
  const bob = active && !shot ? Math.sin(time * 5 + worm.x) * 1.5 : 0;
  const x = worm.x;
  const y = worm.y + bob;
  ctx.save();
  ctx.translate(x, y);
  if (worm.team === 1) ctx.scale(-1, 1);
  ctx.fillStyle = "#17232140";
  ctx.beginPath(); ctx.ellipse(0, 3, 18, 5, 0, 0, Math.PI * 2); ctx.fill();
  if (active) {
    ctx.strokeStyle = "#e5f5b5";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, -6, 24, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
  }
  ctx.fillStyle = team.dark;
  ctx.beginPath(); ctx.ellipse(0, -4, 15, 11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = team.color;
  ctx.beginPath(); ctx.ellipse(0, -8, 14, 11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#f6e9d3";
  ctx.beginPath(); ctx.ellipse(5, -12, 6.5, 7.5, -.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#24373a";
  ctx.beginPath(); ctx.arc(7, -13, 2.1, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "#573e38"; ctx.lineWidth = 1.3;
  ctx.beginPath(); ctx.arc(4, -7, 3.4, .15, 1.35); ctx.stroke();
  if (active) {
    ctx.save();
    ctx.rotate(aim);
    ctx.fillStyle = "#344044";
    ctx.beginPath(); ctx.roundRect(4, -5, 22, 8, 3); ctx.fill();
    ctx.fillStyle = "#ecf4da";
    ctx.fillRect(19, -3, 5, 2);
    ctx.restore();
    const tipX = Math.cos(aim) * 30;
    const tipY = -7 + Math.sin(aim) * 30;
    ctx.strokeStyle = "#f4f3cd";
    ctx.setLineDash([3, 5]);
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(tipX, tipY); ctx.lineTo(tipX + Math.cos(aim) * 41, tipY + Math.sin(aim) * 41); ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.restore();
}

function drawAimTrajectory() {
  if (!canLocalAct() || shot) return;
  const worm = activeWorm();
  let x = worm.x + Math.cos(aim) * 19;
  let y = worm.y - 5 + Math.sin(aim) * 19;
  let vx = Math.cos(aim) * (245 + power * 365);
  let vy = Math.sin(aim) * (245 + power * 365);
  ctx.save();
  ctx.fillStyle = "#f4f3cd99";
  for (let step = 0; step < 32; step++) {
    const dt = 0.06;
    vx += wind * 2.2 * dt;
    vy += GRAVITY * dt;
    x += vx * dt;
    y += vy * dt;
    if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) break;
    if (step % 3 === 0) {
      ctx.beginPath();
      ctx.arc(x, y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (y >= surfaceY(x)
      || worms.some(item => item.alive && Math.hypot(item.x - x, item.y - y) < 14)) break;
  }
  ctx.restore();
}

function draw() {
  const time = performance.now() / 1000;
  drawBackground(time);
  ctx.drawImage(terrainCanvas, 0, 0);
  ctx.save();
  ctx.strokeStyle = "#f1f0ceaa"; ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x < WIDTH; x += 3) {
    const y = surfaceY(x);
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
  drawAimTrajectory();
  worms.forEach(worm => drawWorm(worm, time));
  if (shot) {
    ctx.save();
    ctx.shadowBlur = 18;
    ctx.shadowColor = shot.color;
    ctx.fillStyle = shot.color;
    ctx.beginPath(); ctx.arc(shot.x, shot.y, 7 + Math.sin(time * 15) * 1.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#fff6cb";
    ctx.beginPath(); ctx.arc(shot.x - 2, shot.y - 2, 2, 0, Math.PI * 2); ctx.fill();
  }
  if (celebration > 0) {
    celebration -= 1 / 60;
    ctx.fillStyle = `rgba(255,244,181,${Math.max(0, celebration) * .18})`;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }
}

function update(dt) {
  if (isGuest) return;
  if (shot) {
    shot.life += dt;
    const previousX = shot.x;
    const previousY = shot.y;
    shot.vx += wind * 2.2 * dt;
    shot.vy += GRAVITY * dt;
    shot.x += shot.vx * dt;
    shot.y += shot.vy * dt;
    if (shot.x < 0 || shot.x >= WIDTH || shot.y < 0 || shot.y > HEIGHT - 5 || shot.life > 8) {
      explode(Math.max(8, Math.min(WIDTH - 8, shot.x)), Math.max(30, Math.min(HEIGHT - 15, shot.y)));
    } else {
      const distance = Math.hypot(shot.x - previousX, shot.y - previousY);
      const samples = Math.ceil(distance / 4);
      for (let sample = 1; sample <= samples && shot; sample++) {
        const progress = sample / samples;
        const x = previousX + (shot.x - previousX) * progress;
        const y = previousY + (shot.y - previousY) * progress;
        const pixels = terrainCtx.getImageData(Math.round(x), Math.round(y), 1, 1).data;
        const hitWorm = worms.some(worm => worm.alive && Math.hypot(worm.x - x, worm.y - y) < 14);
        if (pixels[3] > 0 || hitWorm) explode(x, y);
      }
    }
  } else if (canLocalAct()) {
    const worm = activeWorm();
    if (moving) {
      worm.x = Math.max(30, Math.min(WIDTH - 30, worm.x + moving * 83 * dt));
      worm.y = surfaceY(worm.x) - 13;
    }
    if (aimDirection) {
      aim += aimDirection * 0.95 * dt;
      aim = worm.team === 0 ? Math.max(-1.48, Math.min(-0.06, aim)) : Math.max(Math.PI + 0.06, Math.min(Math.PI + 1.48, aim));
      worm.angle = aim;
    }
  }
}

function frame(timestamp) {
  const dt = Math.min(.035, (timestamp - lastFrame) / 1000 || 0);
  lastFrame = timestamp;
  update(dt);
  if (multiplayer === "host" && timestamp - lastSnapshot >= 100) {
    sendSnapshot();
    lastSnapshot = timestamp;
  }
  draw();
  requestAnimationFrame(frame);
}

function setKey(key, down) {
  const normalized = key.toLowerCase();
  if (isGuest) {
    const action = normalized === "a" || normalized === "arrowleft" ? "left"
      : normalized === "d" || normalized === "arrowright" ? "right"
      : normalized === "w" || normalized === "arrowup" ? "aim-up"
      : normalized === "s" || normalized === "arrowdown" ? "aim-down"
      : null;
    if (action) sendAction(action, { down });
    return;
  }
  if (multiplayer === "host" && activeWorm()?.team !== localTeam) return;
  if (["a", "arrowleft"].includes(normalized)) moving = down ? -1 : (moving === -1 ? 0 : moving);
  if (["d", "arrowright"].includes(normalized)) moving = down ? 1 : (moving === 1 ? 0 : moving);
  if (["arrowup", "w"].includes(normalized)) aimDirection = down ? -1 : (aimDirection === -1 ? 0 : aimDirection);
  if (["arrowdown", "s"].includes(normalized)) aimDirection = down ? 1 : (aimDirection === 1 ? 0 : aimDirection);
}

window.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLElement && (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName))) return;
  if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", " "].includes(event.key)) event.preventDefault();
  if (event.repeat) return;
  setKey(event.key, true);
  if (event.key === " ") {
    if (isGuest) sendAction("fire");
    else fire();
  }
  if (["q", "e"].includes(event.key.toLowerCase())) adjustPower(event.key.toLowerCase() === "e" ? 0.05 : -0.05);
  if (event.key.toLowerCase() === "r") restartMatch();
});
window.addEventListener("keyup", (event) => {
  if (event.target instanceof HTMLElement && (event.target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName))) return;
  setKey(event.key, false);
});
window.addEventListener("blur", () => {
  moving = 0;
  aimDirection = 0;
  if (isGuest && connection?.open) {
    for (const action of ["left", "right", "aim-up", "aim-down"]) sendAction(action, { down: false });
  }
});
ui.fire.addEventListener("click", () => {
  if (isGuest) connection?.send({ type: "action", action: "fire" });
  else fire();
});
document.querySelector("#restart").addEventListener("click", restartMatch);
document.querySelector("#play-again").addEventListener("click", restartMatch);
for (const button of document.querySelectorAll("[data-action]")) {
  const action = button.dataset.action;
  const key = { left: "a", right: "d", "aim-up": "ArrowUp", "aim-down": "ArrowDown" }[action];
  if (key) {
    button.addEventListener("pointerdown", (event) => { event.preventDefault(); setKey(key, true); });
    for (const name of ["pointerup", "pointercancel", "pointerleave"]) button.addEventListener(name, () => setKey(key, false));
  } else button.addEventListener("click", fire);
}
for (const button of document.querySelectorAll("[data-power]")) {
  button.addEventListener("click", () => adjustPower(Number(button.dataset.power)));
}

function restartMatch() {
  if (isGuest) {
    sendAction("restart");
  } else {
    newMatch();
    if (multiplayer === "host") sendSnapshot();
  }
}

function clearSyncedCraters() {
  makeTerrain();
  for (const crater of craters) {
    const radius = crater.radius ?? 62;
    const left = Math.max(0, Math.floor(crater.x - radius));
    const top = Math.max(0, Math.floor(crater.y - radius));
    const right = Math.min(WIDTH, Math.ceil(crater.x + radius));
    const bottom = Math.min(HEIGHT, Math.ceil(crater.y + radius));
    const image = terrainCtx.getImageData(left, top, right - left, bottom - top);
    for (let py = 0; py < image.height; py++) {
      for (let px = 0; px < image.width; px++) {
        const worldX = left + px;
        const worldY = top + py;
        if ((worldX - crater.x) ** 2 + (worldY - crater.y) ** 2 < radius ** 2) {
          image.data[(py * image.width + px) * 4 + 3] = 0;
        }
      }
    }
    terrainCtx.putImageData(image, left, top);
  }
  const terrainPixels = terrainCtx.getImageData(0, 0, WIDTH, HEIGHT).data;
  for (let x = 0; x < WIDTH; x++) {
    let surface = HEIGHT;
    for (let y = 0; y < HEIGHT; y++) {
      if (terrainPixels[(y * WIDTH + x) * 4 + 3] > 0) {
        surface = y;
        break;
      }
    }
    terrainSurface[x] = surface;
  }
}

function getSnapshot() {
  return {
    worms,
    current,
    shot,
    turn,
    gameOver,
    wind,
    aim,
    power,
    celebration,
    craters
  };
}

function sendSnapshot() {
  if (connection?.open) connection.send({ type: "state", state: getSnapshot() });
}

function applySnapshot(state) {
  const syncedCraters = state.craters ?? [];
  if (syncedCraters.length !== craters.length) {
    craters = syncedCraters;
    clearSyncedCraters();
  }
  worms = state.worms;
  current = state.current;
  shot = state.shot;
  turn = state.turn;
  gameOver = state.gameOver;
  wind = state.wind;
  aim = state.aim;
  power = state.power;
  celebration = state.celebration;
  craters = syncedCraters;
  ui.result.hidden = !gameOver;
  if (gameOver) {
    const livingTeams = new Set(worms.filter(worm => worm.alive).map(worm => worm.team));
    const winner = livingTeams.size ? teams[[...livingTeams][0]].name : "Nobody";
    ui.resultTitle.textContent = livingTeams.size ? `${winner.toUpperCase()} WINS!` : "A DRAW!";
    ui.resultCopy.textContent = livingTeams.size ? "The island belongs to your team." : "Everybody got a little too excited.";
  }
  updateHud();
}

function handleHostAction(message) {
  if (message.type !== "action") return;
  if (message.action === "restart") {
    newMatch();
    sendSnapshot();
    return;
  }
  if (["left", "right", "aim-up", "aim-down"].includes(message.action)) {
    if (message.down && activeWorm()?.team !== 1) return;
    if (message.down) remoteControls.add(message.action);
    else remoteControls.delete(message.action);
    moving = remoteControls.has("left") ? -1 : remoteControls.has("right") ? 1 : 0;
    aimDirection = remoteControls.has("aim-up") ? -1 : remoteControls.has("aim-down") ? 1 : 0;
    sendSnapshot();
    return;
  }
  if (activeWorm()?.team !== 1) return;
  if (message.action === "fire") {
    remoteAction = true;
    fire();
    remoteAction = false;
  } else if (message.action === "power") {
    remoteAction = true;
    adjustPower(Math.max(-0.05, Math.min(0.05, Number(message.amount) || 0)));
    remoteAction = false;
  }
  updateHud();
  sendSnapshot();
}

function showLobbyStatus(text) {
  ui.lobbyMenu.hidden = true;
  ui.lobbyStatus.hidden = false;
  ui.lobbyStatusText.textContent = text;
}

function makeRoomCode() {
  const value = crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase();
  return `BRAWL-${value.slice(-4).padStart(4, "0")}`;
}

function inviteUrl(code) {
  const url = new URL(location.href);
  url.searchParams.set("room", code);
  return url.toString();
}

function leaveOnlineMatch(status) {
  const activePeer = peer;
  peer = null;
  connection = null;
  multiplayer = null;
  isGuest = false;
  localTeam = 0;
  moving = 0;
  aimDirection = 0;
  remoteAction = false;
  remoteControls.clear();
  ui.matchMode.textContent = "LOCAL MATCH";
  setStatus(status);
  updateHud();
  if (activePeer && !activePeer.destroyed) activePeer.destroy();
}

function hostMatch() {
  if (!window.Peer) {
    showLobbyStatus("Online multiplayer could not load. Check your internet connection and try again.");
    return;
  }
  const code = makeRoomCode();
  showLobbyStatus(`Creating room ${code}...`);
  peer = new Peer(code, { secure: true });
  peer.on("open", () => {
    const url = inviteUrl(code);
    history.replaceState({}, "", url);
    multiplayer = "host";
    localTeam = 0;
    isGuest = false;
    ui.matchMode.textContent = "ONLINE · HOST";
    showLobbyStatus(`Room ready: ${code}\nSend the invite link to your friend.`);
  });
  peer.on("connection", (incoming) => {
    connection = incoming;
    connection.on("open", () => {
      ui.dialog.close();
      sendSnapshot();
    });
    connection.on("data", handleHostAction);
    connection.on("close", () => {
      if (connection === incoming) leaveOnlineMatch("FRIEND DISCONNECTED");
    });
  });
  peer.on("error", (error) => {
    showLobbyStatus(`Could not create the room: ${error.type || "connection error"}`);
  });
}

function joinMatch(code) {
  code = code.trim().toUpperCase();
  if (!code) return;
  if (!window.Peer) {
    showLobbyStatus("Online multiplayer could not load. Check your internet connection and try again.");
    return;
  }
  showLobbyStatus(`Connecting to room ${code}...`);
  peer = new Peer({ secure: true });
  peer.on("open", () => {
    const outgoing = peer.connect(code, { reliable: true });
    connection = outgoing;
    outgoing.on("open", () => {
      multiplayer = "guest";
      isGuest = true;
      localTeam = 1;
      ui.matchMode.textContent = "ONLINE · GUEST";
      history.replaceState({}, "", inviteUrl(code));
      ui.dialog.close();
    });
    outgoing.on("data", (message) => {
      if (message.type === "state") applySnapshot(message.state);
    });
    outgoing.on("close", () => {
      if (connection === outgoing) leaveOnlineMatch("FRIEND DISCONNECTED");
    });
  });
  peer.on("error", (error) => {
    showLobbyStatus(`Could not join the room: ${error.type || "connection error"}`);
  });
}

ui.multiplayer.addEventListener("click", () => {
  ui.lobbyMenu.hidden = false;
  ui.lobbyStatus.hidden = true;
  ui.dialog.showModal();
});
document.querySelector("#host-match").addEventListener("click", hostMatch);
document.querySelector("#join-match").addEventListener("click", () => joinMatch(ui.roomCode.value));
ui.roomCode.addEventListener("keydown", (event) => {
  if (event.key === "Enter") joinMatch(ui.roomCode.value);
});
ui.copyRoom.addEventListener("click", async () => {
  const code = new URL(location.href).searchParams.get("room");
  if (!code) return;
  const url = inviteUrl(code);
  try {
    if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable");
    await navigator.clipboard.writeText(url);
    ui.lobbyStatusText.textContent = `Invite link copied. Send it to your friend. Room: ${code}`;
  } catch {
    ui.lobbyStatusText.textContent = `Copy this invite link and send it to your friend:\n${url}`;
  }
});

const roomFromUrl = new URL(location.href).searchParams.get("room");
if (roomFromUrl) {
  ui.roomCode.value = roomFromUrl.toUpperCase();
  ui.dialog.showModal();
  joinMatch(roomFromUrl);
}

newMatch();
requestAnimationFrame(frame);

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./service-worker.js").catch(() => {}));
}
