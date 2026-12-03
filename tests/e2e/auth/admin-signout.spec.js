import { test, expect } from '@playwright/test';
import { LoginPage } from '../../../pages/LoginPage.js';
import { AdminPage } from '../../../pages/AdminPage.js';
import { NotesPage } from '../../../pages/NotesPage.js';
import { BillingPage } from '../../../pages/BillingPage.js';
import { installMindspaceMocks, loginMockedUser } from '../../fixtures/apiMocks.js';

test.describe('Admin, RBAC & Sign Out', () => {
    test('TC-043: Admin Dashboard displays accurate platform-wide statistics', async ({ page }) => {
        await installMindspaceMocks(page, {
            isAdmin: true,
            adminStats: { totalUsers: 14, totalNotes: 42, totalPdfs: 9 },
        });
        const loginPage = new LoginPage(page);
        const adminPage = new AdminPage(page);

        await loginPage.goto();
        await loginPage.switchToAdminLogin();
        await loginPage.adminLogin('admin@mindspace.test', 'AdminPass123!');

        await expect(adminPage.adminPage).toBeVisible();
        await expect(adminPage.adminTotalUsers).toHaveText('14');
        await expect(adminPage.adminTotalNotes).toHaveText('42');
        await expect(adminPage.adminTotalPdfs).toHaveText('9');
        await expect(adminPage.adminDashboardResult).toHaveText('Admin dashboard loaded.');
    });

    test('TC-044: Sign Out clears session and returns to Login screen', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const adminPage = new AdminPage(page);

        await adminPage.signOut();

        await expect(adminPage.appContainer).toBeHidden();
        await expect(adminPage.authSection).toBeVisible();
        await expect(adminPage.toasts).toContainText('You have been signed out.');

        const tokens = await page.evaluate(() => ({
            idToken: localStorage.getItem('id_token'),
            accessToken: localStorage.getItem('access_token'),
            refreshToken: localStorage.getItem('refresh_token'),
            mode: localStorage.getItem('mindspace_mode'),
            isAdmin: localStorage.getItem('mindspace_is_admin'),
        }));
        expect(tokens).toEqual({
            idToken: null,
            accessToken: null,
            refreshToken: null,
            mode: null,
            isAdmin: null,
        });
    });

    test('TC-110: Admin directory search, role/status filtering, sorting, pagination, suspend toggle & CSV export', async ({ page }) => {
        await installMindspaceMocks(page, {
            isAdmin: true,
            adminStats: { totalUsers: 10, totalNotes: 42, totalPdfs: 9 },
        });
        const loginPage = new LoginPage(page);
        const adminPage = new AdminPage(page);

        await loginPage.goto();
        await loginPage.switchToAdminLogin();
        await loginPage.adminLogin('admin@mindspace.test', 'AdminPass123!');
        await expect(adminPage.adminPage).toBeVisible();

        // 10 users => 2 pages (5 per page)
        await expect(adminPage.adminPageInfo).toHaveText('Page 1 of 2');
        await expect(adminPage.adminUsersRows).toHaveCount(5);

        await adminPage.adminNextPage.click();
        await expect(adminPage.adminPageInfo).toHaveText('Page 2 of 2');
        await expect(adminPage.adminUsersRows).toHaveCount(5);

        // Filter by role
        await adminPage.adminRoleFilter.selectOption('admin');
        await expect(adminPage.adminUsersRows).toHaveCount(1);
        await expect(adminPage.adminUsersBody).toContainText('Admin User');
        await adminPage.adminRoleFilter.selectOption('all');

        // Filter by suspended status
        await adminPage.adminStatusFilter.selectOption('suspended');
        await expect(adminPage.adminUsersRows).toHaveCount(2);
        await expect(adminPage.adminUsersBody).toContainText('Rohan Verma');

        // Activate Rohan Verma
        await adminPage.adminUsersBody.locator('button[data-admin-status="u-4"]').click();
        await expect(adminPage.toasts).toContainText('Rohan Verma is now active.');
        await expect(adminPage.adminUsersRows).toHaveCount(1);

        // Reset filters, sort by notes descending, and search
        await adminPage.adminStatusFilter.selectOption('all');
        await page.locator('[data-admin-sort="notes"]').click();
        await page.locator('[data-admin-sort="notes"]').click();
        await expect(adminPage.adminUsersRows.first()).toContainText('Workspace Member 10');

        await adminPage.adminUserSearch.fill('Aarav');
        await expect(adminPage.adminUsersRows).toHaveCount(1);
        await expect(adminPage.adminUsersBody).toContainText('aarav@mindspace.test');

        const csvPromise = page.waitForEvent('download');
        await adminPage.adminExportCsvBtn.click();
        const csvDownload = await csvPromise;
        expect(csvDownload.suggestedFilename()).toBe('mindspace-admin-users.csv');
    });

    test('TC-111: Tampering localStorage mindspace_is_admin as non-admin is rejected by 403 /admin/stats', async ({ page }) => {
        const state = await installMindspaceMocks(page, { isAdmin: false });
        await loginMockedUser(page, state);

        // Simulate client-side privilege tampering
        await page.evaluate(() => {
            localStorage.setItem('mindspace_is_admin', 'true');
            showPage('admin');
        });

        await expect(page.locator('#toasts')).toContainText('Admin access required.');
        await expect(page.locator('#adminUsersBody tr')).toHaveCount(0);
    });

    test('TC-123: Admin Audit Log shows empty state for unrecorded categories and filters across AUTH, ADMIN, WORKSPACE & BILLING', async ({ page }) => {
        const state = await installMindspaceMocks(page, { isAdmin: true, isPremium: false });
        const loginPage = new LoginPage(page);
        const adminPage = new AdminPage(page);
        const notesPage = new NotesPage(page);
        const billingPage = new BillingPage(page);

        // Log in as regular user to generate WORKSPACE, BILLING, and AUTH (LOGOUT) events
        await loginMockedUser(page, state);

        // WORKSPACE: Trash and restore a note
        await notesPage.openNotesPage();
        await notesPage.notesList.locator('button.trash-btn').first().click();
        await expect(notesPage.toasts).toContainText('Note moved to Trash.');
        await notesPage.notesViewMode.selectOption('trash');
        await notesPage.notesList.locator('button.restore-btn').first().click();
        await expect(notesPage.toasts).toContainText('Note restored from Trash.');

        // BILLING: Complete mocked Razorpay checkout to record PAYMENT_VERIFIED
        await billingPage.open();
        await billingPage.next1Btn.click();
        await billingPage.billingNameInput.fill('Audit User');
        await billingPage.billingEmailInput.fill('audit@mindspace.test');
        await billingPage.next2Btn.click();
        await billingPage.payBtn.click();
        await expect(billingPage.mockRazorpayModal).toBeVisible();
        await page.evaluate(async () => {
            await window.__razorpayLastOptions.handler({
                razorpay_order_id: window.__razorpayLastOptions.order_id,
                razorpay_payment_id: 'pay_audit_001',
                razorpay_signature: 'sig_audit_valid',
            });
        });
        await expect(billingPage.step3Status).toContainText('Payment verified! Premium activated.');

        // AUTH: Sign out as user, then sign in as admin
        await adminPage.signOut();
        await expect(adminPage.authSection).toBeVisible();

        await loginPage.switchToAdminLogin();
        await loginPage.adminLogin('admin@mindspace.test', 'AdminPass123!');
        await expect(adminPage.adminPage).toBeVisible();

        // ADMIN category has no events yet -> empty state message
        await adminPage.adminAuditFilter.selectOption('ADMIN');
        await expect(adminPage.adminAuditBody).toHaveText('No audit events recorded yet.');
        await adminPage.adminAuditFilter.selectOption('all');

        // Trigger ADMIN event
        await adminPage.adminUsersBody.locator('[data-admin-status="u-2"]').click();
        await expect(adminPage.adminAuditBody).toContainText('USER_STATUS_CHANGED');

        // Filter: AUTH
        await adminPage.adminAuditFilter.selectOption('AUTH');
        await expect(adminPage.adminAuditBody).toContainText('ADMIN_LOGIN');
        await expect(adminPage.adminAuditBody).toContainText('LOGOUT');
        await expect(adminPage.adminAuditBody).not.toContainText('USER_STATUS_CHANGED');
        await expect(adminPage.adminAuditBody).not.toContainText('NOTE_TRASHED');
        await expect(adminPage.adminAuditBody).not.toContainText('PAYMENT_VERIFIED');

        // Filter: ADMIN
        await adminPage.adminAuditFilter.selectOption('ADMIN');
        await expect(adminPage.adminAuditBody).toContainText('USER_STATUS_CHANGED');
        await expect(adminPage.adminAuditBody).not.toContainText('ADMIN_LOGIN');
        await expect(adminPage.adminAuditBody).not.toContainText('NOTE_TRASHED');
        await expect(adminPage.adminAuditBody).not.toContainText('PAYMENT_VERIFIED');

        // Filter: WORKSPACE
        await adminPage.adminAuditFilter.selectOption('WORKSPACE');
        await expect(adminPage.adminAuditBody).toContainText('NOTE_TRASHED');
        await expect(adminPage.adminAuditBody).toContainText('NOTE_RESTORED');
        await expect(adminPage.adminAuditBody).not.toContainText('ADMIN_LOGIN');
        await expect(adminPage.adminAuditBody).not.toContainText('USER_STATUS_CHANGED');
        await expect(adminPage.adminAuditBody).not.toContainText('PAYMENT_VERIFIED');

        // Filter: BILLING
        await adminPage.adminAuditFilter.selectOption('BILLING');
        await expect(adminPage.adminAuditBody).toContainText('PAYMENT_VERIFIED');
        await expect(adminPage.adminAuditBody).not.toContainText('ADMIN_LOGIN');
        await expect(adminPage.adminAuditBody).not.toContainText('USER_STATUS_CHANGED');
        await expect(adminPage.adminAuditBody).not.toContainText('NOTE_TRASHED');
    });

    test('TC-124: Admin Audit Log displays empty state when no events exist and caps table at 25 most recent rows', async ({ page }) => {
        await installMindspaceMocks(page, { isAdmin: true });
        const loginPage = new LoginPage(page);
        const adminPage = new AdminPage(page);

        await loginPage.goto();
        await loginPage.switchToAdminLogin();
        await loginPage.adminLogin('admin@mindspace.test', 'AdminPass123!');
        await expect(adminPage.adminPage).toBeVisible();

        // Empty state for categories with no events yet
        await adminPage.adminAuditFilter.selectOption('BILLING');
        await expect(adminPage.adminAuditBody).toHaveText('No audit events recorded yet.');
        await adminPage.adminAuditFilter.selectOption('WORKSPACE');
        await expect(adminPage.adminAuditBody).toHaveText('No audit events recorded yet.');
        await adminPage.adminAuditFilter.selectOption('all');

        // Generate 26 USER_STATUS_CHANGED events (+ 1 ADMIN_LOGIN = 27 total events)
        const toggleUserBtn = adminPage.adminUsersBody.locator('[data-admin-status="u-2"]');
        for (let i = 0; i < 26; i++) {
            await toggleUserBtn.click();
        }

        // Table is capped at 25 most recent rows; oldest event (ADMIN_LOGIN) is pushed past the 25-row slice
        await expect(adminPage.adminAuditBody.locator('tr')).toHaveCount(25);
        await expect(adminPage.adminAuditBody).not.toContainText('ADMIN_LOGIN');

        // Filtering by AUTH still finds ADMIN_LOGIN in stored logs
        await adminPage.adminAuditFilter.selectOption('AUTH');
        await expect(adminPage.adminAuditBody.locator('tr')).toHaveCount(1);
        await expect(adminPage.adminAuditBody).toContainText('ADMIN_LOGIN');
    });
});
