"""
change_password_lambda.py - Handles POST /auth/change-password
- Requires Authorization Bearer (access_token)
- Body {oldPassword, newPassword}: calls cognito.change_password with AccessToken
"""

import json
import base64
import os
import boto3
from botocore.exceptions import ClientError

cognito = boto3.client("cognito-idp", region_name="eu-north-1")
CLIENT_ID = os.environ.get("COGNITO_CLIENT_ID", "")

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
        access_token = get_access_token(event)
    except ValueError as e:
        return {
            "statusCode": 401,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": str(e)}),
        }

    try:
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {
            "statusCode": 400,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": "Invalid JSON body"}),
        }

    old_password = body.get("oldPassword", "")
    new_password = body.get("newPassword", "")

    if not old_password or not new_password:
        return {
            "statusCode": 400,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": "oldPassword and newPassword are required"}),
        }

    try:
        cognito.change_password(
            AccessToken=access_token,
            PreviousPassword=old_password,
            ProposedPassword=new_password,
        )
        return {
            "statusCode": 200,
            "headers": CORS_HEADERS,
            "body": json.dumps({"message": "Password changed successfully"}),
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
