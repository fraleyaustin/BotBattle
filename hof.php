<?php
require_once __DIR__ . '/partials/util.php';
?>
<!DOCTYPE html>
<html lang="en">

<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
    <meta name="theme-color" content="#0c1424">
    <title>Battle Bots — Hall of Fame</title>
    <link rel="icon" href="<?= v('assets/logo.svg') ?>" type="image/svg+xml">
    <link rel="stylesheet" href="<?= v('assets/bb.css') ?>">
</head>

<body class="hof-page" data-theme="<?= e(THEME) ?>">
    <main class="hof-wrap">
        <header class="hof-head">
            <h1>🏆 Hall of Fame</h1>
            <p>Every battle ever fought, all on one leaderboard.</p>
        </header>
        <div class="hof-podium" id="hofPodium"></div>
        <table class="hof-table" id="hofTable">
            <thead>
                <tr>
                    <th>#</th>
                    <th>Pilot</th>
                    <th>Wins</th>
                    <th class="hide-xs">Battles</th>
                    <th class="hide-xs">Win %</th>
                    <th>KOs</th>
                    <th class="hide-xs">Damage</th>
                </tr>
            </thead>
            <tbody id="hofBody"></tbody>
        </table>
        <p id="hofEmpty" class="empty hidden">No battles recorded yet — go fight!</p>
        <a href="index.php" class="hof-back">← Back to the garage</a>
    </main>
    <script src="<?= v('assets/app.js') ?>"></script>
    <script>
        (async function() {
            const body = document.getElementById('hofBody');
            const empty = document.getElementById('hofEmpty');
            const podium = document.getElementById('hofPodium');
            const table = document.getElementById('hofTable');
            const showEmpty = () => {
                empty.classList.remove('hidden');
                table.classList.add('hidden');
            };
            try {
                const r = await api('stats');
                if (!r.ok || !r.stats.length) return showEmpty();
                const medals = ['🥇', '🥈', '🥉'];
                const top = r.stats.slice(0, 3);
                const order = top.length === 3 ? [1, 0, 2] : top.length === 2 ? [1, 0] : [0];
                podium.innerHTML = order.map((i) => {
                    const s = top[i];
                    return `<div class="hof-pod p${i + 1}"><div class="medal">${medals[i]}</div><b>${esc(s.name)}</b>` +
                        `<div class="sub">${s.wins} win${s.wins === 1 ? '' : 's'} · ${s.kills} KO${s.kills === 1 ? '' : 's'}</div>` +
                        `<div class="base">${i + 1}</div></div>`;
                }).join('');
                body.innerHTML = r.stats.map((s, i) => {
                    const pct = s.battles ? Math.round((s.wins / s.battles) * 100) : 0;
                    return `<tr><td>${i + 1}</td><td>${esc(s.name)}</td><td>${s.wins}</td>` +
                        `<td class="hide-xs">${s.battles}</td>` +
                        `<td class="hide-xs">${pct}%<span class="bar"><i style="width:${pct}%"></i></span></td>` +
                        `<td>${s.kills}</td><td class="hide-xs">${Number(s.damage || 0).toLocaleString()}</td></tr>`;
                }).join('');
            } catch {
                showEmpty();
            }
        })();
    </script>
</body>

</html>
