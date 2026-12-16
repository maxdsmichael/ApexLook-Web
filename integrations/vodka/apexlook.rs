// SPDX-License-Identifier: GPL-3.0-or-later
//! Vehicle head tracking. VODKA owns the session-local channel. ApexLook
//! supplies absolute angular offsets, never keyboard, mouse or pad events.
//! No allocation, I/O, sleeps or interprocess locks on the camera thread.
use crate::vehicle::Seat;
use std::sync::atomic::{AtomicU64, Ordering::*};
use std::sync::{Mutex, OnceLock};
mod server;

const MAGIC: u64 = u64::from_le_bytes(*b"APXCAM03");
const FOOT: u8 = 1;
const DRIVE: u8 = 2;
const BOAT: u8 = 3;
const AIR: u8 = 4;
const RIDE: u8 = 5;
const PAUSED: u8 = 6;
const CINEMA: u8 = 7;
const BIKE: u8 = 8;
const MAX_AGE: u32 = 180;

// All accesses are aligned atomic words on x64. Apart from the initial
// header, each lane has one writer. A pose must echo the current context
// in both words, so entry, resume and exit reject queued old poses.
#[repr(C, align(8))]
struct Page {
    magic: AtomicU64,   // 0, published last
    context: AtomicU64, // 8, uptime ms | seat generation, revision, state
    angles: AtomicU64,  // 16, context | signed pitch and yaw in 0.01 degrees
    posted: AtomicU64,  // 24, uptime ms | context, zero when disabled
    ack: AtomicU64,     // 32, uptime ms | context last sampled in a live camera
    client: AtomicU64,  // 40, app heartbeat even with tracking toggled off
}
const _: () = assert!(std::mem::size_of::<Page>() == 48);
static PAGE: OnceLock<&'static Page> = OnceLock::new();
static CAMERA: Mutex<Camera> = Mutex::new(Camera::NEW);
static HOLD: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u32 {
    // SAFETY: reads the shared Windows uptime clock used by Environment.TickCount.
    unsafe { windows_sys::Win32::System::SystemInformation::GetTickCount64() as u32 }
}

fn open() -> Result<&'static Page, std::io::Error> {
    use windows_sys::Win32::Foundation::{
        CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, INVALID_HANDLE_VALUE,
    };
    use windows_sys::Win32::System::Memory::{
        CreateFileMappingW, FILE_MAP_READ, FILE_MAP_WRITE, MapViewOfFile, PAGE_READWRITE,
    };
    let name: Vec<u16> = format!("Local\\ApexLook.Camera.3.{}\0", std::process::id())
        .encode_utf16()
        .collect();
    // SAFETY: private page-file storage in this Windows session. Refuse a
    // pre-existing mapping. Keep the handle AND view until process exit
    // like the installed camera callback. Closing the last handle removes
    // the name, even while the mapped bytes remain valid in this process.
    unsafe {
        let h = CreateFileMappingW(
            INVALID_HANDLE_VALUE,
            std::ptr::null(),
            PAGE_READWRITE,
            0,
            64,
            name.as_ptr(),
        );
        if h.is_null() {
            return Err(std::io::Error::last_os_error());
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            CloseHandle(h);
            return Err(std::io::ErrorKind::AlreadyExists.into());
        }
        let view = MapViewOfFile(h, FILE_MAP_READ | FILE_MAP_WRITE, 0, 0, 64);
        if view.Value.is_null() {
            let error = std::io::Error::last_os_error();
            CloseHandle(h);
            return Err(error);
        }
        // A fresh mapping is page-aligned and zero initialized. The page
        // contains only AtomicU64, for which every bit pattern is valid.
        let page = &*view.Value.cast::<Page>();
        page.magic.store(MAGIC, Release);
        Ok(page)
    }
}

pub(crate) fn install() {
    let value = std::env::var("VODKA_APEXLOOK").unwrap_or_default();
    if value != "1" && value != "web" {
        return;
    }
    match open() {
        Ok(page) => {
            let _ = PAGE.set(page);
            if value == "web" {
                let _ = std::thread::Builder::new()
                    .name("apexlook-web".into())
                    .spawn(|| {
                        if let Err(error) = server::serve(web_update, true) {
                            tracing::warn!(%error,"ApexLook: could not start the pairing page");
                        }
                    });
            }
            tracing::info!("ApexLook: direct vehicle camera ready");
        }
        Err(error) => {
            tracing::warn!(%error, "ApexLook: unavailable, leaving the normal camera alone")
        }
    }
}

fn web_update(pose: Option<server::Pose>, release: bool) -> server::Reply {
    let Some(p) = PAGE.get() else {
        return (0, false);
    };
    let now = now_ms();
    let context = p.context.load(Acquire);
    let tag = if fresh(context, now) {
        context as u32
    } else {
        0
    };
    p.client.store(stamp(now, tag), Release);
    if release {
        p.posted.store(0, Release);
    }
    if let Some(v) = pose {
        if v.tag == tag && matches!(tag as u8, DRIVE | BOAT | AIR | RIDE | BIKE) {
            let pack = |n: f32| u32::from((n * 100.).round() as i16 as u16);
            let xy = pack(v.yaw) | (pack(v.pitch) << 16);
            p.angles
                .store((u64::from(tag) << 32) | u64::from(xy), Release);
            p.posted.store(stamp(now, tag), Release);
        }
    }
    let ack = p.ack.load(Acquire);
    (tag, tag != 0 && ack as u32 == tag && fresh(ack, now))
}

fn code(seat: Seat, suspend: bool, cinematic: bool, model: Option<u32>) -> u8 {
    if suspend {
        return PAUSED;
    }
    if cinematic {
        return CINEMA;
    }
    match seat {
        Seat::None => FOOT,
        // The game's vehicle type distinguishes motorcycles and bicycles.
        // Keep this local so VODKA's driving controls remain unchanged.
        Seat::Driver if matches!(model, Some(7 | 8)) => BIKE,
        Seat::Driver => DRIVE,
        Seat::BoatDriver => BOAT,
        Seat::AircraftPilot => AIR,
        Seat::Passenger => RIDE,
    }
}

fn stamp(now: u32, id: u32) -> u64 {
    (u64::from(now) << 32) | u64::from(id)
}
fn fresh(word: u64, now: u32) -> bool {
    word != 0 && now.wrapping_sub((word >> 32) as u32) <= MAX_AGE
}

impl Page {
    fn publish(&self, mode: u8, now: u32) -> u32 {
        let previous = self.context.load(Acquire);
        let old = previous as u32;
        let mut tag = old;
        if old as u8 != mode || !fresh(previous, now) {
            // Preserve the applied offset through a menu, even if there
            // were no camera callbacks while the menu was visible. A real
            // on-foot transition starts a new ride, even in the same seat.
            let trip = (old >> 16).wrapping_add(u32::from(mode == FOOT));
            tag = (trip << 16) | (old.wrapping_add(256) & 0xff00) | u32::from(mode);
        }
        self.context.store(stamp(now, tag), Release);
        tag
    }

    fn target(&self, tag: u32, now: u32) -> Option<[f32; 2]> {
        let posted = self.posted.load(Acquire);
        if posted as u32 != tag || !fresh(posted, now) {
            return None;
        }
        let data = self.angles.load(Acquire);
        if (data >> 32) as u32 != tag {
            return None;
        }
        let yaw = data as i16;
        let pitch = (data >> 16) as i16;
        if yaw.unsigned_abs() > 17000 || pitch.unsigned_abs() > 8500 {
            return None;
        }
        Some([f32::from(yaw) / 100.0, f32::from(pitch) / 100.0])
    }
}

pub(crate) fn context(seat: Seat, suspend: bool, cinematic: bool, model: Option<u32>) {
    let Some(page) = PAGE.get() else { return };
    let mode = code(seat, suspend, cinematic, model);
    let old = page.context.load(Relaxed) as u8;
    page.publish(mode, now_ms());
    if old != mode {
        HOLD.store(0, Release);
        page.ack.store(0, Release);
        tracing::info!(?seat, mode, "ApexLook: camera context changed");
    }
}

pub(crate) fn holding() -> bool {
    let hold = HOLD.load(Acquire);
    if hold == 0 {
        return false;
    }
    let now = now_ms();
    fresh(hold, now)
        && PAGE.get().is_some_and(|p| {
            let c = p.context.load(Acquire);
            c as u32 == hold as u32 && fresh(c, now)
        })
}

struct Camera {
    ride: u32,
    tag: u32,
    at: u64,
    tick: u32,
    blocks: [usize; 4],
    used: usize,
    applied: [f32; 2],
    delta: [f32; 2],
    receiving: bool,
}

impl Camera {
    const NEW: Self = Self {
        ride: 0,
        tag: 0,
        at: 0,
        tick: 0,
        blocks: [0; 4],
        used: 0,
        applied: [0.0; 2],
        delta: [0.0; 2],
        receiving: false,
    };

    fn step(
        &mut self,
        tag: u32,
        block: usize,
        tick: u32,
        us: u64,
        target: Option<[f32; 2]>,
    ) -> [f32; 2] {
        let ride = tag & 0xffff_00ff;
        if self.ride != ride {
            *self = Self { ride, ..Self::NEW };
        }
        // Blend cameras need the same motion. One block can never apply
        // its motion twice or steal the next frame's sample from a sibling.
        if self.tag == tag && self.at != 0 && super::same_tick(self.at, us, self.tick, tick) {
            if self.used >= self.blocks.len() || self.blocks[..self.used].contains(&block) {
                return [0.0; 2];
            }
            self.blocks[self.used] = block;
            self.used += 1;
            return self.delta;
        }
        let dt = if self.at == 0 || self.tag != tag {
            1.0 / 60.0
        } else {
            (us.saturating_sub(self.at) as f32 * 1e-6).min(0.035)
        };
        self.tag = tag;
        self.at = us;
        self.tick = tick;
        self.blocks[0] = block;
        self.used = 1;
        self.receiving = target.is_some();
        let goal = target.unwrap_or([0.0; 2]);
        for axis in 0..2 {
            // The desktop already filters and rate-limits normal turns.
            // Limit catch-up after a stall. On lost contact ease out only
            // our own additive offset. Never suppress manual camera input.
            let gap = goal[axis] - self.applied[axis];
            let step = if self.receiving {
                gap.clamp(-520.0 * dt, 520.0 * dt)
            } else if gap.abs() < 0.008 {
                gap
            } else {
                (gap * (1.0 - (-dt / 0.095).exp())).clamp(-150.0 * dt, 150.0 * dt)
            };
            self.applied[axis] += step;
            self.delta[axis] = if axis == 0 {
                -step.to_radians()
            } else {
                step.to_radians()
            };
        }
        self.delta
    }
}

pub(crate) fn delta(block: usize, tick: u32) -> [f32; 2] {
    let Some(page) = PAGE.get() else {
        return [0.0; 2];
    };
    let context = page.context.load(Acquire);
    let tag = context as u32;
    if !matches!(tag as u8, DRIVE | BOAT | AIR | RIDE | BIKE) {
        return [0.0; 2];
    }
    let now = now_ms();
    if !fresh(context, now)
        || !super::captured()
        || super::STICK_ROUTED.load(Relaxed)
        || super::RIGHT_STICK_OVERRIDE.load(Relaxed)
        || crate::modules::gameinput::f10_open()
        || larp_gpu::pipeline::holding_input()
        || super::radial_wheel_active()
    {
        return [0.0; 2];
    }
    let target = page.target(tag, now);
    let mut cam = CAMERA.lock().unwrap_or_else(|e| e.into_inner());
    if page.context.load(Acquire) as u32 != tag {
        return [0.0; 2];
    }
    let was = cam.receiving && cam.tag == tag;
    let d = cam.step(tag, block, tick, super::now_us(), target);
    let live = cam.receiving;
    let holding = cam.applied != [0.0; 2];
    drop(cam);
    page.ack
        .store(if live { stamp(now, tag) } else { 0 }, Release);
    HOLD.store(if holding { stamp(now, tag) } else { 0 }, Release);
    if was != live {
        tracing::info!(live, "ApexLook: vehicle camera stream changed");
    }
    d
}

#[cfg(test)]
mod tests {
    use super::*;

    fn empty() -> Page {
        Page {
            magic: MAGIC.into(),
            context: 0.into(),
            posted: 0.into(),
            angles: 0.into(),
            ack: 0.into(),
            client: 0.into(),
        }
    }

    fn pose(page: &Page, now: u32, tag: u32, x: i16, y: i16) {
        page.angles.store(
            (u64::from(tag) << 32) | (u64::from(y as u16) << 16) | u64::from(x as u16),
            Release,
        );
        page.posted.store(stamp(now, tag), Release);
    }

    #[test]
    fn real_seats_only() {
        for (seat, mode) in [
            (Seat::None, FOOT),
            (Seat::Driver, DRIVE),
            (Seat::BoatDriver, BOAT),
            (Seat::AircraftPilot, AIR),
            (Seat::Passenger, RIDE),
        ] {
            assert_eq!(code(seat, false, false, None), mode);
            assert_eq!(code(seat, true, false, None), PAUSED);
            assert_eq!(code(seat, false, true, None), CINEMA);
        }
        assert_eq!(code(Seat::Driver, false, false, Some(7)), BIKE);
        assert_eq!(code(Seat::Driver, false, false, Some(8)), BIKE);
        assert_eq!(code(Seat::Driver, false, false, Some(2)), DRIVE);
        assert_eq!(code(Seat::None, false, false, Some(7)), FOOT);
        assert_eq!(code(Seat::Driver, true, false, Some(7)), PAUSED);
    }

    #[test]
    fn context_echo_and_limits() {
        let p = empty();
        let t = p.publish(DRIVE, 17);
        pose(&p, 18, t, -17000, 8500);
        assert_eq!(p.target(t, 18), Some([-170.0, 85.0]));
        assert_eq!(p.target(t, 18 + MAX_AGE + 1), None);
        pose(&p, 19, t, 17001, 50);
        assert_eq!(p.target(t, 19), None);
        pose(&p, 20, t, -17000, -8501);
        assert_eq!(p.target(t, 20), None);
        pose(&p, 21, t, 2000, -100);
        assert_eq!(p.target(t, 21), Some([20.0, -1.0]));
        p.publish(PAUSED, 22);
        let resume = p.publish(DRIVE, 23);
        assert_ne!(t, resume);
        assert_eq!(p.target(resume, 23), None);
        p.posted.store(stamp(24, resume), Release);
        assert_eq!(p.target(resume, 24), None);
        pose(&p, 25, resume, 0, 0);
        assert_eq!(p.target(resume, 25), Some([0.0; 2]));
        assert_ne!(p.publish(DRIVE, 25 + MAX_AGE + 1), resume);
        assert!(fresh(stamp(u32::MAX - 3, t), 4));
        assert!(!fresh(stamp(u32::MAX - 200, t), 4));
    }

    #[test]
    fn one_offset_per_frame_and_per_blend_camera() {
        let mut cam = Camera::NEW;
        let target = Some([5.0, -2.0]);
        let tag = u32::from(DRIVE);
        let a = cam.step(tag, 1, 34, 1100, target);
        assert!((a[0].to_degrees() + 5.0).abs() < 0.0001);
        assert!((a[1].to_degrees() + 2.0).abs() < 0.0001);
        assert_eq!(cam.step(tag, 2, 34, 1200, target), a);
        assert_eq!(cam.step(tag, 1, 34, 1300, target), [0.0; 2]);
        assert_eq!(cam.step(tag, 2, 34, 1400, target), [0.0; 2]);
        assert_eq!(cam.step(tag, 1, 35, 18100, target), [0.0; 2]);
        assert_eq!(cam.step(tag + 256, 1, 36, 120_000, target), [0.0; 2]);
        let b = cam.step(tag + 256, 1, 37, 140_000, Some([0.0; 2]));
        assert_eq!(b, [-a[0], -a[1]]);
    }

    #[test]
    fn stale_input_unwinds_only_our_offset_and_a_new_ride_starts_clean() {
        let mut cam = Camera::NEW;
        let mut sum = [0.4f32, -0.25];
        let p = empty();
        let tag = p.publish(BOAT, 1);
        for frame in 1..=400 {
            let target = if frame < 40 {
                Some([150.0, 69.0])
            } else {
                None
            };
            let d = cam.step(tag, 123, frame, frame as u64 * 16000, target);
            for a in 0..2 {
                assert!(d[a].to_degrees().abs() <= if frame < 40 { 8.67 } else { 2.401 });
                sum[a] += d[a];
            }
        }
        assert_eq!(cam.applied, [0.0; 2]);
        assert!((sum[0] - 0.4).abs() < 0.0001 && (sum[1] + 0.25).abs() < 0.0001);
        cam.step(tag, 123, 401, 6_416_000, Some([2.0, -1.0]));
        p.publish(FOOT, 2);
        let next = p.publish(BOAT, 3);
        assert_eq!(
            cam.step(next, 123, 402, 6_432_000, Some([0.0; 2])),
            [0.0; 2]
        );
    }
}
