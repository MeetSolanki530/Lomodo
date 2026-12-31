//! The "lomodo" command for a terminal. It passes the command to the service, which does the work.
//! The installer uses it to add the command to the PATH of the user, and to take it out again.

mod audio;
mod boxed;
mod call;
mod dictate;
#[path = "../../src/job.rs"]
mod job;
mod hear;
mod links;
mod ogg;
mod path;
mod place;
#[path = "../../src/sign.rs"]
mod sign;
mod sound;
mod terminal;
mod voice;

use std::{env, error::Error, io, process::Command};
use windows_sys::Win32::{
    Foundation::{CloseHandle, TRUE},
    System::{
        Console::SetConsoleCtrlHandler,
        Power::{ES_CONTINUOUS, ES_SYSTEM_REQUIRED, SetThreadExecutionState},
        Threading::{OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_QUOTA, SetProcessWorkingSetSize},
    },
};

fn main() {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let code = match args.first().and_then(|a| a.to_str()) {
        Some("--add-to-path") => path::change(true).map(|()| 0),
        Some("--remove-from-path") => path::change(false).map(|()| 0),
        Some("--awake") => awake(),
        Some("--decode") => sound::decode(&text(&args, 1), text(&args, 2).parse().unwrap_or(usize::MAX)),
        Some("--encode") => sound::encode(&text(&args, 1), text(&args, 2).parse().unwrap_or(24_000)),
        Some("--voices") => voice::list(),
        Some("--icon") => links::colour(&text(&args, 1), &text(&args, 2)),
        Some("--call") => call::run(),
        Some("--dictate") => dictate::run(),
        Some("--place") => place::tell(),
        Some("--trim") => trim(&text(&args, 1)),
        Some("--box") => boxed::run(&args[1..]),
        Some("--hear") => hear::run(&args[1..].iter().map(|a| a.to_string_lossy().into_owned()).collect::<Vec<_>>()),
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

/// Keeps the PC from going to sleep until the input ends. The screen may still turn off. Windows forgets it when this program ends.
fn awake() -> Result<i32, Box<dyn Error>> {
    // SAFETY: only takes flags. Zero means that Windows refused.
    if unsafe { SetThreadExecutionState(ES_CONTINUOUS | ES_SYSTEM_REQUIRED) } == 0 {
        return Err("Windows did not accept it.".into());
    }
    println!("awake");
    io::copy(&mut io::stdin(), &mut io::sink())?;
    Ok(0)
}

/// Lets Windows use the RAM of a program that does not need it now. What it needs again comes back by itself.
fn trim(process: &str) -> Result<i32, Box<dyn Error>> {
    let id: u32 = process.parse()?;
    // SAFETY: the handle is checked, only used here, and closed. Both sizes at their highest mean "as little as possible".
    let done = unsafe {
        let handle = OpenProcess(PROCESS_SET_QUOTA | PROCESS_QUERY_LIMITED_INFORMATION, 0, id);
        if handle.is_null() {
            return Err("There is no such program.".into());
        }
        let done = SetProcessWorkingSetSize(handle, usize::MAX, usize::MAX);
        CloseHandle(handle);
        done
    };
    Ok(i32::from(done == 0))
}

/// This program is in service/cli, and the service is one folder up.
fn run(args: &[std::ffi::OsString]) -> Result<i32, Box<dyn Error>> {
    let program = env::current_exe()?;
    let folder = program.ancestors().nth(2).ok_or("The program folder is missing.")?;
    let utf8 = terminal::Utf8::begin();
    let mut child = Command::new(folder.join("node.exe")).arg(folder.join("service.mjs")).args(args).env("APP_PTY", terminal::hidden()).spawn()?;
    job::end_with_us(&child)?;
    // Ctrl+C reaches the service too. It unloads the model first, and this program waits for that.
    // SAFETY: no handler is given, which means "ignore Ctrl+C". Set after the start, because a child inherits it.
    unsafe { SetConsoleCtrlHandler(None, TRUE) };
    let code = child.wait()?.code().unwrap_or(1);
    drop(utf8);
    Ok(code)
}

#[cfg(test)]
mod tests {
    use super::trim;

    #[test]
    fn gives_back_the_memory_of_a_program_that_is_there() {
        assert_eq!(trim(&std::process::id().to_string()).unwrap(), 0);
        assert!(trim("4294967292").is_err());
        assert!(trim("engine").is_err());
    }
}
