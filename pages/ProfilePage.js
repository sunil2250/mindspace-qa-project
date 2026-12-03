export class ProfilePage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        this.settingsNav = page.locator('button.nav[data-page="settings"]');
        this.settingsPage = page.locator('#settingsPage');
        this.nameInput = page.locator('#updateName');
        this.emailInput = page.locator('#profileEmail');
        this.phoneInput = page.locator('#updatePhone');
        this.genderSelect = page.locator('#updateGender');
        this.birthdateInput = page.locator('#updateBirthdate');
        this.submitButton = page.locator('#profileForm button[type="submit"]');
        this.refreshButton = page.locator('#refreshProfile');
        this.userName = page.locator('#userName');
        this.profileName = page.locator('#profileName');
        this.updateResult = page.locator('#updateResult');
        this.meResult = page.locator('#meResult');
        this.toasts = page.locator('#toasts');
    }

    async open() {
        await this.settingsNav.click();
    }

    async refresh() {
        await this.refreshButton.click();
    }

    async updateProfile({ name = '', phone = '', gender = '', birthdate = '' }) {
        await this.nameInput.fill(name);
        await this.phoneInput.fill(phone);
        await this.genderSelect.selectOption(gender);
        await this.birthdateInput.fill(birthdate);
        await this.submitButton.click();
    }
}
