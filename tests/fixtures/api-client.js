export const API_BASE = 'https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev';
export const APPSYNC_URL = 'https://b3phuoe2snbo3ht67jz32txwiu.appsync-api.eu-north-1.amazonaws.com/graphql';
export const PUBLIC_API_KEY = 'da2-ra6akg7wrfghvpliucu3briore';

export const USER_EMAIL = process.env.TEST_USER_EMAIL || 'Test1@gmail.com';
export const USER_PASSWORD = process.env.TEST_USER_PASSWORD || '';
export const ADMIN_EMAIL = process.env.TEST_ADMIN_EMAIL || 'Admin1@gmail.com';
export const ADMIN_PASSWORD = process.env.TEST_ADMIN_PASSWORD || '';

export function bearerHeaders(token) {
    return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
    };
}

export function rawHeaders(token) {
    return {
        'Content-Type': 'application/json',
        Authorization: token,
    };
}

export async function login(request, email, password) {
    const res = await request.post(`${API_BASE}/auth/login`, {
        data: { email, password },
    });
    const body = await res.json().catch(() => ({}));
    return { res, status: res.status(), body };
}

export async function getUserTokens(request) {
    const { res, status, body } = await login(request, USER_EMAIL, USER_PASSWORD);
    if (!res.ok() || !body.IdToken) {
        throw new Error(`User login failed (${status}) for ${USER_EMAIL}: ${body.message || body.error || 'Check .env TEST_USER_PASSWORD'}`);
    }
    return body;
}

export async function getAdminTokens(request) {
    const { res, status, body } = await login(request, ADMIN_EMAIL, ADMIN_PASSWORD);
    if (!res.ok() || !body.IdToken) {
        throw new Error(`Admin login failed (${status}) for ${ADMIN_EMAIL}: ${body.message || body.error || 'Check .env TEST_ADMIN_PASSWORD'}`);
    }
    return body;
}

export async function graphql(request, query, variables = {}, headers = {}) {
    const res = await request.post(APPSYNC_URL, {
        headers: {
            'Content-Type': 'application/json',
            ...headers,
        },
        data: { query, variables },
    });
    const body = await res.json().catch(() => ({}));
    return { res, status: res.status(), body };
}
