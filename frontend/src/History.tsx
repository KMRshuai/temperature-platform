import { useState, useEffect } from "react";
import { Download, Printer } from "lucide-react";
import { api, Row, date, counts, names, fmt } from "./model";
import { Report, Detail } from "./Details";

export function History({
  complete,
  ids,
}: {
  complete: boolean;
  ids: string[];
}) {
  const [day, D] = useState(""),
    [device, V] = useState(""),
    [id, I] = useState(""),
    [page, P] = useState(1);
  const [rows, R] = useState<Row[]>([]),
    [total, T] = useState(0),
    [pair, B] = useState<Row[]>([]),
    [one, O] = useState<Row>(),
    [err, E] = useState("");
  const q =
    "complete=" +
    complete +
    (day ? "&day=" + day : "") +
    (device ? "&device_id=" + device : "") +
    (id ? "&session_id=" + id : "");
  useEffect(() => {
    let alive = true;
    const poll = () =>
      api("history?" + q + "&page=" + page + "&size=10")
        .then((x) => {
          if (alive) {
            R(x.items);
            T(x.total);
            E("");
          }
        })
        .catch((e) => alive && E(e.message));
    poll();
    const timer = setInterval(poll, 4000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [q, page]);
  const csv = (query: string) =>
    api("export.csv?" + query).catch((e) => alert(e.message));
  if (one)
    return (
      <>
        <div className="tools">
          <button onClick={() => O(undefined)}>返回列表</button>
          <button onClick={() => csv("session_id=" + one.session_id)}>
            <Download />
            导出批次 CSV
          </button>
          {one.data.completed_stages === 3 && (
            <button className="primary" onClick={() => window.print()}>
              <Printer />
              打印 / 保存 PDF
            </button>
          )}
        </div>
        <Report row={one} />
        <div className="noprint">
          <h2>已接收快照</h2>
          <div className="tools">
            {one.snapshots?.map((s) => (
              <button
                key={s.data.sequence}
                onClick={() =>
                  O({ ...one, data: s.data, received_at: s.received_at })
                }
              >
                {s.data.completed_stages}/3 · 序号 {s.data.sequence}
              </button>
            ))}
          </div>
          {one.data.channels.map((c) => (
            <Detail key={c.input} c={c} />
          ))}
        </div>
      </>
    );
  return (
    <>
      <div className="tools" onChange={() => P(1)}>
        <input
          aria-label="检测日期"
          type="date"
          value={day}
          onChange={(e) => D(e.target.value)}
        />
        <select value={device} onChange={(e) => V(e.target.value)}>
          <option value="">全部设备</option>
          {ids.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <input
          placeholder="批次编号"
          inputMode="numeric"
          value={id}
          onChange={(e) => I(e.target.value.replace(/\D/g, "").slice(0, 10))}
        />
        <button
          onClick={() => {
            D("");
            V("");
            I("");
            P(1);
            B([]);
          }}
        >
          重置
        </button>
        <button onClick={() => csv(q)}>
          <Download />
          导出批次 CSV
        </button>
      </div>
      {err && <p>{err}</p>}
      <article className="scroll">
        <table>
          <thead>
            <tr>
              <th>对比</th>
              <th>批次</th>
              <th>设备</th>
              <th>最近测量接收时间</th>
              <th>进度</th>
              <th>正常 / 故障 / 空载 / 复测</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.session_id}>
                <td>
                  <input
                    type="checkbox"
                    checked={pair.some((a) => a.session_id === r.session_id)}
                    onChange={(e) =>
                      B(
                        e.target.checked
                          ? [...pair.slice(-1), r]
                          : pair.filter((a) => a.session_id !== r.session_id),
                      )
                    }
                  />
                </td>
                <td>#{r.session_id}</td>
                <td>{r.data.device_id}</td>
                <td>{date(r.received_at)}</td>
                <td>{r.data.completed_stages}/3</td>
                <td>{counts(r.data.channels).slice(0, 4).join(" / ")}</td>
                <td>
                  <button
                    onClick={() =>
                      api("sessions/" + r.session_id)
                        .then(O)
                        .catch((e) => E(e.message))
                    }
                  >
                    {complete ? "查看报告" : "详情"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length && (
          <p>暂无符合条件的{complete ? "完整检测报告" : "记录"}</p>
        )}
      </article>
      <div className="tools">
        共 {total} 条 · 勾选两批对比
        <button disabled={page === 1} onClick={() => P(page - 1)}>
          上一页
        </button>
        {page}
        <button disabled={page * 10 >= total} onClick={() => P(page + 1)}>
          下一页
        </button>
      </div>
      {pair.length === 2 && (
        <article className="scroll">
          <table>
            <thead>
              <tr>
                <th>输入</th>
                {pair.map((r) => (
                  <th key={r.session_id}>
                    #{r.session_id} · 10 / 30 / 60 ℃ · 判定
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pair[0].data.channels.map((c, i) => (
                <tr key={i}>
                  <td>IN{c.input}</td>
                  {pair.map((r) => {
                    const x = r.data.channels[i];
                    return (
                      <td key={r.session_id}>
                        {x.temperature_c.map((v) => fmt(v)).join(" / ")}　
                        {names[x.status]}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </article>
      )}
    </>
  );
}
