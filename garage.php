<?php
// The pre-lobby: pilots build, tune and lock in here. The arena (game.php)
// is only for watching and fighting, so building never competes with the show.
require_once __DIR__ . '/partials/util.php';
?>
<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="#0c1424">
    <title>Battle Bots — Garage</title>
    <link rel="icon" href="<?= v('assets/logo.svg') ?>" type="image/svg+xml">
    <link rel="stylesheet" href="<?= v('assets/bb.css') ?>">
</head>

<body class="is-pilot garage-page" data-theme="<?= e(THEME) ?>" data-phase="lobby">
    <header class="hud">
        <a class="brand" href="garage.php" aria-label="Battle Bots garage">
            <img src="<?= v('assets/logo.svg') ?>" alt="" width="34" height="34">
            <strong>Battle <span>Bots</span></strong>
        </a>
        <div class="hud-mid" id="hudTitle">🔧 Garage</div>
        <div class="hud-right">
            <span class="hud-budget" id="hudBudget"></span>
            <button type="button" class="hud-btn name" id="hudName" title="Switch pilot"></button>
            <button type="button" class="hud-btn icon" id="soundBtn" aria-label="Toggle sound">🔊</button>
            <button type="button" class="hud-btn icon hide-sm" id="fsBtn" title="Fullscreen (F)" aria-label="Fullscreen">⛶</button>
            <a class="hud-btn icon hide-sm" href="hof.php" title="Hall of Fame" aria-label="Hall of Fame">🏆</a>
            <a class="hud-btn to-arena" href="game.php" id="toArena" title="See the arena and the other pilots">⚔️ <span>Arena</span></a>
        </div>
    </header>

    <div id="offlineBar" class="offline" role="status"></div>
    <div class="lock-banner hidden" id="lockBanner" data-level="calm" aria-live="polite"></div>

    <main class="garage" id="shopWrap" aria-label="Garage">
        <section class="garage-left">
            <div class="showroom">
                <div class="preview-card">
                    <canvas id="botPreview" width="560" height="400" aria-label="Bot preview"></canvas>
                    <div class="preview-name" id="previewName"></div>
                    <div class="locked-stamp" aria-hidden="true">🔒 LOCKED IN</div>
                </div>
                <div class="stat-bars" id="statBars"></div>
                <button type="button" class="btn primary" id="testDriveBtn" disabled>Test Drive</button>
                <small class="dim">Try your build privately. No wins, losses or credits at stake.</small>
            </div>

            <div class="card gm-bar hidden" id="gmBar">
                <h3><span>👑 Game Master</span><a class="btn small" href="game.php">Arena controls →</a></h3>
                <div class="gm-row"><label>Lock-in</label>
                    <div class="lt-controls" id="ltControls"></div>
                </div>
                <small class="gm-hint">Everyone sees a countdown. Mode, arena and bots are set from the arena page.</small>
            </div>

            <div class="card ready-room" id="readyRoom">
                <h3><span>🤖 Ready room</span><b class="count" id="readyCount">0</b></h3>
                <div class="ready-list" id="readyList"></div>
            </div>
        </section>

        <section class="garage-right" aria-label="Workshop">
            <div class="budget">
                <div class="budget-top">
                    <span class="budget-title">🪙 Credits</span>
                    <span class="budget-nums"><b id="spentNum">0</b> / <span id="budgetNum">0</span> spent</span>
                    <span class="budget-nums dim">+<b id="bonusFuelNum">0</b> bonus fuel</span>
                    <span class="budget-nums dim"><b id="leftNum">0</b> left</span>
                    <button type="button" class="btn small danger" id="clearBuildBtn">Clear build</button>
                </div>
                <div class="meter" id="meterBar"></div>
                <div class="meter-legend" id="meterLegend"></div>
            </div>
            <div class="ws-tabs" id="wsTabs" role="tablist" aria-label="Garage sections"></div>
            <div class="ws-slots" id="shopSlots"></div>
            <div class="shop-foot">
                <span class="chip" id="saveState">Saved</span>
                <p class="lock-note hidden" id="lockBar">🔒 You're locked in — unlock to keep tinkering.</p>
                <button type="button" class="btn primary" id="lockBtn">🔒 Lock in — I'm ready!</button>
            </div>
        </section>
    </main>

    <dialog class="practice-dialog" id="testDrive" aria-labelledby="practiceTitle" aria-describedby="practicePrivacy">
        <div class="practice-heading">
            <div><span class="chip">Private practice</span><h2 id="practiceTitle">Garage Test Drive</h2></div>
            <button type="button" class="btn ghost small" id="practiceClose" autofocus>Back to build</button>
            <p class="practice-lock" id="practiceLock" role="timer"></p>
        </div>
        <p class="dim" id="practicePrivacy">Test the build on screen, including unsaved edits. Results never affect the lobby or Hall of Fame.</p>
        <div class="practice-controls">
            <label>Opponent<select id="practiceOpponent"><option value="dummy">Target dummy</option></select></label>
            <label>Playback<select id="practiceSpeed"><option value="1">1x speed</option><option value="2">2x speed</option></select></label>
            <button type="button" class="btn primary" id="practiceStart">Start test</button>
            <button type="button" class="btn ghost" id="practicePause" disabled>Pause</button>
            <button type="button" class="btn ghost" id="practiceStop" disabled>Stop</button>
        </div>
        <p class="dim" id="practiceOpponentInfo"></p>
        <p class="practice-error hidden" id="practiceError" role="alert"></p>
        <div class="practice-status"><b id="practiceStatus" role="status">Ready for a 30-second test</b><span id="practiceClock">0:30</span></div>
        <canvas class="hidden" id="practiceCanvas" width="720" height="480" aria-label="Private practice battle"></canvas>
        <div class="practice-results hidden" id="practiceResults">
            <dl class="practice-metrics">
                <div><dt>Hull dealt</dt><dd id="practiceDamage">0</dd></div>
                <div><dt>Hull taken</dt><dd id="practiceTaken">0</dd></div>
                <div><dt>Hit rate</dt><dd id="practiceAccuracy">--</dd></div>
                <div><dt>Survival</dt><dd id="practiceSurvival">0s</dd></div>
                <div><dt>Hull remaining</dt><dd id="practiceHull">--</dd></div>
                <div><dt>Fuel remaining</dt><dd id="practiceFuel">--</dd></div>
            </dl>
            <p id="practiceFeedback"></p>
            <small class="dim">Damage includes burn but excludes shields. Hit rate is landed hits / attacks; shots still in flight are not hits. One test is not a balance rating.</small>
        </div>
    </dialog>

    <script>
        window.PAGE = 'garage';
    </script>
    <script src="<?= v('assets/app.js') ?>"></script>
    <script src="<?= v('assets/sim.js') ?>"></script>
    <script src="<?= v('assets/render.js') ?>"></script>
    <script src="<?= v('assets/audio.js') ?>"></script>
    <script src="<?= v('assets/kit.js') ?>"></script>
    <script src="<?= v('assets/workshop.js') ?>"></script>
    <script src="<?= v('assets/locktimer.js') ?>"></script>
    <script src="<?= v('assets/testdrive.js') ?>"></script>
    <script src="<?= v('assets/garage.js') ?>"></script>
</body>

</html>
