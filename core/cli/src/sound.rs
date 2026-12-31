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

/// The encoders of Windows only take this rate and a few others, so that speech is made twice as dense first.
const OUT_RATE: u32 = 48_000;

/// Packs plain samples of one channel and 16 bits, read from the input, as mp3, aac or flac.
/// The service starts this as "lomodo --encode <format> <rate>".
pub fn encode(format: &str, rate: u32) -> Result<i32, Box<dyn Error>> {
    let (container, kind, each) = match format {
        "mp3" => (MFTranscodeContainerType_MP3, MFAudioFormat_MP3, 12_000),
        "aac" => (MFTranscodeContainerType_ADTS, MFAudioFormat_AAC, 12_000),
        "flac" => (MFTranscodeContainerType_FLAC, MFAudioFormat_FLAC, OUT_RATE * 2),
        _ => return Err("This format is not possible.".into()),
    };
    let mut data = Vec::new();
    io::stdin().lock().read_to_end(&mut data)?;
    let samples: Vec<i16> = data.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]])).collect();
    let dense = denser(&samples, rate);
    // SAFETY: Media Foundation is started first, and every buffer is unlocked before it is let go.
    // Nothing is shut down, because the program ends here.
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED).ok()?;
        MFStartup(MF_VERSION, MFSTARTUP_LITE)?;
        let memory = SHCreateMemStream(None).ok_or("There is no memory for this sound.")?;
        let stream = MFCreateMFByteStreamOnStream(&memory)?;
        let mut choices = None;
        MFCreateAttributes(&mut choices, 1)?;
        let choices = choices.ok_or("Windows made no list.")?;
        choices.SetGUID(&MF_TRANSCODE_CONTAINERTYPE, &container)?;
        let writer = MFCreateSinkWriterFromURL(None, &stream, &choices)?;
        let sound = |subtype, bits: u32, block: u32, bytes: u32| -> windows::core::Result<IMFMediaType> {
            let one = MFCreateMediaType()?;
            one.SetGUID(&MF_MT_MAJOR_TYPE, &MFMediaType_Audio)?;
            one.SetGUID(&MF_MT_SUBTYPE, subtype)?;
            for (name, value) in [(&MF_MT_AUDIO_NUM_CHANNELS, 1), (&MF_MT_AUDIO_SAMPLES_PER_SECOND, OUT_RATE), (&MF_MT_AUDIO_BLOCK_ALIGNMENT, block), (&MF_MT_AUDIO_AVG_BYTES_PER_SECOND, bytes)] {
                one.SetUINT32(name, value)?;
            }
            if bits > 0 {
                one.SetUINT32(&MF_MT_AUDIO_BITS_PER_SAMPLE, bits)?;
            }
            Ok(one)
        };
        let track = writer.AddStream(&match format {
            "mp3" => sound(&kind, 0, 1, each)?,
            "aac" => sound(&kind, 16, 1, each)?,
            _ => sound(&kind, 16, 2, each)?,
        })?;
        writer.SetInputMediaType(track, &sound(&MFAudioFormat_PCM, 16, 2, OUT_RATE * 2)?, None)?;
        writer.BeginWriting()?;
        // One second at a time.
        for (i, part) in dense.chunks(OUT_RATE as usize).enumerate() {
            let length = (part.len() * 2) as u32;
            let buffer = MFCreateMemoryBuffer(length)?;
            let mut at = std::ptr::null_mut();
            buffer.Lock(&mut at, None, None)?;
            std::ptr::copy_nonoverlapping(part.as_ptr().cast::<u8>(), at, length as usize);
            buffer.Unlock()?;
            buffer.SetCurrentLength(length)?;
            let sample = MFCreateSample()?;
            sample.AddBuffer(&buffer)?;
            sample.SetSampleTime(i as i64 * 10_000_000)?;
            sample.SetSampleDuration(part.len() as i64 * 10_000_000 / i64::from(OUT_RATE))?;
            writer.WriteSample(track, &sample)?;
        }
        writer.Finalize()?;
        let length = stream.GetLength()? as usize;
        stream.SetCurrentPosition(0)?;
        let mut packed = vec![0_u8; length];
        let mut done = 0;
        while done < length {
            let mut now = 0;
            stream.Read(&mut packed[done..], &mut now)?;
            if now == 0 {
                break;
            }
            done += now as usize;
        }
        io::stdout().lock().write_all(&packed[..done])?;
    }
    Ok(0)
}

/// The same sound at the rate of the encoders, with straight lines between the samples.
fn denser(samples: &[i16], rate: u32) -> Vec<i16> {
    if rate == OUT_RATE || samples.is_empty() {
        return samples.to_vec();
    }
    let count = (samples.len() as u64 * u64::from(OUT_RATE) / u64::from(rate.max(1))) as usize;
    (0..count)
        .map(|i| {
            let at = i as f64 * f64::from(rate) / f64::from(OUT_RATE);
            let (first, share) = (at as usize, at.fract());
            let a = f64::from(samples[first.min(samples.len() - 1)]);
            let b = f64::from(samples[(first + 1).min(samples.len() - 1)]);
            (a + (b - a) * share).round() as i16
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::denser;

    #[test]
    fn doubles_the_samples_and_keeps_their_line() {
        assert_eq!(denser(&[0, 100, -100], 24_000), [0, 50, 100, 0, -100, -100]);
        assert_eq!(denser(&[1, 2], 48_000), [1, 2]);
        assert!(denser(&[], 24_000).is_empty());
    }
}
