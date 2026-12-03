// @ts-check
import { defineConfig, devices } from '@playwright/test';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// Load .env automatically if present (Node 20.12+)
try { process.loadEnvFile(); } catch {}

/**
 * @see https://playwright.dev/docs/test-configuration
 */
export default defineConfig({
  testDir: './tests',
  testIgnore: /raw-codegen\.spec\.js/,
  /* Give slow-motion runs enough time to complete multi-step flows */
  timeout: 60_000,
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: [
    ['list'],
    ['html'],
    ['./reporters/teamReporter.js'],
  ],
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    baseURL: process.env.BASE_URL || 'http://localhost:8000',

    /* Human-visible delay between Playwright actions (override with SLOW_MO=0) */
    launchOptions: {
      slowMo: Number(process.env.SLOW_MO ?? 900),
    },

    /* Capture a full-page screenshot at the end of every test (both pass and fail) */
    screenshot: { mode: 'on', fullPage: true },

    /* Collect full DOM/network trace for every test in the HTML report */
    trace: 'on',
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'setup',
      testMatch: /.*\.setup\.js/,
    },

    {
      name: 'api',
      testMatch: /tests\/api\/.*\.spec\.js/,
      use: {
        screenshot: 'off',
      },
    },

    {
      name: 'chromium',
      testIgnore: [/.*\.setup\.js/, /live-auth-.*\.spec\.js/, /tests\/api\/.*\.spec\.js/],
      use: { ...devices['Desktop Chrome'] },
    },

    {
      name: 'chromium-auth',
      testMatch: /live-auth-.*\.spec\.js/,
      dependencies: ['setup'],
      use: {
        ...devices['Desktop Chrome'],
        storageState: 'playwright/.auth/user.json',
      },
    },

    {
      name: 'firefox',
      testIgnore: [/.*\.setup\.js/, /live-auth-.*\.spec\.js/, /tests\/api\/.*\.spec\.js/],
      use: { ...devices['Desktop Firefox'] },
    },

    {
      name: 'webkit',
      testIgnore: [/.*\.setup\.js/, /live-auth-.*\.spec\.js/, /tests\/api\/.*\.spec\.js/],
      use: { ...devices['Desktop Safari'] },
    },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  webServer: {
    command: 'npm run start',
    url: 'http://localhost:8000',
    reuseExistingServer: !process.env.CI,
  },
});

