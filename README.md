# 🤖 Battle Bots — Office LAN Game

Everyone builds a battle bot on a budget, then the bots fight it out in a
festive top-down arena while the whole room watches. Same LAN-lobby pattern as
Trash Dash: no database, just PHP + a JSON file. The server shares lobby state
and the battle seed; every browser simulates the fight identically in fixed
timesteps.

## Deploy to a Web Server

**Recommended:** a single PHP host on a trusted LAN or behind a VPN/access
gateway. This is a shared party game, not a public multi-tenant service.

> **Security:** pilot names are identities, not authenticated accounts. Anyone
> who submits the configured game master name can gain those controls, and a
> player can rejoin another pilot's name. HTTPS or a shared site password does
> not fix that. Do not expose this version to untrusted users. Public hosting
> needs real authentication and authorization before opening access.

### Requirements

| Requirement | Details |
| --- | --- |
| PHP | Use a currently supported PHP 8.2+ release. The source has been linted locally with PHP 8.2; validate your host with the checks below. |
| Web server | Apache with PHP enabled, or Nginx with PHP-FPM. Shared PHP hosting also works if you can set permissions and access restrictions. |
| Extensions | `mbstring` is required. GD with PNG support is required for custom icon uploads. JSON support is built into PHP 8. |
| Storage | Persistent local disk with working `flock()` file locks. PHP must be able to write to `data/` and `uploads/icons/`. |
| Browser | A current Chrome, Edge, Firefox or Safari with JavaScript, Canvas and local storage enabled. Audio may require a click/tap first. |
| Network | All players must reach the same server and application path. Use HTTPS for remote access. |

No database, Composer, npm build, WebSockets, scheduled job or background game
process is required. GitHub stores the source; **GitHub Pages cannot run PHP**.
Each installation has one shared lobby and leaderboard, not separate rooms.
Use separate installations for independent groups. Keep one application instance;
do not deploy to ephemeral/serverless storage or multiple independent replicas.

### Option A: XAMPP / Windows

1. Install XAMPP with a supported PHP version and start Apache.
2. Clone into the web root (or upload/extract the repository contents there):

  ```powershell
  git clone https://github.com/fraleyaustin/BotBattle.git C:\xampp\htdocs\BotBattle
  Set-Location C:\xampp\htdocs\BotBattle
  New-Item -ItemType Directory -Force data, uploads\icons | Out-Null
  & C:\xampp\php\php.exe -m
  ```

3. Confirm `mbstring` and `gd` are enabled in Apache's PHP configuration.
  In XAMPP this is normally `C:\xampp\php\php.ini`. Enable the corresponding
  extension entries if needed, then restart Apache. The CLI and web server
  can use different PHP configurations.
4. Give the Windows account running Apache **Modify** permission on `data`
  and `uploads\icons`, not on the entire source tree. Do not grant Everyone
  full control.
5. Apply the Apache access restrictions below, adapting paths to
  `C:/xampp/htdocs/BotBattle`. Restart Apache after validating its configuration.
6. Open `http://localhost/BotBattle/`. Other devices use
  `http://<server-lan-ip>/BotBattle/`, never their own `localhost`.
  Allow Apache through Windows Firewall only on the intended private network.

The clone command expects a new destination. If this repository is already in
that folder, skip cloning and follow the update instructions instead.

### Option B: Linux / Apache

Example for Debian/Ubuntu, installing under `/var/www/html/BotBattle`.
Run privileged commands as a server administrator; adapt package names and the
PHP worker account to your distribution. `www-data` is the example below.

```bash
sudo apt update
sudo apt install git apache2 php libapache2-mod-php php-mbstring php-gd
sudo git clone https://github.com/fraleyaustin/BotBattle.git /var/www/html/BotBattle
cd /var/www/html/BotBattle
sudo mkdir -p data uploads/icons
sudo chown -R www-data:www-data data uploads/icons
sudo chmod 750 data uploads/icons
php -v
php -m
```

Keep application source owned by your deployment account rather than the PHP
worker. The initial `sudo git clone` above creates root-owned source; use
administrator-run Git commands for updates, or deliberately transfer source
ownership to a dedicated deployment account. Existing runtime files also need
write permission for the PHP worker. Do not solve permission errors with
`chmod -R 777`.

Add the following to the site's Apache virtual host configuration. These are
**server configuration examples**, not rules already shipped by this repository.
For a domain-root deployment, replace the path with your chosen document root.

```apache
<Directory "/var/www/html/BotBattle">
   DirectoryIndex index.php
   Options -Indexes
   AllowOverride None
   Require all granted
</Directory>

<DirectoryMatch "^/var/www/html/BotBattle/(data|partials|tests|\.git)(/|$)">
   Require all denied
</DirectoryMatch>

<Directory "/var/www/html/BotBattle/uploads">
   Options -Indexes -ExecCGI
   <FilesMatch "(?i)\.(php[0-9]*|phtml|phar)$">
      Require all denied
   </FilesMatch>
</Directory>

<Directory "/var/www/html/BotBattle">
   <FilesMatch "^(config\.php|\.env.*|\.gitignore)$">
      Require all denied
   </FilesMatch>
</Directory>
```

```bash
sudo apache2ctl configtest
sudo systemctl reload apache2
```

Keep PHP execution enabled for the application's root PHP pages. The upload
restriction blocks direct requests to PHP files inside `uploads/`, including
its directory-guard files; uploaded PNGs must remain readable. Denying HTTP
access to configuration, data and partials does not prevent PHP from reading
them internally. Restrict the entire site to your trusted network or access
gateway, and configure a certificate/HTTPS before remote use.

### Nginx / PHP-FPM and Shared Hosting

For Nginx, install PHP-FPM, `mbstring` and GD, set `index index.php`, and pass
PHP scripts to the actual FPM socket/service for your installed PHP version.
No front-controller rewrite or special routing is required. With the project
under `/BotBattle/`, add these restrictions **before the generic PHP regex
location** in the appropriate server block:

```nginx
location = /BotBattle/data { return 403; }
location = /BotBattle/partials { return 403; }
location = /BotBattle/tests { return 403; }
location ~ ^/BotBattle/(data|partials|tests|\.git)(/|$) { return 403; }
location ~ ^/BotBattle/(config\.php|\.env[^/]*|\.gitignore)$ { return 403; }
location ~* ^/BotBattle/uploads/.*\.(php[0-9]*|phtml|phar)$ { return 403; }
```

For a domain-root installation, remove `/BotBattle` from those URL patterns.
Keep directory listing disabled (`autoindex off`), test with `nginx -t`, and
reload Nginx. These restrictions complement, rather than replace, your normal
PHP-FPM, TLS and access-control configuration.

On shared hosting, upload the source to a PHP-enabled folder, create the two
writable directories, and ask the provider how to enforce equivalent denials.
An Apache `.htaccess` solution works only when the host permits the required
overrides. Never assume that the repository's upload guard pages protect JSON
files or prevent script execution. Verify the denials over HTTP.

### Configure and Verify

1. Edit `config.php`: set `GAME_MASTER` to the host's pilot name and choose
  the budget/theme defaults in the configuration table below. Settings are
  PHP constants; this application does not load a `.env` file. Some lobby
  options persist in existing game state, so changing defaults may require
  changing the live controls or resetting the lobby between sessions.
2. For icon uploads, use `file_uploads = On`, `upload_max_filesize = 2M` or
  higher, and `post_max_size = 4M` or higher in the web PHP configuration.
  The application still limits each upload to 1,500,000 bytes and accepts PNG
  only. Keep `display_errors = Off` and `log_errors = On` on the deployed host.
3. Confirm these endpoints load from the final URL:

  ```text
  https://your-host.example/BotBattle/
  https://your-host.example/BotBattle/api.php?action=catalog
  https://your-host.example/BotBattle/api.php?action=state
  https://your-host.example/BotBattle/spectate.php
  https://your-host.example/BotBattle/hof.php
  ```

  The two API endpoints should return JSON with `"ok": true`. Exclude PHP
  pages and API requests from CDN/page caching; bypass cache for all API
  query strings and POSTs. Players must see the same fresh lobby state.
4. Join as the game master, add an AI bot, save a build, start a short match,
  and watch from a second browser/device. Leave the game master's Arena tab
  open through the result so it can report stats and advance tournaments.
  Upload a small PNG if icons will be used. This smoke test writes real game
  data, unlike the read-only regression suite.
5. Verify `/data/game.json`, `/data/stats.json`, `/.git/config`, `/partials/`,
  and `/config.php` under your installation prefix return **403 or 404**,
  never source or JSON content. Check `/tests/` is blocked after testing.

The repository intentionally excludes `data/`, uploaded icons, and generated
test results. A fresh clone starts without players or scores; PHP creates the
JSON files as needed. Pre-create the writable directories as shown above.
All game state stays on that host. Named loadouts and the remembered pilot
name stay in each browser; a different hostname, scheme or port has different
browser storage. Relative asset URLs support a domain root or a subfolder.

### Backups, Updates and Recovery

- Back up `data/`, `uploads/icons/`, and your customized `config.php` outside
  the public web root. Stop requests briefly or use a consistent snapshot so
  JSON files are not copied halfway through a write. Treat backups as private.
- For an update, wait until no match is running, back up, then run
  `git pull --ff-only` from the application directory as its deployment owner.
  Review upstream configuration changes and merge your settings deliberately;
  do not overwrite local edits or use a hard reset. Runtime data is ignored by
  Git and is not restored by cloning or pulling.
- Refresh open player and spectator tabs after an update so every client uses
  the same simulation code. Normal asset URLs include file modification times
  for cache busting; stale proxy caches still need purging/bypassing.
- To restore, stop requests, restore both JSON state files and uploaded icons
  from the backup, fix ownership, then reopen the site. Save current files
  before replacing or removing them.
- To start a new party, prefer the game master's clear/reset controls. For a
  manual fresh lobby, stop requests and move `data/game.json` to a private
  backup location. Leave `data/stats.json` intact to preserve the Hall of Fame.
  Archiving that file too resets scores. Never delete state during a match.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| PHP source downloads or appears as text | PHP is not configured for that site. Remove public access until the handler is fixed. |
| Blank page, HTTP 500 or non-JSON API response | Inspect Apache/Nginx and PHP error logs; check PHP version, syntax and `mbstring`. Do not expose diagnostics publicly. |
| Cannot join/save; data file cannot open | PHP needs write access to `data/`, its files and `uploads/icons/`. Check the actual FPM/Apache user and SELinux/AppArmor policy where applicable. |
| PNG upload fails | Check GD PNG support, PHP upload/post limits, temporary upload directory and destination permissions. App limit is 1,500,000 bytes. |
| Lobby seems frozen or players see different state | Disable API/CDN caching, check POST requests, use the same host/path, and refresh every client after updates. |
| Phones cannot connect | Use the server's LAN address, allow the web-server port on the private firewall, and check Wi-Fi client isolation. |
| No game master controls | Join with the configured name (case-insensitive). Changing the constant does not reassign existing saved player flags; clear/rejoin between sessions as needed. |
| No sound | Click/tap the page, unmute with the speaker control or M, and check browser autoplay rules. |
| Missing scores/tournament progress | Keep the game master's Arena client connected through the end; it reports the computed result. |
| 404 for tests or data | Expected when deployment denials are enabled. Run tests on a trusted staging copy, never make live data public. |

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
- Generated audit reports and downloaded raw results are local artifacts, not
  included in the repository. Run the lab to generate results for your version.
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
