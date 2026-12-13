import { useEffect, useMemo, useRef, useState } from "react";
import * as ec from "echarts/core";
import { LineChart } from "echarts/charts";
import {
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
} from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import { ArrowUpRight } from "lucide-react";
import { api, Channel, Row, fmt, stages, tone, names } from "./model";
ec.use([
  LineChart,
  GridComponent,
  TooltipComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

type Point = [number, number | null];
type Segment = { stage: number; start: number; series: Point[][] };
type FrameSet = {
  stage: number;
  started_ms: number;
  frames: string[];
  vref_mv: number;
};
type Wave = { segments: Segment[]; done: boolean; age_ms: number };
// Unsigned subtraction keeps the UNO clock continuous through millis() rollover.
function unpack(sets: FrameSet[]): Segment[] {
  return sets.map((w) => {
    const start = ((w.started_ms - sets[0].started_ms) >>> 0) / 1000;
    const series = Array.from({ length: 6 }, () => [] as Point[]);
    for (const line of w.frames)
      series.forEach((a, j) => {
        const word = parseInt(line.slice(6 * j, 6 * j + 6), 16);
        if (word === 0xffffff) return;
        const x = start + (word >> 10) / 1000,
          y = ((word & 1023) * w.vref_mv) / 1023000;
        const last = a.at(-1);
        if (last && x - last[0] > 0.095) a.push([(x + last[0]) / 2, null]);
        a.push([x, y]);
      });
    return { stage: w.stage, start, series };
  });
}

function endOf(s: Segment) {
  return Math.max(s.start, ...s.series.map((a) => a.at(-1)?.[0] ?? s.start));
}
function Trace({
  segments,
  channel,
  color,
  end,
}: {
  segments: Segment[];
  channel: number;
  color: string;
  end: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<ec.EChartsType | null>(null);
  useEffect(() => {
    const c = (chart.current = ec.init(el.current!));
    const axisLabel = { fontSize: 12, color: "#666b61", hideOverlap: true };
    c.setOption({
      animation: false,
      grid: { left: 57, right: 25, top: 27, bottom: 34 },
      tooltip: {
        trigger: "axis",
        confine: true,
        axisPointer: { snap: true },
        formatter: (v: any[]) => {
          const point = v.find((x) => x.value[1] != null);
          return point
            ? point.seriesName +
                "　" +
                fmt(point.value[0], 3) +
                " s　" +
                fmt(point.value[1], 4) +
                " V"
            : "";
        },
      },
      xAxis: {
        type: "value",
        min: 0,
        splitNumber: 7,
        axisTick: { show: false },
        axisLabel: {
          ...axisLabel,
          formatter: (v: number) => Number(v.toFixed(2)) + " s",
          margin: 11,
        },
        axisLine: { onZero: false, lineStyle: { color: "#ccc6b7" } },
        splitLine: { lineStyle: { color: "#eeeae0" } },
      },
      yAxis: {
        type: "value",
        name: "电压 (V)",
        nameGap: 11,
        nameTextStyle: { color: "#646b61", align: "center" },
        scale: true,
        axisLabel: { ...axisLabel, formatter: (v: number) => v.toFixed(3) },
        splitLine: { lineStyle: { type: "dashed", color: "#dedacb" } },
      },
    });
    const obs = new ResizeObserver(() => c.resize());
    obs.observe(el.current!);
    return () => {
      obs.disconnect();
      c.dispose();
      chart.current = null;
    };
  }, []);
  useEffect(() => {
    const ys = segments.flatMap((s) =>
      s.series[channel].flatMap((p) => (p[1] == null ? [] : [p[1]])),
    );
    const lo = ys.length ? Math.min(...ys) : 0,
      hi = ys.length ? Math.max(...ys) : 5;
    const step =
      [0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5].find(
        (x) => x * 6 >= hi - lo + 0.003,
      ) ?? 5;
    const bottom = Math.max(0, Math.floor((lo - 0.001) / step) * step);
    const top = Math.max(
      bottom + step * 3,
      ys.length ? Math.ceil((hi + 0.001) / step) * step : 5,
    );
    const start = segments[0]?.start ?? 0;
    const limit = segments.length ? Math.max(start + 0.25, end) : 8;
    chart.current?.setOption(
      {
        xAxis: {
          min: start,
          max: limit,
          splitNumber: el.current!.clientWidth < 540 ? 4 : 8,
        },
        yAxis: { min: bottom, max: top, interval: step },
        series: segments.map((s) => ({
          id: "stage" + s.stage,
          name: stages[s.stage - 1] + " ℃",
          type: "line",
          data: s.series[channel],
          showSymbol: s.series[channel].length === 1,
          smooth: false,
          connectNulls: false,
          itemStyle: { color },
          lineStyle: { width: 2, color },
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { type: "dashed", color: "#bbb6a7", width: 1 },
            label: { show: false },
            data: segments.length > 1 ? [{ xAxis: s.start }] : [],
          },
        })),
      },
      { replaceMerge: ["series"] },
    );
  }, [segments, channel, color, end]);
  return (
    <div
      className="trace"
      ref={el}
      data-start={segments[0]?.start || 0}
      data-end={end}
    />
  );
}

export function WaveViewer({
  row,
  cs,
  open,
  channel,
  choose,
}: {
  row?: Row;
  cs: Channel[];
  open: (j: number) => void;
  channel: number;
  choose: (i: number) => void;
}) {
  const [wave, setWave] = useState<Wave>();
  const [error, fail] = useState(false);
  const [choice, select] = useState(0);
  const [temperature, unit] = useState(false);
  const n = row?.data.completed_stages ?? 0;
  const device = row?.data.device_id;
  useEffect(() => {
    let alive = true,
      timer: number;
    if (!row) return;
    let tag = "";
    async function refresh() {
      try {
        const r = await api(
          "wave?timeline=true&device_id=" +
            encodeURIComponent(device!) +
            "&version=" +
            tag,
        );
        if (!alive) return;
        fail(false);
        if (!r || r.batch !== row?.session_id) {
          tag = "";
          setWave(undefined);
        } else if (r.segments) {
          tag = r.version;
          setWave({
            segments: unpack(r.segments),
            done: r.done,
            age_ms: r.age_ms,
          });
        } else setWave((old) => old && { ...old, age_ms: r.age_ms });
      } catch {
        if (alive) fail(true);
      }
      if (alive) timer = window.setTimeout(refresh, 230);
    }
    refresh();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [device, row?.session_id]);
  const latest = wave?.segments.at(-1);
  const index = latest?.stage ?? 0;
  useEffect(() => {
    select(0);
  }, [index]);
  const zoom = choice !== 0;
  const segments = useMemo(
    () => wave?.segments.filter((s) => !choice || s.stage === choice) ?? [],
    [wave?.segments, choice],
  );
  const current = segments.at(-1);
  const waiting = latest && index < 3 && wave?.done && row?.online && !error;
  const end = current
    ? endOf(current) + (!zoom && waiting ? wave!.age_ms / 1000 : 0)
    : 0;
  const live = latest && !wave?.done && !error && wave!.age_ms < 1600;
  const label = error
    ? "连接中断"
    : zoom
      ? "回看"
      : live
        ? "采集中"
        : latest && !wave?.done
          ? "采样中断"
          : latest
            ? index === 3
              ? "已完成"
              : "等待下一档"
            : "等待波形";
  const c = cs[channel];
  const last = current?.series[channel].at(-1)?.[1];
  const color =
    c.status === "recheck"
      ? "#af6c10"
      : tone(c.status) === "red"
        ? "#c7442d"
        : c.status === "empty"
          ? "#79776e"
          : "#0b8062";
  return (
    <section className="waveview">
      <div className="wavebar">
        <div className="channelPicker" role="group" aria-label="选择输入通道">
          {cs.map((x, i) => (
            <button
              key={x.input}
              aria-pressed={channel === i}
              className={tone(x.status)}
              onClick={() => choose(i)}
              title={names[x.status]}
            >
              <i />
              IN{x.input}
            </button>
          ))}
        </div>
        <div className="wavecontrols">
          <select
            aria-label="回看档位"
            disabled={!wave?.segments.length}
            value={choice}
            onChange={(e) => select(+e.target.value)}
          >
            <option value={0}>全程跟随</option>
            {stages.map((t, i) => (
              <option
                key={t}
                value={i + 1}
                disabled={!wave?.segments.some((s) => s.stage === i + 1)}
              >
                {t} ℃ 档放大
              </option>
            ))}
          </select>
          <button
            onClick={() => unit(!temperature)}
            title="切换平均电压与平均温度"
          >
            {temperature ? "均温 · ℃" : "均压 · V"}
          </button>
        </div>
      </div>
      <article className="card inputchart">
        <div className="tracehead">
          <b>IN{channel + 1}</b>
          <span className="instant" style={{ color }}>
            {last != null ? fmt(last, 4) + " V" : "— V"}
          </span>
          {row && (
            <span className={"badge " + tone(c.status)}>{names[c.status]}</span>
          )}
          <span className="timeInfo">
            {row && (
              <>
                {current ? stages[current.stage - 1] + " ℃ · " : ""}
                {label}　{fmt(end, 1)} s
              </>
            )}
          </span>
          <button
            className="inspect"
            disabled={!row}
            onClick={() => open(channel)}
          >
            通道详情
            <ArrowUpRight />
          </button>
        </div>
        <div className="tracebox">
          <Trace
            segments={segments}
            channel={channel}
            color={color}
            end={end}
          />
          {segments.length > 1 && (
            <div className="plotLabels">
              {segments.map((s) => {
                const mid = (s.start + endOf(s)) / 2;
                return (
                  <span key={s.stage} style={{ left: (mid / end) * 100 + "%" }}>
                    {stages[s.stage - 1]} ℃
                  </span>
                );
              })}
            </div>
          )}
          {last == null && (
            <small>
              <span>
                {error ? "连接中断" : n ? "暂无采样波形" : "等待采样"}
              </span>
            </small>
          )}
        </div>
        <div className="averages">
          {stages.map((t, k) => {
            const v = temperature ? c.temperature_c[k] : c.voltage_mv[k];
            return (
              <div key={k}>
                <small>{t} ℃ 档</small>
                <strong title={v == null ? "未测量" : undefined}>
                  {v == null ? "—" : temperature ? fmt(v) : fmt(v / 1000, 4)}
                </strong>
                {v != null && <small>{temperature ? "℃" : "V"}</small>}
              </div>
            );
          })}
        </div>
      </article>
    </section>
  );
}
