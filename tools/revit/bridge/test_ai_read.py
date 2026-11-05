"""AI read bridge leg (spec §11.9 AI1): shape check, no key = off, forwarding with an injected opener (no network).
Builder's unit test, not a gate file."""
import io
import json
import unittest

from tools.rhino.bridge.model import BridgeError
from .ai_read import check_request, forward

REQ = {'model': 'claude-opus-5-5', 'max_tokens': 8000, 'system': 'Answer with JSON.', 'messages': [{'role': 'user', 'content': '{"rooms":[]}'}]}


class _Response(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self, *_): return False


class AiReadBridge(unittest.TestCase):
    def test_shape(self):
        self.assertEqual(check_request(dict(REQ)), REQ)
        for bad in ({**REQ, 'extra': 1}, {**REQ, 'max_tokens': 9000}, {**REQ, 'messages': []}, {**REQ, 'messages': [{'role': 'assistant', 'content': 'x'}]}):
            with self.assertRaises(BridgeError): check_request(bad)

    def test_no_key_is_off(self):
        with self.assertRaises(BridgeError) as caught: forward(dict(REQ), environ={}, opener=lambda *a, **k: self.fail('no request without a key'))
        self.assertEqual(caught.exception.code, 'AI_READ_UNAVAILABLE')

    def test_forward_with_key(self):
        seen = {}
        def opener(request, timeout):
            seen['url'], seen['key'], seen['body'] = request.full_url, request.get_header('X-api-key'), json.loads(request.data)
            return _Response(json.dumps({'content': [{'type': 'text', 'text': '{"proposals":[]}'}]}).encode())
        out = forward(dict(REQ), environ={'BEHAVIOR_SIM_ANTHROPIC_API_KEY': 'k'}, opener=opener)
        self.assertEqual(out, {'text': '{"proposals":[]}'})
        self.assertEqual([seen['url'], seen['key'], seen['body']['model']], ['https://api.anthropic.com/v1/messages', 'k', 'claude-opus-5-5'])


if __name__ == '__main__':
    unittest.main()
