<?php
// Jednorázové propojení účtu @snytarna s webem.
// Správce účtu otevře https://snytarna.cz/ig/connect.php, přihlásí se na Instagram
// a potvrdí přístup. Token se uloží na server, nikdo ho nemusí nikam kopírovat.

require __DIR__ . '/private/lib.php';

header('X-Robots-Tag: noindex');
session_start();

$config = ig_config();
if (!$config) {
    ig_page('Instagram zatím není nastavený', 'Na webu chybí ID nebo tajný klíč aplikace. Ozvěte se správci webu.');
}

if (isset($_GET['error'])) {
    ig_page('Propojení zrušeno', 'Přístup nebyl povolen. Pokud to byla chyba, otevřete odkaz znovu.');
}

// 1. krok: přesměrování na přihlášení k Instagramu
if (!isset($_GET['code'])) {
    $state = bin2hex(random_bytes(16));
    $_SESSION['ig_state'] = $state;
    header('Location: https://www.instagram.com/oauth/authorize?' . http_build_query([
        'client_id' => $config['app_id'],
        'redirect_uri' => IG_REDIRECT_URI,
        'response_type' => 'code',
        'scope' => 'instagram_business_basic',
        'state' => $state,
        'force_reauth' => 'true',
    ]));
    exit;
}

// 2. krok: Instagram vrátil kód, vyměníme ho za dlouhodobý token
$state = $_SESSION['ig_state'] ?? '';
unset($_SESSION['ig_state']);
if ($state === '' || !hash_equals($state, (string) ($_GET['state'] ?? ''))) {
    ig_page('Odkaz vypršel', 'Otevřete prosím propojovací odkaz znovu.');
}

try {
    $short = ig_http('https://api.instagram.com/oauth/access_token', [
        'client_id' => $config['app_id'],
        'client_secret' => $config['app_secret'],
        'grant_type' => 'authorization_code',
        'redirect_uri' => IG_REDIRECT_URI,
        'code' => preg_replace('/#_$/', '', (string) $_GET['code']),
    ]);
    $short = $short['data'][0] ?? $short;

    $long = ig_http('https://graph.instagram.com/access_token?' . http_build_query([
        'grant_type' => 'ig_exchange_token',
        'client_secret' => $config['app_secret'],
        'access_token' => $short['access_token'] ?? '',
    ]));

    $me = ig_http('https://graph.instagram.com/me?' . http_build_query([
        'fields' => 'user_id,username',
        'access_token' => $long['access_token'],
    ]));
    $me = $me['data'][0] ?? $me;
} catch (Exception $e) {
    error_log('Instagram connect: ' . $e->getMessage());
    ig_page('Propojení se nepovedlo', 'Instagram vrátil chybu. Zkuste to prosím za chvíli znovu.');
}

$username = (string) ($me['username'] ?? '');
if (strcasecmp($username, IG_USERNAME) !== 0) {
    ig_page('Jiný účet', 'Přihlásili jste se jako @' . $username . '. Propojit lze jen účet @' . IG_USERNAME . '.');
}

$now = time();
ig_write_json('token.json', [
    'access_token' => $long['access_token'],
    'refreshed_at' => $now,
    'expires_at' => $now + (int) ($long['expires_in'] ?? 5184000),
    'username' => $username,
]);
@unlink(IG_PRIVATE . '/feed.json');

ig_page('Hotovo', 'Účet @' . IG_USERNAME . ' je propojený s webem. Příspěvky se na snytarna.cz objeví během pár minut.');
