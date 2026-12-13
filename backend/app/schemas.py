from typing import Literal, Annotated
from pydantic import BaseModel, ConfigDict, Field, model_validator

UInt = Annotated[int, Field(ge=0, le=4294967295)]
Triple = Annotated[list[float | None], Field(min_length=3, max_length=3)]


class Strict(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False)


class Channel(Strict):
    input: int
    temperature_c: Triple
    voltage_mv: Triple
    span_c: Triple
    status: Literal[
        "pending", "nor", "open", "drift", "degrad", "bias", "empty", "recheck"
    ]


class Reading(Strict):
    version: int = Field(alias="schema", ge=1, le=1)
    device_id: str = Field(pattern=r"^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$")
    sequence: UInt
    uptime_ms: UInt
    completed_stages: int = Field(ge=0, le=3)
    vref_mv: float = Field(gt=0, le=10000)
    channels: list[Channel] = Field(min_length=6, max_length=6)

    @model_validator(mode="after")
    def consistent(self):
        n = self.completed_stages
        for i, c in enumerate(self.channels, 1):
            if c.input != i or (c.status == "pending") != (n < 3):
                raise ValueError("通道顺序或状态与进度不符")
            for seq, limit in [
                (c.temperature_c, 200),
                (c.voltage_mv, self.vref_mv + 0.1),
                (c.span_c, 200),
            ]:
                for k, val in enumerate(seq):
                    if (val is None) != (k >= n) or (
                        val is not None and not 0 <= val <= limit
                    ):
                        raise ValueError("数值或未测量档位错误")
        return self
