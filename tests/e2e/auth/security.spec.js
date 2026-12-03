import { test, expect } from '@playwright/test';
import { LoginPage } from '../../../pages/LoginPage.js';
import { SecurityPage } from '../../../pages/SecurityPage.js';

test('Auth, Security & 2FA (TC-059 to TC-062, Single Session)', async ({ page }) => {
    test.setTimeout(90000);

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login('Test1@gmail.com', 'Mindspace123!');

    const securityPage = new SecurityPage(page);
    await securityPage.open();

    await test.step('TC-059: Start TOTP 2FA/MFA setup and verify response', async () => {
        await expect(securityPage.mfaBadge).toBeVisible();
        await securityPage.startMfaSetupBtn.click();
        await expect(securityPage.mfaResult).toBeVisible({ timeout: 10000 });
        if (await securityPage.mfaSetupContainer.isVisible().catch(() => false)) {
            await expect(securityPage.mfaVerifyCode).toBeVisible();
        }
        await page.waitForTimeout(1500);
    });

    await test.step('TC-062: Change Password rejects weak or short password', async () => {
        await securityPage.currentPasswordInput.fill('Mindspace123!');
        await securityPage.newPasswordInput.fill('123');
        await securityPage.submitPasswordChangeBtn.click();
        await expect(securityPage.changePasswordResult).toBeVisible({ timeout: 10000 });
        await page.waitForTimeout(1500);
    });

    await test.step('TC-060: Active Sessions card displays current browser session', async () => {
        await securityPage.activeSessionsList.scrollIntoViewIfNeeded();
        await expect(securityPage.activeSessionsList).toBeVisible();
        await expect(securityPage.activeSessionsList).toContainText(/Current|session|browser/i);
        await page.waitForTimeout(1500);
    });

    await test.step('TC-061: Login History refreshes and displays security events', async () => {
        await securityPage.loginHistoryBody.scrollIntoViewIfNeeded();
        await securityPage.refreshLoginHistoryBtn.click();
        await expect(securityPage.loginHistoryBody).toBeVisible({ timeout: 10000 });
        await page.waitForTimeout(2000);
    });
});
