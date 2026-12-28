<?php
declare(strict_types=1);

const SILABS_DATA_DIR = __DIR__ . DIRECTORY_SEPARATOR . 'data';
const SILABS_ANALYTICS_FILE = SILABS_DATA_DIR . DIRECTORY_SEPARATOR . 'analytics.json';
const SILABS_ADMIN_FILE = SILABS_DATA_DIR . DIRECTORY_SEPARATOR . 'admin.json';
const SILABS_USERS_FILE = SILABS_DATA_DIR . DIRECTORY_SEPARATOR . 'users.json';
const SILABS_NOTICES_FILE = SILABS_DATA_DIR . DIRECTORY_SEPARATOR . 'notices.json';
const SILABS_UPLOADS_DIR = __DIR__ . DIRECTORY_SEPARATOR . 'uploads';
const SILABS_APKS_FILE = SILABS_DATA_DIR . DIRECTORY_SEPARATOR . 'apks.json';
const SILABS_MAX_APK_BYTES = 104857600; // 100 MB

const SILABS_BUILTIN_APPS = [
    'ovaai' => [
        'name' => 'OvaAI',
        'category' => 'MOBILE APPLICATION · ANDROID',
        'description' => 'OvaAI is a simple, accessible photo-editing application designed to help everyone create better-looking photographs without needing professional design or editing skills.',
    ],
    'minimids' => [
        'name' => 'Minimids',
        'category' => 'MOBILE APPLICATION · ANDROID',
        'description' => 'Lightweight Android application crafted by Silabs for focused everyday mobile workflows.',
    ],
];
const SILABS_ALLOWED_APPS = [
    'ovaai' => 'OvaAI',
    'minimids' => 'Minimids',
];
const SILABS_APP_SLUG_RE = '/^[a-z0-9][a-z0-9-]{1,39}$/';
const SILABS_RESERVED_APP_SLUGS = ['custom', '__custom__', 'all', 'index', 'download', 'apks'];

const SILABS_ALLOWED_EVENTS = [
    'page_view',
    'director_share',
    'enquiry_whatsapp',
    'enquiry_email',
    'product_click',
    'product_share',
];
const SILABS_ALLOWED_ROLES = ['admin', 'editor', 'viewer'];
const SILABS_INTER_ROLE_KEYS = ['admin', 'ceo', 'coo', 'cfo', 'ciso', 'cpo', 'cmo', 'chro'];
const SILABS_REQUEST_STATUSES = ['Open', 'In Review', 'Approved', 'Completed', 'Declined'];
const SILABS_WORKSPACE_FILE = SILABS_DATA_DIR . DIRECTORY_SEPARATOR . 'workspace.json';
const SILABS_AUDIT_FILE = SILABS_DATA_DIR . DIRECTORY_SEPARATOR . 'audit.json';

const SILABS_WORKSPACE_ROLES = [
    'admin' => [
        'label' => 'System Administrator',
        'short' => 'Admin',
        'defaultTab' => 'workspace',
        'defaultWorkspace' => 'admin',
        'summary' => 'Full platform governance, user access, APK releases, backups, and cross-department oversight.',
    ],
    'ceo' => [
        'label' => 'Chief Executive Officer & Chief Technology Officer (CEO & CTO)',
        'short' => 'CEO & CTO',
        'defaultTab' => 'workspace',
        'defaultWorkspace' => 'ceo',
        'summary' => 'Enterprise leadership, engineering architecture, R&D roadmaps, and company-wide scorecards.',
    ],
    'coo' => [
        'label' => 'Chief Operating Officer (COO)',
        'short' => 'COO',
        'defaultTab' => 'workspace',
        'defaultWorkspace' => 'coo',
        'summary' => 'Daily SOP execution, operational KPIs, vendor coordination, and delivery SLAs.',
    ],
    'cfo' => [
        'label' => 'Chief Financial Officer (CFO)',
        'short' => 'CFO',
        'defaultTab' => 'workspace',
        'defaultWorkspace' => 'cfo',
        'summary' => 'Cash flow ledger, revenue & expense tracking, budget allocations, and NGN invoice tools.',
    ],
    'ciso' => [
        'label' => 'Chief Communications Officer & CISO',
        'short' => 'Comms & CISO',
        'defaultTab' => 'workspace',
        'defaultWorkspace' => 'ciso',
        'summary' => 'Cybersecurity audits, NDPR compliance register, incident response, and stakeholder communications.',
    ],
    'cpo' => [
        'label' => 'Chief Project Officer (CPO)',
        'short' => 'CPO',
        'defaultTab' => 'workspace',
        'defaultWorkspace' => 'cpo',
        'summary' => 'Project delivery board, milestone completion, timelines, and client implementation tracking.',
    ],
    'cmo' => [
        'label' => 'Chief Marketing Officer (CMO)',
        'short' => 'CMO',
        'defaultTab' => 'workspace',
        'defaultWorkspace' => 'cmo',
        'summary' => 'Sales lead pipeline, commercial partnerships, deal values, and conversion campaigns.',
    ],
    'chro' => [
        'label' => 'Chief Human Resources Officer (CHRO)',
        'short' => 'CHRO',
        'defaultTab' => 'workspace',
        'defaultWorkspace' => 'chro',
        'summary' => 'Staff directory, onboarding status, leave management, and recruitment pipeline.',
    ],
    'general' => [
        'label' => 'General Team Member',
        'short' => 'Team',
        'defaultTab' => 'overview',
        'defaultWorkspace' => 'overview',
        'summary' => 'Analytics overview, executive share links, team notices, and APK release directory.',
    ],
];

function silabs_send_security_headers(): void
{
    header('X-Content-Type-Options: nosniff');
    header('X-Download-Options: noopen');
    header('Referrer-Policy: strict-origin-when-cross-origin');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
    header('Cross-Origin-Opener-Policy: same-origin');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (strtolower((string) ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https');
    if ($isHttps) {
        header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
    }
}

function silabs_check_rate_limit(string $bucket, string $identifier, int $maxCount, int $windowSeconds, bool $increment = true): bool
{
    silabs_ensure_data_dir();
    $filePath = SILABS_DATA_DIR . DIRECTORY_SEPARATOR . 'rate_limits.json';
    $key = $bucket . ':' . hash('sha256', $identifier !== '' ? $identifier : 'unknown');
    $now = time();

    $handle = fopen($filePath, 'c+b');
    if ($handle === false) {
        return false;
    }
    if (!flock($handle, LOCK_EX)) {
        fclose($handle);
        return false;
    }
    $raw = stream_get_contents($handle);
    $data = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
    if (!is_array($data)) {
        $data = [];
    }
    foreach ($data as $k => $entry) {
        if (!is_array($entry) || ($now - (int) ($entry['start'] ?? 0)) > max($windowSeconds, 900)) {
            unset($data[$k]);
        }
    }
    $entry = $data[$key] ?? ['count' => 0, 'start' => $now];
    if (($now - (int) ($entry['start'] ?? 0)) > $windowSeconds) {
        $entry = ['count' => 0, 'start' => $now];
    }
    $limited = ((int) $entry['count']) >= $maxCount;
    if ($increment && !$limited) {
        $entry['count'] = ((int) $entry['count']) + 1;
        $data[$key] = $entry;
    }
    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, (string) json_encode($data));
    fflush($handle);
    flock($handle, LOCK_UN);
    fclose($handle);
    return $limited;
}

function silabs_ensure_data_dir(): void
{
    if (!is_dir(SILABS_DATA_DIR)) {
        mkdir(SILABS_DATA_DIR, 0750, true);
    }
}

function silabs_clean_text(string $value, int $maxLen = 120): string
{
    $clean = preg_replace('/[\x00-\x1F\x7F]+/u', ' ', $value);
    $clean = trim((string) $clean);
    if (function_exists('mb_substr')) {
        return mb_substr($clean, 0, $maxLen, 'UTF-8');
    }
    return substr($clean, 0, $maxLen);
}

function silabs_clean_multiline(string $value, int $maxLen = 600): string
{
    $clean = preg_replace('/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]+/u', ' ', $value);
    $clean = trim((string) $clean);
    if (function_exists('mb_substr')) {
        return mb_substr($clean, 0, $maxLen, 'UTF-8');
    }
    return substr($clean, 0, $maxLen);
}

function silabs_read_json(string $filePath, array $fallback): array
{
    if (!is_file($filePath)) {
        return $fallback;
    }
    $handle = fopen($filePath, 'rb');
    if ($handle === false) {
        return $fallback;
    }
    flock($handle, LOCK_SH);
    $contents = stream_get_contents($handle);
    flock($handle, LOCK_UN);
    fclose($handle);

    if (!is_string($contents) || $contents === '') {
        return $fallback;
    }
    $decoded = json_decode($contents, true);
    return is_array($decoded) ? $decoded : $fallback;
}

function silabs_write_json(string $filePath, array $data): bool
{
    silabs_ensure_data_dir();
    $encoded = json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    if ($encoded === false) {
        return false;
    }
    $handle = fopen($filePath, 'c+b');
    if ($handle === false) {
        return false;
    }
    if (!flock($handle, LOCK_EX)) {
        fclose($handle);
        return false;
    }
    ftruncate($handle, 0);
    rewind($handle);
    $written = fwrite($handle, $encoded);
    fflush($handle);
    flock($handle, LOCK_UN);
    fclose($handle);
    return $written !== false;
}

function silabs_default_analytics(): array
{
    return [
        'totals' => [
            'page_view' => 0,
            'director_share' => 0,
            'enquiry_whatsapp' => 0,
            'enquiry_email' => 0,
            'product_click' => 0,
            'product_share' => 0,
        ],
        'daily' => [],
        'directors' => [],
        'products' => [],
        'productClicks' => [],
        'productShares' => [],
        'services' => [],
        'referrers' => [],
        'devices' => [],
        'paths' => [],
        'recent' => [],
        'updatedAt' => gmdate('c'),
    ];
}

function silabs_record_event(array $payload): void
{
    $type = isset($payload['type']) && is_string($payload['type']) ? $payload['type'] : '';
    if (!in_array($type, SILABS_ALLOWED_EVENTS, true)) {
        return;
    }

    $label = silabs_clean_text((string) ($payload['label'] ?? ''), 120);
    $path = silabs_clean_text((string) ($payload['path'] ?? '/'), 120);
    $referrer = silabs_clean_text((string) ($payload['referrer'] ?? 'Direct'), 120);
    $device = silabs_clean_text((string) ($payload['device'] ?? 'Desktop'), 24);
    if ($referrer === '') {
        $referrer = 'Direct';
    }
    if ($path === '') {
        $path = '/';
    }
    if (!in_array($device, ['Desktop', 'Mobile', 'Tablet'], true)) {
        $device = 'Desktop';
    }

    silabs_ensure_data_dir();
    $handle = fopen(SILABS_ANALYTICS_FILE, 'c+b');
    if ($handle === false) {
        return;
    }
    if (!flock($handle, LOCK_EX)) {
        fclose($handle);
        return;
    }

    $raw = stream_get_contents($handle);
    $data = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
    if (!is_array($data)) {
        $data = silabs_default_analytics();
    }
    foreach (SILABS_ALLOWED_EVENTS as $evt) {
        if (!isset($data['totals'][$evt])) {
            $data['totals'][$evt] = 0;
        }
    }

    $today = gmdate('Y-m-d');
    if (!isset($data['daily'][$today]) || !is_array($data['daily'][$today])) {
        $data['daily'][$today] = [
            'page_view' => 0,
            'director_share' => 0,
            'enquiries' => 0,
            'product_click' => 0,
        ];
    }

    $data['totals'][$type] = (int) ($data['totals'][$type] ?? 0) + 1;

    if ($type === 'page_view') {
        $data['daily'][$today]['page_view']++;
        $data['paths'][$path] = (int) ($data['paths'][$path] ?? 0) + 1;
        $data['referrers'][$referrer] = (int) ($data['referrers'][$referrer] ?? 0) + 1;
        $data['devices'][$device] = (int) ($data['devices'][$device] ?? 0) + 1;
    } elseif ($type === 'director_share') {
        $data['daily'][$today]['director_share']++;
        if ($label !== '') {
            $data['directors'][$label] = (int) ($data['directors'][$label] ?? 0) + 1;
        }
    } elseif ($type === 'product_click' || $type === 'product_share') {
        if ($type === 'product_click') {
            $data['daily'][$today]['product_click']++;
            if ($label !== '') {
                $data['productClicks'][$label] = (int) ($data['productClicks'][$label] ?? 0) + 1;
            }
        } elseif ($label !== '') {
            $data['productShares'][$label] = (int) ($data['productShares'][$label] ?? 0) + 1;
        }
        if ($label !== '') {
            $data['products'][$label] = (int) ($data['products'][$label] ?? 0) + 1;
        }
    } elseif ($type === 'enquiry_whatsapp' || $type === 'enquiry_email') {
        $data['daily'][$today]['enquiries']++;
        if ($label !== '') {
            $data['services'][$label] = (int) ($data['services'][$label] ?? 0) + 1;
        }
    }

    if (count($data['daily']) > 60) {
        ksort($data['daily']);
        $data['daily'] = array_slice($data['daily'], -60, null, true);
    }

    $recent = is_array($data['recent'] ?? null) ? $data['recent'] : [];
    array_unshift($recent, [
        'type' => $type,
        'label' => $label !== '' ? $label : $path,
        'device' => $device,
        'referrer' => $referrer,
        'timestamp' => gmdate('c'),
    ]);
    $data['recent'] = array_slice($recent, 0, 40);
    $data['updatedAt'] = gmdate('c');

    ftruncate($handle, 0);
    rewind($handle);
    fwrite($handle, (string) json_encode($data, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES));
    fflush($handle);
    flock($handle, LOCK_UN);
    fclose($handle);
}

function silabs_env_admin_password(): string
{
    $env = getenv('ANALYTICS_ADMIN_PASSWORD');
    return is_string($env) ? trim($env) : '';
}

function silabs_env_admin_user(): string
{
    $env = getenv('ANALYTICS_ADMIN_USER');
    $clean = is_string($env) ? silabs_clean_text($env, 60) : '';
    return $clean !== '' ? $clean : 'admin';
}

function silabs_read_users(): array
{
    $data = silabs_read_json(SILABS_USERS_FILE, []);
    $users = isset($data['users']) && is_array($data['users']) ? $data['users'] : [];

    if (empty($users) && is_file(SILABS_ADMIN_FILE)) {
        $legacy = silabs_read_json(SILABS_ADMIN_FILE, []);
        if (!empty($legacy['username']) && !empty($legacy['passwordHash'])) {
            $migrated = [
                'id' => 'usr_' . bin2hex(random_bytes(6)),
                'username' => silabs_clean_text((string) $legacy['username'], 40),
                'displayName' => silabs_clean_text((string) $legacy['username'], 80),
                'role' => 'admin',
                'active' => true,
                'passwordHash' => (string) $legacy['passwordHash'],
                'createdAt' => (string) ($legacy['createdAt'] ?? gmdate('c')),
            ];
            $users = [$migrated];
            silabs_write_json(SILABS_USERS_FILE, ['users' => $users]);
        }
    }

    return $users;
}

function silabs_save_users(array $users): bool
{
    return silabs_write_json(SILABS_USERS_FILE, ['users' => array_values($users)]);
}

function silabs_portal_is_configured(): bool
{
    return silabs_env_admin_password() !== '' || count(silabs_read_users()) > 0;
}

function silabs_authenticate_user(string $username, string $password): ?array
{
    $cleanUser = silabs_clean_text($username, 60);
    $envPass = silabs_env_admin_password();

    if ($envPass !== '') {
        $expectedUser = silabs_env_admin_user();
        if (
            hash_equals(strtolower($expectedUser), strtolower($cleanUser)) &&
            hash_equals(hash('sha256', $envPass), hash('sha256', $password))
        ) {
            return [
                'id' => 'env-admin',
                'username' => $expectedUser,
                'displayName' => 'Workspace Administrator',
                'role' => 'admin',
                'workspaceRole' => 'admin',
                'active' => true,
                'envManaged' => true,
            ];
        }
    }

    foreach (silabs_read_users() as $user) {
        if (empty($user['active'])) {
            continue;
        }
        $storedName = (string) ($user['username'] ?? '');
        $storedHash = (string) ($user['passwordHash'] ?? '');
        if ($storedName !== '' && hash_equals(strtolower($storedName), strtolower($cleanUser)) && password_verify($password, $storedHash)) {
            $role = in_array((string) ($user['role'] ?? ''), SILABS_ALLOWED_ROLES, true) ? (string) $user['role'] : 'viewer';
            $wsRole = silabs_normalize_workspace_role((string) ($user['workspaceRole'] ?? ''), $role);
            return [
                'id' => (string) ($user['id'] ?? ''),
                'username' => $storedName,
                'displayName' => (string) ($user['displayName'] ?? $storedName),
                'role' => $role,
                'workspaceRole' => $wsRole,
                'active' => true,
                'envManaged' => false,
            ];
        }
    }

    return null;
}

function silabs_normalize_workspace_role(string $wsRole, string $accessRole): string
{
    $clean = strtolower(trim($wsRole));
    if (isset(SILABS_WORKSPACE_ROLES[$clean])) {
        if ($clean === 'admin' && $accessRole !== 'admin') {
            return 'general';
        }
        return $clean;
    }
    return $accessRole === 'admin' ? 'admin' : 'general';
}

function silabs_resolve_session_user(string $uid): ?array
{
    if ($uid === '') {
        return null;
    }
    if ($uid === 'env-admin' && silabs_env_admin_password() !== '') {
        return [
            'id' => 'env-admin',
            'username' => silabs_env_admin_user(),
            'displayName' => 'Workspace Administrator',
            'role' => 'admin',
            'workspaceRole' => 'admin',
            'active' => true,
            'envManaged' => true,
        ];
    }
    foreach (silabs_read_users() as $user) {
        if ((string) ($user['id'] ?? '') === $uid && !empty($user['active'])) {
            $role = in_array((string) ($user['role'] ?? ''), SILABS_ALLOWED_ROLES, true) ? (string) $user['role'] : 'viewer';
            $wsRole = silabs_normalize_workspace_role((string) ($user['workspaceRole'] ?? ''), $role);
            return [
                'id' => (string) $user['id'],
                'username' => (string) $user['username'],
                'displayName' => (string) ($user['displayName'] ?? $user['username']),
                'role' => $role,
                'workspaceRole' => $wsRole,
                'active' => true,
                'envManaged' => false,
            ];
        }
    }
    return null;
}

function silabs_read_notices(): array
{
    $data = silabs_read_json(SILABS_NOTICES_FILE, []);
    if (isset($data['notices']) && is_array($data['notices'])) {
        return $data['notices'];
    }
    return [
        [
            'id' => 'ntc_welcome',
            'title' => 'Silabs Workspace & Board Portal Live',
            'body' => 'Shareable director cards point to https://silabs.com.ng/#director-* and first-party analytics record visits, shares, and enquiries automatically.',
            'category' => 'Governance',
            'author' => 'System',
            'createdAt' => gmdate('c'),
        ],
    ];
}

function silabs_save_notices(array $notices): bool
{
    return silabs_write_json(SILABS_NOTICES_FILE, ['notices' => array_slice(array_values($notices), 0, 50)]);
}

function silabs_board_directory(): array
{
    return [
        ['tier' => 'Tier 01', 'name' => 'Mr. Sarverun Simeon Tertese', 'role' => 'Chief Executive Officer & Chief Technology Officer (CEO & CTO)', 'slug' => 'director-simeon-sarverun'],
        ['tier' => 'Tier 02', 'name' => 'Mr. Ishaq Muhammad Idris', 'role' => 'Chief Operating Officer (COO)', 'slug' => 'director-ishaq-muhammad-idris'],
        ['tier' => 'Tier 03', 'name' => 'Miss. Simon Nancy Mshellia', 'role' => 'Chief Financial Officer (CFO)', 'slug' => 'director-simon-nancy-mshellia'],
        ['tier' => 'Tier 03', 'name' => 'Mr. Abubakar M. Sadiq', 'role' => 'Chief Communications Officer & Chief Information Security Officer (CISO)', 'slug' => 'director-abubakar-m-sadiq'],
        ['tier' => 'Tier 03', 'name' => 'Miss. Abel Priscilla', 'role' => 'Chief Project Officer (CPO)', 'slug' => 'director-abel-priscilla'],
        ['tier' => 'Tier 03', 'name' => 'Mr. Ahmad Abdullahi', 'role' => 'Chief Marketing Officer (CMO)', 'slug' => 'director-ahmad-abdullahi'],
        ['tier' => 'Tier 03', 'name' => 'Mr. Ishaya Hakuri', 'role' => 'Chief Human Resources Officer (CHRO)', 'slug' => 'director-ishaya-hakuri'],
    ];
}

function silabs_ensure_uploads_dir(): void
{
    if (!is_dir(SILABS_UPLOADS_DIR)) {
        mkdir(SILABS_UPLOADS_DIR, 0750, true);
    }
}

function silabs_slugify_app_id(string $raw): string
{
    $slug = strtolower(trim($raw));
    $slug = (string) preg_replace('/[^a-z0-9-]+/', '-', $slug);
    $slug = (string) preg_replace('/-+/', '-', $slug);
    $slug = trim($slug, '-');
    if (strlen($slug) > 40) {
        $slug = rtrim(substr($slug, 0, 40), '-');
    }
    return $slug;
}

function silabs_is_valid_app_slug(string $appId): bool
{
    if (preg_match(SILABS_APP_SLUG_RE, $appId) !== 1) {
        return false;
    }
    return !in_array($appId, SILABS_RESERVED_APP_SLUGS, true);
}

function silabs_resolve_apk_path(string $appId): ?string
{
    if (!silabs_is_valid_app_slug($appId)) {
        return null;
    }
    $target = SILABS_UPLOADS_DIR . DIRECTORY_SEPARATOR . $appId . '.apk';
    $uploadsReal = realpath(SILABS_UPLOADS_DIR);
    if ($uploadsReal !== false && is_file($target)) {
        $targetReal = realpath($target);
        if ($targetReal === false || !str_starts_with($targetReal, $uploadsReal . DIRECTORY_SEPARATOR)) {
            return null;
        }
    }
    return $target;
}

function silabs_valid_apk_file(string $filePath): bool
{
    if (!is_file($filePath)) {
        return false;
    }
    $size = filesize($filePath);
    if (!is_int($size) || $size < 4 || $size > SILABS_MAX_APK_BYTES) {
        return false;
    }
    $handle = fopen($filePath, 'rb');
    if ($handle === false) {
        return false;
    }
    $magic = fread($handle, 4);
    fclose($handle);
    return $magic === "PK\x03\x04";
}

function silabs_read_apks(): array
{
    $data = silabs_read_json(SILABS_APKS_FILE, []);
    $rawApps = isset($data['apps']) && is_array($data['apps']) ? $data['apps'] : [];
    $result = [];

    foreach (SILABS_BUILTIN_APPS as $appId => $meta) {
        $entry = $rawApps[$appId] ?? null;
        $apkPath = silabs_resolve_apk_path($appId);
        if (is_array($entry) && $apkPath !== null && silabs_valid_apk_file($apkPath)) {
            $result[$appId] = [
                'id' => $appId,
                'name' => $meta['name'],
                'category' => $meta['category'],
                'description' => $meta['description'],
                'version' => silabs_clean_text((string) ($entry['version'] ?? '1.0.0'), 32),
                'notes' => silabs_clean_multiline((string) ($entry['notes'] ?? ''), 300),
                'sizeBytes' => (int) filesize($apkPath),
                'originalName' => silabs_clean_text((string) ($entry['originalName'] ?? ($appId . '.apk')), 100),
                'uploadedBy' => silabs_clean_text((string) ($entry['uploadedBy'] ?? 'Admin'), 80),
                'updatedAt' => (string) ($entry['updatedAt'] ?? gmdate('c')),
                'isCustom' => false,
            ];
        } else {
            $result[$appId] = null;
        }
    }

    foreach ($rawApps as $appId => $entry) {
        $appIdStr = strtolower(trim((string) $appId));
        if (isset(SILABS_BUILTIN_APPS[$appIdStr]) || !silabs_is_valid_app_slug($appIdStr) || !is_array($entry)) {
            continue;
        }
        $apkPath = silabs_resolve_apk_path($appIdStr);
        if ($apkPath === null || !silabs_valid_apk_file($apkPath)) {
            continue;
        }
        $name = silabs_clean_text((string) ($entry['name'] ?? ''), 60);
        if ($name === '') {
            $name = strtoupper($appIdStr);
        }
        $category = silabs_clean_text((string) ($entry['category'] ?? ''), 48);
        if ($category === '') {
            $category = 'MOBILE APPLICATION · ANDROID';
        }
        $description = silabs_clean_multiline((string) ($entry['description'] ?? ''), 240);
        if ($description === '') {
            $description = 'Android application published by Silabs And Co Technologies Ltd. Install directly from the verified APK release.';
        }
        $result[$appIdStr] = [
            'id' => $appIdStr,
            'name' => $name,
            'category' => $category,
            'description' => $description,
            'version' => silabs_clean_text((string) ($entry['version'] ?? '1.0.0'), 32) ?: '1.0.0',
            'notes' => silabs_clean_multiline((string) ($entry['notes'] ?? ''), 300),
            'sizeBytes' => (int) filesize($apkPath),
            'originalName' => silabs_clean_text((string) ($entry['originalName'] ?? ($appIdStr . '.apk')), 100),
            'uploadedBy' => silabs_clean_text((string) ($entry['uploadedBy'] ?? 'Admin'), 80),
            'updatedAt' => (string) ($entry['updatedAt'] ?? gmdate('c')),
            'isCustom' => true,
        ];
    }

    return $result;
}

function silabs_save_apks(array $apps): bool
{
    return silabs_write_json(SILABS_APKS_FILE, ['apps' => $apps]);
}

function silabs_format_public_apk(array $item): array
{
    $appId = (string) $item['id'];
    $safeVer = preg_replace('/[^A-Za-z0-9._-]/', '', (string) ($item['version'] ?? ''));
    return [
        'id' => $appId,
        'name' => (string) $item['name'],
        'category' => (string) ($item['category'] ?? 'MOBILE APPLICATION · ANDROID'),
        'description' => (string) ($item['description'] ?? ''),
        'version' => (string) $item['version'],
        'notes' => (string) ($item['notes'] ?? ''),
        'sizeBytes' => (int) $item['sizeBytes'],
        'updatedAt' => (string) $item['updatedAt'],
        'isCustom' => !empty($item['isCustom']),
        'downloadUrl' => '/portal/download.php?app=' . $appId,
        'directDownloadUrl' => 'https://silabs.com.ng/portal/download.php?app=' . $appId,
        'shareUrl' => 'https://silabs.com.ng/#product-' . $appId,
        'downloadFilename' => 'silabs-' . $appId . ($safeVer !== '' ? '-v' . $safeVer : '') . '.apk',
    ];
}

function silabs_public_apks_payload(): array
{
    $stored = silabs_read_apks();
    $publicApps = [];
    $customApps = [];

    foreach ($stored as $appId => $item) {
        if (is_array($item)) {
            $formatted = silabs_format_public_apk($item);
            $publicApps[$appId] = $formatted;
            if (!empty($formatted['isCustom'])) {
                $customApps[] = $formatted;
            }
        } else {
            $publicApps[$appId] = null;
        }
    }

    return [
        'apps' => $publicApps,
        'customApps' => $customApps,
    ];
}

function silabs_workspace_defaults(): array
{
    $today = gmdate('Y-m-d');
    $m1 = gmdate('Y-m-d', strtotime('-28 days'));
    $m2 = gmdate('Y-m-d', strtotime('-58 days'));
    $m3 = gmdate('Y-m-d', strtotime('-88 days'));
    return [
        'finance' => [
            [
                'id' => 'fin_seed_1',
                'type' => 'income',
                'title' => 'Enterprise Web & Cloud Retainer',
                'category' => 'Client Revenue',
                'amount' => 850000,
                'status' => 'Paid',
                'reference' => 'INV-SL-2026-01',
                'date' => $today,
                'notes' => 'Quarterly engineering & managed infrastructure retainer.',
                'createdBy' => 'System',
            ],
            [
                'id' => 'fin_seed_2',
                'type' => 'expense',
                'title' => 'Cloud Servers, Domain & Hosting Infrastructure',
                'category' => 'Infrastructure',
                'amount' => 145000,
                'status' => 'Paid',
                'reference' => 'EXP-HC-004',
                'date' => $today,
                'notes' => 'Production hosting, SSL, and automated backup storage.',
                'createdBy' => 'System',
            ],
            [
                'id' => 'fin_seed_3',
                'type' => 'expense',
                'title' => 'Academy & Community Training Logistics',
                'category' => 'Operations',
                'amount' => 95000,
                'status' => 'Pending',
                'reference' => 'REQ-OPS-012',
                'date' => $today,
                'notes' => 'Workshop materials and student lab setup.',
                'createdBy' => 'System',
            ],
            [
                'id' => 'fin_seed_4',
                'type' => 'income',
                'title' => 'iRoya Hospitality Suite License Deposit',
                'category' => 'Product Sales',
                'amount' => 620000,
                'status' => 'Paid',
                'reference' => 'INV-SL-2026-02',
                'date' => $m1,
                'notes' => 'Initial multi-branch deployment milestone.',
                'createdBy' => 'System',
            ],
            [
                'id' => 'fin_seed_5',
                'type' => 'expense',
                'title' => 'Engineering & Contractor Payroll',
                'category' => 'Payroll',
                'amount' => 420000,
                'status' => 'Paid',
                'reference' => 'PAY-SL-011',
                'date' => $m1,
                'notes' => 'Monthly product & operations team compensation.',
                'createdBy' => 'System',
            ],
            [
                'id' => 'fin_seed_6',
                'type' => 'income',
                'title' => 'Institutional Workflow Advisory',
                'category' => 'Client Revenue',
                'amount' => 540000,
                'status' => 'Paid',
                'reference' => 'INV-SL-2026-03',
                'date' => $m2,
                'notes' => 'Systems discovery and security architecture audit.',
                'createdBy' => 'System',
            ],
            [
                'id' => 'fin_seed_7',
                'type' => 'expense',
                'title' => 'Digital Launch & Partner Outreach Campaign',
                'category' => 'Marketing',
                'amount' => 115000,
                'status' => 'Approved',
                'reference' => 'MKT-2026-07',
                'date' => $m2,
                'notes' => 'OvaAI & iRoya regional partner onboarding.',
                'createdBy' => 'System',
            ],
            [
                'id' => 'fin_seed_8',
                'type' => 'expense',
                'title' => 'Annual Corporate Compliance & Filing Reserve',
                'category' => 'Tax & Compliance',
                'amount' => 130000,
                'status' => 'Paid',
                'reference' => 'TAX-2026-01',
                'date' => $m3,
                'notes' => 'Regulatory filings and statutory audit prep.',
                'createdBy' => 'System',
            ],
        ],
        'budgets' => [
            [
                'id' => 'bdg_seed_1',
                'category' => 'Infrastructure',
                'period' => 'Monthly',
                'allocated' => 250000,
                'notes' => 'Cloud servers, domain renewals, SSL, and automated backups.',
                'updatedAt' => $today,
            ],
            [
                'id' => 'bdg_seed_2',
                'category' => 'Operations',
                'period' => 'Monthly',
                'allocated' => 180000,
                'notes' => 'Office logistics, academy workshops, and client onboarding.',
                'updatedAt' => $today,
            ],
            [
                'id' => 'bdg_seed_3',
                'category' => 'Payroll',
                'period' => 'Monthly',
                'allocated' => 650000,
                'notes' => 'Engineering, operations, and contractor disbursements.',
                'updatedAt' => $today,
            ],
            [
                'id' => 'bdg_seed_4',
                'category' => 'Marketing',
                'period' => 'Monthly',
                'allocated' => 150000,
                'notes' => 'Digital campaigns, product launches, and partner outreach.',
                'updatedAt' => $today,
            ],
            [
                'id' => 'bdg_seed_5',
                'category' => 'Tax & Compliance',
                'period' => 'Quarterly',
                'allocated' => 200000,
                'notes' => 'Corporate filings, VAT remittances, and audit reserves.',
                'updatedAt' => $today,
            ],
        ],
        'projects' => [
            [
                'id' => 'prj_seed_1',
                'name' => 'OvaAI Mobile Release Pipeline',
                'client' => 'Silabs Internal Product',
                'owner' => 'Miss. Abel Priscilla',
                'deadline' => gmdate('Y-m-d', strtotime('+14 days')),
                'progress' => 82,
                'status' => 'Active',
                'milestone' => 'Android APK distribution & share links live',
            ],
            [
                'id' => 'prj_seed_2',
                'name' => 'iRoya Hospitality Suite Onboarding',
                'client' => 'Hospitality Partner Group',
                'owner' => 'Miss. Abel Priscilla',
                'deadline' => gmdate('Y-m-d', strtotime('+28 days')),
                'progress' => 55,
                'status' => 'Active',
                'milestone' => 'Front-desk room inventory & reservation module QA',
            ],
            [
                'id' => 'prj_seed_3',
                'name' => 'Minimids Android Companion Build',
                'client' => 'Silabs Internal Product',
                'owner' => 'Mr. Sarverun Simeon Tertese',
                'deadline' => gmdate('Y-m-d', strtotime('+21 days')),
                'progress' => 68,
                'status' => 'Review',
                'milestone' => 'Release candidate packaging & smoke verification',
            ],
        ],
        'hr' => [
            [
                'id' => 'hr_seed_1',
                'name' => 'Mr. Sarverun Simeon Tertese',
                'roleTitle' => 'Chief Executive Officer & CTO',
                'department' => 'Executive & Engineering',
                'employmentType' => 'Full-time',
                'status' => 'Active',
                'notes' => 'Leading product architecture & corporate strategy.',
            ],
            [
                'id' => 'hr_seed_2',
                'name' => 'Mr. Ishaq Muhammad Idris',
                'roleTitle' => 'Chief Operating Officer (COO)',
                'department' => 'Enterprise Operations',
                'employmentType' => 'Full-time',
                'status' => 'Active',
                'notes' => 'Overseeing SOP compliance & delivery operations.',
            ],
            [
                'id' => 'hr_seed_3',
                'name' => 'Miss. Simon Nancy Mshellia',
                'roleTitle' => 'Chief Financial Officer (CFO)',
                'department' => 'Finance & Budgeting',
                'employmentType' => 'Full-time',
                'status' => 'Active',
                'notes' => 'Managing cash flow, budgets, and audit readiness.',
            ],
            [
                'id' => 'hr_seed_4',
                'name' => 'Mr. Abubakar M. Sadiq',
                'roleTitle' => 'Chief Communications Officer & CISO',
                'department' => 'Communications & InfoSec',
                'employmentType' => 'Full-time',
                'status' => 'Active',
                'notes' => 'Security governance & corporate communications.',
            ],
            [
                'id' => 'hr_seed_5',
                'name' => 'Miss. Abel Priscilla',
                'roleTitle' => 'Chief Project Officer (CPO)',
                'department' => 'Project Management',
                'employmentType' => 'Full-time',
                'status' => 'Active',
                'notes' => 'Coordinating milestones & cross-team delivery.',
            ],
            [
                'id' => 'hr_seed_6',
                'name' => 'Mr. Ahmad Abdullahi',
                'roleTitle' => 'Chief Marketing Officer (CMO)',
                'department' => 'Marketing & Sales',
                'employmentType' => 'Full-time',
                'status' => 'Active',
                'notes' => 'Driving partnerships & client acquisition.',
            ],
            [
                'id' => 'hr_seed_7',
                'name' => 'Mr. Ishaya Hakuri',
                'roleTitle' => 'Chief Human Resources Officer (CHRO)',
                'department' => 'Human Resources',
                'employmentType' => 'Full-time',
                'status' => 'Active',
                'notes' => 'Talent onboarding, training & workplace culture.',
            ],
        ],
        'operations' => [
            [
                'id' => 'ops_seed_1',
                'title' => 'Weekly Production Backup & Uptime Verification',
                'area' => 'Infrastructure SOP',
                'owner' => 'Mr. Ishaq Muhammad Idris',
                'priority' => 'High',
                'status' => 'In Progress',
                'notes' => 'Verify HosterCity snapshots and SSL renewals for silabs.com.ng.',
            ],
            [
                'id' => 'ops_seed_2',
                'title' => 'Client SLA Response Benchmark (< 4 hrs)',
                'area' => 'Service Delivery',
                'owner' => 'Mr. Ishaq Muhammad Idris',
                'priority' => 'Medium',
                'status' => 'Done',
                'notes' => 'WhatsApp and email enquiry routing reviewed.',
            ],
        ],
        'security' => [
            [
                'id' => 'sec_seed_1',
                'title' => 'NDPR Data Minimization & Portal Access Review',
                'kind' => 'Security Audit',
                'severity' => 'Medium',
                'status' => 'Mitigated',
                'owner' => 'Mr. Abubakar M. Sadiq',
                'notes' => 'First-party analytics avoid PII; role-based portal controls enforced.',
            ],
            [
                'id' => 'sec_seed_2',
                'title' => 'APK Release Integrity & Signature Policy',
                'kind' => 'Compliance',
                'severity' => 'Low',
                'status' => 'Closed',
                'owner' => 'Mr. Abubakar M. Sadiq',
                'notes' => 'Admin-only APK upload validation and ZIP archive signature verification active.',
            ],
        ],
        'marketing' => [
            [
                'id' => 'mkt_seed_1',
                'prospect' => 'Benue Institutional Digital Portal',
                'channel' => 'Direct Referral',
                'dealValue' => 1400000,
                'stage' => 'Proposal',
                'followUp' => gmdate('Y-m-d', strtotime('+5 days')),
                'notes' => 'Scope shared for custom workflow portal & staff training.',
            ],
            [
                'id' => 'mkt_seed_2',
                'prospect' => 'Hospitality Group Multi-Branch Booking',
                'channel' => 'WhatsApp',
                'dealValue' => 950000,
                'stage' => 'Negotiation',
                'followUp' => gmdate('Y-m-d', strtotime('+3 days')),
                'notes' => 'iRoya demo completed; finalizing rollout schedule.',
            ],
        ],
        'executive' => [
            [
                'id' => 'exec_seed_1',
                'title' => 'Offline-First AI & Nigerian Language Computing R&D',
                'stream' => 'Architecture & R&D',
                'targetQuarter' => 'Q1 2027',
                'status' => 'Active',
                'notes' => 'Expanding TechDialect and Silabs AI workflows for low-bandwidth environments.',
            ],
            [
                'id' => 'exec_seed_2',
                'title' => 'Silabs Academy Cohort Curriculum Expansion',
                'stream' => 'Strategic Growth',
                'targetQuarter' => 'Q4 2026',
                'status' => 'Planning',
                'notes' => 'Practical web engineering and applied AI mentorship tracks.',
            ],
        ],
        'productShares' => [
            [
                'id' => 'prs_unixpress',
                'slug' => 'unixpress',
                'name' => 'UniXpress',
                'category' => 'Education Technology',
                'targetUrl' => 'https://unixpress.com.ng',
                'sharePitch' => 'Learning resources, student support and campus opportunities in one platform.',
                'shareEnabled' => true,
                'isBuiltin' => true,
                'updatedBy' => 'System',
                'updatedAt' => $today,
            ],
            [
                'id' => 'prs_campphoto',
                'slug' => 'campphoto-ai',
                'name' => 'CampPhoto AI',
                'category' => 'Offline Desktop Software',
                'targetUrl' => 'https://github.com/Simmyt3r/Camp-photo-ai',
                'sharePitch' => 'Offline-first desktop app for organising group photos and creating camp albums.',
                'shareEnabled' => true,
                'isBuiltin' => true,
                'updatedBy' => 'System',
                'updatedAt' => $today,
            ],
            [
                'id' => 'prs_iroya',
                'slug' => 'iroya',
                'name' => 'iRoya',
                'category' => 'Hospitality Technology',
                'targetUrl' => 'https://iroya.vercel.app',
                'sharePitch' => 'Hospitality technology for independent hotels: direct bookings, room inventory and front-desk operations.',
                'shareEnabled' => true,
                'isBuiltin' => true,
                'updatedBy' => 'System',
                'updatedAt' => $today,
            ],
            [
                'id' => 'prs_myplatoon',
                'slug' => 'myplatoon',
                'name' => 'MyPlatoon',
                'category' => 'NYSC Digital Services',
                'targetUrl' => 'https://platoon5.vercel.app',
                'sharePitch' => 'Resources for corps members, platoon connections, PPA info and opportunities.',
                'shareEnabled' => true,
                'isBuiltin' => true,
                'updatedBy' => 'System',
                'updatedAt' => $today,
            ],
            [
                'id' => 'prs_techdialect',
                'slug' => 'techdialect',
                'name' => 'TechDialect',
                'category' => 'Inclusive Learning',
                'targetUrl' => 'https://github.com/Simmyt3r/techdialect',
                'sharePitch' => 'Technology, STEM and adult education made accessible in Nigerian local languages.',
                'shareEnabled' => true,
                'isBuiltin' => true,
                'updatedBy' => 'System',
                'updatedAt' => $today,
            ],
            [
                'id' => 'prs_silabs_ai',
                'slug' => 'silabs-ai',
                'name' => 'Silabs AI',
                'category' => 'Applied Intelligence',
                'targetUrl' => 'https://github.com/Simmyt3r/silabs-ai',
                'sharePitch' => 'Locally adaptable AI tools, offline assistance and document-processing research.',
                'shareEnabled' => true,
                'isBuiltin' => true,
                'updatedBy' => 'System',
                'updatedAt' => $today,
            ],
            [
                'id' => 'prs_ovaai',
                'slug' => 'ovaai',
                'name' => 'OvaAI',
                'category' => 'Mobile Application · Android',
                'targetUrl' => 'https://silabs.com.ng/#product-ovaai',
                'sharePitch' => 'OvaAI — simple, offline photo finishing and AI metadata cleanup on Android.',
                'shareEnabled' => true,
                'isBuiltin' => true,
                'updatedBy' => 'System',
                'updatedAt' => $today,
            ],
            [
                'id' => 'prs_minimids',
                'slug' => 'minimids',
                'name' => 'Minimids',
                'category' => 'Mobile Application · Android',
                'targetUrl' => 'https://silabs.com.ng/#product-minimids',
                'sharePitch' => 'Minimids — lightweight Android app crafted by Silabs for focused everyday workflows.',
                'shareEnabled' => true,
                'isBuiltin' => true,
                'updatedBy' => 'System',
                'updatedAt' => $today,
            ],
        ],
        'customers' => [
            [
                'id' => 'cus_seed_1',
                'name' => 'Royal Crest Suites & Resorts',
                'contactName' => 'Tunde Adeyemi',
                'email' => 'ops@royalcrestsuites.ng',
                'phone' => '+234 803 411 2290',
                'product' => 'iRoya',
                'status' => 'Active',
                'ownerRole' => 'cmo',
                'accountValue' => 950000,
                'notes' => 'Multi-branch room inventory & direct reservation deployment.',
                'createdAt' => $m1,
                'updatedAt' => $today,
            ],
            [
                'id' => 'cus_seed_2',
                'name' => 'Benue Institutional Digital Office',
                'contactName' => 'Dr. Grace Orkuma',
                'email' => 'ict@benueportal.org.ng',
                'phone' => '+234 809 552 8814',
                'product' => 'Custom Software',
                'status' => 'Onboarding',
                'ownerRole' => 'cpo',
                'accountValue' => 1400000,
                'notes' => 'Workflow portal setup and staff training scheduled.',
                'createdAt' => $m1,
                'updatedAt' => $today,
            ],
            [
                'id' => 'cus_seed_3',
                'name' => 'Makurdi Campus Digital Hub',
                'contactName' => 'Samuel Terfa',
                'email' => 'hello@campusdigital.ng',
                'phone' => '+234 812 770 4301',
                'product' => 'UniXpress',
                'status' => 'Active',
                'ownerRole' => 'coo',
                'accountValue' => 480000,
                'notes' => 'Student academic support & campus opportunity listing partner.',
                'createdAt' => $m2,
                'updatedAt' => $today,
            ],
            [
                'id' => 'cus_seed_4',
                'name' => 'Lumina Portrait Studio',
                'contactName' => 'Amina Yusuf',
                'email' => 'studio@luminaportrait.ng',
                'phone' => '+234 816 204 9182',
                'product' => 'OvaAI',
                'status' => 'Lead',
                'ownerRole' => 'cmo',
                'accountValue' => 180000,
                'notes' => 'Evaluating batch photo finishing & clean export Android APK.',
                'createdAt' => $today,
                'updatedAt' => $today,
            ],
        ],
        'requests' => [
            [
                'id' => 'req_seed_1',
                'title' => 'Prepare live iRoya hospitality staging link for Royal Crest demo',
                'fromRole' => 'cmo',
                'fromUser' => 'Mr. Ahmad Abdullahi',
                'fromUserId' => 'seed_cmo',
                'toRole' => 'cpo',
                'category' => 'Sales & Customer',
                'priority' => 'High',
                'customerName' => 'Royal Crest Suites & Resorts',
                'dueDate' => gmdate('Y-m-d', strtotime('+4 days')),
                'description' => 'Customer requested a guided walkthrough of front-desk check-in and room rate controls.',
                'status' => 'In Review',
                'resolutionNote' => 'Staging environment seeded; verifying room rate table.',
                'respondedBy' => 'Miss. Abel Priscilla',
                'createdAt' => $m1,
                'updatedAt' => $today,
            ],
            [
                'id' => 'req_seed_2',
                'title' => 'Approve Q2 cloud & Android APK build server renewal (₦145,000)',
                'fromRole' => 'cpo',
                'fromUser' => 'Miss. Abel Priscilla',
                'fromUserId' => 'seed_cpo',
                'toRole' => 'cfo',
                'category' => 'Budget & Invoice',
                'priority' => 'High',
                'customerName' => '',
                'dueDate' => gmdate('Y-m-d', strtotime('+3 days')),
                'description' => 'Renewal keeps OvaAI, Minimids, and iRoya preview nodes online without downtime.',
                'status' => 'Open',
                'resolutionNote' => '',
                'respondedBy' => '',
                'createdAt' => $today,
                'updatedAt' => $today,
            ],
            [
                'id' => 'req_seed_3',
                'title' => 'Provision portal editor account for incoming Frontend Engineer',
                'fromRole' => 'chro',
                'fromUser' => 'Mr. Ishaya Hakuri',
                'fromUserId' => 'seed_chro',
                'toRole' => 'admin',
                'category' => 'HR & Onboarding',
                'priority' => 'Normal',
                'customerName' => '',
                'dueDate' => gmdate('Y-m-d', strtotime('+5 days')),
                'description' => 'New hire starts Monday and needs CPO workspace editor access plus Team Notices.',
                'status' => 'Open',
                'resolutionNote' => '',
                'respondedBy' => '',
                'createdAt' => $today,
                'updatedAt' => $today,
            ],
            [
                'id' => 'req_seed_4',
                'title' => 'Complete NDPR compliance check on Benue Institutional portal forms',
                'fromRole' => 'coo',
                'fromUser' => 'Mr. Ishaq Muhammad Idris',
                'fromUserId' => 'seed_coo',
                'toRole' => 'ciso',
                'category' => 'Security & Access',
                'priority' => 'Normal',
                'customerName' => 'Benue Institutional Digital Office',
                'dueDate' => gmdate('Y-m-d', strtotime('+7 days')),
                'description' => 'Confirm minimal personal data retention and HTTPS headers before client sign-off.',
                'status' => 'Completed',
                'resolutionNote' => 'Verified zero-PII telemetry and strict security headers.',
                'respondedBy' => 'Mr. Abubakar M. Sadiq',
                'createdAt' => $m2,
                'updatedAt' => $m1,
            ],
        ],
        'billingSettings' => [
            'companyName' => 'Silabs And Co Technologies Ltd',
            'tagline' => 'Technology for Everyone',
            'domain' => 'https://silabs.com.ng',
            'email' => 'silabtechnologies@gmail.com',
            'phone' => '+234 903 993 0006',
            'address' => 'Nigeria',
            'bankName' => '',
            'accountName' => 'Silabs And Co Technologies Ltd',
            'accountNumber' => '',
            'sortCode' => '',
            'tin' => '',
            'vatRate' => 7.5,
            'paymentNote' => 'Please quote the document number on your transfer narration.',
            'nextQuoteSeq' => 2,
            'nextInvoiceSeq' => 2,
            'nextReceiptSeq' => 1,
        ],
        'documents' => [
            [
                'id' => 'doc_seed_1',
                'type' => 'quote',
                'docNumber' => 'QT-2026-001',
                'status' => 'Sent',
                'customerId' => 'cus_seed_4',
                'customerName' => 'Lumina Portrait Studio',
                'customerContact' => 'Amina Yusuf',
                'customerEmail' => 'studio@luminaportrait.ng',
                'customerPhone' => '+234 816 204 9182',
                'issueDate' => $today,
                'dueDate' => gmdate('Y-m-d', strtotime('+14 days')),
                'vatEnabled' => true,
                'vatRate' => 7.5,
                'items' => [
                    ['description' => 'OvaAI Team License & Batch Export Onboarding', 'qty' => 1, 'unitPrice' => 180000],
                ],
                'subtotal' => 180000,
                'vatAmount' => 13500,
                'total' => 193500,
                'notes' => 'Valid for 14 days from issue date. Includes Android APK setup & training.',
                'linkedDocId' => '',
                'createdBy' => 'System',
                'createdAt' => $today,
                'updatedAt' => $today,
            ],
            [
                'id' => 'doc_seed_2',
                'type' => 'invoice',
                'docNumber' => 'INV-2026-001',
                'status' => 'Paid',
                'customerId' => 'cus_seed_1',
                'customerName' => 'Royal Crest Suites & Resorts',
                'customerContact' => 'Tunde Adeyemi',
                'customerEmail' => 'ops@royalcrestsuites.ng',
                'customerPhone' => '+234 803 411 2290',
                'issueDate' => $m1,
                'dueDate' => $today,
                'vatEnabled' => true,
                'vatRate' => 7.5,
                'items' => [
                    ['description' => 'iRoya Hospitality Suite — Initial Deployment Milestone', 'qty' => 1, 'unitPrice' => 620000],
                ],
                'subtotal' => 620000,
                'vatAmount' => 46500,
                'total' => 666500,
                'notes' => 'Initial multi-branch front-desk booking and room inventory rollout.',
                'linkedDocId' => '',
                'createdBy' => 'System',
                'createdAt' => $m1,
                'updatedAt' => $today,
            ],
        ],
    ];
}

function silabs_parse_budget_value(string $raw): int
{
    if (preg_match('/\d[\d,]*/', $raw, $m) !== 1) {
        return 0;
    }
    $val = (int) str_replace(',', '', $m[0]);
    return $val > 0 ? $val : 0;
}

function silabs_format_doc_number(string $type, int $seq): string
{
    $year = gmdate('Y');
    $prefix = $type === 'invoice' ? 'INV' : ($type === 'receipt' ? 'RCP' : 'QT');
    return sprintf('%s-%s-%03d', $prefix, $year, max(1, $seq));
}

function silabs_has_doc_read_access(?array $user): bool
{
    if ($user === null) {
        return false;
    }
    $wsRole = (string) ($user['workspaceRole'] ?? ($user['role'] === 'admin' ? 'admin' : 'general'));
    return ($user['role'] ?? '') === 'admin' || in_array($wsRole, ['cfo', 'ceo', 'cmo', 'coo'], true);
}

function silabs_has_doc_write_access(?array $user): bool
{
    if ($user === null || ($user['role'] ?? 'viewer') === 'viewer') {
        return false;
    }
    $wsRole = (string) ($user['workspaceRole'] ?? ($user['role'] === 'admin' ? 'admin' : 'general'));
    return ($user['role'] ?? '') === 'admin' || in_array($wsRole, ['cfo', 'ceo', 'cmo'], true);
}

function silabs_read_workspace(): array
{
    $defaults = silabs_workspace_defaults();
    $data = silabs_read_json(SILABS_WORKSPACE_FILE, []);
    if (empty($data)) {
        silabs_write_json(SILABS_WORKSPACE_FILE, $defaults);
        return $defaults;
    }
    foreach ($defaults as $section => $seed) {
        if ($section === 'billingSettings') {
            if (!isset($data['billingSettings']) || !is_array($data['billingSettings'])) {
                $data['billingSettings'] = $seed;
            } else {
                $data['billingSettings'] = array_merge($seed, $data['billingSettings']);
            }
        } elseif (!isset($data[$section]) || !is_array($data[$section])) {
            $data[$section] = $seed;
        }
    }
    return $data;
}

function silabs_save_workspace(array $workspace): bool
{
    return silabs_write_json(SILABS_WORKSPACE_FILE, $workspace);
}

function silabs_read_audit(): array
{
    $data = silabs_read_json(SILABS_AUDIT_FILE, []);
    return isset($data['entries']) && is_array($data['entries']) ? $data['entries'] : [];
}

function silabs_log_audit(array $actor, string $action, string $target): void
{
    $entries = silabs_read_audit();
    array_unshift($entries, [
        'id' => 'aud_' . bin2hex(random_bytes(5)),
        'actor' => silabs_clean_text((string) ($actor['displayName'] ?? $actor['username'] ?? 'System'), 80),
        'actorRole' => silabs_clean_text((string) ($actor['workspaceRole'] ?? $actor['role'] ?? 'admin'), 30),
        'action' => silabs_clean_text($action, 60),
        'target' => silabs_clean_text($target, 140),
        'timestamp' => gmdate('c'),
    ]);
    silabs_write_json(SILABS_AUDIT_FILE, ['entries' => array_slice($entries, 0, 100)]);
}

function silabs_allowed_workspaces_for_user(?array $user): array
{
    if ($user === null) {
        return [];
    }
    $role = (string) ($user['role'] ?? 'viewer');
    $wsRole = silabs_normalize_workspace_role((string) ($user['workspaceRole'] ?? ''), $role);
    if ($role === 'admin' || $wsRole === 'admin') {
        return ['admin', 'ceo', 'cfo', 'cpo', 'chro', 'coo', 'ciso', 'cmo'];
    }
    if ($wsRole === 'ceo') {
        return ['ceo', 'cfo', 'cpo', 'chro', 'coo', 'ciso', 'cmo'];
    }
    if (in_array($wsRole, ['coo', 'cfo', 'ciso', 'cpo', 'cmo', 'chro'], true)) {
        return [$wsRole];
    }
    return [];
}

function silabs_can_edit_workspace(?array $user, string $wsKey): bool
{
    if ($user === null) {
        return false;
    }
    $role = (string) ($user['role'] ?? 'viewer');
    if ($role === 'viewer') {
        return false;
    }
    if ($role === 'admin') {
        return in_array($wsKey, ['admin', 'ceo', 'cfo', 'cpo', 'chro', 'coo', 'ciso', 'cmo'], true);
    }
    $wsRole = silabs_normalize_workspace_role((string) ($user['workspaceRole'] ?? ''), $role);
    if ($wsKey === 'admin') {
        return false;
    }
    if ($wsRole === 'ceo') {
        return in_array($wsKey, ['ceo', 'cfo', 'cpo'], true);
    }
    return $wsRole === $wsKey;
}

function silabs_is_safe_product_url(string $url): bool
{
    $raw = trim($url);
    if ($raw === '') {
        return false;
    }
    if (str_starts_with($raw, '/#') || str_starts_with($raw, '/portal/download.php?app=')) {
        return true;
    }
    $parts = parse_url($raw);
    if (!is_array($parts)) {
        return false;
    }
    $scheme = strtolower((string) ($parts['scheme'] ?? ''));
    $host = (string) ($parts['host'] ?? '');
    return ($scheme === 'https' || $scheme === 'http') && $host !== '';
}

function silabs_build_product_shares_payload(bool $includeStats = true): array
{
    $ws = silabs_read_workspace();
    $baseList = isset($ws['productShares']) && is_array($ws['productShares'])
        ? $ws['productShares']
        : silabs_workspace_defaults()['productShares'];
    $apks = silabs_public_apks_payload();
    $analytics = $includeStats ? silabs_read_json(SILABS_ANALYTICS_FILE, silabs_default_analytics()) : [];

    $list = [];
    $seenSlugs = [];
    foreach ($baseList as $item) {
        if (!is_array($item)) {
            continue;
        }
        $slug = strtolower((string) ($item['slug'] ?? ''));
        if ($slug !== '') {
            $seenSlugs[$slug] = true;
        }
        $list[] = array_merge($item, [
            'shareEnabled' => ($item['shareEnabled'] ?? true) !== false,
            'shareUrl' => 'https://silabs.com.ng/#product-' . $slug,
        ]);
    }

    foreach (($apks['customApps'] ?? []) as $customApk) {
        $slug = strtolower((string) ($customApk['id'] ?? ''));
        if ($slug === '' || isset($seenSlugs[$slug])) {
            continue;
        }
        $seenSlugs[$slug] = true;
        $list[] = [
            'id' => 'prs_' . $slug,
            'slug' => $slug,
            'name' => (string) ($customApk['name'] ?? $slug),
            'category' => (string) ($customApk['category'] ?? 'Mobile Application · Android'),
            'targetUrl' => (string) ($customApk['directDownloadUrl'] ?? ('https://silabs.com.ng/#product-' . $slug)),
            'sharePitch' => (string) ($customApk['description'] ?? 'Android application published by Silabs And Co Technologies Ltd.'),
            'shareEnabled' => true,
            'isBuiltin' => false,
            'fromApk' => true,
            'shareUrl' => (string) ($customApk['shareUrl'] ?? ('https://silabs.com.ng/#product-' . $slug)),
            'updatedBy' => 'APK Release',
            'updatedAt' => substr((string) ($customApk['updatedAt'] ?? ''), 0, 10),
        ];
    }

    if (!$includeStats) {
        return $list;
    }

    $sharesMap = is_array($analytics['productShares'] ?? null) ? $analytics['productShares'] : [];
    $clicksMap = is_array($analytics['productClicks'] ?? null) ? $analytics['productClicks'] : [];
    $combinedMap = is_array($analytics['products'] ?? null) ? $analytics['products'] : [];

    return array_map(static function (array $item) use ($sharesMap, $clicksMap, $combinedMap): array {
        $label = (string) ($item['name'] ?? '');
        $shareCount = (int) ($sharesMap[$label] ?? 0);
        $clickCount = (int) ($clicksMap[$label] ?? 0);
        $legacyTotal = (int) ($combinedMap[$label] ?? 0);
        return array_merge($item, [
            'shareCount' => $shareCount,
            'clickCount' => $clickCount,
            'trackedTotal' => max($legacyTotal, $shareCount + $clickCount),
        ]);
    }, $list);
}

function silabs_check_workspace_standards(): array
{
    $wsRoot = __DIR__ . DIRECTORY_SEPARATOR . 'workspaces';
    $standardPath = $wsRoot . DIRECTORY_SEPARATOR . 'workspace-standard.json';
    $standard = silabs_read_json($standardPath, []);
    $stdVersion = (string) ($standard['standardVersion'] ?? '1.0.0');
    $roles = is_array($standard['roles'] ?? null) ? $standard['roles'] : [];
    $reqFiles = is_array($standard['requiredFiles'] ?? null) ? $standard['requiredFiles'] : ['index.html', 'index.php', 'README.md', 'workspace.json'];
    $reqHtml = is_array($standard['requiredHtmlElements'] ?? null) ? $standard['requiredHtmlElements'] : [];
    $forbiddenHtml = is_array($standard['forbiddenHtmlPatterns'] ?? null) ? $standard['forbiddenHtmlPatterns'] : [];
    $sharedAssets = is_array($standard['sharedAssets'] ?? null) ? $standard['sharedAssets'] : [];
    $allowedStatuses = is_array($standard['allowedManifestStatuses'] ?? null) ? $standard['allowedManifestStatuses'] : ['active', 'building', 'planned'];

    $results = [];
    $compliantCount = 0;

    foreach ($roles as $roleKey => $meta) {
        $roleKey = (string) $roleKey;
        $roleDir = $wsRoot . DIRECTORY_SEPARATOR . $roleKey;
        $issues = [];
        $passed = 0;
        $manifest = null;

        if (!is_dir($roleDir)) {
            $issues[] = ['code' => 'MISSING_DIR', 'message' => "Folder /portal/workspaces/{$roleKey}/ is missing."];
        } else {
            foreach ($reqFiles as $f) {
                if (is_file($roleDir . DIRECTORY_SEPARATOR . $f)) {
                    $passed++;
                } else {
                    $issues[] = ['code' => 'MISSING_FILE', 'message' => "Missing required file: {$f}"];
                }
            }
            $manifestFile = $roleDir . DIRECTORY_SEPARATOR . 'workspace.json';
            if (is_file($manifestFile)) {
                $decoded = json_decode((string) file_get_contents($manifestFile), true);
                if (!is_array($decoded)) {
                    $issues[] = ['code' => 'MANIFEST_JSON', 'message' => 'workspace.json is invalid JSON.'];
                } else {
                    $manifest = $decoded;
                    if (($manifest['id'] ?? '') !== $roleKey) {
                        $issues[] = ['code' => 'MANIFEST_ID', 'message' => "workspace.json id must equal {$roleKey}."];
                    }
                    if (($manifest['standardVersion'] ?? '') !== $stdVersion) {
                        $issues[] = ['code' => 'STANDARD_VERSION', 'message' => "Expected standardVersion {$stdVersion}."];
                    }
                    if (!in_array((string) ($manifest['status'] ?? ''), $allowedStatuses, true)) {
                        $issues[] = ['code' => 'MANIFEST_STATUS', 'message' => 'Invalid manifest status.'];
                    }
                    if (!is_array($manifest['kpis'] ?? null) || count($manifest['kpis']) !== 4) {
                        $issues[] = ['code' => 'MANIFEST_KPIS', 'message' => 'kpis must define exactly 4 items.'];
                    }
                    $passed++;
                }
            }
            $htmlFile = $roleDir . DIRECTORY_SEPARATOR . 'index.html';
            if (is_file($htmlFile)) {
                $html = (string) file_get_contents($htmlFile);
                foreach (['css', 'portalJs', 'chartsJs', 'logo'] as $ak) {
                    $assetVal = (string) ($sharedAssets[$ak] ?? '');
                    if ($assetVal !== '') {
                        if (strpos($html, $assetVal) !== false) {
                            $passed++;
                        } else {
                            $issues[] = ['code' => 'ASSET_DRIFT', 'message' => "Missing canonical {$ak}."];
                        }
                    }
                }
                foreach ($reqHtml as $tok) {
                    if (strpos($html, (string) $tok) !== false) {
                        $passed++;
                    } else {
                        $issues[] = ['code' => 'SHELL_ELEMENT', 'message' => "Missing {$tok}."];
                    }
                }
                if (strpos($html, 'window.SILABS_STANDALONE_WORKSPACE = "' . $roleKey . '"') !== false) {
                    $passed++;
                } else {
                    $issues[] = ['code' => 'ROLE_MARKER', 'message' => 'Missing standalone role marker.'];
                }
                $lowerHtml = strtolower($html);
                foreach ($forbiddenHtml as $rule) {
                    $pat = strtolower((string) ($rule['pattern'] ?? ''));
                    if ($pat !== '' && strpos($lowerHtml, $pat) !== false) {
                        $issues[] = ['code' => 'FORBIDDEN_HTML', 'message' => "Contains forbidden pattern: {$rule['pattern']}"];
                    }
                }
            }
            $phpFile = $roleDir . DIRECTORY_SEPARATOR . 'index.php';
            if (is_file($phpFile)) {
                $php = (string) file_get_contents($phpFile);
                if (strpos($php, 'declare(strict_types=1);') !== false && strpos($php, "\$SILABS_LOCKED_WORKSPACE = '{$roleKey}';") !== false) {
                    $passed++;
                } else {
                    $issues[] = ['code' => 'PHP_LOCK', 'message' => 'index.php bootstrap contract mismatch.'];
                }
            }
        }

        $isOk = empty($issues);
        if ($isOk) {
            $compliantCount++;
        }
        $results[] = [
            'id' => $roleKey,
            'short' => (string) ($manifest['shortTitle'] ?? $meta['short'] ?? strtoupper($roleKey)),
            'owner' => (string) ($manifest['owner'] ?? $meta['owner'] ?? '—'),
            'status' => (string) ($manifest['status'] ?? 'unknown'),
            'standardVersion' => (string) ($manifest['standardVersion'] ?? ''),
            'compliant' => $isOk,
            'passedCount' => $passed,
            'issueCount' => count($issues),
            'issues' => $issues,
        ];
    }

    return [
        'standardVersion' => $stdVersion,
        'totalWorkspaces' => count($results),
        'compliantCount' => $compliantCount,
        'driftCount' => count($results) - $compliantCount,
        'workspaces' => $results,
    ];
}
