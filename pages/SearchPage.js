export class SearchPage {
    /**
     * @param {import('@playwright/test').Page} page
     */
    constructor(page) {
        this.page = page;

        this.searchNav = page.locator('button.nav[data-page="search"]');
        this.searchPage = page.locator('#searchPage');
        this.searchInput = page.locator('#searchQuery');
        this.searchButton = page.locator('#searchForm button[type="submit"]');
        this.searchResult = page.locator('#searchResult');
        this.searchList = page.locator('#searchList');
        this.resultCards = page.locator('#searchList .result');
        this.searchHistoryBar = page.locator('#searchHistoryBar');
        this.searchHistoryChips = page.locator('#searchHistoryChips');
        this.historyChipButtons = page.locator('#searchHistoryChips [data-history-query]');
        this.clearSearchHistoryBtn = page.locator('#clearSearchHistoryBtn');
    }

    historyChip(query) {
        return this.searchHistoryChips.locator(`[data-history-query="${query}"]`);
    }

    async open() {
        await this.searchNav.click();
    }

    async search(query) {
        await this.searchInput.fill(query ?? '');
        await this.searchButton.click();
    }
}
