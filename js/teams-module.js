/**
 * teams-module.js - Mindspace Teams, Organizations, RBAC & Approvals Client
 */

const BASE_URL = "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev";

function getAuthHeaders() {
    const token = localStorage.getItem("id_token") || "";
    return {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
    };
}

export async function fetchMyOrgs() {
    const res = await fetch(`${BASE_URL}/teams/orgs`, { headers: getAuthHeaders() });
    if (!res.ok) throw new Error(`fetchMyOrgs failed: ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : (data.orgs || []);
}

export async function createOrg(name, description = "") {
    const res = await fetch(`${BASE_URL}/teams/orgs`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: "create", name, description })
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `createOrg failed: ${res.status}`);
    }
    return await res.json();
}

export async function switchOrg(orgId) {
    const res = await fetch(`${BASE_URL}/teams/orgs`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: "switch", orgId })
    });
    if (!res.ok) throw new Error(`switchOrg failed: ${res.status}`);
    const data = await res.json();
    const orgObj = data.org || data;
    if (orgObj && orgObj.orgId) {
        localStorage.setItem("mindspace_active_org", JSON.stringify(orgObj));
    }
    return orgObj;
}

export async function inviteMember(orgId, email, role = "Editor") {
    const res = await fetch(`${BASE_URL}/teams/invites`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ orgId, email, role })
    });
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `inviteMember failed: ${res.status}`);
    }
    return await res.json();
}

export async function acceptInvite(token) {
    const res = await fetch(`${BASE_URL}/teams/invites`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: "accept", token })
    });
    if (!res.ok) throw new Error(`acceptInvite failed: ${res.status}`);
    return await res.json();
}

export async function fetchMembers(orgId) {
    const res = await fetch(`${BASE_URL}/teams/members?orgId=${encodeURIComponent(orgId)}`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error(`fetchMembers failed: ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : (data.members || []);
}

export async function changeRole(orgId, targetUserId, newRole) {
    const res = await fetch(`${BASE_URL}/teams/members`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ orgId, targetUserId, action: "changeRole", newRole })
    });
    if (!res.ok) throw new Error(`changeRole failed: ${res.status}`);
    return await res.json();
}

export async function removeMember(orgId, userId) {
    const res = await fetch(`${BASE_URL}/teams/members?orgId=${encodeURIComponent(orgId)}&userId=${encodeURIComponent(userId)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error(`removeMember failed: ${res.status}`);
    return await res.json();
}

export async function shareNote(noteId, orgId, permission = "view") {
    const res = await fetch(`${BASE_URL}/teams/shares`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ noteId, orgId, permission })
    });
    if (!res.ok) throw new Error(`shareNote failed: ${res.status}`);
    return await res.json();
}

export async function fetchSharedNotes(orgId) {
    const res = await fetch(`${BASE_URL}/teams/shares?orgId=${encodeURIComponent(orgId)}`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error(`fetchSharedNotes failed: ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : (data.notes || data.shares || []);
}

export async function fetchComments(noteId) {
    const res = await fetch(`${BASE_URL}/teams/comments?noteId=${encodeURIComponent(noteId)}`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error(`fetchComments failed: ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : (data.comments || []);
}

export async function addComment(noteId, body, mentions = []) {
    const res = await fetch(`${BASE_URL}/teams/comments`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ noteId, body, mentions })
    });
    if (!res.ok) throw new Error(`addComment failed: ${res.status}`);
    return await res.json();
}

export async function deleteComment(commentId, noteId) {
    const res = await fetch(`${BASE_URL}/teams/comments?commentId=${encodeURIComponent(commentId)}&noteId=${encodeURIComponent(noteId)}`, {
        method: "DELETE",
        headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error(`deleteComment failed: ${res.status}`);
    return await res.json();
}

export async function fetchApprovals(orgId) {
    const res = await fetch(`${BASE_URL}/teams/approvals?orgId=${encodeURIComponent(orgId)}`, {
        headers: getAuthHeaders()
    });
    if (!res.ok) throw new Error(`fetchApprovals failed: ${res.status}`);
    const data = await res.json();
    return Array.isArray(data) ? data : (data.approvals || []);
}

export async function createApprovalRequest(orgId, type, payload, description) {
    const res = await fetch(`${BASE_URL}/teams/approvals`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ orgId, type, payload, description })
    });
    if (!res.ok) throw new Error(`createApprovalRequest failed: ${res.status}`);
    return await res.json();
}

export async function resolveApproval(requestId, orgId, action, reason = "") {
    const res = await fetch(`${BASE_URL}/teams/approvals`, {
        method: "POST",
        headers: getAuthHeaders(),
        body: JSON.stringify({ requestId, orgId, action, reason })
    });
    if (!res.ok) throw new Error(`resolveApproval failed: ${res.status}`);
    return await res.json();
}

export function getRoleBadgeHTML(role) {
    const colors = {
        Owner: "#e11d48",
        Admin: "#7c3aed",
        Finance: "#059669",
        Editor: "#2563eb",
        Viewer: "#64748b"
    };
    const color = colors[role] || "#64748b";
    return `<span style="background:${color}20; color:${color}; border:1px solid ${color}40; border-radius:12px; padding:2px 8px; font-size:12px; font-weight:600;">${role}</span>`;
}
