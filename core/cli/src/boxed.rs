//! Runs a program with the low level of trust that Windows has for what comes from outside. It can read, but Windows lets it
//! change only what is marked for this level: the folder that the service made for it. Everything it starts has the same level.

use std::{error::Error, ffi::OsString, mem::size_of, process::Command, ptr::null_mut};
use windows_sys::Win32::{
    Foundation::CloseHandle,
    Security::{
        CreateWellKnownSid, SECURITY_MAX_SID_SIZE, SID_AND_ATTRIBUTES, SetTokenInformation, TOKEN_ADJUST_DEFAULT, TOKEN_MANDATORY_LABEL, TOKEN_QUERY,
        TokenIntegrityLevel, WinLowLabelSid,
    },
    System::Threading::{GetCurrentProcess, OpenProcessToken},
};

use crate::job;

const SE_GROUP_INTEGRITY: u32 = 0x20;

/// This program takes the low level itself, because a child gets the level of the one that starts it. There is no way back up.
fn lower() -> Result<(), Box<dyn Error>> {
    let mut sid = [0u8; SECURITY_MAX_SID_SIZE as usize];
    let mut size = SECURITY_MAX_SID_SIZE;
    let mut token = null_mut();
    // SAFETY: the buffer has the largest size that a SID can have, and outlives the call that reads it. The token is checked and closed.
    let done = unsafe {
        if CreateWellKnownSid(WinLowLabelSid, null_mut(), sid.as_mut_ptr().cast(), &mut size) == 0
            || OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_DEFAULT | TOKEN_QUERY, &mut token) == 0
        {
            return Err(std::io::Error::last_os_error().into());
        }
        let label = TOKEN_MANDATORY_LABEL { Label: SID_AND_ATTRIBUTES { Sid: sid.as_mut_ptr().cast(), Attributes: SE_GROUP_INTEGRITY } };
        let done = SetTokenInformation(token, TokenIntegrityLevel, (&raw const label).cast(), size_of::<TOKEN_MANDATORY_LABEL>() as u32 + size);
        let reason = std::io::Error::last_os_error();
        CloseHandle(token);
        if done == 0 { Err(reason) } else { Ok(()) }
    };
    Ok(done?)
}

/// Nothing starts when the level could not be taken.
pub fn run(args: &[OsString]) -> Result<i32, Box<dyn Error>> {
    let (program, rest) = args.split_first().ok_or("There is nothing to run.")?;
    lower()?;
    let mut child = Command::new(program).args(rest).spawn()?;
    job::end_with_us(&child)?;
    Ok(child.wait()?.code().unwrap_or(1))
}
