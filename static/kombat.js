/* Thunder Dojo: real-time martial arts over shadeDB, six fighters and six arenas.
 * 3D only: this file holds the rules, networking, interface and chat; kombat3d.js draws every frame.
 * Same idea as Heaven Brawl: your fighter runs on your device, your opponent is drawn from the small
 * updates they publish (see realtime.py). The attacker's device shows the swing, the defender's device
 * decides what it does to them. Friendly, not tamper-proof. Flat shapes only: no glow, no blur. */
(function () {
"use strict";
const W = 800, H = 400, GY = 330, SC = 1.35, ROUND_MS = 60000, GRAV = 1800, MINGAP = 46;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), rnd = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, k) => a + (b - a) * k, sleep = ms => new Promise(r => setTimeout(r, ms));
const K = (u, p) => { if (u <= p[0][0]) return p[0][1]; for (let i = 1; i < p.length; i++) if (u <= p[i][0]) { const a = p[i - 1], b = p[i], k = (u - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * k * k * (3 - 2 * k); } return p[p.length - 1][1]; };
let ctx = null, E = null, cssDone = false, D = null, g2 = null;   // platform ctx, running engine, dom refs, canvas 2d

/* ------------------------------------------------------------------ fighters */
const CH = {
  raijin: { n: "Raijin", bind: { name: "Static Lock", dur: 1100, range: 280 }, strike: { punch: { kb: 110, lock: 700 }, kick: { kb: 520, down: true } }, ender: { name: "THUNDER KICK", mult: 1.2, kb: 520, down: true }, form: { name: "Storm Form", kind: "bolt", dur: 2800, cd: 6000, spd: 2.2, nojump: false, reach: 40, mult: 1.3, tick: { r: 40, d: 5, every: 350, ground: false, slow: 0 } }, hp: 100, spd: 240, pw: 1.0, c1: "#2a5fa8", c2: "#f4f1e8", skin: "#e8d5c4", pants: "#e9e4d6", boot: "#1c2a44", hair: "#eaf6ff", lw: 11, tw: 24, aw: 11, sc: 1, look: "robe", hat: "cone",
    sp: { kind: "sky", d: 18, r: 34, col: "#9fd8ff", cd: 2200, tele: 550, name: "Thunder Call" }, fin: "STORM JUDGMENT" },
  ember: { n: "Ember", bind: { name: "Flame Prison", dur: 1200, range: 260, dot: { d: 2, ms: 1200 } }, strike: { punch: { kb: 200, dot: { d: 2, ms: 1200 } }, kick: { launch: 540 } }, ender: { name: "DRAGON RISE", mult: 1.2, launch: 560 }, form: { name: "Inferno Form", kind: "flame", dur: 3500, cd: 7000, spd: 1.0, nojump: false, reach: 30, mult: 1.4, tick: { r: 80, d: 3, every: 400, ground: false, slow: 0 } }, hp: 105, spd: 205, pw: 1.1, c1: "#c98b62", c2: "#d9a441", skin: "#c98b62", pants: "#b3202a", boot: "#2a1a1a", hair: "#1a1210", lw: 13, tw: 28, aw: 12, sc: 1.04, look: "bare", hat: "spiky", tails: 1,
    sp: { kind: "pillars", d: 12, r: 30, col: "#ff8c1a", cd: 2200, n: 3, gap: 80, delay: 160, name: "Flame Pillars" }, fin: "DRAGON PYRE" },
  jade: { n: "Jade", bind: { name: "Spirit Roots", dur: 1500, range: 280 }, strike: { punch: { kb: 160, slow: 900 }, kick: { kb: 260, down: true } }, ender: { name: "JADE SPIN", mult: 1.15, kb: 360, slow: 800 }, form: { name: "Spirit Form", kind: "spirit", dur: 3200, cd: 6500, spd: 1.5, nojump: false, reach: 45, mult: 1.3, tick: { r: 50, d: 3, every: 350, ground: false, slow: 800 } }, hp: 95, spd: 228, pw: 1.0, c1: "#1f5a4a", c2: "#7dffb0", skin: "#1a2a26", pants: "#17382f", boot: "#0c1512", hair: "#10261f", lw: 10, tw: 19, aw: 9, sc: 0.98, look: "ninja", hat: "hood", scarf: 1,
    sp: { kind: "boomerang", v: 480, d: 14, r: 16, col: "#7dffb0", cd: 1800, range: 340, name: "Spirit Boomerang" }, fin: "JADE SHATTER" },
  frost: { n: "Frost", bind: { name: "Deep Freeze", dur: 1400, range: 280, frozen: true }, strike: { punch: { kb: 160, slow: 1200 }, kick: { kb: 420, down: true } }, ender: { name: "FROST BITE", mult: 1.2, kb: 300, slow: 1300 }, form: { name: "Glacier Form", kind: "ice", dur: 3800, cd: 7500, spd: 1.0, nojump: true, reach: 35, mult: 1.3, tick: { r: 95, d: 3, every: 500, ground: true, slow: 1000 } }, hp: 110, spd: 200, pw: 1.0, c1: "#6fa8d6", c2: "#eaf6ff", skin: "#d5e4ef", pants: "#3b5f86", boot: "#1d2f46", hair: "#eaf6ff", lw: 12, tw: 26, aw: 12, sc: 1.06, look: "armor", hat: "horns", cape: 1,
    sp: { kind: "volley", v: 520, d: 10, r: 11, col: "#bfe8ff", cd: 2000, slow: 1, hs: [8, 62, 120], name: "Ice Volley" }, fin: "ABSOLUTE ZERO" },
  viper: { n: "Viper", bind: { name: "Paralysing Venom", dur: 1100, range: 260, dot: { d: 2, ms: 1100 } }, strike: { punch: { kb: 180, dot: { d: 2, ms: 1200 } }, kick: { kb: 460, down: true } }, ender: { name: "FANG STRIKE", mult: 1.15, kb: 280, dot: { d: 2, ms: 1200 } }, form: { name: "Venom Mist", kind: "mist", dur: 3000, cd: 6500, spd: 1.6, nojump: false, reach: 50, mult: 1.3, tick: { r: 70, d: 2, every: 350, ground: false, slow: 0, dot: { d: 2, ms: 1200 } } }, hp: 90, spd: 262, pw: 1.0, c1: "#5b2a86", c2: "#c77dff", skin: "#1b1226", pants: "#2c1646", boot: "#120a1c", hair: "#1b1226", lw: 10, tw: 18, aw: 9, sc: 0.96, look: "suit", hat: "hood", tail: 1, blades: 1,
    sp: { kind: "lunge", d: 15, cd: 1500, lunge: 440, col: "#c77dff", poison: true, name: "Fang Rush" }, fin: "VENOM RUSH" },
  shade: { n: "Shade", bind: { name: "Shadow Twine", dur: 2000, range: 300 }, strike: { punch: { kb: 340, lock: 520, side: true }, kick: { kb: 620, down: true } }, ender: { name: "NIGHT FALL", mult: 1.2, kb: 480, down: true }, form: { name: "Shadow Dive", kind: "sink", dur: 3500, cd: 6500, spd: 1.35, nojump: true, reach: 55, mult: 1.3, tick: { r: 46, d: 4, every: 450, ground: true, slow: 700 } }, hp: 100, spd: 238, pw: 1.0, c1: "#3d3850", c2: "#a994dc", skin: "#4a4458", pants: "#1f1b27", boot: "#0e0c12", hair: "#14121a", lw: 10, tw: 20, aw: 9, sc: 1.04, look: "shade", hat: "hood", cape: 1,
    sp: { kind: "smoke", v: 300, d: 12, r: 20, col: "#9a9aa8", cd: 1500, slow: 1, daze: 1, name: "Smoke Bomb" }, fin: "SHADOW REALM" },
  titan: { n: "Titan", bind: { name: "Earth Grip", dur: 1300, range: 240 }, strike: { punch: { kb: 300, lock: 500 }, kick: { launch: 560 } }, ender: { name: "EARTH SLAM", mult: 1.3, launch: 500, kb: 200 }, form: { name: "Stone Form", kind: "stone", dur: 3600, cd: 7500, spd: 0.75, nojump: true, reach: 25, mult: 1.5, tick: { r: 110, d: 4, every: 600, ground: true, slow: 800 } }, hp: 135, spd: 175, pw: 1.2, c1: "#9a6a3a", c2: "#d9a441", skin: "#b9805a", pants: "#4a3a2c", boot: "#1f1812", hair: "#2a1a10", lw: 15, tw: 32, aw: 14, sc: 1.14, look: "brute", hat: "bald",
    sp: { kind: "quake", v: 300, d: 18, r: 14, col: "#d9a441", cd: 1900, low: 1, launch: 380, name: "Quake" }, fin: "SEISMIC CRUSH" },
};
const SUP = { kind: "super", v: 780, d: 30, r: 24, col: "#ffd966" };
/* melee moves: dur = whole move, s..e = the dangerous window, r = reach, d = base damage */
const MOVES = {
  punch: { dur: 280, s: 80, e: 200, r: 95, d: 8 }, punch2: { dur: 300, s: 70, e: 190, r: 100, d: 9 }, kick: { dur: 400, s: 120, e: 280, r: 125, d: 12 },
  kick2: { dur: 430, s: 130, e: 300, r: 135, d: 11 }, upper: { dur: 360, s: 100, e: 220, r: 90, d: 13 }, sweep: { dur: 450, s: 130, e: 300, r: 130, d: 10 }, jkick: { dur: 0, s: 0, e: 700, r: 105, d: 11 },
  special: { dur: 550 }, super: { dur: 800 }, fatal: { dur: 3600 },
};
const LUNGE = { s: 120, e: 380, r: 95, d: 15 };   // Viper's special, a melee rush
const NEXT = { punch: { P: "punch2", K: "kick" }, punch2: { P: "upper", K: "kick" }, kick: { K: "kick2", P: "punch2" }, kick2: { P: "upper", K: "sweep" } };   // combo strings: P = punch button, K = kick button
const ENDERS = ["kick", "upper", "kick2", "sweep"];
const ATTACKS = ["punch", "punch2", "kick", "kick2", "upper", "sweep", "jkick"];
const isMelee = (f, act) => act === "special" && CH[f.ch].sp.kind === "lunge" ? LUNGE : MOVES[act] && MOVES[act].r ? MOVES[act] : null;
function hitOk(att, vAct, vy, ay) {
  switch (att) { case "punch": case "punch2": return vAct !== "crouch"; case "kick": return vy <= 50; case "sweep": return vy <= 30;
    case "upper": return vy < 80; case "jkick": return vAct !== "crouch" && (vy < 100 || vAct === "hit");   // a launched opponent can be juggled
    case "kick2": return vy <= 70; default: return true; }
}

/* ------------------------------------------------------------------ arenas (flat colour, nothing glows) */
const ARENA = {
  temple(t) {
    band("#3d86d6", "#9fd0f0", 4); mount("#6c8cb0", [[-60, 90], [40, 180], [120, 230], [210, 140], [300, 270]]); mount("#8aa6c4", [[560, 290], [680, 200], [760, 250], [860, 180]]);
    cloud(t, 80, 60, 90); cloud(t + 9000, 560, 40, 120);
    rect("#8a1a1a", 250, 180, 300, 90); poly("#14100f", [[210, 184], [280, 168], [290, 140], [510, 140], [520, 168], [590, 184], [570, 198], [230, 198]]); rect("#d9a441", 230, 196, 340, 5);
    for (const x of [260, 320, 460, 520]) rect("#b3202a", x, 200, 20, 130);
    rect("#1a0c0c", 355, 220, 90, 110); rect("#3a2a52", 388, 236, 24, 32); circ("#e8c9a0", 400, 230, 8);
    for (const sx of [120, 680]) { rect("#8c8c8c", sx - 28, 234, 56, 70); rect("#a8a8a8", sx - 34, 226, 68, 10); poly("#d9a441", [[sx - 16, 226], [sx - 26, 170], [sx, 190], [sx + 12, 150], [sx + 30, 172], [sx + 4, 204], [sx + 14, 226]]); }
    rect("#7d7d7d", -60, 278, 920, 26); for (let x = -60; x < 860; x += 16) rect("#9a9a9a", x, 270, 8, 10);
    for (let x = -40; x < 840; x += 36) { const b = Math.sin(t / 260 + x) * 2; rect((x / 36 | 0) % 2 ? "#2b2b2b" : "#c8742a", x, 276 + b, 22, 20); circ("#e0b08c", x + 11, 270 + b, 7); rect("#111", x + 4, 262 + b, 14, 4); }
    floor("#bfae8c", "#a8977a", "rgba(80,60,40,.35)");
  },
  lava(t) {
    rect("#1a0710", -60, -60, 920, 260); rect("#3a0d18", -60, 120, 920, 100); mount("#2a0c18", [[-60, 120], [90, 220], [200, 160], [330, 240], [470, 170], [620, 250], [760, 180], [860, 230]]);
    circ("#e8553a", 640, 90, 44); circ("#1a0710", 656, 80, 40);
    rect("#c8341e", -60, 240, 920, 90); for (let i = 0; i < 16; i++) { const x = (i * 61 + t / 40) % 900 - 50; rect("#ff8a3a", x, 250 + (i % 4) * 18, 26, 4); }
    for (const x of [90, 700]) { rect("#2b1a1a", x, 190, 18, 60); poly("#2b1a1a", [[x - 14, 194], [x + 32, 194], [x + 9, 170]]); }
    rect("#3a2a2a", -60, 318, 920, 90); rect("#5a4040", -60, 318, 920, 8); for (let x = -50; x < 860; x += 70) rect("#2a1c1c", x, 326, 4, 80);
    for (let x = -60; x < 860; x += 70) rect("#6a4c4c", x, 300, 12, 20);
  },
  peak(t) {
    band("#16294a", "#5c88b8", 5); circ("#f1f6ff", 120, 70, 26); mount("#dfe9f5", [[-60, 250], [80, 110], [190, 200], [300, 60], [440, 230], [560, 130], [680, 210], [800, 90], [900, 240]]);
    mount("#aebfd6", [[-60, 280], [150, 190], [330, 270], [520, 200], [720, 275], [900, 210]]);
    for (let i = 0; i < 46; i++) { const x = (i * 97 + t / 25) % 860 - 30, y = (i * 53 + t / 9) % 330; rect("#fff", x, y, 3, 3); }
    rect("#e6eef7", -60, 296, 920, 110); rect("#ffffff", -60, 296, 920, 8); for (let x = -50; x < 860; x += 90) rect("#cfdcea", x, 330 + (x / 90 % 3) * 18, 50, 4);
  },
  city(t) {
    rect("#0c0a1e", -60, -60, 920, 400); for (let i = 0; i < 40; i++) rect("#fff", (i * 131) % 800, (i * 71) % 150, 2, 2);
    for (const [x, w, h, c] of [[-20, 110, 190, "#17133a"], [100, 90, 140, "#1d1848"], [200, 120, 220, "#17133a"], [340, 100, 170, "#1d1848"], [450, 130, 230, "#17133a"], [590, 90, 150, "#1d1848"], [690, 140, 210, "#17133a"]]) {
      rect(c, x, 330 - h, w, h); for (let y = 330 - h + 14; y < 316; y += 22) for (let xx = x + 10; xx < x + w - 10; xx += 20) if (((xx * 7 + y * 3) | 0) % 5) rect("#f2c94c", xx, y, 8, 10); }
    rect(Math.floor(t / 500) % 6 ? "#ff3d81" : "#7a1a3a", 90, 120, 90, 24); rect("#27e0ff", 560, 90, 110, 20);
    rect("#242038", -60, 316, 920, 100); rect("#3b3560", -60, 316, 920, 8); for (let x = -50; x < 860; x += 100) rect("#ffd23f", x, 350, 50, 5);
  },
  bamboo(t) {
    band("#f2b37a", "#fbe3b6", 4); circ("#fff3d1", 560, 120, 40);
    for (let i = 0; i < 20; i++) { const x = i * 46 - 20, sw = Math.sin(t / 900 + i) * 4; rect(i % 2 ? "#4f8a4a" : "#3d7240", x + sw, 40, 14, 300); for (let y = 70; y < 320; y += 50) rect("#2c5530", x + sw, y, 14, 4); }
    for (let i = 0; i < 12; i++) poly("#2f6a38", [[(i * 70 + 30), 90 + (i % 3) * 30], [(i * 70 + 80), 100 + (i % 3) * 30], [(i * 70 + 40), 112 + (i % 3) * 30]]);
    rect("#7a5a3a", -60, 316, 920, 100); rect("#9a7a52", -60, 316, 920, 8); for (let x = -50; x < 860; x += 80) rect("#6a4c30", x, 330, 40, 4);
  },
  ruins(t) {
    band("#e8873a", "#fbd58a", 5); circ("#ffe9a8", 400, 190, 70); rect("#fbd58a", 330, 190, 140, 70);
    mount("#c9894a", [[-60, 260], [100, 200], [260, 250], [420, 210], [600, 255], [760, 195], [900, 250]]); mount("#b07236", [[-60, 290], [200, 250], [420, 285], [640, 245], [900, 290]]);
    for (const [x, h] of [[110, 120], [210, 80], [560, 140], [670, 90]]) { rect("#d9b27a", x, 316 - h, 34, h); rect("#c19a62", x - 6, 316 - h - 10, 46, 12); }
    rect("#d9b27a", 360, 160, 90, 14); rect("#c19a62", 360, 174, 12, 142); rect("#c19a62", 438, 174, 12, 142);
    for (let i = 0; i < 8; i++) { const x = (i * 140 + t / 18) % 900 - 50; rect("rgba(255,240,200,.5)", x, 290 + (i % 3) * 14, 36, 3); }
    rect("#d9a85c", -60, 316, 920, 100); rect("#e8c079", -60, 316, 920, 8); for (let x = -50; x < 860; x += 70) rect("#b98a42", x, 336 + (x / 70 % 2) * 14, 40, 3);
  },
};
function g() { return g2; }
function rect(c, x, y, w, h) { g2.fillStyle = c; g2.fillRect(x, y, w, h); }
function circ(c, x, y, r) { g2.fillStyle = c; g2.beginPath(); g2.arc(x, y, r, 0, 7); g2.fill(); }
function poly(c, pts) { g2.fillStyle = c; g2.beginPath(); pts.forEach((p, i) => i ? g2.lineTo(p[0], p[1]) : g2.moveTo(p[0], p[1])); g2.closePath(); g2.fill(); }
function mount(c, pts) { poly(c, [...pts, [pts[pts.length - 1][0], 330], [pts[0][0], 330]]); }
function band(a, b, n) { for (let i = 0; i < n; i++) rect(i % 2 ? b : a, -60, -60 + i * (400 / n), 920, 400 / n + 2); }
function cloud(t, x, y, w) { const xx = (x + t / 40) % 1000 - 100; rect("#fff", xx, y, w, 12); rect("#fff", xx + 14, y - 10, w * .6, 12); }
function floor(a, b, line) { rect(a, -60, 304, 920, 110); rect(b, -60, 304, 920, 5); g2.strokeStyle = line; g2.lineWidth = 2; for (let x = -60; x < 860; x += 90) { g2.beginPath(); g2.moveTo(x, 310); g2.lineTo(x + (x - 400) * .25, 420); g2.stroke(); } }

/* ------------------------------------------------------------------ the fighter */
class Fighter {
  constructor(slot, ch, x, face) { this.slot = slot; this.ch = ch; this.c = CH[ch]; this.name = ""; this.wins = 0; this.rnd = 1; this.meter = 0; this.trail = []; this.cloth = {}; this.reset(x, face); }
  reset(x, face) { Object.assign(this, { x, tx: x, y: 0, vx: 0, vy: 0, face, act: "idle", at: 0, aid: 0, hp: this.c.hp, lock: 0, buf: null, slowUntil: 0, mv: 0, vyE: 0, lx: x, ly: 0, land: -1e9, dz: 0, fin: 0, lastSp: -1e9, dashUntil: 0, dashCd: 0, dashDir: 0, hurtAt: -1e9, bubble: null, sh: false, shAt: -1e9, shOut: -1e9, shEnd: -1e9, shUntil: 0, gripT: -1e9, dazeUntil: 0, dot: null, rootUntil: 0, bindImmune: 0, bindKind: null, frozenUntil: 0, bindAt: -1e9, hitAt: -1e9, chainN: 0, sideAt: -1e9 }); }
  setAct(a, t) { if (this.act !== a) { this.act = a; this.at = t; } }
  busy(t) { const m = MOVES[this.act]; return !!(m && m.dur && t - this.at < m.dur); }
  start(a, t) { this.act = a; this.at = t; this.aid++; this.buf = null; }
  /* one step of a fighter that lives on this device. inp: {l,r,u,d,blk,go,dash} where go is a requested move */
  sim(dt, t, inp, foe, can, fx) {
    const c = this.c, ground = this.y <= 0 && this.vy <= 0, stunned = t < this.lock || t < this.rootUntil || ["ko", "dizzy", "down", "hit"].includes(this.act);
    if (ground && !stunned && this.act !== "fatal") this.face = foe.x >= this.x ? 1 : -1;
    const spd = c.spd * (t < this.slowUntil ? 0.55 : 1) * (this.sh ? c.form.spd : 1), rest = this.sh ? "shadow" : "idle";
    let want = 0;
    if (this.act === "hit" && t >= this.lock && this.hp > 0) this.setAct(ground ? "idle" : "jump", t);
    if (this.act === "down" && t >= this.lock && this.hp > 0) this.setAct("idle", t);
    if (this.act === "jkick" && ground) this.setAct("idle", t);
    let busy = this.busy(t); const airKick = this.act === "jkick" && !ground;
    if (this.hp > 0 && !stunned && !busy && !airKick && ["punch", "punch2", "kick", "kick2", "upper", "sweep", "special", "super"].includes(this.act)) {
      const nx = this.buf; this.buf = null; this.setAct(rest, t); if (nx && can) { this.chainN++; fx.begin(this, nx, t); busy = this.busy(t); } else this.chainN = 0;
    }
    if (can && !stunned && this.hp > 0) {
      if (busy) {
        const dur = MOVES[this.act].dur, nxt = inp.go && inp.go.key && NEXT[this.act] && NEXT[this.act][inp.go.key];   // pressing the next button of a combo string while the move plays
        if (nxt && t - this.at > dur * .45) this.buf = nxt;
        else if (inp.go && inp.go.name === "special" && ATTACKS.includes(this.act) && t - this.hitAt < 450 && t - this.at > dur * .3 && fx.allowed(this, "special", ground, t)) { this.chainN = 0; this.buf = null; fx.begin(this, "special", t); }   // a landed hit can be cancelled into the special
      }
      else if (airKick) want = this.face * 170;
      else {
        if (inp.dash && ground && t > this.dashCd) { this.dashUntil = t + 170; this.dashDir = inp.dash; this.dashCd = t + 600; fx.dust(this); fx.snd("whoosh"); }
        if (inp.go && fx.allowed(this, inp.go.name, ground, t)) { this.chainN = 0; fx.begin(this, inp.go.name, t); }
        else {
          if (inp.u && ground && !(this.sh && c.form.nojump)) { this.vy = 650; fx.dust(this); }
          const g = this.y <= 0 && this.vy <= 0, blk = inp.blk && g && !this.sh && t >= this.dazeUntil, cr = inp.d && g && !this.sh;
          if (t < this.dashUntil) want = this.dashDir * 540; else if (!blk && !cr) want = ((inp.r ? 1 : 0) - (inp.l ? 1 : 0)) * spd;
          this.setAct(this.sh ? "shadow" : !g ? "jump" : blk ? "block" : cr ? "crouch" : want ? "walk" : "idle", t);
        }
      }
    }
    // melee specials that carry the fighter forward (Viper) and tiny steps in normal attacks
    const m = this.act === "special" && c.sp.kind === "lunge" ? LUNGE : null;
    if (m && this.busy(t) && t - this.at >= m.s && t - this.at < m.e) want = this.face * c.sp.lunge;
    else if (this.busy(t) && this.act !== "fatal") want = this.act === "punch2" || this.act === "kick" || this.act === "kick2" ? this.face * 40 : 0;
    const k = stunned ? 0 : Math.min(1, dt * (ground ? 16 : 4));
    if (stunned || (this.busy(t) && !m)) this.vx *= Math.pow(ground ? .02 : .3, dt); else this.vx += (want - this.vx) * k;
    if (this.act === "fatal") this.vx = 0;
    this.x = clamp(this.x + this.vx * dt, 30, W - 30);
    if (!this.sh && t >= this.rootUntil && foe.hp > 0 && Math.abs(this.x - foe.x) < MINGAP && this.y < 40 && foe.y < 40) { const push = (MINGAP - Math.abs(this.x - foe.x)) * (fx.cpu ? .5 : 1); this.x += (this.x >= foe.x ? 1 : -1) * push; this.x = clamp(this.x, 30, W - 30); }
    if (this.y > 0 || this.vy > 0) {
      const was = this.vy; this.vy -= GRAV * dt; this.y += this.vy * dt;
      if (this.y < 0) { this.y = 0; this.vy = 0; this.land = t; if (was < -300) { fx.dust(this, 1); fx.shake(2); } }
    }
  }
}

/* ------------------------------------------------------------------ pose: every move is a few keyframes */
function pose(f, act, el, t) {
  const u = Math.min(1, el / ((MOVES[act] && MOVES[act].dur) || 1)), br = Math.sin(t / 260), ph = t / 105 * (f.mv < -20 ? -.7 : 1);
  const Q = { hip: [0, -46 + br * 1.2], sh: [3, -86 + br * 1.6], fh: [24, -78 + br * 2], bh: [10, -74 - br * 2], ff: [22, 0], bf: [-20, 0], rot: 0, dy: 0, tip: null, hd: 0, sq: 1 };
  const sq = t - f.land; if (sq < 140 && f.y <= 0) Q.sq = 1 - .12 * Math.sin(sq / 140 * Math.PI);
  switch (act) {
    case "idle": { const sw = Math.sin(t / 700) * 2; Q.hip[0] = sw; Q.sh[0] = 3 + sw * .6; Q.hip[1] = -46 + br * 1.6; break; }
    case "walk": { const s = Math.sin(ph), c = Math.cos(ph); Q.ff = [18 + s * 24, -Math.max(0, c) * 18]; Q.bf = [-18 - s * 24, -Math.max(0, -c) * 18]; Q.hip[1] = -46 - Math.abs(s) * 3; Q.sh[0] = 3 + (f.mv > 0 ? 5 : -1); Q.fh = [24 - s * 6, -80]; Q.bh = [10 + s * 6, -76]; break; }
    case "jump": if (f.vyE >= 0) { Q.ff = [28, -36]; Q.bf = [-6, -28]; Q.fh = [30, -100]; Q.bh = [-4, -94]; Q.hip[1] = -52; } else { Q.ff = [22, -16]; Q.bf = [-14, -10]; Q.fh = [36, -86]; Q.bh = [-14, -82]; } break;
    case "crouch": { const k = Math.min(1, el / 110); Q.hip = [-2, lerp(-46, -26, k)]; Q.sh = [lerp(3, 7, k), lerp(-86, -56, k)]; Q.fh = [26, lerp(-78, -58, k)]; Q.bh = [12, lerp(-74, -54, k)]; Q.ff = [lerp(22, 26, k), 0]; Q.bf = [lerp(-20, -22, k), 0]; break; }
    case "block": { const k = Math.min(1, el / 90); Q.fh = [lerp(24, 20, k), lerp(-78, -100, k)]; Q.bh = [lerp(10, 14, k), lerp(-74, -88, k)]; Q.sh[0] = 3 - k * 3; Q.ff = [16, 0]; Q.bf = [-18, 0]; break; }
    case "punch": Q.fh = [K(u, [[0, 24], [.2, 2], [.42, 100], [.62, 100], [1, 24]]), K(u, [[0, -78], [.2, -72], [.42, -88], [.62, -88], [1, -78]])]; Q.sh[0] = K(u, [[0, 3], [.2, -7], [.42, 15], [.62, 15], [1, 3]]); Q.hip[0] = K(u, [[0, 0], [.2, -5], [.42, 9], [1, 0]]); Q.bh = [K(u, [[0, 10], [.2, -2], [.5, -6], [1, 10]]), -80]; Q.tip = Q.fh; break;
    case "punch2": Q.bh = [K(u, [[0, 10], [.2, -6], [.42, 104], [.62, 104], [1, 10]]), K(u, [[0, -74], [.2, -70], [.42, -92], [.62, -92], [1, -74]])]; Q.sh[0] = K(u, [[0, 3], [.2, -9], [.42, 18], [.62, 18], [1, 3]]); Q.hip[0] = K(u, [[0, 0], [.2, -6], [.42, 12], [1, 0]]); Q.fh = [14, -90]; Q.tip = Q.bh; break;
    case "kick": Q.ff = [K(u, [[0, 22], [.3, 34], [.52, 108], [.68, 108], [1, 22]]), K(u, [[0, 0], [.3, -48], [.52, -70], [.68, -70], [1, 0]])]; Q.sh[0] = K(u, [[0, 3], [.3, -5], [.52, -16], [.72, -10], [1, 3]]); Q.hip[0] = K(u, [[0, 0], [.3, -6], [.52, -8], [1, 0]]); Q.fh = [22, -92]; Q.bh = [2, -88]; Q.tip = Q.ff; break;
    case "kick2": Q.ff = [K(u, [[0, 22], [.28, 30], [.5, 112], [.7, 112], [1, 22]]), K(u, [[0, 0], [.28, -58], [.5, -96], [.7, -96], [1, 0]])]; Q.sh[0] = K(u, [[0, 3], [.28, -8], [.5, -22], [.75, -12], [1, 3]]); Q.hip[0] = K(u, [[0, 0], [.3, -8], [.5, -10], [1, 0]]); Q.dy = K(u, [[0, 0], [.4, 6], [1, 0]]); Q.fh = [16, -96]; Q.bh = [-2, -92]; Q.tip = Q.ff; break;
    case "upper": Q.hip[1] = K(u, [[0, -46], [.25, -30], [.5, -52], [1, -46]]); Q.fh = [K(u, [[0, 24], [.25, 12], [.5, 50], [.78, 42], [1, 24]]), K(u, [[0, -78], [.25, -44], [.5, -156], [.78, -146], [1, -78]])]; Q.sh = [K(u, [[0, 3], [.25, -2], [.5, 16], [1, 3]]), K(u, [[0, -86], [.25, -66], [.5, -90], [1, -86]])]; Q.dy = K(u, [[0, 0], [.25, 0], [.5, 18], [1, 0]]); Q.tip = Q.fh; break;
    case "sweep": Q.hip = [-6, K(u, [[0, -46], [.25, -22], [.72, -22], [1, -46]])]; Q.sh = [-4, K(u, [[0, -86], [.25, -60], [.72, -60], [1, -86]])]; Q.ff = [K(u, [[0, 22], [.3, 40], [.5, 118], [.72, 118], [1, 22]]), K(u, [[0, 0], [.3, -4], [.5, -9], [.72, -9], [1, 0]])]; Q.bf = [-26, 0]; Q.fh = [20, -58]; Q.bh = [-8, -62]; Q.tip = Q.ff; break;
    case "jkick": Q.ff = [78, -40]; Q.bf = [-2, -30]; Q.fh = [-8, -94]; Q.bh = [-20, -86]; Q.sh = [-6, -88]; Q.tip = Q.ff; break;
    case "special": if (f.c.sp.kind === "lunge") { Q.hip[1] = K(u, [[0, -46], [.2, -34], [.4, -40], [1, -46]]); Q.sh = [K(u, [[0, 3], [.2, -6], [.4, 22], [.7, 22], [1, 3]]), -78]; Q.fh = [K(u, [[0, 24], [.2, 8], [.4, 96], [.7, 96], [1, 24]]), -70]; Q.bh = [K(u, [[0, 10], [.2, 6], [.4, 70], [.7, 70], [1, 10]]), -84]; Q.ff = [34, 0]; Q.bf = [-30, 0]; Q.tip = Q.fh; break; }
      Q.hip[1] = K(u, [[0, -46], [.35, -38], [.5, -46], [1, -46]]); Q.fh = [K(u, [[0, 24], [.35, 6], [.5, 76], [.78, 76], [1, 24]]), K(u, [[0, -78], [.35, -70], [.5, -82], [.78, -82], [1, -78]])]; Q.bh = [K(u, [[0, 10], [.35, 12], [.5, 60], [.78, 60], [1, 10]]), K(u, [[0, -74], [.35, -66], [.5, -76], [.78, -76], [1, -74]])]; Q.sh[0] = K(u, [[0, 3], [.35, -4], [.5, 12], [1, 3]]); break;
    case "super": Q.hip[1] = K(u, [[0, -46], [.45, -36], [.6, -46], [1, -46]]); Q.fh = [K(u, [[0, 24], [.45, 12], [.6, 86], [.85, 86], [1, 24]]), K(u, [[0, -78], [.45, -150], [.6, -86], [.85, -86], [1, -78]])]; Q.bh = [K(u, [[0, 10], [.45, -4], [.6, 70], [.85, 70], [1, 10]]), K(u, [[0, -74], [.45, -146], [.6, -82], [.85, -82], [1, -74]])]; Q.sh[0] = K(u, [[0, 3], [.45, -6], [.6, 14], [1, 3]]); break;
    case "hit": { const k = Math.min(1, el / 300); Q.sh[0] = K(k, [[0, 3], [.2, -18], [1, 0]]); Q.hip[0] = K(k, [[0, 0], [.2, -6], [1, 0]]); Q.fh = [K(k, [[0, 24], [.2, 6], [1, 14]]), -62]; Q.bh = [-14, -66]; Q.rot = K(k, [[0, 0], [.2, -.22], [1, -.04]]); Q.hd = -6; break; }
    case "down": { const k = Math.min(1, el / 850); Q.rot = K(k, [[0, 0], [.16, -1.5], [.34, -1.42], [.78, -1.5], [1, 0]]); Q.fh = [18, -60]; Q.bh = [-6, -70]; break; }
    case "ko": { const k = Math.min(1, el / 520), b = k < .7 ? Math.pow(k / .7, 2) : 1 - Math.sin((k - .7) / .3 * Math.PI) * .07; Q.rot = -1.5 * b; Q.fh = [20, -58]; Q.bh = [-8, -64]; Q.ff = [24, 0]; Q.bf = [-4, 0]; break; }
    case "dizzy": { const sw = Math.sin(t / 240) * 4; Q.hip = [-6, -24]; Q.sh = [4 + sw, -52]; Q.fh = [16, -26]; Q.bh = [4, -24]; Q.ff = [30, 0]; Q.bf = [-24, 0]; Q.hd = 6; break; }
    case "fatal": Q.fh = [10, -148 + Math.sin(t / 80) * 3]; Q.bh = [-10, -144 + Math.sin(t / 80 + 1) * 3]; Q.sh = [0, -88]; break;
    case "win": Q.fh = [22, -146 + Math.sin(t / 140) * 4]; Q.bh = [-6, -142 - Math.sin(t / 140) * 4]; Q.sh = [0, -88]; Q.hip[1] = -46 + Math.sin(t / 140) * 2; break;
  }
  Q.head = [Q.sh[0] + 2 + Q.hd, Q.sh[1] - 17]; if (!Q.tip) Q.tip = Q.fh; return Q;
}

/* ------------------------------------------------------------------ skeleton helpers (the 3D renderer builds bodies from these) */
function ik(sx, sy, hx, hy, a, b, dir) {
  let dx = hx - sx, dy = hy - sy, d = Math.hypot(dx, dy) || 1; const m = a + b - .5; if (d > m) { dx *= m / d; dy *= m / d; hx = sx + dx; hy = sy + dy; d = m; }
  const q = (a * a - b * b + d * d) / (2 * d), h = Math.sqrt(Math.max(0, a * a - q * q)); return [sx + dx * q / d + dy / d * h * dir, sy + dy * q / d - dx / d * h * dir, hx, hy];
}
function viewAct(f, isMe, S) {
  if (S && (S.phase === "round" || S.phase === "finish" || S.phase === "over") && f.hp > 0 && f.act === "idle" && (isMe ? S.foe : S.me).hp <= 0) return "win";
  return f.act;
}
/* ------------------------------------------------------------------ particles, projectiles, finishing moves */
/* all effects (sparks, dust, blood) live in the 3D scene: this just forwards them */
const pfx = {
  burst(x, y, n, col, spd, life) { if (window.Kombat3D) window.Kombat3D.spark(x, y, n, col, spd, life); },
  trail(x, yUp, col) { if (window.Kombat3D) window.Kombat3D.spark(x, GY - yUp, 1, col, 40, .3); },
};
/* ---------------------------------------------------------------- HUD */
function bar(x, w, hp, mx, lg, name, wins, right, meter, combo, col, blink) {
  rect("#000", x - 3, 12, w + 6, 26); rect("#5a1520", x, 15, w, 20);
  const lw = w * lg / mx, bw = w * hp / mx; rect("#e8553a", right ? x + w - lw : x, 15, lw, 20); rect(hp / mx > .5 ? "#35c244" : hp / mx > .25 ? "#e8b445" : "#e03a3a", right ? x + w - bw : x, 15, bw, 20); rect("rgba(255,255,255,.25)", right ? x + w - bw : x, 15, bw, 6);
  if (meter != null) { rect("#000", x - 2, 41, w * .5 + 4, 10); const mw = w * .5 * meter / 100; rect(meter >= 100 && blink ? "#fff" : "#58b4ff", right ? x + w - mw : x, 43, mw, 6); }
  g2.font = "700 14px Inter,system-ui,sans-serif"; g2.textAlign = right ? "right" : "left"; const nx = right ? x + w : x; g2.fillStyle = "#000"; g2.fillText(name, nx + 1, 66); g2.fillStyle = "#f2d28a"; g2.fillText(name, nx, 65);
  for (let i = 0; i < 2; i++) { const cx = right ? x + w - 8 - i * 20 : x + 8 + i * 20; g2.fillStyle = i < wins ? "#e8b445" : "#2a1f33"; g2.beginPath(); g2.arc(cx, 80, 7, 0, 7); g2.fill(); g2.strokeStyle = "#e8b445"; g2.lineWidth = 1.5; g2.stroke(); }
  if (combo >= 2) { g2.fillStyle = "#e8b445"; g2.font = "800 22px Inter,system-ui,sans-serif"; g2.fillText(combo + " HITS", nx, 110); }
}

let load3dCbs = [], loading3d = false;
function ready3d(cb) {   // the 3D renderer is part of the game: load it once, then run cb(ok)
  if (window.Kombat3D) return cb(true);
  load3dCbs.push(cb); if (loading3d) return; loading3d = true;
  const done = ok => { loading3d = false; const l = load3dCbs; load3dCbs = []; l.forEach(f => f(ok)); };
  const el = document.createElement("script"); el.src = "/static/kombat3d.js?v=" + encodeURIComponent((ctx && ctx.build) || "1");
  el.onload = () => done(!!window.Kombat3D); el.onerror = () => done(false); document.head.append(el);
}
const pref = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v === "1"; } catch (e) { return d; } };
function setPref(k, v) { try { localStorage.setItem(k, v ? "1" : "0"); } catch (e) { } }
const LOOKS = [["stack", "Pixel"], ["chunk", "Chunky"], ["smooth", "Smooth"]];
function curLook() { let v = "stack"; try { v = localStorage.getItem("kb-look2") || "stack"; } catch (e) { } return LOOKS.some(l => l[0] === v) ? v : "stack"; }
function applyLook() { const v = curLook(); if (window.Kombat3D) window.Kombat3D.look = v; const b = D && D.root.querySelector('[data-a="look"]'); if (b) b.textContent = "Look: " + LOOKS.find(l => l[0] === v)[1]; }
function cycleLook() { const i = LOOKS.findIndex(l => l[0] === curLook()); try { localStorage.setItem("kb-look2", LOOKS[(i + 1) % LOOKS.length][0]); } catch (e) { } applyLook(); }
function labels() { applyLook(); if (!D) return; const b = D.root.querySelector('[data-a="gore"]'); if (b) b.textContent = "Blood: " + (E && E.gore === false ? "Off" : "On"); }

/* ------------------------------------------------------------------ the match */
const DIFF = [{ rt: 470, agg: .3, blk: .2, dodge: .12 }, { rt: 290, agg: .5, blk: .42, dodge: .38 }, { rt: 170, agg: .72, blk: .68, dodge: .62 }];
const snd = (f, d, ty = "square", g = .07) => { try { ctx && ctx.tone(f, d, 0, ty, g); } catch (e) { } };
const fx = {
  cpu: false,
  snd: k => ({ whoosh: () => snd(520, .08, "triangle", .04), punch: () => snd(150, .09, "square", .08), kick: () => snd(110, .12, "square", .09), boom: () => snd(80, .22, "sawtooth", .1), block: () => snd(700, .08, "triangle", .06), fire: () => snd(260, .25, "sawtooth", .05), ko: () => snd(70, .5, "sine", .14), bell: () => snd(660, .5, "sine", .08), ready: () => snd(780, .12, "triangle", .08) }[k] || (() => 0))(),
  dust(f, big) { pfx.burst(f.x, GY - 3, big ? 10 : 6, "#d8c9a8", big ? 160 : 100, .32, 200); },
  shake(n) { if (E) E.shake = Math.max(E.shake, n); },
  allowed(f, name, ground, t) {
    if (name === "shadow") return !!f.c.form && ground && (f.sh || t - f.shEnd > f.c.form.cd);
    if (name === "jkick") return !ground && f.y > 25 && !f.sh; if (!ground) return false;
    if (name === "special") return f.sh ? !!f.c.bind && t - f.bindAt > 3500 : t - f.lastSp > f.c.sp.cd; if (name === "super") return !f.sh && f.meter >= 100; return true;
  },
  begin(f, name, t) {
    if (name === "shadow") { if (f.sh) exitShadow(f, t); else { f.sh = true; f.shAt = t; f.shUntil = t + f.c.form.dur; f.setAct("shadow", t); f.aid++; fx.dust(f, 1); fx.snd("whoosh"); } return; }
    f.start(name, t); if (f.sh) f.act = name;
    if (name === "special") { if (f.sh) { f.bindAt = t; fx.snd("whoosh"); E.spawns.push({ t: t + 260, f, p: { kind: "bind" } }); } else { f.lastSp = t; fx.snd("fire"); if (f.c.sp.kind !== "lunge") queueSpecial(f, t); } }
    else if (name === "super") { f.meter = 0; E.spawns.push({ t: t + 350, f, p: SUP }); E.dimUntil = performance.now() + 900; fx.shake(8); fx.snd("boom"); }
    else fx.snd("whoosh");
  },
};
/* each fighter's special is their element's own power, not a reskinned fireball */
function queueSpecial(f, t) {
  const p = f.c.sp;
  if (p.kind === "volley") p.hs.forEach((h, i) => E.spawns.push({ t: t + 250 + i * 120, f, p: Object.assign({}, p, { h }) }));
  else E.spawns.push({ t: t + (p.kind === "sky" ? 150 : 250), f, p });
}
function launchSpawn(q, t) {
  const f = q.f, p = q.p, V = f === E.me ? E.foe : E.me;
  if (p.kind === "bind") { if (V === E.me || E.cpu) tryBind(f, V, t); return; }
  if (p.kind === "sky") { E.zones.push({ kind: "sky", x: V.x, t0: t + p.tele, t1: t + p.tele + 160, owner: f, p, done: false, tel: t }); return; }
  if (p.kind === "pillars") { for (let i = 0; i < p.n; i++) E.zones.push({ kind: "pillar", x: f.x + f.face * (70 + i * p.gap), t0: t + i * p.delay, t1: t + i * p.delay + 420, owner: f, p, done: false }); return; }
  E.balls.push({ x: f.x + f.face * 60, d: f.face, owner: f, t0: t, p, sx: f.x + f.face * 60, back: false, legHit: false });
}
/* the special used inside element form: it ties the opponent down so they can be hit freely */
function tryBind(A, V, t) {
  const b = A.c.bind; if (!b || V.hp <= 0 || V.sh || E.phase !== "fight" || t < V.bindImmune || V.y > 30 || Math.abs(A.x - V.x) > b.range) return false;
  V.rootUntil = t + b.dur; V.bindImmune = t + b.dur + 1200; V.bindKind = A.c.form.kind; V.setAct("idle", t); V.vx = 0; V.lock = Math.min(V.lock, t);
  if (b.dot) V.dot = { A, until: t + b.dur, next: t + 300, d: b.dot.d }; if (b.frozen) V.frozenUntil = t + b.dur;
  fx.snd("boom"); fx.shake(4); say(b.name.toUpperCase(), 700); return true;
}
const ballDodge = (b, V) => { const p = b.p; if (p.low) return V.y >= 26; if (p.h === undefined) return V.act === "crouch" || V.y >= 100; if (p.h < 20) return V.y >= 26; if (p.h < 90) return V.act === "crouch" || V.y >= 100; return V.act === "crouch"; };
function exitShadow(f, t) { f.sh = false; f.shOut = t; f.shEnd = t; f.setAct("idle", t); fx.dust(f, 1); }
const take = k => { if (!E) return false; const v = E.edge[k]; E.edge[k] = false; return !!v; };
const HELD = {}, MAP = { KeyA: "L", ArrowLeft: "L", KeyD: "R", ArrowRight: "R", KeyW: "U", ArrowUp: "U", Space: "U", KeyS: "D", ArrowDown: "D", ShiftLeft: "B", ShiftRight: "B", KeyH: "B", KeyV: "B", KeyJ: "P", KeyZ: "P", KeyK: "Kk", KeyX: "Kk", KeyL: "S", KeyC: "S", KeyU: "X", KeyF: "F", KeyQ: "Sh", KeyE: "Sh" };
function press(k, down) { if (down && !HELD[k]) { if (E) { E.edge[k] = true; if (k === "L" || k === "R") { const n = performance.now(), key = "t" + k; if (n - (E.tap[key] || 0) < 260) E.wantDash = k === "L" ? -1 : 1; E.tap[key] = n; } } } HELD[k] = down; }
function onKey(e, down) {
  if (!E || !D || !ctx) return; const tg = e.target && e.target.tagName; if (tg === "INPUT" || tg === "TEXTAREA") return;
  const k = MAP[e.code]; if (!k) return; e.preventDefault(); if (e.repeat) return; press(k, down);
}
const kd = e => onKey(e, true), ku = e => onKey(e, false), blurAll = () => { for (const k in HELD) HELD[k] = false; };
function humanInp() {
  const me = E.me; let go = null;
  if (take("P")) go = { name: HELD.D ? "upper" : "punch", key: "P" };
  else if (take("Kk")) go = { name: HELD.D ? "sweep" : me.y > 0 ? "jkick" : "kick", key: "K" };
  else if (take("S")) go = { name: "special" }; else if (take("X")) go = { name: "super" }; else if (take("Sh")) go = { name: "shadow" };
  const inp = { l: HELD.L, r: HELD.R, u: HELD.U, d: HELD.D, blk: HELD.B, go, dash: E.wantDash };
  E.wantDash = 0; return inp;
}
function aiStep(dt, t) {
  const b = E.foe, me = E.me, d = DIFF[E.diff], dist = Math.abs(me.x - b.x), ground = b.y <= 0 && b.vy <= 0, ai = E.ai, inp = { l: 0, r: 0, u: 0, d: 0, blk: 0, go: null, dash: 0 };
  const toward = b.face > 0 ? "r" : "l", away = b.face > 0 ? "l" : "r";
  if (E.phase === "fight" && b.hp > 0 && t >= b.lock && !b.busy(t) && !(b.act === "jkick" && !ground)) {
    if (t >= ai.next) {
      ai.next = t + d.rt * rnd(.6, 1.4);
      const threat = ATTACKS.includes(me.act) && dist < 170, ball = E.balls.find(q => q.owner === me && Math.abs(q.x - b.x) < 280 && (b.x - q.x) * q.d > 0), sp = fx.allowed(b, "special", ground, t);
      if (b.sh && b.c.bind && dist < b.c.bind.range - 20 && fx.allowed(b, "special", ground, t) && Math.random() < .6) inp.go = { name: "special" };
      else if (ball && Math.random() < d.dodge) { if (Math.random() < .55 || ball.p.low) { ai.mode = ball.p.low ? "jump" : "crouch"; ai.until = t + 450; } else { ai.mode = "jump"; ai.until = t + 200; } }
      else if (threat && Math.random() < d.blk) { ai.mode = "block"; ai.until = t + 350; }
      else if (dist > 270) { if (sp && Math.random() < .45) inp.go = { name: "special" }; else { ai.mode = "approach"; ai.until = t + 500; } }
      else if (dist > 125) { const r = Math.random(); if (b.c.form && !b.sh && dist < 220 && fx.allowed(b, "shadow", ground, t) && Math.random() < .35) inp.go = { name: "shadow" }; else if (r < .4 * d.agg && ground && !b.sh) { b.vy = 620; inp.go = { name: "jkick" }; } else if (r < .5 && sp) inp.go = { name: "special" }; else { ai.mode = "approach"; ai.until = t + 350; } }
      else if (Math.random() < d.agg + .2) { const r = Math.random(); inp.go = { name: dist > 95 ? (r < .55 ? "kick" : "sweep") : r < .3 ? "punch" : r < .55 ? "kick" : r < .8 ? "upper" : "sweep" }; }
      else if (Math.random() < .4) { ai.mode = "retreat"; ai.until = t + 350; } else { ai.mode = "block"; ai.until = t + 300; }
    }
    if (!inp.go && t < ai.until) {
      if (ai.mode === "approach" && dist > 90) inp[toward] = 1; else if (ai.mode === "retreat") inp[away] = 1; else if (ai.mode === "block") inp.blk = 1;
      else if (ai.mode === "crouch") inp.d = 1; else if (ai.mode === "jump") { inp.u = 1; ai.until = 0; }
    }
  }
  E.aiInp = inp;
}
function onHit(V, d, blk) {
  V.hurtAt = E.gt; const rt = performance.now(), mine = V === E.me, big = d >= 16;
  E.holdUntil = rt + (blk ? 30 : 40 + d * 3); E.shake = Math.max(E.shake, blk ? 2 : d * .8);
  if (window.Kombat3D) window.Kombat3D.hit(E, V, d, blk, V.hp <= 0 && E.phase === "fight");
  fx.snd(blk ? "block" : big ? "boom" : d >= 10 ? "kick" : "punch");
  if (E.gt - E.cmb.t > 1300) E.cmb.me = E.cmb.foe = 0; E.cmb.t = E.gt; if (mine) { E.cmb.foe++; E.cmb.me = 0; } else { E.cmb.me++; E.cmb.foe = 0; }
  E.me.meter = Math.min(100, E.me.meter + d * (mine ? .8 : 1.3)); try { ctx.buzz(mine ? (blk ? 15 : 35) : 10); } catch (e) { }
  if (V.hp <= 0 && E.phase === "fight") { E.slowUntil = rt + 1100; E.shake = 14; fx.snd("ko"); say("K.O.", 1500); pfx.burst(V.x, GY - 80, 30, "#ffd966", 380, .8); }
}
function takeHit(V, A, d, kind, t, proj) {
  if (V.sh) return;   // nothing touches a fighter in element form
  const bound = t < V.rootUntil, dir = V.x >= A.x ? 1 : -1, blk = !bound && V.act === "block" && kind !== "sweep" && kind !== "shade" && kind !== "grip";
  d = Math.round(d * (kind === "ball" ? 1 : A.c.pw)); if (blk) d = Math.max(1, Math.ceil(d * .2)); if (t < V.frozenUntil) d = Math.ceil(d * 1.25);
  V.hp = Math.max(0, V.hp - d); V.hurtAt = t; A.hitAt = t;
  if (!bound && kind !== "grip") V.vx = dir * (blk ? 140 : kind === "punch" || kind === "punch2" ? 110 : kind === "kick" ? 240 : kind === "kick2" ? 200 : kind === "upper" ? 200 : 300);   // light hits barely move the target so a string connects
  if (proj && proj.slow && !blk) V.slowUntil = t + 1300; if (proj && proj.daze && !blk) V.dazeUntil = t + 1200;
  if (V.hp <= 0) { V.act = A.wins >= 1 ? "dizzy" : "ko"; V.at = t; V.lock = t + 1e9; }
  else if (!blk && !bound && kind !== "grip") {   // a bound fighter takes the hit but is not knocked loose
    let lock = 300, launch = 0, down = false; const ty = ["kick", "kick2", "sweep", "jkick", "upper"].includes(A.act) ? "kick" : "punch", st = kind === "shade" ? A.c.strike[ty] : kind === "ender" ? A.c.ender : null;
    if (st) {
      V.vx = dir * (st.kb || 300); if (st.launch) launch = st.launch; if (st.down) down = true; if (st.lock) lock = st.lock; if (st.slow) V.slowUntil = Math.max(V.slowUntil, t + st.slow);
      if (st.dot) V.dot = { A, until: t + st.dot.ms, next: t + 400, d: st.dot.d }; if (st.side) V.sideAt = t; if (kind === "ender") { say(A.c.ender.name, 800); fx.shake(5); }
    } else if (kind === "upper") { launch = 520; lock = 600; } else if (kind === "sweep") down = true;
    if (proj) { if (proj.launch) launch = proj.launch; if (proj.stun) lock = proj.stun; }
    if (launch) { V.vy = launch; lock = Math.max(lock, 650); }
    if (down) { V.setAct("down", t); V.lock = t + 850; } else { V.lock = t + lock; V.act = "hit"; V.at = t; }
  }
  onHit(V, d, blk); if (V === E.me) kickSync();
}
function melee(A, V, t) {
  if (V.hp <= 0 || E.phase !== "fight" || V.sh) return; let m = isMelee(A, A.act); if (!m) return; let kind = A.act;
  if (A.sh) { m = Object.assign({}, m, { r: m.r + A.c.form.reach, d: Math.round(m.d * A.c.form.mult) }); kind = "shade"; }   // from the element form every attack lands and cannot be blocked
  else if (A.chainN >= 2 && ENDERS.includes(A.act) && A.c.ender) { m = Object.assign({}, m, { d: Math.round(m.d * A.c.ender.mult) }); kind = "ender"; }   // the third hit of a string is the fighter's signature ender
  const el = t - A.at; if (el < m.s || el > m.e) return;
  const key = A.slot + ":" + A.aid; if (E.hit.has(key)) return; const dx = (V.x - A.x) * A.face; if (dx <= 0 || dx >= m.r || (!A.sh && !hitOk(A.act, V.act, V.y, A.y))) return;
  E.hit.add(key); takeHit(V, A, m.d, kind, t);
  if (A.act === "special" && A.c.sp.kind === "lunge" && A.c.sp.poison && V.hp > 0) V.dot = { A, until: t + 1200, next: t + 400, d: 2 };
}
/* a fighter in element form drains an opponent inside its field (Shade: only from under their grounded feet) */
function grip(A, V, t) {
  const tk = A.sh && A.c.form.tick; if (!tk || V.hp <= 0 || V.sh || E.phase !== "fight" || (tk.ground && V.y > 0) || Math.abs(A.x - V.x) >= tk.r || t - A.gripT < tk.every) return;
  A.gripT = t; takeHit(V, A, tk.d, "grip", t); if (tk.slow) V.slowUntil = Math.max(V.slowUntil, t + tk.slow); if (tk.dot) V.dot = { A, until: t + tk.dot.ms, next: t + 400, d: tk.dot.d };
}
function say(text, ms = 1400) { if (E) { E.banner = text; E.bannerT = performance.now(); E.bannerUntil = E.bannerT + ms; } }
function later(ms, fn) { E.sched.push({ t: E.gt + ms, fn }); }
function startRound(r) { E.phase = "round"; E.sd = false; E.balls = []; E.zones = []; E.spawns = []; say("ROUND " + r, 1100); fx.snd("bell"); later(1200, () => { E.phase = "fight"; E.roundStart = E.gt; say("FIGHT!", 900); fx.snd("ready"); }); }
function nextRound() {
  const { me, foe } = E; me.reset(me.slot === "p1" ? 200 : 600, me.slot === "p1" ? 1 : -1); E.cmb.me = E.cmb.foe = 0;
  if (E.cpu) { foe.reset(me.slot === "p1" ? 600 : 200, me.slot === "p1" ? -1 : 1); foe.rnd = me.rnd; E.ai.scored = false; E.ai.mode = "idle"; }
  startRound(me.rnd);
}
function winRound() { const { me } = E; me.wins++; me.rnd++; kickSync(); if (me.wins >= 2) beginFinish(true); else { E.phase = "round"; say("ROUND WON", 2000); later(2000, nextRound); } }
function lostRound() { const { me, foe } = E; if (foe.wins >= 2) return beginFinish(false); E.phase = "round"; say("ROUND LOST", 2000); later(2000, () => { me.rnd = foe.rnd; nextRound(); }); }
function beginFinish(iWon) {
  E.phase = "finish"; E.finishUntil = E.gt + 7000; E.iWon = iWon; say("FINISH HIM!", 7000); fx.snd("bell");
  if (E.cpu && !iWon) later(1600, () => { if (E.phase === "finish" && E.foe.act !== "fatal") { E.foe.start("fatal", E.gt); E.foe.fin = 1; E.finishUntil = E.gt + 3900; } });
}
function endMatch() {
  E.phase = "over"; const { me, foe } = E, won = me.wins >= 2; say(won ? "VICTORY" : "DEFEAT", 99999);
  if (E.slot === "p1" && !E.reported) { E.reported = true; const w = {}; w[me.slot] = me.wins; w[foe.slot] = foe.wins;
    ctx.act("/api/move", { move: { finish: { winner: won ? me.slot : foe.slot, wins: w, fatality: !!(me.fin || foe.fin) } } }); }
}
function motion(f, dt) { if (dt <= 0) return; const v = (f.x - f.lx) / dt * f.face, vy = (f.y - f.ly) / dt; f.mv += (v - f.mv) * .25; f.vyE += (vy - f.vyE) * .4; f.lx = f.x; f.ly = f.y; }
function stepEngine(dt, t) {
  const { me, foe } = E;
  const due = E.sched.filter(s => t >= s.t); if (due.length) { E.sched = E.sched.filter(s => t < s.t); due.forEach(s => s.fn()); }   // callbacks may schedule more
  if (E.phase === "wait") return;
  if (E.cpu) aiStep(dt, t); else foe.x += (foe.tx - foe.x) * Math.min(1, dt * 14);
  motion(me, dt); motion(foe, dt);
  me.sim(dt, t, humanInp(), foe, E.phase === "fight" && me.hp > 0, fx);
  if (E.cpu) foe.sim(dt, t, E.aiInp, me, E.phase === "fight" && foe.hp > 0, fx);
  { const due = E.spawns.filter(q => t >= q.t); if (due.length) { E.spawns = E.spawns.filter(q => t < q.t); for (const q of due) launchSpawn(q, t); } }
  if (!E.cpu) {   // a remote fighter's special shows up as a new move number in their record
    const sup = foe.act === "super", spc = foe.act === "special" && (foe.sh || foe.c.sp.kind !== "lunge");
    if ((sup || spc) && !E.seenAid.has(foe.aid)) { E.seenAid.add(foe.aid); if (sup) E.spawns.push({ t: t + 350, f: foe, p: SUP }); else if (foe.sh) E.spawns.push({ t: t + 260, f: foe, p: { kind: "bind" } }); else queueSpecial(foe, t); fx.snd(sup ? "boom" : "fire"); }
  }
  melee(foe, me, t); if (E.cpu) melee(me, foe, t); grip(foe, me, t); if (E.cpu) grip(me, foe, t);
  for (const f of E.cpu ? [me, foe] : [me]) if (f.dot) { if (t >= f.dot.until || f.hp <= 0 || E.phase !== "fight") f.dot = null; else if (t >= f.dot.next) { f.dot.next = t + 400; takeHit(f, f.dot.A, f.dot.d, "grip", t); } }
  E.zones = E.zones.filter(z => {   // delayed strikes: Thunder Call, Flame Pillars
    if (t > z.t1 + 250) return false;
    if (!z.done && t >= z.t0 && t <= z.t1) {
      const V = z.owner === me ? foe : me, local = V === me || E.cpu;
      if (Math.abs(V.x - z.x) < z.p.r + 18 && V.hp > 0 && !V.sh && E.phase === "fight" && (z.kind === "sky" || V.y < 90)) { z.done = true; if (local) takeHit(V, z.owner, z.p.d, "ball", t, z.kind === "pillar" ? { launch: 420 } : { stun: 500 }); pfx.burst(z.x, GY - 70, 16, z.p.col, 300); }
    }
    return true;
  });
  for (const f of E.cpu ? [me, foe] : [me]) if (f.sh && (t >= f.shUntil || E.phase !== "fight" || f.hp <= 0)) exitShadow(f, t);
  E.balls = E.balls.filter(b => {
    if (b.p.kind === "boomerang") { if (!b.back && Math.abs(b.x - b.sx) > b.p.range) { b.back = true; b.legHit = false; } if (b.back) { b.d = Math.sign(b.owner.x - b.x) || 1; if (Math.abs(b.x - b.owner.x) < 28) return false; } }
    b.x += b.d * b.p.v * dt; if (Math.random() < .7) pfx.trail(b.x - b.d * 8, (b.p.h !== undefined ? b.p.h : b.p.low ? 8 : 62) + rnd(-6, 6), b.p.col);
    if (t - b.t0 > (b.p.kind === "boomerang" ? 3200 : 1800) || b.x < -30 || b.x > 830) return false;
    const V = b.owner === me ? foe : me, local = V === me || E.cpu;
    if (b.p.kind === "smoke") b.r = b.p.r + (t - b.t0) * .028;
    if (!b.legHit && Math.abs(b.x - V.x) < (b.r || b.p.r) + 18 && !ballDodge(b, V) && !V.sh) {
      if (local && E.phase === "fight" && V.hp > 0) { takeHit(V, b.owner, b.p.d, "ball", t, b.p); pfx.burst(b.x, GY - 62, 14, b.p.col, 260); if (b.p.kind === "boomerang") { b.legHit = true; return true; } return false; }
      if (!local) { pfx.burst(b.x, GY - 62, 12, b.p.col, 240); if (b.p.kind === "boomerang") { b.legHit = true; return true; } return false; }
    }
    return true;
  });
  if (E.phase === "fight") {
    const left = ROUND_MS - (t - E.roundStart);
    if (foe.wins >= 2 && !E.cpu) beginFinish(false);
    else if (me.hp > 0 && foe.hp <= 0 && me.rnd === foe.rnd) winRound();
    else if (E.cpu && me.hp <= 0 && foe.hp > 0 && !E.ai.scored) { E.ai.scored = true; foe.wins++; foe.rnd++; }
    else if (foe.rnd > me.rnd) lostRound();
    else if (left <= 0 && me.rnd === foe.rnd) {
      const mp = me.hp / me.c.hp, fp = foe.hp / foe.c.hp;   // compare health as a share of each fighter's maximum
      if (mp > fp) { say("TIME!", 1200); winRound(); }
      else if (mp < fp && E.cpu && !E.ai.scored) { E.ai.scored = true; foe.wins++; foe.rnd++; say("TIME!", 1200); }
      else if (mp === fp && !E.sd) { E.sd = true; me.hp = Math.min(me.hp, 1); if (E.cpu) foe.hp = Math.min(foe.hp, 1); say("SUDDEN DEATH", 1600); fx.snd("bell"); }
    }
  } else if (E.phase === "finish") {
    if (E.iWon && take("F") && me.act !== "fatal") { me.start("fatal", t); me.fin = 1; E.finishUntil = t + 3900; E.shake = 16; E.slowUntil = performance.now() + 1100; fx.snd("boom"); kickSync(); }
    if (!E.iWon && foe.act === "fatal") E.finishUntil = Math.max(E.finishUntil, foe.at + 3900);   // let their finisher play out, once
    if (t >= E.finishUntil) endMatch();
  }
}

/* ------------------------------------------------------------------ talking to the other player (via /api/brawl/sync) */
let wakeNet = null;
const kickSync = () => { if (wakeNet) wakeNet(); };
const napNet = ms => new Promise(r => { const t = setTimeout(r, ms); wakeNet = () => { clearTimeout(t); r(); }; });
function buildRec(e) { const m = e.me; return { n: ++e.n, x: Math.round(m.x), y: Math.round(m.y), face: m.face, act: m.act, aid: m.aid, hp: m.hp, wins: m.wins, rnd: m.rnd, fin: m.fin | 0, sh: m.sh ? 1 : 0, rt: e.gt < m.rootUntil ? 1 : 0, cn: m.chainN }; }
async function netLoop(e) {
  let sig = "", sent = 0;
  while (!e.stop) {
    const t0 = performance.now(), m = e.me, s = [Math.round(m.x), Math.round(m.y), m.face, m.act, m.aid, m.hp, m.wins, m.rnd, m.fin, m.sh, e.gt < m.rootUntil ? 1 : 0, m.chainN].join();
    const write = e.phase !== "wait" ? (s !== sig || t0 - sent > 300) : (t0 - sent > 300);
    if (write) { sig = s; sent = t0; }
    try {
      const k = ctx.sess(), r = await ctx.api("/api/brawl/sync", { key: k.key, token: k.token, gen: e.gen, rec: write ? buildRec(e) : null }, 4000);
      e.ping = Math.round(performance.now() - t0); e.fails = 0; applyFoe(e, r);
    } catch (err) {
      if (err.status === 403 || err.status === 404) break;
      e.fails = (e.fails || 0) + 1; if (e.fails > 3) e.offline = true; await sleep(Math.min(2000, 300 * e.fails)); continue;
    }
    await napNet(Math.max(0, 55 - (performance.now() - t0)));
  }
}
function applyFoe(e, r) {
  const o = r && r.opp, f = e.foe; if (!o || typeof o.n !== "number" || o.n <= e.lastN) { if (o) e.offline = false; return; }
  e.lastN = o.n; e.offline = (r.t / 1000 - (o.updated || 0)) > 12;
  if (o.aid !== f.aid || o.act !== f.act) f.at = e.gt;
  const lost = e.phase === "fight" && o.rnd === f.rnd ? f.hp - o.hp : 0, sh = !!o.sh;
  if (sh !== f.sh) { if (sh) f.shAt = e.gt; else f.shOut = e.gt; }
  Object.assign(f, { tx: o.x, y: o.y, face: o.face, act: o.act, aid: o.aid, hp: o.hp, wins: o.wins, rnd: o.rnd, fin: o.fin | 0, sh, chainN: o.cn | 0 });
  if (o.rt) { f.rootUntil = e.gt + 260; f.bindKind = e.me.c.form.kind; }
  if (lost > 0) { e.me.hitAt = e.gt; if (e.me.sh && e.me.act !== "kick" && e.me.c.strike.punch.side) f.sideAt = e.gt; onHit(f, lost, lost <= 6); }
  if (e.phase === "wait") { e.foe.x = o.x; startRound(1); try { ctx.tone(660, .2, 0, "triangle", .08); } catch (x) { } }
}
function startEngine(v) {
  stopEngine(); const st = v.state, slot = v.you, fs = slot === "p1" ? "p2" : "p1";
  const me = new Fighter(slot, st.me, slot === "p1" ? 200 : 600, slot === "p1" ? 1 : -1), foe = new Fighter(fs, st.opp, slot === "p1" ? 600 : 200, slot === "p1" ? -1 : 1);
  me.name = v.names[slot]; foe.name = v.names[fs] || "CPU";
  E = { gen: st.gen, v, slot, me, foe, cpu: !!v.vs_bot, arena: st.arena, phase: "wait", gt: 0, prev: performance.now(), holdUntil: 0, slowUntil: 0, dimUntil: 0, shake: 0, camX: 400, camZ: 1,
    balls: [], spawns: [], zones: [], seenAid: new Set(), hit: new Set(), cmb: { me: 0, foe: 0, t: -9e3 }, sched: [], roundStart: 0, n: 0, lastN: -1, ping: 0, offline: false, stop: false, reported: false,
    finishUntil: 0, edge: {}, tap: {}, wantDash: 0, lag: { me: me.hp, foe: foe.hp }, banner: "", bannerT: 0, bannerUntil: 0, aiInp: {}, ai: { next: 0, mode: "idle", until: 0, scored: false },
    diff: +(localStorage.getItem("kb-diff") || 1), chatSeen: lastChatId(v), unread: 0 };
  E.gore = pref("kb-gore", true); E.q = 1; E.ft = 16; E.lw = W; E.sx = 1; window.Kombat3D.reset(); labels(); D.padLast = null; if (D.btn) setVar(D.btn.Sh, "--c", FORM_COL[E.me.c.form.kind]);
  fx.cpu = E.cpu; g2 = D.cv.getContext("2d"); showArena(true); toggleWide(autoWide(), false);
  addEventListener("keydown", kd); addEventListener("keyup", ku); addEventListener("blur", blurAll);
  if (E.cpu) { foe.x = foe.tx = 600; startRound(1); } else netLoop(E);
  E.raf = requestAnimationFrame(frame);
}
function stopEngine() {
  if (!E) return; E.stop = true; cancelAnimationFrame(E.raf); removeEventListener("keydown", kd); removeEventListener("keyup", ku); removeEventListener("blur", blurAll); blurAll(); kickSync();
  if (ctx && ctx.onWide) ctx.onWide(false); if (D && D.arena) D.arena.classList.remove("wide"); E = null;
}
function frame(rt) {
  if (!E || E.stop) return;
  const rdt = Math.min(.05, (rt - E.prev) / 1000); E.prev = rt; const sc = rt < E.holdUntil ? 0 : rt < E.slowUntil ? .3 : 1, dt = rdt * sc;
  E.ft += (rdt * 1000 - E.ft) * .05; E.slowT = E.ft > 27 ? (E.slowT || 0) + rdt : Math.max(0, (E.slowT || 0) - rdt * .5); E.fastT = E.ft < 12 && E.q < 1 ? (E.fastT || 0) + rdt : 0;
  if (E.slowT > 1.6 && E.q > .5) { E.q = Math.max(.5, +(E.q - .15).toFixed(2)); E.slowT = 0; layout(); } else if (E.fastT > 6) { E.q = Math.min(1, +(E.q + .15).toFixed(2)); E.fastT = 0; layout(); }
  E.gt += dt * 1000; try { stepEngine(dt, E.gt); draw(E.gt, rt, rdt, dt); padUpdate(); } catch (e) { console.error(e); }
  E.raf = requestAnimationFrame(frame);
}
function draw(t, rt, rdt, dt) {
  const { me, foe } = E; if (!g2) return; const lw = E.lw || W, mid = lw / 2, bw = mid - 70, fm = me.c.form;
  E.shake *= Math.pow(.003, rdt); if (E.shake < .2) E.shake = 0;
  g2.setTransform(E.sx || 1, 0, 0, E.sx || 1, 0, 0); g2.save(); window.Kombat3D.render(E, g2, t, rt, rdt, dt); g2.restore();
  if (rt < E.dimUntil) rect("rgba(0,0,0,.3)", 0, 0, lw, H);
  E.lag.me = Math.max(me.hp, E.lag.me - rdt * 35); E.lag.foe = Math.max(foe.hp, E.lag.foe - rdt * 35);
  const L = E.slot === "p1", lf = L ? me : foe, rf = L ? foe : me, ll = L ? E.lag.me : E.lag.foe, rl = L ? E.lag.foe : E.lag.me, blink = Math.floor(t / 150) % 2;
  bar(20, bw, lf.hp, lf.c.hp, ll, (lf.name || "…").toUpperCase(), lf.wins, false, L ? me.meter : null, L ? E.cmb.me : E.cmb.foe, null, blink);
  bar(mid + 50, bw, rf.hp, rf.c.hp, rl, (rf.name || "…").toUpperCase(), rf.wins, true, L ? null : me.meter, L ? E.cmb.foe : E.cmb.me, null, blink);
  { const cd = Math.max(0, fm.cd - (E.gt - me.shEnd)), ready = me.sh || cd <= 0, w = me.sh ? 120 * Math.max(0, (me.shUntil - E.gt) / fm.dur) : ready ? 120 : 120 * (1 - cd / fm.cd), x = L ? 20 : lw - 144, col = { sink: "#a994dc", bolt: "#9fd8ff", flame: "#ff8c1a", spirit: "#7dffb0", ice: "#bfe8ff", mist: "#c77dff", stone: "#d9a441" }[fm.kind];
    rect("#000", x - 2, 124, 124, 12); rect(me.sh ? col : ready ? col : "#4a4458", x, 126, w, 8); g2.font = "700 11px Inter,system-ui,sans-serif"; g2.textAlign = "left"; g2.fillStyle = "#fff"; g2.fillText(me.sh ? "IN " + fm.name.toUpperCase() : ready ? fm.name.toUpperCase() + " [Q]" : fm.name.toUpperCase(), x, 152); }
  const secs = E.phase === "fight" ? Math.max(0, Math.ceil((ROUND_MS - (t - E.roundStart)) / 1000)) : "";
  rect("#000", mid - 34, 12, 68, 34); g2.fillStyle = secs !== "" && secs <= 10 ? "#ff5040" : "#e8b445"; g2.font = "800 24px Inter,system-ui,sans-serif"; g2.textAlign = "center"; g2.fillText(secs === "" ? "--" : secs, mid, 38);
  g2.fillStyle = "rgba(255,255,255,.7)"; g2.font = "11px Inter,system-ui,sans-serif"; g2.textAlign = "right"; g2.fillText((E.cpu ? "Practice" : (E.offline ? "Reconnecting…" : E.ping + " ms")) + (E.q < 1 ? " · " + Math.round(E.q * 100) + "%" : ""), lw - 8, H - 6);
  let text = E.phase === "wait" ? "WAITING FOR " + (foe.name || "OPPONENT").toUpperCase() + "…" : (rt < E.bannerUntil ? E.banner : "");
  if (E.phase === "finish" && !E.iWon && foe.act !== "fatal") text = "FINISH HIM!"; if (E.offline && !E.cpu && E.phase !== "over") text = "OPPONENT LEFT?";
  const fit = (str, px) => { g2.font = "800 " + px + "px Inter,system-ui,sans-serif"; const w = g2.measureText(str).width; return Math.min(1, (lw - 24) / (w + 20)); };
  if (text) { const age = (rt - E.bannerT) / 1000, sc = (1 + Math.max(0, .22 - age) / .22 * .6) * fit(text, 44); g2.save(); g2.translate(mid, 215); g2.scale(sc, sc); g2.font = "800 44px Inter,system-ui,sans-serif"; g2.textAlign = "center"; g2.lineWidth = 9; g2.lineJoin = "round"; g2.strokeStyle = "#000"; g2.strokeText(text, 0, 0); g2.fillStyle = "#e8b445"; g2.fillText(text, 0, 0); g2.restore(); }
  if (E.phase === "finish" && E.iWon && me.act !== "fatal") { const m = "Press F or tap FIN: " + CH[me.ch].fin, k = fit(m, 15); g2.save(); g2.translate(mid, 250); g2.scale(k, k); g2.font = "700 15px Inter,system-ui,sans-serif"; g2.textAlign = "center"; g2.lineWidth = 5; g2.strokeStyle = "#000"; g2.strokeText(m, 0, 0); g2.fillStyle = "#fff"; g2.fillText(m, 0, 0); g2.restore(); }
  if (me.act === "fatal" || foe.act === "fatal") { const w = me.act === "fatal" ? me : foe; if (t - w.at > 500 && t - w.at < 3000) { const m = CH[w.ch].fin, k = fit(m, 30); g2.save(); g2.translate(mid, 160); g2.scale(k, k); g2.font = "800 30px Inter,system-ui,sans-serif"; g2.textAlign = "center"; g2.lineWidth = 7; g2.strokeStyle = "#000"; g2.strokeText(m, 0, 0); g2.fillStyle = "#fff"; g2.fillText(m, 0, 0); g2.restore(); } }
}

/* ------------------------------------------------------------------ interface: fighter select, touch pad, in-arena chat */
const CSS = `
.kb{position:absolute;inset:0;display:flex;flex-direction:column;background:var(--bg);color:var(--ink);font-family:var(--ui);--gold:#e8b445;--red:#c0392b;--jade:#2f9d7d}
.kb-pick{flex:1;min-height:0;overflow:auto;padding:14px 14px 22px}
.kb-pick h2{font:700 22px/1.2 var(--display);margin:2px 0 4px}.kb-note{color:var(--muted);font-size:13px;margin:0 0 12px}
.kb-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(146px,1fr));gap:10px}
.kb-card{position:relative;text-align:left;padding:10px;border:1px solid var(--line);border-radius:16px;background:var(--s1);overflow:hidden;color:var(--ink)}
.kb-card::before{content:"";position:absolute;left:0;right:0;top:0;height:4px;background:var(--fc)}
.kb-card canvas{display:block;width:100%;height:118px}.kb-card b{display:block;font:700 17px/1.2 var(--display)}
.kb-card small{display:block;color:var(--muted);font-size:12px;line-height:1.35;min-height:48px;margin-top:2px}
.kb-st{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--muted);margin-top:4px}.kb-st span{width:34px}
.kb-st i{flex:1;height:5px;border-radius:3px;background:var(--line);position:relative;overflow:hidden}.kb-st s{position:absolute;inset:0 auto 0 0;background:var(--fc)}
.kb-card[aria-pressed=true]{border-color:var(--fc);box-shadow:0 0 0 1px var(--fc) inset}.kb-card:disabled{opacity:.45}
.kb-row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 12px}
.kb-btn{height:42px;padding:0 16px;border:1px solid var(--line);border-radius:12px;background:var(--s1);color:var(--ink);font:600 14px var(--ui)}
.kb-btn.gold{background:var(--gold);border-color:var(--gold);color:#1a1200}
.kb-seg{display:inline-grid;grid-auto-flow:column;gap:4px;padding:4px;border:1px solid var(--line);border-radius:14px}
.kb-seg button{height:34px;padding:0 12px;border:0;border-radius:10px;background:transparent;color:var(--muted);font:500 13px var(--ui)}.kb-seg button[aria-pressed=true]{background:var(--gold);color:#1a1200;font-weight:700}
.kb-arena{flex:1;min-height:0;display:none;flex-direction:column;position:relative}.kb-arena.on{display:flex}
.kb-stage{flex:1;min-height:0;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:6px;position:relative;overflow:hidden}
.kb-cv{display:block;background:#000;border-radius:14px;touch-action:none;flex:none}
.kb-help{font-size:12px;color:var(--muted);text-align:center}
.kb-bar{position:absolute;top:12px;right:12px;display:flex;gap:6px;z-index:3}
.kb-pill{position:relative;height:34px;padding:0 12px;border:1px solid rgba(255,255,255,.35);border-radius:11px;background:rgba(0,0,0,.6);color:#fff;font:600 12px var(--ui)}
.kb-pill.gold{background:var(--gold);border-color:var(--gold);color:#1a1200}.kb-pill b{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;border-radius:9px;background:var(--red);color:#fff;font:700 11px/18px var(--ui);text-align:center}
.kb-pad{--u:calc(clamp(44px,min(14vmin,11vw),68px)*var(--ps,1));display:none;position:relative;flex:none;height:calc(var(--u)*3.55);touch-action:none;user-select:none;-webkit-user-select:none;padding-bottom:env(safe-area-inset-bottom)}
.kb-stick{position:absolute;left:calc(env(safe-area-inset-left) + 8px);bottom:calc(env(safe-area-inset-bottom) + 6px);width:calc(var(--u)*2.8);height:calc(var(--u)*2.8);border-radius:50%;touch-action:none;color:var(--muted)}
.kb-stick svg{display:block;width:100%;height:100%;pointer-events:none}.kb-stick .base{fill:var(--s1);stroke:var(--line);stroke-width:2}.kb-stick .ring{fill:none;stroke:var(--line);stroke-width:1.5;stroke-dasharray:3 5}.kb-stick .arr{fill:currentColor;opacity:.7}
.kb-knob{position:absolute;left:50%;top:50%;width:38%;height:38%;margin:-19% 0 0 -19%;border-radius:50%;background:var(--ink);border:3px solid var(--gold);pointer-events:none;transition:transform 50ms linear}
.kb-acts{position:absolute;right:calc(env(safe-area-inset-right) + 6px);bottom:calc(env(safe-area-inset-bottom) + 4px);width:calc(var(--u)*4);height:calc(var(--u)*3.45)}
.kb-b{--c:var(--gold);--r:1;position:absolute;width:var(--u);height:var(--u);padding:0;border-radius:50%;border:2.5px solid var(--c);background:var(--s1);color:var(--c);display:grid;place-items:center;touch-action:none;-webkit-tap-highlight-color:transparent;transition:transform 60ms}
.kb-b svg{width:56%;height:56%;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}.kb-b svg .f{fill:currentColor;stroke:none}
.kb-b.on{background:var(--c);color:#111;transform:scale(.92)}.kb-b.lg{width:calc(var(--u)*1.2);height:calc(var(--u)*1.2)}.kb-b.sm{width:calc(var(--u)*.84);height:calc(var(--u)*.84)}.kb-b.dim{opacity:.38}
.kb-b.rg::after{content:"";position:absolute;inset:-6px;border-radius:50%;background:conic-gradient(var(--c) calc(var(--r)*360deg),transparent 0);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 3.5px),#000 calc(100% - 3px));mask:radial-gradient(farthest-side,transparent calc(100% - 3.5px),#000 calc(100% - 3px));pointer-events:none}
.kb-b.hot{animation:kbpulse .7s infinite alternate}@keyframes kbpulse{to{transform:scale(1.14)}}
.kb-b[data-k=P]{--c:#e8b445;right:calc(var(--u)*.25);bottom:calc(var(--u)*.1)}.kb-b[data-k=Kk]{--c:#e0523f;right:calc(var(--u)*1.7);bottom:calc(var(--u)*.02)}
.kb-b[data-k=S]{--c:#2f9d7d;right:calc(var(--u)*1.55);bottom:calc(var(--u)*1.3)}.kb-b[data-k=B]{--c:#4a90d9;right:calc(var(--u)*.1);bottom:calc(var(--u)*1.42)}
.kb-b[data-k=X]{--c:#a56bd6;right:calc(var(--u)*2.95);bottom:calc(var(--u)*1.2)}.kb-b[data-k=Sh]{--c:#a994dc;right:calc(var(--u)*3.0);bottom:calc(var(--u)*.05)}
.kb-b[data-k=F]{--c:#ff5040;right:calc(var(--u)*1.05);bottom:calc(var(--u)*2.6)}
@media (pointer:coarse){.kb-pad{display:block}.kb-help{display:none}}
.kb-arena.wide .kb-pad{position:absolute;left:0;right:0;bottom:0;z-index:2;pointer-events:none}.kb-arena.wide .kb-stick,.kb-arena.wide .kb-b{pointer-events:auto}
.kb-arena.wide .kb-b{background:rgba(10,10,14,.42)}.kb-arena.wide .kb-b.on{background:var(--c)}.kb-arena.wide .kb-stick .base{fill:rgba(10,10,14,.32);stroke:rgba(255,255,255,.35)}.kb-arena.wide .kb-stick{color:#fff}.kb-arena.wide .kb-stick .ring{stroke:rgba(255,255,255,.3)}
.kb-arena.wide .kb-help{display:none}.kb-arena.wide .kb-stage{padding:0}.kb-arena.wide .kb-cv{border-radius:0}
.kb-chat{position:absolute;right:12px;top:54px;width:min(320px,calc(100% - 24px));max-height:62%;display:none;flex-direction:column;border:1px solid var(--line);border-radius:16px;background:var(--s1);z-index:4;overflow:hidden}
.kb-chat.on{display:flex}.kb-msgs{flex:1;min-height:90px;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:6px;font-size:13px}
.kb-m{padding:6px 10px;border-radius:12px;background:var(--s2);align-self:flex-start;max-width:90%}.kb-m.me{align-self:flex-end;background:var(--gold);color:#1a1200}.kb-m b{display:block;font-size:11px;opacity:.7}
.kb-q{display:flex;gap:6px;overflow:auto;padding:0 10px 8px}.kb-q button{flex:none;height:30px;padding:0 10px;border:1px solid var(--line);border-radius:15px;background:transparent;color:var(--ink);font:500 12px var(--ui)}
.kb-in{display:flex;gap:6px;padding:8px;border-top:1px solid var(--line)}.kb-in input{flex:1;height:40px;font-size:14px}.kb-in button{height:40px;padding:0 14px;border:0;border-radius:12px;background:var(--gold);color:#1a1200;font:700 13px var(--ui)}
`;
const ICON = {
  P: '<svg viewBox="0 0 24 24"><rect x="7" y="8" width="13" height="11" rx="4"/><path d="M10.5 8v4M14 8v4M17.5 8v4M7 14c1.6 1.2 3.4 1.2 5 0"/><path d="M2.5 10.5h2.5M2 14h3M2.5 17.5H5"/></svg>',
  Kk: '<svg viewBox="0 0 24 24"><path d="M8 4h5v9l7 3v3H8z"/><path d="M3 8h3M2 12h4M3 16h3"/></svg>',
  S: '<svg viewBox="0 0 24 24"><circle cx="15" cy="12" r="5"/><circle class="f" cx="15" cy="12" r="1.8"/><path d="M9 12H3M10.5 8L4.5 6M10.5 16l-6 2"/></svg>',
  B: '<svg viewBox="0 0 24 24"><path d="M12 3l7 3v6c0 4.4-3 7.4-7 9-4-1.6-7-4.6-7-9V6z"/><path d="M12 7v10"/></svg>',
  X: '<svg viewBox="0 0 24 24"><polygon points="12,2.5 14.6,9 21.5,9.3 16.1,13.6 18,20.5 12,16.7 6,20.5 7.9,13.6 2.5,9.3 9.4,9"/></svg>',
  Sh: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 3a4.5 4.5 0 0 1 0 9a4.5 4.5 0 0 0 0 9"/><circle class="f" cx="12" cy="7.5" r="1.1"/></svg>',
  F: '<svg viewBox="0 0 24 24"><path d="M5 11a7 7 0 0 1 14 0v3a2 2 0 0 1-2 2v3H7v-3a2 2 0 0 1-2-2z"/><circle cx="9.5" cy="11.5" r="1.6"/><circle cx="14.5" cy="11.5" r="1.6"/><path d="M10 19v-3M14 19v-3"/></svg>',
};
const LABEL = { P: "Punch", Kk: "Kick", S: "Special", B: "Block", X: "Super", Sh: "Element form", F: "Finishing move" }, BTN = [["P", "lg"], ["Kk", ""], ["S", "rg"], ["B", ""], ["X", "sm rg"], ["Sh", "sm rg"], ["F", "sm dim"]];
const STICK = '<svg viewBox="0 0 160 160"><circle class="base" cx="80" cy="80" r="77"/><circle class="ring" cx="80" cy="80" r="50"/><polygon class="arr" points="80,13 92,31 68,31"/><polygon class="arr" points="147,80 129,92 129,68"/><polygon class="arr" points="80,147 92,129 68,129"/><polygon class="arr" points="13,80 31,92 31,68"/></svg><div class="kb-knob"></div>';
const QUICK = ["Fight me!", "Nice one", "GG", "Too easy", "Rematch?"];
let pickOn = false, lastView = null, chatOpen = false;
const prevF = {};
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
/* the round move control: drag anywhere on it, left/right/up/down fire as soon as the thumb leaves the dead zone */
function bindStick(el) {
  const knob = el.querySelector(".kb-knob"); let id = null;
  const set = (dx, dy, R) => {
    const m = Math.hypot(dx, dy), k = m > R ? R / m : 1, x = dx * k, y = dy * k; if (knob && knob.style) knob.style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px)";
    const nx = x / R, ny = y / R; press("R", nx > .38); press("L", nx < -.38); press("U", ny < -.5); press("D", ny > .5);
  };
  const move = e => { const r = el.getBoundingClientRect(); set(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width * .34); };
  const end = () => { id = null; if (knob && knob.style) knob.style.transform = ""; for (const k of ["L", "R", "U", "D"]) press(k, false); };
  el.addEventListener("pointerdown", e => { e.preventDefault(); id = e.pointerId; try { el.setPointerCapture(id); } catch (x) { } move(e); });
  el.addEventListener("pointermove", e => { if (e.pointerId === id) move(e); });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) el.addEventListener(ev, e => { if (id !== null && e.pointerId === id) end(); else if (ev === "lostpointercapture") end(); });
}
const FORM_COL = { sink: "#a994dc", bolt: "#9fd8ff", flame: "#ff8c1a", spirit: "#7dffb0", ice: "#bfe8ff", mist: "#c77dff", stone: "#d9a441" };
const setVar = (el, k, v) => { try { if (el && el.style && el.style.setProperty) el.style.setProperty(k, v); } catch (e) { } };
const toggleCls = (el, c, on) => { try { if (el && el.classList) el.classList.toggle(c, !!on); } catch (e) { } };
function padUpdate() {   // cooldown rings on special, form and super; the finishing button wakes up when it can be used
  if (!D || !D.btn || !E) return; const me = E.me, f = me.c.form, t = E.gt, last = D.padLast || (D.padLast = {});
  const upd = (key, frac) => { frac = clamp(frac, 0, 1); if (Math.abs((last[key] === undefined ? -1 : last[key]) - frac) > .02) { last[key] = frac; setVar(D.btn[key], "--r", frac.toFixed(3)); } };
  upd("S", me.sh ? (t - me.bindAt) / 3500 : (t - me.lastSp) / me.c.sp.cd); upd("Sh", me.sh ? (me.shUntil - t) / f.dur : (t - me.shEnd) / f.cd); upd("X", me.meter / 100);
  const hot = E.phase === "finish" && E.iWon && me.act !== "fatal"; if (last.hot !== hot) { last.hot = hot; toggleCls(D.btn.F, "hot", hot); toggleCls(D.btn.F, "dim", !hot); }
}
function ensureDom(root) {
  if (!cssDone) { cssDone = true; const st = document.createElement("style"); st.textContent = CSS; document.head.append(st); }
  if (root._kb) { D = root._kb; return; }
  root.innerHTML = `<div class="kb"><div class="kb-pick"></div><div class="kb-arena"><div class="kb-stage"><canvas class="kb-cv" width="${W}" height="${H}"></canvas>
    <div class="kb-bar"><button class="kb-pill gold" data-a="invite">Invite</button><button class="kb-pill" data-a="chat">Chat<b hidden>0</b></button><button class="kb-pill" data-a="look">Look</button><button class="kb-pill" data-a="gore">Blood</button><button class="kb-pill" data-a="pad">Pad: M</button><button class="kb-pill" data-a="wide">Wide</button><button class="kb-pill" data-a="leave">Leave</button></div>
    <div class="kb-chat"><div class="kb-msgs"></div><div class="kb-q">${QUICK.map(q => `<button type="button">${esc(q)}</button>`).join("")}</div><div class="kb-in"><input maxlength="200" placeholder="Say something" autocomplete="off"><button type="button">Send</button></div></div>
    <div class="kb-help">A/D move (tap twice to dash) · W jump · S crouch · Shift block · J punch · K kick · L special · U super · crouch+J uppercut · crouch+K sweep · K in the air flying kick · Q elemental form · F finish</div></div>
    <div class="kb-pad"><div class="kb-stick" role="group" aria-label="Move">${STICK}</div><div class="kb-acts">${BTN.map(([k, c]) => `<button type="button" class="kb-b ${c}" data-k="${k}" aria-label="${LABEL[k]}">${ICON[k]}</button>`).join("")}</div></div></div></div>`;
  const q = s => root.querySelector(s);
  D = root._kb = { root, pick: q(".kb-pick"), arena: q(".kb-arena"), stage: q(".kb-stage"), help: q(".kb-help"), cv: q(".kb-cv"), chat: q(".kb-chat"), msgs: q(".kb-msgs"), input: q(".kb-in input"), badge: q(".kb-pill b") };
  try { if (window.ResizeObserver) new ResizeObserver(() => layout()).observe(D.stage); } catch (e) { }
  addEventListener("resize", layout); addEventListener("orientationchange", () => setTimeout(layout, 120));
  try { matchMedia("(orientation:landscape)").addEventListener("change", () => { if (E && !userWide()) toggleWide(autoWide(), false); }); } catch (e) { }
  ready3d(() => { });   // start fetching the 3D renderer while the fighter select is open
  const pad = q(".kb-pad");
  pad.addEventListener("pointerdown", e => { const b = e.target.closest("[data-k]"); if (!b) return; e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (x) { } press(b.dataset.k, true); b.classList.add("on"); try { ctx.buzz(6); } catch (x) { } });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) pad.addEventListener(ev, e => { const b = e.target.closest("[data-k]"); if (!b) return; press(b.dataset.k, false); b.classList.remove("on"); });
  applyPad(); bindStick(q(".kb-stick")); D.btn = {}; for (const [k] of BTN) D.btn[k] = q('[data-k="' + k + '"]');
  q(".kb-bar").addEventListener("click", e => { const a = e.target.closest("[data-a]"); if (!a) return; const k = a.dataset.a;
    if (k === "invite") ctx.invite(); else if (k === "leave") ctx.leave(); else if (k === "wide") toggleWide(); else if (k === "look") cycleLook(); else if (k === "pad") cyclePad(); else if (k === "gore") { if (E) { E.gore = E.gore === false; setPref("kb-gore", E.gore); labels(); } } else toggleChat(); });
  D.chat.querySelector(".kb-q").addEventListener("click", e => { const b = e.target.closest("button"); if (b) ctx.chat(b.textContent); });
  const send = () => { const t = D.input.value.trim(); if (t) { D.input.value = ""; ctx.chat(t); } };
  D.chat.querySelector(".kb-in button").onclick = send; D.input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); send(); } e.stopPropagation(); });
}
const PADS = [["S", .85], ["M", 1], ["L", 1.22]];
function applyPad() { let i = 1; try { i = clamp(+(localStorage.getItem("kb-pad") ?? 1), 0, 2); } catch (e) { } const pad = D.root.querySelector(".kb-pad"), b = D.root.querySelector('[data-a="pad"]'); setVar(pad, "--ps", PADS[i][1]); if (b) b.textContent = "Pad: " + PADS[i][0]; }
function cyclePad() { let i = 1; try { i = clamp(+(localStorage.getItem("kb-pad") ?? 1), 0, 2); localStorage.setItem("kb-pad", String((i + 1) % 3)); } catch (e) { } applyPad(); }
function showArena(on) { D.arena.classList.toggle("on", on); D.pick.style.display = on ? "none" : ""; pickOn = !on; if (!on) pickLoop(); }
function lastChatId(v) { const c = v.chat || []; return c.length ? c[c.length - 1].i : 0; }
function toggleChat(force) {
  chatOpen = force === undefined ? !chatOpen : force; D.chat.classList.toggle("on", chatOpen);
  if (chatOpen) { if (E) { E.unread = 0; E.chatSeen = lastChatId(lastView || { chat: [] }); } badge(); renderMsgs(lastView); setTimeout(() => D.input.focus({ preventScroll: true }), 50); }
}
function badge() { const n = E ? E.unread : 0; D.badge.hidden = !n; D.badge.textContent = n; }
function renderMsgs(v) {
  if (!v || !chatOpen) return; const you = v.you;
  D.msgs.innerHTML = (v.chat || []).slice(-12).map(m => `<div class="kb-m ${m.s === you ? "me" : ""}"><b>${esc(m.n)}</b>${esc(m.x)}</div>`).join("") || `<div class="kb-m"><b>Tip</b>Say something to your opponent</div>`;
  D.msgs.scrollTop = 1e6;
}
function syncChat(v) {
  const log = v.chat || []; if (!E) return;
  for (const m of log) {
    if (m.i <= E.chatSeen) continue; E.chatSeen = m.i; const f = m.s === E.slot ? E.me : E.foe; f.bubble = { text: m.x, until: E.gt + 4000 };
    if (m.s !== E.slot && !chatOpen) E.unread++;
  }
  badge(); renderMsgs(v);
}
function renderPick(v) {
  const st = v.state, cls = ctx.meta.classes, arenas = ctx.meta.arenas, mine = st.my_pick;
  const sig = [v.status, mine, st.opp_picked, v.vs_bot, st.arena, Object.keys(cls).length].join("|");
  if (D.pickSig === sig) return; D.pickSig = sig;
  const wait = mine ? (v.status === "waiting" ? "Waiting for someone to join. Share the room name or tap Invite." : (v.vs_bot ? "Starting…" : `Waiting for ${esc(v.names[v.you === "p1" ? "p2" : "p1"] || "your opponent")} to choose…`)) : (st.opp_picked ? "Your opponent has chosen. Your turn." : "Pick your fighter. Your opponent cannot see it until you both lock in.");
  D.pick.innerHTML = `<h2>Choose your fighter</h2><p class="kb-note">Arena: <b>${esc(arenas[st.arena] || "")}</b>. ${wait}</p>
    <div class="kb-row">${v.status === "waiting" || !v.vs_bot ? `<button class="kb-btn gold" data-a="invite">Invite a friend</button>` : ""}${v.vs_bot ? `<span class="kb-seg" role="group" aria-label="CPU level">${["Easy", "Normal", "Hard"].map((n, i) => `<button type="button" data-d="${i}" aria-pressed="${(+(localStorage.getItem("kb-diff") || 1)) === i}">${n}</button>`).join("")}</span>` : ""}</div>
    <div class="kb-grid">${Object.entries(cls).map(([id, c]) => `<button class="kb-card" data-id="${id}" style="--fc:${CH[id].c1 === "#c98b62" ? "#d9602a" : CH[id].c1 === "#9a6a3a" ? "#b9852f" : CH[id].c1 === "#3d3850" ? "#a994dc" : CH[id].c1}" aria-pressed="${mine === id}"${mine ? " disabled" : ""}><canvas data-id="${id}" width="300" height="236"></canvas><b>${esc(c.title)}</b><small>${esc(c.blurb)}<br><em>${esc(c.special)}</em></small>
      <div class="kb-st"><span>Speed</span><i><s style="width:${c.spd * 20}%"></s></i></div><div class="kb-st"><span>Power</span><i><s style="width:${c.pow * 20}%"></s></i></div><div class="kb-st"><span>Health</span><i><s style="width:${c.hp / 1.4}%"></s></i></div></button>`).join("")}</div>`;
  D.pick.onclick = e => {
    const c = e.target.closest(".kb-card"), a = e.target.closest("[data-a]"), d = e.target.closest("[data-d]");
    if (a) ctx.invite(); else if (d) { localStorage.setItem("kb-diff", d.dataset.d); D.pick.querySelectorAll("[data-d]").forEach(b => b.setAttribute("aria-pressed", b === d)); }
    else if (c && !c.disabled) ctx.act("/api/move", { move: { pick: c.dataset.id } });
  };
}
function pickLoop() {
  if (!pickOn || !D) return; const t = performance.now();
  if (window.Kombat3D) D.pick.querySelectorAll(".kb-card canvas").forEach(cn => {
    const id = cn.dataset.id, f = prevF[id] || (prevF[id] = new Fighter("p", id, 0, 1)), ph = (t + id.length * 370) % 4200;
    f.act = ph > 3300 && ph < 3300 + 400 ? "kick" : ph > 2200 && ph < 2200 + 280 ? "punch" : "idle"; f.at = ph > 3300 ? t - (ph - 3300) : ph > 2200 ? t - (ph - 2200) : 0;
    window.Kombat3D.preview(cn.getContext("2d"), f, t, cn.width, cn.height);
  });
  requestAnimationFrame(pickLoop);
}
const userWide = () => { try { return localStorage.getItem("kb-wide") !== null; } catch (e) { return false; } };
const autoWide = () => { try { const p = localStorage.getItem("kb-wide"); if (p !== null) return p === "1"; return matchMedia("(orientation:landscape)").matches && matchMedia("(pointer:coarse)").matches; } catch (e) { return false; } };
/* size the canvas to whatever room it has: any aspect from near-square phones to ultrawide, sharp on high-density screens,
 * and rendered at a lower resolution automatically when the device cannot keep up */
function layout() {
  if (!D || !D.cv || !D.stage || !D.arena.classList.contains("on")) return;
  const st = D.stage, cs = getComputedStyle(st), pad = (a, b) => (parseFloat(cs[a]) || 0) + (parseFloat(cs[b]) || 0);
  const help = D.help && D.help.offsetParent ? D.help.offsetHeight + 6 : 0, aw = st.clientWidth - pad("paddingLeft", "paddingRight"), ah = st.clientHeight - pad("paddingTop", "paddingBottom") - help;
  if (!(aw >= 60 && ah >= 60)) return;
  const ar = clamp(aw / ah, 1.15, 2.4), cw = Math.min(aw, ah * ar), ch = cw / ar, dpr = Math.min(window.devicePixelRatio || 1, 2), q = E ? E.q : 1;
  D.cv.style.width = Math.floor(cw) + "px"; D.cv.style.height = Math.floor(ch) + "px";
  const px = clamp(Math.round(cw * dpr * q), 320, 1700), py = Math.round(px / ar); if (D.cv.width !== px || D.cv.height !== py) { D.cv.width = px; D.cv.height = py; }
  if (E) { E.lw = Math.round(H * ar); E.sx = px / E.lw; }
}
const isWide = () => !!(D && D.arena.classList.contains("wide"));
function toggleWide(force, persist = true) { if (!D) return; const on = force === undefined ? !isWide() : force; D.arena.classList.toggle("wide", on); if (ctx && ctx.onWide) ctx.onWide(on); const b = D.root.querySelector('[data-a="wide"]'); if (b) b.textContent = on ? "Compact" : "Wide"; if (persist) { try { localStorage.setItem("kb-wide", on ? "1" : "0"); } catch (e) { } } layout(); setTimeout(layout, 60); }
function update(v, c) {
  ctx = c; ensureDom(c.root); lastView = v; const st = v.state;
  if (st.phase === "fight" && v.status === "active") {
    if (!E || E.gen !== st.gen) {
      if (!D.starting) { D.starting = true; ready3d(ok => {
        D.starting = false; if (!ok) { try { ctx.toast("Could not load the 3D renderer. Reload and try again."); } catch (e) { } return; }
        const cur = lastView; if (cur && cur.state.phase === "fight" && cur.status === "active" && (!E || E.gen !== cur.state.gen)) startEngine(cur); }); }
    } else { E.v = v; syncChat(v); }
  } else if (v.status === "done" && E) { stopEngine(); }
  else if (st.phase === "pick" || v.status === "waiting") { if (E) stopEngine(); showArena(false); renderPick(v); }
}
window.KombatCore = { CH, Fighter, MOVES, ATTACKS, pose, ik, viewAct, SC, GY, W, H, clamp, lerp, rnd, backdrop: (n, t) => (ARENA[n] || ARENA.temple)(t) };
window.Kombat = { update, stop() { stopEngine(); pickOn = false; if (D) { D.pickSig = ""; D.arena.classList.remove("on"); D.chat.classList.remove("on"); chatOpen = false; } }, isWide, toggleWide: () => toggleWide(), layout };
})();
