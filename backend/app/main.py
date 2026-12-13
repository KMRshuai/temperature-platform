import csv
import io
import os
import secrets
import time
from datetime import date, datetime
from typing import Literal
from fastapi import FastAPI, HTTPException, Header, Query, Depends, Response, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, func, text
from sqlalchemy.exc import SQLAlchemyError
from .database import (
    ROOT,
    TOKEN,
    STALE,
    TZ,
    init,
    devices,
    batches,
    shots,
    reports,
    engine,
    save,
    stamp,
)
from .schemas import Reading
from .waves import Wave, store_wave, load_wave

init()
app = FastAPI(title="六路检测 API", docs_url=None, redoc_url=None)
V = "/api/v1"
Mode = Literal["REAL"]


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    return JSONResponse(
        {"detail": "参数或快照不符合协议", "fields": [e["loc"] for e in exc.errors()]},
        422,
    )


@app.exception_handler(SQLAlchemyError)
async def db_error(request, exc):
    return JSONResponse({"detail": "数据库暂不可用"}, 503)


def check(key, header):
    if key and not secrets.compare_digest(
        ("Bearer " + key).encode(), (header or "").encode()
    ):
        raise HTTPException(401, "访问密钥不正确")


def reader(authorization: str | None = Header(None)):
    check(os.getenv("READ_TOKEN"), authorization)


read = [Depends(reader)]


@app.get("/api/health")
def health():
    with engine.connect() as db:
        db.execute(text("SELECT 1 FROM sessions LIMIT 1"))
    return {"ok": True}


@app.post(V + "/readings")
def upload(body: Reading, request: Request, authorization: str | None = Header(None)):
    check(TOKEN, authorization)
    if (
        request.headers.get("content-type", "").split(";")[0].lower()
        != "application/json"
    ):
        raise HTTPException(415)
    if body.device_id.lower().startswith("demo-"):
        raise HTTPException(422, "设备编号使用了保留前缀")
    try:
        return save(body.model_dump(by_alias=True))
    except ValueError as e:
        raise HTTPException(409, str(e))


@app.post(V + "/wave")
def wave_upload(body: Wave, authorization: str | None = Header(None)):
    check(TOKEN, authorization)
    return store_wave(body)


@app.get(V + "/wave", dependencies=read)
def fetch_wave(
    device_id: str,
    stage: int = Query(0, ge=0, le=3),
    version: str = "",
    timeline: bool = False,
):
    return load_wave(device_id, stage, version, timeline)


def live(row, mode):
    if row is None:
        return None
    age = max(0, int(time.time()) - row.seen)
    return dict(
        mode=mode,
        session_id=row.batch,
        received_at=stamp(row.seen),
        age_s=age,
        online=age <= STALE,
        stale_seconds=STALE,
        data=row.payload,
    )


@app.get(V + "/status", dependencies=read)
def status(mode: Mode = "REAL", device_id: str | None = None):
    q = select(devices).order_by(devices.c.seen.desc())
    if device_id:
        q = q.where(devices.c.device == device_id)
    with engine.connect() as db:
        return live(db.execute(q).first(), mode)


@app.get(V + "/devices", dependencies=read)
def listing(mode: Mode = "REAL"):
    with engine.connect() as db:
        return [
            live(r, mode)
            for r in db.execute(select(devices).order_by(devices.c.device))
        ]


def filtered(
    device_id: str | None = None,
    session_id: int | None = None,
    day: date | None = None,
    complete: bool = False,
):
    q = select(batches)
    if device_id:
        q = q.where(batches.c.device == device_id)
    if session_id is not None:
        q = q.where(batches.c.id == session_id)
    if day:
        start = int(datetime.combine(day, datetime.min.time(), TZ).timestamp())
        q = q.where(batches.c.seen >= start, batches.c.seen < start + 86400)
    if complete:
        q = q.where(batches.c.id.in_(select(reports.c.batch)))
    return q.order_by(batches.c.id.desc())


def batch(r, mode):
    return dict(
        mode=mode,
        session_id=r.id,
        started_at=stamp(r.started),
        received_at=stamp(r.seen),
        data=r.payload,
    )


@app.get(V + "/history", dependencies=read)
def history(
    mode: Mode = "REAL",
    page: int = Query(1, ge=1, le=10000000),
    size: int = Query(20, ge=1, le=100),
    q=Depends(filtered),
):
    with engine.connect() as db:
        total = db.scalar(select(func.count()).select_from(q.subquery()))
        return dict(
            total=total,
            items=[
                batch(r, mode)
                for r in db.execute(q.limit(size).offset((page - 1) * size))
            ],
        )


@app.get(V + "/sessions/{session_id}", dependencies=read)
def detail(session_id: int, mode: Mode = "REAL"):
    with engine.connect() as db:
        r = db.execute(select(batches).where(batches.c.id == session_id)).first()
        if r is None:
            raise HTTPException(404, "批次不存在")
        return dict(
            **batch(r, mode),
            snapshots=[
                dict(received_at=stamp(s.seen), data=s.payload)
                for s in db.execute(
                    select(shots)
                    .where(shots.c.batch == session_id)
                    .order_by(shots.c.id)
                )
            ],
        )


@app.get(V + "/export.csv", dependencies=read)
def export(mode: Mode = "REAL", q=Depends(filtered)):
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        "模式 批次 接收时间 设备 序号 进度 通道 判定 标准℃ 实测℃ 偏差℃ ADC均压mV 峰峰值℃".split()
    )
    with engine.connect() as db:
        for r in db.execute(q):
            p = r.payload
            for c in p["channels"]:
                for i, t in enumerate([10, 30, 60]):
                    v = c["temperature_c"][i]
                    writer.writerow(
                        [
                            mode,
                            r.id,
                            stamp(r.seen),
                            r.device,
                            p["sequence"],
                            r.stage,
                            "IN" + str(c["input"]),
                            c["status"],
                            t,
                            v,
                            None if v is None else round(v - t, 2),
                            c["voltage_mv"][i],
                            c["span_c"][i],
                        ]
                    )
    return Response(
        out.getvalue().encode("utf-8-sig"),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename={mode}.csv"},
    )


dist = ROOT / "frontend/dist"
if dist.exists():
    app.mount("/", StaticFiles(directory=dist, html=True))
