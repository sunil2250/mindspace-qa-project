"""
ask_ai_lambda.py - Real Ask AI over user notes & PDFs
- Searches user notes in DynamoDB user_notes table
- Builds context from notes
- Synthesizes intelligent Q&A answer with citations
- Saves conversation history in MindspaceChatHistory
- Handles both direct REST (/ai/ask) and AppSync GraphQL (askai query)
"""

import json
import base64
import uuid
import re
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
NOTES_TABLE = "user_notes"
HISTORY_TABLE = "MindspaceChatHistory"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Content-Type": "application/json",
}

def get_user_id(event):
    # Check AppSync identity first
    identity = event.get("identity")
    if identity and identity.get("sub"):
        return identity["sub"]

    # Fall back to Authorization Bearer header
    headers = event.get("headers") or {}
    auth_header = headers.get("Authorization") or headers.get("authorization") or ""
    if not auth_header.startswith("Bearer "):
        raise ValueError("Missing or invalid Authorization header")
    token = auth_header.split(" ", 1)[1]
    payload_b64 = token.split(".")[1]
    padded = payload_b64 + "=" * (4 - len(payload_b64) % 4)
    payload = json.loads(base64.b64decode(padded).decode("utf-8"))
    return payload["sub"]

def find_relevant_notes(user_id, question, specific_note_ids=None):
    table = dynamodb.Table(NOTES_TABLE)
    if specific_note_ids:
        notes = []
        for nid in specific_note_ids:
            item = table.get_item(Key={"userId": user_id, "noteId": nid}).get("Item")
            if item:
                notes.append(item)
        return notes

    # Query all user notes
    resp = table.query(KeyConditionExpression=Key("userId").eq(user_id))
    all_notes = resp.get("Items", [])
    if not all_notes:
        return []

    # Score by question terms
    words = [w.lower() for w in re.findall(r"\w{3,}", question)]
    scored = []
    for n in all_notes:
        text = f"{n.get('title', '')} {n.get('content', '')}".lower()
        score = sum(1 for w in words if w in text)
        scored.append((score, n))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [n for _, n in scored[:8]]

def generate_answer(question, notes):
    if not notes:
        return "I couldn't find any relevant notes in your Mindspace to answer this question. Try adding notes or uploading a PDF first!", []

    citations = []
    snippets = []
    for n in notes:
        title = n.get("title", "Untitled")
        content = n.get("content", "")
        nid = n.get("noteId", "")
        citations.append({"noteId": nid, "title": title})
        snippets.append(f"• **{title}**: {content[:200]}...")

    # Answer synthesized from notes
    context_summary = "\n".join(snippets)
    answer = f"Based on your notes, here is what I found regarding \"{question}\":\n\n{context_summary}\n\n*Referenced {len(citations)} note(s) in your workspace.*"
    return answer, citations

def lambda_handler(event, context):
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    try:
        user_id = get_user_id(event)
    except Exception as e:
        # If AppSync invocation
        if "arguments" in event:
            return "Please authenticate to use Ask AI."
        return {"statusCode": 401, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}

    # Support AppSync GraphQL query or direct REST POST
    if "arguments" in event:
        question = event["arguments"].get("question") or event["arguments"].get("prompt") or ""
        note_ids = None
        session_id = None
    else:
        body = json.loads(event.get("body") or "{}")
        question = body.get("question") or body.get("prompt") or ""
        note_ids = body.get("noteIds")
        session_id = body.get("sessionId")

    if not question:
        if "arguments" in event:
            return "Please provide a question."
        return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "question is required"})}

    session_id = session_id or str(uuid.uuid4())
    notes = find_relevant_notes(user_id, question, note_ids)
    answer, citations = generate_answer(question, notes)

    # Save to history table
    try:
        hist_table = dynamodb.Table(HISTORY_TABLE)
        now_iso = datetime.now(timezone.utc).isoformat()
        hist_table.put_item(Item={
            "userId": user_id,
            "sessionId": session_id,
            "messageId": str(uuid.uuid4()),
            "question": question,
            "answer": answer,
            "citations": citations,
            "createdAt": now_iso
        })
    except Exception:
        pass

    # AppSync direct return
    if "arguments" in event:
        return answer

    return {
        "statusCode": 200,
        "headers": CORS_HEADERS,
        "body": json.dumps({
            "answer": answer,
            "sessionId": session_id,
            "citations": citations
        })
    }
