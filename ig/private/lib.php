<?php
// Sdílené funkce pro Instagram feed (feed.php a connect.php).
// Složka private/ je pro web zakázaná (.htaccess), soubory si tu PHP jen čte a zapisuje.

// varování nesmí rozbít JSON ani stránku, chyby jdou jen do logu
ini_set('display_errors', '0');

const IG_PRIVATE = __DIR__;
const IG_MEDIA_DIR = __DIR__ . '/../media';
const IG_MEDIA_URL = '/ig/media';
const IG_USERNAME = 'snytarna';
const IG_REDIRECT_URI = 'https://snytarna.cz/ig/connect.php';
const IG_POST_COUNT = 6;
const IG_CACHE_TTL = 3600;          // nové příspěvky stahujeme nejvýš jednou za hodinu
const IG_RETRY_AFTER = 900;         // po chybě API to zkusíme znovu za 15 minut
const IG_REFRESH_AFTER = 7 * 86400; // token platí 60 dní, obnovujeme ho jednou týdně

// config.json se generuje při nasazení z GitHub secrets IG_APP_ID a IG_APP_SECRET
function ig_config()
{
    $config = ig_read_json('config.json');
    if (empty($config['app_id']) || empty($config['app_secret'])) {
        return null;
    }
    return $config;
}

function ig_read_json($name)
{
    $path = IG_PRIVATE . '/' . $name;
    if (!is_file($path)) {
        return null;
    }
    $data = json_decode((string) file_get_contents($path), true);
    return is_array($data) ? $data : null;
}

function ig_write_json($name, array $data)
{
    $path = IG_PRIVATE . '/' . $name;
    $tmp = $path . '.tmp';
    file_put_contents($tmp, json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
    rename($tmp, $path);
}

// GET (bez $post) nebo POST na Instagram API, vrací dekódovaný JSON
function ig_http($url, ?array $post = null)
{
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 15,
    ]);
    if ($post !== null) {
        curl_setopt($ch, CURLOPT_POST, true);
        curl_setopt($ch, CURLOPT_POSTFIELDS, $post);
    }
    $body = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $error = curl_error($ch);
    unset($ch);

    if ($body === false) {
        throw new RuntimeException('Spojení selhalo: ' . $error);
    }
    $json = json_decode($body, true);
    if ($status >= 400 || !is_array($json)) {
        $message = is_array($json)
            ? ($json['error']['message'] ?? $json['error_message'] ?? $body)
            : $body;
        throw new RuntimeException("HTTP $status: " . substr((string) $message, 0, 300));
    }
    return $json;
}

function ig_download($url, $dest)
{
    $tmp = $dest . '.part';
    $fp = fopen($tmp, 'wb');
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_FILE => $fp,
        CURLOPT_FOLLOWLOCATION => true,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_TIMEOUT => 20,
    ]);
    $ok = curl_exec($ch);
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $type = (string) curl_getinfo($ch, CURLINFO_CONTENT_TYPE);
    unset($ch);
    fclose($fp);

    if (!$ok || $status !== 200 || strpos($type, 'image/') !== 0) {
        @unlink($tmp);
        throw new RuntimeException("Obrázek se nestáhl (HTTP $status, $type)");
    }
    rename($tmp, $dest);
}

// Vrátí platný token, jednou týdně ho prodlouží o dalších 60 dní
function ig_token()
{
    $token = ig_read_json('token.json');
    if (empty($token['access_token'])) {
        throw new RuntimeException('Instagram ještě není propojený (chybí token).');
    }
    $now = time();
    if ($now - ($token['refreshed_at'] ?? 0) > IG_REFRESH_AFTER && ($token['expires_at'] ?? 0) > $now) {
        try {
            $new = ig_http('https://graph.instagram.com/refresh_access_token?' . http_build_query([
                'grant_type' => 'ig_refresh_token',
                'access_token' => $token['access_token'],
            ]));
            $token['access_token'] = $new['access_token'];
            $token['refreshed_at'] = $now;
            $token['expires_at'] = $now + (int) ($new['expires_in'] ?? 5184000);
            ig_write_json('token.json', $token);
        } catch (Exception $e) {
            // starý token ještě platí, zkusíme to při dalším stažení
            error_log('Instagram: obnova tokenu selhala: ' . $e->getMessage());
        }
    }
    return $token['access_token'];
}

function ig_short_caption($caption)
{
    $caption = trim(preg_replace('/\s+/u', ' ', (string) $caption));
    if (function_exists('mb_strlen') && mb_strlen($caption) > 140) {
        return rtrim(mb_substr($caption, 0, 139)) . '…';
    }
    return $caption;
}

// Stáhne poslední příspěvky, obrázky uloží k sobě (odkazy z Instagramu časem vyprší)
function ig_fetch_media($token)
{
    $fields = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp';
    $res = ig_http('https://graph.instagram.com/me/media?' . http_build_query([
        'fields' => $fields,
        'limit' => IG_POST_COUNT,
        'access_token' => $token,
    ]));

    if (!is_dir(IG_MEDIA_DIR)) {
        mkdir(IG_MEDIA_DIR, 0755, true);
    }

    $items = [];
    $keep = [];
    foreach ($res['data'] ?? [] as $media) {
        try {
            if (empty($media['permalink']) && !empty($media['id'])) {
                $media = ig_http('https://graph.instagram.com/' . rawurlencode($media['id']) . '?' . http_build_query([
                    'fields' => $fields,
                    'access_token' => $token,
                ]));
            }
            $type = $media['media_type'] ?? 'IMAGE';
            // u videa s licencovanou hudbou media_url chybí, náhled ale ano
            $src = $type === 'VIDEO' ? ($media['thumbnail_url'] ?? '') : ($media['media_url'] ?? '');
            $permalink = (string) ($media['permalink'] ?? '');
            $id = preg_replace('/\D/', '', (string) ($media['id'] ?? ''));
            if ($src === '' || $id === '' || strpos($permalink, 'https://www.instagram.com/') !== 0) {
                continue;
            }

            $file = $id . '.jpg';
            if (!is_file(IG_MEDIA_DIR . '/' . $file)) {
                ig_download($src, IG_MEDIA_DIR . '/' . $file);
            }
            $keep[$file] = true;
            $items[] = [
                'url' => $permalink,
                'image' => IG_MEDIA_URL . '/' . $file,
                'caption' => ig_short_caption($media['caption'] ?? ''),
                'type' => $type,
                'date' => $media['timestamp'] ?? null,
            ];
        } catch (Exception $e) {
            error_log('Instagram: příspěvek přeskočen: ' . $e->getMessage());
        }
    }

    if (!$items) {
        throw new RuntimeException('Instagram nevrátil žádné použitelné příspěvky.');
    }

    // smažeme obrázky příspěvků, které už ve feedu nejsou
    foreach (glob(IG_MEDIA_DIR . '/*.jpg') ?: [] as $path) {
        if (!isset($keep[basename($path)])) {
            @unlink($path);
        }
    }
    return $items;
}

// Při chybě nechá poslední stažené příspěvky a zkusí to znovu za IG_RETRY_AFTER
function ig_update_feed($feed)
{
    $now = time();
    $feed = is_array($feed) ? $feed : ['items' => []];
    try {
        $feed = [
            'items' => ig_fetch_media(ig_token()),
            'checked_at' => $now,
        ];
    } catch (Exception $e) {
        error_log('Instagram feed: ' . $e->getMessage());
        $feed['checked_at'] = $now - IG_CACHE_TTL + IG_RETRY_AFTER;
    }
    ig_write_json('feed.json', $feed);
    return $feed;
}

function ig_page($title, $message)
{
    $title = htmlspecialchars($title, ENT_QUOTES, 'UTF-8');
    $message = htmlspecialchars($message, ENT_QUOTES, 'UTF-8');
    header('Content-Type: text/html; charset=utf-8');
    echo <<<HTML
<!DOCTYPE html>
<html lang="cs">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>$title | Šnytárna</title>
    <link rel="stylesheet" href="/css/fonts.css" />
    <link rel="stylesheet" href="/styles.css" />
  </head>
  <body>
    <main class="legal">
      <div class="container legal-container">
        <header class="legal-head">
          <p class="legal-kicker">Instagram</p>
          <h1 class="legal-title">$title</h1>
          <p class="legal-lead">$message</p>
        </header>
        <footer class="legal-foot">
          <a class="legal-back" href="/">← Zpět na web</a>
        </footer>
      </div>
    </main>
  </body>
</html>
HTML;
    exit;
}
