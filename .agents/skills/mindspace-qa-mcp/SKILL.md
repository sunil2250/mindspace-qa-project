---
name: mindspace-qa-mcp
description: >-
  Run live browser QA, exploratory testing, Google Sheet test-case verification,
  and failure reproduction for Mindspace using Playwright MCP against live AWS
  (or mocked Playwright verification). Use when testing http://localhost:8000 in
  a real browser via MCP, checking auth headers, mobile responsiveness, console/network
  errors, or diagnosing live AWS vs mocked behavior.
---

# Mindspace QA (Playwright MCP)

Live browser verification and exploratory QA workflow for Mindspace using **Playwright MCP** tools (`browser_navigate`, `browser_snapshot`, `browser_click`, `browser_fill_form`, `browser_type`, `browser_handle_dialog`, `browser_network_requests`, `browser_network_request`, `browser_console_messages`, `browser_resize`, `browser_evaluate`, `browser_take_screenshot`, `browser_close`).

Read [mindspace-context.md](./references/mindspace-context.md) first for selectors, endpoints, `.env` rules, and known pitfalls.

## 1. Pre-Flight

1. **Check app server**: Verify `http://localhost:8000` is listening. If not, start `npm run start` in the background and mark it as temporary so you stop it during cleanup.
2. **Load test scope**:
   - If referencing `TC-001`–`TC-044`, read Google Sheet `1M5aj3qLMiun3GrtyuoDfeGoufoK8T7KABroqnM4DiUw` via `gsheets readonly read-all <ID> --json` (if `gsheets` is available).
   - Read `.env` for test credentials (`TEST_USER_EMAIL`, `TEST_USER_PASSWORD`, `TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD`) without ever printing passwords or tokens.
3. **Respect scope boundaries**: During QA-only runs, do **not** edit `index.html`, `js/`, `css/`, `pages/`, or `tests/` unless explicitly requested.

## 2. Live Browser QA Workflow (Playwright MCP, No Mocks)

### A. Guest Mode & Public Notes (`TC-017`–`TC-022`)
1. `browser_navigate` to `http://localhost:8000/` with clean storage.
2. Click **Continue as Guest** (`#guestModeBtn`); verify `mindspace_mode === "guest"` and authenticated controls (`#quickSearch`, `#buyPremiumBtn`, `#authNav`, `+ New note`) are hidden.
3. Test blank ID validation (`"Please enter a public note ID."`), valid ID `note-001`, invalid ID `note-999` (`"Public note not found."`), and Exit Guest Mode.
4. Test direct URL `http://localhost:8000/?note=note-001` in a clean session and verify auto-load.
5. Inspect the `getPublicNote` network request with `browser_network_request`: confirm `x-api-key` is sent and **no** `authorization` header is present.

### B. Authenticated Flows (`TC-023`–`TC-029`, Search, Profile, Admin/Sign Out)
1. Sign in via UI with `.env` credentials (`TEST_USER_EMAIL` / `TEST_USER_PASSWORD`).
2. **Note on Playwright MCP tab state**: If Google GSI/FedCM frames on an initial tab cause DOM click listeners not to fire, open a fresh tab via `browser_tabs` (`action: "new"`) on `http://localhost:8000/` and close the old tab.
3. **Dashboard & Notes CRUD**:
   - Verify `#welcome`, `#noteCount`, `#pdfCount`, and `#dashboardNotes`.
   - Test blank note validation, Create Note, Edit Note (pre-fill + save), `#notesFilter` live filtering, Favorite star toggle (`☆`/`★` + `#favoritesList`), and Delete Note (`confirm()` Cancel vs OK via `browser_handle_dialog`).
   - Verify pointer reachability on `.fav` vs `.card-actions` using `document.elementFromPoint()` in `browser_evaluate` (do not rely on synthetic `el.click()` alone).
   - **Clean up** any created test note or favorite toggle after recording results.
4. **Search & Profile**:
   - Test empty query validation, non-matching query, and matching keyword query on Search; check HTTP status and response payload on `/data/search`.
   - Open Settings and verify `/auth/me` (`200`) populates profile fields and JWT claims (`gender`, `birthdate`).
5. **Auth Header Verification**:
   - Inspect authenticated GraphQL (`AppSync`) and REST (`API Gateway`) requests via `browser_network_request`: verify `authorization` carries the raw Cognito `id_token` (no `x-api-key`).

### C. Free Exploratory Checks
1. **Console & Network**: Run `browser_console_messages` (`level: "info"`) and `browser_network_requests` (`static: false`). Flag HTTP 4xx/5xx, AppSync HTTP `200` payloads containing `errors`, GSI `403` origin errors, and any `console.log` leaking auth tokens.
2. **Mobile Responsiveness (`< 560px`)**:
   - Call `browser_resize` (`width: 390, height: 844`).
   - Check `document.documentElement.scrollWidth <= window.innerWidth`, `#menu` (`☰`) visibility, `#sidebar.open` drawer toggle, topbar button wrapping/clipping, and long card title overflow.

## 3. Artifacts & Cleanup

1. Save key screenshots to `mcp-qa/screenshots/` via `browser_take_screenshot` (e.g., Guest Mode, `note-001`, Dashboard, Notes/overlap bug, Search, Profile, Mobile `<560px`, Mobile drawer).
2. Write findings to `mcp-qa/mcp-qa-report.md` grouped by:
   - **Passed** & **Failed** (with TC IDs)
   - **Live AWS Behavior & Auth Headers** (highlighting any mismatch vs mocked `tests/`)
   - **Mobile Responsiveness (`<560px`)**
   - **Console / Network Issues & Prioritized Bugs**
3. Sign out, call `browser_close`, and stop any temporary `npm run start` process started in this session.
4. Only update Google Sheet `1M5aj3qLMiun3GrtyuoDfeGoufoK8T7KABroqnM4DiUw` (`gsheets mutate`) if the user explicitly approves.
