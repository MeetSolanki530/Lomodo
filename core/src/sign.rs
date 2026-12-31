//! Draws the sign of the app in any colour: an L with a block in its corner, as in app/public/icon.svg.

/// Places looked at in each pixel, in both directions. This makes the edges smooth.
const FINE: u32 = 4;
const WHITE: [u8; 3] = [255, 255, 255];
const AMBER: [u8; 3] = [0xf2, 0xae, 0x2e];
/// Left, top, width and height on 32 by 32, All have round corners.
const SHAPES: [(f32, f32, f32, f32, [u8; 3]); 3] = [(7., 6., 5., 20., WHITE), (7., 21., 18., 5., WHITE), (15.5, 8.5, 9., 9., AMBER)];
const CORNER: f32 = 8.;
const SMALL_CORNER: f32 = 2.5;
/// With the cap on, the sign is a little smaller, so that the cap has room in the icon.
const SMALLER: f32 = 0.875;

pub fn read(text: &str) -> Option<[u8; 3]> {
    let digits = text.trim().strip_prefix('#').filter(|d| d.len() == 6)?;
    let [_, r, g, b] = u32::from_str_radix(digits, 16).ok()?.to_be_bytes();
    Some([r, g, b])
}

/// Whether a place is in a rectangle with round corners.
fn inside(x: f32, y: f32, (left, top, width, height): (f32, f32, f32, f32), corner: f32) -> bool {
    let past = |v: f32, from: f32, long: f32| (from + corner - v).max(v - (from + long - corner)).max(0.);
    past(x, left, width).hypot(past(y, top, height)) <= corner
}

/// A red cap on the upper left corner, made by app/scripts/season/snowman.mjs: 256 by 256 pixels of red, green, blue and how solid.
const WIDE: usize = 256;
static CAP: &[u8; WIDE * WIDE * 4] = include_bytes!("cap.rgba");
fn cap(x: f32, y: f32) -> Option<[u8; 3]> {
    let place = |v: f32| ((v * WIDE as f32 / 32.) as usize).min(WIDE - 1);
    let at = (place(y) * WIDE + place(x)) * 4;
    (CAP[at + 3] > 127).then(|| [CAP[at], CAP[at + 1], CAP[at + 2]])
}

/// The colour at one place, or none outside the icon.
fn at(x: f32, y: f32, ground: [u8; 3], festive: bool) -> Option<[u8; 3]> {
    if festive {
        let place = |v: f32| 32. - (32. - v) / SMALLER;
        return cap(x, y).or_else(|| at(place(x), place(y), ground, false));
    }
    inside(x, y, (0., 0., 32., 32.), CORNER)
        .then(|| SHAPES.iter().find(|&&(l, t, w, h, _)| inside(x, y, (l, t, w, h), SMALL_CORNER)).map_or(ground, |s| s.4))
}

/// Red, green, blue and how solid, for each pixel. 'festive' puts the cap on.
pub fn draw(ground: [u8; 3], size: u32, festive: bool) -> Vec<u8> {
    let step = 32. / (size * FINE) as f32;
    let mut out = Vec::with_capacity((size * size * 4) as usize);
    for y in 0..size {
        for x in 0..size {
            let (mut sum, mut seen) = ([0; 3], 0);
            for i in 0..FINE * FINE {
                let place = |pixel: u32, part: u32| ((pixel * FINE + part) as f32 + 0.5) * step;
                if let Some(colour) = at(place(x, i % FINE), place(y, i / FINE), ground, festive) {
                    seen += 1;
                    for (all, one) in sum.iter_mut().zip(colour) {
                        *all += u32::from(one);
                    }
                }
            }
            out.extend(sum.map(|all| (all / seen.max(1)) as u8));
            out.push((seen * 255 / (FINE * FINE)) as u8);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn draws_the_icon_in_the_colour() {
        assert_eq!(read("#1f5aa8"), Some([0x1f, 0x5a, 0xa8]));
        assert_eq!((read("blue"), read("#12345")), (None, None));
        let icon = draw([1, 2, 3], 64, false);
        let pixel = |x: usize, y: usize| &icon[(y * 64 + x) * 4..][..4];
        assert_eq!(icon.len(), 64 * 64 * 4);
        // The corner is empty, then the ground, the white letter and the amber block.
        assert_eq!(pixel(0, 0)[3], 0);
        assert_eq!(pixel(4, 32), [1, 2, 3, 255]);
        assert_eq!(pixel(19, 32), [255, 255, 255, 255]);
        assert_eq!(pixel(40, 26), [0xf2, 0xae, 0x2e, 255]);
    }

    #[test]
    fn wears_a_red_cap_inside_the_icon() {
        let icon = draw([1, 2, 3], 64, true);
        let pixel = |x: usize, y: usize| &icon[(y * 64 + x) * 4..][..4];
        // The cap is red, its fur is light, and the sign stands below it.
        let red = |p: &[u8]| p[3] == 255 && p[0] > 120 && p[1] < 80;
        let light = |p: &[u8]| p[3] == 255 && p[..3].iter().all(|&c| c > 150);
        let count = |what: &dyn Fn(&[u8]) -> bool| (0..64 * 40).filter(|&n| what(pixel(n % 64, n / 64))).count();
        assert!(count(&red) > 80 && count(&light) > 60);
        assert_eq!(pixel(58, 40), [1, 2, 3, 255]);
        assert_eq!(pixel(63, 0)[3], 0);
        // It is not cut at the edge.
        assert!((0..64).all(|n| pixel(0, n)[3] < 128 && pixel(n, 0)[3] < 128));
    }
}
