# HTTP 接口 V1

地址默认 http://127.0.0.1:8000 。GET /api/health 无需认证，成功返回 {"ok":true}。其余接口前缀均为 /api/v1 。可在本机读取 /openapi.json 查看参数类型。请求与响应均采用 UTF-8。

|方法与路径|行为|
|---|---|
|POST /readings|只写 REAL。Content-Type 为 application/json，Authorization 为 Bearer 加空格和上传密钥。请求体为完整 UNO 快照，成功 200 返回 session_id、heartbeat 与 mode|
|GET /status|可带 device_id。未指定时取最近接收的设备，无数据返回 null|
|GET /devices|返回设备状态数组。每项包含 mode、session_id、received_at、age_s、online、stale_seconds 和 data|
|GET /history|返回 total 与 items，page 从 1 起，size 默认 20，最大 100。按批次编号倒序|
|GET /sessions/{session_id}|返回批次最后一次测量、started_at、received_at 和 snapshots 数组|
|GET /export.csv|按筛选导出所有匹配批次的末次测量，每批 18 行，含 UTF-8 BOM。未完成数值为空|

查询接口只读取实测库，兼容 mode=REAL，默认省略。设置 READ_TOKEN 后，查询和下载均需 Authorization: Bearer <READ_TOKEN>。上传仍使用独立 UPLOAD_TOKEN。history 与 export.csv 支持 day=YYYY-MM-DD（北京时间批次末次变化日）、device_id、session_id 和 complete=true。示例查询可在未设置 READ_TOKEN 的本机执行。

~~~powershell
Invoke-RestMethod 'http://127.0.0.1:8000/api/v1/history?complete=true&page=1&size=5'
~~~

真实上传测试只用本机保存的一行真实串口快照，以下操作会写入实测库。联调前优先运行 backend/tests/test_http.py 在隔离库验证。

~~~powershell
$key = (Get-Content -Raw data/upload.key).Trim()
Invoke-RestMethod -Method Post -Uri 'http://127.0.0.1:8000/api/v1/readings' -Headers @{Authorization="Bearer $key"} -ContentType 'application/json' -InFile '.\real-snapshot.json'
~~~

若在 .env 自定义上传密钥，应使用该值。401 表示认证失败，404 表示批次不存在，409 表示同序号内容冲突，415 或 422 表示媒体类型、参数或 JSON 不合规，503 表示存储异常。

## V2 波形接口

- POST /api/v1/wave 使用与 /readings 相同的上传鉴权。字段是 device_id、sequence（目标快照序号）、stage（1～3）、started_ms（UNO 本档起始 millis）、vref_mv 和 frames（1～40 个 36 位大写十六进制字符串，按时间排序）。每条字符串为 6 个采样字，见 DATA_SCHEMA.md。返回当前档累计帧数 frames。要求已经收到对应的起始快照或本档结束快照，不匹配返回 409。重发相同帧去重。
- GET /api/v1/wave?device_id=detector-01&stage=0 使用读取鉴权。只查询 REAL 当前批次，0 为最新有波形档位，1～3 为指定档位。返回 batch、stage、done、age_ms、version、vref_mv、frames，暂无数据返回 null。传入上次 version，在未变化时只返回元数据。
- ESP 热点本地 GET /api/wave 返回最近至多 24 个扫描帧，原 /api/status 新增 sweeps、bad_sweeps、wave_http_status。以上两条本地接口属于网关，和电脑上的 /api/v1/wave 路径不同。

## V2.1 累计时间

读取 /api/v1/wave 时可带 timeline=true，并使用默认 stage=0。数据改变时返回本批次的 segments 数组，每段包含 stage、started_ms、vref_mv、frames。started_ms 为该档开始时 UNO 的毫秒时钟。原单档查询仍可用。版本未变时只返回元数据。此变化不修改硬件上传格式。
