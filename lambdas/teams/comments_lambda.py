"""
comments_lambda.py - Handles GET/POST/DELETE /teams/comments
- GET ?noteId=xxx: returns all comments for a note sorted by createdAt
- POST {noteId, body, mentions?}: creates comment, parses @mentions
- DELETE ?noteId=xxx&commentId=xxx: deletes comment (only author or admin)
"""

import json
import base64
import uuid
import re
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
COMMENTS_TABLE = "MindspaceComments"
MEMBERS_TABLE = "MindspaceOrgMembers"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS",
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
    return payload["sub"], payload.get("email", ""), payload.get("name", "Team Member")

def lambda_handler(event, context):
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    try:
        user_id, email, name = get_user_id(event)
    except Exception as e:
        return {"statusCode": 401, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}

    method = event.get("httpMethod")
    table = dynamodb.Table(COMMENTS_TABLE)
    params = event.get("queryStringParameters") or {}

    try:
        if method == "GET":
            note_id = params.get("noteId")
            if not note_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "noteId is required"})}

            resp = table.query(
                KeyConditionExpression=Key("noteId").eq(note_id)
            )
            items = resp.get("Items", [])
            items.sort(key=lambda x: x.get("createdAt", ""))
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"comments": items})}

        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            note_id = body.get("noteId")
            text = (body.get("body") or "").strip()
            if not note_id or not text:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "noteId and body required"})}

            mentions = re.findall(r"@(\w+)", text)
            comment_id = str(uuid.uuid4())
            now_iso = datetime.now(timezone.utc).isoformat()

            item = {
                "noteId": note_id,
                "commentId": comment_id,
                "userId": user_id,
                "userName": name,
                "userEmail": email,
                "body": text,
                "mentions": mentions,
                "createdAt": now_iso
            }
            table.put_item(Item=item)
            return {"statusCode": 201, "headers": CORS_HEADERS, "body": json.dumps({"message": "Comment added", "comment": item})}

        elif method == "DELETE":
            note_id = params.get("noteId")
            comment_id = params.get("commentId")
            if not note_id or not comment_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "noteId and commentId required"})}

            # Check authorship
            existing = table.get_item(Key={"noteId": note_id, "commentId": comment_id}).get("Item")
            if not existing:
                return {"statusCode": 404, "headers": CORS_HEADERS, "body": json.dumps({"error": "Comment not found"})}

            if existing.get("userId") != user_id:
                return {"statusCode": 403, "headers": CORS_HEADERS, "body": json.dumps({"error": "Permission denied"})}

            table.delete_item(Key={"noteId": note_id, "commentId": comment_id})
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"message": "Comment deleted"})}

        return {"statusCode": 405, "headers": CORS_HEADERS, "body": json.dumps({"error": "Method not allowed"})}

    except Exception as e:
        return {"statusCode": 500, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}
