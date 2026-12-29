//! The microphone and the speaker of Windows, as plain samples with one channel. Windows changes the rate and the channels.

use windows::Win32::{
    Media::Audio::*,
    System::Com::{CLSCTX_ALL, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx},
};

type Result<T> = windows::core::Result<T>;
/// Kept by Windows, in units of 100 ns.
const BUFFER: i64 = 2_000_000;

/// Each thread that uses sound calls this first.
pub fn begin() {
    // SAFETY: a second call only says that it was done before.
    let _ = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
}

fn open(flow: EDataFlow, rate: u32) -> Result<IAudioClient> {
    let format = WAVEFORMATEX {
        wFormatTag: WAVE_FORMAT_PCM as u16,
        nChannels: 1,
        nSamplesPerSec: rate,
        nAvgBytesPerSec: rate * 2,
        nBlockAlign: 2,
        wBitsPerSample: 16,
        cbSize: 0,
    };
    // SAFETY: the format lives during the call, and every object is counted by the crate.
    unsafe {
        let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        // The ones for speaking: there Windows takes the sound of the speaker out of the microphone, where the driver can.
        let client: IAudioClient2 = devices.GetDefaultAudioEndpoint(flow, eCommunications)?.Activate(CLSCTX_ALL, None)?;
        let kind = AudioClientProperties { cbSize: size_of::<AudioClientProperties>() as u32, eCategory: AudioCategory_Communications, ..Default::default() };
        client.SetClientProperties(&kind)?;
        client.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_AUTOCONVERTPCM | AUDCLNT_STREAMFLAGS_SRC_DEFAULT_QUALITY, BUFFER, 0, &format, None)?;
        Ok(client.into())
    }
}

pub struct Microphone {
    client: IAudioClient,
    capture: IAudioCaptureClient,
}
impl Microphone {
    pub fn open(rate: u32) -> Result<Self> {
        let client = open(eCapture, rate)?;
        // SAFETY: the client was initialised just now.
        unsafe {
            let capture = client.GetService()?;
            client.Start()?;
            Ok(Self { client, capture })
        }
    }
    /// Adds everything that was heard since the last call.
    pub fn read(&self, into: &mut Vec<i16>) -> Result<()> {
        // SAFETY: the samples are copied before the buffer is given back.
        unsafe {
            while self.capture.GetNextPacketSize()? > 0 {
                let (mut at, mut count, mut flags) = (std::ptr::null_mut(), 0, 0);
                self.capture.GetBuffer(&mut at, &mut count, &mut flags, None, None)?;
                if flags & AUDCLNT_BUFFERFLAGS_SILENT.0 as u32 != 0 || at.is_null() {
                    into.resize(into.len() + count as usize, 0);
                } else {
                    into.extend_from_slice(std::slice::from_raw_parts(at.cast::<i16>(), count as usize));
                }
                self.capture.ReleaseBuffer(count)?;
            }
        }
        Ok(())
    }
}
impl Drop for Microphone {
    fn drop(&mut self) {
        // SAFETY: stopping twice does nothing.
        let _ = unsafe { self.client.Stop() };
    }
}

pub struct Speaker {
    client: IAudioClient,
    render: IAudioRenderClient,
    size: u32,
}
impl Speaker {
    pub fn open(rate: u32) -> Result<Self> {
        let client = open(eRender, rate)?;
        // SAFETY: the client was initialised just now.
        unsafe {
            let (render, size) = (client.GetService()?, client.GetBufferSize()?);
            client.Start()?;
            Ok(Self { client, render, size })
        }
    }
    /// Samples that Windows has and did not play yet.
    pub fn waiting(&self) -> Result<u32> {
        // SAFETY: only asks for a number.
        unsafe { self.client.GetCurrentPadding() }
    }
    pub fn write(&self, samples: &[i16]) -> Result<()> {
        if samples.is_empty() {
            return Ok(());
        }
        // SAFETY: the buffer has room for as many samples as asked for, and they fit by `room`.
        unsafe {
            let at = self.render.GetBuffer(samples.len() as u32)?;
            std::ptr::copy_nonoverlapping(samples.as_ptr(), at.cast::<i16>(), samples.len());
            self.render.ReleaseBuffer(samples.len() as u32, 0)
        }
    }
    /// How many samples to write now, so that no more than this many wait. A short queue can be silenced at once.
    pub fn room(&self, most: u32) -> Result<usize> {
        Ok(most.min(self.size).saturating_sub(self.waiting()?) as usize)
    }
}
impl Drop for Speaker {
    fn drop(&mut self) {
        // SAFETY: stopping twice does nothing.
        let _ = unsafe { self.client.Stop() };
    }
}

/// How loud, from 0 to 1.
pub fn loudness(samples: &[i16]) -> f32 {
    if samples.is_empty() {
        return 0.;
    }
    (samples.iter().map(|&s| (f32::from(s) / 32768.).powi(2)).sum::<f32>() / samples.len() as f32).sqrt()
}
