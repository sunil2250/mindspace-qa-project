import json
import boto3
import base64
import uuid
from datetime import datetime, timezone
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource('dynamodb', region_name='eu-north-1')
versions_table = dynamodb.Table('MindspaceVersions')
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
        params = event.get('queryStringParameters') or {}
        note_id = params.get('noteId')
        if not note_id:
            return {
                'statusCode': 400,
                'headers': CORS_HEADERS,
                'body': json.dumps({'error': 'noteId query param required'})
            }
        try:
            resp = versions_table.query(
                KeyConditionExpression=Key('noteId').eq(note_id)
            )
            versions = resp.get('Items', [])
            # Sort by createdAt descending, limit to 20
            versions.sort(key=lambda x: x.get('createdAt', ''), reverse=True)
            versions = versions[:20]
            return {
                'statusCode': 200,
                'headers': CORS_HEADERS,
                'body': json.dumps(versions)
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

            if not note_id:
                return {
                    'statusCode': 400,
                    'headers': CORS_HEADERS,
                    'body': json.dumps({'error': 'noteId is required'})
                }

            if action == 'restore':
                # Restore a specific version
                version_id = body.get('versionId')
                if not version_id:
                    return {
                        'statusCode': 400,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': 'versionId required for restore'})
                    }
                try:
                    resp = versions_table.get_item(
                        Key={'noteId': note_id, 'versionId': version_id}
                    )
                    version_item = resp.get('Item')
                    if not version_item:
                        return {
                            'statusCode': 404,
                            'headers': CORS_HEADERS,
                            'body': json.dumps({'error': 'Version not found'})
                        }
                    # Overwrite the note in user_notes
                    notes_table.update_item(
                        Key={'userId': user_id, 'noteId': note_id},
                        UpdateExpression='SET title = :t, content = :c, updatedAt = :u',
                        ExpressionAttributeValues={
                            ':t': version_item.get('title', ''),
                            ':c': version_item.get('content', ''),
                            ':u': datetime.now(timezone.utc).isoformat()
                        }
                    )
                    return {
                        'statusCode': 200,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({
                            'success': True,
                            'restoredNote': {
                                'noteId': note_id,
                                'title': version_item.get('title', ''),
                                'content': version_item.get('content', '')
                            }
                        })
                    }
                except Exception as e:
                    return {
                        'statusCode': 500,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': str(e)})
                    }

            else:
                # Save a new version snapshot
                title = body.get('title', '')
                content = body.get('content', '')
                label = body.get('label', '')
                version_id = str(uuid.uuid4())
                now_iso = datetime.now(timezone.utc).isoformat()
                item = {
                    'noteId': note_id,
                    'versionId': version_id,
                    'userId': user_id,
                    'title': title,
                    'content': content,
                    'label': label,
                    'createdAt': now_iso
                }
                try:
                    versions_table.put_item(Item=item)
                except Exception as e:
                    return {
                        'statusCode': 500,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': str(e)})
                    }
                return {
                    'statusCode': 201,
                    'headers': CORS_HEADERS,
                    'body': json.dumps({k: v for k, v in item.items()})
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
