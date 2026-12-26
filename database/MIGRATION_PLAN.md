# Silabs Workspace — Hosted MySQL Migration Plan

Current production storage (`portal/data/*.json`) remains **live and untouched**. Follow this checklist when scaling Silabs Workspace onto hosted MySQL 8.x / MariaDB 10.6+ (e.g., HosterCity cPanel MySQL).

## 1. Provision the Database (HosterCity cPanel)
1. Open **cPanel → MySQL Databases** and create a database (e.g. `silabs_workspace`) and a least-privilege user with `SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX` on that database only.
2. Import `/database/mysql-schema.sql` using **phpMyAdmin** or:
   ```bash
   mysql -u "$SILABS_DB_USER" -p "$SILABS_DB_NAME" < database/mysql-schema.sql
   ```
3. Store connection settings only in server-side environment variables (never commit credentials or place them inside `public_html`):
   - `SILABS_STORAGE_DRIVER=mysql`
   - `SILABS_DB_HOST=127.0.0.1`
   - `SILABS_DB_PORT=3306`
   - `SILABS_DB_NAME=silabs_workspace`
   - `SILABS_DB_USER=...`
   - `SILABS_DB_PASS=...`

## 2. Dry-Run & Export Seed SQL
1. Take a full backup download from **Admin Workspace → Download JSON Backup** (or copy `portal/data/` offline).
2. Run the read-only dry-run audit:
   ```bash
   node database/migrate-json-to-sql.mjs
   ```
3. Generate an escaped SQL import file into a private path outside web root:
   ```bash
   node database/migrate-json-to-sql.mjs --emit-sql > /tmp/silabs-seed.sql
   ```
4. Import `/tmp/silabs-seed.sql` into the staging/target MySQL database, then delete the temporary SQL dump file.

## 3. Foreign-Key Backfill Order
The migration script emits inserts in FK-safe order:
1. `users`, `billing_settings`, `customers`
2. `documents` (two-pass for `linked_doc_id` self-references), `document_items`
3. `finance_entries`, `budgets`, `projects`
4. `hr_roster`, `operations_tasks`, `security_register`, `marketing_pipeline`, `executive_initiatives`
5. `role_requests`, `product_shares`, `apks`, `notices`
6. `analytics_totals`, `analytics_daily`, `analytics_buckets`, `analytics_events`, `audit_logs`

## 4. Cutover & Verification Queries
Enable a brief maintenance window, run a final export/import, switch `SILABS_STORAGE_DRIVER=mysql`, and verify counts match `migrate-json-to-sql.mjs`:
```sql
SELECT 'users' AS tbl, COUNT(*) AS rows_count FROM users
UNION ALL SELECT 'customers', COUNT(*) FROM customers
UNION ALL SELECT 'documents', COUNT(*) FROM documents
UNION ALL SELECT 'document_items', COUNT(*) FROM document_items
UNION ALL SELECT 'finance_entries', COUNT(*) FROM finance_entries
UNION ALL SELECT 'projects', COUNT(*) FROM projects
UNION ALL SELECT 'role_requests', COUNT(*) FROM role_requests;
```
Also verify document totals sum cleanly:
```sql
SELECT d.doc_number, d.total, COALESCE(SUM(i.qty * i.unit_price), 0) AS raw_subtotal
FROM documents d LEFT JOIN document_items i ON i.document_id = d.id
GROUP BY d.id;
```

## 5. Rollback Plan
- Keep `portal/data/*.json` archived read-only for 14 days after cutover.
- If any issue appears after switching drivers, revert `SILABS_STORAGE_DRIVER=json` immediately — no JSON files are modified by the migration script.
