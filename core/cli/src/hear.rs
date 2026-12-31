//! Writes down speech with the models of TinyASR (core/tinyasr). It answers like the server of whisper.cpp, so the service asks both the same way.
//! Each pack knows a few languages. The language is found first, and then the pack that knows it is loaded.

use std::{
    collections::HashMap,
    error::Error,
    fmt::Write as _,
    fs::File,
    io::{BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use tinyasr::{DEFAULT_BEAM, Files, Models, SAMPLE_RATE, Transcription, Word, lid};

type Outcome<T> = Result<T, Box<dyn Error>>;
/// The largest request: two hours of sound in two bytes per sample, and some room.
const LARGEST: usize = 512 * 1024 * 1024;
/// Packs that stay loaded. Each takes about 120 MB.
const KEPT: usize = 2;
/// Below this the language finder is not sure, and one of the installed languages is taken.
const SURE: f32 = 0.6;
/// A line of subtitles ends at the first pause between sentences, or after so many seconds.
const LINE: f32 = 8.0;

/// What went wrong, as a status and a short word for the service.
struct Refusal(u16, String);

struct Pack {
    file: PathBuf,
    langs: Vec<String>,
}

struct Ear {
    packs: Vec<Pack>,
    loaded: Vec<(usize, Models)>,
    vad: Vec<u8>,
    paragraphs: Vec<u8>,
    finder: lid::Model,
    threads: usize,
}

fn unpacked(file: &Path) -> Outcome<Vec<u8>> {
    let mut data = Vec::new();
    flate2::read::GzDecoder::new(BufReader::new(File::open(file)?)).read_to_end(&mut data).map_err(|e| format!("{}: {e}", file.display()))?;
    Ok(data)
}

/// The languages stand in the name of a pack: en-es-it-pt.tzf.gz. Its variants, such as uz-Cyrl, are known after loading.
fn langs_in(file: &Path) -> Vec<String> {
    let name = file.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    name.trim_end_matches(".gz").trim_end_matches(".tzf").split('-').map(str::to_lowercase).collect()
}
/// The part before the first dash. Norwegian has two codes for one language.
fn base(code: &str) -> String {
    let plain = code.split(['-', '_']).next().unwrap_or_default().to_lowercase();
    if plain == "nb" || plain == "nn" { "no".into() } else { plain }
}

impl Ear {
    fn new(common: &Path, files: &[PathBuf]) -> Outcome<Ear> {
        let threads = thread::available_parallelism().map_or(4, |n| (n.get() / 2).clamp(1, 8));
        let vad = unpacked(&common.join("silero_vad.onnx.gz"))?;
        let mut finder = lid::Model::from_bytes(&unpacked(&common.join("tinylid.bin.gz"))?)?;
        finder.set_vad(&vad)?;
        finder.set_threads(threads);
        let packs = files.iter().map(|file| Pack { file: file.clone(), langs: langs_in(file) }).collect();
        let mut ear = Ear { packs, loaded: Vec::new(), vad, paragraphs: unpacked(&common.join("tinypar.tpar.gz"))?, finder, threads };
        // The first one is the one that was chosen. When it is damaged, that is said now.
        ear.pack(0)?;
        ear.look();
        Ok(ear)
    }

    /// The pack with this number, loaded. The one that was not used for the longest time makes room.
    fn pack(&mut self, number: usize) -> Outcome<&Models> {
        if let Some(at) = self.loaded.iter().position(|(n, _)| *n == number) {
            let used = self.loaded.remove(at);
            self.loaded.push(used);
        } else {
            let file = &self.packs.get(number).ok_or("There is no such pack.")?.file;
            let mut models = Models::load(Files { asr: &unpacked(file)?, vad: &self.vad }).map_err(|e| format!("{}: {e}", file.display()))?;
            models.set_para(Some(&self.paragraphs))?;
            models.set_threads(self.threads);
            if self.loaded.len() >= KEPT {
                self.loaded.remove(0);
            }
            self.loaded.push((number, models));
        }
        Ok(&self.loaded.last().ok_or("Nothing is loaded.")?.1)
    }

    /// A pack that knows this language. One that was downloaded a moment ago is found too.
    fn knows(&mut self, lang: &str) -> Option<usize> {
        let lang = base(lang);
        let find = |packs: &[Pack]| packs.iter().position(|p| p.langs.contains(&lang) && p.file.is_file());
        find(&self.packs).or_else(|| {
            self.look();
            find(&self.packs)
        })
    }

    /// Adds the packs in the folder of the first one.
    fn look(&mut self) {
        let Some(folder) = self.packs.first().and_then(|p| p.file.parent()).map(Path::to_path_buf) else { return };
        for entry in std::fs::read_dir(folder).into_iter().flatten().flatten() {
            let file = entry.path();
            let name = entry.file_name().to_string_lossy().into_owned();
            // While a file is being joined, a .base file stands beside it.
            if name.ends_with(".tzf.gz") && !file.with_file_name(format!("{name}.base")).exists() && !self.packs.iter().any(|p| p.file == file) {
                self.packs.push(Pack { langs: langs_in(&file), file });
            }
        }
    }

    /// The language of a recording. None when nobody speaks.
    fn language(&mut self, sound: &[f32]) -> Result<Option<String>, Refusal> {
        let Some((heard, sure)) = self.finder.detect(sound, &[]) else { return Ok(None) };
        if self.knows(&heard).is_some() {
            return Ok(Some(heard));
        }
        if sure >= SURE {
            return Err(Refusal(422, base(&heard)));
        }
        let mine: Vec<&str> = self.packs.iter().flat_map(|p| p.langs.iter().map(String::as_str)).collect();
        Ok(self.finder.detect(sound, &mine).map(|(lang, _)| lang))
    }

    fn write(&mut self, sound: &[f32], wanted: &str) -> Result<(String, Vec<Vec<Word>>), Refusal> {
        let lang = match wanted {
            "" | "auto" => match self.language(sound)? {
                Some(lang) => lang,
                None => return Ok(("unknown".into(), Vec::new())),
            },
            _ => wanted.to_string(),
        };
        let number = self.knows(&lang).ok_or_else(|| Refusal(422, base(&lang)))?;
        let models = self.pack(number).map_err(|e| Refusal(500, e.to_string()))?;
        // The language finder and the pack name variants in their own ways. Then the plain language is meant.
        let mut work = Transcription::new(models, &lang, DEFAULT_BEAM).or_else(|_| Transcription::new(models, &base(&lang), DEFAULT_BEAM)).map_err(|e| Refusal(400, e))?;
        let mut pieces = Vec::new();
        // In minutes, so that a long recording does not lie in the memory twice.
        for part in sound.chunks(SAMPLE_RATE as usize * 60) {
            work.push(part);
            pieces.extend(work.by_ref());
        }
        work.finish();
        pieces.extend(work.by_ref());
        Ok((base(&lang), pieces))
    }
}

fn le(data: &[u8], at: usize, size: usize) -> usize {
    data.iter().skip(at).take(size).rev().fold(0, |sum, b| (sum << 8) | usize::from(*b))
}

/// Samples of a WAV file, as one channel with 16 kHz.
fn samples(wav: &[u8]) -> Option<Vec<f32>> {
    if wav.len() < 12 || &wav[..4] != b"RIFF" || &wav[8..12] != b"WAVE" {
        return None;
    }
    let (mut at, mut form) = (12, None);
    while at + 8 <= wav.len() {
        let (name, size) = (&wav[at..at + 4], le(wav, at + 4, 4));
        let from = at + 8;
        // Programs that write while they record leave the size at its largest.
        let to = from.saturating_add(size).min(wav.len());
        if name == b"fmt " && to - from >= 16 {
            let kind = le(wav, from, 2);
            form = Some((if kind == 0xfffe { le(wav, from + 24, 2) } else { kind }, le(wav, from + 2, 2), le(wav, from + 4, 4), le(wav, from + 14, 2)));
        } else if name == b"data" {
            let (kind, channels, rate, bits) = form?;
            let width = bits / 8;
            if channels == 0 || !(1_000..=768_000).contains(&rate) {
                return None;
            }
            let one: fn(&[u8]) -> f32 = match (kind, bits) {
                (1, 16) => |b| f32::from(i16::from_le_bytes([b[0], b[1]])) / 32_768.0,
                (1, 24) => |b| (i32::from_le_bytes([0, b[0], b[1], b[2]]) >> 8) as f32 / 8_388_608.0,
                (1, 32) => |b| i32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f32 / 2_147_483_648.0,
                (3, 32) => |b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]).clamp(-1.0, 1.0),
                (1, 8) => |b| (f32::from(b[0]) - 128.0) / 128.0,
                _ => return None,
            };
            let mono: Vec<f32> = wav[from..to].chunks_exact(width * channels).map(|frame| frame.chunks_exact(width).map(one).sum::<f32>() / channels as f32).map(|v| if v.is_finite() { v } else { 0.0 }).collect();
            return Some(if rate == SAMPLE_RATE as usize { mono } else { lid::resample(&mono, rate as u32, SAMPLE_RATE) });
        }
        at = to + (size & 1);
    }
    None
}

fn find(data: &[u8], what: &[u8], from: usize) -> Option<usize> {
    data.get(from..)?.windows(what.len()).position(|w| w == what).map(|at| at + from)
}

/// The parts of a form by their names.
fn parts<'a>(body: &'a [u8], kind: &str) -> Option<HashMap<String, &'a [u8]>> {
    let mark = format!("--{}", kind.split("boundary=").nth(1)?.split(';').next()?.trim().trim_matches('"'));
    let end = format!("\r\n{mark}");
    let mut found = HashMap::new();
    let mut at = find(body, mark.as_bytes(), 0)? + mark.len();
    while body.get(at..at + 2) == Some(b"\r\n") {
        let head = find(body, b"\r\n\r\n", at)?;
        let close = find(body, end.as_bytes(), head + 4)?;
        let text = String::from_utf8_lossy(&body[at..head]).into_owned();
        if let Some(name) = text.split("; name=\"").nth(1).and_then(|rest| rest.split('"').next()) {
            found.insert(name.to_string(), &body[head + 4..close]);
        }
        at = close + end.len();
    }
    Some(found)
}

fn quoted(text: &str) -> String {
    let mut out = String::from("\"");
    for c in text.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if (c as u32) < 0x20 => {
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
    out
}

/// Pieces can be twenty seconds long. For subtitles they are cut after a sentence, or where the line gets too long.
fn lines(pieces: Vec<Vec<Word>>) -> Vec<Vec<Word>> {
    let mut lines: Vec<Vec<Word>> = Vec::new();
    for piece in pieces {
        let mut line: Vec<Word> = Vec::new();
        for word in piece {
            let ended = line.last().is_some_and(|w| w.text.trim_end().ends_with(['.', '?', '!', '。', '？', '！', '।', '؟', '۔']));
            if !word.join && line.first().is_some_and(|first| ended || word.end - first.start > LINE) {
                lines.push(std::mem::take(&mut line));
            }
            line.push(word);
        }
        if !line.is_empty() {
            lines.push(line);
        }
    }
    lines
}

/// The answer in the form of whisper.cpp, which is the one that the service reads.
fn answer(lang: &str, seconds: f32, pieces: Vec<Vec<Word>>) -> String {
    let mut whole = String::new();
    let mut segments = String::new();
    for (id, line) in lines(pieces).iter().enumerate() {
        let (mut text, mut words) = (String::new(), String::new());
        for word in line {
            let said = format!("{}{}", if word.join { "" } else { " " }, word.text);
            let _ = write!(words, "{}{{\"word\":{},\"start\":{:.2},\"end\":{:.2}}}", if words.is_empty() { "" } else { "," }, quoted(&said.replace('\n', "")), word.start, word.end);
            text.push_str(&said);
        }
        let (start, end) = (line.first().map_or(0.0, |w| w.start), line.last().map_or(0.0, |w| w.end));
        let _ = write!(segments, "{}{{\"id\":{id},\"text\":{},\"start\":{start:.2},\"end\":{end:.2},\"temperature\":0,\"avg_logprob\":0,\"no_speech_prob\":0,\"words\":[{words}]}}", if id > 0 { "," } else { "" }, quoted(&text.replace('\n', "")));
        whole.push_str(&text);
    }
    format!("{{\"task\":\"transcribe\",\"language\":{},\"duration\":{seconds:.2},\"text\":{},\"segments\":[{segments}]}}", quoted(lang), quoted(whole.trim()))
}

fn respond(mut stream: &TcpStream, status: u16, body: &str) -> std::io::Result<()> {
    write!(stream, "HTTP/1.1 {status} {}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", if status == 200 { "OK" } else { "Error" }, body.len())?;
    stream.flush()
}
fn refused(stream: &TcpStream, status: u16, why: &str) -> std::io::Result<()> {
    respond(stream, status, &format!("{{\"error\":{}}}", quoted(why)))
}

fn serve(stream: &TcpStream, key: &str, ear: &Mutex<Ear>) -> Outcome<()> {
    stream.set_read_timeout(Some(Duration::from_secs(60)))?;
    let mut reader = BufReader::new(stream);
    let mut head = Vec::new();
    while !head.ends_with(b"\r\n\r\n") {
        let mut byte = [0];
        if head.len() > 16_384 || reader.read(&mut byte)? == 0 {
            return Ok(());
        }
        head.push(byte[0]);
    }
    let head = String::from_utf8_lossy(&head).into_owned();
    let path = head.split(' ').nth(1).unwrap_or_default().to_string();
    let field = |name: &str| head.lines().find_map(|l| l.split_once(':').filter(|(n, _)| n.eq_ignore_ascii_case(name)).map(|(_, v)| v.trim().to_string())).unwrap_or_default();
    if path == format!("/{key}/health") {
        return Ok(respond(stream, 200, "{\"status\":\"ok\"}")?);
    }
    if path != format!("/{key}/inference") {
        return Ok(refused(stream, 404, "not found")?);
    }
    let size: usize = field("content-length").parse().unwrap_or(0);
    if size > LARGEST {
        return Ok(refused(stream, 413, "too large")?);
    }
    let mut body = vec![0; size];
    reader.read_exact(&mut body)?;
    let form = parts(&body, &field("content-type")).unwrap_or_default();
    let Some(sound) = form.get("file").and_then(|f| samples(f)) else { return Ok(refused(stream, 400, "not readable as sound")?) };
    let wanted = form.get("language").map(|l| String::from_utf8_lossy(l).trim().to_lowercase()).unwrap_or_default();
    let seconds = sound.len() as f32 / SAMPLE_RATE as f32;
    let done = ear.lock().map_err(|_| "The model stopped.")?.write(&sound, &wanted);
    Ok(match done {
        Ok((lang, pieces)) => respond(stream, 200, &answer(&lang, seconds, pieces))?,
        Err(Refusal(status, why)) => refused(stream, status, &why)?,
    })
}

/// Arguments: port, key, folder of the common files, and the packs. The first pack is the chosen one.
pub fn run(args: &[String]) -> Outcome<i32> {
    let [port, key, common, packs @ ..] = args else { return Err("Too few arguments.".into()) };
    let files: Vec<PathBuf> = packs.iter().map(PathBuf::from).collect();
    let ear = Arc::new(Mutex::new(Ear::new(Path::new(common), &files)?));
    let listener = TcpListener::bind(("127.0.0.1", port.parse()?))?;
    println!("listening, {} packs", files.len());
    for stream in listener.incoming().flatten() {
        let (ear, key) = (Arc::clone(&ear), key.clone());
        thread::spawn(move || {
            if let Err(reason) = serve(&stream, &key, &ear) {
                eprintln!("{reason}");
            }
        });
    }
    Ok(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn word(text: &str, start: f32, end: f32, join: bool) -> Word {
        Word { text: text.into(), start, end, join }
    }
    fn wav(kind: u16, channels: u16, rate: u32, bits: u16, data: &[u8]) -> Vec<u8> {
        let mut out = b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0".to_vec();
        out.extend(kind.to_le_bytes());
        out.extend(channels.to_le_bytes());
        out.extend(rate.to_le_bytes());
        out.extend([0; 6]);
        out.extend(bits.to_le_bytes());
        out.extend(b"data");
        out.extend((data.len() as u32).to_le_bytes());
        out.extend(data);
        out
    }

    #[test]
    fn reads_wav_files() {
        assert_eq!(samples(&wav(1, 1, 16_000, 16, &[0, 0x40, 0, 0xc0])).unwrap(), [0.5, -0.5]);
        assert_eq!(samples(&wav(1, 2, 16_000, 16, &[0, 0x40, 0, 0, 0, 0, 0, 0])).unwrap(), [0.25, 0.0]);
        assert_eq!(samples(&wav(3, 1, 16_000, 32, &0.5f32.to_le_bytes())).unwrap(), [0.5]);
        assert_eq!(samples(&wav(1, 1, 8_000, 16, &[0; 1600])).unwrap().len(), 1600);
        for bad in [b"RIFF".to_vec(), wav(1, 0, 16_000, 16, &[0; 4]), wav(7, 1, 16_000, 8, &[0; 4]), wav(1, 1, 0, 16, &[0; 4]), b"ID3 something else".to_vec()] {
            assert!(samples(&bad).is_none());
        }
        // A size that is larger than the file, as from a program that was still recording.
        let mut open = wav(1, 1, 16_000, 16, &[0, 0x40]);
        let at = open.len() - 6;
        open[at..at + 4].copy_from_slice(&u32::MAX.to_le_bytes());
        assert_eq!(samples(&open).unwrap(), [0.5]);
    }

    #[test]
    fn reads_forms() {
        let body = b"--x1\r\nContent-Disposition: form-data; name=\"language\"\r\n\r\nen\r\n--x1\r\nContent-Disposition: form-data; name=\"file\"; filename=\"a\"\r\nContent-Type: audio/wav\r\n\r\nab\r\ncd\r\n--x1--\r\n";
        let form = parts(body, "multipart/form-data; boundary=x1").unwrap();
        assert_eq!((form["language"], form["file"]), (&b"en"[..], &b"ab\r\ncd"[..]));
        assert!(parts(b"nothing", "multipart/form-data; boundary=x1").is_none());
        assert!(parts(b"nothing", "text/plain").is_none());
    }

    #[test]
    fn answers_like_whisper() {
        let said = answer("en", 3.0, vec![vec![word("Hello.", 0.0, 0.5, false), word("How \"are\"", 0.6, 1.0, false), word("you?", 1.0, 1.2, false)], vec![word("你", 2.0, 2.1, false), word("好", 2.1, 2.2, true)]]);
        assert!(said.contains(r#""text":"Hello. How \"are\" you? 你好""#), "{said}");
        assert!(said.contains(r#"{"id":1,"text":" How \"are\" you?","start":0.60,"end":1.20"#), "{said}");
        assert!(said.contains(r#"{"word":"好","start":2.10"#), "{said}");
        assert_eq!(answer("unknown", 1.0, vec![]), r#"{"task":"transcribe","language":"unknown","duration":1.00,"text":"","segments":[]}"#);
    }

    #[test]
    fn knows_languages_by_the_name_of_a_pack() {
        assert_eq!(langs_in(Path::new("C:\\m\\nl-sv-no-da-is-af.tzf.gz")), ["nl", "sv", "no", "da", "is", "af"]);
        assert_eq!((base("uz-Cyrl"), base("nb"), base("KU-Sorani")), ("uz".into(), "no".into(), "ku".into()));
    }
}
