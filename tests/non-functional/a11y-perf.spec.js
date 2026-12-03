import { test, expect } from '../fixtures/appFixtures.js';

test.describe('Accessibility (a11y) & Performance Budget QA', () => {
    test('TC-124: Zero failed local static assets, ARIA live regions/dialogs & load budget', async ({ page, mockState }) => {
        const failedRequests = [];
        page.on('response', res => {
            if (res.url().startsWith('http://localhost:8000') && res.status() >= 400) {
                failedRequests.push(`${res.status()} ${res.url()}`);
            }
        });

        const start = Date.now();
        await page.goto('/');
        await page.locator('#username').fill(mockState.user.email);
        await page.locator('#password').fill('ValidPass123!');
        await page.getByRole('button', { name: 'Sign in', exact: true }).click();
        await page.locator('#app').waitFor({ state: 'visible' });
        const elapsedMs = Date.now() - start;

        expect(failedRequests).toEqual([]);
        expect(elapsedMs).toBeLessThan(8000);

        // ARIA live regions
        await expect(page.locator('#toasts')).toHaveAttribute('aria-live', 'polite');
        await expect(page.locator('#passwordStrength')).toHaveAttribute('aria-live', 'polite');

        // ARIA dialog roles & accessible labels
        const dialogs = [
            { id: '#commandPalette', label: 'Command Palette' },
            { id: '#importModal', label: 'Import Notes JSON' },
            { id: '#collectionsModal', label: 'Manage Collections' },
            { id: '#refundModal', label: 'Request Refund' },
            { id: '#templateModal', label: 'Choose Template' },
            { id: '#shareLinkModal', label: 'Share Note' },
            { id: '#topupModal', label: 'Top up Wallet' },
        ];
        for (const dlg of dialogs) {
            await expect(page.locator(dlg.id)).toHaveAttribute('role', 'dialog');
            await expect(page.locator(dlg.id)).toHaveAttribute('aria-label', dlg.label);
        }

        // Keyboard Escape closes Command Palette (Ctrl+K)
        await page.keyboard.press('Control+k');
        await expect(page.locator('#commandPalette')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#commandPalette')).toBeHidden();

        // Keyboard Escape closes Create Note modal
        await page.locator('[data-action="new"]').first().click();
        await expect(page.locator('#modal')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#modal')).toBeHidden();
    });
});
