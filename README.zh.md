[English](README.md) | 简体中文

# 101Movies

极简风格的电影、剧集与动漫浏览及 HLS 播放器，纯原生 TypeScript 和 CSS 编写，无任何 UI 框架。适配手机、平板、桌面端、PWA 以及老旧智能电视浏览器。

![101Movies Preview](docs/preview.png)

## 核心功能

| | 功能 | 说明 |
| :---: | :--- | :--- |
| <img src="docs/icons/preview.svg" width="36" height="36" alt="进度条帧预览" /> | **进度条视频预览**<br><sub>桌面端</sub> | 类似 YouTube 的进度条悬停与拖动画面预览，直接在进度条上方显示缩略帧。 |
| <img src="docs/icons/surround.svg" width="36" height="36" alt="5.1 / 7.1 环绕声上混" /> | **5.1 / 7.1 环绕声**<br><sub>桌面端 · 6 声道及以上扬声器</sub> | 基于原生 Web Audio `AudioWorklet`（`FreeSurround`）实现实时环绕声上混，原生全屏下无需浏览器插件即可生效，自动记忆开关状态，原生多声道片源自动直通。 |
| <img src="docs/icons/ai-upscale.svg" width="36" height="36" alt="AI 视频超分" /> | **AI 视频超分**<br><sub>桌面端 · WebGPU / WebGL2</sub> | 实时 2× Anime4K 画质增强，自动识别动漫与真人影片并匹配对应模型。 |
| <img src="docs/icons/danmaku.svg" width="36" height="36" alt="弹幕功能" /> | **轻量弹幕**<br><sub>桌面端 · 中文界面</sub> | 基于 2D Canvas 的轻量级弹幕渲染层，仅在画面上方区域显示，不遮挡字幕。 |
| <img src="docs/icons/episodes.svg" width="36" height="36" alt="多季剧集与动漫整合" /> | **多季剧集与动漫整合**<br><sub>统一播放页</sub> | 自动将多季剧集与番剧整合到同一页面，支持快捷下一集按钮、自动连播以及精确断点续播。 |
| <img src="docs/icons/sync.svg" width="36" height="36" alt="跨设备同步" /> | **跨设备同步**<br><sub>历史与收藏</sub> | 通过临时 4 位同步码在手机、电脑与智能电视间同步观看历史（含播放进度）和收藏列表，无需注册账号。 |
| <img src="docs/icons/servers.svg" width="36" height="36" alt="多源无缝切换" /> | **多源无缝切换**<br><sub>HLS 多线路聚合</sub> | 聚合多个 HLS 播放源，支持起播智能容灾切换、播放中同源断线恢复以及手动「换源匹配」。 |
| <img src="docs/icons/adfilter.svg" width="36" height="36" alt="HLS 切片广告过滤" /> | **HLS 切片广告过滤**<br><sub>在线演示生效</sub> | 直接过滤 `.m3u8` 视频流中的插播切片广告（为防止上游源针对性绕过，过滤规则保持闭源，在在线演示中可直接体验）。 |

## 设计亮点

* 纯黑 `#000000` OLED 极简界面，支持 TMDB 热门趋势、年度榜单与搜索
* 无广告弹窗、无需账号、无用户追踪
* 内置 English 与简体中文双语界面
* 纯原生 TypeScript 与 CSS（零 UI 框架），完整适配键盘与电视遥控器操作（兼容 Samsung Tizen 4.0 / Chromium 56）

![101Movies Social Preview](public/og-image.png)

## 本地运行

需要 Node.js 20+ 以及一个免费的 [TMDB API 密钥](https://www.themoviedb.org/settings/api)。

```bash
npm install
```

创建 `.env` 文件，填入你自己的 TMDB 密钥和 VOD 视频源 JSON：

```env
TMDB_API_KEY=your_tmdb_api_key
VOD_SITES_JSON='[{"id":"example","name":"Server 1","api":"https://example.com/api.php/provide/vod","enabled":true,"tier":3}]'

# 可选：用于 /api/vod/proxy 签名鉴权的独立密钥
# VOD_PROXY_SECRET=your_random_secret

# 可选：自建 danmu_api 接口地址，用于开启桌面端中文弹幕
# DANMU_API_URL=https://your-danmu-instance.example.com/token
```

```bash
npm run dev
```

## 免责声明

本仓库仅包含前端界面以及元数据与播放工具代码，不托管、不存储也不内置任何视频文件或第三方播放源。自行部署时请提供你自己的 API 密钥与接口地址。

## 开源协议

[AGPL-3.0](LICENSE)
