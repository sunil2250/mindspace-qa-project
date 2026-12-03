import { test, expect } from '@playwright/test';
import { PdfLibraryPage } from '../../../pages/PdfLibraryPage.js';
import { installMindspaceMocks, loginMockedUser } from '../../fixtures/apiMocks.js';

test.describe('PDF Library', () => {
    test('TC-030: Upload PDF with no file selected shows validation error', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const pdfPage = new PdfLibraryPage(page);

        await pdfPage.open();
        await pdfPage.clickUpload();

        await expect(pdfPage.uploadResult).toHaveText('Please select a PDF file.');
        expect(state.requests.upload).toHaveLength(0);
    });

    test('TC-031: Valid .pdf file upload succeeds and updates PDF counter', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const pdfPage = new PdfLibraryPage(page);

        await expect(pdfPage.pdfCount).toHaveText('1');
        await pdfPage.open();
        await pdfPage.setUploadFile({
            name: 'QA-Study-Guide.pdf',
            mimeType: 'application/pdf',
            buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF'),
        });
        await pdfPage.clickUpload();

        await expect(pdfPage.uploadResult).toContainText('PDF uploaded successfully.');
        await expect(pdfPage.toasts).toContainText('PDF uploaded and queued for processing.');
        expect(state.requests.upload).toHaveLength(1);

        // uploadPDF() triggers loadNotes() after 3000ms
        await expect(pdfPage.pdfCount).toHaveText('2', { timeout: 7000 });
        await expect(pdfPage.pdfList).toContainText('QA-Study-Guide.pdf');
    });

    test('TC-032: Uploading non-PDF file type is rejected gracefully', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const pdfPage = new PdfLibraryPage(page);

        await expect(pdfPage.pdfCount).toHaveText('1');
        await pdfPage.open();
        await pdfPage.setUploadFile({
            name: 'notes.txt',
            mimeType: 'text/plain',
            buffer: Buffer.from('Plain text is not a PDF'),
        });
        await pdfPage.clickUpload();

        await expect(pdfPage.uploadResult).toHaveText('Please select a PDF file.');
        await expect(pdfPage.pdfCount).toHaveText('1');
        expect(state.requests.upload).toHaveLength(0);
    });

    test('TC-033: PDF list renders PDF cards with badge, extracted text, and favorite toggle', async ({ page }) => {
        const state = await installMindspaceMocks(page);
        await loginMockedUser(page, state);
        const pdfPage = new PdfLibraryPage(page);

        await pdfPage.open();
        await expect(pdfPage.pdfsPage).toBeVisible();
        await expect(pdfPage.pdfCount).toHaveText('1');

        const firstCard = pdfPage.pdfList.locator('article.card').first();
        await expect(firstCard).toBeVisible();
        await expect(firstCard).toContainText('Machine Learning Study Notes.pdf');
        await expect(firstCard).toContainText('Supervised, unsupervised, and reinforcement learning basics.');
        await expect(firstCard.locator('.badge.pdf')).toHaveText('PDF');

        // PDF cards support favorite toggle (no edit/delete buttons on PDF cards)
        const favBtn = firstCard.locator('button.fav');
        await expect(favBtn).toHaveText('☆');
        await favBtn.click();
        await expect(favBtn).toHaveText('★');
        await expect(favBtn).toHaveClass(/on/);
    });

    test('TC-034: Empty PDF library displays empty-state placeholder', async ({ page }) => {
        const state = await installMindspaceMocks(page, { notes: [] });
        await loginMockedUser(page, state);
        const pdfPage = new PdfLibraryPage(page);

        await pdfPage.open();
        await expect(pdfPage.pdfCount).toHaveText('0');
        await expect(pdfPage.pdfList).toContainText('Uploaded PDFs with extracted text will appear here.');
    });
});
