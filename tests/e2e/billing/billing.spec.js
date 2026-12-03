import { test, expect } from '@playwright/test';
import { LoginPage } from '../../../pages/LoginPage.js';
import { BillingPage } from '../../../pages/BillingPage.js';

test.use({ launchOptions: { slowMo: 400 } });

test('Billing, Wallet & Razorpay Modes (Single Window & Session)', async ({ page }) => {
    test.setTimeout(240000);

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login('Test1@gmail.com', 'Mindspace123!');

    const billingPage = new BillingPage(page);
    await billingPage.open();
    await expect(billingPage.billingPage).toBeVisible();

    await test.step('TC-045: Wallet Top-Up via Razorpay Netbanking (Success)', async () => {
        console.log('-> Step 1: Netbanking Success');
        const beforeText = await billingPage.walletBadge.textContent();
        const rzpFrame = await billingPage.openTopupAndStartRazorpay();

        await billingPage.selectRazorpayMethod(rzpFrame, 'netbanking', /^Netbanking/i);
        await billingPage.completeRazorpayPopup(
            () => rzpFrame.getByRole('button', { name: 'Bank of Baroda - Retail' }).first().click(),
            'Success'
        );

        await expect.soft(billingPage.walletBadge).not.toHaveText(beforeText || '', { timeout: 15000 });
    });

    await test.step('TC-046: Wallet Top-Up rejects zero or negative amount', async () => {
        console.log('-> Step 2: Zero/Negative Validation');
        await billingPage.resetToBilling();
        await billingPage.openTopupModalBtn.click();
        await expect.soft(billingPage.topupModal).toBeVisible();

        await billingPage.customTopupAmount.fill('0');
        await billingPage.submitTopupBtn.click();
        await expect.soft(billingPage.topupResult).toBeVisible();

        await billingPage.cancelTopupBtn.click();
        await expect.soft(billingPage.topupModal).toBeHidden();
    });

    await test.step('TC-047A: Wallet Top-Up via Razorpay Wallet (Airtel)', async () => {
        console.log('-> Step 3: Wallet (Airtel)');
        await billingPage.resetToBilling();
        const beforeText = await billingPage.walletBadge.textContent();
        const rzpFrame = await billingPage.openTopupAndStartRazorpay();

        await billingPage.selectRazorpayMethod(rzpFrame, 'wallet', /^Wallet/i);
        await billingPage.completeRazorpayPopup(
            () => rzpFrame.getByRole('button', { name: 'Airtel Payments Bank Airtel' }).click(),
            'Success'
        );

        await expect.soft(billingPage.walletBadge).not.toHaveText(beforeText || '', { timeout: 15000 });
    });

    await test.step('TC-047B: Wallet Top-Up via Razorpay Card', async () => {
        console.log('-> Step 4: Card');
        await billingPage.resetToBilling();
        const beforeText = await billingPage.walletBadge.textContent();
        const rzpFrame = await billingPage.openTopupAndStartRazorpay();

        await billingPage.selectRazorpayMethod(rzpFrame, 'card', /^Cards/i);
        await rzpFrame.getByRole('textbox', { name: 'Card Number' }).fill('4100 2800 0000 1007');
        await rzpFrame.getByRole('textbox', { name: 'MM / YY' }).fill('05 / 28');
        await rzpFrame.getByRole('textbox', { name: 'CVV' }).fill('722');
        await rzpFrame.locator('[data-test-id="add-card-cta"]').click();
        const maybeLaterBtn = rzpFrame.getByRole('button', { name: /Maybe later/i });
        if (await maybeLaterBtn.waitFor({ state: 'visible', timeout: 5000 }).then(() => true).catch(() => false)) {
            await billingPage.completeRazorpayPopup(() => maybeLaterBtn.click(), 'Success');
        }

        await expect.soft(billingPage.walletBadge).not.toHaveText(beforeText || '', { timeout: 15000 });
    });

    await test.step('TC-047C: Wallet Top-Up via Razorpay Pay Later (LazyPay)', async () => {
        console.log('-> Step 5: Pay Later (LazyPay)');
        await billingPage.resetToBilling();
        const beforeText = await billingPage.walletBadge.textContent();
        const rzpFrame = await billingPage.openTopupAndStartRazorpay();

        await billingPage.selectRazorpayMethod(rzpFrame, 'paylater', /^Pay Later/i);
        await rzpFrame.getByRole('button', { name: 'LazyPay LazyPay' }).click();

        await expect.soft(billingPage.walletBadge).not.toHaveText(beforeText || '', { timeout: 15000 });
    });

    await test.step('TC-045-FAIL: Wallet Top-Up via Razorpay Netbanking (Failure keeps balance unchanged)', async () => {
        console.log('-> Step 6: Netbanking Failure');
        await billingPage.resetToBilling();
        const beforeText = await billingPage.walletBadge.textContent();
        const rzpFrame = await billingPage.openTopupAndStartRazorpay();

        await billingPage.selectRazorpayMethod(rzpFrame, 'netbanking', /^Netbanking/i);
        await billingPage.completeRazorpayPopup(
            () => rzpFrame.getByRole('button', { name: 'Bank of Baroda - Retail' }).first().click(),
            'Failure'
        );

        await expect.soft(billingPage.walletBadge).toHaveText(beforeText || '', { timeout: 10000 });
    });
});
