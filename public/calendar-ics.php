<?php
header('Content-Type: text/calendar; charset=utf-8');
header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');
header('Access-Control-Allow-Origin: *');

$icsUrl = 'https://calendar.google.com/calendar/ical/1e8710d6b9d7be2bc83d20d1dbad058c0eeb2cac2431029cee807ab7b3cb9318%40group.calendar.google.com/public/basic.ics';

if (function_exists('curl_init')) {
    $ch = curl_init($icsUrl);
    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
    curl_setopt($ch, CURLOPT_FOLLOWLOCATION, true);
    curl_setopt($ch, CURLOPT_TIMEOUT, 10);
    curl_setopt($ch, CURLOPT_USERAGENT, 'EnElLugarSantisimoWeb/1.0');
    $body = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($body !== false && $httpCode >= 200 && $httpCode < 300) {
        echo $body;
        exit;
    }
}

$ctx = stream_context_create([
    'http' => [
        'method' => 'GET',
        'timeout' => 10,
        'header' => "User-Agent: EnElLugarSantisimoWeb/1.0\r\n",
    ],
]);
$fallback = @file_get_contents($icsUrl, false, $ctx);
if ($fallback !== false) {
    echo $fallback;
    exit;
}

http_response_code(502);
header('Content-Type: text/plain; charset=utf-8');
echo 'Unable to fetch Google Calendar ICS.';
