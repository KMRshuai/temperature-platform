import {
  Check,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  Unplug,
  Waves,
  TrendingDown,
  MoveVertical,
  Clock3,
} from "lucide-react";

import { Row, Channel, counts, stages, names, faults, tone } from "./model";

const symbols = {
  nor: CircleCheck,
  open: Unplug,
  drift: Waves,
  degrad: TrendingDown,
  bias: MoveVertical,
  recheck: CircleHelp,
  empty: CircleDashed,
  pending: Clock3,
};
const reason = {
  open: "三档读数都接近满量程",
  drift: "测量时温度波动过大",
  degrad: "温度读数按比例偏低",
  bias: "三档读数有相近的固定偏差",
  recheck: "请重新测量三档温度",
  empty: "请核对空载通道",
  nor: "三档温度在允许范围内",
  pending: "等待完成三档测量",
};

export function Attention({
  cs,
  open,
}: {
  cs: Channel[];
  open: (n: number) => void;
}) {
  const items = cs.filter(
    (c) => faults.includes(c.status) || c.status === "recheck",
  );
  return (
    <div className="attention">
      {items.map((c) => {
        const Icon = symbols[c.status];
        return (
          <button
            className={tone(c.status)}
            key={c.input}
            onClick={() => open(c.input - 1)}
          >
            <Icon />
            <b>IN{c.input}</b>
            <strong>{names[c.status]}</strong>
            <span>{reason[c.status]}</span>
            <ChevronRight />
          </button>
        );
      })}
    </div>
  );
}

export function Overview({
  cs,
  n,
  open,
  row,
  cached,
}: {
  cs: Channel[];
  n: number;
  open: (n: number) => void;
  row?: Row;
  cached: boolean;
}) {
  const [normal, fault, empty, recheck] = counts(cs);
  const done = n === 3;
  const sectors = [...cs].sort(
    (a, b) =>
      [
        "nor",
        "open",
        "drift",
        "degrad",
        "bias",
        "recheck",
        "empty",
        "pending",
      ].indexOf(a.status) -
      [
        "nor",
        "open",
        "drift",
        "degrad",
        "bias",
        "recheck",
        "empty",
        "pending",
      ].indexOf(b.status),
  );
  const received = !!row;
  const headline = !received ? (
    "等待设备接入"
  ) : !done ? (
    n === 0 ? (
      "等待首档结果"
    ) : (
      "三档测量中"
    )
  ) : fault ? (
    <>
      发现 <em>{fault} 路故障</em>
    </>
  ) : recheck ? (
    recheck + " 路待复测"
  ) : normal === 6 ? (
    "六路全部正常"
  ) : empty === 6 ? (
    "六路均为空载"
  ) : (
    "未检出故障"
  );
  return (
    <>
      <section className="result">
        <div className="ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            {sectors.map((c, i) => (
              <circle
                key={i}
                cx="60"
                cy="60"
                r="52"
                fill="none"
                pathLength="360"
                strokeDasharray="56 304"
                strokeWidth="12"
                transform={"rotate(" + (i * 60 - 88) + " 60 60)"}
                className={tone(c.status)}
              />
            ))}
          </svg>
          <div>
            <b>6</b>输入通道
          </div>
        </div>
        <div className="verdict">
          <div className="progress">
            {done ? <CircleCheck /> : <Clock3 />}
            {cached ? "上次检测" : done ? "检测完成" : "检测进度"}　{n}/3 档
          </div>
          <h2>{headline}</h2>
          {done ? (
            <div className="totals">
              {[normal, fault, empty, recheck].map(
                (v, i) =>
                  v > 0 && (
                    <span
                      key={i}
                      className={["cyan", "red", "gray", "amber"][i]}
                    >
                      <i />
                      {["正常", "故障", "空载", "待复测"][i]} {v} 路
                    </span>
                  ),
              )}
            </div>
          ) : (
            <p>
              {received
                ? "待完成 " + stages[n] + " ℃ 档，三档完成后显示判定。"
                : "收到 ESP-01S 上传的数据后，曲线将自动更新。"}
            </p>
          )}
        </div>
        {fault || recheck ? (
          <Attention cs={cs} open={open} />
        ) : (
          <div className="steps">
            {stages.map((s, i) => (
              <div key={s} className={i < n ? "ready" : ""}>
                <b>{i < n ? <Check /> : i + 1}</b>
                {s} ℃
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}
