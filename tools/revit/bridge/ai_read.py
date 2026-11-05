"""AI read at import, the local-bridge leg (spec §11.9 AI1: the key is held by the local bridge from an environment
variable; the browser never sees it). The UI builds the one request per import (AI2 payload, AI4 caps, AI6 model) and posts
it to the authenticated local endpoint; this module checks its shape and forwards it. Off unless a key is set.
"""
import json
import os
import urllib.request
from tools.rhino.bridge.model import BridgeError

API_URL = 'https://api.anthropic.com/v1/messages'
API_VERSION = '2023-06-01'
KEY_VARIABLES = ('BEHAVIOR_SIM_ANTHROPIC_API_KEY', 'ANTHROPIC_API_KEY')
MAX_INPUT_CHARS = 800_000  # AI4: <= 200 k input tokens at ~4 characters per token
MAX_OUTPUT_TOKENS = 8_000  # AI4


def api_key(environ=None):
    environ = os.environ if environ is None else environ
    return next((environ[name] for name in KEY_VARIABLES if environ.get(name)), None)


def check_request(request):
    """Only the bounded Messages shape the UI builds: model, max_tokens, system, one user message."""
    if not isinstance(request, dict) or set(request) != {'model', 'max_tokens', 'system', 'messages'}:
        raise BridgeError('BAD_REQUEST', 'Provide the AI read request only.', 400)
    model, tokens, system, messages = request['model'], request['max_tokens'], request['system'], request['messages']
    if not isinstance(model, str) or not 0 < len(model) <= 100: raise BridgeError('BAD_REQUEST', 'The AI read model id is invalid.', 400)
    if not isinstance(tokens, int) or isinstance(tokens, bool) or not 0 < tokens <= MAX_OUTPUT_TOKENS: raise BridgeError('BAD_REQUEST', 'The AI read output cap is invalid.', 400)
    if not isinstance(system, str) or len(system) > 8_000: raise BridgeError('BAD_REQUEST', 'The AI read instruction is invalid.', 400)
    if not isinstance(messages, list) or len(messages) != 1 or not isinstance(messages[0], dict) or set(messages[0]) != {'role', 'content'} \
            or messages[0]['role'] != 'user' or not isinstance(messages[0]['content'], str) or len(messages[0]['content']) + len(system) > MAX_INPUT_CHARS:
        raise BridgeError('BAD_REQUEST', 'The AI read request holds one bounded user message.', 400)
    return request


def forward(request, *, environ=None, opener=None, timeout=120):
    """Send one checked request; returns {'text': <the model's text>}. `opener` is injectable for tests (no network)."""
    check_request(request)
    key = api_key(environ)
    if not key: raise BridgeError('AI_READ_UNAVAILABLE', 'AI read is off: no key is set for the local bridge. Review by the rules as usual.', 503)
    body = json.dumps(request).encode('utf-8')
    http = urllib.request.Request(API_URL, data=body, method='POST', headers={'x-api-key': key, 'anthropic-version': API_VERSION, 'content-type': 'application/json'})
    try:
        with (opener or urllib.request.urlopen)(http, timeout=timeout) as response:
            data = json.loads(response.read(4 * 1024 * 1024).decode('utf-8'))
    except BridgeError: raise
    except Exception:
        raise BridgeError('AI_READ_FAILED', 'The AI read could not be completed. Review by the rules as usual.', 502)
    blocks = data.get('content') if isinstance(data, dict) else None
    text = ''.join(b.get('text', '') for b in blocks if isinstance(b, dict) and b.get('type') == 'text') if isinstance(blocks, list) else ''
    return {'text': text}
