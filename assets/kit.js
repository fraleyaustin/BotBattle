/* Battle Bots — small UI toolkit: toasts, confirm dialog, connection banner,
   custom-icon image cache and a few formatters. No game logic in here. */
"use strict";

(function (root) {
  const doc = document;

  function ensure(id, cls) {
    let el = doc.getElementById(id);
    if (!el) {
      el = doc.createElement("div");
      el.id = id;
      if (cls) el.className = cls;
      doc.body.appendChild(el);
    }
    return el;
  }

  function toast(message, kind = "info", ms = 2800) {
    const box = ensure("toasts", "toasts");
    box.setAttribute("aria-live", "polite");
    const item = doc.createElement("div");
    item.className = `toast toast-${kind}`;
    item.textContent = message;
    box.appendChild(item);
    while (box.children.length > 4) box.removeChild(box.firstChild);
    requestAnimationFrame(() => item.classList.add("in"));
    setTimeout(() => {
      item.classList.remove("in");
      setTimeout(() => item.remove(), 260);
    }, ms);
  }

  // Replaces window.confirm: resolves true/false, supports Enter and Escape.
  function confirmBox(message, opts = {}) {
    return new Promise((resolve) => {
      const veil = doc.createElement("div");
      veil.className = "modal";
      veil.innerHTML =
        '<div class="modal-card" role="dialog" aria-modal="true">' +
        '<h3 class="modal-title"></h3><p class="modal-msg"></p>' +
        '<div class="modal-actions"><button type="button" class="btn ghost" data-act="no"></button>' +
        '<button type="button" class="btn" data-act="yes"></button></div></div>';
      veil.querySelector(".modal-title").textContent = opts.title || "Are you sure?";
      veil.querySelector(".modal-msg").textContent = message;
      const yes = veil.querySelector('[data-act="yes"]');
      const no = veil.querySelector('[data-act="no"]');
      yes.textContent = opts.ok || "Yes";
      no.textContent = opts.cancel || "Cancel";
      yes.classList.add(opts.danger ? "danger" : "primary");
      const prior = doc.activeElement;
      const done = (value) => {
        doc.removeEventListener("keydown", onKey, true);
        veil.classList.remove("in");
        setTimeout(() => veil.remove(), 180);
        if (prior && prior.focus) prior.focus();
        resolve(value);
      };
      const onKey = (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          done(false);
        } else if (event.key === "Enter" && doc.activeElement !== no) {
          event.preventDefault();
          done(true);
        }
      };
      veil.addEventListener("click", (event) => {
        if (event.target === veil) done(false);
      });
      yes.addEventListener("click", () => done(true));
      no.addEventListener("click", () => done(false));
      doc.addEventListener("keydown", onKey, true);
      doc.body.appendChild(veil);
      requestAnimationFrame(() => veil.classList.add("in"));
      yes.focus();
    });
  }

  let online = true;
  function setOnline(ok) {
    if (ok === online) return;
    online = ok;
    const bar = ensure("offlineBar", "offline");
    bar.textContent = "📡 Connection lost — trying to reconnect…";
    bar.classList.toggle("show", !ok);
    doc.body.classList.toggle("is-offline", !ok);
    if (ok) toast("Back online", "good", 1800);
  }

  // Uploaded bot icons, cached by hash. `onLoad` fires once when the image arrives.
  const icons = {};
  function icon(hash, onLoad) {
    if (!hash) return null;
    let img = icons[hash];
    if (!img) {
      img = new Image();
      img.src = `uploads/icons/${hash}.png`;
      img.onload = () => onLoad && onLoad(hash);
      icons[hash] = img;
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  function fmtTime(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  // Header sound/fullscreen buttons, the F and M hotkeys and the UI click sound — shared by every in-game page.
  function wireChrome() {
    const Sound = root.BBAudio;
    const soundBtn = doc.getElementById("soundBtn");
    const paintSound = () => {
      if (!soundBtn) return;
      if (!Sound || !Sound.available) {
        soundBtn.classList.add("hidden");
        return;
      }
      soundBtn.textContent = Sound.muted ? "🔇" : "🔊";
      soundBtn.setAttribute("aria-pressed", String(!Sound.muted));
      soundBtn.title = Sound.muted ? "Sound off (M)" : "Sound on (M)";
    };
    paintSound();
    if (Sound) Sound.onChange(paintSound);
    if (soundBtn) soundBtn.addEventListener("click", () => Sound && Sound.toggle());

    const toggleFs = () => {
      if (doc.fullscreenElement) doc.exitFullscreen();
      else if (doc.documentElement.requestFullscreen) doc.documentElement.requestFullscreen().catch(() => {});
    };
    const fsBtn = doc.getElementById("fsBtn");
    if (fsBtn) fsBtn.addEventListener("click", toggleFs);
    doc.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((doc.activeElement && doc.activeElement.tagName) || "")) return;
      if (e.key === "f" || e.key === "F") toggleFs();
      else if ((e.key === "m" || e.key === "M") && Sound) Sound.toggle();
    });
    doc.addEventListener("click", (e) => {
      if (Sound && e.target.closest("button, .btn")) Sound.play("click");
    });
  }

  root.BBKit = { toast, confirm: confirmBox, setOnline, icon, fmtTime, clamp, wireChrome };
})(window);
