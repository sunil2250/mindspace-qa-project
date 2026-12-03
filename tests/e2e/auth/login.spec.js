import { test, expect } from '@playwright/test';
import { LoginPage } from '../../../pages/LoginPage.js';
import { installMindspaceMocks } from '../../fixtures/apiMocks.js';

const USER_EMAIL = process.env.TEST_USER_EMAIL || 'testuser@mindspace.test';
const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL || 'admin@mindspace.test';

test.describe('Auth & Login', () => {
    test('TC-001: Login fails when both email and password are blank', async ({ page }) => {
        await installMindspaceMocks(page);
        const loginPage = new LoginPage(page);
        let loginApiCalled = false;
        page.on('request', req => {
            if (req.url().includes('/auth/login')) loginApiCalled = true;
        });

        await loginPage.goto();
        await loginPage.login('', '');

        await expect(loginPage.errorMessage).toHaveText('Please enter email and password.');
        await expect(loginPage.loginForm).toBeVisible();
        await expect(loginPage.appContainer).toBeHidden();
        expect(loginApiCalled).toBe(false);
    });

    test('TC-002: Login fails with valid email and blank password', async ({ page }) => {
        await installMindspaceMocks(page);
        const loginPage = new LoginPage(page);
        let loginApiCalled = false;
        page.on('request', req => {
            if (req.url().includes('/auth/login')) loginApiCalled = true;
        });

        await loginPage.goto();
        await loginPage.login(USER_EMAIL, '');

        await expect(loginPage.errorMessage).toHaveText('Please enter email and password.');
        expect(loginApiCalled).toBe(false);
    });

    test('TC-003: Login fails with blank email and valid password', async ({ page }) => {
        await installMindspaceMocks(page);
        const loginPage = new LoginPage(page);
        let loginApiCalled = false;
        page.on('request', req => {
            if (req.url().includes('/auth/login')) loginApiCalled = true;
        });

        await loginPage.goto();
        await loginPage.login('', 'ValidPass123!');

        await expect(loginPage.errorMessage).toHaveText('Please enter email and password.');
        expect(loginApiCalled).toBe(false);
    });

    test('TC-004: Login fails when email format lacks @ symbol', async ({ page }) => {
        await installMindspaceMocks(page);
        const loginPage = new LoginPage(page);
        let loginApiCalled = false;
        page.on('request', req => {
            if (req.url().includes('/auth/login')) loginApiCalled = true;
        });

        await loginPage.goto();
        await loginPage.login('userexample.com', 'ValidPass123!');

        await expect(loginPage.errorMessage).toHaveText('Please enter a valid email address.');
        expect(loginApiCalled).toBe(false);
    });

    test('TC-005: Login fails with valid email and wrong password', async ({ page }) => {
        await installMindspaceMocks(page);
        await page.route('**/auth/login', route =>
            route.fulfill({
                status: 401,
                contentType: 'application/json',
                body: JSON.stringify({ message: 'Incorrect username or password.' }),
            })
        );

        const loginPage = new LoginPage(page);
        await loginPage.goto();
        await loginPage.login(USER_EMAIL, 'WrongPass99!');

        await expect(loginPage.errorMessage).toContainText(/^Login failed:/);
        await expect(loginPage.appContainer).toBeHidden();
        const idToken = await page.evaluate(() => localStorage.getItem('id_token'));
        expect(idToken).toBeNull();
    });

    test('TC-006: Valid user login stores session and loads app', async ({ page }) => {
        await installMindspaceMocks(page);
        const loginPage = new LoginPage(page);

        await loginPage.goto();
        await loginPage.login(USER_EMAIL, 'ValidPass123!');

        await expect(loginPage.appContainer).toBeVisible();
        await expect(loginPage.authSection).toBeHidden();
        await expect(loginPage.toasts).toContainText('Welcome back to Mindspace.');
        const idToken = await page.evaluate(() => localStorage.getItem('id_token'));
        expect(idToken).toBeTruthy();
    });

    test('TC-007: Admin login toggle switches to Admin Login form', async ({ page }) => {
        await installMindspaceMocks(page);
        const loginPage = new LoginPage(page);

        await loginPage.goto();
        await loginPage.switchToAdminLogin();

        await expect(loginPage.adminLoginForm).toBeVisible();
        await expect(loginPage.loginForm).toBeHidden();
    });

    test('TC-008: Admin login rejects blank credentials and invalid email format', async ({ page }) => {
        await installMindspaceMocks(page);
        const loginPage = new LoginPage(page);

        await loginPage.goto();
        await loginPage.switchToAdminLogin();
        await loginPage.adminLogin('', '');

        await expect(loginPage.adminErrorMessage).toHaveText('Please enter admin email and password.');
        await expect(loginPage.adminPage).toBeHidden();

        await loginPage.adminLogin('invalid-admin-email', 'AdminPass123!');
        await expect(loginPage.adminErrorMessage).toHaveText('Please enter a valid admin email address.');
        await expect(loginPage.adminPage).toBeHidden();
    });

    test('TC-009: Non-admin user credentials are rejected on Admin login', async ({ page }) => {
        await installMindspaceMocks(page, { isAdmin: false });
        const loginPage = new LoginPage(page);

        await loginPage.goto();
        await loginPage.switchToAdminLogin();
        await loginPage.adminLogin(USER_EMAIL, 'ValidPass123!');

        await expect(loginPage.adminErrorMessage).toHaveText('Admin access required.');
        await expect(loginPage.adminPage).toBeHidden();
        const isAdmin = await page.evaluate(() => localStorage.getItem('mindspace_is_admin'));
        expect(isAdmin).toBeNull();
    });

    test('TC-010: Valid admin credentials redirect to Admin Dashboard', async ({ page }) => {
        await installMindspaceMocks(page, { isAdmin: true });
        const loginPage = new LoginPage(page);

        await loginPage.goto();
        await loginPage.switchToAdminLogin();
        await loginPage.adminLogin(ADMIN_EMAIL, 'AdminPass123!');

        await expect(loginPage.appContainer).toBeVisible();
        await expect(loginPage.adminPage).toBeVisible();
        await expect(loginPage.adminTotalUsers).toBeVisible();
        await expect(loginPage.adminTotalNotes).toBeVisible();
        await expect(loginPage.adminTotalPdfs).toBeVisible();
        const isAdmin = await page.evaluate(() => localStorage.getItem('mindspace_is_admin'));
        expect(isAdmin).toBe('true');
    });

    test('TC-011: Back to User Login button restores standard login form', async ({ page }) => {
        await installMindspaceMocks(page);
        const loginPage = new LoginPage(page);

        await loginPage.goto();
        await loginPage.switchToAdminLogin();
        await expect(loginPage.adminLoginForm).toBeVisible();

        await loginPage.backToUserLogin();

        await expect(loginPage.adminLoginForm).toBeHidden();
        await expect(loginPage.loginForm).toBeVisible();
    });
});
