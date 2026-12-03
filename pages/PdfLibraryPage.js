export class PdfLibraryPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        this.pdfsNav = page.locator('button.nav[data-page="pdfs"]');
        this.pdfsPage = page.locator('#pdfsPage');
        this.pdfFileInput = page.locator('#pdfFile');
        this.uploadButton = page.locator('#uploadButton');
        this.uploadResult = page.locator('#uploadResult');
        this.pdfList = page.locator('#pdfList');
        this.pdfCount = page.locator('#pdfCount');
        this.toasts = page.locator('#toasts');
    }

    async open() {
        await this.pdfsNav.click();
    }

    async setUploadFile(filePayload) {
        await this.pdfFileInput.setInputFiles(filePayload);
    }

    async clickUpload() {
        await this.uploadButton.click();
    }
}
