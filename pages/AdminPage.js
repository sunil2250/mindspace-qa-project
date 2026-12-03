export class AdminPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        this.adminPage = page.locator('#adminPage');
        this.adminTotalUsers = page.locator('#adminTotalUsers');
        this.adminTotalNotes = page.locator('#adminTotalNotes');
        this.adminTotalPdfs = page.locator('#adminTotalPdfs');
        this.adminDashboardResult = page.locator('#adminDashboardResult');

        // User Directory Table
        this.adminUserSearch = page.locator('#adminUserSearch');
        this.adminRoleFilter = page.locator('#adminRoleFilter');
        this.adminStatusFilter = page.locator('#adminStatusFilter');
        this.adminUsersBody = page.locator('#adminUsersBody');
        this.adminUsersRows = page.locator('#adminUsersBody tr');
        this.adminPrevPage = page.locator('#adminPrevPage');
        this.adminNextPage = page.locator('#adminNextPage');
        this.adminPageInfo = page.locator('#adminPageInfo');
        this.adminExportCsvBtn = page.locator('#adminExportCsvBtn');
        this.adminAuditFilter = page.locator('#adminAuditFilter');
        this.adminAuditBody = page.locator('#adminAuditBody');

        this.logoutButton = page.locator('#logoutButton');
        this.authSection = page.locator('#auth');
        this.appContainer = page.locator('#app');
        this.toasts = page.locator('#toasts');
    }

    async signOut() {
        await this.logoutButton.click();
    }
}
