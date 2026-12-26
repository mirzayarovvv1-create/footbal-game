const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");

const youScoreEl = document.getElementById("youScore");
const cpuScoreEl = document.getElementById("cpuScore");
const roleBadgeEl = document.getElementById("roleBadge");
const youDotsEl = document.getElementById("youDots");
const cpuDotsEl = document.getElementById("cpuDots");
const tipTextEl = document.getElementById("tipText");
const soundBtn = document.getElementById("soundBtn");
const resetBtn = document.getElementById("resetBtn");

const MAX_ROUNDS = 5;
const goal = { x: 290, y: 122, w: 620, h: 245, depth: 76 };

const PLAYERS = {
  messi:  { name: "MESSI",   kit: "#38bdf8", accent: "#0ea5e9", speed: 0.033, curve: 1.4,  spread: 4 },
  ronaldo:{ name: "RONALDO", kit: "#f43f5e", accent: "#fb7185", speed: 0.046, curve: 0.95, spread: 12 },
  yamal:  { name: "YAMAL",   kit: "#a855f7", accent: "#c084fc", speed: 0.040, curve: 1.2,  spread: 5 }
};

const DIFFS = {
  easy:   { gkLerp: 0.08, gkReach: 74, cpuAcc: 0.45 },
  medium: { gkLerp: 0.13, gkReach: 64, cpuAcc: 0.72 },
  hard:   { gkLerp: 0.19, gkReach: 56, cpuAcc: 0.90 }
};

let playerKey = "messi";
let roleMode = "auto"; // auto | kick | gk
let diffKey = "medium";
let soundOn = true;
let audioCtx = null;

let turn = 0; // juft = YOU tepadi, toq = CPU tepadi (auto rejimda)
let currentRole = "kick"; // "kick" | "gk"
let phase = "aim"; // aim | flying | result | over
let youResults = [];
let cpuResults = [];

let pointer = { x: 600, y: 245, down: false, startX: 600, startY: 245, curve: 0, power: 0.65 };
let shake = 0;
let netRipple = 0;
let particles = [];
let trail = [];
let banner = null;
let waitTimer = null;
let cpuShotTimer = null;

const ball = {
  startX: 600, startY: 590, startR: 25,
  x: 600, y: 590, r: 25,
  tx: 600, ty: 240,
  curve: 0, arc: 70, t: 0, speed: 0.038, spin: 0
};

const gk = {
  homeX: 600, homeY: 315,
  x: 600, y: 315,
  tx: 600, ty: 315,
  dive: 0,
  gloveX: 600, gloveY: 295
};

function beep(freq, dur, type = "sine", vol = 0.06) {
  if (!soundOn) return;
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
  }
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.value = vol;
  o.connect(g);
  g.connect(audioCtx.destination);
  o.start();
  o.stop(audioCtx.currentTime + dur);
}
const sfxWhistle = () => { beep(2700, .12, "triangle", .05); setTimeout(() => beep(3000, .15, "triangle", .05), 130); };
const sfxKick    = () => beep(140, .12, "square", .065);
const sfxGoal    = () => [523,659,784,1046].forEach((f,i)=>setTimeout(()=>beep(f,.18,"triangle",.07),i*90));
const sfxSave    = () => { beep(220,.15,"sawtooth",.05); setTimeout(()=>beep(150,.2,"sawtooth",.045),105); };

function renderDots(el, arr) {
  el.innerHTML = "";
  for (let i = 0; i < MAX_ROUNDS; i++) {
    const d = document.createElement("div");
    d.className = "dot" + (arr[i] ? " " + arr[i] : "");
    el.appendChild(d);
  }
}

function syncHud() {
  const yG = youResults.filter(r => r === "goal").length;
  const cG = cpuResults.filter(r => r === "goal").length;
  youScoreEl.textContent = yG;
  cpuScoreEl.textContent = cG;
  renderDots(youDotsEl, youResults);
  renderDots(cpuDotsEl, cpuResults);

  if (phase === "over") {
    roleBadgeEl.textContent = "TUGADI";
  } else if (currentRole === "kick") {
    roleBadgeEl.textContent = "TEPING";
    tipTextEl.textContent = "Tepish: darvoza ichiga bosing va torting (kuch + buralma).";
  } else {
    roleBadgeEl.textContent = "DARVOZABON";
    tipTextEl.textContent = "Darvozabon: kursorni darvoza ichida yurgizing (yoki bosing) va zarbani qaytaring!";
  }
}

function burst(x, y, color, n = 36) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 2 + Math.random() * 8;
    particles.push({ x, y, vx: Math.cos(a)*sp, vy: Math.sin(a)*sp - 2.5, life: 1, s: 3 + Math.random()*5, color });
  }
}

function resolveRole() {
  if (roleMode === "kick") return "kick";
  if (roleMode === "gk") return "gk";
  return turn % 2 === 0 ? "kick" : "gk";
}

function scheduleCpuShotIfNeeded() {
  clearTimeout(cpuShotTimer);
  if (currentRole !== "gk" || phase !== "aim") return;

  cpuShotTimer = setTimeout(() => {
    if (currentRole !== "gk" || phase !== "aim") return;
    const diff = DIFFS[diffKey];
    const corners = [
      { x: goal.x + 70, y: goal.y + 62 },
      { x: goal.x + goal.w - 70, y: goal.y + 62 },
      { x: goal.x + 82, y: goal.y + goal.h - 45 },
      { x: goal.x + goal.w - 82, y: goal.y + goal.h - 45 },
      { x: goal.x + goal.w / 2, y: goal.y + 95 }
    ];
    const pick = corners[Math.floor(Math.random() * corners.length)];
    const jitter = (1 - diff.cpuAcc) * 140;
    launchBall(
      pick.x + (Math.random() - 0.5) * jitter,
      pick.y + (Math.random() - 0.5) * jitter,
      (Math.random() - 0.5) * 1.1,
      0.72 + Math.random() * 0.25,
      "cpu"
    );
  }, 1150);
}

function nextRound() {
  clearTimeout(waitTimer);
  clearTimeout(cpuShotTimer);

  ball.x = ball.startX;
  ball.y = ball.startY;
  ball.r = ball.startR;
  ball.t = 0;
  ball.spin = 0;
  trail = [];

  gk.x = gk.homeX;
  gk.y = gk.homeY;
  gk.tx = gk.homeX;
  gk.ty = gk.homeY;
  gk.dive = 0;

  banner = null;
  currentRole = resolveRole();
  phase = "aim";
  syncHud();
  sfxWhistle();
  scheduleCpuShotIfNeeded();
}

function launchBall(tx, ty, curve, power, shooterSide) {
  if (phase !== "aim") return;
  const p = PLAYERS[playerKey];
  const spread = shooterSide === "you" ? p.spread * (1.25 - power * 0.4) : 4;

  ball.tx = Math.max(goal.x - 30, Math.min(goal.x + goal.w + 30, tx + (Math.random() - 0.5) * spread * 2));
  ball.ty = Math.max(goal.y - 25, Math.min(goal.y + goal.h + 35, ty + (Math.random() - 0.5) * spread * 2));
  ball.curve = curve * (shooterSide === "you" ? p.curve : 1);
  ball.arc = 45 + power * 65;
  ball.speed = (shooterSide === "you" ? p.speed : 0.036) * (0.82 + power * 0.45);
  ball.t = 0;
  ball.shooterSide = shooterSide;

  if (shooterSide === "you") {
    // CPU darvozabon sakraydi
    const zones = [goal.x + 95, goal.x + goal.w / 2, goal.x + goal.w - 95];
    const smart = DIFFS[diffKey].cpuAcc;
    gk.tx = Math.random() < smart * 0.72
      ? Math.max(goal.x + 70, Math.min(goal.x + goal.w - 70, ball.tx + (Math.random() - 0.5) * 90))
      : zones[Math.floor(Math.random() * zones.length)];
    gk.ty = goal.y + 115 + Math.random() * 85;
  }

  phase = "flying";
  sfxKick();
}

function drawBroadcastStadium() {
  // Osmon + floodlight
  const sky = ctx.createLinearGradient(0, 0, 0, 420);
  sky.addColorStop(0, "#040812");
  sky.addColorStop(0.55, "#0d203d");
  sky.addColorStop(1, "#163b5c");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Olomon (FC 25 tribuna)
  for (let r = 0; r < 7; r++) {
    for (let x = 0; x < canvas.width; x += 16) {
      const c = (x * 13 + r * 29) % 360;
      ctx.fillStyle = `hsla(${c}, 65%, 58%, 0.25)`;
      ctx.fillRect(x + (r % 2) * 6, 38 + r * 20, 9, 11);
    }
  }

  // LED reklama paneli
  ctx.fillStyle = "#071326";
  ctx.fillRect(0, 185, canvas.width, 32);
  ctx.fillStyle = "#00f5a0";
  ctx.font = "900 13px Inter, Arial";
  ctx.fillText("EA SPORTS FC 25  •  CHAMPIONS STADIUM  •  NOXPATH ARENA", 38, 206);

  // Maysazor chiziqlari
  const grass = ctx.createLinearGradient(0, 340, 0, canvas.height);
  grass.addColorStop(0, "#126e36");
  grass.addColorStop(1, "#0d4a25");
  ctx.fillStyle = grass;
  ctx.beginPath();
  ctx.moveTo(110, 345);
  ctx.lineTo(1090, 345);
  ctx.lineTo(canvas.width + 140, canvas.height);
  ctx.lineTo(-140, canvas.height);
  ctx.closePath();
  ctx.fill();

  for (let i = 0; i < 7; i++) {
    if (i % 2 === 0) {
      const y1 = 355 + i * 44;
      const y2 = y1 + 44;
      ctx.fillStyle = "rgba(255,255,255,0.05)";
      ctx.beginPath();
      ctx.moveTo(90 - i * 42, y1);
      ctx.lineTo(1110 + i * 42, y1);
      ctx.lineTo(1180 + i * 48, y2);
      ctx.lineTo(20 - i * 48, y2);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Jarima maydoni
  ctx.strokeStyle = "rgba(255,255,255,0.75)";
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(145, 392);
  ctx.lineTo(1055, 392);
  ctx.lineTo(1185, 645);
  ctx.lineTo(15, 645);
  ctx.closePath();
  ctx.stroke();
}

function draw3DGoal() {
  const rx = netRipple > 0 ? Math.sin(netRipple * 28) * netRipple * 9 : 0;
  const { x, y, w, h, depth } = goal;
  const bx = x + depth * 0.42 + rx;
  const by = y + depth * 0.28;
  const bw = w - depth * 0.84;
  const bh = h - depth * 0.28;

  ctx.fillStyle = "rgba(3, 7, 18, 0.42)";
  ctx.fillRect(bx, by, bw, bh);

  ctx.strokeStyle = "rgba(255,255,255,0.22)";
  ctx.lineWidth = 1;
  for (let gx = bx; gx <= bx + bw; gx += 20) {
    ctx.beginPath(); ctx.moveTo(gx, by); ctx.lineTo(gx, by + bh); ctx.stroke();
  }
  for (let gy = by; gy <= by + bh; gy += 20) {
    ctx.beginPath(); ctx.moveTo(bx, gy); ctx.lineTo(bx + bw, gy); ctx.stroke();
  }

  ctx.beginPath();
  ctx.moveTo(x, y); ctx.lineTo(bx, by);
  ctx.moveTo(x, y + h); ctx.lineTo(bx, by + bh);
  ctx.moveTo(x + w, y); ctx.lineTo(bx + bw, by);
  ctx.moveTo(x + w, y + h); ctx.lineTo(bx + bw, by + bh);
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 11;
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + h);
  ctx.stroke();
}

function drawGoalkeeper() {
  const isUserGK = currentRole === "gk";
  const tilt = gk.dive * 0.62;

  ctx.save();
  ctx.translate(gk.x, gk.y);
  ctx.rotate(tilt);

  // Soya
  ctx.fillStyle = "rgba(0,0,0,0.38)";
  ctx.beginPath(); ctx.ellipse(0, 62, 42, 10, 0, 0, Math.PI * 2); ctx.fill();

  // Forma
  ctx.fillStyle = isUserGK ? "#00f5a0" : "#facc15";
  ctx.beginPath(); ctx.roundRect(-22, -28, 44, 60, 10); ctx.fill();

  // Qo'llar + qo'lqoplar
  ctx.strokeStyle = isUserGK ? "#00f5a0" : "#facc15";
  ctx.lineWidth = 12;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(-20, -16); ctx.lineTo(-56, -38);
  ctx.moveTo(20, -16);  ctx.lineTo(56, -38);
  ctx.stroke();

  ctx.fillStyle = "#38bdf8";
  ctx.beginPath(); ctx.arc(-58, -39, 11, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(58, -39, 11, 0, Math.PI * 2); ctx.fill();

  // Bosh
  ctx.fillStyle = "#fde68a";
  ctx.beginPath(); ctx.arc(0, -44, 14, 0, Math.PI * 2); ctx.fill();

  // Oyoqlar
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(-16, 32, 12, 26);
  ctx.fillRect(4, 32, 12, 26);

  ctx.restore();
}

function drawAimArc() {
  if (phase !== "aim") return;

  if (currentRole === "kick") {
    const tx = pointer.x;
    const ty = pointer.y;
    const ctrlX = (ball.startX + tx) / 2 + pointer.curve * 165;
    const ctrlY = (ball.startY + ty) / 2 - 55;

    ctx.save();
    ctx.strokeStyle = "#00f5a0";
    ctx.lineWidth = 3.5;
    ctx.setLineDash([9, 8]);
    ctx.beginPath();
    ctx.moveTo(ball.startX, ball.startY);
    ctx.quadraticCurveTo(ctrlX, ctrlY, tx, ty);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.beginPath(); ctx.arc(tx, ty, 19, 0, Math.PI * 2); ctx.stroke();

    // FC 25 Power Ring to'p atrofida
    ctx.strokeStyle = "rgba(255,255,255,0.22)";
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.arc(ball.startX, ball.startY, 38, 0, Math.PI * 2); ctx.stroke();

    ctx.strokeStyle = pointer.power > 0.8 ? "#ef4444" : "#facc15";
    ctx.beginPath();
    ctx.arc(ball.startX, ball.startY, 38, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * pointer.power);
    ctx.stroke();
    ctx.restore();
  } else {
    // GK pozitsiya ko'rsatkichi
    ctx.save();
    ctx.strokeStyle = "rgba(0, 245, 160, 0.55)";
    ctx.setLineDash([6, 6]);
    ctx.strokeRect(goal.x + 12, goal.y + 12, goal.w - 24, goal.h - 24);
    ctx.restore();
  }
}

function drawBall() {
  trail.forEach((p, i) => {
    const a = ((i + 1) / (trail.length + 1)) * 0.35;
    ctx.fillStyle = `rgba(255,255,255,${a})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 0.82, 0, Math.PI * 2); ctx.fill();
  });

  ctx.save();
  ctx.translate(ball.x, ball.y);
  ctx.rotate(ball.spin);
  ctx.fillStyle = "#ffffff";
  ctx.beginPath(); ctx.arc(0, 0, ball.r, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = "#0f172a";
  ctx.beginPath(); ctx.arc(0, 0, ball.r * 0.34, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 5; i++) {
    const ang = (i * Math.PI * 2) / 5;
    ctx.beginPath();
    ctx.arc(Math.cos(ang) * ball.r * 0.67, Math.sin(ang) * ball.r * 0.67, ball.r * 0.18, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawEffects() {
  particles.forEach(p => {
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.fillRect(p.x, p.y, p.s, p.s);
  });
  ctx.globalAlpha = 1;

  if (banner) {
    ctx.fillStyle = "rgba(3, 7, 18, 0.82)";
    ctx.fillRect(0, canvas.height / 2 - 84, canvas.width, 168);
    ctx.textAlign = "center";
    ctx.fillStyle = banner.color;
    ctx.font = "900 62px Inter, Arial";
    ctx.fillText(banner.title, canvas.width / 2, canvas.height / 2 - 4);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "700 22px Inter, Arial";
    ctx.fillText(banner.sub, canvas.width / 2, canvas.height / 2 + 44);
  }
}

function update() {
  if (shake > 0) shake = Math.max(0, shake - 0.9);
  if (netRipple > 0) netRipple = Math.max(0, netRipple - 0.03);

  particles.forEach(p => {
    p.x += p.vx; p.y += p.vy; p.vy += 0.24; p.life -= 0.02;
  });
  particles = particles.filter(p => p.life > 0);

  const diff = DIFFS[diffKey];

  // Qo'lda GK harakati
  if (currentRole === "gk" && phase === "aim") {
    gk.tx = Math.max(goal.x + 55, Math.min(goal.x + goal.w - 55, pointer.x));
    gk.ty = Math.max(goal.y + 85, Math.min(goal.y + goal.h - 35, pointer.y));
  }

  gk.x += (gk.tx - gk.x) * diff.gkLerp;
  gk.y += (gk.ty - gk.y) * diff.gkLerp;
  gk.dive = Math.max(-1, Math.min(1, (gk.tx - gk.homeX) / 170));

  if (phase === "flying") {
    ball.t = Math.min(1, ball.t + ball.speed);
    const t = ball.t;
    const ease = 1 - Math.pow(1 - t, 2.15);
    const bend = Math.sin(t * Math.PI) * ball.curve * 135;
    const lift = Math.sin(t * Math.PI) * ball.arc * 0.42;

    ball.x = ball.startX + (ball.tx - ball.startX) * ease + bend;
    ball.y = ball.startY + (ball.ty - ball.startY) * ease - lift;
    ball.r = ball.startR * (1 - ease * 0.42);
    ball.spin += 0.35 + Math.abs(ball.curve) * 0.2;

    trail.push({ x: ball.x, y: ball.y, r: ball.r });
    if (trail.length > 9) trail.shift();

    if (ball.t >= 1) {
      phase = "result";
      const inX = ball.x >= goal.x + 8 && ball.x <= goal.x + goal.w - 8;
      const inY = ball.y >= goal.y + 8 && ball.y <= goal.y + goal.h - 8;
      const distGK = Math.hypot(ball.x - gk.x, ball.y - gk.y);
      const saved = inX && inY && distGK < diff.gkReach + 24;
      const isGoal = inX && inY && !saved;

      if (ball.shooterSide === "you") {
        youResults.push(isGoal ? "goal" : "miss");
        if (isGoal) {
          netRipple = 1; shake = 18; burst(ball.x, ball.y, "#00f5a0", 46);
          banner = { title: "GOOOOOL!", sub: `${PLAYERS[playerKey].name} super zarba`, color: "#00f5a0" };
          sfxGoal();
        } else {
          banner = { title: saved ? "SEYV!" : "QIYSHIQ!", sub: saved ? "CPU darvozabon qaytardi" : "Darvozadan o'tdi", color: "#ef4444" };
          sfxSave();
        }
      } else {
        cpuResults.push(isGoal ? "goal" : "miss");
        if (!isGoal && inX && inY) {
          shake = 14; burst(gk.x, gk.y, "#38bdf8", 38);
          banner = { title: "SUPER SEYV!", sub: "Siz darvozani saqlab qoldingiz!", color: "#38bdf8" };
          sfxSave();
        } else if (isGoal) {
          netRipple = 1; shake = 16;
          banner = { title: "CPU GOL URDI", sub: "Keyingi zarbaga tayyorlaning", color: "#ef4444" };
          sfxGoal();
        } else {
          banner = { title: "DARVOZADAN O'TDI", sub: "CPU nishonga ololmadi", color: "#facc15" };
          sfxSave();
        }
      }

      turn++;
      syncHud();

      const yG = youResults.filter(r => r === "goal").length;
      const cG = cpuResults.filter(r => r === "goal").length;
      const done = (youResults.length >= MAX_ROUNDS && cpuResults.length >= MAX_ROUNDS)
        || Math.abs(yG - cG) > (MAX_ROUNDS - Math.min(youResults.length, cpuResults.length));

      if (done && youResults.length === cpuResults.length) {
        phase = "over";
        banner = {
          title: yG > cG ? "G'ALABA!" : yG < cG ? "MAG'LUBIYAT" : "DURRANG",
          sub: `Yakuniy hisob: YOU ${yG} — ${cG} CPU`,
          color: yG >= cG ? "#00f5a0" : "#ef4444"
        };
        syncHud();
      } else {
        waitTimer = setTimeout(nextRound, 1450);
      }
    }
  }
}

function render() {
  ctx.save();
  if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  drawBroadcastStadium();
  draw3DGoal();
  drawGoalkeeper();
  drawAimArc();
  drawBall();
  drawEffects();
  ctx.restore();
}

function loop() {
  update();
  render();
  requestAnimationFrame(loop);
}

function getPos(e) {
  const r = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - r.left) / r.width) * canvas.width,
    y: ((e.clientY - r.top) / r.height) * canvas.height
  };
}

canvas.addEventListener("pointerdown", (e) => {
  const p = getPos(e);
  pointer.down = true;
  pointer.startX = p.x;
  pointer.startY = p.y;
  pointer.x = p.x;
  pointer.y = p.y;
  pointer.curve = 0;
  pointer.power = 0.7;

  if (currentRole === "gk" && phase === "aim") {
    gk.tx = Math.max(goal.x + 55, Math.min(goal.x + goal.w - 55, p.x));
    gk.ty = Math.max(goal.y + 85, Math.min(goal.y + goal.h - 35, p.y));
  }
});

canvas.addEventListener("pointermove", (e) => {
  const p = getPos(e);
  pointer.x = p.x;
  pointer.y = p.y;
  if (pointer.down && currentRole === "kick") {
    pointer.curve = Math.max(-1, Math.min(1, (p.x - pointer.startX) / 140));
    pointer.power = Math.max(0.35, Math.min(1, 0.55 + Math.hypot(p.x - pointer.startX, p.y - pointer.startY) / 260));
  }
});

window.addEventListener("pointerup", () => {
  if (!pointer.down) return;
  pointer.down = false;
  if (currentRole === "kick" && phase === "aim") {
    launchBall(pointer.x, pointer.y, pointer.curve, pointer.power, "you");
  }
  pointer.curve = 0;
});

function bindSeg(id, cb) {
  document.querySelectorAll(`#${id} button`).forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(`#${id} button`).forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      cb(btn);
    });
  });
}

bindSeg("playerSeg", b => playerKey = b.dataset.player);
bindSeg("roleModeSeg", b => { roleMode = b.dataset.mode; nextRound(); });
bindSeg("diffSeg", b => diffKey = b.dataset.diff);

soundBtn.addEventListener("click", () => {
  soundOn = !soundOn;
  soundBtn.textContent = soundOn ? "Ovoz: ON" : "Ovoz: OFF";
});

resetBtn.addEventListener("click", () => {
  turn = 0;
  youResults = [];
  cpuResults = [];
  nextRound();
});

nextRound();
loop();