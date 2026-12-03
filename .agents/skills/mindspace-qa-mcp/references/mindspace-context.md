# Mindspace Project QA Reference

## Application & Server
- **Type**: Vanilla HTML/CSS/JS SPA (no build step, no TypeScript, no `data-testid` attributes).
- **Entry Files**: `index.html`, `js/app.js`, `js/google-auth.js`, `css/style.css`.
- **Local Server**: `http://localhost:8000` via `npm run start` (serves static files on `127.0.0.1:8000`).
- **Playwright Config**: `playwright.config.js` (`testDir: './tests'`, `baseURL: 'http://localhost:8000'`, projects: `chromium`, `firefox`, `webkit`).

## Credentials & Sensitive Data Rules
- `.env` provides: `TEST_USER_EMAIL`, `TEST_USER_PASSWORD`, `TEST_ADMIN_EMAIL`, `TEST_ADMIN_PASSWORD`.
- **NEVER** print, echo, log, or write passwords, `id_token`, `access_token`, or `refresh_token` values into reports, console logs, or responses.

## Live AWS Endpoints & Auth Headers
- **API Gateway REST** (`https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev`):
  - `POST /auth/login` (unauthenticated JSON `{ email, password }`)
  - `POST /auth/signup`
  - `GET /auth/me`, `PUT /auth/me` (header: `Authorization: <raw id_token>`)
  - `POST /data/upload` (header: `Authorization: <raw id_token>`)
  - `GET /data/search?q=...` (header: `Authorization: <raw id_token>`)
  - `GET /admin/stats` (header: `Authorization: <raw id_token>`, admin user required)
- **AWS AppSync GraphQL** (`https://b3phuoe2snbo3ht67jz32txwiu.appsync-api.eu-north-1.amazonaws.com/graphql`):
  - **Authenticated** (`getNotes`, `createNote`, `updateNote`, `deleteNote`): sends `Authorization: <raw id_token>` (no `Bearer ` prefix, no `x-api-key`).
  - **Ask AI** (`query { askai }`): sends `Authorization: MindspaceLambda:<id_token>`.
  - **Guest Mode** (`getPublicNote`): sends `x-api-key: <PUBLIC_API_KEY>` (no `Authorization` header).
- **External 3rd-Party**:
  - Razorpay Checkout: `https://checkout.razorpay.com/v1/checkout.js`
  - Google Sign-In (GSI): `https://accounts.google.com/gsi/client` (expect `403` origin error on `localhost:8000` unless allowlisted).

## Key Selectors & `localStorage` Keys
- **Auth Screens**: `#auth`, `#loginForm`, `#adminLoginToggle`, `#adminLoginForm`, `#signupForm`, `#username`, `#password`, `#guestModeBtn`.
- **App Shell & Nav**: `#app`, `#sidebar`, `#menu` (`☰` mobile toggle), `#kicker`, `#pageTitle`, `#quickSearch`, `#buyPremiumBtn`, `button.nav[data-page="dashboard|notes|pdfs|search|ask|favorites|settings|admin|public"]`.
- **Guest Mode**: `#guestSidebarInfo`, `#guestNav`, `#guestSignInBtn`, `#guestExitBtn`, `#publicNoteId`, `#publicNoteContent`, `#publicNoteStatus`.
- **Notes & Modals**: `#noteCount`, `#pdfCount`, `#dashboardNotes`, `#notesFilter`, `#notesList`, `#favoritesList`, `#modal`, `#noteForm`, `#noteTitle`, `#noteContent`, `#editModal`, `#editNoteForm`, `#editNoteTitle`, `#editNoteContent`, `#toasts`.
- **Storage Keys**: `id_token`, `access_token`, `refresh_token`, `mindspace_mode` (`"guest"` when in guest mode), `mindspace_is_admin` (`"true"` for admin), `mindspace_favorites` (JSON array).

## Existing POMs (`pages/`) & Specs (`tests/`)
- POMs: `LoginPage.js`, `SignupPage.js`, `GuestPage.js`, `NotesPage.js`, `PdfLibraryPage.js`, `SearchPage.js`, `ProfilePage.js`, `AskAiPremiumPage.js`, `AdminPage.js`.
- Mocks: `tests/fixtures/apiMocks.js` (`installMindspaceMocks(page, options)` + `loginMockedUser(page, state)`).
- Specs: `login.spec.js`, `signup.spec.js`, `guest.spec.js`, `notes.spec.js`, `pdf-library.spec.js`, `search.spec.js`, `profile.spec.js`, `ask-ai-premium.spec.js`, `admin-signout.spec.js`.

## Google Sheet QA Tracker
- **Spreadsheet ID**: `1M5aj3qLMiun3GrtyuoDfeGoufoK8T7KABroqnM4DiUw` (*Mindspace - Manual & Playwright QA Test Cases*).
- **Columns**: `Test ID`, `Module / Feature`, `Priority`, `Test Scenario`, `Input Combinations & Steps`, `Expected Behavior`, `Actual Result`, `Status`, `Automation Status`, `Playwright Spec`.
- Always access via `gsheets` CLI (`gsheets readonly read-all ... --json`), never scrape Docs/Sheets URLs.

## Known Mindspace Pitfalls
- **AppSync HTTP 200 with GraphQL `errors`**: AppSync returns HTTP `200` even when a query/mutation fails schema validation (e.g., `deleteNote` returning scalar `Boolean` vs sub-selection). Always inspect response `errors` and console errors.
- **Overlapping Card Controls**: Check `document.elementFromPoint()` on `.fav` buttons in `#notesList` (`.card-actions` / `.delete-btn` can overlap `.fav` on manual notes).
- **Mobile `< 560px`**: Check `.topbar` wrapping/clipping (`#buyPremiumBtn` + `#kicker`), `#menu` drawer (`#sidebar.open`), `scrollWidth <= innerWidth`, and long PDF filename overflow inside `.card`.
- **Do Not Modify App Code Unless Asked**: Keep `index.html`, `js/`, `css/`, `pages/`, and `tests/` untouched during pure QA/reporting runs.
