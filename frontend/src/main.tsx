import { useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  Menu,
  ArrowLeft,
  History as Clock,
  FileText,
  Cpu,
  X,
  Clock3,
} from "lucide-react";
import { api, blank, date, Row } from "./model";
import { WaveViewer } from "./Voltage";

import { Detail } from "./Details";
import { History } from "./History";
import "./style.css";

import { Overview } from "./Overview";
const pages = {
  overview: "系统总览",
  history: "历史记录",
  reports: "检测报告",
  devices: "设备管理",
};
type Page = keyof typeof pages;
const links = [
  ["history", Clock],
  ["reports", FileText],
  ["devices", Cpu],
] as const;

function More({ page, go }: { page: Page; go: (p: Page) => void }) {
  const [open, setOpen] = useState(false);
  const nav = useRef<HTMLElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!nav.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  return (
    <nav
      className="more"
      ref={nav}
      aria-label="辅助功能"
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        ref={trigger}
        aria-label="更多功能"
        aria-expanded={open}
        aria-controls="more-links"
        onClick={() => setOpen(!open)}
      >
        <Menu />
        <span>更多功能</span>
      </button>
      <div id="more-links" hidden={!open}>
        {links.map(([id, Icon]) => (
          <button
            key={id}
            aria-current={page === id ? "page" : undefined}
            onClick={() => {
              setOpen(false);
              trigger.current?.focus();
              go(id);
            }}
          >
            <Icon />
            {pages[id]}
          </button>
        ))}
      </div>
    </nav>
  );
}
function Time() {
  const [now, N] = useState(new Date());
  useEffect(() => {
    const timer = setInterval(() => N(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <time>
      <Clock3 />
      {now.toLocaleString("sv-SE")}
    </time>
  );
}
function App() {
  const [page, P] = useState<Page>("overview"),
    [rows, R] = useState<Row[]>([]),
    [device, D] = useState(""),
    [error, E] = useState(""),
    [pick, K] = useState(-1);
  useEffect(() => {
    let active = true,
      timer: number;
    async function refresh() {
      try {
        const list = await api("devices");
        if (active) {
          R(list);
          E("");
        }
      } catch (e) {
        if (active)
          E(
            (e as Error).message === "需要访问密钥"
              ? "需要访问密钥"
              : "服务连接中断 · 正在重试，当前为缓存数据",
          );
      }
      if (active) timer = window.setTimeout(refresh, 2000);
    }
    refresh();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") K(-1);
    };
    window.addEventListener("keydown", escape);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener("keydown", escape);
    };
  }, []);
  const row = rows.find((x) => x.data.device_id === device) ?? rows[0],
    d = row?.data,
    cs = d?.channels ?? blank,
    n = d?.completed_stages ?? 0;

  const go = (p: Page) => {
    P(p);
    window.scrollTo(0, 0);
  };
  const [channel, setChannel] = useState(0);
  const connection = error
    ? "连接中断"
    : !d
      ? "等待接入"
      : row.online
        ? "设备在线"
        : "离线 · 数据过期";
  return (
    <>
      <header>
        <div className="logo">
          <Activity />
        </div>
        <h1>多通道温度检测与智能故障诊断平台</h1>
        <Time />
        <More page={page} go={go} />
      </header>
      <main>
        <section className="heading">
          {page !== "overview" && (
            <button className="back" onClick={() => go("overview")}>
              <ArrowLeft />
              返回总览
            </button>
          )}
          <h2>{pages[page]}</h2>
          {page === "overview" && (
            <>
              <span
                className={"badge " + (row?.online && !error ? "cyan" : "gray")}
              >
                <i />
                {connection}
              </span>
              {d &&
                (rows.length > 1 ? (
                  <select
                    aria-label="选择设备"
                    value={d.device_id}
                    onChange={(e) => D(e.target.value)}
                  >
                    {rows.map((x) => (
                      <option key={x.data.device_id}>{x.data.device_id}</option>
                    ))}
                  </select>
                ) : (
                  <span>{d.device_id}</span>
                ))}
              {row && <small>最近接收　{date(row.received_at)}</small>}
            </>
          )}
        </section>
        {error && (
          <article className="red">
            {error}{" "}
            {error === "需要访问密钥" && (
              <button
                onClick={() => {
                  sessionStorage.access = prompt("输入 READ_TOKEN") || "";
                  location.reload();
                }}
              >
                输入密钥
              </button>
            )}
          </article>
        )}
        {page === "overview" && (
          <>
            <Overview
              key="summary"
              cs={cs}
              n={n}
              open={K}
              row={row}
              cached={!!error || (!!d && !row.online)}
            />
            <WaveViewer
              key={(d?.device_id ?? "") + ":" + row?.session_id}
              row={row}
              cs={cs}
              open={K}
              channel={channel}
              choose={setChannel}
            />
          </>
        )}
        {(page === "history" || page === "reports") && (
          <History
            key={page}
            complete={page === "reports"}
            ids={rows.map((x) => x.data.device_id)}
          />
        )}
        {page === "devices" && (
          <>
            <article>
              <h3>ESP-01S 接入</h3>
              <p>POST　http://〈电脑局域网 IPv4〉:8000/api/v1/readings</p>
              <p>
                请让 ESP-01S
                与电脑接入同一局域网，并在固件中配置电脑地址和上传密钥。收到首个快照后，总览会自动显示设备。
              </p>
            </article>
            {rows.map((r) => (
              <article key={r.data.device_id}>
                <h3>
                  {r.data.device_id} ·{" "}
                  {error ? "未知" : r.online ? "在线" : "离线"}
                </h3>
                <p>
                  批次 #{r.session_id}　序号 {r.data.sequence}　运行{" "}
                  {r.data.uptime_ms} ms　参考电压 {r.data.vref_mv} mV
                </p>
                <p>
                  最近接收 {date(r.received_at)}　距今 {r.age_s} 秒　过期阈值{" "}
                  {r.stale_seconds} 秒
                </p>
                <button
                  onClick={() => {
                    D(r.data.device_id);
                    go("overview");
                  }}
                >
                  查看总览
                </button>
              </article>
            ))}
          </>
        )}
      </main>
      {pick >= 0 && (
        <div className="overlay" onClick={() => K(-1)}>
          <div
            role="dialog"
            aria-label={"IN" + (pick + 1) + " 通道详情"}
            onClick={(e) => e.stopPropagation()}
          >
            <button aria-label="关闭" onClick={() => K(-1)}>
              <X />
            </button>
            <Detail c={cs[pick]} showRules />
          </div>
        </div>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
