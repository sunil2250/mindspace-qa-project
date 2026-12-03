import json
import boto3
from datetime import datetime, timezone
from boto3.dynamodb.conditions import Key, Attr
import base64

dynamodb = boto3.resource('dynamodb', region_name='eu-north-1')
members_table = dynamodb.Table('MindspaceOrgMembers')

CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS'
}

ROLE_RANK = {'Owner': 4, 'Admin': 3, 'Finance': 2, 'Editor': 1, 'Viewer': 0}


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


def get_caller_role(org_id, user_id):
    """Get caller's role in an org. Returns None if not a member."""
    try:
        resp = members_table.get_item(Key={'orgId': org_id, 'userId': user_id})
        item = resp.get('Item')
        return item.get('role') if item else None
    except Exception:
        return None


def lambda_handler(event, context):
    method = event.get('httpMethod', 'GET')

    if method == 'OPTIONS':
        return respond(200, {})

    user_id = extract_user_id(event)
    if not user_id:
        return respond(401, {'error': 'Unauthorized'})

    params = event.get('queryStringParameters') or {}

    if method == 'GET':
        org_id = params.get('orgId', '').strip()
        if not org_id:
            return respond(400, {'error': 'orgId query parameter required'})
        return get_members(org_id, user_id)

    elif method == 'POST':
        body = json.loads(event.get('body') or '{}')
        return change_role(user_id, body)

    elif method == 'DELETE':
        org_id = params.get('orgId', '').strip()
        target_user_id = params.get('userId', '').strip()
        if not org_id or not target_user_id:
            return respond(400, {'error': 'orgId and userId query parameters required'})
        return remove_member(org_id, user_id, target_user_id)

    else:
        return respond(405, {'error': 'Method not allowed'})


def get_members(org_id, caller_id):
    """Return all members of the org."""
    # Caller must be a member
    caller_role = get_caller_role(org_id, caller_id)
    if not caller_role:
        return respond(403, {'error': 'You are not a member of this organization'})

    try:
        resp = members_table.query(
            KeyConditionExpression=Key('orgId').eq(org_id)
        )
        items = resp.get('Items', [])
        members = []
        for item in items:
            members.append({
                'userId': item.get('userId', ''),
                'email': item.get('email', ''),
                'name': item.get('name', ''),
                'role': item.get('role', 'Viewer'),
                'status': item.get('status', 'active'),
                'joinedAt': item.get('joinedAt', item.get('invitedAt', ''))
            })
        return respond(200, members)
    except Exception as e:
        return respond(500, {'error': str(e)})


def change_role(caller_id, body):
    """Change a member's role (Owner/Admin only)."""
    org_id = body.get('orgId', '').strip()
    target_user_id = body.get('targetUserId', '').strip()
    action = body.get('action', '').strip()
    new_role = body.get('newRole', '').strip()

    if not org_id or not target_user_id or action != 'changeRole' or not new_role:
        return respond(400, {'error': 'orgId, targetUserId, action:"changeRole", and newRole required'})

    valid_roles = ['Owner', 'Admin', 'Finance', 'Editor', 'Viewer']
    if new_role not in valid_roles:
        return respond(400, {'error': f'newRole must be one of {valid_roles}'})

    caller_role = get_caller_role(org_id, caller_id)
    if not caller_role or ROLE_RANK.get(caller_role, -1) < ROLE_RANK.get('Admin', 3):
        return respond(403, {'error': 'Only Owner or Admin can change roles'})

    # Owners can't be demoted by Admins
    target_resp = members_table.get_item(Key={'orgId': org_id, 'userId': target_user_id})
    target = target_resp.get('Item')
    if not target:
        return respond(404, {'error': 'Target member not found'})

    if target.get('role') == 'Owner' and caller_role != 'Owner':
        return respond(403, {'error': 'Only the Owner can change another Owner\'s role'})

    try:
        members_table.update_item(
            Key={'orgId': org_id, 'userId': target_user_id},
            UpdateExpression='SET #r = :r, updatedAt = :t',
            ExpressionAttributeNames={'#r': 'role'},
            ExpressionAttributeValues={
                ':r': new_role,
                ':t': datetime.now(timezone.utc).isoformat()
            }
        )
        return respond(200, {'message': f'Role updated to {new_role}', 'userId': target_user_id, 'newRole': new_role})
    except Exception as e:
        return respond(500, {'error': str(e)})


def remove_member(org_id, caller_id, target_user_id):
    """Remove a member from org (Owner can remove anyone; Admins can remove lower-ranked)."""
    caller_role = get_caller_role(org_id, caller_id)
    if not caller_role:
        return respond(403, {'error': 'You are not a member of this organization'})

    if caller_id == target_user_id:
        return respond(400, {'error': 'Cannot remove yourself. Transfer ownership first.'})

    target_resp = members_table.get_item(Key={'orgId': org_id, 'userId': target_user_id})
    target = target_resp.get('Item')
    if not target:
        return respond(404, {'error': 'Member not found'})

    caller_rank = ROLE_RANK.get(caller_role, 0)
    target_rank = ROLE_RANK.get(target.get('role', 'Viewer'), 0)

    if caller_rank <= target_rank or caller_rank < ROLE_RANK.get('Admin', 3):
        return respond(403, {'error': 'Insufficient permissions to remove this member'})

    try:
        members_table.delete_item(Key={'orgId': org_id, 'userId': target_user_id})
        return respond(200, {'message': 'Member removed successfully'})
    except Exception as e:
        return respond(500, {'error': str(e)})
