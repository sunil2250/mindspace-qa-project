export class NotesPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        // Navigation
        this.dashboardNav = page.locator('button.nav[data-page="dashboard"]');
        this.notesNav = page.locator('button.nav[data-page="notes"]');
        this.favoritesNav = page.locator('button.nav[data-page="favorites"]');
        this.newNoteHeaderButton = page.locator('header [data-action="new"]');

        // Dashboard
        this.welcomeHeading = page.locator('#welcome');
        this.noteCount = page.locator('#noteCount');
        this.pdfCount = page.locator('#pdfCount');
        this.dashboardNotes = page.locator('#dashboardNotes');

        // Notes & Favorites pages
        this.notesPage = page.locator('#notesPage');
        this.notesFilter = page.locator('#notesFilter');
        this.notesCategoryFilter = page.locator('#notesCategoryFilter');
        this.notesPriorityFilter = page.locator('#notesPriorityFilter');
        this.notesTypeFilter = page.locator('#notesTypeFilter');
        this.notesSort = page.locator('#notesSort');
        this.notesViewMode = page.locator('#notesViewMode');
        this.notesPageSize = page.locator('#notesPageSize');
        this.notesPagination = page.locator('#notesPagination');
        this.prevNotesPage = page.locator('#prevNotesPage');
        this.nextNotesPage = page.locator('#nextNotesPage');
        this.notesPageInfo = page.locator('#notesPageInfo');
        this.bulkToolbar = page.locator('#bulkToolbar');
        this.selectAllNotes = page.locator('#selectAllNotes');
        this.bulkSelectedCount = page.locator('#bulkSelectedCount');
        this.bulkCategorySelect = page.locator('#bulkCategorySelect');
        this.bulkApplyCategoryBtn = page.locator('#bulkApplyCategoryBtn');
        this.bulkFavoriteBtn = page.locator('#bulkFavoriteBtn');
        this.bulkTrashBtn = page.locator('#bulkTrashBtn');
        this.bulkRestoreBtn = page.locator('#bulkRestoreBtn');
        this.exportNotesJsonBtn = page.locator('#exportNotesJsonBtn');
        this.exportNotesCsvBtn = page.locator('#exportNotesCsvBtn');
        this.openImportModalBtn = page.locator('#openImportModalBtn');
        this.importModal = page.locator('#importModal');
        this.importNotesFile = page.locator('#importNotesFile');
        this.importConflictMode = page.locator('#importConflictMode');
        this.runImportBtn = page.locator('#runImportBtn');
        this.importResult = page.locator('#importResult');
        this.manageCollectionsBtn = page.locator('#manageCollectionsBtn');
        this.collectionsModal = page.locator('#collectionsModal');
        this.newCollectionName = page.locator('#newCollectionName');
        this.addCollectionBtn = page.locator('#addCollectionBtn');
        this.collectionsStatus = page.locator('#collectionsStatus');
        this.collectionsList = page.locator('#collectionsList');
        this.activeTagBar = page.locator('#activeTagBar');
        this.activeTagLabel = page.locator('#activeTagLabel');
        this.clearTagFilterBtn = page.locator('#clearTagFilterBtn');
        this.notesResult = page.locator('#notesResult');
        this.notesList = page.locator('#notesList');
        this.noteCards = page.locator('#notesList .card');
        this.favoritesPage = page.locator('#favoritesPage');
        this.favoritesList = page.locator('#favoritesList');
        this.favoriteCards = page.locator('#favoritesList .card');

        // Create Note Modal
        this.createModal = page.locator('#modal');
        this.noteTitleInput = page.locator('#noteTitle');
        this.noteCategorySelect = page.locator('#noteCategory');
        this.notePrioritySelect = page.locator('#notePriority');
        this.noteTagsInput = page.locator('#noteTags');
        this.notePinnedCheckbox = page.locator('#notePinned');
        this.noteContentInput = page.locator('#noteContent');
        this.noteTitleCount = page.locator('#noteTitleCount');
        this.noteModeWriteBtn = page.locator('#noteModeWriteBtn');
        this.noteModePreviewBtn = page.locator('#noteModePreviewBtn');
        this.noteMarkdownPreview = page.locator('#noteMarkdownPreview');
        this.noteWritingStats = page.locator('#noteWritingStats');
        this.createNoteSubmit = page.locator('#noteForm button[type="submit"]');
        this.noteCreateResult = page.locator('#noteCreateResult');

        // Edit Note Modal
        this.editModal = page.locator('#editModal');
        this.editNoteTitleInput = page.locator('#editNoteTitle');
        this.editNoteCategorySelect = page.locator('#editNoteCategory');
        this.editNotePrioritySelect = page.locator('#editNotePriority');
        this.editNoteTagsInput = page.locator('#editNoteTags');
        this.editNotePinnedCheckbox = page.locator('#editNotePinned');
        this.editNoteContentInput = page.locator('#editNoteContent');
        this.editModeWriteBtn = page.locator('#editModeWriteBtn');
        this.editModePreviewBtn = page.locator('#editModePreviewBtn');
        this.editMarkdownPreview = page.locator('#editMarkdownPreview');
        this.editWritingStats = page.locator('#editWritingStats');
        this.toggleEditHistoryBtn = page.locator('#toggleEditHistoryBtn');
        this.editVersionCount = page.locator('#editVersionCount');
        this.editVersionHistory = page.locator('#editVersionHistory');
        this.editVersionsList = page.locator('#editVersionsList');
        this.editUnsavedGuard = page.locator('#editUnsavedGuard');
        this.keepEditingBtn = page.locator('#keepEditingBtn');
        this.confirmDiscardEditBtn = page.locator('#confirmDiscardEditBtn');
        this.editNoteSubmit = page.locator('#editNoteForm button[type="submit"]');
        this.noteEditResult = page.locator('#noteEditResult');

        // Command Palette
        this.commandPaletteBtn = page.locator('#commandPaletteBtn');
        this.commandPalette = page.locator('#commandPalette');
        this.commandInput = page.locator('#commandInput');
        this.commandList = page.locator('#commandList');

        // Toasts
        this.toasts = page.locator('#toasts');
    }

    async openNotesPage() {
        await this.notesNav.click();
    }

    async openFavoritesPage() {
        await this.favoritesNav.click();
    }

    async openCreateModal() {
        await this.newNoteHeaderButton.click();
    }

    async createNote(title, content) {
        await this.noteTitleInput.fill(title ?? '');
        await this.noteContentInput.fill(content ?? '');
        await this.createNoteSubmit.click();
    }

    async openEditModalForNote(noteId) {
        await this.notesList.locator(`button.edit-btn[data-edit="${noteId}"]`).click();
    }

    async saveEditedNote(title, content) {
        await this.editNoteTitleInput.fill(title ?? '');
        await this.editNoteContentInput.fill(content ?? '');
        await this.editNoteSubmit.click();
    }

    async clickDeleteForNote(noteId) {
        await this.notesList.locator(`button.delete-btn[data-delete="${noteId}"]`).click();
    }

    async toggleFavoriteForNote(noteId) {
        await this.notesList.locator(`button.fav[data-fav="${noteId}"]`).click();
    }
}
