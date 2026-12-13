# 多通道温度检测与智能故障诊断平台 V2.1 · 实测版

## 六路波形

[烧录与联调](firmware/烧录与联调.md) · [通信说明](docs/DATA_SCHEMA.md)

首次从旧 JSON 版升级，请同时更新 UNO、ESP 与网站。已经使用波形版 V2.0 时，电脑端只需更新网站。ESP 自带页面切换到大图需更新 ESP 固件，UNO 无需重复烧录。旧版发送的 JSON 仍可接收，但没有档内样本时不显示实测曲线。网站初次启动自动增加 waves 表。升级已有安装时先关闭旧服务，备份 data 与 .env，使用新目录并迁移这两项。请不要同时运行两个服务争用端口。

系统总览把检测进度、故障摘要和实时曲线放在一起。点击异常行或“通道详情”可查看诊断依据及完整判定顺序。历史记录、检测报告和设备管理位于右上角“更多功能”菜单，手机上点右上角三横线。

总览一次只显示一张大图，点击 IN1 至 IN6 切换通道。横轴从本轮首个有数据的档位开始累计，换档或切换通道时不归零，测量间隔保留空白。图下为该路三档平均值。默认显示平均电压，点“均压 · V”可切换至均温。全程跟随模式约每 230 ms 查询一次波形，均值和设备状态约每两秒刷新。曲线只使用设备上传的 ADC 采样帧。

## Windows 离线启动

1. 使用 Windows x64 和 Python 3.13 x64，需包含 venv 与 pip。可在联网时从 [Python 官网](https://www.python.org/downloads/windows/) 提前安装。PowerShell 执行 `py -3.13 -V` 或 `python -V` 核对版本。
2. 将 ZIP 完整解压到可写目录。双击 start_windows.bat，保持窗口开启。首次启动会创建 .venv，从 wheels 本地安装依赖，建立 data 目录和实测库，自动打开 http://127.0.0.1:8000 。日常使用无需 Node.js 或外网。关闭时在服务窗口按 Ctrl+C。
3. 未接入时显示“等待设备接入”。配置局域网和设备后，网站会自动显示实测结果。其他电脑请使用 ZIP，勿复制开发机的 .venv、data 或密钥。
4. 若启动提示端口占用，先检查是否已打开本地站点。可复制 .env.example 为 .env，修改 PORT，重启后同步调整浏览器和 ESP 地址。若提示找不到 wheel，请检查 64 位 CPython 3.13 环境。使用其他平台时需重新准备对应版本的 Python 依赖。

## 配置与维护

- 默认仅监听本机。接 ESP 前先读 [局域网部署](docs/NETWORK_DEPLOYMENT.md)。上传始终要求 Bearer 密钥，默认随机生成在 data/upload.key，也可在 .env 以 UPLOAD_TOKEN 覆盖。READ_TOKEN 用于查询和导出，启动脚本对非回环绑定要求设置此值。请分别使用独立随机 ASCII 密钥。STALE_SECONDS 默认 30。OPEN_BROWSER=0 可关闭自动打开页面。
- REAL.sqlite3 保存实测。备份前先停止服务，完整复制 data 到安全位置。密钥、.env 和数据库不要提交或公开。无需手建表，单独初始化可运行 `.venv\Scripts\python -m backend.app.database`。
- 系统总览每两秒轮询，历史列表每四秒更新。快照详情为打开时的记录，继续采集后重新打开查看。批次号仅在各自模式内唯一。设备管理为只读查看与切换。固件未提供远程控制。
- [接口](docs/API.md) · [数据与判据](docs/DATA_SCHEMA.md) · [验收记录](docs/TEST_REPORT.md)

## 源码与开发

backend/app 包含 FastAPI、SQLAlchemy 表定义、事务和 Pydantic 校验，frontend/src 为 React、TypeScript 和 ECharts。frontend/dist 为预构建站点。请使用 firmware 目录的两份新固件，原引脚和检测算法保留，另增独立波形帧。脚本在项目根目录运行。

~~~powershell
.venv\Scripts\python backend\tests\test_http.py
~~~

测试使用隔离临时目录。仅在开发前端时需要 Node.js 22.12+ 或 24 及 npm，首次安装开发依赖需网络或本地缓存。先启动后端，再运行以下命令。

~~~powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
# 停止开发服务器后重新打包
npm.cmd run build
~~~

开发代理指向 127.0.0.1:8000。打包后刷新正式站点。后端依赖锁定在 backend/requirements.txt，重新准备离线依赖可在对应 Windows 环境运行 `python -m pip download --only-binary=:all: -r backend/requirements.txt -d wheels`。

