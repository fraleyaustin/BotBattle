<?php
// Shared by game.php (pilot view) and spectate.php (big-screen view).
// The caller sets $SPECTATE before including this file.
require_once __DIR__ . '/util.php';
$SPECTATE = !empty($SPECTATE);
$title = $SPECTATE ? 'Battle Bots — Big Screen' : 'Battle Bots — Arena';
?>
<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="#0c1424">
    <title><?= e($title) ?></title>
    <link rel="icon" href="<?= v('assets/logo.svg') ?>" type="image/svg+xml">
    <link rel="stylesheet" href="<?= v('assets/bb.css') ?>">
</head>

<body class="<?= $SPECTATE ? 'spectator' : 'is-pilot' ?>" data-theme="<?= e(THEME) ?>" data-phase="lobby" data-tab="arena">
    <header class="hud">
        <a class="brand" href="<?= $SPECTATE ? 'spectate.php' : 'game.php' ?>" aria-label="Battle Bots">
            <img src="<?= v('assets/logo.svg') ?>" alt="" width="34" height="34">
            <strong>Battle <span>Bots</span></strong>
        </a>
        <div class="hud-mid" id="hudTitle"><?= $SPECTATE ? '📺 Spectating' : '⚔️ Arena' ?></div>
        <div class="hud-right">
<?php if ($SPECTATE): ?>
            <span class="join-hint" title="Open this address on your phone to join">Join: <b id="joinUrl"></b></span>
<?php else: ?>
            <span class="hud-budget" id="hudBudget"></span>
            <button type="button" class="hud-btn name" id="hudName" title="Switch pilot"></button>
<?php endif; ?>
            <button type="button" class="hud-btn icon" id="soundBtn" aria-label="Toggle sound">🔊</button>
            <button type="button" class="hud-btn icon" id="fsBtn" title="Fullscreen (F)" aria-label="Fullscreen">⛶</button>
            <a class="hud-btn icon" href="hof.php" title="Hall of Fame" aria-label="Hall of Fame">🏆</a>
<?php if (!$SPECTATE): ?>
            <a class="hud-btn icon hide-sm" href="spectate.php" target="_blank" rel="noopener" title="Open the big-screen view" aria-label="Big-screen view">📺</a>
            <a class="hud-btn to-garage hide-sm" href="garage.php" id="garageLink" title="Build and tune your bot">🔧 <span>Garage</span></a>
<?php endif; ?>
            <button type="button" class="hud-btn danger hidden" id="cancelBtn">✖ End battle</button>
        </div>
    </header>

    <div id="offlineBar" class="offline" role="status"></div>
    <div class="lock-banner hidden" id="lockBanner" data-level="calm" aria-live="polite"></div>

    <main class="layout">
        <section class="stage" data-sec="arena" aria-label="Arena">
            <div class="arena-wrap" id="arenaWrap">
                <canvas id="arena" width="720" height="480" aria-label="Battle arena"></canvas>
                <div class="taunt-banner" id="tauntBanner" aria-live="polite"><span id="tauntText"></span></div>
            </div>
            <div class="match-info" id="matchInfo"></div>
            <div class="pre-battle" id="preBattle">
                <p id="preBattleMsg"></p>
<?php if (!$SPECTATE): ?>
                <a class="btn ghost" href="garage.php" id="preGarage">🔧 Back to the garage</a>
<?php endif; ?>
                <button type="button" class="btn primary big hidden" id="startBtn">⚔️ Start Battle</button>
                <button type="button" class="btn ghost hidden" id="showResultsBtn">🏆 Show results</button>
            </div>
<?php if (!$SPECTATE): ?>
            <div class="react-bar" id="reactBar" aria-label="Cheer"></div>
<?php endif; ?>
        </section>

        <section class="gm-wrap" data-sec="pilots" aria-label="Game master">
            <div class="card gm hidden" id="gmPanel"></div>
        </section>

        <aside class="side" aria-label="Pilots and chat">
            <div class="side-in">
                <div class="card bracket hidden" id="bracketPanel" data-sec="pilots">
                    <h3><span>🏆 Tournament</span><button type="button" class="btn small hidden" id="genBracketBtn">Generate bracket</button></h3>
                    <div id="bracketView"></div>
                </div>
                <div class="card pilots" id="boardWrap" data-sec="pilots">
                    <h3><span>🤖 Pilots</span><b class="count" id="boardCount">0</b></h3>
                    <div class="board" id="board"></div>
                </div>
                <div class="card chat" id="logWrap" data-sec="chat">
                    <h3><span>💬 Arena chatter</span></h3>
                    <div class="event-log" id="eventLog" aria-live="polite"></div>
<?php if (!$SPECTATE): ?>
                    <div class="taunt-row" id="tauntRow"></div>
<?php endif; ?>
                </div>
            </div>
        </aside>
    </main>

<?php if (!$SPECTATE): ?>
    <nav class="mobile-nav" id="mobileNav" aria-label="Sections">
        <button type="button" data-tab="arena"><span>⚔️</span>Arena</button>
        <a href="garage.php" data-tab="garage"><span>🔧</span>Garage</a>
        <button type="button" data-tab="pilots"><span>🤖</span>Pilots</button>
        <button type="button" data-tab="chat"><span>💬</span>Chat</button>
    </nav>
<?php endif; ?>

    <div class="results hidden" id="results" role="dialog" aria-modal="true" aria-labelledby="winnerLine">
        <div class="results-card">
            <button type="button" class="results-close" id="resultsClose" aria-label="Close results">✕</button>
            <h2 id="winnerLine"></h2>
            <div class="podium" id="podium"></div>
            <div class="awards" id="awards"></div>
            <ol class="final-board" id="finalBoard"></ol>
            <div class="results-actions">
                <button type="button" class="btn primary big hidden" id="againBtn">🔁 Back to the garage</button>
                <p class="hidden" id="waitMsg">Waiting for the game master to open the garage again…</p>
                <p class="hidden" id="bracketWaitMsg">The bracket advances automatically — next match coming up!</p>
            </div>
        </div>
    </div>

    <script>
        window.PAGE = '<?= $SPECTATE ? 'spectate' : 'arena' ?>';
    </script>
    <script src="<?= v('assets/app.js') ?>"></script>
    <script src="<?= v('assets/sim.js') ?>"></script>
    <script src="<?= v('assets/render.js') ?>"></script>
    <script src="<?= v('assets/audio.js') ?>"></script>
    <script src="<?= v('assets/kit.js') ?>"></script>
    <script src="<?= v('assets/locktimer.js') ?>"></script>
    <script src="<?= v('assets/board.js') ?>"></script>
    <script src="<?= v('assets/arena.js') ?>"></script>
</body>

</html>
