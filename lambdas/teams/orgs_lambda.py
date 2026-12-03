import json
import boto3
import uuid
from datetime import datetime, timezone
from boto3.dynamodb.conditions import Key, Attr
import base64

dynamodb = boto3.resource('dynamodb', region_name='eu-north-1')
orgs_table = dynamodb.Table('MindspaceOrgs')
members_table = dynamodb.Table('MindspaceOrgMembers')

CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
}


def extract_user_id(event):
    """Extract userId (sub) from JWT Bearer token."""
    try:
        auth_header = event.get('headers', {}).get('Authorization', '') or \
                      event.get('headers', {}).get('authorization', '')
        if not auth_header.startswith('Bearer '):
            return None
        token = auth_header.split(' ', 1)[1]
        payload_b64 = token.split('.')[1]
        # Fix padding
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

    # Handle CORS preflight
    if method == 'OPTIONS':
        return respond(200, {})

    user_id = extract_user_id(event)
    if not user_id:
        return respond(401, {'error': 'Unauthorized: missing or invalid token'})

    if method == 'GET':
        return get_orgs(user_id)
    elif method == 'POST':
        body = json.loads(event.get('body') or '{}')
        action = body.get('action')
        if action == 'create':
            return create_org(user_id, body)
        elif action == 'switch':
            return switch_org(user_id, body)
        else:
            return respond(400, {'error': 'Invalid action. Use "create" or "switch".'})
    else:
        return respond(405, {'error': 'Method not allowed'})


def get_orgs(user_id):
    """Return all orgs where the calling user is a member."""
    try:
        # Scan MindspaceOrgMembers filtered by userId
        response = members_table.scan(
            FilterExpression=Attr('userId').eq(user_id)
        )
        member_items = response.get('Items', [])

        if not member_items:
            return respond(200, [])

        # Batch-get org details
        org_ids = list({item['orgId'] for item in member_items})
        keys = [{'orgId': oid} for oid in org_ids]
        
        batch_resp = dynamodb.batch_get_item(
            RequestItems={
                'MindspaceOrgs': {'Keys': keys}
            }
        )
        orgs_map = {
            org['orgId']: org
            for org in batch_resp.get('Responses', {}).get('MindspaceOrgs', [])
        }

        # Get member counts per org
        result = []
        for member in member_items:
            oid = member['orgId']
            org = orgs_map.get(oid, {})
            # Count members in this org
            count_resp = members_table.query(
                KeyConditionExpression=Key('orgId').eq(oid),
                Select='COUNT'
            )
            result.append({
                'orgId': oid,
                'name': org.get('name', ''),
                'description': org.get('description', ''),
                'role': member.get('role', 'Viewer'),
                'status': member.get('status', 'active'),
                'memberCount': count_resp.get('Count', 0),
                'createdAt': org.get('createdAt', '')
            })

        return respond(200, result)
    except Exception as e:
        return respond(500, {'error': str(e)})


def create_org(user_id, body):
    """Create a new org and add creator as Owner."""
    name = body.get('name', '').strip()
    if not name:
        return respond(400, {'error': 'Organization name is required'})

    org_id = str(uuid.uuid4())
    now = datetime.now(timezone.utc).isoformat()
    description = body.get('description', '')

    try:
        # Create org record
        org_item = {
            'orgId': org_id,
            'name': name,
            'description': description,
            'createdBy': user_id,
            'createdAt': now,
            'updatedAt': now
        }
        orgs_table.put_item(Item=org_item)

        # Add creator as Owner
        members_table.put_item(Item={
            'orgId': org_id,
            'userId': user_id,
            'role': 'Owner',
            'status': 'active',
            'joinedAt': now
        })

        return respond(201, {
            'orgId': org_id,
            'name': name,
            'description': description,
            'role': 'Owner',
            'memberCount': 1,
            'createdAt': now
        })
    except Exception as e:
        return respond(500, {'error': str(e)})


def switch_org(user_id, body):
    """Return org details and member's role for workspace switching."""
    org_id = body.get('orgId', '').strip()
    if not org_id:
        return respond(400, {'error': 'orgId is required'})

    try:
        # Get the org
        org_resp = orgs_table.get_item(Key={'orgId': org_id})
        org = org_resp.get('Item')
        if not org:
            return respond(404, {'error': 'Organization not found'})

        # Get caller's membership
        member_resp = members_table.get_item(Key={'orgId': org_id, 'userId': user_id})
        member = member_resp.get('Item')
        if not member:
            return respond(403, {'error': 'You are not a member of this organization'})

        return respond(200, {
            'orgId': org_id,
            'name': org.get('name', ''),
            'description': org.get('description', ''),
            'role': member.get('role', 'Viewer'),
            'status': member.get('status', 'active'),
            'activeOrgId': org_id
        })
    except Exception as e:
        return respond(500, {'error': str(e)})
