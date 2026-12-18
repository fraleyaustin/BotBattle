/* Battle Bots — lock-in countdown: the banner every page shows, its sounds,
   and the game master's start/extend/cancel controls. The server only stores
   the deadline; each client counts down locally from the seconds it was sent
   (never from its own wall clock), so a wrong phone clock can't skew it. */
"use strict";

(function (root) {
  const Kit = root.BBKit;
  const play = (name) => root.BBAudio && root.BBAudio.play(name);
  const LS_LEN = "bb_lock_len";
  const LS_AUTO = "bb_lock_auto";
  const LENGTHS = [60, 120, 180, 300];
  const fmt = (sec) => Kit.fmtTime(sec);
  const lenLabel = (sec) => fmt(sec);

  function lowSeconds(spectate) {
    return spectate ? 10 : 5; // the big screen counts down aloud for the room; phones only the last few
  }

  /* ---------------- Banner ---------------- */
  function init(opts) {
    const el = opts.el;
    if (!el) return { sync() {}, info: () => null, paint() {} };
    el.innerHTML =
      '<span class="lb-icon" aria-hidden="true">⏳</span>' +
      '<div class="lb-main"><b class="lb-title"></b><span class="lb-sub"></span></div>' +
      '<span class="lb-time" role="timer"></span>' +
      '<div class="lb-bar" aria-hidden="true"><i></i></div>';
    const ui = {
      icon: el.querySelector(".lb-icon"),
      title: el.querySelector(".lb-title"),
      sub: el.querySelector(".lb-sub"),
      time: el.querySelector(".lb-time"),
      bar: el.querySelector(".lb-bar i"),
    };
    const shown = { icon: "", title: "", sub: "", time: "", level: "", width: "" };
    let timer = null;
    let deadline = 0;
    let lastWhole = null;
    let buzzed = false;
    let warned = false;

    function set(key, value) {
      if (shown[key] === value) return;
      shown[key] = value;
      if (key === "icon") ui.icon.textContent = value;
      else if (key === "title") ui.title.textContent = value;
      else if (key === "sub") ui.sub.textContent = value;
      else if (key === "time") ui.time.textContent = value;
      else if (key === "width") ui.bar.style.width = value;
      else if (key === "level") el.dataset.level = value;
    }

    const leftSeconds = () => Math.max(0, (deadline - performance.now()) / 1000);

    function info() {
      if (!timer) return null;
      const left = leftSeconds();
      const level = left <= 0 ? "done" : left <= 10 ? "urgent" : left <= 30 ? "warn" : "calm";
      return { left, total: timer.total, level, expired: left <= 0, autoLock: timer.autoLock, frozen: timer.frozen };
    }

    function paint() {
      const snap = opts.getSnap();
      const st = info();
      if (!st || !snap) {
        el.classList.add("hidden");
        return;
      }
      el.classList.remove("hidden");
      const humans = snap.players.filter((p) => !p.isBot);
      const ready = humans.filter((p) => p.locked).length;
      const waiting = humans.length - ready;
      const me = opts.spectate ? null : opts.getMe();
      let icon = "⏳";
      let title;
      let sub;
      if (st.expired) {
        icon = "⏰";
        title = "Time's up!";
        if (opts.spectate || !me) sub = `${ready} of ${humans.length} pilots locked in`;
        else if (me.locked) sub = waiting ? `You're locked in — ${waiting} still catching up…` : "You're locked in — the battle is about to begin!";
        else sub = me.build.weapon === "none" ? "Equip a weapon, then lock in — your frame is still unarmed." : "Lock in now — the game master is about to start!";
      } else if (opts.spectate || !me) {
        title = "Lock in time!";
        sub = `${ready} of ${humans.length} pilots locked in`;
      } else if (me.locked) {
        icon = "✅";
        title = "You're locked in";
        sub = waiting ? `Waiting for ${waiting} more pilot${waiting === 1 ? "" : "s"} — ${ready} of ${humans.length} ready.` : "Everyone is ready!";
      } else {
        title = "Lock in before time runs out!";
        sub = st.autoLock ? "Finish your bot, then press Lock in. Armed bots still building get locked automatically." : "Finish your bot, then press Lock in.";
      }
      set("icon", icon);
      set("title", title);
      set("sub", sub);
      set("time", st.expired ? "0:00" : fmt(st.left));
      set("level", st.level);
      set("width", `${Kit.clamp((st.left / Math.max(1, st.total)) * 100, 0, 100).toFixed(1)}%`);
      cues(st, me, snap);
    }

    function cues(st, me, snap) {
      if (st.expired) {
        if (!buzzed) {
          buzzed = true;
          play("buzzer");
          if (!opts.spectate && me) Kit.toast(me.locked ? "⏰ Time's up!" : "⏰ Time's up — lock in now!", "warn", 4000);
        }
        return;
      }
      const whole = Math.ceil(st.left);
      if (whole === lastWhole) return;
      lastWhole = whole;
      if (whole >= 1 && whole <= lowSeconds(opts.spectate)) play("tick");
      else if (whole === 30 && !warned) {
        warned = true;
        if (opts.spectate || !me || !me.locked) play("lockwarn");
        if (!opts.spectate && me && !me.locked) Kit.toast("⏳ 30 seconds left to lock in!", "warn", 3500);
      }
    }

    // `mid` is when the poll that carried this snapshot was in flight (performance.now()).
    function sync(snap, mid) {
      const t = snap.lockTimer || null;
      if (!t) {
        timer = null;
        lastWhole = null;
        buzzed = false;
        warned = false;
        paint();
        return;
      }
      const next = (mid === undefined ? performance.now() : mid) + t.remaining * 1000;
      if (!timer) {
        deadline = next;
        buzzed = t.expired; // opening the page after the buzzer shouldn't buzz again
        warned = t.remaining <= 30;
        lastWhole = null;
      } else if (Math.abs(next - deadline) > 700) {
        if (next - deadline > 1500) {
          // extended or restarted by the game master
          buzzed = t.expired;
          warned = t.remaining <= 30;
          lastWhole = null;
        }
        deadline = next;
      }
      timer = t;
      paint();
    }

    setInterval(paint, 200);
    return { sync, info, paint };
  }

  /* ---------------- Game master controls ---------------- */
  function controls(host, opts) {
    if (!host) return { update() {} };
    let len = LENGTHS.includes(Number(localStorage.getItem(LS_LEN))) ? Number(localStorage.getItem(LS_LEN)) : 120;
    let auto = localStorage.getItem(LS_AUTO) !== "0";
    let mode = "";
    let sig = "";
    let busy = false;

    function render() {
      const html =
        mode === "none"
          ? `<div class="seg">${LENGTHS.map((s) => `<button type="button" class="seg-btn${s === len ? " on" : ""}" data-lt="len" data-v="${s}">${lenLabel(s)}</button>`).join("")}</div>` +
            `<button type="button" class="seg-btn${auto ? " on" : ""}" data-lt="auto" title="When the timer hits zero, armed bots that haven't locked in are locked automatically.">🔒 Auto-lock at 0:00</button>` +
            `<button type="button" class="btn primary small" data-lt="start">⏱ Start ${lenLabel(len)} countdown</button>`
          : mode === "running"
            ? '<div class="seg"><button type="button" class="seg-btn" data-lt="extend" data-v="30">+30s</button>' +
              '<button type="button" class="seg-btn" data-lt="extend" data-v="60">+1:00</button></div>' +
              '<button type="button" class="seg-btn danger" data-lt="cancel">✕ Cancel timer</button>'
            : '<div class="seg"><button type="button" class="seg-btn" data-lt="extend" data-v="30">↺ Reopen +30s</button></div>' +
              '<button type="button" class="seg-btn warn" data-lt="cancel">Dismiss</button>';
      host.innerHTML = html;
    }

    host.addEventListener("click", async (event) => {
      const btn = event.target.closest("[data-lt]");
      if (!btn || busy) return;
      switch (btn.dataset.lt) {
        case "len":
          len = Number(btn.dataset.v);
          localStorage.setItem(LS_LEN, String(len));
          sig = "";
          return void render();
        case "auto":
          auto = !auto;
          localStorage.setItem(LS_AUTO, auto ? "1" : "0");
          sig = "";
          return void render();
      }
      busy = true;
      try {
        if (btn.dataset.lt === "start") {
          const r = await opts.gm("startLockTimer", { seconds: len, autoLock: auto ? 1 : 0 });
          if (r) Kit.toast(`⏱ ${lenLabel(len)} lock-in countdown started`, "good", 2500);
        } else if (btn.dataset.lt === "extend") await opts.gm("extendLockTimer", { seconds: btn.dataset.v });
        else if (btn.dataset.lt === "cancel") await opts.gm("cancelLockTimer");
      } finally {
        busy = false;
      }
    });

    return {
      update(snap) {
        const t = snap && snap.lockTimer;
        const next = !t ? "none" : t.expired ? "expired" : "running";
        const key = `${next}|${len}|${auto}`;
        if (key === sig) return;
        sig = key;
        mode = next;
        render();
      },
    };
  }

  root.BBLockTimer = { init, controls };
})(window);
