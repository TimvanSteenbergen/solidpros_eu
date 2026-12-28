<?php
// Feedback-endpoint voor solidpros.eu (issue: feedback zonder GitHub-login).
//
// De bezoeker POST het formulier naar dit script; dit script maakt namens
// hem een issue aan in de GitHub-repo via de API. Het token staat in een
// config-bestand bij voorkeur BUITEN de webroot (nooit downloadbaar),
// met fallback naar api/config.php (staat in .gitignore).
//
// Beveiliging:
// - honeypot-veld 'website' (bots vullen dit in; wordt stil genegeerd)
// - rate-limit: max 5 verzoeken per uur per IP
// - fine-grained token met alleen Issues:write op deze ene repo
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');

function respond(int $status, array $data): void {
    http_response_code($status);
    echo json_encode($data);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    respond(405, ['ok' => false, 'error' => 'Alleen POST is toegestaan']);
}

// Config laden. Volgorde (eerste die bestaat wint):
// 1. pad uit de omgevingsvariabele SOLIDPROS_FEEDBACK_CONFIG (expliciet)
// 2. één map boven de webroot: solidpros-feedback-config.php — dan kan het
//    bestand nooit via HTTP gedownload worden, ook niet bij misconfiguratie
// 3. fallback: api/config.php naast dit script (staat in .gitignore)
$configPaths = [];
$envPath = getenv('SOLIDPROS_FEEDBACK_CONFIG');
if (is_string($envPath) && $envPath !== '') {
    $configPaths[] = $envPath;
}
$documentRoot = $_SERVER['DOCUMENT_ROOT'] ?? '';
if (is_string($documentRoot) && $documentRoot !== '') {
    // rtrim voorkomt dat een trailing slash dirname() op het verkeerde pad zet.
    $configPaths[] = dirname(rtrim($documentRoot, '/\\')) . '/solidpros-feedback-config.php';
}
$configPaths[] = __DIR__ . '/config.php';

$config = null;
foreach ($configPaths as $path) {
    if (is_file($path)) {
        $config = require $path;
        break;
    }
}
if (!is_array($config)) {
    respond(500, ['ok' => false, 'error' => 'Server is niet geconfigureerd (config ontbreekt)']);
}

$token = $config['token'] ?? '';
$repo  = $config['repo']  ?? 'TimvanSteenbergen/solidpros_eu';
if (!is_string($token) || $token === '') {
    respond(500, ['ok' => false, 'error' => 'Server is niet geconfigureerd']);
}

$input = json_decode((string)file_get_contents('php://input'), true);
if (!is_array($input)) {
    $input = $_POST;
}

// Honeypot: stil doen alsof het gelukt is, maar niets aanmaken.
if (!empty($input['website'])) {
    respond(200, ['ok' => true]);
}

$title = trim((string)($input['title'] ?? ''));
$body  = trim((string)($input['body'] ?? ''));
if ($title === '' || strlen($title) > 200 || strlen($body) > 8000) {
    respond(400, ['ok' => false, 'error' => 'Ongeldige invoer']);
}

// Rate-limit: max 5 verzoeken per uur per IP-adres.
$ip = $_SERVER['REMOTE_ADDR'] ?? 'unknown';
$rateFile = sys_get_temp_dir() . '/solidpros-feedback-' . md5($ip) . '.json';
$now = time();
$hits = [];
if (is_file($rateFile)) {
    $decoded = json_decode((string)file_get_contents($rateFile), true);
    if (is_array($decoded)) {
        $hits = $decoded;
    }
}
$hits = array_values(array_filter($hits, fn($t) => is_int($t) && $now - $t < 3600));
if (count($hits) >= 5) {
    respond(429, ['ok' => false, 'error' => 'Te veel verzoeken; probeer het later opnieuw']);
}
$hits[] = $now;
file_put_contents($rateFile, json_encode($hits));

// Issue aanmaken via de GitHub API.
$payload = json_encode([
    'title' => '[feedback] ' . $title,
    'body'  => $body,
]);

$ch = curl_init('https://api.github.com/repos/' . $repo . '/issues');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_HTTPHEADER => [
        'Authorization: Bearer ' . $token,
        'Accept: application/vnd.github+json',
        'Content-Type: application/json',
        'User-Agent: solidpros-feedback', // verplicht door de GitHub API
    ],
    CURLOPT_POSTFIELDS => $payload,
    CURLOPT_TIMEOUT => 15,
]);
$raw = curl_exec($ch);
$status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
$curlError = curl_error($ch);
curl_close($ch);

if ($raw === false || $status !== 201) {
    error_log('solidpros-feedback: GitHub API faalde (HTTP ' . $status . '): '
        . ($curlError !== '' ? $curlError : substr((string)$raw, 0, 300)));
    respond(502, ['ok' => false, 'error' => 'Registreren mislukt; probeer het later opnieuw']);
}

respond(201, ['ok' => true]);
