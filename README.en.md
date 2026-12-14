# TeslaLyrics · 随声

Follow Apple Music in the Tesla browser. Tap the line you hear to align the lyrics while the car keeps playing. The interface is in Simplified Chinese.

[Try the interactive demo](https://yuan121300.github.io/TeslaLyrics/) · [中文](README.md) · [Security](SECURITY.md) · [MIT](LICENSE)

[![Synchronized lyrics and album artwork](screenshots/demo.png)](https://yuan121300.github.io/TeslaLyrics/)

## Try it first

The demo runs entirely in the browser. Pause, switch between two original silent tracks, tap a line, or open 校准 (calibration) to compare simulated timing sources. No car, login, streaming account or server is required.

Switch to the second demo track to try bilingual lyrics. Use 翻译 to toggle Chinese translations. The browser remembers your choice. Translations come from existing NetEase timed lyrics or bilingual LRC files (original and Chinese lines at the same timestamp). Unmatched lines stay in the original language. No translation API key is required.

For your own car, self-host alongside an existing authenticated [TeslaMate](https://github.com/teslamate-org/teslamate) installation. Use the page only while parked or as a passenger.

## Compatibility

The media read path was tested with native Apple Music on a China-region Model Y and TeslaMate 4.5.0. Other regions, models and versions remain unverified. Multiple cars were tested with simulated data. This unofficial adapter calls internal TeslaMate functions and may break after updates. It provides no playback, wake or vehicle controls. Native Spotify is outside the scope of this release.

**Phone Bluetooth (experimental)** is off by default. Set `ENABLE_BLUETOOTH=true` in `.env` and rerun the install command below. Select the Bluetooth input in the car. A title and artist are required. Any phone app can provide these fields, so viewers and enabled music services may see metadata from other apps. If elapsed time is missing or frozen, the display estimates progress. Tap to align until fresh timing returns. Without duration, the progress bar is hidden. The reader accepts Bluetooth labels and source code `8`. Track metadata, progress and track changes were verified in a vehicle. Missing-position estimation was tested with simulated data.

## Installation

Use Git and Docker Compose v2 or newer on the same Docker host as TeslaMate.

**Review the [security model](SECURITY.md) first.** The optional reader has no container network but has Docker daemon access, which effectively grants administrative control of the host even through a read-only socket mount. Only use it on a trusted host. The web container has no Docker socket. No Tesla password or token needs to be pasted into this project.

```sh
git clone https://github.com/YUAN121300/TeslaLyrics.git
cd TeslaLyrics
docker compose --profile teslamate up -d --build
```

Visit [localhost](http://127.0.0.1:8774/) on the server. TeslaLyrics discovers the TeslaMate container and selects a single car automatically. If there are multiple vehicles, use the top-right selector. Start native Apple Music in the car. Tap a line when it starts, or adjust in half-second steps under 校准. The browser remembers offsets by song and source.

For a web-only preview, omit `--profile teslamate` and choose 体验示例. Stop any previous live profile first with `docker compose --profile teslamate down`. To update, run `git pull --ff-only` and repeat the build command.

### Access from the car

The default bind address is loopback. A car browser cannot reach the server using its own localhost. Copy the template once and edit it locally.

```sh
cp .env.example .env
chmod 600 .env
```

- **Cellular** — Point a hostname at your server. Set PUBLIC_HOST to that hostname and ACCESS_PASSWORD to a unique password of at least 16 characters. Use the [Caddy example](ops/Caddyfile.example) or an HTTPS reverse proxy on the same host, preserving Host and Authorization. Open your HTTPS address in the car. The Basic username is `lyrics`. Never forward the Docker, TeslaMate or plain HTTP port directly to the internet.
- **Trusted LAN** — Set BIND_ADDRESS to the host's LAN IP. Set ALLOW_PUBLIC=true only if anonymous reads are acceptable to you. Open the host address and port from a device on that network. Do not send passwords over plain HTTP.

Run the same Compose command after changing settings. To keep the reader enabled, uncomment COMPOSE_PROFILES=teslamate in .env. Then `docker compose up -d --build` suffices.

### Troubleshooting and options

| Setting | Use |
| --- | --- |
| TESLAMATE_CONTAINER | Pin the container name for custom images or multiple installations. Auto-detection looks for the teslamate/teslamate image. |
| ENABLE_BLUETOOTH | Opt in to Bluetooth playback metadata. Defaults to false. |
| CAR_ID | Limit the service to one numeric local TeslaMate ID. Never use a VIN. |
| DOCKER_SOCKET | Override /var/run/docker.sock for a different host path. |
| PORT | Change the published host port. Defaults to 8774. |
| LYRICS_SOURCES | Comma-separated subset of lrclib,kugou,netease. Use none for LRC imports only. |
| COVER_ART | Set false to disable Apple artwork lookup. |

If discovery fails, check `docker ps --format '{{.Names}} {{.Image}}'` on the same host. If you see 等待播放 (waiting for playback), verify that TeslaMate is logged in and the car is awake with its display on. Track changes may take several seconds. Polling stops when the page is hidden. No timed match? Try another source under 校准 or import your own UTF-8 LRC.

## Development

Node.js 22 or newer, no runtime npm dependencies. Run `npm test` for the core, RPC fixture and HTTP tests. For the browser suite, install Chrome, then run `npm install --no-save --package-lock=false playwright` and `npm run test:browser`. The browser tests use synthetic data. The static Pages site is the docs directory. Its connection policy blocks API requests. Only the self-hosted server switches the document to live mode.

## Privacy and licensing

Live queries send track titles, artists and in some cases durations to enabled lyric providers. Apple search supplies artwork. Provider availability and terms may change. Disable both lyrics and artwork for local-only matching. Preferences and imported files stay in browser storage.

Original project code and example assets are [MIT-licensed](LICENSE). The unmodified [OpenCC 1.1.9 character table](https://github.com/BYVoid/OpenCC/tree/ver.1.1.9) retains its [Apache-2.0 license](data/OpenCC-LICENSE). TeslaMate is installed separately. Third-party lyrics, artwork and trademarks remain the property of their respective owners. Observe applicable terms. This independent project is not affiliated with Tesla, Apple, TeslaMate or the lyric providers.
