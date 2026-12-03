import json
import boto3
import uuid
from datetime import datetime, timezone, timedelta
from boto3.dynamodb.conditions import Key, Attr
import base64

dynamodb = boto3.resource('dynamodb', region_name='eu-north-1')
invites_table = dynamodb.Table('MindspaceInvites')
members_table = dynamodb.Table('MindspaceOrgMembers')
orgs_table = dynamodb.Table('MindspaceOrgs')

CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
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


def lambda_handler(event, context):
    method = event.get('httpMethod', 'GET')

    if method == 'OPTIONS':
        return respond(200, {})

    user_id = extract_user_id(event)
    # For GET ?token= (public invite lookup), user_id may be optional
    params = event.get('queryStringParameters') or {}

    if method == 'GET':
        token = params.get('token')
        if not token:
            return respond(400, {'error': 'token query parameter required'})
        return get_invite(token)

    elif method == 'POST':
        body = json.loads(event.get('body') or '{}')
        action = body.get('action')

        if action == 'accept':
            if not user_id:
                return respond(401, {'error': 'Unauthorized'})
            return accept_invite(user_id, body)
        elif action == 'decline':
            if not user_id:
                return respond(401, {'error': 'Unauthorized'})
            return decline_invite(body)
        else:
            # Create invite
            if not user_id:
                return respond(401, {'error': 'Unauthorized'})
            return create_invite(user_id, body)
    else:
        return respond(405, {'error': 'Method not allowed'})


def create_invite(user_id, body):
    """Create an invite for orgId+email+role."""
    org_id = body.get('orgId', '').strip()
    email = body.get('email', '').strip()
    role = body.get('role', 'Viewer').strip()

    if not org_id or not email:
        return respond(400, {'error': 'orgId and email are required'})

    valid_roles = ['Owner', 'Admin', 'Finance', 'Editor', 'Viewer']
    if role not in valid_roles:
        return respond(400, {'error': f'role must be one of {valid_roles}'})

    invite_token = str(uuid.uuid4())
    now = datetime.now(timezone.utc)
    expires_at = (now + timedelta(days=7)).isoformat()

    try:
        invites_table.put_item(Item={
            'inviteToken': invite_token,
            'orgId': org_id,
            'email': email,
            'role': role,
            'invitedBy': user_id,
            'status': 'pending',
            'expiresAt': expires_at,
            'createdAt': now.isoformat()
        })

        # Pre-add placeholder member with status "invited"
        members_table.put_item(Item={
            'orgId': org_id,
            'userId': f'invited:{email}',
            'email': email,
            'role': role,
            'status': 'invited',
            'inviteToken': invite_token,
            'invitedAt': now.isoformat()
        })

        invite_link = f'https://app.mindspace.com/invite/{invite_token}'
        return respond(201, {
            'inviteToken': invite_token,
            'inviteLink': invite_link,
            'orgId': org_id,
            'email': email,
            'role': role,
            'expiresAt': expires_at
        })
    except Exception as e:
        return respond(500, {'error': str(e)})


def get_invite(token):
    """Look up invite details by token (public endpoint for invite page)."""
    try:
        resp = invites_table.get_item(Key={'inviteToken': token})
        invite = resp.get('Item')
        if not invite:
            return respond(404, {'error': 'Invite not found'})

        if invite.get('status') != 'pending':
            return respond(410, {'error': f'Invite is {invite.get("status")}'})

        # Check expiry
        expires_at = invite.get('expiresAt', '')
        if expires_at:
            if datetime.now(timezone.utc).isoformat() > expires_at:
                return respond(410, {'error': 'Invite has expired'})

        # Get org name
        org_id = invite.get('orgId', '')
        org_resp = orgs_table.get_item(Key={'orgId': org_id})
        org = org_resp.get('Item', {})

        return respond(200, {
            'inviteToken': token,
            'orgId': org_id,
            'orgName': org.get('name', ''),
            'role': invite.get('role', 'Viewer'),
            'invitedBy': invite.get('invitedBy', ''),
            'email': invite.get('email', ''),
            'expiresAt': expires_at
        })
    except Exception as e:
        return respond(500, {'error': str(e)})


def accept_invite(user_id, body):
    """Accept an invite: activate membership."""
    token = body.get('token', '').strip()
    if not token:
        return respond(400, {'error': 'token is required'})

    try:
        resp = invites_table.get_item(Key={'inviteToken': token})
        invite = resp.get('Item')
        if not invite:
            return respond(404, {'error': 'Invite not found'})
        if invite.get('status') != 'pending':
            return respond(410, {'error': f'Invite already {invite.get("status")}'})

        expires_at = invite.get('expiresAt', '')
        if expires_at and datetime.now(timezone.utc).isoformat() > expires_at:
            return respond(410, {'error': 'Invite has expired'})

        org_id = invite['orgId']
        role = invite.get('role', 'Viewer')
        now = datetime.now(timezone.utc).isoformat()

        # Mark invite as accepted
        invites_table.update_item(
            Key={'inviteToken': token},
            UpdateExpression='SET #s = :s, acceptedBy = :u, acceptedAt = :t',
            ExpressionAttributeNames={'#s': 'status'},
            ExpressionAttributeValues={':s': 'accepted', ':u': user_id, ':t': now}
        )

        # Add real member record
        members_table.put_item(Item={
            'orgId': org_id,
            'userId': user_id,
            'role': role,
            'status': 'active',
            'joinedAt': now
        })

        # Remove placeholder invited member
        email = invite.get('email', '')
        if email:
            try:
                members_table.delete_item(Key={'orgId': org_id, 'userId': f'invited:{email}'})
            except Exception:
                pass

        return respond(200, {
            'message': 'Invite accepted successfully',
            'orgId': org_id,
            'role': role
        })
    except Exception as e:
        return respond(500, {'error': str(e)})


def decline_invite(body):
    """Decline an invite."""
    token = body.get('token', '').strip()
    if not token:
        return respond(400, {'error': 'token is required'})

    try:
        resp = invites_table.get_item(Key={'inviteToken': token})
        invite = resp.get('Item')
        if not invite:
            return respond(404, {'error': 'Invite not found'})
        if invite.get('status') != 'pending':
            return respond(410, {'error': f'Invite already {invite.get("status")}'})

        invites_table.update_item(
            Key={'inviteToken': token},
            UpdateExpression='SET #s = :s',
            ExpressionAttributeNames={'#s': 'status'},
            ExpressionAttributeValues={':s': 'declined'}
        )

        return respond(200, {'message': 'Invite declined'})
    except Exception as e:
        return respond(500, {'error': str(e)})
