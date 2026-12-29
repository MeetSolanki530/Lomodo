//! Writes in any program what a person says while two keys are held. The service starts this as "lomodo --dictate" and does the
//! writing down. Here are only the keys, the microphone, a small bar at the bottom of the screen, and the typing.
//!
//! Lines from the service: "keys ctrl+win", "colour #rrggbb", "note <text beside the clock>", "show <text>\t<more>", "hide", "type <text>".
//! Lines to it: "begin", "cancel", "refused", "silent", "microphone <reason>", and "sound <bytes>" followed by samples: 16 kHz, 16 bits.

use crate::{audio, sign};
use std::{
    error::Error,
    io::{self, BufRead, Write},
    mem,
    ptr::{null, null_mut},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::*,
    Graphics::{Dwm::*, Gdi::*},
    System::LibraryLoader::GetModuleHandleW,
    UI::{HiDpi::*, Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
};

const RATE: u32 = 16_000;
/// Shorter is a shortcut of Windows, such as Ctrl, Win and an arrow.
const HOLD: Duration = Duration::from_millis(180);
const SHORTEST: usize = RATE as usize * 3 / 10;
const LONGEST: Duration = Duration::from_secs(300);
/// A key that no keyboard has. After it, Windows does not open the Start menu when the Win key goes up.
const NO_KEY: u16 = 0xE8;
const HIGH: f32 = 44.;
const BARS: usize = 13;
const GROUND: COLORREF = 0x001e_1d1c;
const TEXT: COLORREF = 0x00eb_edec;
const QUIET: COLORREF = 0x00ab_afab;

/// What the bar shows now.
#[derive(Default, Clone, PartialEq)]
struct View {
    text: String,
    more: String,
    /// How loud the last moments were, while it listens.
    levels: Option<[u8; BARS]>,
}

/// Keys that are held to speak.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Keys {
    CtrlWin,
    One(u16),
}
impl Keys {
    fn read(text: &str) -> Option<Self> {
        Some(match text {
            "ctrl+win" => Self::CtrlWin,
            "right-ctrl" => Self::One(VK_RCONTROL),
            "f8" => Self::One(VK_F8),
            "f9" => Self::One(VK_F9),
            _ => return None,
        })
    }
    fn held(self, down: impl Fn(u16) -> bool) -> bool {
        match self {
            Self::CtrlWin => down(VK_CONTROL) && (down(VK_LWIN) || down(VK_RWIN)),
            Self::One(key) => down(key),
        }
    }
    /// Another key together with them means another shortcut.
    fn other(self, down: impl Fn(u16) -> bool) -> bool {
        let own = |key: u16| {
            matches!(key, VK_CONTROL | VK_LCONTROL | VK_RCONTROL | VK_LWIN | VK_RWIN | NO_KEY) || self == Self::One(key)
        };
        (0x08..=0xFE).filter(|&key| !own(key)).any(down)
    }
}

fn is_down(key: u16) -> bool {
    // SAFETY: only asks for the state of a key.
    (unsafe { GetAsyncKeyState(i32::from(key)) } as u16) & 0x8000 != 0
}

struct Recording {
    going: Arc<AtomicBool>,
    done: thread::JoinHandle<Result<Vec<i16>, String>>,
    levels: Arc<Mutex<[u8; BARS]>>,
}
impl Recording {
    fn begin() -> Self {
        let going = Arc::new(AtomicBool::new(true));
        let levels = Arc::new(Mutex::new([0; BARS]));
        let (go, show) = (going.clone(), levels.clone());
        let done = thread::spawn(move || {
            audio::begin();
            let microphone = audio::Microphone::open(RATE).map_err(|e| e.message())?;
            let (mut heard, mut shown) = (Vec::new(), 0);
            // A little longer than the keys, because the last word often ends with them.
            let mut left = 5;
            while left > 0 {
                if !go.load(Ordering::SeqCst) {
                    left -= 1;
                }
                thread::sleep(Duration::from_millis(30));
                microphone.read(&mut heard).map_err(|e| e.message())?;
                while heard.len() - shown >= RATE as usize / 16 {
                    let level = audio::loudness(&heard[shown..shown + RATE as usize / 16]);
                    shown += RATE as usize / 16;
                    let mut all = show.lock().unwrap();
                    all.rotate_left(1);
                    all[BARS - 1] = (level * 900.).min(100.) as u8;
                }
            }
            Ok(heard)
        });
        Self { going, done, levels }
    }
    fn end(self) -> Result<Vec<i16>, String> {
        self.going.store(false, Ordering::SeqCst);
        self.done.join().unwrap_or_else(|_| Err("The recording stopped.".into()))
    }
}

pub fn run() -> Result<i32, Box<dyn Error>> {
    // SAFETY: before any window is made. Without it, the bar is blurred on screens with large text.
    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    let (send, lines) = mpsc::channel::<String>();
    thread::spawn(move || {
        for line in io::stdin().lock().lines().map_while(Result::ok) {
            if send.send(line).is_err() {
                return;
            }
        }
        // The service is gone.
        std::process::exit(0);
    });
    let mut bar = Bar::new()?;
    let (mut keys, mut note) = (Keys::CtrlWin, String::new());
    let mut since: Option<Instant> = None;
    let mut recording: Option<Recording> = None;
    // Until all keys are up, a shortcut that was not meant for this cannot begin a recording.
    let mut spoiled = false;
    let mut hide_at: Option<Instant> = None;
    loop {
        bar.messages();
        while let Ok(line) = lines.try_recv() {
            let (what, rest) = line.split_once(' ').unwrap_or((&line, ""));
            match what {
                "keys" => keys = Keys::read(rest).unwrap_or(keys),
                "colour" => bar.colour(rest),
                "note" => note = rest.into(),
                "show" if recording.is_none() => {
                    let (text, more) = rest.split_once('\t').unwrap_or((rest, ""));
                    bar.show(View { text: text.into(), more: more.into(), levels: None });
                    // An explanation goes away by itself.
                    hide_at = (!more.is_empty()).then(|| Instant::now() + Duration::from_secs(4));
                }
                "hide" if recording.is_none() => bar.hide(),
                "type" => {
                    if recording.is_none() {
                        bar.hide();
                    }
                    if !write(rest) {
                        say("refused")?;
                    }
                }
                _ => {}
            }
        }
        let held = keys.held(is_down);
        if !held {
            spoiled = false;
        } else if keys.other(is_down) {
            spoiled = true;
        }
        if held && !spoiled {
            let began = *since.get_or_insert_with(Instant::now);
            if recording.is_none() && began.elapsed() >= HOLD {
                press(&[(NO_KEY, 0, false), (NO_KEY, 0, true)]);
                recording = Some(Recording::begin());
                hide_at = None;
                say("begin")?;
            }
        }
        if let Some(now) = &recording {
            let passed = since.map_or(Duration::ZERO, |s| s.elapsed());
            let clock = passed.as_secs();
            bar.show(View { text: format!("{}:{:02}", clock / 60, clock % 60), more: note.clone(), levels: Some(*now.levels.lock().unwrap()) });
            if !held || spoiled || passed > LONGEST || now.done.is_finished() {
                // Held too long: the keys must go up before the next one.
                spoiled = held;
                match recording.take().unwrap().end() {
                    Err(reason) => {
                        bar.hide();
                        say(&format!("microphone {reason}"))?;
                    }
                    Ok(_) if held && passed <= LONGEST => {
                        bar.hide();
                        say("cancel")?;
                    }
                    Ok(sound) if sound.len() < SHORTEST => {
                        bar.hide();
                        say("cancel")?;
                    }
                    Ok(sound) if audio::loudness(&sound) < 0.0005 => {
                        bar.hide();
                        say("silent")?;
                    }
                    Ok(sound) => {
                        let bytes: Vec<u8> = sound.iter().flat_map(|s| s.to_le_bytes()).collect();
                        let mut out = io::stdout().lock();
                        writeln!(out, "sound {}", bytes.len())?;
                        out.write_all(&bytes)?;
                        out.flush()?;
                    }
                }
            }
        }
        if !held {
            since = None;
        }
        if hide_at.is_some_and(|at| Instant::now() >= at) {
            hide_at = None;
            bar.hide();
        }
        thread::sleep(Duration::from_millis(if recording.is_some() { 33 } else { 40 }));
    }
}

fn say(line: &str) -> io::Result<()> {
    let mut out = io::stdout().lock();
    writeln!(out, "{line}")?;
    out.flush()
}

fn press(keys: &[(u16, u16, bool)]) -> bool {
    let all: Vec<INPUT> = keys
        .iter()
        .map(|&(key, letter, up)| INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 {
                ki: KEYBDINPUT {
                    wVk: key,
                    wScan: letter,
                    dwFlags: if letter == 0 { 0 } else { KEYEVENTF_UNICODE } | if up { KEYEVENTF_KEYUP } else { 0 },
                    time: 0,
                    dwExtraInfo: 0,
                },
            },
        })
        .collect();
    // SAFETY: the list lives during the call, and its length is right.
    unsafe { SendInput(all.len() as u32, all.as_ptr(), mem::size_of::<INPUT>() as i32) == all.len() as u32 }
}

/// Each letter as Unicode, whatever the keyboard is. A new line would send a message in many programs, so it becomes a space.
fn letters(text: &str) -> Vec<(u16, u16, bool)> {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    line.encode_utf16().chain([u16::from(b' ')]).flat_map(|unit| [(0, unit, false), (0, unit, true)]).collect()
}

/// False when Windows does not let this program type there, as in a window of an administrator.
fn write(text: &str) -> bool {
    // With Ctrl or Win still down, letters would be shortcuts.
    let began = Instant::now();
    while [VK_CONTROL, VK_LWIN, VK_RWIN, VK_MENU, VK_SHIFT].into_iter().any(is_down) {
        if began.elapsed() > Duration::from_secs(3) {
            return false;
        }
        thread::sleep(Duration::from_millis(20));
    }
    // In parts, because some programs lose letters when all come at once.
    letters(text).chunks(64).all(|part| {
        thread::sleep(Duration::from_millis(6));
        press(part)
    })
}

/// The small bar. It never takes the place of the program in front, and clicks go through it.
struct Bar {
    window: HWND,
    view: View,
    shown: bool,
    colour: [u8; 3],
}
impl Bar {
    fn new() -> Result<Self, Box<dyn Error>> {
        let class: Vec<u16> = "LomodoDictation\0".encode_utf16().collect();
        // SAFETY: the name lives during both calls. The window belongs to this thread, which also reads its messages.
        let window = unsafe {
            let own = GetModuleHandleW(null());
            let kind = WNDCLASSW { lpfnWndProc: Some(DefWindowProcW), hInstance: own, lpszClassName: class.as_ptr(), ..mem::zeroed() };
            RegisterClassW(&kind);
            let window = CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED | WS_EX_TRANSPARENT,
                class.as_ptr(), class.as_ptr(), WS_POPUP, 0, 0, 1, 1, null_mut(), null_mut(), own, null(),
            );
            if window.is_null() {
                return Err(io::Error::last_os_error().into());
            }
            SetLayeredWindowAttributes(window, 0, 246, LWA_ALPHA);
            // Round corners, drawn by Windows 11. On Windows 10 they stay square.
            let round = DWMWCP_ROUND;
            DwmSetWindowAttribute(window, DWMWA_WINDOW_CORNER_PREFERENCE as u32, (&raw const round).cast(), 4);
            window
        };
        Ok(Self { window, view: View::default(), shown: false, colour: [0x16, 0x4e, 0x35] })
    }
    fn colour(&mut self, text: &str) {
        self.colour = sign::read(text).unwrap_or(self.colour);
    }
    fn messages(&self) {
        // SAFETY: the usual loop for the windows of this thread, without waiting.
        unsafe {
            let mut message = mem::zeroed();
            while PeekMessageW(&mut message, null_mut(), 0, 0, PM_REMOVE) != 0 {
                DispatchMessageW(&message);
            }
        }
    }
    fn hide(&mut self) {
        if mem::take(&mut self.shown) {
            // SAFETY: the window lives as long as this.
            unsafe { ShowWindow(self.window, SW_HIDE) };
        }
    }
    fn show(&mut self, view: View) {
        if self.shown && self.view == view {
            return;
        }
        self.view = view;
        // SAFETY: everything that is taken from Windows is given back below.
        unsafe {
            // The screen on which the person writes.
            let screen = MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTOPRIMARY);
            let mut info = MONITORINFO { cbSize: mem::size_of::<MONITORINFO>() as u32, ..mem::zeroed() };
            GetMonitorInfoW(screen, &mut info);
            let (mut dpi, mut same) = (96, 96);
            GetDpiForMonitor(screen, MDT_EFFECTIVE_DPI, &mut dpi, &mut same);
            let scale = dpi as f32 / 96.;
            let dc = GetDC(self.window);
            let picture = Picture::draw(dc, &self.view, self.colour, scale);
            let area = info.rcWork;
            let place = ((area.left + area.right - picture.wide) / 2, area.bottom - picture.high - (20. * scale) as i32);
            SetWindowPos(self.window, HWND_TOPMOST, place.0, place.1, picture.wide, picture.high, SWP_NOACTIVATE | SWP_SHOWWINDOW);
            BitBlt(dc, 0, 0, picture.wide, picture.high, picture.dc, 0, 0, SRCCOPY);
            ReleaseDC(self.window, dc);
            ValidateRect(self.window, null());
        }
        self.shown = true;
    }
}

/// The bar as a picture in memory.
struct Picture {
    dc: HDC,
    bitmap: HBITMAP,
    wide: i32,
    high: i32,
}
impl Picture {
    unsafe fn draw(screen: HDC, view: &View, colour: [u8; 3], scale: f32) -> Self {
        let px = |length: f32| (length * scale).round() as i32;
        // SAFETY: each object is chosen, used and given back here. The picture is freed with this struct.
        unsafe {
            let dc = CreateCompatibleDC(screen);
            let face: Vec<u16> = "Segoe UI\0".encode_utf16().collect();
            let font = CreateFontW(-px(14.), 0, 0, 0, 400, 0, 0, 0, DEFAULT_CHARSET.into(), 0, 0, CLEARTYPE_QUALITY.into(), 0, face.as_ptr());
            let old_font = SelectObject(dc, font);
            let measure = |text: &str| {
                let letters: Vec<u16> = text.encode_utf16().collect();
                let mut size = SIZE { cx: 0, cy: 0 };
                GetTextExtentPoint32W(dc, letters.as_ptr(), letters.len() as i32, &mut size);
                (letters, size)
            };
            let (text, text_size) = measure(&view.text);
            let (more, more_size) = measure(&view.more);
            let icon = px(26.);
            let bars = if view.levels.is_some() { px(BARS as f32 * 6. + 8.) } else { 0 };
            // The clock may not make the bar jump when its numbers change.
            let first = if view.levels.is_some() { text_size.cx.max(px(30.)) } else { text_size.cx };
            let gap = if view.more.is_empty() { 0 } else { px(12.) };
            let wide = px(9.) + icon + px(12.) + bars + first + gap + more_size.cx + px(18.);
            let high = px(HIGH);
            let bitmap = CreateCompatibleBitmap(screen, wide, high);
            SelectObject(dc, bitmap);
            fill(dc, 0, 0, wide, high, GROUND);
            // The sign, laid over the ground pixel by pixel.
            let rgba = sign::draw(colour, icon as u32);
            let mix = |over: u8, under: u32, solid: u8| ((u32::from(over) * u32::from(solid) + under * (255 - u32::from(solid))) / 255) as u8;
            let bgr: Vec<u8> = rgba.chunks(4).flat_map(|p| [mix(p[2], GROUND >> 16 & 255, p[3]), mix(p[1], GROUND >> 8 & 255, p[3]), mix(p[0], GROUND & 255, p[3]), 0]).collect();
            let head = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER { biSize: mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: icon, biHeight: -icon, biPlanes: 1, biBitCount: 32, ..mem::zeroed() },
                ..mem::zeroed()
            };
            SetDIBitsToDevice(dc, px(9.), (high - icon) / 2, icon as u32, icon as u32, 0, 0, 0, icon as u32, bgr.as_ptr().cast(), &head, DIB_RGB_COLORS);
            let mut x = px(9.) + icon + px(12.);
            if let Some(levels) = &view.levels {
                let bright = |v: u8| u32::from(v) + (255 - u32::from(v)) * 45 / 100;
                let paint = bright(colour[2]) << 16 | bright(colour[1]) << 8 | bright(colour[0]);
                for (i, level) in levels.iter().enumerate() {
                    let tall = px(3.) + (f32::from(*level) / 100. * scale * 21.) as i32;
                    fill(dc, x + px(i as f32 * 6.), (high - tall) / 2, px(3.), tall, paint);
                }
                x += bars;
            }
            SetBkMode(dc, TRANSPARENT as i32);
            SetTextColor(dc, TEXT);
            TextOutW(dc, x, (high - text_size.cy) / 2, text.as_ptr(), text.len() as i32);
            SetTextColor(dc, QUIET);
            TextOutW(dc, x + first + gap, (high - more_size.cy) / 2, more.as_ptr(), more.len() as i32);
            SelectObject(dc, old_font);
            DeleteObject(font);
            Self { dc, bitmap, wide, high }
        }
    }
}
impl Drop for Picture {
    fn drop(&mut self) {
        // SAFETY: nobody uses them any more.
        unsafe {
            DeleteDC(self.dc);
            DeleteObject(self.bitmap);
        }
    }
}

unsafe fn fill(dc: HDC, x: i32, y: i32, wide: i32, high: i32, colour: COLORREF) {
    // SAFETY: the brush is given back at once.
    unsafe {
        let brush = CreateSolidBrush(colour);
        FillRect(dc, &RECT { left: x, top: y, right: x + wide, bottom: y + high }, brush);
        DeleteObject(brush);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn begins_only_with_its_own_keys() {
        let with = |down: &'static [u16]| move |key: u16| down.contains(&key);
        assert!(Keys::CtrlWin.held(with(&[VK_CONTROL, VK_LCONTROL, VK_LWIN])));
        assert!(!Keys::CtrlWin.held(with(&[VK_CONTROL])));
        assert!(!Keys::CtrlWin.other(with(&[VK_CONTROL, VK_LCONTROL, VK_LWIN])));
        // Ctrl, Win and an arrow changes the desktop.
        assert!(Keys::CtrlWin.other(with(&[VK_CONTROL, VK_LWIN, VK_RIGHT])));
        let f8 = Keys::read("f8").unwrap();
        assert!(f8.held(with(&[VK_F8])) && !f8.other(with(&[VK_F8])));
        assert_eq!(Keys::read("ctrl+t"), None);
    }

    #[test]
    fn types_every_letter_and_never_a_new_line() {
        let units: Vec<u16> = letters("Grüße,\n नमस्ते 👍").iter().filter(|k| !k.2).map(|k| k.1).collect();
        assert_eq!(String::from_utf16(&units).unwrap(), "Grüße, नमस्ते 👍 ");
    }

    /// With PICTURES set to a folder, the bar can be looked at.
    #[test]
    fn draws_the_bar() {
        let views = [
            ("listens", View { text: "0:06".into(), more: "Let go to write it".into(), levels: Some([4, 20, 55, 30, 70, 42, 90, 35, 64, 22, 50, 14, 8]) }),
            ("writes", View { text: "Writing it down".into(), ..View::default() }),
            ("says", View { text: "Nothing was heard".into(), more: "Check the microphone".into(), levels: None }),
        ];
        for (name, view) in views {
            // SAFETY: the picture is read while it lives.
            unsafe {
                let screen = GetDC(null_mut());
                let picture = Picture::draw(screen, &view, [0x16, 0x4e, 0x35], 2.);
                assert!(picture.wide > 200 && picture.high == 88);
                let mut head = BITMAPINFO {
                    bmiHeader: BITMAPINFOHEADER { biSize: 40, biWidth: picture.wide, biHeight: -picture.high, biPlanes: 1, biBitCount: 32, ..mem::zeroed() },
                    ..mem::zeroed()
                };
                let mut pixels = vec![0_u8; (picture.wide * picture.high * 4) as usize];
                let copy = CreateCompatibleBitmap(screen, 1, 1);
                SelectObject(picture.dc, copy);
                GetDIBits(screen, picture.bitmap, 0, picture.high as u32, pixels.as_mut_ptr().cast(), &mut head, DIB_RGB_COLORS);
                DeleteObject(copy);
                ReleaseDC(null_mut(), screen);
                assert_eq!(pixels[..3], [0x1e, 0x1d, 0x1c]);
                if let Some(folder) = std::env::var_os("PICTURES") {
                    let mut file = format!("{} {}\n", picture.wide, picture.high).into_bytes();
                    file.extend(pixels);
                    std::fs::write(std::path::Path::new(&folder).join(name), file).unwrap();
                }
            }
        }
    }
}
