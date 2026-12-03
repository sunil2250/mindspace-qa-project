import { test, expect } from '@playwright/test';
import { SearchPage } from '../../../pages/SearchPage.js';
import { installMindspaceMocks, loginMockedUser } from '../../fixtures/apiMocks.js';

test.describe('Knowledge Search & History', () => {
    test('TC-033: Knowledge Search rejects empty query submission and does not record history', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const searchPage = new SearchPage(page);

        await searchPage.open();
        await searchPage.search('');

        await expect(searchPage.searchResult).toHaveText('Please enter something to search.');
        await expect(searchPage.searchHistoryBar).toBeHidden();
        expect(state.requests.search).toHaveLength(0);
    });

    test('TC-034: Knowledge Search with zero matches displays empty state', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const searchPage = new SearchPage(page);

        await searchPage.open();
        await searchPage.search('zzzznonexistent999');

        await expect(searchPage.searchResult).toHaveText('No matching notes found.');
        await expect(searchPage.searchList).toContainText('No notes matched “zzzznonexistent999”.');
    });

    test('TC-035: Knowledge Search returns matching notes with highlighted terms', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const searchPage = new SearchPage(page);

        await searchPage.open();
        await searchPage.search('Cognito');

        await expect(searchPage.searchResult).toHaveText('Found 1 matching note.');
        await expect(searchPage.resultCards).toHaveCount(1);
        await expect(searchPage.searchList.locator('mark')).toHaveText('Cognito');
    });

    test('TC-121a: Search History persists across reload and clicking a chip re-runs search', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const searchPage = new SearchPage(page);

        await searchPage.open();
        await searchPage.search('Cognito');
        await expect(searchPage.searchResult).toHaveText('Found 1 matching note.');
        await expect(searchPage.searchHistoryBar).toBeVisible();
        await expect(searchPage.historyChip('Cognito')).toBeVisible();

        // Reload and verify history persists in UI
        await page.reload();
        await expect(page.locator('#app')).toBeVisible();
        await searchPage.open();
        await expect(searchPage.searchHistoryBar).toBeVisible();
        await expect(searchPage.historyChip('Cognito')).toBeVisible();

        // Search another term, then click the 'Cognito' chip to re-run search
        await searchPage.search('Playwright');
        await expect(searchPage.searchResult).toHaveText('Found 1 matching note.');
        await expect(searchPage.searchList).toContainText('Playwright Study Guide');

        await searchPage.historyChip('Cognito').click();
        await expect(searchPage.searchInput).toHaveValue('Cognito');
        await expect(searchPage.searchResult).toHaveText('Found 1 matching note.');
        await expect(searchPage.searchList).toContainText('AWS Architecture Notes');
        expect(state.requests.search).toEqual(['cognito', 'playwright', 'cognito']);
    });

    test('TC-121b: Search History deduplicates case-insensitively, caps at 5 items, and clears via button', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const searchPage = new SearchPage(page);

        await searchPage.open();

        // Search 6 distinct queries -> only 5 most recent remain (oldest 'alpha' evicted)
        const queries = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta'];
        for (const q of queries) {
            await searchPage.search(q);
            await expect(searchPage.historyChip(q)).toBeVisible();
        }

        await expect(searchPage.historyChipButtons).toHaveCount(5);
        await expect(searchPage.historyChip('alpha')).toHaveCount(0);
        await expect(searchPage.historyChipButtons).toHaveText(['zeta', 'epsilon', 'delta', 'gamma', 'beta']);

        // Case-insensitive deduplication moves 'Beta' to the front without adding a 6th chip
        await searchPage.search('Beta');
        await expect(searchPage.historyChipButtons).toHaveCount(5);
        await expect(searchPage.historyChipButtons).toHaveText(['Beta', 'zeta', 'epsilon', 'delta', 'gamma']);

        // Clear history hides the bar and persists across reload
        await searchPage.clearSearchHistoryBtn.click();
        await expect(searchPage.searchHistoryBar).toBeHidden();
        await expect(searchPage.historyChipButtons).toHaveCount(0);

        await page.reload();
        await expect(page.locator('#app')).toBeVisible();
        await searchPage.open();
        await expect(searchPage.searchHistoryBar).toBeHidden();
    });
});
