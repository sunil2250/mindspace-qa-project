import { test, expect } from '@playwright/test';
import {
    API_BASE,
    USER_PASSWORD,
    getUserTokens,
    bearerHeaders,
} from '../fixtures/api-client.js';

test.describe('API: AI (Ask AI, Chat History, Summarize, Saved Searches)', () => {
    test('AI-API-001: Unauthenticated requests to AI endpoints are rejected with 401/403', async ({ request }) => {
        const checks = [
            request.get(`${API_BASE}/ai/chat-history`),
            request.get(`${API_BASE}/ai/saved-searches`),
            request.post(`${API_BASE}/ai/ask`, { data: { question: 'Hello' } }),
            request.post(`${API_BASE}/ai/summarize`, { data: { content: 'Test content' } }),
        ];
        const responses = await Promise.all(checks);
        for (const res of responses) {
            expect([401, 403]).toContain(res.status());
        }
    });

    test('AI-API-002: /ai/saved-searches CRUD lifecycle & validation (POST 400 -> POST 201 -> GET 200 -> DELETE 200)', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);
        const headers = bearerHeaders(IdToken);

        // Validation: empty name must return 400
        const badRes = await request.post(`${API_BASE}/ai/saved-searches`, {
            headers,
            data: { name: '   ', query: 'notes' },
        });
        expect(badRes.status()).toBe(400);

        let searchId = null;
        try {
            const presetName = `QA Preset ${Date.now()}`;
            const createRes = await request.post(`${API_BASE}/ai/saved-searches`, {
                headers,
                data: { name: presetName, query: 'architecture', filters: { tag: 'qa' } },
            });
            expect(createRes.status()).toBe(201);
            const createBody = await createRes.json();
            searchId = createBody.search?.searchId;
            expect(searchId).toBeTruthy();

            const listRes = await request.get(`${API_BASE}/ai/saved-searches`, { headers });
            expect(listRes.status()).toBe(200);
            const listBody = await listRes.json();
            expect(Array.isArray(listBody.searches)).toBe(true);
            expect(listBody.searches.some(s => s.searchId === searchId)).toBe(true);
        } finally {
            if (searchId) {
                const delRes = await request.delete(`${API_BASE}/ai/saved-searches?searchId=${encodeURIComponent(searchId)}`, { headers });
                expect(delRes.status()).toBe(200);
            }
        }
    });

    test('AI-API-003: GET /ai/chat-history returns 200 with sessions array', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);
        const res = await request.get(`${API_BASE}/ai/chat-history`, {
            headers: bearerHeaders(IdToken),
        });
        expect(res.status()).toBe(200);
        const body = await res.json();
        expect(Array.isArray(body.sessions)).toBe(true);
    });
});
