"""Smoke test actual SCRAM disposable launcher without exposing credentials."""
import json
import os
from pathlib import Path
import selectors
import signal
import socket
import stat
import subprocess
import time
import urllib.request

ROOT = Path(__file__).resolve().parents[1]


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


dbport, httpport = free_port(), free_port()
while dbport == httpport:
    httpport = free_port()
env = dict(os.environ, DECISION_REGISTER_DB_PORT=str(dbport), DECISION_REGISTER_PORT=str(httpport))
process = subprocess.Popen(
    ["bash", "scripts/run-decision-register-local.sh"], cwd=ROOT, env=env,
    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True, bufsize=0,
)
actor_file = None
output = []
try:
    with selectors.DefaultSelector() as selection:
        selection.register(process.stdout, selectors.EVENT_READ)
        deadline = time.monotonic() + 25
        while time.monotonic() < deadline:
            if not selection.select(timeout=0.5):
                continue
            line = process.stdout.readline().decode().strip()
            if not line and process.poll() is not None:
                break
            output.append(line)
            if line.startswith("Disposable fictional actor tokens"):
                actor_file = Path(line.split(": ", 1)[1])
            if line.startswith("Local fictional Decision Register:"):
                break
        else:
            raise AssertionError("Disposable launcher did not start in time")
    assert actor_file and actor_file.exists()
    assert stat.S_IMODE(actor_file.stat().st_mode) == 0o600
    actors = json.loads(actor_file.read_text())
    assert len(actors) == 2 and actors[0]["token"] != actors[1]["token"]
    assert all(a["token"] not in "\n".join(output) for a in actors)
    psql = str(Path(os.environ["PG_BIN_DIR"]) / "psql") if os.environ.get("PG_BIN_DIR") else "psql"
    no_password = dict(os.environ, PGPASSFILE="/dev/null")
    no_password.pop("PGPASSWORD", None)
    for role in ("decision_register_admin", "decision_register_backend"):
        client = subprocess.run(
            [psql, "-X", "-w", "-h", "127.0.0.1", "-p", str(dbport), "-U", role,
             "-d", "decision_register_demo", "-c", "SELECT 1"],
            env=no_password, capture_output=True, timeout=5,
        )
        assert client.returncode != 0, "Passwordless TCP connection must fail"
        assert b"password" in client.stderr.lower(), "Expected password authentication refusal"
    origin = f"http://127.0.0.1:{httpport}/api/decision-register/v1"
    health = json.load(urllib.request.urlopen(origin + "/health", timeout=5))
    assert health["status"] == "LOCAL_RESEARCH"
    req = urllib.request.Request(origin + "/session",
                                 headers={"Authorization": "Bearer " + actors[0]["token"]})
    session = json.load(urllib.request.urlopen(req, timeout=5))
    assert session["actor"]["id"] == "demo-author"
    assert session["actor"]["roles"] == ["author"]
    assert actors[0]["token"] not in json.dumps(session)
finally:
    if process.poll() is None:
        os.killpg(process.pid, signal.SIGTERM)
    try:
        process.wait(timeout=12)
    except subprocess.TimeoutExpired:
        os.killpg(process.pid, signal.SIGKILL)
        process.wait(timeout=5)
        raise AssertionError("Disposable launcher did not shut down")
assert actor_file and not actor_file.exists(), "Disposable actor file must be removed at shutdown"
print("PASS: SCRAM rejects passwordless admin/runtime, local HTTP auth works, temporary actor file removed.")
