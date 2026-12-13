[English](README.md) | 简体中文

# 101Movies

极简风格的电影、剧集与动漫浏览及 HLS 播放器，纯原生 TypeScript 和 CSS 编写，无任何 UI 框架。适配手机、平板、桌面端、PWA 以及老旧智能电视浏览器。

![101Movies Preview](docs/preview.png)

## 播放器功能

![101Movies 播放器控制栏](docs/ui-player-controls.svg)

* **进度条视频预览** *(桌面端)*：类似 YouTube 的进度条悬停与拖动画面预览，直接在进度条上方显示缩略帧。
* **5.1 / 7.1 环绕声上混** *(桌面端，6 声道及以上扬声器)*：基于原生 Web Audio `AudioWorklet`（`FreeSurround`）实现实时环绕声上混，原生全屏下无需浏览器插件即可生效，自动记忆开关状态，遇到原生多声道片源自动直通。
* **AI 视频超分** *(桌面端，WebGPU / WebGL2)*：实时 2× Anime4K 画质增强，自动识别动漫与真人影片并切换对应模型。
* **轻量弹幕** *(桌面端，仅中文界面)*：基于 2D Canvas 的轻量级弹幕渲染层，仅显示在画面上方区域，不遮挡字幕。

## 多季整合、多源切换与跨设备同步

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/ui-episodes.svg" width="100%" alt="多季整合与多源切换界面" />
      <p><strong>多季整合与多源无缝切换</strong><br/>自动将多季剧集与番剧整合在同一播放页，提供下一集按钮、自动连播与精确断点续播。聚合多个 HLS 播放源，支持起播智能容灾、播放中同源断线恢复以及手动「切换匹配资源」。</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/ui-sync.svg" width="100%" alt="免账号 4 位码跨设备同步界面" />
      <p><strong>免账号跨设备同步</strong><br/>通过临时 4 位数字配对码，在手机、电脑和智能电视间同步观看历史（含精确播放进度）与收藏列表。首次配对自动合并数据，全程无需注册账号。</p>
    </td>
  </tr>
</table>

## 核心亮点

* **HLS 切片广告过滤**：直接去除 `.m3u8` 视频流中插播的切片广告（为防止上游源针对性绕过，过滤规则保持闭源，在在线演示中可直接体验）。
* **无广告、免账号、零追踪**：无任何广告弹窗，无需注册登录，不追踪用户行为。
* **极简 OLED 纯黑界面**：纯黑 `#000000` 视觉设计，集成 TMDB 热门趋势、年度榜单与搜索，内置 English / 简体中文双语切换。
* **全平台兼容**：纯原生 TypeScript 和 CSS（零 UI 框架），流畅适配手机、平板、电脑、PWA 及老旧智能电视浏览器（兼容 Samsung Tizen 4.0 / Chromium 56）。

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
# DANMU_API_URL=https://your-danmu.example.com/token
```

```bash
npm run dev
```

## 免责声明

本仓库仅包含前端界面以及元数据与播放工具代码，不托管、不存储也不内置任何视频文件或第三方播放源。自行部署时请提供你自己的 API 密钥与接口地址。

## 联系

如有问题、建议或其他事宜，可发邮件至 [email@101movies.cc](mailto:email@101movies.cc)。

## 开源协议

[AGPL-3.0](LICENSE)
