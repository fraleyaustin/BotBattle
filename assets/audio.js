/* Battle Bots audio: a tiny WebAudio synthesizer (no sound files).
   Exposes window.BBAudio. Every call is safe when audio is unavailable or still locked by the browser. */
(function (root) {
  "use strict";
  const AC = root.AudioContext || root.webkitAudioContext;
  const store = (() => {
    try {
      return root.localStorage;
    } catch (e) {
      return null;
    }
  })();
  const KEY_MUTE = "bb_muted";
  const KEY_VOL = "bb_volume";

  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let muted = store ? store.getItem(KEY_MUTE) === "1" : false;
  let volume = store && store.getItem(KEY_VOL) !== null ? Math.min(1, Math.max(0, Number(store.getItem(KEY_VOL)) || 0)) : 0.7;
  let voices = 0;
  const lastPlayed = Object.create(null);
  const listeners = [];

  const notify = () => listeners.forEach((fn) => { try { fn(api); } catch (e) { /* listener errors never break audio */ } });

  function ensure() {
    if (ctx || !AC) return ctx;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : volume;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.ratio.value = 6;
      master.connect(comp);
      comp.connect(ctx.destination);
      const len = Math.floor(ctx.sampleRate * 1.2);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      ctx.onstatechange = notify;
    } catch (e) {
      ctx = null;
    }
    return ctx;
  }

  function unlock() {
    if (!ensure()) return;
    if (ctx.state === "suspended") ctx.resume().then(notify, () => {});
  }

  function out(pan) {
    if (pan && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
      p.connect(master);
      return p;
    }
    return master;
  }

  function voice(dur) {
    voices++;
    setTimeout(() => { voices--; }, (dur + 0.1) * 1000);
  }

  /* o: { f, f2, type, dur, vol, delay, attack, pan, vib } */
  function tone(o) {
    const t0 = ctx.currentTime + (o.delay || 0);
    const dur = o.dur || 0.15;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = o.type || "sine";
    osc.frequency.setValueAtTime(o.f, t0);
    if (o.f2) osc.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t0 + dur);
    if (o.vib) {
      const lfo = ctx.createOscillator();
      const lg = ctx.createGain();
      lfo.frequency.value = o.vib;
      lg.gain.value = o.f * 0.06;
      lfo.connect(lg);
      lg.connect(osc.frequency);
      lfo.start(t0);
      lfo.stop(t0 + dur + 0.05);
    }
    const peak = (o.vol || 0.2) * 1;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (o.attack || 0.006));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(out(o.pan));
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
    voice(dur);
  }

  /* o: { type, f, f2, q, dur, vol, delay, pan } */
  function noise(o) {
    const t0 = ctx.currentTime + (o.delay || 0);
    const dur = o.dur || 0.15;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const filt = ctx.createBiquadFilter();
    filt.type = o.type || "lowpass";
    filt.Q.value = o.q || 0.8;
    filt.frequency.setValueAtTime(o.f || 1200, t0);
    if (o.f2) filt.frequency.exponentialRampToValueAtTime(Math.max(30, o.f2), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(o.vol || 0.2, t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(out(o.pan));
    src.start(t0, Math.random() * 0.5);
    src.stop(t0 + dur + 0.05);
    voice(dur);
  }

  const R = (a, b) => a + Math.random() * (b - a);
  const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);

  const SHOT = {
    railgun: (p) => { tone({ f: 2600, f2: 180, type: "sawtooth", dur: 0.3, vol: 0.14, pan: p }); noise({ type: "highpass", f: 3000, dur: 0.18, vol: 0.12, pan: p }); },
    mortar: (p) => { tone({ f: 150, f2: 45, dur: 0.3, vol: 0.4, pan: p }); noise({ f: 700, f2: 120, dur: 0.25, vol: 0.28, pan: p }); },
    launcher: (p) => { tone({ f: 190, f2: 60, dur: 0.22, vol: 0.32, pan: p }); noise({ f: 1400, f2: 200, dur: 0.22, vol: 0.2, pan: p }); },
    shotgun: (p) => { noise({ f: 2200, f2: 400, dur: 0.16, vol: 0.4, pan: p }); tone({ f: 120, f2: 50, dur: 0.14, vol: 0.28, pan: p }); },
    zapper: (p) => { tone({ f: R(900, 1300), f2: 300, type: "square", dur: 0.12, vol: 0.1, pan: p }); noise({ type: "bandpass", f: 3500, q: 4, dur: 0.1, vol: 0.12, pan: p }); },
    flamejet: (p) => { noise({ type: "bandpass", f: 900, f2: 1800, q: 0.9, dur: 0.2, vol: 0.16, pan: p }); },
    snowcannon: (p) => { noise({ f: 1600, f2: 500, dur: 0.16, vol: 0.22, pan: p }); tone({ f: 420, f2: 220, dur: 0.12, vol: 0.12, pan: p }); },
    pulsecannon: (p) => { tone({ f: 1300, f2: 260, type: "triangle", dur: 0.18, vol: 0.2, pan: p }); },
    siphon: (p) => { tone({ f: 380, f2: 420, type: "sine", dur: 0.22, vol: 0.12, vib: 18, pan: p }); },
    default: (p) => { tone({ f: R(700, 900), f2: 250, type: "square", dur: 0.1, vol: 0.09, pan: p }); },
  };

  const SOUNDS = {
    click: () => tone({ f: 880, f2: 600, type: "square", dur: 0.05, vol: 0.07 }),
    save: () => { tone({ f: NOTE(76), dur: 0.12, vol: 0.12 }); tone({ f: NOTE(83), dur: 0.2, vol: 0.12, delay: 0.09 }); },
    error: () => tone({ f: 150, f2: 110, type: "sawtooth", dur: 0.2, vol: 0.12 }),
    join: () => { tone({ f: NOTE(72), dur: 0.1, vol: 0.12 }); tone({ f: NOTE(79), dur: 0.16, vol: 0.12, delay: 0.08 }); },
    pop: () => tone({ f: R(500, 900), f2: R(1200, 1700), dur: 0.09, vol: 0.12 }),
    taunt: () => { tone({ f: 330, f2: 260, type: "sawtooth", dur: 0.22, vol: 0.12 }); tone({ f: 247, f2: 196, type: "sawtooth", dur: 0.3, vol: 0.12, delay: 0.2 }); },
    tick: () => { tone({ f: 660, dur: 0.14, vol: 0.2 }); tone({ f: 1320, dur: 0.08, vol: 0.06 }); },
    go: () => {
      tone({ f: 880, f2: 1320, type: "sawtooth", dur: 0.4, vol: 0.16 });
      tone({ f: 1760, dur: 0.5, vol: 0.1 });
      noise({ type: "highpass", f: 4000, dur: 0.3, vol: 0.1 });
    },
    hit: (o) => {
      const v = Math.min(1, 0.25 + (o.amount || 8) / 30);
      noise({ f: 1800, f2: 300, dur: 0.12, vol: 0.18 * v, pan: o.pan });
      tone({ f: R(160, 220), f2: 70, dur: 0.1, vol: 0.2 * v, pan: o.pan });
    },
    shield: (o) => { tone({ f: 1600, f2: 900, type: "triangle", dur: 0.1, vol: 0.1, pan: o.pan }); },
    shieldBreak: (o) => {
      [1800, 1400, 1000, 700].forEach((f, i) => tone({ f, f2: f * 0.6, type: "triangle", dur: 0.14, vol: 0.12, delay: i * 0.04, pan: o.pan }));
    },
    kill: (o) => {
      noise({ f: 2400, f2: 70, dur: 0.8, vol: 0.4, pan: o.pan });
      tone({ f: 110, f2: 28, dur: 0.7, vol: 0.5, pan: o.pan });
      tone({ f: 70, f2: 35, type: "sawtooth", dur: 0.5, vol: 0.18, delay: 0.05, pan: o.pan });
    },
    blast: (o) => {
      noise({ f: 1800, f2: 90, dur: 0.5, vol: 0.32, pan: o.pan });
      tone({ f: 100, f2: 32, dur: 0.45, vol: 0.4, pan: o.pan });
    },
    shot: (o) => (SHOT[o.weapon] || SHOT.default)(o.pan),
    fanfare: () => {
      // Jingle Bells (public domain) over a major chord
      const m = [[76, 0.0, 0.16], [76, 0.2, 0.16], [76, 0.4, 0.34], [76, 0.8, 0.16], [76, 1.0, 0.16], [76, 1.2, 0.34], [76, 1.6, 0.16], [79, 1.8, 0.16], [72, 2.0, 0.24], [74, 2.25, 0.1], [76, 2.5, 0.7]];
      m.forEach(([n, d, l]) => {
        tone({ f: NOTE(n), type: "triangle", dur: l + 0.12, vol: 0.2, delay: d });
        tone({ f: NOTE(n + 12), type: "sine", dur: l + 0.2, vol: 0.07, delay: d });
      });
      [60, 64, 67].forEach((n) => tone({ f: NOTE(n), type: "sine", dur: 1.1, vol: 0.09, delay: 2.5 }));
    },
    bell: () => { tone({ f: NOTE(84), dur: 0.7, vol: 0.12 }); tone({ f: NOTE(91), dur: 0.5, vol: 0.05 }); },
    lockwarn: () => { tone({ f: NOTE(79), type: "triangle", dur: 0.16, vol: 0.14 }); tone({ f: NOTE(79), type: "triangle", dur: 0.16, vol: 0.14, delay: 0.2 }); },
    buzzer: () => {
      tone({ f: 196, f2: 170, type: "sawtooth", dur: 0.7, vol: 0.2 });
      tone({ f: 233, f2: 200, type: "square", dur: 0.7, vol: 0.08 });
      tone({ f: 880, dur: 0.18, vol: 0.1, delay: 0.75 });
    },
  };

  // minimum gap in seconds between repeats, so 8 bots firing at once don't turn into static
  const GAP = { hit: 0.035, shot: 0.03, shield: 0.06, pop: 0.05, click: 0.03 };
  const BUSY_SKIP = { hit: 1, shot: 1, shield: 1, pop: 1 };

  function play(name, o) {
    try {
      if (muted || !AC) return;
      if (!ensure() || ctx.state !== "running") return;
      const fn = SOUNDS[name];
      if (!fn) return;
      const now = ctx.currentTime;
      const gap = GAP[name];
      if (gap && now - (lastPlayed[name] || 0) < gap) return;
      if (voices > 26 && BUSY_SKIP[name]) return;
      lastPlayed[name] = now;
      fn(o || {});
    } catch (e) {
      /* audio must never break the game */
    }
  }

  const panFor = (x) => (typeof x === "number" ? (x / 720 - 0.5) * 1.4 : 0);

  function setMuted(m) {
    muted = !!m;
    if (store) store.setItem(KEY_MUTE, muted ? "1" : "0");
    if (master) master.gain.value = muted ? 0 : volume;
    if (!muted) unlock();
    notify();
  }
  function setVolume(v) {
    volume = Math.min(1, Math.max(0, v));
    if (store) store.setItem(KEY_VOL, String(volume));
    if (master && !muted) master.gain.value = volume;
    notify();
  }

  const api = {
    available: !!AC,
    get muted() { return muted; },
    get volume() { return volume; },
    get locked() { return !!AC && !muted && (!ctx || ctx.state !== "running"); },
    unlock,
    play,
    panFor,
    setMuted,
    toggle() { setMuted(!muted); if (!muted) play("click"); return muted; },
    setVolume,
    onChange(fn) { listeners.push(fn); },
  };
  root.BBAudio = api;

  // browsers only allow audio after a user gesture
  if (AC && root.document) {
    const once = () => {
      unlock();
      ["pointerdown", "keydown", "touchend"].forEach((e) => root.document.removeEventListener(e, once, true));
    };
    ["pointerdown", "keydown", "touchend"].forEach((e) => root.document.addEventListener(e, once, true));
  }
})(window);
