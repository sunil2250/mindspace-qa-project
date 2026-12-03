---
name: mindspace-qa-cli
description: >-
  Explore Mindspace UI via playwright-cli, plan TC-NNN test scenarios, generate
  or extend ES Module JavaScript POMs in pages/ and Playwright specs in tests/,
  run npx playwright test, and debug failures up to 3 attempts. Use when working
  on Mindspace Playwright test automation via CLI tools rather than Playwright MCP.
---

# Mindspace QA (Playwright CLI & Test Suite)

Two-phase Playwright automation workflow tailored for **Mindspace** (`http://localhost:8000`, ES Module JavaScript, `@playwright/test`). Uses `playwright-cli` for interactive browser exploration and failure replay, and `npx playwright test` for suite execution.

Read [mindspace-context.md](./references/mindspace-context.md) first for routes, selectors, `.env` rules, existing POMs, and Google Sheet conventions.

## 0. Pre-Workflow

1. Read `playwright.config.js` (`baseURL: 'http://localhost:8000'`, `webServer: 'npm run start'`, projects: `chromium`, `firefox`, `webkit`).
2. Check CLI availability: run `playwright-cli --help` (do not use browser-use, preview-pane, or chrome remote-debugging). If `playwright-cli` is not installed, inform the user or use `npx playwright` CLI helpers where applicable.
3. Inspect existing `pages/*.js`, `tests/*.spec.js`, and `tests/fixtures/apiMocks.js` before creating or editing anything.
4. Load `.env` key names only—never print passwords or tokens.

## 1. Phase 1: CLI Exploration & Test Planning

1. **Ensure server**: Start `npm run start` if `http://localhost:8000` is not already listening.
2. **Explore with `playwright-cli`**:
   - Navigate to `http://localhost:8000`, capture snapshots/refs, and record every API request (`POST /auth/*`, `GET /data/*`, AppSync `POST /graphql`, `GET /admin/stats`) and console error.
   - Save large DOM snapshots to temporary scratch files if needed for selector verification.
3. **Mindspace Coverage Checklist** (verify against `TESTING_GUIDE.md` & Google Sheet `1M5aj3qLMiun3GrtyuoDfeGoufoK8T7KABroqnM4DiUw`):
   - **Mode & Auth Header Isolation**: Authenticated (`Authorization: <raw id_token>`, no `x-api-key`) vs Guest (`x-api-key`, no `Authorization`, `mindspace_mode="guest"`), Admin vs Non-Admin, Premium vs Non-Premium.
   - **Storage & Persistence**: `id_token`, `mindspace_mode`, `mindspace_is_admin`, `mindspace_favorites`, reload persistence, and `/?note=<id>` URL auto-load.
   - **Forms, Modals & Dialogs**: Blank/invalid inputs, `#modal` & `#editModal` state reset, `confirm()` Cancel vs OK, `#toasts`, status banners.
   - **Live Search & Filters**: `#notesFilter` real-time filtering, `/data/search` empty/zero-match/highlighted-match states.
   - **Visual & Mobile (`< 560px`)**: Overlapping action buttons (e.g., `.fav` vs `.delete-btn`), `#menu` drawer (`#sidebar.open`), topbar wrapping, card overflow.
4. **Plan & Approval Gate**:
   - Draft new test cases using Mindspace's `TC-NNN` numbering (`Test ID`, `Module / Feature`, `Priority`, `Test Scenario`, `Input Combinations & Steps`, `Expected Behavior`).
   - Present the plan (or `FEATURE.md` / proposed Sheet additions) and wait for explicit user approval before generating new spec files.

## 2. Phase 2: POM & Spec Generation (ES Module JS)

1. **Reuse/Extend `pages/*.js`**:
   - Extend the existing module POM (`LoginPage.js`, `NotesPage.js`, `GuestPage.js`, etc.) rather than creating TypeScript `.ts` files or a duplicate `common-pom.ts`.
   - Selector priority for Mindspace:
     1. Existing `#id` or `[data-page]` / `[data-action]` / `[data-edit]` / `[data-delete]` / `[data-fav]`
     2. `getByRole(...)`
     3. `getByLabel(...)` / `getByPlaceholder(...)`
     4. `getByText(...)`
     5. CSS locator (last resort)
2. **Generate `tests/<module>.spec.js`**:
   - Import `{ test, expect } from '@playwright/test'`.
   - Follow `TC-NNN: <observable outcome>` test titles.
   - Wait on real API responses with `page.waitForResponse()` instead of `page.waitForTimeout()`.
   - **Two-Tier Strategy**:
     - **Tier 1 (Deterministic Regression)**: Use `installMindspaceMocks(page)` and `loginMockedUser(page, state)` from `tests/fixtures/apiMocks.js` for non-destructive cross-browser tests.
     - **Tier 2 (Live AWS Contract/Smoke)**: Guard live credential tests with `test.skip(!process.env.TEST_USER_PASSWORD, ...)` (or `TEST_ADMIN_PASSWORD`), assert both HTTP status and `errors === undefined` in GraphQL JSON, and clean up any created test notes/favorites in `try/finally`.

## 3. Phase 3: Run & Debug Loop

1. Run targeted specs first, then full suite:
   - Single spec: `npx playwright test tests/<module>.spec.js --project=chromium`
   - All browsers: `npm test` (or `npm run test:chrome` for Chromium-only)
2. **On Failure**:
   - Read exact error, line number, and trace (`test-results/`).
   - Replay the failing flow in a real browser using `playwright-cli` to observe live DOM, console errors, and network payloads.
   - Distinguish **test bugs** (stale selector, missing `waitForResponse`) from **real app/AWS bugs** (e.g., CSS overlap blocking pointer click, AppSync schema mismatch).
   - Fix test issues and re-run, capped at **3 attempts per test**. Never weaken assertions (`force: true`, skipping real checks) to hide a real app bug—document the bug instead.

## 4. Verification & Cleanup

1. Confirm final targeted/suite command exit status and exact pass/fail counts.
2. Close any open `playwright-cli` browser sessions and stop any temporary `npm run start` server started during the session.
3. Report results clearly (specs run, browser matrix, passed/failed, and any live AWS or UI bugs). Only write updates to Google Sheet `1M5aj3qLMiun3GrtyuoDfeGoufoK8T7KABroqnM4DiUw` (`gsheets mutate`) after explicit user approval.
