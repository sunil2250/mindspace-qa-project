import { test, expect } from '@playwright/test';
import {
    API_BASE,
    USER_PASSWORD,
    getUserTokens,
    rawHeaders,
} from '../fixtures/api-client.js';

test.describe('API: Teams, Orgs & RBAC', () => {
    test('TEAM-API-001: Unauthenticated requests to /teams/* endpoints are rejected', async ({ request }) => {
        const checks = [
            request.get(`${API_BASE}/teams/orgs`),
            request.get(`${API_BASE}/teams/members?orgId=org-1`),
            request.get(`${API_BASE}/teams/shares?orgId=org-1`),
            request.get(`${API_BASE}/teams/comments?noteId=note-001`),
            request.get(`${API_BASE}/teams/approvals?orgId=org-1`),
        ];
        const responses = await Promise.all(checks);
        for (const res of responses) {
            expect([401, 403]).toContain(res.status());
        }
    });

    test('TEAM-API-002: GET /teams/orgs returns 200 with orgs list for authenticated user', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);
        const res = await request.get(`${API_BASE}/teams/orgs`, {
            headers: rawHeaders(IdToken),
        });
        expect(res.status()).toBe(200);
        const body = await res.json();
        expect(Array.isArray(body) || Array.isArray(body.orgs)).toBe(true);
    });
});
