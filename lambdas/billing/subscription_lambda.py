"""
subscription_lambda.py - Handles GET/POST /billing/subscription
- GET: returns current subscription from MindspaceSubscriptions
- POST {action: "upgrade"|"downgrade"|"cancel", plan?, seats?}: updates subscription
"""

import json
import base64
from datetime import datetime, timedelta, timezone
import boto3

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
SUBSCRIPTIONS_TABLE = "MindspaceSubscriptions"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}

PLAN_PRICES = {
    "free": 0,
    "starter": 499,
    "pro": 999,
    "enterprise": 2999,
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
    table = dynamodb.Table(SUBSCRIPTIONS_TABLE)

    try:
        # ── GET /billing/subscription ────────────────────────────────────────
        if method == "GET":
            response = table.get_item(Key={"userId": user_id})
            item = response.get("Item", {})
            if not item:
                # Return default free subscription
                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({
                        "plan": "free",
                        "status": "active",
                        "seats": 1,
                        "renewsAt": None,
                        "cancelAt": None,
                        "trialEndsAt": None,
                    }),
                }
            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps({
                    "plan": item.get("plan", "free"),
                    "status": item.get("status", "active"),
                    "seats": int(item.get("seats", 1)),
                    "renewsAt": item.get("renewsAt"),
                    "cancelAt": item.get("cancelAt"),
                    "trialEndsAt": item.get("trialEndsAt"),
                    "pricePerSeat": PLAN_PRICES.get(item.get("plan", "free"), 0),
                }),
            }

        # ── POST /billing/subscription ───────────────────────────────────────
        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            action = body.get("action")
            renews_at = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
            now_iso = datetime.now(timezone.utc).isoformat()

            if action in ("upgrade", "downgrade"):
                new_plan = body.get("plan", "pro")
                seats = int(body.get("seats", 1))
                if new_plan not in PLAN_PRICES:
                    return {
                        "statusCode": 400,
                        "headers": CORS_HEADERS,
                        "body": json.dumps({"error": f"Unknown plan: {new_plan}"}),
                    }
                table.update_item(
                    Key={"userId": user_id},
                    UpdateExpression=(
                        "SET #plan = :plan, #status = :status, seats = :seats, "
                        "renewsAt = :renewsAt, cancelAt = :cancelAt, updatedAt = :updatedAt"
                    ),
                    ExpressionAttributeNames={"#plan": "plan", "#status": "status"},
                    ExpressionAttributeValues={
                        ":plan": new_plan,
                        ":status": "active",
                        ":seats": seats,
                        ":renewsAt": renews_at,
                        ":cancelAt": None,
                        ":updatedAt": now_iso,
                    },
                )
                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({
                        "success": True,
                        "plan": new_plan,
                        "status": "active",
                        "seats": seats,
                        "renewsAt": renews_at,
                    }),
                }

            elif action == "cancel":
                # Set cancelAt to end of current billing period (30 days)
                cancel_at = renews_at
                table.update_item(
                    Key={"userId": user_id},
                    UpdateExpression=(
                        "SET #status = :status, cancelAt = :cancelAt, updatedAt = :updatedAt"
                    ),
                    ExpressionAttributeNames={"#status": "status"},
                    ExpressionAttributeValues={
                        ":status": "canceled",
                        ":cancelAt": cancel_at,
                        ":updatedAt": now_iso,
                    },
                )
                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({
                        "success": True,
                        "status": "canceled",
                        "cancelAt": cancel_at,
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
