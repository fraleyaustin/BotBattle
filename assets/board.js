/* Battle Bots — side panels: pilot board, game-master console, bracket,
   pre-battle bar, reaction bar, taunts and the event log. DOM only; all game
   state lives in the app object handed over by arena.js. */
"use strict";

(function (root) {
  const R = root.BBRender;
  const Sim = root.BBSim;
  const Kit = root.BBKit;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => root.esc(s);

  const ARENA_ICON = { winter: "❄️", workshop: "🛠️", neon: "🌃", foundry: "🌋" };
  const MODES = [
    ["ffa", "🤖", "Free-for-all"],
    ["teams", "🎄", "Teams"],
    ["tournament", "🏆", "Tournament"],
  ];
  const MODE_LABEL = { ffa: "Free-for-all", teams: "Teams", tournament: "Tournament" };
  const AWAY_AFTER = 25;

  function init(app) {
    const S = app.S;
    const board = $("board");
    const sigs = { board: "", gm: "", bracket: "", info: "", pre: "" };
    let lockCtl = null;
    let liveAt = 0;

    const cat = () => S.catalog;
    const teamOf = (id) => (cat().teams && cat().teams[id]) || null;
    const partName = (slot, id) => {
      const part = (cat().parts[slot] || []).find((x) => x.id === id);
      return part ? part.name : id;
    };

    /* ---------------- Event log ---------------- */
    function log(icon, html, cls) {
      const box = $("eventLog");
      if (!box) return;
      const line = document.createElement("div");
      line.className = `log-line ${cls || ""}`;
      line.innerHTML = `<i>${icon}</i><span>${html}</span>`;
      box.prepend(line);
      while (box.children.length > 60) box.removeChild(box.lastChild);
    }

    /* ---------------- Pilot board ---------------- */
    function modelFor(item, t) {
      if (item.build) {
        const b = item.build;
        return { color: b.color, chassisId: b.chassis, weaponId: b.weapon, armorId: b.armor, gadgetId: b.gadget, cosmetic: b.cosmetic, icon: b.icon, t };
      }
      return { color: item.color, chassisId: item.chassisId, weaponId: item.weaponId, armorId: item.armorId, gadgetId: item.gadgetId, cosmetic: item.cosmetic, icon: item.icon, t };
    }

    function drawMini(canvas, item, dead) {
      const ctx = canvas.getContext("2d");
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const m = modelFor(item, 1.2);
      ctx.save();
      ctx.translate(w / 2, h / 2 + 2);
      if (dead) ctx.globalAlpha = 0.35;
      R.drawMachine(ctx, { ...m, facing: -0.45, turret: -0.45, muzzle: 0, odo: 0, flash: 0 }, h / 62);
      const img = Kit.icon(m.icon, () => (sigs.board = ""));
      if (img) {
        const r = 10.5 * (h / 62);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, -r, -r, r * 2, r * 2);
      }
      ctx.restore();
    }

    function boardItems() {
      if (S.phase !== "lobby" && Sim.bots.length) {
        return Sim.bots.map((b) => ({ name: b.name, team: b.team, isBot: b.isBot, isGM: !!S.snap.players.find((p) => p.name === b.name)?.isGM, color: b.color, chassisId: b.chassisId, weaponId: b.weaponId, armorId: b.armorId, gadgetId: b.gadgetId, cosmetic: b.cosmetic, icon: b.icon, bot: b }));
      }
      return S.snap.players.map((p) => ({ ...p, bot: null }));
    }

    function statusOf(p) {
      if (p.isBot) return ["🤖", "AI"];
      if (p.locked) return ["🔒", "Ready"];
      if (S.snap.now - p.lastSeen > AWAY_AFTER) return ["💤", "Away"];
      return ["✏️", "Building"];
    }

    function cardHtml(p, battle) {
      const mode = S.snap.mode;
      const team = mode === "teams" && p.team ? teamOf(p.team) : null;
      const build = p.build || p;
      const sub = `${partName("chassis", build.chassis || build.chassisId)} · ${partName("weapon", build.weapon || build.weaponId)}`;
      const me = !app.spectate && p.name.toLowerCase() === S.name.toLowerCase();
      const gm = app.amGM() && S.phase === "lobby";
      let side = "";
      if (!battle) {
        const [icon, label] = statusOf(p);
        side += `<span class="chip status ${p.isBot ? "ai" : p.locked ? "ready" : "building"}">${icon} ${label}</span>`;
      }
      if (mode === "teams") {
        const tag = team ? `<i style="background:${team.color}"></i>${esc(team.name)}` : "No team";
        side += gm ? `<button type="button" class="team-badge" data-act="team" title="Change team">${tag}</button>` : `<span class="team-badge">${tag}</span>`;
      }
      if (gm && !p.isGM) side += `<button type="button" class="x-btn" data-act="${p.isBot ? "removebot" : "kick"}" title="${p.isBot ? "Remove bot" : "Kick pilot"}">✕</button>`;
      const hp = battle ? '<div class="hp"><span class="hp-fill"></span><b class="hp-num"></b></div>' : "";
      return (
        `<div class="pilot${me ? " me" : ""}${p.isBot ? " bot" : ""}${!battle && p.locked ? " locked" : ""}" data-name="${esc(p.name)}"` +
        (team ? ` style="--team:${team.color}"` : "") +
        `><canvas class="pilot-art" width="112" height="84"></canvas>` +
        `<div class="pilot-main"><div class="pilot-name">${p.isGM ? "👑 " : ""}${esc(p.name)}${me ? " <em>you</em>" : ""}</div>` +
        `<div class="pilot-sub">${esc(sub)}</div>${hp}</div>` +
        `<div class="pilot-side">${side}</div></div>`
      );
    }

    function renderBoard() {
      const snap = S.snap;
      const battle = S.phase !== "lobby";
      const items = boardItems();
      const sig = JSON.stringify([
        battle,
        snap.mode,
        app.amGM(),
        items.map((p) => [p.name, p.team, p.locked, p.isGM, p.isBot, battle ? 0 : statusOf(p)[1], p.color || p.build?.color, p.build ? [p.build.chassis, p.build.weapon, p.build.armor, p.build.gadget, p.build.cosmetic, p.build.icon] : [p.chassisId, p.weaponId, p.armorId, p.gadgetId, p.cosmetic, p.icon]]),
      ]);
      if (sig === sigs.board) return;
      sigs.board = sig;
      $("boardCount").textContent = String(items.length);
      if (!items.length) {
        board.innerHTML = '<p class="empty">No pilots yet — share the link and get the party started!</p>';
        return;
      }
      board.innerHTML = items.map((p) => cardHtml(p, battle)).join("");
      board.querySelectorAll(".pilot").forEach((el, i) => {
        const item = items[i];
        el.__item = item;
        drawMini(el.querySelector(".pilot-art"), item, battle && item.bot && !item.bot.alive);
      });
      live(true);
    }

    // Cheap per-frame-ish refresh of the HP bars while a fight is running.
    function live(force) {
      if (S.phase === "lobby") return;
      const now = performance.now();
      if (!force && now - liveAt < 120) return;
      liveAt = now;
      board.querySelectorAll(".pilot").forEach((el) => {
        const b = el.__item && el.__item.bot;
        if (!b) return;
        const ratio = Math.max(0, Math.min(1, b.hp / b.maxHp));
        const fill = el.querySelector(".hp-fill");
        if (!fill) return;
        fill.style.width = `${ratio * 100}%`;
        fill.style.background = ratio > 0.55 ? "#3ee07d" : ratio > 0.3 ? "#ffcc33" : "#ff4d5e";
        el.querySelector(".hp-num").textContent = b.alive ? String(Math.ceil(b.hp)) : "💀";
        if (el.classList.contains("dead") === b.alive) {
          el.classList.toggle("dead", !b.alive);
          drawMini(el.querySelector(".pilot-art"), el.__item, !b.alive);
        }
      });
    }

    board.addEventListener("click", async (event) => {
      const btn = event.target.closest("[data-act]");
      const card = event.target.closest(".pilot");
      if (!btn || !card || !app.amGM() || S.phase !== "lobby") return;
      const name = card.dataset.name;
      if (btn.dataset.act === "team") {
        const cur = Number((S.snap.players.find((p) => p.name === name) || {}).team || 0);
        await app.gm("setTeam", { target: name, team: (cur + 1) % 5 });
      } else if (btn.dataset.act === "kick") {
        if (await Kit.confirm(`Remove ${name} from the game?`, { title: "Kick pilot", ok: "Kick", danger: true })) await app.gm("kick", { target: name });
      } else if (btn.dataset.act === "removebot") {
        await app.gm("removebot", { bot: name });
      }
    });

    /* ---------------- GM console ---------------- */
    function buildGm() {
      const el = $("gmPanel");
      if (!el) return;
      const dur = (cat().durations || [60, 90, 120, 180]).map((d) => `<button type="button" class="seg-btn" data-act="duration" data-v="${d}">${d}s</button>`).join("");
      const arenas = Object.entries(cat().arenas || {}).map(([id, a]) => `<button type="button" class="seg-btn" data-act="arena" data-v="${id}" title="${esc(a.desc)}">${ARENA_ICON[id] || "🏟️"} ${esc(a.label)}</button>`).join("");
      const modes = MODES.map(([id, icon, label]) => `<button type="button" class="seg-btn" data-act="mode" data-v="${id}">${icon} ${label}</button>`).join("");
      const bots = Object.entries(cat().botTypes || {}).map(([id, b]) => `<button type="button" class="seg-btn" data-act="addbot" data-v="${id}" title="${esc(b.desc)}">+ ${esc(b.label)}</button>`).join("");
      el.innerHTML =
        '<h3><span>👑 Game Master</span><small>only you see this</small></h3>' +
        '<div class="gm-row"><label>Lock-in</label><div class="lt-controls" id="ltControls"></div></div>' +
        `<div class="gm-row"><label>Mode</label><div class="seg">${modes}</div></div>` +
        '<div class="gm-row" data-row="teams"><label>Teams</label><div class="seg">' +
        [2, 3, 4].map((n) => `<button type="button" class="seg-btn" data-act="autoTeams" data-v="${n}">Auto ${n}</button>`).join("") +
        '</div><small class="gm-hint">Balanced by build spend. Tap a badge on a pilot to move them.</small></div>' +
        `<div class="gm-row"><label>Arena</label><div class="seg wrap">${arenas}</div></div>` +
        `<div class="gm-row"><label>Length</label><div class="seg">${dur}</div></div>` +
        `<div class="gm-row"><label>AI bots</label><div class="seg wrap">${bots}<button type="button" class="seg-btn warn" data-act="clearbots">Clear bots</button></div></div>` +
        '<div class="gm-row"><button type="button" class="seg-btn danger" data-act="clearAll">Clear all pilots…</button></div>';
      el.addEventListener("click", async (event) => {
        const btn = event.target.closest("[data-act]");
        if (!btn || S.phase !== "lobby") return;
        const v = btn.dataset.v;
        switch (btn.dataset.act) {
          case "mode":
            return void (await app.gm("setMode", { mode: v }));
          case "autoTeams":
            return void (await app.gm("autoTeams", { count: v }));
          case "arena":
            return void (await app.gm("setSettings", { arena: v }));
          case "duration":
            return void (await app.gm("setSettings", { duration: v }));
          case "addbot": {
            const r = await app.gm("addbot", { type: v });
            if (r) root.BBAudio?.play("join");
            return;
          }
          case "clearbots":
            return void (await app.gm("clearbots"));
          case "clearAll":
            if (await Kit.confirm("This removes every pilot (including everyone's builds) and resets the game. Players will be sent back to the join page.", { title: "Clear all pilots?", ok: "Clear everything", danger: true })) {
              await app.gm("clear");
            }
        }
      });
      lockCtl = root.BBLockTimer ? root.BBLockTimer.controls($("ltControls"), { gm: app.gm }) : null;
    }

    function renderGm() {
      const el = $("gmPanel");
      if (!el) return;
      const s = S.snap;
      const show = app.amGM() && S.phase === "lobby";
      el.classList.toggle("hidden", !show);
      if (show && lockCtl) lockCtl.update(s);
      const sig = JSON.stringify([show, s.mode, s.arena, s.duration]);
      if (sig === sigs.gm) return;
      sigs.gm = sig;
      el.querySelectorAll('[data-act="mode"]').forEach((b) => b.classList.toggle("on", b.dataset.v === s.mode));
      el.querySelectorAll('[data-act="arena"]').forEach((b) => b.classList.toggle("on", b.dataset.v === s.arena));
      el.querySelectorAll('[data-act="duration"]').forEach((b) => b.classList.toggle("on", Number(b.dataset.v) === s.duration));
      el.querySelector('[data-row="teams"]')?.classList.toggle("hidden", s.mode !== "teams");
    }

    /* ---------------- Match info strip + bracket ---------------- */
    function renderInfo() {
      const el = $("matchInfo");
      if (!el) return;
      const s = S.snap;
      const arena = (cat().arenas || {})[s.arena];
      const sig = JSON.stringify([s.mode, s.arena, s.duration]);
      if (sig === sigs.info) return;
      sigs.info = sig;
      el.innerHTML =
        `<span class="chip">${MODES.find((m) => m[0] === s.mode)?.[1] || "🤖"} ${MODE_LABEL[s.mode] || "Free-for-all"}</span>` +
        `<span class="chip">${ARENA_ICON[s.arena] || "🏟️"} ${esc(arena ? arena.label : s.arena)}</span>` +
        `<span class="chip">⏱ ${s.duration}s</span>`;
    }

    const matchLabel = (m) => {
      if (m.b === null) return `${esc(m.a)} <span class="dim">(bye)</span>`;
      return `${m.winner === m.a ? `<strong>${esc(m.a)}</strong>` : esc(m.a)} <span class="dim">vs</span> ${m.winner === m.b ? `<strong>${esc(m.b)}</strong>` : esc(m.b)}`;
    };

    function renderBracket() {
      const panel = $("bracketPanel");
      if (!panel) return;
      const s = S.snap;
      const show = s.mode === "tournament";
      panel.classList.toggle("hidden", !show);
      if (!show) return;
      const canGen = app.amGM() && S.phase === "lobby";
      $("genBracketBtn").classList.toggle("hidden", !canGen);
      const br = s.bracket;
      const sig = JSON.stringify([br, canGen]);
      if (sig === sigs.bracket) return;
      sigs.bracket = sig;
      const view = $("bracketView");
      if (!br) {
        view.innerHTML = '<p class="empty">No bracket yet — the game master generates one to begin.</p>';
        return;
      }
      view.innerHTML =
        br.rounds
          .map(
            (round, ri) =>
              `<div class="bracket-round"><span class="mini-label">Round ${ri + 1}</span>` +
              round
                .map((m, mi) => `<div class="bracket-match${!br.champion && br.current && br.current.round === ri && br.current.index === mi ? " current" : ""}">${matchLabel(m)}</div>`)
                .join("") +
              "</div>",
          )
          .join("") + (br.champion ? `<p class="bracket-champ">🏆 Champion: <strong>${esc(br.champion)}</strong></p>` : "");
    }

    /* ---------------- Pre-battle bar ---------------- */
    function renderPre() {
      const s = S.snap;
      const btn = $("startBtn");
      const msg = $("preBattleMsg");
      const gm = app.amGM();
      const humans = s.players.filter((p) => !p.isBot);
      const ready = humans.filter((p) => p.locked).length;
      let text;
      let showStart = false;
      let label = "⚔️ Start Battle";
      if (s.mode === "tournament") {
        const br = s.bracket;
        if (br && br.champion) text = `🏆 Tournament complete! Champion: ${br.champion}`;
        else if (br && br.current) {
          text = `Next match: ${br.current.a} vs ${br.current.b}`;
          showStart = gm;
          label = "⚔️ Start Match";
        } else text = gm ? "👑 Generate a bracket to begin the tournament." : "Waiting for the game master to set up the bracket…";
      } else if (gm) {
        const noTeam = s.mode === "teams" ? s.players.filter((p) => !p.team).length : 0;
        text = noTeam
          ? `⚠️ ${noTeam} pilot${noTeam === 1 ? " has" : "s have"} no team — try Auto 2 teams below.`
          : `👑 You're in charge — ${ready}/${humans.length} pilots locked in${s.players.length > humans.length ? `, ${s.players.length - humans.length} AI` : ""}.`;
        showStart = true;
        label = `⚔️ Start Battle · ${s.players.length} bot${s.players.length === 1 ? "" : "s"}`;
      } else {
        const g = s.players.find((p) => p.isGM);
        text = `Waiting for ${g ? g.name : "the game master"} to start… (${ready}/${humans.length} locked in)`;
      }
      if (S.phase !== "lobby") {
        showStart = false;
        text = gm ? "🏁 Match over — head back to the garage when everyone is ready." : "🏁 Match over — waiting for the game master…";
      }
      const sig = JSON.stringify([text, showStart, label, S.phase]);
      if (sig === sigs.pre) return;
      sigs.pre = sig;
      msg.textContent = text;
      btn.textContent = label;
      btn.classList.toggle("hidden", !showStart);
    }

    /* ---------------- Reactions and taunts ---------------- */
    function buildChatUi() {
      const bar = $("reactBar");
      if (bar && !app.spectate) {
        bar.innerHTML = (cat().reactions || []).map((e) => `<button type="button" class="react-btn" data-e="${e}" aria-label="React ${e}">${e}</button>`).join("");
        bar.addEventListener("click", (event) => {
          const btn = event.target.closest(".react-btn");
          if (btn) app.react(btn.dataset.e);
        });
      } else if (bar) bar.classList.add("hidden");
      const row = $("tauntRow");
      if (row && !app.spectate) {
        row.innerHTML = (cat().taunts || []).map((t) => `<button type="button" class="taunt-btn">${esc(t)}</button>`).join("");
        row.addEventListener("click", (event) => {
          const btn = event.target.closest(".taunt-btn");
          if (btn) app.taunt(btn.textContent);
        });
      } else if (row) row.classList.add("hidden");
    }

    const seenTaunts = new Set();
    const seenReacts = new Set();
    let bannerTimer = 0;

    function banner(name, text) {
      const el = $("tauntBanner");
      if (!el) return;
      $("tauntText").innerHTML = `<b>${esc(name)}</b> ${esc(text)}`;
      el.classList.add("in");
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => el.classList.remove("in"), 3400);
    }

    function taunts(list, quiet) {
      for (const t of list || []) {
        const key = `${t.name}@${t.t}`;
        if (seenTaunts.has(key)) continue;
        seenTaunts.add(key);
        if (quiet) continue;
        log("💬", `<strong>${esc(t.name)}</strong>: “${esc(t.text)}”`, "taunt");
        banner(t.name, `“${t.text}”`);
        root.BBAudio?.play("taunt");
      }
    }

    function reactions(list, quiet) {
      for (const r of list || []) {
        const key = `${r.name}@${r.t}`;
        if (seenReacts.has(key)) continue;
        seenReacts.add(key);
        if (quiet || (!app.spectate && r.name.toLowerCase() === S.name.toLowerCase())) continue;
        R.fx.emoji(r.emoji);
        root.BBAudio?.play("pop");
      }
    }

    return {
      build() {
        buildGm();
        buildChatUi();
      },
      update() {
        renderBoard();
        renderGm();
        renderInfo();
        renderBracket();
        renderPre();
      },
      invalidate() {
        for (const k in sigs) sigs[k] = "";
      },
      live,
      log,
      taunts,
      reactions,
      banner,
    };
  }

  root.BBBoard = { init };
})(window);
