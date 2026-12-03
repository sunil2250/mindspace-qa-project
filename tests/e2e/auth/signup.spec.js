import { test, expect } from '@playwright/test';
import { SignupPage } from '../../../pages/SignupPage.js';
import { installMindspaceMocks } from '../../fixtures/apiMocks.js';

test.describe('User Registration / Signup', () => {
    test('TC-012: Signup fails when any required field is blank', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        const signupPage = new SignupPage(page);

        await signupPage.goto();
        await signupPage.openSignupForm();
        await signupPage.fillAndSubmit({
            name: '',
            phone: '+919876543210',
            gender: 'other',
            birthdate: '1998-05-15',
            email: 'newuser@mindspace.test',
            password: 'ValidPass123!',
        });

        await expect(signupPage.statusMessage).toHaveText('Please fill in all fields.');
        expect(state.requests.signup).toHaveLength(0);
    });

    test('TC-013: Signup rejects name shorter than 2 characters', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        const signupPage = new SignupPage(page);

        await signupPage.goto();
        await signupPage.openSignupForm();
        await signupPage.fillAndSubmit({
            name: 'A',
            phone: '+919876543210',
            gender: 'other',
            birthdate: '1998-05-15',
            email: 'newuser@mindspace.test',
            password: 'ValidPass123!',
        });

        await expect(signupPage.statusMessage).toHaveText('Name must be between 2-100 characters.');
        expect(state.requests.signup).toHaveLength(0);
    });

    test('TC-014: Signup rejects password shorter than 8 characters', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        const signupPage = new SignupPage(page);

        await signupPage.goto();
        await signupPage.openSignupForm();
        await signupPage.fillAndSubmit({
            name: 'Sunil QA',
            phone: '+919876543210',
            gender: 'male',
            birthdate: '1998-05-15',
            email: 'newuser@mindspace.test',
            password: 'Pass12!',
        });

        await expect(signupPage.statusMessage).toHaveText('Password must be at least 8 characters.');
        expect(state.requests.signup).toHaveLength(0);
    });

    test('TC-015: Signup rejects phone number without + country code', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        const signupPage = new SignupPage(page);

        await signupPage.goto();
        await signupPage.openSignupForm();
        await signupPage.fillAndSubmit({
            name: 'Sunil QA',
            phone: '9876543210',
            gender: 'male',
            birthdate: '1998-05-15',
            email: 'newuser@mindspace.test',
            password: 'ValidPass123!',
        });

        await expect(signupPage.statusMessage).toHaveText(
            'Enter mobile number in international format, e.g. +919876543210.'
        );
        expect(state.requests.signup).toHaveLength(0);
    });

    test('TC-016: Valid signup details create account and prompt verification', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        const signupPage = new SignupPage(page);

        await signupPage.goto();
        await signupPage.openSignupForm();
        await signupPage.fillAndSubmit({
            name: 'Sunil QA',
            phone: '+919876543210',
            gender: 'male',
            birthdate: '1998-05-15',
            email: 'unique.qa.user@mindspace.test',
            password: 'ValidPass123!',
        });

        await expect(signupPage.statusMessage).toHaveText(
            'Account created! Check your email for verification.'
        );
        expect(state.requests.signup).toHaveLength(1);
    });

    test('TC-016b: Signup rejects invalid email format and surfaces backend duplicate-email error', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        const signupPage = new SignupPage(page);

        await signupPage.goto();
        await signupPage.openSignupForm();
        await signupPage.fillAndSubmit({
            name: 'Sunil QA',
            phone: '+919876543210',
            gender: 'male',
            birthdate: '1998-05-15',
            email: 'invalid-email',
            password: 'ValidPass123!',
        });

        await expect(signupPage.statusMessage).toHaveText('Please enter a valid email address.');
        expect(state.requests.signup).toHaveLength(0);

        await page.route('**/auth/signup', route =>
            route.fulfill({
                status: 400,
                contentType: 'application/json',
                body: JSON.stringify({ message: 'An account with the given email already exists.' }),
            })
        );

        await signupPage.fillAndSubmit({
            name: 'Sunil QA',
            phone: '+919876543210',
            gender: 'male',
            birthdate: '1998-05-15',
            email: 'existing@mindspace.test',
            password: 'ValidPass123!',
        });

        await expect(signupPage.statusMessage).toHaveText(
            'Signup failed: An account with the given email already exists.'
        );
    });
});
