<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

silabs_send_security_headers();

if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
    http_response_code(405);
    exit;
}

$items = array_map(static function (array $p): array {
    return [
        'id' => (string) ($p['id'] ?? ''),
        'slug' => (string) ($p['slug'] ?? ''),
        'name' => (string) ($p['name'] ?? ''),
        'category' => (string) ($p['category'] ?? ''),
        'shareEnabled' => ($p['shareEnabled'] ?? true) !== false,
        'sharePitch' => (string) ($p['sharePitch'] ?? ''),
        'shareUrl' => (string) ($p['shareUrl'] ?? ''),
        'targetUrl' => (string) ($p['targetUrl'] ?? ''),
        'isBuiltin' => !empty($p['isBuiltin']),
    ];
}, silabs_build_product_shares_payload(false));

header('Content-Type: application/json; charset=utf-8');
echo json_encode(['products' => $items], JSON_UNESCAPED_SLASHES);
