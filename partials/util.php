<?php
// Shared by every page: config plus a cache-busting asset URL helper.
require_once __DIR__ . '/../config.php';

function v(string $file): string
{
    return $file . '?v=' . @filemtime(__DIR__ . '/../' . $file);
}

function e(string $text): string
{
    return htmlspecialchars($text, ENT_QUOTES, 'UTF-8');
}
