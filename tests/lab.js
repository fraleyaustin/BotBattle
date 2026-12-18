"use strict";
/* Battle Lab: runs many seeded battles headlessly through the real BBSim and
   aggregates outcome, behaviour and invariant data. Never touches lobby state.
   Usage: tests/lab.html?n=1000&seed=20261211
   What-if balance: put `window.labPatch = { weapon: { hammer: { dmg: 30 } } }`
   in tests/<name>.js and open lab.html?patch=<name>. Values override the
   catalog for this run only; config.php is untouched. */
(async function () {
  const out = document.getElementById("out");
  const say = (s = "") => (out.textContent += s + "\n");
  const qs = new URLSearchParams(location.search);
  const TOTAL = Number(qs.get("n") || 1000);
  const SEED0 = Number(qs.get("seed") || 20261211);
  if (!Number.isSafeInteger(TOTAL) || TOTAL < 1) throw new Error("n must be a positive integer");
  if (!Number.isSafeInteger(SEED0) || SEED0 < 0 || SEED0 > 0xffffffff) throw new Error("seed must be an unsigned 32-bit integer");
  const response = await fetch("../api.php?action=catalog", { cache: "no-store" });
  if (!response.ok) throw new Error("Catalog request failed: " + response.status);
  const catalog = await response.json();
  if (!catalog.ok) throw new Error(catalog.error || "Catalog unavailable");
  const patchName = qs.get("patch");
  if (patchName) {
    if (!/^[\w-]+$/.test(patchName)) throw new Error("Invalid patch name");
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = patchName + ".js?v=" + Date.now();
      script.onload = resolve;
      script.onerror = () => reject(new Error("Cannot load patch: " + patchName));
      document.head.appendChild(script);
    });
    if (!window.labPatch) throw new Error("Patch must define window.labPatch");
  }
  if (window.labPatch) {
    const P0 = window.labPatch;
    for (const slot of ["chassis", "armor", "weapon", "gadget"]) {
      for (const [id, changes] of Object.entries(P0[slot] || {})) {
        const part = catalog.parts[slot].find((p) => p.id === id);
        if (!part) throw new Error("patch: no " + slot + " " + id);
        Object.assign(part, changes);
      }
    }
    for (const [tier, t] of Object.entries(P0.botTypes || {})) Object.assign(catalog.botTypes[tier], t);
    for (const [k, t] of Object.entries(P0.tune || {})) Object.assign(catalog.tune[k], t);
    if (P0.presets) for (const [k, p] of Object.entries(P0.presets)) window.BBSim.PRESETS[k] = { ...window.BBSim.PRESETS[k], ...p };
  }
  window.__catalog = catalog;
  const Sim = window.BBSim;
  Sim.setCatalog(catalog);
  const P = catalog.parts;
  const BUDGET = catalog.budget;
  const W = Sim.W, H = Sim.H, DT = Sim.FIXED_DT;

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const R = mulberry32(SEED0);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const total = (b) => Sim.buildCost(b) + Sim.tuningCost(b.tune || {});

  /* ---------- roster generators (how real pilots build) ---------- */
  function randomBuild() {
    return { ...Sim.randomLoadout(R), src: "random" };
  }
  function spenderBuild() {
    const b = Sim.randomLoadout(R);
    const keys = Object.keys(catalog.tune);
    for (let g = 0; g < 300; g++) {
      const left = BUDGET - total(b);
      const opts = keys.filter((k) => (b.tune[k] || 0) < catalog.tune[k].max && catalog.tune[k].unitCost <= left);
      if (!opts.length) break;
      const k = pick(opts);
      b.tune[k] = (b.tune[k] || 0) + 1;
    }
    return { ...b, src: "spender" };
  }
  function presetBuild() {
    const key = pick(Object.keys(Sim.PRESETS));
    const p = Sim.PRESETS[key];
    const b = Sim.normalizeLoadout({ chassis: p.chassis, armor: p.armor, weapon: p.weapon, gadget: p.gadget, style: p.style, targeting: p.targeting || "nearest", tune: { ...(p.tune || {}) } });
    if (!b) throw new Error("Preset over budget: " + key);
    return { ...b, src: "preset", preset: key };
  }
  function aiBuild(tier = pick(Object.keys(catalog.botTypes))) {
    const t = catalog.botTypes[tier];
    return { ...t.build, targeting: "nearest", tune: {}, skill: t.skill, src: "ai", aiTier: tier };
  }
  function mixedBuild() {
    const r = R();
    return r < 0.35 ? randomBuild() : r < 0.7 ? spenderBuild() : r < 0.9 ? presetBuild() : aiBuild();
  }
  function humanBuild() {
    const r = R();
    return r < 0.4 ? randomBuild() : r < 0.8 ? spenderBuild() : presetBuild();
  }

  /* ---------- battle specs ---------- */
  const specs = [];
  const nFfa = Math.round(TOTAL * 0.5), nTeams = Math.round(TOTAL * 0.2), nMirror = Math.round(TOTAL * 0.05);
  const nDuel = TOTAL - nFfa - nTeams - nMirror;
  for (let i = 0; i < nFfa; i++) {
    const n = 4 + Math.floor(R() * 9);
    specs.push({ fmt: "ffa", mode: "ffa", players: Array.from({ length: n }, (_, k) => ({ name: "P" + k, build: mixedBuild() })) });
  }
  for (let i = 0; i < nTeams; i++) {
    const teamsN = i % 2 ? 2 : 4;
    const order = [...Array(8).keys()].sort(() => R() - 0.5);
    const players = Array.from({ length: 8 }, (_, k) => ({ name: "P" + k, build: mixedBuild(), team: (order[k] % teamsN) + 1 }));
    specs.push({ fmt: "teams", teamsN, mode: "teams", players });
  }
  for (let i = 0; i < nDuel; i++) specs.push({ fmt: "duel", mode: "tournament", players: [{ name: "P0", build: humanBuild() }, { name: "P1", build: humanBuild() }] });
  for (let i = 0; i < nMirror; i++) {
    const b = humanBuild();
    specs.push({ fmt: "mirror", mode: "tournament", players: [{ name: "P0", build: { ...b, tune: { ...b.tune } } }, { name: "P1", build: { ...b, tune: { ...b.tune } } }] });
  }
  specs.forEach((s, i) => {
    s.idx = i;
    s.seed = (SEED0 + i * 7919) >>> 0;
    s.duration = catalog.defaultDuration || 90;
    for (const p of s.players) p.isBot = p.build.src === "ai";
  });

  /* ---------- outcome (mirrors arena.js computeOutcome) ---------- */
  function outcome(mode) {
    const ranked = Sim.ranking();
    const alive = ranked.filter((b) => b.alive);
    const teams = mode === "teams";
    const groups = new Map();
    for (const b of alive) {
      const key = teams && b.team ? `t${b.team}` : `b:${b.name}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(b);
    }
    let winners = [], best = -1;
    for (const m of groups.values()) {
      const hp = m.reduce((s, b) => s + b.hp, 0);
      if (hp > best) { best = hp; winners = m; }
    }
    if (!winners.length) winners = teams && ranked[0].team ? ranked.filter((b) => b.team === ranked[0].team) : [ranked[0]];
    const names = new Set(winners.map((b) => b.name));
    return { order: [...winners.sort((a, b) => b.hp - a.hp), ...ranked.filter((b) => !names.has(b.name))], names, groups: groups.size, bestHp: best };
  }

  const anomalies = [];
  const flag = (spec, msg) => { if (anomalies.length < 400) anomalies.push(`#${spec.idx} ${spec.fmt} t=${Sim.simTime.toFixed(2)} ${msg}`); };
  const battles = [];
  const recs = [];

  function runBattle(spec) {
    const ev = {};
    const kills = { weapon: 0, burn: 0, other: 0 };
    let maxGap = 0, lastHitT = 0, firstHit = null, burstUses = 0, blasts = 0, splashHits = 0, shells = 0, dodges = 0;
    const get = (n) => (ev[n] ||= { attacks: 0, whiffs: 0, hits: 0, hull: 0, taken: 0, kills: 0, killsBurn: 0, deathsBurn: 0, shieldBreaks: 0, shotsAt: 0, dodges: 0 });
    Sim.quiet = false;
    Sim.onEvent = (type, d) => {
      if (type === "attack") { const e = get(d.from.name); e.attacks++; if (!d.hit) e.whiffs++; if (d.hit && d.from.ranged) { get(d.target.name).shotsAt++; shells++; } }
      else if (type === "dodge") { get(d.target.name).dodges++; dodges++; }
      else if (type === "hit") {
        const t = Sim.simTime;
        maxGap = Math.max(maxGap, t - lastHitT); lastHitT = t; if (firstHit === null) firstHit = t;
        get(d.from.name).hits++; get(d.from.name).hull += d.hull; get(d.target.name).taken += d.hull;
      } else if (type === "kill") {
        if (d.cause === "burn") { kills.burn++; get(d.target.name).deathsBurn++; if (d.from) { kills.burnCredited = (kills.burnCredited || 0) + 1; get(d.from.name).kills++; } }
        else if (d.from) { kills.weapon++; get(d.from.name).kills++; }
        else kills.other++;
      } else if (type === "nitro") burstUses++;
      else if (type === "blast") blasts++;
      else if (type === "shieldBreak") get(d.target.name).shieldBreaks++;
    };
    Sim.configure(catalog, spec.players, spec.mode, spec.seed, { duration: spec.duration });
    const bots = Sim.bots;
    const T = {};
    for (const b of bots) T[b.name] = { alive: 0, travel: 0, inRange: 0, idle: 0, noFuel: 0, flee: 0, recover: 0, chase: 0, strafe: 0, kite: 0, wall: 0, vsw: 0, still: 0, maxStill: 0, lastT: null, burn: 0, fuel0: b.fuel, maxProj: 0, overheal: 0, ang0: (Math.atan2(b.y - 240, b.x - 360) * 180 / Math.PI + 360) % 360, nn0: Math.min(...bots.filter((o) => o !== b).map((o) => Math.hypot(o.x - b.x, o.y - b.y))) };
    const maxSteps = Math.ceil((spec.duration + 1) / DT) + 10;
    let steps = 0, maxProj = 0, idleStalemate = 0;
    const startHp = bots.map((b) => b.maxHp);
    while (steps < maxSteps && !Sim.status().over) {
      const pre = bots.map((b) => ({ x: b.x, y: b.y, burning: b.alive && b.burnTime > 0, alive: b.alive }));
      Sim.tick();
      steps++;
      maxProj = Math.max(maxProj, Sim.projectiles.length);
      let allIdle = true, aliveN = 0;
      for (let i = 0; i < bots.length; i++) {
        const b = bots[i], s = T[b.name];
        if (pre[i].burning) s.burn += 2 * DT;
        for (const k of ["x", "y", "hp", "shield", "fuel", "vx", "vy", "cooldown", "turret", "facing"]) {
          if (!Number.isFinite(b[k])) flag(spec, `${b.name} ${k} not finite (${b[k]})`);
        }
        if (b.fuel < -1e-6 || b.fuel > b.maxFuel + 1e-6) flag(spec, `${b.name} fuel outside [0,${b.maxFuel}]`);
        if (!b.alive) {
          if (b.hp !== 0) flag(spec, `${b.name} dead with hp ${b.hp}`);
          continue;
        }
        aliveN++;
        if (b.hp <= 0) flag(spec, `${b.name} alive with hp ${b.hp.toFixed(2)}`);
        if (b.hp > b.maxHp + 1e-6) { s.overheal++; if (s.overheal === 1) flag(spec, `${b.name} hp ${b.hp} > max ${b.maxHp}`); }
        if (b.shield > b.maxShield + 1e-6 || b.shield < -1e-6) flag(spec, `${b.name} shield ${b.shield} outside [0,${b.maxShield}]`);
        if (b.x < 24 - 1e-6 || b.x > W - 24 + 1e-6 || b.y < 24 - 1e-6 || b.y > H - 24 + 1e-6) flag(spec, `${b.name} out of bounds ${b.x},${b.y}`);
        s.alive += DT;
        const moved = Math.hypot(b.x - pre[i].x, b.y - pre[i].y);
        s.travel += moved;
        if (moved < 0.02) { s.still += DT; s.maxStill = Math.max(s.maxStill, s.still); } else s.still = 0;
        if (b.targetName !== s.lastT) {
          const prev = s.lastT && bots.find((o) => o.name === s.lastT);
          if (prev && prev.alive && b.targetName) s.vsw++;
          s.lastT = b.targetName;
        }
        if (b.intent !== "idle") allIdle = false;
        s[b.intent] = (s[b.intent] || 0) + DT;
        if (b.fuel <= 0) s.noFuel += DT;
        if (b.x < 40 || b.x > W - 40 || b.y < 40 || b.y > H - 40) s.wall += DT;
        const tg = b.targetName && bots.find((o) => o.name === b.targetName);
        if (tg && tg.alive && Math.hypot(tg.x - b.x, tg.y - b.y) <= b.range) s.inRange += DT;
      }
      if (aliveN > 1 && allIdle) idleStalemate += DT;
    }
    const st = Sim.status();
    if (steps >= maxSteps && !st.over) flag(spec, "battle did not finish within duration");
    const o = outcome(spec.mode);
    const endT = Sim.simTime;
    const timeout = st.unitsLeft > 1;
    const n = bots.length;
    const teamsN = spec.mode === "teams" ? new Set(bots.map((b) => b.team)).size : n;
    const battle = {
      idx: spec.idx, seed: spec.seed, duration: spec.duration, steps, fmt: spec.fmt, n, teamsN, endT, timeout, aliveEnd: st.alive, unitsLeft: st.unitsLeft,
      firstHit, maxGap: Math.max(maxGap, timeout ? endT - lastHitT : 0), maxProj, kills, burstUses, blasts, idleStalemate, shells, dodges,
      winner: [...o.names].join("+"), winHpFrac: null,
    };
    const champ = o.order[0];
    battle.winnerTeam = spec.mode === "teams" ? champ.team : null;
    battle.winHpFrac = champ.alive ? champ.hp / champ.maxHp : 0;
    battles.push(battle);
    o.order.forEach((b, place) => {
      const p = spec.players.find((x) => x.name === b.name);
      const e = get(b.name), s = T[b.name];
      const spawnIdx = bots.indexOf(b);
      recs.push({
        b: spec.idx, fmt: spec.fmt, n, teamsN, name: b.name, src: p.build.src, preset: p.build.preset || null, aiTier: p.build.aiTier || null,
        chassis: p.build.chassis, armor: p.build.armor, weapon: p.build.weapon, gadget: p.build.gadget, style: p.build.style, targeting: p.build.targeting || "nearest",
        tune: p.build.tune || {}, cost: total(p.build), tuneCost: Sim.tuningCost(p.build.tune || {}), team: b.team || 0, spawnIdx,
        win: o.names.has(b.name) ? 1 : 0, place: place + 1, placeFrac: n > 1 ? (n - 1 - place) / (n - 1) : 1, alive: b.alive ? 1 : 0,
        teamWin: spec.mode === "teams" ? Number(b.team === champ.team) : null,
        hpFrac: b.hp / b.maxHp, maxHp: b.maxHp, range: b.range, ranged: b.ranged, dps: b.dmg / b.rate, speed: b.speed, survFrac: s.alive / endT,
        kills: e.kills, hull: Sim.damageDealt[b.name] || 0, taken: e.taken, shotsAt: e.shotsAt, dodges: e.dodges, attacks: e.attacks, whiffs: e.whiffs, deathsBurn: e.deathsBurn, burn: s.burn,
        inRange: s.inRange / Math.max(DT, s.alive), idle: s.idle / Math.max(DT, s.alive), noFuel: s.noFuel / Math.max(DT, s.alive),
        flee: (s.flee + s.recover) / Math.max(DT, s.alive), wall: s.wall / Math.max(DT, s.alive), travel: s.travel, fuel0: s.fuel0, ang0: s.ang0, nn0: s.nn0,
        vswPerMin: (s.vsw / Math.max(DT, s.alive)) * 60, maxStill: s.maxStill, chase: s.chase / Math.max(DT, s.alive), kite: s.kite / Math.max(DT, s.alive),
      });
    });
  }

  say(`Battle Lab — ${specs.length} battles (seed ${SEED0}): ${nFfa} FFA (4-12 bots), ${nTeams} Teams (8 bots), ${nDuel} duels, ${nMirror} mirror duels`);
  const t0 = performance.now();
  for (let i = 0; i < specs.length; i++) {
    runBattle(specs[i]);
    if (i % 25 === 24) {
      document.title = `Lab ${i + 1}/${specs.length}`;
      await new Promise((r) => setTimeout(r));
    }
  }
  Sim.onEvent = null;
  const secs = ((performance.now() - t0) / 1000).toFixed(1);
  say(`Done in ${secs}s. Anomalies: ${anomalies.length}`);
  window.__lab = {
    schemaVersion: 1, seed: SEED0, createdAt: new Date().toISOString(),
    runtime: navigator.userAgent, fixedDt: DT, patch: window.labPatch || null,
    catalog, specs, battles, recs, anomalies, specsCount: specs.length, secs,
  };
  for (const a of anomalies.slice(0, 20)) say("ANOMALY " + a);
  if (window.dash) say("\n" + window.dash(window.__lab, catalog));
  window.__lab.report = out.textContent;
  const download = document.getElementById("download");
  download.href = URL.createObjectURL(new Blob([JSON.stringify(window.__lab)], { type: "application/json" }));
  download.download = `battle-lab-${SEED0}-${specs.length}.json`;
  download.hidden = false;
  window.addEventListener("pagehide", () => URL.revokeObjectURL(download.href), { once: true });
  document.title = `LAB DONE ${specs.length}`;
})().catch((e) => {
  document.getElementById("out").textContent += "\nERROR " + e.stack;
  document.title = "LAB ERROR";
});
