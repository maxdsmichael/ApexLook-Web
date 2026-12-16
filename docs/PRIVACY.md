# Privacy and trust

## Phone

- Camera access begins after you tap Start tracking or Try tracking and allow access. No microphone permission is requested.
- The browser computes face orientation locally. ApexLook does not upload camera frames, face landmarks or recognition templates. There is no face identification, login, advertising or app analytics.
- Range, smoothing, inversion and other tuning choices are stored in browser local storage under `apex.settings.1`. Calibration points stay in memory for the session. Clear site data to remove saved tuning.
- Pause and Dim leave the camera running. Stop camera stops the video tracks and ends pairing. Leaving the page releases tracking output. If the device locks, the browser can suspend tracking.

## Network

GitHub Pages serves the web app and MediaPipe runtime. The phone requests a versioned Face Landmarker model from Google Cloud Storage after starting. Hosting providers receive normal request metadata such as IP address, browser details and request time. This can happen even in preview.

The PC contacts the public PeerJS signaling service after you choose Pair a phone. A phone using the invitation contacts it when starting. Signaling can include peer IDs, IP addresses and network candidates. The browsers use a WebRTC data channel with no configured STUN or TURN servers. A direct peer connection must be possible. The app does not transmit a media stream.

The QR contains a random pairing key in the link fragment. The fragment is omitted from HTTP requests and removed from the address bar after loading. Camera apps, link history, screenshots, extensions or someone looking over your shoulder might still see it. Treat it like a password. Use a fresh code after sharing a screen. PC and phone messages are protected with AES-GCM and include role and sequence checks. A new connection challenge and the current game state gate motion. Paired messages include angles, active status, timing and vehicle context. No coordinates, save names or game account details are requested.

## PC

The receiver listens only on `127.0.0.1` on a random port. Its local page sends updates with an origin check and a random tab secret. The tab keeps that secret in session storage so the page can refresh. Keep the local URL private. Close the tab and receiver when finished. Ending the game ends the embedded receiver. No firewall port forwarding is needed.

Direct mode reads the foreground process ID to open that process’s existing ApexLook shared memory. The VODKA variant instead consumes poses inside the camera adapter. The opentrack option sends six doubles over UDP to `127.0.0.1:4242`, with the three position values set to zero. The preview option has no game output. The upstream runtime can write its own logs, including camera state changes. Review logs and screenshots for names, paths, QR codes, addresses and account information before sharing.

## Trust boundaries

Use trusted devices and a trusted network. A paired peer can influence camera angles. A compromised browser, host, executable or published site could change the behavior described here. The web page can update independently of the Windows download. GitHub project sites under the same host share a browser origin. To control updates, build the site yourself on a dedicated HTTPS origin and rebuild the receiver with that URL in `web/link.mjs`. To avoid public signaling, change the PeerServer configuration and both content security policies to your own server.

Only obtain downloads from the project releases. An unsigned executable has no publisher signature. A matching checksum detects a changed download relative to the posted value. It does not prove that a publisher or a release is trustworthy.
