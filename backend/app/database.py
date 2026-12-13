import os
import secrets
import time
from pathlib import Path
from datetime import datetime, timezone, timedelta
from dotenv import load_dotenv
from sqlalchemy import (
    create_engine,
    text,
    MetaData,
    Table,
    Column,
    Integer,
    String,
    JSON,
    UniqueConstraint,
    select,
)

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(ROOT / ".env")
DATA = Path(os.getenv("DATA_DIR") or ROOT / "data")
DATA.mkdir(exist_ok=True, parents=True)
TZ = timezone(timedelta(hours=8))
STALE = max(1, int(os.getenv("STALE_SECONDS", "30")))
TOKEN = os.getenv("UPLOAD_TOKEN")
if not TOKEN:
    key = DATA / "upload.key"
    if not key.exists():
        key.write_text(secrets.token_hex(24))
    TOKEN = key.read_text().strip()
    if not TOKEN:
        raise RuntimeError("上传密钥为空")

meta = MetaData()


def record(name, key, *extra):
    return Table(
        name, meta, key, Column("seen", Integer), Column("payload", JSON), *extra
    )


devices = record(
    "devices", Column("device", String, primary_key=True), Column("batch", Integer)
)
batches = record(
    "sessions",
    Column("id", Integer, primary_key=True),
    Column("device", String, index=True),
    Column("started", Integer),
    Column("stage", Integer),
)
shots = record(
    "snapshots",
    Column("id", Integer, primary_key=True),
    Column("batch", Integer),
    Column("seq", Integer),
    UniqueConstraint("batch", "seq"),
)
reports = record("completed", Column("batch", Integer, primary_key=True))
engine = create_engine(
    "sqlite:///" + str(DATA / "REAL.sqlite3"), connect_args={"timeout": 1}
)


def init():
    with engine.connect() as db:
        db.exec_driver_sql("PRAGMA journal_mode=WAL")
    meta.create_all(engine)


def stamp(t):
    return datetime.fromtimestamp(t, TZ).isoformat()


def save(p):
    device, seq, n = p["device_id"], p["sequence"], p["completed_stages"]
    with engine.begin() as db:
        db.execute(text("BEGIN IMMEDIATE"))
        now = int(time.time())
        where = devices.c.device == device
        old = db.execute(select(devices).where(where)).mappings().first()
        repeat = False
        if old:
            prev = old["payload"]
            batch = old["batch"]
            delta = seq - prev["sequence"]
            advance = n - prev["completed_stages"]
            reboot = p["uptime_ms"] < prev["uptime_ms"] or delta < 0
            repeat = not reboot and delta == 0
            if repeat and any(p[k] != prev[k] for k in p if k != "uptime_ms"):
                raise ValueError("同一序号的测量内容冲突")
            # A reset increments sequence too. A missed full cycle adds four.
            new = reboot or (not repeat and (advance <= 0 or delta > advance))
        else:
            new = True
        row = dict(seen=now, payload=p)
        if new:
            batch = db.execute(
                batches.insert().values(device=device, started=now, stage=n, **row)
            ).inserted_primary_key[0]
        elif not repeat:
            db.execute(
                batches.update().where(batches.c.id == batch).values(stage=n, **row)
            )
        if not repeat:
            db.execute(shots.insert().values(batch=batch, seq=seq, **row))
            if n == 3:
                db.execute(reports.insert().values(batch=batch, **row))
        stmt = (
            devices.update().where(where)
            if old
            else devices.insert().values(device=device)
        )
        db.execute(stmt.values(batch=batch, **row))
        return dict(session_id=batch, heartbeat=repeat, mode="REAL")


if __name__ == "__main__":
    init()
