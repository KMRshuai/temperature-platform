"""Run in a disposable directory on a random loopback port."""

import concurrent.futures
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
import time
import unittest
from urllib.request import Request, urlopen
from urllib.error import HTTPError

here = Path(__file__).resolve().parent
samples = [json.loads(x) for x in (here / "firmware.jsonl").read_text().splitlines()]
token = secrets.token_hex(16)


class HTTP(unittest.TestCase):
    def test_cycle(self):
        with tempfile.TemporaryDirectory() as tmp:
            with socket.socket() as sock:
                sock.bind(("127.0.0.1", 0))
                port = sock.getsockname()[1]
            root = f"http://127.0.0.1:{port}/api/"
            env = dict(
                os.environ,
                DATA_DIR=tmp,
                UPLOAD_TOKEN=token,
                READ_TOKEN="test-read",
                STALE_SECONDS="1",
            )
            p = subprocess.Popen(
                [
                    sys.executable,
                    "-m",
                    "uvicorn",
                    "backend.app.main:app",
                    "--port",
                    str(port),
                    "--log-level",
                    "error",
                ],
                env=env,
                cwd=here.parents[1],
            )
            try:
                for _ in range(60):
                    try:
                        if json.load(urlopen(root + "health"))["ok"]:
                            break
                    except OSError:
                        time.sleep(0.1)
                self.run_checks(root + "v1/")
                self.assertFalse((Path(tmp) / "DEMO.sqlite3").exists())
            finally:
                p.terminate()
                p.wait(timeout=10)
                # On Windows the venv launcher can exit before SQLite handles close.
                time.sleep(0.6)

    def run_checks(self, url):
        def call(path="readings", data=None, key=None, code=200):
            headers = {
                "Content-Type": "application/json",
                "Authorization": "Bearer "
                + (key or (token if path == "readings" else "test-read")),
            }
            if isinstance(data, dict):
                data = json.dumps(data).encode()
            try:
                with urlopen(Request(url + path, data, headers), timeout=3) as r:
                    self.assertEqual(code, r.status)
                    return (
                        r.read().decode("utf-8-sig")
                        if path.startswith("export")
                        else json.load(r)
                    )
            except HTTPError as e:
                with e:
                    e.read()
                    self.assertEqual(code, e.code)

        self.assertIsNone(call("status"))
        call("devices", key="bad", code=401)
        call(data=samples[0], key="bad", code=401)
        call(data=b"{", code=422)
        for patch in [
            dict(schema=2),
            dict(device_id="DEMO-01"),
            dict(channels=[]),
            dict(completed_stages=3),
            dict(data=samples[0]),
            dict(sequence=-1),
        ]:
            call(data={**samples[0], **patch}, code=422)
        call("demo?scene=fault", b"", code=405)
        call("history?mode=DEMO", code=422)
        call("devices?mode=DEMO", code=422)
        self.assertEqual(call("history")["total"], 0)
        for i, s in enumerate(samples):
            result = call(data=s)
            self.assertEqual(result["session_id"], 1)
            self.assertEqual(result["heartbeat"], i == 4)
            self.assertEqual(call("status")["data"], s)
        with concurrent.futures.ThreadPoolExecutor(6) as pool:
            self.assertTrue(
                all(
                    x["heartbeat"]
                    for x in pool.map(lambda _: call(data=samples[-1]), range(12))
                )
            )
        self.assertEqual(len(call("sessions/1")["snapshots"]), 4)
        self.assertEqual(call("history?complete=true")["total"], 1)
        self.assertEqual(len(call("export.csv?session_id=1").splitlines()), 19)
        call(data=dict(samples[-1], vref_mv=5000), code=409)
        self.assertEqual(
            call(data=dict(samples[0], sequence=5, uptime_ms=50000))["session_id"], 2
        )
        self.assertEqual(call(data=samples[0])["session_id"], 3)
        self.assertEqual(call(data=samples[3])["session_id"], 3)
        self.assertEqual(
            call(data=dict(samples[3], sequence=8, uptime_ms=81000))["session_id"], 4
        )
        day = call("status")["received_at"][:10]
        self.assertEqual(
            call("history?day=" + day + "&device_id=detector-01&size=1&page=2")[
                "items"
            ][0]["session_id"],
            3,
        )
        self.assertEqual(call("history?session_id=2")["total"], 1)
        self.assertEqual(call("history?device_id=missing")["total"], 0)
        call("sessions/9000", code=404)
        self.assertTrue(call("status")["online"])
        time.sleep(2.1)
        self.assertFalse(call("status")["online"])
        call(data=dict(samples[3], sequence=8, uptime_ms=91000))
        self.assertTrue(call("devices")[0]["online"])
        self.assertEqual(
            call(data=dict(samples[3], sequence=8, uptime_ms=31000))["session_id"], 5
        )


if __name__ == "__main__":
    unittest.main(verbosity=2)

