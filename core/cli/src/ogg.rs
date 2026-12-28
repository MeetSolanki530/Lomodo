//! Windows can decode Opus and Vorbis, but not open an Ogg file. The same packets in a WebM file are fine for it.

struct Stream {
    /// Each packet with its time in samples.
    packets: Vec<(u64, Vec<u8>)>,
}

/// The packets of the first stream in the file.
fn read(data: &[u8]) -> Option<Stream> {
    let mut packets: Vec<(u64, Vec<u8>)> = Vec::new();
    let (mut at, mut serial, mut open, mut time) = (0, None, Vec::new(), 0u64);
    while let Some(head) = data.get(at..at + 27).filter(|h| h.starts_with(b"OggS")) {
        let position = u64::from_le_bytes(head[6..14].try_into().ok()?);
        let this = &head[14..18];
        let sizes = data.get(at + 27..at + 27 + head[26] as usize)?;
        let mut from = at + 27 + sizes.len();
        at = from + sizes.iter().map(|s| *s as usize).sum::<usize>();
        if *serial.get_or_insert(this) != this {
            continue;
        }
        let first = packets.len();
        for size in sizes {
            // A file that was cut off keeps what is complete.
            let Some(part) = data.get(from..from + *size as usize) else { break };
            open.extend_from_slice(part);
            from += part.len();
            if *size < 255 {
                packets.push((time, std::mem::take(&mut open)));
            }
        }
        // A page only says when it ends, so its packets are spread evenly.
        let count = (packets.len() - first) as u64;
        if position != u64::MAX && count > 0 {
            let length = position.saturating_sub(time);
            for (i, packet) in packets[first..].iter_mut().enumerate() {
                packet.0 = time + length * i as u64 / count;
            }
            time = time.max(position);
        }
    }
    (!packets.is_empty()).then_some(Stream { packets })
}

/// One element of a WebM file: its name, its length in eight bytes, and what is in it.
fn put(out: &mut Vec<u8>, name: &[u8], body: &[u8]) {
    out.extend_from_slice(name);
    out.extend_from_slice(&((1u64 << 56) | body.len() as u64).to_be_bytes());
    out.extend_from_slice(body);
}

/// None when this is no Ogg file, or one with another kind of sound.
pub fn to_webm(data: &[u8]) -> Option<Vec<u8>> {
    let Stream { packets } = read(data)?;
    let head = &packets[0].1;
    let (codec, channels, rate, private, skip): (&[u8], u8, u32, Vec<u8>, usize) = if head.starts_with(b"OpusHead") {
        (b"A_OPUS", *head.get(9)?, 48_000, head.clone(), 2)
    } else if head.starts_with(b"\x01vorbis") {
        let (comment, setup) = (&packets.get(1)?.1, &packets.get(2)?.1);
        // The three heads in one, with the lengths of the first two in front.
        let mut all = vec![2];
        for part in [head, comment] {
            all.extend(std::iter::repeat_n(255, part.len() / 255));
            all.push((part.len() % 255) as u8);
        }
        all.extend([head.as_slice(), comment, setup].concat());
        (b"A_VORBIS", *head.get(11)?, u32::from_le_bytes(head.get(12..16)?.try_into().ok()?), all, 3)
    } else {
        return None;
    };
    if rate == 0 || channels == 0 {
        return None;
    }

    let mut file = Vec::with_capacity(data.len() + data.len() / 8);
    let mut head = Vec::new();
    put(&mut head, &[0x42, 0x82], b"webm");
    put(&mut head, &[0x42, 0x87], &[4]);
    put(&mut head, &[0x42, 0x85], &[2]);
    put(&mut file, &[0x1a, 0x45, 0xdf, 0xa3], &head);

    let mut sound = Vec::new();
    put(&mut sound, &[0xb5], &f64::from(rate).to_be_bytes());
    put(&mut sound, &[0x9f], &[channels]);
    let mut track = Vec::new();
    put(&mut track, &[0xd7], &[1]);
    put(&mut track, &[0x73, 0xc5], &[1]);
    put(&mut track, &[0x83], &[2]);
    put(&mut track, &[0x86], codec);
    put(&mut track, &[0x63, 0xa2], &private);
    put(&mut track, &[0xe1], &sound);
    let (mut info, mut tracks, mut segment) = (Vec::new(), Vec::new(), Vec::new());
    put(&mut info, &[0x2a, 0xd7, 0xb1], &1_000_000u32.to_be_bytes());
    put(&mut info, &[0x4d, 0x80], b"lomodo");
    put(&mut info, &[0x57, 0x41], b"lomodo");
    put(&mut tracks, &[0xae], &track);
    put(&mut segment, &[0x15, 0x49, 0xa9, 0x66], &info);
    put(&mut segment, &[0x16, 0x54, 0xae, 0x6b], &tracks);

    // Groups of at most five seconds, because a block only holds a short distance to the start of its group.
    let mut rest = packets.get(skip..)?.iter().map(|(time, packet)| (time * 1000 / u64::from(rate), packet)).peekable();
    while let Some(&(start, _)) = rest.peek() {
        let mut group = Vec::new();
        put(&mut group, &[0xe7], &start.to_be_bytes());
        while let Some((time, packet)) = rest.next_if(|(time, _)| *time < start + 5000) {
            let mut block = vec![0x81];
            block.extend((time.saturating_sub(start) as i16).to_be_bytes());
            block.push(0x80);
            block.extend_from_slice(packet);
            put(&mut group, &[0xa3], &block);
        }
        put(&mut segment, &[0x1f, 0x43, 0xb6, 0x75], &group);
    }
    put(&mut file, &[0x18, 0x53, 0x80, 0x67], &segment);
    Some(file)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(position: u64, serial: u32, packets: &[&[u8]]) -> Vec<u8> {
        let mut out = b"OggS\0\0".to_vec();
        out.extend(position.to_le_bytes());
        out.extend(serial.to_le_bytes());
        out.extend([0; 8]);
        out.push(packets.len() as u8);
        out.extend(packets.iter().map(|p| p.len() as u8));
        out.extend(packets.concat());
        out
    }

    #[test]
    fn repacks_opus_and_leaves_other_streams_out() {
        let file = [page(0, 7, &[b"OpusHead\x01\x02restofit"]), page(0, 8, &[b"other"]), page(0, 7, &[b"OpusTags"]), page(1920, 7, &[b"first", b"second"])].concat();
        let times: Vec<_> = read(&file).unwrap().packets.iter().map(|p| p.0).collect();
        assert_eq!(times, [0, 0, 0, 960]);
        let webm = to_webm(&file).unwrap();
        let has = |text: &[u8]| webm.windows(text.len()).any(|w| w == text);
        assert!(webm.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) && has(b"A_OPUS") && has(b"first") && has(b"second"));
        assert!(!has(b"other") && !has(b"OpusTags"));
    }

    #[test]
    fn refuses_what_is_not_sound() {
        assert!(to_webm(b"").is_none());
        assert!(to_webm(b"RIFF....WAVE").is_none());
        assert!(to_webm(&page(0, 1, &[b"\x80theora"])).is_none());
        assert!(to_webm(&page(0, 1, &[b"OpusHead"])).is_none());
        assert!(to_webm(&page(0, 1, &[b"\x01vorbis"])).is_none());
        // Cut off in the middle.
        let file = page(0, 7, &[b"OpusHead\x01\x02restofit", b"OpusTags", b"a packet"]);
        for end in 0..file.len() {
            to_webm(&file[..end]);
        }
    }
}
