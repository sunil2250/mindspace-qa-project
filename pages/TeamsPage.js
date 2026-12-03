export class TeamsPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;
        this.teamsNav = page.locator('button.nav[data-page="teams"]');
        this.teamsPage = page.locator('#teamsPage');

        // Org creation
        this.activeOrgSelect = page.locator('#activeOrgSelect');
        this.toggleCreateOrgBtn = page.locator('#toggleCreateOrgBtn');
        this.createOrgPanel = page.locator('#createOrgPanel');
        this.newOrgName = page.locator('#newOrgName');
        this.newOrgDesc = page.locator('#newOrgDesc');
        this.submitCreateOrgBtn = page.locator('#submitCreateOrgBtn');
        this.createOrgResult = page.locator('#createOrgResult');

        // Invites & Members
        this.inviteMemberEmail = page.locator('#inviteMemberEmail');
        this.inviteMemberRole = page.locator('#inviteMemberRole');
        this.sendInviteBtn = page.locator('#sendInviteBtn');
        this.inviteResult = page.locator('#inviteResult');
        this.teamMembersBody = page.locator('#teamMembersBody');

        // Shared Notes & Comments
        this.shareNoteSelect = page.locator('#shareNoteSelect');
        this.sharePermission = page.locator('#sharePermission');
        this.shareNoteBtn = page.locator('#shareNoteBtn');
        this.sharedNotesList = page.locator('#sharedNotesList');
        this.teamCommentsContainer = page.locator('#teamCommentsContainer');
        this.newCommentInput = page.locator('#newCommentInput');
        this.postCommentBtn = page.locator('#postCommentBtn');

        // Maker-Checker Approvals
        this.refreshApprovalsBtn = page.locator('#refreshApprovalsBtn');
        this.approvalsTableBody = page.locator('#approvalsTableBody');
    }

    async open() {
        await this.teamsNav.click();
        await this.teamsPage.waitFor({ state: 'visible', timeout: 10000 });
    }
}
