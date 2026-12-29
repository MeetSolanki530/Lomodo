//! The icon of the window, the taskbar and the tray, in the colour that the person chose.
//! Shortcuts and pinned icons belong to Windows and stay as they are.

use std::sync::Mutex;
use tauri::{AppHandle, Manager, image::Image};

const SIZE: u32 = 64;
/// Places looked at in each pixel, in both directions. This makes the edges smooth.
const FINE: u32 = 4;
const WHITE: [u8; 3] = [255, 255, 255];
const AMBER: [u8; 3] = [0xf2, 0xae, 0x2e];
/// Left, top, width and height on 32 by 32, as in app/public/icon.svg. All have round corners.
const SHAPES: [(f32, f32, f32, f32, [u8; 3]); 3] = [(7., 6., 5., 20., WHITE), (7., 21., 18., 5., WHITE), (15.5, 8.5, 9., 9., AMBER)];
const CORNER: f32 = 8.;
const SMALL_CORNER: f32 = 2.5;

static COLOUR: Mutex<Option<[u8; 3]>> = Mutex::new(None);

/// Takes "#rrggbb".
pub fn choose(app: &AppHandle, colour: &str) {
    let Some(colour) = read(colour) else { return };
    *COLOUR.lock().unwrap() = Some(colour);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || apply(&handle));
}

/// Paints what is there now. Called again for a new window or tray icon.
pub fn apply(app: &AppHandle) {
    let Some(colour) = *COLOUR.lock().unwrap() else { return };
    let icon = Image::new_owned(draw(colour), SIZE, SIZE);
    for window in app.webview_windows().values() {
        let _ = window.set_icon(icon.clone());
    }
    if let Some(tray) = app.tray_by_id(crate::tray::ID) {
        let _ = tray.set_icon(Some(icon));
    }
}

fn read(text: &str) -> Option<[u8; 3]> {
    let digits = text.trim().strip_prefix('#').filter(|d| d.len() == 6)?;
    let [_, r, g, b] = u32::from_str_radix(digits, 16).ok()?.to_be_bytes();
    Some([r, g, b])
}

/// Whether a place is in a rectangle with round corners.
fn inside(x: f32, y: f32, (left, top, width, height): (f32, f32, f32, f32), corner: f32) -> bool {
    let past = |v: f32, from: f32, long: f32| (from + corner - v).max(v - (from + long - corner)).max(0.);
    past(x, left, width).hypot(past(y, top, height)) <= corner
}

/// The colour at one place, or none outside the icon.
fn at(x: f32, y: f32, ground: [u8; 3]) -> Option<[u8; 3]> {
    inside(x, y, (0., 0., 32., 32.), CORNER)
        .then(|| SHAPES.iter().find(|&&(l, t, w, h, _)| inside(x, y, (l, t, w, h), SMALL_CORNER)).map_or(ground, |s| s.4))
}

fn draw(ground: [u8; 3]) -> Vec<u8> {
    let step = 32. / (SIZE * FINE) as f32;
    let mut out = Vec::with_capacity((SIZE * SIZE * 4) as usize);
    for y in 0..SIZE {
        for x in 0..SIZE {
            let (mut sum, mut seen) = ([0; 3], 0);
            for i in 0..FINE * FINE {
                let place = |pixel: u32, part: u32| ((pixel * FINE + part) as f32 + 0.5) * step;
                if let Some(colour) = at(place(x, i % FINE), place(y, i / FINE), ground) {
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
        let icon = draw([1, 2, 3]);
        let pixel = |x: usize, y: usize| &icon[(y * SIZE as usize + x) * 4..][..4];
        assert_eq!(icon.len(), (SIZE * SIZE * 4) as usize);
        // The corner is empty, then the ground, the white letter and the amber block.
        assert_eq!(pixel(0, 0)[3], 0);
        assert_eq!(pixel(4, 32), [1, 2, 3, 255]);
        assert_eq!(pixel(19, 32), [255, 255, 255, 255]);
        assert_eq!(pixel(40, 26), [0xf2, 0xae, 0x2e, 255]);
    }
}
