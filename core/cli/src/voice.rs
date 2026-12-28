//! Reads texts aloud with the voices that are installed in Windows. They work without the internet.
//! The service starts this as "lomodo --voices", or as "lomodo --speak <voice>" with texts as input and WAV files as output.

use std::{error::Error, io::{self, Read, Write}};
use windows::{
    Media::SpeechSynthesis::{SpeechSynthesizer, VoiceInformation},
    Storage::Streams::DataReader,
    Win32::System::Com::{COINIT_MULTITHREADED, CoInitializeEx},
    core::HSTRING,
};

fn start() -> Result<(), Box<dyn Error>> {
    // SAFETY: called once, before anything else of Windows Runtime.
    unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).ok()? };
    Ok(())
}

/// One voice per line, name and language. The one chosen in Windows comes first.
pub fn list() -> Result<i32, Box<dyn Error>> {
    start()?;
    let first = SpeechSynthesizer::DefaultVoice()?;
    let line = |voice: &VoiceInformation| -> windows::core::Result<String> { Ok(format!("{}\t{}", voice.DisplayName()?, voice.Language()?)) };
    println!("{}", line(&first)?);
    for voice in SpeechSynthesizer::AllVoices()? {
        if voice.Id()? != first.Id()? {
            println!("{}", line(&voice)?);
        }
    }
    Ok(0)
}

/// Goes on until the input ends, so that only the first text has to wait for the start.
/// Each text and each WAV file has its length in front, in four bytes.
pub fn speak(name: &str) -> Result<i32, Box<dyn Error>> {
    start()?;
    let speaker = SpeechSynthesizer::new()?;
    // A voice that was removed since: the usual one speaks.
    if let Some(voice) = SpeechSynthesizer::AllVoices()?.into_iter().find(|v| v.DisplayName().is_ok_and(|n| n == name)) {
        speaker.SetVoice(&voice)?;
    }
    let (mut input, mut output) = (io::stdin().lock(), io::stdout().lock());
    let mut length = [0; 4];
    while input.read_exact(&mut length).is_ok() {
        let mut text = vec![0; u32::from_le_bytes(length) as usize];
        input.read_exact(&mut text)?;
        let sound = speaker.SynthesizeTextToStreamAsync(&HSTRING::from(String::from_utf8_lossy(&text).as_ref()))?.join()?;
        let size = u32::try_from(sound.Size()?)?;
        let reader = DataReader::CreateDataReader(&sound.GetInputStreamAt(0)?)?;
        reader.LoadAsync(size)?.join()?;
        let mut bytes = vec![0; size as usize];
        reader.ReadBytes(&mut bytes)?;
        output.write_all(&size.to_le_bytes())?;
        output.write_all(&bytes)?;
        output.flush()?;
    }
    Ok(0)
}
