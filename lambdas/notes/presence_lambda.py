"""
presence_lambda.py - Handles GET/POST /notes-ext/presence
Real-time active note viewers presence
"""

import json
import base64
import time
from datetime import datetime, timezone
import boto3

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
TABLE_NAME = "MindspaceNotePresence"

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
    return payload["sub"], payload.get("name", "User"), payload.get("email", "")

def lambda_handler(event, context):
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    try:
        user_id, name, email = get_user_id(event)
    except Exception as e:
        return {"statusCode": 401, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}

    method = event.get("httpMethod")
    table = dynamodb.Table(TABLE_NAME)
    params = event.get("queryStringParameters") or {}
    now_ts = int(time.time())

    try:
        if method == "GET":
            note_id = params.get("noteId")
            if not note_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "noteId required"})}

            item = table.get_item(Key={"noteId": note_id}).get("Item") or {}
            viewers = item.get("viewers", [])
            # Keep only active in last 30 seconds
            active = [v for v in viewers if now_ts - v.get("lastSeen", 0) <= 30]
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"noteId": note_id, "activeViewers": active})}

        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            note_id = body.get("noteId")
            action = body.get("action", "join") # join, heartbeat, leave
            if not note_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "noteId required"})}

            item = table.get_item(Key={"noteId": note_id}).get("Item") or {"noteId": note_id, "viewers": []}
            viewers = [v for v in item.get("viewers", []) if now_ts - v.get("lastSeen", 0) <= 30 and v.get("userId") != user_id]

            if action in ["join", "heartbeat"]:
                viewers.append({
                    "userId": user_id,
                    "name": name,
                    "email": email,
                    "lastSeen": now_ts
                })

            table.put_item(Item={"noteId": note_id, "viewers": viewers})
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"activeViewers": viewers})}

        return {"statusCode": 405, "headers": CORS_HEADERS, "body": json.dumps({"error": "Method not allowed"})}

    except Exception as e:
        return {"statusCode": 500, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}
