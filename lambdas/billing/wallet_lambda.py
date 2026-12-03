"""
wallet_lambda.py - Handles GET/POST /billing/wallet
- GET: returns wallet balance for the authenticated user
- POST {action: "topup", amount}: creates Razorpay order for wallet top-up
- POST {action: "confirm", ...}: verifies HMAC and credits wallet, creates invoice
"""

import json
import base64
import hashlib
import hmac
import uuid
from datetime import datetime, timezone
from decimal import Decimal
import boto3
import urllib.request
import urllib.error

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
secrets_client = boto3.client("secretsmanager", region_name="eu-north-1")

WALLET_TABLE = "MindspaceWallet"
INVOICES_TABLE = "MindspaceInvoices"
RAZORPAY_SECRET_NAME = "mindspace/razorpay/test"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def get_user_id(event):
    """Extract userId (sub claim) from the Cognito JWT Authorization header."""
    auth_header = event.get("headers", {}).get("Authorization", "") or \
                  event.get("headers", {}).get("authorization", "")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise ValueError("Missing or invalid Authorization header")
    token = auth_header.split(" ", 1)[1]
    # JWT is header.payload.signature — decode the middle part
    payload_b64 = token.split(".")[1]
    # Fix base64 padding
    padded = payload_b64 + "=" * (4 - len(payload_b64) % 4)
    payload = json.loads(base64.b64decode(padded).decode("utf-8"))
    return payload["sub"]


def get_razorpay_secret():
    """Fetch Razorpay secret key and key_id from AWS Secrets Manager."""
    response = secrets_client.get_secret_value(SecretId=RAZORPAY_SECRET_NAME)
    secret = json.loads(response["SecretString"])
    return secret.get("key_id", ""), secret.get("key_secret", "")


def create_razorpay_order(amount_paise, receipt, key_id, key_secret):
    """Create a Razorpay order via their REST API."""
    url = "https://api.razorpay.com/v1/orders"
    payload = json.dumps({
        "amount": amount_paise,
        "currency": "INR",
        "receipt": receipt,
        "notes": {"purpose": "wallet_topup"},
    }).encode("utf-8")
    credentials = base64.b64encode(f"{key_id}:{key_secret}".encode()).decode()
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Basic {credentials}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode())


def verify_razorpay_signature(order_id, payment_id, signature, key_secret):
    """Verify Razorpay HMAC-SHA256 signature."""
    message = f"{order_id}|{payment_id}"
    expected = hmac.new(
        key_secret.encode(), message.encode(), hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature)


def lambda_handler(event, context):
    # Handle CORS preflight
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    try:
        user_id = get_user_id(event)
    except Exception as e:
        return {
            "statusCode": 401,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": f"Unauthorized: {str(e)}"}),
        }

    method = event.get("httpMethod", "GET")
    wallet_table = dynamodb.Table(WALLET_TABLE)
    invoices_table = dynamodb.Table(INVOICES_TABLE)

    try:
        # ── GET /billing/wallet ──────────────────────────────────────────────
        if method == "GET":
            response = wallet_table.get_item(Key={"userId": user_id})
            item = response.get("Item", {})
            balance = float(item.get("balance", 0))
            currency = item.get("currency", "INR")
            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps({"balance": balance, "currency": currency}),
            }

        # ── POST /billing/wallet ─────────────────────────────────────────────
        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            action = body.get("action")

            # Action: topup — create Razorpay order
            if action == "topup":
                amount = int(body.get("amount", 0))
                if amount <= 0:
                    return {
                        "statusCode": 400,
                        "headers": CORS_HEADERS,
                        "body": json.dumps({"error": "Amount must be positive"}),
                    }
                key_id, key_secret = get_razorpay_secret()
                receipt = f"wallet_{user_id}_{uuid.uuid4().hex[:8]}"
                order = create_razorpay_order(amount * 100, receipt, key_id, key_secret)
                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({
                        "orderId": order["id"],
                        "amount": amount,
                        "currency": "INR",
                        "key_id": key_id,
                    }),
                }

            # Action: confirm — verify signature, credit wallet, create invoice
            elif action == "confirm":
                payment_id = body.get("razorpay_payment_id", "")
                order_id = body.get("razorpay_order_id", "")
                signature = body.get("razorpay_signature", "")
                amount = int(body.get("amount", 0))

                _, key_secret = get_razorpay_secret()
                if not verify_razorpay_signature(order_id, payment_id, signature, key_secret):
                    return {
                        "statusCode": 400,
                        "headers": CORS_HEADERS,
                        "body": json.dumps({"error": "Invalid payment signature"}),
                    }

                # Credit wallet balance
                dec_amount = Decimal(str(amount))
                wallet_table.update_item(
                    Key={"userId": user_id},
                    UpdateExpression="SET balance = if_not_exists(balance, :zero) + :amt, currency = :cur",
                    ExpressionAttributeValues={":zero": Decimal("0"), ":amt": dec_amount, ":cur": "INR"},
                )

                # Create invoice record
                invoice_id = f"INV-{uuid.uuid4().hex[:12].upper()}"
                gst_amount = Decimal(str(round(amount * 0.18, 2)))
                now_iso = datetime.now(timezone.utc).isoformat()
                invoices_table.put_item(Item={
                    "userId": user_id,
                    "invoiceId": invoice_id,
                    "amount": dec_amount,
                    "currency": "INR",
                    "gst": gst_amount,
                    "plan": "wallet_topup",
                    "status": "paid",
                    "createdAt": now_iso,
                    "paymentId": payment_id,
                    "orderId": order_id,
                })

                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({
                        "success": True,
                        "invoiceId": invoice_id,
                        "amount": amount,
                    }),
                }

            else:
                return {
                    "statusCode": 400,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"error": f"Unknown action: {action}"}),
                }

        else:
            return {
                "statusCode": 405,
                "headers": CORS_HEADERS,
                "body": json.dumps({"error": "Method not allowed"}),
            }

    except Exception as e:
        return {
            "statusCode": 500,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": str(e)}),
        }
