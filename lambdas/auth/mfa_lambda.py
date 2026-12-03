"""
mfa_lambda.py - Handles GET/POST /auth/mfa
- POST {action:"setup"}: associate software token (TOTP), returns secretCode + qrCodeUrl
- POST {action:"verify", code}: verify TOTP code and enable MFA preference
- POST {action:"disable"}: disable software token MFA preference
- GET: return current MFA status
"""

import json
import base64
import os
import boto3
from botocore.exceptions import ClientError

cognito = boto3.client("cognito-idp", region_name="eu-north-1")
USER_POOL_ID = os.environ.get("COGNITO_USER_POOL_ID", "eu-north-1_x35ZWJnUh")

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


def get_email_from_token(access_token):
    """Get the user's email via cognito.get_user."""
    try:
        user = cognito.get_user(AccessToken=access_token)
        for attr in user.get("UserAttributes", []):
            if attr["Name"] == "email":
                return attr["Value"]
        return user.get("Username", "user")
    except Exception:
        return "user"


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

    try:
        # ── GET /auth/mfa – return MFA status ────────────────────────────────
        if method == "GET":
            user = cognito.get_user(AccessToken=access_token)
            mfa_settings = user.get("UserMFASettingList", [])
            mfa_enabled = "SOFTWARE_TOKEN_MFA" in mfa_settings
            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps({"mfaEnabled": mfa_enabled}),
            }

        # ── POST /auth/mfa ────────────────────────────────────────────────────
        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            action = body.get("action")

            if action == "setup":
                response = cognito.associate_software_token(AccessToken=access_token)
                secret_code = response.get("SecretCode", "")
                email = get_email_from_token(access_token)
                qr_code_url = (
                    "otpauth://totp/Mindspace:"
                    + email
                    + "?secret="
                    + secret_code
                    + "&issuer=Mindspace"
                )
                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"secretCode": secret_code, "qrCodeUrl": qr_code_url}),
                }

            elif action == "verify":
                code = body.get("code", "").strip()
                if not code:
                    return {
                        "statusCode": 400,
                        "headers": CORS_HEADERS,
                        "body": json.dumps({"error": "code is required"}),
                    }
                cognito.verify_software_token(
                    AccessToken=access_token,
                    UserCode=code,
                    FriendlyDeviceName="Authenticator App",
                )
                cognito.set_user_mfa_preference(
                    AccessToken=access_token,
                    SoftwareTokenMfaSettings={"Enabled": True, "PreferredMfa": True},
                )
                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"message": "2FA enabled"}),
                }

            elif action == "disable":
                cognito.set_user_mfa_preference(
                    AccessToken=access_token,
                    SoftwareTokenMfaSettings={"Enabled": False, "PreferredMfa": False},
                )
                return {
                    "statusCode": 200,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"message": "2FA disabled"}),
                }

            else:
                return {
                    "statusCode": 400,
                    "headers": CORS_HEADERS,
                    "body": json.dumps({"error": f"Unknown action: {action}. Use 'setup', 'verify', or 'disable'"}),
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
