/**
 * notes-productivity-module.js - Mindspace Templates, Share Links, Annotations & Bulk Tools
 */

const BASE_URL = "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev";

function getAuthHeaders() {
    const token = localStorage.getItem("id_token") || "";
    return {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
    };
}

export const NOTE_TEMPLATES = {
    meeting: {
        title: "Meeting Notes - " + new Date().toLocaleDateString(),
        content: "## Attendees\n- \n\n## Agenda\n1. \n\n## Discussion Notes\n\n## Action Items\n- [ ] Task 1 (Assignee)\n- [ ] Task 2 (Assignee)\n\n## Next Sync\n"
    },
    study: {
        title: "Study Guide - Topic Overview",
        content: "## Topic & Objectives\n\n## Key Terms & Concepts\n1. **Concept A**: Definition\n2. **Concept B**: Definition\n\n## Summary\n\n## Practice Questions\n- Q1:\n- Q2:\n\n## References & Links\n- "
    },
    sop: {
        title: "SOP - Standard Operating Procedure",
        content: "## 1. Purpose\nObjective of this process.\n\n## 2. Scope\nWho this applies to.\n\n## 3. Step-by-Step Instructions\n1. Step One\n2. Step Two\n3. Step Three\n\n## 4. Verification & QA\nChecklist to verify success.\n\n## 5. Escalation Contacts\n"
    },
    invoice_memo: {
        title: "Invoice & Expense Memo",
        content: "## Vendor / Client Info\n- **Entity:** \n- **Date:** " + new Date().toISOString().slice(0, 10) + "\n- **PO / Ref #:** \n\n## Line Items\n| Description | Qty | Rate | Total |\n|---|---|---|---|\n| Service 1 | 1 | ₹0 | ₹0 |\n\n**Subtotal:** ₹0\n**GST (18%):** ₹0\n**Grand Total:** ₹0\n"
    }
};

export async function createShareLink(noteId, pin = null, expiresInHours = 72) {
    const res = await fetch(`${BASE_URL}/notes-ext/public-links`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ noteId, pin, expiresInHours })
    });
    if (!res.ok) throw new Error("Failed to create share link");
    return await res.json();
}

export async function accessSharedNote(linkId, pin = "") {
    let url = `${BASE_URL}/notes-ext/public-links?linkId=${encodeURIComponent(linkId)}`;
    if (pin) url += `&pin=${encodeURIComponent(pin)}`;
    const res = await fetch(url);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Cannot access shared note");
    return data;
}

export async function getMyShareLinks() {
    const res = await fetch(`${BASE_URL}/notes-ext/public-links`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.links || [];
}

export async function deleteShareLink(linkId) {
    const res = await fetch(`${BASE_URL}/notes-ext/public-links?linkId=${encodeURIComponent(linkId)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
    });
    return await res.json();
}

export async function fetchAnnotations(noteId) {
    const res = await fetch(`${BASE_URL}/notes-ext/annotations?noteId=${encodeURIComponent(noteId)}`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.annotations || [];
}

export async function createAnnotation(noteId, page, type, text, color = "#fef08a") {
    const res = await fetch(`${BASE_URL}/notes-ext/annotations`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ noteId, page, type, text, color })
    });
    return await res.json();
}

export async function deleteAnnotation(noteId, annotationId) {
    const res = await fetch(`${BASE_URL}/notes-ext/annotations?noteId=${encodeURIComponent(noteId)}&annotationId=${encodeURIComponent(annotationId)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
    });
    return await res.json();
}

export async function pingPresence(noteId, action = "heartbeat") {
    const res = await fetch(`${BASE_URL}/notes-ext/presence`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ noteId, action })
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.activeViewers || [];
}

export async function exportAllNotes() {
    const res = await fetch(`${BASE_URL}/notes-ext/bulk`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error("Bulk export failed");
    const data = await res.json();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mindspace-notes-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return data;
}

export async function importNotes(notesArray) {
    const res = await fetch(`${BASE_URL}/notes-ext/bulk`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ notes: notesArray })
    });
    if (!res.ok) throw new Error("Bulk import failed");
    return await res.json();
}
