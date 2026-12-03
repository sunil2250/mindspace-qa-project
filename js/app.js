const LOGIN_API_URL =
    "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/auth/login";

const SIGNUP_API_URL =
    "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/auth/signup";

const ME_API_URL =
    "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/auth/me";

const UPLOAD_PDF_API_URL =
    "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/data/upload";

const SEARCH_NOTES_API_URL =
    "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/data/search";

const APPSYNC_URL =
    "https://b3phuoe2snbo3ht67jz32txwiu.appsync-api.eu-north-1.amazonaws.com/graphql";

const ADMIN_STATS_API_URL =
    "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/admin/stats";


const PUBLIC_API_KEY = "da2-ra6akg7wrfghvpliucu3briore";

let notes = [];
let currentMode = localStorage.getItem("mindspace_mode") || "auth"; // "auth" or "guest"
let selectedNoteKeys = new Set();
let currentNotesPage = 1;
let activeTagFilter = "";
let editInitialSnapshot = null;
let billingState = {
    step: 1,
    plan: "pro_monthly",
    seats: 1,
    name: "",
    email: "",
    gstin: "",
    paymentMethod: "razorpay_gateway",
    promoCode: "",
    discountPct: 0,
    useWallet: false,
    idempotencyKey: "",
    isPaying: false,
    processedKeys: new Set()
};
let adminDirectory = [];
let adminSortState = { field: "name", dir: "asc" };
let adminCurrentPage = 1;

const DEFAULT_COLLECTIONS = ["General", "Work", "Study", "Personal"];

const PLAN_CATALOG = {
    pro_monthly: { label: "Pro Monthly", price: 299, period: "month" },
    pro_annual: { label: "Pro Annual", price: 2499, period: "year" },
    team_annual: { label: "Team Workspace", price: 5999, period: "year" }
};

const PROMO_CODES = {
    SAVE20: 20,
    STUDENT50: 50
};

function getWalletBalance() {
    const raw = localStorage.getItem("mindspace_wallet_balance");
    if (raw === null) return 200;
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 ? num : 200;
}

function setWalletBalance(amount) {
    localStorage.setItem("mindspace_wallet_balance", String(Math.max(0, Math.round(amount))));
}

function getAuditLogs() {
    try {
        return JSON.parse(localStorage.getItem("mindspace_audit_logs") || "[]");
    } catch {
        return [];
    }
}

function recordAuditLog(category, eventName, details) {
    const logs = getAuditLogs();
    logs.unshift({
        timestamp: new Date().toISOString(),
        category,
        eventName,
        details
    });
    localStorage.setItem("mindspace_audit_logs", JSON.stringify(logs.slice(0, 100)));
    renderAuditLogs();
}

function getElement(id) {
    return document.getElementById(id);
}

function setStatus(elementId, message, type) {
    const element = getElement(elementId);

    if (!element) {
        console.warn(`Status element not found: ${elementId}`);
        return;
    }

    element.textContent = message;
    element.className = `status status-${type}`;
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>'"]/g, character => {
        const replacements = {
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            "'": "&#39;",
            "\"": "&quot;"
        };

        return replacements[character];
    });
}

function showToast(message, options = {}) {
    const toast = document.createElement("div");

    toast.className = "toast";
    toast.textContent = message;

    if (typeof options.onUndo === "function") {
        const undoBtn = document.createElement("button");
        undoBtn.type = "button";
        undoBtn.className = "toast-undo";
        undoBtn.id = "toastUndoBtn";
        undoBtn.textContent = "Undo";
        undoBtn.addEventListener("click", () => {
            options.onUndo();
            toast.remove();
        });
        toast.appendChild(undoBtn);
    }

    getElement("toasts").appendChild(toast);

    setTimeout(() => toast.remove(), options.onUndo ? 5000 : 3200);
}

function isJwtExpired(token) {
    if (!token || typeof token !== "string") return false;
    const parts = token.split(".");
    if (parts.length !== 3) return false; // Non-JWT test tokens (e.g. mock-id-token)
    try {
        const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
        const payload = JSON.parse(atob(base64));
        return typeof payload.exp === "number" && payload.exp * 1000 <= Date.now();
    } catch {
        return false;
    }
}

function handleSessionExpired(reason = "Session expired. Please sign in again.") {
    localStorage.removeItem("access_token");
    localStorage.removeItem("id_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("mindspace_is_admin");
    localStorage.removeItem("mindspace_is_premium");
    notes = [];
    selectedNoteKeys.clear();
    getElement("app")?.classList.add("hidden");
    getElement("auth")?.classList.remove("hidden");
    setStatus("loginResult", reason, "error");
    showToast(reason);
}

async function graphqlRequest(query, variables = {}) {
    const idToken = localStorage.getItem("id_token");

    if (!idToken) {
        throw new Error("Please login first.");
    }

    if (isJwtExpired(idToken)) {
        handleSessionExpired();
        throw new Error("Session expired. Please sign in again.");
    }

    const response = await fetch(APPSYNC_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": idToken
        },
        body: JSON.stringify({
            query: query,
            variables: variables
        })
    });

    const data = await response.json();

    console.log("AppSync response:", data);

    if (!response.ok) {
        const errMsg =
            (Array.isArray(data?.errors) && data.errors.map(e => e.message).filter(Boolean).join(", ")) ||
            data?.message ||
            "GraphQL request failed.";
        if (response.status === 401 || /expired|unauthorized/i.test(errMsg)) {
            handleSessionExpired();
        }
        throw new Error(errMsg);
    }

    if (data.errors) {
        throw new Error(
            data.errors.map(error => error.message).join(", ")
        );
    }

    return data.data;
}
//
async function publicGraphqlRequest(query, variables = {}) {
    const response = await fetch(APPSYNC_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "x-api-key": PUBLIC_API_KEY
        },
        body: JSON.stringify({
            query: query,
            variables: variables
        })
    });

    const data = await response.json();

    console.log("AppSync public response:", data);

    if (!response.ok) {
        throw new Error(
            data.message || "GraphQL request failed."
        );
    }

    if (data.errors) {
        throw new Error(
            data.errors.map(error => error.message).join(", ")
        );
    }

    return data.data;
}

function getNoteContent(note) {
    return note.description || note.content || note.extractedText || "No content";
}

function isPDFNote(note) {
    const sourceText = `${note.source || ""} ${note.type || ""} ${note.title || ""} ${note.filename || ""}`;

    return sourceText.toLowerCase().includes("pdf");
}

function getNoteKey(note, index) {
    return note.noteId || note.id || `${note.title || "note"}-${index}`;
}

function getFavorites() {
    try {
        return JSON.parse(localStorage.getItem("mindspace_favorites") || "[]");
    } catch (error) {
        return [];
    }
}

function toggleFavorite(noteKey) {
    const favorites = getFavorites();
    const index = favorites.indexOf(noteKey);

    if (index === -1) {
        favorites.push(noteKey);
    } else {
        favorites.splice(index, 1);
    }

    localStorage.setItem("mindspace_favorites", JSON.stringify(favorites));
    renderAllNotes();
}

function getNoteMetaMap() {
    try {
        return JSON.parse(localStorage.getItem("mindspace_note_meta") || "{}");
    } catch {
        return {};
    }
}

function saveNoteMetaMap(map) {
    localStorage.setItem("mindspace_note_meta", JSON.stringify(map));
}

function getNoteMeta(noteKey) {
    const map = getNoteMetaMap();
    return {
        category: "General",
        priority: "Medium",
        tags: [],
        pinned: false,
        ...(map[noteKey] || {})
    };
}

function setNoteMeta(noteKey, partial) {
    const map = getNoteMetaMap();
    map[noteKey] = { ...getNoteMeta(noteKey), ...partial };
    saveNoteMetaMap(map);
}

function getTrashedIds() {
    try {
        return JSON.parse(localStorage.getItem("mindspace_trashed_notes") || "[]");
    } catch {
        return [];
    }
}

function setTrashedIds(ids) {
    localStorage.setItem("mindspace_trashed_notes", JSON.stringify(Array.from(new Set(ids))));
}

function parseTagsInput(raw) {
    return Array.from(
        new Set(
            String(raw || "")
                .split(",")
                .map(t => t.trim().toLowerCase())
                .filter(Boolean)
        )
    ).slice(0, 5);
}

function togglePin(noteKey) {
    const meta = getNoteMeta(noteKey);
    setNoteMeta(noteKey, { pinned: !meta.pinned });
    applyWorkspaceFilters();
}

function moveNoteToTrash(noteKey) {
    const trashed = getTrashedIds();
    if (!trashed.includes(noteKey)) {
        trashed.push(noteKey);
        setTrashedIds(trashed);
    }
    selectedNoteKeys.delete(noteKey);
    renderAllNotes();
    recordAuditLog("WORKSPACE", "NOTE_TRASHED", `Moved ${noteKey} to Trash`);
    showToast("Note moved to Trash.", {
        onUndo: () => restoreNoteFromTrash(noteKey)
    });
}

function restoreNoteFromTrash(noteKey) {
    const trashed = getTrashedIds().filter(id => id !== noteKey);
    setTrashedIds(trashed);
    selectedNoteKeys.delete(noteKey);
    renderAllNotes();
    recordAuditLog("WORKSPACE", "NOTE_RESTORED", `Restored ${noteKey} from Trash`);
    showToast("Note restored from Trash.");
}

function formatNoteTimestamp(raw) {
    if (!raw) return "Personal library";
    const parsed = new Date(raw);
    if (Number.isNaN(parsed.getTime())) return String(raw);
    return parsed.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function createNoteCard(note, index) {
    const source = isPDFNote(note) ? "PDF" : "Manual note";
    const noteKey = getNoteKey(note, index);
    const meta = getNoteMeta(noteKey);
    const isFavorite = getFavorites().includes(noteKey);
    const isAuthenticated = localStorage.getItem("id_token") !== null;
    const isTrashed = getTrashedIds().includes(noteKey);
    const isSelected = selectedNoteKeys.has(noteKey);

    // Only show edit/delete buttons for authenticated users and non-PDF notes
    const showActions = isAuthenticated && !isPDFNote(note) && note.noteId;

    const actionsHTML = isTrashed
        ? `<div class="card-actions">
               <button class="icon-btn restore-btn" data-restore="${escapeHTML(noteKey)}" title="Restore note">↺</button>
               ${showActions ? `<button class="icon-btn delete-btn" data-delete="${escapeHTML(note.noteId)}" title="Delete permanently">🗑</button>` : ""}
           </div>`
        : (showActions ? `
            <div class="card-actions">
                <button class="icon-btn pin-btn" data-pin="${escapeHTML(noteKey)}" title="Pin note">${meta.pinned ? "📌" : "📍"}</button>
                <button class="icon-btn edit-btn" data-edit="${escapeHTML(note.noteId)}" title="Edit note">✎</button>
                <button class="icon-btn trash-btn" data-trash="${escapeHTML(noteKey)}" title="Move to trash">🗄</button>
                <button class="icon-btn delete-btn" data-delete="${escapeHTML(note.noteId)}" title="Delete note">🗑</button>
            </div>
        ` : "");

    const tagsHTML = meta.tags.length
        ? `<div class="tag-row">${meta.tags.map(tag => `<button type="button" class="tag-chip tag-chip-btn" data-tag-filter="${escapeHTML(tag)}">#${escapeHTML(tag)}</button>`).join("")}</div>`
        : "";

    return `
        <article class="card" data-note-key="${escapeHTML(noteKey)}">
            <div class="card-top">
                <div class="card-badges">
                    ${isAuthenticated ? `<input type="checkbox" class="note-select" data-select="${escapeHTML(noteKey)}" aria-label="Select note" ${isSelected ? "checked" : ""}>` : ""}
                    <span class="badge ${source === "PDF" ? "pdf" : ""}">${source}</span>
                    <span class="badge">${escapeHTML(meta.category)}</span>
                    <span class="badge priority-${escapeHTML(meta.priority)}">${escapeHTML(meta.priority)}</span>
                    ${meta.pinned ? `<span class="badge pinned-badge">Pinned</span>` : ""}
                </div>
                <div class="card-controls">
                    <button class="fav ${isFavorite ? "on" : ""}" data-fav="${escapeHTML(noteKey)}" aria-label="Toggle favorite">
                        ${isFavorite ? "★" : "☆"}
                    </button>
                    ${actionsHTML}
                </div>
            </div>
            <h2>${escapeHTML(note.title || note.filename || "Untitled note")}</h2>
            <p>${escapeHTML(getNoteContent(note))}</p>
            ${tagsHTML}
            <small class="meta">${escapeHTML(formatNoteTimestamp(note.createdAt || note.date))}</small>
        </article>
    `;
}

function renderFavorites() {
    const favorites = getFavorites();
    const trashed = new Set(getTrashedIds());

    const favoriteNotes = notes.filter((note, index) => {
        const key = getNoteKey(note, index);
        return !trashed.has(key) && favorites.includes(key);
    });

    getElement("favoritesList").innerHTML = favoriteNotes.length
        ? favoriteNotes.map(createNoteCard).join("")
        : `<div class="empty">No favorites yet. Use the star on a note to save it locally.</div>`;
}

function updateBulkBar(visibleNotes) {
    const bulkBar = getElement("bulkToolbar");
    if (!bulkBar) return;
    const viewMode = getElement("notesViewMode")?.value || "active";
    const count = selectedNoteKeys.size;
    bulkBar.classList.toggle("hidden", count === 0);
    const countEl = getElement("bulkSelectedCount");
    if (countEl) countEl.textContent = `${count} selected`;

    getElement("bulkTrashBtn")?.classList.toggle("hidden", viewMode === "trash");
    getElement("bulkRestoreBtn")?.classList.toggle("hidden", viewMode !== "trash");

    const selectAll = getElement("selectAllNotes");
    if (selectAll) {
        selectAll.checked = visibleNotes.length > 0 && visibleNotes.every((n, i) => selectedNoteKeys.has(getNoteKey(n, i)));
    }
}

function applyWorkspaceFilters(resetPage = false) {
    if (resetPage) currentNotesPage = 1;
    const query = (getElement("notesFilter")?.value || "").trim().toLowerCase();
    const categoryFilter = getElement("notesCategoryFilter")?.value || "all";
    const priorityFilter = getElement("notesPriorityFilter")?.value || "all";
    const typeFilter = getElement("notesTypeFilter")?.value || "all";
    const sortBy = getElement("notesSort")?.value || "pinned_newest";
    const viewMode = getElement("notesViewMode")?.value || "active";
    const pageSizeRaw = getElement("notesPageSize")?.value || "6";

    const trashed = new Set(getTrashedIds());
    const priorityRank = { High: 3, Medium: 2, Low: 1 };

    let filtered = notes.filter((note, index) => {
        const key = getNoteKey(note, index);
        const isTrashed = trashed.has(key);
        if (viewMode === "trash" ? !isTrashed : isTrashed) return false;

        const meta = getNoteMeta(key);
        if (categoryFilter !== "all" && meta.category !== categoryFilter) return false;
        if (priorityFilter !== "all" && meta.priority !== priorityFilter) return false;
        if (typeFilter === "manual" && isPDFNote(note)) return false;
        if (typeFilter === "pdf" && !isPDFNote(note)) return false;
        if (activeTagFilter && !meta.tags.includes(activeTagFilter)) return false;

        if (query) {
            const haystack = `${note.title || ""} ${getNoteContent(note)} ${meta.category} ${meta.tags.join(" ")}`.toLowerCase();
            if (!haystack.includes(query)) return false;
        }
        return true;
    });

    const activeTagBar = getElement("activeTagBar");
    if (activeTagBar) {
        activeTagBar.classList.toggle("hidden", !activeTagFilter);
        if (activeTagFilter) getElement("activeTagLabel").textContent = `#${activeTagFilter}`;
    }

    filtered.sort((a, b) => {
        const metaA = getNoteMeta(getNoteKey(a, 0));
        const metaB = getNoteMeta(getNoteKey(b, 0));
        if (sortBy === "pinned_newest") {
            if (metaA.pinned !== metaB.pinned) return metaA.pinned ? -1 : 1;
            return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
        }
        if (sortBy === "oldest") {
            return String(a.createdAt || "").localeCompare(String(b.createdAt || ""));
        }
        if (sortBy === "title_asc") {
            return String(a.title || "").localeCompare(String(b.title || ""));
        }
        if (sortBy === "priority_desc") {
            return (priorityRank[metaB.priority] || 0) - (priorityRank[metaA.priority] || 0);
        }
        return 0;
    });

    const pageSize = pageSizeRaw === "all" ? Math.max(filtered.length, 1) : Number(pageSizeRaw) || 6;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (currentNotesPage > totalPages) currentNotesPage = totalPages;

    const start = (currentNotesPage - 1) * pageSize;
    const paged = filtered.slice(start, start + pageSize);

    getElement("notesList").innerHTML = paged.length
        ? paged.map((n, idx) => createNoteCard(n, start + idx)).join("")
        : `<div class="empty">${viewMode === "trash" ? "Trash is empty." : "No notes match the current filters."}</div>`;

    const paginationEl = getElement("notesPagination");
    if (paginationEl) {
        paginationEl.classList.toggle("hidden", totalPages <= 1);
        getElement("notesPageInfo").textContent = `Page ${currentNotesPage} of ${totalPages}`;
        getElement("prevNotesPage").disabled = currentNotesPage <= 1;
        getElement("nextNotesPage").disabled = currentNotesPage >= totalPages;
    }

    updateBulkBar(paged);
}

function renderAllNotes(notesToRender = null) {
    const trashed = new Set(getTrashedIds());
    const activeNotes = notes.filter((n, idx) => !trashed.has(getNoteKey(n, idx)));
    const pdfNotes = activeNotes.filter(isPDFNote);

    getElement("noteCount").textContent = activeNotes.filter(note => !isPDFNote(note)).length;
    getElement("pdfCount").textContent = pdfNotes.length;

    if (Array.isArray(notesToRender)) {
        getElement("notesList").innerHTML = notesToRender.length
            ? notesToRender.map(createNoteCard).join("")
            : `<div class="empty">No notes yet. Create your first note to start your library.</div>`;
    } else {
        applyWorkspaceFilters();
    }

    getElement("pdfList").innerHTML = pdfNotes.length
        ? pdfNotes.map(createNoteCard).join("")
        : `<div class="empty">Uploaded PDFs with extracted text will appear here.</div>`;

    getElement("dashboardNotes").innerHTML = activeNotes.length
        ? activeNotes.slice(0, 4).map(note => `
            <div class="action">
                <span>
                    <b>${escapeHTML(note.title || note.filename || "Untitled note")}</b>
                    <small>${escapeHTML(getNoteContent(note))}</small>
                </span>
                <em class="badge ${isPDFNote(note) ? "pdf" : ""}">${isPDFNote(note) ? "PDF" : "Note"}</em>
            </div>
        `).join("")
        : `<div class="empty">Your recently created notes will appear here.</div>`;

    renderFavorites();
}

function highlightText(text, query) {
    const escapedText = escapeHTML(text);

    const words = query
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));

    if (!words.length) {
        return escapedText;
    }

    return escapedText.replace(
        new RegExp(`(${words.join("|")})`, "gi"),
        "<mark>$1</mark>"
    );
}

function renderSearchResults(searchResults, query) {
    if (!searchResults.length) {
        getElement("searchList").innerHTML = `
            <div class="empty">No notes matched “${escapeHTML(query)}”. Try another keyword.</div>
        `;

        return;
    }

    getElement("searchList").innerHTML = searchResults.map(note => `
        <article class="result">
            <div class="resulttop">
                <span class="badge ${isPDFNote(note) ? "pdf" : ""}">${isPDFNote(note) ? "PDF" : "Manual note"}</span>
                ${note.score != null ? `<small>Relevance ${escapeHTML(note.score)}</small>` : ""}
            </div>
            <h2>${highlightText(note.title || note.filename || "Untitled note", query)}</h2>
            <p>${highlightText(getNoteContent(note), query)}</p>
        </article>
    `).join("");
}

function showPage(pageName) {
    const pages = {
        dashboard: ["OVERVIEW", "Dashboard"],
        notes: ["LIBRARY", "Notes"],
        pdfs: ["LIBRARY", "PDFs"],
        search: ["KNOWLEDGE SEARCH", "Search"],
        ask: ["FUTURE INTELLIGENCE", "Ask AI"],
        favorites: ["PERSONAL LIBRARY", "Favorites"],
        billing: ["SUBSCRIPTION", "Plans & Billing"],
        settings: ["ACCOUNT", "Settings"],
        public: ["PUBLIC NOTES", "Browse"],
        admin: ["ADMIN", "Admin Dashboard"],
        teams: ["ORGANIZATIONS", "Teams & RBAC"],
        security: ["SECURITY & SESSIONS", "Security & 2FA"]
    };

    if (!pages[pageName]) {
        return;
    }

    document.querySelectorAll(".page").forEach(page => {
        page.classList.toggle("active", page.id === `${pageName}Page`);
    });

    document.querySelectorAll(".nav").forEach(link => {
        link.classList.toggle("active", link.dataset.page === pageName);
    });

    getElement("kicker").textContent = pages[pageName][0];
    getElement("pageTitle").textContent = pages[pageName][1];
    getElement("sidebar").classList.remove("open");

    if (pageName === "settings" && localStorage.getItem("id_token")) {
        getCurrentUser();
    }

    if (pageName === "billing") {
        syncBillingUI();
    }

    if (pageName === "teams") {
        loadTeamsUI();
    }
    processPendingInvite();

    if (pageName === "security") {
        loadSecurityUI();
    }

    if (pageName === "admin" && localStorage.getItem("id_token") && !getElement("adminDashboardResult")?.textContent) {
        loadAdminStats().then(stats => {
            if (stats) renderAdminDashboard(stats);
        });
    }
}

function syncUiMode(isGuest) {
    getElement("authBrand")?.classList.toggle("hidden", isGuest);
    getElement("authNav")?.classList.toggle("hidden", isGuest);
    getElement("authSideBottom")?.classList.toggle("hidden", isGuest);

    getElement("guestSidebarInfo")?.classList.toggle("hidden", !isGuest);
    getElement("guestNav")?.classList.toggle("hidden", !isGuest);
    getElement("guestSideBottom")?.classList.toggle("hidden", !isGuest);

    getElement("quickSearch")?.classList.toggle("hidden", isGuest);
    getElement("commandPaletteBtn")?.classList.toggle("hidden", isGuest);
    document.querySelector('header [data-action="new"]')?.classList.toggle("hidden", isGuest);
    getElement("buyPremiumBtn")?.classList.toggle("hidden", isGuest);

    const isPremium = !isGuest && localStorage.getItem("mindspace_is_premium") === "true";
    getElement("premiumStatusBadge")?.classList.toggle("hidden", !isPremium);

    const adminNavBtn = getElement("adminNavBtn");
    if (adminNavBtn) {
        const isAdmin = !isGuest && localStorage.getItem("mindspace_is_admin") === "true";
        adminNavBtn.classList.toggle("hidden", !isAdmin);
    }
}

function showApplication() {
    currentMode = "auth";
    getElement("auth").classList.add("hidden");
    getElement("app").classList.remove("hidden");

    syncUiMode(false);
    showPage("dashboard");
}

function extractAdminMetric(value, aliases) {
    const aliasSet = new Set(aliases.map(alias => alias.toLowerCase().replace(/[^a-z0-9]/g, "")));

    function parseScalar(node) {
        if (typeof node === "number") {
            return Number.isFinite(node) ? node : undefined;
        }
        if (typeof node === "string") {
            const trimmed = node.trim();
            if (!trimmed) return undefined;
            const asNumber = Number(trimmed);
            return Number.isNaN(asNumber) ? undefined : asNumber;
        }
        return undefined;
    }

    function walk(node) {
        if (node === null || node === undefined) {
            return undefined;
        }

        if (typeof node === "string") {
            const trimmed = node.trim();
            if (!trimmed) {
                return undefined;
            }

            try {
                return walk(JSON.parse(trimmed));
            } catch (error) {
                return undefined;
            }
        }

        if (Array.isArray(node)) {
            for (const item of node) {
                const found = walk(item);
                if (found !== undefined) {
                    return found;
                }
            }
            return undefined;
        }

        if (typeof node === "object") {
            for (const [key, child] of Object.entries(node)) {
                const normalized = key.toLowerCase().replace(/[^a-z0-9]/g, "");

                if (aliasSet.has(normalized)) {
                    const direct = parseScalar(child);
                    if (direct !== undefined) {
                        return direct;
                    }
                    const nested = walk(child);
                    if (nested !== undefined) {
                        return nested;
                    }
                }
            }

            for (const child of Object.values(node)) {
                const foundInChild = walk(child);
                if (foundInChild !== undefined) {
                    return foundInChild;
                }
            }
        }

        return undefined;
    }

    const found = walk(value);
    return Number.isFinite(Number(found)) ? Number(found) : 0;
}

function buildDefaultAdminDirectory(totalUsers) {
    const seed = [
        { id: "u-1", name: "Admin User", email: "admin@mindspace.test", role: "admin", notes: 12, status: "active" },
        { id: "u-2", name: "Aarav Sharma", email: "aarav@mindspace.test", role: "premium", notes: 18, status: "active" },
        { id: "u-3", name: "Priya Nair", email: "priya@mindspace.test", role: "member", notes: 5, status: "active" },
        { id: "u-4", name: "Rohan Verma", email: "rohan@mindspace.test", role: "member", notes: 2, status: "suspended" },
        { id: "u-5", name: "Meera Iyer", email: "meera@mindspace.test", role: "premium", notes: 9, status: "active" },
        { id: "u-6", name: "Kabir Patel", email: "kabir@mindspace.test", role: "member", notes: 7, status: "active" },
        { id: "u-7", name: "Sneha Kulkarni", email: "sneha@mindspace.test", role: "member", notes: 4, status: "suspended" }
    ];
    if (totalUsers > seed.length) {
        for (let i = seed.length + 1; i <= Math.min(totalUsers, 12); i++) {
            seed.push({
                id: `u-${i}`,
                name: `Workspace Member ${i}`,
                email: `member${i}@mindspace.test`,
                role: i % 3 === 0 ? "premium" : "member",
                notes: i * 2,
                status: "active"
            });
        }
    }
    return seed;
}

function getFilteredAdminUsers() {
    const query = (getElement("adminUserSearch")?.value || "").trim().toLowerCase();
    const roleFilter = getElement("adminRoleFilter")?.value || "all";
    const statusFilter = getElement("adminStatusFilter")?.value || "all";

    const filtered = adminDirectory.filter(u => {
        if (roleFilter !== "all" && u.role !== roleFilter) return false;
        if (statusFilter !== "all" && u.status !== statusFilter) return false;
        if (query && !`${u.name} ${u.email}`.toLowerCase().includes(query)) return false;
        return true;
    });

    const { field, dir } = adminSortState;
    filtered.sort((a, b) => {
        const valA = a[field];
        const valB = b[field];
        const cmp = typeof valA === "number" ? valA - valB : String(valA).localeCompare(String(valB));
        return dir === "asc" ? cmp : -cmp;
    });
    return filtered;
}

function renderAdminTable() {
    const tbody = getElement("adminUsersBody");
    if (!tbody) return;
    const filtered = getFilteredAdminUsers();
    const pageSize = 5;
    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (adminCurrentPage > totalPages) adminCurrentPage = totalPages;
    const start = (adminCurrentPage - 1) * pageSize;
    const rows = filtered.slice(start, start + pageSize);

    tbody.innerHTML = rows.length
        ? rows.map(u => `
            <tr data-user-id="${escapeHTML(u.id)}">
                <td>${escapeHTML(u.name)}</td>
                <td>${escapeHTML(u.email)}</td>
                <td><span class="badge">${escapeHTML(u.role)}</span></td>
                <td>${escapeHTML(u.notes)}</td>
                <td><span class="badge ${u.status === "suspended" ? "priority-High" : "priority-Low"}">${escapeHTML(u.status)}</span></td>
                <td>
                    <button type="button" class="secondary admin-toggle-status" data-admin-status="${escapeHTML(u.id)}">${u.status === "active" ? "Suspend" : "Activate"}</button>
                </td>
            </tr>
        `).join("")
        : `<tr><td colspan="6" class="empty-cell">No matching users found.</td></tr>`;

    const pageInfo = getElement("adminPageInfo");
    if (pageInfo) pageInfo.textContent = `Page ${adminCurrentPage} of ${totalPages}`;
    const prevBtn = getElement("adminPrevPage");
    const nextBtn = getElement("adminNextPage");
    if (prevBtn) prevBtn.disabled = adminCurrentPage <= 1;
    if (nextBtn) nextBtn.disabled = adminCurrentPage >= totalPages;
}

function renderAdminDashboard(stats) {
    const totalUsers = extractAdminMetric(stats, [
        "totalUsers",
        "total_users",
        "userCount",
        "user_count",
        "users",
        "totalUserCount"
    ]);

    const totalNotes = extractAdminMetric(stats, [
        "totalNotes",
        "total_notes",
        "noteCount",
        "note_count",
        "notes",
        "totalNoteCount"
    ]);

    const totalPdfs = extractAdminMetric(stats, [
        "totalPdfs",
        "total_pdfs",
        "pdfCount",
        "pdf_count",
        "pdfs",
        "totalPdfCount"
    ]);

    const userCountEl = getElement("adminTotalUsers");
    const noteCountEl = getElement("adminTotalNotes");
    const pdfCountEl = getElement("adminTotalPdfs");

    if (userCountEl) userCountEl.textContent = totalUsers;
    if (noteCountEl) noteCountEl.textContent = totalNotes;
    if (pdfCountEl) pdfCountEl.textContent = totalPdfs;

    adminDirectory = Array.isArray(stats?.users) && stats.users.length
        ? stats.users
        : buildDefaultAdminDirectory(totalUsers);
    adminCurrentPage = 1;
    renderAdminTable();
    renderAuditLogs();

    setStatus("adminDashboardResult", "Admin dashboard loaded.", "success");
}

function syncAdminLoginForms() {
    const adminToggle = getElement("adminLoginToggle");
    const loginForm = getElement("loginForm");
    const adminLoginForm = getElement("adminLoginForm");

    if (!adminToggle || !loginForm || !adminLoginForm) {
        return;
    }

    const showAdmin = adminToggle.checked;
    loginForm.classList.toggle("hidden", showAdmin);
    adminLoginForm.classList.toggle("hidden", !showAdmin);

    if (showAdmin) {
        const adminEmail = getElement("adminEmail");
        if (adminEmail) adminEmail.focus();
    } else {
        const username = getElement("username");
        if (username) username.focus();
    }
}

async function adminLogin() {
    const email = getElement("adminEmail").value.trim();
    const password = getElement("adminPassword").value;

    if (!email || !password) {
        setStatus("adminLoginResult", "Please enter admin email and password.", "error");
        return;
    }

    if (!email.includes("@")) {
        setStatus("adminLoginResult", "Please enter a valid admin email address.", "error");
        return;
    }

    setStatus("adminLoginResult", "Checking admin credentials…", "info");

    const submitBtn = document.querySelector("#adminLoginForm button[type='submit']");
    if (submitBtn) submitBtn.disabled = true;

    try {
        const response = await fetch(LOGIN_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email, password: password })
        });

        const data = await response.json();
        console.log("Admin login response:", { ok: response.ok, status: response.status });

        if (!response.ok) {
            setStatus("adminLoginResult", `Admin login failed: ${data.message || "Invalid credentials."}`, "error");
            return;
        }

        const stats = await loadAdminStats(data.IdToken);

        if (!stats) {
            setStatus("adminLoginResult", "Admin access required.", "error");
            return;
        }

        localStorage.setItem("access_token", data.AccessToken);
        localStorage.setItem("id_token", data.IdToken);
        localStorage.setItem("refresh_token", data.RefreshToken);
        localStorage.setItem("mindspace_is_admin", "true");
        localStorage.removeItem("mindspace_mode");

        recordAuditLog("AUTH", "ADMIN_LOGIN", email);
        renderAdminDashboard(stats);
        showApplication();
        showPage("admin");
        getElement("adminLoginForm").reset();
        setStatus("adminLoginResult", "", "");
        showToast("Admin access granted.");
    } catch (error) {
        console.error("Admin login error:", error);
        setStatus("adminLoginResult", "Admin access required.", "error");
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

async function login() {
    const email = getElement("username").value.trim();
    const password = getElement("password").value;

    if (!email || !password) {
        setStatus("loginResult", "Please enter email and password.", "error");
        return;
    }

    if (!email.includes("@")) {
        setStatus("loginResult", "Please enter a valid email address.", "error");
        return;
    }

    setStatus("loginResult", "Logging in…", "info");


    const submitBtn = document.querySelector("#loginForm button[type='submit']");
    if (submitBtn) submitBtn.disabled = true;

    try {
        const response = await fetch(LOGIN_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email, password: password })
        });

        const data = await response.json();
        console.log("Login response:", { ok: response.ok, status: response.status });

        if (!response.ok) {
            setStatus("loginResult", `Login failed: ${data.message || "Invalid username or password."}`, "error");
            return;
        }

        localStorage.setItem("access_token", data.AccessToken);
        localStorage.setItem("id_token", data.IdToken);
        localStorage.setItem("refresh_token", data.RefreshToken);
        localStorage.removeItem("mindspace_is_admin");
        localStorage.removeItem("mindspace_mode"); // Clear guest mode if set

        getElement("loginForm").reset();
        setStatus("loginResult", "", "");
        showApplication();
        await Promise.all([loadNotes(), getCurrentUser()]);
        recordAuditLog("AUTH", "USER_LOGIN", email);
        showToast("Welcome back to Mindspace.");
    } catch (error) {
        console.error("Login error:", error);
        setStatus("loginResult", "Could not connect to backend.", "error");
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

async function getCurrentUser() {
    const idToken = localStorage.getItem("id_token");

    if (!idToken) {
        setStatus("meResult", "Please login first.", "error");
        return;
    }

    setStatus("meResult", "Checking authentication…", "info");

    try {
        const response = await fetch(ME_API_URL, {
            method: "GET",
            headers: { "Authorization": idToken }
        });

        const data = await response.json();
        console.log("ME API response:", data);

        if (!response.ok) {
            if (response.status === 401) handleSessionExpired();
            setStatus("meResult", `Authentication failed: ${data.message || JSON.stringify(data)}`, "error");
            return;
        }

        getElement("updateName").value = data.name || "";
        getElement("updatePhone").value = data.phone_number || "";
        getElement("updateGender").value = data.gender || "";
        getElement("updateBirthdate").value = data.birthdate || "";
        getElement("profileEmail").value = data.email || "";
        getElement("profileUserId").value = data.userId || "";

        getElement("userName").textContent = data.name || "Your account";
        getElement("userEmail").textContent = data.email || "Profile & settings";
        getElement("profileName").textContent = data.name || "Your profile";
        getElement("profileEmailSummary").textContent = data.email || "Account information";

        const initial = (data.name || data.email || "U")[0].toUpperCase();

        getElement("initial").textContent = initial;
        getElement("profileInitial").textContent = initial;
        getElement("welcome").textContent = data.name
            ? `Welcome, ${data.name.split(" ")[0]}`
            : "Welcome back";

        setStatus("meResult", "Authenticated and profile loaded.", "success");
    } catch (error) {
        console.error("ME API error:", error);
        setStatus("meResult", "Could not connect to backend.", "error");
    }
}

async function updateProfile() {
    const idToken = localStorage.getItem("id_token");
    const name = getElement("updateName").value.trim();
    const phoneNumber = getElement("updatePhone").value.trim();
    const gender = getElement("updateGender").value;
    const birthdate = getElement("updateBirthdate").value;

    if (!idToken) {
        setStatus("updateResult", "Please login first.", "error");
        return;
    }

    if (!name || !phoneNumber || !gender || !birthdate) {
        setStatus("updateResult", "Please fill in all fields.", "error");
        return;
    }

    if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) {
        setStatus("updateResult", "Enter mobile number in international format, e.g. +919876543210.", "error");
        return;
    }

    setStatus("updateResult", "Updating profile…", "info");

    try {
        const response = await fetch(ME_API_URL, {
            method: "PUT",
            headers: {
                "Content-Type": "application/json",
                "Authorization": idToken
            },
            body: JSON.stringify({
                name: name,
                phone_number: phoneNumber,
                gender: gender,
                birthdate: birthdate
            })
        });

        const data = await response.json();
        console.log("Update API response:", data);

        if (!response.ok) {
            setStatus("updateResult", `Update failed: ${data.message || JSON.stringify(data)}`, "error");
            return;
        }

        setStatus("updateResult", "Profile updated successfully.", "success");
        showToast("Profile updated.");
        await getCurrentUser();
    } catch (error) {
        console.error("Update profile error:", error);
        setStatus("updateResult", "Could not connect to backend.", "error");
    }
}

async function createNote() {
    const idToken = localStorage.getItem("id_token");
    const title = getElement("noteTitle").value.trim();
    const content = getElement("noteContent").value.trim();

    if (!idToken) {
        setStatus("noteCreateResult", "Please login first.", "error");
        return;
    }

    if (!title || !content) {
        setStatus("noteCreateResult", "Please enter title and content.", "error");
        return;
    }

    if (title.length < 1 || title.length > 500) {
        setStatus("noteCreateResult", "Title must be between 1-500 characters.", "error");
        return;
    }

    if (content.length < 1 || content.length > 50000) {
        setStatus("noteCreateResult", "Content must be between 1-50,000 characters.", "error");
        return;
    }

    setStatus("noteCreateResult", "Creating note…", "info");


    const submitBtn = document.querySelector("#noteForm button[type='submit']");
    if (submitBtn) submitBtn.disabled = true;

    const mutation = `
        mutation CreateNote($title: String!, $content: String!) {
            createNote(title: $title, content: $content) {
                userId
                noteId
                title
                content
                createdAt
                updatedAt
            }
        }
    `;

    try {
        const data = await graphqlRequest(mutation, {
            title: title,
            content: content
        });

        console.log("Create note response:", data);

        if (!data || !data.createNote) {
            setStatus("noteCreateResult", "Could not create note.", "error");
            if (submitBtn) submitBtn.disabled = false;
            return;
        }

        setNoteMeta(data.createNote.noteId, {
            category: getElement("noteCategory")?.value || "General",
            priority: getElement("notePriority")?.value || "Medium",
            tags: parseTagsInput(getElement("noteTags")?.value || ""),
            pinned: Boolean(getElement("notePinned")?.checked)
        });

        setStatus("noteCreateResult", "Note created successfully.", "success");
        getElement("noteForm").reset();
        updateCharCounters();
        showToast("Note created.");

        await loadNotes();

        setTimeout(() => {
            getElement("modal").classList.add("hidden");
            // Clear status after closing
            setStatus("noteCreateResult", "", "");
            if (submitBtn) submitBtn.disabled = false;
        }, 400);
    } catch (error) {
        console.error("Create note error:", error);
        setStatus("noteCreateResult", `Could not create note: ${error.message}`, "error");
        if (submitBtn) submitBtn.disabled = false;
    }
}


async function updateNote() {
    const idToken = localStorage.getItem("id_token");
    const noteId = getElement("editNoteId").value;
    const title = getElement("editNoteTitle").value.trim();
    const content = getElement("editNoteContent").value.trim();

    if (!idToken) {
        setStatus("noteEditResult", "Please login first.", "error");
        return;
    }

    if (!noteId || !title || !content) {
        setStatus("noteEditResult", "Please enter title and content.", "error");
        return;
    }

    if (title.length < 1 || title.length > 500) {
        setStatus("noteEditResult", "Title must be between 1-500 characters.", "error");
        return;
    }

    if (content.length < 1 || content.length > 50000) {
        setStatus("noteEditResult", "Content must be between 1-50,000 characters.", "error");
        return;
    }

    setStatus("noteEditResult", "Updating note…", "info");


    const submitBtn = document.querySelector("#editNoteForm button[type='submit']");
    if (submitBtn) submitBtn.disabled = true;

    const mutation = `
        mutation UpdateNote($noteId: ID!, $title: String!, $content: String!) {
            updateNote(noteId: $noteId, title: $title, content: $content) {
                userId
                noteId
                title
                content
                createdAt
                updatedAt
            }
        }
    `;

    try {
        const data = await graphqlRequest(mutation, {
            noteId: noteId,
            title: title,
            content: content
        });

        console.log("Update note response:", data);

        if (!data || !data.updateNote) {
            setStatus("noteEditResult", "Could not update note.", "error");
            if (submitBtn) submitBtn.disabled = false;
            return;
        }

        const existingNote = notes.find(n => n.noteId === noteId);
        if (existingNote) {
            saveNoteVersionSnapshot(noteId, existingNote, getNoteMeta(noteId));
        }

        setNoteMeta(noteId, {
            category: getElement("editNoteCategory")?.value || "General",
            priority: getElement("editNotePriority")?.value || "Medium",
            tags: parseTagsInput(getElement("editNoteTags")?.value || ""),
            pinned: Boolean(getElement("editNotePinned")?.checked)
        });
        editInitialSnapshot = null;
        getElement("editUnsavedGuard")?.classList.add("hidden");

        setStatus("noteEditResult", "Note updated successfully.", "success");
        getElement("editNoteForm").reset();
        updateCharCounters();
        showToast("Note updated.");

        await loadNotes();

        setTimeout(() => {
            getElement("editModal").classList.add("hidden");
            setStatus("noteEditResult", "", "");
            if (submitBtn) submitBtn.disabled = false;
        }, 400);
    } catch (error) {
        console.error("Update note error:", error);
        setStatus("noteEditResult", `Could not update note: ${error.message}`, "error");
        if (submitBtn) submitBtn.disabled = false;
    }
}

// Delete a note
async function deleteNote(noteId) {
    const idToken = localStorage.getItem("id_token");

    if (!idToken) {
        showToast("Please login first.");
        return;
    }

    // Show confirmation dialog
    if (!confirm("Are you sure you want to delete this note? This action cannot be undone.")) {
        return;
    }

    try {
        showToast("Deleting note…");

        const mutation = `
            mutation DeleteNote($noteId: ID!) {
                deleteNote(noteId: $noteId)
            }
        `;

        const data = await graphqlRequest(mutation, {
            noteId: noteId
        });

        console.log("Delete note response:", data);

        if (!data || !data.deleteNote) {
            showToast("Could not delete note.");
            return;
        }

        setTrashedIds(getTrashedIds().filter(id => id !== noteId));
        selectedNoteKeys.delete(noteId);
        showToast("Note deleted successfully.");
        await loadNotes();
    } catch (error) {
        console.error("Delete note error:", error);
        showToast(`Could not delete note: ${error.message}`);
    }
}

async function loadNotes() {
    const idToken = localStorage.getItem("id_token");

    if (!idToken) {
        setStatus("notesResult", "Please login first.", "error");
        return;
    }

    setStatus("notesResult", "Loading notes…", "info");

    const query = `
        query GetNotes {
            getNotes {
                userId
                noteId
                title
                content
                createdAt
                updatedAt
            }
        }
    `;

    try {
        const data = await graphqlRequest(query);

        console.log("Notes response:", data);

        notes = Array.isArray(data?.getNotes)
            ? data.getNotes
            : [];

        renderAllNotes();

        setStatus(
            "notesResult",
            `${notes.length} note${notes.length === 1 ? "" : "s"} loaded.`,
            "success"
        );
    } catch (error) {
        console.error("Notes API error:", error);
        setStatus("notesResult", `Could not load notes: ${error.message}`, "error");
    }
}

async function searchNotes() {
    const idToken = localStorage.getItem("id_token");
    const query = getElement("searchQuery").value.trim();

    if (!idToken) {
        setStatus("searchResult", "Please login first.", "error");
        return;
    }

    if (!query) {
        setStatus("searchResult", "Please enter something to search.", "error");
        return;
    }

    setStatus("searchResult", "Searching your knowledge base…", "info");

    try {
        const response = await fetch(
            `${SEARCH_NOTES_API_URL}?q=${encodeURIComponent(query)}`,
            {
                method: "GET",
                headers: { "Authorization": idToken }
            }
        );

        const data = await response.json();
        console.log("Search response:", data);

        if (!response.ok) {
            if (response.status === 401) handleSessionExpired();
            setStatus("searchResult", `Search failed: ${data.message || JSON.stringify(data)}`, "error");
            return;
        }

        const searchResults = Array.isArray(data.notes) ? data.notes : [];

        saveSearchHistory(query);
        renderSearchResults(searchResults, query);

        setStatus(
            "searchResult",
            searchResults.length
                ? `Found ${searchResults.length} matching note${searchResults.length === 1 ? "" : "s"}.`
                : "No matching notes found.",
            searchResults.length ? "success" : "info"
        );
    } catch (error) {
        console.error("Search error:", error);
        setStatus("searchResult", "Could not connect to search backend.", "error");
    }
}

async function uploadPDF() {
    const idToken = localStorage.getItem("id_token");
    const fileInput = getElement("pdfFile");
    const file = fileInput.files[0];

    if (!idToken) {
        setStatus("uploadResult", "Please login first.", "error");
        return;
    }

    if (!file || file.type !== "application/pdf") {
        setStatus("uploadResult", "Please select a PDF file.", "error");
        return;
    }

    setStatus("uploadResult", "Uploading PDF…", "info");

    try {
        const filename = encodeURIComponent(file.name);

        const response = await fetch(
            `${UPLOAD_PDF_API_URL}?filename=${filename}`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/pdf",
                    "Authorization": idToken
                },
                body: file
            }
        );

        const data = await response.json();
        console.log("PDF upload response:", data);

        if (!response.ok) {
            if (response.status === 401) handleSessionExpired();
            setStatus("uploadResult", `Upload failed: ${data.message || JSON.stringify(data)}`, "error");
            return;
        }

        setStatus("uploadResult", "PDF uploaded successfully. Processing will continue in the background.", "success");
        fileInput.value = "";

        showToast("PDF uploaded and queued for processing.");

        setTimeout(loadNotes, 3000);
    } catch (error) {
        console.error("PDF upload error:", error);
        setStatus("uploadResult", "Could not connect to upload API.", "error");
    }
}

async function signup() {
    const name = getElement("signupName").value.trim();
    const phoneNumber = getElement("signupPhone").value.trim();
    const gender = getElement("signupGender").value;
    const birthdate = getElement("signupBirthdate").value;
    const email = getElement("signupEmail").value.trim();
    const password = getElement("signupPassword").value;

    if (!name || !phoneNumber || !gender || !birthdate || !email || !password) {
        setStatus("signupResult", "Please fill in all fields.", "error");
        return;
    }

    if (!email.includes("@")) {
        setStatus("signupResult", "Please enter a valid email address.", "error");
        return;
    }

    if (name.length < 2 || name.length > 100) {
        setStatus("signupResult", "Name must be between 2-100 characters.", "error");
        return;
    }

    if (password.length < 8) {
        setStatus("signupResult", "Password must be at least 8 characters.", "error");
        return;
    }

    if (!/^\+[1-9]\d{7,14}$/.test(phoneNumber)) {
        setStatus("signupResult", "Enter mobile number in international format, e.g. +919876543210.", "error");
        return;
    }

    setStatus("signupResult", "Creating account…", "info");

    // Disable button to prevent double submission
    const submitBtn = document.querySelector("#signupForm button[type='submit']");
    if (submitBtn) submitBtn.disabled = true;

    try {
        const response = await fetch(SIGNUP_API_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name: name,
                phone_number: phoneNumber,
                gender: gender,
                birthdate: birthdate,
                email: email,
                password: password
            })
        });

        const data = await response.json();
        console.log("Signup response:", data);

        if (response.ok) {
            setStatus("signupResult", "Account created! Check your email for verification.", "success");
            document.querySelector("#signupForm").reset();
        } else {
            setStatus("signupResult", `Signup failed: ${data.message || "Could not create account."}`, "error");
        }
    } catch (error) {
        console.error("Signup error:", error);
        setStatus("signupResult", "Could not connect to backend.", "error");
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

function logout() {
    localStorage.removeItem("access_token");
    localStorage.removeItem("id_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("mindspace_mode");
    localStorage.removeItem("mindspace_is_admin");
    localStorage.removeItem("mindspace_is_premium");

    notes = [];
    selectedNoteKeys.clear();
    renderAllNotes();
    getElement("adminNavBtn")?.classList.add("hidden");
    getElement("premiumStatusBadge")?.classList.add("hidden");
    setStatus("loginResult", "", "");
    setStatus("adminLoginResult", "", "");
    setStatus("meResult", "", "");
    setStatus("notesResult", "", "");

    const adminToggle = getElement("adminLoginToggle");
    if (adminToggle) adminToggle.checked = false;
    syncAdminLoginForms();

    getElement("app").classList.add("hidden");
    getElement("auth").classList.remove("hidden");

    recordAuditLog("AUTH", "LOGOUT", "User signed out");
    showToast("You have been signed out.");
}


async function ensureRazorpayLoaded() {
    if (typeof window.Razorpay === "function") return;
    await new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        script.onload = () => {
            if (typeof window.Razorpay === "function") resolve();
            else reject(new Error("Razorpay SDK failed to initialize."));
        };
        script.onerror = () => reject(new Error("Unable to load Razorpay Checkout script. Check internet/ad-blocker."));
        document.head.appendChild(script);
    });
}

function getRazorpayPrefill(nameOverride, emailOverride) {
    const rawName = (nameOverride || getElement("userName")?.textContent || "").trim();
    const rawEmail = (emailOverride || getElement("userEmail")?.textContent || "").trim();
    const rawPhone = (getElement("updatePhone")?.value || "").trim();
    const prefill = {};
    if (rawName && rawName !== "Your account") prefill.name = rawName;
    if (rawEmail && rawEmail.includes("@")) prefill.email = rawEmail;
    if (/^\+?[1-9]\d{7,14}$/.test(rawPhone)) prefill.contact = rawPhone;
    return prefill;
}

async function buyPremium() {
    const idToken = localStorage.getItem("id_token");

    if (!idToken) {
        showToast("Please sign in to purchase premium.");
        return;
    }

    showToast("Creating payment order…");

    const mutation = `
        mutation CreatePaymentOrder {
            createPaymentOrder
        }
    `;

    try {
        await ensureRazorpayLoaded();
        const data = await graphqlRequest(mutation);

        console.log("Payment order response:", data);

        if (!data || !data.createPaymentOrder) {
            showToast("Could not create payment order.");
            return;
        }

        const orderId = data.createPaymentOrder;

        console.log("Razorpay Order ID:", orderId);

        const options = {
            key: "rzp_test_TWQyAUjhs10FHQ",
            amount: 29900,
            currency: "INR",
            name: "Mindspace",
            description: "Mindspace Premium",
            order_id: orderId,

            handler: async function (response) {
                console.log("Razorpay payment response:", response);

                showToast("Payment completed. Verifying payment…");

                const mutation = `
        mutation VerifyPayment(
            $orderId: String!
            $paymentId: String!
            $signature: String!
        ) {
            verifyPayment(
                orderId: $orderId
                paymentId: $paymentId
                signature: $signature
            )
        }
    `;

                try {
                    const data = await graphqlRequest(mutation, {
                        orderId: response.razorpay_order_id,
                        paymentId: response.razorpay_payment_id,
                        signature: response.razorpay_signature
                    });

                    console.log("Payment verification response:", data);

                    if (data?.verifyPayment === true) {
                        localStorage.setItem("mindspace_is_premium", "true");
                        getElement("premiumStatusBadge")?.classList.remove("hidden");
                        showToast("Payment verified! Premium activated.");
                    } else {
                        showToast("Payment verification failed.");
                    }

                } catch (error) {
                    console.error("Payment verification error:", error);
                    showToast(`Payment verification failed: ${error.message}`);
                }
            },

            prefill: getRazorpayPrefill(),

            modal: {
                ondismiss: function () {
                    showToast("Payment cancelled.");
                }
            },

            theme: {
                color: "#000000"
            }
        };

        const razorpay = new Razorpay(options);

        razorpay.on("payment.failed", function (response) {
            console.error("Razorpay payment failed:", response.error);
            showToast("Payment failed.");
        });

        razorpay.open();

    } catch (error) {
        console.error("Buy premium error:", error);
        showToast(`Could not create payment order: ${error.message}`);
    }
}

// Enter guest mode
function enterGuestMode() {
    localStorage.setItem("mindspace_mode", "guest");
    currentMode = "guest";

    getElement("auth").classList.add("hidden");
    getElement("app").classList.remove("hidden");
    syncUiMode(true);

    getElement("menu").style.display = "inline-block";
    showPage("public");
    showToast("Welcome to Mindspace guest mode!");
}

// Exit guest mode and return to login
function exitGuestMode() {
    localStorage.removeItem("mindspace_mode");
    currentMode = "auth";

    syncUiMode(false);
    getElement("app").classList.add("hidden");
    getElement("auth").classList.remove("hidden");

    // Reset auth form visibility
    const adminToggle = getElement("adminLoginToggle");
    if (adminToggle) adminToggle.checked = false;
    syncAdminLoginForms();
    getElement("loginForm").classList.remove("hidden");
    getElement("signupForm").classList.add("hidden");

    showToast("Exited guest mode.");
}

// View a public note
async function viewPublicNote() {
    const noteId = getElement("publicNoteId").value.trim();

    if (!noteId) {
        setStatus("publicNoteViewResult", "Please enter a public note ID.", "error");
        return;
    }

    setStatus("publicNoteViewResult", "Loading public note…", "info");

    const query = `
        query GetPublicNote($noteId: ID!, $category: String!) {
            getPublicNote(noteId: $noteId, category: $category) {
                noteId
                title
                content
                createdAt
            }
        }
    `;

    try {
        const data = await publicGraphqlRequest(query, {
            noteId: noteId,
            category: "public"
        });

        console.log("Public note response:", data);

        if (!data || !data.getPublicNote) {
            setStatus("publicNoteViewResult", "Public note not found.", "error");
            getElement("publicNoteContent").style.display = "none";
            return;
        }

        const note = data.getPublicNote;
        getElement("publicNoteTitle").textContent = note.title || "Untitled";
        getElement("publicNoteBody").textContent = note.content || "No content";
        getElement("publicNoteDate").textContent = `Created: ${note.createdAt || "Unknown date"}`;

        setStatus("publicNoteViewResult", "Note loaded successfully.", "success");
        getElement("publicNoteContent").style.display = "block";
    } catch (error) {
        console.error("Public note error:", error);
        setStatus("publicNoteViewResult", `Unable to load public note: ${error.message}`, "error");
        getElement("publicNoteContent").style.display = "none";
    }
}

// Load public note from URL parameter (?note=note-001)
async function loadPublicNoteFromUrl() {
    const params = new URLSearchParams(window.location.search);
    const noteId = params.get("note");

    if (noteId && currentMode === "guest") {
        getElement("publicNoteId").value = noteId;
        await viewPublicNote();
    }
}

document.addEventListener("DOMContentLoaded", () => {
    // Check current mode on page load
    const savedMode = localStorage.getItem("mindspace_mode");
    const hasIdToken = localStorage.getItem("id_token");
    const urlNoteId = new URLSearchParams(window.location.search).get("note");

    if ((savedMode === "guest" || urlNoteId) && !hasIdToken) {
        // Guest mode with no token (or direct ?note= link) - stay/enter guest mode
        currentMode = "guest";
        enterGuestMode();
    } else if (hasIdToken && isJwtExpired(hasIdToken)) {
        handleSessionExpired("Your session expired. Please sign in again.");
    } else if (hasIdToken) {
        currentMode = "auth";
        // Clear any guest mode flag
        localStorage.removeItem("mindspace_mode");
        showApplication();
        loadNotes();
        getCurrentUser();
    }


    const adminLoginToggle = getElement("adminLoginToggle");
    if (adminLoginToggle) {
        adminLoginToggle.addEventListener("change", syncAdminLoginForms);
    }

    const backToUserLogin = getElement("backToUserLogin");
    if (backToUserLogin) {
        backToUserLogin.addEventListener("click", () => {
            const adminToggle = getElement("adminLoginToggle");
            if (adminToggle) adminToggle.checked = false;
            syncAdminLoginForms();
            setStatus("adminLoginResult", "", "");
        });
    }

    getElement("loginForm").addEventListener("submit", event => {
        event.preventDefault();
        login();
    });

    const adminLoginForm = getElement("adminLoginForm");
    if (adminLoginForm) {
        adminLoginForm.addEventListener("submit", event => {
            event.preventDefault();
            adminLogin();
        });
    }

    getElement("signupForm").addEventListener("submit", event => {
        event.preventDefault();
        signup();
    });

    const profileForm = getElement("profileForm");
    if (profileForm) {
        profileForm.addEventListener("submit", event => {
            event.preventDefault();
            updateProfile();
        });
    }

    const noteForm = getElement("noteForm");
    if (noteForm) {
        noteForm.addEventListener("submit", event => {
            event.preventDefault();
            createNote();
        });
    }

    // Handle edit note form submission
    const editNoteForm = getElement("editNoteForm");
    if (editNoteForm) {
        editNoteForm.addEventListener("submit", event => {
            event.preventDefault();
            updateNote();
        });
    }

    const searchForm = getElement("searchForm");
    if (searchForm) {
        searchForm.addEventListener("submit", event => {
            event.preventDefault();
            searchNotes();
        });
    }

    // Handle public note view form
    const publicNoteForm = getElement("publicNoteForm");
    if (publicNoteForm) {
        publicNoteForm.addEventListener("submit", event => {
            event.preventDefault();
            viewPublicNote();
        });
    }

    // Safely attach listeners only if elements exist
    const uploadButton = getElement("uploadButton");
    if (uploadButton) uploadButton.addEventListener("click", uploadPDF);

    const logoutButton = getElement("logoutButton");
    if (logoutButton) logoutButton.addEventListener("click", logout);

    const refreshProfile = getElement("refreshProfile");
    if (refreshProfile) refreshProfile.addEventListener("click", getCurrentUser);

    // Guest mode buttons
    document.addEventListener("click", event => {
        if (event.target.id === "guestSignInBtn") {
            exitGuestMode();
        }
        if (event.target.id === "guestExitBtn") {
            exitGuestMode();
        }
    });

    getElement("menu").addEventListener("click", () => {
        getElement("sidebar").classList.toggle("open");
    });

    const quickSearch = getElement("quickSearch");
    if (quickSearch) {
        quickSearch.addEventListener("click", () => {
            showPage("search");
            getElement("searchQuery").focus();
        });
    }

    const notesFilter = getElement("notesFilter");
    if (notesFilter) {
        notesFilter.addEventListener("input", () => applyWorkspaceFilters(true));
    }

    ["notesCategoryFilter", "notesPriorityFilter", "notesTypeFilter", "notesSort", "notesViewMode", "notesPageSize"].forEach(id => {
        const el = getElement(id);
        if (el) el.addEventListener("change", () => applyWorkspaceFilters(true));
    });

    getElement("prevNotesPage")?.addEventListener("click", () => {
        if (currentNotesPage > 1) {
            currentNotesPage--;
            applyWorkspaceFilters();
        }
    });

    getElement("nextNotesPage")?.addEventListener("click", () => {
        currentNotesPage++;
        applyWorkspaceFilters();
    });

    getElement("selectAllNotes")?.addEventListener("change", event => {
        const checked = event.target.checked;
        document.querySelectorAll("#notesList .note-select").forEach(cb => {
            const key = cb.dataset.select;
            if (checked) selectedNoteKeys.add(key);
            else selectedNoteKeys.delete(key);
        });
        applyWorkspaceFilters();
    });

    getElement("bulkApplyCategoryBtn")?.addEventListener("click", () => {
        const category = getElement("bulkCategorySelect")?.value || "General";
        selectedNoteKeys.forEach(key => setNoteMeta(key, { category }));
        showToast(`Moved ${selectedNoteKeys.size} note(s) to ${category}.`);
        applyWorkspaceFilters();
    });

    getElement("bulkFavoriteBtn")?.addEventListener("click", () => {
        const favorites = getFavorites();
        selectedNoteKeys.forEach(key => {
            const idx = favorites.indexOf(key);
            if (idx === -1) favorites.push(key);
            else favorites.splice(idx, 1);
        });
        localStorage.setItem("mindspace_favorites", JSON.stringify(favorites));
        renderAllNotes();
    });

    getElement("bulkTrashBtn")?.addEventListener("click", () => {
        const trashed = getTrashedIds();
        selectedNoteKeys.forEach(key => {
            if (!trashed.includes(key)) trashed.push(key);
        });
        setTrashedIds(trashed);
        const count = selectedNoteKeys.size;
        selectedNoteKeys.clear();
        renderAllNotes();
        showToast(`Moved ${count} note(s) to Trash.`);
    });

    getElement("bulkRestoreBtn")?.addEventListener("click", () => {
        const trashed = getTrashedIds().filter(id => !selectedNoteKeys.has(id));
        setTrashedIds(trashed);
        const count = selectedNoteKeys.size;
        selectedNoteKeys.clear();
        renderAllNotes();
        showToast(`Restored ${count} note(s).`);
    });

    getElement("exportNotesJsonBtn")?.addEventListener("click", () => exportNotesFile("json"));
    getElement("exportNotesCsvBtn")?.addEventListener("click", () => exportNotesFile("csv"));

    ["noteTitle", "noteContent", "editNoteTitle", "editNoteContent"].forEach(id => {
        getElement(id)?.addEventListener("input", updateCharCounters);
    });

    getElement("keepEditingBtn")?.addEventListener("click", () => {
        getElement("editUnsavedGuard")?.classList.add("hidden");
    });

    getElement("confirmDiscardEditBtn")?.addEventListener("click", () => {
        editInitialSnapshot = null;
        getElement("editUnsavedGuard")?.classList.add("hidden");
        getElement("editModal")?.classList.add("hidden");
    });

    getElement("signupPassword")?.addEventListener("input", event => {
        updatePasswordStrength(event.target.value);
    });

    initBillingWizard();
    initAdminDirectoryListeners();
    initCommandPalette();
    initWorkspaceExtras();
    initMultiTabSync();
    syncCollectionSelects();
    renderSearchHistory();
    initEnterpriseModules();

    document.addEventListener("change", event => {
        if (event.target.matches(".note-select")) {
            const key = event.target.dataset.select;
            if (event.target.checked) selectedNoteKeys.add(key);
            else selectedNoteKeys.delete(key);
            applyWorkspaceFilters();
        }
    });

    document.addEventListener("click", event => {
        const target = event.target.closest(
            "[data-page], [data-action], [data-auth], [data-fav], [data-edit], [data-delete], [data-pin], [data-trash], [data-restore], [data-tag-filter]"
        );

        if (!target) {
            return;
        }

        if (target.dataset.tagFilter) {
            activeTagFilter = target.dataset.tagFilter;
            currentNotesPage = 1;
            showPage("notes");
            applyWorkspaceFilters(true);
            return;
        }

        if (target.dataset.page) {
            showPage(target.dataset.page);
        }

        if (target.dataset.auth) {
            const adminToggle = getElement("adminLoginToggle");
            if (adminToggle) adminToggle.checked = false;
            syncAdminLoginForms();

            getElement("loginForm").classList.toggle(
                "hidden",
                target.dataset.auth !== "login"
            );

            getElement("signupForm").classList.toggle(
                "hidden",
                target.dataset.auth !== "signup"
            );
        }

        if (target.dataset.action === "new") {
            getElement("modal").classList.remove("hidden");
            getElement("noteForm").reset();
            setEditorPreviewMode("create", false);
            updateCharCounters();
            setStatus("noteCreateResult", "", "");
            getElement("noteTitle").focus();
        }

        if (target.dataset.action === "close") {
            getElement("modal").classList.add("hidden");
            attemptCloseEditModal();
        }

        if (target.dataset.action === "upload") {
            showPage("pdfs");
            getElement("pdfFile").click();
        }

        if (target.dataset.fav) {
            toggleFavorite(target.dataset.fav);
        }

        if (target.dataset.pin) {
            togglePin(target.dataset.pin);
        }

        if (target.dataset.trash) {
            moveNoteToTrash(target.dataset.trash);
        }

        if (target.dataset.restore) {
            restoreNoteFromTrash(target.dataset.restore);
        }

        // Handle edit note
        if (target.dataset.edit) {
            const noteId = target.dataset.edit;
            const note = notes.find(n => n.noteId === noteId);

            if (note) {
                const meta = getNoteMeta(note.noteId);
                getElement("editNoteId").value = note.noteId;
                getElement("editNoteTitle").value = note.title || "";
                getElement("editNoteContent").value = note.content || "";
                if (getElement("editNoteCategory")) getElement("editNoteCategory").value = meta.category;
                if (getElement("editNotePriority")) getElement("editNotePriority").value = meta.priority;
                if (getElement("editNoteTags")) getElement("editNoteTags").value = meta.tags.join(", ");
                if (getElement("editNotePinned")) getElement("editNotePinned").checked = Boolean(meta.pinned);
                editInitialSnapshot = getEditFormSnapshot();
                getElement("editUnsavedGuard")?.classList.add("hidden");
                getElement("editVersionHistory")?.classList.add("hidden");
                setEditorPreviewMode("edit", false);
                renderEditVersions(note.noteId);
                updateCharCounters();
                setStatus("noteEditResult", "", "");
                const editBtn = document.querySelector("#editNoteForm button[type='submit']");
                if (editBtn) editBtn.disabled = false;
                getElement("editModal").classList.remove("hidden");
                getElement("editNoteTitle").focus();
            }
        }

        // Handle delete note
        if (target.dataset.delete) {
            deleteNote(target.dataset.delete);
        }
    })

    const askButton = getElement("askButton");
    const askAnswer = getElement("askAnswer");
    if (askButton && askAnswer) {
        askButton.addEventListener("click", async () => {
            const question = getElement("askQuestion")?.value.trim();

            if (!question) {
                askAnswer.textContent = "Please enter a question first.";
                showToast("Please enter a question.");
                return;
            }

            askButton.disabled = true;
            askAnswer.textContent = "Thinking…";

            try {
                const idToken = localStorage.getItem("id_token");

                if (!idToken) {
                    throw new Error("Please login first.");
                }

                const response = await fetch(APPSYNC_URL, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Authorization": `MindspaceLambda:${idToken}`
                    },
                    body: JSON.stringify({
                        query: "query { askai }"
                    })
                });

                const data = await response.json();

                if (!response.ok || data.errors) {
                    throw new Error("Premium access required.");
                }

                const answer = data.data?.askai;

                if (!answer) {
                    throw new Error("No answer was returned.");
                }

                askAnswer.textContent = answer;
            } catch (error) {
                console.error("Ask AI error:", error);
                askAnswer.textContent = error.message;
                showToast(error.message);
            } finally {
                askButton.disabled = false;
            }
        });
    }
    const buyPremiumBtn = getElement("buyPremiumBtn");
    if (buyPremiumBtn) {
        buyPremiumBtn.addEventListener("click", buyPremium);
    }

    // Add guest mode button to login page
    const loginForm = getElement("loginForm");
    if (loginForm) {
        const guestButtonContainer = loginForm.parentElement.querySelector(".guest-option");
        if (!guestButtonContainer) {
            const container = document.createElement("div");
            container.className = "guest-option";
            container.innerHTML = `
                <p class="center-text">or</p>
                <button type="button" class="secondary full-width-btn" id="guestModeBtn">Continue as Guest</button>
            `;
            loginForm.parentElement.appendChild(container);

            document.getElementById("guestModeBtn").addEventListener("click", event => {
                event.preventDefault();
                enterGuestMode();
            });
        }
    }

    // Load public note from URL if in guest mode
    if (currentMode === "guest") {
        loadPublicNoteFromUrl();
    }
});


async function loadAdminStats(tokenOverride) {
    const idToken = tokenOverride || localStorage.getItem("id_token");

    if (!idToken) {
        showToast("Please login first.");
        return null;
    }

    try {
        const response = await fetch(ADMIN_STATS_API_URL, {
            method: "GET",
            headers: {
                "Authorization": idToken
            }
        });

        const data = await response.json();

        console.log("Admin stats response:", data);

        if (!response.ok) {
            if (response.status === 401 && !tokenOverride) handleSessionExpired();
            throw new Error(data.message || "Admin access denied.");
        }

        console.log("Admin stats:", data);

        return data;
    } catch (error) {
        console.error("Admin stats error:", error);
        showToast(error.message);
        return null;
    }
}


function renderSafeMarkdown(raw) {
    const lines = escapeHTML(raw || "").split(/\r?\n/);
    const html = [];
    let inList = false;

    for (const line of lines) {
        let formatted = line
            .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
            .replace(/`([^`]+)`/g, "<code>$1</code>");

        if (/^##\s+/.test(formatted)) {
            if (inList) { html.push("</ul>"); inList = false; }
            html.push(`<h4>${formatted.replace(/^##\s+/, "")}</h4>`);
        } else if (/^#\s+/.test(formatted)) {
            if (inList) { html.push("</ul>"); inList = false; }
            html.push(`<h3>${formatted.replace(/^#\s+/, "")}</h3>`);
        } else if (/^[-*]\s+/.test(formatted)) {
            if (!inList) { html.push("<ul>"); inList = true; }
            html.push(`<li>${formatted.replace(/^[-*]\s+/, "")}</li>`);
        } else if (!formatted.trim()) {
            if (inList) { html.push("</ul>"); inList = false; }
        } else {
            if (inList) { html.push("</ul>"); inList = false; }
            html.push(`<p>${formatted}</p>`);
        }
    }
    if (inList) html.push("</ul>");
    return html.join("") || `<p class="muted">Nothing to preview yet.</p>`;
}

function setEditorPreviewMode(mode, showPreview) {
    const isCreate = mode === "create";
    const writeBtn = getElement(isCreate ? "noteModeWriteBtn" : "editModeWriteBtn");
    const previewBtn = getElement(isCreate ? "noteModePreviewBtn" : "editModePreviewBtn");
    const label = getElement(isCreate ? "noteContentLabel" : "editNoteContentLabel");
    const preview = getElement(isCreate ? "noteMarkdownPreview" : "editMarkdownPreview");
    const textarea = getElement(isCreate ? "noteContent" : "editNoteContent");

    writeBtn?.classList.toggle("active", !showPreview);
    previewBtn?.classList.toggle("active", showPreview);
    label?.classList.toggle("hidden", showPreview);
    preview?.classList.toggle("hidden", !showPreview);
    if (showPreview && preview && textarea) {
        preview.innerHTML = renderSafeMarkdown(textarea.value);
    }
}

function updateCharCounters() {
    const pairs = [
        ["noteTitle", "noteTitleCount", 500],
        ["noteContent", "noteContentCount", 50000],
        ["editNoteTitle", "editNoteTitleCount", 500],
        ["editNoteContent", "editNoteContentCount", 50000]
    ];
    pairs.forEach(([inputId, countId, max]) => {
        const input = getElement(inputId);
        const label = getElement(countId);
        if (input && label) {
            label.textContent = `${input.value.length} / ${max.toLocaleString()}`;
        }
    });

    [
        ["noteContent", "noteWritingStats", "noteMarkdownPreview"],
        ["editNoteContent", "editWritingStats", "editMarkdownPreview"]
    ].forEach(([textId, statsId, previewId]) => {
        const ta = getElement(textId);
        const stats = getElement(statsId);
        const preview = getElement(previewId);
        if (ta && stats) {
            const words = ta.value.trim() ? ta.value.trim().split(/\s+/).length : 0;
            const mins = Math.max(1, Math.ceil(words / 200));
            stats.textContent = `${words} word${words === 1 ? "" : "s"} · ~${mins} min read`;
        }
        if (ta && preview && !preview.classList.contains("hidden")) {
            preview.innerHTML = renderSafeMarkdown(ta.value);
        }
    });
}

function getEditFormSnapshot() {
    return JSON.stringify({
        title: getElement("editNoteTitle")?.value || "",
        content: getElement("editNoteContent")?.value || "",
        category: getElement("editNoteCategory")?.value || "General",
        priority: getElement("editNotePriority")?.value || "Medium",
        tags: getElement("editNoteTags")?.value || "",
        pinned: Boolean(getElement("editNotePinned")?.checked)
    });
}

function attemptCloseEditModal() {
    const editModal = getElement("editModal");
    if (!editModal || editModal.classList.contains("hidden")) return;

    if (editInitialSnapshot && getEditFormSnapshot() !== editInitialSnapshot) {
        getElement("editUnsavedGuard")?.classList.remove("hidden");
        return;
    }
    editInitialSnapshot = null;
    getElement("editUnsavedGuard")?.classList.add("hidden");
    editModal.classList.add("hidden");
}

function updatePasswordStrength(pw) {
    const el = getElement("passwordStrength");
    if (!el) return;
    if (!pw) {
        el.textContent = "";
        el.className = "pw-strength";
        return;
    }
    let score = 0;
    if (pw.length >= 8) score++;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
    if (/\d/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;

    if (score <= 1) {
        el.textContent = "Password strength: Weak";
        el.className = "pw-strength weak";
    } else if (score <= 3) {
        el.textContent = "Password strength: Fair";
        el.className = "pw-strength fair";
    } else {
        el.textContent = "Password strength: Strong";
        el.className = "pw-strength strong";
    }
}

function triggerTextDownload(filename, mimeType, content) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportNotesFile(format) {
    const trashed = new Set(getTrashedIds());
    const exportList = notes
        .filter((n, idx) => !trashed.has(getNoteKey(n, idx)))
        .map((n, idx) => {
            const key = getNoteKey(n, idx);
            const meta = getNoteMeta(key);
            return {
                noteId: key,
                title: n.title || n.filename || "Untitled",
                content: getNoteContent(n),
                category: meta.category,
                priority: meta.priority,
                tags: meta.tags,
                pinned: meta.pinned,
                createdAt: n.createdAt || ""
            };
        });

    if (format === "json") {
        triggerTextDownload("mindspace-notes.json", "application/json", JSON.stringify(exportList, null, 2));
    } else {
        const escapeCsv = val => `"${String(val ?? "").replace(/"/g, '""')}"`;
        const header = ["noteId", "title", "category", "priority", "tags", "pinned", "createdAt", "content"].join(",");
        const rows = exportList.map(r => [
            escapeCsv(r.noteId),
            escapeCsv(r.title),
            escapeCsv(r.category),
            escapeCsv(r.priority),
            escapeCsv(r.tags.join(";")),
            escapeCsv(r.pinned),
            escapeCsv(r.createdAt),
            escapeCsv(r.content)
        ].join(","));
        triggerTextDownload("mindspace-notes.csv", "text/csv", [header, ...rows].join("\n"));
    }
    showToast(`Exported ${exportList.length} note(s) as ${format.toUpperCase()}.`);
}

function calculateBillingPricing() {
    const plan = PLAN_CATALOG[billingState.plan] || PLAN_CATALOG.pro_monthly;
    const seats = Math.min(10, Math.max(1, Number(billingState.seats) || 1));
    const subtotal = plan.price * seats;
    const discount = Math.round((subtotal * billingState.discountPct) / 100);
    const taxable = subtotal - discount;
    const gst = Math.round(taxable * 0.18);
    const grossTotal = taxable + gst;
    const walletAvail = getWalletBalance();
    const walletApplied = billingState.useWallet ? Math.min(walletAvail, grossTotal) : 0;
    const total = Math.max(0, grossTotal - walletApplied);
    return { plan, seats, subtotal, discount, gst, grossTotal, walletApplied, total };
}

function isValidLuhn(digits) {
    let sum = 0;
    let shouldDouble = false;
    for (let i = digits.length - 1; i >= 0; i--) {
        let d = Number(digits[i]);
        if (shouldDouble) {
            d *= 2;
            if (d > 9) d -= 9;
        }
        sum += d;
        shouldDouble = !shouldDouble;
    }
    return digits.length >= 13 && digits.length <= 19 && sum % 10 === 0;
}

function getInvoices() {
    try {
        return JSON.parse(localStorage.getItem("mindspace_invoices") || "[]");
    } catch {
        return [];
    }
}

function saveInvoices(list) {
    localStorage.setItem("mindspace_invoices", JSON.stringify(list));
}

function renderInvoices() {
    const tbody = getElement("billingInvoicesBody");
    if (!tbody) return;
    const statusFilter = getElement("ledgerStatusFilter")?.value || "all";
    const invoices = getInvoices().filter(inv => statusFilter === "all" || inv.status === statusFilter);
    tbody.innerHTML = invoices.length
        ? invoices.map(inv => {
            const statusClass = inv.status === "Paid" ? "priority-Low" : inv.status === "Refund Requested" ? "priority-Medium" : "priority-High";
            const refundBtn = inv.status === "Paid"
                ? `<button type="button" class="secondary request-refund-btn" data-refund-open="${escapeHTML(inv.invoiceId)}">Refund</button>`
                : inv.status === "Refund Requested"
                    ? `<button type="button" class="secondary approve-refund-btn" data-refund-approve="${escapeHTML(inv.invoiceId)}">Approve Refund</button>`
                    : "";
            return `
            <tr>
                <td>${escapeHTML(inv.invoiceId)}</td>
                <td>${escapeHTML(inv.planLabel)} (${escapeHTML(inv.seats)} seat${inv.seats > 1 ? "s" : ""})</td>
                <td>${escapeHTML(inv.paymentMethodLabel || "Razorpay")}</td>
                <td>₹${escapeHTML(inv.total)}</td>
                <td><span class="badge ${statusClass}">${escapeHTML(inv.status)}</span></td>
                <td class="heading-actions">
                    <button type="button" class="secondary download-receipt-btn" data-receipt="${escapeHTML(inv.invoiceId)}">Receipt</button>
                    ${refundBtn}
                </td>
            </tr>
        `;
        }).join("")
        : `<tr><td colspan="6" class="empty-cell">No invoices yet.</td></tr>`;
}

function syncBillingUI() {
    const isPremium = localStorage.getItem("mindspace_is_premium") === "true";
    const tierBadge = getElement("billingCurrentTierBadge");
    if (tierBadge) {
        tierBadge.textContent = isPremium ? "Premium Active" : "Free Plan";
        tierBadge.className = isPremium ? "badge premium-badge" : "badge";
    }
    getElement("premiumStatusBadge")?.classList.toggle("hidden", !isPremium);

    const walletBal = getWalletBalance();
    if (getElement("walletBalanceBadge")) getElement("walletBalanceBadge").textContent = `Wallet: ₹${walletBal}`;
    if (getElement("walletAvailableText")) getElement("walletAvailableText").textContent = `₹${walletBal}`;

    const method = getElement("billingPaymentMethod")?.value || billingState.paymentMethod;
    billingState.paymentMethod = method;
    getElement("cardMethodFields")?.classList.toggle("hidden", method !== "card");
    getElement("upiMethodFields")?.classList.toggle("hidden", method !== "upi");
    getElement("netbankingMethodFields")?.classList.toggle("hidden", method !== "netbanking");

    [1, 2, 3].forEach(stepNum => {
        getElement(`billingStep${stepNum}`)?.classList.toggle("hidden", billingState.step !== stepNum);
        const ind = document.querySelector(`[data-step-indicator="${stepNum}"]`);
        if (ind) {
            ind.classList.toggle("active", billingState.step === stepNum);
            ind.classList.toggle("done", billingState.step > stepNum);
        }
    });

    const { plan, seats, subtotal, discount, gst, walletApplied, total } = calculateBillingPricing();
    const breakdownEl = getElement("billingPriceBreakdown");
    if (breakdownEl) {
        breakdownEl.innerHTML = `
            <div>Plan: <strong>${escapeHTML(plan.label)}</strong> × ${seats} seat(s)</div>
            <div>Subtotal: <strong>₹${subtotal}</strong></div>
            <div>Promo discount${billingState.promoCode ? ` (${escapeHTML(billingState.promoCode)} -${billingState.discountPct}%)` : ""}: <strong>-₹${discount}</strong></div>
            <div>GST (18%): <strong>₹${gst}</strong></div>
            ${walletApplied ? `<div>Wallet Credits Applied: <strong>-₹${walletApplied}</strong></div>` : ""}
            <div>Total Payable: <strong id="billingTotalAmount">₹${total}</strong></div>
        `;
    }

    const methodLabels = {
        razorpay_gateway: "Razorpay Checkout",
        card: "Credit / Debit Card",
        upi: "UPI",
        netbanking: "NetBanking"
    };
    const summaryEl = getElement("billingOrderSummary");
    if (summaryEl) {
        summaryEl.innerHTML = `
            <div>Customer: <strong>${escapeHTML(billingState.name)}</strong> (${escapeHTML(billingState.email)})</div>
            ${billingState.gstin ? `<div>GSTIN: <strong>${escapeHTML(billingState.gstin)}</strong></div>` : ""}
            <div>Payment Method: <strong>${escapeHTML(methodLabels[billingState.paymentMethod] || "Razorpay")}</strong></div>
            <div>Plan: <strong>${escapeHTML(plan.label)}</strong> × ${seats} seat(s)</div>
            ${walletApplied ? `<div>Wallet Credits Applied: <strong>-₹${walletApplied}</strong></div>` : ""}
            <div>Total Payable (incl. 18% GST): <strong id="billingReviewTotal">₹${total}</strong></div>
        `;
    }

    renderInvoices();
}

function initBillingWizard() {
    document.querySelectorAll('input[name="billingPlan"]').forEach(radio => {
        radio.addEventListener("change", event => {
            billingState.plan = event.target.value;
            document.querySelectorAll(".plan-card").forEach(card => {
                card.classList.toggle("selected", card.dataset.plan === billingState.plan);
            });
            syncBillingUI();
        });
    });

    getElement("billingSeats")?.addEventListener("input", event => {
        billingState.seats = Math.min(10, Math.max(1, Number(event.target.value) || 1));
        syncBillingUI();
    });

    getElement("billingPaymentMethod")?.addEventListener("change", () => syncBillingUI());
    getElement("applyWalletCredits")?.addEventListener("change", event => {
        billingState.useWallet = event.target.checked;
        syncBillingUI();
    });
    getElement("ledgerStatusFilter")?.addEventListener("change", () => renderInvoices());

    getElement("billingNext1Btn")?.addEventListener("click", () => {
        billingState.step = 2;
        if (!getElement("billingName")?.value && getElement("userName")?.textContent !== "Your account") {
            getElement("billingName").value = getElement("userName").textContent;
        }
        if (!getElement("billingEmail")?.value && getElement("userEmail")?.textContent.includes("@")) {
            getElement("billingEmail").value = getElement("userEmail").textContent;
        }
        setStatus("billingStep2Status", "", "");
        syncBillingUI();
    });

    getElement("billingBack2Btn")?.addEventListener("click", () => {
        billingState.step = 1;
        syncBillingUI();
    });

    getElement("applyPromoBtn")?.addEventListener("click", () => {
        const code = (getElement("billingPromoCode")?.value || "").trim().toUpperCase();
        if (!code) {
            billingState.promoCode = "";
            billingState.discountPct = 0;
            setStatus("billingStep2Status", "Please enter a promo code.", "error");
            syncBillingUI();
            return;
        }
        if (!PROMO_CODES[code]) {
            billingState.promoCode = "";
            billingState.discountPct = 0;
            setStatus("billingStep2Status", "Invalid promo code.", "error");
            syncBillingUI();
            return;
        }
        billingState.promoCode = code;
        billingState.discountPct = PROMO_CODES[code];
        setStatus("billingStep2Status", `Promo code ${code} applied (${billingState.discountPct}% off).`, "success");
        syncBillingUI();
    });

    getElement("billingNext2Btn")?.addEventListener("click", () => {
        const name = (getElement("billingName")?.value || "").trim();
        const email = (getElement("billingEmail")?.value || "").trim();
        const gstin = (getElement("billingGstin")?.value || "").trim().toUpperCase();
        const method = getElement("billingPaymentMethod")?.value || "razorpay_gateway";

        if (!name || !email || !email.includes("@")) {
            setStatus("billingStep2Status", "Please enter a valid billing name and email.", "error");
            return;
        }
        if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
            setStatus("billingStep2Status", "Invalid GSTIN format (expected 15-character GSTIN).", "error");
            return;
        }
        if (method === "card") {
            const digits = (getElement("billingCardNumber")?.value || "").replace(/\s+/g, "");
            const expiry = (getElement("billingCardExpiry")?.value || "").trim();
            const cvv = (getElement("billingCardCvv")?.value || "").trim();
            if (!isValidLuhn(digits)) {
                setStatus("billingStep2Status", "Invalid card number.", "error");
                return;
            }
            if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test(expiry)) {
                setStatus("billingStep2Status", "Invalid expiry date (expected MM/YY).", "error");
                return;
            }
            if (!/^\d{3,4}$/.test(cvv)) {
                setStatus("billingStep2Status", "Invalid CVV.", "error");
                return;
            }
        } else if (method === "upi") {
            const upi = (getElement("billingUpiId")?.value || "").trim();
            if (!/^[\w.-]+@[\w.-]+$/.test(upi)) {
                setStatus("billingStep2Status", "Invalid UPI ID (expected name@bank).", "error");
                return;
            }
        } else if (method === "netbanking") {
            if (!getElement("billingBankName")?.value) {
                setStatus("billingStep2Status", "Please select a bank.", "error");
                return;
            }
        }

        billingState.name = name;
        billingState.email = email;
        billingState.gstin = gstin;
        billingState.paymentMethod = method;
        billingState.idempotencyKey = `idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        billingState.step = 3;
        setStatus("billingStep3Status", "", "");
        syncBillingUI();
    });

    getElement("billingBack3Btn")?.addEventListener("click", () => {
        billingState.step = 2;
        syncBillingUI();
    });

    getElement("billingPayBtn")?.addEventListener("click", async () => {
        const idToken = localStorage.getItem("id_token");
        if (!idToken) {
            setStatus("billingStep3Status", "Please sign in to purchase premium.", "error");
            return;
        }
        if (billingState.isPaying || billingState.processedKeys.has(billingState.idempotencyKey)) {
            setStatus("billingStep3Status", "Duplicate checkout blocked by idempotency guard.", "info");
            return;
        }

        const payBtn = getElement("billingPayBtn");
        billingState.isPaying = true;
        if (payBtn) payBtn.disabled = true;

        const pricing = calculateBillingPricing();
        const methodLabels = {
            razorpay_gateway: "Razorpay",
            card: "Card",
            upi: "UPI",
            netbanking: "NetBanking"
        };
        const currentKey = billingState.idempotencyKey;
        setStatus("billingStep3Status", "Creating payment order…", "info");
        try {
            if (pricing.total === 0) {
                billingState.processedKeys.add(currentKey);
                localStorage.setItem("mindspace_is_premium", "true");
                if (pricing.walletApplied > 0) setWalletBalance(getWalletBalance() - pricing.walletApplied);
                const invoices = getInvoices();
                const invoiceId = `INV-${Date.now()}`;
                invoices.unshift({
                    invoiceId,
                    orderId: "WALLET_SETTLED",
                    paymentId: `pay_wallet_${Date.now()}`,
                    planLabel: pricing.plan.label,
                    seats: pricing.seats,
                    paymentMethodLabel: "Wallet Credits",
                    total: 0,
                    customer: billingState.name,
                    email: billingState.email,
                    status: "Paid",
                    date: new Date().toISOString()
                });
                saveInvoices(invoices);
                recordAuditLog("BILLING", "PAYMENT_VERIFIED", `${invoiceId} ₹0 (Wallet Credits)`);
                setStatus("billingStep3Status", "Payment verified! Premium activated.", "success");
                showToast("Payment verified! Premium activated.");
                billingState.isPaying = false;
                if (payBtn) payBtn.disabled = false;
                syncBillingUI();
                return;
            }

            await ensureRazorpayLoaded();
            const orderData = await graphqlRequest("mutation CreatePaymentOrder { createPaymentOrder }");
            const orderId = orderData?.createPaymentOrder;
            if (!orderId) throw new Error("Could not create payment order.");

            const razorpay = new Razorpay({
                key: "rzp_test_TWQyAUjhs10FHQ",
                amount: pricing.total * 100,
                currency: "INR",
                name: "Mindspace",
                description: `${pricing.plan.label} (${pricing.seats} seat${pricing.seats > 1 ? "s" : ""})`,
                order_id: orderId,
                handler: async function (response) {
                    if (billingState.processedKeys.has(currentKey)) {
                        setStatus("billingStep3Status", "Duplicate verification ignored (idempotent).", "info");
                        return;
                    }
                    try {
                        const verifyMutation = `
                            mutation VerifyPayment($orderId: String!, $paymentId: String!, $signature: String!) {
                                verifyPayment(orderId: $orderId, paymentId: $paymentId, signature: $signature)
                            }
                        `;
                        const verifyData = await graphqlRequest(verifyMutation, {
                            orderId: response.razorpay_order_id,
                            paymentId: response.razorpay_payment_id,
                            signature: response.razorpay_signature
                        });
                        if (verifyData?.verifyPayment !== true) {
                            setStatus("billingStep3Status", "Payment verification failed.", "error");
                            return;
                        }
                        billingState.processedKeys.add(currentKey);
                        localStorage.setItem("mindspace_is_premium", "true");
                        if (pricing.walletApplied > 0) {
                            setWalletBalance(getWalletBalance() - pricing.walletApplied);
                        }
                        const invoices = getInvoices();
                        const invoiceId = `INV-${Date.now()}`;
                        invoices.unshift({
                            invoiceId,
                            orderId,
                            paymentId: response.razorpay_payment_id,
                            planLabel: pricing.plan.label,
                            seats: pricing.seats,
                            paymentMethodLabel: methodLabels[billingState.paymentMethod] || "Razorpay",
                            total: pricing.total,
                            customer: billingState.name,
                            email: billingState.email,
                            status: "Paid",
                            date: new Date().toISOString()
                        });
                        saveInvoices(invoices);
                        recordAuditLog("BILLING", "PAYMENT_VERIFIED", `${invoiceId} ₹${pricing.total} (${methodLabels[billingState.paymentMethod]})`);
                        setStatus("billingStep3Status", "Payment verified! Premium activated.", "success");
                        showToast("Payment verified! Premium activated.");
                        syncBillingUI();
                    } catch (err) {
                        setStatus("billingStep3Status", `Payment verification failed: ${err.message}`, "error");
                    } finally {
                        billingState.isPaying = false;
                        if (payBtn) payBtn.disabled = false;
                    }
                },
                modal: {
                    ondismiss: function () {
                        billingState.isPaying = false;
                        if (payBtn) payBtn.disabled = false;
                        setStatus("billingStep3Status", "Payment cancelled. You can retry.", "info");
                    }
                },
                prefill: getRazorpayPrefill(billingState.name, billingState.email)
            });
            razorpay.on("payment.failed", () => {
                billingState.isPaying = false;
                if (payBtn) payBtn.disabled = false;
                recordAuditLog("BILLING", "PAYMENT_FAILED", `Order ${orderId} failed`);
                setStatus("billingStep3Status", "Payment failed. Please retry.", "error");
                showToast("Payment failed.");
            });
            setStatus("billingStep3Status", "Complete payment in the Razorpay window…", "info");
            razorpay.open();
        } catch (err) {
            billingState.isPaying = false;
            if (payBtn) payBtn.disabled = false;
            setStatus("billingStep3Status", `Checkout error: ${err.message}`, "error");
        }
    });

    getElement("billingInvoicesBody")?.addEventListener("click", event => {
        const receiptBtn = event.target.closest("[data-receipt]");
        if (receiptBtn) {
            const inv = getInvoices().find(i => i.invoiceId === receiptBtn.dataset.receipt);
            if (!inv) return;
            const receipt = [
                `MINDSPACE INVOICE: ${inv.invoiceId}`,
                `Date: ${inv.date}`,
                `Customer: ${inv.customer} <${inv.email}>`,
                `Plan: ${inv.planLabel} (${inv.seats} seat(s))`,
                `Method: ${inv.paymentMethodLabel || "Razorpay"}`,
                `Total Paid: INR ${inv.total}`,
                `Order ID: ${inv.orderId}`,
                `Payment ID: ${inv.paymentId}`,
                `Status: ${inv.status}`
            ].join("\n");
            triggerTextDownload(`${inv.invoiceId}.txt`, "text/plain", receipt);
            return;
        }

        const refundOpenBtn = event.target.closest("[data-refund-open]");
        if (refundOpenBtn) {
            const inv = getInvoices().find(i => i.invoiceId === refundOpenBtn.dataset.refundOpen);
            if (!inv) return;
            getElement("refundInvoiceId").value = inv.invoiceId;
            getElement("refundInvoiceLabel").textContent = inv.invoiceId;
            getElement("refundReasonCategory").value = "";
            getElement("refundReasonDetails").value = "";
            setStatus("refundResult", "", "");
            getElement("refundModal").classList.remove("hidden");
            return;
        }

        const approveBtn = event.target.closest("[data-refund-approve]");
        if (approveBtn) {
            const invoices = getInvoices();
            const inv = invoices.find(i => i.invoiceId === approveBtn.dataset.refundApprove);
            if (!inv) return;
            inv.status = "Refunded";
            saveInvoices(invoices);
            setWalletBalance(getWalletBalance() + Number(inv.total || 0));
            localStorage.removeItem("mindspace_is_premium");
            recordAuditLog("BILLING", "REFUND_APPROVED", `${inv.invoiceId} ₹${inv.total} credited to wallet`);
            showToast(`Refund approved. ₹${inv.total} credited to wallet.`);
            syncBillingUI();
        }
    });

    ["closeRefundModalBtn", "cancelRefundBtn"].forEach(id => {
        getElement(id)?.addEventListener("click", () => getElement("refundModal")?.classList.add("hidden"));
    });

    getElement("submitRefundBtn")?.addEventListener("click", () => {
        const invoiceId = getElement("refundInvoiceId")?.value;
        const category = getElement("refundReasonCategory")?.value || "";
        const details = (getElement("refundReasonDetails")?.value || "").trim();

        if (!category || details.length < 10) {
            setStatus("refundResult", "Please select a reason and enter at least 10 characters.", "error");
            return;
        }

        const invoices = getInvoices();
        const inv = invoices.find(i => i.invoiceId === invoiceId);
        if (!inv) return;
        inv.status = "Refund Requested";
        inv.refundReason = `${category}: ${details}`;
        saveInvoices(invoices);
        recordAuditLog("BILLING", "REFUND_REQUESTED", `${invoiceId} (${category})`);
        getElement("refundModal")?.classList.add("hidden");
        showToast("Refund request submitted.");
        syncBillingUI();
    });
}

function initAdminDirectoryListeners() {
    getElement("adminUserSearch")?.addEventListener("input", () => {
        adminCurrentPage = 1;
        renderAdminTable();
    });
    ["adminRoleFilter", "adminStatusFilter"].forEach(id => {
        getElement(id)?.addEventListener("change", () => {
            adminCurrentPage = 1;
            renderAdminTable();
        });
    });

    document.querySelectorAll("[data-admin-sort]").forEach(btn => {
        btn.addEventListener("click", () => {
            const field = btn.dataset.adminSort;
            if (adminSortState.field === field) {
                adminSortState.dir = adminSortState.dir === "asc" ? "desc" : "asc";
            } else {
                adminSortState = { field, dir: "asc" };
            }
            renderAdminTable();
        });
    });

    getElement("adminPrevPage")?.addEventListener("click", () => {
        if (adminCurrentPage > 1) {
            adminCurrentPage--;
            renderAdminTable();
        }
    });

    getElement("adminNextPage")?.addEventListener("click", () => {
        adminCurrentPage++;
        renderAdminTable();
    });

    getElement("adminUsersBody")?.addEventListener("click", event => {
        const btn = event.target.closest("[data-admin-status]");
        if (!btn) return;
        const user = adminDirectory.find(u => u.id === btn.dataset.adminStatus);
        if (!user) return;
        user.status = user.status === "active" ? "suspended" : "active";
        recordAuditLog("ADMIN", "USER_STATUS_CHANGED", `${user.email} -> ${user.status}`);
        renderAdminTable();
        showToast(`${user.name} is now ${user.status}.`);
    });

    getElement("adminAuditFilter")?.addEventListener("change", () => renderAuditLogs());

    getElement("adminExportCsvBtn")?.addEventListener("click", () => {
        const rows = getFilteredAdminUsers();
        const header = "id,name,email,role,notes,status";
        const csvRows = rows.map(u => [u.id, u.name, u.email, u.role, u.notes, u.status].map(v => `"${String(v).replace(/"/g, '""')}"`).join(","));
        triggerTextDownload("mindspace-admin-users.csv", "text/csv", [header, ...csvRows].join("\n"));
        showToast(`Exported ${rows.length} user(s) to CSV.`);
    });
}

function initCommandPalette() {
    const palette = getElement("commandPalette");
    const input = getElement("commandInput");
    const list = getElement("commandList");
    if (!palette || !input || !list) return;

    const commands = [
        { id: "new-note", label: "Create New Note", shortcut: "Modal", run: () => document.querySelector('[data-action="new"]')?.click() },
        { id: "go-notes", label: "Go to Notes Workspace", shortcut: "Page", run: () => showPage("notes") },
        { id: "go-billing", label: "Go to Plans & Billing", shortcut: "Page", run: () => showPage("billing") },
        { id: "go-search", label: "Go to Knowledge Search", shortcut: "Page", run: () => showPage("search") },
        { id: "go-pdfs", label: "Go to PDF Library", shortcut: "Page", run: () => showPage("pdfs") },
        { id: "go-settings", label: "Go to Account Settings", shortcut: "Page", run: () => showPage("settings") },
        { id: "export-json", label: "Export Notes as JSON", shortcut: "Download", run: () => exportNotesFile("json") },
        { id: "view-trash", label: "Open Notes Trash View", shortcut: "Filter", run: () => { showPage("notes"); if (getElement("notesViewMode")) { getElement("notesViewMode").value = "trash"; applyWorkspaceFilters(true); } } }
    ];

    function renderCommands(q = "") {
        const query = q.trim().toLowerCase();
        const filtered = commands.filter(c => c.label.toLowerCase().includes(query));
        list.innerHTML = filtered.length
            ? filtered.map((c, idx) => `<li><button type="button" class="cmd-item ${idx === 0 ? "active" : ""}" data-cmd="${c.id}"><span>${escapeHTML(c.label)}</span><small>${escapeHTML(c.shortcut)}</small></button></li>`).join("")
            : `<li class="empty-cell">No matching commands.</li>`;
    }

    function openPalette() {
        if (localStorage.getItem("id_token") === null) return;
        palette.classList.remove("hidden");
        input.value = "";
        renderCommands("");
        input.focus();
    }

    function closePalette() {
        palette.classList.add("hidden");
    }

    getElement("commandPaletteBtn")?.addEventListener("click", openPalette);
    getElement("closeCommandPaletteBtn")?.addEventListener("click", closePalette);
    input.addEventListener("input", () => renderCommands(input.value));
    input.addEventListener("keydown", event => {
        if (event.key === "Enter") {
            event.preventDefault();
            list.querySelector(".cmd-item")?.click();
        }
    });

    list.addEventListener("click", event => {
        const btn = event.target.closest("[data-cmd]");
        if (!btn) return;
        const cmd = commands.find(c => c.id === btn.dataset.cmd);
        closePalette();
        if (cmd) cmd.run();
    });

    document.addEventListener("keydown", event => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
            event.preventDefault();
            if (palette.classList.contains("hidden")) openPalette();
            else closePalette();
        } else if (event.key === "Escape") {
            if (!palette.classList.contains("hidden")) closePalette();
            else if (!getElement("modal")?.classList.contains("hidden")) getElement("modal").classList.add("hidden");
            else attemptCloseEditModal();
        }
    });
}


function renderAuditLogs() {
    const tbody = getElement("adminAuditBody");
    if (!tbody) return;
    const filter = getElement("adminAuditFilter")?.value || "all";
    const logs = getAuditLogs().filter(l => filter === "all" || l.category === filter);
    tbody.innerHTML = logs.length
        ? logs.slice(0, 25).map(l => `
            <tr>
                <td><small>${escapeHTML(l.timestamp)}</small></td>
                <td><span class="badge">${escapeHTML(l.category)}</span></td>
                <td><strong>${escapeHTML(l.eventName)}</strong></td>
                <td>${escapeHTML(l.details)}</td>
            </tr>
        `).join("")
        : `<tr><td colspan="4" class="empty-cell">No audit events recorded yet.</td></tr>`;
}

function getNoteVersionsMap() {
    try {
        return JSON.parse(localStorage.getItem("mindspace_note_versions") || "{}");
    } catch {
        return {};
    }
}

function saveNoteVersionSnapshot(noteId, noteObj, metaObj) {
    if (!noteId || !noteObj) return;
    const map = getNoteVersionsMap();
    const list = Array.isArray(map[noteId]) ? map[noteId] : [];
    list.unshift({
        versionId: `v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        savedAt: new Date().toISOString(),
        title: noteObj.title || "",
        content: noteObj.content || "",
        category: metaObj.category || "General",
        priority: metaObj.priority || "Medium",
        tags: Array.isArray(metaObj.tags) ? metaObj.tags : [],
        pinned: Boolean(metaObj.pinned)
    });
    map[noteId] = list.slice(0, 10);
    localStorage.setItem("mindspace_note_versions", JSON.stringify(map));
}

function renderEditVersions(noteId) {
    const map = getNoteVersionsMap();
    const list = Array.isArray(map[noteId]) ? map[noteId] : [];
    const countEl = getElement("editVersionCount");
    const ul = getElement("editVersionsList");
    if (countEl) countEl.textContent = String(list.length);
    if (!ul) return;

    ul.innerHTML = list.length
        ? list.map((v, idx) => `
            <li class="version-item">
                <span><strong>v${list.length - idx}</strong> · ${escapeHTML(v.title)} <small>(${escapeHTML(v.savedAt.slice(0, 19).replace("T", " "))})</small></span>
                <button type="button" class="secondary" data-restore-version="${escapeHTML(v.versionId)}">Restore</button>
            </li>
        `).join("")
        : `<li class="empty-cell">No previous revisions yet. Save an edit to create one.</li>`;
}

function getSearchHistory() {
    try {
        return JSON.parse(localStorage.getItem("mindspace_search_history") || "[]");
    } catch {
        return [];
    }
}

function saveSearchHistory(query) {
    const clean = String(query || "").trim();
    if (!clean) return;
    const list = [clean, ...getSearchHistory().filter(q => q.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
    localStorage.setItem("mindspace_search_history", JSON.stringify(list));
    renderSearchHistory();
}

function renderSearchHistory() {
    const bar = getElement("searchHistoryBar");
    const chips = getElement("searchHistoryChips");
    if (!bar || !chips) return;
    const list = getSearchHistory();
    bar.classList.toggle("hidden", list.length === 0);
    chips.innerHTML = list.map(q => `<button type="button" class="tag-chip-btn" data-history-query="${escapeHTML(q)}">${escapeHTML(q)}</button>`).join("");
}

function getCustomCollections() {
    try {
        const saved = JSON.parse(localStorage.getItem("mindspace_collections") || "[]");
        return Array.isArray(saved) ? saved : [];
    } catch {
        return [];
    }
}

function saveCustomCollections(list) {
    localStorage.setItem("mindspace_collections", JSON.stringify(list));
}

function syncCollectionSelects() {
    const all = [...DEFAULT_COLLECTIONS, ...getCustomCollections()];
    const filterOpts = `<option value="all">All categories</option>` + all.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join("");
    const plainOpts = all.map(c => `<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join("");

    ["notesCategoryFilter"].forEach(id => {
        const el = getElement(id);
        if (!el) return;
        const prev = el.value;
        el.innerHTML = filterOpts;
        el.value = all.includes(prev) ? prev : "all";
    });
    ["bulkCategorySelect", "noteCategory", "editNoteCategory"].forEach(id => {
        const el = getElement(id);
        if (!el) return;
        const prev = el.value;
        el.innerHTML = plainOpts;
        el.value = all.includes(prev) ? prev : "General";
    });
}

function renderCollectionsList() {
    const ul = getElement("collectionsList");
    if (!ul) return;
    const custom = getCustomCollections();
    const metaMap = getNoteMetaMap();
    const countFor = name => notes.filter((n, idx) => (metaMap[getNoteKey(n, idx)]?.category || "General") === name).length;

    const all = [...DEFAULT_COLLECTIONS.map(c => ({ name: c, isDefault: true })), ...custom.map(c => ({ name: c, isDefault: false }))];
    ul.innerHTML = all.map(item => `
        <li class="collection-item">
            <span><strong>${escapeHTML(item.name)}</strong> <small>(${countFor(item.name)} notes)</small></span>
            ${item.isDefault ? `<small class="badge">Default</small>` : `<button type="button" class="secondary danger" data-delete-collection="${escapeHTML(item.name)}">Remove</button>`}
        </li>
    `).join("");
}

function initWorkspaceExtras() {
    getElement("clearTagFilterBtn")?.addEventListener("click", () => {
        activeTagFilter = "";
        applyWorkspaceFilters(true);
    });

    getElement("noteModeWriteBtn")?.addEventListener("click", () => setEditorPreviewMode("create", false));
    getElement("noteModePreviewBtn")?.addEventListener("click", () => setEditorPreviewMode("create", true));
    getElement("editModeWriteBtn")?.addEventListener("click", () => setEditorPreviewMode("edit", false));
    getElement("editModePreviewBtn")?.addEventListener("click", () => setEditorPreviewMode("edit", true));

    getElement("toggleEditHistoryBtn")?.addEventListener("click", () => {
        getElement("editVersionHistory")?.classList.toggle("hidden");
    });

    getElement("editVersionsList")?.addEventListener("click", event => {
        const btn = event.target.closest("[data-restore-version]");
        if (!btn) return;
        const noteId = getElement("editNoteId")?.value;
        const versions = getNoteVersionsMap()[noteId] || [];
        const target = versions.find(v => v.versionId === btn.dataset.restoreVersion);
        if (!target) return;
        getElement("editNoteTitle").value = target.title;
        getElement("editNoteContent").value = target.content;
        if (getElement("editNoteCategory")) getElement("editNoteCategory").value = target.category || "General";
        if (getElement("editNotePriority")) getElement("editNotePriority").value = target.priority || "Medium";
        if (getElement("editNoteTags")) getElement("editNoteTags").value = (target.tags || []).join(", ");
        if (getElement("editNotePinned")) getElement("editNotePinned").checked = Boolean(target.pinned);
        updateCharCounters();
        showToast("Loaded previous revision. Click Save changes to apply.");
    });

    getElement("searchHistoryChips")?.addEventListener("click", event => {
        const btn = event.target.closest("[data-history-query]");
        if (!btn) return;
        getElement("searchQuery").value = btn.dataset.historyQuery;
        searchNotes();
    });

    getElement("clearSearchHistoryBtn")?.addEventListener("click", () => {
        localStorage.removeItem("mindspace_search_history");
        renderSearchHistory();
    });

    // Collections Modal
    getElement("manageCollectionsBtn")?.addEventListener("click", () => {
        setStatus("collectionsStatus", "", "");
        getElement("newCollectionName").value = "";
        renderCollectionsList();
        getElement("collectionsModal")?.classList.remove("hidden");
    });
    getElement("closeCollectionsModalBtn")?.addEventListener("click", () => {
        getElement("collectionsModal")?.classList.add("hidden");
    });
    getElement("addCollectionBtn")?.addEventListener("click", () => {
        const name = (getElement("newCollectionName")?.value || "").trim();
        if (!name || name.length < 2) {
            setStatus("collectionsStatus", "Collection name must be at least 2 characters.", "error");
            return;
        }
        const existing = [...DEFAULT_COLLECTIONS, ...getCustomCollections()].map(c => c.toLowerCase());
        if (existing.includes(name.toLowerCase())) {
            setStatus("collectionsStatus", "Collection already exists.", "error");
            return;
        }
        const updated = [...getCustomCollections(), name];
        saveCustomCollections(updated);
        syncCollectionSelects();
        renderCollectionsList();
        getElement("newCollectionName").value = "";
        setStatus("collectionsStatus", `Collection "${name}" added.`, "success");
    });
    getElement("collectionsList")?.addEventListener("click", event => {
        const btn = event.target.closest("[data-delete-collection]");
        if (!btn) return;
        const name = btn.dataset.deleteCollection;
        saveCustomCollections(getCustomCollections().filter(c => c !== name));
        syncCollectionSelects();
        renderCollectionsList();
        showToast(`Removed collection "${name}".`);
    });

    // JSON Backup Import Modal
    getElement("openImportModalBtn")?.addEventListener("click", () => {
        setStatus("importResult", "", "");
        if (getElement("importNotesFile")) getElement("importNotesFile").value = "";
        getElement("importModal")?.classList.remove("hidden");
    });
    ["closeImportModalBtn", "cancelImportBtn"].forEach(id => {
        getElement(id)?.addEventListener("click", () => getElement("importModal")?.classList.add("hidden"));
    });
    getElement("runImportBtn")?.addEventListener("click", async () => {
        const file = getElement("importNotesFile")?.files?.[0];
        const conflictMode = getElement("importConflictMode")?.value || "skip";
        if (!file) {
            setStatus("importResult", "Please select a JSON backup file.", "error");
            return;
        }
        try {
            const parsed = JSON.parse(await file.text());
            if (!Array.isArray(parsed) || !parsed.length) {
                setStatus("importResult", "Invalid backup: expected a non-empty JSON array of notes.", "error");
                return;
            }
            let imported = 0;
            let skipped = 0;
            for (const item of parsed) {
                const title = String(item?.title || "").trim();
                const content = String(item?.content || "").trim();
                if (!title || !content) {
                    skipped++;
                    continue;
                }
                const existing = notes.find(n => (n.title || "").trim().toLowerCase() === title.toLowerCase());
                if (existing) {
                    if (conflictMode === "skip") {
                        skipped++;
                        continue;
                    }
                    if (existing.noteId) {
                        await graphqlRequest(
                            `mutation UpdateNote($noteId: ID!, $title: String!, $content: String!) { updateNote(noteId: $noteId, title: $title, content: $content) { noteId title content } }`,
                            { noteId: existing.noteId, title, content }
                        );
                        setNoteMeta(existing.noteId, {
                            category: item.category || "General",
                            priority: item.priority || "Medium",
                            tags: Array.isArray(item.tags) ? item.tags : [],
                            pinned: Boolean(item.pinned)
                        });
                        imported++;
                        continue;
                    }
                }
                const res = await graphqlRequest(
                    `mutation CreateNote($title: String!, $content: String!) { createNote(title: $title, content: $content) { userId noteId title content createdAt updatedAt } }`,
                    { title, content }
                );
                if (res?.createNote?.noteId) {
                    setNoteMeta(res.createNote.noteId, {
                        category: item.category || "General",
                        priority: item.priority || "Medium",
                        tags: Array.isArray(item.tags) ? item.tags : [],
                        pinned: Boolean(item.pinned)
                    });
                    imported++;
                }
            }
            await loadNotes();
            recordAuditLog("WORKSPACE", "NOTE_IMPORTED", `Imported ${imported}, skipped ${skipped} (${conflictMode})`);
            setStatus("importResult", `Import complete: ${imported} imported, ${skipped} skipped.`, "success");
            showToast(`Imported ${imported} note(s).`);
        } catch (err) {
            setStatus("importResult", `Import failed: ${err.message}`, "error");
        }
    });
}

function initMultiTabSync() {
    window.addEventListener("storage", event => {
        if (!event.key) return;
        if (event.key === "id_token" && !event.newValue && !getElement("app")?.classList.contains("hidden")) {
            logout();
            return;
        }
        if (["mindspace_favorites", "mindspace_trashed_notes", "mindspace_note_meta"].includes(event.key)) {
            renderAllNotes();
        }
        if (event.key === "mindspace_collections") {
            syncCollectionSelects();
        }
        if (["mindspace_is_premium", "mindspace_wallet_balance", "mindspace_invoices"].includes(event.key)) {
            syncBillingUI();
        }
    });
}

async function processPendingInvite() {
    const urlParams = new URLSearchParams(window.location.search);
    const urlToken = urlParams.get("invite");
    if (urlToken) {
        sessionStorage.setItem("pending_invite_token", urlToken);
    }
    const token = sessionStorage.getItem("pending_invite_token");
    if (!token || !localStorage.getItem("id_token") || !window.MindspaceHub?.Teams) return;
    sessionStorage.removeItem("pending_invite_token");
    try {
        const res = await window.MindspaceHub.Teams.acceptInvite(token);
        if (res?.orgId) {
            localStorage.setItem("mindspace_active_org", JSON.stringify({ orgId: res.orgId, name: res.orgName || "Team" }));
        }
        if (urlToken) {
            window.history.replaceState({}, document.title, window.location.pathname);
        }
        showToast("Joined organization via invite!");
        showPage("teams");
    } catch (err) {
        showToast(err.message || "Could not accept invite.");
    }
}

window.addEventListener("mindspace-hub-ready", () => { processPendingInvite(); });
document.addEventListener("DOMContentLoaded", () => { setTimeout(processPendingInvite, 600); });

async function loadTeamsUI() {
    const hub = window.MindspaceHub?.Teams;
    if (!hub) {
        setTimeout(() => { if (window.MindspaceHub?.Teams) loadTeamsUI(); }, 400);
        return;
    }
    const select = getElement("activeOrgSelect");
    if (select && select.options.length <= 1) {
        select.innerHTML = `<option value="">Loading workspaces...</option>`;
    }
    try {
        const orgs = await hub.fetchMyOrgs();
        if (select) {
            const savedActive = localStorage.getItem("mindspace_active_org");
            let activeId = "";
            if (savedActive && savedActive !== "undefined") {
                try { activeId = JSON.parse(savedActive)?.orgId || ""; } catch { localStorage.removeItem("mindspace_active_org"); }
            }
            select.innerHTML = `<option value="">Personal Workspace</option>` +
                orgs.map(o => `<option value="${o.orgId}" ${o.orgId === activeId ? "selected" : ""}>${escapeHTML(o.name || "Team")}</option>`).join("");
            const roleBadge = getElement("activeOrgRoleBadge");
            const currentOrg = orgs.find(o => o.orgId === select.value);
            if (roleBadge) {
                roleBadge.textContent = currentOrg ? `Role: ${currentOrg.role || "Member"}` : "Personal";
            }
        }

        const activeOrgId = getElement("activeOrgSelect")?.value;
        const membersBody = getElement("teamMembersBody");
        if (activeOrgId) {
            const members = await hub.fetchMembers(activeOrgId);
            if (membersBody) {
                if (members.length === 0) {
                    membersBody.innerHTML = `<tr><td colspan="6" class="empty-cell">No members in this organization yet.</td></tr>`;
                } else {
                    membersBody.innerHTML = members.map(m => `
                        <tr>
                            <td><strong>${escapeHTML(m.name || "Member")}</strong></td>
                            <td>${escapeHTML(m.email || "-")}</td>
                            <td>${hub.getRoleBadgeHTML(m.role || "Editor")}</td>
                            <td><span class="badge" style="background:#e0f2fe; color:#0369a1;">${escapeHTML(m.status || "active")}</span></td>
                            <td>${formatNoteTimestamp(m.joinedAt)}</td>
                            <td>
                                <button type="button" class="link danger" onclick="window.MindspaceHub.Teams.removeMember('${activeOrgId}', '${m.userId}').then(() => loadTeamsUI())">Remove</button>
                            </td>
                        </tr>
                    `).join("");
                }
            }

            // Populate share note select
            const shareSelect = getElement("shareNoteSelect");
            if (shareSelect) {
                shareSelect.innerHTML = `<option value="">Select a note...</option>` +
                    notes.map(n => `<option value="${n.noteId}">${escapeHTML(n.title || "Untitled")}</option>`).join("");
            }

            const sharedNotes = await hub.fetchSharedNotes(activeOrgId);
            const sharedContainer = getElement("sharedNotesList");
            if (sharedContainer) {
                if (sharedNotes.length === 0) {
                    sharedContainer.innerHTML = `<p class="empty-cell" style="padding:12px;">No notes shared with this team yet.</p>`;
                } else {
                    sharedContainer.innerHTML = sharedNotes.map(n => `
                        <div class="card" style="padding:10px; border:1px solid #e2e8f0; border-radius:6px; cursor:pointer;" onclick="if(document.getElementById('shareNoteSelect')) document.getElementById('shareNoteSelect').value='${n.noteId}'; loadNoteComments('${n.noteId}')">
                            <strong>${escapeHTML(n.title || "Note")}</strong>
                            <small style="color:#64748b; display:block;">Permission: ${n.permission || "view"} • Click to view discussions</small>
                        </div>
                    `).join("");
                }
            }

            await loadOrgApprovals(activeOrgId);
        } else {
            if (membersBody) {
                membersBody.innerHTML = `<tr><td colspan="6" class="empty-cell">Select or create an organization to view members.</td></tr>`;
            }
        }
    } catch (err) {
        console.error("loadTeamsUI error:", err);
        if (String(err?.message || "").includes("401")) {
            showToast("Session expired — please Sign out and Sign in again to load workspaces.");
        }
        if (select) {
            select.innerHTML = `<option value="">Personal Workspace</option>`;
        }
    }
}

async function loadNoteComments(noteId) {
    const hub = window.MindspaceHub?.Teams;
    if (!hub || !noteId) return;
    try {
        const comments = await hub.fetchComments(noteId);
        const container = getElement("teamCommentsContainer");
        if (container) {
            if (comments.length === 0) {
                container.innerHTML = `<p class="empty-cell" style="padding:12px;">No comments yet on this note.</p>`;
            } else {
                container.innerHTML = comments.map(c => `
                    <div style="padding:8px; border-bottom:1px solid #f1f5f9; font-size:13px;">
                        <strong>${escapeHTML(c.userName || "User")}</strong> <small style="color:#94a3b8;">${formatNoteTimestamp(c.createdAt)}</small>
                        <p style="margin:4px 0;">${escapeHTML(c.body)}</p>
                    </div>
                `).join("");
            }
        }
    } catch (err) {
        console.error("loadNoteComments error:", err);
    }
}

async function loadOrgApprovals(orgId) {
    const hub = window.MindspaceHub?.Teams;
    if (!hub || !orgId) return;
    try {
        const approvals = await hub.fetchApprovals(orgId);
        const body = getElement("approvalsTableBody");
        if (body) {
            if (approvals.length === 0) {
                body.innerHTML = `<tr><td colspan="6" class="empty-cell">No pending approval requests.</td></tr>`;
            } else {
                body.innerHTML = approvals.map(a => `
                    <tr>
                        <td><code>${a.requestId.slice(0, 8)}</code></td>
                        <td><span class="badge">${escapeHTML(a.type || "action")}</span></td>
                        <td>${escapeHTML(a.description || "-")}</td>
                        <td>${escapeHTML(a.requestedByName || a.requestedBy)}</td>
                        <td><span class="badge ${a.status === 'approved' ? 'priority-Low' : a.status === 'rejected' ? 'priority-High' : ''}">${escapeHTML(a.status || 'pending')}</span></td>
                        <td>
                            ${a.status === 'pending' ? `
                                <button type="button" class="primary" style="padding:2px 8px; font-size:11px;" onclick="window.MindspaceHub.Teams.resolveApproval('${a.requestId}', '${orgId}', 'approve').then(() => loadOrgApprovals('${orgId}'))">Approve</button>
                                <button type="button" class="secondary" style="padding:2px 8px; font-size:11px;" onclick="window.MindspaceHub.Teams.resolveApproval('${a.requestId}', '${orgId}', 'reject').then(() => loadOrgApprovals('${orgId}'))">Reject</button>
                            ` : `<span style="color:#64748b; font-size:12px;">Resolved</span>`}
                        </td>
                    </tr>
                `).join("");
            }
        }
    } catch (err) {
        console.error("loadOrgApprovals error:", err);
    }
}

async function loadSecurityUI() {
    const hub = window.MindspaceHub?.Auth;
    if (!hub) return;
    try {
        const mfa = await hub.getMFAStatus();
        const badge = getElement("mfaBadge");
        if (badge) {
            badge.textContent = mfa.mfaEnabled ? "2FA Enabled" : "2FA Disabled";
            badge.style.background = mfa.mfaEnabled ? "#dcfce7" : "#e2e8f0";
            badge.style.color = mfa.mfaEnabled ? "#15803d" : "#475569";
        }
        getElement("startMfaSetupBtn")?.classList.toggle("hidden", Boolean(mfa.mfaEnabled));
        getElement("disableMfaBtn")?.classList.toggle("hidden", !mfa.mfaEnabled);

        if (hub.registerSession) await hub.registerSession().catch(() => {});
        const sessions = await hub.getSessions();
        const sessionsList = getElement("activeSessionsList");
        if (sessionsList && sessions.length > 0) {
            sessionsList.innerHTML = sessions.map(s => `
                <div class="card" style="padding: 12px; border:1px solid #e2e8f0; border-radius:8px;">
                    <strong>${escapeHTML(s.deviceName || "Browser Session")}</strong>
                    <p style="font-size:12px; color:#64748b; margin:4px 0;">Last active: ${formatNoteTimestamp(s.lastActive)}</p>
                    <span class="badge ${s.isCurrent ? 'priority-Low' : ''}">${s.isCurrent ? 'This session' : 'Other device'}</span>
                </div>
            `).join("");
        }

        await loadLoginHistoryUI();
    } catch (err) {
        console.error("loadSecurityUI error:", err);
    }
}

async function loadLoginHistoryUI() {
    const hub = window.MindspaceHub?.Auth;
    if (!hub) return;
    try {
        const history = await hub.getLoginHistory();
        const body = getElement("loginHistoryBody");
        if (body) {
            if (history.length === 0) {
                body.innerHTML = `<tr><td colspan="4" class="empty-cell">No security history events recorded yet.</td></tr>`;
            } else {
                body.innerHTML = history.map(h => `
                    <tr>
                        <td>${formatNoteTimestamp(h.timestamp)}</td>
                        <td><strong>${escapeHTML(h.action || "login")}</strong></td>
                        <td><span class="badge ${h.success !== false ? 'priority-Low' : 'priority-High'}">${h.success !== false ? 'Success' : 'Failed'}</span></td>
                        <td>${escapeHTML(h.userAgent || h.ipAddress || "Web Client")}</td>
                    </tr>
                `).join("");
            }
        }
    } catch (err) {
        console.error("loadLoginHistoryUI error:", err);
    }
}

function initEnterpriseModules() {
    getElement("toggleCreateOrgBtn")?.addEventListener("click", () => {
        getElement("createOrgPanel")?.classList.toggle("hidden");
    });

    getElement("submitCreateOrgBtn")?.addEventListener("click", async () => {
        const name = getElement("newOrgName")?.value?.trim();
        const desc = getElement("newOrgDesc")?.value?.trim() || "";
        if (!name) return;
        try {
            setStatus("createOrgResult", "Creating organization...", "info");
            const created = await window.MindspaceHub.Teams.createOrg(name, desc);
            const newOrg = created?.org || created;
            if (newOrg?.orgId) {
                localStorage.setItem("mindspace_active_org", JSON.stringify({ orgId: newOrg.orgId, name: newOrg.name || name }));
            }
            setStatus("createOrgResult", "Organization created!", "success");
            getElement("newOrgName").value = "";
            getElement("newOrgDesc").value = "";
            await loadTeamsUI();
        } catch (err) {
            setStatus("createOrgResult", err.message, "error");
        }
    });

    getElement("activeOrgSelect")?.addEventListener("change", async event => {
        const orgId = event.target.value;
        if (orgId) {
            await window.MindspaceHub.Teams.switchOrg(orgId);
        } else {
            localStorage.removeItem("mindspace_active_org");
        }
        await loadTeamsUI();
    });

    getElement("sendInviteBtn")?.addEventListener("click", async () => {
        const email = getElement("inviteMemberEmail")?.value?.trim();
        const role = getElement("inviteMemberRole")?.value || "Editor";
        const orgId = getElement("activeOrgSelect")?.value;
        if (!email || !orgId) {
            setStatus("inviteResult", "Please select an organization and enter an email.", "error");
            return;
        }
        try {
            setStatus("inviteResult", "Sending invite...", "info");
            const res = await window.MindspaceHub.Teams.inviteMember(orgId, email, role);
            const token = res.token || res.inviteToken || (res.inviteLink ? res.inviteLink.split("/").pop() : "");
            const localLink = token ? `${window.location.origin}/?invite=${token}` : (res.inviteLink || "Sent");
            setStatus("inviteResult", `Invite created! Link: ${localLink}`, "success");
            getElement("inviteMemberEmail").value = "";
            await loadTeamsUI();
        } catch (err) {
            setStatus("inviteResult", err.message, "error");
        }
    });

    getElement("shareNoteBtn")?.addEventListener("click", async () => {
        const noteId = getElement("shareNoteSelect")?.value;
        const orgId = getElement("activeOrgSelect")?.value;
        const perm = getElement("sharePermission")?.value || "view";
        if (!noteId || !orgId) return;
        try {
            await window.MindspaceHub.Teams.shareNote(noteId, orgId, perm);
            showToast("Note shared with team!");
            await loadTeamsUI();
        } catch (err) {
            showToast(err.message);
        }
    });

    getElement("postCommentBtn")?.addEventListener("click", async () => {
        const body = getElement("newCommentInput")?.value?.trim();
        const noteId = getElement("shareNoteSelect")?.value;
        if (!body || !noteId) return;
        try {
            await window.MindspaceHub.Teams.addComment(noteId, body);
            getElement("newCommentInput").value = "";
            await loadNoteComments(noteId);
        } catch (err) {
            showToast(err.message);
        }
    });

    getElement("refreshApprovalsBtn")?.addEventListener("click", async () => {
        const orgId = getElement("activeOrgSelect")?.value;
        if (orgId) await loadOrgApprovals(orgId);
    });

    getElement("requestApprovalBtn")?.addEventListener("click", async () => {
        const orgId = getElement("activeOrgSelect")?.value;
        if (!orgId) {
            showToast("Select an organization first.");
            return;
        }
        const noteId = getElement("shareNoteSelect")?.value || "workspace-policy";
        try {
            await window.MindspaceHub.Teams.createApprovalRequest(
                orgId,
                "PUBLISH_NOTE",
                { noteId },
                `Publish approval for ${noteId}`
            );
            showToast("Approval request submitted!");
            await loadOrgApprovals(orgId);
        } catch (err) {
            showToast(err.message);
        }
    });

    getElement("startMfaSetupBtn")?.addEventListener("click", async () => {
        try {
            setStatus("mfaResult", "Generating 2FA Secret...", "info");
            const data = await window.MindspaceHub.Auth.setupMFA();
            getElement("mfaQrPlaceholder").innerHTML = window.MindspaceHub.Auth.renderQRCodeHTML(data.qrCodeUrl || "otpauth://totp/Mindspace?secret=" + data.secretCode);
            getElement("mfaSetupContainer")?.classList.remove("hidden");
            setStatus("mfaResult", `Scan QR code or use secret: ${data.secretCode}`, "info");
        } catch (err) {
            setStatus("mfaResult", err.message, "error");
        }
    });

    getElement("verifyMfaBtn")?.addEventListener("click", async () => {
        const code = getElement("mfaVerifyCode")?.value?.trim();
        if (!code) return;
        try {
            await window.MindspaceHub.Auth.verifyMFA(code);
            setStatus("mfaResult", "2FA verified and enabled successfully!", "success");
            getElement("mfaBadge").textContent = "2FA Enabled";
            getElement("mfaBadge").style.background = "#dcfce7";
            getElement("mfaBadge").style.color = "#15803d";
            getElement("mfaSetupContainer")?.classList.add("hidden");
            getElement("startMfaSetupBtn")?.classList.add("hidden");
            getElement("disableMfaBtn")?.classList.remove("hidden");
        } catch (err) {
            setStatus("mfaResult", err.message, "error");
        }
    });

    getElement("disableMfaBtn")?.addEventListener("click", async () => {
        try {
            await window.MindspaceHub.Auth.disableMFA();
            setStatus("mfaResult", "2FA has been disabled.", "info");
            getElement("mfaBadge").textContent = "2FA Disabled";
            getElement("mfaBadge").style.background = "#e2e8f0";
            getElement("mfaBadge").style.color = "#475569";
            getElement("disableMfaBtn")?.classList.add("hidden");
            getElement("startMfaSetupBtn")?.classList.remove("hidden");
        } catch (err) {
            setStatus("mfaResult", err.message, "error");
        }
    });

    getElement("changePasswordForm")?.addEventListener("submit", async event => {
        event.preventDefault();
        const oldPw = getElement("currentPasswordInput")?.value;
        const newPw = getElement("newPasswordInput")?.value;
        if (!oldPw || !newPw) return;
        try {
            setStatus("changePasswordResult", "Updating password...", "info");
            await window.MindspaceHub.Auth.changePassword(oldPw, newPw);
            setStatus("changePasswordResult", "Password changed successfully!", "success");
            getElement("currentPasswordInput").value = "";
            getElement("newPasswordInput").value = "";
        } catch (err) {
            setStatus("changePasswordResult", err.message, "error");
        }
    });

    getElement("signOutAllDevicesBtn")?.addEventListener("click", async () => {
        if (!confirm("Are you sure you want to sign out from all devices?")) return;
        try {
            await window.MindspaceHub.Auth.signOutAll();
            window.location.reload();
        } catch (err) {
            showToast(err.message);
        }
    });

    getElement("refreshLoginHistoryBtn")?.addEventListener("click", loadLoginHistoryUI);

    getElement("exportFullDataBtn")?.addEventListener("click", async () => {
        try {
            const data = await window.MindspaceHub.Auth.exportAccountData();
            const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = `mindspace-account-archive-${new Date().toISOString().slice(0, 10)}.json`;
            a.click();
            showToast("Account data exported successfully!");
        } catch (err) {
            showToast(err.message);
        }
    });

    getElement("deleteAccountScheduleBtn")?.addEventListener("click", async () => {
        if (!confirm("WARNING: Schedule account deletion in 30 days?")) return;
        try {
            const res = await window.MindspaceHub.Auth.deleteAccount();
            setStatus("privacyResult", res.message || "Account scheduled for deletion.", "info");
        } catch (err) {
            setStatus("privacyResult", err.message, "error");
        }
    });

    getElement("openTemplateModalBtn")?.addEventListener("click", () => {
        getElement("templateModal")?.classList.remove("hidden");
    });
    getElement("closeTemplateModalBtn")?.addEventListener("click", () => {
        getElement("templateModal")?.classList.add("hidden");
    });
    document.querySelectorAll(".template-card").forEach(card => {
        card.addEventListener("click", () => {
            const tmplKey = card.dataset.template;
            const tmpl = window.MindspaceHub.Notes.NOTE_TEMPLATES[tmplKey];
            if (tmpl) {
                getElement("noteTitle").value = tmpl.title;
                getElement("noteContent").value = tmpl.content;
                updateCharCounters();
                getElement("templateModal")?.classList.add("hidden");
                getElement("modal")?.classList.remove("hidden");
            }
        });
    });

    getElement("createShareLinkBtn")?.addEventListener("click", () => {
        const select = getElement("shareLinkNoteSelect");
        if (select) {
            select.innerHTML = notes.map(n => `<option value="${n.noteId}">${escapeHTML(n.title || "Untitled")}</option>`).join("");
        }
        getElement("shareLinkModal")?.classList.remove("hidden");
    });
    getElement("closeShareLinkModalBtn")?.addEventListener("click", () => {
        getElement("shareLinkModal")?.classList.add("hidden");
    });
    getElement("cancelShareLinkBtn")?.addEventListener("click", () => {
        getElement("shareLinkModal")?.classList.add("hidden");
    });
    getElement("generateShareLinkBtn")?.addEventListener("click", async () => {
        const noteId = getElement("shareLinkNoteSelect")?.value;
        const pin = getElement("shareLinkPin")?.value?.trim() || null;
        const hours = Number(getElement("shareLinkExpiry")?.value) || 72;
        if (!noteId) return;
        try {
            setStatus("shareLinkResult", "Generating link...", "info");
            const res = await window.MindspaceHub.Notes.createShareLink(noteId, pin, hours);
            const fullUrl = `${window.location.origin}/?shared=${res.linkId}`;
            setStatus("shareLinkResult", `Link: <a href="${fullUrl}" target="_blank">${fullUrl}</a>`, "success");
        } catch (err) {
            setStatus("shareLinkResult", err.message, "error");
        }
    });

    getElement("openTopupModalBtn")?.addEventListener("click", () => {
        getElement("topupModal")?.classList.remove("hidden");
    });
    getElement("closeTopupModalBtn")?.addEventListener("click", () => {
        getElement("topupModal")?.classList.add("hidden");
    });
    getElement("cancelTopupBtn")?.addEventListener("click", () => {
        getElement("topupModal")?.classList.add("hidden");
    });
    document.querySelectorAll(".topup-amt-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const amt = btn.dataset.amt;
            getElement("customTopupAmount").value = amt;
            document.querySelectorAll(".topup-amt-btn").forEach(b => b.classList.replace("primary", "secondary"));
            btn.classList.replace("secondary", "primary");
        });
    });
    getElement("submitTopupBtn")?.addEventListener("click", async () => {
        const amt = Number(getElement("customTopupAmount")?.value) || 500;
        try {
            setStatus("topupResult", "Initiating wallet top-up...", "info");
            await window.MindspaceHub.Billing.topUpWallet(amt);
            getElement("topupModal")?.classList.add("hidden");
            const balRes = await window.MindspaceHub.Billing.fetchWalletBalance();
            setWalletBalance(balRes.balance);
            syncBillingUI();
            showToast(`Wallet credited with ₹${amt}!`);
        } catch (err) {
            setStatus("topupResult", err.message, "error");
        }
    });

    getElement("downloadGstInvoiceBtn")?.addEventListener("click", () => {
        const invoices = getInvoices();
        const inv = invoices[0] || {
            invoiceId: `INV-${Date.now().toString().slice(-6)}`,
            amount: 299,
            currency: "INR",
            plan: "Pro Monthly",
            status: "paid",
            createdAt: new Date().toISOString()
        };
        window.MindspaceHub.Billing.downloadInvoicePDF(inv);
    });

    // Real AWS Backend Sync on startup
    if (localStorage.getItem("id_token")) {
        window.MindspaceHub?.Billing?.fetchWalletBalance?.().then(res => {
            if (res?.balance !== undefined) {
                setWalletBalance(res.balance);
                syncBillingUI();
            }
        }).catch(() => {});

        window.MindspaceHub?.Workspace?.fetchNoteMeta?.().then(meta => {
            if (meta && typeof meta === "object") {
                const existing = getNoteMetaMap();
                saveNoteMetaMap({ ...existing, ...meta });
                renderAllNotes();
            }
        }).catch(() => {});
    }
}
