<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

silabs_send_security_headers();

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    exit;
}

$appId = isset($_GET['app']) && is_string($_GET['app']) ? strtolower(trim($_GET['app'])) : '';
$apkPath = silabs_resolve_apk_path($appId);
$apks = silabs_read_apks();
$entry = $apks[$appId] ?? null;

if ($apkPath === null || !is_array($entry) || !silabs_valid_apk_file($apkPath)) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'APK package not uploaded yet.';
    exit;
}

$safeVer = preg_replace('/[^A-Za-z0-9._-]/', '', (string) ($entry['version'] ?? ''));
$downloadName = 'silabs-' . $appId . ($safeVer !== '' ? '-v' . $safeVer : '') . '.apk';
$size = filesize($apkPath);

if (ob_get_level() > 0) {
    ob_end_clean();
}

header('Content-Type: application/vnd.android.package-archive');
header('Content-Disposition: attachment; filename="' . $downloadName . '"');
if (is_int($size)) {
    header('Content-Length: ' . $size);
}

readfile($apkPath);
exit;
