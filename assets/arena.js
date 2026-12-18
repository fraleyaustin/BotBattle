/* Battle Bots — arena orchestrator: polling, lobby scene, the synced battle
   clock, effects/audio wiring, finale and results. The fight itself is the
   deterministic BBSim; everything drawn or heard here is cosmetic. */
"use strict";

(function () {
  const R = window.BBRender;
  const fx = R.fx;
  const Sim = window.BBSim;
  const Kit = window.BBKit;
  const Sound = window.BBAudio;
  const SPECTATE = window.PAGE === "spectate";
  const W = R.W;
  const H = R.H;
  const TAU = Math.PI * 2;
  const $ = (id) => document.getElementById(id);
  const esc = window.esc;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const S = {
    catalog: null,
    snap: null,
    me: null,
    name: SPECTATE ? "" : window.store.name,
    phase: "lobby", // lobby | battle | finale | results
    battle: null,
    doneKey: null, // startedAt of the last battle we left, so a stale poll can't restart it
    lastNow: 0,
    fails: 0,
    gone: false,
  };
  let Board = null;
  let Lock = null;
  let pollTimer = 0;

  const canvas = $("arena");
  const ctx = canvas.getContext("2d");
  const view = { k: 1, css: 1 };
  let shaking = false;

  const amGM = () => !SPECTATE && !!(S.me && S.me.isGM);
  const teamInfo = (id) => (S.catalog.teams && S.catalog.teams[id]) || null;
  const teamColor = (b, mode) => (mode === "teams" && b.team && teamInfo(b.team) ? teamInfo(b.team).color : null);
  const isMe = (b) => !SPECTATE && b.name.toLowerCase() === S.name.toLowerCase();
  const pan = (x) => (Sound ? Sound.panFor(x) : 0);
  const play = (n, o) => Sound && Sound.play(n, o);

  /* ---------------- Canvas sizing (backing store only — the sim stays 720x480) ---------------- */
  function fit() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    const k = Kit.clamp(Math.round(((rect.width * (window.devicePixelRatio || 1)) / W) * 4) / 4, 1, 2);
    const bw = Math.round(W * k);
    const bh = Math.round(H * k);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    view.k = bw / W;
    view.css = rect.width / W;
  }

  function begin() {
    ctx.setTransform(view.k, 0, 0, view.k, 0, 0);
    ctx.clearRect(0, 0, W, H);
  }

  function applyShake() {
    if (fx.shake > 0.25) {
      const m = fx.shake * view.css;
      canvas.style.transform = `translate(${((Math.random() - 0.5) * 2 * m).toFixed(1)}px,${((Math.random() - 0.5) * 2 * m).toFixed(1)}px)`;
      shaking = true;
    } else if (shaking) {
      canvas.style.transform = "";
      shaking = false;
    }
  }

  function pill(x, y, w, h, fill, stroke) {
    const r = h / 2;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  /* ---------------- Lobby scene: the roster parading around the floor ---------------- */
  const display = new Map();

  function displayBots(players) {
    const seen = new Set();
    const out = [];
    players.forEach((p, i) => {
      seen.add(p.name);
      let b = display.get(p.name);
      if (!b) {
        b = { name: p.name, x: W / 2, y: H / 2, facing: 0, turret: 0, muzzle: 0, alive: true, stealth: false, scanner: false, burnTime: 0, slowTime: 0, burstTimer: 0, sig: "" };
        display.set(p.name, b);
      }
      const sig = JSON.stringify([p.build, p.team]);
      if (b.sig !== sig) {
        b.sig = sig;
        let st;
        try {
          st = Sim.statsFor(p.build);
        } catch {
          st = { maxHp: 100, shieldHp: 0, fuel: 300 };
        }
        Object.assign(b, {
          color: p.build.color || Sim.COLORS[i % Sim.COLORS.length],
          chassisId: p.build.chassis,
          weaponId: p.build.weapon,
          armorId: p.build.armor || "none",
          gadgetId: p.build.gadget || "none",
          cosmetic: p.build.cosmetic,
          icon: p.build.icon,
          team: p.team || 0,
          hp: st.maxHp,
          maxHp: st.maxHp,
          shield: st.shieldHp,
          maxShield: st.shieldHp,
          fuel: st.fuel,
          maxFuel: st.fuel,
        });
      }
      b.locked = p.locked;
      out.push(b);
    });
    for (const key of [...display.keys()]) if (!seen.has(key)) display.delete(key);
    return out;
  }

  function layoutIdle(list, t) {
    const n = list.length;
    const outerN = n <= 9 ? n : Math.ceil(n * 0.62);
    const innerN = n - outerN;
    list.forEach((b, i) => {
      const outer = i < outerN;
      const idx = outer ? i : i - outerN;
      const count = outer ? outerN : innerN;
      const rx = n <= 9 ? 255 : outer ? 280 : 150;
      const ry = n <= 9 ? 150 : outer ? 172 : 84;
      const dir = outer ? 1 : -1;
      const a = (idx / Math.max(1, count)) * TAU + t * 0.14 * dir;
      b.x = W / 2 + Math.cos(a) * rx;
      b.y = H / 2 + 6 + Math.sin(a) * ry;
      b.facing = Math.atan2(Math.cos(a) * ry * dir, -Math.sin(a) * rx * dir);
      b.turret = b.facing + Math.sin(t * 1.7 + i) * 0.5;
    });
  }

  function idleFrame(t, dt) {
    const snap = S.snap;
    if (!snap) return;
    const list = displayBots(snap.players);
    layoutIdle(list, t);
    for (const b of list) fx.botTick(b, dt, t);
    fx.update(dt);
    begin();
    R.drawArena(ctx, snap.arena, t, view.k);
    for (const b of list) R.drawBot(ctx, b, { isMe: isMe(b), teamColor: teamColor(b, snap.mode), icon: Kit.icon(b.icon), t });
    fx.draw(ctx);
    for (const b of list) R.drawBotHud(ctx, b, { isMe: isMe(b), teamColor: teamColor(b, snap.mode), tag: b.locked ? "✅" : "" });
    R.drawArenaTop(ctx, snap.arena, t);
    const ready = snap.players.filter((p) => p.locked).length;
    const lt = Lock && Lock.info();
    const countText = snap.players.length ? `${ready} of ${snap.players.length} locked in` : "Waiting for pilots…";
    if (lt) {
      const colors = { calm: "#ffd166", warn: "#ffb347", urgent: "#ff6b6b", done: "#ff6b6b" };
      const pulse = lt.level === "urgent" ? 1 + Math.sin(t * 9) * 0.05 : 1;
      R.bannerText(ctx, lt.expired ? "TIME'S UP!" : Kit.fmtTime(lt.left), W / 2, H / 2 - 8, 64 * pulse, colors[lt.level], 1, 0.95);
      R.bannerText(ctx, lt.expired ? countText : `${countText} — lock in before time's up!`, W / 2, H / 2 + 34, 19, "#eaf3f6", 1, 0.9);
    } else {
      R.bannerText(ctx, "BATTLE BOTS", W / 2, H / 2 - 8, 46, "#ffd166", 1, 0.92);
      R.bannerText(ctx, countText, W / 2, H / 2 + 28, 20, "#eaf3f6", 1, 0.85);
    }
    applyShake();
  }

  /* ---------------- Battle: events -> effects, sound and feed ---------------- */
  function logKill(d) {
    const B = S.battle;
    const who = d.target.name;
    const burn = d.cause === "burn";
    const text = !d.from ? `${who} burned out` : burn ? `${d.from.name} 🔥 ${who}` : `${d.from.name} ▸ ${who}`;
    if (B) B.feed.push({ text, color: teamColor(d.target, B.mode), t: performance.now() });
    const html = !d.from
      ? `<strong>${esc(who)}</strong> burned out`
      : `<strong>${esc(d.from.name)}</strong> ${burn ? "torched" : "destroyed"} <strong>${esc(who)}</strong>`;
    Board.log(burn ? "🔥" : "💥", html, "kill");
  }

  function onSimEvent(type, d) {
    const B = S.battle;
    switch (type) {
      case "attack":
        fx.shot(d.from, d.target);
        play("shot", { weapon: d.from.weaponId, pan: pan(d.from.x) });
        if (!d.hit) fx.text(d.target.x, d.target.y - 28, "MISS", "#9fb0bd", 12, 0.7);
        break;
      case "dodge":
        fx.text(d.target.x, d.target.y - 28, "DODGE", "#7df9ff", 12, 0.7);
        break;
      case "salvage":
        fx.text(d.bot.x, d.bot.y - 40, `+${Math.round(d.amount)} SALVAGE`, "#7dff9b", 12, 1);
        break;
      case "hit":
        fx.hit(d.target, d.from, d.hull, d.killed);
        play(d.hull < 0.5 ? "shield" : "hit", { amount: d.hull, pan: pan(d.target.x) });
        break;
      case "shieldBreak":
        fx.shieldBreak(d.target);
        play("shieldBreak", { pan: pan(d.target.x) });
        break;
      case "kill":
        if (d.cause === "burn") fx.kill(d.target);
        play("kill", { pan: pan(d.target.x) });
        logKill(d);
        if (B && !B.flags.fb && Sim.firstBlood && Sim.firstBlood.victim === d.target.name) {
          B.flags.fb = true;
          callout(B, "FIRST BLOOD", "#ff4b5c", 1.6, 64, d.from ? d.from.name : "");
        }
        break;
      case "blast":
        fx.blast(d.x, d.y, d.radius);
        play("blast", { pan: pan(d.x) });
        break;
      case "nitro":
        fx.text(d.bot.x, d.bot.y - 34, "NITRO!", "#ff9f1c", 14, 1);
        Board.log("🚀", `<strong>${esc(d.bot.name)}</strong> hit the nitro!`, "nitro");
        break;
      default:
        break;
    }
  }

  function callout(B, text, color, dur, size, sub) {
    B.callout = { text, color, dur, size: size || 64, sub: sub || "", t0: performance.now() };
  }

  // Steps the deterministic sim to `target` seconds; returns true once the fight is decided.
  function stepTo(target) {
    Sim.quiet = target - Sim.simTime > 0.75; // catching up: skip the particles and sound
    let steps = 0;
    let over = false;
    while (Sim.simTime < target && steps < 14000) {
      Sim.tick();
      steps++;
      if (Sim.status().over) {
        over = true;
        break;
      }
    }
    Sim.quiet = false;
    return over;
  }

  /* ---------------- Battle lifecycle ---------------- */
  function startBattle(r, mid) {
    const roster = r.roster && r.roster.length ? r.roster : null;
    const fighters = roster ? r.players.filter((p) => roster.includes(p.name)) : r.players;
    if (!fighters.length) {
      S.doneKey = r.startedAt;
      Kit.toast("That match had no combatants left.", "warn");
      if (amGM()) gm("reset");
      return;
    }
    fx.reset();
    Sim.quiet = false;
    Sim.onEvent = onSimEvent;
    Sim.configure(S.catalog, fighters, r.mode, r.seed, { duration: r.duration });
    const t0 = mid - (r.now - r.startedAt) * 1000;
    S.battle = {
      key: r.startedAt,
      t0,
      mode: r.mode,
      theme: r.arena,
      started: false,
      ended: false,
      late: performance.now() - t0 > 2000,
      flagsInit: false,
      flags: {},
      feed: [],
      callout: null,
      count: null,
      lastTick: null,
      outcome: null,
      finaleAt: 0,
      nextFw: 0,
      resultsHidden: false,
    };
    S.phase = "battle";
    S.doneKey = null;
    $("results").classList.add("hidden");
    Board.invalidate();
    document.body.dataset.tab = "arena";
    Board.log("⚔️", fighters.length === 2 ? `<strong>${esc(fighters[0].name)}</strong> vs <strong>${esc(fighters[1].name)}</strong>` : `Battle started — ${fighters.length} bots in the arena!`, "start");
    syncChrome();
  }

  function toLobby() {
    const B = S.battle;
    if (B) S.doneKey = B.key;
    S.battle = null;
    S.phase = "lobby";
    S.pod = null;
    Sim.quiet = false;
    Sim.onEvent = null;
    fx.reset();
    display.clear();
    $("results").classList.add("hidden");
    $("tauntBanner")?.classList.remove("in");
    Board.invalidate();
    // Pilots head back to the garage to tweak between rounds; the game master stays here with the Start button.
    if (!SPECTATE && !amGM()) {
      Board.log("🔧", "Back in the garage — tweak your bot!", "start");
      Kit.toast("🔧 Back to the garage — tweak your bot!", "info", 2200);
      goGarage(1600);
    } else {
      Board.log("🔄", SPECTATE ? "Back in the garage — pilots are tweaking their bots." : "Everyone is back in the garage.", "start");
    }
    syncChrome();
  }

  let leaving = false;
  function goGarage(delay) {
    if (leaving) return;
    leaving = true;
    setTimeout(() => location.replace("garage.php"), delay || 0);
  }

  function computeOutcome() {
    const ranked = Sim.ranking();
    const alive = ranked.filter((b) => b.alive);
    const teams = Sim.mode === "teams";
    const groups = new Map();
    for (const b of alive) {
      const key = teams && b.team ? `t${b.team}` : `b:${b.name}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b);
    }
    let winners = [];
    let best = -1;
    for (const members of groups.values()) {
      const hp = members.reduce((sum, b) => sum + b.hp, 0);
      if (hp > best) {
        best = hp;
        winners = members;
      }
    }
    if (!winners.length) winners = teams && ranked[0].team ? ranked.filter((b) => b.team === ranked[0].team) : [ranked[0]];
    winners = [...winners].sort((a, b) => b.hp - a.hp);
    const names = new Set(winners.map((b) => b.name));
    const order = [...winners, ...ranked.filter((b) => !names.has(b.name))];
    const winTeam = teams && winners[0].team ? winners[0].team : 0;
    const info = winTeam ? teamInfo(winTeam) : null;
    return {
      ranked: order,
      winners,
      names,
      champion: winners[0],
      winTeam,
      label: info ? `TEAM ${info.name.toUpperCase()} WINS!` : `${winners[0].name.toUpperCase()} WINS!`,
      plain: info ? `Team ${info.name} wins the arena!` : `${winners[0].name} wins the arena!`,
      color: info ? info.color : "#ffd166",
    };
  }

  function beginFinale(ts) {
    const B = S.battle;
    B.ended = true;
    B.finaleAt = ts;
    B.outcome = computeOutcome();
    S.phase = "finale";
    const o = B.outcome;
    play("fanfare");
    fx.confetti(90, o.winTeam ? [o.color, "#ffffff", "#ffd166"] : null);
    Board.invalidate();
    Board.log("🏆", `<strong>${esc(o.plain)}</strong>`, "win");
    reportOutcome(B, o);
    syncChrome();
  }

  async function reportOutcome(B, o) {
    if (!amGM()) return;
    const key = String(B.key);
    if (localStorage.getItem("bb_reported") === key) return;
    localStorage.setItem("bb_reported", key);
    const results = {};
    for (const b of Sim.bots) {
      results[b.name] = { win: o.names.has(b.name), kills: Sim.kills[b.name] || 0, damage: Math.round(Sim.damageDealt[b.name] || 0) };
    }
    const attempt = async (action, data) => {
      for (let i = 0; i < 5; i++) {
        try {
          return await window.api(action, { name: S.name, ...data });
        } catch {
          await sleep(1500);
        }
      }
      return null;
    };
    await attempt("reportResult", { results: JSON.stringify(results) });
    if (B.mode === "tournament") {
      const r = await attempt("advanceBracket", { winner: o.champion.name });
      if (!r || !r.ok) {
        B.advanceFailed = true;
        Kit.toast((r && r.error) || "Could not record the match result — use “Back to the garage”.", "warn", 5000);
        if (S.phase === "results") showResults();
      }
    }
  }

  /* ---------------- Per-frame battle drawing ---------------- */
  function watchers(B) {
    const st = Sim.status();
    const rem = Sim.duration - Sim.simTime;
    if (!B.flagsInit) {
      B.flagsInit = true;
      if (B.late) {
        if (Sim.simTime / Sim.duration > 0.7) B.flags.sd = true;
        if (rem <= 10) B.flags.ten = true;
        if (st.unitsLeft <= 2) B.flags.two = true;
        if (Sim.firstBlood) B.flags.fb = true;
      }
    }
    if (!B.flags.sd && Sim.simTime / Sim.duration > 0.7) {
      B.flags.sd = true;
      callout(B, "SUDDEN DEATH", "#ff9f1c", 1.8, 58, "Bots are closing in!");
    }
    if (!B.flags.two && st.unitsLeft === 2 && Sim.bots.length > 2) {
      B.flags.two = true;
      callout(B, Sim.mode === "teams" ? "LAST TWO TEAMS" : "FINAL TWO", "#4dd2ff", 1.6, 58);
    }
    if (!B.flags.ten && rem <= 10) {
      B.flags.ten = true;
      callout(B, "10 SECONDS", "#ff4b5c", 1.2, 54);
    }
    if (rem <= 5) {
      const sec = Math.ceil(rem);
      if (B.lastTick !== sec) {
        B.lastTick = sec;
        play("tick");
      }
    }
  }

  function drawHud(B, t) {
    ctx.save();
    const rem = Math.max(0, Sim.duration - Sim.simTime);
    const urgent = B.started && !B.ended && rem <= 10;
    const pulse = urgent ? 0.5 + 0.5 * Math.sin(t * 8) : 0;
    pill(W / 2 - 62, 10, 124, 32, urgent ? `rgba(${Math.round(110 + pulse * 110)},12,24,.9)` : "rgba(8,14,18,.78)", "rgba(255,255,255,.18)");
    ctx.font = R.FONT_M(20);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = urgent ? "#ffd8dc" : "#eaf3f6";
    ctx.fillText(Kit.fmtTime(rem), W / 2, 27);

    const alive = Sim.bots.filter((b) => b.alive);
    ctx.font = R.FONT_D(17);
    ctx.textAlign = "left";
    if (B.mode === "teams") {
      const counts = new Map();
      for (const b of alive) counts.set(b.team || 0, (counts.get(b.team || 0) || 0) + 1);
      const entries = [...counts.entries()];
      const w = 16 + entries.length * 44;
      pill(12, 10, w, 32, "rgba(8,14,18,.78)", "rgba(255,255,255,.18)");
      entries.forEach(([team, n], i) => {
        const x = 26 + i * 44;
        ctx.fillStyle = (teamInfo(team) || { color: "#9fb0bd" }).color;
        ctx.beginPath();
        ctx.arc(x, 26, 6, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#eaf3f6";
        ctx.fillText(String(n), x + 11, 27);
      });
    } else {
      const text = `${alive.length} alive`;
      pill(12, 10, ctx.measureText(text).width + 38, 32, "rgba(8,14,18,.78)", "rgba(255,255,255,.18)");
      ctx.fillStyle = "#eaf3f6";
      ctx.fillText(`🤖 ${text}`, 24, 27);
    }

    const now = performance.now();
    B.feed = B.feed.filter((f) => now - f.t < 5200).slice(-4);
    ctx.font = R.FONT_D(15);
    ctx.textAlign = "right";
    B.feed.forEach((f, i) => {
      const age = (now - f.t) / 1000;
      const a = Math.min(1, (5.2 - age) / 0.8);
      const w = ctx.measureText(f.text).width + 22;
      ctx.globalAlpha = a;
      pill(W - 12 - w, 10 + i * 25, w, 22, "rgba(8,14,18,.78)", f.color || "rgba(255,255,255,.16)");
      ctx.fillStyle = "#eaf3f6";
      ctx.textBaseline = "middle";
      ctx.fillText(f.text, W - 23, 22 + i * 25);
    });
    ctx.restore();
  }

  function drawCallout(B) {
    const c = B.callout;
    if (!c) return;
    const p = (performance.now() - c.t0) / (c.dur * 1000);
    if (p >= 1) {
      B.callout = null;
      return;
    }
    const pop = p < 0.14 ? 0.6 + (p / 0.14) * 0.55 : p < 0.24 ? 1.15 - ((p - 0.14) / 0.1) * 0.15 : 1;
    const alpha = p > 0.75 ? 1 - (p - 0.75) / 0.25 : 1;
    R.bannerText(ctx, c.text, W / 2, 118, c.size, c.color, pop, alpha);
    if (c.sub) R.bannerText(ctx, c.sub, W / 2, 118 + c.size * 0.62, 22, "#eaf3f6", 1, alpha * 0.9);
  }

  function drawCountdown(B, elapsed, t) {
    const n = Math.ceil(-elapsed);
    const frac = n + elapsed; // 0 -> 1 across each second
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    const names = Sim.bots.length === 2 ? `${Sim.bots[0].name}   VS   ${Sim.bots[1].name}` : `${Sim.bots.length} bots enter the arena`;
    if (n > 3) {
      R.bannerText(ctx, "GET READY", W / 2, H / 2 - 10, 72, "#eaf3f6", 1 + Math.sin(t * 6) * 0.03, 1);
    } else {
      const color = n === 3 ? "#ffd166" : n === 2 ? "#ff9f1c" : "#ff4b5c";
      R.bannerText(ctx, String(n), W / 2, H / 2 - 10, 170, color, 1 + (1 - frac) * 0.4, 1);
    }
    R.bannerText(ctx, names, W / 2, H / 2 + 92, 24, "#ffffff", 1, 0.9);
  }

  function drawBots(B, t, spinName) {
    const spin = spinName ? (performance.now() - B.finaleAt) / 1000 : 0;
    const bots = Sim.bots;
    const draw = (b) =>
      R.drawBot(ctx, b, { isMe: isMe(b), teamColor: teamColor(b, B.mode), icon: Kit.icon(b.icon), t, spin: spinName && b.alive && B.outcome.names.has(b.name) ? spin * 5 : 0 });
    for (const b of bots) if (!b.alive) draw(b);
    for (const b of bots) if (b.alive) draw(b);
  }

  function battleFrame(ts, t, dt) {
    const B = S.battle;
    if (!B) return;
    const elapsed = (ts - B.t0) / 1000;
    if (!B.ended) {
      if (elapsed < 0) {
        const n = Math.ceil(-elapsed);
        if (n <= 3 && B.count !== n) {
          B.count = n;
          play("tick");
        }
      } else {
        if (!B.started) {
          B.started = true;
          if (!B.late) {
            play("go");
            callout(B, "FIGHT!", "#ffd166", 1, 120);
          }
        }
        if (stepTo(elapsed)) beginFinale(ts);
        else watchers(B);
      }
    }
    for (const b of Sim.bots) fx.botTick(b, dt, t);
    for (const p of Sim.projectiles) fx.projectileTick(p, dt);
    fx.update(dt);

    begin();
    R.drawArena(ctx, B.theme, t, view.k);
    fx.drawDecals(ctx);
    for (const p of Sim.projectiles) R.drawProjectile(ctx, p, t);
    drawBots(B, t, B.ended);
    if (!B.ended) fx.draw(ctx);

    if (B.ended) {
      const fe = (ts - B.finaleAt) / 1000;
      const win = B.outcome.champion;
      R.spotlight(ctx, win.x, win.y, Math.min(1, fe * 1.4));
      R.drawBot(ctx, win, { isMe: isMe(win), teamColor: teamColor(win, B.mode), icon: Kit.icon(win.icon), t, spin: fe * 5 });
      fx.draw(ctx);
      for (const b of Sim.bots) R.drawBotHud(ctx, b, { isMe: isMe(b), teamColor: teamColor(b, B.mode) });
      const pop = Math.min(1, fe * 3);
      R.bannerText(ctx, B.outcome.label, W / 2, 96, B.outcome.label.length > 20 ? 46 : 58, B.outcome.color, 0.7 + pop * 0.3, pop);
      if (ts > B.nextFw) {
        B.nextFw = ts + 380;
        fx.firework(60 + Math.random() * (W - 120), 60 + Math.random() * 150, ["#ff4b5c", "#35d07f", "#ffd166", "#4db8ff", "#ffffff"][Math.floor(Math.random() * 5)]);
        play("pop");
      }
      if (S.phase === "finale" && fe > 3.2) showResults();
    } else {
      for (const b of Sim.bots) R.drawBotHud(ctx, b, { isMe: isMe(b), teamColor: teamColor(b, B.mode) });
    }
    R.drawArenaTop(ctx, B.theme, t);
    if (B.started) drawHud(B, t);
    if (elapsed < 0) drawCountdown(B, elapsed, t);
    drawCallout(B);
    applyShake();
    Board.live();
  }

  let lastTs = 0;
  let lastIdle = 0;
  function frame(ts) {
    requestAnimationFrame(frame);
    if (!S.snap || S.gone) return;
    const t = ts / 1000;
    if (S.phase === "lobby") {
      if (ts - lastIdle < 30) return;
      lastIdle = ts;
    }
    const dt = Math.min(0.1, Math.max(0.001, (ts - (lastTs || ts - 16)) / 1000));
    lastTs = ts;
    if (S.phase === "lobby") idleFrame(t, dt);
    else battleFrame(ts, t, dt);
  }

  /* ---------------- Results ---------------- */
  let podiumRaf = 0;
  function topBy(map, ranked) {
    let best = null;
    let v = 0;
    for (const b of ranked) {
      const x = map[b.name] || 0;
      if (x > v) {
        v = x;
        best = b;
      }
    }
    return best ? { bot: best, v } : null;
  }

  function showResults() {
    const B = S.battle;
    if (!B || !B.outcome) return;
    const o = B.outcome;
    S.phase = "results";
    const modal = $("results");
    modal.classList.remove("hidden");
    B.resultsHidden = false;
    const medals = ["🥇", "🥈", "🥉"];
    const wl = $("winnerLine");
    wl.textContent = `🏆 ${o.plain}`;
    wl.style.color = o.color;

    const top = o.ranked.slice(0, 3);
    const slots = top.length === 3 ? [1, 0, 2] : top.length === 2 ? [1, 0] : [0];
    $("podium").innerHTML = slots
      .map((i) => {
        const b = top[i];
        const team = B.mode === "teams" && b.team ? teamInfo(b.team) : null;
        return (
          `<div class="pod pod-${i + 1}"${team ? ` style="--team:${team.color}"` : ""}><canvas width="240" height="170" data-i="${i}"></canvas>` +
          `<div class="pod-name">${medals[i]} ${esc(b.name)}</div><div class="pod-sub">${b.alive ? `${Math.ceil(b.hp)} HP left` : "destroyed"}</div><div class="pod-step">${i + 1}</div></div>`
        );
      })
      .join("");
    S.pod = [...$("podium").querySelectorAll("canvas")].map((c) => ({ canvas: c, bot: top[Number(c.dataset.i)] }));
    cancelAnimationFrame(podiumRaf);
    podiumRaf = requestAnimationFrame(podiumFrame);

    const awards = [["🏆", o.winTeam ? "Winning team" : "Champion", o.champion.name, o.winTeam ? teamInfo(o.winTeam).name : ""]];
    const dmg = topBy(Sim.damageDealt, o.ranked);
    if (dmg) awards.push(["💥", "Most damage", dmg.bot.name, `${Math.round(dmg.v)} dmg`]);
    const kos = topBy(Sim.kills, o.ranked);
    if (kos) awards.push(["☠️", "Most KOs", kos.bot.name, `${kos.v} KO${kos.v === 1 ? "" : "s"}`]);
    if (Sim.firstBlood) awards.push(["🩸", "First blood", Sim.firstBlood.killer, `on ${Sim.firstBlood.victim}`]);
    $("awards").innerHTML = awards.map(([icon, title, name, sub]) => `<div class="award"><i>${icon}</i><small>${title}</small><b>${esc(name)}</b><em>${esc(sub)}</em></div>`).join("");
    $("finalBoard").innerHTML = o.ranked
      .map((b, i) => `<li${b.alive ? "" : ' class="out"'}><span>${medals[i] || `${i + 1}.`}</span><b>${esc(b.name)}</b><em>${b.alive ? `${Math.ceil(b.hp)} HP` : "destroyed"}</em></li>`)
      .join("");

    const tournament = B.mode === "tournament";
    const showAgain = amGM() && (!tournament || B.advanceFailed);
    $("againBtn").classList.toggle("hidden", !showAgain);
    $("waitMsg").classList.toggle("hidden", amGM() || tournament);
    $("bracketWaitMsg").classList.toggle("hidden", !tournament || (amGM() && B.advanceFailed));
    syncChrome();
    if (showAgain) $("againBtn").focus({ preventScroll: true });
  }

  function podiumFrame(ts) {
    if (S.phase !== "results" || !S.pod) return;
    podiumRaf = requestAnimationFrame(podiumFrame);
    if ($("results").classList.contains("hidden")) return;
    const t = ts / 1000;
    S.pod.forEach(({ canvas: c, bot }, idx) => {
      const g = c.getContext("2d");
      R.drawPedestal(g, c.width, c.height, t, bot.color);
      g.save();
      g.translate(c.width / 2, c.height / 2 + 12);
      const face = -0.5 + Math.sin(t * 0.8 + idx) * 0.45;
      R.drawMachine(g, { color: bot.color, chassisId: bot.chassisId, weaponId: bot.weaponId, armorId: bot.armorId, gadgetId: bot.gadgetId, cosmetic: bot.cosmetic, facing: face, turret: face + Math.sin(t * 1.4 + idx) * 0.5, muzzle: 0, odo: t * 18, t, flash: 0 }, c.height / 78);
      const img = Kit.icon(bot.icon);
      if (img) {
        const r = 10.5 * (c.height / 78);
        g.beginPath();
        g.arc(0, 0, r, 0, TAU);
        g.clip();
        g.drawImage(img, -r, -r, r * 2, r * 2);
      }
      g.restore();
      if (!bot.alive) {
        g.fillStyle = "rgba(0,0,0,.5)";
        g.fillRect(0, 0, c.width, c.height);
      }
    });
  }

  /* ---------------- Actions ---------------- */
  async function gm(action, extra) {
    if (SPECTATE) return null;
    try {
      const r = await window.api(action, { name: S.name, ...(extra || {}) });
      if (!r.ok) {
        Kit.toast(r.error || "That didn't work.", "warn");
        play("error");
        return null;
      }
      if (r.players) handleState(r, performance.now());
      return r;
    } catch {
      Kit.toast("Server unreachable — try again.", "warn");
      return null;
    }
  }

  let reactAt = 0;
  function react(emoji) {
    const now = performance.now();
    if (now - reactAt < 750) return;
    reactAt = now;
    fx.emoji(emoji);
    play("pop");
    window.api("react", { name: S.name, emoji }).catch(() => {});
  }

  let tauntLock = false;
  async function taunt(text) {
    if (tauntLock) return;
    tauntLock = true;
    const btns = [...document.querySelectorAll(".taunt-btn")];
    btns.forEach((b) => (b.disabled = true));
    setTimeout(() => {
      tauntLock = false;
      btns.forEach((b) => (b.disabled = false));
    }, 4000);
    try {
      const r = await window.api("taunt", { name: S.name, text });
      if (r.ok) Board.taunts(r.taunts);
      else Kit.toast(r.error || "Couldn't send that.", "warn");
    } catch {
      Kit.toast("Server unreachable.", "warn");
    }
  }

  async function startMatch() {
    const btn = $("startBtn");
    if (btn.disabled) return;
    const snap = S.snap;
    if (snap.mode !== "tournament") {
      const waiting = snap.players.filter((p) => !p.isBot && !p.locked);
      if (waiting.length) {
        const names = waiting.slice(0, 3).map((p) => p.name).join(", ") + (waiting.length > 3 ? ` +${waiting.length - 3} more` : "");
        const go = await Kit.confirm(`${names} ${waiting.length === 1 ? "hasn't" : "haven't"} locked in yet. Start anyway?`, { title: "Not everyone is ready", ok: "Start now" });
        if (!go) return;
      }
    }
    btn.disabled = true;
    try {
      const t0 = performance.now();
      const r = await window.api("start", { name: S.name });
      if (!r.ok) {
        Kit.toast(r.error || "Could not start.", "warn");
        play("error");
        return;
      }
      handleState(r, (t0 + performance.now()) / 2);
    } catch {
      Kit.toast("Server unreachable — try again.", "warn");
    } finally {
      btn.disabled = false;
    }
  }

  /* ---------------- State handling ---------------- */
  function findMe(players) {
    const lc = S.name.toLowerCase();
    return players.find((p) => p.name.toLowerCase() === lc) || null;
  }

  function leave(message) {
    if (S.gone) return;
    S.gone = true;
    Kit.toast(message, "warn", 4000);
    window.store.forget();
    setTimeout(() => location.replace("index.php"), 1600);
  }

  function handleState(r, mid) {
    if (S.gone || r.now < S.lastNow) return;
    S.lastNow = r.now;
    S.snap = r;
    if (!SPECTATE) {
      S.me = findMe(r.players);
      if (!S.me) {
        leave("You were removed from the game. Rejoin to keep playing!");
        return;
      }
      window.store.gm = S.me.isGM;
    }
    if (r.state === "battling") {
      if ((!S.battle || S.battle.key !== r.startedAt) && S.doneKey !== r.startedAt) startBattle(r, mid === undefined ? performance.now() : mid);
    } else if (S.phase !== "lobby") {
      toLobby();
    }
    Lock.sync(r, mid);
    Board.taunts(r.taunts);
    Board.reactions(r.reactions);
    Board.update();
    syncChrome();
  }

  function syncChrome() {
    const body = document.body;
    body.dataset.phase = S.phase;
    body.classList.toggle("is-gm", amGM());
    const titles = { lobby: SPECTATE ? "📺 Spectating" : "⚔️ Arena", battle: "⚔️ BATTLE!", finale: "🏆 Victory!", results: "🏁 Results" };
    $("hudTitle").textContent = titles[S.phase];
    const name = $("hudName");
    if (name && !SPECTATE) name.textContent = `${amGM() ? "👑 " : "🤖 "}${S.name}`;
    $("cancelBtn")?.classList.toggle("hidden", !(amGM() && (S.phase === "battle" || S.phase === "finale")));
    $("preBattle").classList.toggle("hidden", S.phase === "battle" || S.phase === "finale");
    $("preGarage")?.classList.toggle("hidden", S.phase !== "lobby");
    $("garageLink")?.classList.toggle("hidden", S.phase === "battle" || S.phase === "finale");
    const B = S.battle;
    $("showResultsBtn")?.classList.toggle("hidden", !(S.phase === "results" && B && B.resultsHidden));
  }

  async function poll() {
    const t0 = performance.now();
    try {
      const r = await window.api("state", { name: S.name });
      if (!r || !r.ok) throw new Error("bad state");
      S.fails = 0;
      Kit.setOnline(true);
      handleState(r, (t0 + performance.now()) / 2);
    } catch {
      if (++S.fails >= 2) Kit.setOnline(false);
    }
    if (!S.gone) pollTimer = setTimeout(poll, document.hidden ? 2500 : 1200);
  }

  /* ---------------- Wiring ---------------- */
  function wire() {
    $("startBtn").addEventListener("click", startMatch);
    $("cancelBtn")?.addEventListener("click", async () => {
      if (await Kit.confirm("End this battle and send everyone back to the garage?", { title: "End battle", ok: "End it", danger: true })) gm("reset");
    });
    $("againBtn").addEventListener("click", () => gm("reset"));
    $("genBracketBtn")?.addEventListener("click", async () => {
      const r = await gm("generateBracket");
      if (r) Board.log("🏆", "The tournament bracket has been generated.", "start");
    });
    $("resultsClose")?.addEventListener("click", () => {
      $("results").classList.add("hidden");
      if (S.battle) S.battle.resultsHidden = true;
      syncChrome();
    });
    $("showResultsBtn")?.addEventListener("click", () => {
      $("results").classList.remove("hidden");
      if (S.battle) S.battle.resultsHidden = false;
      syncChrome();
    });
    $("hudName")?.addEventListener("click", async () => {
      if (SPECTATE) return;
      if (await Kit.confirm("Leave this seat and join under a different name?", { title: "Switch pilot", ok: "Switch" })) {
        window.store.forget();
        location.href = "index.php";
      }
    });

    Kit.wireChrome();

    document.querySelectorAll("#mobileNav button[data-tab]").forEach((btn) =>
      btn.addEventListener("click", () => {
        document.body.dataset.tab = btn.dataset.tab;
        window.scrollTo(0, 0);
      }),
    );
    document.body.dataset.tab = "arena";

    const jurl = $("joinUrl");
    if (jurl) jurl.textContent = location.href.replace(/spectate\.php.*$/, "").replace(/^https?:\/\//, "");

    new ResizeObserver(fit).observe(canvas);
    window.addEventListener("resize", fit);
    fit();
  }

  /* ---------------- Boot ---------------- */
  async function boot() {
    if (!SPECTATE && !S.name) {
      location.replace("index.php");
      return;
    }
    let cat;
    let st;
    try {
      [cat, st] = await Promise.all([window.api("catalog"), window.api("state", { name: S.name })]);
      if (!cat.ok || !st.ok) throw new Error("bad response");
      if (!SPECTATE && !findMe(st.players)) {
        const j = await window.api("join", { name: S.name });
        if (!j.ok) {
          window.store.forget();
          location.replace("index.php");
          return;
        }
        S.name = j.name;
        window.store.name = j.name;
        st = await window.api("state", { name: S.name });
      }
    } catch {
      Kit.setOnline(false);
      setTimeout(boot, 2000);
      return;
    }
    Kit.setOnline(true);
    S.catalog = cat;
    Sim.setCatalog(cat);

    Board = window.BBBoard.init({ S, spectate: SPECTATE, amGM, gm, react, taunt });
    Board.build();
    Board.taunts(st.taunts, true);
    Board.reactions(st.reactions, true);

    S.snap = st;
    S.me = SPECTATE ? null : findMe(st.players);
    Lock = window.BBLockTimer.init({
      el: $("lockBanner"),
      getSnap: () => S.snap,
      getMe: () => S.me,
      spectate: SPECTATE,
    });
    wire();
    if (SPECTATE && Sound && Sound.locked) Kit.toast("Click anywhere on the page once to turn the sound on.", "info", 6000);
    handleState(st, performance.now());
    requestAnimationFrame(frame);
    pollTimer = setTimeout(poll, 1200);
  }

  window.BBApp = { S, handleState };
  boot();
})();
