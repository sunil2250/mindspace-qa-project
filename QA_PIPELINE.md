# Manual-to-Playwright QA Pipeline

A human-in-the-loop QA workflow combining **AI test planning**, **manual edge-case testing**, **Playwright `codegen` recording**, and **automated POM + API test cleanup**.

## Pipeline Overview

```mermaid
flowchart TD
    A["1. Feature Context & AI Test Cases\nAI reads feature / ticket context and generates TC-NNN test cases in Google Sheet"] --> B["2. Human Review & Edge Cases\nQA reviews Sheet and adds missed manual edge cases"]
    B --> C["3. Manual Test & Record\nRun: npm run codegen:auth\nExecute cases manually; auto-saves to tests/raw-codegen.spec.js"]
    C --> D["4. AI Cleanup, POM & API Checks\nSay: 'clean my codegen'\nBuilds pages/*.js POMs, adds UI + API assertions, saves to tests/e2e/module/"]
    D --> E["5. Run & Report\nRun: npm run test:live then npm run test:report\nGenerates HTML pass/fail report with screenshots & traces"]
```

## Step-by-Step Workflow

### 1. Gather Context & Generate Test Cases
- AI inspects the feature (ticket, UI, or existing modules) and drafts structured `TC-NNN` scenarios in the QA Google Sheet.

### 2. Add Manual Edge Cases
- You review the generated test cases in the Google Sheet and add any business logic or UI edge cases the AI missed.

### 3. Manual Testing & Recording (`codegen`)
- **Already logged in (recommended):**
  ```powershell
  npm run codegen:auth
  ```
- **Unauthenticated / login / signup flows:**
  ```powershell
  npm run codegen
  ```
- Perform the manual test in the browser and close the window. Playwright auto-saves the recording to `tests/raw-codegen.spec.js` (ignored by `npm test` so raw drafts never break the suite).

### 4. AI Cleanup, POM & API Checks (`mindspace-codegen-cleanup` Skill)
In chat, run:
> **`clean my codegen`** *(or `"clean my codegen for live mode"`)*

The cleanup skill ([SKILL.md](.agents/skills/mindspace-codegen-cleanup/SKILL.md)) automatically:
1. Reads context from the Google Sheet (`TC-NNN`), `pages/*.js`, and `tests/fixtures/` *(works in UAT / Black-Box mode even without app source code)*.
2. Strips hardcoded URLs and typed credentials.
3. Maps raw `codegen` locators into reusable Page Object methods (`pages/*.js`).
4. Adds web-first UI assertions (`toBeVisible`, `toHaveText`) **and** API/network checks (`waitForResponse`, status codes, GraphQL `errors === undefined`).
5. Saves the clean spec to `tests/e2e/<module>/<feature>.spec.js` and deletes `tests/raw-codegen.spec.js`.

### 5. Run & Share Report
```powershell
# Run in live headed browser to verify visually:
npm run test:live -- tests/e2e/<module>/<feature>.spec.js

# Open HTML report with screenshots & traces:
npm run test:report
```

## Adapting to a New Project / UAT Environment
- Set `BASE_URL=<uat-url>` in `.env` (defaults to `http://localhost:8000` in `playwright.config.js`).
- Organize modules cleanly under `pages/<module>/` and `tests/e2e/<module>/`.
