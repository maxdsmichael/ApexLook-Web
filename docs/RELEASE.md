# ApexLook Web 0.1.0

[Try the phone tracker](https://maxdsmichael.github.io/ApexLook-Web/) or [read the setup guide](https://github.com/maxdsmichael/ApexLook-Web#quick-start).

- **ApexLook-Web-VODKA-win64.zip** adds browser tracking to a separate Windows VODKA v0.7.5 launcher folder. Keep the original launcher and support libraries. Run **Start ApexLook Web.cmd** in the copy.
- **ApexLook-Web-Receiver-win64.zip** contains a portable Windows receiver. Run **Preview.cmd** for a dry run or **opentrack.cmd** to send angles to opentrack. The executable alone targets an existing Direct camera build.
- **ApexLook-Web-Source.zip** includes the tracker, build scripts and pinned upstream runtime sources. [Build instructions](https://github.com/maxdsmichael/ApexLook-Web/blob/main/docs/BUILD.md)
- **SHA256SUMS.txt** covers the three archives. The Windows binaries are unsigned.

This first release adds QR pairing, a five-point calibration wizard, adjustable smoothing, separate vehicle profiles, a dim view and an abstract orientation display. Use a recent Safari or Chrome browser with camera access on the same network as the PC. Internet access is required for initial setup. Keep private QR codes off streams.

Experimental. Tested with a desktop Chrome camera fixture, the Windows receiver, loopback UDP and camera integration tests. Physical iPhone, Android and in-game performance still need verification. Use a separate test setup and back up saves. No game files, launcher or trainer are provided.
