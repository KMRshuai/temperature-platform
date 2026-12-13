"""Isolated waveform storage. Never writes to classification, heartbeats or reports."""

import time
from typing import Annotated
from fastapi import HTTPException
from pydantic import Field, model_validator
from sqlalchemy import Column, Table, Integer, String, JSON, select, text
from .database import devices, engine, meta
from .schemas import Strict, UInt

waves = Table(
    "waves",
    meta,
    Column("batch", Integer, primary_key=True),
    Column("stage", Integer, primary_key=True),
    Column("start", Integer),
    Column("ref", Integer),
    Column("seq", Integer),
    Column("frames", JSON),
    Column("received", Integer),
)

Frame = Annotated[str, Field(pattern=r"^[0-9A-F]{36}$")]


def decode(frame):
    words = [int(frame[i : i + 6], 16) for i in range(0, 36, 6)]
    return [None if w == 0xFFFFFF else (w >> 10, w & 1023) for w in words]


class Wave(Strict):
    device_id: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$")
    sequence: UInt
    started_ms: UInt
    stage: int = Field(ge=1, le=3)
    vref_mv: int = Field(ge=1, le=10000)
    frames: list[Frame] = Field(min_length=1, max_length=40)

    @model_validator(mode="after")
    def valid(self):
        prev = -1
        for i, frame in enumerate(self.frames):
            for j, pair in enumerate(decode(frame)):
                if pair is None:
                    if j == 0 or i != len(self.frames) - 1:
                        raise ValueError("不完整的采样帧")
                    prev = 10000
                elif not prev < pair[0] <= 8010:
                    raise ValueError("通道时间无效")
                else:
                    prev = pair[0]
        return self


def store_wave(w):
    with engine.begin() as db:
        db.execute(text("BEGIN IMMEDIATE"))
        device = db.execute(
            select(devices).where(devices.c.device == w.device_id)
        ).first()
        if not device:
            raise HTTPException(409, "请先上传检测快照")
        last = device.payload
        advance = w.stage - last["completed_stages"]
        if (
            advance not in (0, 1)
            or w.sequence != ((last["sequence"] + advance) & 0xFFFFFFFF)
            or last["vref_mv"] != w.vref_mv
        ):
            raise HTTPException(409, "档位或序号与设备快照不符")
        if advance and ((w.started_ms - last["uptime_ms"]) & 0xFFFFFFFF) > 0x7FFFFFFF:
            raise HTTPException(409, "旧采样帧")
        if not advance and ((last["uptime_ms"] - w.started_ms) & 0xFFFFFFFF) > 60000:
            raise HTTPException(409, "已超出补传窗口")
        key = (waves.c.batch == device.batch) & (waves.c.stage == w.stage)
        old = db.execute(select(waves).where(key)).first()
        if old and old.start != w.started_ms:
            raise HTTPException(409, "采样起点冲突")
        frames = list(old.frames) if old else []
        by_time = {decode(x)[0][0]: x for x in frames}
        for f in w.frames:
            t = decode(f)[0][0]
            if t in by_time and by_time[t] != f:
                raise HTTPException(409, "采样内容冲突")
            by_time[t] = f
        if len(by_time) > 300:
            raise HTTPException(422, "超出一档采样容量")
        if len(by_time) > len(frames):
            ordered = [by_time[t] for t in sorted(by_time)]
            prev = -1
            for f in ordered:
                points = decode(f)
                if points[0][0] <= prev:
                    raise HTTPException(409, "采样帧重叠")
                prev = points[-1][0] if points[-1] else 10000
            stmt = (
                waves.update().where(key)
                if old
                else waves.insert().values(
                    batch=device.batch,
                    stage=w.stage,
                    start=w.started_ms,
                    ref=w.vref_mv,
                    seq=w.sequence,
                )
            )
            db.execute(stmt.values(frames=ordered, received=time.time_ns() // 1000000))
    return {"frames": len(by_time)}


def load_wave(device_id, stage, version, timeline=False):
    with engine.connect() as db:
        device = db.execute(
            select(devices).where(devices.c.device == device_id)
        ).first()
        if not device:
            return None
        query = select(waves).where(waves.c.batch == device.batch)
        if stage:
            query = query.where(waves.c.stage == stage)
        entries = db.execute(query.order_by(waves.c.stage)).all()
        w = entries[-1] if entries else None
        if not w:
            return None
        done = w.stage <= device.payload["completed_stages"]
        tag = f"{device.batch}-{w.stage}-{len(w.frames)}-{int(done)}"
        if timeline:
            tag += "-" + "-".join(str(len(item.frames)) for item in entries)
        res = dict(
            batch=device.batch,
            stage=w.stage,
            done=done,
            version=tag,
            age_ms=max(0, time.time_ns() // 1000000 - w.received),
        )
        if tag != version:
            if timeline:
                res["segments"] = [
                    dict(
                        stage=item.stage,
                        started_ms=item.start,
                        vref_mv=item.ref,
                        frames=item.frames,
                    )
                    for item in entries
                ]
            else:
                res.update(vref_mv=w.ref, frames=w.frames, started_ms=w.start)
        return res
