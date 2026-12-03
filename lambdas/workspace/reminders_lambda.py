import json
import boto3
import base64
import uuid
from datetime import datetime, timezone
from boto3.dynamodb.conditions import Key

dynamodb = boto3.resource('dynamodb', region_name='eu-north-1')
reminders_table = dynamodb.Table('MindspaceReminders')

CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS'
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
            resp = reminders_table.query(
                KeyConditionExpression=Key('userId').eq(user_id)
            )
            reminders = resp.get('Items', [])
            now_iso = datetime.now(timezone.utc).isoformat()
            # Mark overdue and strip userId
            result = []
            for r in reminders:
                r.pop('userId', None)
                due_at = r.get('dueAt', '')
                r['isOverdue'] = bool(due_at and due_at < now_iso and not r.get('dismissed', False))
                result.append(r)
            # Sort by dueAt ascending
            result.sort(key=lambda x: x.get('dueAt', ''))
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
            action = body.get('action')

            if action == 'dismiss':
                reminder_id = body.get('reminderId')
                if not reminder_id:
                    return {
                        'statusCode': 400,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': 'reminderId required'})
                    }
                try:
                    reminders_table.update_item(
                        Key={'userId': user_id, 'reminderId': reminder_id},
                        UpdateExpression='SET dismissed = :d',
                        ExpressionAttributeValues={':d': True}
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
                # Create new reminder
                note_id = body.get('noteId')
                note_title = body.get('noteTitle', '')
                due_at = body.get('dueAt')
                message = body.get('message', '')

                if not note_id or not due_at:
                    return {
                        'statusCode': 400,
                        'headers': CORS_HEADERS,
                        'body': json.dumps({'error': 'noteId and dueAt are required'})
                    }

                reminder_id = str(uuid.uuid4())
                now_iso = datetime.now(timezone.utc).isoformat()
                item = {
                    'userId': user_id,
                    'reminderId': reminder_id,
                    'noteId': note_id,
                    'noteTitle': note_title,
                    'dueAt': due_at,
                    'message': message,
                    'dismissed': False,
                    'createdAt': now_iso
                }
                try:
                    reminders_table.put_item(Item=item)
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

        except Exception as e:
            return {
                'statusCode': 500,
                'headers': CORS_HEADERS,
                'body': json.dumps({'error': str(e)})
            }

    elif method == 'DELETE':
        params = event.get('queryStringParameters') or {}
        reminder_id = params.get('reminderId')
        if not reminder_id:
            return {
                'statusCode': 400,
                'headers': CORS_HEADERS,
                'body': json.dumps({'error': 'reminderId query param required'})
            }
        try:
            reminders_table.delete_item(
                Key={'userId': user_id, 'reminderId': reminder_id}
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

    return {
        'statusCode': 405,
        'headers': CORS_HEADERS,
        'body': json.dumps({'error': 'Method not allowed'})
    }
