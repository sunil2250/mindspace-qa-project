/**
 * Stateful Playwright network mocks for Mindspace REST, AppSync GraphQL, and Razorpay APIs.
 * Keeps automated tests deterministic and non-destructive across parallel browsers.
 */
export async function installMindspaceMocks(page, options = {}) {
    const state = {
        user: {
            userId: options.userId ?? 'user-123',
            name: options.name ?? 'Test User',
            email: options.email ?? 'testuser@mindspace.test',
            phone_number: options.phone_number ?? '+919876543210',
            gender: options.gender ?? 'other',
            birthdate: options.birthdate ?? '1998-05-15',
        },
        isAdmin: options.isAdmin ?? false,
        isPremium: options.isPremium ?? false,
        adminStats: options.adminStats ?? {
            totalUsers: 14,
            totalNotes: 42,
            totalPdfs: 9,
        },
        notes: structuredClone(
            options.notes ?? [
                {
                    userId: 'user-123',
                    noteId: 'n-101',
                    title: 'AWS Architecture Notes',
                    content: 'Cognito handles authentication and AppSync serves GraphQL.',
                    createdAt: '2026-10-01T10:00:00Z',
                    updatedAt: '2026-10-01T10:00:00Z',
                },
                {
                    userId: 'user-123',
                    noteId: 'n-102',
                    title: 'Playwright Study Guide',
                    content: 'Use Page Object Models for maintainable E2E tests.',
                    createdAt: '2026-10-02T11:00:00Z',
                    updatedAt: '2026-10-02T11:00:00Z',
                },
                {
                    userId: 'user-123',
                    noteId: 'pdf-201',
                    title: 'Machine Learning Study Notes.pdf',
                    source: 'pdf',
                    filename: 'Machine Learning Study Notes.pdf',
                    content: 'Supervised, unsupervised, and reinforcement learning basics.',
                    createdAt: '2026-10-03T12:00:00Z',
                    updatedAt: '2026-10-03T12:00:00Z',
                },
            ]
        ),
        publicNotes: structuredClone(
            options.publicNotes ?? {
                'note-001': {
                    noteId: 'note-001',
                    title: 'Public Welcome Note',
                    content: 'Welcome to Mindspace shared knowledge.',
                    createdAt: '2026-09-15T09:30:00Z',
                },
            }
        ),
        nextNoteNum: 300,
        requests: {
            signup: [],
            upload: [],
            search: [],
            askai: [],
            adminStats: [],
        },
    };

    // Stub Razorpay checkout script so checkout opens deterministically offline
    await page.route('https://checkout.razorpay.com/v1/checkout.js', async route => {
        await route.fulfill({
            status: 200,
            contentType: 'application/javascript',
            body: `
                window.__razorpayOpened = false;
                window.__razorpayLastOptions = null;
                window.__razorpayInstance = null;
                window.Razorpay = function(options) {
                    window.__razorpayLastOptions = options;
                    window.__razorpayInstance = this;
                    this._handlers = {};
                    this.on = function(ev, fn) { this._handlers[ev] = fn; };
                    this.open = function() {
                        window.__razorpayOpened = true;
                        let el = document.getElementById('mock-razorpay-checkout');
                        if (!el) {
                            el = document.createElement('div');
                            el.id = 'mock-razorpay-checkout';
                            el.setAttribute('data-amount', String(options.amount));
                            el.setAttribute('data-currency', String(options.currency));
                            el.setAttribute('data-order-id', String(options.order_id));
                            el.textContent = 'Razorpay Checkout Mock';
                            document.body.appendChild(el);
                        }
                    };
                };
            `,
        });
    });

    // Stub Google GSI script cleanly to avoid external network timeouts
    await page.route('https://accounts.google.com/gsi/client', async route => {
        await route.fulfill({
            status: 200,
            contentType: 'application/javascript',
            body: 'window.google = window.google || { accounts: { id: { initialize: () => {}, renderButton: () => {} } } };',
        });
    });

    await page.route('https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/**', async route => {
        const req = route.request();
        const url = new URL(req.url());
        const path = url.pathname;
        const method = req.method();

        if (path.endsWith('/auth/login') && method === 'POST') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    AccessToken: 'mock-access-token',
                    IdToken: 'mock-id-token',
                    RefreshToken: 'mock-refresh-token',
                }),
            });
        }

        if (path.endsWith('/auth/signup') && method === 'POST') {
            const payload = req.postDataJSON();
            state.requests.signup.push(payload);
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ message: 'User created. Please verify email.' }),
            });
        }

        if (path.endsWith('/auth/me') && method === 'GET') {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(state.user),
            });
        }

        if (path.endsWith('/auth/me') && method === 'PUT') {
            const updates = req.postDataJSON();
            state.user = {
                ...state.user,
                name: updates.name,
                phone_number: updates.phone_number,
                gender: updates.gender,
                birthdate: updates.birthdate,
            };
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ message: 'Profile updated', user: state.user }),
            });
        }

        if (path.endsWith('/data/upload') && method === 'POST') {
            const filename = decodeURIComponent(url.searchParams.get('filename') || 'sample.pdf');
            state.requests.upload.push({ filename, headers: req.headers() });
            const pdfNote = {
                userId: state.user.userId,
                noteId: `pdf-${++state.nextNoteNum}`,
                title: filename,
                source: 'pdf',
                filename,
                content: `Extracted knowledge from ${filename}`,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
            state.notes.unshift(pdfNote);
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ message: 'Uploaded', note: pdfNote }),
            });
        }

        if (path.endsWith('/data/search') && method === 'GET') {
            const q = (url.searchParams.get('q') || '').trim().toLowerCase();
            state.requests.search.push(q);
            const matched = state.notes.filter(note => {
                const text = `${note.title || ''} ${note.content || ''} ${note.filename || ''}`.toLowerCase();
                return q && text.includes(q);
            });
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ notes: matched }),
            });
        }

        if (path.endsWith('/admin/stats') && method === 'GET') {
            state.requests.adminStats.push(req.headers());
            if (!state.isAdmin) {
                return route.fulfill({
                    status: 403,
                    contentType: 'application/json',
                    body: JSON.stringify({ message: 'Admin access required.' }),
                });
            }
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify(state.adminStats),
            });
        }

        return route.fulfill({
            status: 404,
            contentType: 'application/json',
            body: JSON.stringify({ message: `Unmocked endpoint: ${method} ${path}` }),
        });
    });

    await page.route('https://b3phuoe2snbo3ht67jz32txwiu.appsync-api.eu-north-1.amazonaws.com/graphql', async route => {
        const req = route.request();
        const body = req.postDataJSON() || {};
        const query = body.query || '';
        const variables = body.variables || {};

        if (query.includes('getPublicNote')) {
            const found = state.publicNotes[variables.noteId] || null;
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ data: { getPublicNote: found } }),
            });
        }

        if (query.includes('getNotes')) {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ data: { getNotes: state.notes } }),
            });
        }

        if (query.includes('createNote')) {
            const newNote = {
                userId: state.user.userId,
                noteId: `n-${++state.nextNoteNum}`,
                title: variables.title,
                content: variables.content,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
            state.notes.unshift(newNote);
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ data: { createNote: newNote } }),
            });
        }

        if (query.includes('updateNote')) {
            const idx = state.notes.findIndex(n => n.noteId === variables.noteId);
            if (idx === -1) {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ data: { updateNote: null } }),
                });
            }
            const updated = {
                ...state.notes[idx],
                title: variables.title,
                content: variables.content,
                updatedAt: new Date().toISOString(),
            };
            state.notes[idx] = updated;
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ data: { updateNote: updated } }),
            });
        }

        if (query.includes('deleteNote')) {
            const idx = state.notes.findIndex(n => n.noteId === variables.noteId);
            if (idx === -1) {
                return route.fulfill({
                    status: 200,
                    contentType: 'application/json',
                    body: JSON.stringify({ data: { deleteNote: null } }),
                });
            }
            const [removed] = state.notes.splice(idx, 1);
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({
                    data: { deleteNote: Boolean(removed) },
                }),
            });
        }

        if (query.includes('askai')) {
            state.requests.askai.push(req.headers());
            const clientIsPremium = await page.evaluate(() => localStorage.getItem('mindspace_is_premium') === 'true').catch(() => false);
            if (!state.isPremium && !clientIsPremium) {
                return route.fulfill({
                    status: 403,
                    contentType: 'application/json',
                    body: JSON.stringify({ errors: [{ message: 'Premium access required.' }] }),
                });
            }
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ data: { askai: 'Here is your AI summary.' } }),
            });
        }

        if (query.includes('createPaymentOrder')) {
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ data: { createPaymentOrder: 'order_mock_29900' } }),
            });
        }

        if (query.includes('verifyPayment')) {
            state.isPremium = true;
            return route.fulfill({
                status: 200,
                contentType: 'application/json',
                body: JSON.stringify({ data: { verifyPayment: true } }),
            });
        }

        return route.fulfill({
            status: 400,
            contentType: 'application/json',
            body: JSON.stringify({ errors: [{ message: `Unmocked GraphQL operation: ${query}` }] }),
        });
    });

    return state;
}

/**
 * Helper to log in as a mocked authenticated user on http://localhost:8000/.
 */
export async function loginMockedUser(page, state) {
    await page.goto('/');
    await page.locator('#username').fill(state.user.email);
    await page.locator('#password').fill('ValidPass123!');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.locator('#app').waitFor({ state: 'visible' });
}
