//! Starts the local service, and makes sure it never outlives the window.

use crate::{job, windows};
use std::{
    env,
    error::Error,
    fs::{self, File},
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Manager};

const NO_WINDOW: u32 = 0x0800_0000;

pub struct Service {
    child: Child,
    closing: Arc<AtomicBool>,
}

/// The folder with models, chats and the engine. The service uses the same rule.
pub fn home() -> PathBuf {
    env::var_os("APP_HOME").map_or_else(
        || PathBuf::from(env::var_os("USERPROFILE").unwrap_or_default()).join(".lomodo"),
        PathBuf::from,
    )
}

fn command() -> Result<Command, Box<dyn Error>> {
    let folder = env::current_exe()?.parent().ok_or("The program folder is missing.")?.join("service");
    let mut command = Command::new(folder.join("node.exe"));
    command.arg(folder.join("service.mjs")).creation_flags(NO_WINDOW);
    Ok(command)
}

impl Service {
    /// Returns when the service answers, with its address.
    pub fn start(app: AppHandle) -> Result<(Self, String), Box<dyn Error>> {
        let logs = home().join("logs");
        fs::create_dir_all(&logs)?;
        let log = logs.join("service.log");
        let mut child = command()?
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(File::create(&log)?)
            .spawn()?;
        job::end_with_us(&child)?;
        let mut output = BufReader::new(child.stdout.take().ok_or("no output")?);
        let mut line = String::new();
        output.read_line(&mut line)?;
        let Some(address) = line.trim().strip_prefix("ready ").map(str::to_owned) else {
            let _ = child.kill();
            return Err(format!("The reason is in {}", log.display()).into());
        };
        let closing = Arc::new(AtomicBool::new(false));
        let ours = closing.clone();
        thread::spawn(move || {
            // The service says when the setting for closing the window or the colour changes, and when a call begins or ends.
            for line in output.lines().map_while(Result::ok) {
                if let Some(choice) = line.strip_prefix("tray ") {
                    crate::tray::show(&app, choice == "on");
                }
                if let Some(menu) = line.strip_prefix("menu ") {
                    crate::tray::say(&app, menu);
                }
                if let Some(colour) = line.strip_prefix("colour ") {
                    crate::look::choose(&app, colour);
                }
                if let Some(choice) = line.strip_prefix("startup ") {
                    crate::startup::follow(choice == "on");
                }
                if let Some(what) = line.strip_prefix("call ") {
                    crate::call::tell(&app, what);
                }
                if line == "folder" {
                    crate::folder::ask(&app);
                }
                if let Some(notice) = line.strip_prefix("notice ") {
                    crate::notice::show(&app, notice);
                }
                if let Some(job) = line.strip_prefix("print ") {
                    crate::print::make(&app, job);
                }
                if let Some(file) = line.strip_prefix("install ") {
                    crate::update::install(&app, file);
                }
            }
            if !ours.load(Ordering::SeqCst) {
                windows::tell(crate::NAME, "The local service stopped. Open the app again.");
                std::process::exit(1);
            }
        });
        Ok((Self { child, closing }, address))
    }

    /// Lets the service unload the model, but does not wait long for it.
    pub fn stop(mut self) {
        self.closing.store(true, Ordering::SeqCst);
        drop(self.child.stdin.take());
        let began = Instant::now();
        while began.elapsed() < Duration::from_secs(3) {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            thread::sleep(Duration::from_millis(30));
        }
        let _ = self.child.kill();
    }
}

/// One line for the service, such as what was clicked in the menu next to the clock.
pub fn tell(app: &AppHandle, line: &str) {
    if let Some(state) = app.try_state::<Mutex<Option<Service>>>()
        && let Some(service) = state.lock().unwrap().as_mut()
        && let Some(input) = service.child.stdin.as_mut()
    {
        let _ = writeln!(input, "{line}").and_then(|()| input.flush());
    }
}

/// Installs the engine for the installer, which reads the progress from `file`.
pub fn set_up(file: &Path) -> i32 {
    let done = command().and_then(|mut c| Ok(c.arg("--setup").arg(file).spawn()?)).and_then(|mut child| {
        job::end_with_us(&child)?;
        Ok(child.wait()?)
    });
    if done.is_ok_and(|status| status.success()) {
        return 0;
    }
    // The service writes the reason itself, unless it could not run at all.
    if !fs::read_to_string(file).is_ok_and(|text| text.starts_with("fail")) {
        let _ = fs::write(file, "fail The setup program stopped.\r\n");
    }
    1
}
