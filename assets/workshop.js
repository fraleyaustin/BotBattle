/* Battle Bots — workshop: part shop, tuning, looks, presets, saved loadouts,
   animated preview and debounced auto-save. Owns the player's own build. */
"use strict";

(function (root) {
  const Sim = root.BBSim;
  const R = root.BBRender;
  const Kit = root.BBKit;
  const $ = (id) => document.getElementById(id);

  const SLOTS = ["chassis", "armor", "weapon", "gadget"];
  const SLOT_LABEL = { chassis: "Frame", armor: "Armor", weapon: "Weapon", gadget: "Gadget" };
  const SEG = { chassis: "#4db8ff", armor: "#9fb0bd", weapon: "#ff5a6a", gadget: "#ffd166", tune: "#c77dff" };
  const DEFAULTS = { chassis: "light", armor: "none", weapon: "spinner", gadget: "none" };
  const TABS = [
    ["presets", "🎁", "Starters"],
    ["chassis", "🦾", "Frame"],
    ["armor", "🛡️", "Armor"],
    ["weapon", "⚔️", "Weapon"],
    ["gadget", "🔋", "Gadget"],
    ["tune", "🎛️", "Tune"],
    ["tactics", "🧠", "Tactics"],
    ["look", "🎨", "Look"],
  ];
  const TRAIL_ICON = { none: "🚫", snow: "❄️", sparkle: "✨", flame: "🔥", rainbow: "🌈", bubbles: "💧" };
  const LOOK_TITLE = { finish: "Paint finish", hat: "Hat", trail: "Trail", emblem: "Emblem" };
  const STAT_MAX = { hp: 360, speed: 4.5, dps: 50, range: 280, fuel: 900 };

  const esc = (s) => root.esc(s);

  /* ---------------- Tooltips: exact numbers behind the flavor text ---------------- */
  function partTooltip(part) {
    const lines = [`${part.name} — ${part.cost === 0 ? "FREE" : part.cost + "c"}`];
    const sign = (n) => (n > 0 ? "+" : "") + n;
    if (part.hp) lines.push(`HP: ${sign(part.hp)}`);
    if (part.speed) lines.push(`Speed: ${sign(part.speed)}`);
    if (part.dmg) lines.push(`Damage: ${sign(part.dmg)}`);
    if (part.rate) lines.push(`Attack cooldown: ${part.rate}s`);
    if (part.range) lines.push(part.rate ? `Range: ${part.range}px` : `Range: +${part.range}px`);
    if (part.dmgReduce) lines.push(`Damage reduction: ${Math.round(part.dmgReduce * 100)}%`);
    if (part.fuel) lines.push(`Fuel: +${part.fuel}`);
    if (part.shieldHp) lines.push(`Shield: ${part.shieldHp} HP`);
    if (part.regen) lines.push(`Regen: ${part.regen} HP/sec`);
    if (part.shieldRegen) lines.push(`Shield recharge: ${part.shieldRegen}/sec after 3s without a hit`);
    if (part.splash) lines.push(`Splash: 45% damage within ${part.splash}px`);
    if (part.lifesteal) lines.push(`Hull damage healing: ${part.lifesteal * 100}%`);
    if (part.execute) lines.push(`Bonus damage below ${Math.round(Sim.EXECUTE_BELOW * 100)}% enemy HP: ${Math.round(part.execute * 100)}%`);
    if (part.ranged) lines.push("Ranged weapon (fires projectiles)");
    if (part.scanner) lines.push("Reveals cloaked bots");
    if (part.stealth) lines.push("Hidden from enemies unless they're close; firing reveals you until you've reloaded, and a ranged shot fired from full stealth makes the victim turn on you");
    if (part.burn) lines.push("Applies a 2 HP/sec burn for 2s on hit");
    if (part.slow) lines.push("Slows the target's movement by 30% for 1s on hit");
    if (part.activeBurst) lines.push("Auto-triggers a 3s +80% speed / +50% dmg burst below 25% HP");
    lines.push(part.desc);
    return lines.join("\n");
  }

  function styleTooltip(key, s) {
    const cfg = Sim.styleCfg(key);
    return [
      `${s.icon || ""} ${s.label}`.trim(),
      `Preferred range: ${Math.round(cfg.desiredMul * 100)}% of weapon range`,
      cfg.retreatHp > 0 ? `Retreats once below ${Math.round(cfg.retreatHp * 100)}% HP` : "Never retreats",
      `Orbit speed: ${Math.round(cfg.orbitSpeed * 100)}% of move speed`,
      s.desc,
    ].join("\n");
  }

  function tuneTooltip(def) {
    const total = Math.round(def.perPoint * def.max * 100) / 100;
    return (
      `${def.label}: ${def.perPoint > 0 ? "+" : ""}${def.perPoint} ${def.suffix} per point\n` +
      `Max ${def.max} points = ${total > 0 ? "+" : ""}${total} ${def.suffix}\n` +
      `Cost: ${def.unitCost}c per point`
    );
  }

  function init(opts) {
    const catalog = opts.catalog;
    const budget = catalog.budget;
    const panel = $("shopWrap");
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

    let locked = !!opts.locked;
    let inBattle = false;
    let active = true;
    let dirty = false;
    let saving = false;
    let lastFailed = false;
    let lockBusy = false;
    let clearBusy = false;
    let frozen = false; // the game master's timer ran out: ordinary pilots can't unlock any more
    let saveTimer = null;
    let tab = "presets";
    const refreshers = []; // [fn(isTabVisible)] re-run on every paint
    const paneOf = {};

    const partOf = (slot, id) => (catalog.parts[slot] || []).find((p) => p.id === id) || catalog.parts[slot][0];
    const firstKey = (obj) => Object.keys(obj)[0];

    function sanitize(src) {
      const out = { ...(src || {}) };
      for (const slot of SLOTS) {
        const ok = catalog.parts[slot].some((p) => p.id === out[slot]);
        out[slot] = ok ? out[slot] : catalog.parts[slot].some((p) => p.id === DEFAULTS[slot]) ? DEFAULTS[slot] : catalog.parts[slot][0].id;
      }
      out.style = catalog.styles[out.style] ? out.style : "balanced";
      out.targeting = catalog.targeting?.[out.targeting] ? out.targeting : "nearest";
      out.tune = {};
      for (const [key, def] of Object.entries(catalog.tune || {})) {
        const pts = Math.floor(Number(src?.tune?.[key] || 0));
        out.tune[key] = Number.isFinite(pts) ? Math.max(0, Math.min(def.max, pts)) : 0;
      }
      const cos = (src && src.cosmetic) || {};
      out.cosmetic = {};
      for (const slot of Object.keys(catalog.cosmetics || {})) {
        out.cosmetic[slot] = catalog.cosmetics[slot][cos[slot]] !== undefined ? cos[slot] : firstKey(catalog.cosmetics[slot]);
      }
      out.color = /^#[0-9a-f]{6}$/i.test(out.color || "") ? out.color : Sim.COLORS[Math.floor(Math.random() * Sim.COLORS.length)];
      out.icon = out.icon || null;
      return out;
    }

    let build = sanitize(opts.build);
    const wasMissingColor = !opts.build || !/^#[0-9a-f]{6}$/i.test(opts.build.color || "");

    const cost = () => Sim.buildCost(build) + Sim.tuningCost(build.tune);
    const blocked = () => locked || inBattle;

    function modelFor(over, t = 0) {
      const c = { ...build, ...over, cosmetic: { ...build.cosmetic, ...((over && over.cosmetic) || {}) } };
      return {
        color: c.color,
        chassisId: c.chassis,
        weaponId: c.weapon,
        armorId: c.armor,
        gadgetId: c.gadget,
        cosmetic: c.cosmetic,
        facing: -0.5,
        turret: -0.5,
        muzzle: 0,
        odo: t * 22,
        t,
        flash: 0,
      };
    }

    function drawCard(canvas, over) {
      const ctx = canvas.getContext("2d");
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#1b2b38");
      bg.addColorStop(1, "#111b23");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w / 2, h / 2);
      R.drawMachine(ctx, modelFor(over), h / 62);
      ctx.restore();
    }

    /* ---------------- Save state + auto-save ---------------- */
    function setStatus(text, kind) {
      const chip = $("saveState");
      if (!chip) return;
      chip.textContent = text;
      chip.className = `chip save-${kind}`;
    }

    function touch() {
      if (blocked()) return;
      dirty = true;
      setStatus("Unsaved…", "dirty");
      clearTimeout(saveTimer);
      saveTimer = setTimeout(save, 650);
      paint();
    }

    async function save() {
      clearTimeout(saveTimer);
      if (saving) {
        dirty = true;
        return false;
      }
      if (!dirty) return !lastFailed;
      if (cost() > budget) {
        setStatus(`Over budget by ${cost() - budget}c`, "err");
        lastFailed = true;
        return false;
      }
      saving = true;
      dirty = false;
      setStatus("Saving…", "busy");
      const payload = {
        name: root.store.name,
        chassis: build.chassis,
        armor: build.armor,
        weapon: build.weapon,
        gadget: build.gadget,
        style: build.style,
        targeting: build.targeting,
        color: build.color || "",
        finish: build.cosmetic.finish,
        hat: build.cosmetic.hat,
        trail: build.cosmetic.trail,
        emblem: build.cosmetic.emblem,
      };
      for (const key in build.tune) payload["tune_" + key] = build.tune[key];
      let retry = false;
      try {
        const r = await root.api("build", payload);
        if (r.ok) {
          lastFailed = false;
        } else {
          lastFailed = true;
          dirty = true;
          setStatus(r.error || "Save failed", "err");
          Kit.toast(r.error || "Could not save your build", "warn");
        }
      } catch {
        lastFailed = true;
        dirty = true;
        retry = true;
        setStatus("Offline — will retry", "err");
      }
      saving = false;
      if (lastFailed) {
        if (retry) saveTimer = setTimeout(save, 3000);
        return false;
      }
      if (dirty) {
        saveTimer = setTimeout(save, 200);
        setStatus("Unsaved…", "dirty");
      } else {
        setStatus("Saved ✓", "ok");
      }
      return true;
    }

    // Resolves true once everything on screen is safely on the server.
    async function flush() {
      clearTimeout(saveTimer);
      for (let i = 0; saving && i < 100; i++) await sleep(60);
      if (dirty) return save();
      return !lastFailed;
    }

    /* ---------------- Lock / unlock ---------------- */
    async function toggleLock() {
      if (inBattle || lockBusy || clearBusy) return;
      if (locked && frozen) {
        Kit.toast("Time's up — the game master has closed the garage.", "warn");
        return;
      }
      lockBusy = true;
      try {
        if (!locked) {
          if (!(await flush())) {
            Kit.toast("Fix your build first — it isn't saved yet.", "warn");
            return;
          }
          const r = await root.api("lock", { name: root.store.name });
          if (!r.ok) throw new Error(r.error || "Could not lock in");
          locked = true;
          root.BBAudio?.play("save");
        } else {
          const r = await root.api("unlock", { name: root.store.name });
          if (!r.ok) throw new Error(r.error || "Could not unlock");
          locked = false;
        }
        lockBusy = false;
        paint();
        opts.onLockChange?.(locked);
      } catch (error) {
        Kit.toast(error.message || "Server unreachable", "warn");
      } finally {
        lockBusy = false;
        paintLock();
      }
    }

    /* ---------------- Card builders ---------------- */
    const h = (tag, cls, html) => {
      const el = document.createElement(tag);
      if (cls) el.className = cls;
      if (html !== undefined) el.innerHTML = html;
      return el;
    };

    function poorToast(need) {
      root.BBAudio?.play("error");
      Kit.toast(`Not enough credits — you're ${need}c short. Free some up elsewhere.`, "warn");
    }

    function buildPartPane(slot) {
      const pane = h("div", "part-grid");
      for (const part of catalog.parts[slot]) {
        const btn = h("button", "part-card");
        btn.type = "button";
        btn.title = partTooltip(part);
        btn.innerHTML =
          '<canvas class="card-art" width="220" height="120" aria-hidden="true"></canvas>' +
          `<span class="card-name">${esc(part.name)}</span>` +
          `<span class="card-cost"><b>${part.cost === 0 ? "FREE" : part.cost + "c"}</b><em></em></span>` +
          `<span class="card-desc">${esc(part.desc)}</span>`;
        const art = btn.querySelector(".card-art");
        const delta = btn.querySelector("em");
        btn.addEventListener("click", () => {
          if (blocked()) return;
          const cur = partOf(slot, build[slot]);
          const diff = part.cost - cur.cost;
          if (build[slot] === part.id) return;
          if (cost() + diff > budget) return poorToast(cost() + diff - budget);
          build[slot] = part.id;
          root.BBAudio?.play("click");
          touch();
        });
        refreshers.push((visible) => {
          const on = build[slot] === part.id;
          const diff = part.cost - partOf(slot, build[slot]).cost;
          const afford = on || cost() + diff <= budget;
          btn.classList.toggle("on", on);
          btn.classList.toggle("poor", !afford);
          btn.setAttribute("aria-pressed", String(on));
          delta.textContent = on ? "equipped" : diff === 0 ? "" : (diff > 0 ? "+" : "−") + Math.abs(diff);
          delta.className = on ? "eq" : diff > 0 ? "up" : "down";
          if (visible) drawCard(art, { [slot]: part.id });
        });
        pane.appendChild(btn);
      }
      return pane;
    }

    function buildTunePane() {
      const pane = h("div", "tune-list");
      pane.appendChild(h("p", "pane-hint", "Precision upgrades, paid from the same budget. Unspent credits become bonus fuel."));
      for (const [key, def] of Object.entries(catalog.tune || {})) {
        const row = h("div", "tune-row");
        row.title = tuneTooltip(def);
        row.innerHTML =
          `<span class="tune-label">${esc(def.label)}</span>` +
          '<button type="button" class="step" data-dir="-1" aria-label="Less">−</button>' +
          '<span class="pips"></span>' +
          '<button type="button" class="step" data-dir="1" aria-label="More">+</button>' +
          '<span class="tune-effect"></span>' +
          `<span class="tune-cost">${def.unitCost}c / pt</span>`;
        const pips = row.querySelector(".pips");
        for (let i = 0; i < def.max; i++) pips.appendChild(h("i"));
        const effect = row.querySelector(".tune-effect");
        const minus = row.querySelector('[data-dir="-1"]');
        const plus = row.querySelector('[data-dir="1"]');
        const adjust = (dir) => {
          if (blocked()) return;
          const cur = build.tune[key] || 0;
          const next = Math.max(0, Math.min(def.max, cur + dir));
          if (next === cur) return;
          if (dir > 0) {
            const projected = Sim.buildCost(build) + Sim.tuningCost({ ...build.tune, [key]: next });
            if (projected > budget) return poorToast(projected - budget);
          }
          build.tune[key] = next;
          root.BBAudio?.play("click");
          touch();
        };
        minus.addEventListener("click", () => adjust(-1));
        plus.addEventListener("click", () => adjust(1));
        refreshers.push(() => {
          const pts = build.tune[key] || 0;
          [...pips.children].forEach((pip, i) => pip.classList.toggle("on", i < pts));
          const total = Math.round(pts * def.perPoint * 100) / 100;
          effect.textContent = pts ? `${total > 0 ? "+" : ""}${total} ${def.suffix}` : "—";
          minus.disabled = pts <= 0;
          const nextCost = Sim.buildCost(build) + Sim.tuningCost({ ...build.tune, [key]: Math.min(def.max, pts + 1) });
          plus.disabled = pts >= def.max || nextCost > budget;
        });
        pane.appendChild(row);
      }
      return pane;
    }

    function buildTacticsPane() {
      const pane = h("div", "tactics");
      pane.appendChild(h("h4", "", "Combat style"));
      const styles = h("div", "chip-grid");
      for (const [key, s] of Object.entries(catalog.styles || {})) {
        const btn = h("button", "pick-card", `<strong>${esc(s.icon || "")} ${esc(s.label)}</strong><span>${esc(s.desc)}</span>`);
        btn.type = "button";
        btn.title = styleTooltip(key, s);
        btn.addEventListener("click", () => {
          if (blocked()) return;
          build.style = key;
          root.BBAudio?.play("click");
          touch();
        });
        refreshers.push(() => {
          btn.classList.toggle("on", build.style === key);
          btn.setAttribute("aria-pressed", String(build.style === key));
        });
        styles.appendChild(btn);
      }
      pane.appendChild(styles);
      pane.appendChild(h("h4", "", "Who to hit first"));
      const targets = h("div", "chip-grid");
      for (const [key, t] of Object.entries(catalog.targeting || {})) {
        const btn = h("button", "pick-card", `<strong>${esc(t.label)}</strong><span>${esc(t.desc)}</span>`);
        btn.type = "button";
        btn.title = t.desc;
        btn.addEventListener("click", () => {
          if (blocked()) return;
          build.targeting = key;
          root.BBAudio?.play("click");
          touch();
        });
        refreshers.push(() => {
          btn.classList.toggle("on", (build.targeting || "nearest") === key);
          btn.setAttribute("aria-pressed", String((build.targeting || "nearest") === key));
        });
        targets.appendChild(btn);
      }
      pane.appendChild(targets);
      return pane;
    }

    function randomLook() {
      if (blocked()) return;
      const pick = (items) => items[Math.floor(Math.random() * items.length)];
      build.color = pick(Sim.COLORS);
      for (const slot of Object.keys(catalog.cosmetics || {})) {
        build.cosmetic[slot] = pick(Object.keys(catalog.cosmetics[slot]));
      }
      root.BBAudio?.play("pop");
      touch();
    }

    function buildLookPane() {
      const pane = h("div", "look");
      const top = h("div", "look-top");
      top.innerHTML = '<h4>Paint</h4><button type="button" class="btn small" id="randomLookBtn">🎲 Random look</button>';
      pane.appendChild(top);
      top.querySelector("#randomLookBtn").addEventListener("click", randomLook);
      const swatches = h("div", "swatches");
      for (const c of Sim.COLORS) {
        const b = h("button", "swatch");
        b.type = "button";
        b.style.background = c;
        b.setAttribute("aria-label", `Color ${c}`);
        b.addEventListener("click", () => {
          if (blocked()) return;
          build.color = c;
          touch();
        });
        refreshers.push(() => b.classList.toggle("on", build.color.toLowerCase() === c));
        swatches.appendChild(b);
      }
      const custom = h("label", "swatch custom", '<input type="color" aria-label="Custom color"><span>＋</span>');
      const picker = custom.querySelector("input");
      picker.addEventListener("input", () => {
        if (blocked()) return;
        build.color = picker.value;
        touch();
      });
      refreshers.push(() => {
        picker.value = build.color;
        custom.classList.toggle("on", !Sim.COLORS.includes(build.color.toLowerCase()));
      });
      swatches.appendChild(custom);
      pane.appendChild(swatches);

      for (const [slot, options] of Object.entries(catalog.cosmetics || {})) {
        pane.appendChild(h("h4", "", LOOK_TITLE[slot] || slot));
        const grid = h("div", "look-grid");
        for (const [id, label] of Object.entries(options)) {
          const btn = h("button", "look-card");
          btn.type = "button";
          if (slot === "trail") {
            btn.innerHTML = `<span class="look-emoji">${TRAIL_ICON[id] || "✨"}</span><span class="card-name">${esc(label)}</span>`;
          } else {
            btn.innerHTML = `<canvas width="120" height="76" aria-hidden="true"></canvas><span class="card-name">${esc(label)}</span>`;
          }
          const art = btn.querySelector("canvas");
          btn.addEventListener("click", () => {
            if (blocked()) return;
            build.cosmetic[slot] = id;
            root.BBAudio?.play("click");
            touch();
          });
          refreshers.push((visible) => {
            const on = build.cosmetic[slot] === id;
            btn.classList.toggle("on", on);
            btn.setAttribute("aria-pressed", String(on));
            if (art && visible) drawCard(art, { cosmetic: { [slot]: id } });
          });
          grid.appendChild(btn);
        }
        pane.appendChild(grid);
      }

      const iconBox = h(
        "div",
        "icon-box",
        '<h4>Custom icon</h4><div class="icon-row"><canvas id="iconPreview" width="88" height="88"></canvas>' +
          '<input type="file" id="iconInput" accept="image/png" class="hidden">' +
          '<button type="button" id="iconUploadBtn" class="btn small">🖼️ Upload PNG</button>' +
          '<button type="button" id="iconClearBtn" class="btn small ghost">Remove</button></div>' +
          '<p class="pane-hint">A small square PNG shows on top of your bot\'s hull. Max 1.5MB.</p>',
      );
      pane.appendChild(iconBox);
      const preview = iconBox.querySelector("#iconPreview");
      const input = iconBox.querySelector("#iconInput");
      refreshers.push(() => paintIcon(preview));
      iconBox.querySelector("#iconUploadBtn").addEventListener("click", () => {
        if (!blocked()) input.click();
      });
      iconBox.querySelector("#iconClearBtn").addEventListener("click", async () => {
        if (blocked()) return;
        try {
          await root.api("icon", { name: root.store.name, clear: 1 });
          build.icon = null;
          paint();
        } catch {
          Kit.toast("Server unreachable", "warn");
        }
      });
      input.addEventListener("change", async () => {
        const file = input.files[0];
        input.value = "";
        if (!file || blocked()) return;
        if (file.type !== "image/png") return Kit.toast("Please choose a PNG file.", "warn");
        if (file.size > 1_500_000) return Kit.toast("Image must be under 1.5MB.", "warn");
        Kit.toast("Uploading icon…", "info", 1200);
        try {
          const fd = new FormData();
          fd.append("name", root.store.name);
          fd.append("icon", file);
          const res = await fetch("api.php?action=icon", { method: "POST", body: fd });
          const r = await res.json();
          if (!r.ok) return Kit.toast(r.error || "Upload failed.", "warn");
          build.icon = r.icon;
          Kit.toast("Icon uploaded!", "good");
          paint();
        } catch {
          Kit.toast("Server unreachable", "warn");
        }
      });
      return pane;
    }

    function paintIcon(canvas) {
      const ctx = canvas.getContext("2d");
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = "#101a22";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const img = Kit.icon(build.icon, () => paint());
      if (img) {
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      } else {
        ctx.fillStyle = "#6f8392";
        ctx.font = "600 14px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText("no icon", canvas.width / 2, canvas.height / 2 + 5);
      }
    }

    /* ---------------- Starters + saved loadouts ---------------- */
    const storageKey = `bb_loadouts_${String(root.store.name).toLowerCase()}`;
    let loadouts = [];
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey) || "[]");
      if (Array.isArray(stored)) loadouts = stored.filter((e) => e && typeof e.name === "string" && e.build).slice(0, 12);
    } catch {
      loadouts = [];
    }

    function applyLoadout(src, label) {
      if (blocked()) return;
      const clean = Sim.normalizeLoadout(src);
      if (!clean) return Kit.toast("That loadout has unavailable parts or exceeds today's budget.", "warn");
      Object.assign(build, clean);
      if (src.cosmetic) build.cosmetic = { ...build.cosmetic, ...sanitize({ cosmetic: src.cosmetic }).cosmetic };
      if (src.color && /^#[0-9a-f]{6}$/i.test(src.color)) build.color = src.color;
      root.BBAudio?.play("pop");
      Kit.toast(`Loaded ${label} — tweak away!`, "good", 2000);
      touch();
    }

    async function clearBuild() {
      if (blocked() || lockBusy || clearBusy) return;
      clearBusy = true;
      paintLock();
      try {
        const confirmed = await Kit.confirm(
          "Remove all equipment, tuning, hats, trails and emblems? Your paint, pilot icon and saved loadouts stay. Equip a weapon before locking in.",
          { title: "Clear your build?", ok: "Clear build", danger: true },
        );
        if (!confirmed || blocked()) return;
        applyLoadout({
          chassis: "light", armor: "none", weapon: "none", gadget: "none",
          style: "balanced", targeting: "nearest", tune: {},
          cosmetic: { ...build.cosmetic, hat: "none", trail: "none", emblem: "none" },
        }, "a bare frame");
        await flush();
      } finally {
        clearBusy = false;
        paintLock();
      }
    }

    function buildPresetsPane() {
      const pane = h("div", "presets");
      pane.appendChild(h("p", "pane-hint", "Not sure where to start? Grab an archetype, then tweak it."));
      const grid = h("div", "part-grid");
      for (const [key, preset] of Object.entries(Sim.PRESETS)) {
        const full = Sim.normalizeLoadout(preset);
        if (!full) continue;
        const btn = h("button", "part-card preset-card");
        btn.type = "button";
        btn.dataset.preset = key;
        const price = Sim.buildCost(full);
        btn.innerHTML =
          '<canvas class="card-art" width="220" height="120" aria-hidden="true"></canvas>' +
          `<span class="card-name">${preset.emoji || ""} ${esc(preset.label)}</span>` +
          `<span class="card-cost"><b>${price}c</b></span>` +
          `<span class="card-desc">${esc(partOf("weapon", full.weapon).name)} · ${esc(partOf("chassis", full.chassis).name)}</span>`;
        const art = btn.querySelector("canvas");
        btn.addEventListener("click", () => applyLoadout(full, preset.label));
        refreshers.push((visible) => {
          if (visible) drawCard(art, { chassis: full.chassis, armor: full.armor, weapon: full.weapon, gadget: full.gadget });
        });
        grid.appendChild(btn);
      }
      pane.appendChild(grid);

      const mine = h("div", "mine");
      mine.innerHTML =
        '<div class="mine-head"><h4>My loadouts</h4><button type="button" class="btn small" id="shuffleBuildBtn">🎲 Surprise me</button></div>' +
        '<div class="loadout-save"><input id="loadoutName" maxlength="24" placeholder="Name this build…" aria-label="Loadout name">' +
        '<button type="button" class="btn small primary" id="stashBuildBtn">💾 Save</button></div>' +
        '<div class="loadout-list" id="loadoutList"></div>';
      pane.appendChild(mine);
      const list = mine.querySelector("#loadoutList");
      const nameInput = mine.querySelector("#loadoutName");

      const persist = (next) => {
        try {
          localStorage.setItem(storageKey, JSON.stringify(next));
          loadouts = next;
          return true;
        } catch {
          Kit.toast("Browser storage is unavailable.", "warn");
          return false;
        }
      };
      const renderList = () => {
        list.innerHTML = "";
        if (!loadouts.length) {
          list.appendChild(h("p", "pane-hint", "Saved builds live on this device only."));
          return;
        }
        loadouts.forEach((entry, index) => {
          const chip = h("div", "loadout-chip");
          const load = h("button", "lo-load", `${esc(entry.name)} <small>${Sim.buildCost(entry.build) + Sim.tuningCost(entry.build.tune || {})}c</small>`);
          load.type = "button";
          load.addEventListener("click", () => applyLoadout(entry.build, entry.name));
          const del = h("button", "lo-del", "×");
          del.type = "button";
          del.setAttribute("aria-label", `Delete ${entry.name}`);
          del.addEventListener("click", async () => {
            if (!(await Kit.confirm(`Delete “${entry.name}”?`, { ok: "Delete", danger: true }))) return;
            if (persist(loadouts.filter((_, i) => i !== index))) renderList();
          });
          chip.append(load, del);
          list.appendChild(chip);
        });
      };
      mine.querySelector("#stashBuildBtn").addEventListener("click", () => {
        const name = nameInput.value.trim().slice(0, 24);
        if (!name) return Kit.toast("Give your loadout a name first.", "warn");
        const clean = Sim.normalizeLoadout(build);
        if (!clean) return Kit.toast("Choose an affordable build first.", "warn");
        const at = loadouts.findIndex((e) => e.name.toLowerCase() === name.toLowerCase());
        if (at < 0 && loadouts.length >= 12) return Kit.toast("Library full — delete a loadout first (12 max).", "warn");
        const next = [...loadouts];
        next[at < 0 ? next.length : at] = { name, build: { ...clean, cosmetic: { ...build.cosmetic }, color: build.color } };
        if (persist(next)) {
          nameInput.value = "";
          renderList();
          Kit.toast(`Saved “${name}”.`, "good", 1800);
        }
      });
      mine.querySelector("#shuffleBuildBtn").addEventListener("click", () => {
        if (blocked()) return;
        const rolled = Sim.randomLoadout();
        if (!rolled) return Kit.toast("No affordable build is available.", "warn");
        applyLoadout(rolled, "a surprise build");
      });
      renderList();
      return pane;
    }

    /* ---------------- Header: meter, stats, preview ---------------- */
    function paintMeter() {
      const total = cost();
      const left = Math.max(0, budget - total);
      const parts = SLOTS.map((slot) => [slot, SLOT_LABEL[slot], partOf(slot, build[slot]).cost]);
      parts.push(["tune", "Tuning", Sim.tuningCost(build.tune)]);
      $("meterBar").innerHTML =
        parts.filter(([, , v]) => v > 0).map(([key, label, v]) => `<i style="width:${(v / budget) * 100}%;background:${SEG[key]}" title="${label}: ${v}c"></i>`).join("") +
        `<i class="seg-left" style="width:${(left / budget) * 100}%" title="Unspent: ${left}c"></i>`;
      $("meterLegend").innerHTML = parts.map(([key, label, v]) => `<span><i style="background:${SEG[key]}"></i>${label} <b>${v}</b></span>`).join("");
      $("spentNum").textContent = total;
      $("spentNum").classList.toggle("over", total > budget);
      $("bonusFuelNum").textContent = Sim.bonusFuelFor(build);
      $("leftNum").textContent = left;
      const hud = $("hudBudget");
      if (hud) {
        hud.textContent = `🪙 ${total}/${budget}c`;
        hud.classList.toggle("over", total > budget);
      }
    }

    function paintStats() {
      const st = Sim.statsFor(build);
      const dps = st.dmg / st.rate;
      const rows = [
        ["HP", st.maxHp, STAT_MAX.hp, "#3ee07d", Math.round(st.maxHp)],
        ["DPS", dps, STAT_MAX.dps, "#ff5a6a", dps.toFixed(1)],
        ["SPEED", st.speed, STAT_MAX.speed, "#4dd2ff", st.speed.toFixed(1)],
        ["RANGE", st.range, STAT_MAX.range, "#ffd166", Math.round(st.range)],
        ["FUEL", st.fuel, STAT_MAX.fuel, "#ff9f1c", Math.round(st.fuel)],
      ];
      const perks = [];
      if (st.shieldHp) perks.push(`🛡️ ${st.shieldHp} shield`);
      if (st.dmgReduce) perks.push(`🧱 −${Math.round(st.dmgReduce * 100)}% dmg`);
      if (st.regen) perks.push(`💚 regen`);
      if (st.lifesteal) perks.push(`🧛 lifesteal`);
      if (st.splash) perks.push(`💥 splash`);
      if (st.burn) perks.push("🔥 burn");
      if (st.slow) perks.push("⚡ slows");
      if (st.stealth) perks.push("👻 cloak");
      if (st.scanner) perks.push("📡 scanner");
      if (st.execute) perks.push("🗡️ execute");
      if (st.activeBurst) perks.push("🚀 nitro");
      $("statBars").innerHTML =
        rows
          .map(([label, v, max, color, text]) => `<div class="stat-row"><span class="stat-label">${label}</span><span class="stat-bar"><span style="width:${Math.min(100, (v / max) * 100)}%;background:${color}"></span></span><span class="stat-val">${text}</span></div>`)
          .join("") + (perks.length ? `<div class="perks">${perks.map((p) => `<span>${p}</span>`).join("")}</div>` : "");
      const style = catalog.styles[build.style];
      $("previewName").textContent = `${style?.icon || ""} ${root.store.name}`.trim();
    }

    const previewCanvas = $("botPreview");
    let lastPreview = 0;
    function previewLoop(ts) {
      requestAnimationFrame(previewLoop);
      if (!active || inBattle || document.hidden || ts - lastPreview < 32) return;
      lastPreview = ts;
      const ctx = previewCanvas.getContext("2d");
      const w = previewCanvas.width;
      const hh = previewCanvas.height;
      const t = ts / 1000;
      R.drawPedestal(ctx, w, hh, t, build.color);
      ctx.save();
      ctx.translate(w / 2, hh / 2 + 6);
      const facing = -0.45 + Math.sin(t * 0.7) * 0.4;
      const model = modelFor({}, t);
      model.facing = facing;
      model.turret = facing + Math.sin(t * 1.3) * 0.55;
      const scale = hh / 82;
      R.drawMachine(ctx, model, scale);
      const img = Kit.icon(build.icon);
      if (img) {
        const r = 10.5 * scale;
        ctx.save();
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(img, -r, -r, r * 2, r * 2);
        ctx.restore();
      }
      ctx.restore();
    }

    function paintLock() {
      const btn = $("lockBtn");
      btn.disabled = inBattle || lockBusy || clearBusy || (locked && frozen) || (!locked && build.weapon === "none");
      btn.textContent = locked ? (frozen ? "🔒 Locked in — time's up" : "🔓 Unlock to edit") : build.weapon === "none" ? "Choose a weapon to lock in" : "🔒 Lock in — I'm ready!";
      btn.classList.toggle("primary", !locked);
      btn.classList.toggle("ghost", locked);
      panel.classList.toggle("is-locked", locked);
      $("lockBar")?.classList.toggle("hidden", !locked);
      $("clearBuildBtn").disabled = blocked() || lockBusy || clearBusy;
    }

    function paint() {
      paintMeter();
      paintStats();
      for (const fn of refreshers) fn(false);
      paintVisible();
      paintLock();
    }

    function paintVisible() {
      // Card art is only redrawn for the tab on screen; other tabs catch up when opened.
      for (const entry of paneRefreshers[tab] || []) entry(true);
    }

    /* ---------------- Assemble ---------------- */
    const paneRefreshers = {};
    const tabsEl = $("wsTabs");
    const slotsEl = $("shopSlots");
    $("budgetNum").textContent = budget;

    const builders = {
      presets: buildPresetsPane,
      chassis: () => buildPartPane("chassis"),
      armor: () => buildPartPane("armor"),
      weapon: () => buildPartPane("weapon"),
      gadget: () => buildPartPane("gadget"),
      tune: buildTunePane,
      tactics: buildTacticsPane,
      look: buildLookPane,
    };
    for (const [id, emoji, label] of TABS) {
      const startCount = refreshers.length;
      const pane = h("div", "ws-pane");
      pane.dataset.pane = id;
      pane.appendChild(builders[id]());
      paneOf[id] = pane;
      paneRefreshers[id] = refreshers.slice(startCount);
      slotsEl.appendChild(pane);
      const btn = h("button", "ws-tab", `<span>${emoji}</span><b>${label}</b>`);
      btn.type = "button";
      btn.dataset.tab = id;
      btn.setAttribute("role", "tab");
      btn.addEventListener("click", () => showTab(id));
      tabsEl.appendChild(btn);
    }

    function showTab(id) {
      tab = id;
      tabsEl.querySelectorAll(".ws-tab").forEach((b) => {
        const on = b.dataset.tab === id;
        b.classList.toggle("on", on);
        b.setAttribute("aria-selected", String(on));
      });
      for (const [key, pane] of Object.entries(paneOf)) pane.classList.toggle("hidden", key !== id);
      paint();
    }

    $("lockBtn").addEventListener("click", toggleLock);
    $("clearBuildBtn").addEventListener("click", clearBuild);
    showTab("weapon");
    requestAnimationFrame(previewLoop);
    if (wasMissingColor && !blocked()) {
      dirty = true;
      saveTimer = setTimeout(save, 400);
    }

    return {
      get build() {
        return build;
      },
      get locked() {
        return locked;
      },
      setLocked(value) {
        if (lockBusy || value === locked) return;
        locked = !!value;
        paint();
      },
      setBattle(value) {
        inBattle = !!value;
        paintLock();
      },
      setFrozen(value) {
        if (frozen === !!value) return;
        frozen = !!value;
        paintLock();
      },
      setActive(value) {
        active = !!value;
        if (active) paint();
      },
      flush,
      paint,
    };
  }

  root.BBWorkshop = { init };
})(window);
