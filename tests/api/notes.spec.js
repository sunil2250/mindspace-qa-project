import { test, expect } from '@playwright/test';
import {
    API_BASE,
    PUBLIC_API_KEY,
    USER_PASSWORD,
    getUserTokens,
    rawHeaders,
    bearerHeaders,
    graphql,
} from '../fixtures/api-client.js';

test.describe('API: Notes, Search & Extensions', () => {
    test('NOTES-API-001: Guest x-api-key accesses getPublicNote and cannot access private getNotes', async ({ request }) => {
        const pub = await graphql(
            request,
            'query GetPublicNote($noteId: ID!, $category: String!) { getPublicNote(noteId: $noteId, category: $category) { noteId title content } }',
            { noteId: 'note-001', category: 'public' },
            { 'x-api-key': PUBLIC_API_KEY },
        );
        expect(pub.status).toBe(200);
        expect(pub.body.errors).toBeUndefined();
        expect(pub.body.data?.getPublicNote?.noteId).toBe('note-001');

        const priv = await graphql(
            request,
            'query GetNotes { getNotes { noteId title } }',
            {},
            { 'x-api-key': PUBLIC_API_KEY },
        );
        expect(priv.status >= 400 || Array.isArray(priv.body.errors)).toBe(true);
    });

    test('NOTES-API-002: Unauthenticated requests to /data/search and /notes-ext/* are rejected', async ({ request }) => {
        const endpoints = [
            '/data/search?q=test',
            '/notes-ext/public-links',
            '/notes-ext/annotations?noteId=note-001',
            '/notes-ext/bulk',
        ];
        for (const path of endpoints) {
            const res = await request.get(`${API_BASE}${path}`);
            expect([401, 403], `Expected 401/403 on ${path}, got ${res.status()}`).toContain(res.status());
        }
    });

    test('NOTES-API-003: AppSync GraphQL CRUD lifecycle (createNote -> getNotes -> updateNote -> deleteNote)', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);
        let createdNoteId = null;

        try {
            const create = await graphql(
                request,
                'mutation CreateNote($title: String!, $content: String!) { createNote(title: $title, content: $content) { noteId title content } }',
                { title: `API Contract ${Date.now()}`, content: 'Created by Playwright API suite' },
                { Authorization: IdToken },
            );
            expect(create.status).toBe(200);
            expect(create.body.errors).toBeUndefined();
            createdNoteId = create.body.data?.createNote?.noteId;
            expect(createdNoteId).toBeTruthy();

            const list = await graphql(
                request,
                'query GetNotes { getNotes { noteId title content } }',
                {},
                { Authorization: IdToken },
            );
            expect(list.body.errors).toBeUndefined();
            expect(list.body.data.getNotes.some(n => n.noteId === createdNoteId)).toBe(true);

            const update = await graphql(
                request,
                'mutation UpdateNote($noteId: ID!, $title: String!, $content: String!) { updateNote(noteId: $noteId, title: $title, content: $content) { noteId title content } }',
                { noteId: createdNoteId, title: 'API Contract Updated', content: 'Updated content' },
                { Authorization: IdToken },
            );
            expect(update.body.errors).toBeUndefined();
            expect(update.body.data.updateNote.title).toBe('API Contract Updated');
        } finally {
            if (createdNoteId) {
                await graphql(
                    request,
                    'mutation DeleteNote($noteId: ID!) { deleteNote(noteId: $noteId) }',
                    { noteId: createdNoteId },
                    { Authorization: IdToken },
                );
            }
        }
    });

    test('NOTES-API-004: GET /data/search returns 200 with matches and empty array for non-existent query', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);

        const matchRes = await request.get(`${API_BASE}/data/search?q=Test`, {
            headers: rawHeaders(IdToken),
        });
        expect(matchRes.status()).toBe(200);
        const matchBody = await matchRes.json();
        expect(Array.isArray(matchBody.notes)).toBe(true);

        const emptyRes = await request.get(`${API_BASE}/data/search?q=zzzznonexistent999`, {
            headers: rawHeaders(IdToken),
        });
        expect(emptyRes.status()).toBe(200);
        const emptyBody = await emptyRes.json();
        expect(emptyBody.notes).toEqual([]);
    });

    test('NOTES-API-005: GET /notes-ext/public-links and /notes-ext/bulk return 200 for authenticated user', async ({ request }) => {
        test.skip(!USER_PASSWORD, 'Requires TEST_USER_PASSWORD in .env');

        const { IdToken } = await getUserTokens(request);
        const [linksRes, bulkRes] = await Promise.all([
            request.get(`${API_BASE}/notes-ext/public-links`, { headers: rawHeaders(IdToken) }),
            request.get(`${API_BASE}/notes-ext/bulk`, { headers: bearerHeaders(IdToken) }),
        ]);
        expect(linksRes.status()).toBe(200);
        expect(bulkRes.status()).toBe(200);
    });
});
