<?php
require_once __DIR__ . '/partials/util.php';
?>
<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="#0c1424">
    <title>Battle Bots — Join the Party</title>
    <link rel="icon" href="<?= v('assets/logo.svg') ?>" type="image/svg+xml">
    <link rel="stylesheet" href="<?= v('assets/bb.css') ?>">
</head>

<body class="join-page" data-theme="<?= e(THEME) ?>">
    <canvas id="bgCanvas" width="720" height="480" aria-hidden="true"></canvas>
    <div id="offlineBar" class="offline" role="status"></div>
    <main class="join-wrap">
        <div class="join-card">
            <img class="join-mark" src="<?= v('assets/logo.svg') ?>" width="96" height="96" alt="">
            <h1>Battle <span>Bots</span></h1>
            <p class="tagline"><?= THEME === 'holiday' ? '🎄 Holiday Party Showdown' : 'Friday Fight Club' ?></p>
            <form id="joinForm" autocomplete="off">
                <label for="nameInput">Your pilot name</label>
                <input id="nameInput" type="text" maxlength="16" placeholder="Type your name" required enterkeyhint="go" autocapitalize="words">
                <button type="submit" id="joinBtn" class="btn primary big">Enter the Garage</button>
            </form>
            <p id="error" class="error" role="alert"></p>
            <span class="chip" id="crewCount">Checking the garage…</span>
            <nav class="join-links">
                <a href="hof.php">🏆 Hall of Fame</a>
                <a href="spectate.php">📺 Big screen</a>
            </nav>
        </div>
    </main>
    <script>
        window.PAGE = 'join';
    </script>
    <script src="<?= v('assets/app.js') ?>"></script>
    <script src="<?= v('assets/sim.js') ?>"></script>
    <script src="<?= v('assets/render.js') ?>"></script>
    <script src="<?= v('assets/kit.js') ?>"></script>
    <script>
        // Decorative backdrop: a few machines circling in the arena. Never touches game state.
        (function() {
            const R = window.BBRender;
            const canvas = document.getElementById('bgCanvas');
            if (!R || !canvas || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            const ctx = canvas.getContext('2d');
            const themes = ['winter', 'workshop', 'neon', 'foundry'];
            const theme = themes[Math.floor(Math.random() * themes.length)];
            const rigs = [
                ['#ff4b5c', 'heavy', 'candycane', 'plate', 'shield'],
                ['#35d07f', 'scout', 'zapper', 'mesh', 'turbo'],
                ['#4db8ff', 'gunner', 'snowcannon', 'kevlar', 'battery'],
                ['#ffb347', 'medium', 'flamejet', 'reactive', 'repair'],
                ['#c77dff', 'skirmisher', 'railgun', 'none', 'cloak'],
            ].map((r, i) => ({
                color: r[0],
                chassisId: r[1],
                weaponId: r[2],
                armorId: r[3],
                gadgetId: r[4],
                rx: 150 + (i % 3) * 70,
                ry: 70 + (i % 2) * 55,
                cx: 120 + i * 120,
                cy: 240 + (i % 2 ? 30 : -30),
                speed: (0.35 + i * 0.07) * (i % 2 ? -1 : 1),
                phase: i * 1.3,
            }));
            let last = 0;
            function frame(ts) {
                requestAnimationFrame(frame);
                if (document.hidden || ts - last < 40) return;
                last = ts;
                const t = ts / 1000;
                try {
                    R.drawArena(ctx, theme, t, 1);
                    for (const r of rigs) {
                        const a = t * r.speed + r.phase;
                        const x = r.cx + Math.cos(a) * r.rx;
                        const y = r.cy + Math.sin(a) * r.ry;
                        const heading = Math.atan2(Math.cos(a) * r.ry, -Math.sin(a) * r.rx) * (r.speed < 0 ? -1 : 1) + (r.speed < 0 ? Math.PI : 0);
                        ctx.save();
                        ctx.translate(x, y);
                        R.drawMachine(ctx, {
                            color: r.color, chassisId: r.chassisId, weaponId: r.weaponId, armorId: r.armorId, gadgetId: r.gadgetId,
                            cosmetic: {}, facing: heading, turret: heading + Math.sin(t + r.phase) * 0.6, muzzle: 0, odo: t * 20, t, flash: 0,
                        }, 0.7);
                        ctx.restore();
                    }
                } catch (e) {
                    canvas.style.display = 'none';
                }
            }
            requestAnimationFrame(frame);
        })();
    </script>
</body>

</html>
