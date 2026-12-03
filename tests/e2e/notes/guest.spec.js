import { test, expect } from '@playwright/test';
import { GuestPage } from '../../../pages/GuestPage.js';
import { installMindspaceMocks } from '../../fixtures/apiMocks.js';

test.describe('Guest Mode & Public Notes', () => {
    test('TC-017: Entering Guest Mode hides authenticated controls', async ({ page }) => {
        await installMindspaceMocks(page);
        const guestPage = new GuestPage(page);

        await guestPage.goto();
        await guestPage.enterGuestMode();

        await expect(guestPage.appContainer).toBeVisible();
        await expect(guestPage.guestSidebarInfo).toBeVisible();
        await expect(guestPage.guestNav).toBeVisible();
        await expect(guestPage.newNoteHeaderButton).toBeHidden();
        await expect(guestPage.quickSearchButton).toBeHidden();
        await expect(guestPage.buyPremiumButton).toBeHidden();
        await expect(guestPage.authNav).toBeHidden();

        const mode = await page.evaluate(() => localStorage.getItem('mindspace_mode'));
        expect(mode).toBe('guest');
    });

    test('TC-018: Submitting blank Public Note ID shows validation error', async ({ page }) => {
        await installMindspaceMocks(page);
        const guestPage = new GuestPage(page);

        await guestPage.goto();
        await guestPage.enterGuestMode();
        await guestPage.lookupPublicNote('');

        await expect(guestPage.statusMessage).toHaveText('Please enter a public note ID.');
        await expect(guestPage.publicNoteContent).toBeHidden();
    });

    test('TC-019: Looking up valid public Note ID renders note content', async ({ page }) => {
        await installMindspaceMocks(page);
        const guestPage = new GuestPage(page);

        await guestPage.goto();
        await guestPage.enterGuestMode();
        await guestPage.lookupPublicNote('note-001');

        await expect(guestPage.statusMessage).toHaveText('Note loaded successfully.');
        await expect(guestPage.publicNoteContent).toBeVisible();
        await expect(guestPage.publicNoteTitle).toHaveText('Public Welcome Note');
        await expect(guestPage.publicNoteBody).toHaveText('Welcome to Mindspace shared knowledge.');
    });

    test('TC-020: Looking up non-existent Note ID shows not found error', async ({ page }) => {
        await installMindspaceMocks(page);
        const guestPage = new GuestPage(page);

        await guestPage.goto();
        await guestPage.enterGuestMode();
        await guestPage.lookupPublicNote('note-999');

        await expect(guestPage.statusMessage).toHaveText('Public note not found.');
        await expect(guestPage.publicNoteContent).toBeHidden();
    });

    test('TC-021: Direct ?note= URL auto-loads public note in Guest Mode', async ({ page }) => {
        await installMindspaceMocks(page);
        const guestPage = new GuestPage(page);

        await guestPage.goto('?note=note-001');

        await expect(guestPage.guestSidebarInfo).toBeVisible();
        await expect(guestPage.statusMessage).toHaveText('Note loaded successfully.');
        await expect(guestPage.publicNoteContent).toBeVisible();
        await expect(guestPage.publicNoteTitle).toHaveText('Public Welcome Note');
    });

    test('TC-022: Exiting Guest Mode returns user to Sign In screen', async ({ page }) => {
        await installMindspaceMocks(page);
        const guestPage = new GuestPage(page);

        await guestPage.goto();
        await guestPage.enterGuestMode();
        await expect(guestPage.appContainer).toBeVisible();

        await guestPage.exitWithSignIn();

        await expect(guestPage.appContainer).toBeHidden();
        await expect(guestPage.authSection).toBeVisible();
        const mode = await page.evaluate(() => localStorage.getItem('mindspace_mode'));
        expect(mode).toBeNull();
    });
});
