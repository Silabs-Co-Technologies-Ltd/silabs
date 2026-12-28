<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

silabs_send_security_headers();

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    exit;
}

$clientIp = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
if (silabs_check_rate_limit('enquiry', $clientIp, 12, 600, true)) {
    http_response_code(429);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Too many enquiries submitted recently. Please try again shortly.']);
    exit;
}

$raw = file_get_contents('php://input');
if (!is_string($raw) || strlen($raw) > 16384) {
    http_response_code(400);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Invalid payload size.']);
    exit;
}

$body = json_decode($raw, true);
if (!is_array($body)) {
    http_response_code(400);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Invalid JSON payload.']);
    exit;
}

$name = silabs_clean_text((string) ($body['name'] ?? ''), 80);
$email = silabs_clean_text((string) ($body['email'] ?? ''), 100);
$service = silabs_clean_text((string) ($body['service'] ?? 'Other enquiry'), 60) ?: 'Other enquiry';
$stage = silabs_clean_text((string) ($body['stage'] ?? 'Not specified'), 60) ?: 'Not specified';
$budget = silabs_clean_text((string) ($body['budget'] ?? 'Prefer to discuss'), 60) ?: 'Prefer to discuss';
$message = silabs_clean_multiline((string) ($body['message'] ?? ''), 500);
$channel = ($body['channel'] ?? '') === 'email' ? 'email' : 'whatsapp';

if (strlen($name) < 2 || strlen($message) < 5) {
    http_response_code(400);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Provide your name and project details.']);
    exit;
}
if ($email !== '' && filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
    http_response_code(400);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['error' => 'Provide a valid email address.']);
    exit;
}

$ws = silabs_read_workspace();
$customers = is_array($ws['customers'] ?? null) ? $ws['customers'] : [];
$nowIso = gmdate('c');
$today = gmdate('Y-m-d');

foreach ($customers as $existing) {
    if (!is_array($existing)) {
        continue;
    }
    $srcEnq = $existing['sourceEnquiry'] ?? null;
    if (
        ($existing['source'] ?? '') === 'website_' . $channel
        && ($existing['contactName'] ?? '') === $name
        && ($existing['product'] ?? '') === $service
        && is_array($srcEnq)
        && ($srcEnq['message'] ?? '') === $message
        && (time() - (int) strtotime((string) ($srcEnq['receivedAt'] ?? ''))) < 120
    ) {
        header('Content-Type: application/json; charset=utf-8');
        echo json_encode(['ok' => true, 'id' => (string) ($existing['id'] ?? ''), 'duplicate' => true]);
        exit;
    }
}

$leadId = 'cus_' . bin2hex(random_bytes(5));
$channelLabel = $channel === 'email' ? 'Email' : 'WhatsApp';
$lead = [
    'id' => $leadId,
    'name' => $name,
    'contactName' => $name,
    'email' => $email,
    'phone' => '',
    'product' => $service,
    'status' => 'Lead',
    'ownerRole' => 'cmo',
    'accountValue' => silabs_parse_budget_value($budget),
    'notes' => $channelLabel . ' enquiry (' . $stage . ' · ' . $budget . '): ' . substr($message, 0, 220),
    'source' => 'website_' . $channel,
    'sourceEnquiry' => [
        'stage' => $stage,
        'budget' => $budget,
        'channel' => $channel,
        'message' => $message,
        'receivedAt' => $nowIso,
    ],
    'createdAt' => $today,
    'updatedAt' => $today,
];

array_unshift($customers, $lead);
$ws['customers'] = array_slice($customers, 0, 200);
silabs_save_workspace($ws);
silabs_log_audit(['displayName' => 'Website Visitor', 'workspaceRole' => 'public'], 'ENQUIRY_LEAD_CAPTURED', $name . ' (' . $service . ' via ' . $channel . ')');

http_response_code(201);
header('Content-Type: application/json; charset=utf-8');
echo json_encode(['ok' => true, 'id' => $leadId]);
