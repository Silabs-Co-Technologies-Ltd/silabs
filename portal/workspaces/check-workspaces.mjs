#!/usr/bin/env node
/**
 * Silabs Executive Workspace Uniformity Validator, Shell Sync & Scaffolder
 *
 * Usage:
 *   node portal/workspaces/check-workspaces.mjs                  # validate all 8 folders
 *   node portal/workspaces/check-workspaces.mjs --json           # emit machine-readable JSON report
 *   node portal/workspaces/check-workspaces.mjs --sync-shell     # refresh index.html & index.php from _template/
 *   node portal/workspaces/check-workspaces.mjs --scaffold <id>  # create missing role folder from _template/
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const WORKSPACES_DIR = path.dirname(__filename);
const TEMPLATE_DIR = path.join(WORKSPACES_DIR, '_template');
const STANDARD_PATH = path.join(WORKSPACES_DIR, 'workspace-standard.json');

export function loadStandard() {
  return JSON.parse(fs.readFileSync(STANDARD_PATH, 'utf8'));
}

function renderTemplate(content, roleKey, meta, standard) {
  return content
    .replaceAll('{{ROLE}}', roleKey)
    .replaceAll('{{SHORT}}', meta.short)
    .replaceAll('{{TITLE}}', meta.title)
    .replaceAll('{{OWNER}}', meta.owner)
    .replaceAll('{{PRIMARY_SECTION}}', meta.primaryDataSection)
    .replaceAll('{{DESC}}', meta.desc)
    .replaceAll('{{STANDARD_VERSION}}', standard.standardVersion);
}

function safeWriteFile(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(filePath, content, 'utf8');
}

export function scaffoldWorkspace(roleKey) {
  const standard = loadStandard();
  const key = String(roleKey || '').toLowerCase();
  const meta = standard.roles[key];
  if (!meta) {
    throw new Error(`Unknown role "${roleKey}". Allowed: ${Object.keys(standard.roles).join(', ')}`);
  }
  const roleDir = path.join(WORKSPACES_DIR, key);
  for (const name of standard.requiredFiles) {
    const src = path.join(TEMPLATE_DIR, name);
    const dest = path.join(roleDir, name);
    if (!fs.existsSync(src)) {
      throw new Error(`Template file missing: ${name}`);
    }
    if (!fs.existsSync(dest)) {
      safeWriteFile(dest, renderTemplate(fs.readFileSync(src, 'utf8'), key, meta, standard));
    }
  }
}

export function syncShells() {
  const standard = loadStandard();
  const htmlTpl = fs.readFileSync(path.join(TEMPLATE_DIR, 'index.html'), 'utf8');
  const phpTpl = fs.readFileSync(path.join(TEMPLATE_DIR, 'index.php'), 'utf8');
  let synced = 0;
  for (const [key, meta] of Object.entries(standard.roles)) {
    const roleDir = path.join(WORKSPACES_DIR, key);
    safeWriteFile(path.join(roleDir, 'index.html'), renderTemplate(htmlTpl, key, meta, standard));
    safeWriteFile(path.join(roleDir, 'index.php'), renderTemplate(phpTpl, key, meta, standard));
    synced += 1;
  }
  return synced;
}

export function evaluateWorkspaceStandards() {
  const standard = loadStandard();
  const roles = Object.entries(standard.roles);
  const results = [];

  for (const [roleKey, meta] of roles) {
    const roleDir = path.join(WORKSPACES_DIR, roleKey);
    const issues = [];
    const passedChecks = [];
    let manifest = null;

    if (!fs.existsSync(roleDir)) {
      issues.push({ code: 'MISSING_DIR', message: `Folder /portal/workspaces/${roleKey}/ is missing.` });
      results.push({
        id: roleKey,
        short: meta.short,
        title: meta.title,
        owner: meta.owner,
        standardVersion: null,
        status: 'missing',
        compliant: false,
        passedCount: 0,
        issueCount: issues.length,
        issues,
      });
      continue;
    }

    // 1. Required files
    for (const fileName of standard.requiredFiles) {
      if (fs.existsSync(path.join(roleDir, fileName))) {
        passedChecks.push(`file:${fileName}`);
      } else {
        issues.push({ code: 'MISSING_FILE', message: `Missing required file: ${fileName}` });
      }
    }

    // 2. Manifest (workspace.json)
    const manifestPath = path.join(roleDir, 'workspace.json');
    if (fs.existsSync(manifestPath)) {
      try {
        manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        for (const field of standard.requiredManifestFields) {
          if (manifest[field] === undefined || manifest[field] === null || manifest[field] === '') {
            issues.push({ code: 'MANIFEST_FIELD', message: `workspace.json missing field "${field}".` });
          }
        }
        if (manifest.id !== roleKey) {
          issues.push({ code: 'MANIFEST_ID', message: `workspace.json id "${manifest.id}" must equal "${roleKey}".` });
        }
        if (manifest.standardVersion !== standard.standardVersion) {
          issues.push({
            code: 'STANDARD_VERSION',
            message: `workspace.json standardVersion "${manifest.standardVersion}" differs from "${standard.standardVersion}".`,
          });
        }
        if (!standard.allowedManifestStatuses.includes(manifest.status)) {
          issues.push({
            code: 'MANIFEST_STATUS',
            message: `workspace.json status "${manifest.status}" must be one of: ${standard.allowedManifestStatuses.join(', ')}.`,
          });
        }
        if (Array.isArray(manifest.sharedModules)) {
          const invalidMods = manifest.sharedModules.filter((m) => !standard.allowedSharedModules.includes(m));
          if (invalidMods.length) {
            issues.push({ code: 'MANIFEST_MODULE', message: `Unknown sharedModules: ${invalidMods.join(', ')}.` });
          }
        } else {
          issues.push({ code: 'MANIFEST_MODULES', message: 'workspace.json sharedModules must be an array.' });
        }
        if (!Array.isArray(manifest.kpis) || manifest.kpis.length !== 4) {
          issues.push({ code: 'MANIFEST_KPIS', message: 'workspace.json kpis must define exactly 4 KPI cards for visual uniformity.' });
        }
        if (!Array.isArray(manifest.quickActions) || manifest.quickActions.length === 0) {
          issues.push({ code: 'MANIFEST_ACTIONS', message: 'workspace.json quickActions must contain at least 1 shortcut.' });
        }
        passedChecks.push('manifest:valid');
      } catch (err) {
        issues.push({ code: 'MANIFEST_JSON', message: `workspace.json is invalid JSON: ${err.message}` });
      }
    }

    // 3. HTML shell uniformity & security checks
    const htmlPath = path.join(roleDir, 'index.html');
    if (fs.existsSync(htmlPath)) {
      const html = fs.readFileSync(htmlPath, 'utf8');
      const assetChecks = [
        ['css', standard.sharedAssets.css],
        ['portalJs', standard.sharedAssets.portalJs],
        ['chartsJs', standard.sharedAssets.chartsJs],
        ['logo', standard.sharedAssets.logo],
      ];
      for (const [label, assetUrl] of assetChecks) {
        if (html.includes(assetUrl)) {
          passedChecks.push(`asset:${label}`);
        } else {
          issues.push({ code: 'ASSET_DRIFT', message: `index.html does not reference canonical ${label} (${assetUrl}).` });
        }
      }
      for (const font of standard.sharedAssets.fonts) {
        if (html.includes(font)) {
          passedChecks.push(`font:${font}`);
        } else {
          issues.push({ code: 'FONT_DRIFT', message: `index.html missing standard font "${font}".` });
        }
      }
      if (html.includes(`content="${standard.sharedAssets.themeColor}"`)) {
        passedChecks.push('themeColor');
      } else {
        issues.push({ code: 'THEME_DRIFT', message: `index.html missing theme-color "${standard.sharedAssets.themeColor}".` });
      }
      for (const token of standard.requiredHtmlElements) {
        if (html.includes(token)) {
          passedChecks.push(`dom:${token}`);
        } else {
          issues.push({ code: 'SHELL_ELEMENT', message: `index.html missing required shell token: ${token}` });
        }
      }
      const marker = `window.SILABS_STANDALONE_WORKSPACE = "${roleKey}"`;
      if (html.includes(marker)) {
        passedChecks.push('marker:role');
      } else {
        issues.push({ code: 'ROLE_MARKER', message: `index.html missing marker: ${marker}` });
      }
      const lowerHtml = html.toLowerCase();
      for (const rule of standard.forbiddenHtmlPatterns) {
        if (lowerHtml.includes(rule.pattern.toLowerCase())) {
          issues.push({ code: 'FORBIDDEN_HTML', message: `index.html contains "${rule.pattern}": ${rule.reason}` });
        }
      }
    }

    // 4. PHP bootstrap contract
    const phpPath = path.join(roleDir, 'index.php');
    if (fs.existsSync(phpPath)) {
      const php = fs.readFileSync(phpPath, 'utf8');
      if (php.includes('declare(strict_types=1);')) {
        passedChecks.push('php:strict');
      } else {
        issues.push({ code: 'PHP_STRICT', message: 'index.php missing declare(strict_types=1);' });
      }
      if (php.includes(`$SILABS_LOCKED_WORKSPACE = '${roleKey}';`)) {
        passedChecks.push('php:lock');
      } else {
        issues.push({ code: 'PHP_LOCK', message: `index.php must set $SILABS_LOCKED_WORKSPACE = '${roleKey}';` });
      }
      if (php.includes("require_once __DIR__ . '/../../index.php';")) {
        passedChecks.push('php:require');
      } else {
        issues.push({ code: 'PHP_REQUIRE', message: "index.php must require_once __DIR__ . '/../../index.php';" });
      }
    }

    // 5. README charter check
    const readmePath = path.join(roleDir, 'README.md');
    if (fs.existsSync(readmePath)) {
      const readme = fs.readFileSync(readmePath, 'utf8');
      if (readme.includes(`/portal/workspaces/${roleKey}/`)) {
        passedChecks.push('readme:path');
      } else {
        issues.push({ code: 'README_PATH', message: `README.md should document /portal/workspaces/${roleKey}/.` });
      }
    }

    // 6. Optional custom JS safety scan
    const dirEntries = fs.readdirSync(roleDir);
    for (const entry of dirEntries) {
      if (!entry.endsWith('.js')) {
        continue;
      }
      const jsContent = fs.readFileSync(path.join(roleDir, entry), 'utf8');
      for (const rule of standard.forbiddenCustomJsPatterns) {
        if (jsContent.includes(rule.pattern)) {
          issues.push({ code: 'FORBIDDEN_JS', message: `${entry} contains "${rule.pattern}": ${rule.reason}` });
        }
      }
    }

    results.push({
      id: roleKey,
      short: (manifest && manifest.shortTitle) || meta.short,
      title: (manifest && manifest.title) || meta.title,
      owner: (manifest && manifest.owner) || meta.owner,
      standardVersion: (manifest && manifest.standardVersion) || null,
      status: (manifest && manifest.status) || 'unknown',
      primaryDataSection: (manifest && manifest.primaryDataSection) || meta.primaryDataSection,
      sharedModules: (manifest && Array.isArray(manifest.sharedModules)) ? manifest.sharedModules : [],
      compliant: issues.length === 0,
      passedCount: passedChecks.length,
      issueCount: issues.length,
      issues,
    });
  }

  const compliantCount = results.filter((r) => r.compliant).length;
  return {
    standardVersion: standard.standardVersion,
    checkedAt: new Date().toISOString(),
    totalWorkspaces: results.length,
    compliantCount,
    driftCount: results.length - compliantCount,
    allCompliant: compliantCount === results.length,
    designTokens: standard.designTokens,
    sharedAssets: {
      css: standard.sharedAssets.css,
      portalJs: standard.sharedAssets.portalJs,
      chartsJs: standard.sharedAssets.chartsJs,
    },
    workspaces: results,
  };
}

function isCliRun() {
  return process.argv[1] && path.resolve(process.argv[1]) === __filename;
}

if (isCliRun()) {
  const args = process.argv.slice(2);
  if (args.includes('--sync-shell')) {
    const count = syncShells();
    console.log(`Synced shared HTML and PHP shells for ${count} executive workspaces.`);
  }
  const scaffoldIdx = args.indexOf('--scaffold');
  if (scaffoldIdx !== -1) {
    const targetRole = args[scaffoldIdx + 1];
    if (!targetRole) {
      console.error('Usage: --scaffold <role>');
      process.exit(1);
    }
    scaffoldWorkspace(targetRole);
    console.log(`Scaffolded missing files for /portal/workspaces/${targetRole}/.`);
  }

  const report = evaluateWorkspaceStandards();
  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Silabs Workspace Uniformity Check (Standard v${report.standardVersion})`);
    for (const ws of report.workspaces) {
      const flag = ws.compliant ? 'PASS' : 'DRIFT';
      console.log(`  [${flag}] ${ws.id.padEnd(6)} ${ws.short.padEnd(13)} v${ws.standardVersion || '?.?.?'}  (${ws.passedCount} checks ok, ${ws.issueCount} issues)`);
      for (const issue of ws.issues) {
        console.log(`         - ${issue.code}: ${issue.message}`);
      }
    }
    console.log(`\nSummary: ${report.compliantCount}/${report.totalWorkspaces} compliant.`);
  }
  process.exit(report.allCompliant ? 0 : 1);
}
