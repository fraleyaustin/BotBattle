/* Private Garage practice. Uses the real sim on this page only; never calls the API. */
"use strict";

(function (root) {
  const Sim = root.BBSim;
  const DURATION = 30;
  const SEED = 20261211; // repeatable setups make build comparisons useful

  function createRun(catalog, build, opponentId, onEvent) {
    Sim.setCatalog(catalog);
    const clean = Sim.normalizeLoadout(build);
    if (!clean) throw new Error("Choose an affordable build with valid parts before testing.");
    if (clean.weapon === "none") throw new Error("Equip a weapon before starting a Test Drive.");
    const dummy = opponentId === "dummy";
    const preset = Object.hasOwn(Sim.PRESETS, opponentId) ? Sim.PRESETS[opponentId] : null;
    const opponentBuild = dummy
      ? Sim.normalizeLoadout({ chassis: "light", armor: "none", weapon: "none", gadget: "none" })
      : preset && Sim.normalizeLoadout(preset);
    if (!opponentBuild) throw new Error("That practice opponent is unavailable.");

    Sim.quiet = false;
    Sim.onEvent = null;
    Sim.configure(catalog, [
      { name: "Your bot", build: { ...clean, color: build.color, icon: build.icon, cosmetic: { ...build.cosmetic } } },
      { name: dummy ? "Target dummy" : preset.label, build: { ...opponentBuild, color: "#ff9f1c" } },
    ], "ffa", SEED, { duration: DURATION });
    const [pilot, opponent] = Sim.bots;
    if (dummy) {
      opponent.speed = 0;
      opponent.hp = opponent.maxHp = 1000;
    }
    let attacks = 0;
    let hits = 0;
    let stopped = false;
    Sim.onEvent = (type, data) => {
      if (data.from === pilot) {
        if (type === "attack") attacks++;
        if (type === "hit") hits++;
      }
      if (onEvent) onEvent(type, data);
    };
    const over = () => stopped || Sim.status().over;
    return {
      over,
      tick() {
        if (!over()) Sim.tick();
        if (over()) Sim.onEvent = null;
      },
      stop() {
        if (!Sim.status().over) stopped = true;
        Sim.onEvent = null;
      },
      summary() {
        const elapsed = Math.min(DURATION, Sim.simTime);
        const done = over();
        let outcome = "Test running";
        if (stopped) outcome = "Stopped - partial results";
        else if (done && dummy) outcome = opponent.alive ? "Dummy test complete" : "Dummy destroyed!";
        else if (done) outcome = `Practice ${Sim.ranking()[0] === pilot ? "win" : "loss"} - ${Sim.status().alive < 2 ? "knockout" : "time limit"}`;
        return {
          done, outcome, elapsed, attacks, hits,
          hitRate: attacks ? hits / attacks : null,
          damage: Sim.damageDealt[pilot.name] || 0,
          taken: Sim.damageDealt[opponent.name] || 0,
          survival: Math.min(elapsed, pilot.diedAt ?? elapsed),
          hp: pilot.hp, maxHp: pilot.maxHp,
          fuel: pilot.fuel, maxFuel: pilot.maxFuel,
          alive: pilot.alive, dummy,
        };
      },
    };
  }

  function init(opts) {
    const $ = (id) => document.getElementById(id);
    const R = root.BBRender;
    const Kit = root.BBKit;
    const fx = R.fx;
    const dialog = $("testDrive");
    const canvas = $("practiceCanvas");
    const ctx = canvas.getContext("2d");
    const opponent = $("practiceOpponent");
    let run = null;
    let paused = false;
    let raf = 0;
    let lastTs = 0;
    let accumulator = 0;
    let theme = "workshop";

    for (const [id, preset] of Object.entries(Sim.PRESETS)) {
      if (!Sim.normalizeLoadout(preset)) continue;
      opponent.add(new Option(preset.label, id));
    }

    function describeOpponent() {
      $("practiceOpponentInfo").textContent = opponent.value === "dummy"
        ? "Stationary, unarmed target with 1,000 hull and no armor. Try a Starter to test survival against a moving enemy."
        : "An affordable Starter using real combat rules. Each run uses the same seed so you can compare changes.";
    }

    function setText(id, text) {
      const el = $(id);
      if (el.textContent !== text) el.textContent = text;
    }

    function paintTimer() {
      const timer = opts.getLockInfo();
      const locked = opts.isLocked();
      const offline = document.body.classList.contains("is-offline");
      const message = timer
        ? `${timer.expired ? "Lock-in time is up!" : `Lock-in: ${Kit.fmtTime(timer.left)}`} ${locked ? "Your bot is locked in." : "Return to build to lock in."} Practice does not pause the lobby.`
        : `${locked ? "Your bot is locked in. " : ""}A real battle will automatically take you to the Arena.`;
      setText("practiceLock", offline ? "Connection lost - reconnecting. Practice stays local; lobby updates may be delayed." : message);
      $("practiceLock").classList.toggle("urgent", offline || (!!timer && timer.left <= 30));
    }

    function paint() {
      const s = run?.summary();
      const running = s && !s.done;
      const wasRunning = $("practiceStart").disabled;
      opponent.disabled = !!running;
      $("practiceStart").disabled = !!running;
      $("practiceStart").textContent = run ? "Run again" : "Start test";
      $("practicePause").disabled = !running;
      $("practicePause").textContent = paused ? "Resume" : "Pause";
      $("practiceStop").disabled = !running;
      if (wasRunning && !running && dialog.open && (document.activeElement === document.body || document.activeElement?.disabled)) {
        $("practiceStart").focus({ preventScroll: true });
      }
      if (!s) return;
      setText("practiceStatus", paused && running ? "Paused - lobby still live" : s.outcome);
      setText("practiceClock", Kit.fmtTime(DURATION - s.elapsed));
      setText("practiceDamage", s.damage.toFixed(1));
      setText("practiceTaken", s.taken.toFixed(1));
      setText("practiceAccuracy", s.hitRate === null ? "-- (0 attacks)" : `${Math.round(s.hitRate * 100)}% (${s.hits}/${s.attacks})`);
      setText("practiceSurvival", `${s.survival.toFixed(1)}s`);
      setText("practiceHull", `${Math.ceil(s.hp)} / ${s.maxHp}`);
      setText("practiceFuel", `${Math.round((s.fuel / s.maxFuel) * 100)}%`);
      const feedback = !s.done ? "Watch your range, movement and fuel. Stop at any time to tweak your build."
        : !s.attacks ? "No attacks attempted. Try a faster frame or more range to close the gap."
        : !s.alive ? "Knocked out. Try armor or a defensive gadget, then compare the same matchup."
        : s.fuel < 1 ? "Fuel ran out. A fuel gadget or more unspent credits can help you keep moving."
        : s.dummy ? "Ready for a tougher test? Try a moving Starter that fights back."
        : "Compare another style or opponent before locking in. One matchup does not tell the whole story.";
      setText("practiceFeedback", feedback);
    }

    function onEvent(type, data) {
      if (type === "attack") {
        fx.shot(data.from, data.target);
        root.BBAudio?.play("shot", { weapon: data.from.weaponId });
      } else if (type === "hit") {
        fx.hit(data.target, data.from, data.hull, data.killed);
        root.BBAudio?.play(data.hull < 0.5 ? "shield" : "hit", { amount: data.hull });
      } else if (type === "shieldBreak") fx.shieldBreak(data.target);
      else if (type === "blast") fx.blast(data.x, data.y, data.radius);
      else if (type === "kill") {
        if (data.cause === "burn") fx.kill(data.target);
        root.BBAudio?.play("kill");
      }
    }

    function draw(dt) {
      const ratio = Math.min(2, root.devicePixelRatio || 1);
      const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
      const height = Math.round(width * Sim.H / Sim.W);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const k = width / Sim.W;
      const t = Sim.simTime;
      ctx.setTransform(k, 0, 0, k, 0, 0);
      for (const bot of Sim.bots) fx.botTick(bot, dt, t);
      for (const shot of Sim.projectiles) fx.projectileTick(shot, dt);
      fx.update(dt);
      R.drawArena(ctx, theme, t, k);
      fx.drawDecals(ctx);
      for (const shot of Sim.projectiles) R.drawProjectile(ctx, shot, t);
      for (const bot of Sim.bots) R.drawBot(ctx, bot, { isMe: bot === Sim.bots[0], icon: Kit.icon(bot.icon), t });
      fx.draw(ctx);
      for (const bot of Sim.bots) R.drawBotHud(ctx, bot, { isMe: bot === Sim.bots[0] });
      R.drawArenaTop(ctx, theme, t);
    }

    function frame(ts) {
      if (!dialog.open) return;
      try {
        const dt = lastTs ? Math.min(0.1, Math.max(0, (ts - lastTs) / 1000)) : 0;
        lastTs = ts;
        if (run) {
          if (!paused && !run.over()) {
            accumulator += dt * Number($("practiceSpeed").value);
            while (accumulator >= Sim.FIXED_DT && !run.over()) {
              run.tick();
              accumulator -= Sim.FIXED_DT;
            }
          }
          draw(paused ? 0 : dt);
          paint();
        }
        paintTimer();
        raf = requestAnimationFrame(frame);
      } catch (error) {
        run?.stop();
        paint();
        showError(error);
      }
    }

    function showError(error) {
      console.error("Test Drive failed:", error);
      $("practiceError").textContent = error.message || "Test Drive failed. Return to the Garage and try again.";
      $("practiceError").classList.remove("hidden");
    }

    function start() {
      run?.stop();
      try {
        const next = createRun(opts.catalog, opts.getBuild(), opponent.value, onEvent);
        run = next;
        paused = false;
        accumulator = 0;
        lastTs = 0;
        fx.reset();
        $("practiceError").classList.add("hidden");
        canvas.classList.remove("hidden");
        $("practiceResults").classList.remove("hidden");
        paint();
        $("practicePause").focus({ preventScroll: true });
        // Also resumes rendering after a surfaced animation error.
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      } catch (error) {
        showError(error);
      }
    }

    function stop() {
      run?.stop();
      paused = false;
      paint();
    }

    function close() {
      stop();
      cancelAnimationFrame(raf);
      fx.reset();
      if (dialog.open) dialog.close();
      opts.onActive(false);
    }

    $("testDriveBtn").disabled = false;
    $("testDriveBtn").addEventListener("click", () => {
      if (dialog.open) return;
      run = null;
      paused = false;
      lastTs = 0;
      theme = opts.getArena();
      canvas.classList.add("hidden");
      $("practiceResults").classList.add("hidden");
      $("practiceError").classList.add("hidden");
      setText("practiceStatus", "Ready for a 30-second test");
      setText("practiceClock", "0:30");
      describeOpponent();
      paintTimer();
      paint();
      dialog.showModal();
      opts.onActive(true);
      raf = requestAnimationFrame(frame);
    });
    $("practiceClose").addEventListener("click", close);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    document.addEventListener("keydown", (event) => {
      if (dialog.open && event.key === "Escape") {
        event.preventDefault();
        close();
      }
    });
    $("practiceStart").addEventListener("click", start);
    $("practiceStop").addEventListener("click", stop);
    $("practicePause").addEventListener("click", () => {
      paused = !paused;
      lastTs = 0;
      paint();
    });
    opponent.addEventListener("change", describeOpponent);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && run && !run.over()) {
        paused = true;
        lastTs = 0;
        paint();
      }
    });
    root.addEventListener("pagehide", close);
    return { close };
  }

  root.BBTestDrive = { createRun, init };
})(window);
