import { test, expect } from '@playwright/test';
import { LoginPage } from '../../../pages/LoginPage.js';
import { NotesPage } from '../../../pages/NotesPage.js';

test('Notes & Productivity: Full Edge-Case Demo Suite (Single Window & Session)', async ({ page }) => {
    test.setTimeout(180000);

    let xssDialogTriggered = false;
    page.on('dialog', async (dialog) => {
        xssDialogTriggered = true;
        await dialog.dismiss();
    });

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login('Test1@gmail.com', 'Mindspace123!');

    const notesPage = new NotesPage(page);
    await notesPage.openNotesPage();
    await expect(notesPage.notesPage).toBeVisible();

    const xssTitle = `QA-XSS-<script>alert(1)</script>-${Date.now()}`;

    await test.step('Edge Case 1: Create note with XSS payload (must escape safely, no script execution)', async () => {
        await notesPage.openCreateModal();
        await notesPage.createNote(xssTitle, 'Verifying HTML escaping and persistence');
        await expect(notesPage.notesList).toContainText('QA-XSS-', { timeout: 10000 });
        expect(xssDialogTriggered).toBe(false);
        await page.waitForTimeout(1200);
    });

    await test.step('Edge Case 2: Templates Modal opens and closes cleanly', async () => {
        await page.locator('#openTemplateModalBtn').click();
        await expect(page.locator('#templateModal')).toBeVisible({ timeout: 5000 });
        await page.waitForTimeout(1200);
        await page.locator('#closeTemplateModalBtn, #templateModal button.close').first().click();
        await expect(page.locator('#templateModal')).toBeHidden();
    });

    await test.step('Edge Case 3: Collections Modal opens and displays collections', async () => {
        await page.locator('#manageCollectionsBtn').click();
        await expect(page.locator('#collectionsModal')).toBeVisible({ timeout: 5000 });
        await expect(page.locator('#collectionsList')).toBeVisible();
        await page.waitForTimeout(1200);
        await page.locator('#closeCollectionsModalBtn').click();
        await expect(page.locator('#collectionsModal')).toBeHidden();
    });

    await test.step('Edge Case 4: Public Share Link Modal validates PIN & Expiry controls', async () => {
        await page.locator('#createShareLinkBtn').click();
        await expect(page.locator('#shareLinkModal')).toBeVisible({ timeout: 5000 });
        await page.locator('#shareLinkPin').fill('1234');
        await page.locator('#shareLinkExpiry').selectOption('24');
        await page.waitForTimeout(1200);
        await page.locator('#closeShareLinkModalBtn').click();
        await expect(page.locator('#shareLinkModal')).toBeHidden();
    });

    await test.step('Edge Case 5: Filter with non-matching query & reset Category/Priority filters', async () => {
        const filterInput = page.getByPlaceholder('Filter loaded notes...');
        await filterInput.fill('___NONEXISTENT_999___');
        await page.waitForTimeout(1000);
        await filterInput.fill('');

        await page.locator('#notesCategoryFilter').selectOption({ index: 1 }).catch(() => {});
        await page.locator('#notesCategoryFilter').selectOption('all');
        await page.locator('#notesPriorityFilter').selectOption({ index: 1 }).catch(() => {});
        await page.locator('#notesPriorityFilter').selectOption('all');
        await page.waitForTimeout(1000);
    });

    await test.step('Edge Case 6: Select Page toggles Bulk Toolbar (#bulkToolbar)', async () => {
        const selectPage = page.getByLabel('Select page').first();
        if (await selectPage.isVisible({ timeout: 3000 }).catch(() => false)) {
            await selectPage.check();
            await expect(page.locator('#bulkToolbar')).toBeVisible({ timeout: 5000 });
            await page.waitForTimeout(1200);
            await selectPage.uncheck();
        }
    });

    await test.step('Edge Case 7: Export JSON & Export CSV trigger clean file downloads', async () => {
        const [jsonDownload] = await Promise.all([
            page.waitForEvent('download', { timeout: 10000 }),
            page.locator('#exportNotesJsonBtn').click(),
        ]);
        expect(jsonDownload.suggestedFilename()).toMatch(/\.json$/i);

        const [csvDownload] = await Promise.all([
            page.waitForEvent('download', { timeout: 10000 }),
            page.locator('#exportNotesCsvBtn').click(),
        ]);
        expect(csvDownload.suggestedFilename()).toMatch(/\.csv$/i);
        await page.waitForTimeout(1200);
    });
});
