/* Battle Bots — garage orchestrator: the pre-lobby where pilots build, tune and
   lock in. Polls the shared game state, runs the workshop, the lock-in
   countdown and a small "ready room", and hands everyone to the arena the
   moment the game master starts the battle. */
"use strict";

(function () {
  const R = window.BBRender;
  const Sim = window.BBSim;
  const Kit = window.BBKit;
  const $ = (id) => document.getElementById(id);
  const esc = window.esc;
  const AWAY_AFTER = 25; // seconds without a heartbeat before a pilot shows as away

  const S = {
    catalog: null,
    snap: null,
    me: null,
    name: window.store.name,
    lastNow: 0,
    fails: 0,
    lockStamp: -1e9, // when we last locked/unlocked ourselves, so a stale poll can't flip the button back
    gone: false,
  };
  let ws = null;
  let lockBanner = null;
  let lockControls = null;
  let testDrive = null;
  let pollTimer = 0;
  let readySig = "";

  const amGM = () => !!(S.me && S.me.isGM);
  const findMe = (players) => players.find((p) => p.name.toLowerCase() === S.name.toLowerCase()) || null;

  /* ---------------- Navigation ---------------- */
  async function goArena(message, replace) {
    if (S.gone) return;
    S.gone = true;
    clearTimeout(pollTimer);
    testDrive?.close();
    $("testDriveBtn").disabled = true;
    ws?.setBattle(true);
    if (message) Kit.toast(message, "info", 2500);
    try {
      if (ws) await ws.flush(); // never leave with an unsaved tweak
    } catch {
      /* the arena page still works with the last saved build */
    }
    if (replace) location.replace("game.php");
    else location.href = "game.php";
  }

  function leave(message) {
    if (S.gone) return;
    S.gone = true;
    testDrive?.close();
    $("testDriveBtn").disabled = true;
    Kit.toast(message, "warn", 4000);
    window.store.forget();
    setTimeout(() => location.replace("index.php"), 1600);
  }

  /* ---------------- Game master actions ---------------- */
  async function gm(action, extra) {
    try {
      const r = await window.api(action, { name: S.name, ...(extra || {}) });
      if (!r.ok) {
        Kit.toast(r.error || "That didn't work.", "warn");
        return null;
      }
      if (r.players) handleState(r, performance.now());
      return r;
    } catch {
      Kit.toast("Server unreachable — try again.", "warn");
      return null;
    }
  }

  /* ---------------- Ready room ---------------- */
  function statusOf(p) {
    if (p.isBot) return ["🤖", "AI", "ai"];
    if (p.locked) return ["🔒", "Ready", "ready"];
    if (S.snap.now - p.lastSeen > AWAY_AFTER) return ["💤", "Away", "away"];
    return ["✏️", "Building", "building"];
  }

  function drawMini(canvas, p) {
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    const b = p.build;
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2 + 2);
    R.drawMachine(ctx, { color: b.color, chassisId: b.chassis, weaponId: b.weapon, armorId: b.armor, gadgetId: b.gadget, cosmetic: b.cosmetic, facing: -0.45, turret: -0.45, muzzle: 0, odo: 0, t: 1.2, flash: 0 }, h / 62);
    const img = Kit.icon(b.icon, () => (readySig = ""));
    if (img) {
      const r = 10.5 * (h / 62);
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, -r, -r, r * 2, r * 2);
    }
    ctx.restore();
  }

  function renderReady() {
    const players = S.snap.players;
    const sig = JSON.stringify(players.map((p) => [p.name, p.locked, p.isBot, p.isGM, statusOf(p)[1], p.build.color, p.build.chassis, p.build.weapon, p.build.armor, p.build.gadget, p.build.cosmetic, p.build.icon]));
    if (sig === readySig) return;
    readySig = sig;
    const humans = players.filter((p) => !p.isBot);
    $("readyCount").textContent = `${humans.filter((p) => p.locked).length}/${humans.length}`;
    const list = $("readyList");
    if (!players.length) {
      list.innerHTML = '<p class="empty">Nobody here yet.</p>';
      return;
    }
    list.innerHTML = players
      .map((p) => {
        const [icon, label, kind] = statusOf(p);
        const me = p.name.toLowerCase() === S.name.toLowerCase();
        return `<div class="ready-chip ${kind}${me ? " me" : ""}" title="${esc(p.name)} — ${label}"><canvas width="84" height="62"></canvas><b>${p.isGM ? "👑 " : ""}${esc(p.name)}</b><span>${icon} ${label}</span></div>`;
      })
      .join("");
    list.querySelectorAll(".ready-chip").forEach((el, i) => drawMini(el.querySelector("canvas"), players[i]));
  }

  /* ---------------- State ---------------- */
  function handleState(r, mid) {
    if (S.gone || r.now < S.lastNow) return;
    S.lastNow = r.now;
    S.snap = r;
    S.me = findMe(r.players);
    if (!S.me) {
      leave("You were removed from the game. Rejoin to keep playing!");
      return;
    }
    window.store.gm = S.me.isGM;
    if (r.state === "battling") {
      goArena("⚔️ Battle time — heading to the arena!", true);
      return;
    }
    if (ws) {
      if (performance.now() - S.lockStamp > 2500) ws.setLocked(S.me.locked);
      ws.setFrozen(!!(r.lockTimer && r.lockTimer.frozen) && !S.me.isGM);
    }
    lockBanner.sync(r, mid);
    lockControls.update(r);
    $("gmBar").classList.toggle("hidden", !amGM());
    $("hudName").textContent = `${amGM() ? "👑 " : "🤖 "}${S.name}`;
    $("toArena").classList.toggle("pulse", !!(r.lockTimer && r.lockTimer.expired));
    renderReady();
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

  /* ---------------- Boot ---------------- */
  function wire() {
    Kit.wireChrome();
    $("hudName").addEventListener("click", async () => {
      if (await Kit.confirm("Leave this seat and join under a different name?", { title: "Switch pilot", ok: "Switch" })) {
        if (ws) await ws.flush();
        window.store.forget();
        location.href = "index.php";
      }
    });
    document.querySelectorAll('a[href="game.php"]').forEach((a) =>
      a.addEventListener("click", (event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return;
        event.preventDefault();
        goArena();
      }),
    );
    document.addEventListener("visibilitychange", () => {
      if (document.hidden && ws) ws.flush();
    });
  }

  async function boot() {
    if (!S.name) {
      location.replace("index.php");
      return;
    }
    let cat;
    let st;
    try {
      [cat, st] = await Promise.all([window.api("catalog"), window.api("state", { name: S.name })]);
      if (!cat.ok || !st.ok) throw new Error("bad response");
      if (!findMe(st.players)) {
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
    S.snap = st;
    S.me = findMe(st.players);

    ws = window.BBWorkshop.init({
      catalog: cat,
      build: S.me.build,
      locked: S.me.locked,
      onLockChange: (locked) => {
        S.lockStamp = performance.now();
        S.me.locked = locked;
        const mine = S.snap.players.find((p) => p.name === S.me.name);
        if (mine) mine.locked = locked;
        lockBanner.paint();
        renderReady();
        Kit.toast(locked ? "Locked in — you're ready to fight!" : "Unlocked — tweak away.", locked ? "good" : "info", 2000);
      },
    });
    lockBanner = window.BBLockTimer.init({ el: $("lockBanner"), getSnap: () => S.snap, getMe: () => S.me, spectate: false });
    lockControls = window.BBLockTimer.controls($("ltControls"), { gm });
    testDrive = window.BBTestDrive.init({
      catalog: cat,
      getBuild: () => ws.build,
      isLocked: () => ws.locked,
      getArena: () => S.snap.arena,
      getLockInfo: () => lockBanner.info(),
      onActive: (value) => ws.setActive(!value),
    });
    wire();
    handleState(st, performance.now());
    pollTimer = setTimeout(poll, 1200);
  }

  window.BBGarage = { S, handleState };
  boot();
})();
