export class AskAiPremiumPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        this.askNav = page.locator('button.nav[data-page="ask"]');
        this.askPage = page.locator('#askPage');
        this.questionInput = page.locator('#askQuestion');
        this.askButton = page.locator('#askButton');
        this.askAnswer = page.locator('#askAnswer');
        this.buyPremiumButton = page.locator('#buyPremiumBtn');
        this.mockRazorpayModal = page.locator('#mock-razorpay-checkout');
        this.toasts = page.locator('#toasts');
    }

    async openAskAi() {
        await this.askNav.click();
    }

    async ask(question) {
        await this.questionInput.fill(question ?? '');
        await this.askButton.click();
    }

    async clickBuyPremium() {
        await this.buyPremiumButton.click();
    }
}
