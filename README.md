# ApexLook Web

Turn your head to look through a side window, check a corner or scan the horizon. Use your phone’s front camera and keep your hands on the controls. The phone runs the tracker in the browser. There’s no iOS or Android app to install.

[**Try the phone tracker**](https://maxdsmichael.github.io/ApexLook-Web/) · [**Download for Windows x64**](https://github.com/maxdsmichael/ApexLook-Web/releases/latest) · [Build from source](docs/BUILD.md)

<img src="docs/tracker.png" width="250" alt="The phone tracker with a live orientation display and touch controls">

## Quick start

**Try it first.** Open the [phone page](https://maxdsmichael.github.io/ApexLook-Web/) in a recent iPhone Safari or Android Chrome browser. Tap **Try tracking**, grant camera access and watch the dots turn. A normal front camera is enough. The preview works without a PC.

**To play**, choose one Windows download. A browser needs a local receiver to control a game. Neither option needs a Windows installer.

| Where you want to play | Download | What runs on the PC |
| --- | --- | --- |
| GTA VI through a supported VODKA v0.7.5 setup | [VODKA Web kit](https://github.com/maxdsmichael/ApexLook-Web/releases/latest/download/ApexLook-Web-VODKA-win64.zip) | A replacement runtime with the receiver built in. Use a separate launcher folder. |
| A sim with opentrack, a PC preview, or an existing ApexLook Direct build | [Portable receiver](https://github.com/maxdsmichael/ApexLook-Web/releases/latest/download/ApexLook-Web-Receiver-win64.zip) | One portable executable. Ordinary VODKA builds do not expose the Direct interface. |

Both downloads are **unsigned**. Verify the [SHA-256 checksums](https://github.com/maxdsmichael/ApexLook-Web/releases/latest/download/SHA256SUMS.txt) or [build your own](docs/BUILD.md). This is an experimental community project. No game, launcher, trainer, saves or account data are included.

### GTA VI with VODKA

1. Start with a separate, working Windows [VODKA v0.7.5](https://github.com/skuza-oss/vodka/releases/tag/v0.7.5) folder. Keep your usual launcher and game files intact. If you use a customized build, see [integration instructions](docs/BUILD.md#using-a-coding-assistant).
2. Close the launcher. Extract the Web kit **into the separate launcher folder**. Allow its `vodka.exe` and `shader-replace` files to replace those in this copy. Leave `vodka-launcher.exe` and the runtime dependencies in place.
3. Run **Start ApexLook Web.cmd** there. Confirm the copied launcher points to the adjacent `vodka.exe`. Keep native mouse look enabled (`NativeAim = 1`). Press Play. Once the supported camera loads, the receiver opens in your default PC browser.
4. Follow **Pair and calibrate** below. Return to the game. The camera waits while you’re on foot. Enter a vehicle and check the profile on your phone.

Only builds supported by the pinned runtime’s native look callback can use this mode. The adapter adds yaw and pitch directly to that camera. It generates no keyboard, mouse or controller events and leaves reverse look-back to the game. A separate launcher folder alone does **not** isolate saves or account progress. Use a backed-up test save and offline play. There is no guarantee about achievements.

**Undo** by closing the game and starting your original launcher. The start script sets its option only for the process it launches. An upstream runtime update can replace the modified executable.

### Portable receiver

Extract the receiver ZIP to its own folder. Choose **Preview.cmd** to try pairing without a game. For a sim, set [opentrack](https://github.com/opentrack/opentrack) to UDP over network on port 4242, choose the output your sim supports, start it and run **opentrack.cmd**. Only yaw, pitch and roll are sent, over PC loopback. Start with a linear opentrack curve to avoid applying gain twice.

Already have an ApexLook Direct runtime with `APXCAM03`? Start it with `VODKA_APEXLOOK=1`, run `ApexLook.exe` and focus the game. Close any other receiver using that camera. The two can start in either order. Use just the Web kit if you are starting from stock VODKA.

## Pair and calibrate

1. Put both devices on the same local network with internet access. Ethernet on the PC is fine. Keep the PC receiver tab open. Select **Pair a phone** and scan the private QR code with your phone’s camera.
2. Mount the phone just below the center of the monitor with your face well lit. Tap **Start tracking** and look forward. Keep this page in the foreground on the phone.
3. Tap **Calibrate**. For each prompt, tap **Capture** and move into position during the two-second countdown. Hold still at the end. Face forward, then turn left, right, up and down as far as is comfortable while keeping the monitor in sight. Face forward again to resume.
4. Use **Center** after a small change in seating. Calibrate again if you move or rotate the phone. The five samples teach the tracker the screen axes and your separate limits, including an upside-down mount.
5. In **Tune**, lower the turn range for gentler movement, increase smoothing for jitter, or increase the dead zone for a steadier center. Higher curve values slow small movements while preserving the outer range. Precision starts off and halves yaw and pitch when enabled.

Car, bike, boat and aircraft profiles switch with the vehicle in the integrated runtime. Passenger view uses Drive. Device detection depends on what the runtime reports. **Dim** keeps tracking on a black screen. Tap to wake the controls. **Pause** stops output while keeping the camera open. **Stop camera** ends the session.

## Troubleshooting

- **No camera** — open the HTTPS link directly in Safari or Chrome. Check camera permissions and close apps using the camera.
- **No QR or failed pairing** — check internet access and allow local network access if the browser asks. Guest Wi-Fi, VPNs and client isolation can block the direct link. Use a new QR after a disconnect. The link has no relay fallback.
- **No PC page in GTA** — confirm the modified runner was launched by the included script, the game build supports native look and the launcher did not auto-update it. Check `NativeAim` and the game window’s focus.
- **Waiting for vehicle** — check the game is active and out of menus, cutscenes, cursor mode and forced on-foot mode. Receiver tabs must stay awake. Disable sleeping tabs for the local page if necessary.
- **Jumping or inverted view** — calibrate without moving the mount. Use the inversion switches in Tune if necessary. Start with a small range. Stop if movement feels uncomfortable.

## What leaves the phone

Frames are processed on the phone with [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker). The phone downloads the model from Google and verifies its SHA-256 digest. [PeerJS](https://peerjs.com/client/getting-started) helps the two browsers connect. Angles and session status travel directly over WebRTC. This web version needs a network connection and does not offer direct USB mode. [Privacy and trust details](docs/PRIVACY.md)

## Status and source

This preview targets Safari on iPhone and Chrome on Android. Automated tests cover the motion math and session protocol. The Windows receiver and camera integration have build and unit tests. A desktop Chromium test using a sample feed exercises QR pairing through UDP output. Physical phone and in-game compatibility still need field testing.

[Build and integrate](docs/BUILD.md) · [Release notes](docs/RELEASE.md) · [GPL-3.0-or-later](LICENSE) · [Third-party notices](THIRD_PARTY.md)

An independent project. No affiliation with Rockstar Games, Take-Two, NaturalPoint, Google, Apple or the VODKA maintainers.
