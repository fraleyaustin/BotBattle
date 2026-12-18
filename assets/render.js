/* Battle Bots — rendering only: machine art, cosmetics, arena themes, particle FX.
   Never touches game state or the deterministic simulation. Exposes window.BBRender. */
"use strict";

(function (root) {
  const W = 720;
  const H = 480;
  const TAU = Math.PI * 2;
  const doc = root.document || null;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const reduceMotion = !!(
    root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
  // Stateless pseudo-random in [0,1) so ambient scenery needs no per-frame state.
  const hash = (n) => {
    const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  const FONT_D = (n) => `800 ${n}px "Barlow Condensed", "Arial Narrow", Impact, sans-serif`;
  const FONT_M = (n) => `600 ${n}px "IBM Plex Mono", Consolas, monospace`;
  const FONT_E = (n) => `${n}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`;

  /* ---------------- Color helpers ---------------- */
  const rgbCache = Object.create(null);
  function rgb(hex) {
    let c = rgbCache[hex];
    if (c) return c;
    let h = String(hex || "#c8c8c8").replace("#", "");
    if (h.length === 3) h = h.replace(/./g, "$&$&");
    const n = parseInt(h, 16);
    c = h.length === 6 && !Number.isNaN(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [200, 200, 200];
    rgbCache[hex] = c;
    return c;
  }
  const toHex = (c) =>
    "#" + c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0")).join("");
  function mix(a, b, t) {
    const x = rgb(a);
    const y = rgb(b);
    return toHex([lerp(x[0], y[0], t), lerp(x[1], y[1], t), lerp(x[2], y[2], t)]);
  }
  const shade = (hex, amt) => (amt >= 0 ? mix(hex, "#ffffff", amt) : mix(hex, "#000000", -amt));
  function rgba(hex, a) {
    const c = rgb(hex);
    return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
  }

  /* ---------------- Canvas helpers ---------------- */
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function makeCanvas(w, h) {
    if (!doc) return null;
    const c = doc.createElement("canvas");
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  }
  const glowCache = Object.create(null);
  function glowSprite(color) {
    let s = glowCache[color];
    if (s !== undefined) return s;
    s = makeCanvas(64, 64);
    if (s) {
      const g = s.getContext("2d");
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, rgba(color, 1));
      grad.addColorStop(0.35, rgba(color, 0.45));
      grad.addColorStop(1, rgba(color, 0));
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    }
    glowCache[color] = s;
    return s;
  }
  function glow(ctx, x, y, r, color, alpha) {
    const s = glowSprite(color);
    ctx.save();
    ctx.globalAlpha = alpha === undefined ? 1 : alpha;
    ctx.globalCompositeOperation = "lighter";
    if (s) ctx.drawImage(s, x - r, y - r, r * 2, r * 2);
    else {
      ctx.fillStyle = rgba(color, 0.5);
      ctx.beginPath();
      ctx.arc(x, y, r * 0.5, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
  function star(ctx, x, y, r, points, inner) {
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const a = (i * Math.PI) / points - Math.PI / 2;
      const rad = i % 2 ? r * (inner || 0.45) : r;
      ctx.lineTo(x + Math.cos(a) * rad, y + Math.sin(a) * rad);
    }
    ctx.closePath();
  }

  /* ---------------- Machine art ---------------- */
  const CHASSIS = {
    light: { w: 13, h: 9, tread: 4, kind: "wedge" },
    scout: { w: 14, h: 10, tread: 4, kind: "wedge" },
    medium: { w: 15, h: 11, tread: 5, kind: "box" },
    gunner: { w: 16, h: 11, tread: 5, kind: "box" },
    skirmisher: { w: 15, h: 9, tread: 4, kind: "dart" },
    heavy: { w: 18, h: 13, tread: 6, kind: "bulk" },
    juggernaut: { w: 20, h: 15, tread: 7, kind: "bulk" },
  };
  const HULLS = {
    wedge: (w, h) => [[-w, -h * 0.8], [-w + 5, -h], [w - 6, -h], [w + 3, -h * 0.35], [w + 3, h * 0.35], [w - 6, h], [-w + 5, h], [-w, h * 0.8]],
    box: (w, h) => [[-w, -h * 0.85], [-w + 4, -h], [w - 4, -h], [w, -h * 0.8], [w, h * 0.8], [w - 4, h], [-w + 4, h], [-w, h * 0.85]],
    dart: (w, h) => [[-w, -h * 0.9], [-w + 4, -h], [w - 8, -h * 0.9], [w + 5, 0], [w - 8, h * 0.9], [-w + 4, h], [-w, h * 0.9]],
    bulk: (w, h) => [[-w, -h + 3], [-w + 5, -h], [w - 5, -h], [w + 1, -h + 5], [w + 1, h - 5], [w - 5, h], [-w + 5, h], [-w, h - 3]],
  };
  const NO_COS = { finish: "standard", hat: "none", trail: "none", emblem: "none" };

  function hullPath(ctx, c) {
    const pts = HULLS[c.kind](c.w, c.h);
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
  }

  function drawTreads(ctx, c, odo) {
    const len = c.w + 5;
    const th = c.tread;
    for (const side of [-1, 1]) {
      const y0 = side < 0 ? -(c.h + th) : c.h;
      ctx.fillStyle = "#12181c";
      rr(ctx, -len, y0, len * 2, th, 2);
      ctx.fill();
      ctx.fillStyle = "#56646c";
      const start = -len + 2 + ((((-odo * 0.6) % 5) + 5) % 5);
      for (let x = start; x < len - 2; x += 5) ctx.fillRect(x, y0 + 1, 2, th - 2);
      ctx.fillStyle = "rgba(255,255,255,.12)";
      ctx.fillRect(-len + 1, y0 + (side < 0 ? 0.5 : th - 1.5), len * 2 - 2, 1);
    }
  }

  function drawArmor(ctx, c, id) {
    const { w, h } = c;
    if (!id || id === "none") return;
    ctx.save();
    ctx.lineWidth = 1;
    switch (id) {
      case "mesh":
        ctx.strokeStyle = "rgba(15,22,20,.5)";
        for (let x = -w; x < w + 4; x += 4) {
          ctx.beginPath();
          ctx.moveTo(x, -h);
          ctx.lineTo(x + h, h);
          ctx.moveTo(x, h);
          ctx.lineTo(x + h, -h);
          ctx.stroke();
        }
        break;
      case "ablative":
        for (let i = 0; i < 3; i++) {
          const pw = (w * 2 - 6) / 3;
          ctx.fillStyle = "rgba(255,255,255,.14)";
          ctx.strokeStyle = "rgba(0,0,0,.35)";
          ctx.fillRect(-w + 3 + i * pw, -h + 1.5, pw - 1, h * 2 - 3);
          ctx.strokeRect(-w + 3 + i * pw, -h + 1.5, pw - 1, h * 2 - 3);
        }
        break;
      case "plate":
        ctx.fillStyle = "rgba(215,225,230,.6)";
        ctx.fillRect(-w + 2, -h + 1, w * 2 - 4, 4);
        ctx.fillRect(-w + 2, h - 5, w * 2 - 4, 4);
        ctx.fillStyle = "rgba(0,0,0,.45)";
        for (let x = -w + 5; x < w - 3; x += 7) {
          ctx.fillRect(x, -h + 2.5, 1.5, 1.5);
          ctx.fillRect(x, h - 3.5, 1.5, 1.5);
        }
        break;
      case "reactive":
        ctx.strokeStyle = "rgba(0,0,0,.55)";
        for (let ix = 0; ix < 5; ix++) {
          for (let iy = 0; iy < 2; iy++) {
            const tx = -w + 3 + ix * ((w * 2 - 6) / 5);
            const ty = iy ? 1.5 : -h + 1.5;
            ctx.fillStyle = "rgba(255,190,40,.55)";
            ctx.fillRect(tx, ty, (w * 2 - 6) / 5 - 1.5, h - 3);
            ctx.strokeRect(tx, ty, (w * 2 - 6) / 5 - 1.5, h - 3);
          }
        }
        break;
      case "fortress":
        ctx.fillStyle = "rgba(34,42,48,.88)";
        ctx.fillRect(-w, -h, w * 2, 5);
        ctx.fillRect(-w, h - 5, w * 2, 5);
        ctx.fillStyle = "rgba(200,210,216,.7)";
        for (let x = -w + 3; x < w - 1; x += 6) {
          ctx.fillRect(x, -h + 1.5, 1.6, 1.6);
          ctx.fillRect(x, h - 3.5, 1.6, 1.6);
        }
        break;
      case "kevlar":
        ctx.strokeStyle = "rgba(24,34,24,.38)";
        ctx.lineWidth = 2.4;
        for (let x = -w - h; x < w; x += 6) {
          ctx.beginPath();
          ctx.moveTo(x, h);
          ctx.lineTo(x + h * 2, -h);
          ctx.stroke();
        }
        break;
      case "aegis":
        ctx.strokeStyle = "#ffd86b";
        ctx.lineWidth = 1.8;
        ctx.strokeRect(-w + 2.5, -h + 2.5, w * 2 - 5, h * 2 - 5);
        ctx.strokeStyle = "rgba(90,255,230,.8)";
        ctx.lineWidth = 1;
        ctx.strokeRect(-w + 5, -h + 5, w * 2 - 10, h * 2 - 10);
        break;
      default:
        break;
    }
    ctx.restore();
  }

  function drawEmblem(ctx, id, x, y, s) {
    if (!id || id === "none") return;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = "rgba(255,255,255,.92)";
    ctx.strokeStyle = "rgba(0,0,0,.6)";
    ctx.lineWidth = 0.9;
    switch (id) {
      case "star":
        star(ctx, 0, 0, s, 5);
        ctx.fill();
        ctx.stroke();
        break;
      case "skull":
        ctx.beginPath();
        ctx.arc(0, -0.5, s * 0.8, 0, TAU);
        ctx.fill();
        ctx.fillRect(-s * 0.45, s * 0.2, s * 0.9, s * 0.7);
        ctx.fillStyle = "#111";
        ctx.fillRect(-s * 0.5, -s * 0.35, s * 0.35, s * 0.4);
        ctx.fillRect(s * 0.15, -s * 0.35, s * 0.35, s * 0.4);
        break;
      case "bolt":
        ctx.beginPath();
        ctx.moveTo(s * 0.2, -s);
        ctx.lineTo(-s * 0.7, s * 0.15);
        ctx.lineTo(-s * 0.05, s * 0.15);
        ctx.lineTo(-s * 0.3, s);
        ctx.lineTo(s * 0.7, -s * 0.25);
        ctx.lineTo(s * 0.05, -s * 0.25);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      case "flake":
        ctx.strokeStyle = "rgba(255,255,255,.95)";
        ctx.lineWidth = 1.1;
        for (let i = 0; i < 3; i++) {
          const a = (i * Math.PI) / 3;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * s, Math.sin(a) * s);
          ctx.lineTo(-Math.cos(a) * s, -Math.sin(a) * s);
          ctx.stroke();
        }
        break;
      case "heart":
        ctx.fillStyle = "#ff5a7a";
        ctx.beginPath();
        ctx.moveTo(0, s * 0.8);
        ctx.bezierCurveTo(-s * 1.4, -s * 0.1, -s * 0.6, -s * 1.1, 0, -s * 0.35);
        ctx.bezierCurveTo(s * 0.6, -s * 1.1, s * 1.4, -s * 0.1, 0, s * 0.8);
        ctx.fill();
        ctx.stroke();
        break;
      case "tree":
        ctx.fillStyle = "#3ccf72";
        for (let i = 0; i < 3; i++) {
          ctx.beginPath();
          ctx.moveTo(0, -s + i * s * 0.55);
          ctx.lineTo(-s * (0.5 + i * 0.3), -s * 0.3 + i * s * 0.55);
          ctx.lineTo(s * (0.5 + i * 0.3), -s * 0.3 + i * s * 0.55);
          ctx.closePath();
          ctx.fill();
        }
        break;
      default:
        break;
    }
    ctx.restore();
  }

  function drawHull(ctx, c, model, color, cos) {
    const { w, h } = c;
    const finish = cos.finish || "standard";
    hullPath(ctx, c);
    const g = ctx.createLinearGradient(0, -h, 0, h);
    if (finish === "gold") {
      g.addColorStop(0, "#ffe58a");
      g.addColorStop(0.5, "#d9a62f");
      g.addColorStop(1, "#7d5a12");
    } else if (finish === "frost") {
      g.addColorStop(0, "#f4fcff");
      g.addColorStop(0.55, "#b4e3f6");
      g.addColorStop(1, "#6aa6c4");
    } else if (finish === "carbon") {
      g.addColorStop(0, "#3d464d");
      g.addColorStop(1, "#14181b");
    } else if (finish === "metallic") {
      g.addColorStop(0, shade(color, 0.6));
      g.addColorStop(0.38, color);
      g.addColorStop(0.5, shade(color, 0.4));
      g.addColorStop(1, shade(color, -0.55));
    } else {
      g.addColorStop(0, shade(color, 0.3));
      g.addColorStop(1, shade(color, -0.45));
    }
    ctx.fillStyle = g;
    ctx.fill();
    ctx.save();
    hullPath(ctx, c);
    ctx.clip();
    if (finish === "candy") {
      ctx.fillStyle = "rgba(255,255,255,.88)";
      for (let x = -w - h * 2; x < w + h; x += 8) {
        ctx.beginPath();
        ctx.moveTo(x, h);
        ctx.lineTo(x + 4, h);
        ctx.lineTo(x + 4 + h * 2, -h);
        ctx.lineTo(x + h * 2, -h);
        ctx.closePath();
        ctx.fill();
      }
    } else if (finish === "carbon") {
      for (let x = -w; x < w + 2; x += 3) {
        for (let y = -h; y < h; y += 3) {
          if (((x + y) / 3) % 2 === 0) {
            ctx.fillStyle = "rgba(255,255,255,.08)";
            ctx.fillRect(x, y, 3, 3);
          }
        }
      }
    } else if (finish === "frost") {
      ctx.fillStyle = "rgba(255,255,255,.95)";
      for (let i = 0; i < 7; i++) ctx.fillRect(-w + 4 + hash(i + 3) * (w * 2 - 8), -h + 2 + hash(i + 9) * (h * 2 - 4), 1.6, 1.6);
    } else if (finish === "metallic") {
      ctx.fillStyle = "rgba(255,255,255,.18)";
      ctx.fillRect(-w, -h, w * 2, 3);
    }
    drawArmor(ctx, c, model.armorId);
    // seams + accent bands (team/player color stays readable on every finish)
    ctx.strokeStyle = "rgba(0,0,0,.28)";
    ctx.lineWidth = 1;
    for (const y of [-h * 0.5, h * 0.5]) {
      ctx.beginPath();
      ctx.moveTo(-w + 2, y);
      ctx.lineTo(w - 2, y);
      ctx.stroke();
    }
    ctx.fillStyle = finish === "standard" || finish === "metallic" || finish === "candy" ? shade(color, -0.62) : color;
    ctx.fillRect(-w + 3, -h + 2, 4, h * 2 - 4);
    ctx.fillRect(w - 4, -h * 0.55, 2.5, h * 1.1);
    if (model.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${clamp(model.flash, 0, 1) * 0.75})`;
      ctx.fillRect(-w - 2, -h - 2, w * 2 + 8, h * 2 + 4);
    }
    ctx.restore();
    hullPath(ctx, c);
    ctx.strokeStyle = "#0a1014";
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  function drawGadget(ctx, c, id, t) {
    const { w, h } = c;
    if (!id || id === "none") return;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(0,0,0,.65)";
    switch (id) {
      case "battery":
        ctx.fillStyle = "#2c353b";
        ctx.fillRect(-w - 1, -4, 6, 8);
        ctx.strokeRect(-w - 1, -4, 6, 8);
        ctx.fillStyle = "#ffd34a";
        ctx.fillRect(-w + 1, -2, 2, 4);
        break;
      case "fueltank":
        ctx.fillStyle = "#cf5a1c";
        rr(ctx, -w - 3, -5, 9, 10, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffd34a";
        ctx.fillRect(-w, -5, 2, 10);
        break;
      case "turbo":
        for (const s of [-1, 1]) {
          ctx.fillStyle = "#1e262b";
          ctx.fillRect(-w - 4, s * 5 - 2, 6, 4);
          glow(ctx, -w - 5, s * 5, 7 + Math.sin(t * 25 + s) * 1.5, "#ff9a3c", 0.8);
        }
        break;
      case "shield":
      case "capacitor":
      case "recharger": {
        const r = id === "capacitor" ? 4.4 : 3.4;
        ctx.fillStyle = "#1a2830";
        ctx.beginPath();
        ctx.arc(-w + 5, -h + 4, r + 1.2, 0, TAU);
        ctx.fill();
        glow(ctx, -w + 5, -h + 4, r * 3, "#4dd2ff", 0.85);
        ctx.fillStyle = "#c8f4ff";
        ctx.beginPath();
        ctx.arc(-w + 5, -h + 4, r * 0.7, 0, TAU);
        ctx.fill();
        if (id === "recharger") {
          ctx.strokeStyle = "#7cf0ff";
          ctx.beginPath();
          ctx.arc(-w + 5, -h + 4, r + 2.2, t * 3, t * 3 + 4);
          ctx.stroke();
        }
        break;
      }
      case "repair":
        ctx.fillStyle = "#e9f3ef";
        ctx.fillRect(-w + 2, h - 8, 7, 7);
        ctx.fillStyle = "#2ecf72";
        ctx.fillRect(-w + 4.8, h - 7, 1.6, 5);
        ctx.fillRect(-w + 3.1, h - 5.3, 5, 1.6);
        break;
      case "overdrive":
        ctx.fillStyle = "#e03a3a";
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(-w + 2, s * h);
          ctx.lineTo(-w + 9, s * h);
          ctx.lineTo(-w + 3, s * (h + 4));
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
        break;
      case "scanner":
        ctx.strokeStyle = "#cfd8dc";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-w + 5, h - 3);
        ctx.lineTo(-w + 5, h - 9);
        ctx.stroke();
        ctx.strokeStyle = "#ffd24d";
        ctx.beginPath();
        ctx.arc(-w + 5, h - 9, 3.2, t * 4, t * 4 + 4.2);
        ctx.stroke();
        break;
      case "cloak":
        ctx.strokeStyle = "rgba(190,130,255,.75)";
        ctx.setLineDash([2, 2]);
        ctx.strokeRect(-w + 3, -h + 3, w * 2 - 6, h * 2 - 6);
        ctx.setLineDash([]);
        break;
      case "ramplate":
        ctx.fillStyle = "#9aa6ad";
        ctx.beginPath();
        ctx.moveTo(w + 2, -h * 0.6);
        ctx.lineTo(w + 9, 0);
        ctx.lineTo(w + 2, h * 0.6);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        break;
      case "nitro":
        ctx.fillStyle = "#d83a3a";
        for (const s of [-1, 1]) {
          rr(ctx, -w - 2, s * (h - 3) - 2, 9, 4, 2);
          ctx.fill();
          ctx.stroke();
        }
        break;
      case "executioner":
        glow(ctx, w - 5, 0, 7, "#ff3b3b", 0.6);
        ctx.fillStyle = "#ff6a6a";
        ctx.beginPath();
        ctx.moveTo(w - 5, -3);
        ctx.lineTo(w - 2, 0);
        ctx.lineTo(w - 5, 3);
        ctx.lineTo(w - 8, 0);
        ctx.closePath();
        ctx.fill();
        break;
      default:
        break;
    }
    ctx.restore();
  }

  const TIP = { mortar: 24, siphon: 24, zapper: 29, flamejet: 27, spinner: 0, hammer: 29, launcher: 28, shotgun: 31, railgun: 37, chainsaw: 33, pulsecannon: 29, snowcannon: 29, candycane: 39 };
  const MUZZLE = { mortar: "#ffb84a", siphon: "#62f4c3", zapper: "#9fd8ff", flamejet: "#ff8a2a", spinner: "#ffe27a", hammer: "#ffd24d", launcher: "#ffd24d", shotgun: "#fff0a0", railgun: "#ff9ad0", chainsaw: "#ffd24d", pulsecannon: "#7de8fa", snowcannon: "#d7f2ff", candycane: "#ff6a7a" };

  function barrel(ctx, x0, x1, hw, fill) {
    ctx.fillStyle = fill || "#2a343a";
    ctx.fillRect(x0, -hw, x1 - x0, hw * 2);
    ctx.strokeStyle = "rgba(0,0,0,.7)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x0, -hw, x1 - x0, hw * 2);
    ctx.fillStyle = "rgba(255,255,255,.22)";
    ctx.fillRect(x0 + 0.5, -hw + 0.5, x1 - x0 - 1, 1.3);
  }

  function drawWeapon(ctx, id, color, muzzle, t) {
    if (id === "none") return;
    ctx.lineJoin = "round";
    ctx.fillStyle = "#0f1518";
    ctx.beginPath();
    ctx.arc(0, 0, 9.5, 0, TAU);
    ctx.fill();
    const steel = "#8fa0a8";
    switch (id) {
      case "mortar":
        barrel(ctx, -2, 9, 6.5, "#39454b");
        barrel(ctx, 7, 23, 5, "#4a585f");
        ctx.fillStyle = "#c79a3a";
        ctx.fillRect(12, -5.5, 2.5, 11);
        ctx.fillRect(18, -5.5, 2.5, 11);
        ctx.fillStyle = "#0a0d0f";
        ctx.fillRect(22, -3.5, 2.5, 7);
        break;
      case "siphon":
        barrel(ctx, 2, 13, 2.4, "#27403d");
        ctx.strokeStyle = "#62f4c3";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(10, 0, 10, -0.95, 0.95);
        ctx.stroke();
        glow(ctx, 17, 0, 9, "#62f4c3", 0.9);
        ctx.fillStyle = "#d9fff2";
        ctx.beginPath();
        ctx.arc(17, 0, 2.4, 0, TAU);
        ctx.fill();
        break;
      case "zapper":
        for (const s of [-1, 1]) {
          ctx.fillStyle = steel;
          ctx.fillRect(4, s * 4 - 1, 22, 2);
          ctx.fillStyle = "#3a4a56";
          ctx.fillRect(10, s * 4 - 1.8, 2, 3.6);
          ctx.fillRect(16, s * 4 - 1.8, 2, 3.6);
          glow(ctx, 27, s * 4, 5, "#9fd8ff", 0.8);
        }
        ctx.strokeStyle = `rgba(190,235,255,${0.5 + 0.5 * Math.sin(t * 40)})`;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(27, -4);
        ctx.lineTo(29, -1);
        ctx.lineTo(26, 1);
        ctx.lineTo(27, 4);
        ctx.stroke();
        break;
      case "flamejet":
        barrel(ctx, 3, 20, 3, "#4a3a32");
        ctx.fillStyle = "#c44a1c";
        ctx.beginPath();
        ctx.moveTo(20, -3);
        ctx.lineTo(26, -6);
        ctx.lineTo(26, 6);
        ctx.lineTo(20, 3);
        ctx.closePath();
        ctx.fill();
        glow(ctx, 25, 0, 6 + Math.sin(t * 18) * 1.5, "#ffa43a", 0.7);
        break;
      case "spinner": {
        ctx.save();
        ctx.rotate(t * 14);
        ctx.fillStyle = "#b9c6cc";
        ctx.beginPath();
        for (let i = 0; i < 16; i++) {
          const a = (i * TAU) / 16;
          const rad = i % 2 ? 13 : 19;
          ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
        }
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#0a1014";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = "#59666d";
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, TAU);
        ctx.fill();
        ctx.restore();
        break;
      }
      case "hammer":
        barrel(ctx, 0, 21, 2.8, "#5a6870");
        ctx.fillStyle = "#b7c1c7";
        ctx.fillRect(19, -13, 9, 26);
        ctx.strokeStyle = "#0a1014";
        ctx.strokeRect(19, -13, 9, 26);
        ctx.fillStyle = color;
        ctx.fillRect(21, -10, 3.5, 20);
        break;
      case "launcher":
        for (const s of [-1, 1]) {
          barrel(ctx, 3, 25, 3, "#46535a");
          ctx.save();
          ctx.translate(0, s * 5);
          ctx.fillStyle = "#46535a";
          ctx.fillRect(3, -3, 22, 6);
          ctx.fillStyle = "#e0572f";
          ctx.fillRect(23, -2.4, 4, 4.8);
          ctx.restore();
        }
        break;
      case "shotgun":
        barrel(ctx, 4, 31, 1.8, "#26313a");
        ctx.save();
        ctx.translate(0, 0);
        ctx.fillStyle = "#1b2329";
        ctx.fillRect(4, -4.5, 27, 2.4);
        ctx.fillRect(4, 2.1, 27, 2.4);
        ctx.restore();
        ctx.fillStyle = "#8a5a2b";
        ctx.fillRect(10, -5, 9, 10);
        ctx.fillStyle = "#fff0a0";
        ctx.fillRect(30, -5, 1.6, 10);
        break;
      case "railgun":
        for (const s of [-1, 1]) barrel(ctx, 3, 37, 1.5, "#566872");
        ctx.fillStyle = "#1a2229";
        ctx.fillRect(3, -3.2, 34, 1.8);
        ctx.fillRect(3, 1.4, 34, 1.8);
        for (const x of [10, 17, 24, 31]) {
          ctx.fillStyle = "#18222a";
          ctx.fillRect(x, -5, 2.6, 10);
          ctx.fillStyle = "#ff9ad0";
          ctx.fillRect(x + 0.6, -4, 1.4, 8);
        }
        glow(ctx, 37, 0, 7, "#ff9ad0", 0.7);
        break;
      case "chainsaw": {
        ctx.fillStyle = "#c3cdd1";
        rr(ctx, 2, -5.5, 31, 11, 5);
        ctx.fill();
        ctx.strokeStyle = "#0a1014";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.fillStyle = "#26333a";
        ctx.fillRect(9, -2.2, 19, 4.4);
        ctx.fillStyle = "#6c7a82";
        const off = (t * 40) % 4;
        for (let x = 4 + off; x < 31; x += 4) {
          ctx.fillRect(x, -6.2, 2, 1.6);
          ctx.fillRect(x, 4.6, 2, 1.6);
        }
        break;
      }
      case "pulsecannon":
        barrel(ctx, 4, 26, 4.2, "#334650");
        for (const x of [8, 14, 20]) {
          ctx.fillStyle = "#0e1a20";
          ctx.fillRect(x, -5.6, 3, 11.2);
          ctx.fillStyle = "#7de8fa";
          ctx.fillRect(x + 0.7, -4.4, 1.6, 8.8);
        }
        glow(ctx, 28, 0, 8, "#7de8fa", 0.8);
        break;
      case "snowcannon":
        barrel(ctx, 4, 25, 4.4, "#e8f3f8");
        ctx.fillStyle = "#8fd0ee";
        ctx.fillRect(9, -4.6, 2.6, 9.2);
        ctx.fillRect(17, -4.6, 2.6, 9.2);
        ctx.fillStyle = "#cfe6ef";
        ctx.beginPath();
        ctx.moveTo(24, -4.4);
        ctx.lineTo(28, -7);
        ctx.lineTo(28, 7);
        ctx.lineTo(24, 4.4);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#0a1014";
        ctx.stroke();
        break;
      case "candycane": {
        ctx.save();
        ctx.beginPath();
        ctx.rect(2, -2.6, 36, 5.2);
        ctx.clip();
        ctx.fillStyle = "#f5f5f5";
        ctx.fillRect(2, -3, 36, 6);
        ctx.fillStyle = "#e0303f";
        for (let x = -2; x < 40; x += 8) {
          ctx.beginPath();
          ctx.moveTo(x, 3);
          ctx.lineTo(x + 4, 3);
          ctx.lineTo(x + 7, -3);
          ctx.lineTo(x + 3, -3);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
        ctx.strokeStyle = "#0a1014";
        ctx.lineWidth = 1;
        ctx.strokeRect(2, -2.6, 36, 5.2);
        ctx.strokeStyle = "#e0303f";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(38, 3, 4, -Math.PI / 2, Math.PI / 2 + 0.3);
        ctx.stroke();
        break;
      }
      default:
        ctx.fillStyle = "#8ceef1";
        ctx.fillRect(8, -6, 14, 4);
        ctx.fillRect(8, 2, 14, 4);
    }
    const cap = ctx.createRadialGradient(-2, -2, 1, 0, 0, 8);
    cap.addColorStop(0, shade(color, 0.55));
    cap.addColorStop(1, shade(color, -0.35));
    ctx.fillStyle = cap;
    ctx.beginPath();
    ctx.arc(0, 0, 7.5, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = "#0a1014";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.55)";
    ctx.beginPath();
    ctx.arc(-2.2, -2.4, 1.9, 0, TAU);
    ctx.fill();
    if (muzzle > 0) {
      const tip = TIP[id] || 26;
      const col = MUZZLE[id] || "#ffe27a";
      glow(ctx, tip + 2, 0, 20 * clamp(muzzle * 9, 0.4, 1), col, 1);
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.fillStyle = rgba(col, 0.95);
      ctx.beginPath();
      ctx.moveTo(tip, -4);
      ctx.lineTo(tip + 12, 0);
      ctx.lineTo(tip, 4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function drawHat(ctx, id, t) {
    if (!id || id === "none") return;
    ctx.save();
    ctx.translate(0, -8);
    ctx.lineWidth = 1;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0,0,0,.6)";
    switch (id) {
      case "santa":
        ctx.fillStyle = "#d92b3a";
        ctx.beginPath();
        ctx.moveTo(-8, 1);
        ctx.quadraticCurveTo(-6, -14, 9, -10);
        ctx.lineTo(8, 1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#fff";
        rr(ctx, -9, -1.5, 18, 4.5, 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(9, -10, 3, 0, TAU);
        ctx.fill();
        ctx.stroke();
        break;
      case "antlers":
        ctx.strokeStyle = "#8a5a2b";
        ctx.lineCap = "round";
        ctx.lineWidth = 2;
        for (const s of [-1, 1]) {
          ctx.beginPath();
          ctx.moveTo(s * 4, 0);
          ctx.lineTo(s * 8, -9);
          ctx.moveTo(s * 6.4, -5);
          ctx.lineTo(s * 11, -6);
          ctx.moveTo(s * 7.6, -8);
          ctx.lineTo(s * 5, -12);
          ctx.stroke();
        }
        break;
      case "elf":
        ctx.fillStyle = "#2fa84f";
        ctx.beginPath();
        ctx.moveTo(-7, 1);
        ctx.lineTo(3, -17);
        ctx.lineTo(7, 1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#d92b3a";
        rr(ctx, -8, -1.5, 16, 3.6, 1.5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffcf40";
        ctx.beginPath();
        ctx.arc(3, -17, 2.2, 0, TAU);
        ctx.fill();
        break;
      case "crown":
        ctx.fillStyle = "#ffcf40";
        ctx.beginPath();
        ctx.moveTo(-7, 1);
        ctx.lineTo(-7, -8);
        ctx.lineTo(-3.5, -3.5);
        ctx.lineTo(0, -10);
        ctx.lineTo(3.5, -3.5);
        ctx.lineTo(7, -8);
        ctx.lineTo(7, 1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#e0303f";
        ctx.beginPath();
        ctx.arc(0, -2, 1.6, 0, TAU);
        ctx.fill();
        break;
      case "tophat":
        ctx.fillStyle = "#1a1d21";
        ctx.beginPath();
        ctx.ellipse(0, 1, 9.5, 3.2, 0, 0, TAU);
        ctx.fill();
        ctx.stroke();
        rr(ctx, -5.5, -12, 11, 13, 1.5);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#c02b3a";
        ctx.fillRect(-5.5, -4, 11, 3);
        break;
      case "party":
        ctx.fillStyle = "#ff4fa3";
        ctx.beginPath();
        ctx.moveTo(-6, 1);
        ctx.lineTo(0, -16);
        ctx.lineTo(6, 1);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-4, -4);
        ctx.lineTo(4, -4);
        ctx.moveTo(-2, -10);
        ctx.lineTo(2, -10);
        ctx.stroke();
        ctx.fillStyle = "#ffd34a";
        ctx.beginPath();
        ctx.arc(0, -16, 2.4, 0, TAU);
        ctx.fill();
        break;
      case "halo": {
        const bob = Math.sin(t * 3) * 1.2;
        glow(ctx, 0, -11 + bob, 13, "#ffe27a", 0.7);
        ctx.strokeStyle = "#ffe27a";
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.ellipse(0, -11 + bob, 8, 3, 0, 0, TAU);
        ctx.stroke();
        break;
      }
      case "bow":
        ctx.fillStyle = "#e0303f";
        for (const s of [-1, 1]) {
          ctx.save();
          ctx.translate(s * 4.5, -3);
          ctx.rotate(s * 0.5);
          ctx.beginPath();
          ctx.ellipse(0, 0, 5.2, 3, 0, 0, TAU);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
        ctx.beginPath();
        ctx.arc(0, -3, 2.4, 0, TAU);
        ctx.fill();
        ctx.stroke();
        break;
      default:
        break;
    }
    ctx.restore();
  }

  /* drawMachine(ctx, model, scale): the single source of bot art for the arena, previews and parts shop.
     model: { color, chassisId, weaponId, facing, turret, [armorId, gadgetId, cosmetic, muzzle, odo, t, flash] }.
     Never mutates the model; leaves the context transform exactly as it found it. */
  function drawMachine(ctx, model, scale) {
    const c = CHASSIS[model.chassisId] || CHASSIS.medium;
    const color = model.color || "#dafa38";
    const cos = model.cosmetic || NO_COS;
    const t = model.t || 0;
    ctx.save();
    ctx.scale(scale || 1, scale || 1);
    ctx.save();
    ctx.translate(2, 5);
    ctx.rotate(model.facing || 0);
    ctx.fillStyle = "rgba(0,0,0,.3)";
    ctx.beginPath();
    ctx.ellipse(0, 0, c.w + 7, c.h + c.tread + 1, 0, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.rotate(model.facing || 0);
    drawTreads(ctx, c, model.odo || 0);
    drawHull(ctx, c, model, color, cos);
    drawGadget(ctx, c, model.gadgetId, t);
    ctx.restore();
    ctx.save();
    ctx.rotate(model.turret || 0);
    drawWeapon(ctx, model.weaponId || "spinner", color, model.muzzle || 0, t);
    ctx.restore();
    drawEmblem(ctx, cos.emblem, 0, 0, 5);
    drawHat(ctx, cos.hat, t);
    ctx.restore();
  }

  /* ---------------- Arena themes ---------------- */
  function rng(seed) {
    let a = seed | 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function tileFloor(g, base, a, b, line, size) {
    g.fillStyle = base;
    g.fillRect(0, 0, W, H);
    for (let x = 12, i = 0; x < W - 12; x += size, i++) {
      for (let y = 12, j = 0; y < H - 12; y += size, j++) {
        g.fillStyle = (i + j) % 2 ? a : b;
        g.fillRect(x, y, size - 1, size - 1);
        g.strokeStyle = line;
        g.lineWidth = 1;
        g.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
      }
    }
  }
  function vignette(g, alpha) {
    const v = g.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
    v.addColorStop(0, "rgba(0,0,0,0)");
    v.addColorStop(1, `rgba(0,0,0,${alpha})`);
    g.fillStyle = v;
    g.fillRect(0, 0, W, H);
  }
  function hazardRail(g, c1, c2) {
    g.fillStyle = c1;
    g.fillRect(0, 0, W, 12);
    g.fillRect(0, H - 12, W, 12);
    g.fillRect(0, 0, 12, H);
    g.fillRect(W - 12, 0, 12, H);
    g.fillStyle = c2;
    for (let s = 24; s < W - 24; s += 28) {
      g.fillRect(s, 3, 14, 5);
      g.fillRect(s, H - 8, 14, 5);
    }
    for (let s = 24; s < H - 24; s += 28) {
      g.fillRect(3, s, 5, 14);
      g.fillRect(W - 8, s, 5, 14);
    }
  }
  function flake(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      g.moveTo(x, y);
      g.lineTo(x + ca * r, y + sa * r);
      for (const f of [0.5, 0.75]) {
        const bx = x + ca * r * f;
        const by = y + sa * r * f;
        const pa = a + 0.9;
        const pb = a - 0.9;
        g.moveTo(bx, by);
        g.lineTo(bx + Math.cos(pa) * r * 0.2, by + Math.sin(pa) * r * 0.2);
        g.moveTo(bx, by);
        g.lineTo(bx + Math.cos(pb) * r * 0.2, by + Math.sin(pb) * r * 0.2);
      }
    }
    g.stroke();
  }
  function tree(g, x, y, s) {
    g.fillStyle = "#5a3a22";
    g.fillRect(x - 2 * s, y + 10 * s, 4 * s, 5 * s);
    for (let i = 0; i < 3; i++) {
      g.fillStyle = i % 2 ? "#1f7a43" : "#25944f";
      g.beginPath();
      g.moveTo(x, y - 12 * s + i * 8 * s);
      g.lineTo(x - (9 + i * 3) * s, y + (i * 8 + 2) * s);
      g.lineTo(x + (9 + i * 3) * s, y + (i * 8 + 2) * s);
      g.closePath();
      g.fill();
      g.fillStyle = "rgba(255,255,255,.85)";
      g.beginPath();
      g.moveTo(x, y - 12 * s + i * 8 * s);
      g.lineTo(x - 4 * s, y - 6 * s + i * 8 * s);
      g.lineTo(x + 4 * s, y - 6 * s + i * 8 * s);
      g.closePath();
      g.fill();
    }
    g.fillStyle = "#ffd34a";
    star(g, x, y - 14 * s, 3.4 * s, 5);
    g.fill();
  }
  function gift(g, x, y, s, c) {
    g.fillStyle = c;
    g.fillRect(x, y, 9 * s, 8 * s);
    g.fillStyle = "rgba(255,255,255,.85)";
    g.fillRect(x + 4 * s, y, 1.6 * s, 8 * s);
    g.fillRect(x, y + 3 * s, 9 * s, 1.6 * s);
    g.strokeStyle = "rgba(0,0,0,.4)";
    g.strokeRect(x, y, 9 * s, 8 * s);
  }

  const PAINT = {
    winter(g) {
      const bg = g.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, "#1d2f44");
      bg.addColorStop(1, "#13202f");
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      tileFloor(g, "#16263a", "rgba(120,170,220,.05)", "rgba(255,255,255,.025)", "rgba(150,200,255,.09)", 60);
      const r = rng(7);
      for (let i = 0; i < 16; i++) {
        g.fillStyle = "rgba(190,230,255,.06)";
        g.strokeStyle = "rgba(220,240,255,.1)";
        g.beginPath();
        g.ellipse(40 + r() * (W - 80), 40 + r() * (H - 80), 14 + r() * 36, 8 + r() * 18, r() * 3, 0, TAU);
        g.fill();
        g.stroke();
      }
      g.strokeStyle = "rgba(160,215,255,.16)";
      g.lineWidth = 3;
      flake(g, W / 2, H / 2, 84);
      g.setLineDash([10, 9]);
      g.lineWidth = 2;
      g.beginPath();
      g.arc(W / 2, H / 2, 96, 0, TAU);
      g.stroke();
      g.setLineDash([]);
      // drifts of snow banked against the rails
      for (let i = 0; i < 70; i++) {
        const a = r() * TAU;
        const rad = 8 + r() * 10;
        const pos = r();
        const spots = [
          [pos * W, 14 + r() * 5],
          [pos * W, H - 14 - r() * 5],
          [14 + r() * 5, pos * H],
          [W - 14 - r() * 5, pos * H],
        ];
        const [sx, sy] = spots[i % 4];
        g.fillStyle = `rgba(240,248,255,${0.55 + r() * 0.35})`;
        g.beginPath();
        g.ellipse(sx, sy, rad * (1 + Math.abs(Math.cos(a))), rad * 0.6, 0, 0, TAU);
        g.fill();
      }
      // candy-cane rails
      g.fillStyle = "#f4f4f4";
      g.fillRect(0, 0, W, 12);
      g.fillRect(0, H - 12, W, 12);
      g.fillRect(0, 0, 12, H);
      g.fillRect(W - 12, 0, 12, H);
      g.fillStyle = "#d6283a";
      for (let x = -12; x < W + 12; x += 22) {
        for (const y of [0, H - 12]) {
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + 11, y);
          g.lineTo(x - 1, y + 12);
          g.lineTo(x - 12, y + 12);
          g.closePath();
          g.fill();
        }
      }
      for (let y = -12; y < H + 12; y += 22) {
        for (const x of [0, W - 12]) {
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + 12, y + 1);
          g.lineTo(x + 12, y + 12);
          g.lineTo(x, y + 11);
          g.closePath();
          g.fill();
        }
      }
      g.strokeStyle = "rgba(0,0,0,.35)";
      g.lineWidth = 1;
      g.strokeRect(12.5, 12.5, W - 25, H - 25);
      tree(g, 40, 46, 0.9);
      tree(g, W - 40, 46, 0.9);
      tree(g, 40, H - 52, 0.9);
      tree(g, W - 40, H - 52, 0.9);
      gift(g, 56, H - 34, 1, "#d6283a");
      gift(g, W - 66, H - 34, 1, "#2f9a5a");
      gift(g, 56, 30, 0.9, "#3b82d6");
      gift(g, W - 66, 30, 0.9, "#e8b83a");
      vignette(g, 0.45);
    },
    workshop(g) {
      tileFloor(g, "#303a33", "#2e3831", "#323c35", "#17221b", 60);
      const r = rng(3);
      for (let x = 12; x < W - 12; x += 60) {
        for (let y = 12; y < H - 12; y += 60) {
          g.fillStyle = "rgba(112,128,116,.32)";
          g.fillRect(x + 5, y + 5, 2, 2);
          g.fillRect(x + 52, y + 52, 2, 2);
          if (r() < 0.12) {
            g.fillStyle = "rgba(0,0,0,.12)";
            g.fillRect(x + 8 + r() * 24, y + 8 + r() * 24, 14, 10);
          }
        }
      }
      g.strokeStyle = "rgba(168,187,165,.18)";
      g.lineWidth = 2;
      g.setLineDash([12, 10]);
      g.strokeRect(46, 46, W - 92, H - 92);
      g.setLineDash([]);
      g.beginPath();
      g.arc(W / 2, H / 2, 86, 0, TAU);
      g.stroke();
      g.fillStyle = "rgba(168,187,165,.1)";
      g.font = "900 92px Impact, sans-serif";
      g.textAlign = "center";
      g.fillText("BB", W / 2, H / 2 + 32);
      g.font = "10px Consolas, monospace";
      g.fillText("PROVING GROUND / 01", W / 2, H / 2 + 56);
      hazardRail(g, "#151e18", "#c9df3b");
      vignette(g, 0.4);
    },
    neon(g) {
      const bg = g.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, W * 0.6);
      bg.addColorStop(0, "#1a0f3a");
      bg.addColorStop(1, "#07050f");
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      g.lineWidth = 1;
      for (let x = 0; x <= W; x += 40) {
        g.strokeStyle = x % 120 ? "rgba(255,60,200,.13)" : "rgba(255,60,200,.3)";
        g.beginPath();
        g.moveTo(x, 0);
        g.lineTo(x, H);
        g.stroke();
      }
      for (let y = 0; y <= H; y += 40) {
        g.strokeStyle = y % 120 ? "rgba(40,220,255,.12)" : "rgba(40,220,255,.28)";
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(W, y);
        g.stroke();
      }
      g.shadowColor = "#19e3ff";
      g.shadowBlur = 16;
      g.strokeStyle = "#19e3ff";
      g.lineWidth = 3;
      g.strokeRect(14, 14, W - 28, H - 28);
      g.shadowColor = "#ff3ac8";
      g.strokeStyle = "#ff3ac8";
      g.lineWidth = 1.6;
      g.strokeRect(22, 22, W - 44, H - 44);
      g.beginPath();
      g.arc(W / 2, H / 2, 86, 0, TAU);
      g.stroke();
      g.beginPath();
      for (let i = 0; i < 6; i++) g.lineTo(W / 2 + Math.cos((i * TAU) / 6) * 52, H / 2 + Math.sin((i * TAU) / 6) * 52);
      g.closePath();
      g.strokeStyle = "#19e3ff";
      g.stroke();
      g.shadowBlur = 0;
      vignette(g, 0.5);
    },
    foundry(g) {
      tileFloor(g, "#201b1a", "#262020", "#2b2423", "#0f0c0b", 60);
      const r = rng(11);
      for (let x = 12; x < W - 12; x += 60) {
        for (let y = 12; y < H - 12; y += 60) {
          g.fillStyle = "rgba(255,255,255,.05)";
          g.fillRect(x + 1, y + 1, 58, 2);
          g.fillRect(x + 1, y + 1, 2, 58);
          g.fillStyle = "rgba(0,0,0,.35)";
          g.fillRect(x + 1, y + 57, 58, 2);
          g.fillStyle = "#4a403c";
          for (const [dx, dy] of [[6, 6], [52, 6], [6, 52], [52, 52]]) {
            g.beginPath();
            g.arc(x + dx, y + dy, 2, 0, TAU);
            g.fill();
          }
          if (r() < 0.2) {
            g.fillStyle = "rgba(0,0,0,.2)";
            g.fillRect(x + 10, y + 10, 40, 40);
          }
        }
      }
      hazardRail(g, "#161110", "#e8a317");
      vignette(g, 0.55);
    },
  };
  // Glowing lava seams drawn separately so they can pulse.
  function paintLava(g) {
    const r = rng(21);
    g.lineCap = "round";
    for (let i = 0; i < 9; i++) {
      let x = 30 + r() * (W - 60);
      let y = 30 + r() * (H - 60);
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += (r() - 0.5) * 70;
        y += (r() - 0.5) * 60;
        x = clamp(x, 22, W - 22);
        y = clamp(y, 22, H - 22);
        g.lineTo(x, y);
      }
      g.strokeStyle = "#ff5a14";
      g.lineWidth = 3;
      g.shadowColor = "#ff7a1a";
      g.shadowBlur = 12;
      g.stroke();
      g.strokeStyle = "#ffd27a";
      g.lineWidth = 1;
      g.shadowBlur = 0;
      g.stroke();
    }
  }

  const floorCache = Object.create(null);
  function getLayer(key, k, painter) {
    const id = `${key}@${k}`;
    let c = floorCache[id];
    if (c === undefined) {
      c = makeCanvas(W * k, H * k);
      if (c) {
        const g = c.getContext("2d");
        g.scale(k, k);
        painter(g);
      }
      floorCache[id] = c;
    }
    return c;
  }
  const THEMES = Object.keys(PAINT);
  const LIGHTS = ["#ff4b5c", "#35d07f", "#ffd166", "#4db8ff"];

  function drawArena(ctx, theme, t, k) {
    const id = PAINT[theme] ? theme : "winter";
    const layer = getLayer(id, k || 1, PAINT[id]);
    if (layer) ctx.drawImage(layer, 0, 0, W, H);
    else {
      ctx.fillStyle = "#1b2a3a";
      ctx.fillRect(0, 0, W, H);
    }
    if (id === "foundry") {
      const lava = getLayer("lava", k || 1, paintLava);
      if (lava) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.45 + 0.3 * Math.sin(t * 1.6);
        ctx.drawImage(lava, 0, 0, W, H);
        ctx.restore();
      }
    } else if (id === "neon") {
      const x = ((t * 90) % (W + 200)) - 100;
      const sweep = ctx.createLinearGradient(x - 80, 0, x + 80, 0);
      sweep.addColorStop(0, "rgba(40,220,255,0)");
      sweep.addColorStop(0.5, "rgba(40,220,255,.12)");
      sweep.addColorStop(1, "rgba(40,220,255,0)");
      ctx.fillStyle = sweep;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // Foreground ambience: string lights, snowfall, embers. Stateless and cheap.
  function drawArenaTop(ctx, theme, t) {
    if (theme === "winter") {
      for (const y0 of [6, H - 6]) {
        ctx.strokeStyle = "rgba(20,30,20,.75)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        const bulbs = [];
        for (let x = 0; x <= W; x += 6) {
          const f = (x % 60) / 60;
          const y = y0 + Math.sin(f * Math.PI) * (y0 < 20 ? 7 : -7);
          ctx.lineTo(x, y);
          if (x % 30 === 0 && x > 0 && x < W) bulbs.push([x, y, x / 30]);
        }
        ctx.stroke();
        for (const [x, y, i] of bulbs) {
          const tw = reduceMotion ? 0.8 : 0.55 + 0.45 * Math.sin(t * 3 + i * 1.7);
          const col = LIGHTS[Math.floor(i) % 4];
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(x, y + 2, 2.2, 0, TAU);
          ctx.fill();
          glow(ctx, x, y + 2, 11, col, tw);
        }
      }
      if (!reduceMotion) {
        ctx.fillStyle = "rgba(255,255,255,.85)";
        for (let i = 0; i < 46; i++) {
          const sp = 14 + hash(i + 2) * 26;
          const x = (hash(i) * W + Math.sin(t * 0.6 + i) * 14 + W) % W;
          const y = (hash(i + 50) * H + t * sp) % H;
          const s = 0.8 + hash(i + 9) * 1.5;
          ctx.globalAlpha = 0.35 + hash(i + 17) * 0.5;
          ctx.beginPath();
          ctx.arc(x, y, s, 0, TAU);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    } else if (theme === "foundry" && !reduceMotion) {
      for (let i = 0; i < 26; i++) {
        const sp = 18 + hash(i + 4) * 30;
        const x = (hash(i + 1) * W + Math.sin(t + i) * 10 + W) % W;
        const y = H - ((hash(i + 60) * H + t * sp) % H);
        glow(ctx, x, y, 5 + hash(i + 8) * 3, "#ff8a2a", 0.4 + 0.4 * hash(i + 3));
      }
    } else if (theme === "neon") {
      ctx.strokeStyle = `rgba(255,58,200,${0.1 + 0.08 * Math.sin(t * 2)})`;
      ctx.lineWidth = 6;
      ctx.strokeRect(14, 14, W - 28, H - 28);
    }
  }

  /* ---------------- Particles & screen effects ---------------- */
  const P = [];
  const MAX_P = 1100;
  const ADDITIVE = new Set(["spark", "glow", "fire", "ring", "star", "beam", "bolt", "burst"]);
  const vis = new WeakMap();
  let decalLayer = null;

  function spawn(p) {
    if (fx.muted) return null;
    if (P.length >= MAX_P) P.shift();
    p.max = p.life;
    p.drag = p.drag === undefined ? 1 : p.drag;
    p.g = p.g || 0;
    p.r = p.r || 0;
    p.vr = p.vr || 0;
    p.vx = p.vx || 0;
    p.vy = p.vy || 0;
    P.push(p);
    return p;
  }
  const rand = (a, b) => a + Math.random() * (b - a);

  function visual(b) {
    let v = vis.get(b);
    if (!v) {
      v = { odo: 0, px: b.x, py: b.y, ghost: b.hp, lastHp: b.hp, flash: 0, acc: 0, spin: 0 };
      vis.set(b, v);
    }
    return v;
  }

  function sparks(x, y, color, n, speed, life) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const s = rand(0.4, 1) * speed;
      spawn({ k: "spark", x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rand(0.18, 0.4) * (life || 1), c: color, drag: 0.9 });
    }
  }
  function puff(x, y, n, color, life, size) {
    for (let i = 0; i < n; i++) {
      spawn({ k: "smoke", x: x + rand(-3, 3), y: y + rand(-3, 3), vx: rand(-14, 14), vy: rand(-22, -4), life: rand(0.5, 1) * (life || 1), s: rand(3, 6) * (size || 1), c: color || "#8a9298", drag: 0.97 });
    }
  }
  function ring(x, y, color, radius, life) {
    spawn({ k: "ring", x, y, life: life || 0.45, s: radius, c: color });
  }

  const fx = {
    muted: false,
    shake: 0,
    reset() {
      P.length = 0;
      fx.shake = 0;
      fx.clearDecals();
    },
    count: () => P.length,
    visual,

    shot(from, target) {
      const id = from.weaponId;
      const a = from.turret;
      const mx = from.x + Math.cos(a) * (TIP[id] || 24);
      const my = from.y + Math.sin(a) * (TIP[id] || 24);
      const col = MUZZLE[id] || "#ffe27a";
      if (from.ranged) {
        sparks(mx, my, col, 5, 120, 0.8);
        if (id === "mortar" || id === "launcher") puff(mx, my, 3, "#9aa2a8", 0.8, 0.9);
        if (id === "shotgun") sparks(mx, my, "#fff0a0", 8, 200, 0.7);
        if (id === "railgun") fx.beam(mx, my, target.x, target.y, "#ff9ad0", 0.22);
      } else if (id === "zapper") {
        fx.bolt(mx, my, target.x, target.y, "#9fd8ff");
      } else if (id === "flamejet") {
        const d = Math.atan2(target.y - from.y, target.x - from.x);
        for (let i = 0; i < 9; i++) {
          const sp = rand(70, 130);
          const aa = d + rand(-0.22, 0.22);
          spawn({ k: "fire", x: mx, y: my, vx: Math.cos(aa) * sp, vy: Math.sin(aa) * sp, life: rand(0.25, 0.45), s: rand(4, 8), c: Math.random() < 0.5 ? "#ff8a2a" : "#ffd24d", drag: 0.94 });
        }
      }
    },

    hit(target, from, hullDmg, killed) {
      const id = from.weaponId;
      const col = MUZZLE[id] || from.color;
      if (!from.ranged) {
        if (id === "hammer") {
          ring(target.x, target.y, "#ffd24d", 34, 0.4);
          puff(target.x, target.y, 5, "#a39a8a", 0.8, 1.1);
          fx.shake = Math.max(fx.shake, 3.2);
        } else if (id === "chainsaw" || id === "spinner") {
          sparks(target.x, target.y, "#ffb84a", 10, 190, 1);
        } else if (id === "candycane") {
          sparks(target.x, target.y, Math.random() < 0.5 ? "#ff5a6a" : "#ffffff", 9, 150, 1);
        } else {
          sparks(target.x, target.y, col, 6, 140, 1);
        }
      } else {
        sparks(target.x, target.y, col, 8, 160, 1);
        if (id === "railgun") {
          ring(target.x, target.y, "#ff9ad0", 28, 0.35);
          fx.shake = Math.max(fx.shake, 2.5);
        }
        if (id === "snowcannon") {
          for (let i = 0; i < 8; i++) spawn({ k: "flake", x: target.x, y: target.y, vx: rand(-60, 60), vy: rand(-60, 20), life: rand(0.4, 0.9), s: rand(1.5, 3), c: "#ffffff", g: 40, drag: 0.95 });
        }
      }
      if (hullDmg >= 0.5) {
        spawn({ k: "text", x: target.x + rand(-6, 6), y: target.y - 30, vy: -34, life: 0.8, s: clamp(10 + hullDmg * 0.5, 10, 20), txt: String(Math.round(hullDmg)), c: hullDmg >= 14 ? "#ffd24d" : "#ffffff", drag: 0.97 });
      }
      if (killed) fx.kill(target, from);
    },

    kill(target) {
      const { x, y } = target;
      for (let i = 0; i < 9; i++) {
        spawn({ k: "fire", x: x + rand(-8, 8), y: y + rand(-8, 8), vx: rand(-60, 60), vy: rand(-70, 20), life: rand(0.4, 0.9), s: rand(9, 18), c: i % 3 ? "#ff8a2a" : "#ffd24d", drag: 0.93 });
      }
      for (let i = 0; i < 7; i++) puff(x, y, 1, i % 2 ? "#55595c" : "#8a9298", 1.6, 1.6);
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * TAU;
        const sp = rand(50, 190);
        spawn({ k: "debris", x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.7, 1.3), s: rand(2, 4.5), c: i % 3 ? target.color : "#2a3338", r: rand(0, 6), vr: rand(-12, 12), drag: 0.93 });
      }
      ring(x, y, "#ffcf6a", 70, 0.55);
      sparks(x, y, "#ffe9a0", 14, 260, 1.4);
      fx.decal(x, y, 24);
      fx.shake = Math.max(fx.shake, 6);
    },

    shieldBreak(target) {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        spawn({ k: "spark", x: target.x + Math.cos(a) * 22, y: target.y + Math.sin(a) * 22, vx: Math.cos(a) * 110, vy: Math.sin(a) * 110, life: 0.45, c: "#7cf0ff", drag: 0.92 });
      }
      ring(target.x, target.y, "#4dd2ff", 34, 0.4);
    },

    blast(x, y, radius) {
      ring(x, y, "#ffb84a", radius, 0.45);
      for (let i = 0; i < 5; i++) spawn({ k: "fire", x: x + rand(-8, 8), y: y + rand(-8, 8), vx: rand(-40, 40), vy: rand(-40, 40), life: rand(0.25, 0.5), s: rand(8, 14), c: "#ff8a2a", drag: 0.9 });
      puff(x, y, 3, "#7a8086", 1.2, 1.3);
      fx.shake = Math.max(fx.shake, 3.5);
    },

    beam(x1, y1, x2, y2, color, life) {
      spawn({ k: "beam", x: x1, y: y1, x2, y2, life: life || 0.15, c: color });
    },
    bolt(x1, y1, x2, y2, color) {
      const pts = [[x1, y1]];
      const n = 6;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      for (let i = 1; i < n; i++) {
        const off = rand(-7, 7);
        pts.push([x1 + (dx * i) / n + (-dy / len) * off, y1 + (dy * i) / n + (dx / len) * off]);
      }
      pts.push([x2, y2]);
      spawn({ k: "bolt", pts, life: 0.14, c: color, x: x1, y: y1 });
    },
    text(x, y, txt, color, size, life) {
      spawn({ k: "text", x, y, vy: -26, life: life || 1, s: size || 14, txt, c: color || "#fff", drag: 0.98 });
    },
    emoji(txt, x) {
      spawn({ k: "emoji", x: x === undefined ? rand(60, W - 60) : x, y: H - 30, vx: 0, vy: -rand(46, 70), life: 2.6, s: rand(22, 30), txt, ph: rand(0, 6), drag: 1 });
    },
    confetti(n, colors) {
      const cols = colors && colors.length ? colors : ["#ff4b5c", "#35d07f", "#ffd166", "#4db8ff", "#ffffff"];
      for (let i = 0; i < n; i++) {
        spawn({ k: "confetti", x: rand(0, W), y: rand(-60, -4), vx: rand(-20, 20), vy: rand(50, 130), life: rand(3, 5.5), s: rand(3, 6), c: cols[i % cols.length], r: rand(0, 6), vr: rand(-8, 8), ph: rand(0, 6), drag: 1 });
      }
    },
    firework(x, y, color) {
      const n = 26;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        const sp = rand(70, 140);
        spawn({ k: "spark", x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: rand(0.7, 1.1), c: color, g: 40, drag: 0.95 });
      }
      spawn({ k: "glow", x, y, life: 0.5, s: 60, c: color });
    },

    // Called every frame for each living bot: odometer, trails, status particles.
    botTick(b, dt, t) {
      const v = visual(b);
      const moved = Math.hypot(b.x - v.px, b.y - v.py);
      v.px = b.x;
      v.py = b.y;
      v.odo += moved;
      if (v.lastHp > b.hp + 0.01) v.flash = 0.16;
      v.lastHp = b.hp;
      v.flash = Math.max(0, v.flash - dt);
      v.ghost = b.hp >= v.ghost ? b.hp : Math.max(b.hp, v.ghost - Math.max(8, b.maxHp * 0.35) * dt);
      if (!b.alive) return v;
      v.acc += dt;
      const step = 0.045;
      while (v.acc > step) {
        v.acc -= step;
        const speed = moved / dt;
        const cos = b.cosmetic || NO_COS;
        const bx = b.x - Math.cos(b.facing) * 14;
        const by = b.y - Math.sin(b.facing) * 14;
        if (speed > 15) {
          switch (cos.trail) {
            case "snow":
              spawn({ k: "flake", x: bx + rand(-4, 4), y: by + rand(-4, 4), vx: rand(-12, 12), vy: rand(-8, 14), life: rand(0.6, 1.1), s: rand(1.4, 2.8), c: "#ffffff", drag: 0.96 });
              break;
            case "sparkle":
              spawn({ k: "star", x: bx + rand(-5, 5), y: by + rand(-5, 5), life: rand(0.4, 0.8), s: rand(2, 4), c: Math.random() < 0.5 ? "#ffe27a" : "#fff7c8", r: rand(0, 1) });
              break;
            case "flame":
              spawn({ k: "fire", x: bx, y: by, vx: -Math.cos(b.facing) * 24 + rand(-10, 10), vy: -Math.sin(b.facing) * 24 + rand(-10, 10), life: rand(0.25, 0.45), s: rand(4, 7), c: Math.random() < 0.5 ? "#ff7a1a" : "#ffd24d", drag: 0.95 });
              break;
            case "rainbow":
              spawn({ k: "glow", x: bx, y: by, life: 0.7, s: 11, c: hsl((t * 220) % 360) });
              break;
            case "bubbles":
              spawn({ k: "bubble", x: bx + rand(-4, 4), y: by + rand(-4, 4), vx: rand(-8, 8), vy: rand(-26, -8), life: rand(0.7, 1.3), s: rand(2, 4.5), c: "#bff0ff", drag: 0.98 });
              break;
            default:
              break;
          }
        }
        if (b.burnTime > 0) spawn({ k: "fire", x: b.x + rand(-8, 8), y: b.y + rand(-6, 6), vy: -rand(26, 50), life: rand(0.3, 0.55), s: rand(4, 8), c: "#ff8a2a", drag: 0.96 });
        if (b.slowTime > 0 && Math.random() < 0.5) spawn({ k: "flake", x: b.x + rand(-10, 10), y: b.y + rand(-10, 10), vy: rand(-10, 10), life: 0.5, s: 2, c: "#9fe0ff", drag: 0.96 });
        if (b.burstTimer > 0) spawn({ k: "fire", x: bx, y: by, vx: -Math.cos(b.facing) * 60, vy: -Math.sin(b.facing) * 60, life: 0.25, s: 6, c: "#ff4b2a", drag: 0.93 });
        if (b.hp / b.maxHp < 0.3 && Math.random() < 0.35) puff(b.x + rand(-6, 6), b.y + rand(-6, 6), 1, "#4a4f52", 1.2, 0.9);
        if (b.fuel < b.maxFuel * 0.2 && Math.random() < 0.2) puff(bx, by, 1, "#7a8086", 0.9, 0.8);
      }
      return v;
    },

    // Per-frame trail for a flying projectile.
    projectileTick(pr, dt) {
      let v = vis.get(pr);
      if (!v) {
        v = { acc: 0 };
        vis.set(pr, v);
      }
      v.acc += dt;
      const id = pr.from.weaponId;
      while (v.acc > 0.025) {
        v.acc -= 0.025;
        if (id === "launcher" || id === "mortar") {
          spawn({ k: "smoke", x: pr.x, y: pr.y, vx: rand(-8, 8), vy: rand(-8, 8), life: rand(0.35, 0.6), s: rand(2, 4), c: "#9aa2a8", drag: 0.95 });
          spawn({ k: "fire", x: pr.x, y: pr.y, life: 0.15, s: 4, c: "#ffb84a" });
        } else if (id === "snowcannon") {
          spawn({ k: "flake", x: pr.x + rand(-2, 2), y: pr.y + rand(-2, 2), vx: rand(-14, 14), vy: rand(-14, 14), life: rand(0.3, 0.6), s: rand(1.4, 2.6), c: "#ffffff", drag: 0.95 });
        } else if (id === "siphon") {
          spawn({ k: "glow", x: pr.x, y: pr.y, life: 0.3, s: 9, c: "#62f4c3" });
        } else if (id === "pulsecannon") {
          spawn({ k: "glow", x: pr.x, y: pr.y, life: 0.25, s: 10, c: "#7de8fa" });
        }
      }
    },

    update(dt) {
      fx.shake *= Math.exp(-dt * 9);
      if (fx.shake < 0.05) fx.shake = 0;
      for (let i = P.length - 1; i >= 0; i--) {
        const p = P[i];
        p.life -= dt;
        if (p.life <= 0) {
          P[i] = P[P.length - 1];
          P.pop();
          continue;
        }
        p.vy += p.g * dt;
        const d = p.drag === 1 ? 1 : Math.pow(p.drag, dt * 60);
        p.vx *= d;
        p.vy *= d;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.r += p.vr * dt;
      }
    },

    draw(ctx) {
      ctx.save();
      // normal-blend particles first, then additive glows on top
      for (const p of P) {
        if (ADDITIVE.has(p.k)) continue;
        const u = p.life / p.max;
        switch (p.k) {
          case "smoke":
            ctx.globalAlpha = u * 0.5;
            ctx.fillStyle = p.c;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.s * (1.6 - u * 0.8), 0, TAU);
            ctx.fill();
            break;
          case "debris":
            ctx.globalAlpha = Math.min(1, u * 2);
            ctx.fillStyle = p.c;
            ctx.save();
            ctx.translate(p.x, p.y);
            ctx.rotate(p.r);
            ctx.fillRect(-p.s, -p.s * 0.6, p.s * 2, p.s * 1.2);
            ctx.restore();
            break;
          case "flake":
            ctx.globalAlpha = Math.min(1, u * 2);
            ctx.fillStyle = p.c;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.s, 0, TAU);
            ctx.fill();
            break;
          case "bubble":
            ctx.globalAlpha = Math.min(0.9, u * 1.6);
            ctx.strokeStyle = p.c;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.s, 0, TAU);
            ctx.stroke();
            break;
          case "confetti":
            ctx.globalAlpha = Math.min(1, u * 3);
            ctx.fillStyle = p.c;
            ctx.save();
            ctx.translate(p.x + Math.sin(p.ph + (p.max - p.life) * 3) * 12, p.y);
            ctx.rotate(p.r);
            ctx.scale(1, Math.abs(Math.sin(p.r * 2)) * 0.8 + 0.2);
            ctx.fillRect(-p.s, -p.s * 0.5, p.s * 2, p.s);
            ctx.restore();
            break;
          case "text": {
            const pop = clamp((p.max - p.life) / 0.12, 0, 1);
            ctx.globalAlpha = clamp(u * 2.2, 0, 1);
            ctx.font = FONT_D(Math.round(p.s * (0.6 + 0.4 * pop + (pop < 1 ? 0.35 * (1 - pop) : 0))));
            ctx.textAlign = "center";
            ctx.lineJoin = "round";
            ctx.lineWidth = 3;
            ctx.strokeStyle = "rgba(6,10,14,.9)";
            ctx.strokeText(p.txt, p.x, p.y);
            ctx.fillStyle = p.c;
            ctx.fillText(p.txt, p.x, p.y);
            break;
          }
          case "emoji":
            ctx.globalAlpha = clamp(u * 2, 0, 1);
            ctx.font = FONT_E(Math.round(p.s));
            ctx.textAlign = "center";
            ctx.fillText(p.txt, p.x + Math.sin(p.ph + (p.max - p.life) * 3) * 10, p.y);
            break;
          default:
            break;
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "lighter";
      for (const p of P) {
        if (!ADDITIVE.has(p.k)) continue;
        const u = p.life / p.max;
        switch (p.k) {
          case "spark":
            ctx.globalAlpha = clamp(u * 1.6, 0, 1);
            ctx.strokeStyle = p.c;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - p.vx * 0.045, p.y - p.vy * 0.045);
            ctx.stroke();
            break;
          case "fire":
            ctx.globalAlpha = clamp(u * 1.4, 0, 1) * 0.8;
            ctx.fillStyle = p.c;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.s * (0.4 + u * 0.8), 0, TAU);
            ctx.fill();
            break;
          case "glow":
            glow(ctx, p.x, p.y, p.s * (0.6 + u * 0.7), p.c, clamp(u * 1.4, 0, 1));
            break;
          case "star":
            ctx.globalAlpha = clamp(u * 2, 0, 1);
            ctx.fillStyle = p.c;
            star(ctx, p.x, p.y, p.s * (0.5 + u), 4, 0.3);
            ctx.fill();
            break;
          case "ring": {
            const e = 1 - u;
            ctx.globalAlpha = u * 0.9;
            ctx.strokeStyle = p.c;
            ctx.lineWidth = 1 + u * 4;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.s * (0.2 + 0.8 * Math.sqrt(e)), 0, TAU);
            ctx.stroke();
            break;
          }
          case "beam":
            ctx.globalAlpha = clamp(u * 1.5, 0, 1);
            ctx.strokeStyle = p.c;
            ctx.lineWidth = 2 + u * 3;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x2, p.y2);
            ctx.stroke();
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1;
            ctx.stroke();
            break;
          case "bolt":
            ctx.globalAlpha = clamp(u * 2, 0, 1);
            ctx.strokeStyle = p.c;
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            p.pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])));
            ctx.stroke();
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1;
            ctx.stroke();
            break;
          default:
            break;
        }
      }
      ctx.restore();
    },

    // Scorch marks persist on a floor decal layer for the rest of the match.
    decal(x, y, r) {
      if (!doc) return;
      if (!decalLayer) decalLayer = makeCanvas(W, H);
      const g = decalLayer.getContext("2d");
      const grad = g.createRadialGradient(x, y, 1, x, y, r);
      grad.addColorStop(0, "rgba(0,0,0,.55)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    },
    clearDecals() {
      if (decalLayer) decalLayer.getContext("2d").clearRect(0, 0, W, H);
    },
    drawDecals(ctx) {
      if (decalLayer) ctx.drawImage(decalLayer, 0, 0, W, H);
    },
  };
  function hsl(h) {
    return `hsl(${Math.round(h)},95%,60%)`;
  }

  /* ---------------- Bots, projectiles, HUD overlays ---------------- */
  function drawProjectile(ctx, pr, t) {
    const id = pr.from.weaponId;
    const ang = pr.vx !== undefined ? Math.atan2(pr.vy, pr.vx) : Math.atan2(pr.target.y - pr.y, pr.target.x - pr.x);
    ctx.save();
    ctx.translate(pr.x, pr.y);
    ctx.rotate(ang);
    switch (id) {
      case "launcher":
        glow(ctx, -5, 0, 12, "#ffb84a", 0.9);
        ctx.fillStyle = "#cfd6da";
        ctx.fillRect(-6, -2, 11, 4);
        ctx.fillStyle = "#e0572f";
        ctx.beginPath();
        ctx.moveTo(5, -2);
        ctx.lineTo(9, 0);
        ctx.lineTo(5, 2);
        ctx.fill();
        break;
      case "mortar":
        ctx.fillStyle = "#1d2327";
        ctx.beginPath();
        ctx.arc(0, 0, 5, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "#ffb84a";
        ctx.beginPath();
        ctx.arc(-4, 0, 1.8 + Math.sin(t * 40), 0, TAU);
        ctx.fill();
        break;
      case "railgun":
        ctx.strokeStyle = "rgba(255,154,208,.9)";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-24, 0);
        ctx.lineTo(6, 0);
        ctx.stroke();
        glow(ctx, 2, 0, 14, "#ff9ad0", 1);
        break;
      case "siphon":
        glow(ctx, 0, 0, 12, "#62f4c3", 1);
        ctx.fillStyle = "#e9fff8";
        ctx.beginPath();
        ctx.arc(0, 0, 2.6, 0, TAU);
        ctx.fill();
        break;
      case "pulsecannon":
        glow(ctx, 0, 0, 14, "#7de8fa", 1);
        ctx.strokeStyle = "#e5fcff";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, TAU);
        ctx.stroke();
        break;
      case "snowcannon":
        glow(ctx, 0, 0, 10, "#bfe9ff", 0.6);
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(0, 0, 4.2, 0, TAU);
        ctx.fill();
        ctx.fillStyle = "rgba(120,180,220,.55)";
        ctx.beginPath();
        ctx.arc(1.2, 1.2, 2.6, 0, TAU);
        ctx.fill();
        break;
      case "shotgun":
        glow(ctx, 0, 0, 9, "#fff0a0", 0.8);
        ctx.fillStyle = "#fff6c0";
        for (const o of [-3, 0, 3]) {
          ctx.beginPath();
          ctx.arc(-Math.abs(o) * 0.4, o, 1.8, 0, TAU);
          ctx.fill();
        }
        break;
      default:
        glow(ctx, 0, 0, 11, "#dafa38", 1);
        ctx.fillStyle = "#fff";
        ctx.beginPath();
        ctx.arc(0, 0, 2.4, 0, TAU);
        ctx.fill();
    }
    ctx.restore();
  }

  function drawBot(ctx, b, o) {
    o = o || {};
    const v = visual(b);
    const cloaked = b.stealth && b.alive && !(b.revealTime > 0);
    const t = o.t || 0;
    ctx.save();
    ctx.translate(b.x, b.y);
    if (!b.alive) ctx.globalAlpha = 0.3;
    else if (cloaked) ctx.globalAlpha = o.isMe ? 0.75 : 0.3;
    if (o.teamColor && b.alive) {
      ctx.strokeStyle = rgba(o.teamColor, 0.85);
      ctx.fillStyle = rgba(o.teamColor, 0.16);
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 27, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    if (o.isMe && b.alive) {
      ctx.strokeStyle = `rgba(218,250,56,${0.55 + 0.25 * Math.sin(t * 5)})`;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, 31, t, t + TAU);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const spin = o.spin || 0;
    drawMachine(
      ctx,
      {
        color: b.color,
        chassisId: b.chassisId,
        weaponId: b.weaponId,
        armorId: b.armorId,
        gadgetId: b.gadgetId,
        cosmetic: b.cosmetic,
        facing: b.facing + spin,
        turret: b.turret + spin * 2,
        muzzle: b.muzzle,
        odo: v.odo,
        t,
        flash: v.flash,
      },
      1,
    );
    if (o.icon) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, 10.5, 0, TAU);
      ctx.clip();
      ctx.drawImage(o.icon, -10.5, -10.5, 21, 21);
      ctx.restore();
      ctx.strokeStyle = "rgba(0,0,0,.6)";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, 10.5, 0, TAU);
      ctx.stroke();
    }
    if (b.alive) {
      if (b.shield > 0) {
        ctx.strokeStyle = `rgba(77,210,255,${0.5 + 0.35 * (b.shield / Math.max(1, b.maxShield))})`;
        ctx.fillStyle = "rgba(77,210,255,.08)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 24, 0, TAU);
        ctx.fill();
        ctx.stroke();
      }
      if (cloaked) {
        ctx.strokeStyle = "rgba(199,125,255,.6)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.arc(0, 0, 26, t, t + TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (b.scanner) {
        ctx.strokeStyle = "rgba(255,210,77,.35)";
        ctx.setLineDash([2, 6]);
        ctx.beginPath();
        ctx.arc(0, 0, 31, -t, -t + TAU);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  function drawBotHud(ctx, b, o) {
    if (!b.alive) return;
    o = o || {};
    const v = visual(b);
    const x = b.x;
    const y = b.y - 34;
    const label = (o.tag ? o.tag + " " : "") + b.name;
    ctx.save();
    ctx.font = FONT_D(12);
    const tw = Math.ceil(ctx.measureText(label).width) + 12;
    const bw = Math.max(40, tw);
    ctx.globalAlpha = b.stealth && !(b.revealTime > 0) && !o.isMe ? 0.4 : 1;
    // name plate
    ctx.fillStyle = o.isMe ? "rgba(218,250,56,.95)" : "rgba(8,14,18,.78)";
    rr(ctx, x - bw / 2, y - 22, bw, 15, 4);
    ctx.fill();
    if (o.teamColor) {
      ctx.fillStyle = o.teamColor;
      ctx.fillRect(x - bw / 2 + 2, y - 20, 3, 11);
    }
    ctx.fillStyle = o.isMe ? "#10161a" : "#eaf3f6";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, x + (o.teamColor ? 2 : 0), y - 14);
    // health, shield and fuel
    const ratio = clamp(b.hp / b.maxHp, 0, 1);
    ctx.fillStyle = "rgba(0,0,0,.65)";
    ctx.fillRect(x - bw / 2, y - 5, bw, 6);
    ctx.fillStyle = "rgba(255,255,255,.75)";
    ctx.fillRect(x - bw / 2, y - 5, bw * clamp(v.ghost / b.maxHp, 0, 1), 6);
    ctx.fillStyle = ratio > 0.55 ? "#3ee07d" : ratio > 0.3 ? "#ffcc33" : "#ff4d5e";
    ctx.fillRect(x - bw / 2, y - 5, bw * ratio, 6);
    if (b.maxShield > 0) {
      ctx.fillStyle = "#4dd2ff";
      ctx.fillRect(x - bw / 2, y - 7.5, bw * clamp(b.shield / b.maxShield, 0, 1), 2);
    }
    ctx.fillStyle = "rgba(0,0,0,.55)";
    ctx.fillRect(x - bw / 2, y + 2, bw, 2);
    ctx.fillStyle = "#ff9f1c";
    ctx.fillRect(x - bw / 2, y + 2, bw * clamp(b.fuel / b.maxFuel, 0, 1), 2);
    if (o.isMe) {
      ctx.fillStyle = "#dafa38";
      ctx.beginPath();
      ctx.moveTo(x - 4, y - 30);
      ctx.lineTo(x + 4, y - 30);
      ctx.lineTo(x, y - 25);
      ctx.fill();
    }
    ctx.restore();
  }

  /* ---------------- Overlay helpers ---------------- */
  function bannerText(ctx, text, x, y, size, color, scale, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.globalAlpha = alpha;
    ctx.font = FONT_D(size);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = Math.max(3, size * 0.16);
    ctx.strokeStyle = "rgba(5,10,14,.92)";
    ctx.strokeText(text, 0, 0);
    ctx.shadowColor = color;
    ctx.shadowBlur = size * 0.35;
    ctx.fillStyle = color;
    ctx.fillText(text, 0, 0);
    ctx.restore();
  }
  function spotlight(ctx, x, y, a) {
    ctx.save();
    ctx.globalAlpha = a;
    const g = ctx.createRadialGradient(x, y, 40, x, y, 330);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,.72)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    glow(ctx, x, y, 90, "#ffe9a0", a * 0.55);
  }

  function drawPedestal(ctx, w, h, t, color) {
    const bg = ctx.createRadialGradient(w / 2, h / 2, 6, w / 2, h / 2, w * 0.7);
    bg.addColorStop(0, shade(color || "#4dd2ff", -0.55));
    bg.addColorStop(1, "#0b1217");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.translate(w / 2, h / 2 + 6);
    ctx.strokeStyle = "rgba(255,255,255,.14)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.42, w * 0.42 * 0.62, 0, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([6, 8]);
    ctx.lineDashOffset = -t * 14;
    ctx.beginPath();
    ctx.ellipse(0, 0, w * 0.34, w * 0.34 * 0.62, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
    glow(ctx, w / 2, h / 2 + 4, w * 0.5, color || "#4dd2ff", 0.18);
  }

  root.BBRender = {
    W,
    H,
    THEMES,
    CHASSIS,
    drawMachine,
    drawBot,
    drawBotHud,
    drawProjectile,
    drawArena,
    drawArenaTop,
    drawPedestal,
    bannerText,
    spotlight,
    glow,
    fx,
    shade,
    mix,
    rgba,
    hsl,
    FONT_D,
    FONT_M,
  };
})(window);
