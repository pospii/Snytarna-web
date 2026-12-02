<?php
// Poslední příspěvky z Instagramu jako JSON pro widget na úvodní stránce (js/instagram.js)

require __DIR__ . '/private/lib.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: public, max-age=300');
header('X-Robots-Tag: noindex');

$feed = ig_read_json('feed.json');

if (!$feed || time() - ($feed['checked_at'] ?? 0) > IG_CACHE_TTL) {
    // stahuje jen jeden požadavek, ostatní zatím dostanou starší verzi
    $lock = fopen(IG_PRIVATE . '/feed.lock', 'c');
    if ($lock && flock($lock, LOCK_EX | LOCK_NB)) {
        $feed = ig_update_feed($feed);
        flock($lock, LOCK_UN);
    }
    if ($lock) {
        fclose($lock);
    }
}

echo json_encode(
    ['items' => $feed['items'] ?? []],
    JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES
);
