import { test, expect } from '../../fixtures/appFixtures.js';
import { AskAiPremiumPage } from '../../../pages/AskAiPremiumPage.js';

test.describe('Billing, Wallet & Fintech E2E (Mocked)', () => {
    test('TC-108: Multi-step Plan Checkout with Promo Code, Razorpay Verification, Ask AI Unlock & Invoice Receipt', async ({ billingPage, authenticatedPage }) => {
        const askPage = new AskAiPremiumPage(authenticatedPage);

        await test.step('Step 1: Select Pro Annual plan with 2 seats', async () => {
            await billingPage.open();
            await expect(billingPage.currentTierBadge).toHaveText('Free Plan');
            await billingPage.selectPlan('pro_annual');
            await billingPage.setSeats(2);
            await billingPage.next1Btn.click();
            await expect(billingPage.step2).toBeVisible();
        });

        await test.step('Step 2: Validate billing form, reject bad promo, apply SAVE20 with GST math', async () => {
            // 2499 * 2 = 4998; + 18% GST (900) = 5898
            await expect(billingPage.totalAmount).toHaveText('₹5898');

            await billingPage.applyPromo('BADCODE');
            await expect(billingPage.step2Status).toHaveText('Invalid promo code.');

            await billingPage.applyPromo('SAVE20');
            await expect(billingPage.step2Status).toContainText('Promo code SAVE20 applied (20% off).');
            // 4998 - 1000 (20% rounded) = 3998; + 18% GST (720) = 4718
            await expect(billingPage.totalAmount).toHaveText('₹4718');

            await billingPage.billingNameInput.fill('');
            await billingPage.next2Btn.click();
            await expect(billingPage.step2Status).toHaveText('Please enter a valid billing name and email.');

            await billingPage.billingNameInput.fill('Test User');
            await billingPage.billingEmailInput.fill('billing@mindspace.test');
            await billingPage.next2Btn.click();
            await expect(billingPage.step3).toBeVisible();
            await expect(billingPage.reviewTotal).toHaveText('₹4718');
        });

        await test.step('Step 3: Pay with Razorpay, verify payment callback, and generate invoice', async () => {
            await billingPage.payBtn.click();
            await expect(billingPage.mockRazorpayModal).toBeVisible();
            await expect(billingPage.mockRazorpayModal).toHaveAttribute('data-amount', '471800');

            await authenticatedPage.evaluate(async () => {
                await window.__razorpayLastOptions.handler({
                    razorpay_order_id: window.__razorpayLastOptions.order_id,
                    razorpay_payment_id: 'pay_mock_998877',
                    razorpay_signature: 'sig_mock_valid',
                });
            });

            await expect(billingPage.step3Status).toContainText('Payment verified! Premium activated.');
            await expect(billingPage.currentTierBadge).toHaveText('Premium Active');
            await expect(billingPage.premiumHeaderBadge).toBeVisible();
            await expect(billingPage.invoicesBody).toContainText('Pro Annual (2 seats)');
            await expect(billingPage.invoicesBody).toContainText('₹4718');

            const receiptPromise = authenticatedPage.waitForEvent('download');
            await billingPage.invoicesBody.locator('button[data-receipt]').first().click();
            const receiptDownload = await receiptPromise;
            expect(receiptDownload.suggestedFilename()).toMatch(/^INV-\d+\.txt$/);
        });

        await test.step('Step 4: Ask AI now succeeds after Premium activation', async () => {
            await askPage.openAskAi();
            await askPage.ask('Summarize my architecture notes');
            await expect(askPage.askAnswer).toHaveText('Here is your AI summary.');
        });
    });

    test('TC-109: Razorpay payment.failed and modal ondismiss keep user on Free Plan with no invoice', async ({ billingPage, authenticatedPage }) => {
        await billingPage.open();
        await billingPage.next1Btn.click();
        await billingPage.billingNameInput.fill('Test User');
        await billingPage.billingEmailInput.fill('billing@mindspace.test');
        await billingPage.next2Btn.click();
        await billingPage.payBtn.click();

        await expect(billingPage.mockRazorpayModal).toBeVisible();
        await authenticatedPage.evaluate(() => {
            window.__razorpayInstance._handlers['payment.failed']({
                error: { description: 'Card declined by issuer' },
            });
        });

        await expect(billingPage.step3Status).toHaveText('Payment failed. Please retry.');
        await expect(billingPage.toasts).toContainText('Payment failed.');
        await expect(billingPage.payBtn).toBeEnabled();
        await expect(billingPage.currentTierBadge).toHaveText('Free Plan');
        await expect(billingPage.invoicesBody).toContainText('No invoices yet.');

        // Dismissing Razorpay modal cleanly unlocks retry without getting stuck disabled
        await billingPage.payBtn.click();
        await expect(billingPage.step3Status).toHaveText('Complete payment in the Razorpay window…');
        await authenticatedPage.evaluate(() => window.__razorpayLastOptions.modal.ondismiss());
        await expect(billingPage.step3Status).toHaveText('Payment cancelled. You can retry.');
        await expect(billingPage.payBtn).toBeEnabled();
    });

    test('TC-116: Data-driven validation matrix for GSTIN, Card (Luhn/Expiry/CVV), UPI, and NetBanking', async ({ billingPage }) => {
        await billingPage.open();
        await billingPage.next1Btn.click();
        await billingPage.billingNameInput.fill('Patriot QA User');
        await billingPage.billingEmailInput.fill('qa@patriotpay.test');

        const cases = [
            {
                label: 'Invalid GSTIN',
                setup: async () => {
                    await billingPage.billingGstinInput.fill('BADGSTIN');
                },
                expectedError: 'Invalid GSTIN format',
            },
            {
                label: 'Invalid Luhn Card',
                setup: async () => {
                    await billingPage.billingGstinInput.fill('29ABCDE1234F1Z5');
                    await billingPage.paymentMethodSelect.selectOption('card');
                    await billingPage.cardNumberInput.fill('4111111111111112');
                    await billingPage.cardExpiryInput.fill('12/28');
                    await billingPage.cardCvvInput.fill('123');
                },
                expectedError: 'Invalid card number.',
            },
            {
                label: 'Invalid Card Expiry',
                setup: async () => {
                    await billingPage.cardNumberInput.fill('4111111111111111');
                    await billingPage.cardExpiryInput.fill('15/28');
                },
                expectedError: 'Invalid expiry date',
            },
            {
                label: 'Invalid CVV',
                setup: async () => {
                    await billingPage.cardExpiryInput.fill('12/28');
                    await billingPage.cardCvvInput.fill('1');
                },
                expectedError: 'Invalid CVV.',
            },
            {
                label: 'Invalid UPI ID',
                setup: async () => {
                    await billingPage.paymentMethodSelect.selectOption('upi');
                    await billingPage.upiIdInput.fill('not-a-upi-id');
                },
                expectedError: 'Invalid UPI ID',
            },
            {
                label: 'Missing NetBanking bank',
                setup: async () => {
                    await billingPage.paymentMethodSelect.selectOption('netbanking');
                    await billingPage.bankSelect.selectOption('');
                },
                expectedError: 'Please select a bank.',
            },
        ];

        for (const tc of cases) {
            await test.step(tc.label, async () => {
                await tc.setup();
                await billingPage.next2Btn.click();
                await expect(billingPage.step2Status).toContainText(tc.expectedError);
            });
        }

        // Valid UPI + GSTIN advances cleanly to Step 3
        await billingPage.paymentMethodSelect.selectOption('upi');
        await billingPage.upiIdInput.fill('patriot@okaxis');
        await billingPage.next2Btn.click();
        await expect(billingPage.step3).toBeVisible();
        await expect(billingPage.orderSummary).toContainText('29ABCDE1234F1Z5');
        await expect(billingPage.orderSummary).toContainText('UPI');
    });

    test('TC-117: Wallet credits + Promo + GST math, Idempotency guard & Full Refund lifecycle', async ({ billingPage, authenticatedPage }) => {
        await billingPage.open();
        await expect(billingPage.walletBadge).toHaveText('Wallet: ₹200');
        await billingPage.next1Btn.click();

        await billingPage.billingNameInput.fill('Fintech User');
        await billingPage.billingEmailInput.fill('fintech@patriotpay.test');
        await billingPage.paymentMethodSelect.selectOption('card');
        await billingPage.cardNumberInput.fill('4111111111111111');
        await billingPage.cardExpiryInput.fill('12/28');
        await billingPage.cardCvvInput.fill('456');

        // Pro Monthly (299) + 18% GST (54) = 353; Apply SAVE20 (-60) => taxable 239 + GST 43 = 282; Apply Wallet (-200) => 82
        await billingPage.applyPromo('SAVE20');
        await billingPage.applyWalletCheckbox.check();
        await expect(billingPage.totalAmount).toHaveText('₹82');

        await billingPage.next2Btn.click();
        await expect(billingPage.reviewTotal).toHaveText('₹82');

        await billingPage.payBtn.click();
        await expect(billingPage.payBtn).toBeDisabled();
        await expect(billingPage.mockRazorpayModal).toBeVisible();

        // Trigger payment handler twice to prove idempotency blocks duplicate invoice creation
        await authenticatedPage.evaluate(async () => {
            const payload = {
                razorpay_order_id: window.__razorpayLastOptions.order_id,
                razorpay_payment_id: 'pay_fintech_101',
                razorpay_signature: 'sig_fintech_101',
            };
            await window.__razorpayLastOptions.handler(payload);
            await window.__razorpayLastOptions.handler(payload);
        });

        await expect(billingPage.walletBadge).toHaveText('Wallet: ₹0');
        await expect(billingPage.invoicesBody.locator('tr')).toHaveCount(1);
        await expect(billingPage.invoicesBody).toContainText('Paid');
        await expect(billingPage.invoicesBody).toContainText('₹82');

        // Request Refund validation & submission
        await billingPage.invoicesBody.locator('[data-refund-open]').first().click();
        await expect(billingPage.refundModal).toBeVisible();
        await billingPage.submitRefundBtn.click();
        await expect(billingPage.refundResult).toContainText('Please select a reason and enter at least 10 characters.');

        await billingPage.refundReasonCategory.selectOption('Duplicate Charge');
        await billingPage.refundReasonDetails.fill('Accidental double test order on checkout.');
        await billingPage.submitRefundBtn.click();
        await expect(billingPage.refundModal).toBeHidden();
        await expect(billingPage.invoicesBody).toContainText('Refund Requested');

        // Filter by Refund Requested, approve refund, verify wallet credited back + Premium revoked
        await billingPage.ledgerStatusFilter.selectOption('Refund Requested');
        await expect(billingPage.invoicesBody.locator('tr')).toHaveCount(1);
        await billingPage.invoicesBody.locator('[data-refund-approve]').first().click();

        await expect(billingPage.walletBadge).toHaveText('Wallet: ₹82');
        await expect(billingPage.currentTierBadge).toHaveText('Free Plan');
        await billingPage.ledgerStatusFilter.selectOption('Refunded');
        await expect(billingPage.invoicesBody).toContainText('Refunded');
    });

    test('TC-126: Zero-gateway wallet settlement (total === ₹0) bypasses Razorpay, deducts GST total & activates Premium', async ({ billingPage, authenticatedPage }) => {
        const askPage = new AskAiPremiumPage(authenticatedPage);
        let createOrderCalls = 0;
        authenticatedPage.on('request', req => {
            if (req.url().includes('/billing/')) {
                createOrderCalls++;
            }
        });

        await authenticatedPage.evaluate(() => {
            localStorage.setItem('mindspace_wallet_balance', '500');
        });

        await billingPage.open();
        await expect(billingPage.walletBadge).toHaveText('Wallet: ₹500');
        await billingPage.next1Btn.click();

        await billingPage.billingNameInput.fill('Wallet VIP');
        await billingPage.billingEmailInput.fill('vip@mindspace.test');
        await billingPage.applyWalletCheckbox.check();

        // Pro Monthly ₹299 + 18% GST ₹54 = ₹353 gross; fully covered by ₹500 wallet => ₹0 due
        await expect(billingPage.totalAmount).toHaveText('₹0');
        await billingPage.next2Btn.click();
        await expect(billingPage.reviewTotal).toHaveText('₹0');

        await billingPage.payBtn.click();

        await expect(billingPage.step3Status).toContainText('Payment verified! Premium activated.');
        await expect(billingPage.mockRazorpayModal).toHaveCount(0);
        expect(createOrderCalls, '₹0 settlement must bypass /billing/* gateway calls').toBe(0);

        // Wallet deducted by exact GST-inclusive grossTotal (500 - 353 = 147)
        await expect(billingPage.walletBadge).toHaveText('Wallet: ₹147');
        await expect(billingPage.invoicesBody).toContainText('Wallet Credits');
        await expect(billingPage.invoicesBody).toContainText('₹0');
        await expect(billingPage.invoicesBody).toContainText('Paid');

        // Verify Ask AI unlocked and functional
        await askPage.openAskAi();
        await askPage.ask('Summarize my architecture notes');
        await expect(askPage.askAnswer).toHaveText('Here is your AI summary.');
    });

    test('TC-128: Team Workspace plan, STUDENT50 promo, wizard back navigation & Top-Up modal presets', async ({ billingPage, authenticatedPage }) => {
        await billingPage.open();

        // Top-up modal preset buttons & cancel flow
        await billingPage.openTopupModalBtn.click();
        await expect(billingPage.topupModal).toBeVisible();
        await authenticatedPage.locator('.topup-amt-btn[data-amt="1000"]').click();
        await expect(billingPage.customTopupAmount).toHaveValue('1000');
        await billingPage.cancelTopupBtn.click();
        await expect(billingPage.topupModal).toBeHidden();

        // Select Team Workspace (₹5999) and advance
        await billingPage.selectPlan('team_annual');
        await billingPage.next1Btn.click();
        await expect(billingPage.step2).toBeVisible();

        // Empty promo error, then valid STUDENT50 (50% off -> 5999 - 3000 = 2999 + 540 GST = 3539)
        await billingPage.applyPromo('');
        await expect(billingPage.step2Status).toHaveText('Please enter a promo code.');
        await billingPage.applyPromo('STUDENT50');
        await expect(billingPage.step2Status).toContainText('Promo code STUDENT50 applied (50% off).');
        await expect(billingPage.totalAmount).toHaveText('₹3539');

        // Navigate forward to Step 3 and back through Step 2 to Step 1
        await billingPage.billingNameInput.fill('Team Lead');
        await billingPage.billingEmailInput.fill('lead@mindspace.test');
        await billingPage.next2Btn.click();
        await expect(billingPage.step3).toBeVisible();
        await expect(billingPage.reviewTotal).toHaveText('₹3539');

        await billingPage.back3Btn.click();
        await expect(billingPage.step2).toBeVisible();
        await billingPage.back2Btn.click();
        await expect(billingPage.step1).toBeVisible();
    });
});
