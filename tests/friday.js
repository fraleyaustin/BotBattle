"use strict";

(async () => {
  const output = document.getElementById("output");
  const results = [];
  const assert = (condition, message) => {
    if (!condition) throw new Error(message);
  };
  const near = (actual, expected) =>
    assert(Math.abs(actual - expected) < 0.000001, `${actual} != ${expected}`);
  try {
    const catalog = await (await fetch("../api.php?action=catalog")).json();
    const { BBSim, BBRender } = window;
    assert(BBSim && BBRender, "sim.js and render.js must be loaded");
    const simulation = {
      statsFor: BBSim.statsFor,
      buildCost: BBSim.buildCost,
      tuningCost: BBSim.tuningCost,
      normalizeLoadout: BBSim.normalizeLoadout,
      randomLoadout: BBSim.randomLoadout,
      nearestTarget: BBSim.nearestTarget,
      damage: BBSim.damage,
      tick: BBSim.tick,
      PRESETS: BBSim.PRESETS,
      configure: (data, players, mode = "ffa", battleSeed = 123) =>
        BBSim.configure(data, players, mode, battleSeed),
      drawMachine: (context, model, scale) =>
        BBRender.drawMachine(context, model, scale),
      bots: () => BBSim.bots,
      projectiles: () => BBSim.projectiles,
    };
    const build = (
      weapon = "spinner",
      gadget = "none",
      targeting = "nearest",
    ) => ({
      chassis: "light",
      armor: "none",
      weapon,
      gadget,
      style: "balanced",
      targeting,
      tune: {},
    });
    const player = (name, loadout = build(), team = 0) => ({
      name,
      build: loadout,
      team,
    });
    const test = (name, check) => {
      try {
        check();
        results.push(`PASS ${name}`);
      } catch (error) {
        results.push(`FAIL ${name}: ${error.message}`);
      }
    };
    simulation.configure(catalog, []);
    test("New equipment stats and affordable presets", () => {
      assert(
        simulation.statsFor(build("mortar")).splash === 65,
        "Mortar splash missing",
      );
      near(simulation.statsFor(build("siphon")).lifesteal, 0.3);
      assert(
        simulation.statsFor(build("spinner", "recharger")).shieldRegen === 5,
        "Recharge missing",
      );
      near(simulation.statsFor(build("spinner", "executioner")).execute, 0.5);
      for (const key of Object.keys(simulation.PRESETS))
        assert(
          simulation.normalizeLoadout(simulation.PRESETS[key]),
          `${key} is invalid`,
        );
    });
    test("All targeting priorities and cloak visibility", () => {
      simulation.configure(catalog, [
        player("Pilot"),
        player("Near"),
        player("Far"),
      ]);
      const [pilot, close, far] = simulation.bots();
      Object.assign(pilot, { x: 100, y: 100 });
      Object.assign(close, { x: 140, y: 100, hp: 90, dmg: 10, rate: 1 });
      Object.assign(far, { x: 300, y: 100, hp: 10, dmg: 30, rate: 1 });
      pilot.range = 250; // long enough that both enemies are within reach
      for (const [priority, expected] of [
        ["nearest", close],
        ["weakest", far],
        ["strongest", far],
        ["farthest", far],
      ]) {
        pilot.targeting = priority;
        assert(
          simulation.nearestTarget(pilot).target === expected,
          `${priority} chose wrong bot`,
        );
      }
      far.stealth = true;
      assert(simulation.nearestTarget(pilot).target === close, "Cloak ignored");
      pilot.scanner = true;
      assert(
        simulation.nearestTarget(pilot).target === far,
        "Scanner did not reveal enemy",
      );
      pilot.range = 60;
      assert(simulation.nearestTarget(pilot).target === close, "Long Shot picked an enemy out of weapon range");
      close.x = 200;
      assert(
        simulation.nearestTarget(pilot).target === close,
        "Long Shot with nothing in range should close on the nearest enemy",
      );
    });
    test("Empty weapon mounts are valid drafts, have no attacks, and never appear in random builds", () => {
      const blank = simulation.normalizeLoadout(build("none"));
      assert(blank, "Bare frame draft rejected");
      near(simulation.buildCost(blank) + simulation.tuningCost(blank.tune), 0);
      const stats = simulation.statsFor({ ...blank, gadget: "overdrive", tune: { dmg: 10, range: 15 } });
      near(stats.dmg, 0);
      near(stats.range, 0);
      simulation.configure(catalog, [player("Empty", blank), player("Target")]);
      const [empty, target] = simulation.bots();
      Object.assign(empty, { x: 100, y: 100, cooldown: 0 });
      Object.assign(target, { x: 100, y: 100, cooldown: 99 });
      let attacks = 0;
      BBSim.onEvent = (type, event) => {
        if (type === "attack" && event.from === empty) attacks++;
      };
      try {
        simulation.tick();
      } finally {
        BBSim.onEvent = null;
      }
      assert(attacks === 0, "An empty mount attacked");
      near(target.hp, target.maxHp);
      assert(simulation.randomLoadout(() => 0).weapon !== "none", "Randomizer chose an empty mount");
    });
    test("Target priorities exclude teammates", () => {
      simulation.configure(
        catalog,
        [
          player("Pilot", build(), 1),
          player("Ally", build(), 1),
          player("Enemy", build(), 2),
        ],
        "teams",
      );
      const [pilot, ally, enemy] = simulation.bots();
      ally.hp = 1;
      for (const priority of Object.keys(catalog.targeting)) {
        pilot.targeting = priority;
        assert(
          simulation.nearestTarget(pilot).target === enemy,
          "Selected teammate",
        );
      }
    });
    test("Siphon heals actual hull damage, never shield damage or overkill", () => {
      simulation.configure(catalog, [
        player("Siphon", build("siphon")),
        player("Target"),
      ]);
      const [attacker, target] = simulation.bots();
      attacker.hp = 50;
      target.shield = 20;
      simulation.damage(target, 10, attacker);
      near(attacker.hp, 50);
      target.shield = 0;
      simulation.damage(target, 10, attacker);
      near(attacker.hp, 53);
      target.hp = 2;
      simulation.damage(target, 10, attacker);
      near(attacker.hp, 53.6);
      simulation.damage(target, 10, attacker);
      near(attacker.hp, 53.6);
    });
    test("Execution bonus applies only below 40 percent hull", () => {
      simulation.configure(catalog, [
        player("Execute", build("spinner", "executioner")),
        player("Target"),
      ]);
      const [attacker, target] = simulation.bots();
      const start = target.maxHp * 0.45;
      target.hp = start;
      simulation.damage(target, 10, attacker);
      near(target.hp, start - 10);
      simulation.damage(target, 10, attacker);
      near(target.hp, start - 25);
    });
    test("Recharge delay, cap and hit reset", () => {
      simulation.configure(catalog, [
        player("Recharge", build("spinner", "recharger")),
      ]);
      const [bot] = simulation.bots();
      bot.shield = 0;
      for (let step = 0; step < 179; step++) simulation.tick();
      near(bot.shield, 0);
      for (let step = 0; step < 62; step++) simulation.tick();
      assert(bot.shield > 4.9, "Shield did not recharge");
      simulation.damage(bot, 1, { color: "white", name: "Fixture" });
      near(bot.sinceHit, 0);
      const shield = bot.shield;
      simulation.tick();
      near(bot.shield, shield);
      for (let step = 0; step < 1000; step++) simulation.tick();
      near(bot.shield, bot.maxShield);
    });
    test("Mortar splash hits nearby enemies, not allies or distant enemies", () => {
      simulation.configure(
        catalog,
        [
          player("Mortar", build("mortar"), 1),
          player("Target", build(), 2),
          player("Neighbor", build(), 2),
          player("Ally", build(), 1),
          player("Distant", build(), 2),
        ],
        "teams",
      );
      const [attacker, target, neighbor, ally, distant] = simulation.bots();
      for (const bot of simulation.bots())
        Object.assign(bot, { x: 140, y: 100, speed: 0, cooldown: 99 });
      distant.x = 400;
      simulation
        .projectiles()
        .push({
          x: target.x,
          y: target.y,
          from: attacker,
          target,
          dmg: 20,
          trail: [],
          speed: 320,
        });
      simulation.tick();
      near(target.hp, target.maxHp - 20);
      near(neighbor.hp, neighbor.maxHp - 9);
      near(ally.hp, ally.maxHp);
      near(attacker.hp, attacker.maxHp);
      near(distant.hp, distant.maxHp);
    });
    test("Randomizer produces 500 valid affordable builds", () => {
      simulation.configure(catalog, []);
      for (let attempt = 0; attempt < 500; attempt++) {
        const loadout = simulation.randomLoadout();
        assert(
          loadout && simulation.buildCost(loadout) <= catalog.budget,
          "Over-budget random build",
        );
        assert(
          simulation.normalizeLoadout(loadout),
          "Invalid randomized build",
        );
        assert(loadout.weapon !== "none", "Random build has no weapon");
      }
      assert(
        simulation.randomLoadout(() => 0),
        "Fallback failed",
      );
    });
    test("Loadout validation rejects invalid parts and excessive cost", () => {
      assert(
        !simulation.normalizeLoadout({ ...build(), weapon: "missing" }),
        "Invalid part accepted",
      );
      assert(
        !simulation.normalizeLoadout({
          ...build("railgun", "cloak"),
          chassis: "heavy",
        }),
        "Excessive cost accepted",
      );
      assert(!simulation.normalizeLoadout(null), "Null loadout accepted");
      near(
        simulation.normalizeLoadout({ ...build(), tune: { hp: NaN } }).tune.hp,
        0,
      );
    });
    test("Seeded battles reproduce identical combat state", () => {
      const players = [
        player("Mortar", build("mortar", "recharger", "strongest")),
        player("Siphon", build("siphon", "executioner", "weakest")),
        player("Flame", build("flamejet", "nitro")),
        player("Zap", build("zapper", "shield")),
      ];
      const run = (batch) => {
        simulation.configure(catalog, players, "ffa", 777);
        for (let frame = 0; frame < 2400 / batch; frame++) {
          for (let step = 0; step < batch; step++) simulation.tick();
        }
        return JSON.stringify(simulation.bots());
      };
      assert(run(1) === run(8), "Combat state depends on frame batching");
    });
    test("Weapon graphics are nonblank, distinctive and never mutate bot state", () => {
      const canvas = document.createElement("canvas");
      canvas.width = 180;
      canvas.height = 90;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const images = new Set();
      for (const weapon of catalog.parts.weapon) {
        context.clearRect(0, 0, 180, 90);
        const model = {
          color: "#dafa38",
          chassisId: "heavy",
          weaponId: weapon.id,
          facing: -0.4,
          turret: -0.4,
        };
        const before = JSON.stringify(model);
        context.save();
        context.translate(90, 45);
        simulation.drawMachine(context, model, 1.3);
        context.restore();
        assert(JSON.stringify(model) === before, "Rendering mutated bot state");
        const pixels = context.getImageData(0, 0, 180, 90).data;
        assert(
          pixels.some((value, index) => index % 4 === 3 && value > 0),
          "Blank weapon image",
        );
        images.add(canvas.toDataURL());
      }
      assert(images.size >= 8, "Weapon silhouettes are not distinctive");
      const transform = context.getTransform();
      near(transform.a, 1);
      near(transform.d, 1);
      near(transform.e, 0);
      near(transform.f, 0);
    });
    const stateOf = () =>
      JSON.stringify(
        BBSim.bots.map((b) => [b.name, b.x, b.y, b.hp, b.shield, b.alive, b.facing, b.turret]),
      );
    const roster = () => [
      player("Mortar", build("mortar", "recharger", "strongest")),
      player("Siphon", build("siphon", "executioner", "weakest")),
      player("Flame", build("flamejet", "nitro")),
      player("Zap", build("zapper", "shield")),
      player("Snow", build("snowcannon")),
    ];
    test("Every armor, gadget, hat, finish and emblem draws something and balances the canvas", () => {
      const canvas = document.createElement("canvas");
      canvas.width = 120;
      canvas.height = 90;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      const paint = (extra) => {
        context.clearRect(0, 0, 120, 90);
        context.save();
        context.translate(60, 50);
        BBRender.drawMachine(context, { color: "#4dd2ff", chassisId: "medium", weaponId: "spinner", facing: -0.3, turret: -0.3, t: 1.2, ...extra }, 1.4);
        context.restore();
        const alpha = context.getImageData(0, 0, 120, 90).data;
        assert(alpha.some((value, index) => index % 4 === 3 && value > 0), "Blank image");
        return canvas.toDataURL();
      };
      const base = paint({});
      for (const armor of catalog.parts.armor) paint({ armorId: armor.id });
      for (const gadget of catalog.parts.gadget) paint({ gadgetId: gadget.id });
      for (const slot of ["hat", "finish", "emblem"]) {
        const ids = Object.keys(catalog.cosmetics[slot]);
        const looks = new Set(ids.map((id) => paint({ cosmetic: { [slot]: id } })));
        assert(looks.size >= ids.length - 1, `${slot} options are not visually distinct`);
      }
      assert(paint({ cosmetic: { hat: "crown", finish: "gold", emblem: "star" } }) !== base, "Cosmetics changed nothing");
      const transform = context.getTransform();
      near(transform.a, 1);
      near(transform.e, 0);
    });
    test("Particles, sound hooks and bot drawing never change combat", () => {
      const canvas = document.createElement("canvas");
      canvas.width = 720;
      canvas.height = 480;
      const context = canvas.getContext("2d");
      const run = (decorated) => {
        BBSim.configure(catalog, roster(), "ffa", 4242);
        BBRender.fx.reset();
        BBSim.onEvent = decorated
          ? (type, d) => {
              if (type === "attack") BBRender.fx.shot(d.from, d.target);
              else if (type === "hit") BBRender.fx.hit(d.target, d.from, d.hull, d.killed);
              else if (type === "shieldBreak") BBRender.fx.shieldBreak(d.target);
              else if (type === "kill" && d.cause === "burn") BBRender.fx.kill(d.target);
              else if (type === "blast") BBRender.fx.blast(d.x, d.y, d.radius);
            }
          : null;
        for (let frame = 0; frame < 1800; frame++) {
          BBSim.tick();
          if (decorated && frame % 3 === 0) {
            for (const bot of BBSim.bots) BBRender.drawBot(context, bot, { t: frame / 60, isMe: true, teamColor: "#4db8ff" });
          }
        }
        BBSim.onEvent = null;
        return stateOf();
      };
      assert(run(false) === run(true), "Visual effects altered the simulation");
    });
    test("Quiet fast-forward matches normal stepping and silences events", () => {
      let events = 0;
      const count = () => {
        events++;
      };
      BBSim.quiet = false;
      BBSim.configure(catalog, roster(), "ffa", 99);
      BBSim.onEvent = count;
      BBSim.advance(20);
      const loud = events;
      const normal = stateOf();
      assert(loud > 0, "Fixture produced no events");
      events = 0;
      BBSim.onEvent = null;
      BBSim.configure(catalog, roster(), "ffa", 99);
      BBSim.onEvent = count;
      BBSim.quiet = true;
      BBSim.advance(15);
      BBSim.quiet = false;
      assert(events === 0, "Quiet mode still emitted events");
      BBSim.advance(20);
      BBSim.onEvent = null;
      assert(stateOf() === normal, "Fast-forward diverged from normal stepping");
    });
    test("Cosmetics never affect stats or combat results", () => {
      const run = (cosmetic) => {
        const players = roster().map((entry) => ({ ...entry, build: { ...entry.build, cosmetic } }));
        BBSim.configure(catalog, players, "ffa", 31337);
        BBSim.advance(30);
        return stateOf();
      };
      assert(
        run(null) === run({ hat: "crown", finish: "gold", trail: "rainbow", emblem: "skull" }),
        "Cosmetics changed the fight",
      );
    });
    const seeded = (a) => () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    test("A committed bot ignores a barely closer rival but switches for a much closer one", () => {
      BBSim.configure(catalog, [player("A"), player("B"), player("C")], "ffa", 5);
      const [a, b, c] = BBSim.bots;
      a.x = 360;
      a.y = 240;
      b.x = 460;
      b.y = 240;
      c.x = 360;
      c.y = 150;
      assert(simulation.nearestTarget(a).target === c, "A fresh bot should pick the nearest enemy");
      a.targetName = "B";
      assert(simulation.nearestTarget(a).target === b, "Dropped its target for a barely closer rival");
      c.y = 180;
      assert(simulation.nearestTarget(a).target === c, "Never switched to a much closer rival");
    });
    test("Bots commit to targets instead of flip-flopping in a brawl", () => {
      const weapons = ["zapper", "spinner", "hammer", "snowcannon", "mortar"];
      let switches = 0;
      let backAndForth = 0;
      let botTicks = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const crowd = weapons.map((weapon, i) => player(`B${i}`, build(weapon, "none", "nearest")));
        BBSim.configure(catalog, crowd, "ffa", seed * 101);
        const memory = new Map();
        while (!BBSim.status().over) {
          BBSim.tick();
          const bots = BBSim.bots;
          if (bots.filter((b) => b.alive).length < 3) continue;
          for (const b of bots) {
            if (!b.alive) continue;
            botTicks++;
            const seen = memory.get(b.name) || { last: null, prev: null, at: -9 };
            if (b.targetName && b.targetName !== seen.last) {
              const old = bots.find((o) => o.name === seen.last);
              if (old && old.alive) {
                switches++;
                if (seen.prev === b.targetName && BBSim.simTime - seen.at < 2) backAndForth++;
              }
              seen.prev = seen.last;
              seen.last = b.targetName;
              seen.at = BBSim.simTime;
            }
            memory.set(b.name, seen);
          }
        }
      }
      const perMinute = switches / (botTicks / 3600);
      assert(perMinute < 30, `Target changes per bot-minute: ${perMinute.toFixed(1)}`);
      assert(backAndForth * 3 <= switches + 3, `Too many A-B-A flip-flops: ${backAndForth} of ${switches}`);
    });
    test("Hurt melee bots without repair fight on; healers retreat briefly, then return", () => {
      const intents = (gadget) => {
        BBSim.configure(
          catalog,
          [player("Hurt", { ...build("zapper", gadget), style: "cautious" }), player("Foe", build("zapper"))],
          "ffa",
          8,
        );
        const [hurt, foe] = BBSim.bots;
        hurt.x = 300;
        hurt.y = 240;
        foe.x = 380;
        foe.y = 240;
        foe.dmg = 0;
        hurt.hp = hurt.maxHp * 0.3;
        const seen = [];
        while (BBSim.simTime < 11) {
          BBSim.tick();
          seen.push([BBSim.simTime, hurt.intent]);
        }
        return seen;
      };
      const stubborn = intents("none");
      assert(!stubborn.some(([, intent]) => intent === "flee" || intent === "recover"), "A bot that cannot heal ran away");
      const healer = intents("repair");
      assert(healer.some(([, intent]) => intent === "flee"), "A bot with a repair drone never retreated");
      let run = 0;
      let longest = 0;
      for (const [, intent] of healer) {
        run = intent === "flee" || intent === "recover" ? run + 1 : 0;
        longest = Math.max(longest, run);
      }
      assert(longest / 60 <= 4.7, `Retreat lasted ${(longest / 60).toFixed(1)}s without a break`);
    });
    test("Duels never stall: every fight ends and damage keeps landing", () => {
      BBSim.setCatalog(catalog);
      let longestGap = 0;
      for (let i = 0; i < 30; i++) {
        const random = seeded(9000 + i);
        const duelists = [0, 1].map((n) => player(`D${n}`, BBSim.randomLoadout(random)));
        BBSim.configure(catalog, duelists, "ffa", 700 + i);
        let lastTotal = 0;
        let lastHit = 0;
        let tickCount = 0;
        while (!BBSim.status().over) {
          BBSim.tick();
          if (++tickCount % 6) continue;
          const total = Object.values(BBSim.damageDealt).reduce((sum, value) => sum + value, 0);
          if (total > lastTotal) {
            lastTotal = total;
            lastHit = BBSim.simTime;
          }
          longestGap = Math.max(longestGap, BBSim.simTime - lastHit);
        }
        assert(BBSim.status().unitsLeft <= 1, `Duel ${i} timed out with both bots alive`);
      }
      assert(longestGap < 15, `Longest damage-free stretch was ${longestGap.toFixed(1)}s`);
    });
    const winnerOf = (players, battleSeed) => {
      BBSim.configure(catalog, players, "ffa", battleSeed);
      while (!BBSim.status().over) BBSim.tick();
      return BBSim.ranking()[0].name;
    };
    test("Spawn seats are seeded, spread out and not tied to join order", () => {
      const eight = () => Array.from({ length: 8 }, (_, i) => player(`S${i}`));
      const seatsFor = (battleSeed) => {
        BBSim.configure(catalog, eight(), "ffa", battleSeed);
        return BBSim.bots.map((b) => [b.x, b.y]);
      };
      assert(JSON.stringify(seatsFor(42)) === JSON.stringify(seatsFor(42)), "Seats are not reproducible");
      const firstSeat = new Set();
      for (let battleSeed = 1; battleSeed <= 40; battleSeed++) {
        const seats = seatsFor(battleSeed);
        const [x0, y0] = seats[0];
        firstSeat.add(Math.round((Math.atan2(y0 - BBSim.H / 2, x0 - BBSim.W / 2) * 4) / Math.PI));
        seats.forEach(([x, y], i) => {
          assert(x > 40 && x < BBSim.W - 40 && y > 40 && y < BBSim.H - 40, `Seat ${i} is against the wall`);
          for (let j = 0; j < i; j++) {
            assert(Math.hypot(x - seats[j][0], y - seats[j][1]) >= 40, `Seats ${j} and ${i} overlap`);
          }
        });
      }
      assert(firstSeat.size >= 6, "The first player to join always spawns in the same spot");
      const wins = new Map();
      for (let battleSeed = 1; battleSeed <= 96; battleSeed++) {
        const name = winnerOf(eight(), 5000 + battleSeed);
        wins.set(name, (wins.get(name) || 0) + 1);
      }
      for (let i = 0; i < 8; i++) {
        const count = wins.get(`S${i}`) || 0;
        assert(count >= 4 && count <= 24, `Join slot ${i} won ${count} of 96 identical free-for-alls`);
      }
    });
    test("Mirror duels are a coin flip, not decided by roster order", () => {
      let firstWins = 0;
      const duels = 240;
      for (let battleSeed = 1; battleSeed <= duels; battleSeed++) {
        if (winnerOf([player("P0", build("shotgun")), player("P1", build("shotgun"))], 300 + battleSeed) === "P0") firstWins++;
      }
      const share = firstWins / duels;
      assert(share >= 0.38 && share <= 0.62, `The first-listed bot won ${firstWins} of ${duels} mirror duels`);
    });
    test("Melee KOs salvage HP; ranged KOs do not", () => {
      simulation.configure(catalog, [
        player("Brawler", build("spinner")),
        player("Gunner", build("shotgun")),
        player("V1"),
        player("V2"),
        player("V3"),
      ]);
      const [brawler, gunner, v1, v2, v3] = simulation.bots();
      brawler.hp = 20;
      v1.hp = 1;
      simulation.damage(v1, 5, brawler);
      near(brawler.hp, 20 + BBSim.KO_SALVAGE);
      brawler.hp = brawler.maxHp - 10;
      v2.hp = 1;
      simulation.damage(v2, 5, brawler);
      near(brawler.hp, brawler.maxHp);
      gunner.hp = 20;
      v3.hp = 1;
      simulation.damage(v3, 5, gunner);
      near(gunner.hp, 20);
    });
    test("Burn KOs credit the bot that lit the fire", () => {
      simulation.configure(catalog, [player("Torch", build("flamejet")), player("Victim")]);
      const [torch, victim] = simulation.bots();
      Object.assign(torch, { x: 60, y: 240, cooldown: 99 });
      Object.assign(victim, { x: BBSim.W - 60, y: 240, cooldown: 99 });
      victim.hp = 3;
      simulation.damage(victim, 1, torch);
      let killEvent = null;
      BBSim.onEvent = (type, d) => {
        if (type === "kill") killEvent = d;
      };
      for (let step = 0; step < 150 && victim.alive; step++) simulation.tick();
      BBSim.onEvent = null;
      assert(!victim.alive, "The burn never finished the victim");
      assert(killEvent && killEvent.cause === "burn" && killEvent.from === torch, "Burn KO was not credited");
      assert(BBSim.kills.Torch === 1, "Kill count missing the burn KO");
    });
    test("A ranged shot from stealth makes its victim turn on the shooter", () => {
      simulation.configure(catalog, [
        player("Sniper", build("railgun", "cloak")),
        player("Target"),
        player("Decoy"),
      ]);
      const [sniper, target, decoy] = simulation.bots();
      Object.assign(target, { x: 200, y: 240, targetName: "Decoy", retargetAt: 99, cooldown: 99 });
      Object.assign(decoy, { x: 240, y: 240, cooldown: 99 });
      Object.assign(sniper, { x: 360, y: 240, targetName: "Target", retargetAt: 99, cooldown: 0 });
      assert(simulation.nearestTarget(target).target === decoy, "The cloaked sniper was visible before firing");
      simulation.tick();
      assert(sniper.revealTime > sniper.rate, "Firing should reveal the sniper until it has reloaded");
      assert(target.targetName === "Sniper", "The ambushed bot did not turn on the hidden shooter");
    });
    test("Lab reports actual weapon classes and credits eliminated winning teammates", () => {
      const record = {
        src: "random", n: 2, teamsN: 2, fmt: "ffa", win: 0, teamWin: null,
        chassis: "light", armor: "none", weapon: "spinner", gadget: "scanner",
        style: "aggro", targeting: "nearest", range: 107, ranged: false,
        noFuel: 0, travel: 1, cost: 500, tuneCost: 0, spawnIdx: 0,
      };
      const recs = [
        { ...record, win: 1 },
        { ...record, weapon: "shotgun", ranged: true },
        { ...record, fmt: "teams", n: 4, teamWin: 1, win: 1 },
        { ...record, fmt: "teams", n: 4, teamWin: 1, win: 0 },
        { ...record, fmt: "teams", n: 4, teamWin: 0, ranged: true },
        { ...record, fmt: "teams", n: 4, teamWin: 0, ranged: true },
        { ...record, fmt: "duel" },
        { ...record, fmt: "duel", ranged: true, win: 1 },
      ];
      const battles = ["ffa", "teams", "duel", "mirror"].map((fmt) => ({
        fmt, endT: 10, timeout: false, winner: "P0",
        kills: { burn: 0 }, idleStalemate: 0,
      }));
      const lines = window.dash({ battles, recs }, catalog).split("\n");
      assert(lines.find((line) => line.startsWith("ranged ffa ")).includes("melee 2.00 (n=1, wins=1, expected=0.50)"), "Extended melee reach was classified as a ranged weapon");
      assert(lines.find((line) => line.startsWith("ranged teams ")).includes("melee 2.00 (n=2, wins=2, expected=1.00)"), "Eliminated winning teammate was excluded from team balance");
      assert(lines.includes("Winning teammates without individual win credit: 1."), "Missing game win credit was hidden");
    });
    test("Test Drive rejects unarmed, over-budget and unavailable opponents", () => {
      for (const [loadout, opponent, message] of [
        [build("none"), "dummy", "Equip a weapon"],
        [{ ...build("mortar", "executioner"), chassis: "heavy", armor: "aegis" }, "dummy", "affordable"],
        [build(), "missing", "unavailable"],
      ]) {
        let error = "";
        try {
          window.BBTestDrive.createRun(catalog, loadout, opponent);
        } catch (e) {
          error = e.message;
        }
        assert(error.includes(message), `Expected ${message}, got ${error}`);
      }
    });
    test("Test Drive snapshots builds and measures a stationary, harmless dummy", () => {
      const source = { ...build(), color: "#123abc", cosmetic: { hat: "none" } };
      const before = JSON.stringify(source);
      const run = window.BBTestDrive.createRun(catalog, source, "dummy");
      const [pilot, dummy] = BBSim.bots;
      const position = [dummy.x, dummy.y];
      assert(run.summary().hitRate === null, "Zero attempts must not produce NaN or a fake hit rate");
      source.weapon = "railgun";
      source.cosmetic.hat = "santa";
      assert(pilot.weaponId === "spinner" && pilot.cosmetic.hat === "none", "Practice shares mutable build data");
      source.weapon = "spinner";
      source.cosmetic.hat = "none";
      while (!run.over()) run.tick();
      const s = run.summary();
      assert(JSON.stringify(source) === before, "Practice changed the Garage build");
      near(dummy.x, position[0]);
      near(dummy.y, position[1]);
      near(s.taken, 0);
      near(s.hp, s.maxHp);
      near(s.damage, 1000 - dummy.hp);
      near(s.hitRate, 1);
      assert(s.hits > 0 && s.hits === s.attacks, "Melee hit accounting is wrong");
      assert(s.elapsed <= 30 && s.survival === s.elapsed, "Test did not stop at its limit");
      const end = JSON.stringify(s);
      run.tick();
      assert(JSON.stringify(run.summary()) === end, "Finished practice kept advancing");
      run.stop();
    });
    test("Test Drive starter duels match the real simulation and repeat exactly", () => {
      const loadout = simulation.PRESETS.sniper;
      const capture = () => JSON.stringify({
        time: BBSim.simTime,
        bots: BBSim.bots.map((b) => [b.name, b.x, b.y, b.hp, b.alive, b.diedAt]),
        damage: BBSim.damageDealt,
        kills: BBSim.kills,
      });
      const finish = () => {
        const run = window.BBTestDrive.createRun(catalog, loadout, "gladiator");
        while (!run.over()) run.tick();
        assert(run.summary().hitRate <= 1, "Ranged hits exceeded attacks");
        assert(run.summary().outcome.startsWith("Practice "), "Duel outcome missing");
        return capture();
      };
      const first = finish();
      assert(finish() === first, "Run again changed the seeded matchup");
      BBSim.configure(catalog, [
        player("Your bot", simulation.normalizeLoadout(loadout)),
        player("Gladiator", simulation.normalizeLoadout(simulation.PRESETS.gladiator)),
      ], "ffa", 20261211, { duration: 30 });
      while (!BBSim.status().over) BBSim.tick();
      assert(capture() === first, "Practice changed real combat behavior");
    });
    test("Stopping Test Drive freezes partial results and a new run resets metrics", () => {
      const run = window.BBTestDrive.createRun(catalog, build(), "dummy");
      for (let i = 0; i < 300; i++) run.tick();
      run.stop();
      assert(run.summary().outcome === "Stopped - partial results", "Cancellation claimed a completed match");
      const stopped = JSON.stringify(run.summary());
      for (let i = 0; i < 60; i++) run.tick();
      assert(JSON.stringify(run.summary()) === stopped, "Stopped practice kept advancing");
      const next = window.BBTestDrive.createRun(catalog, build(), "dummy");
      const s = next.summary();
      assert(!s.done && s.elapsed === 0 && s.damage === 0 && s.attacks === 0 && s.hits === 0, "New run retained old results");
      next.stop();
    });
    output.textContent = results.join("\n");
    document.title = results.some((result) => result.startsWith("FAIL"))
      ? "FAIL Friday Tests"
      : `PASS ${results.length} Friday Tests`;
  } catch (error) {
    output.textContent = `FAIL ${error.stack}`;
    document.title = "FAIL Friday Tests";
  }
})();
