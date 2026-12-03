import { test, expect } from '@playwright/test';
import { ProfilePage } from '../../../pages/ProfilePage.js';
import { installMindspaceMocks, loginMockedUser } from '../../fixtures/apiMocks.js';

test.describe('Profile Update', () => {
    test('TC-036: Profile update rejects blank required fields', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const profilePage = new ProfilePage(page);

        await profilePage.open();
        await expect(profilePage.meResult).toHaveText('Authenticated and profile loaded.');

        await profilePage.updateProfile({
            name: '',
            phone: '+919876543210',
            gender: 'other',
            birthdate: '1998-05-15',
        });

        await expect(profilePage.updateResult).toHaveText('Please fill in all fields.');
    });

    test('TC-037: Profile update rejects invalid phone format', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const profilePage = new ProfilePage(page);

        await profilePage.open();
        await expect(profilePage.meResult).toHaveText('Authenticated and profile loaded.');

        await profilePage.updateProfile({
            name: 'Updated Name',
            phone: '12345',
            gender: 'male',
            birthdate: '1998-05-15',
        });

        await expect(profilePage.updateResult).toHaveText(
            'Enter mobile number in international format, e.g. +919876543210.'
        );
    });

    test('TC-038: Valid profile update saves all fields and persists on reload', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const profilePage = new ProfilePage(page);

        await profilePage.open();
        await expect(profilePage.meResult).toHaveText('Authenticated and profile loaded.');

        await profilePage.updateProfile({
            name: 'Sunil Updated',
            phone: '+919876543210',
            gender: 'male',
            birthdate: '1999-04-26',
        });

        await expect(profilePage.updateResult).toHaveText('Profile updated successfully.');
        await expect(profilePage.toasts).toContainText('Profile updated.');

        await page.reload();
        await profilePage.open();
        await expect(profilePage.meResult).toHaveText('Authenticated and profile loaded.');
        await expect(profilePage.nameInput).toHaveValue('Sunil Updated');
        await expect(profilePage.phoneInput).toHaveValue('+919876543210');
        await expect(profilePage.genderSelect).toHaveValue('male');
        await expect(profilePage.birthdateInput).toHaveValue('1999-04-26');
    });

    test('TC-039: Refresh profile button reloads latest user data from backend', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const profilePage = new ProfilePage(page);

        await profilePage.open();
        await expect(profilePage.meResult).toHaveText('Authenticated and profile loaded.');
        await expect(profilePage.emailInput).toHaveAttribute('readonly', '');
        await expect(profilePage.emailInput).toHaveValue(state.user.email);

        // Make an unsaved local edit and update backend state
        await profilePage.nameInput.fill('Unsaved Draft Name');
        state.user.name = 'Synced Backend Name';

        await profilePage.refresh();

        await expect(profilePage.meResult).toHaveText('Authenticated and profile loaded.');
        await expect(profilePage.nameInput).toHaveValue('Synced Backend Name');
        await expect(profilePage.userName).toHaveText('Synced Backend Name');
        await expect(profilePage.profileName).toHaveText('Synced Backend Name');
    });
});
