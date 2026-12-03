import { test, expect } from '../../fixtures/appFixtures.js';
import { NotesPage } from '../../../pages/NotesPage.js';
import { installMindspaceMocks, loginMockedUser } from '../../fixtures/apiMocks.js';

function makeManyNotes(count) {
    return Array.from({ length: count }, (_, i) => ({
        userId: 'user-123',
        noteId: `n-bulk-${i + 1}`,
        title: `Topic ${String(i + 1).padStart(2, '0')} Note`,
        content: `Detailed study content for item ${i + 1}.`,
        createdAt: `2026-10-${String((i % 28) + 1).padStart(2, '0')}T10:00:00Z`,
        updatedAt: `2026-10-${String((i % 28) + 1).padStart(2, '0')}T10:00:00Z`,
    }));
}

test.describe('Dashboard & Notes CRUD', () => {
    test('TC-023: Dashboard displays accurate user note and PDF counts', async ({ notesPage }) => {
        await expect(notesPage.welcomeHeading).toHaveText('Welcome, Test');
        await expect(notesPage.noteCount).toHaveText('2');
        await expect(notesPage.pdfCount).toHaveText('1');
        await expect(notesPage.dashboardNotes.locator('.action')).toHaveCount(3);
    });

    test('TC-024: Create Note modal validates blank title and content', async ({ notesPage }) => {
        await notesPage.openCreateModal();
        await notesPage.createNote('', '');

        await expect(notesPage.noteCreateResult).toHaveText('Please enter title and content.');
        await expect(notesPage.createModal).toBeVisible();
        await expect(notesPage.noteCount).toHaveText('2');
    });

    test('TC-025: Create Note saves valid note and increments counter', async ({ notesPage }) => {
        await notesPage.openCreateModal();
        await notesPage.createNote('Release Checklist', 'Verify all smoke tests pass.');

        await expect(notesPage.toasts).toContainText('Note created.');
        await expect(notesPage.createModal).toBeHidden({ timeout: 5000 });
        await expect(notesPage.noteCount).toHaveText('3');

        await notesPage.openNotesPage();
        await expect(notesPage.notesList).toContainText('Release Checklist');
    });

    test('TC-026: Edit Note pre-populates fields and saves changes', async ({ notesPage }) => {
        await notesPage.openNotesPage();
        await notesPage.openEditModalForNote('n-101');

        await expect(notesPage.editModal).toBeVisible();
        await expect(notesPage.editNoteTitleInput).toHaveValue('AWS Architecture Notes');
        await expect(notesPage.editNoteContentInput).toHaveValue(
            'Cognito handles authentication and AppSync serves GraphQL.'
        );

        await notesPage.saveEditedNote('Updated AWS Notes', 'Updated AppSync and Cognito summary.');

        await expect(notesPage.toasts).toContainText('Note updated.');
        await expect(notesPage.editModal).toBeHidden({ timeout: 5000 });
        await expect(notesPage.notesList).toContainText('Updated AWS Notes');
        await expect(notesPage.notesList).toContainText('Updated AppSync and Cognito summary.');
    });

    test('TC-027: Delete Note confirmation handles Cancel vs OK', async ({ notesPage, authenticatedPage }) => {
        await notesPage.openNotesPage();
        await expect(notesPage.notesList).toContainText('AWS Architecture Notes');

        // Cancel deletion
        authenticatedPage.once('dialog', dialog => dialog.dismiss());
        await notesPage.clickDeleteForNote('n-101');
        await expect(notesPage.notesList).toContainText('AWS Architecture Notes');
        await expect(notesPage.noteCount).toHaveText('2');

        // Confirm deletion
        authenticatedPage.once('dialog', dialog => dialog.accept());
        await notesPage.clickDeleteForNote('n-101');
        await expect(notesPage.toasts).toContainText('Note deleted successfully.');
        await expect(notesPage.notesList).not.toContainText('AWS Architecture Notes');
        await expect(notesPage.noteCount).toHaveText('1');
    });

    test('TC-028: Live search filter dynamically filters notes list', async ({ notesPage }) => {
        await notesPage.openNotesPage();
        await expect(notesPage.noteCards).toHaveCount(3);

        await notesPage.notesFilter.fill('Playwright');
        await expect(notesPage.noteCards).toHaveCount(1);
        await expect(notesPage.notesList).toContainText('Playwright Study Guide');

        await notesPage.notesFilter.fill('');
        await expect(notesPage.noteCards).toHaveCount(3);
    });

    test('TC-029: Toggle Favorite star syncs note with Favorites tab', async ({ notesPage }) => {
        await notesPage.openNotesPage();
        await notesPage.toggleFavoriteForNote('n-101');

        await notesPage.openFavoritesPage();
        await expect(notesPage.favoriteCards).toHaveCount(1);
        await expect(notesPage.favoritesList).toContainText('AWS Architecture Notes');

        // Toggle off and verify removal
        await notesPage.openNotesPage();
        await notesPage.toggleFavoriteForNote('n-101');
        await notesPage.openFavoritesPage();
        await expect(notesPage.favoriteCards).toHaveCount(0);
        await expect(notesPage.favoritesList).toContainText('No favorites yet.');
    });
});

test.describe('Workspace Organization, Filtering, Pagination & Bulk Actions', () => {
    test('TC-101: Create note with Category, Priority, Tags & Pin persists across reload', async ({ notesPage, authenticatedPage }) => {
        await notesPage.openCreateModal();
        await notesPage.noteTitleInput.fill('Incident Runbook');
        await notesPage.noteCategorySelect.selectOption('Work');
        await notesPage.notePrioritySelect.selectOption('High');
        await notesPage.noteTagsInput.fill('aws, sre, AWS, prod');
        await notesPage.notePinnedCheckbox.check();
        await notesPage.noteContentInput.fill('Step-by-step rollback checklist.');

        await expect(notesPage.noteTitleCount).toHaveText('16 / 500');
        await notesPage.createNoteSubmit.click();
        await expect(notesPage.createModal).toBeHidden({ timeout: 5000 });

        await notesPage.openNotesPage();
        const firstCard = notesPage.noteCards.first();
        await expect(firstCard).toContainText('Incident Runbook');
        await expect(firstCard).toContainText('Work');
        await expect(firstCard).toContainText('High');
        await expect(firstCard).toContainText('Pinned');
        await expect(firstCard).toContainText('#aws');
        await expect(firstCard).toContainText('#sre');
        await expect(firstCard).toContainText('#prod');
        // Duplicate "AWS" tag is deduplicated
        await expect(firstCard.locator('.tag-chip')).toHaveCount(3);

        await authenticatedPage.reload();
        await notesPage.openNotesPage();
        await expect(notesPage.noteCards.first()).toContainText('Incident Runbook');
        await expect(notesPage.noteCards.first()).toContainText('Pinned');
    });

    test('TC-102: Multi-criteria filtering by Category, Priority, Type, and Sort order', async ({ notesPage, authenticatedPage }) => {
        await notesPage.openNotesPage();

        // Set metadata for n-101 and n-102 visibly via Edit modal
        await notesPage.openEditModalForNote('n-101');
        await notesPage.editNoteCategorySelect.selectOption('Work');
        await notesPage.editNotePrioritySelect.selectOption('High');
        await notesPage.editNoteTagsInput.fill('aws');
        await notesPage.editNoteSubmit.click();
        await expect(notesPage.editModal).toBeHidden({ timeout: 5000 });

        await notesPage.openEditModalForNote('n-102');
        await notesPage.editNoteCategorySelect.selectOption('Study');
        await notesPage.editNotePrioritySelect.selectOption('Low');
        await notesPage.editNoteTagsInput.fill('qa');
        await notesPage.editNoteSubmit.click();
        await expect(notesPage.editModal).toBeHidden({ timeout: 5000 });

        // PDF items have no Edit modal; seed pdf-201 metadata cleanly so Study + PDF filter can be verified
        await authenticatedPage.evaluate(() => {
            const meta = JSON.parse(localStorage.getItem('mindspace_note_meta') || '{}');
            meta['pdf-201'] = { category: 'Study', priority: 'Medium', tags: ['ml'], pinned: false };
            localStorage.setItem('mindspace_note_meta', JSON.stringify(meta));
        });
        await authenticatedPage.reload();
        await notesPage.openNotesPage();

        await notesPage.notesCategoryFilter.selectOption('Study');
        await expect(notesPage.noteCards).toHaveCount(2);

        await notesPage.notesTypeFilter.selectOption('pdf');
        await expect(notesPage.noteCards).toHaveCount(1);
        await expect(notesPage.notesList).toContainText('Machine Learning Study Notes.pdf');

        await notesPage.notesCategoryFilter.selectOption('all');
        await notesPage.notesTypeFilter.selectOption('all');
        await notesPage.notesSort.selectOption('title_asc');
        await expect(notesPage.noteCards.first()).toContainText('AWS Architecture Notes');

        await notesPage.notesPriorityFilter.selectOption('High');
        await expect(notesPage.noteCards).toHaveCount(1);
        await expect(notesPage.noteCards.first()).toContainText('AWS Architecture Notes');
    });

    test('TC-103: Pagination navigates across 15 seeded notes and supports page-size switching', async ({ page }) => {
        const state = await installMindspaceMocks(page, { notes: makeManyNotes(15) });
        await loginMockedUser(page, state);
        const notesPage = new NotesPage(page);

        await notesPage.openNotesPage();
        await expect(notesPage.notesPagination).toBeVisible();
        await expect(notesPage.notesPageInfo).toHaveText('Page 1 of 3');
        await expect(notesPage.noteCards).toHaveCount(6);
        await expect(notesPage.prevNotesPage).toBeDisabled();

        await notesPage.nextNotesPage.click();
        await expect(notesPage.notesPageInfo).toHaveText('Page 2 of 3');
        await expect(notesPage.noteCards).toHaveCount(6);

        await notesPage.nextNotesPage.click();
        await expect(notesPage.notesPageInfo).toHaveText('Page 3 of 3');
        await expect(notesPage.noteCards).toHaveCount(3);
        await expect(notesPage.nextNotesPage).toBeDisabled();

        await notesPage.notesPageSize.selectOption('12');
        await expect(notesPage.notesPageInfo).toHaveText('Page 1 of 2');
        await expect(notesPage.noteCards).toHaveCount(12);
        await notesPage.nextNotesPage.click();
        await expect(notesPage.notesPageInfo).toHaveText('Page 2 of 2');
        await expect(notesPage.noteCards).toHaveCount(3);

        await notesPage.notesPageSize.selectOption('all');
        await expect(notesPage.notesPagination).toBeHidden();
        await expect(notesPage.noteCards).toHaveCount(15);
    });

    test('TC-104: Bulk select, bulk move category, bulk favorite, and JSON/CSV export downloads', async ({ notesPage, authenticatedPage }) => {
        await notesPage.openNotesPage();
        await notesPage.selectAllNotes.check();
        await expect(notesPage.bulkToolbar).toBeVisible();
        await expect(notesPage.bulkSelectedCount).toHaveText('3 selected');

        await notesPage.bulkCategorySelect.selectOption('Work');
        await notesPage.bulkApplyCategoryBtn.click();
        await expect(notesPage.toasts).toContainText('Moved 3 note(s) to Work.');
        for (const card of await notesPage.noteCards.all()) {
            await expect(card).toContainText('Work');
        }

        await notesPage.bulkFavoriteBtn.click();
        await notesPage.openFavoritesPage();
        await expect(notesPage.favoriteCards).toHaveCount(3);

        await notesPage.openNotesPage();
        const jsonDownloadPromise = authenticatedPage.waitForEvent('download');
        await notesPage.exportNotesJsonBtn.click();
        const jsonDownload = await jsonDownloadPromise;
        expect(jsonDownload.suggestedFilename()).toBe('mindspace-notes.json');

        const csvDownloadPromise = authenticatedPage.waitForEvent('download');
        await notesPage.exportNotesCsvBtn.click();
        const csvDownload = await csvDownloadPromise;
        expect(csvDownload.suggestedFilename()).toBe('mindspace-notes.csv');
    });

    test('TC-105: Soft-delete to Trash with Toast Undo and Trash view Restore', async ({ notesPage, authenticatedPage }) => {
        await notesPage.openNotesPage();
        await expect(notesPage.noteCards).toHaveCount(3);

        await notesPage.notesList.locator('button[data-trash="n-101"]').click();
        await expect(notesPage.noteCards).toHaveCount(2);
        await expect(notesPage.noteCount).toHaveText('1');
        await expect(notesPage.toasts).toContainText('Note moved to Trash.');

        // Undo from toast restores immediately
        await authenticatedPage.locator('#toastUndoBtn').click();
        await expect(notesPage.noteCards).toHaveCount(3);
        await expect(notesPage.noteCount).toHaveText('2');

        // Move to Trash again, switch to Trash view, and restore from card button
        await notesPage.notesList.locator('button[data-trash="n-101"]').click();
        await notesPage.notesViewMode.selectOption('trash');
        await expect(notesPage.noteCards).toHaveCount(1);
        await expect(notesPage.notesList).toContainText('AWS Architecture Notes');

        await notesPage.notesList.locator('button[data-restore="n-101"]').click();
        await expect(notesPage.notesList).toContainText('Trash is empty.');

        await notesPage.notesViewMode.selectOption('active');
        await expect(notesPage.noteCards).toHaveCount(3);
    });

    test('TC-127: Trashing sole note on Page 2 collapses pagination to Page 1 and Toast Undo restores Page 2', async ({ page }) => {
        const pageErrors = [];
        page.on('pageerror', err => pageErrors.push(err.message));

        const sevenNotes = Array.from({ length: 7 }, (_, i) => ({
            userId: 'user-123',
            noteId: `n-page-${i + 1}`,
            title: `Paginated Note ${String(i + 1).padStart(2, '0')}`,
            content: `Content for paginated note ${i + 1}`,
            createdAt: `2026-10-${String(10 + i).padStart(2, '0')}T10:00:00Z`,
            updatedAt: `2026-10-${String(10 + i).padStart(2, '0')}T10:00:00Z`,
        }));

        const state = await installMindspaceMocks(page, { notes: sevenNotes });
        await loginMockedUser(page, state);
        const notesPage = new NotesPage(page);

        await notesPage.openNotesPage();
        await expect(notesPage.noteCount).toHaveText('7');
        await expect(notesPage.notesPagination).toBeVisible();
        await expect(notesPage.notesPageInfo).toHaveText('Page 1 of 2');

        // Navigate to Page 2 where only 1 note resides
        await notesPage.nextNotesPage.click();
        await expect(notesPage.notesPageInfo).toHaveText('Page 2 of 2');
        await expect(notesPage.noteCards).toHaveCount(1);

        // Trash the sole note on Page 2 -> pagination must collapse to Page 1 (no empty Page 2)
        await notesPage.noteCards.locator('[data-trash]').first().click();
        await expect(notesPage.noteCount).toHaveText('6');
        await expect(notesPage.notesPagination).toBeHidden();
        await expect(notesPage.noteCards).toHaveCount(6);

        // Click Undo on the toast -> note is restored and Page 2 returns
        const undoBtn = page.locator('#toasts button', { hasText: 'Undo' });
        await expect(undoBtn).toBeVisible();
        await undoBtn.click();

        await expect(notesPage.noteCount).toHaveText('7');
        await expect(notesPage.notesPagination).toBeVisible();
        await expect(notesPage.notesPageInfo).toHaveText('Page 1 of 2');
        expect(pageErrors).toEqual([]);
    });

    test('TC-106: Edit modal Unsaved-Changes Guard protects dirty edits on Cancel and Escape', async ({ notesPage, authenticatedPage }) => {
        await notesPage.openNotesPage();
        await notesPage.openEditModalForNote('n-101');
        await expect(notesPage.editModal).toBeVisible();

        // Clean close works without warning
        await notesPage.editModal.locator('button[data-action="close"]').first().click();
        await expect(notesPage.editModal).toBeHidden();

        // Dirty close triggers unsaved guard
        await notesPage.openEditModalForNote('n-101');
        await notesPage.editNoteTitleInput.fill('Unsaved Draft Title');
        await authenticatedPage.keyboard.press('Escape');
        await expect(notesPage.editUnsavedGuard).toBeVisible();
        await expect(notesPage.editModal).toBeVisible();

        // Keep editing retains draft
        await notesPage.keepEditingBtn.click();
        await expect(notesPage.editUnsavedGuard).toBeHidden();
        await expect(notesPage.editNoteTitleInput).toHaveValue('Unsaved Draft Title');

        // Discard closes modal without mutating saved note
        await notesPage.editModal.getByRole('button', { name: 'Cancel' }).click();
        await notesPage.confirmDiscardEditBtn.click();
        await expect(notesPage.editModal).toBeHidden();
        await expect(notesPage.notesList).toContainText('AWS Architecture Notes');
        await expect(notesPage.notesList).not.toContainText('Unsaved Draft Title');
    });

    test('TC-107: Command Palette (Ctrl+K) opens, filters, navigates, and closes on Escape', async ({ notesPage, authenticatedPage }) => {
        await authenticatedPage.keyboard.press('Control+k');
        await expect(notesPage.commandPalette).toBeVisible();
        await authenticatedPage.keyboard.press('Escape');
        await expect(notesPage.commandPalette).toBeHidden();

        await notesPage.commandPaletteBtn.click();
        await expect(notesPage.commandPalette).toBeVisible();
        await notesPage.commandInput.fill('billing');
        await authenticatedPage.keyboard.press('Enter');
        await expect(notesPage.commandPalette).toBeHidden();
        await expect(authenticatedPage.locator('#billingPage')).toBeVisible();
    });
});

test.describe('Enterprise Workspace: Version History, Markdown, JSON Import, Collections & Multi-Tab Sync', () => {
    test('TC-118: Note Version History handles empty state, multiple revisions, metadata restore & cancel-without-save', async ({ notesPage }) => {
        await notesPage.openNotesPage();

        // Empty state before any edit
        await notesPage.openEditModalForNote('n-101');
        await expect(notesPage.editVersionCount).toHaveText('0');
        await notesPage.toggleEditHistoryBtn.click();
        await expect(notesPage.editVersionHistory).toBeVisible();
        await expect(notesPage.editVersionsList).toContainText('No previous revisions yet. Save an edit to create one.');

        // Edit #1 -> creates v1 snapshot (original note)
        await notesPage.editNoteTitleInput.fill('AWS Architecture v2');
        await notesPage.editNoteContentInput.fill('Second revision content.');
        await notesPage.editNoteCategorySelect.selectOption('Work');
        await notesPage.editNotePrioritySelect.selectOption('High');
        await notesPage.editNoteTagsInput.fill('aws, v2tag');
        await notesPage.editNotePinnedCheckbox.check();
        await notesPage.editNoteSubmit.click();
        await expect(notesPage.editModal).toBeHidden({ timeout: 5000 });

        // Edit #2 -> creates v2 snapshot (AWS Architecture v2 + Work/High/tags/pinned)
        await notesPage.openEditModalForNote('n-101');
        await expect(notesPage.editVersionCount).toHaveText('1');
        await notesPage.editNoteTitleInput.fill('AWS Architecture v3');
        await notesPage.editNoteContentInput.fill('Third revision content.');
        await notesPage.editNoteCategorySelect.selectOption('Study');
        await notesPage.editNotePrioritySelect.selectOption('Low');
        await notesPage.editNoteTagsInput.fill('v3tag');
        await notesPage.editNotePinnedCheckbox.uncheck();
        await notesPage.editNoteSubmit.click();
        await expect(notesPage.editModal).toBeHidden({ timeout: 5000 });

        // Open Edit modal -> 2 versions (v2 newest, v1 oldest)
        await notesPage.openEditModalForNote('n-101');
        await expect(notesPage.editVersionCount).toHaveText('2');
        await notesPage.toggleEditHistoryBtn.click();
        await expect(notesPage.editVersionsList).toContainText('v2 · AWS Architecture v2');
        await expect(notesPage.editVersionsList).toContainText('v1 · AWS Architecture Notes');

        // Restore v2 -> verify metadata restored in form fields, then Cancel without saving
        await notesPage.editVersionsList.locator('[data-restore-version]').nth(0).click();
        await expect(notesPage.editNoteTitleInput).toHaveValue('AWS Architecture v2');
        await expect(notesPage.editNoteContentInput).toHaveValue('Second revision content.');
        await expect(notesPage.editNoteCategorySelect).toHaveValue('Work');
        await expect(notesPage.editNotePrioritySelect).toHaveValue('High');
        await expect(notesPage.editNoteTagsInput).toHaveValue('aws, v2tag');
        await expect(notesPage.editNotePinnedCheckbox).toBeChecked();

        await notesPage.toggleEditHistoryBtn.click();
        await expect(notesPage.editVersionHistory).toBeHidden();
        await notesPage.editModal.getByRole('button', { name: 'Cancel' }).click();
        await notesPage.confirmDiscardEditBtn.click();
        await expect(notesPage.editModal).toBeHidden();
        // Saved note must remain v3 because we discarded without saving
        await expect(notesPage.notesList).toContainText('AWS Architecture v3');

        // Re-open, restore older v1 revision, and Save
        await notesPage.openEditModalForNote('n-101');
        await notesPage.toggleEditHistoryBtn.click();
        await notesPage.editVersionsList.locator('[data-restore-version]').nth(1).click();
        await expect(notesPage.editNoteTitleInput).toHaveValue('AWS Architecture Notes');
        await expect(notesPage.editNoteCategorySelect).toHaveValue('General');
        await expect(notesPage.editNotePrioritySelect).toHaveValue('Medium');
        await expect(notesPage.editNotePinnedCheckbox).not.toBeChecked();
        await notesPage.toggleEditHistoryBtn.click();
        await notesPage.editNoteSubmit.click();
        await expect(notesPage.editModal).toBeHidden({ timeout: 5000 });
        await expect(notesPage.notesList).toContainText('AWS Architecture Notes');
    });

    test('TC-119: Markdown Preview renders safe HTML, escapes script & img XSS, handles empty/200+ words & Edit modal preview', async ({ notesPage, authenticatedPage }) => {
        // Create modal: empty state & 0 words
        await notesPage.openCreateModal();
        await expect(notesPage.noteWritingStats).toHaveText('0 words · ~1 min read');
        await notesPage.noteModePreviewBtn.click();
        await expect(notesPage.noteMarkdownPreview).toBeVisible();
        await expect(notesPage.noteMarkdownPreview).toContainText('Nothing to preview yet.');

        // Switch back to Write mode
        await notesPage.noteModeWriteBtn.click();
        await expect(notesPage.noteMarkdownPreview).toBeHidden();
        await expect(notesPage.noteContentInput).toBeVisible();

        // Fill >200 words + Markdown + <script> and <img onerror> XSS payloads
        const fillerWords = Array.from({ length: 200 }, (_, i) => `word${i + 1}`).join(' ');
        const mdContent = `# Heading One\n**Bold Text** and \`code_snippet\`\n- Item A\n<script>window.__mdXss=1</script>\n<img src=x onerror="window.__imgXss=1">\n${fillerWords}`;
        await notesPage.noteTitleInput.fill('Markdown Spec');
        await notesPage.noteContentInput.fill(mdContent);
        await expect(notesPage.noteWritingStats).toContainText('~2 min read');

        await notesPage.noteModePreviewBtn.click();
        await expect(notesPage.noteMarkdownPreview.locator('h3')).toHaveText('Heading One');
        await expect(notesPage.noteMarkdownPreview.locator('strong')).toHaveText('Bold Text');
        await expect(notesPage.noteMarkdownPreview.locator('code')).toHaveText('code_snippet');
        await expect(notesPage.noteMarkdownPreview.locator('li')).toHaveText('Item A');
        const xssState = await authenticatedPage.evaluate(() => ({
            scriptXss: window.__mdXss,
            imgXss: window.__imgXss,
        }));
        expect(xssState).toEqual({ scriptXss: undefined, imgXss: undefined });

        await notesPage.createModal.locator('button[data-action="close"]').first().click();
        await expect(notesPage.createModal).toBeHidden();

        // Edit modal: preview & stats + switching back to Write mode
        await notesPage.openNotesPage();
        await notesPage.openEditModalForNote('n-101');
        await expect(notesPage.editWritingStats).toContainText('words · ~1 min read');
        await notesPage.editNoteContentInput.fill('## Edit Heading\n**Updated Bold**');
        await notesPage.editModePreviewBtn.click();
        await expect(notesPage.editMarkdownPreview).toBeVisible();
        await expect(notesPage.editMarkdownPreview.locator('h4')).toHaveText('Edit Heading');
        await expect(notesPage.editMarkdownPreview.locator('strong')).toHaveText('Updated Bold');

        await notesPage.editModeWriteBtn.click();
        await expect(notesPage.editMarkdownPreview).toBeHidden();
        await expect(notesPage.editNoteContentInput).toBeVisible();
    });

    test('TC-120: JSON Backup Import validates missing/corrupt/empty/non-array files, skips invalid items, and supports Skip vs Overwrite', async ({ notesPage, authenticatedPage }) => {
        await notesPage.openNotesPage();
        await notesPage.openImportModalBtn.click();

        // No file selected
        await notesPage.runImportBtn.click();
        await expect(notesPage.importResult).toHaveText('Please select a JSON backup file.');

        // Corrupt JSON
        await notesPage.importNotesFile.setInputFiles({
            name: 'broken.json',
            mimeType: 'application/json',
            buffer: Buffer.from('{bad json'),
        });
        await notesPage.runImportBtn.click();
        await expect(notesPage.importResult).toContainText('Import failed:');

        // Valid non-array JSON
        await notesPage.importNotesFile.setInputFiles({
            name: 'object.json',
            mimeType: 'application/json',
            buffer: Buffer.from('{"title":"Not an array"}'),
        });
        await notesPage.runImportBtn.click();
        await expect(notesPage.importResult).toHaveText('Invalid backup: expected a non-empty JSON array of notes.');

        // Empty array JSON
        await notesPage.importNotesFile.setInputFiles({
            name: 'empty.json',
            mimeType: 'application/json',
            buffer: Buffer.from('[]'),
        });
        await notesPage.runImportBtn.click();
        await expect(notesPage.importResult).toHaveText('Invalid backup: expected a non-empty JSON array of notes.');

        // Backup with 1 duplicate, 1 new note, and 2 invalid items (missing title or content)
        const backup = [
            { title: 'AWS Architecture Notes', content: 'Overwritten content', category: 'Work', priority: 'High', tags: ['imported', 'dr'], pinned: true },
            { title: 'Imported Disaster Recovery', content: 'Multi-region failover plan.', category: 'Work', priority: 'High', tags: ['sre'], pinned: false },
            { title: '', content: 'Missing title should be skipped' },
            { title: 'Missing content should be skipped', content: '' },
        ];
        await notesPage.importNotesFile.setInputFiles({
            name: 'backup.json',
            mimeType: 'application/json',
            buffer: Buffer.from(JSON.stringify(backup)),
        });
        await notesPage.importConflictMode.selectOption('skip');
        await notesPage.runImportBtn.click();
        await expect(notesPage.importResult).toHaveText('Import complete: 1 imported, 3 skipped.');

        // Overwrite mode updates existing duplicate & metadata, while still skipping invalid items
        await notesPage.importConflictMode.selectOption('overwrite');
        await notesPage.runImportBtn.click();
        await expect(notesPage.importResult).toHaveText('Import complete: 2 imported, 2 skipped.');

        await authenticatedPage.locator('#cancelImportBtn').click();
        await expect(notesPage.importModal).toBeHidden();
        await expect(notesPage.notesList).toContainText('Imported Disaster Recovery');

        const overwrittenCard = notesPage.noteCards.filter({ hasText: 'AWS Architecture Notes' });
        await expect(overwrittenCard).toContainText('Overwritten content');
        await expect(overwrittenCard).toContainText('Work');
        await expect(overwrittenCard).toContainText('High');
        await expect(overwrittenCard).toContainText('Pinned');
        await expect(overwrittenCard).toContainText('#imported');
        await expect(overwrittenCard).toContainText('#dr');
    });

    test('TC-121: Custom Collections CRUD, validation, removal & clickable #Tag chip filtering', async ({ notesPage, searchPage, authenticatedPage }) => {
        await notesPage.openNotesPage();

        // Validation: blank & <2 chars, case-insensitive duplicate against default "Work"
        await notesPage.manageCollectionsBtn.click();
        await notesPage.newCollectionName.fill('   ');
        await notesPage.addCollectionBtn.click();
        await expect(notesPage.collectionsStatus).toHaveText('Collection name must be at least 2 characters.');

        await notesPage.newCollectionName.fill('A');
        await notesPage.addCollectionBtn.click();
        await expect(notesPage.collectionsStatus).toHaveText('Collection name must be at least 2 characters.');

        await notesPage.newCollectionName.fill('work');
        await notesPage.addCollectionBtn.click();
        await expect(notesPage.collectionsStatus).toHaveText('Collection already exists.');

        // Create custom collection + case-insensitive duplicate validation
        await notesPage.newCollectionName.fill('Patriot Pay QA');
        await notesPage.addCollectionBtn.click();
        await expect(notesPage.collectionsStatus).toHaveText('Collection "Patriot Pay QA" added.');
        await notesPage.newCollectionName.fill('patriot pay qa');
        await notesPage.addCollectionBtn.click();
        await expect(notesPage.collectionsStatus).toHaveText('Collection already exists.');
        await authenticatedPage.locator('#closeCollectionsModalBtn').click();

        // Create note in custom collection with tag, click #tag chip to filter
        await notesPage.openCreateModal();
        await notesPage.noteTitleInput.fill('Ledger Check');
        await notesPage.noteCategorySelect.selectOption('Patriot Pay QA');
        await notesPage.noteTagsInput.fill('ledger, fintech');
        await notesPage.noteContentInput.fill('Verify double-entry accounting.');
        await notesPage.createNoteSubmit.click();
        await expect(notesPage.createModal).toBeHidden({ timeout: 5000 });

        await notesPage.notesList.locator('[data-tag-filter="ledger"]').first().click();
        await expect(notesPage.activeTagBar).toBeVisible();
        await expect(notesPage.activeTagLabel).toHaveText('#ledger');
        await expect(notesPage.noteCards).toHaveCount(1);

        await notesPage.clearTagFilterBtn.click();
        await expect(notesPage.activeTagBar).toBeHidden();
        await expect(notesPage.noteCards).toHaveCount(4);

        // Remove custom collection via [data-delete-collection]
        await notesPage.manageCollectionsBtn.click();
        await notesPage.collectionsList.locator('[data-delete-collection="Patriot Pay QA"]').click();
        await expect(notesPage.toasts).toContainText('Removed collection "Patriot Pay QA".');
        await expect(notesPage.collectionsList).not.toContainText('Patriot Pay QA');
        await authenticatedPage.locator('#closeCollectionsModalBtn').click();
        await expect(notesPage.notesCategoryFilter.locator('option', { hasText: 'Patriot Pay QA' })).toHaveCount(0);

        // Search History persistence & clear
        await searchPage.open();
        await searchPage.search('Ledger');
        await expect(authenticatedPage.locator('#searchHistoryBar')).toBeVisible();
        await expect(authenticatedPage.locator('#searchHistoryChips')).toContainText('Ledger');
        await authenticatedPage.locator('#clearSearchHistoryBtn').click();
        await expect(authenticatedPage.locator('#searchHistoryBar')).toBeHidden();
    });

    test('TC-122: Multi-Tab Live Sync propagates Favorites, Trash, Note Meta, Collections & Sign Out', async ({ context, notesPage, authenticatedPage }) => {
        const secondTab = await context.newPage();
        await installMindspaceMocks(secondTab);
        await secondTab.goto('/');
        await expect(secondTab.locator('#app')).toBeVisible();

        const secondNotesPage = new NotesPage(secondTab);
        await notesPage.openNotesPage();
        await secondNotesPage.openNotesPage();
        await expect(secondNotesPage.noteCards).toHaveCount(3);

        // 1. Toggle favorite in Tab 1 -> syncs automatically in Tab 2
        await notesPage.toggleFavoriteForNote('n-101');
        await secondNotesPage.openFavoritesPage();
        await expect(secondNotesPage.favoriteCards).toHaveCount(1);
        await expect(secondNotesPage.favoritesList).toContainText('AWS Architecture Notes');

        // 2. Trash note in Tab 1 (mindspace_trashed_notes) -> disappears in Tab 2
        await secondNotesPage.openNotesPage();
        await notesPage.notesList.locator('button[data-trash="n-101"]').click();
        await expect(secondNotesPage.noteCards).toHaveCount(2);
        await expect(secondNotesPage.notesList).not.toContainText('AWS Architecture Notes');

        // 3. Update note metadata in Tab 1 (mindspace_note_meta) -> syncs badges in Tab 2
        await notesPage.openEditModalForNote('n-102');
        await notesPage.editNoteCategorySelect.selectOption('Work');
        await notesPage.editNotePrioritySelect.selectOption('High');
        await notesPage.editNoteTagsInput.fill('synced');
        await notesPage.editNotePinnedCheckbox.check();
        await notesPage.editNoteSubmit.click();
        await expect(notesPage.editModal).toBeHidden({ timeout: 5000 });

        const syncedCardTab2 = secondNotesPage.noteCards.filter({ hasText: 'Playwright Study Guide' });
        await expect(syncedCardTab2).toContainText('Work');
        await expect(syncedCardTab2).toContainText('High');
        await expect(syncedCardTab2).toContainText('Pinned');
        await expect(syncedCardTab2).toContainText('#synced');

        // 4. Add custom collection in Tab 1 (mindspace_collections) -> syncs dropdown in Tab 2
        await notesPage.manageCollectionsBtn.click();
        await notesPage.newCollectionName.fill('Synced Space');
        await notesPage.addCollectionBtn.click();
        await expect(notesPage.collectionsStatus).toHaveText('Collection "Synced Space" added.');
        await authenticatedPage.locator('#closeCollectionsModalBtn').click();
        await expect(secondNotesPage.notesCategoryFilter.locator('option', { hasText: 'Synced Space' })).toHaveCount(1);

        // 5. Sign out in Tab 1 -> Tab 2 auto-logs out via storage event
        await authenticatedPage.locator('#logoutButton').click();
        await expect(secondTab.locator('#auth')).toBeVisible({ timeout: 5000 });
        await secondTab.close();
    });
});
