import { test, expect } from '@playwright/test';
import {
    API_BASE,
    USER_EMAIL,
    USER_PASSWORD,
    ADMIN_EMAIL,
    ADMIN_PASSWORD,
    login,
    getUserTokens,
    getAdminTokens,
    bearerHeaders,
    rawHeaders,
} from '../fixtures/api-client.js';

test.describe('API: Auth & Security', () => {
    test('AUTH-API-001: Unauthenticated requests to protected auth/security endpoints are rejected', async ({ request }) => {
        const endpoints = [
            { method: 'get', path: '/auth/me' },
            { method: 'get', path: '/admin/stats' },
            { method: 'get', path: '/security/sessions' },
            { method: 'get', path: '/security/login-history' },
            { method: 'get', path: '/security/mfa' },
        ];

        for (const ep of endpoints) {
            const res = await request[ep.method](`${API_BASE}${ep.path}`);
            expect([401, 403], `Expected 401/403 on ${ep.path}, got ${res.status()}`).toContain(res.status());
        }
    });

    test('AUTH-API-002: POST /auth/login rejects invalid credentials and issues JWTs for valid user', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const bad = await login(request, USER_EMAIL, 'WrongPassword!999');
        expect(bad.status).toBe(401);
        expect(bad.body.message).toBe('Invalid email or password.');

        const ok = await login(request, USER_EMAIL, USER_PASSWORD);
        expect(ok.status).toBe(200);
        expect(typeof ok.body.IdToken).toBe('string');
        expect(typeof ok.body.AccessToken).toBe('string');
        expect(typeof ok.body.RefreshToken).toBe('string');
        expect(ok.body.IdToken.split('.')).toHaveLength(3);
    });

    test('AUTH-API-003: RBAC isolation across /auth/me and /admin/stats', async ({ request }) => {
        test.skip(!USER_PASSWORD || !ADMIN_PASSWORD, 'Requires TEST_USER_PASSWORD and TEST_ADMIN_PASSWORD in .env');

        const userTokens = await getUserTokens(request);

        const meRes = await request.get(`${API_BASE}/auth/me`, {
            headers: rawHeaders(userTokens.IdToken),
        });
        expect(meRes.status()).toBe(200);
        const meJson = await meRes.json();
        expect(meJson.email).toBeTruthy();

        const nonAdminStats = await request.get(`${API_BASE}/admin/stats`, {
            headers: rawHeaders(userTokens.IdToken),
        });
        expect([401, 403]).toContain(nonAdminStats.status());

        const adminTokens = await getAdminTokens(request);
        const adminStatsRes = await request.get(`${API_BASE}/admin/stats`, {
            headers: rawHeaders(adminTokens.IdToken),
        });
        expect(adminStatsRes.status()).toBe(200);
        expect(await adminStatsRes.json()).toBeTruthy();
    });

    test('AUTH-API-004: GET /security/sessions, /security/login-history, and /security/mfa return 200 for authenticated user', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const tokens = await getUserTokens(request);

        const [sessionsRes, historyRes, mfaRes] = await Promise.all([
            request.get(`${API_BASE}/security/sessions`, { headers: bearerHeaders(tokens.IdToken) }),
            request.get(`${API_BASE}/security/login-history`, { headers: bearerHeaders(tokens.IdToken) }),
            request.get(`${API_BASE}/security/mfa`, { headers: bearerHeaders(tokens.AccessToken) }),
        ]);

        expect(sessionsRes.status()).toBe(200);
        expect(historyRes.status()).toBe(200);
        expect(mfaRes.status()).toBe(200);
    });
});
