"""
risk_lambda.py - Real-Time Fraud & Velocity Risk Engine
Handles POST /fintech/risk/evaluate and GET/POST /fintech/risk
Table: MindspaceRiskEvents (userId PK [S], eventId RANGE [S])
"""

import base64
import json
import time
import uuid
from datetime import datetime, timezone
from decimal import Decimal
import boto3
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
RISK_TABLE = "MindspaceRiskEvents"

CORS_HEADERS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Api-Key",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Content-Type": "application/json",
}


class DecimalEncoder(json.JSONEncoder):
    def default(self, obj):
        if isinstance(obj, Decimal):
            return int(obj) if obj % 1 == 0 else float(obj)
        return super().default(obj)


def respond(status_code, body):
    return {
        "statusCode": status_code,
        "headers": CORS_HEADERS,
        "body": json.dumps(body, cls=DecimalEncoder),
    }


def get_user_id(event):
    """Extract userId (sub) from the Cognito JWT Authorization header."""
    headers = event.get("headers") or {}
    auth_header = headers.get("Authorization") or headers.get("authorization") or ""
    if not auth_header.startswith("Bearer "):
        raise ValueError("Missing or invalid Authorization header")
    token = auth_header.split(" ", 1)[1].strip()
    parts = token.split(".")
    if len(parts) < 2:
        raise ValueError("Malformed JWT token")
    payload_b64 = parts[1]
    padded = payload_b64 + "=" * ((4 - len(payload_b64) % 4) % 4)
    payload = json.loads(base64.b64decode(padded).decode("utf-8"))
    sub = payload.get("sub")
    if not sub:
        raise ValueError("Missing sub claim in token")
    return sub


def evaluate_risk(existing_events, tx_payload):
    """Calculate fraud risk score (0-100) from velocity, amount, and rapid refunds."""
    now_ms = int(time.time() * 1000)
    five_min_ms = 5 * 60 * 1000
    ten_min_ms = 10 * 60 * 1000
    sixty_min_ms = 60 * 60 * 1000
    day_ms = 24 * 60 * 60 * 1000

    amount = float(tx_payload.get("amount", 0) or 0)
    tx_type = (tx_payload.get("txType") or tx_payload.get("transactionType") or "payment").lower()
    currency = (tx_payload.get("currency") or "INR").upper()
    device_id = str(tx_payload.get("deviceId") or "").strip()
    country = str(tx_payload.get("country") or "").strip().upper()

    tx_5m = 0
    tx_60m = 0
    refunds_24h = 0
    same_amt_10m = 0
    historical_amounts = []
    seen_devices = set()
    seen_countries = set()

    for ev in existing_events:
        ev_ms = int(ev.get("epochMs", 0) or 0)
        age_ms = now_ms - ev_ms
        ev_amt = float(ev.get("amount", 0) or 0)
        ev_type = str(ev.get("txType", "")).lower()

        if ev_amt > 0:
            historical_amounts.append(ev_amt)
        if ev.get("deviceId"):
            seen_devices.add(str(ev["deviceId"]))
        if ev.get("country"):
            seen_countries.add(str(ev["country"]).upper())

        if age_ms <= five_min_ms:
            tx_5m += 1
        if age_ms <= sixty_min_ms:
            tx_60m += 1
        if age_ms <= day_ms and ev_type == "refund":
            refunds_24h += 1
        if age_ms <= ten_min_ms and amount > 0 and abs(ev_amt - amount) < 0.01:
            same_amt_10m += 1

    score = 0
    factors = []

    # 1. Velocity signals
    if tx_5m >= 5:
        score += 35
        factors.append({"rule": "HIGH_VELOCITY_5M", "points": 35, "detail": f"{tx_5m} transactions in last 5 minutes"})
    elif tx_5m >= 3:
        score += 20
        factors.append({"rule": "ELEVATED_VELOCITY_5M", "points": 20, "detail": f"{tx_5m} transactions in last 5 minutes"})

    if tx_60m >= 10:
        score += 15
        factors.append({"rule": "HOURLY_BURST_VELOCITY", "points": 15, "detail": f"{tx_60m} transactions in last 60 minutes"})

    # 2. Amount & anomaly signals
    if amount >= 100000:
        score += 35
        factors.append({"rule": "VERY_HIGH_AMOUNT", "points": 35, "detail": f"Amount {currency} {amount:,.2f} exceeds 100,000 threshold"})
    elif amount >= 50000:
        score += 22
        factors.append({"rule": "HIGH_AMOUNT", "points": 22, "detail": f"Amount {currency} {amount:,.2f} exceeds 50,000 threshold"})
    elif amount >= 15000:
        score += 10
        factors.append({"rule": "MEDIUM_AMOUNT", "points": 10, "detail": f"Amount {currency} {amount:,.2f} exceeds 15,000 threshold"})

    if len(historical_amounts) >= 2:
        avg_amt = sum(historical_amounts) / len(historical_amounts)
        if avg_amt > 0 and amount > avg_amt * 3.0 and amount >= 5000:
            score += 15
            factors.append({
                "rule": "AMOUNT_SPIKE_VS_BASELINE",
                "points": 15,
                "detail": f"Amount is {amount / avg_amt:.1f}x user baseline ({avg_amt:,.2f})",
            })

    # 3. Rapid refund signals
    if tx_type == "refund":
        if refunds_24h >= 2:
            score += 35
            factors.append({"rule": "RAPID_REFUND_ABUSE", "points": 35, "detail": f"{refunds_24h + 1} refund attempts within 24 hours"})
        elif refunds_24h >= 1:
            score += 20
            factors.append({"rule": "REPEATED_REFUND_24H", "points": 20, "detail": "Multiple refunds within 24 hours"})
        if amount >= 10000:
            score += 12
            factors.append({"rule": "HIGH_VALUE_REFUND", "points": 12, "detail": f"High-value refund of {currency} {amount:,.2f}"})
    elif refunds_24h >= 3:
        score += 15
        factors.append({"rule": "PRIOR_RAPID_REFUNDS", "points": 15, "detail": f"{refunds_24h} refunds recorded in last 24 hours"})

    # 4. Duplicate structuring & device/geo mismatch
    if same_amt_10m >= 2:
        score += 18
        factors.append({"rule": "REPEATED_IDENTICAL_AMOUNT", "points": 18, "detail": f"{same_amt_10m + 1} identical-amount attempts in 10 minutes"})

    if device_id and seen_devices and device_id not in seen_devices:
        score += 10
        factors.append({"rule": "NEW_DEVICE_FINGERPRINT", "points": 10, "detail": f"Unrecognized device {device_id}"})

    if country and seen_countries and country not in seen_countries:
        score += 12
        factors.append({"rule": "GEO_VELOCITY_CHANGE", "points": 12, "detail": f"New country {country} differs from prior history"})

    risk_score = min(100, max(0, int(score)))
    if risk_score >= 75:
        risk_level = "CRITICAL"
        decision = "BLOCK"
        flagged = True
    elif risk_score >= 50:
        risk_level = "HIGH"
        decision = "FLAG_REVIEW"
        flagged = True
    elif risk_score >= 25:
        risk_level = "MEDIUM"
        decision = "CHALLENGE_MFA"
        flagged = False
    else:
        risk_level = "LOW"
        decision = "APPROVE"
        flagged = False

    return {
        "riskScore": risk_score,
        "riskLevel": risk_level,
        "decision": decision,
        "flagged": flagged,
        "factors": factors,
        "velocity": {
            "last5Min": tx_5m + 1,
            "last60Min": tx_60m + 1,
            "refunds24h": refunds_24h + (1 if tx_type == "refund" else 0),
        },
        "nowMs": now_ms,
    }


def lambda_handler(event, context):
    if event.get("httpMethod") == "OPTIONS":
        return respond(200, {})

    try:
        user_id = get_user_id(event)
    except Exception as e:
        return respond(401, {"error": f"Unauthorized: {str(e)}"})

    method = event.get("httpMethod", "POST")
    table = dynamodb.Table(RISK_TABLE)

    try:
        if method == "GET":
            resp = table.query(
                KeyConditionExpression=Key("userId").eq(user_id),
                ScanIndexForward=False,
                Limit=50,
            )
            events = resp.get("Items", [])
            flagged_count = sum(1 for e in events if e.get("flagged"))
            blocked_count = sum(1 for e in events if e.get("decision") == "BLOCK")
            avg_score = round(sum(float(e.get("riskScore", 0)) for e in events) / len(events), 1) if events else 0.0
            return respond(
                200,
                {
                    "userId": user_id,
                    "events": events,
                    "summary": {
                        "totalEvaluated": len(events),
                        "flaggedCount": flagged_count,
                        "blockedCount": blocked_count,
                        "avgRiskScore": avg_score,
                    },
                },
            )

        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            amount = body.get("amount")
            if amount is None or float(amount) < 0:
                return respond(400, {"error": "amount must be a non-negative number"})

            # Fetch recent history for velocity/anomaly calculation
            hist_resp = table.query(
                KeyConditionExpression=Key("userId").eq(user_id),
                ScanIndexForward=False,
                Limit=100,
            )
            existing_events = hist_resp.get("Items", [])

            result = evaluate_risk(existing_events, body)
            now_ms = result["nowMs"]
            event_id = f"EVT-{now_ms}-{uuid.uuid4().hex[:6].upper()}"
            now_iso = datetime.now(timezone.utc).isoformat()
            tx_type = (body.get("txType") or body.get("transactionType") or "payment").lower()
            currency = (body.get("currency") or "INR").upper()

            item = {
                "userId": user_id,
                "eventId": event_id,
                "epochMs": now_ms,
                "amount": Decimal(str(round(float(amount), 2))),
                "currency": currency,
                "txType": tx_type,
                "riskScore": result["riskScore"],
                "riskLevel": result["riskLevel"],
                "decision": result["decision"],
                "flagged": result["flagged"],
                "factors": result["factors"],
                "velocity": result["velocity"],
                "deviceId": str(body.get("deviceId") or ""),
                "country": str(body.get("country") or ""),
                "recipientId": str(body.get("recipientId") or ""),
                "createdAt": now_iso,
            }
            table.put_item(Item=item)

            return respond(
                200,
                {
                    "success": True,
                    "eventId": event_id,
                    "userId": user_id,
                    "riskScore": result["riskScore"],
                    "riskLevel": result["riskLevel"],
                    "decision": result["decision"],
                    "flagged": result["flagged"],
                    "factors": result["factors"],
                    "velocity": result["velocity"],
                    "evaluatedAt": now_iso,
                },
            )

        else:
            return respond(405, {"error": "Method not allowed"})

    except Exception as e:
        return respond(500, {"error": str(e)})
