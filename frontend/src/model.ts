export const stages = [10, 30, 60];
export const names = {
  nor: "正常",
  open: "断线",
  drift: "漂移",
  degrad: "退化",
  bias: "固差",
  empty: "空载",
  recheck: "待复测",
  pending: "待完成",
};
export type State = keyof typeof names;
export const rules = {
  open: "三档实测温度都 > 80 ℃。",
  empty:
    "三档均 < 1 ℃，或最大峰峰值 > 12 ℃，或最大峰峰值与最大绝对偏差均 > 2.5 ℃。",
  drift: "排除断线和空载后，任一档峰峰值 > 2.5 ℃。",
  nor: "排除前项后，三档绝对偏差均 ≤ 1.25 ℃。",
  degrad: "三档实测值与标准值的比值均在 (0.85, 0.98) 内，且比值极差 < 0.05。",
  bias: "三档带符号偏差的极差 < 1.5 ℃，且平均偏差的绝对值 > 1.3 ℃。",
  recheck: "未命中上述分类，请检查连接和温度源稳定性，重新测量三档。",
  pending: "三档测量完成后由 UNO 判定。",
};
export type Channel = {
  input: number;
  status: State;
  temperature_c: (number | null)[];
  span_c: (number | null)[];
  voltage_mv: (number | null)[];
};
export type DataSet = {
  device_id: string;
  sequence: number;
  uptime_ms: number;
  completed_stages: number;
  vref_mv: number;
  channels: Channel[];
};
export type Row = {
  session_id: number;
  received_at: string;
  data: DataSet;
  online?: boolean;
  age_s?: number;
  stale_seconds?: number;
  snapshots?: Row[];
};
export const blank: Channel[] = Array.from({ length: 6 }, (_, i) => ({
  input: i + 1,
  status: "pending",
  temperature_c: [null, null, null],
  voltage_mv: [null, null, null],
  span_c: [null, null, null],
}));
export const faults = ["open", "drift", "degrad", "bias"];
export const tone = (s: State) =>
  s === "nor"
    ? "cyan"
    : s === "recheck"
      ? "amber"
      : faults.includes(s)
        ? "red"
        : "gray";
export const fmt = (x: number | null | undefined, k = 2) =>
  x == null ? "—" : x.toFixed(k);
export const diff = (x: number | null, i: number) =>
  x == null ? "—" : (x > stages[i] ? "+" : "") + fmt(x - stages[i]);
export const date = (s?: string) =>
  s ? s.slice(0, 19).replace("T", " ") : "—";
export function counts(cs: Channel[]) {
  const count = (s: State) => cs.filter((c) => c.status === s).length;
  return [
    count("nor"),
    cs.filter((c) => faults.includes(c.status)).length,
    count("empty"),
    count("recheck"),
    count("pending"),
  ];
}
export async function api(path: string) {
  const headers: Record<string, string> = {};
  if (sessionStorage.access)
    headers.Authorization = "Bearer " + sessionStorage.access;
  const r = await fetch("/api/v1/" + path, {
    headers,
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  if (r.status === 401) throw Error("需要访问密钥");
  if (!r.ok) throw Error("请求失败 · HTTP " + r.status);
  if (path.startsWith("export")) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await r.blob());
    a.download = "检测数据.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  } else return r.json();
}
