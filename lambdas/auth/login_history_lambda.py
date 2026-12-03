"""
login_history_lambda.py - Handles GET /auth/login-history
- GET: queries MindspaceLoginHistory by userId, returns last 50 events sorted desc
Also exposes write_login_event() for other lambdas to import and record events.
"""

import json
import base64
import uuid
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
LOGIN_HISTORY_TABLE = "MindspaceLoginHistory"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def get_user_id(event):
    """Extract userId (sub claim) from the Cognito JWT Authorization header."""
    auth_header = (
        event.get("headers", {}).get("Authorization", "")
        or event.get("headers", {}).get("authorization", "")
    )
    if not auth_header or not auth_header.startswith("Bearer "):
        raise ValueError("Missing or invalid Authorization header")
    token = auth_header.split(" ", 1)[1]
    payload_b64 = token.split(".")[1]
    padded = payload_b64 + "=" * (4 - len(payload_b64) % 4)
    payload = json.loads(base64.b64decode(padded).decode("utf-8"))
    return payload["sub"]


def write_login_event(user_id, action, success, ip_address="Unknown", user_agent="Unknown"):
    """
    Write a login/security event to MindspaceLoginHistory.
    Can be called by other lambdas to record events.
    """
    table = dynamodb.Table(LOGIN_HISTORY_TABLE)
    now_iso = datetime.now(timezone.utc).isoformat()
    table.put_item(Item={
        "userId": user_id,
        "eventId": str(uuid.uuid4()),
        "timestamp": now_iso,
        "ipAddress": ip_address,
        "userAgent": user_agent,
        "action": action,  # "login", "logout", "passwordChange", "signOutAll", "mfaSetup", etc.
        "success": success,
    })


def lambda_handler(event, context):
    # Handle CORS preflight
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    if event.get("httpMethod") != "GET":
        return {
            "statusCode": 405,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": "Method not allowed"}),
        }

    try:
        user_id = get_user_id(event)
    except ValueError as e:
        return {
            "statusCode": 401,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": f"Unauthorized: {str(e)}"}),
        }

    try:
        table = dynamodb.Table(LOGIN_HISTORY_TABLE)
        response = table.query(
            KeyConditionExpression=Key("userId").eq(user_id),
            ScanIndexForward=False,  # descending order (newest first)
            Limit=50,
        )
        items = response.get("Items", [])

        # Normalize bool fields (DynamoDB returns Decimal for numbers)
        events = []
        for item in items:
            events.append({
                "eventId": item.get("eventId", ""),
                "timestamp": item.get("timestamp", ""),
                "ipAddress": item.get("ipAddress", "Unknown"),
                "userAgent": item.get("userAgent", "Unknown"),
                "action": item.get("action", "login"),
                "success": bool(item.get("success", True)),
            })

        return {
            "statusCode": 200,
            "headers": CORS_HEADERS,
            "body": json.dumps({"events": events, "count": len(events)}),
        }

    except ClientError as e:
        error_code = e.response["Error"]["Code"]
        error_msg = e.response["Error"]["Message"]
        return {
            "statusCode": 500,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": error_msg, "code": error_code}),
        }
    except Exception as e:
        return {
            "statusCode": 500,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": str(e)}),
        }
