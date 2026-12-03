import json
import uuid
import hashlib
import hmac
import os
import time
import boto3
from boto3.dynamodb.conditions import Key, Attr
from datetime import datetime, timezone, timedelta
import base64

dynamodb = boto3.resource('dynamodb', region_name='eu-north-1')
links_table = dynamodb.Table('MindspacePublicLinks')
public_note_table = dynamodb.Table('public-note')
user_notes_table = dynamodb.Table('user_notes')

CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Content-Type': 'application/json'
}


def respond(status_code, body):
    return {
        'statusCode': status_code,
        'headers': CORS_HEADERS,
        'body': json.dumps(body)
    }


def extract_user_id(event):
    """Extract userId from Cognito JWT authorizer context."""
    try:
        claims = event.get('requestContext', {}).get('authorizer', {}).get('claims', {})
        return claims.get('sub') or claims.get('cognito:username')
    except Exception:
        return None


def hash_pin(pin):
    """Hash PIN using SHA-256."""
    return hashlib.sha256(pin.encode('utf-8')).hexdigest()


def verify_pin(provided_pin, stored_hash):
    """Verify PIN using constant-time comparison."""
    computed = hash_pin(provided_pin)
    return hmac.compare_digest(computed, stored_hash)


def lambda_handler(event, context):
    method = event.get('httpMethod', 'GET')
    path = event.get('path', '')
    params = event.get('queryStringParameters') or {}

    if method == 'OPTIONS':
        return respond(200, {'message': 'OK'})

    # ----- POST: Create share link -----
    if method == 'POST':
        user_id = extract_user_id(event)
        if not user_id:
            return respond(401, {'error': 'Unauthorized'})

        try:
            body = json.loads(event.get('body') or '{}')
        except json.JSONDecodeError:
            return respond(400, {'error': 'Invalid JSON body'})

        note_id = body.get('noteId')
        if not note_id:
            return respond(400, {'error': 'noteId is required'})

        pin = body.get('pin')
        expires_in_hours = body.get('expiresInHours')

        link_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc)
        created_at = now.isoformat()

        expires_at = None
        if expires_in_hours:
            try:
                expires_at = (now + timedelta(hours=float(expires_in_hours))).isoformat()
            except (ValueError, TypeError):
                return respond(400, {'error': 'Invalid expiresInHours value'})

        pin_hash = hash_pin(pin) if pin else None

        item = {
            'linkId': link_id,
            'noteId': note_id,
            'userId': user_id,
            'pin': pin_hash,
            'expiresAt': expires_at,
            'createdAt': created_at,
            'viewCount': 0
        }

        try:
            links_table.put_item(Item=item)
        except Exception as e:
            return respond(500, {'error': f'Failed to create share link: {str(e)}'})

        share_url = f'https://app.mindspace.com/shared/{link_id}'
        return respond(201, {'linkId': link_id, 'shareUrl': share_url})

    # ----- GET -----
    elif method == 'GET':
        link_id = params.get('linkId')

        # GET /notes/public-links?linkId=xxx — public access
        if link_id:
            try:
                result = links_table.get_item(Key={'linkId': link_id})
            except Exception as e:
                return respond(500, {'error': f'DynamoDB error: {str(e)}'})

            link = result.get('Item')
            if not link:
                return respond(404, {'error': 'Share link not found'})

            # Check expiry
            expires_at = link.get('expiresAt')
            if expires_at:
                try:
                    exp_dt = datetime.fromisoformat(expires_at)
                    if datetime.now(timezone.utc) > exp_dt:
                        return respond(410, {'error': 'Share link has expired'})
                except Exception:
                    pass

            # Verify PIN
            stored_pin = link.get('pin')
            if stored_pin:
                provided_pin = params.get('pin', '')
                if not provided_pin:
                    return respond(403, {'error': 'PIN required to access this link'})
                if not verify_pin(provided_pin, stored_pin):
                    return respond(403, {'error': 'Invalid PIN'})

            # Increment view count
            try:
                links_table.update_item(
                    Key={'linkId': link_id},
                    UpdateExpression='SET viewCount = viewCount + :inc',
                    ExpressionAttributeValues={':inc': 1}
                )
            except Exception:
                pass

            # Fetch note from public-note table
            note_id = link.get('noteId')
            try:
                note_result = public_note_table.get_item(Key={'noteId': note_id})
                note = note_result.get('Item')
                if not note:
                    return respond(404, {'error': 'Note not found or not public'})
            except Exception as e:
                return respond(500, {'error': f'Failed to fetch note: {str(e)}'})

            return respond(200, {'note': note})

        # GET /notes/public-links — authenticated, list user's links
        else:
            user_id = extract_user_id(event)
            if not user_id:
                return respond(401, {'error': 'Unauthorized'})

            try:
                result = links_table.scan(
                    FilterExpression=Attr('userId').eq(user_id)
                )
                links = result.get('Items', [])
                # Remove hashed PINs from response
                for lnk in links:
                    lnk.pop('pin', None)
                return respond(200, {'links': links})
            except Exception as e:
                return respond(500, {'error': f'Failed to list links: {str(e)}'})

    # ----- DELETE -----
    elif method == 'DELETE':
        user_id = extract_user_id(event)
        if not user_id:
            return respond(401, {'error': 'Unauthorized'})

        link_id = params.get('linkId')
        if not link_id:
            return respond(400, {'error': 'linkId is required'})

        try:
            result = links_table.get_item(Key={'linkId': link_id})
            link = result.get('Item')
            if not link:
                return respond(404, {'error': 'Share link not found'})
            if link.get('userId') != user_id:
                return respond(403, {'error': 'Forbidden: not the owner'})

            links_table.delete_item(Key={'linkId': link_id})
            return respond(200, {'message': 'Share link deleted'})
        except Exception as e:
            return respond(500, {'error': f'Failed to delete link: {str(e)}'})

    return respond(405, {'error': 'Method not allowed'})
