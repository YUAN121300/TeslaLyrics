# TeslaLyrics · 随声

**让车机自带的 Apple Music 继续播放，浏览器跟着音乐滚动歌词。** 唱到哪一句就点哪一句，只对齐歌词，不改变音乐进度。

[在线体验](https://yuan121300.github.io/TeslaLyrics/) · [English](README.en.md) · [安装](#安装) · [常见问题](#常见问题) · [MIT](LICENSE)

[![随声在线演示，专辑封面与同步滚动歌词](screenshots/demo.png)](https://yuan121300.github.io/TeslaLyrics/)

## 先试再装

打开 [无声演示](https://yuan121300.github.io/TeslaLyrics/)，点播放、暂停、上一首或下一首。在「校准」里选择不同的模拟时间轴，或直接点一句歌词。演示使用两首原创示例，所有交互都在浏览器中完成，无需 Tesla 账户、车辆或服务器。

要显示自己车里的歌曲，需要在已有 TeslaMate 的 Docker 主机上部署。每个车主使用自己的 TeslaMate 登录状态。行驶时请由乘客查看和操作，驾驶员请停车后使用。

## 实车版能做什么

- 自动匹配当前歌曲、歌手、封面、进度与播放状态。保留原车播放器和方向盘控制。
- 同步查询 LRCLIB、酷狗音乐和网易云音乐，优先显示先匹配到的时间轴。支持简繁体匹配、手动换源和导入 UTF-8 LRC。
- 有中文译文时自动显示双语，点右下角「翻译」切换，浏览器会记住偏好。可在演示里切到第二首歌体验。译文取自网易云已有的同步翻译或同时间戳的双语 LRC。手动指定来源时只补匹配的行，找不到译文时保留原文。无需翻译服务或 API Key。
- 点歌词校准，或以 0.5 秒为单位微调。选源和偏移按歌曲、来源保存在当前浏览器。
- 自动识别 TeslaMate 容器。多车账户可按 TeslaMate 本地编号切换，也可只开放指定车辆。

**适用范围** 已在中国区 Model Y 的原生 Apple Music 上验证播放数据读取，适配目标为 TeslaMate 4.5.0。多车交互使用模拟数据测试。海外账户、其他车型及其他版本尚未实车验证。项目依赖 TeslaMate 内部接口，升级后可能需要适配。网络或车端延迟可能让切歌晚几秒显示。暂不支持车机原生 Spotify 或远程控制。

**手机蓝牙（实验性）**　在 `.env` 设置 `ENABLE_BLUETOOTH=true` 后重新运行下面的安装命令。手机连接车机蓝牙并播放，车机切到蓝牙音频。仅当车辆上报歌名和歌手时匹配歌词，无法限定手机应用。其他播放器的曲目信息也可能被页面访问者和已启用的音乐服务看到。缺少时长时隐藏进度条，进度缺失或卡住时显示估算，点句对齐只在这次估算期间生效。支持蓝牙文本标识及来源码 `8`。已在实车上验证歌名、歌手、播放进度与切歌，缺失进度时的估算仅经模拟测试。

## 安装

在运行 TeslaMate 的同一台 Docker 主机上操作。需要 Git、Docker Engine 和 Compose v2 或更新版本。

**权限说明** 启用实车模式会把 Docker 套接字挂载给单独的 reader 容器。即使挂载为只读，该权限仍相当于主机管理权限。请先阅读 [安全说明](SECURITY.md)。reader 禁用容器网络，网页容器不挂载 Docker 套接字。应用不需要你粘贴 Tesla 密码或令牌。

```sh
git clone https://github.com/YUAN121300/TeslaLyrics.git
cd TeslaLyrics
docker compose --profile teslamate up -d --build
```

在主机上打开 [本机页面](http://127.0.0.1:8774/)。首页会检测连接、列出可用车辆。单车自动进入，多车可在右上角切换。车机开始播放后再打开歌词页。没有 Git 时也可下载 [源码压缩包](https://github.com/YUAN121300/TeslaLyrics/archive/refs/heads/main.zip)，在解压目录中运行最后一条命令。

只想在本机试用时执行 `docker compose up -d --build`，然后选择「体验示例」。此模式不启动 reader。切换回纯演示前先执行 `docker compose --profile teslamate down`。

### 车机如何访问

默认只监听部署主机的回环地址。车机里的 127.0.0.1 指向车机自身。根据使用场景配置访问方式，首次部署可复制配置模板。

```sh
cp .env.example .env
chmod 600 .env
```

- **车机自带流量**。准备一个指向自家服务器的域名。设置 `PUBLIC_HOST` 为该域名，`ACCESS_PASSWORD` 为至少 16 个字符的独立密码。用 [Caddy 示例](ops/Caddyfile.example) 或现有 HTTPS 反向代理转发到同一主机的 8774 端口。车机打开自己的 HTTPS 地址，用户名为 `lyrics`。请勿直接开放 Docker、TeslaMate 或未加密的网页端口。
- **同一可信局域网**。将 `BIND_ADDRESS` 设为服务器的局域网 IP。只有确认允许该网络中的其他人读取当前曲目时，才设置 `ALLOW_PUBLIC=true`。使用浏览器访问服务器 IP 与端口。不要通过明文 HTTP 发送密码。

修改后执行 `docker compose --profile teslamate up -d --build`。需要长期启用实车模式时，可在 .env 中取消 `COMPOSE_PROFILES=teslamate` 的注释，以后可直接执行 `docker compose up -d --build`。

### 可选设置

| 配置项 | 用途 |
| --- | --- |
| `TESLAMATE_CONTAINER` | 自定义镜像、多个实例或检测失败时，填写实际容器名 |
| `CAR_ID` | 限定 TeslaMate 本地数字编号，不要填 VIN |
| `DOCKER_SOCKET` | 默认 /var/run/docker.sock，按宿主机路径调整 |
| `PORT` | 默认 8774，仅改变宿主机端口 |
| `ENABLE_BLUETOOTH` | 默认 false。设为 true 后读取有歌名和歌手的蓝牙媒体 |
| `LYRICS_SOURCES` | 默认 lrclib,kugou,netease。可用逗号指定子集，none 仅导入本地歌词 |
| `COVER_ART` | 设为 false 关闭 Apple 封面查询 |

## 常见问题

**找不到 TeslaMate**　运行 `docker ps --format '{{.Names}} {{.Image}}'`，确认目标容器与本项目使用同一 Docker 守护进程。自动检测按 teslamate/teslamate 镜像匹配，其他镜像请指定容器名。若只看到「尚未启用车辆读取」，检查启动命令中的 profile。

**一直等待播放**　确认 TeslaMate 能读取车辆，车机屏幕已打开，使用原生 Apple Music，或已启用蓝牙且车机能显示歌名和歌手。应用不会唤醒车辆。暂时无法查询时会自动重试，遇到限流会延长间隔。浏览器隐藏后停止发起新轮询。

**没有同步歌词**　部分现场版、翻唱或新发行歌曲没有时间轴。先重试，再尝试导入本地 LRC。若匹配了其他版本，在「校准」中更换来源。点击歌词时以该句开始演唱的时刻为准。

**更新或停止**　更新时执行 `git pull --ff-only`，再运行安装时的 Compose 命令。停止时执行 `docker compose --profile teslamate down`。

<details><summary>查看手机界面</summary>

<img src="screenshots/mobile.png" width="300" alt="移动端夜间示例" />

</details>

## 隐私与许可

实车服务查询曲目时，会向启用的歌词服务发送歌名、歌手，部分查询还包含时长。封面来自 Apple 搜索。可关闭所有第三方曲目查询。自托管服务使用内存缓存，浏览器会保存校准与导入的 LRC。请勿公开车主信息、凭据或原始车辆响应。

项目原创部分按 [MIT](LICENSE) 开源。简繁体字表取自 [OpenCC 1.1.9](https://github.com/BYVoid/OpenCC/tree/ver.1.1.9)，保留其 [Apache-2.0 许可](data/OpenCC-LICENSE)。[TeslaMate](https://github.com/teslamate-org/teslamate) 由用户另行安装。第三方歌词、专辑封面和商标归各权利人所有，不随 MIT 许可授权。请遵守各服务的使用条款。项目与 Tesla、Apple、TeslaMate 及歌词平台无隶属关系。

开发者可使用 Node.js 22+ 运行 `npm test`。浏览器测试另需 Chrome 与 Playwright，详见 [英文说明](README.en.md#development)。
