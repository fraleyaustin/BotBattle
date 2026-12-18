/* Battle Bots — deterministic combat simulation.
   No DOM, no rendering, no wall-clock: every client feeds the same server seed
   and the same fixed time step through this file and reaches the identical
   outcome. Visuals and sound hang off `BBSim.onEvent`, which is never allowed
   to touch simulation state. */
"use strict";

(function (root) {
  const W = 720;
  const H = 480;
  const BASE_FUEL = 500; // must mirror config.php
  const CLOAK_RANGE = 110; // stealth bots are only lockable this close
  // Firing gives a cloaked bot away until it has reloaded (plus this pad), and
  // a shell fired from full stealth makes its victim turn on the shooter for
  // AMBUSH_LOCK seconds — otherwise nobody ever re-targets a cloaked sniper.
  const REVEAL_PAD = 0.3;
  const AMBUSH_LOCK = 0.8;
  const SPAWN_JITTER = 40; // px of seeded wobble on spawn seats
  const KO_SALVAGE = 50; // HP a melee bot patches back on when it scores a KO
  const EXECUTE_BELOW = 0.4; // Execution Core bonus applies under this HP share
  const FUEL_PER_LEFTOVER_CREDIT = 0.5; // must mirror config.php
  const FUEL_PER_PX = 0.4; // fuel burned per pixel driven
  const DRY_SPEED = 0.35; // speed multiplier once the tank is empty
  // Shells home in, but can only turn so fast: a bot that jukes sideways at
  // the last moment can make one overshoot.
  const SHELL_SPEED = 320;
  const SHELL_TURN = 2.5; // radians per second
  const FIXED_DT = 1 / 60;
  const MAX_CATCHUP_STEPS = 8000;

  // Target commitment: a rival must look this much better to steal a bot's
  // attention, a fresh target is kept for a minimum time, and bots only
  // reconsider on a short think interval.
  const STICKY = 1.4;
  const SWITCH_LOCK = 1.6;
  const RETHINK = 0.45;
  // Melee bots that can heal retreat to this distance, for at most RETREAT_MAX
  // seconds, then must fight for RETREAT_COOLDOWN before retreating again.
  const SAFE_DISTANCE = 240;
  const RETREAT_MAX = 4.5;
  const RETREAT_COOLDOWN = 6;
  // If nobody has taken damage for this long, bots stop holding back.
  const STALL_AFTER = 5;

  // Quick-start archetypes: a themed loadout players can tweak from there.
  // Each one spends (close to) the full budget, fine tuning included.
  const PRESETS = {
    artillery: { chassis: "scout", armor: "kevlar", weapon: "mortar", gadget: "recharger", style: "cautious", targeting: "strongest", label: "Artillery", emoji: "💣" },
    siphoner: { chassis: "medium", armor: "mesh", weapon: "siphon", gadget: "recharger", style: "balanced", targeting: "weakest", tune: { hp: 4 }, label: "Siphoner", emoji: "🧛" },
    berserker: { chassis: "gunner", armor: "ablative", weapon: "hammer", gadget: "nitro", style: "aggro", tune: { dmg: 2, hp: 2 }, label: "Berserker", emoji: "🔨" },
    sniper: { chassis: "scout", armor: "none", weapon: "railgun", gadget: "cloak", style: "cautious", tune: { hp: 6 }, label: "Sniper", emoji: "🎯" },
    turtle: { chassis: "heavy", armor: "mesh", weapon: "spinner", gadget: "shield", style: "cautious", tune: { hp: 5 }, label: "Turtle", emoji: "🐢" },
    ninja: { chassis: "skirmisher", armor: "mesh", weapon: "chainsaw", gadget: "cloak", style: "balanced", tune: { dmg: 2, hp: 8 }, label: "Ninja", emoji: "🥷" },
    gladiator: { chassis: "heavy", armor: "kevlar", weapon: "chainsaw", gadget: "ramplate", style: "aggro", tune: { hp: 3 }, label: "Gladiator", emoji: "🛡️" },
    skirmisher: { chassis: "skirmisher", armor: "none", weapon: "pulsecannon", gadget: "capacitor", style: "skirmisher", tune: { hp: 9 }, label: "Skirmisher", emoji: "⚡" },
    frostbite: { chassis: "scout", armor: "kevlar", weapon: "snowcannon", gadget: "shield", style: "skirmisher", tune: { hp: 6, dmg: 3 }, label: "Frostbite", emoji: "⛄" },
    candystriker: { chassis: "skirmisher", armor: "plate", weapon: "candycane", gadget: "nitro", style: "balanced", tune: { dmg: 6, hp: 2 }, label: "Candy Striker", emoji: "🍭" },
  };

  const COLORS = [
    "#ff4d6d", "#4dd2ff", "#4dff88", "#ffd24d", "#c77dff", "#ff9f1c", "#64dfdf", "#f07167",
    "#ffffff", "#b5e48c", "#ff70a6", "#70d6ff", "#e9c46a", "#9b5de5", "#00f5d4", "#f15bb5",
  ];

  // Combat style tuning: standoff distance multiplier, HP fraction that
  // triggers disengagement, and strafe speed while holding position.
  const STYLE_CFG = {
    balanced: { desiredMul: 1.0, retreatHp: 0.22, orbitSpeed: 0.5 },
    aggro: { desiredMul: 0.55, retreatHp: 0, orbitSpeed: 0.25 },
    cautious: { desiredMul: 1.25, retreatHp: 0.5, orbitSpeed: 0.7 },
    skirmisher: { desiredMul: 1.6, retreatHp: 0.35, orbitSpeed: 0.9 },
  };
  function styleCfg(style) {
    return STYLE_CFG[style] || STYLE_CFG.balanced;
  }

  let catalog = null;
  let budget = 1000;
  let latestPlayers = [];
  let gameMode = "ffa"; // ffa | teams | tournament
  let matchNames = null; // [a, b] tournament combatants for the current battle
  let seed = 1;
  let duration = 90;
  let simTime = 0;
  let battleRand = null; // seeded RNG, advanced deterministically through the whole fight
  let bots = [];
  let projectiles = [];
  let matchKills = {};
  let matchDamage = {};
  let firstBlood = null;
  let lastDamageAt = 0;
  let orderRand = mulberry32(1);
  let quiet = false;
  let handler = null;

  function emit(type, data) {
    if (quiet || !handler) return;
    handler(type, data);
  }

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function setCatalog(cat) {
    catalog = cat;
    if (cat && cat.budget) budget = cat.budget;
  }

  /* ---------------- Bot stats from a build ---------------- */
  function statsFor(build) {
    const part = (slot) => (catalog.parts[slot] || []).find((p) => p.id === build[slot]) || {};
    const c = part("chassis");
    const a = part("armor");
    const w = part("weapon");
    const g = part("gadget");
    const armed = w.id !== "none";
    const tune = build.tune || {};
    const tunePts = (key) => {
      const def = (catalog.tune || {})[key];
      if (!def) return 0;
      return Math.max(0, Math.min(def.max, tune[key] || 0));
    };
    const tuneBonus = (key) => {
      const def = (catalog.tune || {})[key];
      return def ? tunePts(key) * def.perPoint : 0;
    };
    const baseRate = Math.max(0.3, ((c.rate || 1) + (w.rate || 1)) / 2);
    return {
      maxHp: (c.hp || 100) + (a.hp || 0) + (g.hp || 0) + tuneBonus("hp"),
      speed: (c.speed || 2) + (g.speed || 0) + tuneBonus("speed"),
      dmg: armed ? (c.dmg || 5) + (w.dmg || 0) + (g.dmg || 0) + tuneBonus("dmg") : 0,
      rate: Math.max(0.2, baseRate - tuneBonus("rate")), // attack cooldown sec
      range: armed ? Math.max(c.range || 50, w.range || 50) + (g.range || 0) + tuneBonus("range") : 0,
      ranged: !!w.ranged,
      dmgReduce: a.dmgReduce || 0,
      shieldHp: g.shieldHp || 0,
      regen: g.regen || 0,
      shieldRegen: g.shieldRegen || 0,
      splash: w.splash || 0,
      lifesteal: w.lifesteal || 0,
      execute: g.execute || 0,
      fuel: BASE_FUEL + (g.fuel || 0) + bonusFuelFor(build),
      stealth: !!g.stealth,
      scanner: !!g.scanner,
      weaponId: w.id || "spinner",
      burn: !!w.burn,
      slow: !!w.slow,
      activeBurst: !!g.activeBurst,
      skill: build.skill === undefined ? 1 : Math.max(0, Number(build.skill)),
    };
  }

  function partCost(slot, id) {
    const p = (catalog.parts[slot] || []).find((x) => x.id === id);
    return p ? p.cost : 0;
  }

  function buildCost(build) {
    let t = 0;
    for (const slot of ["chassis", "armor", "weapon", "gadget"]) t += partCost(slot, build[slot]);
    return t;
  }

  function tuningCost(tune) {
    let t = 0;
    for (const key in catalog.tune || {}) {
      const def = catalog.tune[key];
      const pts = Math.max(0, Math.min(def.max, (tune && tune[key]) || 0));
      t += pts * def.unitCost;
    }
    return t;
  }

  // Unspent credits aren't wasted — they top off the fuel tank instead.
  function bonusFuelFor(build) {
    const leftover = Math.max(0, budget - buildCost(build) - tuningCost(build.tune || {}));
    return Math.floor(leftover * FUEL_PER_LEFTOVER_CREDIT);
  }

  function normalizeLoadout(build) {
    if (!build || typeof build !== "object") return null;
    const normalized = {};
    for (const slot of ["chassis", "armor", "weapon", "gadget"]) {
      if (!catalog.parts[slot].some((part) => part.id === build[slot])) return null;
      normalized[slot] = build[slot];
    }
    normalized.style = catalog.styles[build.style] ? build.style : "balanced";
    normalized.targeting = catalog.targeting?.[build.targeting] ? build.targeting : "nearest";
    normalized.tune = {};
    for (const [key, definition] of Object.entries(catalog.tune || {})) {
      const points = Number(build.tune?.[key] || 0);
      normalized.tune[key] = Number.isFinite(points) ? Math.max(0, Math.min(definition.max, Math.floor(points))) : 0;
    }
    return buildCost(normalized) + tuningCost(normalized.tune) <= budget ? normalized : null;
  }

  function randomLoadout(random = Math.random) {
    const pick = (items) => items[Math.floor(random() * items.length)];
    const usableParts = (slot) => catalog.parts[slot].filter((part) => slot !== "weapon" || part.id !== "none");
    const candidates = [];
    for (let attempt = 0; attempt < 100; attempt++) {
      const build = {
        tune: {},
        style: pick(Object.keys(catalog.styles)),
        targeting: pick(Object.keys(catalog.targeting || { nearest: {} })),
      };
      for (const slot of ["chassis", "armor", "weapon", "gadget"]) {
        build[slot] = pick(usableParts(slot)).id;
      }
      if (buildCost(build) <= budget) candidates.push(build);
    }
    if (candidates.length) return normalizeLoadout(pick(candidates));
    const fallback = { style: "balanced", targeting: "nearest", tune: {} };
    for (const slot of ["chassis", "armor", "weapon", "gadget"]) {
      fallback[slot] = usableParts(slot).sort((first, second) => first.cost - second.cost)[0].id;
    }
    return normalizeLoadout(fallback);
  }

  /* ---------------- Battle simulation ---------------- */
  // Spawn seats: evenly spaced by arc length around an ellipse, each nudged by
  // a small seeded jitter, and handed out in a seeded random order. With
  // fixed equal-angle seats, both neighbours of the two end-of-ellipse seats
  // locked onto them at t=0 in every battle, so those seats (picked by join
  // order) almost never won a free-for-all.
  function spawnSeats(n, rand) {
    const a = W / 2 - 90;
    const b = H / 2 - 90;
    const STEPS = 720;
    const cum = [0];
    let px = a;
    let py = 0;
    for (let k = 1; k <= STEPS; k++) {
      const t = (k / STEPS) * Math.PI * 2;
      const x = a * Math.cos(t);
      const y = b * Math.sin(t);
      cum.push(cum[k - 1] + Math.hypot(x - px, y - py));
      px = x;
      py = y;
    }
    const total = cum[STEPS];
    const slide = Math.min((0.25 * total) / Math.max(1, n), SPAWN_JITTER);
    const seats = [];
    for (let i = 0; i < n; i++) {
      const s = ((((i / n) * total + (rand() * 2 - 1) * slide) % total) + total) % total;
      let lo = 0;
      let hi = STEPS;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (cum[mid] <= s) lo = mid;
        else hi = mid;
      }
      const t = ((lo + (s - cum[lo]) / Math.max(1e-9, cum[lo + 1] - cum[lo])) / STEPS) * Math.PI * 2;
      const nx = b * Math.cos(t);
      const ny = a * Math.sin(t);
      const nl = Math.hypot(nx, ny) || 1;
      const push = (rand() * 2 - 1) * SPAWN_JITTER * 0.6;
      seats.push([W / 2 + a * Math.cos(t) + (nx / nl) * push, H / 2 + b * Math.sin(t) + (ny / nl) * push]);
    }
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [seats[i], seats[j]] = [seats[j], seats[i]];
    }
    return seats;
  }

  function spawnBots() {
    battleRand = mulberry32(seed);
    const fighters =
      gameMode === "tournament" && matchNames
        ? latestPlayers.filter((p) => matchNames.includes(p.name))
        : latestPlayers;
    const n = fighters.length;
    const seats = spawnSeats(n, mulberry32((seed ^ 0x9e3779b9) >>> 0));
    bots = fighters.map((p, i) => {
      const st = statsFor(p.build);
      const [cx, cy] = seats[i];
      return {
        name: p.name,
        team: p.team || 0,
        isBot: !!p.isBot,
        color: p.build.color || COLORS[i % COLORS.length],
        icon: p.build.icon || null,
        cosmetic: p.build.cosmetic || null,
        x: cx,
        y: cy,
        hp: st.maxHp,
        maxHp: st.maxHp,
        shield: st.shieldHp,
        speed: st.speed * 42, // px/sec
        dmg: st.dmg,
        rate: st.rate,
        range: st.range,
        ranged: st.ranged,
        dmgReduce: st.dmgReduce,
        regen: st.regen,
        maxShield: st.shieldHp,
        shieldRegen: st.shieldRegen,
        sinceHit: 0,
        splash: st.splash,
        lifesteal: st.lifesteal,
        execute: st.execute,
        targeting: p.build.targeting || "nearest",
        fuel: st.fuel,
        maxFuel: st.fuel,
        stealth: st.stealth,
        scanner: st.scanner,
        weaponId: st.weaponId,
        chassisId: p.build.chassis,
        armorId: p.build.armor || "none",
        gadgetId: p.build.gadget || "none",
        burnOnHit: st.burn,
        slowOnHit: st.slow,
        skill: st.skill, // 1.0 = never misses; AI filler bots on easy/medium can whiff
        activeBurst: st.activeBurst,
        burstUsed: false,
        burstTimer: 0,
        burnTime: 0,
        burnBy: null,
        slowTime: 0,
        revealTime: 0,
        seekX: null,
        seekY: null,
        targetName: null,
        retargetAt: 0,
        intent: "idle",
        retreating: false,
        retreatSince: 0,
        noRetreatUntil: 0,
        style: p.build.style || "balanced",
        facing: Math.atan2(H / 2 - cy, W / 2 - cx), // face the arena center
        turret: Math.atan2(H / 2 - cy, W / 2 - cx),
        cooldown: battleRand() * 0.5,
        vx: 0,
        vy: 0,
        orbitDir: battleRand() < 0.5 ? -1 : 1,
        muzzle: 0,
        alive: true,
        diedAt: null,
      };
    });
    projectiles = [];
    matchKills = {};
    matchDamage = {};
    firstBlood = null;
    lastDamageAt = 0;
    orderRand = mulberry32((seed ^ 0x5bd1e995) >>> 0);
    emit("spawn", { bots });
  }

  // Stealth field hides bots beyond CLOAK_RANGE — unless the viewer carries a
  // scanner, or the cloaked bot just fired and gave its position away.
  function hiddenFrom(viewer, o, dist) {
    return o.stealth && !(o.revealTime > 0) && !viewer.scanner && dist > CLOAK_RANGE;
  }

  function isEnemy(bot, o) {
    if (o === bot || !o.alive) return false;
    // Teammates don't fight each other in team mode.
    return !(gameMode === "teams" && bot.team && o.team === bot.team);
  }

  // Can `bot` legally attack and see `o` right now?
  function canTarget(bot, o) {
    return isEnemy(bot, o) && !hiddenFrom(bot, o, Math.hypot(o.x - bot.x, o.y - bot.y));
  }

  // Picks the best enemy for the bot's targeting priority. A bot that is
  // already fighting someone gets a stickiness bonus for that enemy, so a
  // rival has to be clearly better (not just a hair closer) to steal its
  // attention; otherwise two similar enemies make it flip-flop every frame.
  function nearestTarget(bot) {
    let best = null,
      bestD = Infinity,
      bestScore = Infinity;
    for (const o of bots) {
      if (!canTarget(bot, o)) continue;
      const d = Math.hypot(o.x - bot.x, o.y - bot.y);
      const priority = bot.targeting || "nearest";
      // Long Shot picks the most distant enemy it can actually hit; with
      // nothing in range it closes on the nearest instead of crossing the
      // whole arena (and every brawl in between) to reach the far wall.
      let score =
        priority === "weakest"
          ? o.hp + o.shield
          : priority === "strongest"
            ? -(o.dmg / o.rate)
            : priority === "farthest"
              ? d <= bot.range
                ? -d
                : d
              : d;
      if (bot.targetName && o.name === bot.targetName) score *= score < 0 ? STICKY : 1 / STICKY;
      if (score < bestScore || (score === bestScore && d < bestD)) {
        bestScore = score;
        bestD = d;
        best = o;
      }
    }
    if (!best) return null;
    // Team focus-fire: pile onto whatever a teammate is already fighting,
    // as long as it isn't a lot farther away than the nearest option. A bot
    // that is happily committed to its own target keeps it.
    if (gameMode === "teams" && bot.team && (bot.targeting || "nearest") === "nearest" && best.name !== bot.targetName) {
      for (const ally of bots) {
        if (ally === bot || !ally.alive || ally.team !== bot.team || !ally.targetName) continue;
        if (ally.targetName === best.name) continue;
        const focus = bots.find((o) => o.name === ally.targetName && o.alive);
        if (!focus) continue;
        const fd = Math.hypot(focus.x - bot.x, focus.y - bot.y);
        if (focus.team === bot.team || hiddenFrom(bot, focus, fd)) continue;
        if (fd < bestD * 1.4) {
          best = focus;
          bestD = fd;
        }
      }
    }
    return { target: best, dist: bestD };
  }

  function damage(target, amount, from) {
    if (!target.alive) return;
    target.sinceHit = 0;
    lastDamageAt = simTime;
    const bonus = target.hp / target.maxHp < EXECUTE_BELOW ? from.execute || 0 : 0;
    let a = amount * (1 + bonus) * (1 - target.dmgReduce);
    let shieldBroke = false;
    if (target.shield > 0) {
      const soak = Math.min(target.shield, a);
      target.shield -= soak;
      a -= soak;
      if (target.shield <= 0) shieldBroke = true;
    }
    const hullDamage = Math.min(target.hp, a);
    target.hp -= a;
    matchDamage[from.name] = (matchDamage[from.name] || 0) + hullDamage;
    if (from.alive && from.lifesteal) {
      from.hp = Math.min(from.maxHp, from.hp + hullDamage * from.lifesteal);
    }
    // Weapon status effects: Flame Jet sets a lingering burn, Arc Zapper shorts the motor.
    if (from.burnOnHit) {
      target.burnTime = Math.max(target.burnTime, 2);
      target.burnBy = from.name;
    }
    if (from.slowOnHit) target.slowTime = Math.max(target.slowTime, 1);
    const killed = target.hp <= 0 && target.alive;
    if (shieldBroke) emit("shieldBreak", { target });
    if (killed) {
      target.alive = false;
      target.hp = 0;
      target.diedAt = simTime;
      matchKills[from.name] = (matchKills[from.name] || 0) + 1;
      if (!firstBlood) firstBlood = { killer: from.name, victim: target.name, t: simTime };
    }
    emit("hit", { target, from, hull: hullDamage, killed });
    if (killed) {
      emit("kill", { target, from, cause: "weapon" });
      salvage(from);
    }
  }

  // Scrap Salvage: a melee bot that scores a KO rips off spare parts and
  // patches itself up, so brawlers can survive the free-for-all scrum.
  function salvage(from) {
    if (!from || !from.alive || from.ranged || KO_SALVAGE <= 0) return;
    const heal = Math.min(from.maxHp - from.hp, KO_SALVAGE);
    if (heal <= 0) return;
    from.hp += heal;
    emit("salvage", { bot: from, amount: heal });
  }

  // Non-weapon damage (burn). It ignores armor and shields, but the bot that
  // lit the fire still gets credit for the damage and the KO.
  function environmentalDamage(b, amount, cause, byName) {
    const hullDamage = Math.min(b.hp, amount);
    b.hp -= amount;
    if (byName) matchDamage[byName] = (matchDamage[byName] || 0) + hullDamage;
    if (b.hp <= 0 && b.alive) {
      b.alive = false;
      b.hp = 0;
      b.diedAt = simTime;
      const from = byName ? bots.find((o) => o.name === byName) || null : null;
      if (byName) {
        matchKills[byName] = (matchKills[byName] || 0) + 1;
        if (!firstBlood) firstBlood = { killer: byName, victim: b.name, t: simTime };
      }
      emit("kill", { target: b, from, cause });
      salvage(from);
    }
  }

  // Keeps the current target between think intervals; re-evaluates on a timer
  // or as soon as the target is gone.
  function pickTarget(b) {
    const cur = b.targetName ? bots.find((o) => o.name === b.targetName) : null;
    if (cur && simTime < b.retargetAt && canTarget(b, cur)) {
      return { target: cur, dist: Math.hypot(cur.x - b.x, cur.y - b.y) };
    }
    const res = nearestTarget(b);
    if (!res) {
      b.targetName = null;
      return null;
    }
    b.retargetAt = simTime + (res.target.name === b.targetName ? RETHINK : SWITCH_LOCK);
    b.targetName = res.target.name;
    return res;
  }

  // Shared motor control: dodge incoming shells, slide off walls, burn fuel,
  // and ease toward the desired velocity instead of snapping.
  function steer(b, desiredVX, desiredVY, effSpeed, dt) {
    // Dodge: juke sideways away from an incoming ranged projectile.
    for (const pr of projectiles) {
      if (pr.target !== b || pr.dead || pr.missed) continue;
      const pdx = b.x - pr.x;
      const pdy = b.y - pr.y;
      const pdist = Math.hypot(pdx, pdy);
      const REACT = 170;
      if (pdist < REACT) {
        const strength = ((REACT - pdist) / REACT) * 1.4;
        desiredVX += (-pdy / (pdist || 1)) * effSpeed * strength * b.orbitDir;
        desiredVY += (pdx / (pdist || 1)) * effSpeed * strength * b.orbitDir;
      }
    }
    // Nudge back off the arena walls so fleeing/cornered bots slide along
    // the boundary instead of freezing pressed against it.
    const WALL_MARGIN = 70;
    if (b.x < WALL_MARGIN) desiredVX += ((WALL_MARGIN - b.x) / WALL_MARGIN) * effSpeed;
    else if (b.x > W - WALL_MARGIN) desiredVX -= ((b.x - (W - WALL_MARGIN)) / WALL_MARGIN) * effSpeed;
    if (b.y < WALL_MARGIN) desiredVY += ((WALL_MARGIN - b.y) / WALL_MARGIN) * effSpeed;
    else if (b.y > H - WALL_MARGIN) desiredVY -= ((b.y - (H - WALL_MARGIN)) / WALL_MARGIN) * effSpeed;
    // Fuel: dry tanks crawl at a fraction of normal speed.
    const fuelFactor = b.fuel > 0 ? 1 : DRY_SPEED;
    desiredVX *= fuelFactor;
    desiredVY *= fuelFactor;

    const smooth = 1 - Math.exp(-dt * 6);
    b.vx += (desiredVX - b.vx) * smooth;
    b.vy += (desiredVY - b.vy) * smooth;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.fuel = Math.max(0, b.fuel - Math.hypot(b.vx, b.vy) * dt * FUEL_PER_PX);

    // Smoothly turn the hull to face the direction of travel.
    const moveSpeed = Math.hypot(b.vx, b.vy);
    if (moveSpeed > 8) {
      const targetFacing = Math.atan2(b.vy, b.vx);
      let diff = targetFacing - b.facing;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      b.facing += diff * Math.min(1, dt * 8);
    }
    b.x = Math.max(24, Math.min(W - 24, b.x));
    b.y = Math.max(24, Math.min(H - 24, b.y));
  }

  // Nobody in sight (every enemy left is cloaked): check where the last
  // target was seen, then sweep the middle of the arena, so hidden bots
  // always find each other instead of parking until time runs out.
  function search(b, effSpeed, dt) {
    if (b.muzzle > 0) b.muzzle -= dt;
    if (!bots.some((o) => isEnemy(b, o))) {
      b.intent = "idle";
      return;
    }
    let gx = W / 2;
    let gy = H / 2;
    if (b.seekX !== null) {
      if (Math.hypot(b.seekX - b.x, b.seekY - b.y) > 30) {
        gx = b.seekX;
        gy = b.seekY;
      } else {
        b.seekX = null;
        b.seekY = null;
      }
    }
    const dx = gx - b.x;
    const dy = gy - b.y;
    const d = Math.max(1, Math.hypot(dx, dy));
    const ux = dx / d;
    const uy = dy / d;
    // Cruise in, then circle the spot.
    const radial = Math.max(0, Math.min(1, (d - 35) / 60));
    const sway = (1 - radial) * 0.6 * b.orbitDir;
    const cruise = effSpeed * 0.8;
    b.intent = "search";
    steer(b, (ux * radial - uy * sway) * cruise, (uy * radial + ux * sway) * cruise, effSpeed, dt);
  }

  function stepBattle(dt) {
    // Rotate who acts first each tick (seeded, separate from the battle RNG):
    // otherwise later bots always react to fresher positions and shells, and
    // earlier bots always land simultaneous melee swings first.
    const n = bots.length;
    const start = Math.floor(orderRand() * n);
    const dir = orderRand() < 0.5 ? 1 : n - 1;
    for (let k = 0; k < n; k++) {
      const b = bots[(start + dir * k) % n];
      if (!b.alive) continue;
      b.sinceHit += dt;
      if (b.shieldRegen && b.sinceHit >= 3) {
        b.shield = Math.min(b.maxShield, b.shield + b.shieldRegen * dt);
      }
      if (b.regen > 0) b.hp = Math.min(b.maxHp, b.hp + b.regen * dt);
      b.cooldown -= dt;
      // Flame Jet burn: ticks even without a target, and can finish a bot off.
      if (b.burnTime > 0) {
        b.burnTime -= dt;
        environmentalDamage(b, 2 * dt, "burn", b.burnBy);
        if (!b.alive) continue;
      }
      if (b.slowTime > 0) b.slowTime -= dt;
      if (b.revealTime > 0) b.revealTime -= dt;
      if (b.burstTimer > 0) b.burstTimer -= dt;
      // Nitro Boost: a one-time panic burst once a bot first drops below 25% HP.
      if (b.activeBurst && !b.burstUsed && b.hp / b.maxHp < 0.25) {
        b.burstUsed = true;
        b.burstTimer = 3;
        emit("nitro", { bot: b });
      }
      const boosted = b.burstTimer > 0;
      const slowed = b.slowTime > 0;
      const effSpeed = b.speed * (boosted ? 1.8 : 1) * (slowed ? 0.7 : 1);
      const effDmg = b.dmg * (boosted ? 1.5 : 1);
      const res = pickTarget(b);
      if (!res) {
        search(b, effSpeed, dt);
        continue;
      }
      const { target, dist } = res;
      b.seekX = target.x;
      b.seekY = target.y;
      // Movement: steer smoothly toward a style-based standoff distance and
      // orbit once in range. Distance control is continuous (no hard on/off
      // thresholds), so bots settle into a fight instead of twitching.
      const dx = target.x - b.x;
      const dy = target.y - b.y;
      const mag = Math.max(1, dist);
      const ux = dx / mag;
      const uy = dy / mag;
      const cfg = styleCfg(b.style);
      // Sudden death: as the clock runs down — or if nobody has landed a hit
      // for a while — bots hold their ground less and close in more, so
      // fights end in a decisive clash instead of a standoff.
      const urgency = Math.max(
        Math.min(1, Math.max(0, (simTime / duration - 0.7) / 0.3)),
        Math.min(1, Math.max(0, (simTime - lastDamageAt - STALL_AFTER) / 5)),
      );
      const hpFrac = b.hp / b.maxHp;
      const retreatHp = cfg.retreatHp * (1 - urgency);
      const lowHp = retreatHp > 0 && hpFrac < retreatHp;
      const baseDesired = b.ranged ? b.range * 0.8 : b.range * 0.7;
      let desiredMul = cfg.desiredMul * (1 - urgency * 0.55);
      // A hurt ranged bot kites at the edge of its range and keeps shooting.
      if (lowHp && b.ranged) desiredMul = Math.max(desiredMul, 1.5);
      // Never hold a standoff distance beyond actual weapon range — leave some
      // slack so strafing doesn't carry the bot out of range.
      const desired = Math.max(20, Math.min(b.range * (b.ranged ? 0.9 : 0.8), baseDesired * desiredMul));
      // Melee bots only fall back when they can actually recover (repair or
      // shield regen), and only for a limited spell; otherwise they fight on.
      if (b.retreating) {
        const cornered = dist < 120 && (b.x < 50 || b.x > W - 50 || b.y < 50 || b.y > H - 50);
        if (hpFrac >= retreatHp + 0.12 || simTime - b.retreatSince > RETREAT_MAX || cornered) {
          b.retreating = false;
          b.noRetreatUntil = simTime + RETREAT_COOLDOWN;
        }
      } else if (lowHp && !b.ranged && (b.regen > 0 || b.shieldRegen > 0) && simTime >= b.noRetreatUntil) {
        b.retreating = true;
        b.retreatSince = simTime;
      }

      const tx = -uy;
      const ty = ux;
      let desiredVX = 0;
      let desiredVY = 0;
      if (b.retreating) {
        const away = dist < SAFE_DISTANCE;
        desiredVX = (away ? -ux : 0) * effSpeed + tx * b.orbitDir * effSpeed * (away ? 0.35 : 0.2);
        desiredVY = (away ? -uy : 0) * effSpeed + ty * b.orbitDir * effSpeed * (away ? 0.35 : 0.2);
        b.intent = away ? "flee" : "recover";
      } else {
        const err = (dist - desired) / Math.max(28, desired * 0.3);
        const radial = Math.max(-0.6, Math.min(1, err));
        const sway = cfg.orbitSpeed * (1 - Math.min(1, Math.abs(err)));
        desiredVX = (ux * radial + tx * b.orbitDir * sway) * effSpeed;
        desiredVY = (uy * radial + ty * b.orbitDir * sway) * effSpeed;
        b.intent = err > 1 ? "chase" : err < -0.25 ? "kite" : "strafe";
      }
      steer(b, desiredVX, desiredVY, effSpeed, dt);
      // The turret swings quickly onto the current target, independent of hull facing.
      let aimDiff = Math.atan2(dy, dx) - b.turret;
      aimDiff = Math.atan2(Math.sin(aimDiff), Math.cos(aimDiff));
      b.turret += aimDiff * Math.min(1, dt * 14);
      if (b.muzzle > 0) b.muzzle -= dt;
      // Attack
      if (b.weaponId !== "none" && dist <= b.range && b.cooldown <= 0) {
        b.cooldown = b.rate;
        b.muzzle = 0.1;
        // Firing gives a cloaked bot's position away until it has reloaded. A
        // shell fired from full stealth also makes its victim turn on the
        // shooter, so a cloaked sniper can't farm kills from total obscurity.
        if (b.stealth) {
          const ambush = !(b.revealTime > 0);
          b.revealTime = b.rate + REVEAL_PAD;
          if (ambush && b.ranged && target.alive && target.targetName !== b.name) {
            target.targetName = b.name;
            target.retargetAt = simTime + AMBUSH_LOCK;
          }
        }
        // AI filler bots below top skill occasionally whiff their attack.
        const missChance = Math.max(0, (1 - b.skill) * 0.5);
        const hit = missChance <= 0 || battleRand() >= missChance;
        emit("attack", { from: b, target, hit });
        if (hit && b.ranged) {
          const aim = Math.atan2(dy, dx);
          projectiles.push({
            x: b.x + Math.cos(b.turret) * 20,
            y: b.y + Math.sin(b.turret) * 20,
            vx: Math.cos(aim) * SHELL_SPEED,
            vy: Math.sin(aim) * SHELL_SPEED,
            target,
            dmg: effDmg,
            from: b,
            speed: SHELL_SPEED,
            travel: 0,
            missed: false,
            trail: [],
          });
        } else if (hit) {
          damage(target, effDmg, b);
        }
      }
    }
    // Projectiles (rockets with smoke trails)
    for (const pr of projectiles) {
      if (!pr.missed && !pr.target.alive) {
        pr.dead = true;
        continue;
      }
      const dx = pr.target.x - pr.x;
      const dy = pr.target.y - pr.y;
      const d = Math.hypot(dx, dy);
      if (pr.vx === undefined) {
        pr.vx = (dx / Math.max(1, d)) * pr.speed;
        pr.vy = (dy / Math.max(1, d)) * pr.speed;
        pr.travel = 0;
      }
      if (!pr.missed && d < 14) {
        damage(pr.target, pr.dmg, pr.from);
        if (pr.from.splash) {
          emit("blast", { x: pr.target.x, y: pr.target.y, radius: pr.from.splash, from: pr.from });
          for (const other of bots) {
            if (other === pr.target || other === pr.from || !other.alive) continue;
            if (gameMode === "teams" && pr.from.team && other.team === pr.from.team) continue;
            if (Math.hypot(other.x - pr.target.x, other.y - pr.target.y) <= pr.from.splash) {
              damage(other, pr.dmg * 0.45, pr.from);
            }
          }
        }
        pr.dead = true;
        continue;
      }
      if (!pr.missed) {
        if (pr.vx * dx + pr.vy * dy < 0 && d < 60) {
          // Flew past: the target juked it. The dud sails on and fizzles out.
          pr.missed = true;
          pr.missedAt = pr.travel;
          emit("dodge", { target: pr.target, from: pr.from });
        } else {
          const heading = Math.atan2(pr.vy, pr.vx);
          let turn = Math.atan2(dy, dx) - heading;
          turn = Math.atan2(Math.sin(turn), Math.cos(turn));
          const maxTurn = SHELL_TURN * dt;
          const h = heading + Math.max(-maxTurn, Math.min(maxTurn, turn));
          pr.vx = Math.cos(h) * pr.speed;
          pr.vy = Math.sin(h) * pr.speed;
        }
      }
      pr.trail.push({ x: pr.x, y: pr.y });
      if (pr.trail.length > 7) pr.trail.shift();
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      pr.travel += pr.speed * dt;
      const offField = pr.x < -20 || pr.x > W + 20 || pr.y < -20 || pr.y > H + 20;
      if ((pr.missed && (pr.travel - pr.missedAt > 90 || offField)) || pr.travel > 1500) pr.dead = true;
    }
    projectiles = projectiles.filter((p) => !p.dead);
  }

  function tick() {
    stepBattle(FIXED_DT);
    simTime += FIXED_DT;
  }

  // Steps the fight forward until the simulation clock reaches `targetTime`.
  function advance(targetTime) {
    let steps = 0;
    while (simTime < targetTime && steps < MAX_CATCHUP_STEPS) {
      tick();
      steps++;
    }
    return steps;
  }

  // In team mode the fight ends once only one team (or nobody) is left standing.
  function status() {
    const alive = bots.filter((b) => b.alive);
    const unitsLeft = gameMode === "teams" ? new Set(alive.map((b) => b.team || b.name)).size : alive.length;
    return { alive: alive.length, unitsLeft, over: unitsLeft <= 1 || simTime >= duration };
  }

  // Survivors first (most hull wins), then the fallen — last one standing ranks highest.
  // Exact ties (a same-frame double KO, or identical hull) go to whoever dealt
  // more damage, then more KOs, then a seeded coin flip — never roster order.
  function ranking() {
    return [...bots].sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      const primary = a.alive ? b.hp - a.hp : (b.diedAt || 0) - (a.diedAt || 0);
      if (primary) return primary;
      return (
        (matchDamage[b.name] || 0) - (matchDamage[a.name] || 0) ||
        (matchKills[b.name] || 0) - (matchKills[a.name] || 0) ||
        coinFlip(a.name) - coinFlip(b.name)
      );
    });
  }

  // A per-battle, per-name random number that doesn't touch the battle RNG.
  function coinFlip(name) {
    let h = 2166136261;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
    return mulberry32((seed ^ h) >>> 0)();
  }

  function configure(cat, players, mode = "ffa", battleSeed = 123, opts = {}) {
    if (cat) setCatalog(cat);
    latestPlayers = players || [];
    gameMode = mode;
    seed = battleSeed;
    simTime = 0;
    duration = opts.duration || 90;
    matchNames = opts.matchNames || null;
    spawnBots();
  }

  root.BBSim = {
    W,
    H,
    FIXED_DT,
    COLORS,
    PRESETS,
    EXECUTE_BELOW,
    KO_SALVAGE,
    styleCfg,
    setCatalog,
    configure,
    statsFor,
    buildCost,
    tuningCost,
    bonusFuelFor,
    normalizeLoadout,
    randomLoadout,
    nearestTarget,
    damage,
    tick,
    advance,
    status,
    ranking,
    set quiet(v) {
      quiet = !!v;
    },
    get quiet() {
      return quiet;
    },
    set onEvent(fn) {
      handler = fn;
    },
    get bots() {
      return bots;
    },
    get projectiles() {
      return projectiles;
    },
    get simTime() {
      return simTime;
    },
    get duration() {
      return duration;
    },
    get mode() {
      return gameMode;
    },
    get kills() {
      return matchKills;
    },
    get damageDealt() {
      return matchDamage;
    },
    get firstBlood() {
      return firstBlood;
    },
    get budget() {
      return budget;
    },
    get catalog() {
      return catalog;
    },
  };
})(window);
