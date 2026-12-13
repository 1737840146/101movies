English | [简体中文](README.zh.md)

# 101Movies

Minimalist movie, TV, and anime browser with an HLS player built in Vanilla TypeScript and CSS, zero UI frameworks. Works across phones, tablets, desktops, PWAs, and older Smart TV browsers.

![101Movies Preview](docs/preview.png)

## Features

| | Feature | Details |
| :---: | :--- | :--- |
| <img src="docs/icons/preview.svg" width="36" height="36" alt="Video Seek Preview" /> | **Video Seek Preview**<br><sub>Desktop</sub> | YouTube style hover and scrub frame preview directly on the progress bar. |
| <img src="docs/icons/surround.svg" width="36" height="36" alt="5.1 / 7.1 Surround Sound Upmixer" /> | **5.1 / 7.1 Surround Sound**<br><sub>Desktop · 6+ channel speakers</sub> | Native Web Audio `AudioWorklet` (`FreeSurround`) upmixing that works in native fullscreen without browser extensions, remembers your preference, and passes through native multichannel streams automatically. |
| <img src="docs/icons/ai-upscale.svg" width="36" height="36" alt="AI Video Upscaler" /> | **AI Video Upscaler**<br><sub>Desktop · WebGPU / WebGL2</sub> | Real time 2× Anime4K upscaling with automatic anime and live action model selection. |
| <img src="docs/icons/danmaku.svg" width="36" height="36" alt="Danmaku / Bullet Comments" /> | **Danmaku / Bullet Comments**<br><sub>Desktop · Chinese UI only</sub> | Lightweight 2D Canvas danmaku overlay rendered in the upper video area. |
| <img src="docs/icons/episodes.svg" width="36" height="36" alt="Multi Season Integration" /> | **Multi Season Integration**<br><sub>Drama & Anime</sub> | Automatically merges multiple seasons into one unified page, with a quick Next Episode button, Auto Next, and exact resume progress. |
| <img src="docs/icons/sync.svg" width="36" height="36" alt="Cross Device Sync" /> | **Cross Device Sync**<br><sub>History & Saved</sub> | Sync watch history (with timestamps) and saved lists across phone, desktop, and Smart TV using a temporary 4 digit code, no account required. |
| <img src="docs/icons/servers.svg" width="36" height="36" alt="Multi Source Switching" /> | **Multi Source Switching**<br><sub>HLS Aggregation</sub> | Aggregates multiple HLS sources with smart startup failover, same server mid playback recovery, and manual Switch Match fallback. |
| <img src="docs/icons/adfilter.svg" width="36" height="36" alt="HLS Spliced Ad Filter" /> | **HLS Spliced Ad Filter**<br><sub>Live Demo</sub> | Strips spliced video ads directly out of `.m3u8` streams (kept private so upstream sources do not patch around it; active on the live demo). |

## Highlights

* Pure `#000000` OLED dark interface with TMDB trending, yearly rankings, and search
* No ad popups, no accounts, no user tracking
* Bilingual English and 简体中文 interface
* Vanilla TypeScript and CSS (zero UI frameworks) with keyboard and TV remote support (Samsung Tizen 4.0 / Chromium 56 compatible)

![101Movies Social Preview](public/og-image.png)

## Run locally

Requires Node.js 20+ and a free [TMDB API key](https://www.themoviedb.org/settings/api).

```bash
npm install
```

Add a `.env` file with your own TMDB key and VOD source JSON:

```env
TMDB_API_KEY=your_tmdb_api_key
VOD_SITES_JSON='[{"id":"example","name":"Server 1","api":"https://example.com/api.php/provide/vod","enabled":true,"tier":3}]'

# Optional: dedicated secret for signed /api/vod/proxy URL grants
# VOD_PROXY_SECRET=your_random_secret

# Optional: self hosted danmu_api base URL for desktop Chinese danmaku
# DANMU_API_URL=https://your-danmu-instance.example.com/token
```

```bash
npm run dev
```

## Disclaimer

This repository contains only the frontend interface and metadata or playback utilities. It does not host, store, or bundle any video files or third party streaming sources. You must provide your own API keys and endpoints to self host.

## License

[AGPL-3.0](LICENSE)
