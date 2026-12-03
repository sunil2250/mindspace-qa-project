import json
import boto3
from datetime import datetime, timezone
from boto3.dynamodb.conditions import Key, Attr
import base64

dynamodb = boto3.resource('dynamodb', region_name='eu-north-1')
shares_table = dynamodb.Table('MindspaceNoteShares')
members_table = dynamodb.Table('MindspaceOrgMembers')

CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS'
}


def extract_user_id(event):
    try:
        auth_header = event.get('headers', {}).get('Authorization', '') or \
                      event.get('headers', {}).get('authorization', '')
        if not auth_header.startswith('Bearer '):
            return None
        token = auth_header.split(' ', 1)[1]
        payload_b64 = token.split('.')[1]
        padding = 4 - len(payload_b64) % 4
        if padding != 4:
            payload_b64 += '=' * padding
        payload = json.loads(base64.b64decode(payload_b64).decode('utf-8'))
        return payload.get('sub')
    except Exception:
        return None


def respond(status_code, body):
    return {
        'statusCode': status_code,
        'headers': CORS_HEADERS,
        'body': json.dumps(body)
    }


def is_member(org_id, user_id):
    try:
        resp = members_table.get_item(Key={'orgId': org_id, 'userId': user_id})
        item = resp.get('Item')
        return item is not None and item.get('status') == 'active'
    except Exception:
        return False


def lambda_handler(event, context):
    method = event.get('httpMethod', 'GET')

    if method == 'OPTIONS':
        return respond(200, {})

    user_id = extract_user_id(event)
    if not user_id:
        return respond(401, {'error': 'Unauthorized'})

    params = event.get('queryStringParameters') or {}

    if method == 'POST':
        body = json.loads(event.get('body') or '{}')
        return share_note(user_id, body)

    elif method == 'GET':
        org_id = params.get('orgId', '').strip()
        if not org_id:
            return respond(400, {'error': 'orgId query parameter required'})
        return get_shared_notes(org_id, user_id)

    elif method == 'DELETE':
        note_id = params.get('noteId', '').strip()
        if not note_id:
            return respond(400, {'error': 'noteId query parameter required'})
        return remove_share(note_id, user_id)

    else:
        return respond(405, {'error': 'Method not allowed'})


def share_note(user_id, body):
    """Create or update a note share record."""
    note_id = body.get('noteId', '').strip()
    org_id = body.get('orgId', '').strip()
    permission = body.get('permission', 'view').strip()

    if not note_id or not org_id:
        return respond(400, {'error': 'noteId and orgId are required'})

    if permission not in ['view', 'edit']:
        return respond(400, {'error': 'permission must be "view" or "edit"'})

    if not is_member(org_id, user_id):
        return respond(403, {'error': 'You must be an active member of the org to share notes'})

    now = datetime.now(timezone.utc).isoformat()
    try:
        shares_table.put_item(Item={
            'noteId': note_id,
            'orgId': org_id,
            'permission': permission,
            'sharedBy': user_id,
            'sharedAt': now,
            'updatedAt': now
        })
        return respond(200, {
            'message': 'Note shared successfully',
            'noteId': note_id,
            'orgId': org_id,
            'permission': permission
        })
    except Exception as e:
        return respond(500, {'error': str(e)})


def get_shared_notes(org_id, user_id):
    """Return all notes shared with the org."""
    if not is_member(org_id, user_id):
        return respond(403, {'error': 'You are not a member of this organization'})

    try:
        resp = shares_table.scan(
            FilterExpression=Attr('orgId').eq(org_id)
        )
        items = resp.get('Items', [])
        return respond(200, items)
    except Exception as e:
        return respond(500, {'error': str(e)})


def remove_share(note_id, user_id):
    """Remove a note share."""
    try:
        # Check if share exists and caller is sharedBy user
        resp = shares_table.get_item(Key={'noteId': note_id})
        share = resp.get('Item')
        if not share:
            return respond(404, {'error': 'Share not found'})

        if share.get('sharedBy') != user_id:
            return respond(403, {'error': 'Only the person who shared this note can remove it'})

        shares_table.delete_item(Key={'noteId': note_id})
        return respond(200, {'message': 'Share removed successfully'})
    except Exception as e:
        return respond(500, {'error': str(e)})
