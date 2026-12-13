English | [简体中文](README.zh.md)

# 101Movies

Minimalist movie, TV, and anime browser with an HLS player built in Vanilla TypeScript and CSS, zero UI frameworks. Works on phones, tablets, desktops, PWAs, and older Smart TV browsers.

![101Movies Preview](docs/preview.png)

## Player Features

![101Movies Player Controls](docs/ui-player-controls.svg)

* **Video Seek Preview** *(Desktop)*: YouTube style hover and scrub frame preview directly above the progress bar.
* **5.1 / 7.1 Surround Sound** *(Desktop, 6+ channel speakers)*: Native Web Audio `AudioWorklet` (`FreeSurround`) upmixing that works in native fullscreen without browser extensions, remembers your toggle state, and automatically passes through native multichannel streams.
* **AI Video Upscaler** *(Desktop, WebGPU / WebGL2)*: Real time 2× Anime4K upscaling with automatic anime and live action model selection.
* **Danmaku / Bullet Comments** *(Desktop, Chinese UI only)*: Lightweight 2D Canvas danmaku overlay rendered in the upper video area so subtitles stay unobstructed.

## Seasons, Multi Source & Sync

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/ui-episodes.svg" width="100%" alt="Multi Season Integration and Multi Source Switching" />
      <p><strong>Multi Season Integration &amp; Seamless Switching</strong><br/>Merges multi season dramas and anime into one unified page with a Next Episode control, Auto Next, and exact resume progress. Aggregates multiple HLS sources with startup failover, same server mid playback recovery, and manual Switch Match fallback.</p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/ui-sync.svg" width="100%" alt="No Account 4 Digit Device Sync" />
      <p><strong>Cross Device Sync (No Account)</strong><br/>Sync watch history (with exact timestamps) and saved lists across phone, desktop, and Smart TV using a temporary 4 digit pairing code. Merges lists automatically on first pair with no sign up required.</p>
    </td>
  </tr>
</table>

## Core Highlights

* **HLS Spliced Ad Filter**: Strips spliced `.m3u8` ads directly out of HLS streams (kept private so upstream sources do not patch around it; active on the live demo).
* **No Ads, No Accounts, No Tracking**: Zero ad popups, zero sign ups, zero user tracking.
* **Minimal OLED Dark UI**: Pure `#000000` layout with TMDB trending, yearly rankings, search, and bilingual English / 简体中文 support.
* **Every Screen**: Vanilla TypeScript and CSS (zero UI frameworks) built for phones, tablets, desktops, PWAs, and older Smart TV browsers (Samsung Tizen 4.0 / Chromium 56 compatible).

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
# DANMU_API_URL=https://your-danmu.example.com/token
```

```bash
npm run dev
```

## Disclaimer

This repository contains only the frontend interface and metadata or playback utilities. It does not host, store, or bundle any video files or third party streaming sources. You must provide your own API keys and endpoints to self host.

## Contact

For questions, feedback, or general inquiries, reach out at [email@101movies.cc](mailto:email@101movies.cc).

## License

[AGPL-3.0](LICENSE)
