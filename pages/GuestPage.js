export class GuestPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        // Entry & Exit controls
        this.continueAsGuestButton = page.locator('#guestModeBtn');
        this.guestSidebarInfo = page.locator('#guestSidebarInfo');
        this.guestNav = page.locator('#guestNav');
        this.guestSignInButton = page.locator('#guestSignInBtn');
        this.guestExitButton = page.locator('#guestExitBtn');

        // Authenticated-only controls that must be hidden in Guest Mode
        this.newNoteHeaderButton = page.locator('header [data-action="new"]');
        this.quickSearchButton = page.locator('#quickSearch');
        this.buyPremiumButton = page.locator('#buyPremiumBtn');
        this.authNav = page.locator('#authNav');
        this.authSection = page.locator('#auth');
        this.appContainer = page.locator('#app');

        // Public Note Lookup
        this.publicPage = page.locator('#publicPage');
        this.publicNoteIdInput = page.locator('#publicNoteId');
        this.viewPublicNoteButton = page.getByRole('button', { name: 'View Public Note' });
        this.statusMessage = page.locator('#publicNoteViewResult');
        this.publicNoteContent = page.locator('#publicNoteContent');
        this.publicNoteTitle = page.locator('#publicNoteTitle');
        this.publicNoteBody = page.locator('#publicNoteBody');
        this.publicNoteDate = page.locator('#publicNoteDate');
    }

    async goto(query = '') {
        await this.page.goto(`/${query}`);
    }

    async enterGuestMode() {
        await this.continueAsGuestButton.click();
    }

    async lookupPublicNote(noteId) {
        await this.publicNoteIdInput.fill(noteId ?? '');
        await this.viewPublicNoteButton.click();
    }

    async exitWithSignIn() {
        await this.guestSignInButton.click();
    }
}
