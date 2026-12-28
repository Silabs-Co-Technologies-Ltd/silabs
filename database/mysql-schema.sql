-- Silabs Workspace — Hosted MySQL 8.x / MariaDB 10.6+ Schema
-- Target: HosterCity cPanel MySQL (InnoDB, utf8mb4_unicode_ci)
-- Keep current JSON storage active until cutover verification completes.

SET NAMES utf8mb4;
SET time_zone = '+00:00';

CREATE TABLE IF NOT EXISTS users (
  id VARCHAR(40) PRIMARY KEY,
  username VARCHAR(40) NOT NULL,
  display_name VARCHAR(80) NOT NULL,
  role ENUM('admin','editor','viewer') NOT NULL DEFAULT 'viewer',
  workspace_role ENUM('admin','ceo','coo','cfo','ciso','cpo','cmo','chro','general') NOT NULL DEFAULT 'general',
  active TINYINT(1) NOT NULL DEFAULT 1,
  password_hash VARCHAR(255) NOT NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_users_username (username),
  KEY idx_users_role_active (workspace_role, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS billing_settings (
  id TINYINT UNSIGNED PRIMARY KEY DEFAULT 1,
  company_name VARCHAR(100) NOT NULL,
  tagline VARCHAR(80) NOT NULL DEFAULT '',
  domain VARCHAR(120) NOT NULL DEFAULT 'https://silabs.com.ng',
  email VARCHAR(100) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  address VARCHAR(180) NOT NULL DEFAULT '',
  bank_name VARCHAR(80) NOT NULL DEFAULT '',
  account_name VARCHAR(100) NOT NULL DEFAULT '',
  account_number VARCHAR(30) NOT NULL DEFAULT '',
  sort_code VARCHAR(30) NOT NULL DEFAULT '',
  tin VARCHAR(40) NOT NULL DEFAULT '',
  vat_rate DECIMAL(5,2) NOT NULL DEFAULT 7.50,
  payment_note VARCHAR(240) NOT NULL DEFAULT '',
  next_quote_seq INT UNSIGNED NOT NULL DEFAULT 1,
  next_invoice_seq INT UNSIGNED NOT NULL DEFAULT 1,
  next_receipt_seq INT UNSIGNED NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS customers (
  id VARCHAR(40) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  contact_name VARCHAR(80) NOT NULL DEFAULT '',
  email VARCHAR(100) NOT NULL DEFAULT '',
  phone VARCHAR(40) NOT NULL DEFAULT '',
  product VARCHAR(60) NOT NULL DEFAULT 'Custom Software',
  status ENUM('Active','Onboarding','Lead','Inactive') NOT NULL DEFAULT 'Lead',
  owner_role ENUM('admin','ceo','coo','cfo','ciso','cpo','cmo','chro') NOT NULL DEFAULT 'cmo',
  account_value BIGINT UNSIGNED NOT NULL DEFAULT 0,
  source VARCHAR(40) NOT NULL DEFAULT 'manual',
  enquiry_channel VARCHAR(24) NOT NULL DEFAULT '',
  notes VARCHAR(300) NOT NULL DEFAULT '',
  created_at DATE NOT NULL,
  updated_at DATE NOT NULL,
  KEY idx_customers_status_owner (status, owner_role),
  KEY idx_customers_email (email),
  KEY idx_customers_product (product)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS documents (
  id VARCHAR(40) PRIMARY KEY,
  type ENUM('quote','invoice','receipt') NOT NULL,
  doc_number VARCHAR(32) NOT NULL,
  status ENUM('Draft','Sent','Accepted','Paid','Void') NOT NULL DEFAULT 'Draft',
  customer_id VARCHAR(40) NULL,
  customer_name VARCHAR(100) NOT NULL,
  customer_contact VARCHAR(80) NOT NULL DEFAULT '',
  customer_email VARCHAR(100) NOT NULL DEFAULT '',
  customer_phone VARCHAR(40) NOT NULL DEFAULT '',
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  vat_enabled TINYINT(1) NOT NULL DEFAULT 1,
  vat_rate DECIMAL(5,2) NOT NULL DEFAULT 7.50,
  subtotal BIGINT UNSIGNED NOT NULL DEFAULT 0,
  vat_amount BIGINT UNSIGNED NOT NULL DEFAULT 0,
  total BIGINT UNSIGNED NOT NULL DEFAULT 0,
  notes VARCHAR(360) NOT NULL DEFAULT '',
  linked_doc_id VARCHAR(40) NULL,
  created_by VARCHAR(80) NOT NULL DEFAULT 'System',
  created_at DATE NOT NULL,
  updated_at DATE NOT NULL,
  UNIQUE KEY uq_documents_number (doc_number),
  KEY idx_documents_type_status (type, status),
  KEY idx_documents_customer (customer_id),
  CONSTRAINT fk_documents_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL,
  CONSTRAINT fk_documents_linked FOREIGN KEY (linked_doc_id) REFERENCES documents(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS document_items (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  document_id VARCHAR(40) NOT NULL,
  line_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  description VARCHAR(140) NOT NULL,
  qty DECIMAL(10,2) NOT NULL DEFAULT 1.00,
  unit_price BIGINT UNSIGNED NOT NULL DEFAULT 0,
  KEY idx_doc_items_doc (document_id),
  CONSTRAINT fk_doc_items_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS finance_entries (
  id VARCHAR(40) PRIMARY KEY,
  type ENUM('income','expense') NOT NULL,
  title VARCHAR(100) NOT NULL,
  category VARCHAR(40) NOT NULL DEFAULT 'Operations',
  amount BIGINT UNSIGNED NOT NULL,
  status ENUM('Pending','Approved','Paid') NOT NULL DEFAULT 'Pending',
  reference VARCHAR(40) NOT NULL DEFAULT '',
  entry_date DATE NOT NULL,
  notes VARCHAR(240) NOT NULL DEFAULT '',
  created_by VARCHAR(80) NOT NULL DEFAULT 'System',
  KEY idx_finance_date_type (entry_date, type),
  KEY idx_finance_category_status (category, status),
  KEY idx_finance_ref (reference)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS budgets (
  id VARCHAR(40) PRIMARY KEY,
  category VARCHAR(40) NOT NULL,
  period ENUM('Monthly','Quarterly','Annual') NOT NULL DEFAULT 'Monthly',
  allocated BIGINT UNSIGNED NOT NULL,
  notes VARCHAR(240) NOT NULL DEFAULT '',
  updated_at DATE NOT NULL,
  KEY idx_budgets_category_period (category, period)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS projects (
  id VARCHAR(40) PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  client VARCHAR(80) NOT NULL DEFAULT 'Silabs Internal',
  customer_id VARCHAR(40) NULL,
  owner VARCHAR(80) NOT NULL DEFAULT '',
  deadline DATE NOT NULL,
  progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
  status ENUM('Planning','Active','Review','Completed') NOT NULL DEFAULT 'Planning',
  milestone VARCHAR(240) NOT NULL DEFAULT '',
  KEY idx_projects_status_deadline (status, deadline),
  CONSTRAINT fk_projects_customer FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS hr_roster (
  id VARCHAR(40) PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  role_title VARCHAR(80) NOT NULL,
  department VARCHAR(60) NOT NULL DEFAULT 'Operations',
  employment_type ENUM('Full-time','Contract','Intern') NOT NULL DEFAULT 'Full-time',
  status ENUM('Active','Onboarding','Remote','On Leave') NOT NULL DEFAULT 'Active',
  notes VARCHAR(240) NOT NULL DEFAULT '',
  KEY idx_hr_status_dept (status, department)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS operations_tasks (
  id VARCHAR(40) PRIMARY KEY,
  title VARCHAR(100) NOT NULL,
  area VARCHAR(60) NOT NULL DEFAULT 'SOP Execution',
  owner VARCHAR(80) NOT NULL DEFAULT '',
  priority ENUM('High','Medium','Low') NOT NULL DEFAULT 'Medium',
  status ENUM('Open','In Progress','Blocked','Done') NOT NULL DEFAULT 'Open',
  notes VARCHAR(240) NOT NULL DEFAULT '',
  KEY idx_ops_status_priority (status, priority)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS security_register (
  id VARCHAR(40) PRIMARY KEY,
  title VARCHAR(100) NOT NULL,
  kind ENUM('Security Audit','Compliance','Incident','Communications') NOT NULL DEFAULT 'Security Audit',
  severity ENUM('Low','Medium','High','Critical') NOT NULL DEFAULT 'Medium',
  status ENUM('Open','Mitigated','Closed') NOT NULL DEFAULT 'Open',
  owner VARCHAR(80) NOT NULL DEFAULT '',
  notes VARCHAR(240) NOT NULL DEFAULT '',
  KEY idx_sec_status_severity (status, severity)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS marketing_pipeline (
  id VARCHAR(40) PRIMARY KEY,
  prospect VARCHAR(100) NOT NULL,
  channel VARCHAR(40) NOT NULL DEFAULT 'WhatsApp',
  deal_value BIGINT UNSIGNED NOT NULL DEFAULT 0,
  stage ENUM('Discovery','Proposal','Negotiation','Won','Lost') NOT NULL DEFAULT 'Discovery',
  follow_up DATE NOT NULL,
  notes VARCHAR(240) NOT NULL DEFAULT '',
  KEY idx_mkt_stage_followup (stage, follow_up)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS executive_initiatives (
  id VARCHAR(40) PRIMARY KEY,
  title VARCHAR(100) NOT NULL,
  stream VARCHAR(50) NOT NULL DEFAULT 'Architecture & R&D',
  target_quarter VARCHAR(24) NOT NULL DEFAULT 'Q1 2027',
  status ENUM('Planning','Active','Completed') NOT NULL DEFAULT 'Planning',
  notes VARCHAR(240) NOT NULL DEFAULT '',
  KEY idx_exec_status_quarter (status, target_quarter)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS role_requests (
  id VARCHAR(40) PRIMARY KEY,
  title VARCHAR(120) NOT NULL,
  from_role VARCHAR(20) NOT NULL,
  from_user VARCHAR(80) NOT NULL,
  from_user_id VARCHAR(40) NOT NULL,
  to_role VARCHAR(20) NOT NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'Operations & Vendor',
  priority ENUM('Urgent','High','Normal','Low') NOT NULL DEFAULT 'Normal',
  customer_name VARCHAR(100) NOT NULL DEFAULT '',
  due_date DATE NULL,
  description VARCHAR(400) NOT NULL DEFAULT '',
  status ENUM('Open','In Review','Approved','Completed','Declined') NOT NULL DEFAULT 'Open',
  resolution_note VARCHAR(300) NOT NULL DEFAULT '',
  responded_by VARCHAR(80) NOT NULL DEFAULT '',
  created_at DATE NOT NULL,
  updated_at DATE NOT NULL,
  KEY idx_req_to_status (to_role, status),
  KEY idx_req_from_role (from_role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS product_shares (
  id VARCHAR(40) PRIMARY KEY,
  slug VARCHAR(40) NOT NULL,
  name VARCHAR(80) NOT NULL,
  category VARCHAR(50) NOT NULL DEFAULT 'Digital Product',
  target_url VARCHAR(240) NOT NULL,
  share_pitch VARCHAR(200) NOT NULL DEFAULT '',
  share_enabled TINYINT(1) NOT NULL DEFAULT 1,
  is_builtin TINYINT(1) NOT NULL DEFAULT 0,
  updated_by VARCHAR(80) NOT NULL DEFAULT 'System',
  updated_at DATE NOT NULL,
  UNIQUE KEY uq_product_shares_slug (slug)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS apks (
  id VARCHAR(40) PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  category VARCHAR(48) NOT NULL DEFAULT 'MOBILE APPLICATION · ANDROID',
  description VARCHAR(240) NOT NULL DEFAULT '',
  version VARCHAR(32) NOT NULL DEFAULT '1.0.0',
  notes VARCHAR(300) NOT NULL DEFAULT '',
  size_bytes BIGINT UNSIGNED NOT NULL DEFAULT 0,
  original_name VARCHAR(100) NOT NULL DEFAULT '',
  uploaded_by VARCHAR(80) NOT NULL DEFAULT 'Admin',
  is_custom TINYINT(1) NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS notices (
  id VARCHAR(40) PRIMARY KEY,
  title VARCHAR(100) NOT NULL,
  body VARCHAR(600) NOT NULL,
  category VARCHAR(30) NOT NULL DEFAULT 'General',
  author VARCHAR(80) NOT NULL DEFAULT 'System',
  created_at DATETIME NOT NULL,
  KEY idx_notices_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS analytics_totals (
  metric_key VARCHAR(40) PRIMARY KEY,
  total_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS analytics_daily (
  day_date DATE PRIMARY KEY,
  page_view INT UNSIGNED NOT NULL DEFAULT 0,
  director_share INT UNSIGNED NOT NULL DEFAULT 0,
  enquiries INT UNSIGNED NOT NULL DEFAULT 0,
  product_click INT UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS analytics_buckets (
  bucket_type ENUM('directors','products','productClicks','productShares','services','referrers','devices','paths') NOT NULL,
  bucket_key VARCHAR(120) NOT NULL,
  hit_count BIGINT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_type, bucket_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS analytics_events (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  event_type VARCHAR(32) NOT NULL,
  label VARCHAR(120) NOT NULL DEFAULT '',
  device VARCHAR(24) NOT NULL DEFAULT 'Desktop',
  referrer VARCHAR(120) NOT NULL DEFAULT 'Direct',
  created_at DATETIME NOT NULL,
  KEY idx_analytics_events_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS audit_logs (
  id VARCHAR(40) PRIMARY KEY,
  actor VARCHAR(80) NOT NULL,
  actor_role VARCHAR(30) NOT NULL,
  action VARCHAR(60) NOT NULL,
  target VARCHAR(140) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  KEY idx_audit_created (created_at),
  KEY idx_audit_action (action)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
