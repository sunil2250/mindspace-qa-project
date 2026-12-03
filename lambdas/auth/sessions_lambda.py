"""
sessions_lambda.py - Handles GET/POST /auth/sessions
- GET: returns list of active sessions (current session + Cognito devices)
- POST {action:"signOutAll"}: calls global_sign_out to invalidate all tokens
"""

import json
import base64
import os
from datetime import datetime, timezone
import boto3
from botocore.exceptions import ClientError

cognito = boto3.client("cognito-idp", region_name="eu-north-1")
dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
USER_POOL_ID = os.environ.get("COGNITO_USER_POOL_ID", "eu-north-1_x35ZWJnUh")
LOGIN_HISTORY_TABLE = "MindspaceLoginHistory"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def get_access_token(event):
    """Extract the raw Bearer token to use as Cognito AccessToken."""
    auth_header = (
        event.get("headers", {}).get("Authorization", "")
        or event.get("headers", {}).get("authorization", "")
    )
    if not auth_header or not auth_header.startswith("Bearer "):
        raise ValueError("Missing or invalid Authorization header")
    return auth_header.split(" ", 1)[1]


def get_user_id_from_token(access_token):
    """Extract userId (sub) from JWT payload."""
    payload_b64 = access_token.split(".")[1]
    padded = payload_b64 + "=" * (4 - len(payload_b64) % 4)
    payload = json.loads(base64.b64decode(padded).decode("utf-8"))
    return payload.get("sub", payload.get("username", ""))


def get_username_from_token(access_token):
    """Extract cognito username from JWT payload."""
    payload_b64 = access_token.split(".")[1]
    padded = payload_b64 + "=" * (4 - len(payload_b64) % 4)
    payload = json.loads(base64.b64decode(padded).decode("utf-8"))
    return payload.get("username", payload.get("cognito:username", ""))


def get_user_agent(event):
    headers = event.get("headers", {}) or {}
    return headers.get("User-Agent", headers.get("user-agent", "Unknown"))


def get_ip_address(event):
    return (event.get("requestContext", {}) or {}).get("identity", {}).get("sourceIp", "Unknown")


def lambda_handler(event, context):
    # Handle CORS preflight
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    try:
        access_token = get_access_token(event)
    except ValueError as e:
        return {
            "statusCode": 401,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": str(e)}),
        }

    method = event.get("httpMethod", "GET")
    now_iso = datetime.now(timezone.utc).isoformat()

    try:
        # ── GET /auth/sessions – list active sessions ─────────────────────────
        if method == "GET":
            user_id = get_user_id_from_token(access_token)
            user_agent = get_user_agent(event)
            ip_address = get_ip_address(event)
            current_sid = (event.get("queryStringParameters") or {}).get("sessionId", "")

            sessions = []
            try:
                from boto3.dynamodb.conditions import Key
                table = dynamodb.Table(LOGIN_HISTORY_TABLE)
                resp = table.query(
                    KeyConditionExpression=Key("userId").eq(user_id) & Key("eventId").begins_with("SESSION#")
                )
                for item in resp.get("Items", []):
                    if item.get("status") == "revoked":
                        continue
                    sid = item.get("eventId", "").replace("SESSION#", "")
                    sessions.append({
                        "deviceId": sid,
                        "deviceName": item.get("deviceName", "Browser Session"),
                        "userAgent": item.get("userAgent", "Unknown"),
                        "ipAddress": item.get("ipAddress", ip_address),
                        "lastActive": item.get("lastActive", now_iso),
                        "isCurrent": bool(current_sid and sid == current_sid),
                    })
            except Exception:
                pass

            if not sessions:
                sessions.append({
                    "deviceId": current_sid or "current",
                    "deviceName": "Current Browser",
                    "userAgent": user_agent,
                    "ipAddress": ip_address,
                    "lastActive": now_iso,
                    "isCurrent": True,
                })

            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps({"sessions": sessions}),
            }

        # ── POST /auth/sessions ───────────────────────────────────────────────
        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            action = body.get("action")
            user_id = get_user_id_from_token(access_token)

            if action == "register":
                sid = body.get("sessionId") or "default"
                device_name = body.get("deviceName") or "Browser Session"
                table = dynamodb.Table(LOGIN_HISTORY_TABLE)
                table.put_item(Item={
                    "userId": user_id,
                    "eventId": f"SESSION#{sid}",
                    "deviceName": device_name,
                    "userAgent": get_user_agent(event),
                    "ipAddress": get_ip_address(event),
                    "lastActive": now_iso,
                    "status": "active",
                })
                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"registered": True, "sessionId": sid}),
                }

            if action == "signOutAll":
                cognito.global_sign_out(AccessToken=access_token)

                # Record the sign-out event in login history
                try:
                    user_id = get_user_id_from_token(access_token)
                    import uuid
                    table = dynamodb.Table(LOGIN_HISTORY_TABLE)
                    table.put_item(Item={
                        "userId": user_id,
                        "eventId": str(uuid.uuid4()),
                        "timestamp": now_iso,
                        "ipAddress": get_ip_address(event),
                        "userAgent": get_user_agent(event),
                        "action": "signOutAll",
                        "success": True,
                    })
                except Exception:
                    pass  # Don't fail the sign-out if history write fails

                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"message": "Signed out from all devices"}),
                }

            else:
                return {
                    "statusCode": 400,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"error": f"Unknown action: {action}. Use 'signOutAll'"}),
                }

        else:
            return {
                "statusCode": 405,
                "headers": CORS_HEADERS,
                "body": json.dumps({"error": "Method not allowed"}),
            }

    except ClientError as e:
        error_code = e.response["Error"]["Code"]
        error_msg = e.response["Error"]["Message"]
        return {
            "statusCode": 400,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": error_msg, "code": error_code}),
        }
    except Exception as e:
        return {
            "statusCode": 500,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": str(e)}),
        }
