import { test, expect } from '@playwright/test';
import { LoginPage } from '../../../pages/LoginPage.js';
import { TeamsPage } from '../../../pages/TeamsPage.js';

test('Teams, RBAC & Maker-Checker Approvals (TC-054 to TC-058, 2-User E2E)', async ({ page, browser }) => {
    test.setTimeout(180000);

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login('Test1@gmail.com', 'Mindspace123!');

    const teamsPage = new TeamsPage(page);
    await teamsPage.open();

    const orgName = `QA-Team-${Date.now()}`;
    let inviteLink = '';

    await test.step('TC-054: Create Organization and generate invite link for Test2@gmail.com', async () => {
        await teamsPage.toggleCreateOrgBtn.click();
        await expect(teamsPage.createOrgPanel).toBeVisible();

        await teamsPage.newOrgName.fill(orgName);
        await teamsPage.newOrgDesc.fill('Automated QA RBAC & Maker-Checker workspace');
        await teamsPage.submitCreateOrgBtn.click();
        await expect(teamsPage.createOrgResult).toContainText(/created|success/i, { timeout: 10000 });
        await expect(teamsPage.activeOrgSelect).not.toHaveValue('', { timeout: 10000 });

        await teamsPage.inviteMemberEmail.fill('Test2@gmail.com');
        await teamsPage.inviteMemberRole.selectOption('Admin');
        await teamsPage.sendInviteBtn.click();
        await expect(teamsPage.inviteResult).toContainText('http://localhost:8000/?invite=', { timeout: 10000 });

        const resultText = (await teamsPage.inviteResult.textContent()) || '';
        const match = resultText.match(/https?:\/\/\S+\?invite=[a-zA-Z0-9-]+/);
        inviteLink = match ? match[0] : '';
        expect(inviteLink).toContain('?invite=');
        await page.waitForTimeout(1500);
    });

    await test.step('TC-055: Team Members table renders Owner RBAC role', async () => {
        await teamsPage.teamMembersBody.scrollIntoViewIfNeeded();
        await expect(teamsPage.teamMembersBody).toContainText(/Owner|Admin/i, { timeout: 10000 });
        await page.waitForTimeout(1500);
    });

    await test.step('TC-058: Share a note & post a @mention comment', async () => {
        await teamsPage.shareNoteSelect.scrollIntoViewIfNeeded();
        const optCount = await teamsPage.shareNoteSelect.locator('option').count();
        if (optCount > 1) {
            await teamsPage.shareNoteSelect.selectOption({ index: 1 });
            await teamsPage.sharePermission.selectOption('view');
            await teamsPage.shareNoteBtn.click();
            await page.waitForTimeout(1000);
            await teamsPage.shareNoteSelect.selectOption({ index: 1 });
        }
        await teamsPage.newCommentInput.scrollIntoViewIfNeeded();
        await teamsPage.newCommentInput.fill('Reviewing @Test2 approval workflow');
        await teamsPage.postCommentBtn.click();
        await expect.soft(teamsPage.teamCommentsContainer).toBeVisible();
        await page.waitForTimeout(1500);
    });

    await test.step('TC-057: Maker (Test1) submits approval request and cannot self-approve', async () => {
        await teamsPage.approvalsTableBody.scrollIntoViewIfNeeded();
        await page.locator('#requestApprovalBtn').click();
        await expect(teamsPage.approvalsTableBody).toContainText(/PUBLISH_NOTE/i, { timeout: 10000 });

        const approveBtn = teamsPage.approvalsTableBody.locator('button:has-text("Approve")').first();
        if (await approveBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
            await approveBtn.click();
            await page.waitForTimeout(1500);
            await expect.soft(teamsPage.approvalsTableBody).toContainText(/pending/i);
        }
    });

    await test.step('TC-056: Checker (Test2) opens invite link, joins org, and approves request', async () => {
        const checkerCtx = await browser.newContext();
        const checkerPage = await checkerCtx.newPage();
        await checkerPage.goto(inviteLink);

        const checkerLogin = new LoginPage(checkerPage);
        await checkerLogin.login('Test2@gmail.com', 'Mindspace123!');

        const checkerTeams = new TeamsPage(checkerPage);
        await expect(checkerTeams.teamsPage).toBeVisible({ timeout: 15000 });
        await checkerTeams.approvalsTableBody.scrollIntoViewIfNeeded();
        await expect(checkerTeams.approvalsTableBody).toContainText(/PUBLISH_NOTE/i, { timeout: 15000 });

        const checkerApproveBtn = checkerTeams.approvalsTableBody.locator('button:has-text("Approve")').first();
        await expect(checkerApproveBtn).toBeVisible({ timeout: 10000 });
        await checkerApproveBtn.click();
        await expect(checkerTeams.approvalsTableBody).toContainText(/approved/i, { timeout: 10000 });
        await checkerPage.waitForTimeout(2000);
        await checkerCtx.close();
    });
});
