"""
account_lambda.py - Handles POST /auth/account
- {action:"exportData"}: exports all user data (notes + subscription) as JSON
- {action:"deleteAccount"}: schedules account deletion (disables user in Cognito, records intent)
"""

import json
import base64
import os
from datetime import datetime, timezone, timedelta
import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

cognito = boto3.client("cognito-idp", region_name="eu-north-1")
dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")

USER_POOL_ID = os.environ.get("COGNITO_USER_POOL_ID", "eu-north-1_x35ZWJnUh")
NOTES_TABLE = "user_notes"
SUBSCRIPTIONS_TABLE = "MindspaceSubscriptions"
DATA_EXPORTS_TABLE = "MindspaceDataExports"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


def get_user_id_and_email(event):
    """Extract userId (sub) and email from the Cognito JWT Authorization header."""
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
    user_id = payload["sub"]
    email = payload.get("email", payload.get("cognito:username", user_id))
    return user_id, email


def lambda_handler(event, context):
    # Handle CORS preflight
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    if event.get("httpMethod") != "POST":
        return {
            "statusCode": 405,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": "Method not allowed"}),
        }

    try:
        user_id, email = get_user_id_and_email(event)
    except (ValueError, KeyError) as e:
        return {
            "statusCode": 401,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": f"Unauthorized: {str(e)}"}),
        }

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {
            "statusCode": 400,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": "Invalid JSON body"}),
        }

    action = body.get("action")
    now_iso = datetime.now(timezone.utc).isoformat()

    try:
        # ── action: "exportData" ─────────────────────────────────────────────
        if action == "exportData":
            notes_table = dynamodb.Table(NOTES_TABLE)
            subs_table = dynamodb.Table(SUBSCRIPTIONS_TABLE)
            exports_table = dynamodb.Table(DATA_EXPORTS_TABLE)

            # Fetch all user notes
            notes_resp = notes_table.query(
                KeyConditionExpression=Key("userId").eq(user_id)
            )
            notes = notes_resp.get("Items", [])

            # Fetch subscription
            sub_resp = subs_table.get_item(Key={"userId": user_id})
            subscription = sub_resp.get("Item", {})

            export_data = {
                "user": {"userId": user_id, "email": email},
                "notes": notes,
                "subscription": subscription,
                "exportedAt": now_iso,
            }

            # Record export request
            exports_table.put_item(Item={
                "userId": user_id,
                "status": "ready",
                "requestedAt": now_iso,
                "recordCount": len(notes),
            })

            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps(export_data, default=str),
            }

        # ── action: "deleteAccount" ──────────────────────────────────────────
        elif action == "deleteAccount":
            scheduled_at = (datetime.now(timezone.utc) + timedelta(days=30)).isoformat()
            exports_table = dynamodb.Table(DATA_EXPORTS_TABLE)

            # Record deletion intent with 30-day grace period
            exports_table.put_item(Item={
                "userId": user_id,
                "status": "deleteRequested",
                "requestedAt": now_iso,
                "scheduledAt": scheduled_at,
                "email": email,
            })

            # Disable the user in Cognito (soft-disable, not permanent delete)
            cognito.admin_disable_user(
                UserPoolId=USER_POOL_ID,
                Username=email,
            )

            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps({
                    "message": "Account deletion scheduled. You have 30 days to cancel.",
                    "scheduledAt": scheduled_at,
                }),
            }

        else:
            return {
                "statusCode": 400,
                "headers": CORS_HEADERS,
                "body": json.dumps({"error": f"Unknown action: {action}. Use 'exportData' or 'deleteAccount'"}),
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
