import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateWorkspaceStandards } from './portal/workspaces/check-workspaces.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORTAL_DIR = path.resolve(__dirname, 'portal');
const DATA_DIR = path.resolve(PORTAL_DIR, 'data');
const UPLOADS_DIR = path.resolve(PORTAL_DIR, 'uploads');
const BUILTIN_APPS = new Map([
  ['ovaai', {
    name: 'OvaAI',
    category: 'MOBILE APPLICATION · ANDROID',
    description: 'OvaAI is a simple, accessible photo-editing application designed to help everyone create better-looking photographs without needing professional design or editing skills.',
  }],
  ['minimids', {
    name: 'Minimids',
    category: 'MOBILE APPLICATION · ANDROID',
    description: 'Lightweight Android application crafted by Silabs for focused everyday mobile workflows.',
  }],
]);
const APP_SLUG_RE = /^[a-z0-9][a-z0-9-]{1,39}$/;
const RESERVED_APP_SLUGS = new Set(['custom', '__custom__', 'all', 'index', 'download', 'apks']);
const MAX_APK_BYTES = 100 * 1024 * 1024;
const ALLOWED_EVENTS = new Set([
  'page_view',
  'director_share',
  'enquiry_whatsapp',
  'enquiry_email',
  'product_click',
  'product_share',
]);
const ALLOWED_DEVICES = new Set(['Desktop', 'Mobile', 'Tablet']);
const ALLOWED_ROLES = new Set(['admin', 'editor', 'viewer']);
const WORKSPACE_ROLE_KEYS = new Set(['admin', 'ceo', 'coo', 'cfo', 'ciso', 'cpo', 'cmo', 'chro', 'general']);
const WORKSPACE_ROLES_CATALOG = {
  admin: { label: 'System Administrator', short: 'Admin', summary: 'Full platform governance, user access, APK releases, backups, and cross-department oversight.' },
  ceo: { label: 'Chief Executive Officer & Chief Technology Officer (CEO & CTO)', short: 'CEO & CTO', summary: 'Enterprise leadership, engineering architecture, R&D roadmaps, and company-wide scorecards.' },
  coo: { label: 'Chief Operating Officer (COO)', short: 'COO', summary: 'Daily SOP execution, operational KPIs, vendor coordination, and delivery SLAs.' },
  cfo: { label: 'Chief Financial Officer (CFO)', short: 'CFO', summary: 'Cash flow ledger, revenue & expense tracking, budget allocations, and NGN invoice tools.' },
  ciso: { label: 'Chief Communications Officer & CISO', short: 'Comms & CISO', summary: 'Cybersecurity audits, NDPR compliance register, incident response, and stakeholder communications.' },
  cpo: { label: 'Chief Project Officer (CPO)', short: 'CPO', summary: 'Project delivery board, milestone completion, timelines, and client implementation tracking.' },
  cmo: { label: 'Chief Marketing Officer (CMO)', short: 'CMO', summary: 'Sales lead pipeline, commercial partnerships, deal values, and conversion campaigns.' },
  chro: { label: 'Chief Human Resources Officer (CHRO)', short: 'CHRO', summary: 'Staff directory, onboarding status, leave management, and recruitment pipeline.' },
  general: { label: 'General Team Member', short: 'Team', summary: 'Analytics overview, executive share links, team notices, and APK release directory.' },
};
const WORKSPACE_SECTION_TO_KEY = {
  executive: 'ceo',
  operations: 'coo',
  finance: 'cfo',
  budgets: 'cfo',
  security: 'ciso',
  projects: 'cpo',
  marketing: 'cmo',
  hr: 'chro',
};
const USERNAME_RE = /^[a-zA-Z0-9._-]{2,40}$/;
const VERSION_RE = /^[a-zA-Z0-9._+-]{1,32}$/;
const SESSION_SECRET = process.env.ANALYTICS_SESSION_SECRET && process.env.ANALYTICS_SESSION_SECRET.trim()
  ? process.env.ANALYTICS_SESSION_SECRET.trim()
  : crypto.randomBytes(32).toString('hex');

const loginAttempts = new Map();
const trackAttempts = new Map();
const uploadAttempts = new Map();
const revokedTokenIds = new Map();

function pruneTimedMap(map, maxAgeMs, maxSize = 1000) {
  const now = Date.now();
  if (map.size > maxSize) {
    for (const [key, val] of map.entries()) {
      const ts = typeof val === 'number' ? val : (val && val.windowStart) || 0;
      if (now - ts > maxAgeMs) {
        map.delete(key);
      }
    }
  }
}

function isWindowRateLimited(map, key, maxCount, windowMs) {
  const now = Date.now();
  pruneTimedMap(map, windowMs);
  const entry = map.get(key);
  if (!entry || now - entry.windowStart > windowMs) {
    map.set(key, { count: 1, windowStart: now });
    return false;
  }
  entry.count += 1;
  return entry.count > maxCount;
}

function safeFiniteNumber(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, num));
}

function safePositiveInt(val, max = 1_000_000_000_000) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) {
    return 0;
  }
  return Math.min(max, Math.round(num));
}

function passwordFingerprint(passwordHash) {
  if (!passwordHash) { return ''; }
  return crypto.createHmac('sha256', SESSION_SECRET).update(String(passwordHash)).digest('hex').slice(0, 16);
}

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function ensureUploadsDir() {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function resolveDataFile(name) {
  const target = path.resolve(DATA_DIR, name);
  if (!target.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid data file path');
  }
  return target;
}

function slugifyAppId(raw) {
  let slug = String(raw || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length > 40) {
    slug = slug.slice(0, 40).replace(/-+$/g, '');
  }
  return slug;
}

function isValidAppSlug(appId) {
  return APP_SLUG_RE.test(appId) && !RESERVED_APP_SLUGS.has(appId);
}

function resolveApkFile(appId) {
  if (!isValidAppSlug(appId)) {
    return null;
  }
  const target = path.resolve(UPLOADS_DIR, `${appId}.apk`);
  if (!target.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }
  return target;
}

function hasZipApkSignatureBuffer(buf) {
  return Buffer.isBuffer(buf)
    && buf.length >= 4
    && buf.length <= MAX_APK_BYTES
    && buf[0] === 0x50
    && buf[1] === 0x4b
    && buf[2] === 0x03
    && buf[3] === 0x04;
}

function validApkFileOnDisk(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) {
      return false;
    }
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 4 || stat.size > MAX_APK_BYTES) {
      return false;
    }
    const fd = fs.openSync(filePath, 'r');
    const head = Buffer.alloc(4);
    const bytesRead = fs.readSync(fd, head, 0, 4, 0);
    fs.closeSync(fd);
    return bytesRead === 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  } catch {
    return false;
  }
}

function readApksMetadata() {
  const data = readJsonFile('apks.json', {});
  const rawApps = data && typeof data.apps === 'object' && data.apps ? data.apps : {};
  const result = {};

  for (const [appId, meta] of BUILTIN_APPS.entries()) {
    const entry = rawApps[appId];
    const apkPath = resolveApkFile(appId);
    if (entry && typeof entry === 'object' && apkPath && validApkFileOnDisk(apkPath)) {
      const stat = fs.statSync(apkPath);
      result[appId] = {
        id: appId,
        name: meta.name,
        category: meta.category,
        description: meta.description,
        version: cleanText(entry.version || '1.0.0', 32) || '1.0.0',
        notes: cleanMultiline(entry.notes || '', 300),
        sizeBytes: stat.size,
        originalName: cleanText(entry.originalName || `${appId}.apk`, 100),
        uploadedBy: cleanText(entry.uploadedBy || 'Admin', 80),
        updatedAt: String(entry.updatedAt || new Date().toISOString()),
        isCustom: false,
      };
    } else {
      result[appId] = null;
    }
  }

  for (const [rawId, entry] of Object.entries(rawApps)) {
    const appId = String(rawId || '').toLowerCase().trim();
    if (BUILTIN_APPS.has(appId) || !isValidAppSlug(appId) || !entry || typeof entry !== 'object') {
      continue;
    }
    const apkPath = resolveApkFile(appId);
    if (!apkPath || !validApkFileOnDisk(apkPath)) {
      continue;
    }
    const stat = fs.statSync(apkPath);
    const name = cleanText(entry.name || '', 60) || appId.toUpperCase();
    const category = cleanText(entry.category || '', 48) || 'MOBILE APPLICATION · ANDROID';
    const description = cleanMultiline(entry.description || '', 240)
      || 'Android application published by Silabs And Co Technologies Ltd. Install directly from the verified APK release.';
    result[appId] = {
      id: appId,
      name,
      category,
      description,
      version: cleanText(entry.version || '1.0.0', 32) || '1.0.0',
      notes: cleanMultiline(entry.notes || '', 300),
      sizeBytes: stat.size,
      originalName: cleanText(entry.originalName || `${appId}.apk`, 100),
      uploadedBy: cleanText(entry.uploadedBy || 'Admin', 80),
      updatedAt: String(entry.updatedAt || new Date().toISOString()),
      isCustom: true,
    };
  }

  return result;
}

function saveApksMetadata(apps) {
  writeJsonFile('apks.json', { apps });
}

function formatPublicApk(item) {
  const safeVer = String(item.version || '').replace(/[^A-Za-z0-9._-]/g, '');
  return {
    id: item.id,
    name: item.name,
    category: item.category || 'MOBILE APPLICATION · ANDROID',
    description: item.description || '',
    version: item.version,
    notes: item.notes,
    sizeBytes: item.sizeBytes,
    updatedAt: item.updatedAt,
    isCustom: Boolean(item.isCustom),
    downloadUrl: `/portal/download.php?app=${item.id}`,
    directDownloadUrl: `https://silabs.com.ng/portal/download.php?app=${item.id}`,
    shareUrl: `https://silabs.com.ng/#product-${item.id}`,
    downloadFilename: `silabs-${item.id}${safeVer ? `-v${safeVer}` : ''}.apk`,
  };
}

function buildPublicApksPayload() {
  const stored = readApksMetadata();
  const publicApps = {};
  const customApps = [];

  for (const [appId, item] of Object.entries(stored)) {
    if (item) {
      const formatted = formatPublicApk(item);
      publicApps[appId] = formatted;
      if (formatted.isCustom) {
        customApps.push(formatted);
      }
    } else {
      publicApps[appId] = null;
    }
  }
  return { apps: publicApps, customApps };
}

function cleanText(value, maxLen = 120) {
  return String(value ?? '')
    .replace(/[\x00-\x1F\x7F]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function cleanMultiline(value, maxLen = 600) {
  return String(value ?? '')
    .replace(/[\x00-\x09\x0B\x0C\x0E-\x1F\x7F]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function defaultAnalytics() {
  return {
    totals: {
      page_view: 0,
      director_share: 0,
      enquiry_whatsapp: 0,
      enquiry_email: 0,
      product_click: 0,
      product_share: 0,
    },
    daily: {},
    directors: {},
    products: {},
    productClicks: {},
    productShares: {},
    services: {},
    referrers: {},
    devices: {},
    paths: {},
    recent: [],
    updatedAt: new Date().toISOString(),
  };
}

function readJsonFile(filename, fallback) {
  try {
    const filePath = resolveDataFile(filename);
    if (!fs.existsSync(filePath)) {
      return fallback;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filename, data) {
  ensureDataDir();
  const filePath = resolveDataFile(filename);
  const tmpPath = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

function getEnvPassword() {
  return typeof process.env.ANALYTICS_ADMIN_PASSWORD === 'string'
    ? process.env.ANALYTICS_ADMIN_PASSWORD.trim()
    : '';
}

function getEnvUsername() {
  const raw = typeof process.env.ANALYTICS_ADMIN_USER === 'string'
    ? cleanText(process.env.ANALYTICS_ADMIN_USER, 60)
    : '';
  return raw || 'admin';
}

function readUsers() {
  const data = readJsonFile('users.json', {});
  let users = Array.isArray(data.users) ? data.users : [];
  if (users.length === 0) {
    const legacy = readJsonFile('admin.json', null);
    if (legacy && typeof legacy.username === 'string' && typeof legacy.passwordHash === 'string') {
      users = [{
        id: `usr_${crypto.randomBytes(6).toString('hex')}`,
        username: cleanText(legacy.username, 40),
        displayName: cleanText(legacy.username, 80),
        role: 'admin',
        active: true,
        passwordHash: legacy.passwordHash,
        createdAt: legacy.createdAt || new Date().toISOString(),
      }];
      writeJsonFile('users.json', { users });
    }
  }
  return users;
}

function saveUsers(users) {
  writeJsonFile('users.json', { users });
}

function normalizeWorkspaceRole(wsRole, accessRole) {
  const clean = String(wsRole || '').toLowerCase().trim();
  if (WORKSPACE_ROLE_KEYS.has(clean)) {
    if (clean === 'admin' && accessRole !== 'admin') {
      return 'general';
    }
    return clean;
  }
  return accessRole === 'admin' ? 'admin' : 'general';
}

function sanitizePublicUser(u) {
  const role = ALLOWED_ROLES.has(u.role) ? u.role : 'viewer';
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName || u.username,
    role,
    workspaceRole: normalizeWorkspaceRole(u.workspaceRole, role),
    active: Boolean(u.active),
    createdAt: u.createdAt || '',
  };
}

function isPortalConfigured() {
  return Boolean(getEnvPassword()) || readUsers().length > 0;
}

function hashPassword(password) {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(`${salt}:${derived.toString('hex')}`);
    });
  });
}

function verifyScryptHash(password, stored) {
  return new Promise((resolve) => {
    const parts = String(stored || '').split(':');
    if (parts.length !== 2) {
      resolve(false);
      return;
    }
    const [salt, expectedHex] = parts;
    const expected = Buffer.from(expectedHex, 'hex');
    crypto.scrypt(password, salt, 64, (err, derived) => {
      if (err || derived.length !== expected.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derived, expected));
    });
  });
}

function constantTimeStringMatch(a, b) {
  const digestA = crypto.createHash('sha256').update(String(a)).digest();
  const digestB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

async function authenticateUser(username, password) {
  const cleanUser = cleanText(username, 60);
  const envPass = getEnvPassword();
  if (envPass) {
    const expectedUser = getEnvUsername();
    if (
      constantTimeStringMatch(cleanUser.toLowerCase(), expectedUser.toLowerCase()) &&
      constantTimeStringMatch(password, envPass)
    ) {
      return {
        id: 'env-admin',
        username: expectedUser,
        displayName: 'Workspace Administrator',
        role: 'admin',
        workspaceRole: 'admin',
        active: true,
        envManaged: true,
      };
    }
  }

  for (const user of readUsers()) {
    if (!user.active) {
      continue;
    }
    if (constantTimeStringMatch(cleanUser.toLowerCase(), String(user.username || '').toLowerCase())) {
      const ok = await verifyScryptHash(password, user.passwordHash);
      if (ok) {
        return {
          ...sanitizePublicUser(user),
          envManaged: false,
        };
      }
    }
  }
  return null;
}

function signToken(user, pwdHash = '') {
  const jti = crypto.randomBytes(12).toString('hex');
  const exp = Date.now() + 8 * 3600 * 1000;
  const payload = Buffer.from(JSON.stringify({
    jti,
    uid: user.id,
    sub: user.username,
    role: user.role,
    pwdFp: pwdHash ? passwordFingerprint(pwdHash) : (user.id === 'env-admin' ? passwordFingerprint(getEnvPassword()) : ''),
    exp,
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

const SESSION_COOKIE_NAME = 'silabs_ws_session';
const enquiryAttempts = new Map();

function parseCookieHeader(headerVal) {
  const cookies = {};
  if (!headerVal || typeof headerVal !== 'string') {
    return cookies;
  }
  for (const part of headerVal.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) { continue; }
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try { cookies[key] = decodeURIComponent(val); } catch { cookies[key] = val; }
    }
  }
  return cookies;
}

function isHttpsRequest(req) {
  const xfProto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  return Boolean(req.secure || xfProto === 'https');
}

function setSessionCookie(req, res, token) {
  const maxAge = 8 * 3600;
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req, res) {
  const secure = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function isSameOriginMutation(req) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return true;
  }
  const origin = req.get('origin');
  const xrw = req.get('x-requested-with');
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const expectedHost = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim().toLowerCase();
      return Boolean(expectedHost && originHost === expectedHost);
    } catch {
      return false;
    }
  }
  return xrw === 'SilabsWorkspace';
}

function revokeTokenString(token) {
  if (!token || typeof token !== 'string') { return; }
  const parts = token.split('.');
  if (parts.length !== 2) { return; }
  try {
    const parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (parsed && typeof parsed.jti === 'string' && typeof parsed.exp === 'number') {
      const now = Date.now();
      for (const [k, exp] of revokedTokenIds.entries()) {
        if (exp <= now) { revokedTokenIds.delete(k); }
      }
      revokedTokenIds.set(parsed.jti, parsed.exp);
    }
  } catch {
    // ignore malformed token
  }
}

function verifyTokenString(token) {
  if (!token || typeof token !== 'string') {
    return null;
  }
  const parts = token.split('.');
  if (parts.length !== 2) {
    return null;
  }
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  if (!constantTimeStringMatch(sigB64, expectedSig)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.uid !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    if (typeof parsed.jti === 'string' && revokedTokenIds.has(parsed.jti)) {
      return null;
    }
    if (parsed.uid === 'env-admin' && getEnvPassword()) {
      if (parsed.pwdFp && !constantTimeStringMatch(parsed.pwdFp, passwordFingerprint(getEnvPassword()))) {
        return null;
      }
      return {
        id: 'env-admin',
        username: getEnvUsername(),
        displayName: 'Workspace Administrator',
        role: 'admin',
        workspaceRole: 'admin',
        active: true,
        envManaged: true,
      };
    }
    const found = readUsers().find((u) => u.id === parsed.uid && Boolean(u.active));
    if (!found) {
      return null;
    }
    if (parsed.pwdFp && !constantTimeStringMatch(parsed.pwdFp, passwordFingerprint(found.passwordHash))) {
      return null;
    }
    return {
      ...sanitizePublicUser(found),
      envManaged: false,
    };
  } catch {
    return null;
  }
}

function verifyBearerUser(req) {
  const header = req.get('authorization') || '';
  if (header.startsWith('Bearer ')) {
    const user = verifyTokenString(header.slice(7).trim());
    if (user) { return user; }
  }
  const cookies = parseCookieHeader(req.get('cookie') || '');
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    if (!isSameOriginMutation(req)) {
      return null;
    }
    return verifyTokenString(cookieToken);
  }
  return null;
}

function isEnquiryRateLimited(ip) {
  return isWindowRateLimited(enquiryAttempts, ip, 12, 600000);
}

function readNotices() {
  const data = readJsonFile('notices.json', null);
  if (data && Array.isArray(data.notices)) {
    return data.notices;
  }
  return [{
    id: 'ntc_welcome',
    title: 'Silabs Workspace & Board Portal Live',
    body: 'Shareable director cards point to https://silabs.com.ng/#director-* and first-party analytics record visits, shares, and enquiries automatically.',
    category: 'Governance',
    author: 'System',
    createdAt: new Date().toISOString(),
  }];
}

function saveNotices(notices) {
  writeJsonFile('notices.json', { notices: notices.slice(0, 50) });
}

function recordAnalyticsEvent(payload) {
  if (!payload || typeof payload !== 'object') {
    return;
  }
  const type = typeof payload.type === 'string' ? payload.type : '';
  if (!ALLOWED_EVENTS.has(type)) {
    return;
  }

  const label = cleanText(payload.label, 120);
  const evtPath = cleanText(payload.path, 120) || '/';
  const referrer = cleanText(payload.referrer, 120) || 'Direct';
  const rawDevice = cleanText(payload.device, 24);
  const device = ALLOWED_DEVICES.has(rawDevice) ? rawDevice : 'Desktop';

  const data = readJsonFile('analytics.json', defaultAnalytics());
  if (!data.totals || typeof data.totals !== 'object') {
    data.totals = defaultAnalytics().totals;
  }
  for (const key of ALLOWED_EVENTS) {
    data.totals[key] = Number(data.totals[key] || 0);
  }

  const today = new Date().toISOString().slice(0, 10);
  data.daily = data.daily && typeof data.daily === 'object' ? data.daily : {};
  if (!data.daily[today] || typeof data.daily[today] !== 'object') {
    data.daily[today] = { page_view: 0, director_share: 0, enquiries: 0, product_click: 0 };
  }

  data.totals[type] += 1;

  if (type === 'page_view') {
    data.daily[today].page_view += 1;
    data.paths = data.paths || {};
    data.referrers = data.referrers || {};
    data.devices = data.devices || {};
    data.paths[evtPath] = Number(data.paths[evtPath] || 0) + 1;
    data.referrers[referrer] = Number(data.referrers[referrer] || 0) + 1;
    data.devices[device] = Number(data.devices[device] || 0) + 1;
  } else if (type === 'director_share') {
    data.daily[today].director_share += 1;
    if (label) {
      data.directors = data.directors || {};
      data.directors[label] = Number(data.directors[label] || 0) + 1;
    }
  } else if (type === 'product_click' || type === 'product_share') {
    if (type === 'product_click') {
      data.daily[today].product_click += 1;
      if (label) {
        data.productClicks = data.productClicks || {};
        data.productClicks[label] = Number(data.productClicks[label] || 0) + 1;
      }
    } else if (label) {
      data.productShares = data.productShares || {};
      data.productShares[label] = Number(data.productShares[label] || 0) + 1;
    }
    if (label) {
      data.products = data.products || {};
      data.products[label] = Number(data.products[label] || 0) + 1;
    }
  } else if (type === 'enquiry_whatsapp' || type === 'enquiry_email') {
    data.daily[today].enquiries += 1;
    if (label) {
      data.services = data.services || {};
      data.services[label] = Number(data.services[label] || 0) + 1;
    }
  }

  const dayKeys = Object.keys(data.daily).sort();
  if (dayKeys.length > 60) {
    for (const staleKey of dayKeys.slice(0, dayKeys.length - 60)) {
      delete data.daily[staleKey];
    }
  }

  const recent = Array.isArray(data.recent) ? data.recent : [];
  recent.unshift({
    type,
    label: label || evtPath,
    device,
    referrer,
    timestamp: new Date().toISOString(),
  });
  data.recent = recent.slice(0, 40);
  data.updatedAt = new Date().toISOString();

  writeJsonFile('analytics.json', data);
}

function buildDashboardPayload(data) {
  const days14 = [];
  let views7 = 0;
  const now = Date.now();
  for (let i = 13; i >= 0; i -= 1) {
    const date = new Date(now - i * 86400000).toISOString().slice(0, 10);
    const bucket = (data.daily && data.daily[date]) || {};
    const views = Number(bucket.page_view || 0);
    if (i < 7) {
      views7 += views;
    }
    days14.push({
      date,
      views,
      shares: Number(bucket.director_share || 0),
      enquiries: Number(bucket.enquiries || 0),
      products: Number(bucket.product_click || 0),
    });
  }
  return {
    totals: data.totals || defaultAnalytics().totals,
    views7,
    days14,
    directors: data.directors || {},
    products: data.products || {},
    services: data.services || {},
    referrers: data.referrers || {},
    devices: data.devices || {},
    recent: Array.isArray(data.recent) ? data.recent : [],
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
}

function isRateLimited(ip) {
  pruneTimedMap(loginAttempts, 900000);
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.windowStart > 900000) {
    return false;
  }
  return entry.count >= 10;
}

function recordFailedAttempt(ip) {
  pruneTimedMap(loginAttempts, 900000);
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.windowStart > 900000) {
    loginAttempts.set(ip, { count: 1, windowStart: now });
  } else {
    entry.count += 1;
  }
}

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '16kb' }));
app.use(express.text({ limit: '16kb', type: 'text/plain' }));

function buildCspHeader(extraScriptSrc = '') {
  const scriptSrc = extraScriptSrc ? `'self' ${extraScriptSrc}` : `'self'`;
  return [
    "default-src 'self'",
    `script-src ${scriptSrc}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: https:",
    "connect-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self' https://wa.me mailto:",
  ].join('; ');
}

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Download-Options', 'noopen');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', buildCspHeader());
  if (isHttpsRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  if (req.path.startsWith('/assets/')) {
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
  }
  next();
});

app.get(['/portal', '/portal/', '/portal/index.php'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.sendFile(path.join(PORTAL_DIR, 'portal.html'));
});

app.get(['/portal/workspaces/:role', '/portal/workspaces/:role/', '/portal/workspaces/:role/index.php'], (req, res) => {
  const roleKey = String(req.params.role || '').toLowerCase();
  if (!['admin', 'ceo', 'coo', 'cfo', 'ciso', 'cpo', 'cmo', 'chro'].includes(roleKey)) {
    return res.status(404).send('Workspace not found');
  }
  const inlineHash = crypto
    .createHash('sha256')
    .update(`window.SILABS_STANDALONE_WORKSPACE = "${roleKey}";`)
    .digest('base64');
  res.setHeader('Content-Security-Policy', buildCspHeader(`'sha256-${inlineHash}'`));
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  return res.sendFile(path.join(PORTAL_DIR, 'workspaces', roleKey, 'index.html'));
});

app.post(['/portal/track.php', '/api/analytics/track'], (req, res) => {
  if (isWindowRateLimited(trackAttempts, req.ip || 'unknown', 120, 60000)) {
    return res.status(429).end();
  }
  let payload = req.body;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      return res.status(400).end();
    }
  }
  if (!payload || typeof payload !== 'object') {
    return res.status(400).end();
  }
  recordAnalyticsEvent(payload);
  return res.status(204).end();
});

app.use('/api/portal', (req, res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isSameOriginMutation(req)) {
    return res.status(403).json({ error: 'Cross-origin request denied.' });
  }
  return next();
});

app.get('/api/portal/status', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    configured: isPortalConfigured(),
    envManaged: Boolean(getEnvPassword()),
    defaultUser: getEnvPassword() ? getEnvUsername() : 'admin',
    domain: 'https://silabs.com.ng',
  });
});

app.post('/api/portal/setup', async (req, res) => {
  if (!isSameOriginMutation(req)) {
    return res.status(403).json({ error: 'Cross-origin setup request denied.' });
  }
  if (isPortalConfigured()) {
    return res.status(409).json({ error: 'Workspace administrator is already configured.' });
  }
  const displayName = cleanText(req.body?.displayName, 80);
  const username = cleanText(req.body?.username, 40);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const confirm = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

  if (!USERNAME_RE.test(username)) {
    return res.status(400).json({ error: 'Username must be 2–40 characters (letters, numbers, ., _, -).' });
  }
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Choose a password between 8 and 128 characters.' });
  }
  if (!constantTimeStringMatch(password, confirm)) {
    return res.status(400).json({ error: 'Passwords do not match.' });
  }

  const passwordHash = await hashPassword(password);
  const newUser = {
    id: `usr_${crypto.randomBytes(6).toString('hex')}`,
    username,
    displayName: displayName || username,
    role: 'admin',
    workspaceRole: 'admin',
    active: true,
    passwordHash,
    createdAt: new Date().toISOString(),
  };
  saveUsers([newUser]);

  const publicUser = { ...sanitizePublicUser(newUser), envManaged: false };
  const token = signToken(publicUser, passwordHash);
  setSessionCookie(req, res, token);
  logAudit(publicUser, 'ADMIN_SETUP', username);
  return res.status(201).json({
    token,
    user: publicUser,
  });
});

app.post('/api/portal/login', async (req, res) => {
  if (!isSameOriginMutation(req)) {
    return res.status(403).json({ error: 'Cross-origin sign-in request denied.' });
  }
  const ip = req.ip || 'unknown';
  if (isRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many sign-in attempts. Please wait a few minutes.' });
  }
  if (!isPortalConfigured()) {
    return res.status(400).json({ error: 'Workspace admin account has not been set up yet.' });
  }

  const username = cleanText(req.body?.username, 60);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const user = await authenticateUser(username, password);
  if (!user) {
    recordFailedAttempt(ip);
    logAudit({ displayName: username || 'Unknown', workspaceRole: 'auth' }, 'LOGIN_FAILED', username || 'unknown');
    return res.status(401).json({ error: 'Invalid credentials or disabled account.' });
  }

  loginAttempts.delete(ip);
  const stored = !user.envManaged ? readUsers().find((u) => u.id === user.id) : null;
  const token = signToken(user, stored ? stored.passwordHash : '');
  setSessionCookie(req, res, token);
  logAudit(user, 'LOGIN_SUCCESS', user.username);
  return res.json({
    token,
    user,
  });
});

app.get('/api/portal/session', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) {
    return res.json({ authenticated: false, user: null });
  }
  return res.json({ authenticated: true, user });
});

app.post('/api/portal/logout', (req, res) => {
  if (!isSameOriginMutation(req)) {
    return res.status(403).json({ error: 'Cross-origin request denied.' });
  }
  const header = req.get('authorization') || '';
  if (header.startsWith('Bearer ')) {
    revokeTokenString(header.slice(7).trim());
  }
  const cookies = parseCookieHeader(req.get('cookie') || '');
  if (cookies[SESSION_COOKIE_NAME]) {
    revokeTokenString(cookies[SESSION_COOKIE_NAME]);
  }
  clearSessionCookie(req, res);
  return res.json({ ok: true });
});

app.get('/api/portal/analytics', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const data = readJsonFile('analytics.json', defaultAnalytics());
  return res.json(buildDashboardPayload(data));
});

app.post('/api/portal/analytics/reset', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator permission required.' });
  }
  writeJsonFile('analytics.json', defaultAnalytics());
  logAudit(user, 'ANALYTICS_RESET', 'All first-party analytics counters cleared');
  return res.json({ ok: true });
});

app.get('/api/portal/notices', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return res.json({ notices: readNotices() });
});

app.post('/api/portal/notices', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const title = cleanText(req.body?.title, 100);
  const body = cleanMultiline(req.body?.body, 600);
  const category = cleanText(req.body?.category, 30) || 'General';
  if (title.length < 3 || body.length < 5) {
    return res.status(400).json({ error: 'Provide a notice title and message.' });
  }
  const notices = readNotices();
  notices.unshift({
    id: `ntc_${crypto.randomBytes(5).toString('hex')}`,
    title,
    body,
    category,
    author: user.displayName || user.username,
    createdAt: new Date().toISOString(),
  });
  saveNotices(notices);
  logAudit(user, 'NOTICE_ADD', `${title} (${category})`);
  return res.status(201).json({ ok: true });
});

app.delete('/api/portal/notices/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const prev = readNotices();
  const found = prev.find((n) => n.id === targetId);
  saveNotices(prev.filter((n) => n.id !== targetId));
  logAudit(user, 'NOTICE_DELETE', (found && found.title) || targetId);
  return res.json({ ok: true });
});

app.get('/api/portal/users', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator permission required.' });
  }
  return res.json({ users: readUsers().map(sanitizePublicUser) });
});

app.post('/api/portal/users', async (req, res) => {
  const currentUser = verifyBearerUser(req);
  if (!currentUser) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator permission required.' });
  }

  const displayName = cleanText(req.body?.displayName, 80);
  const username = cleanText(req.body?.username, 40);
  const role = typeof req.body?.role === 'string' ? req.body.role : 'viewer';
  const workspaceRole = normalizeWorkspaceRole(req.body?.workspaceRole, role);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!USERNAME_RE.test(username)) {
    return res.status(400).json({ error: 'Username must be 2–40 characters (letters, numbers, ., _, -).' });
  }
  if (displayName.length < 2) {
    return res.status(400).json({ error: 'Display name must be at least 2 characters.' });
  }
  if (!ALLOWED_ROLES.has(role)) {
    return res.status(400).json({ error: 'Invalid role selected.' });
  }
  if (password.length < 8 || password.length > 128) {
    return res.status(400).json({ error: 'Password must be 8–128 characters.' });
  }

  const users = readUsers();
  const collision = users.some((u) => String(u.username || '').toLowerCase() === username.toLowerCase()) ||
    (Boolean(getEnvPassword()) && getEnvUsername().toLowerCase() === username.toLowerCase());
  if (collision) {
    return res.status(409).json({ error: 'A user with that username already exists.' });
  }

  const passwordHash = await hashPassword(password);
  const newUser = {
    id: `usr_${crypto.randomBytes(6).toString('hex')}`,
    username,
    displayName,
    role,
    workspaceRole,
    active: true,
    passwordHash,
    createdAt: new Date().toISOString(),
  };
  users.push(newUser);
  saveUsers(users);
  logAudit(currentUser, 'USER_CREATE', `${username} (${role}/${workspaceRole})`);
  return res.status(201).json({ user: sanitizePublicUser(newUser) });
});

app.patch('/api/portal/users/:id', async (req, res) => {
  const currentUser = verifyBearerUser(req);
  if (!currentUser) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator permission required.' });
  }

  const targetId = cleanText(req.params.id, 40);
  const users = readUsers();
  const idx = users.findIndex((u) => u.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const target = users[idx];
  const nextRole = typeof req.body?.role === 'string' ? req.body.role : target.role;
  const nextWorkspaceRole = typeof req.body?.workspaceRole === 'string'
    ? normalizeWorkspaceRole(req.body.workspaceRole, nextRole)
    : normalizeWorkspaceRole(target.workspaceRole, nextRole);
  const nextActive = typeof req.body?.active === 'boolean' ? req.body.active : Boolean(target.active);
  const nextPassword = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!ALLOWED_ROLES.has(nextRole)) {
    return res.status(400).json({ error: 'Invalid role selected.' });
  }
  if (targetId === currentUser.id && (!nextActive || nextRole !== 'admin')) {
    return res.status(400).json({ error: 'You cannot disable or demote your own active admin account.' });
  }

  const activeAdmins = users.filter((u) => u.role === 'admin' && Boolean(u.active)).length;
  const wasActiveAdmin = target.role === 'admin' && Boolean(target.active);
  if (wasActiveAdmin && (!nextActive || nextRole !== 'admin') && activeAdmins <= 1 && !getEnvPassword()) {
    return res.status(400).json({ error: 'At least one active administrator account is required.' });
  }

  if (nextPassword !== '') {
    if (nextPassword.length < 8 || nextPassword.length > 128) {
      return res.status(400).json({ error: 'New password must be 8–128 characters.' });
    }
    target.passwordHash = await hashPassword(nextPassword);
  }

  target.role = nextRole;
  target.workspaceRole = nextWorkspaceRole;
  target.active = nextActive;
  users[idx] = target;
  saveUsers(users);
  logAudit(currentUser, 'USER_UPDATE', `${target.username} (${nextRole}/${nextWorkspaceRole})`);
  return res.json({ user: sanitizePublicUser(target) });
});

app.delete('/api/portal/users/:id', (req, res) => {
  const currentUser = verifyBearerUser(req);
  if (!currentUser) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator permission required.' });
  }

  const targetId = cleanText(req.params.id, 40);
  if (targetId === currentUser.id) {
    return res.status(400).json({ error: 'You cannot delete your own account while signed in.' });
  }

  const users = readUsers();
  const target = users.find((u) => u.id === targetId);
  if (!target) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const activeAdmins = users.filter((u) => u.role === 'admin' && Boolean(u.active)).length;
  if (target.role === 'admin' && Boolean(target.active) && activeAdmins <= 1 && !getEnvPassword()) {
    return res.status(400).json({ error: 'Cannot delete the last active administrator.' });
  }

  saveUsers(users.filter((u) => u.id !== targetId));
  logAudit(currentUser, 'USER_DELETE', target.username || targetId);
  return res.json({ ok: true });
});

app.get(['/portal/apks.php', '/api/portal/apks'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.json(buildPublicApksPayload());
});

app.get('/portal/download.php', (req, res) => {
  const appId = cleanText(String(req.query?.app || '').toLowerCase(), 40);
  const apkPath = resolveApkFile(appId);
  const stored = readApksMetadata();
  const entry = stored[appId];

  if (!apkPath || !entry || !validApkFileOnDisk(apkPath)) {
    return res.status(404).type('text/plain').send('APK package not uploaded yet.');
  }

  const safeVer = String(entry.version || '').replace(/[^A-Za-z0-9._-]/g, '');
  const downloadName = `silabs-${appId}${safeVer ? `-v${safeVer}` : ''}.apk`;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  return res.sendFile(apkPath);
});

function decodeHeaderText(raw, multiline = false, maxLen = 120) {
  let decoded = String(raw || '');
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    decoded = String(raw || '');
  }
  return multiline ? cleanMultiline(decoded, maxLen) : cleanText(decoded, maxLen);
}

app.post(
  '/api/portal/apks/upload',
  express.raw({
    type: ['application/vnd.android.package-archive', 'application/octet-stream'],
    limit: '100mb',
  }),
  (req, res) => {
    const currentUser = verifyBearerUser(req);
    if (!currentUser) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    if (currentUser.role !== 'admin') {
      return res.status(403).json({ error: 'Administrator permission required.' });
    }
    if (isWindowRateLimited(uploadAttempts, req.ip || 'unknown', 20, 600000)) {
      return res.status(429).json({ error: 'Too many APK uploads recently. Please wait a few minutes.' });
    }

    const rawAppId = cleanText(String(req.get('x-app-id') || '').toLowerCase(), 40);
    const rawCustomSlug = cleanText(String(req.get('x-app-slug') || '').toLowerCase(), 40);
    const customName = decodeHeaderText(req.get('x-app-name') || '', false, 60);
    const customCategory = decodeHeaderText(req.get('x-app-category') || '', false, 48);
    const customDescription = decodeHeaderText(req.get('x-app-description') || '', true, 240);
    const rawVersion = cleanText(req.get('x-app-version') || '1.0.0', 32);
    const version = VERSION_RE.test(rawVersion) ? rawVersion : '1.0.0';
    const notes = decodeHeaderText(req.get('x-app-notes') || '', true, 300);
    const origName = decodeHeaderText(req.get('x-original-filename') || '', false, 100);

    const apks = readApksMetadata();
    let appId = rawAppId;
    let isCustom = false;

    if (BUILTIN_APPS.has(appId)) {
      isCustom = false;
    } else if (appId === '__custom__' || appId === 'custom' || appId === '') {
      isCustom = true;
      if (customName.length < 2) {
        return res.status(400).json({ error: 'Provide an application name (at least 2 characters) for the custom APK.' });
      }
      appId = slugifyAppId(rawCustomSlug || customName);
      if (BUILTIN_APPS.has(appId)) {
        return res.status(400).json({ error: 'That URL slug is reserved for a built-in Silabs app. Choose a different custom slug.' });
      }
      if (!isValidAppSlug(appId)) {
        return res.status(400).json({ error: 'Custom app slug must be 2–40 lowercase letters, numbers, or hyphens.' });
      }
    } else if (isValidAppSlug(appId)) {
      isCustom = true;
      const existing = apks[appId];
      if ((!existing || typeof existing !== 'object') && customName.length < 2) {
        return res.status(400).json({ error: 'Provide an application name (at least 2 characters) for the custom APK.' });
      }
    } else {
      return res.status(400).json({ error: 'Invalid application identifier or slug.' });
    }

    if (!origName.toLowerCase().endsWith('.apk')) {
      return res.status(400).json({ error: 'Only .apk Android installer packages are permitted.' });
    }
    if (!hasZipApkSignatureBuffer(req.body)) {
      return res.status(400).json({ error: 'Invalid APK archive signature or file exceeds 100 MB.' });
    }

    ensureUploadsDir();
    const destPath = resolveApkFile(appId);
    if (!destPath) {
      return res.status(400).json({ error: 'Invalid APK storage path.' });
    }
    const tmpPath = `${destPath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    fs.writeFileSync(tmpPath, req.body, { mode: 0o640 });
    fs.renameSync(tmpPath, destPath);

    if (isCustom) {
      const existing = apks[appId] && typeof apks[appId] === 'object' ? apks[appId] : {};
      const resolvedName = customName || existing.name || appId.toUpperCase();
      const resolvedCategory = customCategory || existing.category || 'MOBILE APPLICATION · ANDROID';
      const resolvedDesc = customDescription
        || existing.description
        || 'Android application published by Silabs And Co Technologies Ltd. Install directly from the verified APK release.';
      apks[appId] = {
        id: appId,
        name: resolvedName,
        category: resolvedCategory,
        description: resolvedDesc,
        version,
        notes,
        sizeBytes: req.body.length,
        originalName: origName,
        uploadedBy: currentUser.displayName || currentUser.username,
        updatedAt: new Date().toISOString(),
        isCustom: true,
      };
    } else {
      const builtin = BUILTIN_APPS.get(appId);
      apks[appId] = {
        id: appId,
        name: builtin.name,
        category: builtin.category,
        description: builtin.description,
        version,
        notes,
        sizeBytes: req.body.length,
        originalName: origName,
        uploadedBy: currentUser.displayName || currentUser.username,
        updatedAt: new Date().toISOString(),
        isCustom: false,
      };
    }

    saveApksMetadata(apks);
    logAudit(currentUser, 'APK_UPLOAD', `${appId} v${version}`);

    return res.status(201).json({
      app: apks[appId],
      public: buildPublicApksPayload().apps[appId],
    });
  },
);

app.delete('/api/portal/apks/:app', (req, res) => {
  const currentUser = verifyBearerUser(req);
  if (!currentUser) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (currentUser.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator permission required.' });
  }

  const appId = cleanText(String(req.params.app || '').toLowerCase(), 40);
  const apkPath = resolveApkFile(appId);
  if (!apkPath) {
    return res.status(404).json({ error: 'Unknown application.' });
  }
  if (fs.existsSync(apkPath)) {
    fs.unlinkSync(apkPath);
  }
  const apks = readApksMetadata();
  if (BUILTIN_APPS.has(appId)) {
    apks[appId] = null;
  } else {
    delete apks[appId];
  }
  saveApksMetadata(apks);
  logAudit(currentUser, 'APK_REMOVE', appId);
  return res.json({ ok: true });
});

function workspaceDefaults() {
  const today = new Date().toISOString().slice(0, 10);
  const addDays = (days) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  const m1 = addDays(-28);
  const m2 = addDays(-58);
  const m3 = addDays(-88);
  return {
    finance: [
      {
        id: 'fin_seed_1',
        type: 'income',
        title: 'Enterprise Web & Cloud Retainer',
        category: 'Client Revenue',
        amount: 850000,
        status: 'Paid',
        reference: 'INV-SL-2026-01',
        date: today,
        notes: 'Quarterly engineering & managed infrastructure retainer.',
        createdBy: 'System',
      },
      {
        id: 'fin_seed_2',
        type: 'expense',
        title: 'Cloud Servers, Domain & Hosting Infrastructure',
        category: 'Infrastructure',
        amount: 145000,
        status: 'Paid',
        reference: 'EXP-HC-004',
        date: today,
        notes: 'Production hosting, SSL, and automated backup storage.',
        createdBy: 'System',
      },
      {
        id: 'fin_seed_3',
        type: 'expense',
        title: 'Academy & Community Training Logistics',
        category: 'Operations',
        amount: 95000,
        status: 'Pending',
        reference: 'REQ-OPS-012',
        date: today,
        notes: 'Workshop materials and student lab setup.',
        createdBy: 'System',
      },
      {
        id: 'fin_seed_4',
        type: 'income',
        title: 'iRoya Hospitality Suite License Deposit',
        category: 'Product Sales',
        amount: 620000,
        status: 'Paid',
        reference: 'INV-SL-2026-02',
        date: m1,
        notes: 'Initial multi-branch deployment milestone.',
        createdBy: 'System',
      },
      {
        id: 'fin_seed_5',
        type: 'expense',
        title: 'Engineering & Contractor Payroll',
        category: 'Payroll',
        amount: 420000,
        status: 'Paid',
        reference: 'PAY-SL-011',
        date: m1,
        notes: 'Monthly product & operations team compensation.',
        createdBy: 'System',
      },
      {
        id: 'fin_seed_6',
        type: 'income',
        title: 'Institutional Workflow Advisory',
        category: 'Client Revenue',
        amount: 540000,
        status: 'Paid',
        reference: 'INV-SL-2026-03',
        date: m2,
        notes: 'Systems discovery and security architecture audit.',
        createdBy: 'System',
      },
      {
        id: 'fin_seed_7',
        type: 'expense',
        title: 'Digital Launch & Partner Outreach Campaign',
        category: 'Marketing',
        amount: 115000,
        status: 'Approved',
        reference: 'MKT-2026-07',
        date: m2,
        notes: 'OvaAI & iRoya regional partner onboarding.',
        createdBy: 'System',
      },
      {
        id: 'fin_seed_8',
        type: 'expense',
        title: 'Annual Corporate Compliance & Filing Reserve',
        category: 'Tax & Compliance',
        amount: 130000,
        status: 'Paid',
        reference: 'TAX-2026-01',
        date: m3,
        notes: 'Regulatory filings and statutory audit prep.',
        createdBy: 'System',
      },
    ],
    budgets: [
      {
        id: 'bdg_seed_1',
        category: 'Infrastructure',
        period: 'Monthly',
        allocated: 250000,
        notes: 'Cloud servers, domain renewals, SSL, and automated backups.',
        updatedAt: today,
      },
      {
        id: 'bdg_seed_2',
        category: 'Operations',
        period: 'Monthly',
        allocated: 180000,
        notes: 'Office logistics, academy workshops, and client onboarding.',
        updatedAt: today,
      },
      {
        id: 'bdg_seed_3',
        category: 'Payroll',
        period: 'Monthly',
        allocated: 650000,
        notes: 'Engineering, operations, and contractor disbursements.',
        updatedAt: today,
      },
      {
        id: 'bdg_seed_4',
        category: 'Marketing',
        period: 'Monthly',
        allocated: 150000,
        notes: 'Digital campaigns, product launches, and partner outreach.',
        updatedAt: today,
      },
      {
        id: 'bdg_seed_5',
        category: 'Tax & Compliance',
        period: 'Quarterly',
        allocated: 200000,
        notes: 'Corporate filings, VAT remittances, and audit reserves.',
        updatedAt: today,
      },
    ],
    projects: [
      {
        id: 'prj_seed_1',
        name: 'OvaAI Mobile Release Pipeline',
        client: 'Silabs Internal Product',
        owner: 'Miss. Abel Priscilla',
        deadline: addDays(14),
        progress: 82,
        status: 'Active',
        milestone: 'Android APK distribution & share links live',
      },
      {
        id: 'prj_seed_2',
        name: 'iRoya Hospitality Suite Onboarding',
        client: 'Hospitality Partner Group',
        owner: 'Miss. Abel Priscilla',
        deadline: addDays(28),
        progress: 55,
        status: 'Active',
        milestone: 'Front-desk room inventory & reservation module QA',
      },
      {
        id: 'prj_seed_3',
        name: 'Minimids Android Companion Build',
        client: 'Silabs Internal Product',
        owner: 'Mr. Sarverun Simeon Tertese',
        deadline: addDays(21),
        progress: 68,
        status: 'Review',
        milestone: 'Release candidate packaging & smoke verification',
      },
    ],
    hr: [
      { id: 'hr_seed_1', name: 'Mr. Sarverun Simeon Tertese', roleTitle: 'Chief Executive Officer & CTO', department: 'Executive & Engineering', employmentType: 'Full-time', status: 'Active', notes: 'Leading product architecture & corporate strategy.' },
      { id: 'hr_seed_2', name: 'Mr. Ishaq Muhammad Idris', roleTitle: 'Chief Operating Officer (COO)', department: 'Enterprise Operations', employmentType: 'Full-time', status: 'Active', notes: 'Overseeing SOP compliance & delivery operations.' },
      { id: 'hr_seed_3', name: 'Miss. Simon Nancy Mshellia', roleTitle: 'Chief Financial Officer (CFO)', department: 'Finance & Budgeting', employmentType: 'Full-time', status: 'Active', notes: 'Managing cash flow, budgets, and audit readiness.' },
      { id: 'hr_seed_4', name: 'Mr. Abubakar M. Sadiq', roleTitle: 'Chief Communications Officer & CISO', department: 'Communications & InfoSec', employmentType: 'Full-time', status: 'Active', notes: 'Security governance & corporate communications.' },
      { id: 'hr_seed_5', name: 'Miss. Abel Priscilla', roleTitle: 'Chief Project Officer (CPO)', department: 'Project Management', employmentType: 'Full-time', status: 'Active', notes: 'Coordinating milestones & cross-team delivery.' },
      { id: 'hr_seed_6', name: 'Mr. Ahmad Abdullahi', roleTitle: 'Chief Marketing Officer (CMO)', department: 'Marketing & Sales', employmentType: 'Full-time', status: 'Active', notes: 'Driving partnerships & client acquisition.' },
      { id: 'hr_seed_7', name: 'Mr. Ishaya Hakuri', roleTitle: 'Chief Human Resources Officer (CHRO)', department: 'Human Resources', employmentType: 'Full-time', status: 'Active', notes: 'Talent onboarding, training & workplace culture.' },
    ],
    operations: [
      { id: 'ops_seed_1', title: 'Weekly Production Backup & Uptime Verification', area: 'Infrastructure SOP', owner: 'Mr. Ishaq Muhammad Idris', priority: 'High', status: 'In Progress', notes: 'Verify HosterCity snapshots and SSL renewals for silabs.com.ng.' },
      { id: 'ops_seed_2', title: 'Client SLA Response Benchmark (< 4 hrs)', area: 'Service Delivery', owner: 'Mr. Ishaq Muhammad Idris', priority: 'Medium', status: 'Done', notes: 'WhatsApp and email enquiry routing reviewed.' },
    ],
    security: [
      { id: 'sec_seed_1', title: 'NDPR Data Minimization & Portal Access Review', kind: 'Security Audit', severity: 'Medium', status: 'Mitigated', owner: 'Mr. Abubakar M. Sadiq', notes: 'First-party analytics avoid PII; role-based portal controls enforced.' },
      { id: 'sec_seed_2', title: 'APK Release Integrity & Signature Policy', kind: 'Compliance', severity: 'Low', status: 'Closed', owner: 'Mr. Abubakar M. Sadiq', notes: 'Admin-only APK upload validation and ZIP archive signature verification active.' },
    ],
    marketing: [
      { id: 'mkt_seed_1', prospect: 'Benue Institutional Digital Portal', channel: 'Direct Referral', dealValue: 1400000, stage: 'Proposal', followUp: addDays(5), notes: 'Scope shared for custom workflow portal & staff training.' },
      { id: 'mkt_seed_2', prospect: 'Hospitality Group Multi-Branch Booking', channel: 'WhatsApp', dealValue: 950000, stage: 'Negotiation', followUp: addDays(3), notes: 'iRoya demo completed; finalizing rollout schedule.' },
    ],
    executive: [
      { id: 'exec_seed_1', title: 'Offline-First AI & Nigerian Language Computing R&D', stream: 'Architecture & R&D', targetQuarter: 'Q1 2027', status: 'Active', notes: 'Expanding TechDialect and Silabs AI workflows for low-bandwidth environments.' },
      { id: 'exec_seed_2', title: 'Silabs Academy Cohort Curriculum Expansion', stream: 'Strategic Growth', targetQuarter: 'Q4 2026', status: 'Planning', notes: 'Practical web engineering and applied AI mentorship tracks.' },
    ],
    productShares: [
      { id: 'prs_unixpress', slug: 'unixpress', name: 'UniXpress', category: 'Education Technology', targetUrl: 'https://unixpress.com.ng', sharePitch: 'Learning resources, student support and campus opportunities in one platform.', shareEnabled: true, isBuiltin: true, updatedBy: 'System', updatedAt: today },
      { id: 'prs_campphoto', slug: 'campphoto-ai', name: 'CampPhoto AI', category: 'Offline Desktop Software', targetUrl: 'https://github.com/Simmyt3r/Camp-photo-ai', sharePitch: 'Offline-first desktop app for organising group photos and creating camp albums.', shareEnabled: true, isBuiltin: true, updatedBy: 'System', updatedAt: today },
      { id: 'prs_iroya', slug: 'iroya', name: 'iRoya', category: 'Hospitality Technology', targetUrl: 'https://iroya.vercel.app', sharePitch: 'Hospitality technology for independent hotels: direct bookings, room inventory and front-desk operations.', shareEnabled: true, isBuiltin: true, updatedBy: 'System', updatedAt: today },
      { id: 'prs_myplatoon', slug: 'myplatoon', name: 'MyPlatoon', category: 'NYSC Digital Services', targetUrl: 'https://platoon5.vercel.app', sharePitch: 'Resources for corps members, platoon connections, PPA info and opportunities.', shareEnabled: true, isBuiltin: true, updatedBy: 'System', updatedAt: today },
      { id: 'prs_techdialect', slug: 'techdialect', name: 'TechDialect', category: 'Inclusive Learning', targetUrl: 'https://github.com/Simmyt3r/techdialect', sharePitch: 'Technology, STEM and adult education made accessible in Nigerian local languages.', shareEnabled: true, isBuiltin: true, updatedBy: 'System', updatedAt: today },
      { id: 'prs_silabs_ai', slug: 'silabs-ai', name: 'Silabs AI', category: 'Applied Intelligence', targetUrl: 'https://github.com/Simmyt3r/silabs-ai', sharePitch: 'Locally adaptable AI tools, offline assistance and document-processing research.', shareEnabled: true, isBuiltin: true, updatedBy: 'System', updatedAt: today },
      { id: 'prs_ovaai', slug: 'ovaai', name: 'OvaAI', category: 'Mobile Application · Android', targetUrl: 'https://silabs.com.ng/#product-ovaai', sharePitch: 'OvaAI — simple, offline photo finishing and AI metadata cleanup on Android.', shareEnabled: true, isBuiltin: true, updatedBy: 'System', updatedAt: today },
      { id: 'prs_minimids', slug: 'minimids', name: 'Minimids', category: 'Mobile Application · Android', targetUrl: 'https://silabs.com.ng/#product-minimids', sharePitch: 'Minimids — lightweight Android app crafted by Silabs for focused everyday workflows.', shareEnabled: true, isBuiltin: true, updatedBy: 'System', updatedAt: today },
    ],
    customers: [
      { id: 'cus_seed_1', name: 'Royal Crest Suites & Resorts', contactName: 'Tunde Adeyemi', email: 'ops@royalcrestsuites.ng', phone: '+234 803 411 2290', product: 'iRoya', status: 'Active', ownerRole: 'cmo', accountValue: 950000, notes: 'Multi-branch room inventory & direct reservation deployment.', createdAt: m1, updatedAt: today },
      { id: 'cus_seed_2', name: 'Benue Institutional Digital Office', contactName: 'Dr. Grace Orkuma', email: 'ict@benueportal.org.ng', phone: '+234 809 552 8814', product: 'Custom Software', status: 'Onboarding', ownerRole: 'cpo', accountValue: 1400000, notes: 'Workflow portal setup and staff training scheduled.', createdAt: m1, updatedAt: today },
      { id: 'cus_seed_3', name: 'Makurdi Campus Digital Hub', contactName: 'Samuel Terfa', email: 'hello@campusdigital.ng', phone: '+234 812 770 4301', product: 'UniXpress', status: 'Active', ownerRole: 'coo', accountValue: 480000, notes: 'Student academic support & campus opportunity listing partner.', createdAt: m2, updatedAt: today },
      { id: 'cus_seed_4', name: 'Lumina Portrait Studio', contactName: 'Amina Yusuf', email: 'studio@luminaportrait.ng', phone: '+234 816 204 9182', product: 'OvaAI', status: 'Lead', ownerRole: 'cmo', accountValue: 180000, notes: 'Evaluating batch photo finishing & clean export Android APK.', createdAt: today, updatedAt: today },
    ],
    requests: [
      { id: 'req_seed_1', title: 'Prepare live iRoya hospitality staging link for Royal Crest demo', fromRole: 'cmo', fromUser: 'Mr. Ahmad Abdullahi', fromUserId: 'seed_cmo', toRole: 'cpo', category: 'Sales & Customer', priority: 'High', customerName: 'Royal Crest Suites & Resorts', dueDate: addDays(4), description: 'Customer requested a guided walkthrough of front-desk check-in and room rate controls.', status: 'In Review', resolutionNote: 'Staging environment seeded; verifying room rate table.', respondedBy: 'Miss. Abel Priscilla', createdAt: m1, updatedAt: today },
      { id: 'req_seed_2', title: 'Approve Q2 cloud & Android APK build server renewal (₦145,000)', fromRole: 'cpo', fromUser: 'Miss. Abel Priscilla', fromUserId: 'seed_cpo', toRole: 'cfo', category: 'Budget & Invoice', priority: 'High', customerName: '', dueDate: addDays(3), description: 'Renewal keeps OvaAI, Minimids, and iRoya preview nodes online without downtime.', status: 'Open', resolutionNote: '', respondedBy: '', createdAt: today, updatedAt: today },
      { id: 'req_seed_3', title: 'Provision portal editor account for incoming Frontend Engineer', fromRole: 'chro', fromUser: 'Mr. Ishaya Hakuri', fromUserId: 'seed_chro', toRole: 'admin', category: 'HR & Onboarding', priority: 'Normal', customerName: '', dueDate: addDays(5), description: 'New hire starts Monday and needs CPO workspace editor access plus Team Notices.', status: 'Open', resolutionNote: '', respondedBy: '', createdAt: today, updatedAt: today },
      { id: 'req_seed_4', title: 'Complete NDPR compliance check on Benue Institutional portal forms', fromRole: 'coo', fromUser: 'Mr. Ishaq Muhammad Idris', fromUserId: 'seed_coo', toRole: 'ciso', category: 'Security & Access', priority: 'Normal', customerName: 'Benue Institutional Digital Office', dueDate: addDays(7), description: 'Confirm minimal personal data retention and HTTPS headers before client sign-off.', status: 'Completed', resolutionNote: 'Verified zero-PII telemetry and strict security headers.', respondedBy: 'Mr. Abubakar M. Sadiq', createdAt: m2, updatedAt: m1 },
    ],
    billingSettings: {
      companyName: 'Silabs And Co Technologies Ltd',
      tagline: 'Technology for Everyone',
      domain: 'https://silabs.com.ng',
      email: 'silabtechnologies@gmail.com',
      phone: '+234 903 993 0006',
      address: 'Nigeria',
      bankName: '',
      accountName: 'Silabs And Co Technologies Ltd',
      accountNumber: '',
      sortCode: '',
      tin: '',
      vatRate: 7.5,
      paymentNote: 'Please quote the document number on your transfer narration.',
      nextQuoteSeq: 2,
      nextInvoiceSeq: 2,
      nextReceiptSeq: 1,
    },
    documents: [
      {
        id: 'doc_seed_1',
        type: 'quote',
        docNumber: 'QT-2026-001',
        status: 'Sent',
        customerId: 'cus_seed_4',
        customerName: 'Lumina Portrait Studio',
        customerContact: 'Amina Yusuf',
        customerEmail: 'studio@luminaportrait.ng',
        customerPhone: '+234 816 204 9182',
        issueDate: today,
        dueDate: addDays(14),
        vatEnabled: true,
        vatRate: 7.5,
        items: [
          { description: 'OvaAI Team License & Batch Export Onboarding', qty: 1, unitPrice: 180000 },
        ],
        subtotal: 180000,
        vatAmount: 13500,
        total: 193500,
        notes: 'Valid for 14 days from issue date. Includes Android APK setup & training.',
        linkedDocId: '',
        createdBy: 'System',
        createdAt: today,
        updatedAt: today,
      },
      {
        id: 'doc_seed_2',
        type: 'invoice',
        docNumber: 'INV-2026-001',
        status: 'Paid',
        customerId: 'cus_seed_1',
        customerName: 'Royal Crest Suites & Resorts',
        customerContact: 'Tunde Adeyemi',
        customerEmail: 'ops@royalcrestsuites.ng',
        customerPhone: '+234 803 411 2290',
        issueDate: m1,
        dueDate: today,
        vatEnabled: true,
        vatRate: 7.5,
        items: [
          { description: 'iRoya Hospitality Suite — Initial Deployment Milestone', qty: 1, unitPrice: 620000 },
        ],
        subtotal: 620000,
        vatAmount: 46500,
        total: 666500,
        notes: 'Initial multi-branch front-desk booking and room inventory rollout.',
        linkedDocId: '',
        createdBy: 'System',
        createdAt: m1,
        updatedAt: today,
      },
    ],
  };
}

function readWorkspace() {
  const defaults = workspaceDefaults();
  const data = readJsonFile('workspace.json', null);
  if (!data || typeof data !== 'object' || Object.keys(data).length === 0) {
    writeJsonFile('workspace.json', defaults);
    return defaults;
  }
  for (const [section, seed] of Object.entries(defaults)) {
    if (section === 'billingSettings') {
      if (!data.billingSettings || typeof data.billingSettings !== 'object' || Array.isArray(data.billingSettings)) {
        data.billingSettings = seed;
      } else {
        data.billingSettings = { ...seed, ...data.billingSettings };
      }
    } else if (!Array.isArray(data[section])) {
      data[section] = seed;
    }
  }
  return data;
}

function saveWorkspace(workspace) {
  writeJsonFile('workspace.json', workspace);
}

function readAudit() {
  const data = readJsonFile('audit.json', {});
  return Array.isArray(data.entries) ? data.entries : [];
}

function logAudit(actor, action, target) {
  const entries = readAudit();
  entries.unshift({
    id: `aud_${crypto.randomBytes(5).toString('hex')}`,
    actor: cleanText(actor?.displayName || actor?.username || 'System', 80),
    actorRole: cleanText(actor?.workspaceRole || actor?.role || 'admin', 30),
    action: cleanText(action, 60),
    target: cleanText(target, 140),
    timestamp: new Date().toISOString(),
  });
  writeJsonFile('audit.json', { entries: entries.slice(0, 100) });
}

function allowedWorkspacesForUser(user) {
  if (!user) {
    return [];
  }
  const role = user.role || 'viewer';
  const wsRole = normalizeWorkspaceRole(user.workspaceRole, role);
  if (role === 'admin' || wsRole === 'admin') {
    return ['admin', 'ceo', 'cfo', 'cpo', 'chro', 'coo', 'ciso', 'cmo'];
  }
  if (wsRole === 'ceo') {
    return ['ceo', 'cfo', 'cpo', 'chro', 'coo', 'ciso', 'cmo'];
  }
  if (['coo', 'cfo', 'ciso', 'cpo', 'cmo', 'chro'].includes(wsRole)) {
    return [wsRole];
  }
  return [];
}

function canEditWorkspace(user, wsKey) {
  if (!user) {
    return false;
  }
  const role = user.role || 'viewer';
  if (role === 'viewer') {
    return false;
  }
  if (role === 'admin') {
    return ['admin', 'ceo', 'cfo', 'cpo', 'chro', 'coo', 'ciso', 'cmo'].includes(wsKey);
  }
  const wsRole = normalizeWorkspaceRole(user.workspaceRole, role);
  if (wsKey === 'admin') {
    return false;
  }
  if (wsRole === 'ceo') {
    return ['ceo', 'cfo', 'cpo'].includes(wsKey);
  }
  return wsRole === wsKey;
}

function buildWorkspaceSummary(ws) {
  let totalIncome = 0;
  let totalExpense = 0;
  let pendingFinance = 0;
  for (const row of ws.finance || []) {
    const amt = Number(row.amount || 0);
    if (row.type === 'income') {
      totalIncome += amt;
    } else {
      totalExpense += amt;
    }
    if (row.status === 'Pending') {
      pendingFinance += 1;
    }
  }
  const activeProjects = (ws.projects || []).filter((p) => p.status !== 'Completed').length;
  const activeStaff = (ws.hr || []).filter((h) => h.status === 'Active').length;
  const openSecurity = (ws.security || []).filter((s) => s.status === 'Open').length;
  const pipelineValue = (ws.marketing || [])
    .filter((m) => m.stage !== 'Lost')
    .reduce((acc, m) => acc + Number(m.dealValue || 0), 0);
  const openOps = (ws.operations || []).filter((o) => o.status !== 'Done').length;

  const totalBudgetAllocated = (ws.budgets || []).reduce((acc, b) => acc + Number(b.allocated || 0), 0);

  return {
    totalIncome,
    totalExpense,
    netCashFlow: totalIncome - totalExpense,
    pendingFinance,
    totalBudgetAllocated,
    activeProjects,
    totalProjects: (ws.projects || []).length,
    activeStaff,
    totalStaff: (ws.hr || []).length,
    openSecurity,
    pipelineValue,
    openOps,
  };
}

app.get('/api/portal/workspace', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const allowed = allowedWorkspacesForUser(user);
  const editable = allowed.filter((key) => canEditWorkspace(user, key));
  const ws = readWorkspace();
  const visibleData = {};
  for (const [section, key] of Object.entries(WORKSPACE_SECTION_TO_KEY)) {
    if (allowed.includes(key)) {
      visibleData[section] = ws[section] || [];
    }
  }
  return res.json({
    allowedWorkspaces: allowed,
    editableWorkspaces: editable,
    roleCatalog: WORKSPACE_ROLES_CATALOG,
    summary: buildWorkspaceSummary(ws),
    data: visibleData,
    audit: user.role === 'admin' ? readAudit().slice(0, 30) : [],
  });
});

app.post('/api/portal/workspace/:section', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const section = cleanText(req.params.section, 24).toLowerCase();
  const wsKey = WORKSPACE_SECTION_TO_KEY[section];
  if (!wsKey) {
    return res.status(404).json({ error: 'Unknown workspace tool section.' });
  }
  if (!canEditWorkspace(user, wsKey)) {
    return res.status(403).json({ error: 'You do not have write permission for this role workspace.' });
  }

  const ws = readWorkspace();
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  let entry = null;

  if (section === 'finance') {
    const type = body.type === 'income' ? 'income' : 'expense';
    const title = cleanText(body.title, 100);
    const category = cleanText(body.category, 40) || 'Operations';
    const amount = Math.max(0, Math.round(Number(body.amount || 0)));
    const status = ['Pending', 'Approved', 'Paid'].includes(body.status) ? body.status : 'Pending';
    const reference = cleanText(body.reference, 40) || `REF-${Date.now().toString().slice(-5)}`;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date || '')) ? body.date : new Date().toISOString().slice(0, 10);
    const notes = cleanMultiline(body.notes, 240);
    if (title.length < 2 || amount <= 0) {
      return res.status(400).json({ error: 'Enter a valid description and positive amount (NGN).' });
    }
    entry = { id: `fin_${crypto.randomBytes(5).toString('hex')}`, type, title, category, amount, status, reference, date, notes, createdBy: user.displayName || user.username };
  } else if (section === 'budgets') {
    const category = cleanText(body.category, 40);
    const period = ['Monthly', 'Quarterly', 'Annual'].includes(body.period) ? body.period : 'Monthly';
    const allocated = Math.max(0, Math.round(Number(body.allocated || 0)));
    const notes = cleanMultiline(body.notes, 240);
    if (category.length < 2 || allocated <= 0) {
      return res.status(400).json({ error: 'Select a category and enter a positive budget limit (NGN).' });
    }
    entry = {
      id: `bdg_${crypto.randomBytes(5).toString('hex')}`,
      category,
      period,
      allocated,
      notes,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
  } else if (section === 'projects') {
    const name = cleanText(body.name, 100);
    const client = cleanText(body.client, 80) || 'Silabs Internal';
    const owner = cleanText(body.owner, 80) || user.displayName || user.username;
    const deadline = /^\d{4}-\d{2}-\d{2}$/.test(String(body.deadline || '')) ? body.deadline : new Date().toISOString().slice(0, 10);
    const progress = Math.min(100, Math.max(0, Math.round(Number(body.progress || 0))));
    const status = ['Planning', 'Active', 'Review', 'Completed'].includes(body.status) ? body.status : 'Planning';
    const milestone = cleanMultiline(body.milestone, 240);
    if (name.length < 2) {
      return res.status(400).json({ error: 'Provide a project name.' });
    }
    entry = { id: `prj_${crypto.randomBytes(5).toString('hex')}`, name, client, owner, deadline, progress, status, milestone };
  } else if (section === 'hr') {
    const name = cleanText(body.name, 80);
    const roleTitle = cleanText(body.roleTitle, 80);
    const department = cleanText(body.department, 60) || 'Operations';
    const employmentType = ['Full-time', 'Contract', 'Intern'].includes(body.employmentType) ? body.employmentType : 'Full-time';
    const status = ['Active', 'Onboarding', 'On Leave', 'Remote'].includes(body.status) ? body.status : 'Active';
    const notes = cleanMultiline(body.notes, 240);
    if (name.length < 2 || roleTitle.length < 2) {
      return res.status(400).json({ error: 'Provide staff full name and role title.' });
    }
    entry = { id: `hr_${crypto.randomBytes(5).toString('hex')}`, name, roleTitle, department, employmentType, status, notes };
  } else if (section === 'operations') {
    const title = cleanText(body.title, 100);
    const area = cleanText(body.area, 60) || 'SOP Execution';
    const owner = cleanText(body.owner, 80) || user.displayName || user.username;
    const priority = ['High', 'Medium', 'Low'].includes(body.priority) ? body.priority : 'Medium';
    const status = ['Open', 'In Progress', 'Blocked', 'Done'].includes(body.status) ? body.status : 'Open';
    const notes = cleanMultiline(body.notes, 240);
    if (title.length < 2) {
      return res.status(400).json({ error: 'Provide an operational task or SOP title.' });
    }
    entry = { id: `ops_${crypto.randomBytes(5).toString('hex')}`, title, area, owner, priority, status, notes };
  } else if (section === 'security') {
    const title = cleanText(body.title, 100);
    const kind = ['Security Audit', 'Incident', 'Compliance', 'Communications'].includes(body.kind) ? body.kind : 'Security Audit';
    const severity = ['Low', 'Medium', 'High', 'Critical'].includes(body.severity) ? body.severity : 'Medium';
    const status = ['Open', 'Mitigated', 'Closed'].includes(body.status) ? body.status : 'Open';
    const owner = cleanText(body.owner, 80) || user.displayName || user.username;
    const notes = cleanMultiline(body.notes, 240);
    if (title.length < 2) {
      return res.status(400).json({ error: 'Provide a security or communications item title.' });
    }
    entry = { id: `sec_${crypto.randomBytes(5).toString('hex')}`, title, kind, severity, status, owner, notes };
  } else if (section === 'marketing') {
    const prospect = cleanText(body.prospect, 100);
    const channel = cleanText(body.channel, 40) || 'WhatsApp';
    const dealValue = Math.max(0, Math.round(Number(body.dealValue || 0)));
    const stage = ['Discovery', 'Proposal', 'Negotiation', 'Won', 'Lost'].includes(body.stage) ? body.stage : 'Discovery';
    const followUp = /^\d{4}-\d{2}-\d{2}$/.test(String(body.followUp || '')) ? body.followUp : new Date().toISOString().slice(0, 10);
    const notes = cleanMultiline(body.notes, 240);
    if (prospect.length < 2) {
      return res.status(400).json({ error: 'Provide a prospect or campaign name.' });
    }
    entry = { id: `mkt_${crypto.randomBytes(5).toString('hex')}`, prospect, channel, dealValue, stage, followUp, notes };
  } else if (section === 'executive') {
    const title = cleanText(body.title, 100);
    const stream = cleanText(body.stream, 50) || 'Architecture & R&D';
    const targetQuarter = cleanText(body.targetQuarter, 24) || 'Q1 2027';
    const status = ['Planning', 'Active', 'Completed'].includes(body.status) ? body.status : 'Planning';
    const notes = cleanMultiline(body.notes, 240);
    if (title.length < 2) {
      return res.status(400).json({ error: 'Provide an executive or R&D initiative title.' });
    }
    entry = { id: `exec_${crypto.randomBytes(5).toString('hex')}`, title, stream, targetQuarter, status, notes };
  }

  ws[section] = [entry, ...(ws[section] || [])].slice(0, 120);
  saveWorkspace(ws);
  logAudit(user, `${section.toUpperCase()}_ADD`, entry.title || entry.name || entry.category || entry.prospect || entry.id);
  return res.status(201).json({ entry });
});

app.patch('/api/portal/workspace/:section/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const section = cleanText(req.params.section, 24).toLowerCase();
  const targetId = cleanText(req.params.id, 40);
  const wsKey = WORKSPACE_SECTION_TO_KEY[section];
  if (!wsKey) {
    return res.status(404).json({ error: 'Unknown workspace tool section.' });
  }
  if (!canEditWorkspace(user, wsKey)) {
    return res.status(403).json({ error: 'You do not have write permission for this role workspace.' });
  }

  const ws = readWorkspace();
  const list = Array.isArray(ws[section]) ? ws[section] : [];
  const idx = list.findIndex((item) => item.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Record not found.' });
  }

  const WORKSPACE_STATUS_ALLOW = {
    finance: ['Pending', 'Approved', 'Paid'],
    projects: ['Planning', 'Active', 'Review', 'Completed'],
    hr: ['Active', 'Onboarding', 'On Leave', 'Remote'],
    operations: ['Open', 'In Progress', 'Blocked', 'Done'],
    security: ['Open', 'Mitigated', 'Closed'],
    executive: ['Planning', 'Active', 'Completed'],
  };
  const item = { ...list[idx] };
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.status === 'string' && WORKSPACE_STATUS_ALLOW[section]) {
    if (!WORKSPACE_STATUS_ALLOW[section].includes(body.status)) {
      return res.status(400).json({ error: 'Invalid status value for this workspace section.' });
    }
    item.status = body.status;
  }
  if (section === 'marketing' && typeof body.stage === 'string') {
    if (!['Discovery', 'Proposal', 'Negotiation', 'Won', 'Lost'].includes(body.stage)) {
      return res.status(400).json({ error: 'Invalid pipeline stage.' });
    }
    item.stage = body.stage;
  }
  if (section === 'projects' && body.progress !== undefined) {
    item.progress = Math.round(safeFiniteNumber(body.progress, 0, 100, item.progress || 0));
  }
  if (section === 'budgets') {
    if (body.allocated !== undefined) {
      const nextAlloc = safePositiveInt(body.allocated);
      if (nextAlloc <= 0) {
        return res.status(400).json({ error: 'Budget limit must be greater than zero.' });
      }
      item.allocated = nextAlloc;
    }
    if (typeof body.period === 'string' && ['Monthly', 'Quarterly', 'Annual'].includes(body.period)) {
      item.period = body.period;
    }
    if (typeof body.notes === 'string') {
      item.notes = cleanMultiline(body.notes, 240);
    }
    item.updatedAt = new Date().toISOString().slice(0, 10);
  }
  list[idx] = item;
  ws[section] = list;
  saveWorkspace(ws);
  logAudit(user, `${section.toUpperCase()}_UPDATE`, item.title || item.name || item.category || item.prospect || targetId);
  return res.json({ entry: item });
});

app.delete('/api/portal/workspace/:section/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const section = cleanText(req.params.section, 24).toLowerCase();
  const targetId = cleanText(req.params.id, 40);
  const wsKey = WORKSPACE_SECTION_TO_KEY[section];
  if (!wsKey) {
    return res.status(404).json({ error: 'Unknown workspace tool section.' });
  }
  if (!canEditWorkspace(user, wsKey)) {
    return res.status(403).json({ error: 'You do not have write permission for this role workspace.' });
  }

  const ws = readWorkspace();
  const prev = Array.isArray(ws[section]) ? ws[section] : [];
  ws[section] = prev.filter((item) => item.id !== targetId);
  saveWorkspace(ws);
  logAudit(user, `${section.toUpperCase()}_DELETE`, targetId);
  return res.json({ ok: true });
});

app.get('/api/portal/admin/backup', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin') {
    return res.status(403).json({ error: 'Administrator permission required.' });
  }
  logAudit(user, 'ADMIN_BACKUP_EXPORT', 'Workspace snapshot downloaded');
  const snapshot = {
    exportedAt: new Date().toISOString(),
    domain: 'https://silabs.com.ng',
    users: readUsers().map(sanitizePublicUser),
    notices: readNotices(),
    apks: buildPublicApksPayload(),
    workspace: readWorkspace(),
    analytics: readJsonFile('analytics.json', defaultAnalytics()),
    audit: readAudit(),
  };
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `attachment; filename="silabs-workspace-backup-${new Date().toISOString().slice(0, 10)}.json"`);
  return res.json(snapshot);
});

function isSafeProductUrl(url) {
  const raw = String(url || '').trim();
  if (!raw) { return false; }
  if (raw.startsWith('/#') || raw.startsWith('/portal/download.php?app=')) {
    return true;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function buildProductSharesResponse(includeStats = true) {
  const ws = readWorkspace();
  const baseList = Array.isArray(ws.productShares) ? ws.productShares : workspaceDefaults().productShares;
  const apks = buildPublicApksPayload();
  const analytics = includeStats ? readJsonFile('analytics.json', defaultAnalytics()) : null;

  const list = baseList.map((item) => ({
    ...item,
    shareEnabled: item.shareEnabled !== false,
    shareUrl: `https://silabs.com.ng/#product-${item.slug}`,
  }));

  const seenSlugs = new Set(list.map((p) => String(p.slug || '').toLowerCase()));
  for (const customApk of apks.customApps || []) {
    const slug = String(customApk.id || '').toLowerCase();
    if (!slug || seenSlugs.has(slug)) {
      continue;
    }
    seenSlugs.add(slug);
    list.push({
      id: `prs_${slug}`,
      slug,
      name: customApk.name || slug,
      category: customApk.category || 'Mobile Application · Android',
      targetUrl: customApk.directDownloadUrl || `https://silabs.com.ng/#product-${slug}`,
      sharePitch: customApk.description || 'Android application published by Silabs And Co Technologies Ltd.',
      shareEnabled: true,
      isBuiltin: false,
      fromApk: true,
      shareUrl: customApk.shareUrl || `https://silabs.com.ng/#product-${slug}`,
      updatedBy: 'APK Release',
      updatedAt: String(customApk.updatedAt || '').slice(0, 10),
    });
  }

  if (!includeStats) {
    return list;
  }

  const sharesMap = (analytics && analytics.productShares) || {};
  const clicksMap = (analytics && analytics.productClicks) || {};
  const combinedMap = (analytics && analytics.products) || {};

  return list.map((item) => {
    const label = item.name;
    const shareCount = Number(sharesMap[label] || 0);
    const clickCount = Number(clicksMap[label] || 0);
    const legacyTotal = Number(combinedMap[label] || 0);
    const trackedTotal = Math.max(legacyTotal, shareCount + clickCount);
    return {
      ...item,
      shareCount,
      clickCount,
      trackedTotal,
    };
  });
}

app.get(['/portal/product-shares.php', '/api/portal/product-shares/public'], (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const items = buildProductSharesResponse(false).map((p) => ({
    id: p.id,
    slug: p.slug,
    name: p.name,
    category: p.category,
    shareEnabled: p.shareEnabled !== false,
    sharePitch: p.sharePitch || '',
    shareUrl: p.shareUrl,
    targetUrl: p.targetUrl,
    isBuiltin: Boolean(p.isBuiltin),
  }));
  return res.json({ products: items });
});

app.get('/api/portal/product-shares', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  return res.json({ products: buildProductSharesResponse(true) });
});

app.post('/api/portal/product-shares', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const name = cleanText(body.name, 80);
  const rawSlug = slugifyAppId(body.slug || name);
  const category = cleanText(body.category, 50) || 'Digital Product';
  const targetUrl = cleanText(body.targetUrl, 240);
  const sharePitch = cleanMultiline(body.sharePitch, 200);
  const shareEnabled = body.shareEnabled !== false;

  if (name.length < 2) {
    return res.status(400).json({ error: 'Provide a product name (at least 2 characters).' });
  }
  if (!APP_SLUG_RE.test(rawSlug)) {
    return res.status(400).json({ error: 'Provide a valid URL slug (letters, numbers, hyphens).' });
  }
  if (!isSafeProductUrl(targetUrl)) {
    return res.status(400).json({ error: 'Provide a valid https:// or http:// target URL.' });
  }

  const ws = readWorkspace();
  const list = Array.isArray(ws.productShares) ? ws.productShares : [];
  if (list.some((p) => String(p.slug || '').toLowerCase() === rawSlug)) {
    return res.status(409).json({ error: 'A share link with that product slug already exists.' });
  }

  const entry = {
    id: `prs_${crypto.randomBytes(5).toString('hex')}`,
    slug: rawSlug,
    name,
    category,
    targetUrl,
    sharePitch,
    shareEnabled,
    isBuiltin: false,
    updatedBy: user.displayName || user.username,
    updatedAt: new Date().toISOString().slice(0, 10),
  };
  ws.productShares = [entry, ...list].slice(0, 100);
  saveWorkspace(ws);
  logAudit(user, 'PRODUCT_SHARE_ADD', `${name} (#product-${rawSlug})`);
  return res.status(201).json({ product: { ...entry, shareUrl: `https://silabs.com.ng/#product-${rawSlug}` } });
});

app.patch('/api/portal/product-shares/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const ws = readWorkspace();
  const list = Array.isArray(ws.productShares) ? ws.productShares : [];
  const idx = list.findIndex((p) => p.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Product share entry not found.' });
  }

  const item = { ...list[idx] };
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.shareEnabled === 'boolean') {
    item.shareEnabled = body.shareEnabled;
  }
  if (typeof body.sharePitch === 'string') {
    item.sharePitch = cleanMultiline(body.sharePitch, 200);
  }
  if (typeof body.targetUrl === 'string' && body.targetUrl.trim() !== '') {
    if (!isSafeProductUrl(body.targetUrl)) {
      return res.status(400).json({ error: 'Target URL must use http:// or https://.' });
    }
    item.targetUrl = cleanText(body.targetUrl, 240);
  }
  if (!item.isBuiltin) {
    if (typeof body.name === 'string' && body.name.trim().length >= 2) {
      item.name = cleanText(body.name, 80);
    }
    if (typeof body.category === 'string' && body.category.trim().length >= 2) {
      item.category = cleanText(body.category, 50);
    }
  }
  item.updatedBy = user.displayName || user.username;
  item.updatedAt = new Date().toISOString().slice(0, 10);
  list[idx] = item;
  ws.productShares = list;
  saveWorkspace(ws);
  logAudit(user, 'PRODUCT_SHARE_UPDATE', `${item.name} (${item.shareEnabled ? 'Active' : 'Paused'})`);
  return res.json({ product: { ...item, shareUrl: `https://silabs.com.ng/#product-${item.slug}` } });
});

app.delete('/api/portal/product-shares/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const ws = readWorkspace();
  const list = Array.isArray(ws.productShares) ? ws.productShares : [];
  const found = list.find((p) => p.id === targetId);
  if (!found) {
    return res.status(404).json({ error: 'Product share entry not found.' });
  }
  if (found.isBuiltin) {
    return res.status(400).json({ error: 'Built-in Silabs products cannot be deleted. Pause sharing instead.' });
  }
  ws.productShares = list.filter((p) => p.id !== targetId);
  saveWorkspace(ws);
  logAudit(user, 'PRODUCT_SHARE_DELETE', found.name || targetId);
  return res.json({ ok: true });
});

app.get('/api/portal/customers', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const ws = readWorkspace();
  const customers = Array.isArray(ws.customers) ? ws.customers : [];
  return res.json({ customers });
});

app.post('/api/portal/customers', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const name = cleanText(body.name, 100);
  const contactName = cleanText(body.contactName, 80);
  const email = cleanText(body.email, 100);
  const phone = cleanText(body.phone, 40);
  const product = cleanText(body.product, 60) || 'Custom Software';
  const status = ['Active', 'Onboarding', 'Lead', 'Inactive'].includes(body.status) ? body.status : 'Active';
  const ownerRole = ['admin', 'ceo', 'coo', 'cfo', 'ciso', 'cpo', 'cmo', 'chro'].includes(body.ownerRole) ? body.ownerRole : (user.workspaceRole || 'cmo');
  const accountValue = Math.max(0, Math.round(Number(body.accountValue || 0)));
  const notes = cleanMultiline(body.notes, 300);

  if (name.length < 2) {
    return res.status(400).json({ error: 'Provide a customer or organization name (at least 2 characters).' });
  }
  if (email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Provide a valid email address or leave email blank.' });
  }

  const today = new Date().toISOString().slice(0, 10);
  const entry = {
    id: `cus_${crypto.randomBytes(5).toString('hex')}`,
    name,
    contactName,
    email,
    phone,
    product,
    status,
    ownerRole,
    accountValue,
    notes,
    createdAt: today,
    updatedAt: today,
  };
  const ws = readWorkspace();
  ws.customers = [entry, ...(Array.isArray(ws.customers) ? ws.customers : [])].slice(0, 200);
  saveWorkspace(ws);
  logAudit(user, 'CUSTOMER_ADD', `${name} (${product})`);
  return res.status(201).json({ customer: entry });
});

app.patch('/api/portal/customers/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const ws = readWorkspace();
  const list = Array.isArray(ws.customers) ? ws.customers : [];
  const idx = list.findIndex((c) => c.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Customer not found.' });
  }
  const item = { ...list[idx] };
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.status === 'string' && ['Active', 'Onboarding', 'Lead', 'Inactive'].includes(body.status)) {
    item.status = body.status;
  }
  if (typeof body.ownerRole === 'string' && ['admin', 'ceo', 'coo', 'cfo', 'ciso', 'cpo', 'cmo', 'chro'].includes(body.ownerRole)) {
    item.ownerRole = body.ownerRole;
  }
  if (body.accountValue !== undefined) {
    item.accountValue = Math.max(0, Math.round(Number(body.accountValue || 0)));
  }
  if (typeof body.notes === 'string') {
    item.notes = cleanMultiline(body.notes, 300);
  }
  item.updatedAt = new Date().toISOString().slice(0, 10);
  list[idx] = item;
  ws.customers = list;
  saveWorkspace(ws);
  logAudit(user, 'CUSTOMER_UPDATE', `${item.name} (${item.status})`);
  return res.json({ customer: item });
});

app.delete('/api/portal/customers/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const ws = readWorkspace();
  const prev = Array.isArray(ws.customers) ? ws.customers : [];
  const found = prev.find((c) => c.id === targetId);
  ws.customers = prev.filter((c) => c.id !== targetId);
  saveWorkspace(ws);
  logAudit(user, 'CUSTOMER_DELETE', (found && found.name) || targetId);
  return res.json({ ok: true });
});

const INTER_ROLE_KEYS = new Set(['admin', 'ceo', 'coo', 'cfo', 'ciso', 'cpo', 'cmo', 'chro']);
const REQUEST_STATUSES = new Set(['Open', 'In Review', 'Approved', 'Completed', 'Declined']);

app.get('/api/portal/requests', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const ws = readWorkspace();
  const requests = Array.isArray(ws.requests) ? ws.requests : [];
  const customers = Array.isArray(ws.customers) ? ws.customers : [];
  return res.json({ requests, customerNames: customers.map((c) => c.name).filter(Boolean) });
});

app.post('/api/portal/requests', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const title = cleanText(body.title, 120);
  const toRole = cleanText(String(body.toRole || '').toLowerCase(), 20);
  const category = cleanText(body.category, 50) || 'Operations & Vendor';
  const priority = ['Urgent', 'High', 'Normal', 'Low'].includes(body.priority) ? body.priority : 'Normal';
  const customerName = cleanText(body.customerName, 100);
  const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.dueDate || '')) ? body.dueDate : '';
  const description = cleanMultiline(body.description, 400);

  if (title.length < 3) {
    return res.status(400).json({ error: 'Provide a request summary title (at least 3 characters).' });
  }
  if (!INTER_ROLE_KEYS.has(toRole)) {
    return res.status(400).json({ error: 'Select a valid target role.' });
  }

  const fromRole = user.workspaceRole || (user.role === 'admin' ? 'admin' : 'general');
  const today = new Date().toISOString().slice(0, 10);
  const entry = {
    id: `req_${crypto.randomBytes(5).toString('hex')}`,
    title,
    fromRole,
    fromUser: user.displayName || user.username,
    fromUserId: user.id,
    toRole,
    category,
    priority,
    customerName,
    dueDate,
    description,
    status: 'Open',
    resolutionNote: '',
    respondedBy: '',
    createdAt: today,
    updatedAt: today,
  };
  const ws = readWorkspace();
  ws.requests = [entry, ...(Array.isArray(ws.requests) ? ws.requests : [])].slice(0, 200);
  saveWorkspace(ws);
  logAudit(user, 'ROLE_REQUEST_ADD', `${fromRole.toUpperCase()} -> ${toRole.toUpperCase()}: ${title}`);
  return res.status(201).json({ request: entry });
});

app.patch('/api/portal/requests/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role === 'viewer') {
    return res.status(403).json({ error: 'Viewer accounts cannot update portal requests.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const ws = readWorkspace();
  const list = Array.isArray(ws.requests) ? ws.requests : [];
  const idx = list.findIndex((r) => r.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Portal request not found.' });
  }

  const item = { ...list[idx] };
  const wsRole = user.workspaceRole || (user.role === 'admin' ? 'admin' : 'general');
  const canRespond = user.role === 'admin'
    || wsRole === 'ceo'
    || wsRole === item.toRole
    || wsRole === item.fromRole
    || user.id === item.fromUserId;
  if (!canRespond) {
    return res.status(403).json({ error: 'Only administrators, leadership, or involved roles can update this request.' });
  }

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.status === 'string' && REQUEST_STATUSES.has(body.status)) {
    item.status = body.status;
  }
  if (typeof body.resolutionNote === 'string') {
    item.resolutionNote = cleanMultiline(body.resolutionNote, 300);
  }
  item.respondedBy = user.displayName || user.username;
  item.updatedAt = new Date().toISOString().slice(0, 10);
  list[idx] = item;
  ws.requests = list;
  saveWorkspace(ws);
  logAudit(user, 'ROLE_REQUEST_UPDATE', `${item.title} -> ${item.status}`);
  return res.json({ request: item });
});

app.delete('/api/portal/requests/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role === 'viewer') {
    return res.status(403).json({ error: 'Viewer accounts cannot delete portal requests.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const ws = readWorkspace();
  const list = Array.isArray(ws.requests) ? ws.requests : [];
  const found = list.find((r) => r.id === targetId);
  if (!found) {
    return res.status(404).json({ error: 'Portal request not found.' });
  }
  const wsRole = user.workspaceRole || (user.role === 'admin' ? 'admin' : 'general');
  const canDelete = user.role === 'admin' || found.fromUserId === user.id || wsRole === found.fromRole;
  if (!canDelete) {
    return res.status(403).json({ error: 'Only an administrator or the requesting role can remove this request.' });
  }
  ws.requests = list.filter((r) => r.id !== targetId);
  saveWorkspace(ws);
  logAudit(user, 'ROLE_REQUEST_DELETE', found.title || targetId);
  return res.json({ ok: true });
});

function parseBudgetToValue(raw) {
  const str = String(raw || '');
  const nums = str.match(/\d[\d,]*/g);
  if (!nums || !nums.length) { return 0; }
  const first = Number(nums[0].replace(/,/g, ''));
  return Number.isFinite(first) && first > 0 ? Math.round(first) : 0;
}

app.post(['/portal/enquiry.php', '/api/portal/enquiries'], (req, res) => {
  const ip = req.ip || 'unknown';
  if (isEnquiryRateLimited(ip)) {
    return res.status(429).json({ error: 'Too many enquiries submitted recently. Please try again shortly.' });
  }
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'Invalid payload.' }); }
  }
  if (!body || typeof body !== 'object') {
    return res.status(400).json({ error: 'Invalid payload.' });
  }
  const name = cleanText(body.name, 80);
  const email = cleanText(body.email, 100);
  const service = cleanText(body.service, 60) || 'Other enquiry';
  const stage = cleanText(body.stage, 60) || 'Not specified';
  const budget = cleanText(body.budget, 60) || 'Prefer to discuss';
  const message = cleanMultiline(body.message, 500);
  const channel = body.channel === 'email' ? 'email' : 'whatsapp';

  if (name.length < 2 || message.length < 5) {
    return res.status(400).json({ error: 'Provide your name and project details.' });
  }
  if (email !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'Provide a valid email address.' });
  }

  const ws = readWorkspace();
  const customers = Array.isArray(ws.customers) ? ws.customers : [];
  const nowIso = new Date().toISOString();
  const today = nowIso.slice(0, 10);

  // Guard against duplicate rapid retries for same lead
  const dup = customers.find((c) => c.source === `website_${channel}`
    && c.contactName === name
    && c.product === service
    && c.sourceEnquiry
    && c.sourceEnquiry.message === message
    && (Date.now() - Date.parse(c.sourceEnquiry.receivedAt || '')) < 120000);
  if (dup) {
    return res.status(200).json({ ok: true, id: dup.id, duplicate: true });
  }

  const lead = {
    id: `cus_${crypto.randomBytes(5).toString('hex')}`,
    name,
    contactName: name,
    email,
    phone: '',
    product: service,
    status: 'Lead',
    ownerRole: 'cmo',
    accountValue: parseBudgetToValue(budget),
    notes: `${channel === 'email' ? 'Email' : 'WhatsApp'} enquiry (${stage} · ${budget}): ${message.slice(0, 220)}`,
    source: `website_${channel}`,
    sourceEnquiry: {
      stage,
      budget,
      channel,
      message,
      receivedAt: nowIso,
    },
    createdAt: today,
    updatedAt: today,
  };

  ws.customers = [lead, ...customers].slice(0, 200);
  saveWorkspace(ws);
  logAudit({ displayName: 'Website Visitor', workspaceRole: 'public' }, 'ENQUIRY_LEAD_CAPTURED', `${name} (${service} via ${channel})`);
  return res.status(201).json({ ok: true, id: lead.id });
});

app.post('/api/portal/customers/:id/handoff', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  if (user.role !== 'admin' && user.role !== 'editor') {
    return res.status(403).json({ error: 'Editor or Administrator permission required.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const ws = readWorkspace();
  const customers = Array.isArray(ws.customers) ? ws.customers : [];
  const idx = customers.findIndex((c) => c.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Customer not found.' });
  }
  const customer = customers[idx];
  const today = new Date().toISOString().slice(0, 10);
  const deadline = new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10);
  const projectName = cleanText(req.body?.projectName, 100) || `${customer.name} — ${customer.product || 'Delivery'}`.slice(0, 100);
  const project = {
    id: `prj_${crypto.randomBytes(5).toString('hex')}`,
    name: projectName,
    client: customer.name,
    customerId: customer.id,
    owner: user.displayName || user.username,
    deadline,
    progress: 10,
    status: 'Planning',
    milestone: `Kickoff initiated from customer record (${customer.product || 'Custom Software'})`,
  };
  ws.projects = [project, ...(Array.isArray(ws.projects) ? ws.projects : [])].slice(0, 120);
  if (customer.status === 'Lead') {
    customers[idx] = { ...customer, status: 'Onboarding', updatedAt: today };
    ws.customers = customers;
  }
  saveWorkspace(ws);
  logAudit(user, 'CUSTOMER_HANDOFF_PROJECT', `${customer.name} -> ${projectName}`);
  return res.status(201).json({ project, customer: customers[idx] });
});

function hasDocReadAccess(user) {
  if (!user) { return false; }
  const wsRole = user.workspaceRole || (user.role === 'admin' ? 'admin' : 'general');
  return user.role === 'admin' || ['cfo', 'ceo', 'cmo', 'coo'].includes(wsRole);
}

function hasDocWriteAccess(user) {
  if (!user || user.role === 'viewer') { return false; }
  const wsRole = user.workspaceRole || (user.role === 'admin' ? 'admin' : 'general');
  return user.role === 'admin' || ['cfo', 'ceo', 'cmo'].includes(wsRole);
}

function formatDocNumber(type, seq) {
  const year = new Date().getUTCFullYear();
  const prefix = type === 'invoice' ? 'INV' : (type === 'receipt' ? 'RCP' : 'QT');
  return `${prefix}-${year}-${String(Math.max(1, Number(seq) || 1)).padStart(3, '0')}`;
}

function computeDocumentTotals(rawItems, vatEnabled, vatRate) {
  const items = (Array.isArray(rawItems) ? rawItems : [])
    .slice(0, 30)
    .map((it) => {
      const description = cleanText(it?.description, 140);
      const qty = safeFiniteNumber(it?.qty, 0.01, 10000, 1);
      const unitPrice = safePositiveInt(it?.unitPrice);
      return { description, qty: Math.round(qty * 100) / 100, unitPrice };
    })
    .filter((it) => it.description.length > 0 && it.unitPrice > 0);
  const subtotal = Math.round(items.reduce((acc, it) => acc + it.qty * it.unitPrice, 0));
  const rate = vatEnabled ? safeFiniteNumber(vatRate, 0, 50, 7.5) : 0;
  const vatAmount = vatEnabled ? Math.round(subtotal * (rate / 100)) : 0;
  return { items, subtotal, vatAmount, total: subtotal + vatAmount, vatRate: rate };
}

app.get('/api/portal/billing-settings', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) { return res.status(401).json({ error: 'Unauthorized' }); }
  if (!hasDocReadAccess(user)) { return res.status(403).json({ error: 'Billing access required.' }); }
  const ws = readWorkspace();
  return res.json({ billingSettings: ws.billingSettings });
});

app.put('/api/portal/billing-settings', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) { return res.status(401).json({ error: 'Unauthorized' }); }
  const wsRole = user.workspaceRole || (user.role === 'admin' ? 'admin' : 'general');
  if (user.role === 'viewer' || !(user.role === 'admin' || wsRole === 'cfo' || wsRole === 'ceo')) {
    return res.status(403).json({ error: 'Administrator, CFO, or CEO permission required.' });
  }
  const ws = readWorkspace();
  const prev = ws.billingSettings || workspaceDefaults().billingSettings;
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const next = {
    ...prev,
    companyName: cleanText(body.companyName, 100) || prev.companyName,
    tagline: cleanText(body.tagline, 80),
    domain: isSafeProductUrl(body.domain) ? cleanText(body.domain, 120) : prev.domain,
    email: cleanText(body.email, 100),
    phone: cleanText(body.phone, 40),
    address: cleanMultiline(body.address, 180),
    bankName: cleanText(body.bankName, 80),
    accountName: cleanText(body.accountName, 100),
    accountNumber: cleanText(body.accountNumber, 30),
    sortCode: cleanText(body.sortCode, 30),
    tin: cleanText(body.tin, 40),
    vatRate: safeFiniteNumber(body.vatRate !== undefined ? body.vatRate : prev.vatRate, 0, 50, Number(prev.vatRate) || 7.5),
    paymentNote: cleanMultiline(body.paymentNote, 240),
  };
  ws.billingSettings = next;
  saveWorkspace(ws);
  logAudit(user, 'BILLING_SETTINGS_UPDATE', `${next.companyName} (${next.bankName || 'bank updated'})`);
  return res.json({ billingSettings: next });
});

app.get('/api/portal/documents', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) { return res.status(401).json({ error: 'Unauthorized' }); }
  if (!hasDocReadAccess(user)) { return res.status(403).json({ error: 'Financial document access required.' }); }
  const ws = readWorkspace();
  return res.json({
    documents: Array.isArray(ws.documents) ? ws.documents : [],
    billingSettings: ws.billingSettings || workspaceDefaults().billingSettings,
    customers: (Array.isArray(ws.customers) ? ws.customers : []).map((c) => ({
      id: c.id,
      name: c.name,
      contactName: c.contactName || '',
      email: c.email || '',
      phone: c.phone || '',
      product: c.product || '',
      accountValue: Number(c.accountValue || 0),
    })),
  });
});

app.post('/api/portal/documents', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) { return res.status(401).json({ error: 'Unauthorized' }); }
  if (!hasDocWriteAccess(user)) {
    return res.status(403).json({ error: 'You do not have permission to create financial documents.' });
  }
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const type = ['quote', 'invoice', 'receipt'].includes(body.type) ? body.type : 'quote';
  const customerName = cleanText(body.customerName, 100);
  if (customerName.length < 2) {
    return res.status(400).json({ error: 'Provide a customer or client name.' });
  }
  const ws = readWorkspace();
  const bs = ws.billingSettings || workspaceDefaults().billingSettings;
  const vatEnabled = body.vatEnabled !== false;
  const calc = computeDocumentTotals(body.items, vatEnabled, body.vatRate !== undefined ? body.vatRate : bs.vatRate);
  if (!calc.items.length || calc.subtotal <= 0) {
    return res.status(400).json({ error: 'Add at least one line item with a description and positive unit price.' });
  }

  const seqKey = type === 'invoice' ? 'nextInvoiceSeq' : (type === 'receipt' ? 'nextReceiptSeq' : 'nextQuoteSeq');
  const currentSeq = Number(bs[seqKey] || 1);
  const docNumber = formatDocNumber(type, currentSeq);
  bs[seqKey] = currentSeq + 1;
  ws.billingSettings = bs;

  const today = new Date().toISOString().slice(0, 10);
  const defaultStatus = type === 'receipt' ? 'Paid' : (['Draft', 'Sent', 'Accepted', 'Paid', 'Void'].includes(body.status) ? body.status : 'Draft');
  const doc = {
    id: `doc_${crypto.randomBytes(5).toString('hex')}`,
    type,
    docNumber,
    status: defaultStatus,
    customerId: cleanText(body.customerId, 40),
    customerName,
    customerContact: cleanText(body.customerContact, 80),
    customerEmail: cleanText(body.customerEmail, 100),
    customerPhone: cleanText(body.customerPhone, 40),
    issueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.issueDate || '')) ? body.issueDate : today,
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(String(body.dueDate || '')) ? body.dueDate : new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    vatEnabled,
    vatRate: calc.vatRate,
    items: calc.items,
    subtotal: calc.subtotal,
    vatAmount: calc.vatAmount,
    total: calc.total,
    notes: cleanMultiline(body.notes, 360),
    linkedDocId: cleanText(body.linkedDocId, 40),
    createdBy: user.displayName || user.username,
    createdAt: today,
    updatedAt: today,
  };
  ws.documents = [doc, ...(Array.isArray(ws.documents) ? ws.documents : [])].slice(0, 300);
  saveWorkspace(ws);
  logAudit(user, 'DOCUMENT_CREATE', `${docNumber} (${customerName} · ₦${doc.total})`);
  return res.status(201).json({ document: doc, billingSettings: bs });
});

app.patch('/api/portal/documents/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) { return res.status(401).json({ error: 'Unauthorized' }); }
  if (!hasDocWriteAccess(user)) {
    return res.status(403).json({ error: 'You do not have permission to update financial documents.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const ws = readWorkspace();
  const list = Array.isArray(ws.documents) ? ws.documents : [];
  const idx = list.findIndex((d) => d.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Document not found.' });
  }
  const doc = { ...list[idx] };
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  if (typeof body.status === 'string' && ['Draft', 'Sent', 'Accepted', 'Paid', 'Void'].includes(body.status)) {
    doc.status = body.status;
  }
  if (typeof body.notes === 'string') {
    doc.notes = cleanMultiline(body.notes, 360);
  }
  doc.updatedAt = new Date().toISOString().slice(0, 10);
  list[idx] = doc;
  ws.documents = list;
  saveWorkspace(ws);
  logAudit(user, 'DOCUMENT_UPDATE', `${doc.docNumber} -> ${doc.status}`);
  return res.json({ document: doc });
});

app.post('/api/portal/documents/:id/convert', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) { return res.status(401).json({ error: 'Unauthorized' }); }
  if (!hasDocWriteAccess(user)) {
    return res.status(403).json({ error: 'You do not have permission to convert financial documents.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const toType = req.body?.toType === 'receipt' ? 'receipt' : 'invoice';
  const ws = readWorkspace();
  const list = Array.isArray(ws.documents) ? ws.documents : [];
  const idx = list.findIndex((d) => d.id === targetId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Source document not found.' });
  }
  const src = list[idx];
  const bs = ws.billingSettings || workspaceDefaults().billingSettings;
  const seqKey = toType === 'receipt' ? 'nextReceiptSeq' : 'nextInvoiceSeq';
  const currentSeq = Number(bs[seqKey] || 1);
  const docNumber = formatDocNumber(toType, currentSeq);
  bs[seqKey] = currentSeq + 1;
  ws.billingSettings = bs;

  const today = new Date().toISOString().slice(0, 10);
  const converted = {
    ...src,
    id: `doc_${crypto.randomBytes(5).toString('hex')}`,
    type: toType,
    docNumber,
    status: toType === 'receipt' ? 'Paid' : 'Draft',
    issueDate: today,
    dueDate: toType === 'receipt' ? today : new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    linkedDocId: src.id,
    createdBy: user.displayName || user.username,
    createdAt: today,
    updatedAt: today,
  };

  if (toType === 'receipt') {
    list[idx] = { ...src, status: 'Paid', updatedAt: today };
    const finance = Array.isArray(ws.finance) ? ws.finance : [];
    const existsLedger = finance.some((f) => f.reference === docNumber || f.reference === src.docNumber);
    if (!existsLedger) {
      finance.unshift({
        id: `fin_${crypto.randomBytes(5).toString('hex')}`,
        type: 'income',
        title: `${src.customerName} — Payment (${src.docNumber})`,
        category: 'Client Revenue',
        amount: src.total,
        status: 'Paid',
        reference: docNumber,
        date: today,
        notes: `Recorded automatically from receipt ${docNumber} (linked to ${src.docNumber}).`,
        createdBy: user.displayName || user.username,
      });
      ws.finance = finance.slice(0, 120);
    }
  } else {
    list[idx] = { ...src, status: 'Accepted', updatedAt: today };
  }

  ws.documents = [converted, ...list].slice(0, 300);
  saveWorkspace(ws);
  logAudit(user, 'DOCUMENT_CONVERT', `${src.docNumber} -> ${docNumber}`);
  return res.status(201).json({ document: converted, sourceDocument: list[idx] });
});

app.delete('/api/portal/documents/:id', (req, res) => {
  const user = verifyBearerUser(req);
  if (!user) { return res.status(401).json({ error: 'Unauthorized' }); }
  const wsRole = user.workspaceRole || (user.role === 'admin' ? 'admin' : 'general');
  if (user.role === 'viewer' || !(user.role === 'admin' || wsRole === 'cfo' || wsRole === 'ceo')) {
    return res.status(403).json({ error: 'Administrator, CFO, or CEO permission required.' });
  }
  const targetId = cleanText(req.params.id, 40);
  const ws = readWorkspace();
  const prev = Array.isArray(ws.documents) ? ws.documents : [];
  const found = prev.find((d) => d.id === targetId);
  ws.documents = prev.filter((d) => d.id !== targetId);
  saveWorkspace(ws);
  logAudit(user, 'DOCUMENT_DELETE', (found && found.docNumber) || targetId);
  return res.json({ ok: true });
});

app.get('/api/portal/workspace-standards', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const user = verifyBearerUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  const report = evaluateWorkspaceStandards();
  return res.json(report);
});

app.use((req, res, next) => {
  let decodedPath = req.path || '';
  try {
    decodedPath = decodeURIComponent(decodedPath);
  } catch {
    return res.status(400).send('Bad request');
  }
  const lowerPath = decodedPath.toLowerCase();
  const blockedPrefixes = [
    '/node_modules',
    '/tests',
    '/portal/data',
    '/portal/uploads',
    '/portal/src',
    '/portal/workspaces/_template',
    '/portal/workspaces/workspace-standard.json',
    '/portal/workspaces/workspace_standard.md',
    '/portal/workspaces/check-workspaces.mjs',
    '/database',
    '/server.js',
    '/package.json',
    '/package-lock.json',
    '/tsconfig.json',
    '/vercel.json',
    '/vite.config.ts',
    '/bun.lock',
    '/readme.md',
    '/business_audit.md',
    '/repo_description.txt',
    '/.env',
    '/.htaccess',
    '/.git',
    '/.github',
    '/.aistudio',
  ];
  const isInternalWorkspaceFile = lowerPath.startsWith('/portal/workspaces/')
    && (lowerPath.endsWith('/workspace.json') || lowerPath.endsWith('.md') || lowerPath.endsWith('.mjs'));
  const hasBlockedExt = ['.php', '.sql', '.tmp', '.bak', '.log', '.env'].some((ext) => lowerPath.endsWith(ext));
  if (
    hasBlockedExt ||
    isInternalWorkspaceFile ||
    blockedPrefixes.some((prefix) => lowerPath === prefix || lowerPath.startsWith(`${prefix}/`))
  ) {
    return res.status(404).send('Not found');
  }
  next();
});

app.use(express.static(__dirname, {
  dotfiles: 'ignore',
  extensions: ['html'],
}));

app.use(express.static(path.join(__dirname, 'public'), {
  dotfiles: 'ignore',
}));

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Silabs static server listening on http://${HOST}:${PORT}`);
});
