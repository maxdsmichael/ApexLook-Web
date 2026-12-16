// SPDX-License-Identifier: GPL-3.0-or-later
// Same-origin loopback endpoint. No directory serving, CORS or external listener.
use std::io::{self, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{
    Arc,
    atomic::{AtomicUsize, Ordering::Relaxed},
};
use std::thread;
use std::time::Duration;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pose {
    pub tag: u32,
    pub yaw: f32,
    pub pitch: f32,
    pub roll: f32,
}

fn pose(s: &str) -> Option<Pose> {
    let mut fields = s.split(',');
    let tag = fields.next()?.parse().ok()?;
    let mut read = |limit: f32| {
        let n = fields.next()?.parse::<f32>().ok()?;
        (n.is_finite() && n.abs() <= limit).then_some(n)
    };
    let p = Pose {
        tag,
        yaw: read(170.)?,
        pitch: read(85.)?,
        roll: read(180.)?,
    };
    if fields.next().is_some() {
        None
    } else {
        Some(p)
    }
}

pub type Reply = (u32, bool);
pub type Update = fn(Option<Pose>, bool) -> Reply;

fn asset(path: &str) -> Option<(&'static str, &'static [u8])> {
    const JS: &str = "text/javascript; charset=utf-8";
    Some(match path {
        "/" => (
            "text/html; charset=utf-8",
            include_bytes!("desk/desktop.html"),
        ),
        "/desktop.mjs" => (JS, include_bytes!("desk/desktop.mjs")),
        "/link.mjs" => (JS, include_bytes!("desk/link.mjs")),
        "/theme.css" => ("text/css", include_bytes!("desk/theme.css")),
        "/vendor/peer.js" => (JS, include_bytes!("desk/peer.js")),
        "/vendor/qr.mjs" => (JS, include_bytes!("desk/qr.mjs")),
        "/icon.svg" => ("image/svg+xml", include_bytes!("desk/icon.svg")),
        _ => return None,
    })
}
fn answer(c: &mut TcpStream, status: &str, mime: &str, bytes: &[u8], keep: bool) -> io::Result<()> {
    let link = if keep { "keep-alive" } else { "close" };
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nCache-Control: no-store\r\nContent-Length: {}\r\nConnection: {link}\r\nX-Content-Type-Options: nosniff\r\nX-Frame-Options: DENY\r\nReferrer-Policy: no-referrer\r\nContent-Security-Policy: default-src 'self'; connect-src 'self' https://0.peerjs.com wss://0.peerjs.com; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'\r\n\r\n",
        bytes.len()
    );
    c.write_all(header.as_bytes())?;
    c.write_all(bytes)
}
fn connection(mut c: TcpStream, host: &str, secret: &str, update: Update) -> io::Result<()> {
    c.set_nodelay(true)?;
    c.set_read_timeout(Some(Duration::from_secs(3)))?;
    c.set_write_timeout(Some(Duration::from_secs(3)))?;
    let mut buf = [0u8; 8192];
    let origin = format!("http://{host}");
    loop {
        let mut have = 0;
        let at = loop {
            let n = c.read(&mut buf[have..])?;
            if n == 0 {
                return Ok(());
            }
            have += n;
            if let Some(end) = buf[..have].windows(4).position(|a| a == b"\r\n\r\n") {
                break end + 4;
            }
            if have >= buf.len() - 128 {
                return Ok(());
            }
        };
        let Ok(headers) = std::str::from_utf8(&buf[..at]) else {
            return Ok(());
        };
        let mut lines = headers.lines();
        let request = lines.next().unwrap_or_default();
        let field = |key: &str| {
            let mut all = lines
                .clone()
                .filter_map(|s| s.split_once(':'))
                .filter(|(k, _)| k.eq_ignore_ascii_case(key));
            let (_, v) = all.next()?;
            if all.next().is_some() {
                return None;
            }
            Some(v.trim())
        };
        if field("Host") != Some(host)
            || lines
                .clone()
                .any(|v| v.to_ascii_lowercase().starts_with("transfer-encoding:"))
        {
            return answer(&mut c, "403 Forbidden", "text/plain", b"", false);
        }
        if let Some((mime, bytes)) = request
            .strip_prefix("GET ")
            .and_then(|s| s.strip_suffix(" HTTP/1.1"))
            .and_then(asset)
        {
            return answer(&mut c, "200 OK", mime, bytes, false);
        }
        if request != "POST /frame HTTP/1.1"
            || field("Origin") != Some(origin.as_str())
            || field("X-ApexLook") != Some(secret)
        {
            return answer(&mut c, "403 Forbidden", "text/plain", b"", false);
        }
        let Some(len) = field("Content-Length").and_then(|v| v.parse::<usize>().ok()) else {
            return Ok(());
        };
        if len > 96 || at + len > buf.len() || have > at + len {
            return Ok(());
        }
        c.read_exact(&mut buf[have..at + len])?;
        let body = std::str::from_utf8(&buf[at..at + len]).unwrap_or_default();
        let data = pose(body);
        if data.is_none() && body != "poll" && body != "release" {
            return answer(&mut c, "400 Bad Request", "text/plain", b"", false);
        }
        let (tag, live) = update(data, body == "release");
        let response = format!("{tag},{}", u8::from(live));
        answer(&mut c, "200 OK", "text/plain", response.as_bytes(), true)?;
    }
}
#[link(name = "bcrypt")]
unsafe extern "system" {
    fn BCryptGenRandom(alg: usize, buf: *mut u8, len: u32, flags: u32) -> i32;
}
#[link(name = "shell32")]
unsafe extern "system" {
    fn ShellExecuteW(
        parent: usize,
        verb: *const u16,
        target: *const u16,
        params: *const u16,
        dir: *const u16,
        show: i32,
    ) -> isize;
}
pub fn serve(update: Update, open: bool) -> io::Result<()> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let host = listener.local_addr()?.to_string();
    let mut seed = [0u8; 32];
    // SAFETY: use the system RNG with a valid writable byte array.
    if unsafe { BCryptGenRandom(0, seed.as_mut_ptr(), 32, 2) } != 0 {
        return Err(io::Error::other("RNG unavailable"));
    }
    let token: String = seed.iter().map(|b| format!("{b:02x}")).collect();
    let url = format!("http://{host}/#{token}");
    if open {
        let wide: Vec<_> = url.encode_utf16().chain([0]).collect();
        let nil = std::ptr::null();
        // SAFETY: only a locally generated HTTP URL, no command line or parameters.
        if unsafe { ShellExecuteW(0, nil, wide.as_ptr(), nil, nil, 1) } <= 32 {
            return Err(io::Error::other("No default browser"));
        }
    } else {
        println!("{url}");
    }
    let connections = Arc::new(AtomicUsize::new(0));
    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        if connections.load(Relaxed) >= 12 {
            continue;
        }
        let (host, secret, count) = (host.clone(), token.clone(), connections.clone());
        connections.fetch_add(1, Relaxed);
        if thread::Builder::new()
            .name("apexloop".to_owned())
            .spawn(move || {
                let _ = connection(stream, &host, &secret, update);
                count.fetch_sub(1, Relaxed);
            })
            .is_err()
        {
            connections.fetch_sub(1, Relaxed);
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn angles_are_bounded() {
        for s in [
            "",
            "1,NaN,0,0",
            "1,0,inf,0",
            "1,190,0,0",
            "0,0,85.1,1",
            "1,2,3,4,5",
            "-1,3,2,1",
        ] {
            assert!(pose(s).is_none());
        }
        assert_eq!(pose("65538,-12.125,5,0").unwrap().tag, 65538);
    }
    #[test]
    fn assets_are_explicit() {
        assert!(asset("/../private").is_none());
        assert!(asset("/").is_some());
    }
}
