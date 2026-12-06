import importlib.util
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch
from tempfile import TemporaryDirectory
from types import SimpleNamespace


spec = importlib.util.spec_from_file_location("manager_worker", Path(__file__).with_name("talisman-manager.py"))
worker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(worker)


class Tests(unittest.TestCase):
    def test_identifies_client_and_keeps_token_in_header(self):
        with patch.object(worker.urllib.request, "build_opener") as factory:
            factory.return_value.open.return_value = io.BytesIO(json.dumps({"ok": True}).encode())
            self.assertEqual(worker.http("https://example.test", {"ready": True}, "test-token"), {"ok": True})
            request = factory.return_value.open.call_args.args[0]
            self.assertEqual(request.get_header("User-agent"), "Talisman/0.1")
            self.assertEqual(request.get_header("Authorization"), "Bearer test-token")
            self.assertNotIn(b"test-token", request.data)

    def test_bad_selection_fails_one_job_without_disabling_a_healthy_model(self):
        with TemporaryDirectory() as folder:
            instance = worker.Worker.__new__(worker.Worker)
            instance.ready, instance.instance = True, "test-instance"
            instance.args = SimpleNamespace(model="local")
            instance.state = Path(folder)
            instance.sync_notes = lambda: None
            instance.api = lambda *args: {"ok": True}
            instance.index = SimpleNamespace(context=lambda *args: (_ for _ in ()).throw(ValueError("invalid selected ID")))
            instance.execute({"id": "test-job", "lease": "test-lease", "kind": "context", "request": {"query": "Sensitive personal question"}})
            self.assertTrue(instance.ready)
            metrics = (instance.state / "metrics.jsonl").read_text()
            self.assertNotIn("Sensitive personal question", metrics)
            self.assertEqual(json.loads(metrics)["outcome"], "failed")


if __name__ == "__main__":
    unittest.main()
