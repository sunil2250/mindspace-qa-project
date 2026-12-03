import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createBenchServer } from './bench-server.mjs';

const PROFILES = {
    smoke: { vus: 10, durationMs: 4000, p95SlaMs: 300, maxErrorPct: 1 },
    load: { vus: 50, durationMs: 6000, p95SlaMs: 300, maxErrorPct: 1 },
    spike: { vus: 150, durationMs: 5000, p95SlaMs: 500, maxErrorPct: 2 },
};

const argProfile = (process.argv.find(a => a.startsWith('--profile=')) || '--profile=smoke').split('=')[1];
const cfg = PROFILES[argProfile] || PROFILES.smoke;

function percentile(sorted, p) {
    if (!sorted.length) return 0;
    const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
    return Number(sorted[idx].toFixed(2));
}

async function runConcurrentIdempotencyCheck(baseUrl) {
    const sharedKey = `idem-race-${Date.now()}`;
    const responses = await Promise.all(
        Array.from({ length: 10 }, () =>
            fetch(`${baseUrl}/api/checkout/verify`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Idempotency-Key': sharedKey },
                body: JSON.stringify({ orderId: 'order_race_1' }),
            }).then(r => r.json())
        )
    );
    const freshCount = responses.filter(r => r.deduplicated === false).length;
    const dedupCount = responses.filter(r => r.deduplicated === true).length;
    return { passed: freshCount === 1 && dedupCount === 9, freshCount, dedupCount };
}

async function main() {
    const server = createBenchServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    const latencies = [];
    const statusCounts = {};
    const endpointCounts = {};
    let errors = 0;

    const idempotencyResult = await runConcurrentIdempotencyCheck(baseUrl);

    const endAt = performance.now() + cfg.durationMs;
    const startAt = performance.now();

    async function worker(vuId) {
        let iter = 0;
        while (performance.now() < endAt) {
            iter++;
            const pick = iter % 4;
            let url = `${baseUrl}/api/ledger?page=${(iter % 5) + 1}&limit=10`;
            let init = { method: 'GET' };
            let ep = 'GET /api/ledger';

            if (pick === 0) {
                ep = 'POST /api/checkout/order';
                url = `${baseUrl}/api/checkout/order`;
                init = {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ amount: 29900 }),
                };
            } else if (pick === 1) {
                ep = 'POST /api/checkout/verify';
                url = `${baseUrl}/api/checkout/verify`;
                init = {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Idempotency-Key': `vu-${vuId}-iter-${iter}`,
                    },
                    body: JSON.stringify({ orderId: `order_${vuId}_${iter}` }),
                };
            } else if (pick === 2) {
                ep = 'GET /api/search';
                url = `${baseUrl}/api/search?q=upi`;
            }

            const t0 = performance.now();
            try {
                const res = await fetch(url, init);
                await res.arrayBuffer();
                const dt = performance.now() - t0;
                latencies.push(dt);
                statusCounts[res.status] = (statusCounts[res.status] || 0) + 1;
                endpointCounts[ep] = (endpointCounts[ep] || 0) + 1;
                if (!res.ok) errors++;
            } catch {
                latencies.push(performance.now() - t0);
                statusCounts.NETWORK_ERR = (statusCounts.NETWORK_ERR || 0) + 1;
                errors++;
            }
        }
    }

    await Promise.all(Array.from({ length: cfg.vus }, (_, i) => worker(i + 1)));
    const elapsedSec = (performance.now() - startAt) / 1000;

    await new Promise(resolve => server.close(resolve));

    latencies.sort((a, b) => a - b);
    const total = latencies.length;
    const rps = Number((total / elapsedSec).toFixed(2));
    const errorRatePct = total ? Number(((errors / total) * 100).toFixed(2)) : 0;
    const avgMs = total ? Number((latencies.reduce((a, b) => a + b, 0) / total).toFixed(2)) : 0;
    const p50Ms = percentile(latencies, 50);
    const p95Ms = percentile(latencies, 95);
    const p99Ms = percentile(latencies, 99);
    const slaPassed = p95Ms <= cfg.p95SlaMs && errorRatePct <= cfg.maxErrorPct && idempotencyResult.passed;

    const summary = {
        profile: argProfile,
        vus: cfg.vus,
        durationSec: Number(elapsedSec.toFixed(2)),
        totalRequests: total,
        rps,
        errors,
        errorRatePct,
        latencyMs: { avg: avgMs, p50: p50Ms, p95: p95Ms, p99: p99Ms, max: Number((latencies[total - 1] || 0).toFixed(2)) },
        sla: { p95LimitMs: cfg.p95SlaMs, maxErrorPct: cfg.maxErrorPct, passed: slaPassed },
        idempotencyRaceCheck: idempotencyResult,
        statusCounts,
        endpointCounts,
        generatedAt: new Date().toISOString(),
    };

    fs.writeFileSync(path.join(process.cwd(), 'load-tests', 'load-report.json'), JSON.stringify(summary, null, 2));

    const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Patriot Pay / Mindspace Load Report</title>
<style>
body{font-family:Inter,system-ui,sans-serif;background:#f7f8fa;color:#172033;margin:32px}
.card{background:#fff;border:1px solid #e7eaf0;border-radius:12px;padding:20px;max-width:860px;margin:auto}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:16px 0}
.stat{background:#f9fbff;border:1px solid #e7eaf0;border-radius:8px;padding:12px}
.stat b{display:block;font-size:22px;margin-top:4px}
.pass{color:#147a4a;font-weight:700}.fail{color:#c43636;font-weight:700}
table{width:100%;border-collapse:collapse;margin-top:14px}td,th{padding:8px;border-bottom:1px solid #e7eaf0;text-align:left}
</style></head><body><div class="card">
<h1>Load &amp; Performance POC Report (${argProfile.toUpperCase()})</h1>
<p>Generated: ${summary.generatedAt} · VUs: ${cfg.vus} · Duration: ${summary.durationSec}s · SLA: <span class="${slaPassed ? 'pass' : 'fail'}">${slaPassed ? 'PASSED' : 'FAILED'}</span></p>
<div class="grid">
<div class="stat"><span>Total Requests</span><b>${total}</b></div>
<div class="stat"><span>Throughput (RPS)</span><b>${rps}</b></div>
<div class="stat"><span>p95 Latency</span><b>${p95Ms} ms</b></div>
<div class="stat"><span>p99 Latency</span><b>${p99Ms} ms</b></div>
<div class="stat"><span>Error Rate</span><b>${errorRatePct}%</b></div>
<div class="stat"><span>10x Race Idempotency</span><b class="${idempotencyResult.passed ? 'pass' : 'fail'}">${idempotencyResult.passed ? 'PASS (1/10)' : 'FAIL'}</b></div>
</div>
<h3>Endpoint Breakdown</h3><table><tr><th>Endpoint</th><th>Requests</th></tr>
${Object.entries(endpointCounts).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}
</table>
<h3>HTTP Status Distribution</h3><table><tr><th>Status</th><th>Count</th></tr>
${Object.entries(statusCounts).map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join('')}
</table></div></body></html>`;

    fs.writeFileSync(path.join(process.cwd(), 'load-tests', 'load-report.html'), html);
    console.log(JSON.stringify(summary, null, 2));
    if (!slaPassed) process.exit(1);
}

main().catch(err => {
    console.error(err);
    process.exit(1);
});
