//! Writes in any program what a person says while two keys are held. The service starts this as "lomodo --dictate" and does the
//! writing down. Here are only the keys, the microphone, a small bar at the bottom of the screen, and the typing.
//!
//! Held, the keys record until they go up. After a short press it goes on by itself until the next one, and the words are typed meanwhile.
//!
//! Lines from the service: "keys ctrl+win", "colour <of the bar> <of the sign>", "note <while the keys are held>", "buttons <pause>\t<go on>\t<end>",
//! "show <text>\t<more>", "hide", "type <text>", and "ready", or "loading <text>" while the model is not in the memory.
//! Lines to it: "wanted" (the keys are held, but the model is not ready), "begin", "free" (it goes on by itself), "cancel", "refused", "silent", "microphone <reason>", and "part <bytes>" or, for
//! the last one, "sound <bytes>", followed by the new samples: 16 kHz, 16 bits.

use crate::{audio, sign};
use std::{
    error::Error,
    io::{self, BufRead, Write},
    mem,
    ptr::{null, null_mut},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicI32, Ordering},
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
/// Keys that go up before this were pressed, not held.
const PRESS: Duration = Duration::from_millis(400);
/// How often the service gets what is new.
const PART: usize = RATE as usize / 2;
const SHORTEST: usize = RATE as usize * 3 / 10;
const LONGEST: Duration = Duration::from_secs(300);
/// A key that no keyboard has. After it, Windows does not open the Start menu when the Win key goes up.
const NO_KEY: u16 = 0xE8;
/// Always the same, so that nothing jumps while one speaks.
const WIDE: f32 = 336.;
const HIGH: f32 = 50.;
const BARS: usize = 13;
type Rgb = [u8; 3];
const WHITE: Rgb = [255, 255, 255];
const QUIET: Rgb = [178, 184, 180];
const AMBER: Rgb = [0xf2, 0xae, 0x2e];

/// 'part' of the second colour in the first one.
fn mix(one: Rgb, two: Rgb, part: f32) -> Rgb {
    std::array::from_fn(|i| (f32::from(one[i]) + (f32::from(two[i]) - f32::from(one[i])) * part).round() as u8)
}
fn code([r, g, b]: Rgb) -> COLORREF {
    u32::from(b) << 16 | u32::from(g) << 8 | u32::from(r)
}
/// All of it is in the colour of the app.
struct Looks {
    ground: Rgb,
    edge: Rgb,
    bright: Rgb,
    strong: Rgb,
    soft: Rgb,
}
impl Looks {
    fn of(tone: Rgb) -> Self {
        let ground = mix([20, 21, 20], tone, 0.34);
        Self { ground, edge: mix(tone, WHITE, 0.22), bright: mix(tone, WHITE, 0.52), strong: mix(tone, WHITE, 0.14), soft: mix(ground, WHITE, 0.13) }
    }
}
/// Where the bar was clicked, from its left side. -1 is nowhere.
static CLICK: AtomicI32 = AtomicI32::new(-1);

/// What the bar shows now.
#[derive(Default, Clone, PartialEq)]
struct View {
    /// How long somebody has been speaking.
    clock: String,
    text: String,
    /// An explanation below the text, or a hint beside the clock. Not as bright.
    more: String,
    /// How loud the last moments were, while it listens.
    levels: Option<[u8; BARS]>,
    paused: bool,
    /// Something is loaded or written down: where the moving part is.
    busy: Option<usize>,
    /// To click on. They never take the cursor out of the program in which one writes.
    buttons: Vec<String>,
    /// The button under the mouse.
    over: Option<usize>,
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
    done: thread::JoinHandle<Result<(), String>>,
    heard: Arc<Mutex<Vec<i16>>>,
    began: Instant,
    /// Samples the service has.
    given: usize,
    /// Goes on without the keys.
    free: bool,
    /// Nothing that is said now counts.
    paused: Arc<AtomicBool>,
    /// How long it was paused before, and since when it is now.
    rested: Duration,
    rests: Option<Instant>,
    levels: Arc<Mutex<[u8; BARS]>>,
}
impl Recording {
    fn begin() -> Self {
        let going = Arc::new(AtomicBool::new(true));
        let levels = Arc::new(Mutex::new([0; BARS]));
        let heard = Arc::new(Mutex::new(Vec::new()));
        let paused = Arc::new(AtomicBool::new(false));
        let (go, show, all, rests) = (going.clone(), levels.clone(), heard.clone(), paused.clone());
        let done = thread::spawn(move || {
            audio::begin();
            let microphone = audio::Microphone::open(RATE).map_err(|e| e.message())?;
            let mut shown = 0;
            // A little longer than the keys, because the last word often ends with them.
            let mut left = 5;
            while left > 0 {
                if !go.load(Ordering::SeqCst) {
                    left -= 1;
                }
                thread::sleep(Duration::from_millis(30));
                let mut heard = all.lock().unwrap();
                let before = heard.len();
                microphone.read(&mut heard).map_err(|e| e.message())?;
                if rests.load(Ordering::SeqCst) {
                    heard.truncate(before);
                }
                while heard.len() - shown >= RATE as usize / 16 {
                    let level = audio::loudness(&heard[shown..shown + RATE as usize / 16]);
                    shown += RATE as usize / 16;
                    let mut all = show.lock().unwrap();
                    all.rotate_left(1);
                    all[BARS - 1] = (level * 900.).min(100.) as u8;
                }
            }
            Ok(())
        });
        Self { going, done, levels, heard, began: Instant::now(), given: 0, free: false, paused, rested: Duration::ZERO, rests: None }
    }
    fn is_paused(&self) -> bool {
        self.rests.is_some()
    }
    fn pause(&mut self) {
        match self.rests.take() {
            Some(since) => self.rested += since.elapsed(),
            None => self.rests = Some(Instant::now()),
        }
        self.paused.store(self.is_paused(), Ordering::SeqCst);
        *self.levels.lock().unwrap() = [0; BARS];
    }
    /// Without the pauses.
    fn passed(&self) -> Duration {
        self.began.elapsed().saturating_sub(self.rested + self.rests.map_or(Duration::ZERO, |since| since.elapsed()))
    }
    /// Samples that the service does not have yet, when there are at least this many.
    fn fresh(&mut self, least: usize) -> Option<Vec<i16>> {
        let heard = self.heard.lock().unwrap();
        let new = heard.len() - self.given;
        (new >= least).then(|| {
            self.given = heard.len();
            heard[heard.len() - new..].to_vec()
        })
    }
    /// Everything that was heard, and what is new of it.
    fn end(mut self) -> Result<(Vec<i16>, Vec<i16>), String> {
        self.going.store(false, Ordering::SeqCst);
        let new = self.fresh(0).unwrap_or_default();
        self.done.join().unwrap_or_else(|_| Err("The recording stopped.".into()))?;
        let all = mem::take(&mut *self.heard.lock().unwrap());
        // The last moment was recorded after the first look.
        let rest = [new, all[self.given.min(all.len())..].to_vec()].concat();
        Ok((all, rest))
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
    let mut names = [String::new(), String::new(), String::new()];
    let mut since: Option<Instant> = None;
    // Why nothing can be written down yet. Without it, listening begins at once.
    let mut loading = Some(String::new());
    // The keys were pressed while the model was loading. True when they went up again and it goes on by itself.
    let mut wanted: Option<bool> = None;
    let mut recording: Option<Recording> = None;
    // Until all keys are up, a shortcut that was not meant for this cannot begin a recording.
    let mut spoiled = false;
    // What the service wants to have shown. Without an explanation it is something that takes a moment, so it moves.
    let mut told = View::default();
    let start = Instant::now();
    // The bar says that the model is loading.
    let mut waits = false;
    // A recording ended while the keys were still down.
    let mut ended = false;
    let mut hide_at: Option<Instant> = None;
    loop {
        bar.messages();
        while let Ok(line) = lines.try_recv() {
            let (what, rest) = line.split_once(' ').unwrap_or((&line, ""));
            match what {
                "keys" => keys = Keys::read(rest).unwrap_or(keys),
                "colour" => bar.colour(rest),
                "note" => note = rest.into(),
                "ready" => loading = None,
                "loading" => loading = Some(rest.into()),
                "buttons" => {
                    for (name, text) in names.iter_mut().zip(rest.split('\t')) {
                        *name = text.into();
                    }
                }
                "show" if recording.is_none() => {
                    let (text, more) = rest.split_once('\t').unwrap_or((rest, ""));
                    told = View { text: text.into(), more: more.into(), ..View::default() };
                    bar.show(told.clone());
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
            let began = *since.get_or_insert_with(|| {
                // At once, or the Start menu opens when the keys go up.
                press(&[(NO_KEY, 0, false), (NO_KEY, 0, true)]);
                Instant::now()
            });
            if recording.is_none() && wanted.is_none() && began.elapsed() >= HOLD {
                wanted = Some(false);
                if loading.is_some() {
                    say("wanted")?;
                }
            }
        }
        let mut stop = false;
        if !held && let Some(began) = since.take() {
            let short = began.elapsed() < PRESS;
            match &mut recording {
                // Still loading: a short press waits for it, longer ones gave up. A second press gives up too.
                None if !ended && wanted == Some(true) => (wanted, spoiled) = (None, false),
                None if !ended && wanted == Some(false) && !short => wanted = None,
                // The second press ends it.
                Some(now) if now.free => stop = now.began < began,
                Some(now) if short => {
                    now.free = true;
                    say("free")?;
                }
                Some(_) => stop = true,
                None if short && !ended => {
                    if wanted.is_none() && loading.is_some() {
                        say("wanted")?;
                    }
                    wanted = Some(true);
                }
                None => {}
            }
        }
        if !held {
            ended = false;
        }
        if spoiled && wanted == Some(false) {
            wanted = None;
        }
        match (wanted, &loading) {
            (Some(free), None) => {
                let mut now = begin()?;
                if free {
                    now.free = true;
                    say("free")?;
                }
                (recording, wanted, hide_at) = (Some(now), None, None);
                waits = false;
            }
            (Some(_), Some(text)) if !text.is_empty() => {
                bar.show(View { text: text.clone(), busy: Some(step(start)), ..View::default() });
                (waits, hide_at) = (true, None);
            }
            (None, _) if mem::take(&mut waits) => bar.hide(),
            _ => {}
        }
        if let Some(now) = &mut recording {
            let clicked = bar.clicked();
            match clicked {
                Some(0) if now.free => now.pause(),
                Some(1) if now.free => stop = true,
                _ => {}
            }
            let clock = now.passed().as_secs();
            let buttons = if now.free { vec![names[usize::from(now.is_paused())].clone(), names[2].clone()] } else { vec![] };
            bar.show(View {
                clock: format!("{}:{:02}", clock / 60, clock % 60),
                // Where the buttons are after a short press.
                more: if now.free { String::new() } else { note.clone() },
                levels: Some(*now.levels.lock().unwrap()),
                paused: now.is_paused(),
                over: bar.over(),
                buttons,
                ..View::default()
            });
            if let Some(part) = now.fresh(PART) {
                give("part", &part)?;
            }
            let wrong = spoiled && !now.free;
            if stop || wrong || now.passed() > LONGEST || now.done.is_finished() {
                // The keys must go up before the next one.
                ended = held;
                spoiled |= held;
                since = None;
                let done = recording.take().unwrap().end();
                match done {
                    Ok((all, rest)) if !wrong && all.len() >= SHORTEST && audio::loudness(&all) >= 0.0005 => give("sound", &rest)?,
                    other => {
                        bar.hide();
                        match other {
                            Err(reason) => say(&format!("microphone {reason}"))?,
                            Ok((all, _)) if !wrong && all.len() >= SHORTEST => say("silent")?,
                            Ok(_) => say("cancel")?,
                        }
                    }
                }
            }
        }
        if recording.is_none() && bar.shown && !waits && told.more.is_empty() && !told.text.is_empty() {
            bar.show(View { busy: Some(step(start)), ..told.clone() });
        }
        if hide_at.is_some_and(|at| Instant::now() >= at) {
            hide_at = None;
            bar.hide();
        }
        thread::sleep(Duration::from_millis(if recording.is_some() { 33 } else { 40 }));
    }
}

/// Where the moving part is now.
fn step(start: Instant) -> usize {
    (start.elapsed().as_millis() / 90) as usize % (BARS + 4)
}

fn begin() -> io::Result<Recording> {
    say("begin")?;
    Ok(Recording::begin())
}

fn give(what: &str, sound: &[i16]) -> io::Result<()> {
    let bytes: Vec<u8> = sound.iter().flat_map(|s| s.to_le_bytes()).collect();
    let mut out = io::stdout().lock();
    writeln!(out, "{what} {}", bytes.len())?;
    out.write_all(&bytes)?;
    out.flush()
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
    colour: Rgb,
    sign: Rgb,
    /// From where to where each button goes.
    places: Vec<(i32, i32)>,
}
impl Bar {
    fn new() -> Result<Self, Box<dyn Error>> {
        let class: Vec<u16> = "LomodoDictation\0".encode_utf16().collect();
        // SAFETY: the name lives during both calls. The window belongs to this thread, which also reads its messages.
        let window = unsafe {
            let own = GetModuleHandleW(null());
            let kind = WNDCLASSW { lpfnWndProc: Some(hear), hInstance: own, hCursor: LoadCursorW(null_mut(), IDC_ARROW), lpszClassName: class.as_ptr(), ..mem::zeroed() };
            RegisterClassW(&kind);
            let window = CreateWindowExW(
                WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_LAYERED,
                class.as_ptr(), class.as_ptr(), WS_POPUP, 0, 0, 1, 1, null_mut(), null_mut(), own, null(),
            );
            if window.is_null() {
                return Err(io::Error::last_os_error().into());
            }
            SetLayeredWindowAttributes(window, 0, 250, LWA_ALPHA);
            // Round corners, drawn by Windows 11. On Windows 10 they stay square.
            let round = DWMWCP_ROUND;
            DwmSetWindowAttribute(window, DWMWA_WINDOW_CORNER_PREFERENCE as u32, (&raw const round).cast(), 4);
            window
        };
        Ok(Self { window, view: View::default(), shown: false, colour: [0x16, 0x4e, 0x35], sign: [0x16, 0x4e, 0x35], places: vec![] })
    }
    fn colour(&mut self, text: &str) {
        let (bar, icon) = text.split_once(' ').unwrap_or((text, text));
        self.colour = sign::read(bar).unwrap_or(self.colour);
        self.sign = sign::read(icon).unwrap_or(self.sign);
        let edge = code(Looks::of(self.colour).edge);
        // SAFETY: the number lives during the call. Windows 10 does not know it and refuses.
        unsafe { DwmSetWindowAttribute(self.window, DWMWA_BORDER_COLOR as u32, (&raw const edge).cast(), 4) };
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
    /// The button under the mouse.
    fn over(&self) -> Option<usize> {
        // SAFETY: both only fill what they are given.
        let (point, place) = unsafe {
            let (mut point, mut place) = (mem::zeroed::<POINT>(), mem::zeroed::<RECT>());
            GetCursorPos(&mut point);
            GetWindowRect(self.window, &mut place);
            (point, place)
        };
        let x = point.x - place.left;
        (point.y >= place.top && point.y < place.bottom).then(|| self.places.iter().position(|&(from, to)| x >= from && x < to)).flatten()
    }
    /// The button that was clicked since the last look.
    fn clicked(&self) -> Option<usize> {
        let x = CLICK.swap(-1, Ordering::SeqCst);
        self.places.iter().position(|&(from, to)| x >= from && x < to)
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
            let picture = Picture::draw(dc, &self.view, self.colour, self.sign, scale);
            let area = info.rcWork;
            let place = ((area.left + area.right - picture.wide) / 2, area.bottom - picture.high - (20. * scale) as i32);
            SetWindowPos(self.window, HWND_TOPMOST, place.0, place.1, picture.wide, picture.high, SWP_NOACTIVATE | SWP_SHOWWINDOW);
            BitBlt(dc, 0, 0, picture.wide, picture.high, picture.dc, 0, 0, SRCCOPY);
            ReleaseDC(self.window, dc);
            ValidateRect(self.window, null());
            self.places = picture.places.clone();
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
    places: Vec<(i32, i32)>,
}

/// The small bar hears only clicks, and stays in the background when it gets one.
unsafe extern "system" fn hear(window: HWND, message: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    match message {
        WM_MOUSEACTIVATE => MA_NOACTIVATE as LRESULT,
        WM_LBUTTONUP => {
            CLICK.store((l & 0xffff) as i32, Ordering::SeqCst);
            0
        }
        // SAFETY: everything else goes on as it came.
        _ => unsafe { DefWindowProcW(window, message, w, l) },
    }
}
impl Picture {
    unsafe fn draw(screen: HDC, view: &View, colour: Rgb, icon_colour: Rgb, scale: f32) -> Self {
        let px = |length: f32| (length * scale).round() as i32;
        let looks = Looks::of(colour);
        let (wide, high) = (px(WIDE), px(HIGH));
        // SAFETY: each object is chosen, used and given back here. The picture is freed with this struct.
        unsafe {
            let dc = CreateCompatibleDC(screen);
            let bitmap = CreateCompatibleBitmap(screen, wide, high);
            SelectObject(dc, bitmap);
            let face: Vec<u16> = "Segoe UI\0".encode_utf16().collect();
            let make = |weight: i32, size: f32| CreateFontW(-px(size), 0, 0, 0, weight, 0, 0, 0, DEFAULT_CHARSET.into(), 0, 0, CLEARTYPE_QUALITY.into(), 0, face.as_ptr());
            let (font, thick) = (make(400, 14.), make(600, 14.));
            let small = make(400, 12.);
            let old_font = SelectObject(dc, font);
            SetBkMode(dc, TRANSPARENT as i32);
            let measure = |text: &str| {
                let letters: Vec<u16> = text.encode_utf16().collect();
                let mut size = SIZE { cx: 0, cy: 0 };
                GetTextExtentPoint32W(dc, letters.as_ptr(), letters.len() as i32, &mut size);
                (letters, size)
            };
            let put = |x: i32, middle: i32, text: &str, paint: Rgb| {
                let (letters, size) = measure(text);
                SetTextColor(dc, code(paint));
                TextOutW(dc, x, middle - size.cy / 2, letters.as_ptr(), letters.len() as i32);
                size.cx
            };
            fill(dc, 0, 0, wide, high, looks.ground);
            let icon = px(30.);
            let sign = sign::draw(icon_colour, icon as u32);
            blend(dc, px(11.), (high - icon) / 2, icon, icon, looks.ground, &sign);

            let mut x = px(11.) + icon + px(14.);
            if view.levels.is_some() || view.busy.is_some() {
                let paint = if view.paused { AMBER } else { looks.bright };
                for i in 0..BARS {
                    let level = match (&view.levels, view.busy) {
                        (Some(levels), _) => f32::from(levels[i]),
                        // A small wave that passes by.
                        (None, Some(at)) => 60. / (1. + (at as f32 - 2. - i as f32).powi(2)),
                        _ => 0.,
                    };
                    let tall = px(3.) + (level / 100. * scale * 25.) as i32;
                    // The newest moment is the brightest.
                    let part = if view.busy.is_some() { 0.45 + level / 110. } else { 0.4 + 0.6 * i as f32 / BARS as f32 };
                    round(dc, (x + px(i as f32 * 6.), (high - tall) / 2, px(3.), tall), px(1.5), looks.ground, mix(looks.ground, paint, part));
                }
                x += px(BARS as f32 * 6. + 10.);
            }
            if !view.clock.is_empty() {
                SelectObject(dc, thick);
                put(x, high / 2, &view.clock, if view.paused { AMBER } else { WHITE });
                SelectObject(dc, font);
                x += px(46.);
            }
            // From the right, so that they stay in their places.
            let mut places = vec![];
            let mut to = wide - px(10.);
            for (i, name) in view.buttons.iter().enumerate().rev() {
                let last = i + 1 == view.buttons.len();
                let from = to - px(if last { 52. } else { 64. });
                let usual = if last { looks.strong } else { looks.soft };
                let ground = if view.over == Some(i) { mix(usual, WHITE, 0.16) } else { usual };
                round(dc, (from, px(9.), to - from, high - px(18.)), px(8.), looks.ground, ground);
                SelectObject(dc, thick);
                let size = measure(name).1;
                put((from + to - size.cx) / 2, high / 2, name, WHITE);
                SelectObject(dc, font);
                places.insert(0, (from, to));
                to = from - px(6.);
            }
            let room = to - px(4.) - x;
            let fit = |text: &str| {
                let mut text = text.to_string();
                while measure(&text).1.cx > room && text.pop().is_some() {
                    text = format!("{}…", text.trim_end_matches(['…', ' ']));
                    if text.chars().count() < 3 {
                        break;
                    }
                    text.pop();
                    text.pop();
                    text.push('…');
                }
                text
            };
            // An explanation has a line of its own below.
            let two = !view.text.is_empty() && !view.more.is_empty();
            let middle = high / 2;
            put(x, if two { middle - px(9.) } else { middle }, &fit(&view.text), WHITE);
            if two {
                SelectObject(dc, small);
            }
            put(x, if two { middle + px(9.) } else { middle }, &fit(&view.more), QUIET);
            SelectObject(dc, old_font);
            DeleteObject(font);
            DeleteObject(thick);
            DeleteObject(small);
            Self { dc, bitmap, wide, high, places }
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

unsafe fn fill(dc: HDC, x: i32, y: i32, wide: i32, high: i32, colour: Rgb) {
    // SAFETY: the brush is given back at once.
    unsafe {
        let brush = CreateSolidBrush(code(colour));
        FillRect(dc, &RECT { left: x, top: y, right: x + wide, bottom: y + high }, brush);
        DeleteObject(brush);
    }
}

/// Lays pixels with red, green, blue and how solid over one colour.
unsafe fn blend(dc: HDC, x: i32, y: i32, wide: i32, high: i32, under: Rgb, rgba: &[u8]) {
    let bgr: Vec<u8> = rgba
        .chunks(4)
        .flat_map(|p| {
            let [r, g, b] = mix(under, [p[0], p[1], p[2]], f32::from(p[3]) / 255.);
            [b, g, r, 0]
        })
        .collect();
    // SAFETY: there are four bytes for each pixel, and they live during the call.
    unsafe {
        let head = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER { biSize: mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: wide, biHeight: -high, biPlanes: 1, biBitCount: 32, ..mem::zeroed() },
            ..mem::zeroed()
        };
        SetDIBitsToDevice(dc, x, y, wide as u32, high as u32, 0, 0, 0, high as u32, bgr.as_ptr().cast(), &head, DIB_RGB_COLORS);
    }
}

/// A rectangle with smooth round corners. Windows itself draws them with steps.
unsafe fn round(dc: HDC, (x, y, wide, high): (i32, i32, i32, i32), corner: i32, under: Rgb, colour: Rgb) {
    let corner = corner.min(wide / 2).min(high / 2) as f32;
    let past = |v: f32, long: i32| (corner - v).max(v - (long as f32 - corner)).max(0.);
    let mut rgba = Vec::with_capacity((wide * high * 4) as usize);
    for row in 0..high {
        for column in 0..wide {
            let far = past(column as f32 + 0.5, wide).hypot(past(row as f32 + 0.5, high));
            let solid = (corner - far + 0.5).clamp(0., 1.);
            rgba.extend([colour[0], colour[1], colour[2], (solid * 255.) as u8]);
        }
    }
    // SAFETY: the list has as many pixels as said.
    unsafe { blend(dc, x, y, wide, high, under, &rgba) };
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
    fn pauses_without_losing_the_time_or_the_sound() {
        let mut now = Recording {
            going: Arc::new(AtomicBool::new(true)),
            done: thread::spawn(|| Ok(())),
            levels: Arc::new(Mutex::new([9; BARS])),
            heard: Arc::new(Mutex::new(vec![1; 100])),
            began: Instant::now() - Duration::from_secs(10),
            given: 0,
            free: true,
            paused: Arc::new(AtomicBool::new(false)),
            rested: Duration::ZERO,
            rests: None,
        };
        now.pause();
        assert!(now.is_paused() && now.paused.load(Ordering::SeqCst) && *now.levels.lock().unwrap() == [0; BARS]);
        // Three seconds of pause do not count.
        now.rests = Some(Instant::now() - Duration::from_secs(3));
        assert_eq!(now.passed().as_secs(), 7);
        now.pause();
        assert!(!now.is_paused() && !now.paused.load(Ordering::SeqCst));
        assert_eq!(now.passed().as_secs(), 7);
        // Nothing is given twice, and nothing gets lost at the end.
        assert_eq!(now.fresh(200), None);
        assert_eq!(now.fresh(50).map(|s| s.len()), Some(100));
        now.heard.lock().unwrap().extend([2; 30]);
        let (all, rest) = now.end().unwrap();
        assert_eq!((all.len(), rest), (130, vec![2; 30]));
    }

    #[test]
    fn types_every_letter_and_never_a_new_line() {
        let units: Vec<u16> = letters("Grüße,\n नमस्ते 👍").iter().filter(|k| !k.2).map(|k| k.1).collect();
        assert_eq!(String::from_utf16(&units).unwrap(), "Grüße, नमस्ते 👍 ");
    }

    /// With PICTURES set to a folder, the bar can be looked at.
    #[test]
    fn draws_the_bar() {
        let tone = std::env::var("TONE").ok().and_then(|t| sign::read(&t)).unwrap_or([0x16, 0x4e, 0x35]);
        let levels = Some([4, 20, 55, 30, 70, 42, 90, 35, 64, 22, 50, 74, 38]);
        let buttons = |first: &str| vec![first.to_string(), "End".to_string()];
        let speaks = View { clock: "0:06".into(), levels, ..View::default() };
        let views = [
            ("held", View { more: "Let go to write".into(), ..speaks.clone() }),
            ("free", View { buttons: buttons("Pause"), over: Some(1), ..speaks.clone() }),
            ("paused", View { buttons: buttons("Go on"), paused: true, levels: Some([0; BARS]), ..speaks }),
            ("loads", View { text: "Whisper base is loading".into(), busy: Some(7), ..View::default() }),
            ("says", View { text: "Nothing was heard".into(), more: "Check the microphone".into(), ..View::default() }),
            ("long", View { text: "Windows did not allow typing there, in this program".into(), more: "The program runs as administrator".into(), ..View::default() }),
        ];
        for (name, view) in views {
            // SAFETY: the picture is read while it lives.
            unsafe {
                let screen = GetDC(null_mut());
                let picture = Picture::draw(screen, &view, tone, [0x16, 0x4e, 0x35], 2.);
                // The same size, whatever it says.
                assert_eq!((picture.wide, picture.high), (672, 100));
                assert_eq!(picture.places.len(), view.buttons.len());
                assert!(picture.places.windows(2).all(|p| p[0].1 < p[1].0) && picture.places.iter().all(|p| p.1 < picture.wide));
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
                let [r, g, b] = Looks::of(tone).ground;
                assert_eq!(pixels[..3], [b, g, r]);
                if let Some(folder) = std::env::var_os("PICTURES") {
                    let mut file = format!("{} {}\n", picture.wide, picture.high).into_bytes();
                    file.extend(pixels);
                    std::fs::write(std::path::Path::new(&folder).join(name), file).unwrap();
                }
            }
        }
    }
}
