<?php

declare(strict_types=1);

require __DIR__ . '/config.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate');

const DATA_DIR  = __DIR__ . '/data';
const DATA_FILE = DATA_DIR . '/game.json';
const STATS_FILE = DATA_DIR . '/stats.json';
const ICON_DIR  = __DIR__ . '/uploads/icons';
const MAX_ICON_BYTES = 1_500_000; // 1.5MB
const ICON_SIZE = 128; // uploaded art is normalized to this square size

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function fail(string $msg): void
{
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => $msg]);
    exit;
}

function defaultState(): array
{
    return [
        'state'     => 'lobby',   // lobby | battling | finished
        'seed'      => 1,
        'duration'  => BATTLE_DURATION,
        'arena'     => DEFAULT_ARENA,
        'startedAt' => 0.0,       // server microtime when the fight begins (after the countdown), so all clients sync to the same clock
        'roster'    => [],        // names fighting in the current battle, frozen at start
        'players'   => [],        // name => build, locked, lastSeen
        'taunts'    => [],
        'reactions' => [],
        'mode'      => 'ffa',     // ffa | teams | tournament
        'teams'     => [],        // name => team number, only meaningful in 'teams' mode
        'bracket'   => null,      // ['rounds' => [...]], only meaningful in 'tournament' mode
        'lockTimer' => null,      // GM's lock-in countdown: ['endsAt' => microtime, 'seconds' => int, 'autoLock' => bool, 'applied' => bool]
    ];
}

/** Lock-shared read of the state file. Used by the hot polling path so it never rewrites the file. */
function readState(): array
{
    $raw = '';
    if (is_file(DATA_FILE)) {
        $fp = fopen(DATA_FILE, 'rb');
        if ($fp !== false) {
            flock($fp, LOCK_SH);
            $raw = (string)stream_get_contents($fp);
            flock($fp, LOCK_UN);
            fclose($fp);
        }
    }
    $state = json_decode($raw, true);
    return array_merge(defaultState(), is_array($state) ? $state : []);
}

/** Opens the state file with an exclusive lock, runs $fn(&$state), writes back atomically. */
function mutateState(callable $fn): array
{
    if (!is_dir(DATA_DIR)) {
        mkdir(DATA_DIR, 0777, true);
    }
    $fp = fopen(DATA_FILE, 'c+');
    if ($fp === false) {
        fail('Server cannot open the data file.');
    }
    flock($fp, LOCK_EX);
    $raw = stream_get_contents($fp);
    $state = json_decode(is_string($raw) ? $raw : '', true);
    if (!is_array($state)) {
        $state = defaultState();
    }
    $state = array_merge(defaultState(), $state);

    $fn($state);

    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode($state));
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);
    return $state;
}

function defaultStats(): array
{
    return ['players' => []]; // name => battles, wins, losses, kills
}

/** Same atomic read/mutate/write pattern as mutateState(), for the separate win/loss ledger. */
function mutateStats(callable $fn): array
{
    if (!is_dir(DATA_DIR)) {
        mkdir(DATA_DIR, 0777, true);
    }
    $fp = fopen(STATS_FILE, 'c+');
    if ($fp === false) {
        fail('Server cannot open the stats file.');
    }
    flock($fp, LOCK_EX);
    $raw = stream_get_contents($fp);
    $stats = json_decode(is_string($raw) ? $raw : '', true);
    if (!is_array($stats)) {
        $stats = defaultStats();
    }
    $stats = array_merge(defaultStats(), $stats);

    $fn($stats);

    ftruncate($fp, 0);
    rewind($fp);
    fwrite($fp, json_encode($stats));
    fflush($fp);
    flock($fp, LOCK_UN);
    fclose($fp);
    return $stats;
}

function cleanName(string $name): string
{
    $name = trim((string)(preg_replace('/[^\p{L}\p{N} \-_\.!]/u', '', $name) ?? ''));
    if (mb_strlen($name) > 16) {
        $name = mb_substr($name, 0, 16);
    }
    return $name;
}

function findPlayer(array $s, string $name): ?string
{
    foreach ($s['players'] as $n => $_) {
        if (strcasecmp((string)$n, $name) === 0) {
            return (string)$n;
        }
    }
    return null;
}

/** Look up a part in the catalog by slot + id. */
function findPart(string $slot, string $id): ?array
{
    foreach (PARTS[$slot] ?? [] as $p) {
        if ($p['id'] === $id) {
            return $p;
        }
    }
    return null;
}

/** Total cost of a build. */
function buildCost(array $build): int
{
    $total = 0;
    foreach (['chassis', 'armor', 'weapon', 'gadget'] as $slot) {
        $p = findPart($slot, (string)($build[$slot] ?? ''));
        if ($p) {
            $total += (int)$p['cost'];
        }
    }
    return $total;
}

/** Total cost of a fine-tuning point allocation. */
function tuningCost(array $tune): int
{
    $total = 0;
    foreach (TUNE_DEFS as $key => $def) {
        $points = max(0, min((int)$def['max'], (int)($tune[$key] ?? 0)));
        $total += $points * (int)$def['unitCost'];
    }
    return $total;
}

/** Pairs names into a single-elimination round, best-vs-worst (standard tournament seeding).
 *  $names must already be ordered strongest-first; ties/no history were randomized by the caller. */
function bracketFirstRound(array $names): array
{
    $round = [];
    $i = 0;
    $j = count($names) - 1;
    while ($i <= $j) {
        if ($i === $j) {
            $round[] = ['a' => $names[$i], 'b' => null, 'winner' => $names[$i]];
        } else {
            $round[] = ['a' => $names[$i], 'b' => $names[$j], 'winner' => null];
        }
        $i++;
        $j--;
    }
    return $round;
}

/** Win rate used to seed the bracket; unranked players (or no history) count as 0. */
function statWinRate(array $stats, string $name): float
{
    $st = $stats['players'][$name] ?? null;
    if (!$st || empty($st['battles'])) {
        return 0.0;
    }
    return $st['wins'] / $st['battles'];
}

/** Once every match in the last round has a winner, builds the next round (cascading through byes). */
function bracketMaybeAdvance(array &$rounds): void
{
    $last = $rounds[count($rounds) - 1];
    foreach ($last as $m) {
        if ($m['winner'] === null) {
            return;
        }
    }
    if (count($last) <= 1) {
        return; // tournament is complete
    }
    $winners = array_map(static fn($m) => $m['winner'], $last);
    $next = [];
    for ($i = 0; $i < count($winners); $i += 2) {
        if ($i + 1 < count($winners)) {
            $next[] = ['a' => $winners[$i], 'b' => $winners[$i + 1], 'winner' => null];
        } else {
            $next[] = ['a' => $winners[$i], 'b' => null, 'winner' => $winners[$i]];
        }
    }
    $rounds[] = $next;
    bracketMaybeAdvance($rounds);
}

/** The next undecided match, or null if the whole bracket is finished. */
function bracketCurrentMatch(array $rounds): ?array
{
    $last = $rounds[count($rounds) - 1];
    foreach ($last as $i => $m) {
        if ($m['winner'] === null) {
            return ['round' => count($rounds) - 1, 'index' => $i, 'a' => $m['a'], 'b' => $m['b']];
        }
    }
    return null;
}

function bracketChampion(array $rounds): ?string
{
    $last = $rounds[count($rounds) - 1];
    if (count($last) === 1 && $last[0]['winner'] !== null) {
        return $last[0]['winner'];
    }
    return null;
}

/** If the removed player was one half of the live tournament match, auto-forfeit them to their opponent. */
function bracketForfeit(array &$s, string $removedKey): void
{
    if (($s['mode'] ?? 'ffa') !== 'tournament' || empty($s['bracket']['rounds'])) {
        return;
    }
    $rounds = $s['bracket']['rounds'];
    $match  = bracketCurrentMatch($rounds);
    if ($match === null) {
        return;
    }
    $other = null;
    if ($match['a'] !== null && strcasecmp($match['a'], $removedKey) === 0) {
        $other = $match['b'];
    } elseif ($match['b'] !== null && strcasecmp($match['b'], $removedKey) === 0) {
        $other = $match['a'];
    } else {
        return; // removed player isn't part of the live match
    }
    if ($other === null) {
        return; // nothing to forfeit to
    }
    $rounds[$match['round']][$match['index']]['winner'] = $other;
    bracketMaybeAdvance($rounds);
    $s['bracket']['rounds'] = $rounds;
    if ($s['state'] === 'battling') {
        $s['state'] = 'lobby';
    }
}

function publicState(array $s): array
{
    $players = [];
    foreach ($s['players'] as $name => $p) {
        $players[] = [
            'name'     => (string)$name,
            'build'    => $p['build'],
            'locked'   => (bool)$p['locked'],
            'isGM'     => (bool)$p['isGM'],
            'isBot'    => (bool)($p['isBot'] ?? false),
            'lastSeen' => (float)($p['lastSeen'] ?? 0),
            'team'     => (int)($s['teams'][$name] ?? 0),
        ];
    }
    $bracket = null;
    if (is_array($s['bracket'] ?? null) && !empty($s['bracket']['rounds'])) {
        $rounds = $s['bracket']['rounds'];
        $bracket = [
            'rounds'   => $rounds,
            'current'  => bracketCurrentMatch($rounds),
            'champion' => bracketChampion($rounds),
        ];
    }
    $now = microtime(true);
    return [
        'ok'        => true,
        'state'     => $s['state'],
        'seed'      => (int)$s['seed'],
        'duration'  => (int)$s['duration'],
        'arena'     => array_key_exists((string)($s['arena'] ?? ''), ARENAS) ? (string)$s['arena'] : DEFAULT_ARENA,
        'countdown' => COUNTDOWN,
        'startedAt' => (float)($s['startedAt'] ?? 0),
        'now'       => $now,
        'lockTimer' => lockTimerPublic($s, $now),
        'roster'    => $s['state'] === 'battling' ? array_values(array_map('strval', $s['roster'] ?? [])) : [],
        'players'   => $players,
        'budget'    => BUDGET,
        'taunts'    => array_values($s['taunts'] ?? []),
        'reactions' => array_values($s['reactions'] ?? []),
        'mode'      => (string)($s['mode'] ?? 'ffa'),
        'bracket'   => $bracket,
    ];
}

/** Validates the free cosmetic choices against COSMETICS; anything unknown falls back to the plain default. */
function cleanCosmetic(array $src): array
{
    $out = [];
    foreach (COSMETICS as $slot => $options) {
        $id = (string)($src[$slot] ?? '');
        $out[$slot] = array_key_exists($id, $options) ? $id : (string)array_key_first($options);
    }
    return $out;
}

/** Credits a player's saved build has spent (parts + tuning). */
function playerSpend(array $p): int
{
    $b = $p['build'] ?? [];
    return buildCost($b) + tuningCost((array)($b['tune'] ?? []));
}

// ---------------------------------------------------------------------------
// Lock-in timer: the GM gives everyone N seconds to finish building. When it
// runs out, pilots who haven't locked in are locked automatically (if enabled)
// and can't unlock again until the GM extends, cancels or starts the battle.
// ---------------------------------------------------------------------------

function lockTimerDue(array $s): bool
{
    $t = $s['lockTimer'] ?? null;
    return is_array($t) && empty($t['applied']) && microtime(true) >= (float)$t['endsAt'];
}

/** Marks the timer finished and, if requested, locks eligible armed pilots. Idempotent. */
function lockTimerApply(array &$s): void
{
    if (!lockTimerDue($s)) {
        return;
    }
    if (!empty($s['lockTimer']['autoLock']) && $s['state'] === 'lobby') {
        foreach ($s['players'] as &$p) {
            if (empty($p['locked']) && empty($p['isBot']) && ($p['build']['weapon'] ?? '') !== 'none' && buildCost($p['build']) + tuningCost((array)($p['build']['tune'] ?? [])) <= BUDGET) {
                $p['locked'] = true;
            }
        }
        unset($p);
    }
    $s['lockTimer']['applied'] = true;
}

/** True once an auto-locking timer has run out: ordinary pilots can't unlock until the GM reopens the garage. */
function lockTimerFrozen(array $s): bool
{
    $t = $s['lockTimer'] ?? null;
    return is_array($t) && !empty($t['applied']) && !empty($t['autoLock']);
}

function lockTimerPublic(array $s, float $now): ?array
{
    $t = $s['lockTimer'] ?? null;
    if (!is_array($t)) {
        return null;
    }
    $left = (float)$t['endsAt'] - $now;
    return [
        'total'     => (int)$t['seconds'],
        'remaining' => round(max(0.0, $left), 2),
        'expired'   => $left <= 0,
        'autoLock'  => !empty($t['autoLock']),
        'frozen'    => lockTimerFrozen($s),
    ];
}

function requireGM(array $s, string $name, string $what): void
{
    $key = findPlayer($s, $name);
    if ($key === null || !$s['players'][$key]['isGM']) {
        fail("Only the game master can $what.");
    }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

$action = (string)($_GET['action'] ?? '');

switch ($action) {

    case 'join': {
            $requested = cleanName((string)($_POST['name'] ?? ''));
            if ($requested === '') {
                fail('Please enter a name.');
            }
            $final = '';
            $state = mutateState(function (array &$s) use ($requested, &$final): void {
                $existing = findPlayer($s, $requested);
                if ($existing !== null) {
                    $final = $existing;
                    $s['players'][$existing]['lastSeen'] = microtime(true);
                    return;
                }
                $final = $requested;
                $festive = ['santa', 'antlers', 'elf', 'party', 'bow'];
                $s['players'][$final] = [
                    'build'    => [
                        'chassis' => 'light', 'armor' => 'none', 'weapon' => 'spinner', 'gadget' => 'none',
                        'style' => 'balanced', 'color' => null,
                        'cosmetic' => cleanCosmetic(['hat' => $festive[array_rand($festive)]]),
                    ],
                    'locked'   => false,
                    'isGM'     => strcasecmp($final, GAME_MASTER) === 0,
                    'lastSeen' => microtime(true),
                ];
            });
            $p = $state['players'][$final];
            echo json_encode([
                'ok'    => true,
                'name'  => $final,
                'isGM'  => (bool)$p['isGM'],
                'state' => $state['state'],
            ]);
            break;
        }

    case 'catalog': {
            $botTypes = [];
            foreach (BOT_TYPES as $id => $b) {
                $botTypes[$id] = ['label' => $b['label'], 'desc' => $b['desc'], 'build' => $b['build'], 'skill' => $b['skill']];
            }
            echo json_encode([
                'ok' => true, 'parts' => PARTS, 'styles' => STYLES, 'targeting' => TARGETING, 'tune' => TUNE_DEFS, 'budget' => BUDGET,
                'theme' => THEME, 'countdown' => COUNTDOWN, 'durations' => DURATIONS, 'defaultDuration' => BATTLE_DURATION,
                'lockTimer' => ['default' => LOCK_TIMER_DEFAULT, 'min' => LOCK_TIMER_MIN, 'max' => LOCK_TIMER_MAX],
                'arenas' => ARENAS, 'cosmetics' => COSMETICS, 'teams' => TEAMS, 'taunts' => TAUNTS,
                'reactions' => REACTIONS, 'botTypes' => $botTypes,
            ]);
            break;
        }

    case 'state': {
            // Polling is the hottest path, so it reads under a shared lock and
            // only rewrites the file when the heartbeat is actually stale.
            $name  = cleanName((string)($_POST['name'] ?? $_GET['name'] ?? ''));
            $state = readState();
            if (lockTimerDue($state)) {
                $state = mutateState(function (array &$s): void {
                    lockTimerApply($s);
                });
            }
            if ($name !== '') {
                $key = findPlayer($state, $name);
                if ($key !== null && microtime(true) - (float)($state['players'][$key]['lastSeen'] ?? 0) > 3.0) {
                    $state = mutateState(function (array &$s) use ($key): void {
                        if (isset($s['players'][$key])) {
                            $s['players'][$key]['lastSeen'] = microtime(true);
                        }
                    });
                }
            }
            echo json_encode(publicState($state));
            break;
        }

    case 'build': {
            $name  = cleanName((string)($_POST['name'] ?? ''));
            $build = [
                'chassis' => (string)($_POST['chassis'] ?? 'light'),
                'armor'   => (string)($_POST['armor'] ?? 'none'),
                'weapon'  => (string)($_POST['weapon'] ?? 'spinner'),
                'gadget'  => (string)($_POST['gadget'] ?? 'none'),
            ];
            $style = (string)($_POST['style'] ?? 'balanced');
            $targeting = (string)($_POST['targeting'] ?? 'nearest');
            if (!array_key_exists($targeting, TARGETING)) {
                $targeting = 'nearest';
            }
            if (!array_key_exists($style, STYLES)) {
                $style = 'balanced';
            }
            $color = (string)($_POST['color'] ?? '');
            if (!preg_match('/^#[0-9a-fA-F]{6}$/', $color)) {
                $color = null;
            }
            $tune = [];
            foreach (TUNE_DEFS as $key => $def) {
                $tune[$key] = max(0, min((int)$def['max'], (int)($_POST['tune_' . $key] ?? 0)));
            }
            $cosmetic = cleanCosmetic([
                'finish' => $_POST['finish'] ?? '',
                'hat'    => $_POST['hat'] ?? '',
                'trail'  => $_POST['trail'] ?? '',
                'emblem' => $_POST['emblem'] ?? '',
            ]);
            $state = mutateState(function (array &$s) use ($name, $build, $style, $targeting, $color, $tune, $cosmetic): void {
                $key = findPlayer($s, $name);
                if ($key === null) {
                    fail('Join first.');
                }
                if ($s['state'] === 'battling') {
                    fail('Battle already started — builds are locked.');
                }
                if (!empty($s['players'][$key]['locked'])) {
                    fail('Your bot is locked in — unlock it to make changes.');
                }
                // Validate every part exists and the total is within budget.
                foreach ($build as $slot => $id) {
                    if (!findPart($slot, $id)) {
                        fail("Unknown part in slot $slot.");
                    }
                }
                if (buildCost($build) + tuningCost($tune) > BUDGET) {
                    fail('That build is over budget.');
                }
                $build['style'] = $style;
                $build['targeting'] = $targeting;
                $build['color'] = $color;
                $build['tune']  = $tune;
                $build['cosmetic'] = $cosmetic;
                // Custom icon is set via its own action — don't let a build
                // save wipe it out.
                $build['icon'] = $s['players'][$key]['build']['icon'] ?? null;
                $s['players'][$key]['build']    = $build;
                $s['players'][$key]['lastSeen'] = microtime(true);
            });
            echo json_encode(['ok' => true, 'cost' => buildCost($build) + tuningCost($tune)]);
            break;
        }

    case 'icon': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            if ($name === '') {
                fail('Join first.');
            }
            if ((string)($_POST['clear'] ?? '') === '1') {
                mutateState(function (array &$s) use ($name): void {
                    $key = findPlayer($s, $name);
                    if ($key === null) {
                        fail('Join first.');
                    }
                    $s['players'][$key]['build']['icon'] = null;
                    $s['players'][$key]['lastSeen']       = microtime(true);
                });
                echo json_encode(['ok' => true, 'icon' => null]);
                break;
            }
            if (!isset($_FILES['icon']) || $_FILES['icon']['error'] !== UPLOAD_ERR_OK) {
                fail('Upload failed — pick a PNG file.');
            }
            if ($_FILES['icon']['size'] > MAX_ICON_BYTES) {
                fail('Image must be under 1.5MB.');
            }
            if (!function_exists('imagecreatefrompng')) {
                fail('Server image support (GD) is unavailable.');
            }
            $tmp = $_FILES['icon']['tmp_name'];
            $info = @getimagesize($tmp);
            if ($info === false || $info[2] !== IMAGETYPE_PNG) {
                fail('Please upload a PNG image.');
            }
            $src = @imagecreatefrompng($tmp);
            if ($src === false) {
                fail('Could not read that PNG.');
            }
            // Normalize to a fixed square so every bot icon renders the same
            // size in the arena, and re-encode to strip anything but pixels.
            $dst = imagecreatetruecolor(ICON_SIZE, ICON_SIZE);
            imagesavealpha($dst, true);
            $transparent = imagecolorallocatealpha($dst, 0, 0, 0, 127);
            imagefill($dst, 0, 0, $transparent);
            $srcW = imagesx($src);
            $srcH = imagesy($src);
            $cropSize = min($srcW, $srcH);
            $srcX = intdiv($srcW - $cropSize, 2);
            $srcY = intdiv($srcH - $cropSize, 2);
            imagecopyresampled($dst, $src, 0, 0, $srcX, $srcY, ICON_SIZE, ICON_SIZE, $cropSize, $cropSize);
            imagedestroy($src);

            if (!is_dir(ICON_DIR)) {
                mkdir(ICON_DIR, 0777, true);
            }
            // Include a timestamp so every re-upload gets a fresh filename —
            // no stale browser-cached icon ever shows after a change.
            $hash = substr(sha1(strtolower($name) . '|' . microtime(true)), 0, 20);
            $ok   = imagepng($dst, ICON_DIR . '/' . $hash . '.png');
            imagedestroy($dst);
            if (!$ok) {
                fail('Could not save the icon.');
            }

            $state = mutateState(function (array &$s) use ($name, $hash): void {
                $key = findPlayer($s, $name);
                if ($key === null) {
                    fail('Join first.');
                }
                $s['players'][$key]['build']['icon'] = $hash;
                $s['players'][$key]['lastSeen']       = microtime(true);
            });
            echo json_encode(['ok' => true, 'icon' => $hash]);
            break;
        }

    case 'lock': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            $state = mutateState(function (array &$s) use ($name): void {
                $key = findPlayer($s, $name);
                if ($key === null) {
                    fail('Join first.');
                }
                if ($s['state'] === 'battling') {
                    fail('Battle already started.');
                }
                if (($s['players'][$key]['build']['weapon'] ?? '') === 'none') {
                    fail('Equip a weapon before locking in.');
                }
                $s['players'][$key]['locked']   = true;
                $s['players'][$key]['lastSeen'] = microtime(true);
            });
            echo json_encode(['ok' => true]);
            break;
        }

    case 'unlock': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            mutateState(function (array &$s) use ($name): void {
                $key = findPlayer($s, $name);
                if ($key === null) {
                    fail('Join first.');
                }
                if ($s['state'] === 'battling') {
                    fail('Battle already started.');
                }
                lockTimerApply($s);
                if (lockTimerFrozen($s) && empty($s['players'][$key]['isGM'])) {
                    fail("Time's up — the game master has closed the garage.");
                }
                $s['players'][$key]['locked']   = false;
                $s['players'][$key]['lastSeen'] = microtime(true);
            });
            echo json_encode(['ok' => true]);
            break;
        }

    case 'startLockTimer': {
            $name    = cleanName((string)($_POST['name'] ?? ''));
            $seconds = max(LOCK_TIMER_MIN, min(LOCK_TIMER_MAX, (int)($_POST['seconds'] ?? LOCK_TIMER_DEFAULT)));
            $auto    = (string)($_POST['autoLock'] ?? '1') !== '0';
            $state = mutateState(function (array &$s) use ($name, $seconds, $auto): void {
                requireGM($s, $name, 'start the lock-in timer');
                if ($s['state'] === 'battling') {
                    fail('Battle already started.');
                }
                $s['lockTimer'] = [
                    'endsAt'   => microtime(true) + $seconds,
                    'seconds'  => $seconds,
                    'autoLock' => $auto,
                    'applied'  => false,
                ];
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'extendLockTimer': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            $add  = max(5, min(300, (int)($_POST['seconds'] ?? 30)));
            $state = mutateState(function (array &$s) use ($name, $add): void {
                requireGM($s, $name, 'change the lock-in timer');
                $t = $s['lockTimer'] ?? null;
                if (!is_array($t)) {
                    fail('No lock-in timer is running.');
                }
                // Past the buzzer this reopens the garage: the countdown restarts from the added time.
                $base = max((float)$t['endsAt'], microtime(true));
                $s['lockTimer']['endsAt']  = $base + $add;
                $s['lockTimer']['seconds'] = max((int)$t['seconds'], min(LOCK_TIMER_MAX, (int)ceil($base + $add - microtime(true))));
                $s['lockTimer']['applied'] = false;
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'cancelLockTimer': {
            $name  = cleanName((string)($_POST['name'] ?? ''));
            $state = mutateState(function (array &$s) use ($name): void {
                requireGM($s, $name, 'change the lock-in timer');
                $s['lockTimer'] = null;
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'start': {
            $name  = cleanName((string)($_POST['name'] ?? ''));
            $state = mutateState(function (array &$s) use ($name): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can start the battle.');
                }
                $mode   = (string)($s['mode'] ?? 'ffa');
                $roster = array_map('strval', array_keys($s['players']));
                if ($mode === 'tournament') {
                    $rounds = $s['bracket']['rounds'] ?? null;
                    if (!$rounds) {
                        fail('Generate a bracket first.');
                    }
                    $champion = bracketChampion($rounds);
                    if ($champion !== null) {
                        fail("Tournament complete! Champion: $champion");
                    }
                    $match = bracketCurrentMatch($rounds);
                    if ($match === null || $match['a'] === null || $match['b'] === null) {
                        fail('No match ready to start.');
                    }
                    $roster = [(string)$match['a'], (string)$match['b']];
                } else {
                    $fighters = 0;
                    foreach ($s['players'] as $p) {
                        if (buildCost($p['build']) <= BUDGET) {
                            $fighters++;
                        }
                    }
                    if ($fighters < 2) {
                        fail('Need at least 2 bots to battle.');
                    }
                }
                foreach ($roster as $pilot) {
                    if (($s['players'][$pilot]['build']['weapon'] ?? '') === 'none') {
                        fail("$pilot needs a weapon before the battle can start.");
                    }
                }
                $s['seed']      = random_int(1, 2147483646);
                $s['state']     = 'battling';
                // Who is in this fight, frozen at the start, so late joiners and
                // reloads simulate exactly the same match as everyone else.
                $s['roster']    = $roster;
                if (!in_array((int)$s['duration'], DURATIONS, true)) {
                    $s['duration'] = BATTLE_DURATION;
                }
                // The fight itself begins COUNTDOWN seconds from now; clients
                // show a synced 3-2-1 until their clock reaches startedAt.
                $s['startedAt'] = microtime(true) + COUNTDOWN;
                $s['reactions'] = [];
                $s['lockTimer'] = null;
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'setSettings': {
            $name  = cleanName((string)($_POST['name'] ?? ''));
            $arena = (string)($_POST['arena'] ?? '');
            $dur   = (int)($_POST['duration'] ?? 0);
            $state = mutateState(function (array &$s) use ($name, $arena, $dur): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can change settings.');
                }
                if ($s['state'] === 'battling') {
                    fail('Battle already started.');
                }
                if ($arena !== '') {
                    if (!array_key_exists($arena, ARENAS)) {
                        fail('Unknown arena.');
                    }
                    $s['arena'] = $arena;
                }
                if ($dur !== 0) {
                    if (!in_array($dur, DURATIONS, true)) {
                        fail('Unsupported battle length.');
                    }
                    $s['duration'] = $dur;
                }
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'autoTeams': {
            $name  = cleanName((string)($_POST['name'] ?? ''));
            $count = max(2, min(count(TEAMS), (int)($_POST['count'] ?? 2)));
            $state = mutateState(function (array &$s) use ($name, $count): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can assign teams.');
                }
                if ($s['state'] === 'battling') {
                    fail('Battle already started.');
                }
                $names = array_keys($s['players']);
                if (count($names) < $count) {
                    fail('Not enough pilots for that many teams.');
                }
                // Snake draft by build spend (random among equals) keeps teams balanced.
                shuffle($names);
                usort($names, static fn($a, $b) => playerSpend($s['players'][$b]) <=> playerSpend($s['players'][$a]));
                $teams = [];
                foreach ($names as $i => $n) {
                    $pos = $i % $count;
                    $teams[$n] = (intdiv($i, $count) % 2 === 0 ? $pos : $count - 1 - $pos) + 1;
                }
                $s['mode']    = 'teams';
                $s['teams']   = $teams;
                $s['bracket'] = null;
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'react': {
            $name  = cleanName((string)($_POST['name'] ?? ''));
            $emoji = (string)($_POST['emoji'] ?? '');
            if (!in_array($emoji, REACTIONS, true)) {
                fail('Unknown reaction.');
            }
            $state = mutateState(function (array &$s) use ($name, $emoji): void {
                $key = findPlayer($s, $name);
                if ($key === null) {
                    fail('Join first.');
                }
                $now = microtime(true);
                if ($now - (float)($s['players'][$key]['reactAt'] ?? 0) < 0.8) {
                    fail('Easy there!');
                }
                $s['players'][$key]['reactAt'] = $now;
                $list   = $s['reactions'] ?? [];
                $list[] = ['name' => $key, 'emoji' => $emoji, 't' => $now];
                $s['reactions'] = array_slice($list, -14);
            });
            echo json_encode(['ok' => true]);
            break;
        }

    case 'clearbots': {
            $name  = cleanName((string)($_POST['name'] ?? ''));
            $state = mutateState(function (array &$s) use ($name): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can remove bots.');
                }
                if ($s['state'] === 'battling') {
                    fail('Battle already started.');
                }
                foreach (array_keys($s['players']) as $n) {
                    if (!empty($s['players'][$n]['isBot'])) {
                        bracketForfeit($s, (string)$n);
                        unset($s['players'][$n], $s['teams'][$n]);
                    }
                }
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'setMode': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            $mode = (string)($_POST['mode'] ?? 'ffa');
            if (!in_array($mode, ['ffa', 'teams', 'tournament'], true)) {
                fail('Unknown mode.');
            }
            $state = mutateState(function (array &$s) use ($name, $mode): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can change the mode.');
                }
                if ($s['state'] === 'battling') {
                    fail('Battle already started.');
                }
                $s['mode']    = $mode;
                $s['teams']   = [];
                $s['bracket'] = null;
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'setTeam': {
            $name   = cleanName((string)($_POST['name'] ?? ''));
            $target = cleanName((string)($_POST['target'] ?? ''));
            $team   = max(0, min(4, (int)($_POST['team'] ?? 0)));
            $state = mutateState(function (array &$s) use ($name, $target, $team): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can assign teams.');
                }
                $tk = findPlayer($s, $target);
                if ($tk === null) {
                    fail('Player not found.');
                }
                $s['teams'][$tk] = $team;
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'generateBracket': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            $state = mutateState(function (array &$s) use ($name): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can set up the bracket.');
                }
                if ($s['state'] === 'battling') {
                    fail('Battle already started.');
                }
                if (($s['mode'] ?? 'ffa') !== 'tournament') {
                    fail('Switch to tournament mode first.');
                }
                $names = array_keys($s['players']);
                if (count($names) < 2) {
                    fail('Need at least 2 pilots to build a bracket.');
                }
                // Randomize first (fair tie-break), then seed strongest-first by
                // all-time win rate so the bracket isn't a pure coin flip.
                shuffle($names);
                $stats = mutateStats(function (array &$st): void {});
                usort($names, function (string $a, string $b) use ($stats): int {
                    return statWinRate($stats, $b) <=> statWinRate($stats, $a);
                });
                $rounds = [bracketFirstRound($names)];
                bracketMaybeAdvance($rounds);
                $s['bracket'] = ['rounds' => $rounds];
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'advanceBracket': {
            $name   = cleanName((string)($_POST['name'] ?? ''));
            $winner = cleanName((string)($_POST['winner'] ?? ''));
            $state = mutateState(function (array &$s) use ($name, $winner): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can advance the bracket.');
                }
                if (($s['mode'] ?? 'ffa') !== 'tournament') {
                    fail('Not in tournament mode.');
                }
                $rounds = $s['bracket']['rounds'] ?? null;
                if (!$rounds) {
                    fail('No bracket in progress.');
                }
                $match = bracketCurrentMatch($rounds);
                if ($match === null) {
                    fail('Bracket is already complete.');
                }
                $wk = findPlayer($s, $winner);
                $roundIdx = $match['round'];
                $idx      = $match['index'];
                $a        = $rounds[$roundIdx][$idx]['a'];
                $b        = $rounds[$roundIdx][$idx]['b'];
                if ($wk === null || (strcasecmp((string)$wk, (string)$a) !== 0 && strcasecmp((string)$wk, (string)$b) !== 0)) {
                    fail('Winner must be one of this match\'s two pilots.');
                }
                $rounds[$roundIdx][$idx]['winner'] = $wk;
                bracketMaybeAdvance($rounds);
                $s['bracket']['rounds'] = $rounds;
                $s['state'] = 'lobby';
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'reset': {
            $name  = cleanName((string)($_POST['name'] ?? ''));
            $state = mutateState(function (array &$s) use ($name): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can reset.');
                }
                foreach ($s['players'] as &$p) {
                    $p['locked'] = false;
                }
                unset($p);
                $s['state']     = 'lobby';
                $s['seed']      = 1;
                $s['taunts']    = [];
                $s['reactions'] = [];
                $s['lockTimer'] = null;
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'clear': {
            $name  = cleanName((string)($_POST['name'] ?? ''));
            $state = mutateState(function (array &$s) use ($name): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can clear.');
                }
                $s['players']   = [];
                $s['state']     = 'lobby';
                $s['seed']      = 1;
                $s['taunts']    = [];
                $s['reactions'] = [];
                $s['mode']      = 'ffa';
                $s['teams']     = [];
                $s['bracket']   = null;
                $s['lockTimer'] = null;
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'taunt': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            $text = mb_substr(trim((string)($_POST['text'] ?? '')), 0, 60);
            if ($text === '') {
                fail('Empty taunt.');
            }
            if (!in_array($text, TAUNTS, true)) {
                fail('Pick one of the party-approved taunts!');
            }
            $state = mutateState(function (array &$s) use ($name, $text): void {
                $key = findPlayer($s, $name);
                if ($key === null) {
                    fail('Player not found.');
                }
                $now    = microtime(true);
                $lastAt = (float)($s['players'][$key]['tauntAt'] ?? 0);
                if ($now - $lastAt < 4.0) {
                    fail('Slow down on the trash talk!');
                }
                $s['players'][$key]['tauntAt'] = $now;
                $taunts   = $s['taunts'] ?? [];
                $taunts[] = ['name' => $key, 'text' => $text, 't' => $now];
                $s['taunts'] = array_slice($taunts, -10);
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'addbot': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            $type = (string)($_POST['type'] ?? 'easy');
            $state = mutateState(function (array &$s) use ($name, $type): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can add bots.');
                }
                if ($s['state'] === 'battling') {
                    fail('Battle already started.');
                }
                $preset = BOT_TYPES[$type] ?? null;
                if ($preset === null) {
                    fail('Unknown bot type.');
                }
                // Find a free bot name: "Scrap Bot 1", "Scrap Bot 2", …
                $i = 1;
                do {
                    $botName = $preset['label'] . ' ' . $i;
                    $i++;
                } while (findPlayer($s, $botName) !== null);
                $build = $preset['build'];
                $build['skill'] = $preset['skill'] ?? 1.0;
                $pick = static function (string $slot, array $only = []): string {
                    $ids = $only ?: array_keys(COSMETICS[$slot]);
                    return $ids[array_rand($ids)];
                };
                $build['cosmetic'] = cleanCosmetic([
                    'finish' => $pick('finish', ['metallic', 'carbon', 'frost', 'candy']),
                    'hat'    => $pick('hat'),
                    'trail'  => $pick('trail'),
                    'emblem' => $pick('emblem'),
                ]);
                $s['players'][$botName] = [
                    'build'    => $build,
                    'locked'   => true,
                    'isGM'     => false,
                    'isBot'    => true,
                    'lastSeen' => microtime(true),
                ];
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'removebot': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            $bot  = cleanName((string)($_POST['bot'] ?? ''));
            $state = mutateState(function (array &$s) use ($name, $bot): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can remove bots.');
                }
                $bk = findPlayer($s, $bot);
                if ($bk !== null && !empty($s['players'][$bk]['isBot'])) {
                    bracketForfeit($s, $bk);
                    unset($s['players'][$bk]);
                }
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'kick': {
            $name   = cleanName((string)($_POST['name'] ?? ''));
            $target = cleanName((string)($_POST['target'] ?? ''));
            $state = mutateState(function (array &$s) use ($name, $target): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can kick players.');
                }
                $tk = findPlayer($s, $target);
                if ($tk === null) {
                    fail('Player not found.');
                }
                if ($s['players'][$tk]['isGM']) {
                    fail('The game master cannot be kicked.');
                }
                bracketForfeit($s, $tk);
                unset($s['players'][$tk]);
            });
            echo json_encode(publicState($state));
            break;
        }

    case 'reportResult': {
            $name = cleanName((string)($_POST['name'] ?? ''));
            $results = json_decode((string)($_POST['results'] ?? ''), true);
            if (!is_array($results)) {
                fail('Bad payload.');
            }
            mutateState(function (array &$s) use ($name): void {
                $key = findPlayer($s, $name);
                if ($key === null || !$s['players'][$key]['isGM']) {
                    fail('Only the game master can report results.');
                }
            });
            mutateStats(function (array &$st) use ($results): void {
                foreach ($results as $pname => $r) {
                    $pname = cleanName((string)$pname);
                    if ($pname === '' || !is_array($r)) {
                        continue;
                    }
                    if (!isset($st['players'][$pname])) {
                        $st['players'][$pname] = ['battles' => 0, 'wins' => 0, 'losses' => 0, 'kills' => 0, 'damage' => 0];
                    }
                    $st['players'][$pname]['battles']++;
                    if (!empty($r['win'])) {
                        $st['players'][$pname]['wins']++;
                    } else {
                        $st['players'][$pname]['losses']++;
                    }
                    $st['players'][$pname]['kills']  += max(0, (int)($r['kills'] ?? 0));
                    $st['players'][$pname]['damage'] = (int)($st['players'][$pname]['damage'] ?? 0) + max(0, min(100000, (int)($r['damage'] ?? 0)));
                }
            });
            echo json_encode(['ok' => true]);
            break;
        }

    case 'stats': {
            $stats = mutateStats(function (array &$s): void {});
            $rows = [];
            foreach ($stats['players'] as $name => $st) {
                $rows[] = [
                    'name'    => (string)$name,
                    'battles' => (int)($st['battles'] ?? 0),
                    'wins'    => (int)($st['wins'] ?? 0),
                    'losses'  => (int)($st['losses'] ?? 0),
                    'kills'   => (int)($st['kills'] ?? 0),
                    'damage'  => (int)($st['damage'] ?? 0),
                ];
            }
            usort($rows, function (array $a, array $b): int {
                return $b['wins'] <=> $a['wins'] ?: $b['kills'] <=> $a['kills'];
            });
            echo json_encode(['ok' => true, 'stats' => $rows]);
            break;
        }

    default:
        fail('Unknown action.');
}
