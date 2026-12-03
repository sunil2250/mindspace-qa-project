"""
bulk_export_lambda.py - Handles GET/POST /notes-ext/bulk
Bulk export and bulk import of user notes
"""

import json
import base64
import uuid
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
NOTES_TABLE = "user_notes"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}

def get_user_id(event):
    headers = event.get("headers") or {}
    auth_header = headers.get("Authorization") or headers.get("authorization") or ""
    if not auth_header.startswith("Bearer "):
        raise ValueError("Missing or invalid Authorization header")
    token = auth_header.split(" ", 1)[1]
    payload_b64 = token.split(".")[1]
    padded = payload_b64 + "=" * (4 - len(payload_b64) % 4)
    payload = json.loads(base64.b64decode(padded).decode("utf-8"))
    return payload["sub"]

def lambda_handler(event, context):
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    try:
        user_id = get_user_id(event)
    except Exception as e:
        return {"statusCode": 401, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}

    method = event.get("httpMethod")
    table = dynamodb.Table(NOTES_TABLE)

    try:
        if method == "GET":
            # Export all user notes
            resp = table.query(KeyConditionExpression=Key("userId").eq(user_id))
            items = resp.get("Items", [])
            return {
                "statusCode": 200,
                "headers": CORS_HEADERS,
                "body": json.dumps({
                    "exportedAt": datetime.now(timezone.utc).isoformat(),
                    "userId": user_id,
                    "count": len(items),
                    "notes": items
                })
            }

        elif method == "POST":
            # Bulk import
            body = json.loads(event.get("body") or "{}")
            notes_to_import = body.get("notes", [])
            if not isinstance(notes_to_import, list):
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "notes array expected"})}

            imported_count = 0
            now_iso = datetime.now(timezone.utc).isoformat()
            with table.batch_writer() as batch:
                for n in notes_to_import:
                    note_id = n.get("noteId") or f"import-{uuid.uuid4()}"
                    batch.put_item(Item={
                        "userId": user_id,
                        "noteId": note_id,
                        "title": n.get("title", "Untitled Note"),
                        "content": n.get("content", ""),
                        "createdAt": n.get("createdAt", now_iso),
                        "updatedAt": now_iso
                    })
                    imported_count += 1

            return {
                "statusCode": 201,
                "headers": CORS_HEADERS,
                "body": json.dumps({
                    "message": f"Successfully imported {imported_count} notes",
                    "importedCount": imported_count
                })
            }

        return {"statusCode": 405, "headers": CORS_HEADERS, "body": json.dumps({"error": "Method not allowed"})}

    except Exception as e:
        return {"statusCode": 500, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}
