# ESP-01S 与 Windows 局域网联调

## 先识别网络

交付时本机当前连接的 Authentication 为 WPA2-Enterprise。这只能确认本机当时的无线连接。未确认目标校网的全部 SSID、EAP 类型、终端准入或客户端隔离策略。没有记录网络名称、学号或密码。

在目标网络运行 `netsh wlan show interfaces`，查看 Authentication / 身份验证。Enterprise 指向 802.1X，向学校网管确认 EAP、证书和设备注册要求。若先连接开放网络或个人密钥网络，再跳出浏览器登录页，则还存在门户认证。两类机制也可能共存。

当前网关仅调用 WiFi.begin(SSID, password)，没有企业身份、EAP、证书或网页登录流程。当前固件不能直接完成这些认证。不要把学校密码当作个人热点密钥。可申请学校的 IoT 专网或合规设备注册服务。若需企业认证，应另行评估网关及固件支持并取得学校许可。本次只增补测量遥测和网页功能。参阅 [Microsoft EAP](https://learn.microsoft.com/en-us/windows-server/networking/technologies/extensible-authentication-protocol/network-access) 和 [ESP8266 Station](https://arduino-esp8266.readthedocs.io/en/latest/esp8266wifi/station-class.html)。

## 推荐联调路径

1. 使用获准的独立 2.4 GHz WPA2-Personal 路由器或允许终端互访的热点。无需互联网。电脑与 ESP 接入同一可互访网段，关闭自有路由器的访客隔离或改用普通网络。建议避开 ESP 自建热点网段 192.168.4.0/24。为电脑保留稳定地址。ESP 本地 AP 页面仍在，单连其 AP 无法让网关上传，代码还会检查 STA 连接。
2. 电脑运行 ipconfig 查看对应网卡 IPv4。复制 .env.example 为 .env，HOST_IP 改成该 IPv4，PORT 保持 8000，另设 READ_TOKEN，可用 `python -c "import secrets;print(secrets.token_hex(24))"` 生成。不要复用上传密钥。重启脚本。网页按提示输入查询密钥，仅当前标签页会话保存。切勿在投屏时展示密钥。
3. 仅在可信专用网络开放端口。先以 Get-NetConnectionProfile 确认类型。以下管理员 PowerShell 仅供本人授权的专用网，替换示例地址。若仅需固定设备可把 LocalSubnet 收紧到授权 IP。不要关闭防火墙或将学校公共网络标为专用。

~~~powershell
New-NetFirewallRule -Name TempDetector8000 -DisplayName "Temperature detector LAN" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8000 -LocalAddress 192.168.1.100 -RemoteAddress LocalSubnet -Profile Private
# 联调结束后撤销本条规则
Remove-NetFirewallRule -Name TempDetector8000
~~~

参阅 [Microsoft 防火墙规则](https://learn.microsoft.com/en-us/powershell/module/netsecurity/new-netfirewallrule)。本次未更改本机防火墙。HTTP 会明文传输数据和密钥。仅适用于可信隔离网络，禁止端口映射到公网。网关当前不处理 HTTPS 证书验证，不能直接替换成 https 地址。

4. 用同一网络的另一台电脑执行 `Test-NetConnection 192.168.1.100 -Port 8000`，或手机打开 http://192.168.1.100:8000/api/health ，确认 ok 为 true，再访问根路径。失败时先核对实际 IP、服务监听、网段、隔离和防火墙。
5. 在个人私有网关副本中设置 WIFI_SSID 与 WIFI_PASSWORD 为获准的专用网络参数，UPLOAD_URL 为 `http://192.168.1.100:8000/api/v1/readings`，UPLOAD_TOKEN 为 data/upload.key 内容或已配置的 UPLOAD_TOKEN，不加 Bearer 前缀。替换示例地址。原说明示例少了 /v1，不能照抄。localhost 指向 ESP 自己。勿公开配置后的源码。建议替换网关出厂示例 AP 口令。按原说明使用 ESP8266 Core 3.1.2、Generic ESP8266 Module、1 MB、DOUT、80 MHz 和 ArduinoJson 6.21.5 烧录网关。同时烧录 firmware 下新版 UNO 程序，详见 [烧录与联调](../firmware/烧录与联调.md)。接线、电平分压、独立供电、共地及烧录断线按原接线说明核对，115200 单向发送。
6. 手机连接 ESP 自建热点，访问 http://192.168.4.1/api/status ，检查 wifi_connected、upload_enabled 为 true，data 有内容，age_s 更新。http_status 为 2xx 表示最近一次请求成功，仍需核对设备号、最近接收时间和进度。0 表示尚未尝试，负值检查连接和 HTTP 地址，401 检查密钥，404 检查路径，422 检查协议，503 检查数据库。invalid_packets 增长时按原说明检查串口。新序号快照立即尝试上传，同一快照重试间隔至少 10 秒，快照 HTTP 超时设为 1500 ms。波形分批单独转发，检查 wave_http_status。断网只缓存最新快照和有限波形，重启丢失缓存。LED、LCD 和网页时间不必同步。
7. 结束后恢复 HOST_IP=127.0.0.1 并重启，撤销临时规则。
