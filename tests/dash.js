"use strict";
// Descriptive balance dashboard, sorted by format-normalized win ratio.
window.dash = function (lab, catalog) {
  const { battles, recs } = lab;
  const L = [];
  const f2 = (x) => (Number.isFinite(x) ? x.toFixed(2) : "-");
  const pct = (x) => (x * 100).toFixed(1) + "%";
  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
  const expOf = (r) => (r.fmt === "ffa" ? 1 / r.n : r.fmt === "teams" ? 1 / r.teamsN : 0.5);
  const winOf = (r) => r.fmt === "teams" ? r.teamWin : r.win;
  const human = recs.filter((r) => r.src !== "ai");
  // Pooled ratio: FFA + teams + duels (wins / expected wins), human builds only.
  const pool = human.filter((r) => r.fmt !== "mirror");
  const R0f = {};
  function ratios(rows, key, normalized = true) {
    const m = new Map();
    for (const r of rows) {
      const k = key(r);
      if (k == null) continue;
      if (!m.has(k)) m.set(k, { w: 0, e: 0, n: 0 });
      const o = m.get(k);
      const e = expOf(r) * (normalized ? R0f[r.fmt] : 1);
      o.w += winOf(r); o.e += e; o.n++;
    }
    return [...m.entries()].map(([k, o]) => ({ k, ...o, r: o.w / o.e })).sort((a, b) => b.r - a.r);
  }
  const line = (label, rows) => {
    const logs = rows.filter((a) => a.n >= 30).map((a) => Math.log(Math.max(0.05, a.r)));
    const sd = Math.sqrt(mean(logs.map((x) => (x - mean(logs)) ** 2)));
    L.push(`${label} [spread ${f2(sd)}]: ` + rows.map((a) => `${a.k} ${f2(a.r)} (n=${a.n}, wins=${a.w}, expected=${f2(a.e)})`).join(" | "));
  };
  for (const fmt of ["ffa", "teams", "duel"]) {
    const rows = pool.filter((r) => r.fmt === fmt);
    R0f[fmt] = rows.reduce((s, r) => s + winOf(r), 0) / rows.reduce((s, r) => s + expOf(r), 0);
  }
  L.push(`Ratios normalized per format to non-AI average; mirrors excluded. Raw non-AI ratios: ffa ${f2(R0f.ffa)} teams ${f2(R0f.teams)} duel ${f2(R0f.duel)}.`);
  L.push("Teams count all winning teammates, not only survivors. n = bot appearances; expected = format-adjusted wins. Descriptive associations, not isolated part effects or significance tests.");
  const B = (fmt) => battles.filter((b) => b.fmt === fmt);
  const mir = B("mirror");
  L.push(`len FFA ${mean(B("ffa").map((b) => b.endT)).toFixed(1)}s (max ${Math.max(...B("ffa").map((b) => b.endT)).toFixed(0)}) teams ${mean(B("teams").map((b) => b.endT)).toFixed(1)}s duel ${mean(B("duel").map((b) => b.endT)).toFixed(1)}s | timeouts ${battles.filter((b) => b.timeout).length} | mirror P0 ${mir.filter((b) => b.winner === "P0").length} P1 ${mir.filter((b) => b.winner === "P1").length} | burn KO ${battles.reduce((s, b) => s + b.kills.burn, 0)} credited ${battles.reduce((s, b) => s + (b.kills.burnCredited || 0), 0)} | idleStalemate ${battles.reduce((s, b) => s + b.idleStalemate, 0).toFixed(1)}s`);
  L.push(`Winning teammates without individual win credit: ${recs.filter((r) => r.fmt === "teams" && r.teamWin && !r.win).length}.`);
  L.push(`fuel: ran dry ${pct(mean(human.map((r) => (r.noFuel > 0 ? 1 : 0))))}, dry time ${pct(mean(human.map((r) => r.noFuel)))}, avg travel ${Math.round(mean(human.map((r) => r.travel)))}px`);
  const dodgeBy = (key) => {
    const m = new Map();
    for (const r of recs) {
      const k = key(r);
      if (!m.has(k)) m.set(k, [0, 0]);
      m.get(k)[0] += r.dodges || 0;
      m.get(k)[1] += r.shotsAt || 0;
    }
    return [...m.entries()].map(([k, [d, s]]) => `${k} ${pct(d / Math.max(1, s))}`).join(" | ");
  };
  L.push(`dodges: ${pct(battles.reduce((s, b) => s + (b.dodges || 0), 0) / Math.max(1, battles.reduce((s, b) => s + (b.shells || 0), 0)))} of shells | by chassis: ${dodgeBy((r) => r.chassis)}`);
  for (const slot of ["chassis", "armor", "weapon", "gadget"]) line(slot, ratios(pool, (r) => r[slot]));
  line("style", ratios(pool, (r) => r.style));
  line("target", ratios(pool, (r) => r.targeting));
  line("rng x style", ratios(pool, (r) => (r.ranged ? "R/" : "M/") + r.style));
  line("ranged", ratios(pool, (r) => (r.ranged ? "ranged" : "melee")));
  for (const fmt of ["ffa", "teams", "duel"]) line("ranged " + fmt, ratios(pool.filter((r) => r.fmt === fmt), (r) => (r.ranged ? "ranged" : "melee")));
  line("weapon FFA", ratios(pool.filter((r) => r.fmt === "ffa"), (r) => r.weapon));
  line("weapon duel", ratios(pool.filter((r) => r.fmt === "duel"), (r) => r.weapon));
  line("preset", ratios(pool, (r) => r.preset));
  line("AI (FFA, raw)", ratios(recs.filter((r) => r.fmt === "ffa" && r.src === "ai"), (r) => r.aiTier, false));
  line("cloak", ratios(pool.filter((r) => r.gadget === "cloak"), (r) => (r.range > 110 ? "cloak+far" : "cloak+near")));
  line("spend", ratios(pool, (r) => (r.cost < 700 ? "<700" : r.cost < 900 ? "700-899" : "900+")));
  line("tuning", ratios(pool, (r) => (r.tuneCost === 0 ? "0" : r.tuneCost < 200 ? "1-199" : r.tuneCost < 400 ? "200-399" : "400+")));
  const slotRows = ratios(recs.filter((r) => r.fmt === "ffa"), (r) => r.spawnIdx, false).sort((a, b) => a.k - b.k);
  L.push("FFA slot: " + slotRows.map((a) => `${a.k}:${f2(a.r)} (n=${a.n}, wins=${a.w}, expected=${f2(a.e)})`).join(" | "));
  return L.join("\n");
};
