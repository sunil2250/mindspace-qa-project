/**
 * auth-security-module.js - Mindspace Auth, 2FA, Sessions & Security Client
 */

const BASE_URL = "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev";

export async function forgotPasswordRequest(email) {
    const res = await fetch(`${BASE_URL}/security/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", email })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to send reset code");
    return data;
}

export async function forgotPasswordConfirm(email, code, newPassword) {
    const res = await fetch(`${BASE_URL}/security/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", email, code, newPassword })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to reset password");
    return data;
}

export async function changePassword(oldPassword, newPassword) {
    const accessToken = localStorage.getItem("access_token") || "";
    const res = await fetch(`${BASE_URL}/security/change-password`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${accessToken}`
        },
        body: JSON.stringify({ oldPassword, newPassword })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to change password");
    return data;
}

export async function setupMFA() {
    const accessToken = localStorage.getItem("access_token") || "";
    const res = await fetch(`${BASE_URL}/security/mfa`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${accessToken}`
        },
        body: JSON.stringify({ action: "setup" })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Failed to initiate MFA setup");
    return data; // { secretCode, qrCodeUrl }
}

export async function verifyMFA(code) {
    const accessToken = localStorage.getItem("access_token") || "";
    const res = await fetch(`${BASE_URL}/security/mfa`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${accessToken}`
        },
        body: JSON.stringify({ action: "verify", code })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Invalid MFA code");
    return data;
}

export async function disableMFA() {
    const accessToken = localStorage.getItem("access_token") || "";
    const res = await fetch(`${BASE_URL}/security/mfa`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${accessToken}`
        },
        body: JSON.stringify({ action: "disable" })
    });
    return await res.json();
}

export async function getMFAStatus() {
    const accessToken = localStorage.getItem("access_token") || "";
    const res = await fetch(`${BASE_URL}/security/mfa`, {
        headers: { "Authorization": `Bearer ${accessToken}` }
    });
    if (!res.ok) return { mfaEnabled: false };
    return await res.json();
}

export function getBrowserSessionId() {
    let sid = localStorage.getItem("mindspace_session_id");
    if (!sid) {
        sid = "sid-" + Math.random().toString(36).slice(2, 10) + "-" + Date.now();
        localStorage.setItem("mindspace_session_id", sid);
    }
    return sid;
}

export async function registerSession() {
    const token = localStorage.getItem("id_token") || "";
    if (!token) return null;
    const sid = getBrowserSessionId();
    const ua = navigator.userAgent || "";
    const browserName = ua.includes("Edg") ? "Microsoft Edge" : ua.includes("Firefox") ? "Firefox" : ua.includes("Chrome") ? "Google Chrome" : "Browser";
    const res = await fetch(`${BASE_URL}/security/sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({ action: "register", sessionId: sid, deviceName: `${browserName} (${navigator.platform || "Web"})` })
    });
    if (!res.ok) return null;
    return await res.json();
}

export async function getSessions() {
    const token = localStorage.getItem("id_token") || "";
    const sid = getBrowserSessionId();
    const res = await fetch(`${BASE_URL}/security/sessions?sessionId=${encodeURIComponent(sid)}`, {
        headers: { "Authorization": `Bearer ${token}` }
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.sessions || [];
}

export async function signOutAll() {
    const accessToken = localStorage.getItem("access_token") || "";
    const res = await fetch(`${BASE_URL}/security/sessions`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${accessToken}`
        },
        body: JSON.stringify({ action: "signOutAll" })
    });
    localStorage.clear();
    return await res.json();
}

export async function getLoginHistory() {
    const token = localStorage.getItem("id_token") || "";
    const res = await fetch(`${BASE_URL}/security/login-history`, {
        headers: { "Authorization": `Bearer ${token}` }
    });
    if (!res.ok) return [];
    const data = await res.json();
    return data.history || [];
}

export async function exportAccountData() {
    const token = localStorage.getItem("id_token") || "";
    const res = await fetch(`${BASE_URL}/security/account`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ action: "exportData" })
    });
    if (!res.ok) throw new Error("Data export failed");
    return await res.json();
}

export async function deleteAccount() {
    const token = localStorage.getItem("id_token") || "";
    const res = await fetch(`${BASE_URL}/security/account`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ action: "deleteAccount" })
    });
    return await res.json();
}

export function renderQRCodeHTML(qrUrl) {
    const apiQr = `https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(qrUrl)}`;
    return `<div style="text-align:center; padding:12px; background:white; border-radius:8px; display:inline-block;">
        <img src="${apiQr}" alt="2FA QR Code" width="180" height="180" style="display:block; margin:0 auto;"/>
    </div>`;
}
