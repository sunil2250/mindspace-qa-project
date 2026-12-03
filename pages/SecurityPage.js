export class SecurityPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;
        this.securityNav = page.locator('button.nav[data-page="security"]');
        this.securityPage = page.locator('#securityPage');

        // 2FA / MFA
        this.mfaBadge = page.locator('#mfaBadge');
        this.startMfaSetupBtn = page.locator('#startMfaSetupBtn');
        this.mfaSetupContainer = page.locator('#mfaSetupContainer');
        this.mfaQrPlaceholder = page.locator('#mfaQrPlaceholder');
        this.mfaVerifyCode = page.locator('#mfaVerifyCode');
        this.verifyMfaBtn = page.locator('#verifyMfaBtn');
        this.mfaResult = page.locator('#mfaResult');

        // Change Password
        this.currentPasswordInput = page.locator('#currentPasswordInput');
        this.newPasswordInput = page.locator('#newPasswordInput');
        this.submitPasswordChangeBtn = page.locator('#submitPasswordChangeBtn');
        this.changePasswordResult = page.locator('#changePasswordResult');

        // Sessions & Login History
        this.activeSessionsList = page.locator('#activeSessionsList');
        this.signOutAllDevicesBtn = page.locator('#signOutAllDevicesBtn');
        this.refreshLoginHistoryBtn = page.locator('#refreshLoginHistoryBtn');
        this.loginHistoryBody = page.locator('#loginHistoryBody');

        // Privacy & GDPR
        this.exportFullDataBtn = page.locator('#exportFullDataBtn');
        this.privacyResult = page.locator('#privacyResult');
    }

    async open() {
        await this.securityNav.click();
        await this.securityPage.waitFor({ state: 'visible', timeout: 10000 });
    }
}
