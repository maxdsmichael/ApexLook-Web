# Build and integrate

ApexLook Web has three parts. The phone estimates orientation with MediaPipe. The PC browser converts authenticated WebRTC messages into local receiver updates. A Windows bridge routes those updates to opentrack, a compatible Direct camera or the bundled source integration. You can inspect each part independently.

## Build the browser app

Use Node.js 22 or newer with npm. From a fresh checkout run the following commands.

```sh
npm ci --ignore-scripts
npm test
npm run build
```

The public site uses the contents of `dist`. Serve it over HTTPS for a phone or use localhost on the machine with the camera. Opening the HTML directly from disk will not work. GitHub Pages deployments are built from the main branch by `.github/workflows/pages.yml`. No secret is needed to compile the web app.

For a fork, change `origin` in `web/link.mjs` to the new HTTPS base URL including the trailing slash. Rebuild both the website and the Windows receiver so the generated QR points to the same deployment. The model is downloaded from Google, checked against a pinned SHA-256 digest and used in memory. The library versions and npm integrity values are locked in `package-lock.json`.

## Build on Windows x64

Use Git for Windows, Node.js 22+, an x64 Visual Studio Developer Command Prompt with the C++ tools and Windows SDK, and Rust with the MSVC target. The tested upstream toolchain is Rust 1.98.1. For VODKA, also install the x64 DirectX Shader Compiler and set `DXC` to its executable path if it cannot be found. Use a short path to avoid Windows path length issues.

```bat
git clone https://github.com/maxdsmichael/ApexLook-Web.git
cd ApexLook-Web
powershell.exe -NoProfile -File .\scripts\Build.ps1
```

This installs locked npm packages with lifecycle scripts disabled, runs the tests, builds the web assets and compiles `build\ApexLook.exe`. Use `--preview` for local pairing with no game, `--opentrack` for loopback UDP or no arguments for Direct mode.

For a separate VODKA build, use the command below in a fresh copy of the project. It builds the portable receiver too.

```bat
powershell.exe -NoProfile -File .\scripts\Build.ps1 -WithVodka
```

The build fetches [VODKA v0.7.5](https://github.com/skuza-oss/vodka/tree/926b76cb0a931daeb6f8bf04cd99907f4ff2f1cf) and checks its exact commit before applying `integrations/vodka/camera.patch`. The patch is paired with `integrations/vodka/apexlook.rs`, `native/server.rs` and the embedded desktop assets. The build checks the camera tests and uses the locked release dependencies. It writes `build\vodka.exe` and `build\shader-replace`. Copy those and `integrations\vodka\Start ApexLook Web.cmd` into a separate working v0.7.5 launcher folder. Keep its launcher and support libraries. No game installation is needed to build or run the tests.

The **Source** ZIP from this release includes the unmodified runtime build inputs from the exact upstream commit as `upstream.zip`. Extract the outer ZIP and leave the inner archive intact. The same build command checks its hash and uses it in place of cloning upstream. The inner archive contains the runtime workspace, Cargo manifest and lockfile, source libraries, shaders, configuration, toolchain and license. The upstream GUI launcher is not rebuilt or distributed here. Use `-Offline` only if both npm and Cargo already have the required packages cached.

Build locally with normal user privileges. Avoid uploading binaries from a personal checkout without inspecting them. Upstream Rust and C build tools can embed the build or dependency cache path. The release runner is built with neutral directory names. The release executables are unsigned.

## Using a coding assistant

Use this prompt with a coding assistant that can edit your local source checkout.

> Read ApexLook Web’s README, docs/BUILD.md and the camera patch. Work in a new build folder. Identify my VODKA version and any local changes without modifying them. For stock v0.7.5 use the pinned source and scripts/Build.ps1 -WithVodka. For another revision compare the three camera integration points with the pinned sources first. Stop and explain incompatibilities if the native camera, seat data or input gates differ. Keep all game files, saves, bindings, unrelated mods, launcher settings and normal installations untouched. Use the source adapter, leave existing safety and version checks enabled, and do not patch a running process. Run the browser, receiver and camera tests, show the resulting files and checksums, and give me a reversible test plan for an isolated launcher folder. Do not publish anything.

## Interface notes

- `web/motion.mjs` fits independent horizontal and vertical bases using five samples. It applies a dead zone, curve, range, optional precision scaling and time-based smoothing. A stalled feed resets the filter.
- `web/link.mjs` authenticates both directions. A pose echoes a fresh challenge, the current context tag and a recent receiver timestamp. Old packets are dropped. The receiver keeps at most one pending sample. Browser-to-native traffic stays on loopback.
- The Direct page uses `APXCAM03` and a generation-tagged seat. Its camera consumes absolute yaw and pitch offsets, applies per-frame changes and eases out its own contribution after loss. Seat changes invalidate prior input. No roll is applied in VODKA.
- `VODKA_APEXLOOK=web` starts the embedded page when the native camera callback installs. `VODKA_APEXLOOK=1` enables only the Direct interface for an external receiver. With neither option the adapter remains disabled. The supplied script limits the setting to its launched process tree.

## Verify a download

Compare the printed hash with the matching entry in [SHA256SUMS.txt](https://github.com/maxdsmichael/ApexLook-Web/releases/latest/download/SHA256SUMS.txt) before extracting.

```powershell
Get-FileHash -Algorithm SHA256 .\ApexLook-Web-VODKA-win64.zip
Get-FileHash -Algorithm SHA256 .\ApexLook-Web-Receiver-win64.zip
```
