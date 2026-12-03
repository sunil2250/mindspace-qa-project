"""
ledger_lambda.py - Double-Entry Financial Ledger with Tamper-Proof SHA-256 Chain
Handles GET / POST /fintech/ledger
Table: MindspaceLedger (accountId PK [S], entrySeq RANGE [N])
"""

import base64
import hashlib
import json
import uuid
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
import boto3
from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

dynamodb = boto3.resource("dynamodb", region_name="eu-north-1")
LEDGER_TABLE = "MindspaceLedger"
GENESIS_HASH = "0" * 64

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


def format_amount(value):
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def compute_block_hash(
    account_id,
    entry_seq,
    transaction_id,
    entry_type,
    amount,
    currency,
    counterparty_account,
    description,
    reference_id,
    timestamp,
    previous_hash,
):
    """Deterministically compute SHA-256 block hash for a ledger entry."""
    canonical_payload = {
        "accountId": str(account_id),
        "entrySeq": int(entry_seq),
        "transactionId": str(transaction_id),
        "entryType": str(entry_type),
        "amount": f"{format_amount(amount):.2f}",
        "currency": str(currency),
        "counterpartyAccount": str(counterparty_account),
        "description": str(description),
        "referenceId": str(reference_id),
        "timestamp": str(timestamp),
        "previousHash": str(previous_hash),
    }
    encoded = json.dumps(canonical_payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def fetch_account_entries(table, account_id):
    """Fetch all ledger entries for an account sorted ascending by entrySeq."""
    items = []
    kwargs = {
        "KeyConditionExpression": Key("accountId").eq(account_id),
        "ScanIndexForward": True,
    }
    while True:
        resp = table.query(**kwargs)
        items.extend(resp.get("Items", []))
        last_key = resp.get("LastEvaluatedKey")
        if not last_key:
            break
        kwargs["ExclusiveStartKey"] = last_key
    return items


def audit_entries(entries):
    """Verify full SHA-256 cryptographic chain and compute debit/credit balances."""
    expected_prev_hash = GENESIS_HASH
    verified_count = 0
    broken_at_seq = None
    reason = None

    total_debits = Decimal("0.00")
    total_credits = Decimal("0.00")

    for idx, entry in enumerate(entries):
        seq = int(entry["entrySeq"])
        amt = format_amount(entry.get("amount", 0))
        entry_type = entry.get("entryType", "")

        if entry_type == "CREDIT":
            total_credits += amt
        elif entry_type == "DEBIT":
            total_debits += amt

        if broken_at_seq is None:
            stored_prev = entry.get("previousHash", "")
            if stored_prev != expected_prev_hash:
                broken_at_seq = seq
                reason = f"previousHash mismatch at seq {seq}"
            elif seq != idx + 1:
                broken_at_seq = seq
                reason = f"sequence gap at seq {seq} (expected {idx + 1})"
            else:
                recomputed = compute_block_hash(
                    account_id=entry["accountId"],
                    entry_seq=seq,
                    transaction_id=entry.get("transactionId", ""),
                    entry_type=entry_type,
                    amount=amt,
                    currency=entry.get("currency", "INR"),
                    counterparty_account=entry.get("counterpartyAccount", ""),
                    description=entry.get("description", ""),
                    reference_id=entry.get("referenceId", ""),
                    timestamp=entry.get("timestamp", ""),
                    previous_hash=stored_prev,
                )
                if recomputed != entry.get("currentHash"):
                    broken_at_seq = seq
                    reason = f"currentHash tamper detected at seq {seq}"
                else:
                    verified_count += 1
                    expected_prev_hash = entry["currentHash"]

    latest_hash = entries[-1].get("currentHash", GENESIS_HASH) if entries else GENESIS_HASH
    balance = (total_credits - total_debits).quantize(Decimal("0.01"))

    return {
        "audit": {
            "valid": broken_at_seq is None,
            "totalEntries": len(entries),
            "verifiedEntries": verified_count,
            "brokenAtSeq": broken_at_seq,
            "reason": reason,
            "genesisHash": GENESIS_HASH,
            "latestHash": latest_hash,
        },
        "balance": balance,
        "totalDebits": total_debits,
        "totalCredits": total_credits,
    }


def append_chained_entry(
    table,
    account_id,
    transaction_id,
    entry_type,
    amount,
    currency,
    counterparty_account,
    description,
    reference_id,
    category,
    metadata=None,
):
    """Append a single cryptographically chained entry with optimistic concurrency retry."""
    amt = format_amount(amount)
    for _attempt in range(5):
        resp = table.query(
            KeyConditionExpression=Key("accountId").eq(account_id),
            ScanIndexForward=False,
            Limit=1,
        )
        last_items = resp.get("Items", [])
        if last_items:
            last = last_items[0]
            next_seq = int(last["entrySeq"]) + 1
            prev_hash = last["currentHash"]
            prev_balance = format_amount(last.get("runningBalance", 0))
        else:
            next_seq = 1
            prev_hash = GENESIS_HASH
            prev_balance = Decimal("0.00")

        running_balance = (
            prev_balance + amt if entry_type == "CREDIT" else prev_balance - amt
        ).quantize(Decimal("0.01"))
        timestamp = datetime.now(timezone.utc).isoformat()
        current_hash = compute_block_hash(
            account_id=account_id,
            entry_seq=next_seq,
            transaction_id=transaction_id,
            entry_type=entry_type,
            amount=amt,
            currency=currency,
            counterparty_account=counterparty_account,
            description=description,
            reference_id=reference_id,
            timestamp=timestamp,
            previous_hash=prev_hash,
        )

        item = {
            "accountId": account_id,
            "entrySeq": next_seq,
            "transactionId": transaction_id,
            "entryType": entry_type,
            "amount": amt,
            "currency": currency,
            "counterpartyAccount": counterparty_account,
            "description": description,
            "referenceId": reference_id,
            "category": category,
            "runningBalance": running_balance,
            "timestamp": timestamp,
            "previousHash": prev_hash,
            "currentHash": current_hash,
        }
        if metadata:
            item["metadata"] = metadata

        try:
            table.put_item(
                Item=item,
                ConditionExpression="attribute_not_exists(entrySeq)",
            )
            return item
        except ClientError as exc:
            if exc.response["Error"]["Code"] == "ConditionalCheckFailedException":
                continue
            raise
    raise RuntimeError(f"Failed to append ledger entry for {account_id} due to sequence contention")


def create_double_entry(
    table,
    debit_account,
    credit_account,
    amount,
    currency="INR",
    description="",
    reference_id="",
    category="transfer",
    metadata=None,
):
    """Create a balanced double-entry pair (DEBIT + CREDIT) with SHA-256 chain hashes."""
    amt = format_amount(amount)
    if amt <= Decimal("0.00"):
        raise ValueError("Amount must be greater than zero")
    if not debit_account or not credit_account:
        raise ValueError("Both debitAccount and creditAccount are required")
    if debit_account == credit_account:
        raise ValueError("debitAccount and creditAccount must be different")

    transaction_id = f"TXN-{uuid.uuid4().hex[:12].upper()}"
    ref_id = reference_id or transaction_id

    debit_entry = append_chained_entry(
        table=table,
        account_id=debit_account,
        transaction_id=transaction_id,
        entry_type="DEBIT",
        amount=amt,
        currency=currency,
        counterparty_account=credit_account,
        description=description,
        reference_id=ref_id,
        category=category,
        metadata=metadata,
    )
    credit_entry = append_chained_entry(
        table=table,
        account_id=credit_account,
        transaction_id=transaction_id,
        entry_type="CREDIT",
        amount=amt,
        currency=currency,
        counterparty_account=debit_account,
        description=description,
        reference_id=ref_id,
        category=category,
        metadata=metadata,
    )

    return {
        "transactionId": transaction_id,
        "balanced": True,
        "amount": amt,
        "currency": currency,
        "debitEntry": debit_entry,
        "creditEntry": credit_entry,
    }


def lambda_handler(event, context):
    if event.get("httpMethod") == "OPTIONS":
        return respond(200, {})

    try:
        user_id = get_user_id(event)
    except Exception as e:
        return respond(401, {"error": f"Unauthorized: {str(e)}"})

    method = event.get("httpMethod", "GET")
    table = dynamodb.Table(LEDGER_TABLE)
    params = event.get("queryStringParameters") or {}

    try:
        if method == "GET":
            account_id = params.get("accountId") or user_id
            action = params.get("action", "entries")
            entries = fetch_account_entries(table, account_id)
            summary = audit_entries(entries)

            if action == "audit":
                return respond(
                    200,
                    {
                        "accountId": account_id,
                        "audit": summary["audit"],
                        "balance": summary["balance"],
                        "totalDebits": summary["totalDebits"],
                        "totalCredits": summary["totalCredits"],
                    },
                )

            return respond(
                200,
                {
                    "accountId": account_id,
                    "entries": entries,
                    "balance": summary["balance"],
                    "totalDebits": summary["totalDebits"],
                    "totalCredits": summary["totalCredits"],
                    "audit": summary["audit"],
                },
            )

        elif method == "POST":
            body = json.loads(event.get("body") or "{}")
            action = body.get("action", "record")

            if action == "audit":
                account_id = body.get("accountId") or user_id
                entries = fetch_account_entries(table, account_id)
                summary = audit_entries(entries)
                return respond(
                    200,
                    {
                        "accountId": account_id,
                        "audit": summary["audit"],
                        "balance": summary["balance"],
                        "totalDebits": summary["totalDebits"],
                        "totalCredits": summary["totalCredits"],
                    },
                )

            debit_account = body.get("debitAccount") or body.get("fromAccount") or user_id
            credit_account = body.get("creditAccount") or body.get("toAccount") or "mindspace:clearing"
            amount = body.get("amount")
            if amount is None:
                return respond(400, {"error": "amount is required"})

            currency = (body.get("currency") or "INR").upper()
            description = body.get("description") or body.get("memo") or "Double-entry ledger posting"
            reference_id = body.get("referenceId") or ""
            category = body.get("category") or "transfer"
            metadata = body.get("metadata")

            result = create_double_entry(
                table=table,
                debit_account=debit_account,
                credit_account=credit_account,
                amount=amount,
                currency=currency,
                description=description,
                reference_id=reference_id,
                category=category,
                metadata=metadata,
            )
            return respond(200, {"success": True, **result})

        else:
            return respond(405, {"error": "Method not allowed"})

    except ValueError as ve:
        return respond(400, {"error": str(ve)})
    except Exception as e:
        return respond(500, {"error": str(e)})
