# Mindspace - Testing Guide

## Quick Start

### 1. Authenticated User Flow (Cognito Login)

**Test Creating a Note:**
1. Log in with Cognito credentials
2. Click "+ New note" button
3. Enter title: "Test Note"
4. Enter content: "This is a test note"
5. Click "Create note"
6. Verify: Note appears in dashboard and notes list

**Test Editing a Note:**
1. After creating a note, find it in the notes list
2. Look for edit button (✎) on the card
3. Click edit button
4. Modal opens with current title and content
5. Change title to "Updated Note"
6. Change content to "Updated content"
7. Click "Save changes"
8. Verify: Note list updates with new title/content

**Test Deleting a Note:**
1. Find a note in the list
2. Click delete button (🗑) on the card
3. Confirmation dialog appears: "Are you sure..."
4. Click "OK" to confirm
5. Verify: Note disappears from list
6. Check dashboard counter updates

**Test Favorites:**
1. Click star (☆) on any note
2. Verify: Star becomes filled (★)
3. Go to Favorites page
4. Verify: Note appears there

**Test Settings:**
1. Click Settings in sidebar
2. Verify: Profile info loads from server
3. Update name or phone number
4. Click "Update profile"
5. Verify: Success message and profile refreshes

### 2. Guest User Flow

**Enter Guest Mode:**
1. On login page, look for "Continue as Guest" button
2. Click it
3. Verify:
   - Login form disappears
   - App shows with guest UI
   - Sidebar displays "👤 Guest Mode"
   - Message: "You are browsing Mindspace as a guest"
   - Only "Public Notes" in navigation

**View Public Notes:**
1. In guest mode, click "Public Notes" (if not already there)
2. Enter public note ID: `note-001`
3. Click "View Public Note"
4. Verify:
   - Note title displays
   - Content displays
   - Creation date shows
   - Status message: "Note loaded successfully"

**Test Invalid Note ID:**
1. Enter non-existent ID: `note-999`
2. Click "View Public Note"
3. Verify: Error message "Public note not found"

**Return to Login:**
1. In guest mode, click "Sign in" button in sidebar
2. Verify: Returns to login page
3. Can now login with credentials or go guest again

**Test URL Sharing:**
1. In guest mode, manually enter URL: `index.html?note=note-001`
2. Verify: Public note auto-loads immediately
3. Useful for sharing links with guests

### 3. UI Validation

**Authenticated User UI:**
- [ ] Header shows "Quick search" icon
- [ ] Header shows "+ New note" button
- [ ] Each note card shows edit (✎) and delete (🗑) buttons
- [ ] Each note card shows star for favorites
- [ ] Sidebar shows all sections: Dashboard, Notes, PDFs, Search, Ask AI, Favorites, Settings
- [ ] User profile appears in sidebar

**Guest User UI:**
- [ ] Header does NOT show quick search
- [ ] Header does NOT show new note button
- [ ] Sidebar shows guest indicator with message
- [ ] Sidebar shows "Sign in" button
- [ ] Only "Public Notes" in sidebar navigation
- [ ] No private sections visible (Notes, PDFs, Search, etc.)
- [ ] No Settings access
- [ ] No user profile display

### 4. Authorization Testing

**Test Cognito Token Usage:**
1. Open browser DevTools → Network tab
2. Create a note as authenticated user
3. Look for GraphQL request to AppSync
4. Check headers: Should have `Authorization: <id_token>`
5. Should NOT have `x-api-key` header

**Test API Key Usage:**
1. Open browser DevTools → Network tab
2. In guest mode, view a public note
3. Look for GraphQL request
4. Check headers: Should have `x-api-key: da2-lq3ytrbjkrd3np7saqd3wxvba`
5. Should NOT have `Authorization` header with token

**Test Isolation:**
1. Login as authenticated user
2. Note cannot access guest-only features? No, guest features only in guest mode
3. In guest mode, cannot create/edit/delete? Correct, buttons hidden
4. Guest cannot see private notes? Correct, no Notes page access

### 5. Error Handling Tests

**Network Error:**
1. Turn off internet/WiFi
2. Try to create/edit/delete note (authenticated)
3. Verify: Error message appears
4. Try to load public note (guest)
5. Verify: "Unable to load public note" message

**Invalid Input:**
1. Try to create note with empty title
2. Verify: "Please enter title and content" message
3. Try guest mode with empty note ID
4. Verify: "Please enter a public note ID" message

**Session Expiry:**
1. Delete id_token from localStorage while logged in
2. Try to create/edit/delete note
3. Verify: Appropriate error message appears
4. Logged out to login page? (depending on implementation)

### 6. Local Storage Verification

**Check Authenticated Mode:**
1. Login with Cognito
2. Open DevTools → Application → localStorage
3. Verify keys exist:
   - `id_token` (JWT token)
   - `access_token` 
   - `refresh_token`
   - `mindspace_mode` should NOT exist (or be "auth")
   - `mindspace_favorites` (JSON array of favorite IDs)

**Check Guest Mode:**
1. Click "Continue as Guest"
2. Check localStorage:
   - `id_token` should NOT exist
   - `mindspace_mode` = `"guest"`
   - `mindspace_favorites` (persistent across sessions)

**Check After Logout:**
1. Logout from authenticated session
2. Verify all tokens are removed
3. `mindspace_mode` should be removed
4. Only `mindspace_favorites` remains (local library)

### 7. Session Persistence Tests

**Authenticated User Reload:**
1. Login and create a note
2. Refresh page
3. Verify: Still logged in, note persists
4. Check localStorage has tokens

**Guest User Reload:**
1. Enter guest mode, view a note
2. Refresh page
3. Verify: Still in guest mode
4. Note ID not auto-loaded (only from URL parameter)

**Guest with URL Parameter:**
1. In guest mode, go to: `index.html?note=note-001`
2. Verify: Note auto-loads
3. Refresh page
4. Verify: Note still there (URL param works on reload)

### 8. Cross-Mode Switching

**From Guest to Authenticated:**
1. In guest mode, click "Sign in"
2. Login with credentials
3. Verify:
   - Guest mode clears
   - Private features appear
   - User profile loads
   - Notes load

**From Authenticated to Guest:**
1. Logout
2. Click "Continue as Guest"
3. Verify:
   - All tokens removed
   - Guest UI appears
   - Can browse public notes

**Multiple Sessions:**
1. Open two browser tabs
2. Tab 1: Guest mode
3. Tab 2: Authenticated mode
4. Switch between tabs
5. Verify: Each maintains its state (separate localStorage, check?)
   - Actually localStorage is shared, so logging in one tab will affect both
   - This is expected behavior

### 9. Mobile Responsiveness

**Mobile View (width < 560px):**
1. Open DevTools → Device Emulation
2. Select mobile device (e.g., iPhone)
3. Test Authenticated:
   - Sidebar collapses/toggles with menu button
   - Note cards stack single column
   - Public form buttons stack vertically
   - Edit/delete buttons still visible on cards

4. Test Guest:
   - Guest badge visible
   - Form fields stack properly
   - Public note content readable
   - Touch-friendly button sizes

### 10. Edge Cases

**Edit Modal State:**
1. Open edit modal for Note A
2. Without saving, click X or Cancel
3. Open edit modal for Note B
4. Verify: Modal has Note B data, not Note A

**Simultaneous Operations:**
1. Create note → While creating, click edit button
2. Should show "Please fill in all fields" or similar
3. Create note → Success
4. Immediately click delete
5. Should confirm delete before removing

**Favorite While Editing:**
1. Open note edit modal
2. Can you star the note? (Need to close modal first)
3. Star a note while edit modal open
4. Close modal, re-open
5. Favorite persists? (Check DOM)

### Testing Commands

**Create Test Note (Console):**
```javascript
getElement("noteTitle").value = "Test Note";
getElement("noteContent").value = "Test content";
createNote(); // Triggers the creation
```

**Switch to Guest Mode (Console):**
```javascript
enterGuestMode();
```

**Clear Storage (Console):**
```javascript
localStorage.clear();
location.reload();
```

**Check Current Mode (Console):**
```javascript
console.log(currentMode);
console.log(localStorage.getItem("mindspace_mode"));
```

**Force Load Public Note (Console):**
```javascript
getElement("publicNoteId").value = "note-001";
viewPublicNote();
```

## Troubleshooting

### Note Buttons Not Showing
- Verify user is authenticated (check console: `localStorage.getItem("id_token")`)
- Check note has `noteId` property (console: `notes[0]`)
- Not a PDF note (check: `isPDFNote(note)`)

### Guest Mode Not Entering
- Clear localStorage and reload
- Check for JavaScript errors (DevTools console)
- Verify "Continue as Guest" button is visible

### Public Note Not Loading
- Verify API key is correct in app.js
- Check network request has correct headers
- Verify note ID exists on backend
- Check AppSync has public resolver configured

### Edit Modal Not Opening
- Check for JavaScript errors
- Verify note has `noteId` property
- Open DevTools debugger and step through code

### Favorites Not Persisting
- Check localStorage has `mindspace_favorites` key
- Verify it's valid JSON (try in console: `JSON.parse(localStorage.getItem("mindspace_favorites"))`)
- Check browser allows localStorage writes

## Success Criteria

All of the following should work without errors:

✅ **Authenticated Flow:**
- Create note
- View/load notes
- Edit note
- Delete note
- Search notes
- Upload PDF
- Toggle favorites
- Update profile
- Logout

✅ **Guest Flow:**
- Enter guest mode
- View public note
- Load note via URL parameter
- Return to login

✅ **Authorization:**
- Authenticated = Cognito + private data
- Guest = API key + public data
- No token sharing between modes
- Clear separation of concerns

✅ **UI:**
- Correct buttons show/hide
- Modals work properly
- Error messages display
- Status updates appear
- Responsive on mobile

If all above work, implementation is successful!


---

## Patriot Pay–Grade Fintech, Enterprise QA & Load Testing POC

### Upgraded Application Modules (`index.html`, `css/style.css`, `js/app.js`)
- **Fintech Checkout, Wallet & Ledger (`#billingPage`):**
  - 3-step wizard: Plan & Seats (`1–10`) → Billing Details, optional `GSTIN` validation, Payment Method (`Razorpay`, `Card` with Luhn/expiry/CVV validation, `UPI`, `NetBanking`), Promo Codes (`SAVE20`, `STUDENT50`), and Wallet Credits (`₹200` default) → Review & Pay.
  - Client-side **Idempotency Guard** preventing duplicate payment order/verification on rapid retries.
  - Filterable **Transaction Ledger** (`Paid`, `Refund Requested`, `Refunded`), downloadable `.txt` receipts, and **Refund / Dispute Workflow** (`#refundModal`) crediting the wallet on approval.
- **Enterprise Notes Workspace (`#notesPage`):**
  - Per-note Category, Priority, deduplicated `#Tags` (clickable tag chips), and Pin to top (`📌`).
  - Multi-criteria Filter/Sort toolbar, `6` / `12` / `All` **Pagination**, **Select page** + Bulk actions (Move Category, Favorite, Trash, Restore), Soft-delete **Trash + Toast Undo**, Export JSON/CSV, and **JSON Backup Import** (`Skip` vs `Overwrite`).
  - **Markdown Preview** toggle + word/reading-time stats, **Note Version History & Rollback**, **Custom Collections Manager**, **Search History**, **Unsaved-Changes Guard**, **`Ctrl+K` Command Palette**, and **Multi-Tab Live Sync** (`storage` events).
- **Admin Governance (`#adminPage`):**
  - Searchable, filterable, sortable, paginated **User & Role Directory** with Suspend/Activate toggle, CSV export, and **Security & Billing Audit Log**.

### Playwright QA Architecture (`tests/`, `pages/`, `playwright.config.js`)
- **Slow-Motion & HTML Screenshots:** `slowMo: 250` (override with `SLOW_MO=0`) and `screenshot: 'on'` attached to `playwright-report/index.html`.
- **Custom Fixtures (`tests/fixtures/appFixtures.js`):** Pre-authenticated POMs + automatic `pageerror` assertions.
- **`storageState` Setup (`tests/auth.setup.js` + `chromium-auth` project):** Reuses live Cognito session (`playwright/.auth/user.json`) without re-logging in per test (`LIVE-001`).
- **Complex Test Suites (`75` tests total):**
  - `tests/complex-fintech-payments.spec.js` (`TC-116`–`TC-117`)
  - `tests/complex-enterprise-features.spec.js` (`TC-118`–`TC-123`)
  - `tests/complex-notes-workspace.spec.js` (`TC-101`–`TC-107`)
  - `tests/complex-billing-e2e.spec.js` (`TC-108`–`TC-109`)
  - `tests/complex-admin-rbac.spec.js` (`TC-110`–`TC-111`)
  - `tests/complex-security-chaos.spec.js` (`TC-112`–`TC-115`)
  - `tests/complex-a11y-perf.spec.js` (`TC-124`)
  - `tests/api/*.spec.js` (direct no-browser live AWS API tests, run via `npm run test:api`)

### Live AWS Defects Found & Fixed
- **Fixed (`API-001` — `user-authentication` Lambda):** `POST /auth/login` previously returned HTTP `502` on invalid passwords; updated the Lambda to catch Cognito `ClientError` and return HTTP `401` (`Invalid email or password.`).
- **Fixed (`API-005` — `search_user_notes` Lambda):** `GET /data/search` previously failed with HTTP `500` pointing at a deleted OpenSearch VPC domain; removed the dead VPC config and updated the Lambda to query & score DynamoDB `user_notes` (returning HTTP `200`).
- **Fixed (`MindspacePremiumAuthorizer` Lambda):** Added JWT `exp` expiration verification and safe token-parsing `try/except`.

### Load & Performance Testing POC (`load-tests/`)
- `load-tests/bench-server.mjs`: Local benchmark server (`/api/checkout/order`, `/api/checkout/verify` with `Idempotency-Key` deduplication, `/api/ledger`, `/api/search`).
- `load-tests/run-load.mjs`: Zero-dependency Node load runner generating `load-tests/load-report.html` & `load-tests/load-report.json`.
  - `npm run load:smoke` (10 VUs, 4s)
  - `npm run load:stress` (50 VUs, 6s)
  - `npm run load:spike` (150 VUs, 5s)
- `load-tests/k6-checkout.js`: Grafana `k6` load script with ramp-up/steady/spike stages and SLA thresholds (`p(95) < 300ms`, `errors < 1%`).
