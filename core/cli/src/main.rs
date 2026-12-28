//! The "lomodo" command for a terminal. It passes the command to the service, which does the work.
//! The installer uses it to add the command to the PATH of the user, and to take it out again.

#[path = "../../src/job.rs"]
mod job;
mod ogg;
mod path;
mod sound;
mod voice;

use std::{env, error::Error, process::Command};
use windows_sys::Win32::{Foundation::TRUE, System::Console::SetConsoleCtrlHandler};

fn main() {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let code = match args.first().and_then(|a| a.to_str()) {
        Some("--add-to-path") => path::change(true).map(|()| 0),
        Some("--remove-from-path") => path::change(false).map(|()| 0),
        Some("--decode") => sound::decode(&text(&args, 1), text(&args, 2).parse().unwrap_or(usize::MAX)),
        Some("--voices") => voice::list(),
        Some("--speak") => voice::speak(&text(&args, 1)),
        None => run(&["help".into()]),
        _ => run(&args),
    };
    std::process::exit(code.unwrap_or_else(|reason| {
        eprintln!("lomodo could not start: {reason}");
        1
    }));
}

fn text(args: &[std::ffi::OsString], at: usize) -> String {
    args.get(at).map(|a| a.to_string_lossy().into_owned()).unwrap_or_default()
}

/// This program is in service/cli, and the service is one folder up.
fn run(args: &[std::ffi::OsString]) -> Result<i32, Box<dyn Error>> {
    let program = env::current_exe()?;
    let folder = program.ancestors().nth(2).ok_or("The program folder is missing.")?;
    let mut child = Command::new(folder.join("node.exe")).arg(folder.join("service.mjs")).args(args).spawn()?;
    job::end_with_us(&child)?;
    // Ctrl+C reaches the service too. It unloads the model first, and this program waits for that.
    // SAFETY: no handler is given, which means "ignore Ctrl+C". Set after the start, because a child inherits it.
    unsafe { SetConsoleCtrlHandler(None, TRUE) };
    Ok(child.wait()?.code().unwrap_or(1))
}
