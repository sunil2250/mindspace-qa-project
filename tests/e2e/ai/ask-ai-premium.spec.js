import { test, expect } from '@playwright/test';
import { AskAiPremiumPage } from '../../../pages/AskAiPremiumPage.js';
import { GuestPage } from '../../../pages/GuestPage.js';
import { installMindspaceMocks, loginMockedUser } from '../../fixtures/apiMocks.js';

test.describe('Ask AI & Premium', () => {
    test('TC-039: Ask AI rejects empty and whitespace-only question submission', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const askPage = new AskAiPremiumPage(page);

        await askPage.openAskAi();
        await askPage.ask('');

        await expect(askPage.askAnswer).toHaveText('Please enter a question first.');
        await expect(askPage.toasts).toContainText('Please enter a question.');
        expect(state.requests.askai).toHaveLength(0);

        await askPage.ask('   ');
        await expect(askPage.askAnswer).toHaveText('Please enter a question first.');
        expect(state.requests.askai).toHaveLength(0);
    });

    test('TC-040: Non-premium user is gated from Ask AI feature', async ({ page }) => {
        const state = await installMindspaceMocks(page, { isPremium: false });
        await loginMockedUser(page, state);
        const askPage = new AskAiPremiumPage(page);

        await askPage.openAskAi();
        await askPage.ask('Summarize my notes');

        await expect(askPage.askAnswer).toHaveText('Premium access required.');
        await expect(askPage.toasts).toContainText('Premium access required.');
        expect(state.requests.askai).toHaveLength(1);
    });

    test('TC-041: Buy Premium while logged out prompts user to sign in', async ({ page }) => {
        await installMindspaceMocks(page);
        const guestPage = new GuestPage(page);
        const askPage = new AskAiPremiumPage(page);

        await guestPage.goto();
        await guestPage.enterGuestMode();

        // Buy Premium is hidden in Guest Mode UI, and calling buyPremium() without id_token warns to sign in
        await expect(askPage.buyPremiumButton).toBeHidden();
        await page.evaluate(() => buyPremium());

        await expect(askPage.toasts).toContainText('Please sign in to purchase premium.');
        await expect(askPage.mockRazorpayModal).toHaveCount(0);
    });

    test('TC-042: Authenticated Buy Premium opens Razorpay checkout for ₹299', async ({ page }) => {
        const state = await installMindspaceMocks(page, { isPremium: false });
        await loginMockedUser(page, state);
        const askPage = new AskAiPremiumPage(page);

        await expect(askPage.buyPremiumButton).toBeVisible();
        await askPage.clickBuyPremium();

        await expect(askPage.mockRazorpayModal).toBeVisible();
        await expect(askPage.mockRazorpayModal).toHaveAttribute('data-amount', '29900');
        await expect(askPage.mockRazorpayModal).toHaveAttribute('data-currency', 'INR');
    });

    test('TC-043: Authenticated Premium user receives AI answer from Ask AI', async ({ page }) => {
        const state = await installMindspaceMocks(page, { isPremium: true });
        await loginMockedUser(page, state);
        const askPage = new AskAiPremiumPage(page);

        await askPage.openAskAi();
        await expect(askPage.askPage).toBeVisible();
        await askPage.ask('Summarize my notes');

        await expect(askPage.askAnswer).toHaveText('Here is your AI summary.');
        expect(state.requests.askai).toHaveLength(1);
    });
});
