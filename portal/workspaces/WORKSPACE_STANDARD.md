# Silabs Executive Workspace Uniformity Standard (`v1.0.0`)

Every Director owns the workflow and content inside their own folder under `/portal/workspaces/<role>/`, while sharing the exact same **design system, navigation shell, login session, and security contract**.

## 1. Required Files in Every Role Folder
Each folder (`admin`, `ceo`, `coo`, `cfo`, `ciso`, `cpo`, `cmo`, `chro`) **must** contain:
- `workspace.json` — Role manifest declaring `id`, `shortTitle`, `title`, `owner`, `standardVersion`, `status`, `primaryDataSection`, `sharedModules`, `kpis`, and `quickActions`.
- `index.html` — Shared portal shell loading `/portal/portal.css`, `/portal/finance-charts.js`, and `/portal/portal.js` with `window.SILABS_STANDALONE_WORKSPACE = "<role>";`.
- `index.php` — Shared PHP entrypoint declaring `strict_types=1`, locking `$SILABS_LOCKED_WORKSPACE = '<role>';`, and loading `/../../index.php`.
- `README.md` — Short charter documenting scope, path `/portal/workspaces/<role>/`, and connected workflows.

## 2. What You Customize vs. What Stays Shared
**Directors customize:**
- `workspace.json` (KPIs, quick actions, `status`: `active` / `building` / `planned`, `sharedModules`)
- Role-specific section cards, forms, and workflows built inside the shared shell and backend API
- `README.md` role documentation

**Stays uniform across all 8 folders (do not fork):**
- Brand header (`silabs-official.webp`, role title, `← Main Hub`, `← Public site`, user badge, Sign out button)
- Colors & typography from `/portal/portal.css` (`#00006A` navy, `#3130BC` royal, `Manrope` headings, `DM Sans` body)
- Standard page rhythm: kicker + H1 → 4-card `.portal-kpis` row → `.portal-panel` action/table cards
- Single `HttpOnly` cookie / PHP session login (never create separate login screens or store tokens in `localStorage`)
- Shared printable overlay (`#print-doc-overlay`) instead of `window.open` / `window.alert`
- Safe DOM rendering (`createElement` + `textContent`, never `innerHTML`)

## 3. Keeping Everything in Sync
Run these commands from the project root:

```bash
# Check all 8 workspaces for drift against workspace-standard.json
npm run check:workspaces

# Refresh every role's index.html and index.php shell from _template/
# (leaves workspace.json and README.md untouched)
node portal/workspaces/check-workspaces.mjs --sync-shell

# Scaffold a missing role workspace folder from _template/
node portal/workspaces/check-workspaces.mjs --scaffold <role>
```

The CEO & CTO and Admin workspaces also show a live **Workspace Uniformity Standards** table inside Silabs Workspace so compliance status is visible without opening a terminal.
