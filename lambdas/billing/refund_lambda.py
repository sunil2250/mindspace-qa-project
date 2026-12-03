"""
refund_lambda.py - Handles POST /billing/refund
- Body: {invoiceId, reason}
- Looks up invoice in MindspaceInvoices, verifies ownership via JWT sub
- Calls Razorpay refund API
- Updates invoice status to "refunded" in DynamoDB
- Deducts from wallet balance if it was a wallet top-up
"""

import json
import base64
import hashlib
import hmac
from datetime import datetime, timezone
import urllib.request
import urllib.error
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
secrets_client = boto3.client("secretsmanager", region_name="eu-north-1")

INVOICES_TABLE = "MindspaceInvoices"
WALLET_TABLE = "MindspaceWallet"
RAZORPAY_SECRET_NAME = "mindspace/razorpay/test"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Content-Type": "application/json",
}


def get_user_id(event):
    """Extract userId (sub claim) from the Cognito JWT Authorization header."""
    auth_header = event.get("headers", {}).get("Authorization", "") or \
                  event.get("headers", {}).get("authorization", "")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise ValueError("Missing or invalid Authorization header")
    token = auth_header.split(" ", 1)[1]
    payload_b64 = token.split(".")[1]
    padded = payload_b64 + "=" * (4 - len(payload_b64) % 4)
    payload = json.loads(base64.b64decode(padded).decode("utf-8"))
    return payload["sub"]


def get_razorpay_secret():
    """Fetch Razorpay credentials from AWS Secrets Manager."""
    response = secrets_client.get_secret_value(SecretId=RAZORPAY_SECRET_NAME)
    secret = json.loads(response["SecretString"])
    return secret.get("key_id", ""), secret.get("key_secret", "")


def call_razorpay_refund(payment_id, amount_paise, key_id, key_secret):
    """Call Razorpay refund API for the given payment."""
    url = f"https://api.razorpay.com/v1/payments/{payment_id}/refund"
    payload = json.dumps({"amount": amount_paise}).encode("utf-8")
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
    try:
        with urllib.request.urlopen(req) as resp:
            return json.loads(resp.read().decode()), None
    except urllib.error.HTTPError as e:
        error_body = e.read().decode()
        return None, f"Razorpay error {e.code}: {error_body}"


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

    method = event.get("httpMethod", "POST")
    if method != "POST":
        return {
            "statusCode": 405,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": "Method not allowed"}),
        }

    try:
        body = json.loads(event.get("body") or "{}")
        invoice_id = body.get("invoiceId", "")
        reason = body.get("reason", "Customer request")

        if not invoice_id:
            return {
                "statusCode": 400,
                "headers": CORS_HEADERS,
                "body": json.dumps({"error": "invoiceId is required"}),
            }

        invoices_table = dynamodb.Table(INVOICES_TABLE)
        wallet_table = dynamodb.Table(WALLET_TABLE)

        # Look up invoice and verify it belongs to this user
        response = invoices_table.get_item(
            Key={"userId": user_id, "invoiceId": invoice_id}
        )
        invoice = response.get("Item")

        if not invoice:
            return {
                "statusCode": 404,
                "headers": CORS_HEADERS,
                "body": json.dumps({"error": "Invoice not found"}),
            }

        if invoice.get("userId") != user_id:
            return {
                "statusCode": 403,
                "headers": CORS_HEADERS,
                "body": json.dumps({"error": "Forbidden: invoice does not belong to this user"}),
            }

        if invoice.get("status") == "refunded":
            return {
                "statusCode": 400,
                "headers": CORS_HEADERS,
                "body": json.dumps({"error": "Invoice has already been refunded"}),
            }

        payment_id = invoice.get("paymentId", "")
        amount = int(float(invoice.get("amount", 0)))
        plan = invoice.get("plan", "")

        # Call Razorpay refund API
        key_id, key_secret = get_razorpay_secret()
        refund_result, refund_error = call_razorpay_refund(
            payment_id, amount * 100, key_id, key_secret
        )

        if refund_error:
            return {
                "statusCode": 502,
                "headers": CORS_HEADERS,
                "body": json.dumps({"error": f"Refund failed: {refund_error}"}),
            }

        now_iso = datetime.now(timezone.utc).isoformat()

        # Update invoice status to "refunded"
        invoices_table.update_item(
            Key={"userId": user_id, "invoiceId": invoice_id},
            UpdateExpression=(
                "SET #status = :status, refundedAt = :refundedAt, "
                "refundReason = :reason, refundId = :refundId"
            ),
            ExpressionAttributeNames={"#status": "status"},
            ExpressionAttributeValues={
                ":status": "refunded",
                ":refundedAt": now_iso,
                ":reason": reason,
                ":refundId": refund_result.get("id", ""),
            },
        )

        # Deduct from wallet balance if this was a wallet top-up
        if plan == "wallet_topup":
            wallet_table.update_item(
                Key={"userId": user_id},
                UpdateExpression="SET balance = if_not_exists(balance, :zero) - :amt",
                ExpressionAttributeValues={":zero": 0, ":amt": amount},
            )

        return {
            "statusCode": 200,
            "headers": CORS_HEADERS,
            "body": json.dumps({
                "success": True,
                "invoiceId": invoice_id,
                "refundId": refund_result.get("id", ""),
                "amount": amount,
                "status": "refunded",
            }),
        }

    except Exception as e:
        return {
            "statusCode": 500,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": str(e)}),
        }
