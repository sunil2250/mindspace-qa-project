"""
saved_searches_lambda.py - Handles GET/POST/DELETE /ai/saved-searches
Saved search presets and smart filters
"""

import json
import base64
import uuid
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
TABLE_NAME = "MindspaceSavedSearches"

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
    return payload["sub"]

def lambda_handler(event, context):
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    try:
        user_id = get_user_id(event)
    except Exception as e:
        return {"statusCode": 401, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}

    method = event.get("httpMethod")
    table = dynamodb.Table(TABLE_NAME)
    params = event.get("queryStringParameters") or {}

    try:
        if method == "GET":
            resp = table.query(KeyConditionExpression=Key("userId").eq(user_id))
            items = resp.get("Items", [])
            items.sort(key=lambda x: x.get("createdAt", ""), reverse=True)
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"searches": items})}

        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            name = (body.get("name") or "").strip()
            query = body.get("query", "")
            filters = body.get("filters", {})
            if not name:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "name is required"})}

            search_id = str(uuid.uuid4())
            item = {
                "userId": user_id,
                "searchId": search_id,
                "name": name,
                "query": query,
                "filters": filters,
                "createdAt": datetime.now(timezone.utc).isoformat()
            }
            table.put_item(Item=item)
            return {"statusCode": 201, "headers": CORS_HEADERS, "body": json.dumps({"message": "Search preset saved", "search": item})}

        elif method == "DELETE":
            search_id = params.get("searchId")
            if not search_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "searchId required"})}

            table.delete_item(Key={"userId": user_id, "searchId": search_id})
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"message": "Preset deleted"})}

        return {"statusCode": 405, "headers": CORS_HEADERS, "body": json.dumps({"error": "Method not allowed"})}

    except Exception as e:
        return {"statusCode": 500, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}
