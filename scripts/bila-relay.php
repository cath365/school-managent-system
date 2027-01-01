<?php
/* SchoolDesk payment relay for Hostinger.
   Bila takes calls only from internet addresses (IPs) on the account's allowlist, and SchoolDesk's own host has no fixed address.
   SchoolDesk calls this file, and this file calls Bila from the hosting plan's fixed address.

   It passes on only these calls: list wallets, ask a phone for a payment, check a payment, and for schools' own balances: add a school, look schools up,
   and ask for the link to a school's pages at Bila. It cannot send money out.
   A payment for a school carries the school's name in the Bila-Merchant header. Without it Bila would put the school's fees in the platform's own wallet,
   so a name that isn't readable is turned away here, never left out.
   It keeps nothing: the Bila key comes with each call from SchoolDesk, and no key, phone number or amount is written down.
   The relay key is in <home folder>/schooldesk-relay/key.php, outside the part of the server the web can open. */

ini_set('display_errors', '0');
const UPSTREAM = ['live' => 'https://api.usebila.com', 'sandbox' => 'https://sandbox.usebila.com'];
const ALLOWED = [
    ['GET',  '#^/accounts$#D'],
    ['POST', '#^/collections/mobile-money$#D'],
    ['GET',  '#^/collections/status/[A-Za-z0-9_-]{1,100}$#D'],
    ['GET',  '#^/merchants$#D'],
    ['POST', '#^/merchants$#D'],
    ['POST', '#^/merchants/test-setup$#D'], // Bila takes these two on its test system only
    ['POST', '#^/merchants/[A-Za-z0-9]{10,60}/test-status$#D'],
    ['GET',  '#^/merchants/[A-Za-z0-9]{10,60}$#D'],
    ['POST', '#^/merchants/[A-Za-z0-9]{10,60}/(visit|money)$#D'],
];
const MAX_BODY = 65536;

function answer($status, $message)
{
    http_response_code($status);
    header('Content-Type: application/json');
    echo json_encode(['status' => false, 'relay' => true, 'message' => $message]);
    exit;
}

header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$path = explode('?', $_SERVER['REQUEST_URI'] ?? '/', 2)[0];
$folder = rtrim(str_replace('\\', '/', dirname($_SERVER['SCRIPT_NAME'] ?? '/')), '/'); // works in a plain folder too, not only on a subdomain
if ($folder !== '' && strpos($path, $folder . '/') === 0) $path = substr($path, strlen($folder));

if ($method === 'GET' && $path === '/health') {
    header('Content-Type: text/plain');
    echo 'ok';
    exit;
}

$https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
if (!$https) answer(403, 'The relay address must start with https.');

$allowed = false;
if (preg_match('#^/(live|sandbox)/api/v1/bila(/.*)$#D', $path, $m)) {
    foreach (ALLOWED as [$verb, $pattern]) if ($verb === $method && preg_match($pattern, $m[2])) $allowed = true;
}
if (!$allowed) answer(404, 'Not a Bila address.');

$home = preg_match('#^/home/[^/]+#', __DIR__, $h) ? $h[0] : (string)getenv('HOME');
$file = $home . '/schooldesk-relay/key.php';
$key = is_readable($file) ? require $file : '';
if (!is_string($key) || strlen($key) < 24) answer(500, 'The relay has no key yet. Check that schooldesk-relay/key.php is in the home folder.');
if (!hash_equals($key, (string)($_SERVER['HTTP_X_RELAY_KEY'] ?? ''))) answer(401, 'The relay key is missing or wrong.');

$url = UPSTREAM[$m[1]] . '/api/v1/bila' . $m[2];
$query = [];
foreach (['page', 'perPage'] as $k) if (isset($_GET[$k]) && is_string($_GET[$k]) && preg_match('/^\d{1,4}$/D', $_GET[$k])) $query[$k] = $_GET[$k];
if ($query) $url .= '?' . http_build_query($query);

$headers = ['Accept: application/json'];
$bila = (string)($_SERVER['HTTP_X_API_KEY'] ?? '');
if (preg_match('/^[\x21-\x7e]{1,300}$/D', $bila)) $headers[] = 'x-api-key: ' . $bila;
if (isset($_SERVER['HTTP_BILA_MERCHANT'])) {
    $merchant = (string)$_SERVER['HTTP_BILA_MERCHANT'];
    if (!preg_match('/^[A-Za-z0-9]{10,60}$/D', $merchant)) answer(400, 'The school\'s name for this payment is not readable.');
    $headers[] = 'Bila-Merchant: ' . $merchant;
}

$ch = curl_init($url);
if ($method === 'POST') {
    $body = (string)file_get_contents('php://input', false, null, 0, MAX_BODY + 1);
    if (strlen($body) > MAX_BODY) answer(413, 'That call is too long.');
    $headers[] = 'Content-Type: application/json';
    curl_setopt($ch, CURLOPT_POST, true);
    curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
}
curl_setopt_array($ch, [
    CURLOPT_HTTPHEADER => $headers,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT => 20, // SchoolDesk itself waits 25 seconds
    CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
    CURLOPT_IPRESOLVE => CURL_IPRESOLVE_V4, // always the one address that is on Bila's list
]);
$text = curl_exec($ch);
$status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
if ($text === false || $status === 0) answer(502, curl_errno($ch) === CURLE_OPERATION_TIMEDOUT ? 'Bila did not answer in time.' : 'Bila could not be reached.');

http_response_code($status);
header('Content-Type: ' . (curl_getinfo($ch, CURLINFO_CONTENT_TYPE) ?: 'application/json'));
echo $text;
