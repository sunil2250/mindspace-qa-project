"""
summarize_lambda.py - Handles POST /ai/summarize
Auto-summarize notes or PDFs and generate tags
"""

import json
import base64
import re
from collections import Counter
import boto3

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
NOTES_TABLE = "user_notes"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Content-Type": "application/json",
}

STOPWORDS = set(["the", "and", "for", "with", "that", "this", "from", "have", "were", "what", "which", "will", "your", "been", "there", "their", "into"])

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

    body = json.loads(event.get("body") or "{}")
    note_id = body.get("noteId")
    content = body.get("content", "")

    if not content and note_id:
        table = dynamodb.Table(NOTES_TABLE)
        item = table.get_item(Key={"userId": user_id, "noteId": note_id}).get("Item")
        if item:
            content = f"{item.get('title', '')}\n\n{item.get('content', '')}"

    if not content:
        return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "noteId or content required"})}

    # Generate summary: first 2-3 sentences
    sentences = re.split(r"(?<=[.!?])\s+", content.strip())
    summary = " ".join(sentences[:3]) if sentences else content[:300]
    if len(summary) > 400:
        summary = summary[:400] + "..."

    # Generate suggested tags
    words = [w.lower() for w in re.findall(r"\b[A-Za-z]{4,}\b", content) if w.lower() not in STOPWORDS]
    counts = Counter(words).most_common(5)
    suggested_tags = [w for w, _ in counts]

    return {
        "statusCode": 200,
        "headers": CORS_HEADERS,
        "body": json.dumps({
            "summary": summary,
            "suggestedTags": suggested_tags,
            "charCount": len(content),
            "wordCount": len(content.split())
        })
    }
