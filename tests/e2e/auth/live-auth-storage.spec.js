import { test, expect } from '@playwright/test';

test.describe('Live Authenticated Session via storageState', () => {
    test('LIVE-001: Reuses saved storageState from auth.setup.js without re-logging in', async ({ page }) => {
        test.skip(!process.env.TEST_USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env for live auth.setup.js');

        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        await page.goto('/');
        await expect(page.locator('#app')).toBeVisible();
        await expect(page.locator('#auth')).toBeHidden();
        await expect(page.locator('#welcome')).toContainText('Welcome');
        await expect(page.locator('#notesResult')).toContainText('loaded', { timeout: 20000 });
        expect(pageErrors).toEqual([]);
    });
});
