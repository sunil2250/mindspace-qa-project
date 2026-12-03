"""
pdf_annotations_lambda.py - Handles GET/POST/DELETE /notes-ext/annotations
Annotations, bookmarks, and highlights on PDF study notes
"""

import json
import base64
import uuid
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
TABLE_NAME = "MindspacePDFAnnotations"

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
            note_id = params.get("noteId")
            if not note_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "noteId required"})}

            resp = table.query(KeyConditionExpression=Key("noteId").eq(note_id))
            items = resp.get("Items", [])
            items.sort(key=lambda x: (x.get("page", 1), x.get("createdAt", "")))
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"annotations": items})}

        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            note_id = body.get("noteId")
            page_num = int(body.get("page", 1))
            ann_type = body.get("type", "highlight") # highlight, bookmark, comment
            text = (body.get("text") or "").strip()
            color = body.get("color", "#fef08a") # yellow highlight default
            position = body.get("position", {})

            if not note_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "noteId required"})}

            ann_id = str(uuid.uuid4())
            item = {
                "noteId": note_id,
                "annotationId": ann_id,
                "userId": user_id,
                "page": page_num,
                "type": ann_type,
                "text": text,
                "color": color,
                "position": position,
                "createdAt": datetime.now(timezone.utc).isoformat()
            }
            table.put_item(Item=item)
            return {"statusCode": 201, "headers": CORS_HEADERS, "body": json.dumps({"message": "Annotation saved", "annotation": item})}

        elif method == "DELETE":
            note_id = params.get("noteId")
            ann_id = params.get("annotationId")
            if not note_id or not ann_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "noteId and annotationId required"})}

            table.delete_item(Key={"noteId": note_id, "annotationId": ann_id})
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"message": "Annotation deleted"})}

        return {"statusCode": 405, "headers": CORS_HEADERS, "body": json.dumps({"error": "Method not allowed"})}

    except Exception as e:
        return {"statusCode": 500, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}
