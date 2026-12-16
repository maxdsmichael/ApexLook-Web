// SPDX-License-Identifier: GPL-3.0-or-later
// Companion for the existing Direct camera ABI and a separate opentrack mode.
mod server;
use server::{Pose, Reply};
use std::ptr::NonNull;
use std::{
    io,
    net::UdpSocket,
    sync::{
        Mutex, OnceLock,
        atomic::{AtomicU64, Ordering::*},
    },
    time::{Duration, Instant},
};
#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetTickCount64() -> u64;
    fn OpenFileMappingW(access: u32, inherit: i32, name: *const u16) -> usize;
    fn MapViewOfFile(
        file: usize,
        access: u32,
        high: u32,
        low: u32,
        len: usize,
    ) -> *mut [AtomicU64; 6];
    fn CloseHandle(handle: usize) -> i32;
    fn UnmapViewOfFile(view: *mut [AtomicU64; 6]) -> i32;
}
#[link(name = "user32")]
unsafe extern "system" {
    fn GetForegroundWindow() -> usize;
    fn GetWindowThreadProcessId(window: usize, pid: *mut u32) -> u32;
}
struct Client {
    pid: u32,
    map: NonNull<[AtomicU64; 6]>,
    handle: usize,
}
// SAFETY: exactly one mutex-protected client owns this mapping. All shared fields are atomic.
unsafe impl Send for Client {}
impl Client {
    fn page(&self) -> &[AtomicU64; 6] {
        unsafe { self.map.as_ref() }
    }
    fn connect(pid: u32) -> Option<Self> {
        if pid == 0 {
            return None;
        }
        let key: Vec<_> = format!("Local\\ApexLook.Camera.3.{pid}\0")
            .encode_utf16()
            .collect();
        // Only open a Direct mapping already published by the foreground game.
        unsafe {
            let handle = OpenFileMappingW(6, 0, key.as_ptr());
            if handle == 0 {
                return None;
            }
            let Some(map) = NonNull::new(MapViewOfFile(handle, 6, 0, 0, 48)) else {
                CloseHandle(handle);
                return None;
            };
            let client = Self { pid, map, handle };
            if client.page()[0].load(Acquire) != u64::from_le_bytes(*b"APXCAM03") {
                return None;
            }
            Some(client)
        }
    }
}
impl Drop for Client {
    fn drop(&mut self) {
        if self.page()[0].load(Acquire) == u64::from_le_bytes(*b"APXCAM03") {
            self.page()[3].store(0, Release);
        }
        unsafe {
            UnmapViewOfFile(self.map.as_ptr());
            CloseHandle(self.handle);
        }
    }
}
fn direct(pose: Option<Pose>, release: bool) -> Reply {
    static CLIENT: Mutex<Option<Client>> = Mutex::new(None);
    let mut c = CLIENT.lock().unwrap();
    let mut pid = 0;
    let now = unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
        GetTickCount64() as u32
    };
    if c.as_ref().is_none_or(|a| a.pid != pid) {
        *c = Client::connect(pid);
    }
    let Some(client) = c.as_ref() else {
        return (0, false);
    };
    let p = client.page();
    let fresh = |v: u64| v != 0 && now.wrapping_sub((v >> 32) as u32) <= 180;
    let ctx = p[1].load(Acquire);
    let tag = ctx as u32;
    if !fresh(ctx) {
        *c = None;
        return (0, false);
    }
    p[5].store((u64::from(now) << 32) | u64::from(tag), Release);
    if release {
        p[3].store(0, Release);
    }
    if let Some(v) = pose {
        if v.tag == tag && matches!(tag as u8, 2..=5 | 8) {
            let pack = |n: f32| u32::from((n * 100.).round() as i16 as u16);
            p[2].store(
                (u64::from(tag) << 32) | u64::from(pack(v.yaw) | (pack(v.pitch) << 16)),
                Release,
            );
            p[3].store((u64::from(now) << 32) | u64::from(tag), Release);
        }
    }
    let ack = p[4].load(Acquire);
    (tag, ack as u32 == tag && fresh(ack))
}
static FORWARD: OnceLock<UdpSocket> = OnceLock::new();
static LAST: Mutex<Option<Instant>> = Mutex::new(None);
fn forward(pose: Option<Pose>, release: bool) -> Reply {
    let mut last = LAST.lock().unwrap();
    if release || pose.is_none() && last.is_some_and(|t| t.elapsed() > Duration::from_millis(180)) {
        if last.take().is_some() {
            let _ = FORWARD.get().unwrap().send(&[0; 48]);
        }
    } else if let Some(p) = pose.filter(|p| p.tag == 9) {
        let mut values = [0; 48];
        for (out, n) in values[24..]
            .chunks_exact_mut(8)
            .zip([p.yaw, p.pitch, p.roll])
        {
            out.copy_from_slice(&f64::from(n).to_le_bytes());
        }
        if FORWARD.get().unwrap().send(&values).is_ok() {
            *last = Some(Instant::now())
        }
    }
    (9, last.is_some())
}
fn main() -> io::Result<()> {
    let opts: Vec<String> = std::env::args().skip(1).collect();
    let has = |s: &str| opts.iter().any(|v| v == s);
    let update: server::Update = if has("--opentrack") {
        let out = UdpSocket::bind("127.0.0.1:0")?;
        out.connect("127.0.0.1:4242")?;
        FORWARD.set(out).unwrap();
        std::thread::spawn(|| {
            loop {
                std::thread::sleep(Duration::from_millis(40));
                forward(None, false);
            }
        });
        forward
    } else if has("--preview") {
        |_, _| (10, false)
    } else {
        direct
    };
    println!(
        "ApexLook Web | Close this window to stop the receiver. Keep your pairing link private."
    );
    server::serve(update, !has("--no-open"))
}
