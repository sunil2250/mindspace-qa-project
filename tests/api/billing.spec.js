import { test, expect } from '@playwright/test';
import {
    API_BASE,
    USER_PASSWORD,
    getUserTokens,
    bearerHeaders,
} from '../fixtures/api-client.js';

test.describe('API: Billing, Wallet & Fintech', () => {
    test('BILL-API-001: Unauthenticated requests to billing & fintech endpoints are rejected', async ({ request }) => {
        const checks = [
            request.get(`${API_BASE}/billing/wallet`),
            request.get(`${API_BASE}/billing/subscription`),
            request.get(`${API_BASE}/billing/invoices`),
            request.post(`${API_BASE}/billing/refund`, { data: { invoiceId: 'inv-1', reason: 'test' } }),
            request.get(`${API_BASE}/fintech/ledger`),
            request.get(`${API_BASE}/fintech/risk`),
        ];
        const responses = await Promise.all(checks);
        for (const res of responses) {
            expect([401, 403]).toContain(res.status());
        }
    });

    test('BILL-API-002: Authenticated GET /billing/wallet, /billing/subscription, and /billing/invoices return valid contracts', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);
        const headers = bearerHeaders(IdToken);

        const [walletRes, subRes, invRes] = await Promise.all([
            request.get(`${API_BASE}/billing/wallet`, { headers }),
            request.get(`${API_BASE}/billing/subscription`, { headers }),
            request.get(`${API_BASE}/billing/invoices`, { headers }),
        ]);

        expect(walletRes.status()).toBe(200);
        const walletBody = await walletRes.json();
        expect(typeof walletBody.balance).toBe('number');

        expect(subRes.status()).toBe(200);
        const subBody = await subRes.json();
        expect(subBody).toBeTruthy();

        expect(invRes.status()).toBe(200);
        const invBody = await invRes.json();
        expect(Array.isArray(invBody.invoices || invBody)).toBe(true);
    });

    test('BILL-API-003: Negative validation on /billing/wallet topup and /billing/refund rejects invalid inputs', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);
        const headers = bearerHeaders(IdToken);

        const badTopup = await request.post(`${API_BASE}/billing/wallet`, {
            headers,
            data: { action: 'topup', amount: -100 },
        });
        expect(badTopup.status()).toBeGreaterThanOrEqual(400);
        expect(badTopup.status()).toBeLessThan(500);

        const badRefund = await request.post(`${API_BASE}/billing/refund`, {
            headers,
            data: { invoiceId: '' },
        });
        expect(badRefund.status()).toBeGreaterThanOrEqual(400);
        expect(badRefund.status()).toBeLessThan(500);
    });
});
