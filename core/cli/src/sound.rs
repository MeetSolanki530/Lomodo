//! Turns any sound that Windows can play into plain samples: 16 kHz, one channel, 16 bits.
//! The service starts this as "lomodo --decode <type> <most bytes>", with the file as input and the samples as output.

use std::{error::Error, io::{self, Read, Write}};
use windows::{
    Win32::{
        Media::MediaFoundation::*,
        System::Com::{COINIT_MULTITHREADED, CoInitializeEx},
        UI::Shell::SHCreateMemStream,
    },
    core::{HSTRING, Interface},
};

const RATE: u32 = 16_000;
/// The exit code when the sound has more samples than asked for.
pub const TOO_LONG: i32 = 3;

pub fn decode(kind: &str, most: usize) -> Result<i32, Box<dyn Error>> {
    let mut data = Vec::new();
    io::stdin().lock().read_to_end(&mut data)?;
    let mut kind = kind;
    if let Some(webm) = crate::ogg::to_webm(&data) {
        (data, kind) = (webm, "audio/webm");
    }
    let mut out = io::BufWriter::new(io::stdout().lock());
    let mut written = 0;
    // SAFETY: Media Foundation is started first, and every buffer is unlocked before it is let go.
    // Nothing is shut down, because the program ends here.
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        MFStartup(MF_VERSION, MFSTARTUP_LITE)?;
        let memory = SHCreateMemStream(Some(&data)).ok_or("There is no memory for this sound.")?;
        let stream = MFCreateMFByteStreamOnStream(&memory)?;
        stream.cast::<IMFAttributes>()?.SetString(&MF_BYTESTREAM_CONTENT_TYPE, &HSTRING::from(kind))?;
        let reader = MFCreateSourceReaderFromByteStream(&stream, None)?;
        let first = MF_SOURCE_READER_FIRST_AUDIO_STREAM.0 as u32;
        // A film is fine too: only its sound is read.
        reader.SetStreamSelection(MF_SOURCE_READER_ALL_STREAMS.0 as u32, false)?;
        reader.SetStreamSelection(first, true)?;
        let wanted = MFCreateMediaType()?;
        wanted.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
        wanted.SetGUID(&MF_MT_SUBTYPE, &MFAudioFormat_PCM)?;
        for (name, value) in [(&MF_MT_AUDIO_BITS_PER_SAMPLE, 16), (&MF_MT_AUDIO_NUM_CHANNELS, 1), (&MF_MT_AUDIO_SAMPLES_PER_SECOND, RATE), (&MF_MT_AUDIO_BLOCK_ALIGNMENT, 2), (&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, RATE * 2)] {
            wanted.SetUINT32(name, value)?;
        }
        reader.SetCurrentMediaType(first, None, &wanted)?;
        loop {
            let (mut flags, mut sample) = (0, None);
            reader.ReadSample(first, 0, None, Some(&mut flags), None, Some(&mut sample))?;
            if let Some(sample) = sample {
                let buffer = sample.ConvertToContiguousBuffer()?;
                let (mut at, mut length) = (std::ptr::null_mut(), 0);
                buffer.Lock(&mut at, None, Some(&mut length))?;
                let written_now = out.write_all(std::slice::from_raw_parts(at, length as usize));
                buffer.Unlock()?;
                written_now?;
                written += length as usize;
            }
            if written > most {
                return Ok(TOO_LONG);
            }
            if flags & MF_SOURCE_READERF_ENDOFSTREAM.0 as u32 != 0 {
                break;
            }
        }
    }
    out.flush()?;
    Ok(0)
}
