<?php
declare(strict_types=1);

require_once __DIR__ . '/bootstrap.php';

silabs_send_security_headers();

$isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
    || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');

session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/portal',
    'httponly' => true,
    'secure' => $isHttps,
    'samesite' => 'Lax',
]);
session_start();

if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

$configured = silabs_portal_is_configured();
$envManaged = silabs_env_admin_password() !== '';
$error = '';
$notice = '';
$allowedTabs = ['overview', 'finance', 'workspace', 'customers', 'requests', 'directory', 'notices', 'apks', 'users'];

$currentUser = !empty($_SESSION['portal_uid']) ? silabs_resolve_session_user((string) $_SESSION['portal_uid']) : null;
if (!empty($_SESSION['portal_uid']) && $currentUser === null) {
    $_SESSION = [];
    session_destroy();
    session_start();
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

$allowedWorkspaces = silabs_allowed_workspaces_for_user($currentUser);
$hasFinanceAccess = ($currentUser !== null && ($currentUser['role'] === 'admin' || in_array(($currentUser['workspaceRole'] ?? 'general'), ['cfo', 'ceo'], true)));
$wsRoleCur = $currentUser['workspaceRole'] ?? 'general';
$defaultUserTab = 'overview';
if ($currentUser !== null) {
    if ($currentUser['role'] !== 'admin' && $wsRoleCur === 'cfo') {
        $defaultUserTab = 'finance';
    } elseif (!empty($allowedWorkspaces) && $wsRoleCur !== 'admin' && $wsRoleCur !== 'general') {
        $defaultUserTab = 'workspace';
    }
}
$lockedWorkspace = isset($SILABS_LOCKED_WORKSPACE) && is_string($SILABS_LOCKED_WORKSPACE)
    ? strtolower(trim($SILABS_LOCKED_WORKSPACE))
    : '';
$isLockedWs = $lockedWorkspace !== '' && in_array($lockedWorkspace, SILABS_INTER_ROLE_KEYS, true);
$activeTab = $isLockedWs
    ? 'workspace'
    : (isset($_GET['tab']) && in_array($_GET['tab'], $allowedTabs, true)
        ? (string) $_GET['tab']
        : $defaultUserTab);
$activeRoleWs = $isLockedWs
    ? $lockedWorkspace
    : (isset($_GET['ws']) ? strtolower(trim((string) $_GET['ws'])) : ($currentUser['workspaceRole'] ?? 'admin'));
if (!in_array($activeRoleWs, $allowedWorkspaces, true)) {
    $activeRoleWs = $allowedWorkspaces[0] ?? '';
}

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $csrf = (string) ($_POST['csrf_token'] ?? '');
    if (empty($_POST) && empty($_FILES) && (int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 0) {
        $activeTab = 'apks';
        $error = 'The uploaded file exceeded the server POST size limit. Increase upload_max_filesize and post_max_size in cPanel MultiPHP INI Editor.';
    } elseif (!hash_equals((string) $_SESSION['csrf_token'], $csrf)) {
        $error = 'Your session expired. Please refresh and try again.';
    } else {
        $action = (string) ($_POST['action'] ?? '');

        if ($action === 'setup' && !$configured) {
            $displayName = silabs_clean_text((string) ($_POST['display_name'] ?? 'Workspace Admin'), 80);
            $username = silabs_clean_text((string) ($_POST['username'] ?? ''), 40);
            $password = (string) ($_POST['password'] ?? '');
            $confirm = (string) ($_POST['confirm_password'] ?? '');

            if (!preg_match('/^[a-zA-Z0-9._-]{2,40}$/', $username)) {
                $error = 'Username must be 2–40 characters (letters, numbers, dot, underscore, hyphen).';
            } elseif (strlen($password) < 8 || strlen($password) > 128) {
                $error = 'Choose a password between 8 and 128 characters.';
            } elseif (!hash_equals($password, $confirm)) {
                $error = 'Passwords do not match.';
            } else {
                $newId = 'usr_' . bin2hex(random_bytes(6));
                $saved = silabs_save_users([[
                    'id' => $newId,
                    'username' => $username,
                    'displayName' => $displayName !== '' ? $displayName : $username,
                    'role' => 'admin',
                    'workspaceRole' => 'admin',
                    'active' => true,
                    'passwordHash' => password_hash($password, PASSWORD_DEFAULT),
                    'createdAt' => gmdate('c'),
                ]]);
                if ($saved) {
                    session_regenerate_id(true);
                    $_SESSION['portal_uid'] = $newId;
                    $currentUser = silabs_resolve_session_user($newId);
                    $configured = true;
                } else {
                    $error = 'Could not save workspace admin credentials on server.';
                }
            }
        } elseif ($action === 'login' && $configured) {
            $attempts = (int) ($_SESSION['login_attempts'] ?? 0);
            $windowStart = (int) ($_SESSION['login_window_start'] ?? time());
            if (time() - $windowStart > 900) {
                $attempts = 0;
                $windowStart = time();
            }
            $clientIp = (string) ($_SERVER['REMOTE_ADDR'] ?? 'unknown');
            $ipLimited = silabs_check_rate_limit('login', $clientIp, 10, 900, false);

            if ($attempts >= 10 || $ipLimited) {
                $error = 'Too many sign-in attempts. Please wait a few minutes.';
            } else {
                $username = (string) ($_POST['username'] ?? '');
                $password = (string) ($_POST['password'] ?? '');
                $authUser = silabs_authenticate_user($username, $password);
                if ($authUser !== null) {
                    session_regenerate_id(true);
                    $_SESSION['portal_uid'] = $authUser['id'];
                    $_SESSION['login_attempts'] = 0;
                    $currentUser = $authUser;
                    silabs_log_audit($currentUser, 'LOGIN_SUCCESS', (string) ($currentUser['username'] ?? ''));
                    $allowedWorkspaces = silabs_allowed_workspaces_for_user($currentUser);
                    $hasFinanceAccess = ($currentUser['role'] === 'admin' || in_array(($currentUser['workspaceRole'] ?? 'general'), ['cfo', 'ceo'], true));
                    $wsRoleCur = $currentUser['workspaceRole'] ?? 'general';
                    if (!isset($_GET['tab'])) {
                        if ($currentUser['role'] !== 'admin' && $wsRoleCur === 'cfo') {
                            $activeTab = 'finance';
                        } elseif (!empty($allowedWorkspaces) && $wsRoleCur !== 'admin' && $wsRoleCur !== 'general') {
                            $activeTab = 'workspace';
                        }
                    }
                    $activeRoleWs = $allowedWorkspaces[0] ?? '';
                } else {
                    $_SESSION['login_attempts'] = $attempts + 1;
                    $_SESSION['login_window_start'] = $windowStart;
                    silabs_check_rate_limit('login', $clientIp, 10, 900, true);
                    $safeUser = silabs_clean_text($username, 60);
                    silabs_log_audit(['displayName' => $safeUser !== '' ? $safeUser : 'Unknown', 'workspaceRole' => 'auth'], 'LOGIN_FAILED', $safeUser !== '' ? $safeUser : 'unknown');
                    $error = 'Invalid credentials or disabled account.';
                }
            }
        } elseif ($action === 'logout') {
            $_SESSION = [];
            if (ini_get('session.use_cookies')) {
                $params = session_get_cookie_params();
                setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'], (bool) $params['secure'], (bool) $params['httponly']);
            }
            session_destroy();
            header('Location: /portal/index.php');
            exit;
        } elseif ($currentUser !== null) {
            $isAdmin = $currentUser['role'] === 'admin';
            $canEdit = $isAdmin || $currentUser['role'] === 'editor';

            if ($action === 'reset_analytics') {
                if (!$isAdmin) {
                    $error = 'Only administrators can reset analytics counters.';
                } else {
                    silabs_write_json(SILABS_ANALYTICS_FILE, silabs_default_analytics());
                    silabs_log_audit($currentUser, 'ANALYTICS_RESET', 'All first-party analytics counters cleared');
                    $notice = 'Analytics counters have been reset.';
                }
            } elseif ($action === 'notice_add') {
                $activeTab = 'notices';
                if (!$canEdit) {
                    $error = 'Viewer accounts cannot post notices.';
                } else {
                    $title = silabs_clean_text((string) ($_POST['title'] ?? ''), 100);
                    $body = silabs_clean_multiline((string) ($_POST['body'] ?? ''), 600);
                    $category = silabs_clean_text((string) ($_POST['category'] ?? 'General'), 30);
                    if (strlen($title) < 3 || strlen($body) < 5) {
                        $error = 'Provide a notice title and message.';
                    } else {
                        $notices = silabs_read_notices();
                        array_unshift($notices, [
                            'id' => 'ntc_' . bin2hex(random_bytes(5)),
                            'title' => $title,
                            'body' => $body,
                            'category' => $category !== '' ? $category : 'General',
                            'author' => $currentUser['displayName'],
                            'createdAt' => gmdate('c'),
                        ]);
                        silabs_save_notices($notices);
                        $notice = 'Workspace notice published.';
                    }
                }
            } elseif ($action === 'notice_delete') {
                $activeTab = 'notices';
                if (!$canEdit) {
                    $error = 'Viewer accounts cannot remove notices.';
                } else {
                    $noticeId = silabs_clean_text((string) ($_POST['notice_id'] ?? ''), 40);
                    $notices = array_filter(silabs_read_notices(), static fn ($n) => ($n['id'] ?? '') !== $noticeId);
                    silabs_save_notices($notices);
                    $notice = 'Workspace notice removed.';
                }
            } elseif ($action === 'apk_upload') {
                $activeTab = 'apks';
                if (!$isAdmin) {
                    $error = 'Administrator permission is required to upload Android APKs.';
                } else {
                    $rawAppId = strtolower(trim((string) ($_POST['app_id'] ?? '')));
                    $rawCustomSlug = strtolower(trim((string) ($_POST['app_slug'] ?? '')));
                    $customName = silabs_clean_text((string) ($_POST['app_name'] ?? ''), 60);
                    $customCategory = silabs_clean_text((string) ($_POST['app_category'] ?? ''), 48);
                    $customDescription = silabs_clean_multiline((string) ($_POST['app_description'] ?? ''), 240);
                    $rawVersion = silabs_clean_text((string) ($_POST['version'] ?? '1.0.0'), 32);
                    $version = preg_match('/^[A-Za-z0-9._+-]{1,32}$/', $rawVersion) ? $rawVersion : '1.0.0';
                    $notes = silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 300);
                    $file = $_FILES['apk_file'] ?? null;

                    $apks = silabs_read_apks();
                    $appId = $rawAppId;
                    $isCustom = false;

                    if (isset(SILABS_BUILTIN_APPS[$appId])) {
                        $isCustom = false;
                    } elseif ($appId === '__custom__' || $appId === 'custom' || $appId === '') {
                        $isCustom = true;
                        if (strlen($customName) < 2) {
                            $error = 'Provide an application name (at least 2 characters) for the custom APK.';
                        } else {
                            $appId = silabs_slugify_app_id($rawCustomSlug !== '' ? $rawCustomSlug : $customName);
                            if (isset(SILABS_BUILTIN_APPS[$appId])) {
                                $error = 'That URL slug is reserved for a built-in Silabs app. Choose a different custom slug.';
                            } elseif (!silabs_is_valid_app_slug($appId)) {
                                $error = 'Custom app slug must be 2–40 lowercase letters, numbers, or hyphens.';
                            }
                        }
                    } elseif (silabs_is_valid_app_slug($appId)) {
                        $isCustom = true;
                        $existing = $apks[$appId] ?? null;
                        if (!is_array($existing) && strlen($customName) < 2) {
                            $error = 'Provide an application name (at least 2 characters) for the custom APK.';
                        }
                    } else {
                        $error = 'Invalid application identifier or slug.';
                    }

                    if ($error === '') {
                        if (!is_array($file) || !isset($file['error'])) {
                            $error = 'Choose an Android .apk file to upload.';
                        } elseif ((int) $file['error'] === UPLOAD_ERR_INI_SIZE || (int) $file['error'] === UPLOAD_ERR_FORM_SIZE) {
                            $error = 'APK file exceeds the PHP server upload limit. Increase upload_max_filesize and post_max_size in cPanel MultiPHP INI Editor.';
                        } elseif ((int) $file['error'] !== UPLOAD_ERR_OK) {
                            $error = 'APK upload failed (error code ' . (int) $file['error'] . ').';
                        } else {
                            $origName = (string) ($file['name'] ?? '');
                            $tmpName = (string) ($file['tmp_name'] ?? '');
                            $size = (int) ($file['size'] ?? 0);
                            $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));

                            if ($ext !== 'apk') {
                                $error = 'Only .apk Android installer packages are permitted.';
                            } elseif ($size < 4 || $size > SILABS_MAX_APK_BYTES) {
                                $error = 'APK size must be under 100 MB.';
                            } elseif (!is_uploaded_file($tmpName) || !silabs_valid_apk_file($tmpName)) {
                                $error = 'Invalid APK archive signature. Ensure this is a valid Android APK package.';
                            } else {
                                silabs_ensure_uploads_dir();
                                $destPath = silabs_resolve_apk_path($appId);
                                if ($destPath !== null && move_uploaded_file($tmpName, $destPath)) {
                                    @chmod($destPath, 0640);
                                    if ($isCustom) {
                                        $existing = is_array($apks[$appId] ?? null) ? $apks[$appId] : [];
                                        $resolvedName = $customName !== '' ? $customName : (string) ($existing['name'] ?? strtoupper($appId));
                                        $resolvedCategory = $customCategory !== '' ? $customCategory : (string) ($existing['category'] ?? 'MOBILE APPLICATION · ANDROID');
                                        $resolvedDesc = $customDescription !== ''
                                            ? $customDescription
                                            : (string) ($existing['description'] ?? 'Android application published by Silabs And Co Technologies Ltd. Install directly from the verified APK release.');
                                        $apks[$appId] = [
                                            'id' => $appId,
                                            'name' => $resolvedName,
                                            'category' => $resolvedCategory,
                                            'description' => $resolvedDesc,
                                            'version' => $version,
                                            'notes' => $notes,
                                            'sizeBytes' => (int) filesize($destPath),
                                            'originalName' => silabs_clean_text($origName, 100),
                                            'uploadedBy' => $currentUser['displayName'] ?: $currentUser['username'],
                                            'updatedAt' => gmdate('c'),
                                            'isCustom' => true,
                                        ];
                                    } else {
                                        $builtin = SILABS_BUILTIN_APPS[$appId];
                                        $resolvedName = $builtin['name'];
                                        $apks[$appId] = [
                                            'id' => $appId,
                                            'name' => $builtin['name'],
                                            'category' => $builtin['category'],
                                            'description' => $builtin['description'],
                                            'version' => $version,
                                            'notes' => $notes,
                                            'sizeBytes' => (int) filesize($destPath),
                                            'originalName' => silabs_clean_text($origName, 100),
                                            'uploadedBy' => $currentUser['displayName'] ?: $currentUser['username'],
                                            'updatedAt' => gmdate('c'),
                                            'isCustom' => false,
                                        ];
                                    }
                                    silabs_save_apks($apks);
                                    $notice = $resolvedName . ' APK v' . $version . ' published with shareable link.';
                                } else {
                                    $error = 'Could not save uploaded APK file on the server.';
                                }
                            }
                        }
                    }
                }
            } elseif ($action === 'apk_delete') {
                $activeTab = 'apks';
                if (!$isAdmin) {
                    $error = 'Administrator permission is required to remove APK releases.';
                } else {
                    $appId = strtolower(trim((string) ($_POST['app_id'] ?? '')));
                    $apkPath = silabs_resolve_apk_path($appId);
                    if ($apkPath === null) {
                        $error = 'Invalid application identifier.';
                    } else {
                        if (is_file($apkPath)) {
                            @unlink($apkPath);
                        }
                        $apks = silabs_read_apks();
                        $removedLabel = is_array($apks[$appId] ?? null) ? (string) $apks[$appId]['name'] : (SILABS_BUILTIN_APPS[$appId]['name'] ?? $appId);
                        if (isset(SILABS_BUILTIN_APPS[$appId])) {
                            $apks[$appId] = null;
                        } else {
                            unset($apks[$appId]);
                        }
                        silabs_save_apks($apks);
                        $notice = $removedLabel . ' APK removed.';
                    }
                }
            } elseif (in_array($action, ['user_create', 'user_update', 'user_reset_pw', 'user_delete'], true)) {
                $activeTab = 'users';
                if (!$isAdmin) {
                    $error = 'Administrator permission is required for user management.';
                } else {
                    $users = silabs_read_users();
                    if ($action === 'user_create') {
                        $displayName = silabs_clean_text((string) ($_POST['display_name'] ?? ''), 80);
                        $username = silabs_clean_text((string) ($_POST['username'] ?? ''), 40);
                        $role = (string) ($_POST['role'] ?? 'viewer');
                        $workspaceRole = silabs_normalize_workspace_role((string) ($_POST['workspace_role'] ?? ''), $role);
                        $password = (string) ($_POST['password'] ?? '');

                        $exists = false;
                        foreach ($users as $u) {
                            if (strcasecmp((string) ($u['username'] ?? ''), $username) === 0) {
                                $exists = true;
                                break;
                            }
                        }
                        if ($envManaged && strcasecmp(silabs_env_admin_user(), $username) === 0) {
                            $exists = true;
                        }

                        if (!preg_match('/^[a-zA-Z0-9._-]{2,40}$/', $username)) {
                            $error = 'Username must be 2–40 characters (letters, numbers, ., _, -).';
                        } elseif (strlen($displayName) < 2) {
                            $error = 'Display name must be at least 2 characters.';
                        } elseif (!in_array($role, SILABS_ALLOWED_ROLES, true)) {
                            $error = 'Invalid role selected.';
                        } elseif (strlen($password) < 8 || strlen($password) > 128) {
                            $error = 'Password must be 8–128 characters.';
                        } elseif ($exists) {
                            $error = 'A user with that username already exists.';
                        } else {
                            $users[] = [
                                'id' => 'usr_' . bin2hex(random_bytes(6)),
                                'username' => $username,
                                'displayName' => $displayName,
                                'role' => $role,
                                'workspaceRole' => $workspaceRole,
                                'active' => true,
                                'passwordHash' => password_hash($password, PASSWORD_DEFAULT),
                                'createdAt' => gmdate('c'),
                            ];
                            silabs_save_users($users);
                            silabs_log_audit($currentUser, 'USER_CREATE', $username . ' (' . $role . '/' . $workspaceRole . ')');
                            $notice = "User {$username} added.";
                        }
                    } elseif ($action === 'user_update') {
                        $targetId = (string) ($_POST['user_id'] ?? '');
                        $newRole = (string) ($_POST['role'] ?? '');
                        $newWsRole = silabs_normalize_workspace_role((string) ($_POST['workspace_role'] ?? ''), $newRole);
                        $newActive = ((string) ($_POST['active'] ?? '1')) === '1';
                        $activeAdmins = count(array_filter($users, static fn ($u) => ($u['role'] ?? '') === 'admin' && !empty($u['active'])));

                        foreach ($users as $idx => $u) {
                            if (($u['id'] ?? '') !== $targetId) {
                                continue;
                            }
                            if ($targetId === $currentUser['id'] && (!$newActive || $newRole !== 'admin')) {
                                $error = 'You cannot disable or demote your own active admin account.';
                                break;
                            }
                            $wasActiveAdmin = ($u['role'] ?? '') === 'admin' && !empty($u['active']);
                            if ($wasActiveAdmin && (!$newActive || $newRole !== 'admin') && $activeAdmins <= 1 && !$envManaged) {
                                $error = 'At least one active administrator account is required.';
                                break;
                            }
                            if (in_array($newRole, SILABS_ALLOWED_ROLES, true)) {
                                $users[$idx]['role'] = $newRole;
                            }
                            $users[$idx]['workspaceRole'] = $newWsRole;
                            $users[$idx]['active'] = $newActive;
                            silabs_save_users($users);
                            silabs_log_audit($currentUser, 'USER_UPDATE', (string) ($u['username'] ?? '') . ' (' . $newRole . '/' . $newWsRole . ')');
                            $notice = 'User access updated.';
                            break;
                        }
                    } elseif ($action === 'user_reset_pw') {
                        $targetId = (string) ($_POST['user_id'] ?? '');
                        $newPw = (string) ($_POST['new_password'] ?? '');
                        if (strlen($newPw) < 8 || strlen($newPw) > 128) {
                            $error = 'New password must be 8–128 characters.';
                        } else {
                            foreach ($users as $idx => $u) {
                                if (($u['id'] ?? '') === $targetId) {
                                    $users[$idx]['passwordHash'] = password_hash($newPw, PASSWORD_DEFAULT);
                                    silabs_save_users($users);
                                    $notice = 'Password updated for ' . (string) $u['username'] . '.';
                                    break;
                                }
                            }
                        }
                    } elseif ($action === 'user_delete') {
                        $targetId = (string) ($_POST['user_id'] ?? '');
                        $activeAdmins = count(array_filter($users, static fn ($u) => ($u['role'] ?? '') === 'admin' && !empty($u['active'])));
                        $targetUser = null;
                        foreach ($users as $u) {
                            if (($u['id'] ?? '') === $targetId) {
                                $targetUser = $u;
                                break;
                            }
                        }
                        if ($targetId === $currentUser['id']) {
                            $error = 'You cannot delete your own account while signed in.';
                        } elseif ($targetUser !== null && ($targetUser['role'] ?? '') === 'admin' && !empty($targetUser['active']) && $activeAdmins <= 1 && !$envManaged) {
                            $error = 'Cannot delete the last active administrator.';
                        } else {
                            $users = array_filter($users, static fn ($u) => ($u['id'] ?? '') !== $targetId);
                            silabs_save_users($users);
                            silabs_log_audit($currentUser, 'USER_DELETE', (string) ($targetUser['username'] ?? $targetId));
                            $notice = 'User account deleted.';
                        }
                    }
                }
            } elseif (in_array($action, ['ws_add', 'ws_update', 'ws_delete', 'admin_backup'], true)) {
                $sectionMap = [
                    'executive' => 'ceo',
                    'operations' => 'coo',
                    'finance' => 'cfo',
                    'budgets' => 'cfo',
                    'security' => 'ciso',
                    'projects' => 'cpo',
                    'marketing' => 'cmo',
                    'hr' => 'chro',
                ];
                if ($action === 'admin_backup') {
                    if (!$isAdmin) {
                        $error = 'Administrator permission required.';
                    } else {
                        silabs_log_audit($currentUser, 'ADMIN_BACKUP_EXPORT', 'Workspace snapshot downloaded');
                        $safeUsers = array_map(static function ($u) {
                            return [
                                'id' => (string) ($u['id'] ?? ''),
                                'username' => (string) ($u['username'] ?? ''),
                                'displayName' => (string) ($u['displayName'] ?? ''),
                                'role' => (string) ($u['role'] ?? 'viewer'),
                                'workspaceRole' => silabs_normalize_workspace_role((string) ($u['workspaceRole'] ?? ''), (string) ($u['role'] ?? 'viewer')),
                                'active' => !empty($u['active']),
                                'createdAt' => (string) ($u['createdAt'] ?? ''),
                            ];
                        }, silabs_read_users());
                        $snapshot = [
                            'exportedAt' => gmdate('c'),
                            'domain' => 'https://silabs.com.ng',
                            'users' => $safeUsers,
                            'notices' => silabs_read_notices(),
                            'apks' => silabs_public_apks_payload(),
                            'workspace' => silabs_read_workspace(),
                            'analytics' => silabs_read_json(SILABS_ANALYTICS_FILE, silabs_default_analytics()),
                            'audit' => silabs_read_audit(),
                        ];
                        header('Content-Type: application/json; charset=UTF-8');
                        header('Content-Disposition: attachment; filename="silabs-workspace-backup-' . gmdate('Y-m-d') . '.json"');
                        echo json_encode($snapshot, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
                        exit;
                    }
                } else {
                    $returnTab = (string) ($_POST['return_tab'] ?? 'workspace');
                    $activeTab = ($returnTab === 'finance' && $hasFinanceAccess) ? 'finance' : 'workspace';
                    $section = strtolower(trim((string) ($_POST['ws_section'] ?? '')));
                    $wsKey = $sectionMap[$section] ?? '';
                    if ($wsKey === '') {
                        $error = 'Invalid workspace section.';
                    } elseif (!silabs_can_edit_workspace($currentUser, $wsKey)) {
                        $error = 'You do not have write permission for this role workspace.';
                    } else {
                        $activeRoleWs = silabs_clean_text((string) ($_POST['return_ws'] ?? $wsKey), 20);
                        if (!in_array($activeRoleWs, $allowedWorkspaces, true)) {
                            $activeRoleWs = $wsKey;
                        }
                        $wsData = silabs_read_workspace();
                        if ($action === 'ws_add') {
                            $entry = null;
                            if ($section === 'finance') {
                                $fType = ($_POST['entry_type'] ?? 'expense') === 'income' ? 'income' : 'expense';
                                $fTitle = silabs_clean_text((string) ($_POST['title'] ?? ''), 100);
                                $fCat = silabs_clean_text((string) ($_POST['category'] ?? 'Operations'), 40) ?: 'Operations';
                                $fAmt = max(0, (int) round((float) ($_POST['amount'] ?? 0)));
                                $fStatus = in_array((string) ($_POST['status'] ?? ''), ['Pending', 'Approved', 'Paid'], true) ? (string) $_POST['status'] : 'Pending';
                                $fRef = silabs_clean_text((string) ($_POST['reference'] ?? ''), 40) ?: ('REF-' . substr((string) time(), -5));
                                $fDate = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($_POST['entry_date'] ?? '')) ? (string) $_POST['entry_date'] : gmdate('Y-m-d');
                                $fNotes = silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 240);
                                if (strlen($fTitle) < 2 || $fAmt <= 0) {
                                    $error = 'Enter a valid description and positive amount (NGN).';
                                } else {
                                    $entry = ['id' => 'fin_' . bin2hex(random_bytes(5)), 'type' => $fType, 'title' => $fTitle, 'category' => $fCat, 'amount' => $fAmt, 'status' => $fStatus, 'reference' => $fRef, 'date' => $fDate, 'notes' => $fNotes, 'createdBy' => $currentUser['displayName']];
                                }
                            } elseif ($section === 'budgets') {
                                $bCat = silabs_clean_text((string) ($_POST['category'] ?? ''), 40);
                                $bPer = in_array((string) ($_POST['period'] ?? ''), ['Monthly', 'Quarterly', 'Annual'], true) ? (string) $_POST['period'] : 'Monthly';
                                $bAlloc = max(0, (int) round((float) ($_POST['allocated'] ?? 0)));
                                $bNotes = silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 240);
                                if (strlen($bCat) < 2 || $bAlloc <= 0) {
                                    $error = 'Select a budget category and enter a positive NGN allocation.';
                                } else {
                                    $entry = ['id' => 'bdg_' . bin2hex(random_bytes(5)), 'category' => $bCat, 'period' => $bPer, 'allocated' => $bAlloc, 'notes' => $bNotes, 'updatedAt' => gmdate('Y-m-d')];
                                }
                            } elseif ($section === 'projects') {
                                $pName = silabs_clean_text((string) ($_POST['name'] ?? ''), 100);
                                $pClient = silabs_clean_text((string) ($_POST['client'] ?? 'Silabs Internal'), 80) ?: 'Silabs Internal';
                                $pOwner = silabs_clean_text((string) ($_POST['owner'] ?? $currentUser['displayName']), 80) ?: $currentUser['displayName'];
                                $pDeadline = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($_POST['deadline'] ?? '')) ? (string) $_POST['deadline'] : gmdate('Y-m-d');
                                $pProgress = min(100, max(0, (int) ($_POST['progress'] ?? 0)));
                                $pStatus = in_array((string) ($_POST['status'] ?? ''), ['Planning', 'Active', 'Review', 'Completed'], true) ? (string) $_POST['status'] : 'Planning';
                                $pMilestone = silabs_clean_multiline((string) ($_POST['milestone'] ?? ''), 240);
                                if (strlen($pName) < 2) {
                                    $error = 'Provide a project name.';
                                } else {
                                    $entry = ['id' => 'prj_' . bin2hex(random_bytes(5)), 'name' => $pName, 'client' => $pClient, 'owner' => $pOwner, 'deadline' => $pDeadline, 'progress' => $pProgress, 'status' => $pStatus, 'milestone' => $pMilestone];
                                }
                            } elseif ($section === 'hr') {
                                $hName = silabs_clean_text((string) ($_POST['name'] ?? ''), 80);
                                $hRole = silabs_clean_text((string) ($_POST['role_title'] ?? ''), 80);
                                $hDept = silabs_clean_text((string) ($_POST['department'] ?? 'Operations'), 60) ?: 'Operations';
                                $hType = in_array((string) ($_POST['employment_type'] ?? ''), ['Full-time', 'Contract', 'Intern'], true) ? (string) $_POST['employment_type'] : 'Full-time';
                                $hStatus = in_array((string) ($_POST['status'] ?? ''), ['Active', 'Onboarding', 'On Leave', 'Remote'], true) ? (string) $_POST['status'] : 'Active';
                                $hNotes = silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 240);
                                if (strlen($hName) < 2 || strlen($hRole) < 2) {
                                    $error = 'Provide staff full name and role title.';
                                } else {
                                    $entry = ['id' => 'hr_' . bin2hex(random_bytes(5)), 'name' => $hName, 'roleTitle' => $hRole, 'department' => $hDept, 'employmentType' => $hType, 'status' => $hStatus, 'notes' => $hNotes];
                                }
                            } elseif ($section === 'operations') {
                                $oTitle = silabs_clean_text((string) ($_POST['title'] ?? ''), 100);
                                $oArea = silabs_clean_text((string) ($_POST['area'] ?? 'SOP Execution'), 60) ?: 'SOP Execution';
                                $oOwner = silabs_clean_text((string) ($_POST['owner'] ?? $currentUser['displayName']), 80) ?: $currentUser['displayName'];
                                $oPrio = in_array((string) ($_POST['priority'] ?? ''), ['High', 'Medium', 'Low'], true) ? (string) $_POST['priority'] : 'Medium';
                                $oStatus = in_array((string) ($_POST['status'] ?? ''), ['Open', 'In Progress', 'Blocked', 'Done'], true) ? (string) $_POST['status'] : 'Open';
                                $oNotes = silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 240);
                                if (strlen($oTitle) < 2) {
                                    $error = 'Provide an operational task or SOP title.';
                                } else {
                                    $entry = ['id' => 'ops_' . bin2hex(random_bytes(5)), 'title' => $oTitle, 'area' => $oArea, 'owner' => $oOwner, 'priority' => $oPrio, 'status' => $oStatus, 'notes' => $oNotes];
                                }
                            } elseif ($section === 'security') {
                                $sTitle = silabs_clean_text((string) ($_POST['title'] ?? ''), 100);
                                $sKind = in_array((string) ($_POST['kind'] ?? ''), ['Security Audit', 'Incident', 'Compliance', 'Communications'], true) ? (string) $_POST['kind'] : 'Security Audit';
                                $sSev = in_array((string) ($_POST['severity'] ?? ''), ['Low', 'Medium', 'High', 'Critical'], true) ? (string) $_POST['severity'] : 'Medium';
                                $sStatus = in_array((string) ($_POST['status'] ?? ''), ['Open', 'Mitigated', 'Closed'], true) ? (string) $_POST['status'] : 'Open';
                                $sOwner = silabs_clean_text((string) ($_POST['owner'] ?? $currentUser['displayName']), 80) ?: $currentUser['displayName'];
                                $sNotes = silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 240);
                                if (strlen($sTitle) < 2) {
                                    $error = 'Provide a security or communications item title.';
                                } else {
                                    $entry = ['id' => 'sec_' . bin2hex(random_bytes(5)), 'title' => $sTitle, 'kind' => $sKind, 'severity' => $sSev, 'status' => $sStatus, 'owner' => $sOwner, 'notes' => $sNotes];
                                }
                            } elseif ($section === 'marketing') {
                                $mProspect = silabs_clean_text((string) ($_POST['prospect'] ?? ''), 100);
                                $mChannel = silabs_clean_text((string) ($_POST['channel'] ?? 'WhatsApp'), 40) ?: 'WhatsApp';
                                $mValue = max(0, (int) round((float) ($_POST['deal_value'] ?? 0)));
                                $mStage = in_array((string) ($_POST['stage'] ?? ''), ['Discovery', 'Proposal', 'Negotiation', 'Won', 'Lost'], true) ? (string) $_POST['stage'] : 'Discovery';
                                $mFollow = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($_POST['follow_up'] ?? '')) ? (string) $_POST['follow_up'] : gmdate('Y-m-d');
                                $mNotes = silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 240);
                                if (strlen($mProspect) < 2) {
                                    $error = 'Provide a prospect or campaign name.';
                                } else {
                                    $entry = ['id' => 'mkt_' . bin2hex(random_bytes(5)), 'prospect' => $mProspect, 'channel' => $mChannel, 'dealValue' => $mValue, 'stage' => $mStage, 'followUp' => $mFollow, 'notes' => $mNotes];
                                }
                            } elseif ($section === 'executive') {
                                $eTitle = silabs_clean_text((string) ($_POST['title'] ?? ''), 100);
                                $eStream = silabs_clean_text((string) ($_POST['stream'] ?? 'Architecture & R&D'), 50) ?: 'Architecture & R&D';
                                $eQuarter = silabs_clean_text((string) ($_POST['target_quarter'] ?? 'Q1 2027'), 24) ?: 'Q1 2027';
                                $eStatus = in_array((string) ($_POST['status'] ?? ''), ['Planning', 'Active', 'Completed'], true) ? (string) $_POST['status'] : 'Planning';
                                $eNotes = silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 240);
                                if (strlen($eTitle) < 2) {
                                    $error = 'Provide an executive or R&D initiative title.';
                                } else {
                                    $entry = ['id' => 'exec_' . bin2hex(random_bytes(5)), 'title' => $eTitle, 'stream' => $eStream, 'targetQuarter' => $eQuarter, 'status' => $eStatus, 'notes' => $eNotes];
                                }
                            }
                            if ($entry !== null) {
                                $list = is_array($wsData[$section] ?? null) ? $wsData[$section] : [];
                                array_unshift($list, $entry);
                                $wsData[$section] = array_slice($list, 0, 120);
                                silabs_save_workspace($wsData);
                                silabs_log_audit($currentUser, strtoupper($section) . '_ADD', (string) ($entry['title'] ?? $entry['name'] ?? $entry['prospect'] ?? $entry['category'] ?? $entry['id']));
                                $notice = 'Record saved to ' . ucfirst($section) . ' workspace.';
                            }
                        } elseif ($action === 'ws_update') {
                            $itemId = silabs_clean_text((string) ($_POST['item_id'] ?? ''), 40);
                            $list = is_array($wsData[$section] ?? null) ? $wsData[$section] : [];
                            foreach ($list as $idx => $item) {
                                if (($item['id'] ?? '') !== $itemId) {
                                    continue;
                                }
                                if ($section === 'budgets') {
                                    if (isset($_POST['allocated'])) {
                                        $allocVal = max(0, (int) round((float) $_POST['allocated']));
                                        if ($allocVal <= 0) {
                                            $error = 'Budget allocation must be greater than zero.';
                                            break;
                                        }
                                        $list[$idx]['allocated'] = $allocVal;
                                    }
                                    if (isset($_POST['period']) && in_array((string) $_POST['period'], ['Monthly', 'Quarterly', 'Annual'], true)) {
                                        $list[$idx]['period'] = (string) $_POST['period'];
                                    }
                                    if (isset($_POST['notes'])) {
                                        $list[$idx]['notes'] = silabs_clean_multiline((string) $_POST['notes'], 240);
                                    }
                                    $list[$idx]['updatedAt'] = gmdate('Y-m-d');
                                } else {
                                    if (isset($_POST['status'])) {
                                        $list[$idx]['status'] = silabs_clean_text((string) $_POST['status'], 30);
                                    }
                                    if (isset($_POST['stage'])) {
                                        $list[$idx]['stage'] = silabs_clean_text((string) $_POST['stage'], 30);
                                    }
                                    if (isset($_POST['progress'])) {
                                        $list[$idx]['progress'] = min(100, max(0, (int) $_POST['progress']));
                                    }
                                }
                                $wsData[$section] = $list;
                                silabs_save_workspace($wsData);
                                silabs_log_audit($currentUser, strtoupper($section) . '_UPDATE', (string) ($item['title'] ?? $item['name'] ?? $item['prospect'] ?? $item['category'] ?? $itemId));
                                $notice = 'Workspace record updated.';
                                break;
                            }
                        } elseif ($action === 'ws_delete') {
                            $itemId = silabs_clean_text((string) ($_POST['item_id'] ?? ''), 40);
                            $list = is_array($wsData[$section] ?? null) ? $wsData[$section] : [];
                            $wsData[$section] = array_values(array_filter($list, static fn ($it) => ($it['id'] ?? '') !== $itemId));
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, strtoupper($section) . '_DELETE', $itemId);
                            $notice = 'Workspace record removed.';
                        }
                    }
                }
            } elseif (in_array($action, ['prs_add', 'prs_update', 'prs_delete'], true)) {
                $activeTab = 'directory';
                if (!$canEdit) {
                    $error = 'Editor or Administrator permission required.';
                } else {
                    $wsData = silabs_read_workspace();
                    $prsList = is_array($wsData['productShares'] ?? null) ? $wsData['productShares'] : [];
                    if ($action === 'prs_add') {
                        $pName = silabs_clean_text((string) ($_POST['name'] ?? ''), 80);
                        $pSlug = silabs_slugify_app_id((string) ($_POST['slug'] ?? '') !== '' ? (string) $_POST['slug'] : $pName);
                        $pCat = silabs_clean_text((string) ($_POST['category'] ?? 'Digital Product'), 50) ?: 'Digital Product';
                        $pUrl = silabs_clean_text((string) ($_POST['target_url'] ?? ''), 240);
                        $pPitch = silabs_clean_multiline((string) ($_POST['share_pitch'] ?? ''), 200);
                        $dup = false;
                        foreach ($prsList as $existingPrs) {
                            if (strtolower((string) ($existingPrs['slug'] ?? '')) === $pSlug) {
                                $dup = true;
                                break;
                            }
                        }
                        if (strlen($pName) < 2) {
                            $error = 'Provide a product name (at least 2 characters).';
                        } elseif (preg_match(SILABS_APP_SLUG_RE, $pSlug) !== 1) {
                            $error = 'Provide a valid URL slug (letters, numbers, hyphens).';
                        } elseif (!silabs_is_safe_product_url($pUrl)) {
                            $error = 'Provide a valid https:// or http:// target URL.';
                        } elseif ($dup) {
                            $error = 'A share link with that product slug already exists.';
                        } else {
                            array_unshift($prsList, [
                                'id' => 'prs_' . bin2hex(random_bytes(5)),
                                'slug' => $pSlug,
                                'name' => $pName,
                                'category' => $pCat,
                                'targetUrl' => $pUrl,
                                'sharePitch' => $pPitch,
                                'shareEnabled' => true,
                                'isBuiltin' => false,
                                'updatedBy' => $currentUser['displayName'] ?: $currentUser['username'],
                                'updatedAt' => gmdate('Y-m-d'),
                            ]);
                            $wsData['productShares'] = array_slice($prsList, 0, 100);
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'PRODUCT_SHARE_ADD', $pName . ' (#product-' . $pSlug . ')');
                            $notice = 'Shareable product link added for ' . $pName . '.';
                        }
                    } elseif ($action === 'prs_update') {
                        $itemId = silabs_clean_text((string) ($_POST['item_id'] ?? ''), 40);
                        $pEnabled = ((string) ($_POST['share_enabled'] ?? '1')) === '1';
                        $pPitch = silabs_clean_multiline((string) ($_POST['share_pitch'] ?? ''), 200);
                        $pUrl = silabs_clean_text((string) ($_POST['target_url'] ?? ''), 240);
                        foreach ($prsList as $idx => $item) {
                            if (($item['id'] ?? '') !== $itemId) {
                                continue;
                            }
                            if ($pUrl !== '' && !silabs_is_safe_product_url($pUrl)) {
                                $error = 'Target URL must use http:// or https://.';
                                break;
                            }
                            $prsList[$idx]['shareEnabled'] = $pEnabled;
                            $prsList[$idx]['sharePitch'] = $pPitch;
                            if ($pUrl !== '') {
                                $prsList[$idx]['targetUrl'] = $pUrl;
                            }
                            $prsList[$idx]['updatedBy'] = $currentUser['displayName'] ?: $currentUser['username'];
                            $prsList[$idx]['updatedAt'] = gmdate('Y-m-d');
                            $wsData['productShares'] = $prsList;
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'PRODUCT_SHARE_UPDATE', (string) ($item['name'] ?? $itemId) . ' (' . ($pEnabled ? 'Active' : 'Paused') . ')');
                            $notice = (string) ($item['name'] ?? 'Product') . ' share settings saved.';
                            break;
                        }
                    } elseif ($action === 'prs_delete') {
                        $itemId = silabs_clean_text((string) ($_POST['item_id'] ?? ''), 40);
                        $found = null;
                        foreach ($prsList as $item) {
                            if (($item['id'] ?? '') === $itemId) {
                                $found = $item;
                                break;
                            }
                        }
                        if ($found !== null && !empty($found['isBuiltin'])) {
                            $error = 'Built-in Silabs products cannot be deleted. Pause sharing instead.';
                        } else {
                            $wsData['productShares'] = array_values(array_filter($prsList, static fn ($it) => ($it['id'] ?? '') !== $itemId));
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'PRODUCT_SHARE_DELETE', (string) ($found['name'] ?? $itemId));
                            $notice = 'Custom product share link removed.';
                        }
                    }
                }
            } elseif (in_array($action, ['cus_add', 'cus_update', 'cus_delete'], true)) {
                $activeTab = 'customers';
                if (!$canEdit) {
                    $error = 'Editor or Administrator permission required.';
                } else {
                    $wsData = silabs_read_workspace();
                    $cusList = is_array($wsData['customers'] ?? null) ? $wsData['customers'] : [];
                    if ($action === 'cus_add') {
                        $cName = silabs_clean_text((string) ($_POST['name'] ?? ''), 100);
                        $cContact = silabs_clean_text((string) ($_POST['contact_name'] ?? ''), 80);
                        $cEmail = silabs_clean_text((string) ($_POST['email'] ?? ''), 100);
                        $cPhone = silabs_clean_text((string) ($_POST['phone'] ?? ''), 40);
                        $cProduct = silabs_clean_text((string) ($_POST['product'] ?? 'Custom Software'), 60) ?: 'Custom Software';
                        $cStatus = in_array((string) ($_POST['status'] ?? ''), ['Active', 'Onboarding', 'Lead', 'Inactive'], true) ? (string) $_POST['status'] : 'Onboarding';
                        $cOwner = in_array((string) ($_POST['owner_role'] ?? ''), SILABS_INTER_ROLE_KEYS, true) ? (string) $_POST['owner_role'] : ($wsRoleCur !== 'general' ? $wsRoleCur : 'cmo');
                        $cValue = max(0, (int) round((float) ($_POST['account_value'] ?? 0)));
                        $cNotes = silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 300);

                        if (strlen($cName) < 2) {
                            $error = 'Provide a customer or organization name (at least 2 characters).';
                        } elseif ($cEmail !== '' && filter_var($cEmail, FILTER_VALIDATE_EMAIL) === false) {
                            $error = 'Provide a valid email address or leave email blank.';
                        } else {
                            $today = gmdate('Y-m-d');
                            array_unshift($cusList, [
                                'id' => 'cus_' . bin2hex(random_bytes(5)),
                                'name' => $cName,
                                'contactName' => $cContact,
                                'email' => $cEmail,
                                'phone' => $cPhone,
                                'product' => $cProduct,
                                'status' => $cStatus,
                                'ownerRole' => $cOwner,
                                'accountValue' => $cValue,
                                'notes' => $cNotes,
                                'createdAt' => $today,
                                'updatedAt' => $today,
                            ]);
                            $wsData['customers'] = array_slice($cusList, 0, 200);
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'CUSTOMER_ADD', $cName . ' (' . $cProduct . ')');
                            $notice = 'Customer added to directory.';
                        }
                    } elseif ($action === 'cus_update') {
                        $itemId = silabs_clean_text((string) ($_POST['item_id'] ?? ''), 40);
                        $cStatus = (string) ($_POST['status'] ?? '');
                        $cOwner = (string) ($_POST['owner_role'] ?? '');
                        foreach ($cusList as $idx => $item) {
                            if (($item['id'] ?? '') !== $itemId) {
                                continue;
                            }
                            if (in_array($cStatus, ['Active', 'Onboarding', 'Lead', 'Inactive'], true)) {
                                $cusList[$idx]['status'] = $cStatus;
                            }
                            if (in_array($cOwner, SILABS_INTER_ROLE_KEYS, true)) {
                                $cusList[$idx]['ownerRole'] = $cOwner;
                            }
                            $cusList[$idx]['updatedAt'] = gmdate('Y-m-d');
                            $wsData['customers'] = $cusList;
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'CUSTOMER_UPDATE', (string) ($item['name'] ?? $itemId) . ' (' . $cusList[$idx]['status'] . ')');
                            $notice = 'Customer account updated.';
                            break;
                        }
                    } elseif ($action === 'cus_delete') {
                        $itemId = silabs_clean_text((string) ($_POST['item_id'] ?? ''), 40);
                        $found = null;
                        foreach ($cusList as $item) {
                            if (($item['id'] ?? '') === $itemId) {
                                $found = $item;
                                break;
                            }
                        }
                        $wsData['customers'] = array_values(array_filter($cusList, static fn ($it) => ($it['id'] ?? '') !== $itemId));
                        silabs_save_workspace($wsData);
                        silabs_log_audit($currentUser, 'CUSTOMER_DELETE', (string) ($found['name'] ?? $itemId));
                        $notice = 'Customer removed.';
                    }
                }
            } elseif (in_array($action, ['req_add', 'req_update', 'req_delete'], true)) {
                $activeTab = 'requests';
                if (!$canEdit) {
                    $error = 'Viewer accounts cannot submit or modify portal requests.';
                } else {
                    $wsData = silabs_read_workspace();
                    $reqList = is_array($wsData['requests'] ?? null) ? $wsData['requests'] : [];
                    $myRoleKey = $currentUser['workspaceRole'] ?? ($isAdmin ? 'admin' : 'general');

                    if ($action === 'req_add') {
                        $rTitle = silabs_clean_text((string) ($_POST['title'] ?? ''), 120);
                        $rTo = strtolower(trim((string) ($_POST['to_role'] ?? '')));
                        $rCat = silabs_clean_text((string) ($_POST['category'] ?? 'Operations & Vendor'), 50) ?: 'Operations & Vendor';
                        $rPrio = in_array((string) ($_POST['priority'] ?? ''), ['Urgent', 'High', 'Normal', 'Low'], true) ? (string) $_POST['priority'] : 'Normal';
                        $rCust = silabs_clean_text((string) ($_POST['customer_name'] ?? ''), 100);
                        $rDue = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($_POST['due_date'] ?? '')) ? (string) $_POST['due_date'] : '';
                        $rDesc = silabs_clean_multiline((string) ($_POST['description'] ?? ''), 400);

                        if (strlen($rTitle) < 3) {
                            $error = 'Provide a request summary title (at least 3 characters).';
                        } elseif (!in_array($rTo, SILABS_INTER_ROLE_KEYS, true)) {
                            $error = 'Select a valid target role.';
                        } else {
                            $today = gmdate('Y-m-d');
                            array_unshift($reqList, [
                                'id' => 'req_' . bin2hex(random_bytes(5)),
                                'title' => $rTitle,
                                'fromRole' => $myRoleKey,
                                'fromUser' => $currentUser['displayName'] ?: $currentUser['username'],
                                'fromUserId' => $currentUser['id'],
                                'toRole' => $rTo,
                                'category' => $rCat,
                                'priority' => $rPrio,
                                'customerName' => $rCust,
                                'dueDate' => $rDue,
                                'description' => $rDesc,
                                'status' => 'Open',
                                'resolutionNote' => '',
                                'respondedBy' => '',
                                'createdAt' => $today,
                                'updatedAt' => $today,
                            ]);
                            $wsData['requests'] = array_slice($reqList, 0, 200);
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'ROLE_REQUEST_ADD', strtoupper($myRoleKey) . ' -> ' . strtoupper($rTo) . ': ' . $rTitle);
                            $notice = 'Portal request routed to ' . (SILABS_WORKSPACE_ROLES[$rTo]['short'] ?? strtoupper($rTo)) . '.';
                        }
                    } elseif ($action === 'req_update') {
                        $itemId = silabs_clean_text((string) ($_POST['item_id'] ?? ''), 40);
                        $rStatus = (string) ($_POST['status'] ?? '');
                        $rNote = silabs_clean_multiline((string) ($_POST['resolution_note'] ?? ''), 300);
                        foreach ($reqList as $idx => $item) {
                            if (($item['id'] ?? '') !== $itemId) {
                                continue;
                            }
                            $canRespond = $isAdmin
                                || $myRoleKey === 'ceo'
                                || $myRoleKey === ($item['toRole'] ?? '')
                                || $myRoleKey === ($item['fromRole'] ?? '')
                                || $currentUser['id'] === ($item['fromUserId'] ?? '');
                            if (!$canRespond) {
                                $error = 'Only administrators, leadership, or involved roles can update this request.';
                                break;
                            }
                            if (in_array($rStatus, SILABS_REQUEST_STATUSES, true)) {
                                $reqList[$idx]['status'] = $rStatus;
                            }
                            $reqList[$idx]['resolutionNote'] = $rNote;
                            $reqList[$idx]['respondedBy'] = $currentUser['displayName'] ?: $currentUser['username'];
                            $reqList[$idx]['updatedAt'] = gmdate('Y-m-d');
                            $wsData['requests'] = $reqList;
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'ROLE_REQUEST_UPDATE', (string) ($item['title'] ?? $itemId) . ' -> ' . $reqList[$idx]['status']);
                            $notice = 'Request updated (' . $reqList[$idx]['status'] . ').';
                            break;
                        }
                    } elseif ($action === 'req_delete') {
                        $itemId = silabs_clean_text((string) ($_POST['item_id'] ?? ''), 40);
                        $found = null;
                        foreach ($reqList as $item) {
                            if (($item['id'] ?? '') === $itemId) {
                                $found = $item;
                                break;
                            }
                        }
                        if ($found !== null) {
                            $canDelete = $isAdmin
                                || ($found['fromUserId'] ?? '') === $currentUser['id']
                                || $myRoleKey === ($found['fromRole'] ?? '');
                            if (!$canDelete) {
                                $error = 'Only an administrator or the requesting role can remove this request.';
                            } else {
                                $wsData['requests'] = array_values(array_filter($reqList, static fn ($it) => ($it['id'] ?? '') !== $itemId));
                                silabs_save_workspace($wsData);
                                silabs_log_audit($currentUser, 'ROLE_REQUEST_DELETE', (string) ($found['title'] ?? $itemId));
                                $notice = 'Portal request removed.';
                            }
                        }
                    }
                }
            } elseif ($action === 'cus_handoff_project') {
                $activeTab = 'customers';
                if (!$canEdit) {
                    $error = 'Editor or Administrator permission required.';
                } else {
                    $targetId = silabs_clean_text((string) ($_POST['item_id'] ?? ''), 40);
                    $wsData = silabs_read_workspace();
                    $cusList = is_array($wsData['customers'] ?? null) ? $wsData['customers'] : [];
                    $foundIdx = -1;
                    foreach ($cusList as $idx => $item) {
                        if (($item['id'] ?? '') === $targetId) {
                            $foundIdx = $idx;
                            break;
                        }
                    }
                    if ($foundIdx === -1) {
                        $error = 'Customer not found.';
                    } else {
                        $cust = $cusList[$foundIdx];
                        $today = gmdate('Y-m-d');
                        $deadline = gmdate('Y-m-d', strtotime('+21 days'));
                        $pName = silabs_clean_text((string) ($_POST['project_name'] ?? ''), 100);
                        if ($pName === '') {
                            $pName = silabs_clean_text((string) ($cust['name'] ?? 'Customer') . ' — ' . (string) ($cust['product'] ?? 'Delivery'), 100);
                        }
                        $project = [
                            'id' => 'prj_' . bin2hex(random_bytes(5)),
                            'name' => $pName,
                            'client' => (string) ($cust['name'] ?? ''),
                            'customerId' => (string) ($cust['id'] ?? ''),
                            'owner' => $currentUser['displayName'] ?: $currentUser['username'],
                            'deadline' => $deadline,
                            'progress' => 10,
                            'status' => 'Planning',
                            'milestone' => 'Kickoff initiated from customer record (' . (string) ($cust['product'] ?? 'Custom Software') . ')',
                        ];
                        $prjList = is_array($wsData['projects'] ?? null) ? $wsData['projects'] : [];
                        array_unshift($prjList, $project);
                        $wsData['projects'] = array_slice($prjList, 0, 120);
                        if (($cust['status'] ?? '') === 'Lead') {
                            $cusList[$foundIdx]['status'] = 'Onboarding';
                            $cusList[$foundIdx]['updatedAt'] = $today;
                            $wsData['customers'] = $cusList;
                        }
                        silabs_save_workspace($wsData);
                        silabs_log_audit($currentUser, 'CUSTOMER_HANDOFF_PROJECT', (string) ($cust['name'] ?? '') . ' -> ' . $pName);
                        $notice = 'Project created in CPO Delivery Board for ' . (string) ($cust['name'] ?? 'customer') . '.';
                    }
                }
            } elseif ($action === 'billing_settings_save') {
                $returnTab = (string) ($_POST['return_tab'] ?? 'finance');
                $activeTab = ($returnTab === 'workspace') ? 'workspace' : 'finance';
                if ($currentUser['role'] === 'viewer' || !($isAdmin || in_array($wsRoleCur, ['cfo', 'ceo'], true))) {
                    $error = 'Administrator, CFO, or CEO permission required.';
                } else {
                    $wsData = silabs_read_workspace();
                    $prev = is_array($wsData['billingSettings'] ?? null) ? $wsData['billingSettings'] : silabs_workspace_defaults()['billingSettings'];
                    $rawDomain = silabs_clean_text((string) ($_POST['domain'] ?? ''), 120);
                    $next = array_merge($prev, [
                        'companyName' => silabs_clean_text((string) ($_POST['company_name'] ?? ''), 100) ?: (string) $prev['companyName'],
                        'tagline' => silabs_clean_text((string) ($_POST['tagline'] ?? ''), 80),
                        'domain' => silabs_is_safe_product_url($rawDomain) ? $rawDomain : (string) $prev['domain'],
                        'email' => silabs_clean_text((string) ($_POST['email'] ?? ''), 100),
                        'phone' => silabs_clean_text((string) ($_POST['phone'] ?? ''), 40),
                        'address' => silabs_clean_multiline((string) ($_POST['address'] ?? ''), 180),
                        'bankName' => silabs_clean_text((string) ($_POST['bank_name'] ?? ''), 80),
                        'accountName' => silabs_clean_text((string) ($_POST['account_name'] ?? ''), 100),
                        'accountNumber' => silabs_clean_text((string) ($_POST['account_number'] ?? ''), 30),
                        'sortCode' => silabs_clean_text((string) ($_POST['sort_code'] ?? ''), 30),
                        'tin' => silabs_clean_text((string) ($_POST['tin'] ?? ''), 40),
                        'vatRate' => max(0.0, min(50.0, (float) ($_POST['vat_rate'] ?? $prev['vatRate'] ?? 7.5))),
                        'paymentNote' => silabs_clean_multiline((string) ($_POST['payment_note'] ?? ''), 240),
                    ]);
                    $wsData['billingSettings'] = $next;
                    silabs_save_workspace($wsData);
                    silabs_log_audit($currentUser, 'BILLING_SETTINGS_UPDATE', (string) $next['companyName'] . ' (' . ($next['bankName'] !== '' ? $next['bankName'] : 'bank updated') . ')');
                    $notice = 'Company & bank transfer details saved.';
                }
            } elseif (in_array($action, ['doc_create', 'doc_update', 'doc_convert', 'doc_delete'], true)) {
                $returnTab = (string) ($_POST['return_tab'] ?? 'finance');
                $activeTab = ($returnTab === 'workspace') ? 'workspace' : 'finance';
                if (!silabs_has_doc_write_access($currentUser)) {
                    $error = 'You do not have permission to manage financial documents.';
                } else {
                    $wsData = silabs_read_workspace();
                    $bs = is_array($wsData['billingSettings'] ?? null) ? $wsData['billingSettings'] : silabs_workspace_defaults()['billingSettings'];
                    $docs = is_array($wsData['documents'] ?? null) ? $wsData['documents'] : [];
                    $today = gmdate('Y-m-d');

                    if ($action === 'doc_create') {
                        $docType = in_array((string) ($_POST['doc_type'] ?? ''), ['quote', 'invoice', 'receipt'], true) ? (string) $_POST['doc_type'] : 'quote';
                        $cName = silabs_clean_text((string) ($_POST['customer_name'] ?? ''), 100);
                        $descs = is_array($_POST['item_desc'] ?? null) ? $_POST['item_desc'] : [];
                        $qtys = is_array($_POST['item_qty'] ?? null) ? $_POST['item_qty'] : [];
                        $prices = is_array($_POST['item_price'] ?? null) ? $_POST['item_price'] : [];
                        $items = [];
                        $subtotal = 0.0;
                        $countLines = min(30, count($descs));
                        for ($i = 0; $i < $countLines; $i++) {
                            $dText = silabs_clean_text((string) ($descs[$i] ?? ''), 140);
                            $qty = max(0.01, min(10000.0, (float) ($qtys[$i] ?? 1)));
                            $unitPrice = max(0, (int) round((float) ($prices[$i] ?? 0)));
                            if ($dText !== '' && $unitPrice > 0) {
                                $qtyRounded = round($qty, 2);
                                $items[] = ['description' => $dText, 'qty' => $qtyRounded, 'unitPrice' => $unitPrice];
                                $subtotal += $qtyRounded * $unitPrice;
                            }
                        }
                        $subtotalInt = (int) round($subtotal);
                        if (strlen($cName) < 2) {
                            $error = 'Provide a customer or client name.';
                        } elseif (empty($items) || $subtotalInt <= 0) {
                            $error = 'Add at least one line item with a description and positive unit price.';
                        } else {
                            $vatEnabled = ((string) ($_POST['vat_enabled'] ?? '0')) === '1';
                            $rawRate = (float) ($bs['vatRate'] ?? 7.5);
                            $vatRate = $vatEnabled ? max(0.0, min(50.0, $rawRate)) : 0.0;
                            $vatAmt = $vatEnabled ? (int) round($subtotalInt * ($vatRate / 100.0)) : 0;
                            $total = $subtotalInt + $vatAmt;
                            $seqKey = $docType === 'invoice' ? 'nextInvoiceSeq' : ($docType === 'receipt' ? 'nextReceiptSeq' : 'nextQuoteSeq');
                            $seq = max(1, (int) ($bs[$seqKey] ?? 1));
                            $docNumber = silabs_format_doc_number($docType, $seq);
                            $bs[$seqKey] = $seq + 1;
                            $wsData['billingSettings'] = $bs;

                            $issueDate = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($_POST['issue_date'] ?? '')) ? (string) $_POST['issue_date'] : $today;
                            $dueDate = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($_POST['due_date'] ?? '')) ? (string) $_POST['due_date'] : gmdate('Y-m-d', strtotime('+14 days'));
                            $newDoc = [
                                'id' => 'doc_' . bin2hex(random_bytes(5)),
                                'type' => $docType,
                                'docNumber' => $docNumber,
                                'status' => $docType === 'receipt' ? 'Paid' : 'Draft',
                                'customerId' => silabs_clean_text((string) ($_POST['customer_id'] ?? ''), 40),
                                'customerName' => $cName,
                                'customerContact' => silabs_clean_text((string) ($_POST['customer_contact'] ?? ''), 80),
                                'customerEmail' => silabs_clean_text((string) ($_POST['customer_email'] ?? ''), 100),
                                'customerPhone' => silabs_clean_text((string) ($_POST['customer_phone'] ?? ''), 40),
                                'issueDate' => $issueDate,
                                'dueDate' => $dueDate,
                                'vatEnabled' => $vatEnabled,
                                'vatRate' => $vatRate,
                                'items' => $items,
                                'subtotal' => $subtotalInt,
                                'vatAmount' => $vatAmt,
                                'total' => $total,
                                'notes' => silabs_clean_multiline((string) ($_POST['notes'] ?? ''), 360),
                                'linkedDocId' => '',
                                'createdBy' => $currentUser['displayName'] ?: $currentUser['username'],
                                'createdAt' => $today,
                                'updatedAt' => $today,
                            ];
                            array_unshift($docs, $newDoc);
                            $wsData['documents'] = array_slice($docs, 0, 300);
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'DOCUMENT_CREATE', $docNumber . ' (' . $cName . ' · ₦' . $total . ')');
                            $notice = $docNumber . ' created for ' . $cName . '.';
                        }
                    } elseif ($action === 'doc_update') {
                        $docId = silabs_clean_text((string) ($_POST['doc_id'] ?? ''), 40);
                        $newStatus = (string) ($_POST['status'] ?? '');
                        foreach ($docs as $idx => $d) {
                            if (($d['id'] ?? '') !== $docId) {
                                continue;
                            }
                            if (in_array($newStatus, ['Draft', 'Sent', 'Accepted', 'Paid', 'Void'], true)) {
                                $docs[$idx]['status'] = $newStatus;
                            }
                            $docs[$idx]['updatedAt'] = $today;
                            $wsData['documents'] = $docs;
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'DOCUMENT_UPDATE', (string) ($d['docNumber'] ?? $docId) . ' -> ' . $docs[$idx]['status']);
                            $notice = 'Document status updated.';
                            break;
                        }
                    } elseif ($action === 'doc_convert') {
                        $docId = silabs_clean_text((string) ($_POST['doc_id'] ?? ''), 40);
                        $toType = ((string) ($_POST['to_type'] ?? '')) === 'receipt' ? 'receipt' : 'invoice';
                        $foundIdx = -1;
                        foreach ($docs as $idx => $d) {
                            if (($d['id'] ?? '') === $docId) {
                                $foundIdx = $idx;
                                break;
                            }
                        }
                        if ($foundIdx === -1) {
                            $error = 'Source document not found.';
                        } else {
                            $src = $docs[$foundIdx];
                            $seqKey = $toType === 'receipt' ? 'nextReceiptSeq' : 'nextInvoiceSeq';
                            $seq = max(1, (int) ($bs[$seqKey] ?? 1));
                            $docNumber = silabs_format_doc_number($toType, $seq);
                            $bs[$seqKey] = $seq + 1;
                            $wsData['billingSettings'] = $bs;

                            $converted = array_merge($src, [
                                'id' => 'doc_' . bin2hex(random_bytes(5)),
                                'type' => $toType,
                                'docNumber' => $docNumber,
                                'status' => $toType === 'receipt' ? 'Paid' : 'Draft',
                                'issueDate' => $today,
                                'dueDate' => $toType === 'receipt' ? $today : gmdate('Y-m-d', strtotime('+14 days')),
                                'linkedDocId' => (string) ($src['id'] ?? ''),
                                'createdBy' => $currentUser['displayName'] ?: $currentUser['username'],
                                'createdAt' => $today,
                                'updatedAt' => $today,
                            ]);
                            if ($toType === 'receipt') {
                                $docs[$foundIdx]['status'] = 'Paid';
                                $docs[$foundIdx]['updatedAt'] = $today;
                                $finList = is_array($wsData['finance'] ?? null) ? $wsData['finance'] : [];
                                $existsRef = false;
                                foreach ($finList as $fItem) {
                                    $ref = (string) ($fItem['reference'] ?? '');
                                    if ($ref === $docNumber || $ref === (string) ($src['docNumber'] ?? '')) {
                                        $existsRef = true;
                                        break;
                                    }
                                }
                                if (!$existsRef) {
                                    array_unshift($finList, [
                                        'id' => 'fin_' . bin2hex(random_bytes(5)),
                                        'type' => 'income',
                                        'title' => (string) ($src['customerName'] ?? 'Client') . ' — Payment (' . (string) ($src['docNumber'] ?? '') . ')',
                                        'category' => 'Client Revenue',
                                        'amount' => (int) ($src['total'] ?? 0),
                                        'status' => 'Paid',
                                        'reference' => $docNumber,
                                        'date' => $today,
                                        'notes' => 'Recorded automatically from receipt ' . $docNumber . ' (linked to ' . (string) ($src['docNumber'] ?? '') . ').',
                                        'createdBy' => $currentUser['displayName'] ?: $currentUser['username'],
                                    ]);
                                    $wsData['finance'] = array_slice($finList, 0, 120);
                                }
                            } else {
                                $docs[$foundIdx]['status'] = 'Accepted';
                                $docs[$foundIdx]['updatedAt'] = $today;
                            }
                            array_unshift($docs, $converted);
                            $wsData['documents'] = array_slice($docs, 0, 300);
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'DOCUMENT_CONVERT', (string) ($src['docNumber'] ?? '') . ' -> ' . $docNumber);
                            $notice = $docNumber . ' created from ' . (string) ($src['docNumber'] ?? 'source') . ($toType === 'receipt' ? ' and logged to Cash Flow.' : '.');
                        }
                    } elseif ($action === 'doc_delete') {
                        if ($currentUser['role'] === 'viewer' || !($isAdmin || in_array($wsRoleCur, ['cfo', 'ceo'], true))) {
                            $error = 'Administrator, CFO, or CEO permission required.';
                        } else {
                            $docId = silabs_clean_text((string) ($_POST['doc_id'] ?? ''), 40);
                            $foundNum = $docId;
                            foreach ($docs as $d) {
                                if (($d['id'] ?? '') === $docId) {
                                    $foundNum = (string) ($d['docNumber'] ?? $docId);
                                    break;
                                }
                            }
                            $wsData['documents'] = array_values(array_filter($docs, static fn ($d) => ($d['id'] ?? '') !== $docId));
                            silabs_save_workspace($wsData);
                            silabs_log_audit($currentUser, 'DOCUMENT_DELETE', $foundNum);
                            $notice = 'Document removed.';
                        }
                    }
                }
            }
        }
    }
}

$allowedWorkspaces = silabs_allowed_workspaces_for_user($currentUser);
$hasFinanceAccess = ($currentUser !== null && ($currentUser['role'] === 'admin' || in_array(($currentUser['workspaceRole'] ?? 'general'), ['cfo', 'ceo'], true)));
if ($currentUser !== null && $activeTab === 'users' && $currentUser['role'] !== 'admin') {
    $activeTab = 'overview';
}
if ($currentUser !== null && $activeTab === 'finance' && !$hasFinanceAccess) {
    $activeTab = 'overview';
}
if ($currentUser !== null && $activeTab === 'workspace' && empty($allowedWorkspaces)) {
    $activeTab = 'overview';
}
if (!in_array($activeRoleWs, $allowedWorkspaces, true)) {
    $activeRoleWs = $allowedWorkspaces[0] ?? '';
}

$analytics = $currentUser !== null ? silabs_read_json(SILABS_ANALYTICS_FILE, silabs_default_analytics()) : null;
$usersList = ($currentUser !== null && $currentUser['role'] === 'admin') ? silabs_read_users() : [];
$noticesList = $currentUser !== null ? silabs_read_notices() : [];
$apksList = $currentUser !== null ? silabs_read_apks() : [];
$workspaceData = $currentUser !== null ? silabs_read_workspace() : [];
$productSharesList = $currentUser !== null ? silabs_build_product_shares_payload(true) : [];
$customersList = is_array($workspaceData['customers'] ?? null) ? $workspaceData['customers'] : [];
$requestsList = is_array($workspaceData['requests'] ?? null) ? $workspaceData['requests'] : [];
$wsRoleNav = $currentUser !== null ? ($currentUser['workspaceRole'] ?? ($currentUser['role'] === 'admin' ? 'admin' : 'general')) : 'general';
$myOpenRequestsCount = count(array_filter($requestsList, static fn ($r) => ($r['toRole'] ?? '') === $wsRoleNav && in_array(($r['status'] ?? ''), ['Open', 'In Review'], true)));
$auditList = ($currentUser !== null && $currentUser['role'] === 'admin') ? silabs_read_audit() : [];
$boardDirectory = silabs_board_directory();

function silabs_format_bytes(int $bytes): string
{
    if ($bytes >= 1048576) {
        return number_format($bytes / 1048576, 2) . ' MB';
    }
    if ($bytes >= 1024) {
        return number_format($bytes / 1024, 1) . ' KB';
    }
    return $bytes . ' B';
}

function silabs_esc(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES, 'UTF-8');
}

function silabs_top_list(array $map, int $limit = 8): array
{
    arsort($map);
    return array_slice($map, 0, $limit, true);
}

$days14 = [];
$maxDay = 1;
if ($analytics !== null) {
    for ($i = 13; $i >= 0; $i--) {
        $date = gmdate('Y-m-d', strtotime("-{$i} days"));
        $bucket = $analytics['daily'][$date] ?? ['page_view' => 0, 'director_share' => 0, 'enquiries' => 0, 'product_click' => 0];
        $views = (int) ($bucket['page_view'] ?? 0);
        if ($views > $maxDay) {
            $maxDay = $views;
        }
        $days14[$date] = [
            'views' => $views,
            'shares' => (int) ($bucket['director_share'] ?? 0),
            'enquiries' => (int) ($bucket['enquiries'] ?? 0),
            'products' => (int) ($bucket['product_click'] ?? 0),
        ];
    }
}

function silabs_render_financial_management(array $workspaceData, bool $canEdit, bool $standalone, string $csrfToken): void
{
    $finList = is_array($workspaceData['finance'] ?? null) ? $workspaceData['finance'] : [];
    $budgetsList = is_array($workspaceData['budgets'] ?? null) ? $workspaceData['budgets'] : [];

    $totalInc = 0;
    $totalExp = 0;
    $incCount = 0;
    $expCount = 0;
    $pending = 0;
    $spendByCat = [];
    $seenCats = [];

    foreach ($finList as $r) {
        $amt = max(0, (int) ($r['amount'] ?? 0));
        $cat = (string) ($r['category'] ?? 'Operations');
        if ($cat !== '') {
            $seenCats[$cat] = true;
        }
        if (($r['type'] ?? '') === 'income') {
            $totalInc += $amt;
            $incCount++;
        } else {
            $totalExp += $amt;
            $expCount++;
            $spendByCat[$cat] = ($spendByCat[$cat] ?? 0) + $amt;
        }
        if (($r['status'] ?? '') === 'Pending') {
            $pending++;
        }
    }

    $totalAllocated = 0;
    $totalBudgetSpent = 0;
    $entryCats = ['Infrastructure', 'Operations', 'Payroll', 'Marketing', 'Tax & Compliance', 'Software & R&D', 'Client Revenue', 'Product Sales'];
    foreach ($budgetsList as $b) {
        $alloc = max(0, (int) ($b['allocated'] ?? 0));
        $bCat = (string) ($b['category'] ?? '');
        $totalAllocated += $alloc;
        $totalBudgetSpent += ($spendByCat[$bCat] ?? 0);
        if ($bCat !== '' && !in_array($bCat, $entryCats, true)) {
            $entryCats[] = $bCat;
        }
    }
    $budgetPct = $totalAllocated > 0 ? (int) round(($totalBudgetSpent / $totalAllocated) * 100) : 0;
    $netFlow = $totalInc - $totalExp;
    $returnTab = $standalone ? 'finance' : 'workspace';
    $chartsId = $standalone ? 'php-finance-charts-root' : 'php-role-finance-charts-root';
    $payloadJson = json_encode(['entries' => $finList, 'budgets' => $budgetsList], JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT);
    ?>
    <?php if ($standalone): ?>
      <div class="portal-dash-top">
        <div>
          <span class="portal-kicker">FINANCIAL MANAGEMENT</span>
          <h1>Budgets, Expense Logs &amp; Cash Flow</h1>
          <p class="portal-sub" style="margin:0">Track category budgets, review expense and income logs, and monitor NGN cash flow trends.</p>
        </div>
        <div class="portal-dash-controls">
          <button class="portal-btn portal-btn-light" type="button" id="php-fin-export-csv">Export CSV ↓</button>
          <?php if (!$canEdit): ?>
            <span class="role-pill role-pill-viewer">READ-ONLY VIEW</span>
          <?php endif; ?>
        </div>
      </div>
    <?php endif; ?>

    <section class="portal-kpis">
      <article class="kpi-card"><span>Total Cash Inflow</span><strong>₦<?= number_format($totalInc) ?></strong><small><?= $incCount ?> revenue entries</small></article>
      <article class="kpi-card"><span>Total Expenses</span><strong>₦<?= number_format($totalExp) ?></strong><small><?= $expCount ?> logged outflows</small></article>
      <article class="kpi-card"><span>Net Cash Flow</span><strong><?= $netFlow < 0 ? '-' : '' ?>₦<?= number_format(abs($netFlow)) ?></strong><small><?= $pending ?> pending approval</small></article>
      <article class="kpi-card"><span>Budget Utilization</span><strong><?= $budgetPct ?>%</strong><small>₦<?= number_format($totalBudgetSpent) ?> of ₦<?= number_format($totalAllocated) ?> allocated</small></article>
    </section>

    <section id="<?= silabs_esc($chartsId) ?>" data-finance-charts-root="1"></section>
    <script type="application/json" id="php-finance-payload"><?= $payloadJson ?: '{"entries":[],"budgets":[]}' ?></script>

    <section class="portal-panel">
      <div class="panel-head"><h2>Budget Tracking &amp; Category Limits</h2><span><?= count($budgetsList) ?> active categories</span></div>
      <div class="budget-list">
        <?php if (empty($budgetsList)): ?>
          <p class="portal-empty">No category budgets set yet. Add a budget target below to monitor spending.</p>
        <?php else: ?>
          <?php foreach ($budgetsList as $b): ?>
            <?php
              $bAlloc = max(0, (int) ($b['allocated'] ?? 0));
              $bCat = (string) ($b['category'] ?? '');
              $bSpent = (int) ($spendByCat[$bCat] ?? 0);
              $bRem = $bAlloc - $bSpent;
              $bPct = $bAlloc > 0 ? (int) round(($bSpent / $bAlloc) * 100) : 0;
              $barPct = min(100, max(0, $bPct));
              $healthClass = $bPct > 100 ? 'budget-over' : ($bPct >= 80 ? 'budget-warn' : 'budget-ok');
              $fillClass = $bPct > 100 ? 'is-over' : ($bPct >= 80 ? 'is-warn' : 'is-ok');
              $healthLabel = $bPct > 100 ? 'Over Budget' : ($bPct >= 80 ? 'Near Limit' : 'On Track');
            ?>
            <article class="budget-row">
              <div class="budget-row-head">
                <div class="budget-row-title">
                  <strong><?= silabs_esc($bCat) ?></strong>
                  <span class="budget-row-meta"><?= silabs_esc((string) ($b['period'] ?? 'Monthly')) ?><?= !empty($b['notes']) ? ' · ' . silabs_esc((string) $b['notes']) : '' ?></span>
                </div>
                <div class="budget-row-numbers">
                  <span>Spent: ₦<?= number_format($bSpent) ?> / ₦<?= number_format($bAlloc) ?></span>
                  <span class="budget-row-meta"><?= $bRem >= 0 ? 'Remaining: ₦' . number_format($bRem) : 'Over by: ₦' . number_format(abs($bRem)) ?></span>
                  <span class="budget-status-text <?= $healthClass ?>"><?= $bPct ?>% · <?= $healthLabel ?></span>
                </div>
              </div>
              <div class="progress-track"><div class="progress-fill <?= $fillClass ?>" style="width:<?= $barPct ?>%"></div></div>
              <?php if ($canEdit): ?>
                <div class="dir-actions">
                  <form method="post" class="user-actions-cell">
                    <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
                    <input type="hidden" name="action" value="ws_update">
                    <input type="hidden" name="ws_section" value="budgets">
                    <input type="hidden" name="return_ws" value="cfo">
                    <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
                    <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($b['id'] ?? '')) ?>">
                    <input type="number" name="allocated" min="1" value="<?= $bAlloc ?>" class="inline-pw-input" aria-label="Allocated budget for <?= silabs_esc($bCat) ?>">
                    <select name="period" class="inline-select">
                      <?php foreach (['Monthly', 'Quarterly', 'Annual'] as $pr): ?>
                        <option value="<?= $pr ?>" <?= ($b['period'] ?? 'Monthly') === $pr ? 'selected' : '' ?>><?= $pr ?></option>
                      <?php endforeach; ?>
                    </select>
                    <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Update Limit</button>
                  </form>
                  <form method="post" class="inline-form">
                    <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
                    <input type="hidden" name="action" value="ws_delete">
                    <input type="hidden" name="ws_section" value="budgets">
                    <input type="hidden" name="return_ws" value="cfo">
                    <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
                    <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($b['id'] ?? '')) ?>">
                    <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Remove</button>
                  </form>
                </div>
              <?php endif; ?>
            </article>
          <?php endforeach; ?>
        <?php endif; ?>
      </div>

      <?php if ($canEdit): ?>
        <div class="budget-divider">
          <form method="post" class="portal-form">
            <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
            <input type="hidden" name="action" value="ws_add">
            <input type="hidden" name="ws_section" value="budgets">
            <input type="hidden" name="return_ws" value="cfo">
            <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
            <div class="portal-form-grid">
              <label><span>Budget Category</span><select name="category"><?php foreach (['Infrastructure', 'Operations', 'Payroll', 'Marketing', 'Tax & Compliance', 'Software & R&D', 'Travel & Logistics'] as $cOpt): ?><option value="<?= silabs_esc($cOpt) ?>"><?= silabs_esc($cOpt) ?></option><?php endforeach; ?></select></label>
              <label><span>Budget Period</span><select name="period"><option value="Monthly">Monthly</option><option value="Quarterly">Quarterly</option><option value="Annual">Annual</option></select></label>
              <label><span>Allocated Limit (₦ NGN)</span><input type="number" name="allocated" min="1" required placeholder="200000"></label>
              <label><span>Budget Notes</span><input type="text" name="notes" maxlength="240" placeholder="Scope or cost center notes..."></label>
            </div>
            <div><button class="portal-btn portal-btn-primary portal-btn-sm" type="submit">Add Budget Target</button></div>
          </form>
        </div>
      <?php endif; ?>
    </section>

    <section class="portal-grid-2">
      <?php if ($canEdit): ?>
        <article class="portal-panel">
          <div class="panel-head"><h2>Log Expense or Cash Inflow</h2><span>Syncs directly with budgets &amp; cash flow charts</span></div>
          <form method="post" class="portal-form" id="php-finance-form">
            <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
            <input type="hidden" name="action" value="ws_add">
            <input type="hidden" name="ws_section" value="finance">
            <input type="hidden" name="return_ws" value="cfo">
            <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
            <div class="portal-form-grid">
              <label><span>Entry Type</span><select name="entry_type" id="php-fin-type"><option value="expense">Expense / Outflow</option><option value="income">Income / Cash Inflow</option></select></label>
              <label><span>Amount (₦ NGN)</span><input type="number" name="amount" id="php-fin-amount" min="1" required placeholder="150000"></label>
            </div>
            <label><span>Description</span><input type="text" name="title" id="php-fin-title" required maxlength="100" placeholder="e.g. Monthly Cloud Hosting Renewal"></label>
            <div class="portal-form-grid">
              <label><span>Category</span><select name="category"><?php foreach ($entryCats as $cOpt): ?><option value="<?= silabs_esc($cOpt) ?>"><?= silabs_esc($cOpt) ?></option><?php endforeach; ?></select></label>
              <label><span>Status</span><select name="status"><option value="Pending">Pending</option><option value="Approved">Approved</option><option value="Paid">Paid</option></select></label>
              <label><span>Reference / Invoice #</span><input type="text" name="reference" id="php-fin-ref" maxlength="40" placeholder="EXP-SL-2026-09"></label>
              <label><span>Date</span><input type="date" name="entry_date" value="<?= gmdate('Y-m-d') ?>"></label>
            </div>
            <label><span>Notes</span><textarea name="notes" rows="2" maxlength="240" placeholder="Payment channel, vendor, or tax details..."></textarea></label>
            <div><button class="portal-btn portal-btn-primary" type="submit">Save Entry</button></div>
          </form>
        </article>
      <?php endif; ?>

      <article class="portal-panel">
        <div class="panel-head"><h2>NGN Invoice &amp; VAT Estimator</h2><span>7.5% Nigeria VAT helper</span></div>
        <div class="portal-form">
          <label><span>Client / Organization</span><input type="text" id="php-inv-client" placeholder="e.g. Acme Nigeria Ltd"></label>
          <label><span>Service / Deliverable</span><input type="text" id="php-inv-item" placeholder="e.g. Custom Web Platform Setup"></label>
          <div class="portal-form-grid">
            <label><span>Subtotal (₦)</span><input type="number" id="php-inv-sub" min="0" value="250000"></label>
            <label><span>VAT Rate</span><select id="php-inv-vat"><option value="0.075">7.5% Standard VAT</option><option value="0">0% Exempt / Zero-rated</option></select></label>
          </div>
          <div class="invoice-summary-box tabular-nums" id="php-inv-preview">Subtotal: ₦250,000 · VAT: ₦18,750 · Total: ₦268,750</div>
          <div class="dir-actions">
            <button class="portal-btn portal-btn-light portal-btn-sm" type="button" id="php-inv-copy">Copy Invoice Summary</button>
            <?php if ($canEdit): ?>
              <button class="portal-btn portal-btn-primary portal-btn-sm" type="button" id="php-inv-apply">Fill Entry Form →</button>
            <?php endif; ?>
          </div>
        </div>
      </article>
    </section>

    <section class="portal-panel">
      <div class="panel-head">
        <h2>Expense &amp; Cash Flow Ledger</h2>
        <span id="php-ledger-count"><?= count($finList) ?> of <?= count($finList) ?> records</span>
      </div>
      <div class="finance-toolbar">
        <div class="segmented-control" role="group" aria-label="Filter ledger by entry type">
          <button class="segmented-btn is-active" type="button" data-fin-type="all">All Entries</button>
          <button class="segmented-btn" type="button" data-fin-type="expense">Expenses</button>
          <button class="segmented-btn" type="button" data-fin-type="income">Income</button>
        </div>
        <div class="finance-filters">
          <input type="search" id="php-fin-search" class="finance-search-input" placeholder="Search description, reference, or notes...">
          <select id="php-fin-cat" class="inline-select">
            <option value="all">All Categories</option>
            <?php foreach (array_keys($seenCats) as $catOpt): ?>
              <option value="<?= silabs_esc($catOpt) ?>"><?= silabs_esc($catOpt) ?></option>
            <?php endforeach; ?>
          </select>
          <select id="php-fin-status" class="inline-select">
            <option value="all">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Approved">Approved</option>
            <option value="Paid">Paid</option>
          </select>
        </div>
      </div>

      <p id="php-ledger-empty" class="portal-empty <?= empty($finList) ? '' : 'hidden' ?>">No matching expense or cash flow records found. Adjust filters or log a new entry above.</p>
      <?php if (!empty($finList)): ?>
        <div class="table-wrap" id="php-ledger-table-wrap">
          <table class="portal-table">
            <thead><tr><th>Date / Ref</th><th>Description</th><th>Category</th><th class="text-right">Amount (₦)</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              <?php foreach ($finList as $f): ?>
                <?php
                  $isInc = ($f['type'] ?? '') === 'income';
                  $fType = $isInc ? 'income' : 'expense';
                  $fCat = (string) ($f['category'] ?? 'Operations');
                  $fStat = (string) ($f['status'] ?? 'Pending');
                  $stClass = $fStat === 'Paid' ? 'budget-ok' : ($fStat === 'Approved' ? 'budget-warn' : 'notice-meta');
                  $haystack = strtolower(trim(
                      (string) ($f['title'] ?? '') . ' ' .
                      (string) ($f['reference'] ?? '') . ' ' .
                      $fCat . ' ' .
                      (string) ($f['notes'] ?? '') . ' ' .
                      (string) ($f['date'] ?? '')
                  ));
                ?>
                <tr data-fin-row="1" data-type="<?= silabs_esc($fType) ?>" data-category="<?= silabs_esc($fCat) ?>" data-status="<?= silabs_esc($fStat) ?>" data-search="<?= silabs_esc($haystack) ?>">
                  <td class="tabular-nums">
                    <div><?= silabs_esc((string) ($f['date'] ?? '')) ?></div>
                    <?php if (!empty($f['reference'])): ?>
                      <small class="notice-meta"><?= silabs_esc((string) $f['reference']) ?></small>
                    <?php endif; ?>
                  </td>
                  <td>
                    <strong><?= silabs_esc((string) ($f['title'] ?? '')) ?></strong>
                    <?php if (!empty($f['notes'])): ?>
                      <br><small class="notice-meta"><?= silabs_esc((string) $f['notes']) ?></small>
                    <?php endif; ?>
                  </td>
                  <td><?= silabs_esc($fCat) ?></td>
                  <td class="text-right tabular-nums"><strong style="color:<?= $isInc ? '#0c6d4a' : '#9d1c1c' ?>"><?= $isInc ? '+' : '-' ?>₦<?= number_format((int) ($f['amount'] ?? 0)) ?></strong></td>
                  <td><span class="budget-status-text <?= $stClass ?>"><?= silabs_esc($fStat) ?></span></td>
                  <td>
                    <?php if ($canEdit): ?>
                      <div class="user-actions-cell">
                        <form method="post" class="user-actions-cell">
                          <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
                          <input type="hidden" name="action" value="ws_update">
                          <input type="hidden" name="ws_section" value="finance">
                          <input type="hidden" name="return_ws" value="cfo">
                          <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
                          <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($f['id'] ?? '')) ?>">
                          <select name="status" class="inline-select">
                            <?php foreach (['Pending', 'Approved', 'Paid'] as $st): ?>
                              <option value="<?= $st ?>" <?= $fStat === $st ? 'selected' : '' ?>><?= $st ?></option>
                            <?php endforeach; ?>
                          </select>
                          <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Save</button>
                        </form>
                        <form method="post" class="inline-form">
                          <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
                          <input type="hidden" name="action" value="ws_delete">
                          <input type="hidden" name="ws_section" value="finance">
                          <input type="hidden" name="return_ws" value="cfo">
                          <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
                          <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($f['id'] ?? '')) ?>">
                          <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Delete</button>
                        </form>
                      </div>
                    <?php else: ?>
                      <span class="notice-meta">View only</span>
                    <?php endif; ?>
                  </td>
                </tr>
              <?php endforeach; ?>
            </tbody>
          </table>
        </div>
      <?php endif; ?>
    </section>
    <?php
    $bs = is_array($workspaceData['billingSettings'] ?? null) ? $workspaceData['billingSettings'] : silabs_workspace_defaults()['billingSettings'];
    $docsList = is_array($workspaceData['documents'] ?? null) ? $workspaceData['documents'] : [];
    $cusForQuote = is_array($workspaceData['customers'] ?? null) ? $workspaceData['customers'] : [];
    $prefillQuoteId = silabs_clean_text((string) ($_GET['quote_customer'] ?? ''), 40);
    $prefillCus = null;
    if ($prefillQuoteId !== '') {
        foreach ($cusForQuote as $cf) {
            if (($cf['id'] ?? '') === $prefillQuoteId) {
                $prefillCus = $cf;
                break;
            }
        }
    }
    $docsPayloadJson = json_encode(['documents' => $docsList, 'billingSettings' => $bs], JSON_HEX_TAG | JSON_HEX_APOS | JSON_HEX_AMP | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES);
    ?>
    <section class="portal-panel" id="php-branded-docs">
      <div class="panel-head">
        <h2>Branded Quotes, Invoices &amp; Receipts</h2>
        <span>Auto-numbered · 7.5% VAT toggle · Print / Save PDF</span>
      </div>
      <script type="application/json" id="php-docs-payload"><?= $docsPayloadJson ?: '{"documents":[],"billingSettings":{}}' ?></script>

      <?php if ($canEdit): ?>
        <form method="post" class="portal-form" id="php-doc-form">
          <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
          <input type="hidden" name="action" value="doc_create">
          <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
          <input type="hidden" name="customer_id" id="php-doc-cus-id" value="<?= silabs_esc((string) ($prefillCus['id'] ?? '')) ?>">
          <div class="portal-form-grid">
            <label>
              <span>Document Type</span>
              <select name="doc_type">
                <option value="quote" selected>Quote (QT-<?= gmdate('Y') ?>-<?= sprintf('%03d', max(1, (int) ($bs['nextQuoteSeq'] ?? 1))) ?>)</option>
                <option value="invoice">Invoice (INV-<?= gmdate('Y') ?>-<?= sprintf('%03d', max(1, (int) ($bs['nextInvoiceSeq'] ?? 1))) ?>)</option>
                <option value="receipt">Receipt (RCP-<?= gmdate('Y') ?>-<?= sprintf('%03d', max(1, (int) ($bs['nextReceiptSeq'] ?? 1))) ?>)</option>
              </select>
            </label>
            <label>
              <span>Quick-fill from Customer</span>
              <select id="php-doc-cus-picker">
                <option value="">Select customer (optional)...</option>
                <?php foreach ($cusForQuote as $cf): ?>
                  <option value="<?= silabs_esc((string) ($cf['id'] ?? '')) ?>"
                    data-name="<?= silabs_esc((string) ($cf['name'] ?? '')) ?>"
                    data-contact="<?= silabs_esc((string) ($cf['contactName'] ?? '')) ?>"
                    data-email="<?= silabs_esc((string) ($cf['email'] ?? '')) ?>"
                    data-phone="<?= silabs_esc((string) ($cf['phone'] ?? '')) ?>"
                    data-product="<?= silabs_esc((string) ($cf['product'] ?? '')) ?>"
                    data-value="<?= (int) ($cf['accountValue'] ?? 0) ?>"
                    <?= ($prefillCus !== null && ($prefillCus['id'] ?? '') === ($cf['id'] ?? '')) ? 'selected' : '' ?>>
                    <?= silabs_esc((string) ($cf['name'] ?? '')) ?>
                  </option>
                <?php endforeach; ?>
              </select>
            </label>
            <label><span>Client / Organization</span><input type="text" name="customer_name" id="php-doc-cus-name" required maxlength="100" value="<?= silabs_esc((string) ($prefillCus['name'] ?? '')) ?>" placeholder="e.g. Royal Crest Suites"></label>
            <label><span>Contact Person</span><input type="text" name="customer_contact" id="php-doc-cus-contact" maxlength="80" value="<?= silabs_esc((string) ($prefillCus['contactName'] ?? '')) ?>" placeholder="e.g. Tunde Adeyemi"></label>
            <label><span>Client Email</span><input type="email" name="customer_email" id="php-doc-cus-email" maxlength="100" value="<?= silabs_esc((string) ($prefillCus['email'] ?? '')) ?>" placeholder="billing@client.ng"></label>
            <label><span>Client Phone</span><input type="text" name="customer_phone" id="php-doc-cus-phone" maxlength="40" value="<?= silabs_esc((string) ($prefillCus['phone'] ?? '')) ?>" placeholder="+234 ..."></label>
            <label><span>Issue Date</span><input type="date" name="issue_date" value="<?= gmdate('Y-m-d') ?>"></label>
            <label><span>Due / Valid Until</span><input type="date" name="due_date" value="<?= gmdate('Y-m-d', strtotime('+14 days')) ?>"></label>
          </div>

          <div class="doc-line-items" id="php-doc-items">
            <div class="doc-line-row">
              <input type="text" name="item_desc[]" required maxlength="140" value="<?= $prefillCus !== null ? silabs_esc((string) ($prefillCus['product'] ?? 'Software Services')) : '' ?>" placeholder="Line item description">
              <input type="number" name="item_qty[]" min="0.01" step="0.01" value="1" class="doc-qty" aria-label="Quantity">
              <input type="number" name="item_price[]" min="1" value="<?= $prefillCus !== null && (int) ($prefillCus['accountValue'] ?? 0) > 0 ? (int) $prefillCus['accountValue'] : '' ?>" class="doc-price" placeholder="Unit Price (₦)" aria-label="Unit price">
              <button type="button" class="portal-btn portal-btn-danger portal-btn-sm doc-rm-row" aria-label="Remove item">×</button>
            </div>
          </div>

          <div class="dir-actions" style="justify-content:space-between;align-items:center;flex-wrap:wrap;">
            <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;">
              <button type="button" class="portal-btn portal-btn-light portal-btn-sm" id="php-doc-add-row">+ Add Line Item</button>
              <label class="doc-vat-toggle">
                <input type="checkbox" name="vat_enabled" id="php-doc-vat" value="1" checked>
                <span>Include <?= silabs_esc((string) ($bs['vatRate'] ?? 7.5)) ?>% Nigeria VAT</span>
              </label>
            </div>
            <div class="doc-totals-bar tabular-nums" id="php-doc-totals" data-vat-rate="<?= silabs_esc((string) ($bs['vatRate'] ?? 7.5)) ?>">Subtotal: ₦0 · VAT: ₦0 · Total: ₦0</div>
          </div>

          <label><span>Terms / Payment Notes</span><textarea name="notes" rows="2" maxlength="360" placeholder="Validity, deliverables, or transfer notes..."></textarea></label>
          <div><button type="submit" class="portal-btn portal-btn-primary">Create Branded Document</button></div>
        </form>
      <?php endif; ?>

      <div class="budget-divider">
        <div class="panel-head"><h3>Saved Quotes, Invoices &amp; Receipts</h3><span><?= count($docsList) ?> documents</span></div>
        <?php if (empty($docsList)): ?>
          <p class="portal-empty">No documents issued yet. Create your first quote, invoice, or receipt above.</p>
        <?php else: ?>
          <div class="table-wrap">
            <table class="portal-table">
              <thead><tr><th>Doc #</th><th>Type</th><th>Client</th><th>Issued / Due</th><th class="text-right">Total (₦)</th><th>Status</th><th>Actions</th></tr></thead>
              <tbody>
                <?php foreach ($docsList as $d): ?>
                  <?php
                    $dType = (string) ($d['type'] ?? 'quote');
                    $dStatus = (string) ($d['status'] ?? 'Draft');
                    $dStCls = $dStatus === 'Paid' ? 'is-active-state' : ($dStatus === 'Void' ? 'is-paused-state' : 'is-review-state');
                  ?>
                  <tr>
                    <td><strong><?= silabs_esc((string) ($d['docNumber'] ?? '')) ?></strong></td>
                    <td><span class="event-pill"><?= silabs_esc(strtoupper($dType)) ?></span></td>
                    <td><?= silabs_esc((string) ($d['customerName'] ?? '')) ?></td>
                    <td class="tabular-nums"><?= silabs_esc((string) ($d['issueDate'] ?? '')) ?><br><small class="notice-meta">Due <?= silabs_esc((string) ($d['dueDate'] ?? '')) ?></small></td>
                    <td class="text-right tabular-nums"><strong>₦<?= number_format((int) ($d['total'] ?? 0)) ?></strong><br><small class="notice-meta"><?= !empty($d['vatEnabled']) ? 'Incl. ' . silabs_esc((string) ($d['vatRate'] ?? 7.5)) . '% VAT' : 'VAT exempt' ?></small></td>
                    <td><span class="share-status-text <?= $dStCls ?>"><?= silabs_esc($dStatus) ?></span></td>
                    <td>
                      <div class="user-actions-cell">
                        <button type="button" class="portal-btn portal-btn-light portal-btn-sm" data-print-doc-id="<?= silabs_esc((string) ($d['id'] ?? '')) ?>">Print / PDF</button>
                        <?php if ($canEdit && $dType === 'quote'): ?>
                          <form method="post" class="inline-form">
                            <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
                            <input type="hidden" name="action" value="doc_convert">
                            <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
                            <input type="hidden" name="doc_id" value="<?= silabs_esc((string) ($d['id'] ?? '')) ?>">
                            <input type="hidden" name="to_type" value="invoice">
                            <button type="submit" class="portal-btn portal-btn-light portal-btn-sm">→ Invoice</button>
                          </form>
                        <?php endif; ?>
                        <?php if ($canEdit && $dType === 'invoice' && $dStatus !== 'Paid'): ?>
                          <form method="post" class="inline-form">
                            <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
                            <input type="hidden" name="action" value="doc_convert">
                            <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
                            <input type="hidden" name="doc_id" value="<?= silabs_esc((string) ($d['id'] ?? '')) ?>">
                            <input type="hidden" name="to_type" value="receipt">
                            <button type="submit" class="portal-btn portal-btn-primary portal-btn-sm">→ Receipt</button>
                          </form>
                        <?php endif; ?>
                        <?php if ($canEdit): ?>
                          <form method="post" class="inline-form">
                            <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
                            <input type="hidden" name="action" value="doc_delete">
                            <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
                            <input type="hidden" name="doc_id" value="<?= silabs_esc((string) ($d['id'] ?? '')) ?>">
                            <button type="submit" class="portal-btn portal-btn-danger portal-btn-sm">Delete</button>
                          </form>
                        <?php endif; ?>
                      </div>
                    </td>
                  </tr>
                <?php endforeach; ?>
              </tbody>
            </table>
          </div>
        <?php endif; ?>
      </div>

      <?php if ($canEdit): ?>
        <div class="budget-divider">
          <div class="panel-head"><h3>Saved Company &amp; Bank Transfer Details</h3><span>Printed on every quote, invoice &amp; receipt</span></div>
          <form method="post" class="portal-form">
            <input type="hidden" name="csrf_token" value="<?= silabs_esc($csrfToken) ?>">
            <input type="hidden" name="action" value="billing_settings_save">
            <input type="hidden" name="return_tab" value="<?= silabs_esc($returnTab) ?>">
            <div class="portal-form-grid">
              <label><span>Company Name</span><input type="text" name="company_name" required maxlength="100" value="<?= silabs_esc((string) ($bs['companyName'] ?? '')) ?>"></label>
              <label><span>Tagline</span><input type="text" name="tagline" maxlength="80" value="<?= silabs_esc((string) ($bs['tagline'] ?? '')) ?>"></label>
              <label><span>Website Domain</span><input type="url" name="domain" maxlength="120" value="<?= silabs_esc((string) ($bs['domain'] ?? 'https://silabs.com.ng')) ?>"></label>
              <label><span>Billing Email</span><input type="email" name="email" maxlength="100" value="<?= silabs_esc((string) ($bs['email'] ?? '')) ?>"></label>
              <label><span>Phone</span><input type="text" name="phone" maxlength="40" value="<?= silabs_esc((string) ($bs['phone'] ?? '')) ?>"></label>
              <label><span>TIN / Tax ID</span><input type="text" name="tin" maxlength="40" value="<?= silabs_esc((string) ($bs['tin'] ?? '')) ?>"></label>
              <label><span>Bank Name</span><input type="text" name="bank_name" maxlength="80" value="<?= silabs_esc((string) ($bs['bankName'] ?? '')) ?>" placeholder="e.g. Zenith Bank / GTBank"></label>
              <label><span>Account Name</span><input type="text" name="account_name" maxlength="100" value="<?= silabs_esc((string) ($bs['accountName'] ?? '')) ?>"></label>
              <label><span>Account Number (NUBAN)</span><input type="text" name="account_number" maxlength="30" value="<?= silabs_esc((string) ($bs['accountNumber'] ?? '')) ?>" placeholder="0123456789"></label>
              <label><span>Sort Code / SWIFT</span><input type="text" name="sort_code" maxlength="30" value="<?= silabs_esc((string) ($bs['sortCode'] ?? '')) ?>"></label>
              <label><span>Default VAT Rate (%)</span><input type="number" name="vat_rate" min="0" max="50" step="0.1" value="<?= silabs_esc((string) ($bs['vatRate'] ?? 7.5)) ?>"></label>
              <label><span>Business Address</span><input type="text" name="address" maxlength="180" value="<?= silabs_esc((string) ($bs['address'] ?? '')) ?>"></label>
            </div>
            <label><span>Default Payment Instruction</span><textarea name="payment_note" rows="2" maxlength="240"><?= silabs_esc((string) ($bs['paymentNote'] ?? '')) ?></textarea></label>
            <div><button type="submit" class="portal-btn portal-btn-light">Save Company &amp; Bank Details</button></div>
          </form>
        </div>
      <?php endif; ?>
    </section>
    <?php
}

function silabs_render_workspace_standards_panel(): void
{
    $report = silabs_check_workspace_standards();
    ?>
    <section class="portal-panel">
      <div class="panel-head">
        <h2>Workspace Uniformity Standards</h2>
        <span>Standard v<?= silabs_esc((string) ($report['standardVersion'] ?? '1.0.0')) ?> · <?= (int) ($report['compliantCount'] ?? 0) ?>/<?= (int) ($report['totalWorkspaces'] ?? 8) ?> compliant</span>
      </div>
      <p class="notice-meta" style="margin:0 0 12px;">Every Director workspace under <code>/portal/workspaces/&lt;role&gt;/</code> follows <code>WORKSPACE_STANDARD.md</code>. Run <code>npm run check:workspaces</code> locally to verify before publishing.</p>
      <div class="table-wrap">
        <table class="portal-table">
          <thead><tr><th>Role / Folder</th><th>Owner</th><th>Build Status</th><th>Uniformity</th><th>Notes / Issues</th><th>Open</th></tr></thead>
          <tbody>
            <?php foreach (($report['workspaces'] ?? []) as $ws): ?>
              <tr>
                <td><strong><?= silabs_esc((string) ($ws['short'] ?? $ws['id'])) ?></strong><span class="customer-subline">/portal/workspaces/<?= silabs_esc((string) ($ws['id'] ?? '')) ?>/</span></td>
                <td><?= silabs_esc((string) ($ws['owner'] ?? '—')) ?></td>
                <td><span class="event-pill"><?= silabs_esc(strtoupper((string) ($ws['status'] ?? 'building'))) ?><?= !empty($ws['standardVersion']) ? ' · v' . silabs_esc((string) $ws['standardVersion']) : '' ?></span></td>
                <td><span class="share-status-text <?= !empty($ws['compliant']) ? 'is-active-state' : 'is-paused-state' ?>"><?= !empty($ws['compliant']) ? 'Aligned (' . (int) ($ws['passedCount'] ?? 0) . ' ok)' : 'Drift (' . (int) ($ws['issueCount'] ?? 0) . ')' ?></span></td>
                <td>
                  <?php if (!empty($ws['compliant'])): ?>
                    <span class="notice-meta">Matches shared design, login &amp; security rules.</span>
                  <?php else: ?>
                    <?php foreach (($ws['issues'] ?? []) as $iss): ?>
                      <div class="notice-meta"><?= silabs_esc((string) ($iss['code'] ?? 'ISSUE')) ?>: <?= silabs_esc((string) ($iss['message'] ?? '')) ?></div>
                    <?php endforeach; ?>
                  <?php endif; ?>
                </td>
                <td><a class="portal-btn portal-btn-light portal-btn-sm" href="/portal/workspaces/<?= silabs_esc((string) ($ws['id'] ?? '')) ?>/">Open ↗</a></td>
              </tr>
            <?php endforeach; ?>
          </tbody>
        </table>
      </div>
    </section>
    <?php
}
?>
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <meta name="theme-color" content="#00006A">
  <link rel="icon" type="image/webp" href="/assets/silabs-official.webp">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Manrope:wght@500;600;700;800&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/portal/portal.css?v=20261226-2">
  <title><?= $isLockedWs ? silabs_esc((SILABS_WORKSPACE_ROLES[$lockedWorkspace]['short'] ?? strtoupper($lockedWorkspace)) . ' Workspace | Silabs Workspace') : 'Silabs Workspace | Silabs And Co Technologies Ltd' ?></title>
</head>
<body>
  <header class="portal-header">
    <div class="portal-container portal-header-inner">
      <a class="portal-brand" href="<?= $isLockedWs ? '/portal/index.php' : '/' ?>">
        <img src="/assets/silabs-official.webp" alt="Silabs And Co Technologies Ltd" width="38" height="38">
        <span><strong><?= $isLockedWs ? silabs_esc((SILABS_WORKSPACE_ROLES[$lockedWorkspace]['short'] ?? strtoupper($lockedWorkspace)) . ' Workspace') : 'Silabs Workspace' ?></strong><small>silabs.com.ng · Operations, Analytics &amp; Team Access</small></span>
      </a>
      <div class="portal-header-actions">
        <?php if ($currentUser !== null): ?>
          <?php $wsBadgeShort = SILABS_WORKSPACE_ROLES[$currentUser['workspaceRole'] ?? 'general']['short'] ?? 'Team'; ?>
          <span class="user-badge"><?= silabs_esc($currentUser['displayName']) ?> · <?= silabs_esc($wsBadgeShort) ?> (<?= silabs_esc(strtoupper($currentUser['role'])) ?>)</span>
        <?php endif; ?>
        <?php if ($isLockedWs): ?>
          <a class="portal-btn portal-btn-ghost" href="/portal/index.php">← Main Hub</a>
        <?php endif; ?>
        <a class="portal-btn portal-btn-ghost" href="/">← Public site</a>
        <?php if ($currentUser !== null): ?>
          <form method="post" class="inline-form">
            <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
            <input type="hidden" name="action" value="logout">
            <button class="portal-btn portal-btn-light" type="submit">Sign out</button>
          </form>
        <?php endif; ?>
      </div>
    </div>
  </header>

  <main class="portal-container portal-main">
    <?php if ($currentUser === null): ?>
      <section class="portal-auth-wrap">
        <div class="portal-auth-card">
          <span class="portal-kicker"><?= $configured ? 'SILABS WORKSPACE' : 'FIRST-TIME SETUP' ?></span>
          <h1><?= $configured ? 'Sign in to Silabs Workspace' : 'Create Workspace Admin' ?></h1>
          <p class="portal-sub">
            <?= $configured
                ? 'Authorized team access for website analytics, director card sharing links, internal notices, and user administration.'
                : 'No administrator account exists yet. Create your primary admin login to unlock Silabs Workspace.' ?>
          </p>

          <?php if ($error !== ''): ?>
            <div class="portal-alert portal-alert-error" role="alert"><?= silabs_esc($error) ?></div>
          <?php endif; ?>

          <form method="post" class="portal-form">
            <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
            <input type="hidden" name="action" value="<?= $configured ? 'login' : 'setup' ?>">

            <?php if (!$configured): ?>
              <label>
                <span>Full name</span>
                <input type="text" name="display_name" required maxlength="80" placeholder="Mr. Sarverun Simeon Tertese">
              </label>
            <?php endif; ?>

            <label>
              <span>Username</span>
              <input type="text" name="username" required autocomplete="username" placeholder="admin" value="<?= silabs_esc($envManaged ? silabs_env_admin_user() : '') ?>">
            </label>

            <label>
              <span>Password</span>
              <input type="password" name="password" required minlength="<?= $configured ? '1' : '8' ?>" autocomplete="<?= $configured ? 'current-password' : 'new-password' ?>" placeholder="<?= $configured ? 'Enter password' : 'Minimum 8 characters' ?>">
            </label>

            <?php if (!$configured): ?>
              <label>
                <span>Confirm password</span>
                <input type="password" name="confirm_password" required minlength="8" autocomplete="new-password" placeholder="Re-enter password">
              </label>
            <?php endif; ?>

            <button class="portal-btn portal-btn-primary portal-btn-full" type="submit">
              <?= $configured ? 'Enter Silabs Workspace →' : 'Create Admin & Enter Workspace →' ?>
            </button>
          </form>
        </div>
      </section>
    <?php else: ?>
      <nav class="workspace-tabs" aria-label="Workspace sections">
        <?php
          $userWsRole = $currentUser['workspaceRole'] ?? 'general';
          $showRoleWsTab = $currentUser['role'] === 'admin' || (!empty($allowedWorkspaces) && $userWsRole !== 'general' && $userWsRole !== 'cfo');
        ?>
        <a class="workspace-tab <?= $activeTab === 'overview' ? 'is-active' : '' ?>" href="/portal/index.php?tab=overview">Overview &amp; Analytics</a>
        <?php if ($hasFinanceAccess): ?>
          <a class="workspace-tab <?= $activeTab === 'finance' ? 'is-active' : '' ?>" href="/portal/index.php?tab=finance">Financial Management</a>
        <?php endif; ?>
        <?php if ($showRoleWsTab): ?>
          <?php $wsTabTitle = ($currentUser['role'] === 'admin' || $userWsRole === 'ceo') ? 'Role Workspaces' : (SILABS_WORKSPACE_ROLES[$userWsRole]['short'] . ' Tools'); ?>
          <a class="workspace-tab <?= $activeTab === 'workspace' ? 'is-active' : '' ?>" href="/portal/index.php?tab=workspace&amp;ws=<?= silabs_esc($activeRoleWs) ?>"><?= silabs_esc($wsTabTitle) ?></a>
        <?php endif; ?>
        <a class="workspace-tab <?= $activeTab === 'customers' ? 'is-active' : '' ?>" href="/portal/index.php?tab=customers">Customers</a>
        <a class="workspace-tab <?= $activeTab === 'requests' ? 'is-active' : '' ?>" href="/portal/index.php?tab=requests">Role Requests<?php if ($myOpenRequestsCount > 0): ?><span class="tab-count-badge"><?= (int) $myOpenRequestsCount ?></span><?php endif; ?></a>
        <a class="workspace-tab <?= $activeTab === 'directory' ? 'is-active' : '' ?>" href="/portal/index.php?tab=directory">Product &amp; Executive Shares</a>
        <a class="workspace-tab <?= $activeTab === 'notices' ? 'is-active' : '' ?>" href="/portal/index.php?tab=notices">Team Notices</a>
        <a class="workspace-tab <?= $activeTab === 'apks' ? 'is-active' : '' ?>" href="/portal/index.php?tab=apks">Mobile APKs</a>
        <?php if ($currentUser['role'] === 'admin'): ?>
          <a class="workspace-tab <?= $activeTab === 'users' ? 'is-active' : '' ?>" href="/portal/index.php?tab=users">User Management</a>
        <?php endif; ?>
      </nav>

      <?php if ($error !== ''): ?>
        <div class="portal-alert portal-alert-error" role="alert"><?= silabs_esc($error) ?></div>
      <?php endif; ?>
      <?php if ($notice !== ''): ?>
        <div class="portal-alert portal-alert-ok" role="status"><?= silabs_esc($notice) ?></div>
      <?php endif; ?>

      <?php if ($activeTab === 'overview'): ?>
        <?php
          $totals = $analytics['totals'] ?? [];
          $pageViews = (int) ($totals['page_view'] ?? 0);
          $directorShares = (int) ($totals['director_share'] ?? 0);
          $enquiriesTotal = (int) ($totals['enquiry_whatsapp'] ?? 0) + (int) ($totals['enquiry_email'] ?? 0);
          $productClicks = (int) ($totals['product_click'] ?? 0);
          $views7 = array_sum(array_map(static fn ($d) => $d['views'], array_slice($days14, -7)));
        ?>
        <div class="portal-dash-top">
          <div>
            <span class="portal-kicker">SILABS WORKSPACE · OVERVIEW</span>
            <h1>Website &amp; Leadership Performance</h1>
          </div>
          <div class="portal-dash-controls">
            <a class="portal-btn portal-btn-light" href="/portal/index.php?tab=overview">Refresh</a>
            <?php if ($currentUser['role'] === 'admin'): ?>
              <form method="post" class="inline-form">
                <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                <input type="hidden" name="action" value="reset_analytics">
                <button class="portal-btn portal-btn-danger" type="submit">Reset counters</button>
              </form>
            <?php endif; ?>
          </div>
        </div>

        <section class="portal-kpis" aria-label="Key metrics">
          <article class="kpi-card"><span>Total Page Views</span><strong><?= $pageViews ?></strong><small><?= $views7 ?> in the last 7 days</small></article>
          <article class="kpi-card"><span>Executive Card Shares</span><strong><?= $directorShares ?></strong><small>Profile &amp; mandate links</small></article>
          <article class="kpi-card"><span>Enquiry Submissions</span><strong><?= $enquiriesTotal ?></strong><small><?= (int) ($totals['enquiry_whatsapp'] ?? 0) ?> WhatsApp · <?= (int) ($totals['enquiry_email'] ?? 0) ?> Email</small></article>
          <article class="kpi-card"><span>Product &amp; Partner Clicks</span><strong><?= $productClicks ?></strong><small>Outbound ecosystem visits</small></article>
        </section>

        <section class="portal-panel">
          <div class="panel-head">
            <h2>14-Day Page View Trend</h2>
            <span>Updated <?= silabs_esc((string) ($analytics['updatedAt'] ?? '')) ?></span>
          </div>
          <div class="chart-bars">
            <?php foreach ($days14 as $day => $counts): ?>
              <?php $pct = $maxDay > 0 ? max(4, (int) round(($counts['views'] / $maxDay) * 100)) : 4; ?>
              <div class="chart-col" title="<?= silabs_esc($day) ?>: <?= $counts['views'] ?> views">
                <div class="chart-track"><div class="chart-fill" style="height: <?= $counts['views'] > 0 ? $pct : 3 ?>%"></div></div>
                <b><?= $counts['views'] ?></b>
                <small><?= silabs_esc(substr($day, 5)) ?></small>
              </div>
            <?php endforeach; ?>
          </div>
        </section>

        <section class="portal-grid-2">
          <article class="portal-panel">
            <div class="panel-head"><h2>Most Shared Executive Cards</h2><span>silabs.com.ng/#director-*</span></div>
            <?php $topDirectors = silabs_top_list($analytics['directors'] ?? []); ?>
            <?php if (empty($topDirectors)): ?>
              <p class="portal-empty">No director card share events recorded yet.</p>
            <?php else: ?>
              <ul class="metric-list">
                <?php foreach ($topDirectors as $name => $count): ?>
                  <li><span><?= silabs_esc((string) $name) ?></span><strong><?= (int) $count ?></strong></li>
                <?php endforeach; ?>
              </ul>
            <?php endif; ?>
          </article>

          <article class="portal-panel">
            <div class="panel-head"><h2>Product &amp; Ecosystem Clicks</h2><span>Outbound interest</span></div>
            <?php $topProducts = silabs_top_list($analytics['products'] ?? []); ?>
            <?php if (empty($topProducts)): ?>
              <p class="portal-empty">No product or partner clicks recorded yet.</p>
            <?php else: ?>
              <ul class="metric-list">
                <?php foreach ($topProducts as $name => $count): ?>
                  <li><span><?= silabs_esc((string) $name) ?></span><strong><?= (int) $count ?></strong></li>
                <?php endforeach; ?>
              </ul>
            <?php endif; ?>
          </article>

          <article class="portal-panel">
            <div class="panel-head"><h2>Enquiries by Service</h2><span>WhatsApp &amp; email drafts</span></div>
            <?php $topServices = silabs_top_list($analytics['services'] ?? []); ?>
            <?php if (empty($topServices)): ?>
              <p class="portal-empty">No enquiry drafts recorded yet.</p>
            <?php else: ?>
              <ul class="metric-list">
                <?php foreach ($topServices as $name => $count): ?>
                  <li><span><?= silabs_esc((string) $name) ?></span><strong><?= (int) $count ?></strong></li>
                <?php endforeach; ?>
              </ul>
            <?php endif; ?>
          </article>

          <article class="portal-panel">
            <div class="panel-head"><h2>Traffic Sources &amp; Devices</h2><span>First-party breakdown</span></div>
            <?php $topRefs = silabs_top_list($analytics['referrers'] ?? [], 5); ?>
            <?php $devices = silabs_top_list($analytics['devices'] ?? [], 5); ?>
            <?php if (empty($topRefs) && empty($devices)): ?>
              <p class="portal-empty">No visit source data recorded yet.</p>
            <?php else: ?>
              <ul class="metric-list">
                <?php foreach ($topRefs as $ref => $count): ?>
                  <li><span>Source: <?= silabs_esc((string) $ref) ?></span><strong><?= (int) $count ?></strong></li>
                <?php endforeach; ?>
                <?php foreach ($devices as $dev => $count): ?>
                  <li><span>Device: <?= silabs_esc((string) $dev) ?></span><strong><?= (int) $count ?></strong></li>
                <?php endforeach; ?>
              </ul>
            <?php endif; ?>
          </article>
        </section>

        <section class="portal-panel">
          <div class="panel-head"><h2>Recent Activity</h2><span>Latest 15 events</span></div>
          <?php $recent = array_slice($analytics['recent'] ?? [], 0, 15); ?>
          <?php if (empty($recent)): ?>
            <p class="portal-empty">Activity will appear here as visitors browse silabs.com.ng, share director cards, or start enquiries.</p>
          <?php else: ?>
            <div class="table-wrap">
              <table class="portal-table">
                <thead><tr><th>Event</th><th>Target / Label</th><th>Device</th><th>Source</th><th>Time (UTC)</th></tr></thead>
                <tbody>
                  <?php foreach ($recent as $row): ?>
                    <tr>
                      <td><span class="event-pill"><?= silabs_esc((string) ($row['type'] ?? '')) ?></span></td>
                      <td><?= silabs_esc((string) ($row['label'] ?? '')) ?></td>
                      <td><?= silabs_esc((string) ($row['device'] ?? '')) ?></td>
                      <td><?= silabs_esc((string) ($row['referrer'] ?? '')) ?></td>
                      <td><?= silabs_esc(substr((string) ($row['timestamp'] ?? ''), 0, 19)) ?></td>
                    </tr>
                  <?php endforeach; ?>
                </tbody>
              </table>
            </div>
          <?php endif; ?>
        </section>

      <?php elseif ($activeTab === 'customers'): ?>
        <?php
          $canEditCust = $currentUser['role'] === 'admin' || $currentUser['role'] === 'editor';
          $cusActiveCount = count(array_filter($customersList, static fn ($c) => ($c['status'] ?? '') === 'Active'));
          $cusLeadCount = count(array_filter($customersList, static fn ($c) => in_array(($c['status'] ?? ''), ['Onboarding', 'Lead'], true)));
          $cusTotalVal = array_sum(array_map(static fn ($c) => max(0, (int) ($c['accountValue'] ?? 0)), $customersList));
          $cusProductOpts = array_values(array_unique(array_filter(array_map(static fn ($c) => (string) ($c['product'] ?? ''), $customersList))));
          sort($cusProductOpts);
          $ownerRoleChoice = ($wsRoleNav !== 'general' && $wsRoleNav !== '') ? $wsRoleNav : 'cmo';
        ?>
        <div class="portal-dash-top">
          <div>
            <span class="portal-kicker">CUSTOMER ACCOUNTS</span>
            <h1>Customers &amp; Client Directory</h1>
            <p class="portal-sub" style="margin:0">Track active clients, onboarding implementations, and leads across Silabs products and services.</p>
          </div>
          <div class="portal-dash-controls">
            <button id="php-cus-export-csv" class="portal-btn portal-btn-light" type="button">Export CSV ↓</button>
            <?php if (!$canEditCust): ?>
              <span class="role-pill role-pill-viewer">READ-ONLY VIEW</span>
            <?php endif; ?>
          </div>
        </div>
        <script id="php-customers-payload" type="application/json"><?= json_encode(['customers' => $customersList], JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_SLASHES) ?></script>

        <section class="portal-kpis">
          <article class="kpi-card"><span>Total Customers</span><strong><?= count($customersList) ?></strong><small>Registered client records</small></article>
          <article class="kpi-card"><span>Active Accounts</span><strong><?= $cusActiveCount ?></strong><small>Live product or retainer clients</small></article>
          <article class="kpi-card"><span>Onboarding &amp; Leads</span><strong><?= $cusLeadCount ?></strong><small>Implementations &amp; proposals</small></article>
          <article class="kpi-card"><span>Account Value (NGN)</span><strong>₦<?= number_format($cusTotalVal) ?></strong><small>Combined contract &amp; pipeline value</small></article>
        </section>

        <?php if ($canEditCust): ?>
          <section class="portal-panel">
            <div class="panel-head"><h2>Add Customer Account</h2><span>Shared across role workspaces</span></div>
            <form method="post" class="portal-form">
              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
              <input type="hidden" name="action" value="cus_add">
              <div class="portal-form-grid">
                <label><span>Customer / Organization Name</span><input type="text" name="name" required maxlength="100" placeholder="e.g. Summit Hospitality Ltd"></label>
                <label><span>Primary Contact Person</span><input type="text" name="contact_name" maxlength="80" placeholder="e.g. Chinedu Okafor"></label>
                <label><span>Email</span><input type="email" name="email" maxlength="100" placeholder="ops@clientdomain.ng"></label>
                <label><span>Phone / WhatsApp</span><input type="text" name="phone" maxlength="40" placeholder="+234 803 000 0000"></label>
                <label>
                  <span>Product / Service</span>
                  <select name="product">
                    <?php foreach (['UniXpress', 'CampPhoto AI', 'iRoya', 'MyPlatoon', 'TechDialect', 'Silabs AI', 'OvaAI', 'Minimids', 'Custom Software', 'IT Consulting', 'Technology Training'] as $pOpt): ?>
                      <option value="<?= silabs_esc($pOpt) ?>" <?= $pOpt === 'Custom Software' ? 'selected' : '' ?>><?= silabs_esc($pOpt) ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label>
                  <span>Account Status</span>
                  <select name="status">
                    <option value="Active">Active</option>
                    <option value="Onboarding" selected>Onboarding</option>
                    <option value="Lead">Lead</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </label>
                <label>
                  <span>Account Owner Role</span>
                  <select name="owner_role">
                    <?php foreach (SILABS_INTER_ROLE_KEYS as $rk): ?>
                      <option value="<?= silabs_esc($rk) ?>" <?= $ownerRoleChoice === $rk ? 'selected' : '' ?>><?= silabs_esc(SILABS_WORKSPACE_ROLES[$rk]['short'] ?? strtoupper($rk)) ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label><span>Account Value (₦ NGN)</span><input type="number" name="account_value" min="0" value="0"></label>
              </div>
              <label><span>Notes</span><textarea name="notes" rows="2" maxlength="300" placeholder="Deployment scope, next milestone, or support notes..."></textarea></label>
              <div><button class="portal-btn portal-btn-primary" type="submit">Add Customer</button></div>
            </form>
          </section>
        <?php endif; ?>

        <section class="portal-panel">
          <div class="panel-head"><h2>Customer Directory</h2><span id="php-cus-count"><?= count($customersList) ?> records</span></div>
          <div class="finance-toolbar">
            <div class="segmented-control" role="group" aria-label="Filter customers by status">
              <button class="segmented-btn is-active" type="button" data-cus-status="all">All</button>
              <button class="segmented-btn" type="button" data-cus-status="Active">Active</button>
              <button class="segmented-btn" type="button" data-cus-status="Onboarding">Onboarding</button>
              <button class="segmented-btn" type="button" data-cus-status="Lead">Leads</button>
              <button class="segmented-btn" type="button" data-cus-status="Inactive">Inactive</button>
            </div>
            <div class="finance-filters">
              <select id="php-cus-prod" class="inline-select" aria-label="Filter by product">
                <option value="all">All Products</option>
                <?php foreach ($cusProductOpts as $pOpt): ?>
                  <option value="<?= silabs_esc($pOpt) ?>"><?= silabs_esc($pOpt) ?></option>
                <?php endforeach; ?>
              </select>
              <input id="php-cus-search" class="finance-search-input" type="search" placeholder="Search customer, contact, email...">
            </div>
          </div>

          <?php if (empty($customersList)): ?>
            <p class="portal-empty">No customer accounts recorded yet.</p>
          <?php else: ?>
            <p id="php-cus-empty" class="portal-empty hidden">No customer records match the selected filters.</p>
            <div id="php-cus-table-wrap" class="table-wrap">
              <table class="portal-table">
                <thead><tr><th>Customer</th><th>Contact</th><th>Product &amp; Owner</th><th class="text-right">Value (₦)</th><th>Status</th><th>Actions</th></tr></thead>
                <tbody>
                  <?php foreach ($customersList as $c): ?>
                    <?php
                      $cSt = (string) ($c['status'] ?? 'Active');
                      $cOwner = (string) ($c['ownerRole'] ?? 'cmo');
                      $cStCls = $cSt === 'Active' ? 'is-active-state' : ($cSt === 'Inactive' ? 'is-paused-state' : 'is-review-state');
                      $cSearch = strtolower(trim((string) ($c['name'] ?? '') . ' ' . (string) ($c['contactName'] ?? '') . ' ' . (string) ($c['email'] ?? '') . ' ' . (string) ($c['phone'] ?? '') . ' ' . (string) ($c['product'] ?? '') . ' ' . (string) ($c['notes'] ?? '')));
                    ?>
                    <tr data-cus-row data-status="<?= silabs_esc($cSt) ?>" data-product="<?= silabs_esc((string) ($c['product'] ?? '')) ?>" data-search="<?= silabs_esc($cSearch) ?>">
                      <td>
                        <strong><?= silabs_esc((string) ($c['name'] ?? '')) ?></strong>
                        <?php if (in_array((string) ($c['source'] ?? ''), ['website_whatsapp', 'website_email'], true)): ?>
                          <span class="customer-subline">Website enquiry · <?= ($c['source'] ?? '') === 'website_whatsapp' ? 'WhatsApp' : 'Email' ?></span>
                        <?php endif; ?>
                        <?php if ((string) ($c['notes'] ?? '') !== ''): ?>
                          <span class="customer-subline"><?= silabs_esc((string) $c['notes']) ?></span>
                        <?php endif; ?>
                      </td>
                      <td>
                        <span><?= silabs_esc((string) ($c['contactName'] ?? '—') ?: '—') ?></span>
                        <?php $contactBits = implode(' · ', array_filter([(string) ($c['email'] ?? ''), (string) ($c['phone'] ?? '')])); ?>
                        <?php if ($contactBits !== ''): ?>
                          <span class="customer-subline"><?= silabs_esc($contactBits) ?></span>
                        <?php endif; ?>
                      </td>
                      <td>
                        <strong><?= silabs_esc((string) ($c['product'] ?? 'Custom Software')) ?></strong>
                        <span class="customer-subline">Owner: <?= silabs_esc(SILABS_WORKSPACE_ROLES[$cOwner]['short'] ?? strtoupper($cOwner)) ?></span>
                      </td>
                      <td class="text-right"><strong>₦<?= number_format((int) ($c['accountValue'] ?? 0)) ?></strong></td>
                      <td><span class="share-status-text <?= $cStCls ?>"><?= silabs_esc($cSt) ?></span></td>
                      <td>
                        <?php if ($canEditCust): ?>
                          <div class="user-actions-cell">
                            <form method="post" class="user-actions-cell">
                              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                              <input type="hidden" name="action" value="cus_update">
                              <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($c['id'] ?? '')) ?>">
                              <select name="status" class="inline-select">
                                <?php foreach (['Active', 'Onboarding', 'Lead', 'Inactive'] as $stOpt): ?>
                                  <option value="<?= $stOpt ?>" <?= $cSt === $stOpt ? 'selected' : '' ?>><?= $stOpt ?></option>
                                <?php endforeach; ?>
                              </select>
                              <select name="owner_role" class="inline-select">
                                <?php foreach (SILABS_INTER_ROLE_KEYS as $rk): ?>
                                  <option value="<?= silabs_esc($rk) ?>" <?= $cOwner === $rk ? 'selected' : '' ?>><?= silabs_esc(SILABS_WORKSPACE_ROLES[$rk]['short'] ?? strtoupper($rk)) ?></option>
                                <?php endforeach; ?>
                              </select>
                              <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Save</button>
                            </form>
                            <?php if ($hasFinanceAccess): ?>
                              <a class="portal-btn portal-btn-light portal-btn-sm" href="/portal/index.php?tab=finance&amp;quote_customer=<?= urlencode((string) ($c['id'] ?? '')) ?>#php-branded-docs">Quote →</a>
                            <?php endif; ?>
                            <form method="post" class="inline-form">
                              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                              <input type="hidden" name="action" value="cus_handoff_project">
                              <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($c['id'] ?? '')) ?>">
                              <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Start Project →</button>
                            </form>
                            <a class="portal-btn portal-btn-light portal-btn-sm" href="/portal/index.php?tab=requests&amp;customer=<?= urlencode((string) ($c['name'] ?? '')) ?>">Request →</a>
                            <form method="post" class="inline-form">
                              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                              <input type="hidden" name="action" value="cus_delete">
                              <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($c['id'] ?? '')) ?>">
                              <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Delete</button>
                            </form>
                          </div>
                        <?php else: ?>
                          <span class="notice-meta">View only</span>
                        <?php endif; ?>
                      </td>
                    </tr>
                  <?php endforeach; ?>
                </tbody>
              </table>
            </div>
          <?php endif; ?>
        </section>

      <?php elseif ($activeTab === 'requests'): ?>
        <?php
          $canEditReq = $currentUser['role'] === 'admin' || $currentUser['role'] === 'editor';
          $myReqRole = $wsRoleNav;
          $prefillCust = silabs_clean_text((string) ($_GET['customer'] ?? ''), 100);
          $reqOpenCount = count(array_filter($requestsList, static fn ($r) => in_array(($r['status'] ?? ''), ['Open', 'In Review'], true)));
          $reqDoneCount = count(array_filter($requestsList, static fn ($r) => in_array(($r['status'] ?? ''), ['Approved', 'Completed'], true)));
          $cusNamesList = array_values(array_filter(array_map(static fn ($c) => (string) ($c['name'] ?? ''), $customersList)));
          if ($prefillCust !== '' && !in_array($prefillCust, $cusNamesList, true)) {
              $cusNamesList[] = $prefillCust;
          }
          $defaultTargetRole = $myReqRole === 'cmo' ? 'cpo' : 'cfo';
        ?>
        <div class="portal-dash-top">
          <div>
            <span class="portal-kicker">INTER-ROLE COORDINATION</span>
            <h1>Portal Requests Across Roles</h1>
            <p class="portal-sub" style="margin:0">Send, track, and resolve cross-department approvals, customer handoffs, budgets, and provisioning tasks.</p>
          </div>
          <?php if (!$canEditReq): ?>
            <span class="role-pill role-pill-viewer">READ-ONLY VIEW</span>
          <?php endif; ?>
        </div>

        <section class="portal-kpis">
          <article class="kpi-card"><span>Total Requests</span><strong><?= count($requestsList) ?></strong><small>Cross-role portal log</small></article>
          <article class="kpi-card"><span>Open / In Review</span><strong><?= $reqOpenCount ?></strong><small>Awaiting action or sign-off</small></article>
          <article class="kpi-card"><span>Assigned to My Role</span><strong><?= $myOpenRequestsCount ?></strong><small>Routed to <?= silabs_esc(SILABS_WORKSPACE_ROLES[$myReqRole]['short'] ?? strtoupper($myReqRole)) ?></small></article>
          <article class="kpi-card"><span>Approved / Completed</span><strong><?= $reqDoneCount ?></strong><small>Resolved items</small></article>
        </section>

        <?php if ($canEditReq): ?>
          <section class="portal-panel">
            <div class="panel-head"><h2>Submit Cross-Role Request</h2><span>From: <?= silabs_esc(SILABS_WORKSPACE_ROLES[$myReqRole]['short'] ?? strtoupper($myReqRole)) ?></span></div>
            <form method="post" class="portal-form">
              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
              <input type="hidden" name="action" value="req_add">
              <div class="portal-form-grid">
                <label><span>Request Summary</span><input type="text" name="title" required maxlength="120" placeholder="e.g. Approve hosting renewal or client onboarding setup"></label>
                <label>
                  <span>Assign To Role</span>
                  <select name="to_role">
                    <?php foreach (SILABS_INTER_ROLE_KEYS as $rk): ?>
                      <option value="<?= silabs_esc($rk) ?>" <?= $defaultTargetRole === $rk ? 'selected' : '' ?>><?= silabs_esc(SILABS_WORKSPACE_ROLES[$rk]['short'] ?? strtoupper($rk)) ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label>
                  <span>Category</span>
                  <select name="category">
                    <?php foreach (['Sales & Customer', 'Project Delivery', 'Budget & Invoice', 'HR & Onboarding', 'Security & Access', 'Operations & Vendor', 'Executive Approval'] as $catOpt): ?>
                      <?php $selCat = $prefillCust !== '' ? 'Sales & Customer' : 'Operations & Vendor'; ?>
                      <option value="<?= silabs_esc($catOpt) ?>" <?= $catOpt === $selCat ? 'selected' : '' ?>><?= silabs_esc($catOpt) ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label>
                  <span>Priority</span>
                  <select name="priority">
                    <option value="Normal" selected>Normal</option>
                    <option value="High">High</option>
                    <option value="Urgent">Urgent</option>
                    <option value="Low">Low</option>
                  </select>
                </label>
                <label>
                  <span>Linked Customer (optional)</span>
                  <select name="customer_name">
                    <option value="">None (Internal request)</option>
                    <?php foreach ($cusNamesList as $cn): ?>
                      <option value="<?= silabs_esc($cn) ?>" <?= $prefillCust === $cn ? 'selected' : '' ?>><?= silabs_esc($cn) ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label><span>Target Due Date</span><input type="date" name="due_date" value="<?= gmdate('Y-m-d', strtotime('+4 days')) ?>"></label>
              </div>
              <label><span>Details &amp; Context</span><textarea name="description" rows="2" maxlength="400" placeholder="Include expected deliverable, customer context, or approval notes..."></textarea></label>
              <div><button class="portal-btn portal-btn-primary" type="submit">Send Portal Request</button></div>
            </form>
          </section>
        <?php endif; ?>

        <section class="portal-panel">
          <div class="panel-head"><h2>Role Request Queue</h2><span id="php-req-count"><?= count($requestsList) ?> total items</span></div>
          <div class="finance-toolbar">
            <div class="segmented-control" role="group" aria-label="Filter requests">
              <button class="segmented-btn is-active" type="button" data-req-scope="all">All</button>
              <button class="segmented-btn" type="button" data-req-scope="assigned">Assigned to Me</button>
              <button class="segmented-btn" type="button" data-req-scope="sent">Sent by Me</button>
              <button class="segmented-btn" type="button" data-req-scope="open">Open / Review</button>
              <button class="segmented-btn" type="button" data-req-scope="done">Completed</button>
            </div>
            <div class="finance-filters">
              <select id="php-req-role" class="inline-select" aria-label="Filter by role">
                <option value="all">All Roles</option>
                <?php foreach (SILABS_INTER_ROLE_KEYS as $rk): ?>
                  <option value="<?= silabs_esc($rk) ?>"><?= silabs_esc(SILABS_WORKSPACE_ROLES[$rk]['short'] ?? strtoupper($rk)) ?></option>
                <?php endforeach; ?>
              </select>
              <input id="php-req-search" class="finance-search-input" type="search" placeholder="Search title, customer, notes...">
            </div>
          </div>

          <p id="php-req-empty" class="portal-empty <?= empty($requestsList) ? '' : 'hidden' ?>">No portal requests match the selected filters.</p>
          <div id="php-req-list" class="request-list" data-my-role="<?= silabs_esc($myReqRole) ?>" data-my-uid="<?= silabs_esc((string) $currentUser['id']) ?>">
            <?php foreach ($requestsList as $r): ?>
              <?php
                $rFrom = (string) ($r['fromRole'] ?? 'general');
                $rTo = (string) ($r['toRole'] ?? 'admin');
                $rStatus = (string) ($r['status'] ?? 'Open');
                $rIsAssignedOpen = ($rTo === $myReqRole) && in_array($rStatus, ['Open', 'In Review'], true);
                $rStClass = in_array($rStatus, ['Approved', 'Completed'], true) ? 'is-active-state' : ($rStatus === 'Declined' ? 'is-paused-state' : 'is-review-state');
                $fromLabel = SILABS_WORKSPACE_ROLES[$rFrom]['short'] ?? strtoupper($rFrom);
                $toLabel = SILABS_WORKSPACE_ROLES[$rTo]['short'] ?? strtoupper($rTo);
                $metaParts = [$fromLabel . ' → ' . $toLabel, (string) ($r['category'] ?? 'Request'), (string) ($r['priority'] ?? 'Normal')];
                if ((string) ($r['customerName'] ?? '') !== '') {
                    $metaParts[] = 'Customer: ' . (string) $r['customerName'];
                }
                if ((string) ($r['dueDate'] ?? '') !== '') {
                    $metaParts[] = 'Due ' . (string) $r['dueDate'];
                }
                $rCanRespond = $canEditReq && (
                    $currentUser['role'] === 'admin' ||
                    $myReqRole === 'ceo' ||
                    $myReqRole === $rTo ||
                    $myReqRole === $rFrom ||
                    $currentUser['id'] === ($r['fromUserId'] ?? '')
                );
                $rCanDelete = $canEditReq && (
                    $currentUser['role'] === 'admin' ||
                    $myReqRole === $rFrom ||
                    $currentUser['id'] === ($r['fromUserId'] ?? '')
                );
                $rSearch = strtolower(trim((string) ($r['title'] ?? '') . ' ' . (string) ($r['description'] ?? '') . ' ' . (string) ($r['customerName'] ?? '') . ' ' . (string) ($r['resolutionNote'] ?? '') . ' ' . (string) ($r['fromUser'] ?? '') . ' ' . (string) ($r['category'] ?? '')));
              ?>
              <article class="request-card <?= $rIsAssignedOpen ? 'is-assigned' : '' ?>" data-req-row data-from="<?= silabs_esc($rFrom) ?>" data-to="<?= silabs_esc($rTo) ?>" data-uid="<?= silabs_esc((string) ($r['fromUserId'] ?? '')) ?>" data-status="<?= silabs_esc($rStatus) ?>" data-search="<?= silabs_esc($rSearch) ?>">
                <div class="request-head">
                  <div>
                    <div class="request-route"><?= silabs_esc(implode(' · ', $metaParts)) ?></div>
                    <h3><?= silabs_esc((string) ($r['title'] ?? '')) ?></h3>
                  </div>
                  <span class="share-status-text <?= $rStClass ?>"><?= silabs_esc($rStatus) ?></span>
                </div>
                <?php if ((string) ($r['description'] ?? '') !== ''): ?>
                  <p class="request-desc"><?= silabs_esc((string) $r['description']) ?></p>
                <?php endif; ?>
                <div class="notice-meta">Requested by <?= silabs_esc((string) ($r['fromUser'] ?? $fromLabel)) ?> · <?= silabs_esc((string) ($r['createdAt'] ?? '')) ?></div>
                <?php if ((string) ($r['resolutionNote'] ?? '') !== ''): ?>
                  <div class="request-response-box">Resolution (<?= silabs_esc((string) ($r['respondedBy'] ?? 'Team')) ?> · <?= silabs_esc((string) ($r['updatedAt'] ?? '')) ?>): <?= silabs_esc((string) $r['resolutionNote']) ?></div>
                <?php endif; ?>
                <?php if ($rCanRespond || $rCanDelete): ?>
                  <div class="request-controls-row">
                    <?php if ($rCanRespond): ?>
                      <form method="post" class="user-actions-cell" style="flex:1;flex-wrap:wrap;">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="req_update">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($r['id'] ?? '')) ?>">
                        <input class="inline-note-input" type="text" name="resolution_note" maxlength="300" value="<?= silabs_esc((string) ($r['resolutionNote'] ?? '')) ?>" placeholder="Add response or resolution note...">
                        <select name="status" class="inline-select">
                          <?php foreach (SILABS_REQUEST_STATUSES as $stOpt): ?>
                            <option value="<?= silabs_esc($stOpt) ?>" <?= $rStatus === $stOpt ? 'selected' : '' ?>><?= silabs_esc($stOpt) ?></option>
                          <?php endforeach; ?>
                        </select>
                        <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Update</button>
                      </form>
                    <?php endif; ?>
                    <?php if ($rCanDelete): ?>
                      <form method="post" class="inline-form">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="req_delete">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($r['id'] ?? '')) ?>">
                        <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Delete</button>
                      </form>
                    <?php endif; ?>
                  </div>
                <?php endif; ?>
              </article>
            <?php endforeach; ?>
          </div>
        </section>

      <?php elseif ($activeTab === 'directory'): ?>
        <?php
          $canEditShares = $currentUser['role'] === 'admin' || $currentUser['role'] === 'editor';
          $prsTotal = count($productSharesList);
          $prsActive = count(array_filter($productSharesList, static fn ($p) => ($p['shareEnabled'] ?? true) !== false));
          $prsSharesSum = array_sum(array_map(static fn ($p) => (int) ($p['shareCount'] ?? 0), $productSharesList));
          $prsClicksSum = array_sum(array_map(static fn ($p) => (int) ($p['clickCount'] ?? 0), $productSharesList));
        ?>
        <div class="portal-dash-top">
          <div>
            <span class="portal-kicker">PRODUCT &amp; EXECUTIVE SHARING</span>
            <h1>Product Shares &amp; Executive Cards</h1>
          </div>
        </div>

        <section class="portal-kpis">
          <article class="kpi-card"><span>Shareable Products</span><strong><?= $prsTotal ?></strong><small>Built-in, custom &amp; APK releases</small></article>
          <article class="kpi-card"><span>Active Share Links</span><strong><?= $prsActive ?></strong><small><?= $prsTotal - $prsActive ?> paused on public site</small></article>
          <article class="kpi-card"><span>Total Product Shares</span><strong><?= $prsSharesSum ?></strong><small>Direct share button actions</small></article>
          <article class="kpi-card"><span>Total Product Clicks</span><strong><?= $prsClicksSum ?></strong><small>Outbound &amp; APK download clicks</small></article>
        </section>

        <section class="portal-panel">
          <div class="panel-head">
            <h2>Product Share Links &amp; Controls</h2>
            <span>Public cards at https://silabs.com.ng/#product-*</span>
          </div>
          <div class="product-shares-grid">
            <?php foreach ($productSharesList as $p): ?>
              <?php
                $pSlug = (string) ($p['slug'] ?? '');
                $pUrl = (string) ($p['shareUrl'] ?? ('https://silabs.com.ng/#product-' . $pSlug));
                $pTarget = (string) ($p['targetUrl'] ?? '');
                $pEnabled = ($p['shareEnabled'] ?? true) !== false;
                $pFromApk = !empty($p['fromApk']);
                $pBuiltin = !empty($p['isBuiltin']);
                $pKind = $pFromApk ? 'Android APK Release' : ($pBuiltin ? 'Core Product' : 'Custom Share Link');
              ?>
              <article class="share-card">
                <div class="share-card-head">
                  <div>
                    <h3><?= silabs_esc((string) ($p['name'] ?? $pSlug)) ?></h3>
                    <div class="share-card-meta"><?= silabs_esc((string) ($p['category'] ?? 'Product')) ?> · <?= silabs_esc($pKind) ?></div>
                  </div>
                  <span class="share-status-text <?= $pEnabled ? 'is-active-state' : 'is-paused-state' ?>"><?= $pEnabled ? '● Sharing Active' : '○ Paused' ?></span>
                </div>
                <div class="share-card-stats">Shares: <?= (int) ($p['shareCount'] ?? 0) ?>  ·  Clicks: <?= (int) ($p['clickCount'] ?? 0) ?>  ·  Slug: #product-<?= silabs_esc($pSlug) ?></div>
                <div class="dir-url"><?= silabs_esc($pUrl) ?></div>
                <div class="dir-actions">
                  <button class="portal-btn portal-btn-light portal-btn-sm" type="button" data-copy-text="<?= silabs_esc($pUrl) ?>">Copy share link</button>
                  <?php if (silabs_is_safe_product_url($pTarget)): ?>
                    <a class="portal-btn portal-btn-light portal-btn-sm" href="<?= silabs_esc($pTarget) ?>" target="_blank" rel="noopener noreferrer">Open target ↗</a>
                  <?php endif; ?>
                  <a class="portal-btn portal-btn-light portal-btn-sm" href="/#product-<?= silabs_esc($pSlug) ?>">View on site ↗</a>
                </div>
                <?php if ($canEditShares && !$pFromApk): ?>
                  <form method="post" class="share-edit-form">
                    <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                    <input type="hidden" name="action" value="prs_update">
                    <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($p['id'] ?? '')) ?>">
                    <input class="share-input" type="text" name="share_pitch" maxlength="200" value="<?= silabs_esc((string) ($p['sharePitch'] ?? '')) ?>" placeholder="Share pitch message...">
                    <input class="share-input" type="url" name="target_url" maxlength="240" value="<?= silabs_esc($pTarget) ?>" placeholder="https://...">
                    <div class="dir-actions">
                      <select name="share_enabled" class="inline-select">
                        <option value="1" <?= $pEnabled ? 'selected' : '' ?>>Sharing Active</option>
                        <option value="0" <?= !$pEnabled ? 'selected' : '' ?>>Paused</option>
                      </select>
                      <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Save</button>
                    </div>
                  </form>
                  <?php if (!$pBuiltin): ?>
                    <form method="post" class="inline-form">
                      <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                      <input type="hidden" name="action" value="prs_delete">
                      <input type="hidden" name="item_id" value="<?= silabs_esc((string) ($p['id'] ?? '')) ?>">
                      <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Delete custom link</button>
                    </form>
                  <?php endif; ?>
                <?php elseif ($pFromApk): ?>
                  <div class="notice-meta">Managed automatically from Mobile APKs tab.</div>
                <?php endif; ?>
              </article>
            <?php endforeach; ?>
          </div>

          <?php if ($canEditShares): ?>
            <div class="budget-divider">
              <h3 style="font-family:Manrope,sans-serif;font-size:15px;margin:0 0 12px;">Add Custom Shareable Product Link</h3>
              <form method="post" class="portal-form">
                <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                <input type="hidden" name="action" value="prs_add">
                <div class="portal-form-grid">
                  <label><span>Product Name</span><input type="text" name="name" required maxlength="80" placeholder="e.g. Silabs Pay"></label>
                  <label><span>URL Slug (optional)</span><input type="text" name="slug" maxlength="40" pattern="[a-z0-9][a-z0-9-]{1,39}" placeholder="e.g. silabs-pay"></label>
                  <label><span>Category</span><input type="text" name="category" maxlength="50" value="Digital Product" placeholder="e.g. Financial Technology"></label>
                  <label><span>Target URL</span><input type="url" name="target_url" required maxlength="240" placeholder="https://silabs.com.ng/#products"></label>
                </div>
                <label><span>Share Pitch Message</span><textarea name="share_pitch" rows="2" maxlength="200" placeholder="Short summary shown when team members or visitors share this product link..."></textarea></label>
                <div><button class="portal-btn portal-btn-primary portal-btn-sm" type="submit">Add Product Share Link</button></div>
              </form>
            </div>
          <?php endif; ?>
        </section>

        <section class="portal-panel">
          <div class="panel-head">
            <h2>Direct Executive Profile URLs</h2>
            <span>Canonical domain: https://silabs.com.ng</span>
          </div>
          <div class="directory-grid">
            <?php foreach ($boardDirectory as $dir): ?>
              <?php $cardUrl = 'https://silabs.com.ng/#' . $dir['slug']; ?>
              <article class="dir-item">
                <div class="dir-item-top">
                  <span class="event-pill"><?= silabs_esc($dir['tier']) ?></span>
                </div>
                <h3><?= silabs_esc($dir['name']) ?></h3>
                <p><?= silabs_esc($dir['role']) ?></p>
                <div class="dir-url"><?= silabs_esc($cardUrl) ?></div>
                <div class="dir-actions">
                  <button class="portal-btn portal-btn-light portal-btn-sm" type="button" data-copy-text="<?= silabs_esc($cardUrl) ?>">Copy link</button>
                  <a class="portal-btn portal-btn-light portal-btn-sm" href="/#<?= silabs_esc($dir['slug']) ?>">Open card ↗</a>
                </div>
              </article>
            <?php endforeach; ?>
          </div>
        </section>

      <?php elseif ($activeTab === 'notices'): ?>
        <div class="portal-dash-top">
          <div>
            <span class="portal-kicker">INTERNAL COMMUNICATIONS</span>
            <h1>Team Notices &amp; Updates</h1>
          </div>
        </div>

        <?php if ($currentUser['role'] === 'admin' || $currentUser['role'] === 'editor'): ?>
          <section class="portal-panel">
            <div class="panel-head"><h2>Post Workspace Notice</h2><span>Visible to all signed-in team members</span></div>
            <form method="post" class="portal-form">
              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
              <input type="hidden" name="action" value="notice_add">
              <div class="portal-form-grid">
                <label>
                  <span>Title</span>
                  <input type="text" name="title" required maxlength="100" placeholder="e.g. Monthly Board Sync">
                </label>
                <label>
                  <span>Category</span>
                  <select name="category">
                    <option value="Governance">Governance</option>
                    <option value="Operations">Operations</option>
                    <option value="Engineering">Engineering</option>
                    <option value="Finance">Finance</option>
                    <option value="General">General</option>
                  </select>
                </label>
              </div>
              <label>
                <span>Message</span>
                <textarea name="body" rows="3" required maxlength="600" placeholder="Share an operational update, deadline, or directive..."></textarea>
              </label>
              <div>
                <button class="portal-btn portal-btn-primary" type="submit">Publish notice</button>
              </div>
            </form>
          </section>
        <?php endif; ?>

        <section class="portal-panel">
          <div class="panel-head"><h2>Active Notices</h2><span><?= count($noticesList) ?> entries</span></div>
          <div class="notices-list">
            <?php foreach ($noticesList as $item): ?>
              <article class="notice-card">
                <div class="notice-head">
                  <div>
                    <span class="event-pill"><?= silabs_esc((string) ($item['category'] ?? 'General')) ?></span>
                    <h3><?= silabs_esc((string) ($item['title'] ?? '')) ?></h3>
                  </div>
                  <?php if ($currentUser['role'] === 'admin' || $currentUser['role'] === 'editor'): ?>
                    <form method="post" class="inline-form">
                      <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                      <input type="hidden" name="action" value="notice_delete">
                      <input type="hidden" name="notice_id" value="<?= silabs_esc((string) ($item['id'] ?? '')) ?>">
                      <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Remove</button>
                    </form>
                  <?php endif; ?>
                </div>
                <p><?= silabs_esc((string) ($item['body'] ?? '')) ?></p>
                <div class="notice-meta">Posted by <?= silabs_esc((string) ($item['author'] ?? 'Team')) ?> · <?= silabs_esc(substr((string) ($item['createdAt'] ?? ''), 0, 10)) ?></div>
              </article>
            <?php endforeach; ?>
          </div>
        </section>

      <?php elseif ($activeTab === 'apks'): ?>
        <?php
          $customApks = array_filter($apksList, static fn ($item) => is_array($item) && !empty($item['isCustom']));
        ?>
        <div class="portal-dash-top">
          <div>
            <span class="portal-kicker">ANDROID DISTRIBUTION</span>
            <h1>Mobile App APK Releases</h1>
          </div>
        </div>

        <section class="portal-panel">
          <div class="panel-head"><h2>Published Android Apps</h2><span>Synced with #products on silabs.com.ng</span></div>
          <div class="apks-grid">
            <?php foreach ($apksList as $appId => $apk): ?>
              <?php
                $isCustomApp = is_array($apk) ? !empty($apk['isCustom']) : false;
                $appName = is_array($apk) ? (string) $apk['name'] : (SILABS_BUILTIN_APPS[$appId]['name'] ?? strtoupper((string) $appId));
                $pageShareUrl = 'https://silabs.com.ng/#product-' . $appId;
                $directApkUrl = 'https://silabs.com.ng/portal/download.php?app=' . $appId;
              ?>
              <article class="apk-card">
                <div class="apk-card-head">
                  <div>
                    <span class="event-pill"><?= $isCustomApp ? 'CUSTOM ANDROID APK' : 'ANDROID APK' ?></span>
                    <h3><?= silabs_esc($appName) ?></h3>
                  </div>
                  <span class="status-pill-ws <?= $apk !== null ? 'status-active' : 'status-disabled' ?>">
                    <?= $apk !== null ? 'Ready for download' : 'Not uploaded' ?>
                  </span>
                </div>
                <?php if ($apk !== null): ?>
                  <p class="apk-meta">
                    Version <strong><?= silabs_esc((string) $apk['version']) ?></strong> ·
                    <?= silabs_esc(silabs_format_bytes((int) $apk['sizeBytes'])) ?> ·
                    Uploaded <?= silabs_esc(substr((string) $apk['updatedAt'], 0, 10)) ?> by <?= silabs_esc((string) $apk['uploadedBy']) ?>
                  </p>
                  <?php if ($isCustomApp && (string) ($apk['description'] ?? '') !== ''): ?>
                    <p class="apk-meta"><?= silabs_esc((string) $apk['description']) ?></p>
                  <?php endif; ?>
                  <?php if ((string) $apk['notes'] !== ''): ?>
                    <p class="apk-notes"><?= silabs_esc((string) $apk['notes']) ?></p>
                  <?php endif; ?>
                  <div class="apk-share-list">
                    <div class="apk-share-row">
                      <span class="apk-share-label">Shareable Product Card URL</span>
                      <div class="dir-url"><?= silabs_esc($pageShareUrl) ?></div>
                    </div>
                    <div class="apk-share-row">
                      <span class="apk-share-label">Shareable Direct APK Link</span>
                      <div class="dir-url"><?= silabs_esc($directApkUrl) ?></div>
                    </div>
                  </div>
                  <div class="dir-actions">
                    <a class="portal-btn portal-btn-light portal-btn-sm" href="/portal/download.php?app=<?= silabs_esc((string) $appId) ?>">Download APK ↓</a>
                    <button class="portal-btn portal-btn-light portal-btn-sm" type="button" data-copy-text="<?= silabs_esc($pageShareUrl) ?>">Copy page link</button>
                    <button class="portal-btn portal-btn-light portal-btn-sm" type="button" data-copy-text="<?= silabs_esc($directApkUrl) ?>">Copy APK link</button>
                    <?php if ($currentUser['role'] === 'admin'): ?>
                      <form method="post" class="inline-form">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="apk_delete">
                        <input type="hidden" name="app_id" value="<?= silabs_esc((string) $appId) ?>">
                        <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Remove APK</button>
                      </form>
                    <?php endif; ?>
                  </div>
                <?php else: ?>
                  <p class="apk-meta">No APK uploaded yet. The public product card shows an early-access status until an administrator uploads the installer.</p>
                  <div class="apk-share-list">
                    <div class="apk-share-row">
                      <span class="apk-share-label">Product Card URL</span>
                      <div class="dir-url"><?= silabs_esc($pageShareUrl) ?></div>
                    </div>
                  </div>
                  <div class="dir-actions">
                    <button class="portal-btn portal-btn-light portal-btn-sm" type="button" data-copy-text="<?= silabs_esc($pageShareUrl) ?>">Copy page link</button>
                  </div>
                <?php endif; ?>
              </article>
            <?php endforeach; ?>
          </div>
        </section>

        <?php if ($currentUser['role'] === 'admin'): ?>
          <section class="portal-panel">
            <div class="panel-head"><h2>Upload, Replace, or Add Custom APK</h2><span>Admin-only · .apk up to 100 MB</span></div>
            <form method="post" enctype="multipart/form-data" class="portal-form">
              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
              <input type="hidden" name="action" value="apk_upload">
              <div class="portal-form-grid">
                <label>
                  <span>Target product</span>
                  <select id="php-apk-app-id" name="app_id" required>
                    <option value="ovaai">OvaAI (Built-in)</option>
                    <option value="minimids">Minimids (Built-in)</option>
                    <?php foreach ($customApks as $customId => $customEntry): ?>
                      <option value="<?= silabs_esc((string) $customId) ?>"><?= silabs_esc((string) $customEntry['name']) ?> (Custom · Replace APK)</option>
                    <?php endforeach; ?>
                    <option value="__custom__">+ Add custom Android app</option>
                  </select>
                </label>
                <label>
                  <span>Version label</span>
                  <input type="text" name="version" required maxlength="32" value="1.0.0" placeholder="e.g. 1.0.0">
                </label>
              </div>
              <div id="php-custom-apk-fields" class="apk-custom-fields hidden">
                <div class="portal-form-grid">
                  <label>
                    <span>Custom app name</span>
                    <input id="php-apk-app-name" type="text" name="app_name" maxlength="60" placeholder="e.g. Silabs FieldKit">
                  </label>
                  <label>
                    <span>URL slug (optional)</span>
                    <input type="text" name="app_slug" maxlength="40" pattern="[a-z0-9][a-z0-9-]{1,39}" placeholder="e.g. silabs-fieldkit">
                  </label>
                </div>
                <label>
                  <span>Category badge</span>
                  <input type="text" name="app_category" maxlength="48" placeholder="MOBILE APPLICATION · ANDROID">
                </label>
                <label>
                  <span>Short product description</span>
                  <textarea name="app_description" rows="2" maxlength="240" placeholder="Describe what this Android application does for visitors on silabs.com.ng/#products..."></textarea>
                </label>
              </div>
              <label>
                <span>Android APK file (.apk)</span>
                <input type="file" name="apk_file" accept=".apk,application/vnd.android.package-archive" required>
              </label>
              <label>
                <span>Release notes (optional)</span>
                <textarea name="notes" rows="2" maxlength="300" placeholder="Summary of build features or minimum Android version..."></textarea>
              </label>
              <div>
                <button class="portal-btn portal-btn-primary" type="submit">Upload &amp; publish APK</button>
              </div>
              <p class="notice-meta">On HosterCity shared hosting, set <strong>upload_max_filesize</strong> and <strong>post_max_size</strong> to 128M in cPanel → MultiPHP INI Editor for large APKs.</p>
            </form>
          </section>
        <?php endif; ?>

      <?php elseif ($activeTab === 'finance' && $hasFinanceAccess): ?>
        <?php
          $canEditFinance = silabs_can_edit_workspace($currentUser, 'cfo');
          silabs_render_financial_management($workspaceData, $canEditFinance, true, (string) $_SESSION['csrf_token']);
        ?>

      <?php elseif ($activeTab === 'workspace' && !empty($allowedWorkspaces)): ?>
        <?php
          $wsMeta = SILABS_WORKSPACE_ROLES[$activeRoleWs] ?? SILABS_WORKSPACE_ROLES['general'];
          $canEditCurrentWs = silabs_can_edit_workspace($currentUser, $activeRoleWs);
          $finList = is_array($workspaceData['finance'] ?? null) ? $workspaceData['finance'] : [];
          $prjList = is_array($workspaceData['projects'] ?? null) ? $workspaceData['projects'] : [];
          $hrList = is_array($workspaceData['hr'] ?? null) ? $workspaceData['hr'] : [];
          $opsList = is_array($workspaceData['operations'] ?? null) ? $workspaceData['operations'] : [];
          $secList = is_array($workspaceData['security'] ?? null) ? $workspaceData['security'] : [];
          $mktList = is_array($workspaceData['marketing'] ?? null) ? $workspaceData['marketing'] : [];
          $execList = is_array($workspaceData['executive'] ?? null) ? $workspaceData['executive'] : [];

          $finIncome = array_sum(array_map(static fn ($r) => ($r['type'] ?? '') === 'income' ? (int) ($r['amount'] ?? 0) : 0, $finList));
          $finExpense = array_sum(array_map(static fn ($r) => ($r['type'] ?? '') !== 'income' ? (int) ($r['amount'] ?? 0) : 0, $finList));
          $finPending = count(array_filter($finList, static fn ($r) => ($r['status'] ?? '') === 'Pending'));
          $activePrj = count(array_filter($prjList, static fn ($p) => ($p['status'] ?? '') !== 'Completed'));
          $activeHr = count(array_filter($hrList, static fn ($h) => ($h['status'] ?? '') === 'Active'));
          $openSec = count(array_filter($secList, static fn ($s) => ($s['status'] ?? '') === 'Open'));
          $pipeVal = array_sum(array_map(static fn ($m) => ($m['stage'] ?? '') !== 'Lost' ? (int) ($m['dealValue'] ?? 0) : 0, $mktList));
        ?>
        <div class="portal-dash-top">
          <div>
            <span class="portal-kicker">ROLE WORKSPACE · <?= silabs_esc(strtoupper($wsMeta['short'])) ?></span>
            <h1><?= silabs_esc($wsMeta['label']) ?></h1>
            <p class="portal-sub" style="margin:0"><?= silabs_esc($wsMeta['summary']) ?></p>
          </div>
          <?php if (!$canEditCurrentWs): ?>
            <span class="role-pill role-pill-viewer">READ-ONLY VIEW</span>
          <?php endif; ?>
        </div>

        <?php if ($isLockedWs): ?>
          <div class="ws-standalone-banner">
            <div>
              <strong>Autonomous Folder: /portal/workspaces/<?= silabs_esc($lockedWorkspace) ?>/</strong>
              <span>Connected to the shared Silabs Workspace login, hub, and backend APIs.</span>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <a class="portal-btn portal-btn-light portal-btn-sm" href="/portal/index.php?tab=overview">← Main Hub</a>
              <a class="portal-btn portal-btn-light portal-btn-sm" href="/portal/index.php?tab=customers">Customers</a>
              <a class="portal-btn portal-btn-light portal-btn-sm" href="/portal/index.php?tab=requests">Role Requests</a>
            </div>
          </div>
        <?php elseif (count($allowedWorkspaces) > 1): ?>
          <nav class="role-switcher" aria-label="Switch role workspace">
            <?php foreach ($allowedWorkspaces as $wsKey): ?>
              <?php $shortName = SILABS_WORKSPACE_ROLES[$wsKey]['short'] ?? strtoupper($wsKey); ?>
              <a class="role-switch-btn <?= $activeRoleWs === $wsKey ? 'is-active' : '' ?>" href="/portal/index.php?tab=workspace&amp;ws=<?= silabs_esc($wsKey) ?>"><?= silabs_esc($shortName) ?></a>
            <?php endforeach; ?>
          </nav>
          <section class="portal-panel">
            <div class="panel-head"><h2>Autonomous Executive Workspace Folders</h2><span>Shared login · Direct bookmarkable URLs</span></div>
            <div class="ws-folder-grid">
              <?php foreach ($allowedWorkspaces as $wsKey): ?>
                <?php $fMeta = SILABS_WORKSPACE_ROLES[$wsKey] ?? ['short' => strtoupper($wsKey), 'summary' => '']; ?>
                <a class="ws-folder-card" href="/portal/workspaces/<?= silabs_esc($wsKey) ?>/">
                  <strong><?= silabs_esc($fMeta['short']) ?></strong>
                  <small>/portal/workspaces/<?= silabs_esc($wsKey) ?>/</small>
                </a>
              <?php endforeach; ?>
            </div>
          </section>
        <?php endif; ?>

        <?php if ($activeRoleWs === 'admin' && $currentUser['role'] === 'admin'): ?>
          <section class="portal-kpis">
            <article class="kpi-card"><span>Workspace Accounts</span><strong><?= count($usersList) ?></strong><small>Managed team accounts</small></article>
            <article class="kpi-card"><span>Published APKs</span><strong><?= count(array_filter($apksList, static fn ($a) => is_array($a))) ?></strong><small>Ready on silabs.com.ng</small></article>
            <article class="kpi-card"><span>Active Notices</span><strong><?= count($noticesList) ?></strong><small>Internal announcements</small></article>
            <article class="kpi-card"><span>Audit Events</span><strong><?= count($auditList) ?></strong><small>Tracked administrative actions</small></article>
          </section>

          <section class="portal-panel">
            <div class="panel-head"><h2>Admin System Tools &amp; Backups</h2><span>HosterCity &amp; Portal Maintenance</span></div>
            <div class="admin-tools-grid">
              <div class="tool-action-card">
                <h3>Export Full Workspace Backup</h3>
                <p>Download a JSON snapshot of analytics, financial ledger, projects, HR roster, notices, APK metadata, and user records (passwords excluded).</p>
                <form method="post">
                  <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                  <input type="hidden" name="action" value="admin_backup">
                  <button class="portal-btn portal-btn-primary portal-btn-sm" type="submit">Download JSON Backup ↓</button>
                </form>
              </div>
              <div class="tool-action-card">
                <h3>Quick Administration Shortcuts</h3>
                <p>Jump straight to team access provisioning, APK release distribution, or counter maintenance.</p>
                <div class="dir-actions">
                  <a class="portal-btn portal-btn-light portal-btn-sm" href="/portal/index.php?tab=users">Manage Users →</a>
                  <a class="portal-btn portal-btn-light portal-btn-sm" href="/portal/index.php?tab=apks">Manage APKs →</a>
                </div>
              </div>
            </div>
          </section>

          <section class="portal-panel">
            <div class="panel-head"><h2>Workspace Audit Log</h2><span>Latest 25 admin &amp; department actions</span></div>
            <?php if (empty($auditList)): ?>
              <p class="portal-empty">No administrative or department actions recorded yet.</p>
            <?php else: ?>
              <div class="table-wrap">
                <table class="portal-table">
                  <thead><tr><th>Actor</th><th>Role</th><th>Action</th><th>Target</th><th>Time (UTC)</th></tr></thead>
                  <tbody>
                    <?php foreach (array_slice($auditList, 0, 25) as $aud): ?>
                      <tr>
                        <td><strong><?= silabs_esc((string) ($aud['actor'] ?? '')) ?></strong></td>
                        <td><span class="event-pill"><?= silabs_esc(strtoupper((string) ($aud['actorRole'] ?? ''))) ?></span></td>
                        <td><?= silabs_esc((string) ($aud['action'] ?? '')) ?></td>
                        <td><?= silabs_esc((string) ($aud['target'] ?? '')) ?></td>
                        <td><?= silabs_esc(substr((string) ($aud['timestamp'] ?? ''), 0, 19)) ?></td>
                      </tr>
                    <?php endforeach; ?>
                  </tbody>
                </table>
              </div>
            <?php endif; ?>
          </section>
          <?php silabs_render_workspace_standards_panel(); ?>

        <?php elseif ($activeRoleWs === 'ceo'): ?>
          <section class="portal-kpis">
            <article class="kpi-card"><span>Net Cash Flow</span><strong>₦<?= number_format($finIncome - $finExpense) ?></strong><small><?= $finPending ?> pending finance items</small></article>
            <article class="kpi-card"><span>Active Projects</span><strong><?= $activePrj ?></strong><small><?= count($prjList) ?> total deliverables</small></article>
            <article class="kpi-card"><span>Active Personnel</span><strong><?= $activeHr ?></strong><small><?= count($hrList) ?> total roster</small></article>
            <article class="kpi-card"><span>Sales Pipeline</span><strong>₦<?= number_format($pipeVal) ?></strong><small><?= $openSec ?> open security alerts</small></article>
          </section>

          <?php if ($canEditCurrentWs): ?>
            <section class="portal-panel">
              <div class="panel-head"><h2>Add Strategic / R&amp;D Initiative</h2><span>CEO &amp; CTO Architecture Roadmap</span></div>
              <form method="post" class="portal-form">
                <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                <input type="hidden" name="action" value="ws_add">
                <input type="hidden" name="ws_section" value="executive">
                <input type="hidden" name="return_ws" value="ceo">
                <div class="portal-form-grid">
                  <label><span>Initiative Title</span><input type="text" name="title" required maxlength="100" placeholder="e.g. Offline-First AI SDK v2"></label>
                  <label><span>Stream</span><input type="text" name="stream" maxlength="50" value="Architecture & R&D"></label>
                  <label><span>Target Quarter</span><input type="text" name="target_quarter" maxlength="24" value="Q1 2027"></label>
                  <label><span>Status</span><select name="status"><option value="Planning">Planning</option><option value="Active">Active</option><option value="Completed">Completed</option></select></label>
                </div>
                <label><span>Strategic Notes</span><textarea name="notes" rows="2" maxlength="240" placeholder="Technical architecture goals or business outcomes..."></textarea></label>
                <div><button class="portal-btn portal-btn-primary" type="submit">Add Initiative</button></div>
              </form>
            </section>
          <?php endif; ?>

          <section class="portal-panel">
            <div class="panel-head"><h2>Executive &amp; R&amp;D Roadmap</h2><span><?= count($execList) ?> initiatives</span></div>
            <div class="notices-list">
              <?php foreach ($execList as $ex): ?>
                <article class="notice-card">
                  <div class="notice-head">
                    <div>
                      <span class="event-pill"><?= silabs_esc((string) ($ex['stream'] ?? '')) ?> · <?= silabs_esc((string) ($ex['targetQuarter'] ?? '')) ?></span>
                      <h3><?= silabs_esc((string) ($ex['title'] ?? '')) ?></h3>
                    </div>
                    <span class="status-pill-ws <?= ($ex['status'] ?? '') === 'Completed' ? 'status-active' : 'event-pill' ?>"><?= silabs_esc((string) ($ex['status'] ?? '')) ?></span>
                  </div>
                  <p><?= silabs_esc((string) ($ex['notes'] ?? '')) ?></p>
                  <?php if ($canEditCurrentWs): ?>
                    <div class="dir-actions">
                      <form method="post" class="user-actions-cell">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="ws_update">
                        <input type="hidden" name="ws_section" value="executive">
                        <input type="hidden" name="return_ws" value="ceo">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) $ex['id']) ?>">
                        <select name="status" class="inline-select">
                          <?php foreach (['Planning', 'Active', 'Completed'] as $st): ?>
                            <option value="<?= $st ?>" <?= ($ex['status'] ?? '') === $st ? 'selected' : '' ?>><?= $st ?></option>
                          <?php endforeach; ?>
                        </select>
                        <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Update</button>
                      </form>
                      <form method="post" class="inline-form">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="ws_delete">
                        <input type="hidden" name="ws_section" value="executive">
                        <input type="hidden" name="return_ws" value="ceo">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) $ex['id']) ?>">
                        <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Remove</button>
                      </form>
                    </div>
                  <?php endif; ?>
                </article>
              <?php endforeach; ?>
            </div>
          </section>
          <?php silabs_render_workspace_standards_panel(); ?>

        <?php elseif ($activeRoleWs === 'cfo'): ?>
          <?php silabs_render_financial_management($workspaceData, $canEditCurrentWs, false, (string) $_SESSION['csrf_token']); ?>

        <?php elseif ($activeRoleWs === 'cpo'): ?>
          <?php
            $avgPct = count($prjList) ? (int) round(array_sum(array_map(static fn ($p) => (int) ($p['progress'] ?? 0), $prjList)) / count($prjList)) : 0;
            $reviewPrj = count(array_filter($prjList, static fn ($p) => ($p['status'] ?? '') === 'Review'));
          ?>
          <section class="portal-kpis">
            <article class="kpi-card"><span>Total Projects</span><strong><?= count($prjList) ?></strong><small>Tracked builds &amp; client suites</small></article>
            <article class="kpi-card"><span>Active Delivery</span><strong><?= $activePrj ?></strong><small>Currently in progress</small></article>
            <article class="kpi-card"><span>In Review / QA</span><strong><?= $reviewPrj ?></strong><small>Ready for sign-off</small></article>
            <article class="kpi-card"><span>Average Progress</span><strong><?= $avgPct ?>%</strong><small>Across all milestones</small></article>
          </section>

          <?php if ($canEditCurrentWs): ?>
            <section class="portal-panel">
              <div class="panel-head"><h2>Add Project / Milestone</h2><span>Delivery &amp; Sprint Tracking</span></div>
              <form method="post" class="portal-form">
                <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                <input type="hidden" name="action" value="ws_add">
                <input type="hidden" name="ws_section" value="projects">
                <input type="hidden" name="return_ws" value="cpo">
                <div class="portal-form-grid">
                  <label><span>Project Name</span><input type="text" name="name" required maxlength="100" placeholder="e.g. UniXpress Campus Rollout"></label>
                  <label><span>Client / Product</span><input type="text" name="client" maxlength="80" placeholder="e.g. Silabs Internal Product"></label>
                  <label><span>Project Lead</span><input type="text" name="owner" maxlength="80" value="Miss. Abel Priscilla"></label>
                  <label><span>Target Deadline</span><input type="date" name="deadline" value="<?= gmdate('Y-m-d', strtotime('+14 days')) ?>"></label>
                  <label><span>Completion (%)</span><input type="number" name="progress" min="0" max="100" value="20"></label>
                  <label><span>Status</span><select name="status"><option value="Planning">Planning</option><option value="Active">Active</option><option value="Review">Review</option><option value="Completed">Completed</option></select></label>
                </div>
                <label><span>Current Milestone / Deliverable</span><textarea name="milestone" rows="2" maxlength="240" placeholder="Key deliverable, blockers, or acceptance test..."></textarea></label>
                <div><button class="portal-btn portal-btn-primary" type="submit">Create Project</button></div>
              </form>
            </section>
          <?php endif; ?>

          <section class="portal-panel">
            <div class="panel-head"><h2>Project Delivery Board</h2><span>Update completion &amp; milestone status</span></div>
            <div class="notices-list">
              <?php foreach ($prjList as $p): ?>
                <?php $pct = min(100, max(0, (int) ($p['progress'] ?? 0))); ?>
                <article class="notice-card">
                  <div class="notice-head">
                    <div>
                      <span class="event-pill"><?= silabs_esc((string) ($p['client'] ?? '')) ?> · Due <?= silabs_esc((string) ($p['deadline'] ?? '')) ?></span>
                      <h3><?= silabs_esc((string) ($p['name'] ?? '')) ?></h3>
                    </div>
                    <span class="status-pill-ws <?= ($p['status'] ?? '') === 'Completed' ? 'status-active' : 'event-pill' ?>"><?= silabs_esc((string) ($p['status'] ?? '')) ?> (<?= $pct ?>%)</span>
                  </div>
                  <div class="progress-track"><div class="progress-fill" style="width:<?= $pct ?>%"></div></div>
                  <p><?= silabs_esc((string) ($p['milestone'] ?? '')) ?></p>
                  <div class="notice-meta">Lead: <?= silabs_esc((string) ($p['owner'] ?? '')) ?></div>
                  <?php if ($canEditCurrentWs): ?>
                    <div class="dir-actions">
                      <form method="post" class="user-actions-cell">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="ws_update">
                        <input type="hidden" name="ws_section" value="projects">
                        <input type="hidden" name="return_ws" value="cpo">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) $p['id']) ?>">
                        <input type="number" name="progress" min="0" max="100" value="<?= $pct ?>" class="inline-pw-input" style="width:82px" aria-label="Progress percent">
                        <select name="status" class="inline-select">
                          <?php foreach (['Planning', 'Active', 'Review', 'Completed'] as $st): ?>
                            <option value="<?= $st ?>" <?= ($p['status'] ?? '') === $st ? 'selected' : '' ?>><?= $st ?></option>
                          <?php endforeach; ?>
                        </select>
                        <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Update</button>
                      </form>
                      <form method="post" class="inline-form">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="ws_delete">
                        <input type="hidden" name="ws_section" value="projects">
                        <input type="hidden" name="return_ws" value="cpo">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) $p['id']) ?>">
                        <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Remove</button>
                      </form>
                    </div>
                  <?php endif; ?>
                </article>
              <?php endforeach; ?>
            </div>
          </section>

        <?php elseif ($activeRoleWs === 'chro'): ?>
          <?php
            $onboardCount = count(array_filter($hrList, static fn ($h) => ($h['status'] ?? '') === 'Onboarding'));
            $leaveCount = count(array_filter($hrList, static fn ($h) => ($h['status'] ?? '') === 'On Leave'));
          ?>
          <section class="portal-kpis">
            <article class="kpi-card"><span>Total Personnel</span><strong><?= count($hrList) ?></strong><small>Company staff &amp; contractors</small></article>
            <article class="kpi-card"><span>Active Staff</span><strong><?= $activeHr ?></strong><small>On duty</small></article>
            <article class="kpi-card"><span>Onboarding</span><strong><?= $onboardCount ?></strong><small>New team integration</small></article>
            <article class="kpi-card"><span>On Leave</span><strong><?= $leaveCount ?></strong><small>Approved time off</small></article>
          </section>

          <?php if ($canEditCurrentWs): ?>
            <section class="portal-panel">
              <div class="panel-head"><h2>Add Team Member / Candidate</h2><span>HR Directory &amp; Onboarding</span></div>
              <form method="post" class="portal-form">
                <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                <input type="hidden" name="action" value="ws_add">
                <input type="hidden" name="ws_section" value="hr">
                <input type="hidden" name="return_ws" value="chro">
                <div class="portal-form-grid">
                  <label><span>Full Name</span><input type="text" name="name" required maxlength="80" placeholder="e.g. Grace Okafor"></label>
                  <label><span>Role Title</span><input type="text" name="role_title" required maxlength="80" placeholder="e.g. Frontend Engineer"></label>
                  <label><span>Department</span><input type="text" name="department" maxlength="60" placeholder="e.g. Engineering"></label>
                  <label><span>Employment Type</span><select name="employment_type"><option value="Full-time">Full-time</option><option value="Contract">Contract</option><option value="Intern">Intern</option></select></label>
                  <label><span>Status</span><select name="status"><option value="Active">Active</option><option value="Onboarding">Onboarding</option><option value="Remote">Remote</option><option value="On Leave">On Leave</option></select></label>
                </div>
                <label><span>HR / Leave / Training Notes</span><textarea name="notes" rows="2" maxlength="240" placeholder="Onboarding checklist, leave dates, or training focus..."></textarea></label>
                <div><button class="portal-btn portal-btn-primary" type="submit">Add to Roster</button></div>
              </form>
            </section>
          <?php endif; ?>

          <section class="portal-panel">
            <div class="panel-head"><h2>Personnel &amp; Leave Roster</h2><span><?= count($hrList) ?> records</span></div>
            <div class="table-wrap">
              <table class="portal-table">
                <thead><tr><th>Name</th><th>Role &amp; Dept</th><th>Type</th><th>Status</th><th>Notes</th><th>Actions</th></tr></thead>
                <tbody>
                  <?php foreach ($hrList as $h): ?>
                    <tr>
                      <td><strong><?= silabs_esc((string) ($h['name'] ?? '')) ?></strong></td>
                      <td><?= silabs_esc((string) ($h['roleTitle'] ?? '')) ?><br><small class="notice-meta"><?= silabs_esc((string) ($h['department'] ?? '')) ?></small></td>
                      <td><?= silabs_esc((string) ($h['employmentType'] ?? '')) ?></td>
                      <td><span class="status-pill-ws <?= ($h['status'] ?? '') === 'Active' ? 'status-active' : 'event-pill' ?>"><?= silabs_esc((string) ($h['status'] ?? '')) ?></span></td>
                      <td><?= silabs_esc((string) ($h['notes'] ?? '')) ?></td>
                      <td>
                        <?php if ($canEditCurrentWs): ?>
                          <div class="user-actions-cell">
                            <form method="post" class="user-actions-cell">
                              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                              <input type="hidden" name="action" value="ws_update">
                              <input type="hidden" name="ws_section" value="hr">
                              <input type="hidden" name="return_ws" value="chro">
                              <input type="hidden" name="item_id" value="<?= silabs_esc((string) $h['id']) ?>">
                              <select name="status" class="inline-select">
                                <?php foreach (['Active', 'Onboarding', 'Remote', 'On Leave'] as $st): ?>
                                  <option value="<?= $st ?>" <?= ($h['status'] ?? '') === $st ? 'selected' : '' ?>><?= $st ?></option>
                                <?php endforeach; ?>
                              </select>
                              <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Save</button>
                            </form>
                            <form method="post" class="inline-form">
                              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                              <input type="hidden" name="action" value="ws_delete">
                              <input type="hidden" name="ws_section" value="hr">
                              <input type="hidden" name="return_ws" value="chro">
                              <input type="hidden" name="item_id" value="<?= silabs_esc((string) $h['id']) ?>">
                              <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Delete</button>
                            </form>
                          </div>
                        <?php else: ?>
                          <span class="notice-meta">View only</span>
                        <?php endif; ?>
                      </td>
                    </tr>
                  <?php endforeach; ?>
                </tbody>
              </table>
            </div>
          </section>

        <?php elseif ($activeRoleWs === 'coo'): ?>
          <?php if ($canEditCurrentWs): ?>
            <section class="portal-panel">
              <div class="panel-head"><h2>Add Operations Task / SOP</h2><span>Enterprise Workflows &amp; Vendor SLAs</span></div>
              <form method="post" class="portal-form">
                <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                <input type="hidden" name="action" value="ws_add">
                <input type="hidden" name="ws_section" value="operations">
                <input type="hidden" name="return_ws" value="coo">
                <div class="portal-form-grid">
                  <label><span>Task / SOP Title</span><input type="text" name="title" required maxlength="100" placeholder="e.g. Monthly Vendor SLA Audit"></label>
                  <label><span>Operational Area</span><input type="text" name="area" maxlength="60" value="SOP Execution"></label>
                  <label><span>Priority</span><select name="priority"><option value="High">High</option><option value="Medium" selected>Medium</option><option value="Low">Low</option></select></label>
                  <label><span>Status</span><select name="status"><option value="Open">Open</option><option value="In Progress">In Progress</option><option value="Blocked">Blocked</option><option value="Done">Done</option></select></label>
                </div>
                <label><span>Execution Notes</span><textarea name="notes" rows="2" maxlength="240" placeholder="Checklist, vendor contact, or SLA notes..."></textarea></label>
                <div><button class="portal-btn portal-btn-primary" type="submit">Add Operations Item</button></div>
              </form>
            </section>
          <?php endif; ?>

          <section class="portal-panel">
            <div class="panel-head"><h2>Operations &amp; SOP Runbook</h2><span><?= count($opsList) ?> items</span></div>
            <div class="notices-list">
              <?php foreach ($opsList as $op): ?>
                <article class="notice-card">
                  <div class="notice-head">
                    <div>
                      <span class="event-pill"><?= silabs_esc((string) ($op['area'] ?? '')) ?> · <?= silabs_esc((string) ($op['priority'] ?? '')) ?> Priority</span>
                      <h3><?= silabs_esc((string) ($op['title'] ?? '')) ?></h3>
                    </div>
                    <span class="status-pill-ws <?= ($op['status'] ?? '') === 'Done' ? 'status-active' : 'event-pill' ?>"><?= silabs_esc((string) ($op['status'] ?? '')) ?></span>
                  </div>
                  <p><?= silabs_esc((string) ($op['notes'] ?? '')) ?></p>
                  <?php if ($canEditCurrentWs): ?>
                    <div class="dir-actions">
                      <form method="post" class="user-actions-cell">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="ws_update">
                        <input type="hidden" name="ws_section" value="operations">
                        <input type="hidden" name="return_ws" value="coo">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) $op['id']) ?>">
                        <select name="status" class="inline-select">
                          <?php foreach (['Open', 'In Progress', 'Blocked', 'Done'] as $st): ?>
                            <option value="<?= $st ?>" <?= ($op['status'] ?? '') === $st ? 'selected' : '' ?>><?= $st ?></option>
                          <?php endforeach; ?>
                        </select>
                        <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Update</button>
                      </form>
                      <form method="post" class="inline-form">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="ws_delete">
                        <input type="hidden" name="ws_section" value="operations">
                        <input type="hidden" name="return_ws" value="coo">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) $op['id']) ?>">
                        <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Remove</button>
                      </form>
                    </div>
                  <?php endif; ?>
                </article>
              <?php endforeach; ?>
            </div>
          </section>

        <?php elseif ($activeRoleWs === 'ciso'): ?>
          <?php if ($canEditCurrentWs): ?>
            <section class="portal-panel">
              <div class="panel-head"><h2>Log Security Review or Communications Brief</h2><span>InfoSec, NDPR Compliance &amp; Stakeholder Media</span></div>
              <form method="post" class="portal-form">
                <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                <input type="hidden" name="action" value="ws_add">
                <input type="hidden" name="ws_section" value="security">
                <input type="hidden" name="return_ws" value="ciso">
                <div class="portal-form-grid">
                  <label><span>Title</span><input type="text" name="title" required maxlength="100" placeholder="e.g. Quarterly SSL & Access Audit"></label>
                  <label><span>Category</span><select name="kind"><option value="Security Audit">Security Audit</option><option value="Compliance">Compliance</option><option value="Incident">Incident</option><option value="Communications">Communications</option></select></label>
                  <label><span>Severity / Priority</span><select name="severity"><option value="Low">Low</option><option value="Medium" selected>Medium</option><option value="High">High</option><option value="Critical">Critical</option></select></label>
                  <label><span>Status</span><select name="status"><option value="Open">Open</option><option value="Mitigated">Mitigated</option><option value="Closed">Closed</option></select></label>
                </div>
                <label><span>Findings / Communications Brief</span><textarea name="notes" rows="2" maxlength="240" placeholder="Details, remediation steps, or media release notes..."></textarea></label>
                <div><button class="portal-btn portal-btn-primary" type="submit">Save Entry</button></div>
              </form>
            </section>
          <?php endif; ?>

          <section class="portal-panel">
            <div class="panel-head"><h2>Security &amp; Communications Register</h2><span><?= count($secList) ?> records</span></div>
            <div class="notices-list">
              <?php foreach ($secList as $sc): ?>
                <article class="notice-card">
                  <div class="notice-head">
                    <div>
                      <span class="event-pill"><?= silabs_esc((string) ($sc['kind'] ?? '')) ?> · <?= silabs_esc((string) ($sc['severity'] ?? '')) ?></span>
                      <h3><?= silabs_esc((string) ($sc['title'] ?? '')) ?></h3>
                    </div>
                    <span class="status-pill-ws <?= ($sc['status'] ?? '') === 'Closed' || ($sc['status'] ?? '') === 'Mitigated' ? 'status-active' : 'status-disabled' ?>"><?= silabs_esc((string) ($sc['status'] ?? '')) ?></span>
                  </div>
                  <p><?= silabs_esc((string) ($sc['notes'] ?? '')) ?></p>
                  <?php if ($canEditCurrentWs): ?>
                    <div class="dir-actions">
                      <form method="post" class="user-actions-cell">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="ws_update">
                        <input type="hidden" name="ws_section" value="security">
                        <input type="hidden" name="return_ws" value="ciso">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) $sc['id']) ?>">
                        <select name="status" class="inline-select">
                          <?php foreach (['Open', 'Mitigated', 'Closed'] as $st): ?>
                            <option value="<?= $st ?>" <?= ($sc['status'] ?? '') === $st ? 'selected' : '' ?>><?= $st ?></option>
                          <?php endforeach; ?>
                        </select>
                        <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Update</button>
                      </form>
                      <form method="post" class="inline-form">
                        <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                        <input type="hidden" name="action" value="ws_delete">
                        <input type="hidden" name="ws_section" value="security">
                        <input type="hidden" name="return_ws" value="ciso">
                        <input type="hidden" name="item_id" value="<?= silabs_esc((string) $sc['id']) ?>">
                        <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Remove</button>
                      </form>
                    </div>
                  <?php endif; ?>
                </article>
              <?php endforeach; ?>
            </div>
          </section>

        <?php elseif ($activeRoleWs === 'cmo'): ?>
          <?php
            $wonVal = array_sum(array_map(static fn ($m) => ($m['stage'] ?? '') === 'Won' ? (int) ($m['dealValue'] ?? 0) : 0, $mktList));
            $activeDeals = count(array_filter($mktList, static fn ($m) => !in_array(($m['stage'] ?? ''), ['Won', 'Lost'], true)));
          ?>
          <section class="portal-kpis">
            <article class="kpi-card"><span>Active Pipeline</span><strong>₦<?= number_format($pipeVal) ?></strong><small>Open &amp; won opportunities</small></article>
            <article class="kpi-card"><span>Closed Won Value</span><strong>₦<?= number_format($wonVal) ?></strong><small>Converted partnerships</small></article>
            <article class="kpi-card"><span>Open Opportunities</span><strong><?= $activeDeals ?></strong><small>In discovery / negotiation</small></article>
            <article class="kpi-card"><span>Website Enquiries</span><strong><?= (int) (($analytics['totals']['enquiry_whatsapp'] ?? 0) + ($analytics['totals']['enquiry_email'] ?? 0)) ?></strong><small>Inbound leads from site</small></article>
          </section>

          <?php if ($canEditCurrentWs): ?>
            <section class="portal-panel">
              <div class="panel-head"><h2>Add Prospect / Partnership Lead</h2><span>Commercial Growth Pipeline</span></div>
              <form method="post" class="portal-form">
                <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                <input type="hidden" name="action" value="ws_add">
                <input type="hidden" name="ws_section" value="marketing">
                <input type="hidden" name="return_ws" value="cmo">
                <div class="portal-form-grid">
                  <label><span>Prospect / Campaign Name</span><input type="text" name="prospect" required maxlength="100" placeholder="e.g. Abuja Logistics Platform"></label>
                  <label><span>Channel</span><select name="channel"><option value="WhatsApp">WhatsApp</option><option value="Email">Email</option><option value="LinkedIn">LinkedIn</option><option value="Direct Referral">Direct Referral</option></select></label>
                  <label><span>Est. Deal Value (₦)</span><input type="number" name="deal_value" min="0" value="500000"></label>
                  <label><span>Stage</span><select name="stage"><option value="Discovery">Discovery</option><option value="Proposal">Proposal</option><option value="Negotiation">Negotiation</option><option value="Won">Won</option><option value="Lost">Lost</option></select></label>
                  <label><span>Follow-up Date</span><input type="date" name="follow_up" value="<?= gmdate('Y-m-d', strtotime('+3 days')) ?>"></label>
                </div>
                <label><span>Pipeline Notes</span><textarea name="notes" rows="2" maxlength="240" placeholder="Next outreach step, proposal feedback..."></textarea></label>
                <div><button class="portal-btn portal-btn-primary" type="submit">Add Lead</button></div>
              </form>
            </section>
          <?php endif; ?>

          <section class="portal-panel">
            <div class="panel-head"><h2>Sales &amp; Partnership Pipeline</h2><span><?= count($mktList) ?> opportunities</span></div>
            <div class="table-wrap">
              <table class="portal-table">
                <thead><tr><th>Prospect</th><th>Channel</th><th>Value (₦)</th><th>Stage</th><th>Follow-up</th><th>Actions</th></tr></thead>
                <tbody>
                  <?php foreach ($mktList as $m): ?>
                    <tr>
                      <td><strong><?= silabs_esc((string) ($m['prospect'] ?? '')) ?></strong><br><small class="notice-meta"><?= silabs_esc((string) ($m['notes'] ?? '')) ?></small></td>
                      <td><?= silabs_esc((string) ($m['channel'] ?? '')) ?></td>
                      <td><strong>₦<?= number_format((int) ($m['dealValue'] ?? 0)) ?></strong></td>
                      <td><span class="status-pill-ws <?= ($m['stage'] ?? '') === 'Won' ? 'status-active' : 'event-pill' ?>"><?= silabs_esc((string) ($m['stage'] ?? '')) ?></span></td>
                      <td><?= silabs_esc((string) ($m['followUp'] ?? '')) ?></td>
                      <td>
                        <?php if ($canEditCurrentWs): ?>
                          <div class="user-actions-cell">
                            <form method="post" class="user-actions-cell">
                              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                              <input type="hidden" name="action" value="ws_update">
                              <input type="hidden" name="ws_section" value="marketing">
                              <input type="hidden" name="return_ws" value="cmo">
                              <input type="hidden" name="item_id" value="<?= silabs_esc((string) $m['id']) ?>">
                              <select name="stage" class="inline-select">
                                <?php foreach (['Discovery', 'Proposal', 'Negotiation', 'Won', 'Lost'] as $sg): ?>
                                  <option value="<?= $sg ?>" <?= ($m['stage'] ?? '') === $sg ? 'selected' : '' ?>><?= $sg ?></option>
                                <?php endforeach; ?>
                              </select>
                              <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Save</button>
                            </form>
                            <form method="post" class="inline-form">
                              <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                              <input type="hidden" name="action" value="ws_delete">
                              <input type="hidden" name="ws_section" value="marketing">
                              <input type="hidden" name="return_ws" value="cmo">
                              <input type="hidden" name="item_id" value="<?= silabs_esc((string) $m['id']) ?>">
                              <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Delete</button>
                            </form>
                          </div>
                        <?php else: ?>
                          <span class="notice-meta">View only</span>
                        <?php endif; ?>
                      </td>
                    </tr>
                  <?php endforeach; ?>
                </tbody>
              </table>
            </div>
          </section>
        <?php endif; ?>

      <?php elseif ($activeTab === 'users' && $currentUser['role'] === 'admin'): ?>
        <?php
          $totalUsers = count($usersList);
          $activeUsers = count(array_filter($usersList, static fn ($u) => !empty($u['active'])));
          $adminUsers = count(array_filter($usersList, static fn ($u) => ($u['role'] ?? '') === 'admin' && !empty($u['active'])));
        ?>
        <div class="portal-dash-top">
          <div>
            <span class="portal-kicker">ADMINISTRATION</span>
            <h1>User Management</h1>
          </div>
        </div>

        <section class="portal-kpis">
          <article class="kpi-card"><span>Workspace Accounts</span><strong><?= $totalUsers ?></strong><small><?= $envManaged ? 'Plus env super-admin' : 'Stored server-side' ?></small></article>
          <article class="kpi-card"><span>Active Members</span><strong><?= $activeUsers ?></strong><small>Permitted to sign in</small></article>
          <article class="kpi-card"><span>Administrators</span><strong><?= $adminUsers ?></strong><small>Full user &amp; system control</small></article>
          <article class="kpi-card"><span>Custom Workspaces</span><strong><?= count(SILABS_WORKSPACE_ROLES) ?></strong><small>Tailored role toolkits</small></article>
        </section>

        <section class="portal-panel">
          <div class="panel-head"><h2>Add Team Member</h2><span>Assign access permission &amp; dedicated role workspace</span></div>
          <form method="post" class="portal-form">
            <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
            <input type="hidden" name="action" value="user_create">
            <div class="portal-form-grid">
              <label>
                <span>Full name</span>
                <input type="text" name="display_name" required maxlength="80" placeholder="e.g. Miss. Simon Nancy Mshellia">
              </label>
              <label>
                <span>Username</span>
                <input type="text" name="username" required maxlength="40" pattern="[A-Za-z0-9._-]{2,40}" placeholder="e.g. nancy.cfo">
              </label>
              <label>
                <span>Permission level</span>
                <select name="role">
                  <option value="editor">Editor (Can edit assigned role workspace &amp; notices)</option>
                  <option value="viewer">Viewer (Read-only across allowed views)</option>
                  <option value="admin">Admin (Full workspace, users, APKs &amp; system control)</option>
                </select>
              </label>
              <label>
                <span>Role Workspace</span>
                <select name="workspace_role">
                  <?php foreach (SILABS_WORKSPACE_ROLES as $wsKey => $wsDef): ?>
                    <option value="<?= silabs_esc($wsKey) ?>"><?= silabs_esc($wsDef['short']) ?> — <?= silabs_esc($wsDef['label']) ?></option>
                  <?php endforeach; ?>
                </select>
              </label>
              <label>
                <span>Temporary password</span>
                <input type="password" name="password" required minlength="8" maxlength="128" placeholder="Minimum 8 characters">
              </label>
            </div>
            <div>
              <button class="portal-btn portal-btn-primary" type="submit">Create workspace user</button>
            </div>
          </form>
        </section>

        <section class="portal-panel">
          <div class="panel-head"><h2>Team Accounts</h2><span>Manage role workspaces, permissions, and password resets</span></div>
          <?php if (empty($usersList)): ?>
            <p class="portal-empty">No accounts created yet in users storage.</p>
          <?php else: ?>
            <div class="table-wrap">
              <table class="portal-table">
                <thead><tr><th>Member</th><th>Username</th><th>Access / Workspace</th><th>Status</th><th>Update Access</th><th>Reset Password</th><th>Remove</th></tr></thead>
                <tbody>
                  <?php foreach ($usersList as $u): ?>
                    <?php
                      $uid = (string) ($u['id'] ?? '');
                      $uRole = (string) ($u['role'] ?? 'viewer');
                      $uWsRole = silabs_normalize_workspace_role((string) ($u['workspaceRole'] ?? ''), $uRole);
                      $isActive = !empty($u['active']);
                      $isSelf = $uid === $currentUser['id'];
                    ?>
                    <tr>
                      <td><strong><?= silabs_esc((string) ($u['displayName'] ?? '')) ?></strong><?= $isSelf ? ' (You)' : '' ?></td>
                      <td><?= silabs_esc((string) ($u['username'] ?? '')) ?></td>
                      <td>
                        <span class="role-pill role-pill-<?= silabs_esc($uRole) ?>"><?= silabs_esc(strtoupper($uRole)) ?></span>
                        <span class="event-pill"><?= silabs_esc(SILABS_WORKSPACE_ROLES[$uWsRole]['short'] ?? 'Team') ?></span>
                      </td>
                      <td><span class="status-pill-ws <?= $isActive ? 'status-active' : 'status-disabled' ?>"><?= $isActive ? 'Active' : 'Disabled' ?></span></td>
                      <td>
                        <form method="post" class="user-actions-cell">
                          <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                          <input type="hidden" name="action" value="user_update">
                          <input type="hidden" name="user_id" value="<?= silabs_esc($uid) ?>">
                          <select name="role" class="inline-select" aria-label="Role">
                            <option value="admin" <?= $uRole === 'admin' ? 'selected' : '' ?>>Admin</option>
                            <option value="editor" <?= $uRole === 'editor' ? 'selected' : '' ?>>Editor</option>
                            <option value="viewer" <?= $uRole === 'viewer' ? 'selected' : '' ?>>Viewer</option>
                          </select>
                          <select name="workspace_role" class="inline-select" aria-label="Role Workspace">
                            <?php foreach (SILABS_WORKSPACE_ROLES as $wsKey => $wsDef): ?>
                              <option value="<?= silabs_esc($wsKey) ?>" <?= $uWsRole === $wsKey ? 'selected' : '' ?>><?= silabs_esc($wsDef['short']) ?></option>
                            <?php endforeach; ?>
                          </select>
                          <select name="active" class="inline-select" aria-label="Status">
                            <option value="1" <?= $isActive ? 'selected' : '' ?>>Active</option>
                            <option value="0" <?= !$isActive ? 'selected' : '' ?>>Disabled</option>
                          </select>
                          <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Save</button>
                        </form>
                      </td>
                      <td>
                        <form method="post" class="user-actions-cell">
                          <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                          <input type="hidden" name="action" value="user_reset_pw">
                          <input type="hidden" name="user_id" value="<?= silabs_esc($uid) ?>">
                          <input class="inline-pw-input" type="password" name="new_password" minlength="8" maxlength="128" required placeholder="New password">
                          <button class="portal-btn portal-btn-light portal-btn-sm" type="submit">Set</button>
                        </form>
                      </td>
                      <td>
                        <?php if (!$isSelf): ?>
                          <form method="post" class="inline-form">
                            <input type="hidden" name="csrf_token" value="<?= silabs_esc((string) $_SESSION['csrf_token']) ?>">
                            <input type="hidden" name="action" value="user_delete">
                            <input type="hidden" name="user_id" value="<?= silabs_esc($uid) ?>">
                            <button class="portal-btn portal-btn-danger portal-btn-sm" type="submit">Delete</button>
                          </form>
                        <?php else: ?>
                          <span class="notice-meta">Current session</span>
                        <?php endif; ?>
                      </td>
                    </tr>
                  <?php endforeach; ?>
                </tbody>
              </table>
            </div>
          <?php endif; ?>
        </section>
      <?php endif; ?>
    <?php endif; ?>
  </main>
  <div id="print-doc-overlay" class="print-overlay hidden" role="dialog" aria-modal="true" aria-label="Printable document preview"></div>
  <script src="/portal/finance-charts.js?v=20261214-1"></script>
  <script>
    (function () {
      var appSel = document.getElementById("php-apk-app-id");
      var customWrap = document.getElementById("php-custom-apk-fields");
      var customName = document.getElementById("php-apk-app-name");
      function syncCustomFields() {
        if (!appSel || !customWrap) { return; }
        var isCustom = appSel.value === "__custom__";
        if (isCustom) {
          customWrap.classList.remove("hidden");
        } else {
          customWrap.classList.add("hidden");
        }
        if (customName) { customName.required = isCustom; }
      }
      if (appSel) {
        appSel.addEventListener("change", syncCustomFields);
        syncCustomFields();
      }
      document.querySelectorAll("[data-copy-text]").forEach(function (btn) {
        var defaultLabel = btn.textContent;
        btn.addEventListener("click", function () {
          var text = btn.getAttribute("data-copy-text") || "";
          if (!text || !navigator.clipboard) { return; }
          navigator.clipboard.writeText(text).then(function () {
            btn.textContent = "Copied!";
            setTimeout(function () { btn.textContent = defaultLabel; }, 1800);
          }).catch(function () {});
        });
      });

      var finPayloadEl = document.getElementById("php-finance-payload");
      var finPayload = null;
      if (finPayloadEl) {
        try {
          finPayload = JSON.parse(finPayloadEl.textContent || "{}");
        } catch (e) {
          finPayload = { entries: [], budgets: [] };
        }
      }
      var chartsRoot = document.querySelector("[data-finance-charts-root]");
      if (chartsRoot && finPayload && window.SilabsFinanceCharts && typeof window.SilabsFinanceCharts.mount === "function") {
        window.SilabsFinanceCharts.mount(chartsRoot, {
          entries: finPayload.entries || [],
          budgets: finPayload.budgets || []
        });
      }

      var exportCsvBtn = document.getElementById("php-fin-export-csv");
      if (exportCsvBtn && finPayload) {
        exportCsvBtn.addEventListener("click", function () {
          function csvCell(val) {
            return '"' + String(val === undefined || val === null ? "" : val).replace(/"/g, '""') + '"';
          }
          var lines = [["Date", "Reference", "Type", "Description", "Category", "Amount_NGN", "Status", "Notes"].join(",")];
          (finPayload.entries || []).forEach(function (r) {
            lines.push([
              csvCell(r.date || ""),
              csvCell(r.reference || ""),
              csvCell(r.type || ""),
              csvCell(r.title || ""),
              csvCell(r.category || ""),
              String(Math.round(Number(r.amount || 0))),
              csvCell(r.status || ""),
              csvCell(r.notes || "")
            ].join(","));
          });
          var blob = new Blob([lines.join(String.fromCharCode(10))], { type: "text/csv;charset=utf-8;" });
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.download = "silabs-financial-ledger-" + new Date().toISOString().slice(0, 10) + ".csv";
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        });
      }

      var ledgerRows = document.querySelectorAll("[data-fin-row]");
      var typeBtns = document.querySelectorAll("[data-fin-type]");
      var searchIn = document.getElementById("php-fin-search");
      var catSel = document.getElementById("php-fin-cat");
      var statusSel = document.getElementById("php-fin-status");
      var countSpan = document.getElementById("php-ledger-count");
      var emptyMsg = document.getElementById("php-ledger-empty");
      var tableWrap = document.getElementById("php-ledger-table-wrap");
      var activeType = "all";

      function applyLedgerFilters() {
        if (!ledgerRows.length) { return; }
        var q = searchIn ? searchIn.value.trim().toLowerCase() : "";
        var cat = catSel ? catSel.value : "all";
        var st = statusSel ? statusSel.value : "all";
        var shown = 0;
        ledgerRows.forEach(function (tr) {
          var ok = true;
          if (activeType !== "all" && tr.getAttribute("data-type") !== activeType) { ok = false; }
          if (ok && cat !== "all" && tr.getAttribute("data-category") !== cat) { ok = false; }
          if (ok && st !== "all" && tr.getAttribute("data-status") !== st) { ok = false; }
          if (ok && q && (tr.getAttribute("data-search") || "").indexOf(q) === -1) { ok = false; }
          if (ok) {
            tr.classList.remove("hidden");
            shown += 1;
          } else {
            tr.classList.add("hidden");
          }
        });
        if (countSpan) { countSpan.textContent = shown + " of " + ledgerRows.length + " records"; }
        if (emptyMsg) { emptyMsg.classList.toggle("hidden", shown > 0); }
        if (tableWrap) { tableWrap.classList.toggle("hidden", shown === 0); }
      }
      if (typeBtns.length) {
        typeBtns.forEach(function (btn) {
          btn.addEventListener("click", function () {
            activeType = btn.getAttribute("data-fin-type") || "all";
            typeBtns.forEach(function (b) {
              b.classList.toggle("is-active", (b.getAttribute("data-fin-type") || "all") === activeType);
            });
            applyLedgerFilters();
          });
        });
      }
      if (searchIn) { searchIn.addEventListener("input", applyLedgerFilters); }
      if (catSel) { catSel.addEventListener("change", applyLedgerFilters); }
      if (statusSel) { statusSel.addEventListener("change", applyLedgerFilters); }

      var invSub = document.getElementById("php-inv-sub");
      var invVat = document.getElementById("php-inv-vat");
      var invClient = document.getElementById("php-inv-client");
      var invItem = document.getElementById("php-inv-item");
      var invPreview = document.getElementById("php-inv-preview");
      var invCopy = document.getElementById("php-inv-copy");
      var invApply = document.getElementById("php-inv-apply");
      function calcInvoice() {
        if (!invSub || !invVat || !invPreview) { return null; }
        var sub = Math.max(0, Math.round(Number(invSub.value || 0)));
        var rate = Number(invVat.value || 0);
        var vat = Math.round(sub * rate);
        var total = sub + vat;
        invPreview.textContent = "Subtotal: ₦" + sub.toLocaleString() + " · VAT: ₦" + vat.toLocaleString() + " · Total: ₦" + total.toLocaleString();
        return { sub: sub, vat: vat, total: total };
      }
      if (invSub && invVat) {
        invSub.addEventListener("input", calcInvoice);
        invVat.addEventListener("change", calcInvoice);
        calcInvoice();
      }
      if (invCopy) {
        invCopy.addEventListener("click", function () {
          var res = calcInvoice();
          if (!res || !navigator.clipboard) { return; }
          var client = (invClient && invClient.value.trim()) || "Client";
          var desc = (invItem && invItem.value.trim()) || "Technology Services";
          var text = [
            "Silabs And Co Technologies Ltd Invoice",
            "Client: " + client,
            "Item: " + desc,
            "Subtotal: NGN " + res.sub.toLocaleString(),
            "VAT: NGN " + res.vat.toLocaleString(),
            "Total Due: NGN " + res.total.toLocaleString()
          ].join(String.fromCharCode(10));
          navigator.clipboard.writeText(text).then(function () {
            invCopy.textContent = "Copied!";
            setTimeout(function () { invCopy.textContent = "Copy Invoice Summary"; }, 1800);
          }).catch(function () {});
        });
      }
      if (invApply) {
        invApply.addEventListener("click", function () {
          var res = calcInvoice();
          if (!res) { return; }
          var typeSel = document.getElementById("php-fin-type");
          var amtIn = document.getElementById("php-fin-amount");
          var titleIn = document.getElementById("php-fin-title");
          if (typeSel) { typeSel.value = "income"; }
          if (amtIn) { amtIn.value = String(res.total); }
          if (titleIn) {
            var c = (invClient && invClient.value.trim()) || "Client";
            var d = (invItem && invItem.value.trim()) || "Invoice";
            titleIn.value = c + " — " + d;
          }
        });
      }

      var cusExportBtn = document.getElementById("php-cus-export-csv");
      var cusPayloadEl = document.getElementById("php-customers-payload");
      if (cusExportBtn && cusPayloadEl) {
        cusExportBtn.addEventListener("click", function () {
          var parsed = { customers: [] };
          try { parsed = JSON.parse(cusPayloadEl.textContent || "{}"); } catch (e) {}
          function csvCell(val) {
            return '"' + String(val === undefined || val === null ? "" : val).replace(/"/g, '""') + '"';
          }
          var lines = [["Organization", "Contact", "Email", "Phone", "Product", "Status", "Owner_Role", "Account_Value_NGN", "Notes"].join(",")];
          (parsed.customers || []).forEach(function (c) {
            lines.push([
              csvCell(c.name || ""),
              csvCell(c.contactName || ""),
              csvCell(c.email || ""),
              csvCell(c.phone || ""),
              csvCell(c.product || ""),
              csvCell(c.status || ""),
              csvCell(String(c.ownerRole || "").toUpperCase()),
              String(Math.round(Number(c.accountValue || 0))),
              csvCell(c.notes || "")
            ].join(","));
          });
          var blob = new Blob([lines.join(String.fromCharCode(10))], { type: "text/csv;charset=utf-8;" });
          var url = URL.createObjectURL(blob);
          var a = document.createElement("a");
          a.href = url;
          a.download = "silabs-customers-" + new Date().toISOString().slice(0, 10) + ".csv";
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        });
      }

      var cusRows = document.querySelectorAll("[data-cus-row]");
      var cusStBtns = document.querySelectorAll("[data-cus-status]");
      var cusProdSel = document.getElementById("php-cus-prod");
      var cusSearchIn = document.getElementById("php-cus-search");
      var cusCountSpan = document.getElementById("php-cus-count");
      var cusEmptyMsg = document.getElementById("php-cus-empty");
      var cusTableWrap = document.getElementById("php-cus-table-wrap");
      var activeCusStatus = "all";
      function applyCustomerFilters() {
        if (!cusRows.length) { return; }
        var q = cusSearchIn ? cusSearchIn.value.trim().toLowerCase() : "";
        var prod = cusProdSel ? cusProdSel.value : "all";
        var shown = 0;
        cusRows.forEach(function (tr) {
          var ok = true;
          if (activeCusStatus !== "all" && tr.getAttribute("data-status") !== activeCusStatus) { ok = false; }
          if (ok && prod !== "all" && tr.getAttribute("data-product") !== prod) { ok = false; }
          if (ok && q && (tr.getAttribute("data-search") || "").indexOf(q) === -1) { ok = false; }
          tr.classList.toggle("hidden", !ok);
          if (ok) { shown += 1; }
        });
        if (cusCountSpan) { cusCountSpan.textContent = shown + " of " + cusRows.length + " records"; }
        if (cusEmptyMsg) { cusEmptyMsg.classList.toggle("hidden", shown > 0); }
        if (cusTableWrap) { cusTableWrap.classList.toggle("hidden", shown === 0); }
      }
      if (cusStBtns.length) {
        cusStBtns.forEach(function (btn) {
          btn.addEventListener("click", function () {
            activeCusStatus = btn.getAttribute("data-cus-status") || "all";
            cusStBtns.forEach(function (b) {
              b.classList.toggle("is-active", (b.getAttribute("data-cus-status") || "all") === activeCusStatus);
            });
            applyCustomerFilters();
          });
        });
      }
      if (cusProdSel) { cusProdSel.addEventListener("change", applyCustomerFilters); }
      if (cusSearchIn) { cusSearchIn.addEventListener("input", applyCustomerFilters); }

      var reqListWrap = document.getElementById("php-req-list");
      var reqRows = document.querySelectorAll("[data-req-row]");
      var reqScopeBtns = document.querySelectorAll("[data-req-scope]");
      var reqRoleSel = document.getElementById("php-req-role");
      var reqSearchIn = document.getElementById("php-req-search");
      var reqCountSpan = document.getElementById("php-req-count");
      var reqEmptyMsg = document.getElementById("php-req-empty");
      var activeReqScope = "all";
      function applyRequestFilters() {
        if (!reqListWrap) { return; }
        var myRole = reqListWrap.getAttribute("data-my-role") || "";
        var myUid = reqListWrap.getAttribute("data-my-uid") || "";
        var roleFilter = reqRoleSel ? reqRoleSel.value : "all";
        var q = reqSearchIn ? reqSearchIn.value.trim().toLowerCase() : "";
        var shown = 0;
        reqRows.forEach(function (card) {
          var ok = true;
          var rFrom = card.getAttribute("data-from") || "";
          var rTo = card.getAttribute("data-to") || "";
          var rUid = card.getAttribute("data-uid") || "";
          var rSt = card.getAttribute("data-status") || "";
          if (activeReqScope === "assigned" && rTo !== myRole) { ok = false; }
          if (ok && activeReqScope === "sent" && rFrom !== myRole && rUid !== myUid) { ok = false; }
          if (ok && activeReqScope === "open" && rSt !== "Open" && rSt !== "In Review") { ok = false; }
          if (ok && activeReqScope === "done" && rSt !== "Approved" && rSt !== "Completed") { ok = false; }
          if (ok && roleFilter !== "all" && rFrom !== roleFilter && rTo !== roleFilter) { ok = false; }
          if (ok && q && (card.getAttribute("data-search") || "").indexOf(q) === -1) { ok = false; }
          card.classList.toggle("hidden", !ok);
          if (ok) { shown += 1; }
        });
        if (reqCountSpan) { reqCountSpan.textContent = shown + " of " + reqRows.length + " items"; }
        if (reqEmptyMsg) { reqEmptyMsg.classList.toggle("hidden", shown > 0); }
      }
      if (reqScopeBtns.length) {
        reqScopeBtns.forEach(function (btn) {
          btn.addEventListener("click", function () {
            activeReqScope = btn.getAttribute("data-req-scope") || "all";
            reqScopeBtns.forEach(function (b) {
              b.classList.toggle("is-active", (b.getAttribute("data-req-scope") || "all") === activeReqScope);
            });
            applyRequestFilters();
          });
        });
      }
      if (reqRoleSel) { reqRoleSel.addEventListener("change", applyRequestFilters); }
      if (reqSearchIn) { reqSearchIn.addEventListener("input", applyRequestFilters); }

      var docItemsWrap = document.getElementById("php-doc-items");
      var docAddBtn = document.getElementById("php-doc-add-row");
      var docVatChk = document.getElementById("php-doc-vat");
      var docTotalsEl = document.getElementById("php-doc-totals");
      var docCusPicker = document.getElementById("php-doc-cus-picker");
      function recalcDocTotals() {
        if (!docItemsWrap || !docTotalsEl) { return; }
        var sub = 0;
        docItemsWrap.querySelectorAll(".doc-line-row").forEach(function (row) {
          var qIn = row.querySelector(".doc-qty");
          var pIn = row.querySelector(".doc-price");
          var q = Math.max(0, Number(qIn ? qIn.value : 0));
          var p = Math.max(0, Number(pIn ? pIn.value : 0));
          sub += q * p;
        });
        sub = Math.round(sub);
        var rate = docVatChk && docVatChk.checked ? Number(docTotalsEl.getAttribute("data-vat-rate") || 7.5) : 0;
        var vat = Math.round(sub * (rate / 100));
        docTotalsEl.textContent = "Subtotal: ₦" + sub.toLocaleString() + " · VAT (" + rate + "%): ₦" + vat.toLocaleString() + " · Total: ₦" + (sub + vat).toLocaleString();
      }
      if (docItemsWrap) {
        docItemsWrap.addEventListener("input", recalcDocTotals);
        docItemsWrap.addEventListener("click", function (ev) {
          var target = ev.target;
          if (target && target.classList && target.classList.contains("doc-rm-row")) {
            var rows = docItemsWrap.querySelectorAll(".doc-line-row");
            if (rows.length > 1) { target.closest(".doc-line-row").remove(); recalcDocTotals(); }
          }
        });
        recalcDocTotals();
      }
      if (docVatChk) { docVatChk.addEventListener("change", recalcDocTotals); }
      if (docAddBtn && docItemsWrap) {
        docAddBtn.addEventListener("click", function () {
          var row = document.createElement("div");
          row.className = "doc-line-row";
          var desc = document.createElement("input");
          desc.type = "text"; desc.name = "item_desc[]"; desc.maxLength = 140; desc.placeholder = "Line item description"; desc.required = true;
          var qty = document.createElement("input");
          qty.type = "number"; qty.name = "item_qty[]"; qty.min = "0.01"; qty.step = "0.01"; qty.value = "1"; qty.className = "doc-qty";
          var price = document.createElement("input");
          price.type = "number"; price.name = "item_price[]"; price.min = "1"; price.placeholder = "Unit Price (₦)"; price.className = "doc-price"; price.required = true;
          var rm = document.createElement("button");
          rm.type = "button"; rm.className = "portal-btn portal-btn-danger portal-btn-sm doc-rm-row"; rm.textContent = "×";
          row.appendChild(desc); row.appendChild(qty); row.appendChild(price); row.appendChild(rm);
          docItemsWrap.appendChild(row);
        });
      }
      if (docCusPicker) {
        docCusPicker.addEventListener("change", function () {
          var opt = docCusPicker.options[docCusPicker.selectedIndex];
          if (!opt || !opt.value) { return; }
          var idIn = document.getElementById("php-doc-cus-id");
          var nIn = document.getElementById("php-doc-cus-name");
          var cIn = document.getElementById("php-doc-cus-contact");
          var eIn = document.getElementById("php-doc-cus-email");
          var pIn = document.getElementById("php-doc-cus-phone");
          if (idIn) { idIn.value = opt.value; }
          if (nIn) { nIn.value = opt.getAttribute("data-name") || ""; }
          if (cIn) { cIn.value = opt.getAttribute("data-contact") || ""; }
          if (eIn) { eIn.value = opt.getAttribute("data-email") || ""; }
          if (pIn) { pIn.value = opt.getAttribute("data-phone") || ""; }
          var firstRow = docItemsWrap ? docItemsWrap.querySelector(".doc-line-row") : null;
          if (firstRow) {
            var dIn = firstRow.querySelector("input[name='item_desc[]']");
            var prIn = firstRow.querySelector(".doc-price");
            var valNum = Number(opt.getAttribute("data-value") || 0);
            if (dIn && !dIn.value) { dIn.value = opt.getAttribute("data-product") || ""; }
            if (prIn && !prIn.value && valNum > 0) { prIn.value = String(valNum); }
            recalcDocTotals();
          }
        });
      }

      var docsPayloadEl = document.getElementById("php-docs-payload");
      var printOverlay = document.getElementById("print-doc-overlay");
      function openPhpPrintPreview(docId) {
        if (!docsPayloadEl || !printOverlay) { return; }
        var data = {};
        try { data = JSON.parse(docsPayloadEl.textContent || "{}"); } catch (e) { return; }
        var doc = (data.documents || []).find(function (d) { return d.id === docId; });
        if (!doc) { return; }
        var bs = data.billingSettings || {};
        while (printOverlay.firstChild) { printOverlay.removeChild(printOverlay.firstChild); }
        function el(tag, cls, txt) {
          var node = document.createElement(tag);
          if (cls) { node.className = cls; }
          if (txt !== undefined && txt !== null) { node.textContent = String(txt); }
          return node;
        }
        var toolbar = el("div", "print-toolbar");
        var tTitle = el("strong", "", (doc.docNumber || "") + " · " + String(doc.type || "quote").toUpperCase());
        var tBtns = el("div", "print-toolbar-actions");
        var printBtn = el("button", "portal-btn portal-btn-primary portal-btn-sm", "Print / Save PDF");
        printBtn.type = "button";
        printBtn.addEventListener("click", function () { window.print(); });
        var closeBtn = el("button", "portal-btn portal-btn-light portal-btn-sm", "Close");
        closeBtn.type = "button";
        closeBtn.addEventListener("click", function () { printOverlay.classList.add("hidden"); });
        tBtns.appendChild(printBtn); tBtns.appendChild(closeBtn);
        toolbar.appendChild(tTitle); toolbar.appendChild(tBtns);

        var sheet = el("article", "print-sheet");
        var head = el("div", "ps-head");
        var brand = el("div", "ps-brand");
        var logo = document.createElement("img");
        logo.src = "/assets/silabs-official.webp"; logo.alt = bs.companyName || "Silabs"; logo.width = 48; logo.height = 48;
        var bText = el("div", "");
        bText.appendChild(el("h2", "", bs.companyName || "Silabs And Co Technologies Ltd"));
        bText.appendChild(el("p", "ps-muted", [bs.tagline, bs.address].filter(Boolean).join(" · ")));
        bText.appendChild(el("p", "ps-muted", [bs.email, bs.phone, bs.domain].filter(Boolean).join(" · ")));
        if (bs.tin) { bText.appendChild(el("p", "ps-muted", "TIN: " + bs.tin)); }
        brand.appendChild(logo); brand.appendChild(bText);

        var meta = el("div", "ps-meta");
        meta.appendChild(el("span", "ps-doc-type", String(doc.type || "quote").toUpperCase()));
        meta.appendChild(el("strong", "ps-doc-num", doc.docNumber || ""));
        meta.appendChild(el("div", "ps-muted", "Issued: " + (doc.issueDate || "")));
        meta.appendChild(el("div", "ps-muted", (doc.type === "receipt" ? "Paid: " : "Due / Valid: ") + (doc.dueDate || "")));
        meta.appendChild(el("div", "ps-status", "Status: " + (doc.status || "Draft")));
        head.appendChild(brand); head.appendChild(meta);

        var bill = el("div", "ps-bill");
        bill.appendChild(el("div", "ps-label", doc.type === "receipt" ? "RECEIVED FROM" : "PREPARED FOR"));
        bill.appendChild(el("strong", "", doc.customerName || ""));
        if (doc.customerContact) { bill.appendChild(el("div", "", doc.customerContact)); }
        var cBits = [doc.customerEmail, doc.customerPhone].filter(Boolean).join(" · ");
        if (cBits) { bill.appendChild(el("div", "ps-muted", cBits)); }

        var tbl = el("table", "ps-table");
        var thead = document.createElement("thead");
        var htr = document.createElement("tr");
        ["Description", "Qty", "Unit Price (₦)", "Amount (₦)"].forEach(function (h, i) {
          htr.appendChild(el("th", i > 0 ? "text-right" : "", h));
        });
        thead.appendChild(htr); tbl.appendChild(thead);
        var tbody = document.createElement("tbody");
        (doc.items || []).forEach(function (it) {
          var tr = document.createElement("tr");
          var lineAmt = Math.round(Number(it.qty || 1) * Number(it.unitPrice || 0));
          tr.appendChild(el("td", "", it.description || ""));
          tr.appendChild(el("td", "text-right", String(it.qty || 1)));
          tr.appendChild(el("td", "text-right", "₦" + Number(it.unitPrice || 0).toLocaleString()));
          tr.appendChild(el("td", "text-right", "₦" + lineAmt.toLocaleString()));
          tbody.appendChild(tr);
        });
        tbl.appendChild(tbody);

        var totals = el("div", "ps-totals");
        var r1 = el("div", "ps-total-row"); r1.appendChild(el("span", "", "Subtotal")); r1.appendChild(el("strong", "", "₦" + Number(doc.subtotal || 0).toLocaleString()));
        var r2 = el("div", "ps-total-row"); r2.appendChild(el("span", "", doc.vatEnabled ? ("VAT (" + (doc.vatRate || 7.5) + "%)") : "VAT (Exempt)")); r2.appendChild(el("strong", "", "₦" + Number(doc.vatAmount || 0).toLocaleString()));
        var r3 = el("div", "ps-total-row ps-grand"); r3.appendChild(el("span", "", doc.type === "receipt" ? "Amount Paid" : "Total Due")); r3.appendChild(el("strong", "", "₦" + Number(doc.total || 0).toLocaleString()));
        totals.appendChild(r1); totals.appendChild(r2); totals.appendChild(r3);

        sheet.appendChild(head); sheet.appendChild(bill); sheet.appendChild(tbl); sheet.appendChild(totals);

        if (doc.type !== "receipt" && (bs.bankName || bs.accountNumber)) {
          var bank = el("div", "ps-bank");
          bank.appendChild(el("div", "ps-label", "BANK TRANSFER DETAILS"));
          if (bs.bankName) { bank.appendChild(el("div", "", "Bank: " + bs.bankName)); }
          if (bs.accountName) { bank.appendChild(el("div", "", "Account Name: " + bs.accountName)); }
          if (bs.accountNumber) { bank.appendChild(el("div", "", "Account Number: " + bs.accountNumber)); }
          if (bs.sortCode) { bank.appendChild(el("div", "", "Sort Code / SWIFT: " + bs.sortCode)); }
          if (bs.paymentNote) { bank.appendChild(el("p", "ps-muted", bs.paymentNote)); }
          sheet.appendChild(bank);
        }
        if (doc.notes) {
          var nBox = el("div", "ps-notes");
          nBox.appendChild(el("div", "ps-label", "NOTES & TERMS"));
          nBox.appendChild(el("p", "", doc.notes));
          sheet.appendChild(nBox);
        }
        sheet.appendChild(el("footer", "ps-footer", "Generated from Silabs Workspace · " + (bs.domain || "https://silabs.com.ng")));

        printOverlay.appendChild(toolbar);
        printOverlay.appendChild(sheet);
        printOverlay.classList.remove("hidden");
      }
      document.querySelectorAll("[data-print-doc-id]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          openPhpPrintPreview(btn.getAttribute("data-print-doc-id") || "");
        });
      });
    }());
  </script>
</body>
</html>
