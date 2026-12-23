<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

silabs_send_security_headers();

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    exit;
}

header('Content-Type: application/json; charset=utf-8');
echo json_encode(silabs_public_apks_payload(), JSON_UNESCAPED_SLASHES);
