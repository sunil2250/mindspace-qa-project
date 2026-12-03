import { test, expect } from '@playwright/test';
import { AskAiPremiumPage } from '../../../pages/AskAiPremiumPage.js';
import { SearchPage } from '../../../pages/SearchPage.js';
import { installMindspaceMocks, loginMockedUser } from '../../fixtures/apiMocks.js';

test('AI & Smart Search (TC-066 to TC-068, Single Session)', async ({ page }) => {
    const state = await installMindspaceMocks(page, { isPremium: true });
    await loginMockedUser(page, state);
    await expect(page.locator('#app')).toBeVisible();

    const askPage = new AskAiPremiumPage(page);
    const searchPage = new SearchPage(page);

    await test.step('TC-066/TC-067: Ask AI answers a query from user notes', async () => {
        await askPage.openAskAi();
        await expect(askPage.askPage).toBeVisible();
        await askPage.ask('Summarize my recent notes');
        await expect(askPage.askAnswer).toHaveText('Here is your AI summary.');
        expect(state.requests.askai).toHaveLength(1);
    });

    await test.step('TC-068: Smart Search returns matching notes and AI module is ready', async () => {
        await searchPage.open();
        await expect(searchPage.searchPage).toBeVisible();
        await searchPage.search('Notes');
        await expect(searchPage.searchResult).toHaveText('Found 2 matching notes.');
        await expect(searchPage.resultCards).toHaveCount(2);
        await expect(searchPage.searchList.locator('mark').first()).toBeVisible();

        const aiReady = await page.evaluate(() => Boolean(window.MindspaceHub?.AI));
        expect(aiReady).toBe(true);
    });
});
