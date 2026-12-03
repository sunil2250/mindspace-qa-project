"""
invoices_lambda.py - Handles GET /billing/invoices
- GET: returns all invoices for the authenticated user, sorted by date descending
Each invoice: {invoiceId, userId, amount, currency, gst, plan, status, createdAt, paymentId}
"""

import json
import base64
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
INVOICES_TABLE = "MindspaceInvoices"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,OPTIONS",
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


def decimal_to_float(obj):
    """Convert Decimal types from DynamoDB to float for JSON serialization."""
    from decimal import Decimal
    if isinstance(obj, Decimal):
        return float(obj)
    raise TypeError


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
    if method != "GET":
        return {
            "statusCode": 405,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": "Method not allowed"}),
        }

    try:
        table = dynamodb.Table(INVOICES_TABLE)
        # Query all invoices for this userId using the partition key
        response = table.query(
            KeyConditionExpression=Key("userId").eq(user_id)
        )
        items = response.get("Items", [])

        # Paginate through all results if necessary
        while "LastEvaluatedKey" in response:
            response = table.query(
                KeyConditionExpression=Key("userId").eq(user_id),
                ExclusiveStartKey=response["LastEvaluatedKey"],
            )
            items.extend(response.get("Items", []))

        # Sort by createdAt descending
        items.sort(key=lambda x: x.get("createdAt", ""), reverse=True)

        # Build clean invoice list
        invoices = []
        for item in items:
            invoices.append({
                "invoiceId": item.get("invoiceId", ""),
                "userId": item.get("userId", ""),
                "amount": float(item.get("amount", 0)),
                "currency": item.get("currency", "INR"),
                "gst": float(item.get("gst", 0)),
                "plan": item.get("plan", ""),
                "status": item.get("status", "paid"),
                "createdAt": item.get("createdAt", ""),
                "paymentId": item.get("paymentId", ""),
                "orderId": item.get("orderId", ""),
            })

        return {
            "statusCode": 200,
            "headers": CORS_HEADERS,
            "body": json.dumps({"invoices": invoices, "count": len(invoices)}),
        }

    except Exception as e:
        return {
            "statusCode": 500,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": str(e)}),
        }
