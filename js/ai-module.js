/**
 * ai-module.js - Mindspace Q&A, Chat History, Auto-Summarizer & Smart Filters Client
 */

const BASE_URL = "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev";

function getAuthHeaders() {
    const token = localStorage.getItem("id_token") || "";
    return {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
    };
}

export async function askAI(question, noteIds = null, sessionId = null) {
    const res = await fetch(`${BASE_URL}/ai/ask`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ question, noteIds, sessionId })
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Ask AI failed: ${res.status}`);
    }
    return await res.json(); // { answer, sessionId, citations }
}

export async function fetchChatSessions() {
    const res = await fetch(`${BASE_URL}/ai/chat-history`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.sessions || [];
}

export async function fetchChatSession(sessionId) {
    const res = await fetch(`${BASE_URL}/ai/chat-history?sessionId=${encodeURIComponent(sessionId)}`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.messages || [];
}

export async function deleteChatSession(sessionId) {
    const res = await fetch(`${BASE_URL}/ai/chat-history?sessionId=${encodeURIComponent(sessionId)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
    });
    return await res.json();
}

export async function summarizeNote(noteId, content = "") {
    const res = await fetch(`${BASE_URL}/ai/summarize`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ noteId, content })
    });
    if (!res.ok) throw new Error("Summarize failed");
    return await res.json(); // { summary, suggestedTags, charCount, wordCount }
}

export async function fetchSavedSearches() {
    const res = await fetch(`${BASE_URL}/ai/saved-searches`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.searches || [];
}

export async function saveSearchPreset(name, query = "", filters = {}) {
    const res = await fetch(`${BASE_URL}/ai/saved-searches`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ name, query, filters })
    });
    if (!res.ok) throw new Error("Save search failed");
    return await res.json();
}

export async function deleteSavedSearch(searchId) {
    const res = await fetch(`${BASE_URL}/ai/saved-searches?searchId=${encodeURIComponent(searchId)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
    });
    return await res.json();
}
