/**
 * workspace-module.js
 * Mindspace Workspace Metadata Frontend Module
 * Handles: Favorites, Pins, Tags, Trash, Collections, Versions, Reminders
 */

const BASE_URL = "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev";

function getAuthHeaders() {
  const token = localStorage.getItem("id_token");
  return {
    "Content-Type": "application/json",
    "Authorization": token ? `Bearer ${token}` : ""
  };
}

// ─── NOTE META (Favorites, Pins, Tags, Trash) ───────────────────────────────

/**
 * GET /workspace/meta
 * @param {string} [noteId] - optional; if omitted, returns all meta keyed by noteId
 * @returns {Promise<Object>}
 */
export async function fetchNoteMeta(noteId) {
  const url = noteId
    ? `${BASE_URL}/workspace/meta?noteId=${encodeURIComponent(noteId)}`
    : `${BASE_URL}/workspace/meta`;
  const resp = await fetch(url, { headers: getAuthHeaders() });
  if (!resp.ok) throw new Error(`fetchNoteMeta failed: ${resp.status}`);
  return resp.json();
}

/**
 * POST /workspace/meta
 * @param {string} noteId
 * @param {string} action - "favorite"|"pin"|"tag"|"trash"|"restore"|"setCollection"
 * @param {*} [value] - required for "tag" (array) and "setCollection" (string)
 * @returns {Promise<Object>}
 */
export async function setNoteMeta(noteId, action, value) {
  const body = { noteId, action };
  if (value !== undefined) body.value = value;
  const resp = await fetch(`${BASE_URL}/workspace/meta`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(body)
  });
  if (!resp.ok) throw new Error(`setNoteMeta failed: ${resp.status}`);
  return resp.json();
}

// ─── COLLECTIONS ────────────────────────────────────────────────────────────

/**
 * GET /workspace/collections
 * @returns {Promise<Array>} - array of {collectionId, name, noteIds[], createdAt}
 */
export async function fetchCollections() {
  const resp = await fetch(`${BASE_URL}/workspace/collections`, {
    headers: getAuthHeaders()
  });
  if (!resp.ok) throw new Error(`fetchCollections failed: ${resp.status}`);
  return resp.json();
}

/**
 * Create a new collection.
 * @param {string} name
 * @returns {Promise<Object>}
 */
export async function createCollection(name) {
  const resp = await fetch(`${BASE_URL}/workspace/collections`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ action: "create", name })
  });
  if (!resp.ok) throw new Error(`createCollection failed: ${resp.status}`);
  return resp.json();
}

/**
 * Add a note to a collection.
 * @param {string} collectionId
 * @param {string} noteId
 * @returns {Promise<Object>}
 */
export async function addNoteToCollection(collectionId, noteId) {
  const resp = await fetch(`${BASE_URL}/workspace/collections`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ action: "addNote", collectionId, noteId })
  });
  if (!resp.ok) throw new Error(`addNoteToCollection failed: ${resp.status}`);
  return resp.json();
}

/**
 * Remove a note from a collection.
 * @param {string} collectionId
 * @param {string} noteId
 * @returns {Promise<Object>}
 */
export async function removeNoteFromCollection(collectionId, noteId) {
  const resp = await fetch(`${BASE_URL}/workspace/collections`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ action: "removeNote", collectionId, noteId })
  });
  if (!resp.ok) throw new Error(`removeNoteFromCollection failed: ${resp.status}`);
  return resp.json();
}

/**
 * Delete a collection.
 * @param {string} collectionId
 * @returns {Promise<Object>}
 */
export async function deleteCollection(collectionId) {
  const resp = await fetch(`${BASE_URL}/workspace/collections`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ action: "delete", collectionId })
  });
  if (!resp.ok) throw new Error(`deleteCollection failed: ${resp.status}`);
  return resp.json();
}

// ─── NOTE VERSION HISTORY ───────────────────────────────────────────────────

/**
 * GET /workspace/versions?noteId=xxx
 * @param {string} noteId
 * @returns {Promise<Array>} - sorted by createdAt desc, max 20
 */
export async function fetchVersions(noteId) {
  const resp = await fetch(
    `${BASE_URL}/workspace/versions?noteId=${encodeURIComponent(noteId)}`,
    { headers: getAuthHeaders() }
  );
  if (!resp.ok) throw new Error(`fetchVersions failed: ${resp.status}`);
  return resp.json();
}

/**
 * Save a new version snapshot.
 * @param {string} noteId
 * @param {string} title
 * @param {string} content
 * @param {string} [label]
 * @returns {Promise<Object>}
 */
export async function saveVersion(noteId, title, content, label) {
  const body = { noteId, title, content };
  if (label !== undefined) body.label = label;
  const resp = await fetch(`${BASE_URL}/workspace/versions`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(body)
  });
  if (!resp.ok) throw new Error(`saveVersion failed: ${resp.status}`);
  return resp.json();
}

/**
 * Restore a previous version of a note.
 * @param {string} noteId
 * @param {string} versionId
 * @returns {Promise<Object>}
 */
export async function restoreVersion(noteId, versionId) {
  const resp = await fetch(`${BASE_URL}/workspace/versions`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ noteId, versionId, action: "restore" })
  });
  if (!resp.ok) throw new Error(`restoreVersion failed: ${resp.status}`);
  return resp.json();
}

// ─── REMINDERS ──────────────────────────────────────────────────────────────

/**
 * GET /workspace/reminders
 * @returns {Promise<Array>} - sorted by dueAt asc, overdue ones have isOverdue=true
 */
export async function fetchReminders() {
  const resp = await fetch(`${BASE_URL}/workspace/reminders`, {
    headers: getAuthHeaders()
  });
  if (!resp.ok) throw new Error(`fetchReminders failed: ${resp.status}`);
  return resp.json();
}

/**
 * Create a reminder.
 * @param {string} noteId
 * @param {string} noteTitle
 * @param {string} dueAt - ISO datetime string
 * @param {string} message
 * @returns {Promise<Object>}
 */
export async function createReminder(noteId, noteTitle, dueAt, message) {
  const resp = await fetch(`${BASE_URL}/workspace/reminders`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ noteId, noteTitle, dueAt, message })
  });
  if (!resp.ok) throw new Error(`createReminder failed: ${resp.status}`);
  return resp.json();
}

/**
 * Delete a reminder.
 * @param {string} reminderId
 * @returns {Promise<Object>}
 */
export async function deleteReminder(reminderId) {
  const resp = await fetch(
    `${BASE_URL}/workspace/reminders?reminderId=${encodeURIComponent(reminderId)}`,
    {
      method: "DELETE",
      headers: getAuthHeaders()
    }
  );
  if (!resp.ok) throw new Error(`deleteReminder failed: ${resp.status}`);
  return resp.json();
}

/**
 * Dismiss a reminder.
 * @param {string} reminderId
 * @returns {Promise<Object>}
 */
export async function dismissReminder(reminderId) {
  const resp = await fetch(`${BASE_URL}/workspace/reminders`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ reminderId, action: "dismiss" })
  });
  if (!resp.ok) throw new Error(`dismissReminder failed: ${resp.status}`);
  return resp.json();
}

// ─── UTILITY FUNCTIONS ──────────────────────────────────────────────────────

/**
 * Returns reminders due within the next 24 hours that are not dismissed.
 * @param {Array} reminders - array from fetchReminders()
 * @returns {Array}
 */
export function checkDueReminders(reminders) {
  const now = new Date();
  const in24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  return reminders.filter(r => {
    if (r.dismissed) return false;
    const due = new Date(r.dueAt);
    return due >= now && due <= in24h;
  });
}

/**
 * Returns an HTML string for a bell icon badge showing overdue reminder count.
 * @param {number} count
 * @returns {string}
 */
export function renderReminderBell(count) {
  if (!count || count === 0) {
    return `<span class="reminder-bell" title="No overdue reminders" aria-label="No overdue reminders">
  <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
       aria-hidden="true">
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
  </svg>
</span>`;
  }
  return `<span class="reminder-bell reminder-bell--active" title="${count} overdue reminder${count !== 1 ? 's' : ''}"
       aria-label="${count} overdue reminder${count !== 1 ? 's' : ''}">
  <svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none"
       stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
       aria-hidden="true">
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
    <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
  </svg>
  <span class="reminder-bell__badge">${count}</span>
</span>`;
}
