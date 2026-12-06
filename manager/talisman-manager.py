#!/usr/bin/env python3
"""Outbound-only local context worker; inference uses a loopback OpenAI-compatible server."""
import argparse
import json
import os
from pathlib import Path
import socket
import signal
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from context import ContextIndex, fingerprint


def http(url, body=None, token=None, timeout=25):
    headers = {"content-type": "application/json", "user-agent": "Talisman/0.1"}
    if token:
        headers["authorization"] = "Bearer " + token
    request = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None, headers=headers)
    # Do not forward credentials through redirects.
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *args):
            return None
    with urllib.request.build_opener(NoRedirect).open(request, timeout=timeout) as response:
        return json.load(response)


class Worker:
    def __init__(self, args):
        self.args = args
        self.token = Path(args.token_file).expanduser().read_text().strip()
        self.instance = str(uuid.uuid4())
        self.ready = False
        self.stop = threading.Event()
        self.calls = []
        self.state = Path(args.state_dir).expanduser()
        self.state.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.cache = sqlite3.connect(self.state / "context.sqlite3")
        self.index = ContextIndex(self.cache)

    def api(self, path, body=None):
        return http(self.args.url.rstrip("/") + path, body, self.token)

    def heartbeat(self):
        while not self.stop.is_set():
            try:
                if self.ready:
                    http(self.args.model_url.rstrip("/") + "/models", timeout=3)
                self.api("/api/manager/heartbeat", {"instance": self.instance, "host": socket.gethostname(), "model": self.args.model, "ready": self.ready})
            except Exception:
                # No request bodies, credentials, raw model output, or provider exceptions in logs.
                print("manager heartbeat unavailable", flush=True)
            self.stop.wait(5)

    def model(self, instructions, data, max_tokens=1000):
        started = time.monotonic()
        response = http(self.args.model_url.rstrip("/") + "/chat/completions", {
            "model": self.args.model, "messages": [{"role": "system", "content": instructions}, {"role": "user", "content": json.dumps(data)}],
            "temperature": 0, "max_tokens": max_tokens, "stream": False,
            "chat_template_kwargs": {"enable_thinking": False},
        }, timeout=100)
        self.calls.append({"seconds": round(time.monotonic() - started, 3), "usage": response.get("usage", {})})
        choice = response["choices"][0]
        if choice.get("finish_reason") == "length":
            raise ValueError("generation exceeded its budget")
        content = choice["message"]["content"].strip()
        if content.startswith("```"):
            import re
            content = re.sub(r"^```(?:json)?\s*|\s*```$", "", content)
        result = json.loads(content)
        if not isinstance(result, dict):
            raise ValueError("expected JSON object")
        return result

    def sync_notes(self):
        # Retry a moving mirror; no context is produced from mixed pagination versions.
        for _ in range(3):
            notes, after, version, first, consistent = [], "", None, True, True
            while True:
                page = self.api("/api/manager/notes?after=" + urllib.parse.quote(after, safe=""))
                if not first and version != page["version"]:
                    consistent = False
                    break
                first, version = False, page["version"]
                notes.extend(page["notes"])
                after = page["next"]
                if not after:
                    break
            if consistent:
                self.index.update(notes, version)
                return
        raise ValueError("mirror changed during sync")

    def execute(self, job):
        self.calls = []
        body = {"instance": self.instance, "id": job["id"], "lease": job["lease"]}
        started = time.monotonic()
        try:
            if job["kind"] == "context":
                self.sync_notes()
                result = self.index.context(job["request"], self.model)
            elif job["kind"] == "summary":
                r = job["request"]
                result = self.model(r["instructions"] + "\nRequired JSON schema:\n" + json.dumps(r["schema"]), r["input"], r["max_tokens"])
                if not all(k in result for k in r["schema"]["required"]):
                    raise ValueError("incomplete summary")
            else:
                raise ValueError("unknown inference task")
            body.update(result=result, usage={"calls": self.calls, "seconds": round(time.monotonic() - started, 3)})
            self.api("/api/manager/done", body)
            outcome = "done"
        except Exception as error:
            try:
                self.api("/api/manager/done", {**{k: body[k] for k in ("instance", "id", "lease")}, "error": True})
            except Exception:
                pass
            if isinstance(error, (urllib.error.URLError, TimeoutError, ConnectionError)):
                self.ready = False
            outcome = "failed"
        record = {"job": job["id"], "kind": job["kind"], "outcome": outcome, "model": self.args.model, "calls": self.calls,
                  "query_hash": fingerprint(job["request"]), "seconds": round(time.monotonic() - started, 3), "at": time.time()}
        with (self.state / "metrics.jsonl").open("a") as f:
            f.write(json.dumps(record) + "\n")
        print(job["kind"], job["id"], outcome, flush=True)

    def run(self):
        threading.Thread(target=self.heartbeat, daemon=True).start()
        last_sync, next_probe, next_summary = 0, 0, 0
        try:
            while True:
                try:
                    if not self.ready:
                        if time.monotonic() < next_probe:
                            time.sleep(2)
                            continue
                        if self.model('Return JSON only: {"ready":true}', "Readiness check", 32).get("ready") is not True:
                            raise ValueError("model not ready")
                        self.ready = True
                        self.api("/api/manager/heartbeat", {"instance": self.instance, "host": socket.gethostname(), "model": self.args.model, "ready": True})
                    job = self.api("/api/manager/claim", {"instance": self.instance}).get("job")
                    if job:
                        self.execute(job)
                        last_sync = time.monotonic()
                        continue
                    if time.monotonic() - last_sync > 60:
                        self.sync_notes()
                        last_sync = time.monotonic()
                    if time.monotonic() >= next_summary:
                        try:
                            self.calls = []
                            changed = self.index.refresh_one(self.model)
                            if changed:
                                with (self.state / "metrics.jsonl").open("a") as f:
                                    f.write(json.dumps({"kind": "hub_summary", "model": self.args.model, "calls": self.calls, "mirror_version": self.index.version, "at": time.time()}) + "\n")
                        except (ValueError, KeyError):
                            print("hub summary rejected; source notes remain authoritative", flush=True)
                        finally:
                            next_summary = time.monotonic() + 10
                    time.sleep(1)
                except Exception:
                    self.ready = False
                    next_probe = time.monotonic() + 15
                    print("manager retrying after a local model or connection failure", flush=True)
                    time.sleep(2)
        finally:
            self.ready = False
            self.stop.set()
            try:
                self.api("/api/manager/heartbeat", {"instance": self.instance, "ready": False})
            except Exception:
                pass


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--url", required=True)
    p.add_argument("--token-file", required=True)
    p.add_argument("--model-url", default="http://127.0.0.1:8766/v1")
    p.add_argument("--model", required=True)
    p.add_argument("--state-dir", default="~/.local/state/talisman-manager")
    args = p.parse_args()
    cloud, local = urllib.parse.urlparse(args.url), urllib.parse.urlparse(args.model_url)
    if cloud.scheme != "https" or cloud.username or cloud.password:
        p.error("--url must be an HTTPS endpoint without embedded credentials")
    if local.scheme != "http" or local.hostname not in ("127.0.0.1", "localhost", "::1") or local.username or local.password:
        p.error("--model-url must be an HTTP loopback endpoint")
    def stop(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, stop)
    try:
        Worker(args).run()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
