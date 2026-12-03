import fs from 'fs';
import path from 'path';
import { test as setup, expect } from '@playwright/test';

const authFile = path.join(process.cwd(), 'playwright', '.auth', 'user.json');

setup('authenticate standard user via API and save storageState', async ({ page, request }) => {
    fs.mkdirSync(path.dirname(authFile), { recursive: true });

    const email = process.env.TEST_USER_EMAIL || 'Test1@gmail.com';
    const password = process.env.TEST_USER_PASSWORD;

    if (!password) {
        // Fallback so offline/no-env runs still have a valid storageState file
        await page.goto('/');
        await page.context().storageState({ path: authFile });
        return;
    }

    const res = await request.post('https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/auth/login', {
        data: { email, password },
    });
    expect(res.ok()).toBeTruthy();
    const tokens = await res.json();
    expect(tokens.IdToken).toBeTruthy();

    await page.goto('/');
    await page.evaluate(t => {
        localStorage.setItem('access_token', t.AccessToken);
        localStorage.setItem('id_token', t.IdToken);
        localStorage.setItem('refresh_token', t.RefreshToken);
        localStorage.removeItem('mindspace_mode');
        localStorage.removeItem('mindspace_is_admin');
    }, tokens);

    await page.reload();
    await expect(page.locator('#app')).toBeVisible();
    await page.context().storageState({ path: authFile });
});
