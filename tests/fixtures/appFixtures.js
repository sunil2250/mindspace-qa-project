import { test as base, expect } from '@playwright/test';
import { installMindspaceMocks, loginMockedUser } from './apiMocks.js';
import { NotesPage } from '../../pages/NotesPage.js';
import { BillingPage } from '../../pages/BillingPage.js';
import { AdminPage } from '../../pages/AdminPage.js';
import { SearchPage } from '../../pages/SearchPage.js';

/**
 * Custom Playwright fixtures providing pre-authenticated Mindspace sessions,
 * Page Object Models, and automatic uncaught pageerror assertions.
 */
export const test = base.extend({
    mockState: async ({ page }, use) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));
        const state = await installMindspaceMocks(page);
        await use(state);
        expect(pageErrors, 'Expected zero uncaught page errors').toEqual([]);
    },

    authenticatedPage: async ({ page, mockState }, use) => {
        await loginMockedUser(page, mockState);
        await use(page);
    },

    notesPage: async ({ authenticatedPage }, use) => {
        await use(new NotesPage(authenticatedPage));
    },

    billingPage: async ({ authenticatedPage }, use) => {
        await use(new BillingPage(authenticatedPage));
    },

    searchPage: async ({ authenticatedPage }, use) => {
        await use(new SearchPage(authenticatedPage));
    },

    adminPage: async ({ page }, use) => {
        await use(new AdminPage(page));
    },
});

export { expect };

/**
 * Attach a full-page screenshot to the Playwright HTML report after an assertion passes.
 * Call only AFTER waitForResponse / expect(...) so the screenshot captures the verified result.
 */
export async function captureStep(page, testInfo, label) {
    const buffer = await page.screenshot({ fullPage: true });
    await testInfo.attach(label, {
        body: buffer,
        contentType: 'image/png',
    });
}
