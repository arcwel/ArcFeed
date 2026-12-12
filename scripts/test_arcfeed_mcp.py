"""Tests for scripts/arcfeed-mcp. Run: /usr/bin/python3 -m unittest scripts/test_arcfeed_mcp.py"""
import importlib.machinery
import importlib.util
import pathlib
import unittest

_PATH = pathlib.Path(__file__).with_name("arcfeed-mcp")
_loader = importlib.machinery.SourceFileLoader("arcfeed_mcp", str(_PATH))
_spec = importlib.util.spec_from_loader("arcfeed_mcp", _loader)
bridge = importlib.util.module_from_spec(_spec)
_loader.exec_module(bridge)


class ParseMcpBody(unittest.TestCase):
    def test_plain_json(self):
        self.assertEqual(bridge.parse_mcp_body("application/json", '{"id":1,"result":{}}'), [{"id": 1, "result": {}}])

    def test_json_batch(self):
        self.assertEqual(len(bridge.parse_mcp_body("application/json", '[{"id":1},{"id":2}]')), 2)

    def test_event_stream(self):
        body = 'event: message\ndata: {"id":2,"result":{"tools":[]}}\n\n'
        self.assertEqual(bridge.parse_mcp_body("text/event-stream", body), [{"id": 2, "result": {"tools": []}}])

    def test_empty_body(self):
        self.assertEqual(bridge.parse_mcp_body("application/json", ""), [])


class Verdict(unittest.TestCase):
    base = {"key": True, "auth_status": 200, "write": ["#main"], "tools": ["create_post", "read_feed"]}

    def test_all_good(self):
        self.assertEqual(bridge.verdict(dict(self.base)), (True, None))

    def test_no_key(self):
        ok, reason = bridge.verdict({**self.base, "key": False})
        self.assertFalse(ok)
        self.assertIn("Keychain", reason)

    def test_rejected_key_explains_cold_start(self):
        ok, reason = bridge.verdict({**self.base, "auth_status": 401, "tools": None})
        self.assertFalse(ok)
        self.assertIn("401", reason)
        self.assertIn("restarted", reason)

    def test_missing_create_post(self):
        ok, reason = bridge.verdict({**self.base, "tools": ["read_feed"]})
        self.assertFalse(ok)
        self.assertIn("create_post", reason)

    def test_no_write_channels(self):
        ok, reason = bridge.verdict({**self.base, "write": []})
        self.assertFalse(ok)
        self.assertIn("write", reason)

    def test_handshake_failed(self):
        ok, reason = bridge.verdict({**self.base, "tools": None, "mcp_error": "HTTP 500"})
        self.assertFalse(ok)
        self.assertIn("HTTP 500", reason)


class StaleKey(unittest.TestCase):
    def test_401_while_others_pass_means_stale_key(self):
        reports = [
            {"agent": "t3", "ok": True, "auth_status": 200, "reason": None},
            {"agent": "muse", "ok": False, "auth_status": 401, "reason": "restarted"},
        ]
        bridge.explain_rejections(reports)
        self.assertIn("stale", reports[1]["reason"])
        self.assertIn("arcfeed-muse", reports[1]["reason"])

    def test_401_alone_keeps_restart_hint(self):
        reports = [{"agent": "muse", "ok": False, "auth_status": 401, "reason": "restarted"}]
        bridge.explain_rejections(reports)
        self.assertEqual(reports[0]["reason"], "restarted")


class Args(unittest.TestCase):
    def test_check_all(self):
        self.assertEqual(bridge.check_targets(["--check", "--all"], lambda: ["t3", "muse"]), ["t3", "muse"])

    def test_check_one(self):
        self.assertEqual(bridge.check_targets(["--check", "gemini"], lambda: []), ["gemini"])

    def test_check_bad(self):
        self.assertIsNone(bridge.check_targets(["--check"], lambda: []))


if __name__ == "__main__":
    unittest.main()
