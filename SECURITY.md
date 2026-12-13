# Reporting a problem

Please use [GitHub private vulnerability reporting](https://github.com/YUAN121300/TeslaLyrics/security/advisories/new) for security issues. For ordinary bug reports include the deployment type, software versions and a minimal reproduction with synthetic song data. Do not submit credentials, VINs, locations, logs of raw Tesla responses, Compose environment dumps or screenshots of private dashboards.

## Trust boundaries

* The GitHub Pages demo runs in the browser with two fictional songs. Its Content Security Policy blocks connections to data services. The GitHub link is a navigation action.
* The optional reader runs with networking disabled. It uses the Docker daemon to discover TeslaMate and run a fixed read operation through the installed TeslaMate release. Only a numeric local car ID and a fixed boolean for Bluetooth can be substituted. Bluetooth is opt-in. Any phone app can supply track metadata, which may be visible to viewers and be sent to enabled music providers. The web container communicates over a Unix socket. It never receives a Tesla token or the Docker socket.
* **Docker access is effectively host administrator access**, even with a read-only socket mount. Review the reader and its images before enabling it. Do not use this profile on a shared or untrusted Docker host. See [Docker daemon security](https://docs.docker.com/engine/security/).
* The reader uses TeslaMate internals and the owner's existing session. This integration is unofficial. Check the relevant service terms and request limits. No control or wake command is provided. A visible page can cause repeated read requests while the vehicle is awake. Close it when done.
* Only publish the web port behind HTTPS with authentication. Preserve the Host and Authorization headers. Setting ALLOW_PUBLIC=true intentionally permits anonymous reads if no password is set. Any viewer can read the available vehicle labels and now-playing information. CAR_ID limits the reader to one car.
* Keep .env private. A password set via Compose is visible to Docker administrators. A reverse proxy with its own authentication is an alternative. For a new host, do not reuse a Tesla password.
* Disable music lookups with LYRICS_SOURCES=none and COVER_ART=false. Browser preferences and imported lyrics remain in local storage. Clear site data to remove them.
