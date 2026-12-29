//! The microphone and the speaker of a call in the terminal. The service starts this as "lomodo --call".
//!
//! Input: a letter, a length in four bytes and the data. "p" plays samples, "s" silences what waits, "v" is the volume in percent.
//! Output, twenty times a second: how many samples wait to be played (four bytes), how loud it plays from 0 to 1 (a float),
//! and what the microphone heard. All samples have 24 kHz and 16 bits.

use crate::audio::{self, Microphone, Speaker, loudness};
use std::{
    collections::VecDeque,
    error::Error,
    io::{self, Read, Write},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};

const RATE: u32 = 24_000;
const BLOCK: usize = 1200;
/// What Windows gets ahead: 60 ms, so that silence comes at once.
const AHEAD: u32 = RATE * 6 / 100;
/// More than ten minutes nobody waits for.
const LONGEST: usize = RATE as usize * 600;

struct Queue {
    waiting: VecDeque<i16>,
    volume: f32,
}

pub fn run() -> Result<i32, Box<dyn Error>> {
    let queue = Arc::new(Mutex::new(Queue { waiting: VecDeque::new(), volume: 1. }));
    let into = queue.clone();
    thread::spawn(move || {
        let _ = listen(&mut io::stdin().lock(), &into);
        std::process::exit(0);
    });
    audio::begin();
    let speaker = Speaker::open(RATE)?;
    let microphone = Microphone::open(RATE)?;
    let mut out = io::stdout().lock();
    let (mut heard, mut played) = (Vec::new(), VecDeque::from(vec![0_i16; BLOCK * 2]));
    loop {
        thread::sleep(Duration::from_millis(10));
        let left = {
            let mut queue = queue.lock().unwrap();
            let count = speaker.room(AHEAD)?.min(queue.waiting.len());
            let volume = queue.volume;
            let next: Vec<i16> = queue.waiting.drain(..count).map(|s| (f32::from(s) * volume) as i16).collect();
            speaker.write(&next)?;
            played.extend(&next);
            queue.waiting.len() as u32 + speaker.waiting()?
        };
        microphone.read(&mut heard)?;
        while heard.len() >= BLOCK {
            // What sounds now was given to Windows a moment ago.
            let end = played.len() - (speaker.waiting()? as usize).min(played.len());
            let now: Vec<i16> = played.range(end.saturating_sub(BLOCK)..end).copied().collect();
            let level = if left == 0 { 0. } else { loudness(&now) };
            let extra = played.len().saturating_sub(BLOCK * 4);
            played.drain(..extra);
            out.write_all(&left.to_le_bytes())?;
            out.write_all(&level.to_le_bytes())?;
            out.write_all(&heard.drain(..BLOCK).flat_map(i16::to_le_bytes).collect::<Vec<u8>>())?;
            out.flush()?;
        }
    }
}

fn listen(input: &mut impl Read, queue: &Mutex<Queue>) -> io::Result<()> {
    let mut head = [0; 5];
    loop {
        input.read_exact(&mut head)?;
        let mut data = vec![0; (u32::from_le_bytes([head[1], head[2], head[3], head[4]]) as usize).min(LONGEST * 2)];
        input.read_exact(&mut data)?;
        let mut queue = queue.lock().unwrap();
        match head[0] {
            b'p' if queue.waiting.len() < LONGEST => queue.waiting.extend(data.chunks_exact(2).map(|b| i16::from_le_bytes([b[0], b[1]]))),
            b's' => queue.waiting.clear(),
            b'v' => queue.volume = f32::from(data.first().copied().unwrap_or(100).min(100)) / 100.,
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plays_silences_and_softens() {
        let queue = Mutex::new(Queue { waiting: VecDeque::new(), volume: 1. });
        let mut input: &[u8] = &[b'p', 4, 0, 0, 0, 1, 0, 255, 255, b's', 0, 0, 0, 0, b'p', 2, 0, 0, 0, 7, 0, b'v', 1, 0, 0, 0, 20];
        assert!(listen(&mut input, &queue).is_err());
        let queue = queue.into_inner().unwrap();
        assert_eq!(queue.waiting, [7]);
        assert!((queue.volume - 0.2).abs() < 0.001);
    }
}
