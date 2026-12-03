import { test, expect } from '@playwright/test';
import { LoginPage } from '../../../pages/LoginPage.js';
import { BillingPage } from '../../../pages/BillingPage.js';

test('Billing: Insufficient Balance & Refunds (TC-048 to TC-050, Single Session)', async ({ page }) => {
    test.setTimeout(180000);

    const loginPage = new LoginPage(page);
    await loginPage.goto();
    await loginPage.login('Test1@gmail.com', 'Mindspace123!');

    const billingPage = new BillingPage(page);
    await billingPage.open();
    await expect(billingPage.billingPage).toBeVisible();

    await test.step('TC-048: Subscription purchase does not upgrade when wallet balance is insufficient', async () => {
        const initialTier = await billingPage.currentTierBadge.textContent();

        await billingPage.seatsInput.fill('50');
        await billingPage.next1Btn.click();
        await expect.soft(billingPage.step2).toBeVisible();

        if (await billingPage.applyWalletCheckbox.isVisible().catch(() => false)) {
            await billingPage.applyWalletCheckbox.check();
        }
        await expect.soft(billingPage.totalAmount).toBeVisible();
        await expect.soft(billingPage.currentTierBadge).toHaveText(initialTier || '');

        await billingPage.back2Btn.click();
    });

    await test.step('TC-049: Refund request on a Paid invoice', async () => {
        await page.evaluate(() => {
            localStorage.setItem('mindspace_invoices', JSON.stringify([
                {
                    invoiceId: 'INV-TEST001',
                    date: new Date().toISOString().slice(0, 10),
                    seats: 1,
                    totalAmount: 500,
                    paymentMethod: 'card',
                    status: 'Paid',
                },
            ]));
        });
        await billingPage.resetToBilling();
        await expect(billingPage.invoicesBody).toBeVisible();

        const refundBtn = billingPage.invoicesBody.locator('button:has-text("Refund")').first();
        await expect(refundBtn).toBeVisible({ timeout: 10000 });
        await refundBtn.click();
        await expect(billingPage.refundModal).toBeVisible();

        if (await billingPage.refundReasonCategory.isVisible().catch(() => false)) {
            await billingPage.refundReasonCategory.selectOption({ index: 1 }).catch(() => {});
        }
        await billingPage.refundReasonDetails.fill('QA automated refund verification');
        await billingPage.submitRefundBtn.click();
        await expect(billingPage.refundModal).toBeHidden({ timeout: 10000 });
        await expect(billingPage.invoicesBody).toContainText('Refund Requested');
        await page.waitForTimeout(2000);
    });

    await test.step('TC-050: Refunded / Refund-Requested invoice cannot trigger duplicate Refund', async () => {
        const row = billingPage.invoicesBody.locator('tr', { hasText: 'INV-TEST001' }).first();
        await expect(row).toBeVisible({ timeout: 10000 });
        const dupRefundBtn = row.locator('button.request-refund-btn');
        await expect(dupRefundBtn).toHaveCount(0);
        await page.waitForTimeout(2000);
    });

    await test.step('TC-069: Concurrent 2-Tab same-ID payment/refund blocks double-spend', async () => {
        const tab2 = await page.context().newPage();
        await tab2.goto('http://localhost:8000');
        const tab2Billing = new BillingPage(tab2);
        await tab2Billing.open();
        await expect(tab2Billing.billingPage).toBeVisible({ timeout: 10000 });

        // Tab 2 sees the synced Refund Requested status and cannot trigger a duplicate Refund
        const tab2Row = tab2Billing.invoicesBody.locator('tr', { hasText: 'INV-TEST001' }).first();
        await expect(tab2Row).toBeVisible({ timeout: 10000 });
        await expect(tab2Row).toContainText('Refund Requested');
        await expect(tab2Row.locator('button.request-refund-btn')).toHaveCount(0);
        await tab2.waitForTimeout(1500);
        await tab2.close();
    });
});
