import {
  Channel,
  State,
  Row,
  names,
  rules,
  stages,
  fmt,
  diff,
  tone,
  counts,
  date,
  faults,
} from "./model";
export function Badge({ c }: { c: Channel }) {
  return (
    <span className={"badge " + tone(c.status)}>
      <i />
      {names[c.status]}
    </span>
  );
}
export function Detail({
  c,
  showRules = false,
}: {
  c: Channel;
  showRules?: boolean;
}) {
  const t = c.temperature_c as number[],
    d = t.map((v, i) => v - stages[i]),
    r = t.map((v, i) => v / stages[i]);
  const range = (a: number[]) => Math.max(...a) - Math.min(...a);
  return (
    <article>
      <h3>
        IN{c.input} <Badge c={c} />
        <small>status · {c.status}</small>
      </h3>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "标准 ℃",
                "实测 ℃",
                "偏差 ℃",
                "峰峰值 ℃",
                "ADC 均压 mV",
                "实测 / 标准",
              ].map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {stages.map((x, i) => (
              <tr key={x}>
                <td>{x}</td>
                <td>{fmt(t[i])}</td>
                <td>{diff(t[i], i)}</td>
                <td>{fmt(c.span_c[i])}</td>
                <td>{fmt(c.voltage_mv[i], 1)}</td>
                <td>{t[i] == null ? "—" : fmt(r[i], 3)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.status !== "pending" && (
        <p>
          最大峰峰值 {fmt(Math.max(...(c.span_c as number[])))} ℃　最大绝对偏差{" "}
          {fmt(Math.max(...d.map(Math.abs)))} ℃　比值极差 {fmt(range(r), 3)}
          　偏差极差 {fmt(range(d))} ℃　平均偏差{" "}
          {fmt(d.reduce((a, b) => a + b) / 3)} ℃
        </p>
      )}
      <p>
        <b className={tone(c.status)}>判定依据　</b>
        {rules[c.status]}
      </p>
      {showRules && (
        <details>
          <summary>查看固件判定顺序与条件</summary>
          <p>
            断线 → 空载 → 漂移 → 正常 → 退化 → 固差 →
            待复测。命中即返回，显示值经过舍入，以固件 status 为准。
          </p>

          {(Object.keys(rules) as State[]).map((k) => (
            <p key={k}>
              {names[k]}　{rules[k]}
            </p>
          ))}
        </details>
      )}
    </article>
  );
}
export function Report({ row }: { row: Row }) {
  const cs = row.data.channels,
    [n, f, e, r, p] = counts(cs);
  return (
    <article className="report">
      <h2>{p ? "检测快照" : "六路温度检测报告"}</h2>
      <p>
        {row.data.device_id}　批次 #{row.session_id}　接收时间{" "}
        {date(row.received_at)}　进度 {row.data.completed_stages}/3
      </p>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>输入</th>
              {stages.map((t) => (
                <th key={t}>{t} ℃ 实测 / 偏差</th>
              ))}
              <th>判定</th>
            </tr>
          </thead>
          <tbody>
            {cs.map((c) => (
              <tr key={c.input}>
                <td>IN{c.input}</td>
                {c.temperature_c.map((t, i) => (
                  <td key={i}>
                    {fmt(t)} / {diff(t, i)}
                  </td>
                ))}
                <td>
                  {names[c.status]} · {c.status}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        正常 {n} 路　故障 {f} 路　空载 {e} 路　待复测 {r} 路　待完成 {p} 路
      </p>
      <p>
        检测结论　
        {p
          ? "测量尚未完成。"
          : f
            ? cs
                .filter((c) => faults.includes(c.status))
                .map((c) => "IN" + c.input + " " + names[c.status])
                .join("，") + "。"
            : "未检出明确故障。"}
        {r > 0 && "存在待复测通道，请重新检测。"}
        {e > 0 && "请核对空载输入。"}
      </p>
    </article>
  );
}
