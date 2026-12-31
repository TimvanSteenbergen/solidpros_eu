<?php
// Feedback-endpoint voor solidpros.eu (feedback zonder GitHub-login).
//
// De bezoeker POST het formulier (multipart/form-data) naar dit script;
// dit script maakt namens hem een issue aan in de GitHub-repo via de API
// en uploadt eventuele bijlagen (screenshot + document) naar de branch
// "feedback-bijlagen" in die repo, met links naar de bestanden in de
// issue-tekst. Het token staat in een config-bestand bij voorkeur BUITEN
// de webroot (nooit downloadbaar), met fallback naar api/config.php.
//
// Benodigde token-permissies (fine-grained, alleen deze repo):
// - Issues: Read and write   (issue aanmaken + bijwerken)
// - Contents: Read and write (bijlagen uploaden + branch aanmaken)
//
// Beveiliging:
// - honeypot-veld 'website' (bots vullen dit in; wordt stil genegeerd)
// - rate-limit: max 5 verzoeken per uur per IP
// - bijlagen max 1MB per bestand, bestandsnaam gesanitized
declare(strict_types=1);
header('Content-Type: application/json; charset=utf-8');

const MAX_ATTACHMENT_BYTES = 1048576; // 1MB
const ATTACHMENT_BRANCH = 'feedback-bijlagen';

function respond(int $status, array $data): void {
    http_response_code($status);
    echo json_encode($data);
    exit;
}

// Roept de GitHub API aan. Geeft [httpStatus, responseBody] terug.
function githubRequest(string $method, string $path, string $token, ?array $payload = null): array {
    $ch = curl_init('https://api.github.com' . $path);
    $headers = [
        'Authorization: Bearer ' . $token,
        'Accept: application/vnd.github+json',
        'User-Agent: solidpros-feedback', // verplicht door de GitHub API
    ];
    $options = [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_TIMEOUT => 20,
    ];
    if ($payload !== null) {
        $headers[] = 'Content-Type: application/json';
        $options[CURLOPT_HTTPHEADER] = $headers;
        $options[CURLOPT_POSTFIELDS] = json_encode($payload);
        $options[CURLOPT_CUSTOMREQUEST] = $method;
    } elseif ($method !== 'GET') {
        $options[CURLOPT_CUSTOMREQUEST] = $method;
    }
    curl_setopt_array($ch, $options);
    $raw = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $curlError = curl_error($ch);
    curl_close($ch);
    if ($raw === false) {
        error_log('solidpros-feedback: curl-fout bij ' . $method . ' ' . $path . ': ' . $curlError);
        return [0, ''];
    }
    return [$status, (string)$raw];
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

// Invoer: multipart/form-data (formulier met bijlagen) of JSON (oudere clients).
$contentType = $_SERVER['CONTENT_TYPE'] ?? '';
if (str_contains($contentType, 'application/json')) {
    $input = json_decode((string)file_get_contents('php://input'), true);
    if (!is_array($input)) {
        $input = [];
    }
} else {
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

// Bijlagen valideren (max 1MB per bestand, upload moet gelukt zijn).
$attachments = [];
foreach (['screenshot' => 'Screenshot', 'document' => 'Document'] as $field => $label) {
    $file = $_FILES[$field] ?? null;
    if (!is_array($file) || ($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        continue;
    }
    if (($file['error'] ?? 0) !== UPLOAD_ERR_OK) {
        respond(400, ['ok' => false, 'error' => $label . ': upload mislukt']);
    }
    if (($file['size'] ?? 0) > MAX_ATTACHMENT_BYTES) {
        respond(400, ['ok' => false, 'error' => $label . ': bestand is groter dan 1MB']);
    }
    // Bestandsnaam sanitizen: alleen letters, cijfers, punt, dash, underscore.
    $name = preg_replace('/[^A-Za-z0-9._-]/', '_', basename((string)$file['name']));
    if ($name === '' || $name === '.' || $name === '..') {
        $name = $field . '.bin';
    }
    $attachments[] = [
        'label' => $label,
        'name' => $name,
        'tmp' => (string)$file['tmp_name'],
    ];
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
[$status, $raw] = githubRequest('POST', '/repos/' . $repo . '/issues', $token, [
    'title' => '[feedback] ' . $title,
    'body'  => $body,
]);

if ($status !== 201) {
    error_log('solidpros-feedback: issue aanmaken faalde (HTTP ' . $status . '): ' . substr($raw, 0, 300));
    respond(502, ['ok' => false, 'error' => 'Registreren mislukt; probeer het later opnieuw']);
}

$issue = json_decode($raw, true);
$issueNumber = is_array($issue) ? ($issue['number'] ?? null) : null;

// Bijlagen uploaden naar de repo (branch feedback-bijlagen) en de links
// aan de issue-tekst toevoegen. Een mislukte bijlage laat de issue zelf
// intact; de fout wordt gelogd.
if ($attachments !== [] && is_int($issueNumber)) {
    // Zorg dat de branch bestaat; maak hem anders aan vanaf main.
    [$refStatus] = githubRequest('GET', '/repos/' . $repo . '/git/ref/heads/' . ATTACHMENT_BRANCH, $token);
    if ($refStatus === 404) {
        [$mainStatus, $mainRaw] = githubRequest('GET', '/repos/' . $repo . '/git/ref/heads/main', $token);
        $mainRef = json_decode($mainRaw, true);
        $mainSha = is_array($mainRef) ? ($mainRef['object']['sha'] ?? null) : null;
        if ($mainStatus === 200 && is_string($mainSha)) {
            githubRequest('POST', '/repos/' . $repo . '/git/refs', $token, [
                'ref' => 'refs/heads/' . ATTACHMENT_BRANCH,
                'sha' => $mainSha,
            ]);
        } else {
            error_log('solidpros-feedback: main-ref ophalen faalde (HTTP ' . $mainStatus . ')');
        }
    }

    $links = [];
    foreach ($attachments as $attachment) {
        $content = file_get_contents($attachment['tmp']);
        if ($content === false) {
            error_log('solidpros-feedback: bijlage lezen faalde: ' . $attachment['name']);
            continue;
        }
        $path = 'feedback/' . $issueNumber . '/' . $attachment['name'];
        [$upStatus, $upRaw] = githubRequest('PUT', '/repos/' . $repo . '/contents/' . $path, $token, [
            'message' => 'Feedback-bijlage bij issue #' . $issueNumber . ': ' . $attachment['name'],
            'content' => base64_encode($content),
            'branch' => ATTACHMENT_BRANCH,
        ]);
        if ($upStatus === 200 || $upStatus === 201) {
            $links[] = '- ' . $attachment['label'] . ': https://github.com/' . $repo
                . '/blob/' . ATTACHMENT_BRANCH . '/' . $path;
        } else {
            error_log('solidpros-feedback: bijlage uploaden faalde (HTTP ' . $upStatus . '): '
                . $attachment['name'] . ' — ' . substr($upRaw, 0, 200));
        }
    }

    if ($links !== []) {
        [$patchStatus, $patchRaw] = githubRequest('PATCH', '/repos/' . $repo . '/issues/' . $issueNumber, $token, [
            'body' => $body . "\n\n---\nBijlagen:\n" . implode("\n", $links),
        ]);
        if ($patchStatus !== 200) {
            error_log('solidpros-feedback: issue bijwerken met bijlagelinks faalde (HTTP '
                . $patchStatus . '): ' . substr($patchRaw, 0, 200));
        }
    }
}

respond(201, ['ok' => true, 'issue' => $issueNumber]);
