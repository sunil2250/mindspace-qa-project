/**
 * billing-module.js
 * Mindspace Billing, Wallet & Payments Module
 *
 * Provides API helpers for:
 *  - Wallet balance / top-up via Razorpay
 *  - Subscription management (upgrade / downgrade / cancel)
 *  - Invoice history retrieval
 *  - Refund requests
 *  - GST invoice generation and PDF download
 *
 * Follows the same auth pattern as js/app.js:
 *  - Authorization token from localStorage.getItem("id_token")
 *  - fetch() with Bearer token header
 */

// ─── API Endpoints ───────────────────────────────────────────────────────────

const API_URLS = {
  wallet:       "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/billing/wallet",
  subscription: "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/billing/subscription",
  invoices:     "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/billing/invoices",
  refund:       "https://dpjd2ziz8b.execute-api.eu-north-1.amazonaws.com/dev/billing/refund",
};

// ─── Internal Helpers ─────────────────────────────────────────────────────────

/**
 * Returns standard fetch headers including the Cognito JWT from localStorage.
 * @returns {Object} headers object
 */
function _getAuthHeaders() {
  const token = localStorage.getItem("id_token") || "";
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}

/**
 * Performs a JSON fetch and throws on non-2xx responses.
 * @param {string} url - The endpoint URL
 * @param {RequestInit} [options] - Fetch options (method, body, etc.)
 * @returns {Promise<Object>} Parsed JSON response
 */
async function _apiFetch(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      ..._getAuthHeaders(),
      ...(options.headers || {}),
    },
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || `HTTP ${response.status}`);
  }
  return data;
}

// ─── Wallet Functions ─────────────────────────────────────────────────────────

/**
 * Fetches the current wallet balance for the authenticated user.
 *
 * @returns {Promise<number>} The wallet balance in INR
 * @example
 *   const balance = await fetchWalletBalance();
 *   console.log(`Balance: ₹${balance}`);
 */
async function fetchWalletBalance() {
  const data = await _apiFetch(API_URLS.wallet);
  return data.balance;
}

/**
 * Initiates a wallet top-up via Razorpay.
 * Opens the Razorpay payment modal; on success, calls the confirm endpoint
 * to credit the wallet and create an invoice.
 *
 * Requires the Razorpay JS SDK to be loaded in the page:
 *   <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
 *
 * @param {number} amount - Amount in INR to add to the wallet (e.g. 500)
 * @returns {Promise<Object>} Confirmation result with { success, invoiceId, amount }
 */
async function topUpWallet(amount) {
  if (!amount || amount <= 0) {
    throw new Error("Amount must be a positive number");
  }

  // Step 1: Create a Razorpay order on the backend
  const orderData = await _apiFetch(API_URLS.wallet, {
    method: "POST",
    body: JSON.stringify({ action: "topup", amount }),
  });

  // Step 2: Open Razorpay checkout modal
  return new Promise((resolve, reject) => {
    const options = {
      key: orderData.key_id,
      amount: orderData.amount * 100, // paise
      currency: orderData.currency || "INR",
      name: "Mindspace Software Pvt Ltd",
      description: "Wallet Top-Up",
      order_id: orderData.orderId,
      handler: async function (response) {
        try {
          // Step 3: Confirm payment on the backend
          const confirmData = await _apiFetch(API_URLS.wallet, {
            method: "POST",
            body: JSON.stringify({
              action: "confirm",
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_order_id:   response.razorpay_order_id,
              razorpay_signature:  response.razorpay_signature,
              amount,
            }),
          });
          resolve(confirmData);
        } catch (err) {
          reject(err);
        }
      },
      prefill: {
        name: "",
        email: "",
      },
      theme: { color: "#6366f1" },
      modal: {
        ondismiss: () => reject(new Error("Payment cancelled by user")),
      },
    };

    if (typeof Razorpay === "undefined") {
      reject(new Error("Razorpay SDK not loaded. Add <script src='https://checkout.razorpay.com/v1/checkout.js'></script>"));
      return;
    }

    const rzp = new Razorpay(options);
    rzp.on("payment.failed", (resp) => reject(new Error(resp.error.description)));
    rzp.open();
  });
}

// ─── Subscription Functions ───────────────────────────────────────────────────

/**
 * Fetches the current subscription details for the authenticated user.
 *
 * @returns {Promise<Object>} Subscription object:
 *   { plan, status, seats, renewsAt, cancelAt, trialEndsAt, pricePerSeat }
 * @example
 *   const sub = await fetchSubscription();
 *   console.log(sub.plan, sub.status);
 */
async function fetchSubscription() {
  return await _apiFetch(API_URLS.subscription);
}

/**
 * Changes the user's subscription plan (upgrade, downgrade, or cancel).
 *
 * @param {"upgrade"|"downgrade"|"cancel"} action - The action to perform
 * @param {string} [plan] - Target plan name (required for upgrade/downgrade)
 *   e.g. "free" | "starter" | "pro" | "enterprise"
 * @param {number} [seats=1] - Number of seats (for upgrade/downgrade)
 * @returns {Promise<Object>} Result object with { success, plan, status, renewsAt } or { success, status, cancelAt }
 * @example
 *   await changeSubscription("upgrade", "pro", 3);
 *   await changeSubscription("cancel");
 */
async function changeSubscription(action, plan, seats = 1) {
  const payload = { action };
  if (action !== "cancel") {
    if (!plan) throw new Error("plan is required for upgrade/downgrade");
    payload.plan = plan;
    payload.seats = seats;
  }
  return await _apiFetch(API_URLS.subscription, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ─── Invoice Functions ────────────────────────────────────────────────────────

/**
 * Fetches all invoices for the authenticated user, sorted by date descending.
 *
 * @returns {Promise<Array<Object>>} Array of invoice objects:
 *   [{ invoiceId, userId, amount, currency, gst, plan, status, createdAt, paymentId }]
 * @example
 *   const invoices = await fetchInvoices();
 *   invoices.forEach(inv => console.log(inv.invoiceId, inv.amount));
 */
async function fetchInvoices() {
  const data = await _apiFetch(API_URLS.invoices);
  return data.invoices || [];
}

// ─── Refund Functions ─────────────────────────────────────────────────────────

/**
 * Requests a refund for a specific invoice.
 *
 * @param {string} invoiceId - The invoice ID to refund (e.g. "INV-ABCDEF123456")
 * @param {string} [reason="Customer request"] - Reason for the refund
 * @returns {Promise<Object>} Result with { success, invoiceId, refundId, amount, status }
 * @example
 *   const result = await requestRefund("INV-ABCDEF123456", "Service not working");
 */
async function requestRefund(invoiceId, reason = "Customer request") {
  if (!invoiceId) throw new Error("invoiceId is required");
  return await _apiFetch(API_URLS.refund, {
    method: "POST",
    body: JSON.stringify({ invoiceId, reason }),
  });
}

// ─── GST Invoice Generation ───────────────────────────────────────────────────

/**
 * Generates a printable GST invoice HTML string for a given invoice.
 *
 * Uses:
 *  - Supplier: Mindspace Software Pvt Ltd
 *  - GSTIN: 29AAJCM1234L1ZX (placeholder — update with real GSTIN)
 *  - HSN/SAC Code: 998314 (Information technology consultancy services)
 *  - GST Rate: 18% (9% CGST + 9% SGST for intra-state, or 18% IGST for inter-state)
 *
 * @param {Object} invoice - Invoice object from fetchInvoices()
 * @param {string} invoice.invoiceId
 * @param {number} invoice.amount - Total amount paid (inclusive of GST)
 * @param {string} invoice.currency
 * @param {number} invoice.gst - GST amount
 * @param {string} invoice.plan
 * @param {string} invoice.status
 * @param {string} invoice.createdAt - ISO date string
 * @param {string} invoice.paymentId
 * @param {Object} [customerDetails] - Optional customer billing info
 * @param {string} [customerDetails.name]
 * @param {string} [customerDetails.email]
 * @param {string} [customerDetails.gstin]
 * @param {string} [customerDetails.address]
 * @returns {string} Full HTML string for the GST invoice
 */
function generateGSTInvoiceHTML(invoice, customerDetails = {}) {
  const {
    invoiceId = "N/A",
    amount = 0,
    currency = "INR",
    gst = 0,
    plan = "Subscription",
    status = "paid",
    createdAt = new Date().toISOString(),
    paymentId = "",
  } = invoice;

  const { name = "Customer", email = "", gstin = "", address = "" } = customerDetails;

  const baseAmount = (amount - gst).toFixed(2);
  const gstAmount  = parseFloat(gst).toFixed(2);
  const totalAmount = parseFloat(amount).toFixed(2);
  const cgst = (gst / 2).toFixed(2);
  const sgst = (gst / 2).toFixed(2);

  const invoiceDate = new Date(createdAt).toLocaleDateString("en-IN", {
    day: "2-digit", month: "long", year: "numeric",
  });

  const currencySymbol = currency === "INR" ? "₹" : currency;
  const statusBadge = status === "paid"
    ? `<span style="background:#d1fae5;color:#065f46;padding:3px 10px;border-radius:12px;font-size:12px;font-weight:600;">PAID</span>`
    : `<span style="background:#fee2e2;color:#991b1b;padding:3px 10px;border-radius:12px;font-size:12px;font-weight:600;">REFUNDED</span>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>GST Invoice ${invoiceId} - Mindspace</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 13px; color: #1f2937; background: #fff; }
    .page { max-width: 800px; margin: 0 auto; padding: 40px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 32px; border-bottom: 3px solid #6366f1; padding-bottom: 20px; }
    .logo { font-size: 24px; font-weight: 700; color: #6366f1; letter-spacing: -0.5px; }
    .logo span { color: #1f2937; }
    .supplier-info { font-size: 11px; color: #6b7280; margin-top: 4px; }
    .invoice-meta { text-align: right; }
    .invoice-meta h1 { font-size: 20px; font-weight: 700; color: #1f2937; }
    .invoice-meta .inv-num { font-size: 14px; font-weight: 600; color: #6366f1; margin-top: 2px; }
    .invoice-meta .inv-date { font-size: 12px; color: #6b7280; margin-top: 4px; }
    .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin-bottom: 28px; }
    .party-box { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; }
    .party-box h3 { font-size: 10px; font-weight: 600; color: #9ca3af; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px; }
    .party-box p { font-size: 13px; line-height: 1.6; }
    .party-box .company-name { font-weight: 600; font-size: 14px; }
    .party-box .gstin { font-size: 11px; color: #6b7280; margin-top: 4px; font-family: monospace; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
    thead tr { background: #6366f1; color: white; }
    thead th { padding: 10px 14px; text-align: left; font-size: 12px; font-weight: 600; }
    tbody tr { border-bottom: 1px solid #e5e7eb; }
    tbody td { padding: 12px 14px; font-size: 13px; }
    tbody tr:last-child { border-bottom: none; }
    .text-right { text-align: right; }
    .totals-section { display: flex; justify-content: flex-end; margin-bottom: 28px; }
    .totals-box { width: 300px; }
    .totals-row { display: flex; justify-content: space-between; padding: 6px 0; font-size: 13px; border-bottom: 1px solid #f3f4f6; }
    .totals-row.total { font-weight: 700; font-size: 15px; border-top: 2px solid #6366f1; border-bottom: none; padding-top: 10px; color: #6366f1; }
    .payment-info { background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 14px 18px; margin-bottom: 24px; font-size: 12px; }
    .payment-info strong { color: #1d4ed8; }
    .footer { border-top: 1px solid #e5e7eb; padding-top: 20px; text-align: center; font-size: 11px; color: #9ca3af; line-height: 1.6; }
    .hsn-note { font-size: 11px; color: #6b7280; margin-bottom: 16px; }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .page { padding: 20px; }
    }
  </style>
</head>
<body>
  <div class="page">
    <!-- Header -->
    <div class="header">
      <div>
        <div class="logo">Mind<span>space</span></div>
        <div class="supplier-info">
          Mindspace Software Pvt Ltd<br />
          12, Tech Park, Koramangala, Bengaluru - 560034<br />
          Karnataka, India<br />
          GSTIN: 29AAJCM1234L1ZX &nbsp;|&nbsp; CIN: U72900KA2022PTC165432<br />
          support@mindspace.app
        </div>
      </div>
      <div class="invoice-meta">
        <h1>TAX INVOICE</h1>
        <div class="inv-num">${invoiceId}</div>
        <div class="inv-date">${invoiceDate}</div>
        <div style="margin-top:8px;">${statusBadge}</div>
      </div>
    </div>

    <!-- Bill To / Bill From -->
    <div class="parties">
      <div class="party-box">
        <h3>Supplier (From)</h3>
        <p class="company-name">Mindspace Software Pvt Ltd</p>
        <p>12, Tech Park, Koramangala<br />Bengaluru - 560034, Karnataka<br />India</p>
        <p class="gstin">GSTIN: 29AAJCM1234L1ZX</p>
      </div>
      <div class="party-box">
        <h3>Recipient (Bill To)</h3>
        <p class="company-name">${name}</p>
        ${email ? `<p>${email}</p>` : ""}
        ${address ? `<p>${address}</p>` : ""}
        ${gstin ? `<p class="gstin">GSTIN: ${gstin}</p>` : `<p class="gstin">Unregistered Customer (B2C)</p>`}
      </div>
    </div>

    <!-- Line Items -->
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>Description of Service</th>
          <th>HSN/SAC</th>
          <th class="text-right">Rate</th>
          <th class="text-right">GST</th>
          <th class="text-right">Amount</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td>
            Mindspace ${plan.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())} Plan<br />
            <span style="font-size:11px;color:#6b7280;">Information Technology Service — Software Subscription</span>
          </td>
          <td>998314</td>
          <td class="text-right">${currencySymbol}${parseFloat(baseAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
          <td class="text-right">18%</td>
          <td class="text-right">${currencySymbol}${parseFloat(totalAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
        </tr>
      </tbody>
    </table>

    <!-- HSN Note -->
    <p class="hsn-note">
      HSN/SAC 998314 — Information technology (IT) consulting and support services<br />
      Place of Supply: Karnataka (State Code: 29) — CGST @ 9% + SGST @ 9% applied
    </p>

    <!-- Totals -->
    <div class="totals-section">
      <div class="totals-box">
        <div class="totals-row">
          <span>Taxable Amount</span>
          <span>${currencySymbol}${parseFloat(baseAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
        </div>
        <div class="totals-row">
          <span>CGST @ 9%</span>
          <span>${currencySymbol}${parseFloat(cgst).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
        </div>
        <div class="totals-row">
          <span>SGST @ 9%</span>
          <span>${currencySymbol}${parseFloat(sgst).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
        </div>
        <div class="totals-row total">
          <span>Total (INR)</span>
          <span>${currencySymbol}${parseFloat(totalAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</span>
        </div>
      </div>
    </div>

    <!-- Payment Info -->
    <div class="payment-info">
      <strong>Payment Details</strong><br />
      Payment ID: <code>${paymentId || "N/A"}</code> &nbsp;|&nbsp;
      Invoice ID: <code>${invoiceId}</code> &nbsp;|&nbsp;
      Status: <strong>${status.toUpperCase()}</strong>
    </div>

    <!-- Footer -->
    <div class="footer">
      <p>This is a computer-generated invoice and does not require a physical signature.</p>
      <p>For support, contact support@mindspace.app | www.mindspace.app</p>
      <p style="margin-top:4px;">© ${new Date().getFullYear()} Mindspace Software Pvt Ltd. All rights reserved.</p>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Opens the GST invoice in a new browser tab and triggers the print dialog,
 * allowing the user to save it as a PDF.
 *
 * @param {Object} invoice - Invoice object (same shape as generateGSTInvoiceHTML)
 * @param {Object} [customerDetails] - Optional customer billing details
 * @returns {void}
 * @example
 *   downloadInvoicePDF(invoice, { name: "Acme Corp", gstin: "29AABCT1234L1ZX" });
 */
function downloadInvoicePDF(invoice, customerDetails = {}) {
  const html = generateGSTInvoiceHTML(invoice, customerDetails);
  const printWindow = window.open("", "_blank", "width=900,height=700");
  if (!printWindow) {
    alert("Please allow pop-ups to download the invoice PDF.");
    return;
  }
  printWindow.document.write(html);
  printWindow.document.close();
  // Wait for content to render before printing
  printWindow.onload = function () {
    printWindow.focus();
    printWindow.print();
  };
}

// ─── Exports ──────────────────────────────────────────────────────────────────

export {
  API_URLS,
  fetchWalletBalance,
  topUpWallet,
  fetchSubscription,
  changeSubscription,
  fetchInvoices,
  requestRefund,
  generateGSTInvoiceHTML,
  downloadInvoicePDF,
};
