"""
approvals_lambda.py - Handles GET/POST /teams/approvals
Maker-Checker workflow for organizational sensitive actions (refunds, role changes, member removals)
- GET ?orgId=xxx: returns pending and historical approvals
- POST body {orgId, type, payload, description}: creates approval request
- POST body {requestId, orgId, action: "approve"|"reject", reason?}: resolves approval (Owner/Admin only)
"""

import json
import base64
import uuid
from datetime import datetime, timezone
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
APPROVALS_TABLE = "MindspaceApprovals"
MEMBERS_TABLE = "MindspaceOrgMembers"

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
    return payload["sub"], payload.get("email", ""), payload.get("name", "Team Member")

def get_member_role(org_id, user_id):
    table = dynamodb.Table(MEMBERS_TABLE)
    item = table.get_item(Key={"orgId": org_id, "userId": user_id}).get("Item")
    return item.get("role") if item else None

def lambda_handler(event, context):
    if event.get("httpMethod") == "OPTIONS":
        return {"statusCode": 200, "headers": CORS_HEADERS, "body": ""}

    try:
        user_id, email, name = get_user_id(event)
    except Exception as e:
        return {"statusCode": 401, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}

    method = event.get("httpMethod")
    table = dynamodb.Table(APPROVALS_TABLE)
    params = event.get("queryStringParameters") or {}

    try:
        if method == "GET":
            org_id = params.get("orgId")
            if not org_id:
                return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "orgId is required"})}

            resp = table.query(KeyConditionExpression=Key("orgId").eq(org_id))
            items = resp.get("Items", [])
            items.sort(key=lambda x: x.get("createdAt", ""), reverse=True)
            return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"approvals": items})}

        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            action = body.get("action")

            if action in ["approve", "reject"]:
                request_id = body.get("requestId")
                org_id = body.get("orgId")
                if not request_id or not org_id:
                    return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "requestId and orgId required"})}

                role = get_member_role(org_id, user_id)
                if role not in ["Owner", "Admin"]:
                    return {"statusCode": 403, "headers": CORS_HEADERS, "body": json.dumps({"error": "Only Owner or Admin can approve/reject"})}

                existing = table.get_item(Key={"orgId": org_id, "requestId": request_id}).get("Item")
                if not existing:
                    return {"statusCode": 404, "headers": CORS_HEADERS, "body": json.dumps({"error": "Approval request not found"})}

                # Maker-Checker rule: Maker cannot check own request
                if existing.get("requestedBy") == user_id:
                    return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "Maker-Checker violation: You cannot approve your own request"})}

                now_iso = datetime.now(timezone.utc).isoformat()
                table.update_item(
                    Key={"orgId": org_id, "requestId": request_id},
                    UpdateExpression="SET #status = :s, resolvedBy = :rb, resolvedByName = :rbn, resolvedAt = :ra, reason = :r",
                    ExpressionAttributeNames={"#status": "status"},
                    ExpressionAttributeValues={
                        ":s": "approved" if action == "approve" else "rejected",
                        ":rb": user_id,
                        ":rbn": name,
                        ":ra": now_iso,
                        ":r": body.get("reason", "")
                    }
                )
                return {"statusCode": 200, "headers": CORS_HEADERS, "body": json.dumps({"message": f"Request {action}d successfully"})}

            else:
                # Create request
                org_id = body.get("orgId")
                req_type = body.get("type", "general")
                payload = body.get("payload", {})
                description = body.get("description", "")
                if not org_id or not description:
                    return {"statusCode": 400, "headers": CORS_HEADERS, "body": json.dumps({"error": "orgId and description required"})}

                request_id = str(uuid.uuid4())
                now_iso = datetime.now(timezone.utc).isoformat()
                item = {
                    "orgId": org_id,
                    "requestId": request_id,
                    "type": req_type,
                    "payload": payload,
                    "description": description,
                    "requestedBy": user_id,
                    "requestedByName": name,
                    "requestedByEmail": email,
                    "status": "pending",
                    "createdAt": now_iso
                }
                table.put_item(Item=item)
                return {"statusCode": 201, "headers": CORS_HEADERS, "body": json.dumps({"message": "Approval request submitted", "approval": item})}

        return {"statusCode": 405, "headers": CORS_HEADERS, "body": json.dumps({"error": "Method not allowed"})}

    except Exception as e:
        return {"statusCode": 500, "headers": CORS_HEADERS, "body": json.dumps({"error": str(e)})}
