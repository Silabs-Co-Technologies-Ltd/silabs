#!/usr/bin/env node
/**
 * Silabs Workspace — JSON to MySQL Migration Helper (Safe Dry-Run by Default)
 *
 * Usage:
 *   node database/migrate-json-to-sql.mjs            # validate & print row counts
 *   node database/migrate-json-to-sql.mjs --emit-sql # print escaped MySQL INSERT statements
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.resolve(ROOT_DIR, 'portal', 'data');
const emitSql = process.argv.includes('--emit-sql');

function readJson(filename, fallback) {
  const fullPath = path.resolve(DATA_DIR, filename);
  if (!fullPath.startsWith(DATA_DIR + path.sep) || !fs.existsSync(fullPath)) {
    return fallback;
  }
  try {
    return JSON.parse(fs.readFileSync(fullPath, 'utf8'));
  } catch (err) {
    console.error(`Failed to parse ${filename}: ${err.message}`);
    process.exitCode = 1;
    return fallback;
  }
}

function sqlVal(value) {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (typeof value === 'boolean') {
    return value ? '1' : '0';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }
  const escaped = String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\0/g, '\\0')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"');
  return `'${escaped}'`;
}

function sqlDate(value, fallback = '2026-01-01') {
  const s = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? sqlVal(s) : sqlVal(fallback);
}

function sqlDateTime(value) {
  const d = new Date(value || Date.now());
  if (Number.isNaN(d.getTime())) {
    return sqlVal('2026-01-01 00:00:00');
  }
  return sqlVal(d.toISOString().slice(0, 19).replace('T', ' '));
}

function emitInsert(table, cols, rows, extra = '') {
  if (!rows.length) {
    return;
  }
  const colList = cols.map((c) => `\`${c}\``).join(', ');
  for (const row of rows) {
    const vals = row.map((v) => v).join(', ');
    console.log(`INSERT INTO \`${table}\` (${colList}) VALUES (${vals})${extra};`);
  }
}

const usersData = readJson('users.json', { users: [] });
const ws = readJson('workspace.json', {});
const noticesData = readJson('notices.json', { notices: [] });
const apksData = readJson('apks.json', { apps: {} });
const analytics = readJson('analytics.json', { totals: {}, daily: {}, recent: [] });
const auditData = readJson('audit.json', { entries: [] });

const users = Array.isArray(usersData.users) ? usersData.users : [];
const customers = Array.isArray(ws.customers) ? ws.customers : [];
const documents = Array.isArray(ws.documents) ? ws.documents : [];
const finance = Array.isArray(ws.finance) ? ws.finance : [];
const budgets = Array.isArray(ws.budgets) ? ws.budgets : [];
const projects = Array.isArray(ws.projects) ? ws.projects : [];
const hr = Array.isArray(ws.hr) ? ws.hr : [];
const operations = Array.isArray(ws.operations) ? ws.operations : [];
const security = Array.isArray(ws.security) ? ws.security : [];
const marketing = Array.isArray(ws.marketing) ? ws.marketing : [];
const executive = Array.isArray(ws.executive) ? ws.executive : [];
const requests = Array.isArray(ws.requests) ? ws.requests : [];
const productShares = Array.isArray(ws.productShares) ? ws.productShares : [];
const notices = Array.isArray(noticesData.notices) ? noticesData.notices : [];
const audit = Array.isArray(auditData.entries) ? auditData.entries : [];
const apkEntries = Object.entries(apksData.apps || {}).filter(([, v]) => v && typeof v === 'object');
const customerIds = new Set(customers.map((c) => c.id));
const docIds = new Set(documents.map((d) => d.id));
const bs = ws.billingSettings && typeof ws.billingSettings === 'object' ? ws.billingSettings : null;

const summary = {
  users: users.length,
  billing_settings: bs ? 1 : 0,
  customers: customers.length,
  documents: documents.length,
  document_items: documents.reduce((acc, d) => acc + (Array.isArray(d.items) ? d.items.length : 0), 0),
  finance_entries: finance.length,
  budgets: budgets.length,
  projects: projects.length,
  hr_roster: hr.length,
  operations_tasks: operations.length,
  security_register: security.length,
  marketing_pipeline: marketing.length,
  executive_initiatives: executive.length,
  role_requests: requests.length,
  product_shares: productShares.length,
  apks: apkEntries.length,
  notices: notices.length,
  analytics_daily: Object.keys(analytics.daily || {}).length,
  analytics_events: Array.isArray(analytics.recent) ? analytics.recent.length : 0,
  audit_logs: audit.length,
};

if (!emitSql) {
  console.log('Silabs JSON -> MySQL Dry-Run Summary (no files modified):');
  console.log(`Source directory: ${DATA_DIR}`);
  for (const [table, count] of Object.entries(summary)) {
    console.log(`  - ${table}: ${count}`);
  }
  console.log('\nRun with --emit-sql to print escaped MySQL INSERT statements.');
  process.exit(0);
}

console.log('-- Generated by database/migrate-json-to-sql.mjs');
console.log('SET NAMES utf8mb4;');
console.log('START TRANSACTION;');

emitInsert(
  'users',
  ['id', 'username', 'display_name', 'role', 'workspace_role', 'active', 'password_hash', 'created_at'],
  users.map((u) => [
    sqlVal(u.id),
    sqlVal(u.username),
    sqlVal(u.displayName || u.username),
    sqlVal(u.role || 'viewer'),
    sqlVal(u.workspaceRole || 'general'),
    sqlVal(Boolean(u.active)),
    sqlVal(u.passwordHash || ''),
    sqlDateTime(u.createdAt),
  ]),
  ' ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), role = VALUES(role), workspace_role = VALUES(workspace_role), active = VALUES(active)',
);

if (bs) {
  emitInsert(
    'billing_settings',
    ['id', 'company_name', 'tagline', 'domain', 'email', 'phone', 'address', 'bank_name', 'account_name', 'account_number', 'sort_code', 'tin', 'vat_rate', 'payment_note', 'next_quote_seq', 'next_invoice_seq', 'next_receipt_seq'],
    [[
      '1',
      sqlVal(bs.companyName || 'Silabs And Co Technologies Ltd'),
      sqlVal(bs.tagline || ''),
      sqlVal(bs.domain || 'https://silabs.com.ng'),
      sqlVal(bs.email || ''),
      sqlVal(bs.phone || ''),
      sqlVal(bs.address || ''),
      sqlVal(bs.bankName || ''),
      sqlVal(bs.accountName || ''),
      sqlVal(bs.accountNumber || ''),
      sqlVal(bs.sortCode || ''),
      sqlVal(bs.tin || ''),
      sqlVal(Number(bs.vatRate ?? 7.5)),
      sqlVal(bs.paymentNote || ''),
      sqlVal(Math.max(1, Number(bs.nextQuoteSeq || 1))),
      sqlVal(Math.max(1, Number(bs.nextInvoiceSeq || 1))),
      sqlVal(Math.max(1, Number(bs.nextReceiptSeq || 1))),
    ]],
    ' ON DUPLICATE KEY UPDATE company_name = VALUES(company_name), bank_name = VALUES(bank_name), account_name = VALUES(account_name), account_number = VALUES(account_number), vat_rate = VALUES(vat_rate)',
  );
}

emitInsert(
  'customers',
  ['id', 'name', 'contact_name', 'email', 'phone', 'product', 'status', 'owner_role', 'account_value', 'source', 'enquiry_channel', 'notes', 'created_at', 'updated_at'],
  customers.map((c) => [
    sqlVal(c.id),
    sqlVal(c.name),
    sqlVal(c.contactName || ''),
    sqlVal(c.email || ''),
    sqlVal(c.phone || ''),
    sqlVal(c.product || 'Custom Software'),
    sqlVal(c.status || 'Lead'),
    sqlVal(c.ownerRole || 'cmo'),
    sqlVal(Math.max(0, Math.round(Number(c.accountValue || 0)))),
    sqlVal(c.source || 'manual'),
    sqlVal(c.enquiryChannel || ''),
    sqlVal(c.notes || ''),
    sqlDate(c.createdAt),
    sqlDate(c.updatedAt || c.createdAt),
  ]),
  ' ON DUPLICATE KEY UPDATE status = VALUES(status), owner_role = VALUES(owner_role), updated_at = VALUES(updated_at)',
);

emitInsert(
  'documents',
  ['id', 'type', 'doc_number', 'status', 'customer_id', 'customer_name', 'customer_contact', 'customer_email', 'customer_phone', 'issue_date', 'due_date', 'vat_enabled', 'vat_rate', 'subtotal', 'vat_amount', 'total', 'notes', 'linked_doc_id', 'created_by', 'created_at', 'updated_at'],
  documents.map((d) => [
    sqlVal(d.id),
    sqlVal(d.type || 'quote'),
    sqlVal(d.docNumber),
    sqlVal(d.status || 'Draft'),
    d.customerId && customerIds.has(d.customerId) ? sqlVal(d.customerId) : 'NULL',
    sqlVal(d.customerName),
    sqlVal(d.customerContact || ''),
    sqlVal(d.customerEmail || ''),
    sqlVal(d.customerPhone || ''),
    sqlDate(d.issueDate),
    sqlDate(d.dueDate || d.issueDate),
    sqlVal(d.vatEnabled !== false),
    sqlVal(Number(d.vatRate ?? 7.5)),
    sqlVal(Math.max(0, Math.round(Number(d.subtotal || 0)))),
    sqlVal(Math.max(0, Math.round(Number(d.vatAmount || 0)))),
    sqlVal(Math.max(0, Math.round(Number(d.total || 0)))),
    sqlVal(d.notes || ''),
    'NULL',
    sqlVal(d.createdBy || 'System'),
    sqlDate(d.createdAt || d.issueDate),
    sqlDate(d.updatedAt || d.issueDate),
  ]),
  ' ON DUPLICATE KEY UPDATE status = VALUES(status), total = VALUES(total)',
);

for (const d of documents) {
  if (d.linkedDocId && docIds.has(d.linkedDocId)) {
    console.log(`UPDATE \`documents\` SET \`linked_doc_id\` = ${sqlVal(d.linkedDocId)} WHERE \`id\` = ${sqlVal(d.id)};`);
  }
  const items = Array.isArray(d.items) ? d.items : [];
  emitInsert(
    'document_items',
    ['document_id', 'line_order', 'description', 'qty', 'unit_price'],
    items.map((it, idx) => [
      sqlVal(d.id),
      sqlVal(idx),
      sqlVal(it.description || ''),
      sqlVal(Number(it.qty || 1)),
      sqlVal(Math.max(0, Math.round(Number(it.unitPrice || 0)))),
    ]),
  );
}

emitInsert(
  'finance_entries',
  ['id', 'type', 'title', 'category', 'amount', 'status', 'reference', 'entry_date', 'notes', 'created_by'],
  finance.map((f) => [
    sqlVal(f.id),
    sqlVal(f.type === 'income' ? 'income' : 'expense'),
    sqlVal(f.title),
    sqlVal(f.category || 'Operations'),
    sqlVal(Math.max(0, Math.round(Number(f.amount || 0)))),
    sqlVal(f.status || 'Pending'),
    sqlVal(f.reference || ''),
    sqlDate(f.date),
    sqlVal(f.notes || ''),
    sqlVal(f.createdBy || 'System'),
  ]),
  ' ON DUPLICATE KEY UPDATE status = VALUES(status), amount = VALUES(amount)',
);

emitInsert(
  'budgets',
  ['id', 'category', 'period', 'allocated', 'notes', 'updated_at'],
  budgets.map((b) => [
    sqlVal(b.id),
    sqlVal(b.category),
    sqlVal(b.period || 'Monthly'),
    sqlVal(Math.max(0, Math.round(Number(b.allocated || 0)))),
    sqlVal(b.notes || ''),
    sqlDate(b.updatedAt),
  ]),
  ' ON DUPLICATE KEY UPDATE allocated = VALUES(allocated), period = VALUES(period)',
);

emitInsert(
  'projects',
  ['id', 'name', 'client', 'customer_id', 'owner', 'deadline', 'progress', 'status', 'milestone'],
  projects.map((p) => [
    sqlVal(p.id),
    sqlVal(p.name),
    sqlVal(p.client || 'Silabs Internal'),
    p.customerId && customerIds.has(p.customerId) ? sqlVal(p.customerId) : 'NULL',
    sqlVal(p.owner || ''),
    sqlDate(p.deadline),
    sqlVal(Math.min(100, Math.max(0, Math.round(Number(p.progress || 0))))),
    sqlVal(p.status || 'Planning'),
    sqlVal(p.milestone || ''),
  ]),
  ' ON DUPLICATE KEY UPDATE progress = VALUES(progress), status = VALUES(status)',
);

emitInsert(
  'hr_roster',
  ['id', 'name', 'role_title', 'department', 'employment_type', 'status', 'notes'],
  hr.map((h) => [sqlVal(h.id), sqlVal(h.name), sqlVal(h.roleTitle || ''), sqlVal(h.department || 'Operations'), sqlVal(h.employmentType || 'Full-time'), sqlVal(h.status || 'Active'), sqlVal(h.notes || '')]),
  ' ON DUPLICATE KEY UPDATE status = VALUES(status)',
);

emitInsert(
  'operations_tasks',
  ['id', 'title', 'area', 'owner', 'priority', 'status', 'notes'],
  operations.map((o) => [sqlVal(o.id), sqlVal(o.title), sqlVal(o.area || 'SOP Execution'), sqlVal(o.owner || ''), sqlVal(o.priority || 'Medium'), sqlVal(o.status || 'Open'), sqlVal(o.notes || '')]),
  ' ON DUPLICATE KEY UPDATE status = VALUES(status)',
);

emitInsert(
  'security_register',
  ['id', 'title', 'kind', 'severity', 'status', 'owner', 'notes'],
  security.map((s) => [sqlVal(s.id), sqlVal(s.title), sqlVal(s.kind || 'Security Audit'), sqlVal(s.severity || 'Medium'), sqlVal(s.status || 'Open'), sqlVal(s.owner || ''), sqlVal(s.notes || '')]),
  ' ON DUPLICATE KEY UPDATE status = VALUES(status)',
);

emitInsert(
  'marketing_pipeline',
  ['id', 'prospect', 'channel', 'deal_value', 'stage', 'follow_up', 'notes'],
  marketing.map((m) => [sqlVal(m.id), sqlVal(m.prospect), sqlVal(m.channel || 'WhatsApp'), sqlVal(Math.max(0, Math.round(Number(m.dealValue || 0)))), sqlVal(m.stage || 'Discovery'), sqlDate(m.followUp), sqlVal(m.notes || '')]),
  ' ON DUPLICATE KEY UPDATE stage = VALUES(stage), deal_value = VALUES(deal_value)',
);

emitInsert(
  'executive_initiatives',
  ['id', 'title', 'stream', 'target_quarter', 'status', 'notes'],
  executive.map((e) => [sqlVal(e.id), sqlVal(e.title), sqlVal(e.stream || 'Architecture & R&D'), sqlVal(e.targetQuarter || 'Q1 2027'), sqlVal(e.status || 'Planning'), sqlVal(e.notes || '')]),
  ' ON DUPLICATE KEY UPDATE status = VALUES(status)',
);

emitInsert(
  'role_requests',
  ['id', 'title', 'from_role', 'from_user', 'from_user_id', 'to_role', 'category', 'priority', 'customer_name', 'due_date', 'description', 'status', 'resolution_note', 'responded_by', 'created_at', 'updated_at'],
  requests.map((r) => [
    sqlVal(r.id),
    sqlVal(r.title),
    sqlVal(r.fromRole || 'general'),
    sqlVal(r.fromUser || ''),
    sqlVal(r.fromUserId || ''),
    sqlVal(r.toRole || 'admin'),
    sqlVal(r.category || 'Operations & Vendor'),
    sqlVal(r.priority || 'Normal'),
    sqlVal(r.customerName || ''),
    r.dueDate ? sqlDate(r.dueDate) : 'NULL',
    sqlVal(r.description || ''),
    sqlVal(r.status || 'Open'),
    sqlVal(r.resolutionNote || ''),
    sqlVal(r.respondedBy || ''),
    sqlDate(r.createdAt),
    sqlDate(r.updatedAt || r.createdAt),
  ]),
  ' ON DUPLICATE KEY UPDATE status = VALUES(status), resolution_note = VALUES(resolution_note)',
);

emitInsert(
  'product_shares',
  ['id', 'slug', 'name', 'category', 'target_url', 'share_pitch', 'share_enabled', 'is_builtin', 'updated_by', 'updated_at'],
  productShares.map((p) => [
    sqlVal(p.id),
    sqlVal(p.slug),
    sqlVal(p.name),
    sqlVal(p.category || 'Digital Product'),
    sqlVal(p.targetUrl || 'https://silabs.com.ng'),
    sqlVal(p.sharePitch || ''),
    sqlVal(p.shareEnabled !== false),
    sqlVal(Boolean(p.isBuiltin)),
    sqlVal(p.updatedBy || 'System'),
    sqlDate(p.updatedAt),
  ]),
  ' ON DUPLICATE KEY UPDATE share_enabled = VALUES(share_enabled), share_pitch = VALUES(share_pitch)',
);

emitInsert(
  'apks',
  ['id', 'name', 'category', 'description', 'version', 'notes', 'size_bytes', 'original_name', 'uploaded_by', 'is_custom', 'updated_at'],
  apkEntries.map(([id, a]) => [
    sqlVal(id),
    sqlVal(a.name || id),
    sqlVal(a.category || 'MOBILE APPLICATION · ANDROID'),
    sqlVal(a.description || ''),
    sqlVal(a.version || '1.0.0'),
    sqlVal(a.notes || ''),
    sqlVal(Math.max(0, Math.round(Number(a.sizeBytes || 0)))),
    sqlVal(a.originalName || `${id}.apk`),
    sqlVal(a.uploadedBy || 'Admin'),
    sqlVal(Boolean(a.isCustom)),
    sqlDateTime(a.updatedAt),
  ]),
  ' ON DUPLICATE KEY UPDATE version = VALUES(version), size_bytes = VALUES(size_bytes)',
);

emitInsert(
  'notices',
  ['id', 'title', 'body', 'category', 'author', 'created_at'],
  notices.map((n) => [sqlVal(n.id), sqlVal(n.title), sqlVal(n.body), sqlVal(n.category || 'General'), sqlVal(n.author || 'System'), sqlDateTime(n.createdAt)]),
  ' ON DUPLICATE KEY UPDATE title = VALUES(title)',
);

emitInsert(
  'analytics_totals',
  ['metric_key', 'total_count'],
  Object.entries(analytics.totals || {}).map(([k, v]) => [sqlVal(k), sqlVal(Math.max(0, Number(v || 0)))]),
  ' ON DUPLICATE KEY UPDATE total_count = VALUES(total_count)',
);

emitInsert(
  'analytics_daily',
  ['day_date', 'page_view', 'director_share', 'enquiries', 'product_click'],
  Object.entries(analytics.daily || {}).map(([day, b]) => [
    sqlDate(day),
    sqlVal(Math.max(0, Number(b?.page_view || 0))),
    sqlVal(Math.max(0, Number(b?.director_share || 0))),
    sqlVal(Math.max(0, Number(b?.enquiries || 0))),
    sqlVal(Math.max(0, Number(b?.product_click || 0))),
  ]),
  ' ON DUPLICATE KEY UPDATE page_view = VALUES(page_view), director_share = VALUES(director_share), enquiries = VALUES(enquiries), product_click = VALUES(product_click)',
);

for (const bucketType of ['directors', 'products', 'productClicks', 'productShares', 'services', 'referrers', 'devices', 'paths']) {
  const entries = Object.entries(analytics[bucketType] || {});
  emitInsert(
    'analytics_buckets',
    ['bucket_type', 'bucket_key', 'hit_count'],
    entries.map(([k, v]) => [sqlVal(bucketType), sqlVal(k), sqlVal(Math.max(0, Number(v || 0)))]),
    ' ON DUPLICATE KEY UPDATE hit_count = VALUES(hit_count)',
  );
}

emitInsert(
  'analytics_events',
  ['event_type', 'label', 'device', 'referrer', 'created_at'],
  (Array.isArray(analytics.recent) ? analytics.recent : []).map((ev) => [
    sqlVal(ev.type || ''),
    sqlVal(ev.label || ''),
    sqlVal(ev.device || 'Desktop'),
    sqlVal(ev.referrer || 'Direct'),
    sqlDateTime(ev.timestamp),
  ]),
);

emitInsert(
  'audit_logs',
  ['id', 'actor', 'actor_role', 'action', 'target', 'created_at'],
  audit.map((a) => [sqlVal(a.id), sqlVal(a.actor || 'System'), sqlVal(a.actorRole || ''), sqlVal(a.action || ''), sqlVal(a.target || ''), sqlDateTime(a.timestamp)]),
  ' ON DUPLICATE KEY UPDATE target = VALUES(target)',
);

console.log('COMMIT;');
