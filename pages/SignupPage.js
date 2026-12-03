export class SignupPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        this.openSignupButton = page.locator('button[data-auth="signup"]');
        this.backToLoginButton = page.locator('button[data-auth="login"]');
        this.signupForm = page.locator('#signupForm');
        this.nameInput = page.locator('#signupName');
        this.phoneInput = page.locator('#signupPhone');
        this.genderSelect = page.locator('#signupGender');
        this.birthdateInput = page.locator('#signupBirthdate');
        this.emailInput = page.locator('#signupEmail');
        this.passwordInput = page.locator('#signupPassword');
        this.submitButton = page.locator('#signupForm button[type="submit"]');
        this.statusMessage = page.locator('#signupResult');
    }

    async goto() {
        await this.page.goto('/');
    }

    async openSignupForm() {
        await this.openSignupButton.click();
    }

    async fillAndSubmit({ name = '', phone = '', gender = '', birthdate = '', email = '', password = '' }) {
        await this.nameInput.fill(name);
        await this.phoneInput.fill(phone);
        await this.genderSelect.selectOption(gender);
        await this.birthdateInput.fill(birthdate);
        await this.emailInput.fill(email);
        await this.passwordInput.fill(password);
        await this.submitButton.click();
    }
}
