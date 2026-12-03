"""
forgot_password_lambda.py - Handles POST /auth/forgot-password
- {action:"request", email}: sends OTP via Cognito forgot_password
- {action:"confirm", email, code, newPassword}: confirms reset via Cognito confirm_forgot_password
No auth token required (public endpoint).
"""

import json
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
        body = json.loads(event.get("body") or "{}")
    except json.JSONDecodeError:
        return {
            "statusCode": 400,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": "Invalid JSON body"}),
        }

    action = body.get("action")

    try:
        # ── action: "request" ────────────────────────────────────────────────
        if action == "request":
            email = body.get("email", "").strip()
            if not email:
                return {
                    "statusCode": 400,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"error": "email is required"}),
                }
            cognito.forgot_password(
                ClientId=CLIENT_ID,
                Username=email,
            )
            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps({"message": "OTP sent to your email"}),
            }

        # ── action: "confirm" ────────────────────────────────────────────────
        elif action == "confirm":
            email = body.get("email", "").strip()
            code = body.get("code", "").strip()
            new_password = body.get("newPassword", "")
            if not email or not code or not new_password:
                return {
                    "statusCode": 400,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"error": "email, code, and newPassword are required"}),
                }
            cognito.confirm_forgot_password(
                ClientId=CLIENT_ID,
                Username=email,
                ConfirmationCode=code,
                Password=new_password,
            )
            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps({"message": "Password reset successfully"}),
            }

        else:
            return {
                "statusCode": 400,
                "headers": CORS_HEADERS,
                "body": json.dumps({"error": f"Unknown action: {action}. Use 'request' or 'confirm'"}),
            }

    except ClientError as e:
        error_code = e.response["Error"]["Code"]
        error_msg = e.response["Error"]["Message"]
        status = 400
        if error_code in ("NotAuthorizedException", "UserNotFoundException"):
            # Return generic message for security
            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps({"message": "If this email exists, an OTP has been sent"}),
            }
        return {
            "statusCode": status,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": error_msg, "code": error_code}),
        }
    except Exception as e:
        return {
            "statusCode": 500,
            "headers": CORS_HEADERS,
            "body": json.dumps({"error": str(e)}),
        }
