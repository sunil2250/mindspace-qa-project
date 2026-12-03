import json
import boto3
import base64
import uuid
from datetime import datetime, timezone
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource('dynamodb', region_name='eu-north-1')
collections_table = dynamodb.Table('MindspaceCollections')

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
        parts = token.split('.')
        if len(parts) != 3:
            return None
        payload_b64 = parts[1]
        payload_b64 += '=' * (4 - len(payload_b64) % 4)
        payload = json.loads(base64.b64decode(payload_b64).decode('utf-8'))
        return payload.get('sub')
    except Exception:
        return None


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
        try:
            resp = collections_table.query(
                KeyConditionExpression=Key('userId').eq(user_id)
            )
            items = resp.get('Items', [])
            # Strip internal userId from response
            collections = []
            for item in items:
                col = {k: v for k, v in item.items() if k != 'userId'}
                collections.append(col)
            # Sort by createdAt
            collections.sort(key=lambda x: x.get('createdAt', ''))
            return {
                'statusCode': 200,
                'headers': CORS_HEADERS,
                'body': json.dumps(collections)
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
            action = body.get('action')

            if action == 'create':
                name = body.get('name', '').strip()
                if not name:
                    return {
                        'statusCode': 400,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': 'name is required'})
                    }
                collection_id = str(uuid.uuid4())
                now_iso = datetime.now(timezone.utc).isoformat()
                item = {
                    'userId': user_id,
                    'collectionId': collection_id,
                    'name': name,
                    'noteIds': [],
                    'createdAt': now_iso
                }
                try:
                    collections_table.put_item(Item=item)
                except Exception as e:
                    return {
                        'statusCode': 500,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': str(e)})
                    }
                response_item = {k: v for k, v in item.items() if k != 'userId'}
                return {
                    'statusCode': 201,
                    'headers': CORS_HEADERS,
                    'body': json.dumps(response_item)
                }

            elif action == 'addNote':
                collection_id = body.get('collectionId')
                note_id = body.get('noteId')
                if not collection_id or not note_id:
                    return {
                        'statusCode': 400,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': 'collectionId and noteId required'})
                    }
                try:
                    resp = collections_table.get_item(
                        Key={'userId': user_id, 'collectionId': collection_id}
                    )
                    item = resp.get('Item')
                    if not item:
                        return {
                            'statusCode': 404,
                            'headers': CORS_HEADERS,
                            'body': json.dumps({'error': 'Collection not found'})
                        }
                    note_ids = item.get('noteIds', [])
                    if note_id not in note_ids:
                        note_ids.append(note_id)
                    collections_table.update_item(
                        Key={'userId': user_id, 'collectionId': collection_id},
                        UpdateExpression='SET noteIds = :n',
                        ExpressionAttributeValues={':n': note_ids}
                    )
                except Exception as e:
                    return {
                        'statusCode': 500,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': str(e)})
                    }
                return {
                    'statusCode': 200,
                    'headers': CORS_HEADERS,
                    'body': json.dumps({'success': True})
                }

            elif action == 'removeNote':
                collection_id = body.get('collectionId')
                note_id = body.get('noteId')
                if not collection_id or not note_id:
                    return {
                        'statusCode': 400,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': 'collectionId and noteId required'})
                    }
                try:
                    resp = collections_table.get_item(
                        Key={'userId': user_id, 'collectionId': collection_id}
                    )
                    item = resp.get('Item')
                    if not item:
                        return {
                            'statusCode': 404,
                            'headers': CORS_HEADERS,
                            'body': json.dumps({'error': 'Collection not found'})
                        }
                    note_ids = [n for n in item.get('noteIds', []) if n != note_id]
                    collections_table.update_item(
                        Key={'userId': user_id, 'collectionId': collection_id},
                        UpdateExpression='SET noteIds = :n',
                        ExpressionAttributeValues={':n': note_ids}
                    )
                except Exception as e:
                    return {
                        'statusCode': 500,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': str(e)})
                    }
                return {
                    'statusCode': 200,
                    'headers': CORS_HEADERS,
                    'body': json.dumps({'success': True})
                }

            elif action == 'delete':
                collection_id = body.get('collectionId')
                if not collection_id:
                    return {
                        'statusCode': 400,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': 'collectionId required'})
                    }
                try:
                    collections_table.delete_item(
                        Key={'userId': user_id, 'collectionId': collection_id}
                    )
                except Exception as e:
                    return {
                        'statusCode': 500,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': str(e)})
                    }
                return {
                    'statusCode': 200,
                    'headers': CORS_HEADERS,
                    'body': json.dumps({'success': True})
                }

            else:
                return {
                    'statusCode': 400,
                    'headers': CORS_HEADERS,
                    'body': json.dumps({'error': f'Unknown action: {action}'})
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
