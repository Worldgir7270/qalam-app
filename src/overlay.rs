// Плашка внизу экрана: видна, пока Qalam слушает. Слева карандаш (грифель красный — запись, тиффани — распознаю),
// полоски прыгают в такт голосу. Светлая или тёмная — по выбранному оформлению.
use objc2::rc::Retained;
use objc2::runtime::AnyObject;
use objc2::msg_send;
use objc2_core_foundation::{CGPoint, CGRect, CGSize};
use objc2_core_graphics::CGColor;
use objc2_quartz_core::{CALayer, CATransaction};
use tao::dpi::{LogicalPosition, LogicalSize};
use tao::event_loop::EventLoopWindowTarget;
use tao::platform::macos::{WindowBuilderExtMacOS, WindowExtMacOS};
use tao::window::{Window, WindowBuilder};

const W: f64 = 128.0;
const H: f64 = 40.0;
const BARS: usize = 7;
const BAR_W: f64 = 4.0;
const BAR_GAP: f64 = 5.0;
const BAR_X0: f64 = 44.0;
const PEN: f64 = 20.0; // размер карандаша
const MIN_H: f64 = 4.0;
const MAX_H: f64 = 26.0;
// у каждой полоски своя «чувствительность», чтобы картинка выглядела живой
const SHAPE: [f64; BARS] = [0.45, 0.75, 1.0, 0.85, 0.6, 0.9, 0.5];

#[derive(Clone, Copy, PartialEq)]
pub enum Mode {
    Hidden,
    Listening,
    Working,
}

// Карандаш 54×54, RGBA с предумноженной альфой: корпус тёмно-синий/белый, грифель красный/тиффани.
static PEN_NIGHT_REC: &[u8] = include_bytes!("../assets/pen_night_rec.rgba");
static PEN_NIGHT_WORK: &[u8] = include_bytes!("../assets/pen_night_work.rgba");
static PEN_WHITE_REC: &[u8] = include_bytes!("../assets/pen_white_rec.rgba");
static PEN_WHITE_WORK: &[u8] = include_bytes!("../assets/pen_white_work.rgba");

fn pen_image(px: &'static [u8]) -> core_graphics::image::CGImage {
    use core_graphics::base::{kCGImageAlphaPremultipliedLast, kCGRenderingIntentDefault};
    use core_graphics::color_space::CGColorSpace;
    use core_graphics::data_provider::CGDataProvider;
    let n = 54;
    CGImage::new(
        n,
        n,
        8,
        32,
        n * 4,
        &CGColorSpace::create_device_rgb(),
        kCGImageAlphaPremultipliedLast,
        &CGDataProvider::from_buffer(std::sync::Arc::new(px)),
        true,
        kCGRenderingIntentDefault,
    )
}
use core_graphics::image::CGImage;

pub struct Overlay {
    window: Window,
    bg: Retained<CALayer>,
    pen: Retained<CALayer>,
    pens: [CGImage; 4], // night_rec, night_work, white_rec, white_work
    dark: bool,
    bars: Vec<Retained<CALayer>>,
    mode: Mode,
    tick: u32,
}

fn color(r: f64, g: f64, b: f64, a: f64) -> objc2_core_foundation::CFRetained<CGColor> {
    CGColor::new_srgb(r, g, b, a)
}

impl Overlay {
    pub fn new<T>(target: &EventLoopWindowTarget<T>) -> Option<Overlay> {
        let (x, y) = match target.primary_monitor() {
            Some(m) => {
                let s = m.scale_factor();
                let size = m.size().to_logical::<f64>(s);
                let pos = m.position().to_logical::<f64>(s);
                (pos.x + (size.width - W) / 2.0, pos.y + size.height - H - 110.0)
            }
            None => (600.0, 700.0),
        };
        let window = WindowBuilder::new()
            .with_title("Qalam")
            .with_decorations(false)
            .with_transparent(true)
            .with_resizable(false)
            .with_always_on_top(true)
            .with_focused(false)
            .with_visible_on_all_workspaces(true)
            .with_has_shadow(false)
            .with_inner_size(LogicalSize::new(W, H))
            .with_position(LogicalPosition::new(x, y))
            .build(target)
            .ok()?;
        let _ = window.set_ignore_cursor_events(true);

        let view = window.ns_view() as *mut AnyObject;
        let ns_window = window.ns_window() as *mut AnyObject;
        if view.is_null() || ns_window.is_null() {
            return None;
        }
        let root: Option<Retained<CALayer>> = unsafe {
            let view = &*view;
            let _: () = msg_send![view, setWantsLayer: true];
            msg_send![view, layer]
        };
        let root = root?;
        unsafe {
            let w = &*ns_window;
            let _: () = msg_send![w, setAlphaValue: 0.0f64];
            // поверх полноэкранных окон и на всех рабочих столах
            let behavior: usize = (1 << 0) | (1 << 8) | (1 << 4); // CanJoinAllSpaces | FullScreenAuxiliary | Stationary
            let _: () = msg_send![w, setCollectionBehavior: behavior];
        }

        let bg = CALayer::new();
        bg.setFrame(CGRect::new(CGPoint::new(0.0, 0.0), CGSize::new(W, H)));
        bg.setCornerRadius(H / 2.0);
        bg.setBorderWidth(1.0);
        root.addSublayer(&bg);

        let pen = CALayer::new();
        pen.setFrame(CGRect::new(CGPoint::new(14.0, (H - PEN) / 2.0), CGSize::new(PEN, PEN)));
        bg.addSublayer(&pen);
        let pens = [pen_image(PEN_NIGHT_REC), pen_image(PEN_NIGHT_WORK), pen_image(PEN_WHITE_REC), pen_image(PEN_WHITE_WORK)];

        let bars = (0..BARS)
            .map(|i| {
                let b = CALayer::new();
                b.setCornerRadius(BAR_W / 2.0);
                b.setFrame(Self::bar_rect(i, MIN_H));
                bg.addSublayer(&b);
                b
            })
            .collect();
        let mut o = Overlay { window, bg, pen, pens, dark: true, bars, mode: Mode::Hidden, tick: 0 };
        o.apply_theme();
        Some(o)
    }

    fn bar_rect(i: usize, h: f64) -> CGRect {
        let x = BAR_X0 + i as f64 * (BAR_W + BAR_GAP);
        CGRect::new(CGPoint::new(x, (H - h) / 2.0), CGSize::new(BAR_W, h))
    }

    /// Тёмная плашка (тёмно-синяя, полоски тиффани) или светлая (белая, полоски тёмно-синие).
    pub fn set_dark(&mut self, dark: bool) {
        if dark != self.dark {
            self.dark = dark;
            self.apply_theme();
        }
    }

    fn apply_theme(&mut self) {
        CATransaction::begin();
        CATransaction::setDisableActions(true);
        if self.dark {
            self.bg.setBackgroundColor(Some(&color(16.0 / 255.0, 27.0 / 255.0, 61.0 / 255.0, 0.94)));
            self.bg.setBorderColor(Some(&color(1.0, 1.0, 1.0, 0.10)));
        } else {
            self.bg.setBackgroundColor(Some(&color(1.0, 1.0, 1.0, 0.96)));
            self.bg.setBorderColor(Some(&color(16.0 / 255.0, 27.0 / 255.0, 61.0 / 255.0, 0.12)));
        }
        let bar = if self.dark { color(44.0 / 255.0, 201.0 / 255.0, 192.0 / 255.0, 1.0) } else { color(16.0 / 255.0, 27.0 / 255.0, 61.0 / 255.0, 1.0) };
        for b in &self.bars {
            b.setBackgroundColor(Some(&bar));
        }
        self.set_pen(self.mode == Mode::Working);
        CATransaction::commit();
    }

    fn set_pen(&self, working: bool) {
        let i = if self.dark { 2 } else { 0 } + if working { 1 } else { 0 };
        let img = &self.pens[i];
        unsafe {
            use foreign_types::ForeignType;
            let obj = img.as_ptr() as *const AnyObject;
            self.pen.setContents(Some(&*obj));
        }
    }

    pub fn set_mode(&mut self, mode: Mode) {
        if mode == self.mode {
            return;
        }
        self.mode = mode;
        let alpha = if mode == Mode::Hidden { 0.0f64 } else { 1.0 };
        unsafe {
            let w = &*(self.window.ns_window() as *mut AnyObject);
            let _: () = msg_send![w, setAlphaValue: alpha];
        }
        match mode {
            Mode::Listening => {
                self.set_pen(false);
                self.level(0.0);
            }
            Mode::Working => {
                // распознаю: грифель тиффани, полоски ровные и приглушённые
                self.set_pen(true);
                CATransaction::begin();
                CATransaction::setAnimationDuration(0.2);
                for (i, b) in self.bars.iter().enumerate() {
                    b.setFrame(Self::bar_rect(i, 6.0));
                    b.setOpacity(0.45);
                }
                CATransaction::commit();
            }
            Mode::Hidden => {}
        }
    }

    /// Громкость голоса 0..1.
    pub fn level(&mut self, l: f32) {
        if self.mode != Mode::Listening {
            return;
        }
        self.tick = self.tick.wrapping_add(1);
        let l = (l as f64).clamp(0.0, 1.0);
        CATransaction::begin();
        CATransaction::setAnimationDuration(0.09);
        for (i, b) in self.bars.iter().enumerate() {
            // лёгкое «дыхание» даже в тишине: видно, что программа слушает
            let wave = 0.5 + 0.5 * ((self.tick as f64 * 0.35) + i as f64 * 0.9).sin();
            let k = SHAPE[(i + self.tick as usize / 3) % BARS];
            let h = MIN_H + (MAX_H - MIN_H) * (l * k * (0.75 + 0.25 * wave)).max(0.08 * wave);
            b.setFrame(Self::bar_rect(i, h));
            b.setOpacity(1.0);
        }
        CATransaction::commit();
    }
}
