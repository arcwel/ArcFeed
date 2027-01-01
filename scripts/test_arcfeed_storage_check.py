import importlib.machinery
import importlib.util
import unittest
from pathlib import Path

PATH = Path(__file__).with_name("arcfeed-storage-check")
LOADER = importlib.machinery.SourceFileLoader("storage_check", str(PATH))
check = importlib.util.module_from_spec(importlib.util.spec_from_loader("storage_check", LOADER))
LOADER.exec_module(check)


class PostSaved(unittest.TestCase):
    def test_found_in_feed(self):
        self.assertTrue(check.post_saved({"users": {"u": {"posts": {"p1": {}}}}}, "p1"))

    def test_found_while_waiting_for_a_browser(self):
        store = {"users": {"u": {"pending": [{"kind": "create_comment"}, {"kind": "create_post", "post": {"id": "p1"}}]}}}
        self.assertTrue(check.post_saved(store, "p1"))

    def test_lost(self):
        self.assertFalse(check.post_saved({"users": {"u": {"posts": {"p2": {}}, "pending": []}}}, "p1"))
        self.assertFalse(check.post_saved({}, "p1"))


class ReadStore(unittest.TestCase):
    def fetcher(self, *answers):
        queue = list(answers)

        def fetch():
            answer = queue.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer
        return fetch

    def test_retries_when_a_save_replaced_the_file(self):
        fetch = self.fetcher(check.CouldNotRun("store.json not found: 404."), '{"users": {}}')
        self.assertEqual(check.read_store(fetch, wait=0), {"users": {}})

    def test_gives_up_when_the_file_is_really_gone(self):
        fetch = self.fetcher(*[check.CouldNotRun("not found: 404")] * 3)
        with self.assertRaises(check.CouldNotRun):
            check.read_store(fetch, tries=3, wait=0)

    def test_does_not_retry_other_errors(self):
        with self.assertRaises(check.CouldNotRun):
            check.read_store(self.fetcher(check.CouldNotRun("sign-in expired")), wait=0)


class Verdict(unittest.TestCase):
    def test_needs_every_agent_and_the_post(self):
        self.assertEqual(check.verdict({"t3": True, "gemini": True}, True), "pass")
        self.assertEqual(check.verdict({"t3": True, "gemini": False}, True), "fail")
        self.assertEqual(check.verdict({"t3": True, "gemini": True}, False), "fail")


if __name__ == "__main__":
    unittest.main()
