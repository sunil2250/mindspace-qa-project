export class BillingPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        this.billingNav = page.locator('button.nav[data-page="billing"]');
        this.billingPage = page.locator('#billingPage');
        this.currentTierBadge = page.locator('#billingCurrentTierBadge');
        this.walletBadge = page.locator('#walletBalanceBadge');
        this.premiumHeaderBadge = page.locator('#premiumStatusBadge');

        // Step 1
        this.step1 = page.locator('#billingStep1');
        this.seatsInput = page.locator('#billingSeats');
        this.next1Btn = page.locator('#billingNext1Btn');

        // Step 2
        this.step2 = page.locator('#billingStep2');
        this.billingNameInput = page.locator('#billingName');
        this.billingEmailInput = page.locator('#billingEmail');
        this.billingGstinInput = page.locator('#billingGstin');
        this.paymentMethodSelect = page.locator('#billingPaymentMethod');
        this.cardNumberInput = page.locator('#billingCardNumber');
        this.cardExpiryInput = page.locator('#billingCardExpiry');
        this.cardCvvInput = page.locator('#billingCardCvv');
        this.upiIdInput = page.locator('#billingUpiId');
        this.bankSelect = page.locator('#billingBankName');
        this.promoCodeInput = page.locator('#billingPromoCode');
        this.applyPromoBtn = page.locator('#applyPromoBtn');
        this.applyWalletCheckbox = page.locator('#applyWalletCredits');
        this.step2Status = page.locator('#billingStep2Status');
        this.totalAmount = page.locator('#billingTotalAmount');
        this.back2Btn = page.locator('#billingBack2Btn');
        this.next2Btn = page.locator('#billingNext2Btn');

        // Step 3 & Ledger / Refunds
        this.step3 = page.locator('#billingStep3');
        this.orderSummary = page.locator('#billingOrderSummary');
        this.reviewTotal = page.locator('#billingReviewTotal');
        this.step3Status = page.locator('#billingStep3Status');
        this.back3Btn = page.locator('#billingBack3Btn');
        this.payBtn = page.locator('#billingPayBtn');
        this.ledgerStatusFilter = page.locator('#ledgerStatusFilter');
        this.refundModal = page.locator('#refundModal');
        this.refundReasonCategory = page.locator('#refundReasonCategory');
        this.refundReasonDetails = page.locator('#refundReasonDetails');
        this.refundResult = page.locator('#refundResult');
        this.submitRefundBtn = page.locator('#submitRefundBtn');

        // Invoices & Mock Razorpay
        this.invoicesBody = page.locator('#billingInvoicesBody');
        this.mockRazorpayModal = page.locator('#mock-razorpay-checkout');
        this.toasts = page.locator('#toasts');

        // Wallet Top-Up Modal
        this.openTopupModalBtn = page.locator('#openTopupModalBtn');
        this.topupModal = page.locator('#topupModal');
        this.customTopupAmount = page.locator('#customTopupAmount');
        this.topupResult = page.locator('#topupResult');
        this.submitTopupBtn = page.locator('#submitTopupBtn');
        this.cancelTopupBtn = page.locator('#cancelTopupBtn');
    }

    async open() {
        await this.billingNav.click();
    }

    async resetToBilling() {
        await this.page.reload();
        await this.open();
        await this.billingPage.waitFor({ state: 'visible', timeout: 10000 });
    }

    async enterRazorpayPhone(phone = '9737452251') {
        console.log('  [BillingPage] waiting for razorpay iframe...');
        const iframeEl = this.page.locator('iframe.razorpay-checkout-frame:visible').last();
        await iframeEl.waitFor({ state: 'visible', timeout: 15000 });
        const rzpFrame = iframeEl.contentFrame();
        const phoneInput = rzpFrame.getByTestId('contactNumber');
        console.log('  [BillingPage] checking contactNumber...');
        const isPhoneAsked = await phoneInput.waitFor({ state: 'visible', timeout: 8000 }).then(() => true).catch(() => false);
        if (isPhoneAsked) {
            console.log('  [BillingPage] filling contactNumber...');
            await phoneInput.fill(phone);
            await rzpFrame.getByRole('button', { name: 'Continue' }).last().click();
            await phoneInput.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
        }
        console.log('  [BillingPage] phone done');
        return rzpFrame;
    }

    async openTopupAndStartRazorpay(phone = '9737452251', amount = 500) {
        console.log('  [BillingPage] clicking openTopupModalBtn + submitTopupBtn');
        await this.openTopupModalBtn.click();
        await this.customTopupAmount.fill(String(amount));
        await this.submitTopupBtn.click();
        return this.enterRazorpayPhone(phone);
    }

    async selectRazorpayMethod(rzpFrame, testId, radioRegex) {
        console.log('  [BillingPage] clicking method:', testId);
        await rzpFrame.getByTestId(testId).click();
        console.log('  [BillingPage] checking radio:', radioRegex);
        await rzpFrame.getByRole('radio', { name: radioRegex }).check({ force: true });
        console.log('  [BillingPage] method selected:', testId);
    }

    async completeRazorpayPopup(triggerFn, outcome = 'Success') {
        console.log('  [BillingPage] waiting for popup...');
        const [popup] = await Promise.all([
            this.page.waitForEvent('popup'),
            triggerFn(),
        ]);
        console.log('  [BillingPage] clicking popup outcome:', outcome);
        await popup.getByRole('button', { name: outcome }).click();
        console.log('  [BillingPage] popup closed');
    }

    async closeRazorpayIfOpen() {
        const iframeEl = this.page.locator('iframe.razorpay-checkout-frame:visible').last();
        if (await iframeEl.isVisible().catch(() => false)) {
            const rzpFrame = iframeEl.contentFrame();
            await rzpFrame.locator('button[aria-label="Close"], button:has-text("×")').first().click({ timeout: 3000 }).catch(() => {});
            await this.page.waitForTimeout(500);
            if (await iframeEl.isVisible().catch(() => false)) {
                await this.page.keyboard.press('Escape').catch(() => {});
            }
        }
        if (await this.topupModal.isVisible().catch(() => false)) {
            await this.cancelTopupBtn.click({ timeout: 3000 }).catch(() => {});
        }
    }

    async selectPlan(planValue) {
        await this.page.locator(`label.plan-card[data-plan="${planValue}"]`).click();
    }

    async setSeats(seats) {
        await this.seatsInput.fill(String(seats));
    }

    async applyPromo(code) {
        await this.promoCodeInput.fill(code);
        await this.applyPromoBtn.click();
    }
}
