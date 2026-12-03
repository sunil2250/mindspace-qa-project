import { test, expect } from '@playwright/test';
import {
    API_BASE,
    USER_PASSWORD,
    getUserTokens,
    bearerHeaders,
} from '../fixtures/api-client.js';

test.describe('API: Workspace (Meta, Collections, Reminders)', () => {
    test('WORK-API-001: Unauthenticated requests to /workspace/* endpoints are rejected', async ({ request }) => {
        const checks = [
            request.get(`${API_BASE}/workspace/meta`),
            request.get(`${API_BASE}/workspace/collections`),
            request.get(`${API_BASE}/workspace/reminders`),
        ];
        const responses = await Promise.all(checks);
        for (const res of responses) {
            expect([401, 403]).toContain(res.status());
        }
    });

    test('WORK-API-002: Authenticated GET /workspace/meta, /workspace/collections, and /workspace/reminders return 200', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);
        const headers = bearerHeaders(IdToken);

        const [metaRes, colRes, remRes] = await Promise.all([
            request.get(`${API_BASE}/workspace/meta`, { headers }),
            request.get(`${API_BASE}/workspace/collections`, { headers }),
            request.get(`${API_BASE}/workspace/reminders`, { headers }),
        ]);

        expect(metaRes.status()).toBe(200);
        expect(colRes.status()).toBe(200);
        expect(remRes.status()).toBe(200);
    });

    test('WORK-API-003: /workspace/collections CRUD lifecycle (create -> list -> delete)', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);
        const headers = bearerHeaders(IdToken);

        let collectionId = null;
        try {
            const createRes = await request.post(`${API_BASE}/workspace/collections`, {
                headers,
                data: { action: 'create', name: `QA Collection ${Date.now()}` },
            });
            expect(createRes.status()).toBe(201);
            const created = await createRes.json();
            collectionId = created.collection?.collectionId || created.collectionId;
            expect(collectionId).toBeTruthy();

            const listRes = await request.get(`${API_BASE}/workspace/collections`, { headers });
            expect(listRes.status()).toBe(200);
            const listBody = await listRes.json();
            const collections = Array.isArray(listBody) ? listBody : (listBody.collections || []);
            expect(collections.some(c => c.collectionId === collectionId)).toBe(true);
        } finally {
            if (collectionId) {
                await request.post(`${API_BASE}/workspace/collections`, {
                    headers,
                    data: { action: 'delete', collectionId },
                });
            }
        }
    });
});
