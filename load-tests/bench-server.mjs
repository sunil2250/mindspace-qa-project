import http from 'node:http';
import { URL } from 'node:url';

const PORT = Number(process.env.BENCH_PORT || 8001);
const processedIdempotencyKeys = new Map();
let orderSeq = 1000;

const ledgerSeed = Array.from({ length: 120 }, (_, i) => ({
    invoiceId: `INV-PP-${1000 + i}`,
    method: ['Card', 'UPI', 'NetBanking'][i % 3],
    amount: [299, 2499, 5999][i % 3],
    status: i % 10 === 0 ? 'Refunded' : 'Paid',
    createdAt: new Date(Date.now() - i * 60_000).toISOString(),
}));

function sendJson(res, status, payload) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let raw = '';
        req.on('data', chunk => { raw += chunk; });
        req.on('end', () => {
            if (!raw) return resolve({});
            try { resolve(JSON.parse(raw)); } catch (err) { reject(err); }
        });
        req.on('error', reject);
    });
}

export function createBenchServer() {
    return http.createServer(async (req, res) => {
        const url = new URL(req.url || '/', `http://127.0.0.1:${PORT}`);
        const path = url.pathname;

        // Simulate realistic lightweight async I/O latency (3-15ms)
        await new Promise(r => setTimeout(r, 3 + Math.floor(Math.random() * 12)));

        if (path === '/api/health' && req.method === 'GET') {
            return sendJson(res, 200, { status: 'ok', service: 'patriot-pay-mindspace-bench' });
        }

        if (path === '/api/checkout/order' && req.method === 'POST') {
            try {
                const body = await readJsonBody(req);
                const amount = Number(body.amount) || 29900;
                const orderId = `order_pp_${++orderSeq}`;
                return sendJson(res, 201, { orderId, amount, currency: 'INR' });
            } catch {
                return sendJson(res, 400, { error: 'Invalid JSON payload' });
            }
        }

        if (path === '/api/checkout/verify' && req.method === 'POST') {
            const key = req.headers['idempotency-key'];
            if (!key || typeof key !== 'string') {
                return sendJson(res, 400, { error: 'Missing Idempotency-Key header' });
            }
            if (processedIdempotencyKeys.has(key)) {
                return sendJson(res, 200, {
                    verified: true,
                    deduplicated: true,
                    receiptId: processedIdempotencyKeys.get(key),
                });
            }
            const receiptId = `rcpt_${Date.now()}_${orderSeq}`;
            processedIdempotencyKeys.set(key, receiptId);
            return sendJson(res, 200, { verified: true, deduplicated: false, receiptId });
        }

        if (path === '/api/ledger' && req.method === 'GET') {
            const page = Math.max(1, Number(url.searchParams.get('page') || 1));
            const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 10)));
            const start = (page - 1) * limit;
            return sendJson(res, 200, {
                page,
                limit,
                total: ledgerSeed.length,
                items: ledgerSeed.slice(start, start + limit),
            });
        }

        if (path === '/api/search' && req.method === 'GET') {
            const q = (url.searchParams.get('q') || '').toLowerCase();
            const hits = ledgerSeed.filter(r => r.invoiceId.toLowerCase().includes(q) || r.method.toLowerCase().includes(q));
            return sendJson(res, 200, { query: q, count: hits.length, results: hits.slice(0, 10) });
        }

        return sendJson(res, 404, { error: `Unknown route: ${req.method} ${path}` });
    });
}

if (process.argv[1] && process.argv[1].endsWith('bench-server.mjs')) {
    const server = createBenchServer();
    server.listen(PORT, '127.0.0.1', () => {
        console.log(`Benchmark API listening at http://127.0.0.1:${PORT}`);
    });
}
