import json
import boto3
import base64
from datetime import datetime, timezone, timedelta
from boto3.dynamodb.conditions import Key, Attr

dynamodb = boto3.resource('dynamodb', region_name='eu-north-1')
meta_table = dynamodb.Table('MindspaceNoteMeta')
notes_table = dynamodb.Table('user_notes')

CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
}


def extract_user_id(event):
    """Extract userId from JWT Bearer token sub claim."""
    try:
        auth_header = event.get('headers', {}).get('Authorization', '') or \
                      event.get('headers', {}).get('authorization', '')
        if not auth_header.startswith('Bearer '):
            return None
        token = auth_header[7:]
        # JWT is header.payload.signature — decode the base64 middle section
        parts = token.split('.')
        if len(parts) != 3:
            return None
        payload_b64 = parts[1]
        # Add padding
        payload_b64 += '=' * (4 - len(payload_b64) % 4)
        payload = json.loads(base64.b64decode(payload_b64).decode('utf-8'))
        return payload.get('sub')
    except Exception:
        return None


def auto_wipe_expired_trash(user_id):
    """Scan for items where isTrash=true and trashedAt > 30 days, delete them."""
    try:
        cutoff = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
        response = meta_table.query(
            KeyConditionExpression=Key('userId').eq(user_id),
            FilterExpression=Attr('isTrash').eq(True) & Attr('trashedAt').lt(cutoff)
        )
        items = response.get('Items', [])
        for item in items:
            note_id = item['noteId']
            # Delete from MindspaceNoteMeta
            try:
                meta_table.delete_item(Key={'userId': user_id, 'noteId': note_id})
            except Exception:
                pass
            # Delete from user_notes
            try:
                notes_table.delete_item(Key={'userId': user_id, 'noteId': note_id})
            except Exception:
                pass
    except Exception:
        pass


def lambda_handler(event, context):
    method = event.get('httpMethod', '')

    if method == 'OPTIONS':
        return {'statusCode': 200, 'headers': CORS_HEADERS, 'body': ''}

    user_id = extract_user_id(event)
    if not user_id:
        return {
            'statusCode': 401,
            'headers': CORS_HEADERS,
            'body': json.dumps({'error': 'Unauthorized'})
        }

    if method == 'GET':
        # Auto-wipe expired trash on every GET
        auto_wipe_expired_trash(user_id)

        params = event.get('queryStringParameters') or {}
        note_id = params.get('noteId')

        try:
            if note_id:
                # Return specific note meta
                resp = meta_table.get_item(Key={'userId': user_id, 'noteId': note_id})
                item = resp.get('Item', {
                    'userId': user_id,
                    'noteId': note_id,
                    'isFavorite': False,
                    'isPinned': False,
                    'tags': [],
                    'isTrash': False,
                    'trashedAt': None,
                    'collection': None
                })
                # Remove DynamoDB keys from response
                item.pop('userId', None)
                return {
                    'statusCode': 200,
                    'headers': CORS_HEADERS,
                    'body': json.dumps(item)
                }
            else:
                # Return all meta for the user, keyed by noteId
                resp = meta_table.query(
                    KeyConditionExpression=Key('userId').eq(user_id)
                )
                items = resp.get('Items', [])
                result = {}
                for item in items:
                    nid = item.pop('noteId')
                    item.pop('userId', None)
                    result[nid] = item
                return {
                    'statusCode': 200,
                    'headers': CORS_HEADERS,
                    'body': json.dumps(result)
                }
        except Exception as e:
            return {
                'statusCode': 500,
                'headers': CORS_HEADERS,
                'body': json.dumps({'error': str(e)})
            }

    elif method == 'POST':
        try:
            body = json.loads(event.get('body', '{}'))
            note_id = body.get('noteId')
            action = body.get('action')
            value = body.get('value')

            if not note_id or not action:
                return {
                    'statusCode': 400,
                    'headers': CORS_HEADERS,
                    'body': json.dumps({'error': 'noteId and action are required'})
                }

            # Fetch existing item or create default
            resp = meta_table.get_item(Key={'userId': user_id, 'noteId': note_id})
            item = resp.get('Item', {
                'userId': user_id,
                'noteId': note_id,
                'isFavorite': False,
                'isPinned': False,
                'tags': [],
                'isTrash': False,
                'trashedAt': None,
                'collection': None
            })

            now_iso = datetime.now(timezone.utc).isoformat()

            if action == 'trash':
                item['isTrash'] = True
                item['trashedAt'] = now_iso
            elif action == 'restore':
                item['isTrash'] = False
                item['trashedAt'] = None
            elif action == 'favorite':
                item['isFavorite'] = not item.get('isFavorite', False)
            elif action == 'pin':
                item['isPinned'] = not item.get('isPinned', False)
            elif action == 'tag':
                item['tags'] = value if isinstance(value, list) else []
            elif action == 'setCollection':
                item['collection'] = value
            else:
                return {
                    'statusCode': 400,
                    'headers': CORS_HEADERS,
                    'body': json.dumps({'error': f'Unknown action: {action}'})
                }

            meta_table.put_item(Item=item)

            # Return the updated item without internal keys
            response_item = {k: v for k, v in item.items() if k not in ('userId',)}
            return {
                'statusCode': 200,
                'headers': CORS_HEADERS,
                'body': json.dumps(response_item)
            }
        except Exception as e:
            return {
                'statusCode': 500,
                'headers': CORS_HEADERS,
                'body': json.dumps({'error': str(e)})
            }

    return {
        'statusCode': 405,
        'headers': CORS_HEADERS,
        'body': json.dumps({'error': 'Method not allowed'})
    }
