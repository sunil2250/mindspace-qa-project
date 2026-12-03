import fs from 'fs';
import path from 'path';

function stripAnsi(str = '') {
    return str.replace(/\x1b\[[0-9;]*m/g, '');
}

function escapeHtml(str = '') {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatDuration(ms) {
    if (ms < 1000) return `${ms}ms`;
    const s = (ms / 1000).toFixed(1);
    return `${s}s`;
}

function extractModuleName(filePath = '') {
    const normalized = filePath.replace(/\\/g, '/');
    const e2eMatch = normalized.match(/\/tests\/e2e\/([^/]+)\//);
    if (e2eMatch) return e2eMatch[1];
    const testsMatch = normalized.match(/\/tests\/([^/]+)\//);
    if (testsMatch) return testsMatch[1];
    return path.basename(normalized, path.extname(normalized)) || 'general';
}

export default class TeamReporter {
    constructor(options = {}) {
        this.outputFile = options.outputFile || path.join(process.cwd(), 'team-report', 'qa-summary.html');
        this.records = [];
        this.startTime = Date.now();
        this.baseURL = process.env.BASE_URL || 'http://localhost:8000';
    }

    onBegin(config) {
        this.startTime = Date.now();
        const cfgBase = config?.projects?.[0]?.use?.baseURL;
        if (cfgBase) this.baseURL = cfgBase;
    }

    onTestEnd(test, result) {
        const filePath = test.location?.file || '';
        const moduleName = extractModuleName(filePath);
        const describeTitle = test.parent?.title || path.basename(filePath);
        const title = test.title || '';
        const idMatch = title.match(/\b((?:TC|API|LIVE|SEC|PERF)-\d+)\b/i);
        const tcId = idMatch ? idMatch[1].toUpperCase() : '-';

        const screenshots = [];
        for (const att of result.attachments || []) {
            if (att.contentType === 'image/png') {
                let buf = att.body;
                if (!buf && att.path && fs.existsSync(att.path)) {
                    try {
                        buf = fs.readFileSync(att.path);
                    } catch {
                        buf = null;
                    }
                }
                if (buf) {
                    screenshots.push({
                        name: att.name || 'screenshot',
                        dataUri: `data:image/png;base64,${buf.toString('base64')}`,
                    });
                }
            }
        }

        this.records.push({
            tcId,
            title,
            moduleName,
            featureGroup: describeTitle,
            file: path.relative(process.cwd(), filePath).replace(/\\/g, '/'),
            status: result.status,
            durationMs: result.duration || 0,
            error: stripAnsi(result.error?.message || ''),
            screenshots,
        });
    }

    onEnd() {
        const totalDurationMs = Date.now() - this.startTime;
        const total = this.records.length;
        const passed = this.records.filter(r => r.status === 'passed').length;
        const failed = this.records.filter(r => r.status === 'failed' || r.status === 'timedOut' || r.status === 'interrupted').length;
        const skipped = this.records.filter(r => r.status === 'skipped').length;
        const passRate = total > 0 ? Math.round((passed / total) * 100) : 0;

        // Group by module -> featureGroup
        const modulesMap = new Map();
        for (const rec of this.records) {
            if (!modulesMap.has(rec.moduleName)) {
                modulesMap.set(rec.moduleName, { name: rec.moduleName, passed: 0, failed: 0, skipped: 0, groups: new Map() });
            }
            const mod = modulesMap.get(rec.moduleName);
            if (rec.status === 'passed') mod.passed++;
            else if (rec.status === 'skipped') mod.skipped++;
            else mod.failed++;

            if (!mod.groups.has(rec.featureGroup)) {
                mod.groups.set(rec.featureGroup, { name: rec.featureGroup, passed: 0, failed: 0, skipped: 0, items: [] });
            }
            const grp = mod.groups.get(rec.featureGroup);
            if (rec.status === 'passed') grp.passed++;
            else if (rec.status === 'skipped') grp.skipped++;
            else grp.failed++;
            grp.items.push(rec);
        }

        const moduleCardsHtml = Array.from(modulesMap.values()).map(mod => {
            const modTotal = mod.passed + mod.failed + mod.skipped;
            const badgeClass = mod.failed > 0 ? 'border-rose-300 bg-rose-50 text-rose-800' : 'border-emerald-300 bg-emerald-50 text-emerald-800';
            return `
            <button type="button" onclick="filterByModule('${escapeHtml(mod.name)}')"
                class="module-pill text-left rounded-xl border px-3.5 py-2.5 transition hover:shadow-sm ${badgeClass}" data-module="${escapeHtml(mod.name)}">
                <div class="text-xs font-bold uppercase tracking-wider">${escapeHtml(mod.name)}</div>
                <div class="text-sm font-semibold mt-0.5">${mod.passed}/${modTotal} passed${mod.failed ? ` · ${mod.failed} failed` : ''}</div>
            </button>`;
        }).join('\n');

        const sectionsHtml = Array.from(modulesMap.values()).map(mod => {
            const groupsHtml = Array.from(mod.groups.values()).map(grp => {
                const grpTotal = grp.passed + grp.failed + grp.skipped;
                const openAttr = grp.failed > 0 ? 'open' : '';
                const rowsHtml = grp.items.map(rec => {
                    const normStatus = rec.status === 'passed' ? 'passed' : rec.status === 'skipped' ? 'skipped' : 'failed';
                    const statusBadge = normStatus === 'passed'
                        ? '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">PASS</span>'
                        : normStatus === 'skipped'
                            ? '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">SKIP</span>'
                            : '<span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800">FAIL</span>';

                    const thumbsHtml = rec.screenshots.length
                        ? rec.screenshots.map(s => `
                            <button type="button" onclick="openLightbox(this.dataset.src, this.dataset.label)"
                                data-src="${s.dataUri}" data-label="${escapeHtml(`${rec.tcId} — ${s.name}`)}"
                                class="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 hover:border-indigo-400">
                                <img src="${s.dataUri}" alt="${escapeHtml(s.name)}" class="w-14 h-9 object-cover rounded" />
                            </button>`).join(' ')
                        : '<span class="text-xs text-slate-400">—</span>';

                    const errorHtml = rec.error
                        ? `<div class="mt-1 text-xs font-mono text-rose-700 bg-rose-50 border border-rose-200 rounded p-2 whitespace-pre-wrap">${escapeHtml(rec.error.slice(0, 500))}</div>`
                        : '';

                    return `
                    <tr class="test-row border-t border-slate-100 hover:bg-slate-50/70" data-status="${normStatus}" data-module="${escapeHtml(rec.moduleName)}" data-search="${escapeHtml(`${rec.tcId} ${rec.title} ${rec.moduleName} ${rec.featureGroup}`.toLowerCase())}">
                        <td class="py-2.5 px-3 font-mono text-xs font-bold text-slate-700 whitespace-nowrap">${escapeHtml(rec.tcId)}</td>
                        <td class="py-2.5 px-3 text-sm text-slate-800">
                            <div class="font-medium">${escapeHtml(rec.title)}</div>
                            <div class="text-xs text-slate-400 mt-0.5">${escapeHtml(rec.file)}</div>
                            ${errorHtml}
                        </td>
                        <td class="py-2.5 px-3 whitespace-nowrap">${statusBadge}</td>
                        <td class="py-2.5 px-3 font-mono text-xs text-slate-600 whitespace-nowrap">${formatDuration(rec.durationMs)}</td>
                        <td class="py-2.5 px-3">${thumbsHtml}</td>
                    </tr>`;
                }).join('\n');

                return `
                <details class="feature-group rounded-xl border border-slate-200 bg-white overflow-hidden" ${openAttr} data-module="${escapeHtml(mod.name)}">
                    <summary class="cursor-pointer select-none px-4 py-3 bg-slate-50 flex flex-wrap items-center justify-between gap-2 hover:bg-slate-100">
                        <div class="flex items-center gap-2">
                            <span class="font-semibold text-sm text-slate-800">${escapeHtml(grp.name)}</span>
                            <span class="text-xs px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-medium">${escapeHtml(mod.name)}</span>
                        </div>
                        <div class="text-xs font-semibold flex items-center gap-2">
                            <span class="text-emerald-700">${grp.passed} passed</span>
                            ${grp.failed ? `<span class="text-rose-700">${grp.failed} failed</span>` : ''}
                            ${grp.skipped ? `<span class="text-amber-700">${grp.skipped} skipped</span>` : ''}
                            <span class="text-slate-400">(${grpTotal} total)</span>
                        </div>
                    </summary>
                    <div class="overflow-x-auto">
                        <table class="w-full text-left border-collapse">
                            <thead>
                                <tr class="bg-white border-t border-slate-200 text-xs uppercase tracking-wider text-slate-500">
                                    <th class="py-2 px-3">ID</th>
                                    <th class="py-2 px-3">Test Scenario</th>
                                    <th class="py-2 px-3">Status</th>
                                    <th class="py-2 px-3">Time</th>
                                    <th class="py-2 px-3">Screenshots</th>
                                </tr>
                            </thead>
                            <tbody>${rowsHtml}</tbody>
                        </table>
                    </div>
                </details>`;
            }).join('\n');

            return `<div class="space-y-3 module-section" data-module="${escapeHtml(mod.name)}">${groupsHtml}</div>`;
        }).join('\n');

        const html = `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>QA Team Summary Report</title>
    <script src="https://cdn.tailwindcss.com"></script>
    <style>
        @media print {
            body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            .no-print { display: none !important; }
            details { display: block; }
        }
    </style>
</head>
<body class="bg-slate-50 text-slate-900 antialiased min-h-screen">
    <div class="max-w-6xl mx-auto p-5 space-y-5">
        <div class="rounded-2xl bg-white border border-slate-200 p-5 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
                <h1 class="text-2xl font-bold text-slate-900">QA Execution Summary Report</h1>
                <p class="text-sm text-slate-500 mt-1">
                    Generated ${escapeHtml(new Date().toLocaleString())} · Target: <code class="font-mono text-slate-700">${escapeHtml(this.baseURL)}</code> · Total Time: <strong>${formatDuration(totalDurationMs)}</strong>
                </p>
            </div>
            <button type="button" onclick="window.print()" class="no-print px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800">
                Save / Print PDF
            </button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div class="rounded-xl bg-white border border-slate-200 p-4">
                <div class="text-xs font-semibold text-slate-500 uppercase">Total Cases</div>
                <div class="text-2xl font-bold mt-1">${total}</div>
            </div>
            <div class="rounded-xl bg-emerald-50 border border-emerald-200 p-4">
                <div class="text-xs font-semibold text-emerald-700 uppercase">Passed</div>
                <div class="text-2xl font-bold text-emerald-800 mt-1">${passed}</div>
            </div>
            <div class="rounded-xl bg-rose-50 border border-rose-200 p-4">
                <div class="text-xs font-semibold text-rose-700 uppercase">Failed</div>
                <div class="text-2xl font-bold text-rose-800 mt-1">${failed}</div>
            </div>
            <div class="rounded-xl bg-amber-50 border border-amber-200 p-4">
                <div class="text-xs font-semibold text-amber-700 uppercase">Skipped</div>
                <div class="text-2xl font-bold text-amber-800 mt-1">${skipped}</div>
            </div>
            <div class="rounded-xl bg-indigo-50 border border-indigo-200 p-4">
                <div class="text-xs font-semibold text-indigo-700 uppercase">Pass Rate</div>
                <div class="text-2xl font-bold text-indigo-800 mt-1">${passRate}%</div>
            </div>
        </div>

        <div class="rounded-2xl bg-white border border-slate-200 p-4 space-y-3">
            <div class="text-xs font-bold uppercase tracking-wider text-slate-500">Modules (Click to Filter)</div>
            <div class="flex flex-wrap gap-2">
                <button type="button" onclick="filterByModule('all')" class="rounded-xl border border-slate-300 bg-slate-100 px-3.5 py-2.5 text-left hover:bg-slate-200">
                    <div class="text-xs font-bold uppercase tracking-wider text-slate-600">All Modules</div>
                    <div class="text-sm font-semibold text-slate-800 mt-0.5">${total} cases</div>
                </button>
                ${moduleCardsHtml}
            </div>
        </div>

        <div class="no-print rounded-2xl bg-white border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div class="flex flex-wrap items-center gap-2">
                <button type="button" onclick="setStatusFilter('all')" class="status-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white" data-filter="all">All</button>
                <button type="button" onclick="setStatusFilter('failed')" class="status-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700" data-filter="failed">Failed Only</button>
                <button type="button" onclick="setStatusFilter('passed')" class="status-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700" data-filter="passed">Passed</button>
                <button type="button" onclick="setStatusFilter('skipped')" class="status-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700" data-filter="skipped">Skipped</button>
            </div>
            <div class="flex flex-wrap items-center gap-2">
                <input id="searchBox" type="text" oninput="applyFilters()" placeholder="Search TC-NNN or scenario..." class="px-3 py-1.5 rounded-lg border border-slate-300 text-sm w-60" />
                <button type="button" onclick="toggleAll(true)" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-100">Expand All</button>
                <button type="button" onclick="toggleAll(false)" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-100">Collapse All</button>
            </div>
        </div>

        <div class="space-y-4">
            ${sectionsHtml}
        </div>
    </div>

    <div id="lightbox" class="fixed inset-0 bg-black/80 hidden items-center justify-center p-4 z-50" onclick="closeLightbox()">
        <div class="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] overflow-auto p-4 space-y-2" onclick="event.stopPropagation()">
            <div class="flex items-center justify-between">
                <div id="lightboxLabel" class="text-sm font-bold text-slate-800"></div>
                <button type="button" onclick="closeLightbox()" class="px-3 py-1 rounded-lg bg-slate-100 text-xs font-bold">Close</button>
            </div>
            <img id="lightboxImg" src="" alt="Screenshot" class="w-full rounded-lg border border-slate-200" />
        </div>
    </div>

    <script>
        let currentStatus = 'all';
        let currentModule = 'all';

        function setStatusFilter(status) {
            currentStatus = status;
            document.querySelectorAll('.status-btn').forEach(btn => {
                const active = btn.dataset.filter === status;
                btn.className = active
                    ? 'status-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white'
                    : 'status-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700';
            });
            applyFilters();
        }

        function filterByModule(mod) {
            currentModule = mod;
            applyFilters();
        }

        function toggleAll(open) {
            document.querySelectorAll('details.feature-group').forEach(d => {
                if (d.style.display !== 'none') d.open = open;
            });
        }

        function applyFilters() {
            const q = (document.getElementById('searchBox').value || '').trim().toLowerCase();
            document.querySelectorAll('details.feature-group').forEach(group => {
                const groupMod = group.dataset.module;
                const modMatch = currentModule === 'all' || groupMod === currentModule;
                let visibleRows = 0;
                group.querySelectorAll('tr.test-row').forEach(row => {
                    const statusMatch = currentStatus === 'all' || row.dataset.status === currentStatus;
                    const textMatch = !q || row.dataset.search.includes(q);
                    const show = modMatch && statusMatch && textMatch;
                    row.style.display = show ? '' : 'none';
                    if (show) visibleRows++;
                });
                group.style.display = visibleRows > 0 ? '' : 'none';
                if ((q || currentStatus === 'failed' || currentModule !== 'all') && visibleRows > 0) {
                    group.open = true;
                }
            });
        }

        function openLightbox(src, label) {
            document.getElementById('lightboxImg').src = src;
            document.getElementById('lightboxLabel').textContent = label;
            const lb = document.getElementById('lightbox');
            lb.classList.remove('hidden');
            lb.classList.add('flex');
        }

        function closeLightbox() {
            const lb = document.getElementById('lightbox');
            lb.classList.add('hidden');
            lb.classList.remove('flex');
        }
    </script>
</body>
</html>`;

        fs.mkdirSync(path.dirname(this.outputFile), { recursive: true });
        fs.writeFileSync(this.outputFile, html, 'utf8');
        console.log(`\nTeam Summary Report saved to: ${this.outputFile}\n`);
    }
}
