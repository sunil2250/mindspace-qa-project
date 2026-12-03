"""
chat_history_lambda.py - Handles GET/DELETE /ai/chat-history
Multi-turn conversation sessions and search
"""

import json
import base64
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
HISTORY_TABLE = "MindspaceChatHistory"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "GET,DELETE,OPTIONS",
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
    table = dynamodb.Table(HISTORY_TABLE)
    params = event.get("queryStringParameters") or {}

    try:
        if method == "GET":
            session_id = params.get("sessionId")
            if session_id:
                # Get single session messages
                resp = table.query(
                    KeyConditionExpression=Key("userId").eq(user_id) & Key("sessionId").eq(session_id)
                )
                items = resp.get("Items", [])
                return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"messages": items})}
            else:
                # Query all sessions for this user
                resp = table.query(KeyConditionExpression=Key("userId").eq(user_id))
                items = resp.get("Items", [])
                # Group by session
                sessions = {}
                for m in items:
                    sid = m.get("sessionId")
                    if sid not in sessions:
                        sessions[sid] = {
                            "sessionId": sid,
                            "lastQuestion": m.get("question", ""),
                            "createdAt": m.get("createdAt", ""),
                            "messageCount": 0
                        }
                    sessions[sid]["messageCount"] += 1
                
                sorted_sessions = sorted(sessions.values(), key=lambda x: x.get("createdAt", ""), reverse=True)
                return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"sessions": sorted_sessions})}

        elif method == "DELETE":
            session_id = params.get("sessionId")
            if not session_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "sessionId required"})}

            table.delete_item(Key={"userId": user_id, "sessionId": session_id})
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"message": "Session deleted"})}

        return {"statusCode": 405, "headers": CORS_HEADERS, "body": json.dumps({"error": "Method not allowed"})}

    except Exception as e:
        return {"statusCode": 500, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}
