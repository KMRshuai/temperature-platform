# 公网部署

这是原温度平台的 GitHub 上传副本，附加 Docker 运行入口。
网页、快照 API、波形 API、历史和导出功能由同一个 Python 服务提供。

## 部署参数

将整个目录作为仓库根目录。选择支持 Docker 和持久化目录的托管服务，使用根目录 Dockerfile。
服务监听平台设置的 PORT，默认 8000。健康检查路径为 /api/health。
设置独立随机的 READ_TOKEN 和 UPLOAD_TOKEN 为服务环境变量。读取与上传使用不同密钥。
将持久化磁盘挂载到 /data。数据库与生成的上传密钥保存在该目录。
服务对外入口应使用 HTTPS。数据库需要持久化存储，需核对选定服务的套餐和磁盘政策。

## 当前验证范围

本地已检查 Python 源码语法、Docker 构建所需文件及前端预构建资源引用。
当前电脑没有 Docker，本次尚未构建或运行该容器。公网部署状态以托管平台返回结果为准。
本地离线 wheels 是 Windows 包，部署到 Linux 容器时通过 requirements.txt 安装对应平台依赖。

## 网关对接

平台快照入口为 /api/v1/readings，波形入口为 /api/v1/wave。
网关使用上传密钥，以 Authorization: Bearer 携带。
项目现有 ESP 固件发送 HTTP 请求，对接公网 HTTPS 时需增加证书验证与 TLS 客户端支持。
网站查询密钥由访问者在网页提示中输入，上传密钥保存在设备配置和服务环境变量中。
GitHub Pages 的静态托管能力适合独立前端，当前同源 Python 服务的 Docker 入口适合完整平台。
