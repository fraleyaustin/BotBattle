# 🤖 Battle Bots — Office LAN Game

Everyone builds a battle bot on a budget, then the bots fight it out in a
festive top-down arena while the whole room watches. Same LAN-lobby pattern as
Trash Dash: no database, just PHP + a JSON file. The server shares lobby state
and the battle seed; every browser simulates the fight identically in fixed
timesteps.

## Quick start (party night)

1. Start **Apache** in the XAMPP Control Panel. `BotBattle` lives in `C:\xampp\htdocs\`.
2. Put the **big screen** (projector/TV) on `http://<host-ip>/BotBattle/spectate.php`.
   Press **F** for fullscreen, **M** to mute.
3. Everyone else opens `http://<host-ip>/BotBattle`, types a name and lands in
   their **Garage** to build a bot (phones work great).
4. **Austin** (the game master, set in `config.php`) opens the same link, joins
   normally and gets the **Game master** controls: the lock-in countdown in the
   Garage, and mode, arena, length, bots and start in the Arena.
5. Press **⏱ Start 2:00 countdown** so everyone knows they have two minutes to
   lock in. When it hits zero, armed bots are locked in automatically.
6. Press **⚔️ START BATTLE**. A synced 3-2-1-FIGHT countdown starts on every screen.

## What's in it

**Look and feel**
- Holiday theme with snowfall, string lights and a festive logo
  (`THEME = 'classic'` in `config.php` restores the original industrial look).
- Four arena skins: Winter Workshop, Proving Ground, Neon Grid and Foundry.
  Skins are cosmetic only; they never change collisions or balance.
- Fully redrawn bots, weapons, projectiles, muzzle flashes, explosions, damage
  numbers, shield pops, screen shake, a winner finale and confetti.
- Synthesized sound effects, countdown beeps and a winner fanfare (Web Audio, no
  files). Toggle with the speaker button or **M**.
- Responsive layouts for desktop, tablet, phone and the big screen, with
  reduced-motion support. HiDPI canvases stay crisp.

**Garage** (`garage.php`, a pre-lobby that is separate from the arena)
- Everyone joins here. Building never competes with the arena for screen space,
  and nobody has to watch the fight while tinkering.
- A showroom with a live bot preview and stat bars, a shop with tabs for Starters,
  Frame, Armor, Weapon, Gadget, Tune, Tactics and Look, and a budget meter.
- A **Ready room** list shows who is Building and who is Ready, so you can see
  who the room is waiting on.
- 10 one-click **Starter** builds (all affordable), **Surprise me**, and **My loadouts**
  (named builds saved in this browser, up to 12).
- Free cosmetics: paint, finish, hat, trail, emblem and your own uploaded icon.
- Clear toasts, "Saved ✓" feedback and a Lock in / Unlock to edit flow.
- **Test Drive** (below the preview) opens a private 30-second practice arena.
  Choose a stationary, unarmed 1,000-hull dummy or an affordable Starter bot.
  Test the current on-screen build, including unsaved edits, without changing
  the build, lobby settings, readiness or Hall of Fame. Armed, within-budget
  builds can practice even while locked in.
  - Pause/resume, stop early, run again, or watch at 2x speed. Switching tabs
    pauses practice until you resume. Escape / **Back to build** exits.
  - See hull damage dealt/taken, landed hits per attack, survival, remaining
    hull and fuel. Burn counts as damage, not another hit; shields do not count
    as hull damage, and shots still in flight have not landed.
  - Runs use the same seed for repeatable comparisons. A single matchup is
    feedback, not a balance rating.
  - The lobby countdown keeps running, with a pinned timer or connection warning.
    A real battle starting still takes you to the Arena immediately.
- **Clear build** (beside the budget) confirms before resetting to a free bare
  frame with no armor, weapon, gadget or tuning. Hats, trails and emblems are
  removed; paint, pilot icon and saved loadouts stay. It saves automatically and
  is unavailable while locked in. Equip a weapon before locking in or starting;
  the countdown leaves unfinished, unarmed frames unlocked.
- When the battle starts the Garage sends everyone to the Arena. When the results
  are done, pilots are sent back to the Garage; the game master stays on the
  Arena page, which has the start button and settings.

**Lock-in countdown** (game master)
- **Start 2:00** begins a synced countdown. Every Garage, Arena and spectator
  screen shows a banner with the time left (calm, then amber under a minute, then
  red under 15 seconds), plus a ding when it starts, ticks near the end and a
  buzzer at zero. The big screen shows a huge timer in the arena.
- Pick 1:00, 2:00 (the default), 3:00 or 5:00, then press **Start**. While it
  runs, **+30s** / **+1:00** extend it and **Cancel timer** clears it. Once it
  has expired, **Reopen +30s** gives stragglers a bit more time and **Dismiss**
  hides the banner.
- **Auto-lock at 0:00** (on by default, a toggle) locks unfinished pilots'
  current builds when the timer ends, provided they have a weapon equipped.
  Bare frames stay unlocked so their pilots can finish building.
- With the timer expired, pilots are **frozen**: they can't unlock again until
  the game master extends, cancels or starts the battle.
- The countdown is cleared when a battle starts or the lobby is reset.

**Game modes** (the game master picks them live)
- **Free-for-all**, **Teams** (Reindeer, Elves, Snowmen, Gingerbread, with auto
  balancing) and **Tournament** (bracket of 1v1 matches).
- Battle length of 60 / 90 / 120 / 180 seconds, and the arena skin.
- AI filler bots in four strengths (easy → insane, each clearly tougher than the
  last), plus kick and clear controls.
- A "not everyone is ready" confirmation before starting.

**Everyone's in on it**
- Live pilot board with ready / building / away states.
- One-tap taunts (a fixed friendly list) and emoji reactions floating over the arena.
- Results screen with podium, stats and a Hall of Fame (`hof.php`).
- Pilots who join late catch up to the live fight instead of missing it.

**Smarter bots**
- Bots commit to a target and only switch for a clearly better one, instead of
  flip-flopping between two enemies.
- Movement is continuous: melee bots close in, ranged bots hold a sensible
  distance and strafe, and nobody runs off to a corner.
- Retreating is brief and reserved for hurt healers. Stalled duels automatically
  turn up the aggression, so fights always finish.

**Combat rules** (see *Battle Lab* below for measured results)
- Spawn spots are spread evenly around the arena with a little seeded jitter, and
  who gets which spot is shuffled every battle. Joining first or last no longer
  matters.
- Who acts first is rotated every tick, and exact ties (a same-frame double KO)
  go to more damage dealt, then more KOs, then a fair coin flip. Roster order
  never decides a fight.
- **Scrap Salvage**: a melee bot that scores a KO patches itself up by 50 HP, so
  brawlers can survive a free-for-all.
- **Stealth Field**: firing reveals you until you've reloaded. A ranged shot fired
  from full stealth makes the victim turn and fight you, so a cloaked sniper can't
  farm kills from total obscurity.
- **Long Shot** targeting picks the most distant enemy within weapon range, and
  closes on the nearest when nothing is in range.
- Fire burn KOs count for the bot that lit the fire. Rockets and shells turn
  gradually, so quick bots can dodge them. Driving burns fuel; a dry tank slows a
  bot to a crawl.

## How it plays

1. **Build in the Garage** — spend your credits on a bot:
   - **Chassis** (7): Feather (free) · Scout (100c) · Skirmisher (150c) · Utility (200c) · Gunner (250c) · Siege (420c) · Juggernaut (620c)
   - **Armor** (8): Bare Metal · Kevlar Wrap · Scrap Mesh · Ablative Plates · Steel Plating · Reactive Armor · Fortress Hull · Aegis Plating
   - **Weapon** (13, plus an empty mount while building), from Arc Zapper and Flame Jet to Railgun, Siege Mortar, Siphon Beam,
     Chainsaw, Pulse Cannon, Snowball Cannon and Candy Cane Lance
   - **Gadget** (13 plus None): Battery, Turbo, Shield Cell, Fuel Tank, Repair Drone, Overdrive,
     Scanner, Stealth Field, Capacitor, Ram Plate, Nitro, Recharger, Execution Core
   - **Combat style** and **target priority** (Nearest, Finish Off, Threat Hunter, Long Shot)
   - **Fine tuning**: spend leftover credits on HP, speed, damage and reload
   - Leftover credits top off your fuel tank, so nothing is wasted.
2. **Lock in** when you're happy. The server enforces the budget.
3. The game master starts the battle. Bots fight automatically; last bot standing
   (or the most hull when time runs out) wins 🏆.

## Configuration

`config.php`:

| Setting           | Default     | Meaning                                                   |
| ----------------- | ----------- | --------------------------------------------------------- |
| `GAME_MASTER`     | `Austin`    | Name that gets the game master controls                   |
| `BUDGET`          | `1000`      | Credits each player spends on their bot                   |
| `THEME`           | `holiday`   | `holiday` or `classic`                                    |
| `COUNTDOWN`       | `4`         | Seconds of synced countdown before every battle           |
| `BATTLE_DURATION` | `90`        | Default battle length in seconds (must be in `DURATIONS`) |
| `DURATIONS`       | 60/90/120/180 | Battle lengths the game master can pick                 |
| `DEFAULT_ARENA`   | `winter`    | Starting arena skin                                       |
| `ARENAS`          | 4 skins     | Arena names and descriptions                              |
| `COSMETICS`       | —           | Finishes, hats, trails and emblems                        |
| `TEAMS`           | 4 teams     | Team names and colors                                     |
| `TAUNTS`          | 10 lines    | The only taunts the server accepts                        |
| `BASE_FUEL`       | `500`       | Movement energy before bots stall                         |
| `LOCK_TIMER_DEFAULT` | `120`    | Seconds on the lock-in countdown button (2 minutes)       |
| `LOCK_TIMER_MIN` / `MAX` | `15` / `900` | Server limits for a countdown's length            |

Part names, costs and stats are in the `PARTS` array. New weapons, armor and
gadgets show up in the shop automatically, but a brand-new weapon also needs its
behavior in `assets/sim.js` and artwork in `assets/render.js`.

## Project map

| File                      | Role                                                      |
| ------------------------- | --------------------------------------------------------- |
| `index.php`               | Join page                                                 |
| `garage.php`              | Pre-lobby Garage: build, lock in, ready room, timer       |
| `game.php`                | Arena view: lobby, battle, results                        |
| `spectate.php`            | Big-screen view (no controls)                             |
| `hof.php`                 | Hall of Fame leaderboard                                  |
| `api.php`, `config.php`   | Server: JSON state, validation, catalog                   |
| `assets/sim.js`           | Deterministic combat simulation (shared by every screen)  |
| `assets/render.js`        | All drawing: bots, arenas, particles and effects          |
| `assets/audio.js`         | Synthesized sound                                         |
| `assets/arena.js`         | Polling, countdown, battle orchestration, HUD             |
| `assets/garage.js`        | Garage page orchestration and redirects                   |
| `assets/workshop.js`      | Part shop, tuning, loadouts and cosmetics                 |
| `assets/testdrive.js`     | Private Garage practice, rendering and feedback          |
| `assets/locktimer.js`     | Lock-in countdown banner, cues and game master controls   |
| `assets/board.js`         | Pilot board, game master panel, tournament bracket        |
| `assets/kit.js`, `app.js` | Shared UI helpers and the join flow                       |
| `assets/bb.css`           | All styling                                               |
| `tests/friday.html`       | Regression tests                                          |
| `tests/lab.html`          | Battle Lab: mass-simulated balance and bug report         |

## Tests

Open `http://<host-ip>/BotBattle/tests/friday.html`. The title reads
**PASS 30 Friday Tests** when everything is healthy. The checks cover equipment
rules, targeting, cloak and team exclusions, healing, splash, recharge, execute
thresholds, 500 random builds, loadout validation, seeded reproducibility, and
that graphics, particles, sound hooks, quiet fast-forward and cosmetics never
change combat results. They also cover the bot AI: committed targets, no
flip-flopping in a brawl, brief retreats, and duels that always finish. Fairness
checks cover spawn spots, join order, mirror duels, Scrap Salvage, burn-KO credit
and stealth ambushes. Lab checks cover weapon classification and team-win
accounting, and empty weapon mounts. Test Drive checks cover draft validation,
snapshot isolation, dummy behavior, metrics, repeatability, real-simulation
parity and stopping/restarting. The suite does not change lobby state or player stats.

### Battle Lab (balance check)

Open `http://<host-ip>/BotBattle/tests/lab.html?n=1000` to run 1,000 seeded
battles (free-for-alls of 4–12 bots, teams, duels and mirror duels) through the
real simulation in a few seconds. It prints invariant anomalies (should be 0) and
a balance dashboard. The dashboard shows win ratios per chassis, armor, weapon,
gadget, style, target priority, preset and AI tier, plus timeouts, fuel use,
dodges, burn-KO credit and spawn-slot results. Each ratio includes its sample
count, wins and expected wins. For non-AI builds, 1.00 is the sampled non-AI
average after adjusting for format and player/team count, not proof that a part
is balanced. AI and spawn-slot ratios use the unadjusted equal-chance baseline.
Team balance counts every member of the winning team; individual win credit
from the game is retained separately. Mirror duels are excluded from part ratios.

- **Download results (JSON)** retains every battle seed and roster, the catalog,
  per-bot measurements, anomalies and the printed dashboard.
- The [recorded 1,000-battle audit](tests/results/battle-lab-20261211.md) includes
  findings, limitations and links to its raw data.
- Default sample: 500 free-for-alls, 200 team battles, 250 duels and 50 mirror
  duels at the configured default duration. `&seed=777` runs a different sample.
  Generated builds are not controlled single-part comparisons; teammates and
  opponents are correlated. Treat ratios as screening signals, not significance
  tests. Use matched-budget, paired-seed follow-ups before changing balance.
- What-if testing: put `window.labPatch = { weapon: { hammer: { dmg: 30 } } }` in
  `tests/<name>.js` and open `lab.html?patch=<name>`. The override applies to
  that run only; `config.php` is untouched.
- The lab never touches the lobby or player stats.

PHP syntax check from the project directory:

```powershell
& C:\xampp\php\php.exe -l config.php
& C:\xampp\php\php.exe -l api.php
```

## Notes

- The battle is simulated **identically on every screen** from the shared seed
  and the roster frozen at start, so no heavy server loop is needed. Graphics and
  sound never touch the simulation's random numbers.
- A pilot not seen for 25 seconds shows as 💤 Away.
- To wipe all players, delete `data/game.json` (leaderboard stats live in `data/stats.json`).
