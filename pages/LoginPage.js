export class LoginPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        // Standard Login Form
        this.loginForm = page.locator('#loginForm');
        this.emailInput = page.locator('#username');
        this.passwordInput = page.locator('#password');
        this.signInButton = page.getByRole('button', { name: 'Sign in', exact: true });
        this.errorMessage = page.locator('#loginResult');

        // Admin Login Form
        this.adminToggle = page.locator('#adminLoginToggle');
        this.adminLoginForm = page.locator('#adminLoginForm');
        this.adminEmailInput = page.locator('#adminEmail');
        this.adminPasswordInput = page.locator('#adminPassword');
        this.adminSignInButton = page.getByRole('button', { name: 'Admin Sign in', exact: true });
        this.adminErrorMessage = page.locator('#adminLoginResult');
        this.backToUserLoginButton = page.getByRole('button', { name: 'Back to user login' });

        // App & Dashboard views
        this.authSection = page.locator('#auth');
        this.appContainer = page.locator('#app');
        this.adminPage = page.locator('#adminPage');
        this.adminTotalUsers = page.locator('#adminTotalUsers');
        this.adminTotalNotes = page.locator('#adminTotalNotes');
        this.adminTotalPdfs = page.locator('#adminTotalPdfs');
        this.toasts = page.locator('#toasts');
    }

    async goto() {
        await this.page.goto('http://localhost:8000/');
    }

    async login(email, password) {
        await this.emailInput.fill(email ?? '');
        await this.passwordInput.fill(password ?? '');
        await this.signInButton.click();
    }

    async switchToAdminLogin() {
        await this.adminToggle.check();
    }

    async adminLogin(email, password) {
        await this.adminEmailInput.fill(email ?? '');
        await this.adminPasswordInput.fill(password ?? '');
        await this.adminSignInButton.click();
    }

    async backToUserLogin() {
        await this.backToUserLoginButton.click();
    }
}
