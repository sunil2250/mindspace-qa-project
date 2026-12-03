import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
    stages: [
        { duration: '15s', target: 20 },  // Ramp-up
        { duration: '30s', target: 50 },  // Steady load
        { duration: '15s', target: 150 }, // Spike test
        { duration: '15s', target: 0 },   // Ramp-down
    ],
    thresholds: {
        http_req_duration: ['p(95)<300', 'p(99)<600'],
        http_req_failed: ['rate<0.01'],
    },
};

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8001';

export default function () {
    const orderRes = http.post(
        `${BASE_URL}/api/checkout/order`,
        JSON.stringify({ amount: 29900 }),
        { headers: { 'Content-Type': 'application/json' } }
    );
    check(orderRes, { 'order created (201)': r => r.status === 201 });

    const verifyRes = http.post(
        `${BASE_URL}/api/checkout/verify`,
        JSON.stringify({ orderId: 'order_k6' }),
        {
            headers: {
                'Content-Type': 'application/json',
                'Idempotency-Key': `k6-${__VU}-${__ITER}`,
            },
        }
    );
    check(verifyRes, {
        'verify 200': r => r.status === 200,
        'verified true': r => r.json('verified') === true,
    });

    const ledgerRes = http.get(`${BASE_URL}/api/ledger?page=1&limit=10`);
    check(ledgerRes, { 'ledger 200': r => r.status === 200 });

    sleep(0.2);
}
