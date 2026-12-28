"""One durable in-flight callback job. Not an in-memory/background task queue."""
import hashlib
import json
import logging
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from threading import Event, Lock, Thread
from urllib.request import Request, urlopen

from pydantic import BaseModel, ConfigDict, Field, HttpUrl

logger = logging.getLogger(__name__)


class JobRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True, extra="forbid")
    job_id: str = Field(alias="jobId", pattern=r"^[A-Za-z0-9_-]{1,128}$")
    object_key: str = Field(alias="objectKey", min_length=1, max_length=1024)
    filename: str = Field(min_length=1, max_length=255)
    asset_id: str = Field(alias="assetId", pattern=r"^[A-Za-z0-9_-]{1,128}$")
    source_hash: str = Field(alias="sourceHash", pattern=r"^[a-f0-9]{64}$")
    callback_url: HttpUrl = Field(alias="callbackUrl")
    callback_token: str = Field(alias="callbackToken", min_length=32, max_length=256)
    waveform_url: HttpUrl = Field(alias="waveformUrl")


class JobConflict(Exception):
    pass


class DurableJobs:
    def __init__(self, directory: Path, process):
        import fcntl
        directory.mkdir(parents=True, exist_ok=True)
        directory.chmod(0o700)
        self.owner = (directory / "owner.lock").open("a+b")
        try:
            fcntl.flock(self.owner, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.owner.close()
            raise RuntimeError("Only one callback-worker process may own the job volume") from None
        self.database = directory / "jobs.sqlite3"
        self.process = process
        self.lock, self.wake, self.stop = Lock(), Event(), Event()
        with self.connect() as db:
            db.execute("CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, payload TEXT NOT NULL, identity TEXT NOT NULL, state TEXT NOT NULL, result TEXT)")
        self.database.chmod(0o600)
        self.thread = Thread(target=self.run, name="analysis-callback-job", daemon=True)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.database, timeout=30)
        try:
            with db:
                yield db
        finally:
            db.close()

    def start(self):
        self.thread.start()
        self.wake.set()

    def close(self):
        self.stop.set()
        self.wake.set()
        if self.thread.ident is not None:
            self.thread.join(timeout=590)
        if not self.thread.is_alive():
            self.owner.close()

    def submit(self, payload: JobRequest):
        raw = payload.model_dump(mode="json", by_alias=True)
        identity = hashlib.sha256(json.dumps({k: v for k, v in raw.items() if k != "waveformUrl"}, sort_keys=True).encode()).hexdigest()
        with self.lock, self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            existing = db.execute("SELECT identity,state FROM jobs WHERE id=?", (payload.job_id,)).fetchone()
            if existing:
                if existing[0] != identity:
                    raise JobConflict("Job identity differs")
                return existing[1]
            if db.execute("SELECT 1 FROM jobs WHERE state!='completed' LIMIT 1").fetchone():
                raise JobConflict("A callback job is already active")
            db.execute("INSERT INTO jobs(id,payload,identity,state) VALUES(?,?,?,'accepted')", (payload.job_id, json.dumps(raw), identity))
        self.wake.set()
        return "accepted"

    def status(self, job_id):
        with self.connect() as db:
            row = db.execute("SELECT state FROM jobs WHERE id=?", (job_id,)).fetchone()
        return row[0] if row else None

    def run(self):
        delay = 1
        while not self.stop.is_set():
            with self.connect() as db:
                row = db.execute("SELECT id,payload,result FROM jobs WHERE state!='completed' ORDER BY rowid LIMIT 1").fetchone()
            if not row:
                self.wake.wait(5); self.wake.clear()
                continue
            job_id, raw, result = row
            payload = JobRequest.model_validate_json(raw)
            if result is None:
                with self.connect() as db:
                    db.execute("UPDATE jobs SET state='running' WHERE id=?", (job_id,))
                try:
                    result = json.dumps(self.process(payload), allow_nan=False)
                except Exception:
                    logger.exception("Callback job analysis failed")
                    result = json.dumps({"status": "failed", "code": "ANALYSIS_FAILED", "error": "Worker analysis failed; check worker logs"})
                with self.connect() as db:
                    db.execute("UPDATE jobs SET state='delivering',result=? WHERE id=?", (result, job_id))
            try:
                body = json.dumps({"jobId": job_id, "result": json.loads(result)}).encode()
                request = Request(str(payload.callback_url), data=body, method="POST", headers={"Content-Type": "application/json", "Authorization": "Bearer " + payload.callback_token})
                with urlopen(request, timeout=60) as response:
                    acknowledgement = json.load(response)
                    if acknowledgement.get("accepted") is not True:
                        raise RuntimeError("Callback was not acknowledged")
                with self.connect() as db:
                    # Drop capabilities/signed URLs after acknowledgement. Keep
                    # only an idempotency tombstone for duplicate submissions.
                    db.execute("UPDATE jobs SET state='completed',payload='{}',result=NULL WHERE id=?", (job_id,))
                delay = 1
            except Exception:
                # Never log signed URLs, tokens or the callback response body.
                logger.warning("Analysis callback unacknowledged; durable delivery will retry")
                self.stop.wait(delay)
                delay = min(delay * 2, 300)
