//! A weather widget: a forecast the board fetched over Wi-Fi, held as data and drawn as a card.
//!
//! The widget is a value, like the clock: the application (or, on a board with Wi-Fi, the generated
//! `weather` module) hands it a [`WeatherForecast`] and the widget holds it. The card's face -- an
//! icon for the sky, the current readings and today's/tomorrow's windows -- is drawn from that data,
//! and before the first fetch it shows the layout's dashes rather than invented numbers.
//!
//! The forecast is [`Copy`] and owned, not borrowed: a fetch produces a fresh value out of thin air
//! (a JSON body that no longer exists by the time it is stored), so the widget cannot hold references
//! into it. Two days is what the YR `compact` product is read for here -- today and tomorrow -- each
//! reduced to the handful of numbers the face draws.

use core::fmt::Write as _;

use embedded_graphics_core::pixelcolor::{Rgb565, RgbColor};
use heapless::String;

use crate::{
    block::Block,
    geometry::Rect,
    render::{count_lines, Compositor, RenderCtx, TextAlign, TextStyle, TextWrap, VerticalAlign},
    style::{Border, VisualState, WidgetStyle},
};

/// The sky a YR symbol code describes, reduced to the families the icon distinguishes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Sky {
    /// Clear sky.
    Clear,
    /// Fair weather (mostly clear).
    Fair,
    /// Partly cloudy: sun behind a cloud.
    PartlyCloudy,
    /// Overcast cloud.
    Cloudy,
    /// Fog or mist.
    Fog,
    /// Rain or showers.
    Rain,
    /// Sleet or snow.
    Sleet,
    /// Thunder.
    Thunder,
}

impl Sky {
    /// The family a YR symbol base describes (`partlycloudy`, `heavyrain`, `clearsky`, ...).
    ///
    /// The generated weather module hands over the base, without its `_day`/`_night` suffix, and this
    /// picks the icon family the same way the designer preview does. Order matters: `partlycloudy`
    /// contains `cloudy`, and `sleet` is checked with `snow`.
    pub fn from_base(base: &str) -> Self {
        if base.contains("thunder") {
            Sky::Thunder
        } else if base.contains("snow") || base.contains("sleet") {
            Sky::Sleet
        } else if base.contains("rain") || base.contains("shower") || base.contains("drizzle") {
            Sky::Rain
        } else if base.contains("fog") {
            Sky::Fog
        } else if base.contains("partlycloudy") {
            Sky::PartlyCloudy
        } else if base.contains("cloudy") {
            Sky::Cloudy
        } else if base == "fair" {
            Sky::Fair
        } else {
            Sky::Clear
        }
    }
}

/// One day's summary, reduced to the numbers a face draws.
///
/// Every field is a plain number and the whole struct is [`Copy`], so a fetch can build one and move
/// it into the widget without allocation and without a lifetime. `condition` is a short static phrase
/// ("Partly cloudy") and `sunrise`/`sunset` are local `(hour, minute)` pairs, absent until the sun
/// endpoint answers.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DayForecast {
    /// `true` once a fetch has filled this day in; `false` before the first fetch.
    pub valid: bool,
    /// The icon family for the day's sky.
    pub sky: Sky,
    /// The short phrase for the day's symbol code (`--` when there is none).
    pub condition: &'static str,
    /// Air temperature in degrees Celsius.
    pub air_temperature_c: f32,
    /// Apparent temperature in degrees Celsius (the BOM formula).
    pub feels_like_c: f32,
    /// Rain in millimetres for the coming hour.
    pub precipitation_mm: f32,
    /// Wind speed in metres per second.
    pub wind_speed_ms: f32,
    /// Wind direction in degrees from north (the direction the wind is *from*).
    pub wind_from_deg: f32,
    /// Relative humidity, percent.
    pub humidity_pct: u8,
    /// Air pressure at sea level, hectopascals.
    pub pressure_hpa: f32,
    /// Cloud area fraction, percent.
    pub cloud_pct: u8,
    /// The day's low, degrees Celsius.
    pub temp_min_c: f32,
    /// The day's high, degrees Celsius.
    pub temp_max_c: f32,
    /// The day's summed rain, millimetres.
    pub rain24h_mm: f32,
    /// Local sunrise as `(hour, minute)`.
    pub sunrise: Option<(u8, u8)>,
    /// Local sunset as `(hour, minute)`.
    pub sunset: Option<(u8, u8)>,
}

impl DayForecast {
    /// An empty day: nothing fetched, every number zero.
    pub const fn empty() -> Self {
        Self {
            valid: false,
            sky: Sky::Clear,
            condition: "--",
            air_temperature_c: 0.0,
            feels_like_c: 0.0,
            precipitation_mm: 0.0,
            wind_speed_ms: 0.0,
            wind_from_deg: 0.0,
            humidity_pct: 0,
            pressure_hpa: 0.0,
            cloud_pct: 0,
            temp_min_c: 0.0,
            temp_max_c: 0.0,
            rain24h_mm: 0.0,
            sunrise: None,
            sunset: None,
        }
    }
}

/// A two-day forecast: today and tomorrow.
///
/// `Copy` and owned for the same reason [`DayForecast`] is. `fetched` says whether any fetch has
/// landed at all, so a face can tell "waiting for the first forecast" from "a forecast of zeroes".
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WeatherForecast {
    /// Today, local to the board.
    pub today: DayForecast,
    /// Tomorrow.
    pub tomorrow: DayForecast,
    /// `true` once at least one fetch has filled this in.
    pub fetched: bool,
}

impl WeatherForecast {
    /// An empty forecast: no day fetched, nothing landed.
    pub const fn empty() -> Self {
        Self {
            today: DayForecast::empty(),
            tomorrow: DayForecast::empty(),
            fetched: false,
        }
    }
}

/// Which day of the forecast a widget's face shows.
///
/// The widget starts on [`WeatherDay::Today`]. A touch on the `Day 0` or `Day 1` button -- when the
/// design placed the buttons -- moves it, and every value the face draws afterwards reads from the day
/// it names: the placed items and the card's header and rows alike. The card's two summary rows
/// ("Today ...", "Tmrw ...") always show their own day, whichever day the face is on.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum WeatherDay {
    /// Today's readings.
    #[default]
    Today,
    /// Tomorrow's readings.
    Tomorrow,
}

/// One of the readings a weather widget's design can place on its face.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum WeatherFieldKind {
    /// The sky as the service describes it, with its condition icon.
    Condition,
    /// Rain in the last hour, millimetres.
    Precipitation,
    /// Wind speed and direction.
    Wind,
    /// Air temperature.
    Temperature,
    /// Apparent temperature.
    FeelsLike,
    /// Relative humidity.
    Humidity,
    /// Sea-level pressure.
    Pressure,
    /// Today's sunrise.
    Sunrise,
    /// Today's sunset.
    Sunset,
}

impl WeatherFieldKind {
    /// The id the design file uses for a reading, or `None` when it is not one of the nine.
    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "condition" => Some(Self::Condition),
            "precipitation" => Some(Self::Precipitation),
            "wind" => Some(Self::Wind),
            "temperature" => Some(Self::Temperature),
            "feels_like" => Some(Self::FeelsLike),
            "humidity" => Some(Self::Humidity),
            "pressure" => Some(Self::Pressure),
            "sunrise" => Some(Self::Sunrise),
            "sunset" => Some(Self::Sunset),
            _ => None,
        }
    }
}

/// The side of an item's icon square its value text hangs off.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum WeatherFieldOrientation {
    /// The value below the icon: the side every design drew its values on before this choice existed.
    #[default]
    Bottom,
    /// The value above the icon.
    Top,
    /// The value left of the icon, ending at its edge.
    Left,
    /// The value right of the icon.
    Right,
}

/// One placed reading: its icon square's position inside the widget, its size and its colour.
///
/// `x`/`y` are relative to the widget's top-left, the same coordinates the designer canvas uses.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct WeatherField {
    /// Which reading this item shows.
    pub kind: WeatherFieldKind,
    /// Left edge relative to the widget's top-left, pixels.
    pub x: i16,
    /// Top edge relative to the widget's top-left, pixels.
    pub y: i16,
    /// The icon square's side, pixels.
    pub size: u16,
    /// The item's ink, for both the icon and its value.
    pub color: Rgb565,
    /// Magnification of the value text relative to the widget's chosen font (`1.0` is native size).
    pub text_scale: f32,
    /// The side of the icon square the value text hangs off.
    pub orientation: WeatherFieldOrientation,
}

impl WeatherField {
    /// A placed reading.
    pub const fn new(kind: WeatherFieldKind, x: i16, y: i16, size: u16, color: Rgb565) -> Self {
        Self {
            kind,
            x,
            y,
            size,
            color,
            text_scale: 1.0,
            orientation: WeatherFieldOrientation::Bottom,
        }
    }

    /// Sets the value's text magnification, clamped to the same range the designer offers.
    pub fn with_text_scale(mut self, scale: f32) -> Self {
        self.text_scale = scale.clamp(0.5, 4.0);
        self
    }

    /// Sets the side of the icon the value text hangs off, the designer's Orientation choice.
    pub const fn with_orientation(mut self, orientation: WeatherFieldOrientation) -> Self {
        self.orientation = orientation;
        self
    }

    /// The slot an empty widget starts with; never drawn (the count gates the list).
    const EMPTY: Self = Self {
        kind: WeatherFieldKind::Condition,
        x: 0,
        y: 0,
        size: 0,
        color: Rgb565::new(31, 63, 31),
        text_scale: 1.0,
        orientation: WeatherFieldOrientation::Bottom,
    };
}

/// The most readings a face can place: the nine the catalogue offers.
pub const WEATHER_FIELDS_MAX: usize = 9;

/// Degrees to the eight-point compass name the wind reading shows.
fn cardinal(deg: f32) -> &'static str {
    let d = ((deg % 360.0) + 360.0) % 360.0;
    match d as u32 {
        0..=11 | 349..=360 => "N",
        12..=33 => "NNE",
        34..=56 => "NE",
        57..=78 => "ENE",
        79..=101 => "E",
        102..=123 => "ESE",
        124..=146 => "SE",
        147..=168 => "SSE",
        169..=191 => "S",
        192..=213 => "SSW",
        214..=236 => "SW",
        237..=258 => "WSW",
        259..=281 => "W",
        282..=303 => "WNW",
        304..=326 => "NW",
        _ => "NNW",
    }
}

/// The weather widget: a forecast the application hands it, held until the next fetch.
///
/// The location lives in the design's KDL and the fetch happens outside the widget, so this is a
/// wrapper around the [`WeatherForecast`] with a card face drawn in its own cell. The design can also
/// place a pair of day buttons along the widget's bottom (`day_buttons`, labelled `Day 0` and
/// `Day 1`): a touch on either moves the face to that day's readings, which is all
/// [`YrWeatherWidget::shown_day`] and [`YrWeatherWidget::show_day`] keep.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct YrWeatherWidget {
    /// The forecast the widget shows; empty until the first fetch lands.
    pub forecast: WeatherForecast,
    fields: [WeatherField; WEATHER_FIELDS_MAX],
    field_count: u8,
    /// Whether the day-button bar (`Day 0` / `Day 1`) is docked along the widget's bottom edge.
    pub day_buttons: bool,
    /// The face the two button labels are drawn in; the widget's own font when absent.
    pub button_font: Option<crate::font::FontId>,
    /// The buttons' ink; the panel's text colour when absent.
    pub button_color: Option<Rgb565>,
    /// How much larger the button labels are drawn -- a magnification like a placed reading's
    /// [`WeatherField::text_scale`], `1.0` being the face's native size. The bar's height follows
    /// the scaled line height, so the labels, the bar and the touch targets grow together.
    pub day_button_scale: f32,
    /// The day the face shows until a touch on a button moves it.
    shown: WeatherDay,
    /// The day button the finger is on, if any: it wears a white outline while it is held, so the
    /// touch shows on the button itself and not on the widget's own border.
    touched: Option<WeatherDay>,
}

/// The rect inset by `pad` on every side, empty when the padding does not fit.
fn inset(rect: Rect, pad: u32) -> Rect {
    Rect::new(
        rect.x + pad as i32,
        rect.y + pad as i32,
        rect.w.saturating_sub(pad * 2),
        rect.h.saturating_sub(pad * 2),
    )
}

/// The padding, in pixels, above and below a day button's label: the bar's height is the button
/// font's line height plus this on each side, so the bar -- and the two buttons with it -- resize
/// with the font they wear. The designer canvas mirrors it as `WEATHER_BUTTON_PADDING`.
const DAY_BUTTON_PAD: i32 = 2;

/// The button label line's height at `scale`: the font's own line height at 1.0, and the same
/// magnification a placed reading's `text_scale` uses otherwise -- every glyph pixel multiplied
/// by the scale, plus a pixel of slack the formula's truncation eats.
fn scaled_button_line_height(font: crate::font::FontId, scale: f32) -> i32 {
    let line = font.line_height() as i32;
    if (scale - 1.0).abs() < 0.001 {
        line
    } else {
        (line as f32 * scale + 1.0) as i32
    }
}

/// The two day-button rects -- `Day 0` on the left, `Day 1` on the right -- docked along the
/// bottom of `inner` and filling its width: each button takes half, and the odd pixel of an odd
/// width goes to the right-hand one. The bar's height is the button font's line height at `scale` plus
/// [`DAY_BUTTON_PAD`] on each side, so resizing the widget resizes the buttons, choosing a font
/// resizes the bar, and magnifying the labels grows the bar and the touch targets with them.
fn day_button_rects(inner: Rect, font: crate::font::FontId, scale: f32) -> (Rect, Rect) {
    let bar_h = (scaled_button_line_height(font, scale) + DAY_BUTTON_PAD * 2).max(0);
    let bar_top = inner.y + (inner.h as i32 - bar_h).max(0);
    let half = (inner.w as i32 / 2).max(0);
    (
        Rect::new(inner.x, bar_top, half as u32, bar_h as u32),
        Rect::new(
            inner.x + half,
            bar_top,
            (inner.w as i32 - half).max(0) as u32,
            bar_h as u32,
        ),
    )
}

impl YrWeatherWidget {
    /// A widget with no forecast yet.
    pub const fn new() -> Self {
        Self {
            forecast: WeatherForecast::empty(),
            fields: [WeatherField::EMPTY; WEATHER_FIELDS_MAX],
            field_count: 0,
            day_buttons: false,
            button_font: None,
            button_color: None,
            day_button_scale: 1.0,
            shown: WeatherDay::Today,
            touched: None,
        }
    }

    /// Replaces the placed readings with the design's list, up to the nine it can hold.
    pub fn set_fields(&mut self, fields: &[WeatherField]) {
        self.field_count = 0;
        for field in fields.iter().take(WEATHER_FIELDS_MAX) {
            self.fields[self.field_count as usize] = *field;
            self.field_count += 1;
        }
    }

    /// How many readings the design placed.
    pub fn field_count(&self) -> usize {
        self.field_count as usize
    }

    /// The day the face shows: today until a touch on the `Day 1` button moves it.
    pub const fn shown_day(&self) -> WeatherDay {
        self.shown
    }

    /// Moves the face to `day`; the next render draws that day's readings.
    pub const fn show_day(&mut self, day: WeatherDay) {
        self.shown = day;
    }

    /// The day button the finger is on, when one is: it is outlined white while it is held.
    pub const fn touched_day(&self) -> Option<WeatherDay> {
        self.touched
    }

    /// Marks the day button under the finger, or clears the mark when the finger is on neither.
    ///
    /// The touch belongs to the button, not to the widget: the widget's own border keeps the
    /// design's colour while a finger is on the bar, and only the button that was touched answers
    /// with a white outline. The touch layer sets this on the press and clears it on the release.
    pub const fn set_touched_day(&mut self, day: Option<WeatherDay>) {
        self.touched = day;
    }

    /// The forecast of the day the face shows.
    fn shown(&self) -> &DayForecast {
        match self.shown {
            WeatherDay::Today => &self.forecast.today,
            WeatherDay::Tomorrow => &self.forecast.tomorrow,
        }
    }

    /// Which day button, if any, holds the point `(x, y)` inside `inner`.
    ///
    /// The hit is tested against the very rects the renderer draws the buttons in
    /// ([`day_button_rects`]), at the widget's own [`day_button_scale`](Self::day_button_scale), so
    /// the button the finger selects is the button it saw. `font` is the resolved button face: the
    /// widget's own when it names none.
    pub fn day_button_at(
        &self,
        inner: Rect,
        font: crate::font::FontId,
        x: i32,
        y: i32,
    ) -> Option<WeatherDay> {
        let (current, tomorrow) = day_button_rects(inner, font, self.day_button_scale);
        if current.contains(x, y) {
            Some(WeatherDay::Today)
        } else if tomorrow.contains(x, y) {
            Some(WeatherDay::Tomorrow)
        } else {
            None
        }
    }

    /// Renders the widget's panel and its weather card.
    pub fn render<D, C>(
        &self,
        ctx: &mut RenderCtx<'_, D, C>,
        rect: Rect,
        style: WidgetStyle,
        state: VisualState,
    ) -> Result<(), D::Error>
    where
        D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
        C: Compositor<D>,
    {
        // The day buttons are the widget's own controls, so a finger on the bar is not the widget
        // being pressed: the pressed face's brightened outline would repaint the whole card white
        // for as long as the button was held. The button itself shows the touch instead (see
        // `render_day_buttons`), and the widget keeps its own border.
        let state = match state {
            VisualState::Pressed => VisualState::Normal,
            other => other,
        };
        let resolved = style.resolve(state);
        Block::styled(resolved).render(rect, ctx)?;
        let inner = Block::styled(resolved).inner(rect);
        if inner.is_empty() {
            return Ok(());
        }
        // The button bar is laid out right under the panel and before the face, so a placed item
        // dragged over it stays on top the way the canvas draws it; the card is inset above it, so
        // the two never fight for the same pixels. The bar fills the widget's width and its height
        // follows the button font and the scale its labels wear, so resizing the widget resizes
        // the buttons and magnifying the labels grows the bar with them.
        let button_font = self.button_font.unwrap_or(resolved.font);
        if self.day_buttons {
            self.render_day_buttons(
                ctx,
                inner,
                button_font,
                self.button_color.unwrap_or(resolved.text),
            )?;
        }
        let face = if self.day_buttons {
            let (current, _) = day_button_rects(inner, button_font, self.day_button_scale);
            Rect::new(inner.x, inner.y, inner.w, (current.y - inner.y).max(0) as u32)
        } else {
            inner
        };
        if self.field_count > 0 {
            return self.render_fields(ctx, rect, resolved.font);
        }
        self.render_card(ctx, face, resolved.font, resolved.text)
    }

    /// The `Day 0` / `Day 1` pair docked along the bottom of the widget: each label centred in its
    /// half of the bar and each button ringed by a hairline of its own ink, both in the button font
    /// and the button's ink. The bar fills the widget's width and its height follows the font and
    /// the scale the labels wear, so the buttons resize with the widget, with the face they wear,
    /// and with [`day_button_scale`](Self::day_button_scale).
    ///
    /// The button for the day the face shows ([`shown`](Self::shown)) wears red -- label and
    /// hairline alike -- so the last selected day stands out; the other button keeps the button's
    /// ink. The widget starts on Day 0, so Day 0 is red until a touch on Day 1 moves it.
    ///
    /// The button a finger is on ([`touched`](Self::touched_day)) trades its ink outline for a white
    /// one, which is the only thing a touch changes about the bar's colours: the widget's own border
    /// is the design's throughout, and the touch is the button's to show.
    fn render_day_buttons<D, C>(
        &self,
        ctx: &mut RenderCtx<'_, D, C>,
        inner: Rect,
        font: crate::font::FontId,
        color: Rgb565,
    ) -> Result<(), D::Error>
    where
        D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
        C: Compositor<D>,
    {
        let scale = self.day_button_scale;
        let (day0, day1) = day_button_rects(inner, font, scale);
        for (day, button, label) in [
            (WeatherDay::Today, day0, "Day 0"),
            (WeatherDay::Tomorrow, day1, "Day 1"),
        ] {
            if button.w == 0 || button.h == 0 {
                continue;
            }
            // The selected day (the one the face shows) wears red -- label and hairline alike --
            // so the last selection stands out; the other button keeps the button's ink. One pixel
            // all the way round, drawn under the label so a magnified label that reaches the ring
            // stays legible: red or the button's ink, or white while the finger is on it.
            let ink = if day == self.shown {
                Rgb565::RED
            } else {
                color
            };
            let outline = if self.touched == Some(day) {
                Rgb565::WHITE
            } else {
                ink
            };
            ctx.stroke_rect(button, Border::one(outline))?;
            if (scale - 1.0).abs() < 0.001 {
                ctx.draw_text_in(
                    button,
                    label,
                    TextStyle::new(ink)
                        .with_font(font)
                        .with_align(TextAlign::Center)
                        .with_vertical_align(VerticalAlign::Middle),
                )?;
            } else {
                // The scaled counterpart: the label's box is centred in the button -- its width
                // the glyphs' magnified advance, its height the scaled line height -- and every
                // glyph pixel is magnified inside it, clipped to the box the way a placed
                // reading's value is. A label wider than its half of the bar is cut where the
                // canvas cuts it.
                let text_w = (label.chars().count() as f32
                    * font.advance().max(1) as f32
                    * scale) as i32;
                let text_h = scaled_button_line_height(font, scale);
                let box_x = button.x + ((button.w as i32 - text_w) / 2).max(0);
                let box_y = button.y + ((button.h as i32 - text_h) / 2).max(0);
                let box_w = (button.w as i32).min(text_w).max(0) as u32;
                let box_h = (button.h as i32).min(text_h).max(0) as u32;
                draw_scaled_text_in(
                    ctx,
                    Rect::new(box_x, box_y, box_w, box_h),
                    label,
                    font,
                    ink,
                    scale,
                )?;
            }
        }
        Ok(())
    }

    /// Paints the design's placed readings -- icon and value in each item's own colour -- inside the
    /// widget's cell, exactly where the designer canvas placed them. Before the first forecast the icons
    /// stay and each value is its dash, the same waiting face the canvas shows.
    fn render_fields<D, C>(
        &self,
        ctx: &mut RenderCtx<'_, D, C>,
        rect: Rect,
        font: crate::font::FontId,
    ) -> Result<(), D::Error>
    where
        D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
        C: Compositor<D>,
    {
        let line_h = font.line_height() as i32;
        for field in self.fields.iter().take(self.field_count as usize) {
            let x = rect.x + field.x as i32;
            let y = rect.y + field.y as i32;
            let s = (field.size as i32).clamp(6, 64);
            let color = field.color;
            match field.kind {
                WeatherFieldKind::Condition => {
                    let shown = self.shown();
                    let sky = if self.forecast.fetched && shown.valid {
                        shown.sky
                    } else {
                        Sky::Clear
                    };
                    self.paint_icon(ctx, sky, x, y, s, color)?;
                }
                WeatherFieldKind::Precipitation => precipitation_icon(ctx, x, y, s, color)?,
                WeatherFieldKind::Wind => wind_icon(ctx, x, y, s, color)?,
                WeatherFieldKind::Temperature => thermometer_icon(ctx, x, y, s, color, false)?,
                WeatherFieldKind::FeelsLike => thermometer_icon(ctx, x, y, s, color, true)?,
                WeatherFieldKind::Humidity => drop_icon(ctx, x, y, s, color)?,
                WeatherFieldKind::Pressure => gauge_icon(ctx, x, y, s, color)?,
                WeatherFieldKind::Sunrise => horizon_icon(ctx, x, y, s, color, true)?,
                WeatherFieldKind::Sunset => horizon_icon(ctx, x, y, s, color, false)?,
            }
            let value = field_value(field.kind, &self.forecast, self.shown());
            let scale = field.text_scale.clamp(0.5, 4.0);
            let text_h = if (scale - 1.0).abs() < 0.001 {
                line_h
            } else {
                (line_h as f32 * scale + 1.0) as i32
            };
            // The value's box for the item's orientation: which side of the icon square the text
            // hangs off, centred on the icon for the two sides. The engine clips every widget to
            // its own cell, so a value that runs past an edge is cut exactly where the designer
            // canvas cut it; the box only says where the text starts and how much room it has.
            let text_w =
                (value.chars().count() as f32 * font.advance().max(1) as f32 * scale) as i32;
            let (tx, ty, tw) = match field.orientation {
                WeatherFieldOrientation::Bottom => (x, y + s + 2, (rect.right() - x).max(0)),
                WeatherFieldOrientation::Top => (x, y - 2 - text_h, (rect.right() - x).max(0)),
                WeatherFieldOrientation::Right => {
                    (x + s + 2, y + (s - text_h) / 2, (rect.right() - (x + s + 2)).max(0))
                }
                // Left reads toward its icon: the text ends at the gap, so the box starts at the
                // gap less the text's width, never left of the widget.
                WeatherFieldOrientation::Left => {
                    let start = (x - 2 - text_w).max(rect.x);
                    (start, y + (s - text_h) / 2, (x - 2 - start).max(0))
                }
            };
            if tw > 0 && text_h > 0 {
                let value_box = Rect::new(tx, ty, tw as u32, text_h as u32);
                if (scale - 1.0).abs() < 0.001 {
                    ctx.draw_text_in(
                        value_box,
                        value.as_str(),
                        TextStyle::new(color)
                            .with_font(font)
                            .with_vertical_align(VerticalAlign::Top)
                            .with_wrap(TextWrap::None),
                    )?;
                } else {
                    draw_scaled_text_in(ctx, value_box, value.as_str(), font, color, scale)?;
                }
            }
        }
        Ok(())
    }

    /// Paints the readings inside `inner`, laid out to fill the cell.
    fn render_card<D, C>(
        &self,
        ctx: &mut RenderCtx<'_, D, C>,
        inner: Rect,
        font: crate::font::FontId,
        color: Rgb565,
    ) -> Result<(), D::Error>
    where
        D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
        C: Compositor<D>,
    {
        if !self.forecast.fetched || !self.forecast.today.valid {
            return self.render_waiting(ctx, inner, font, color);
        }
        // The header and the readings read from the day the face shows -- today until a touch on
        // the `Day 1` button moves it -- while the two summary rows below always show their own.
        let day = self.shown();
        let content = inset(inner, 3);
        if content.is_empty() {
            return Ok(());
        }

        let line_h = font.line_height() as i32;
        let advance = font.advance().max(1);
        let gap = 2;
        let max_chars = (content.w / advance).max(1) as usize;

        let mut condition: String<32> = String::new();
        let _ = write!(&mut condition, "{}", day.condition);
        let mut temp: String<24> = String::new();
        let _ = write!(&mut temp, "{:.1}C", day.air_temperature_c);
        let mut feels: String<32> = String::new();
        let _ = write!(&mut feels, "Feels {:.1}C", day.feels_like_c);
        let sunrise = time_text(day.sunrise);
        let sunset = time_text(day.sunset);

        let mut rows: [String<40>; 8] = core::array::from_fn(|_| String::new());
        let mut row_count = 0usize;
        macro_rules! row {
            ($($arg:tt)*) => {{
                if row_count < rows.len() {
                    let _ = write!(&mut rows[row_count], $($arg)*);
                    row_count += 1;
                }
            }};
        }
        row!(
            "Wind {:.1}km/h {}",
            day.wind_speed_ms * 3.6,
            cardinal(day.wind_from_deg)
        );
        row!("Rain {:.1}mm", day.precipitation_mm);
        row!("Humidity {}%", day.humidity_pct);
        row!("Pressure {:.0}hPa", day.pressure_hpa);
        row!("Sunrise {}", sunrise.as_str());
        row!("Sunset {}", sunset.as_str());
        let today = &self.forecast.today;
        row!(
            "Today {:.0}-{:.0}C {:.1}mm",
            today.temp_min_c,
            today.temp_max_c,
            today.rain24h_mm
        );
        let tomorrow = &self.forecast.tomorrow;
        if tomorrow.valid {
            row!(
                "Tmrw {:.0}-{:.0}C {:.1}mm",
                tomorrow.temp_min_c,
                tomorrow.temp_max_c,
                tomorrow.rain24h_mm
            );
        } else {
            row!("Tmrw --");
        }

        let cond_lines = count_lines(condition.as_str(), max_chars, TextWrap::Word) as i32;
        let temp_lines = count_lines(temp.as_str(), max_chars, TextWrap::Word) as i32;
        let feels_lines = count_lines(feels.as_str(), max_chars, TextWrap::Word) as i32;
        let header_lines = cond_lines + temp_lines + feels_lines;
        let header_h = header_lines * line_h + 2 * gap;
        let mut details_h = 0i32;
        for row in rows.iter().take(row_count) {
            details_h += count_lines(row.as_str(), max_chars, TextWrap::Word) as i32 * line_h + gap;
        }
        if row_count > 0 {
            details_h -= gap;
        }
        let text_h = header_h + gap + details_h;
        let available_icon = content.h as i32 - text_h;

        if available_icon >= 20 {
            // Enough height for a large centred icon above the readings: fill the width with the
            // icon and spread the card down the cell rather than pinning it to the top-left corner.
            let icon_size = available_icon.min(content.w as i32).max(8);
            let total_h = icon_size + gap + text_h;
            let mut y = content.y + (content.h as i32 - total_h).max(0) / 2;
            let icon_x = content.x + (content.w as i32 - icon_size - 1) / 2;
            self.paint_icon(ctx, day.sky, icon_x, y, icon_size, color)?;
            y += icon_size + gap;
            y = self.paint_text_block(
                ctx,
                content.x,
                y,
                content.w,
                condition.as_str(),
                cond_lines,
                line_h,
                font,
                color,
                TextAlign::Center,
            )? + gap;
            y = self.paint_text_block(
                ctx,
                content.x,
                y,
                content.w,
                temp.as_str(),
                temp_lines,
                line_h,
                font,
                color,
                TextAlign::Center,
            )? + gap;
            let _ = self.paint_text_block(
                ctx,
                content.x,
                y,
                content.w,
                feels.as_str(),
                feels_lines,
                line_h,
                font,
                color,
                TextAlign::Center,
            )?;
            let mut y = y + feels_lines * line_h + gap;
            for row in rows.iter().take(row_count) {
                let lines = count_lines(row.as_str(), max_chars, TextWrap::Word) as i32;
                y = self.paint_text_block(
                    ctx,
                    content.x,
                    y,
                    content.w,
                    row.as_str(),
                    lines,
                    line_h,
                    font,
                    color,
                    TextAlign::Center,
                )? + gap;
            }
            return Ok(());
        }

        // Short cell: the icon shares the header row with the condition and temperature, and the
        // details sit in two columns so more of them fit the height.
        let icon_size = (content.h as i32 / 3)
            .max(12)
            .min((content.w as i32 / 3).max(12));
        let text_x = content.x + icon_size + gap;
        let text_w = content.w.saturating_sub((icon_size + gap) as u32);
        let col_chars = (text_w / advance).max(1) as usize;
        let cond_l = count_lines(condition.as_str(), col_chars, TextWrap::Word) as i32;
        let temp_l = count_lines(temp.as_str(), col_chars, TextWrap::Word) as i32;
        let feels_l = count_lines(feels.as_str(), col_chars, TextWrap::Word) as i32;
        let head_text_h = (cond_l + temp_l + feels_l) * line_h + 2 * gap;
        let header_h = icon_size.max(head_text_h);
        self.paint_icon(ctx, day.sky, content.x, content.y, icon_size.max(8), color)?;
        let mut ty = content.y;
        ty = self.paint_text_block(
            ctx, text_x, ty, text_w, condition.as_str(), cond_l, line_h, font, color, TextAlign::Left,
        )? + gap;
        ty = self.paint_text_block(
            ctx, text_x, ty, text_w, temp.as_str(), temp_l, line_h, font, color, TextAlign::Left,
        )? + gap;
        let _ = self.paint_text_block(
            ctx, text_x, ty, text_w, feels.as_str(), feels_l, line_h, font, color, TextAlign::Left,
        )?;
        let top = content.y + header_h + gap;
        let col_gap = gap * 2;
        let col_w = content.w.saturating_sub(col_gap as u32) / 2;
        if col_w < 12 {
            return Ok(());
        }
        let col_chars = (col_w / advance).max(1) as usize;
        let split = (row_count + 1) / 2;
        for (col, range) in [(0usize, 0..split), (1, split..row_count)] {
            let x = content.x + col as i32 * (col_w as i32 + col_gap);
            let mut y = top;
            for index in range {
                let row = &rows[index];
                let lines = count_lines(row.as_str(), col_chars, TextWrap::Word) as i32;
                let height = lines * line_h;
                if y + height > content.bottom() {
                    break;
                }
                y = self.paint_text_block(
                    ctx, x, y, col_w, row.as_str(), lines, line_h, font, color, TextAlign::Left,
                )? + gap;
            }
        }
        Ok(())
    }

    /// The pre-fetch card: an icon and placeholder dashes, never invented numbers.
    fn render_waiting<D, C>(
        &self,
        ctx: &mut RenderCtx<'_, D, C>,
        inner: Rect,
        font: crate::font::FontId,
        color: Rgb565,
    ) -> Result<(), D::Error>
    where
        D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
        C: Compositor<D>,
    {
        let content = inset(inner, 3);
        if content.is_empty() {
            return Ok(());
        }
        let line_h = font.line_height() as i32;
        let gap = 2;
        let icon_size = (content.w.min(content.h / 3)).clamp(12, 48) as i32;
        let placeholders = ["--", "Wind --", "Rain --", "Humidity --", "Pressure --"];
        let total_h = icon_size + gap + placeholders.len() as i32 * (line_h + gap) - gap;
        let mut y = content.y + (content.h as i32 - total_h).max(0) / 2;
        let icon_x = content.x + (content.w as i32 - icon_size - 1) / 2;
        self.paint_icon(ctx, Sky::Cloudy, icon_x, y, icon_size, color)?;
        y += icon_size + gap;
        for text in placeholders {
            ctx.draw_text_in(
                Rect::new(content.x, y, content.w, line_h as u32),
                text,
                TextStyle::new(color)
                    .with_font(font)
                    .with_align(TextAlign::Center)
                    .with_vertical_align(VerticalAlign::Top),
            )?;
            y += line_h + gap;
        }
        Ok(())
    }

    /// Draws one wrapped text block and answers the y just below it.
    #[allow(clippy::too_many_arguments)]
    fn paint_text_block<D, C>(
        &self,
        ctx: &mut RenderCtx<'_, D, C>,
        x: i32,
        y: i32,
        width: u32,
        text: &str,
        lines: i32,
        line_h: i32,
        font: crate::font::FontId,
        color: Rgb565,
        align: TextAlign,
    ) -> Result<i32, D::Error>
    where
        D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
        C: Compositor<D>,
    {
        let height = (lines.max(1) * line_h) as u32;
        ctx.draw_text_in(
            Rect::new(x, y, width, height),
            text,
            TextStyle::new(color)
                .with_font(font)
                .with_align(align)
                .with_vertical_align(VerticalAlign::Top)
                .with_wrap(TextWrap::Word),
        )?;
        Ok(y + height as i32)
    }

    /// The icon for one sky family, in the item's own colour, inside the size-square at (x, y).
    fn paint_icon<D, C>(
        &self,
        ctx: &mut RenderCtx<'_, D, C>,
        sky: Sky,
        x: i32,
        y: i32,
        s: i32,
        color: Rgb565,
    ) -> Result<(), D::Error>
    where
        D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
        C: Compositor<D>,
    {
        let s = s.max(8);
        match sky {
            Sky::Clear | Sky::Fair => sun_icon(ctx, x, y, s, color),
            Sky::PartlyCloudy => {
                sun_icon(ctx, x + s / 4, y, s * 3 / 5, color)?;
                cloud_icon(ctx, x, y + s / 4, s * 4 / 5, color)
            }
            Sky::Cloudy => cloud_icon(ctx, x, y, s, color),
            Sky::Fog => {
                cloud_icon(ctx, x, y, s * 4 / 5, color)?;
                for i in 0..3 {
                    let ly = y + s * (68 + i * 10) / 100;
                    ctx.draw_line(x + s / 6, ly, x + s * 5 / 6, ly, color)?;
                }
                Ok(())
            }
            Sky::Rain => {
                cloud_icon(ctx, x, y, s * 9 / 10, color)?;
                for i in 0..2 {
                    let dx = x + s * (30 + i * 25) / 100;
                    ctx.draw_line(
                        dx,
                        y + s * 55 / 100,
                        dx - s * 6 / 100,
                        y + s * 85 / 100,
                        color,
                    )?;
                }
                Ok(())
            }
            Sky::Sleet => {
                cloud_icon(ctx, x, y, s * 9 / 10, color)?;
                for i in 0..3 {
                    let dx = x + s * (26 + i * 20) / 100;
                    let dy = y + s * 7 / 10;
                    ctx.draw_line(dx - 1, dy, dx + 1, dy, color)?;
                    ctx.draw_line(dx, dy - 1, dx, dy + 1, color)?;
                }
                Ok(())
            }
            Sky::Thunder => {
                cloud_icon(ctx, x, y, s * 9 / 10, color)?;
                ctx.draw_line(
                    x + s * 55 / 100,
                    y + s * 50 / 100,
                    x + s * 42 / 100,
                    y + s * 72 / 100,
                    color,
                )?;
                ctx.draw_line(
                    x + s * 42 / 100,
                    y + s * 72 / 100,
                    x + s * 55 / 100,
                    y + s * 72 / 100,
                    color,
                )?;
                ctx.draw_line(
                    x + s * 55 / 100,
                    y + s * 72 / 100,
                    x + s * 42 / 100,
                    y + s * 95 / 100,
                    color,
                )
            }
        }
    }
}

/// Draws one line of value text with every glyph pixel magnified by `scale`, clipped to `rect`.
///
/// The scaled counterpart of `RenderCtx::draw_text_in`: the field's `text_scale` is what a design uses
/// to make one reading's value larger or smaller than the rest, without changing the widget's font.
fn draw_scaled_text_in<D, C>(
    ctx: &mut RenderCtx<'_, D, C>,
    rect: Rect,
    text: &str,
    font: crate::font::FontId,
    color: Rgb565,
    scale: f32,
) -> Result<(), D::Error>
where
    D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
    C: Compositor<D>,
{
    if rect.is_empty() || scale <= 0.0 {
        return Ok(());
    }
    let base = super::clock::label_block(font, 1);
    // `pen` and `base` are in the font's own pixels; the one multiplication by `scale` happens where
    // each glyph pixel lands, so a magnified character steps by `advance * scale` -- not by the
    // square of it, which ran the tail of every label out of the box the caller reserved.
    let mut pen = 0.0f32;
    for ch in text.chars() {
        let mut pixels: heapless::Vec<(i32, i32), 256> = heapless::Vec::new();
        crate::font::for_each_glyph_pixel(font, ch, &mut |dx, dy| {
            let _ = pixels.push((dx, dy));
        });
        for (dx, dy) in pixels {
            let x0 = pen + (dx * base) as f32;
            let y0 = (dy * base) as f32;
            let x1 = x0 + base as f32;
            let y1 = y0 + base as f32;
            let px0 = rect.x + round_f32(x0 * scale);
            let py0 = rect.y + round_f32(y0 * scale);
            let px1 = rect.x + round_f32(x1 * scale);
            let py1 = rect.y + round_f32(y1 * scale);
            let cx0 = px0.max(rect.x);
            let cy0 = py0.max(rect.y);
            let cx1 = px1.min(rect.right());
            let cy1 = py1.min(rect.bottom());
            if cx1 > cx0 && cy1 > cy0 {
                ctx.fill_rect(
                    Rect::new(cx0, cy0, (cx1 - cx0) as u32, (cy1 - cy0) as u32),
                    color,
                )?;
            }
        }
        pen += font.advance() as f32;
    }
    Ok(())
}

fn round_f32(value: f32) -> i32 {
    if value >= 0.0 {
        (value + 0.5) as i32
    } else {
        (value - 0.5) as i32
    }
}

/// The item's value as drawn on the board, in display units, or a dash before the first forecast.
///
/// `day` is the day the face shows -- today or tomorrow, whichever button was last touched -- and
/// every reading is taken from it.
fn field_value(kind: WeatherFieldKind, forecast: &WeatherForecast, day: &DayForecast) -> String<48> {
    let fetched = forecast.fetched && day.valid;
    let mut text: String<48> = String::new();
    match kind {
        WeatherFieldKind::Condition => {
            let _ = write!(&mut text, "{}", if fetched { day.condition } else { "--" });
        }
        WeatherFieldKind::Precipitation => {
            if fetched {
                let _ = write!(&mut text, "{:.1}mm", day.precipitation_mm);
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::Wind => {
            if fetched {
                let _ = write!(
                    &mut text,
                    "{:.1}km/h {}",
                    day.wind_speed_ms * 3.6,
                    cardinal(day.wind_from_deg)
                );
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::Temperature => {
            if fetched {
                let _ = write!(&mut text, "{:.1}C", day.air_temperature_c);
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::FeelsLike => {
            if fetched {
                let _ = write!(&mut text, "{:.1}C", day.feels_like_c);
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::Humidity => {
            if fetched {
                let _ = write!(&mut text, "{}%", day.humidity_pct);
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::Pressure => {
            if fetched {
                let _ = write!(&mut text, "{:.0}hPa", day.pressure_hpa);
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::Sunrise => {
            let _ = write!(&mut text, "{}", time_text(day.sunrise));
        }
        WeatherFieldKind::Sunset => {
            let _ = write!(&mut text, "{}", time_text(day.sunset));
        }
    }
    text
}

fn precipitation_icon<D, C>(
    ctx: &mut RenderCtx<'_, D, C>,
    x: i32,
    y: i32,
    s: i32,
    color: Rgb565,
) -> Result<(), D::Error>
where
    D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
    C: Compositor<D>,
{
    cloud_icon(ctx, x, y, s * 9 / 10, color)?;
    for i in 0..2 {
        let dx = x + s * (30 + i * 25) / 100;
        ctx.draw_line(
            dx,
            y + s * 55 / 100,
            dx - s * 6 / 100,
            y + s * 85 / 100,
            color,
        )?;
    }
    Ok(())
}

fn wind_icon<D, C>(
    ctx: &mut RenderCtx<'_, D, C>,
    x: i32,
    y: i32,
    s: i32,
    color: Rgb565,
) -> Result<(), D::Error>
where
    D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
    C: Compositor<D>,
{
    for (row, len) in [(30, 65), (50, 80), (70, 50)] {
        let ly = y + s * row / 100;
        let start = x + s * 15 / 100;
        let end = x + s * (15 + len) / 100;
        ctx.draw_line(start, ly, end, ly, color)?;
        ctx.draw_line(end, ly, end + s * 6 / 100, ly - s * 6 / 100, color)?;
        ctx.draw_line(
            end + s * 6 / 100,
            ly - s * 6 / 100,
            end,
            ly - s * 12 / 100,
            color,
        )?;
    }
    Ok(())
}

fn thermometer_icon<D, C>(
    ctx: &mut RenderCtx<'_, D, C>,
    x: i32,
    y: i32,
    s: i32,
    color: Rgb565,
    crossed: bool,
) -> Result<(), D::Error>
where
    D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
    C: Compositor<D>,
{
    let cx = x + s / 2;
    ctx.stroke_circle(cx, y + s * 72 / 100, (s * 16 / 100).max(2) as u32, color)?;
    ctx.draw_line(cx, y + s * 58 / 100, cx, y + s * 16 / 100, color)?;
    if crossed {
        ctx.draw_line(
            x + s * 18 / 100,
            y + s * 85 / 100,
            x + s * 82 / 100,
            y + s * 12 / 100,
            color,
        )?;
    }
    Ok(())
}

fn drop_icon<D, C>(
    ctx: &mut RenderCtx<'_, D, C>,
    x: i32,
    y: i32,
    s: i32,
    color: Rgb565,
) -> Result<(), D::Error>
where
    D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
    C: Compositor<D>,
{
    let cx = x + s / 2;
    ctx.draw_line(cx, y + s * 12 / 100, x + s * 24 / 100, y + s * 58 / 100, color)?;
    ctx.draw_line(cx, y + s * 12 / 100, x + s * 76 / 100, y + s * 58 / 100, color)?;
    ctx.stroke_circle(cx, y + s * 62 / 100, (s * 24 / 100).max(2) as u32, color)?;
    Ok(())
}

fn gauge_icon<D, C>(
    ctx: &mut RenderCtx<'_, D, C>,
    x: i32,
    y: i32,
    s: i32,
    color: Rgb565,
) -> Result<(), D::Error>
where
    D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
    C: Compositor<D>,
{
    let cx = x + s / 2;
    let cy = y + s * 66 / 100;
    let r = (s * 34 / 100).max(3);
    let mut prev = (cx - r, cy);
    for i in 1..=8 {
        let a = core::f32::consts::PI * (i as f32) / 8.0;
        let (sin, cos) = sin_cos(a);
        let p = (cx - (cos * r as f32) as i32, cy - (sin * r as f32) as i32);
        ctx.draw_line(prev.0, prev.1, p.0, p.1, color)?;
        prev = p;
    }
    ctx.draw_line(cx, cy, cx + r * 6 / 10, cy - r * 7 / 10, color)?;
    Ok(())
}

fn horizon_icon<D, C>(
    ctx: &mut RenderCtx<'_, D, C>,
    x: i32,
    y: i32,
    s: i32,
    color: Rgb565,
    up: bool,
) -> Result<(), D::Error>
where
    D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
    C: Compositor<D>,
{
    let cx = x + s / 2;
    let horizon = y + s * 70 / 100;
    ctx.draw_line(
        x + s * 10 / 100,
        horizon,
        x + s * 90 / 100,
        horizon,
        color,
    )?;
    let r = (s * 18 / 100).max(2);
    let mut prev = (cx - r, horizon);
    for i in 1..=8 {
        let a = core::f32::consts::PI * (i as f32) / 8.0;
        let (sin, cos) = sin_cos(a);
        let p = (cx - (cos * r as f32) as i32, horizon - (sin * r as f32) as i32);
        ctx.draw_line(prev.0, prev.1, p.0, p.1, color)?;
        prev = p;
    }
    let tip = if up { y + s * 12 / 100 } else { y + s * 50 / 100 };
    let base = if up { y + s * 42 / 100 } else { y + s * 12 / 100 };
    ctx.draw_line(cx, base, cx, tip, color)?;
    let back = if up { tip + s * 10 / 100 } else { tip - s * 10 / 100 };
    ctx.draw_line(cx - s * 9 / 100, back, cx, tip, color)?;
    ctx.draw_line(cx + s * 9 / 100, back, cx, tip, color)?;
    Ok(())
}

/// `HH:MM` for a sun time, or `--:--` when the sun endpoint did not answer.
fn time_text(time: Option<(u8, u8)>) -> heapless::String<8> {
    let mut text: String<8> = String::new();
    match time {
        Some((hour, minute)) => {
            let _ = write!(&mut text, "{:02}:{:02}", hour, minute);
        }
        None => {
            let _ = write!(&mut text, "--:--");
        }
    }
    text
}

fn sun_icon<D, C>(
    ctx: &mut RenderCtx<'_, D, C>,
    x: i32,
    y: i32,
    s: i32,
    color: Rgb565,
) -> Result<(), D::Error>
where
    D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
    C: Compositor<D>,
{
    let cx = x + s / 2;
    let cy = y + s / 2;
    let r = (s / 5).max(2);
    ctx.stroke_circle(cx, cy, r as u32, color)?;
    for i in 0..8 {
        let a = (i as f32) * core::f32::consts::PI / 4.0;
        let inner = r as f32 * 1.5;
        let outer = r as f32 * 2.2;
        let (sin, cos) = sin_cos(a);
        ctx.draw_line(
            cx + (cos * inner) as i32,
            cy + (sin * inner) as i32,
            cx + (cos * outer) as i32,
            cy + (sin * outer) as i32,
            color,
        )?;
    }
    Ok(())
}

fn cloud_icon<D, C>(
    ctx: &mut RenderCtx<'_, D, C>,
    x: i32,
    y: i32,
    s: i32,
    color: Rgb565,
) -> Result<(), D::Error>
where
    D: embedded_graphics_core::draw_target::DrawTarget<Color = Rgb565>,
    C: Compositor<D>,
{
    // A cloud as a base and three humps, drawn with strokes so it scales with the icon size.
    let h = s * 6 / 10;
    let base_y = y + h - 1;
    ctx.draw_line(x, base_y, x + s, base_y, color)?;
    ctx.stroke_circle(x + s * 3 / 10, base_y - s / 5, (s / 5).max(2) as u32, color)?;
    ctx.stroke_circle(
        x + s * 55 / 100,
        base_y - s * 3 / 10,
        (s / 4).max(2) as u32,
        color,
    )?;
    ctx.stroke_circle(x + s * 78 / 100, base_y - s / 5, (s / 6).max(2) as u32, color)?;
    Ok(())
}

/// Small sin/cos so the sun's rays need no float math backend beyond multiplication.
fn sin_cos(angle: f32) -> (f32, f32) {
    // Reduce to the first quadrant and use a short Taylor series: plenty for an icon ray.
    let two_pi = core::f32::consts::PI * 2.0;
    let mut a = angle % two_pi;
    if a < 0.0 {
        a += two_pi;
    }
    let mut sign_sin = 1.0;
    let mut sign_cos = 1.0;
    let mut q = a;
    if q > core::f32::consts::PI {
        q -= core::f32::consts::PI;
        sign_sin = -1.0;
        sign_cos = -1.0;
    }
    if q > core::f32::consts::FRAC_PI_2 {
        q = core::f32::consts::PI - q;
        sign_cos = -sign_cos;
    }
    let x = q;
    let x2 = x * x;
    let sin = x * (1.0 - x2 / 6.0 + x2 * x2 / 120.0) * sign_sin;
    let cos = (1.0 - x2 / 2.0 + x2 * x2 / 24.0) * sign_cos;
    (sin, cos)
}

impl Default for YrWeatherWidget {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::context::GuiContext;
    use crate::geometry::Rect;
    use crate::style::Style;
    use crate::widgets::WidgetKind;

    /// A forecast with each number distinguishable, so a test can tell the fields apart.
    fn sample_day(valid: bool, temp: f32) -> DayForecast {
        DayForecast {
            valid,
            sky: Sky::PartlyCloudy,
            condition: "Partly cloudy",
            air_temperature_c: temp,
            feels_like_c: temp - 1.0,
            precipitation_mm: 0.4,
            wind_speed_ms: 3.0,
            wind_from_deg: 180.0,
            humidity_pct: 60,
            pressure_hpa: 1013.0,
            cloud_pct: 40,
            temp_min_c: temp - 4.0,
            temp_max_c: temp + 3.0,
            rain24h_mm: 1.2,
            sunrise: Some((5, 12)),
            sunset: Some((19, 34)),
        }
    }

    #[test]
    fn a_weather_widget_starts_with_an_empty_forecast() {
        let mut ctx: GuiContext<8, 8, 8> = GuiContext::new(Rect::new(0, 0, 320, 240));
        let id = ctx
            .add_yr_weather(Rect::new(0, 0, 100, 100), Style::new())
            .unwrap();
        match ctx.node(id).unwrap().kind {
            WidgetKind::YrWeather(weather) => {
                assert!(!weather.forecast.fetched);
                assert!(!weather.forecast.today.valid);
                assert!(!weather.forecast.tomorrow.valid);
            }
            _ => panic!("add_yr_weather did not make a weather widget"),
        }
        // The accessors agree with the node.
        let forecast = ctx.forecast(id).unwrap();
        assert!(!forecast.fetched);
        assert_eq!(ctx.forecast_fetched(id), Some(false));
    }

    #[test]
    fn set_forecast_stores_the_forecast_it_is_given() {
        let mut ctx: GuiContext<8, 8, 8> = GuiContext::new(Rect::new(0, 0, 320, 240));
        let id = ctx
            .add_yr_weather(Rect::new(0, 0, 100, 100), Style::new())
            .unwrap();
        let forecast = WeatherForecast {
            today: sample_day(true, 21.5),
            tomorrow: sample_day(true, 19.0),
            fetched: true,
        };
        ctx.set_forecast(id, forecast).unwrap();

        let stored = ctx.forecast(id).unwrap();
        assert!(stored.fetched);
        assert_eq!(stored.today.air_temperature_c, 21.5);
        assert_eq!(stored.tomorrow.air_temperature_c, 19.0);
        assert_eq!(ctx.forecast_fetched(id), Some(true));
    }

    #[test]
    fn set_forecast_refuses_a_widget_that_is_not_a_weather_widget() {
        let mut ctx: GuiContext<8, 8, 8> = GuiContext::new(Rect::new(0, 0, 320, 240));
        let label = ctx
            .add_label(Rect::new(0, 0, 100, 20), "hi", Style::new())
            .unwrap();
        let forecast = WeatherForecast::empty();
        assert!(ctx.set_forecast(label, forecast).is_err());
        assert!(ctx.forecast(label).is_none());
    }

    #[test]
    fn the_forecast_is_copy_and_owned() {
        // The forecast is built from a JSON body that no longer exists by the time it is stored, so
        // it must be owned and `Copy` rather than borrowed. This test only has to keep compiling.
        let day = sample_day(true, 10.0);
        let forecast = WeatherForecast {
            today: day,
            tomorrow: day,
            fetched: true,
        };
        let copy = forecast; // move, not borrow
        assert_eq!(copy.today.air_temperature_c, forecast.today.air_temperature_c);
    }

    #[test]
    fn the_day_buttons_fill_the_width_and_dock_to_the_bottom() {
        // Medium5x7's line height is 9, so the bar is 9 + 2 * 2 = 13 tall and sits against the
        // inner rect's bottom edge; each button takes half the width.
        let inner = Rect::new(0, 0, 100, 60);
        let (current, tomorrow) = day_button_rects(inner, crate::font::FontId::Medium5x7, 1.0);
        assert_eq!(current, Rect::new(0, 47, 50, 13));
        assert_eq!(tomorrow, Rect::new(50, 47, 50, 13));
        // The bar grows with the font it wears: Mono8x16's line height is 19, so the bar is 23.
        let (_, big) = day_button_rects(inner, crate::font::FontId::Mono8x16, 1.0);
        assert_eq!(big.h, 23);
        assert_eq!(big.y, 37);
    }

    #[test]
    fn scaling_the_labels_grows_the_bar_and_the_touch_target_with_it() {
        // Medium5x7's line height is 9: at 2x the labels stand (9 * 2 + 1) = 19 tall -- the same
        // magnification formula a placed reading's text_scale uses -- so the bar is 19 + 4 = 23
        // and docks ten pixels higher than the 1x bar's 13.
        let inner = Rect::new(0, 0, 100, 60);
        let (_, big) = day_button_rects(inner, crate::font::FontId::Medium5x7, 2.0);
        assert_eq!(big, Rect::new(50, 37, 50, 23));
        // The touch follows the drawn bar: at 2x a point ten pixels up from the bottom is inside
        // the bar and names its half; at 1x that point is the face above the bar, not a button.
        let mut widget = YrWeatherWidget::new();
        widget.day_button_scale = 2.0;
        assert_eq!(
            widget.day_button_at(inner, crate::font::FontId::Medium5x7, 20, 40),
            Some(WeatherDay::Today)
        );
        assert_eq!(
            widget.day_button_at(inner, crate::font::FontId::Medium5x7, 90, 40),
            Some(WeatherDay::Tomorrow)
        );
        let plain = YrWeatherWidget::new();
        assert_eq!(
            plain.day_button_at(inner, crate::font::FontId::Medium5x7, 20, 40),
            None
        );
    }

    #[test]
    fn a_touch_on_each_half_names_its_day() {
        let widget = YrWeatherWidget::new();
        let inner = Rect::new(10, 10, 100, 60);
        let font = crate::font::FontId::Medium5x7;
        // The bar runs y 57..70: the left half names today, the right tomorrow, and a point above
        // the bar is no button at all.
        assert_eq!(widget.day_button_at(inner, font, 20, 60), Some(WeatherDay::Today));
        assert_eq!(widget.day_button_at(inner, font, 90, 60), Some(WeatherDay::Tomorrow));
        assert_eq!(widget.day_button_at(inner, font, 20, 30), None);
    }

    #[test]
    fn show_day_moves_the_face_between_the_two_days() {
        let mut widget = YrWeatherWidget::new();
        assert_eq!(widget.shown_day(), WeatherDay::Today);
        widget.show_day(WeatherDay::Tomorrow);
        assert_eq!(widget.shown_day(), WeatherDay::Tomorrow);
        widget.show_day(WeatherDay::Today);
        assert_eq!(widget.shown_day(), WeatherDay::Today);
    }

    #[test]
    fn the_values_read_from_the_day_the_face_shows() {
        let forecast = WeatherForecast {
            today: sample_day(true, 21.5),
            tomorrow: sample_day(true, 12.0),
            fetched: true,
        };
        let today = field_value(WeatherFieldKind::Temperature, &forecast, &forecast.today);
        let tomorrow = field_value(WeatherFieldKind::Temperature, &forecast, &forecast.tomorrow);
        assert!(today.as_str().contains("21.5"), "today: {today}");
        assert!(tomorrow.as_str().contains("12.0"), "tomorrow: {tomorrow}");
    }

    #[test]
    fn the_button_bar_is_drawn_along_the_bottom_of_the_cell() {
        use crate::render::RenderCtx;
        use crate::style::{Style, VisualState, WidgetStyle};
        use crate::test_buffer::TestBuffer;
        use embedded_graphics_core::pixelcolor::RgbColor;

        let mut widget = YrWeatherWidget::new();
        widget.forecast = WeatherForecast {
            today: sample_day(true, 21.5),
            tomorrow: sample_day(true, 19.0),
            fetched: true,
        };
        widget.day_buttons = true;
        let area = Rect::new(0, 0, 140, 90);
        let style = WidgetStyle::new(Style::label());
        let resolved = style.resolve(VisualState::Normal);
        let inner = crate::Block::styled(resolved).inner(area);
        let (day0, day1) = day_button_rects(inner, resolved.font, 1.0);
        let mut buffer = TestBuffer::new(area.w, area.h);
        let mut ctx = RenderCtx::new(&mut buffer, area);
        widget.render(&mut ctx, area, style, VisualState::Normal).unwrap();

        // The card is inset above the bar, so the inside of the two buttons carries only the two
        // labels -- Style::label's ink is white, the same the card test counts. The one-pixel ring
        // round each button is left out, so the labels have to be what puts ink there.
        let mut ink_in_bar = 0;
        for button in [day0, day1] {
            for y in (button.y + 1)..(button.bottom() - 1) {
                for x in (button.x + 1)..(button.right() - 1) {
                    if buffer.pixel_at(x, y) == Some(Rgb565::WHITE) {
                        ink_in_bar += 1;
                    }
                }
            }
        }
        assert!(
            ink_in_bar > 0,
            "the Day 0 and Day 1 labels are drawn in the bar: {ink_in_bar} px"
        );
    }

    #[test]
    fn each_day_button_is_ringed_by_a_hairline_of_its_ink() {
        use crate::render::RenderCtx;
        use crate::style::{Style, VisualState, WidgetStyle};
        use crate::test_buffer::TestBuffer;
        use embedded_graphics_core::pixelcolor::RgbColor;

        let ink = Rgb565::new(31, 0, 0);
        let mut widget = YrWeatherWidget::new();
        widget.day_buttons = true;
        widget.button_color = Some(ink);
        let area = Rect::new(0, 0, 140, 90);
        let style = WidgetStyle::new(Style::label());
        let resolved = style.resolve(VisualState::Normal);
        let inner = crate::Block::styled(resolved).inner(area);
        let buttons = day_button_rects(inner, resolved.font, 1.0);
        let mut buffer = TestBuffer::new(area.w, area.h);
        let mut ctx = RenderCtx::new(&mut buffer, area);
        widget.render(&mut ctx, area, style, VisualState::Normal).unwrap();

        // Day 0 is the default selection, so it wears red; Day 1 keeps the button's ink.
        for (button, expected) in [
            (buttons.0, Rgb565::RED),
            (buttons.1, ink),
        ] {
            for (x, y) in [
                (button.x, button.y),
                (button.right() - 1, button.y),
                (button.x, button.bottom() - 1),
                (button.right() - 1, button.bottom() - 1),
            ] {
                assert_eq!(
                    buffer.pixel_at(x, y),
                    Some(expected),
                    "the button's corner at {x},{y} is outlined in its ink"
                );
            }
            // One pixel, not a filled button: a pixel in from both edges the ink stops, so the
            // label still has the bar to sit in.
            assert_ne!(
                buffer.pixel_at(button.x + 1, button.y + 1),
                Some(expected),
                "the outline is a hairline"
            );
        }
    }

    #[test]
    fn the_selected_day_button_wears_red() {
        use crate::render::RenderCtx;
        use crate::style::{Style, VisualState, WidgetStyle};
        use crate::test_buffer::TestBuffer;
        use embedded_graphics_core::pixelcolor::RgbColor;

        let ink = Rgb565::new(0, 63, 0);
        let mut widget = YrWeatherWidget::new();
        widget.day_buttons = true;
        widget.button_color = Some(ink);
        let area = Rect::new(0, 0, 140, 90);
        let style = WidgetStyle::new(Style::label());
        let resolved = style.resolve(VisualState::Normal);
        let inner = crate::Block::styled(resolved).inner(area);
        let (day0, day1) = day_button_rects(inner, resolved.font, 1.0);

        // Day 0 is red by default, and selecting Day 1 moves the red to Day 1.
        let mut buffer = TestBuffer::new(area.w, area.h);
        widget.render(&mut RenderCtx::new(&mut buffer, area), area, style, VisualState::Normal).unwrap();
        assert_eq!(buffer.pixel_at(day0.x, day0.y), Some(Rgb565::RED), "Day 0 starts red");
        assert_eq!(buffer.pixel_at(day1.x, day1.y), Some(ink), "Day 1 starts in the button's ink");

        widget.show_day(WeatherDay::Tomorrow);
        let mut buffer = TestBuffer::new(area.w, area.h);
        widget.render(&mut RenderCtx::new(&mut buffer, area), area, style, VisualState::Normal).unwrap();
        assert_eq!(buffer.pixel_at(day0.x, day0.y), Some(ink), "Day 0 goes back to the button's ink");
        assert_eq!(buffer.pixel_at(day1.x, day1.y), Some(Rgb565::RED), "Day 1 turns red when selected");
    }

    #[test]
    fn the_touched_button_wears_white_and_the_widget_keeps_its_border() {
        use crate::render::RenderCtx;
        use crate::style::{Border, Style, VisualState, WidgetStyle};
        use crate::test_buffer::TestBuffer;
        use embedded_graphics_core::pixelcolor::RgbColor;

        // The pressed state is the one a finger on the bar puts the widget in; its own face must
        // ignore it -- the pressed style brightens the outline to white -- and the touch has to
        // show on the button instead, as a white ring round the one the finger is on.
        let ink = Rgb565::new(0, 63, 0);
        let border = Rgb565::new(0, 0, 31);
        let mut widget = YrWeatherWidget::new();
        widget.day_buttons = true;
        widget.button_color = Some(ink);
        widget.set_touched_day(Some(WeatherDay::Tomorrow));
        let area = Rect::new(0, 0, 140, 90);
        let mut style = Style::label();
        style.border = Border::one(border);
        let style = WidgetStyle::new(style);
        let resolved = style.resolve(VisualState::Normal);
        let inner = crate::Block::styled(resolved).inner(area);
        let (day0, day1) = day_button_rects(inner, resolved.font, 1.0);
        let mut buffer = TestBuffer::new(area.w, area.h);
        let mut ctx = RenderCtx::new(&mut buffer, area);
        widget
            .render(&mut ctx, area, style, VisualState::Pressed)
            .unwrap();

        assert_eq!(
            buffer.pixel_at(0, 45),
            Some(border),
            "the widget's border is the design's, pressed or not"
        );
        assert_eq!(
            buffer.pixel_at(day0.x, day0.y),
            Some(Rgb565::RED),
            "the button the finger is not on keeps its red outline (Day 0 is selected)"
        );
        assert_eq!(
            buffer.pixel_at(day1.x, day1.y),
            Some(Rgb565::WHITE),
            "the button the finger is on wears a white one"
        );
    }

    #[test]
    fn the_scaled_button_labels_stand_in_a_taller_bar() {
        use crate::render::RenderCtx;
        use crate::style::{Style, VisualState, WidgetStyle};
        use crate::test_buffer::TestBuffer;
        use embedded_graphics_core::pixelcolor::RgbColor;

        // The same cell the 1x bar test uses, with the labels magnified 2x: the bar grows with
        // them, so the rows it newly covers -- the strip between the two bars' tops -- carry
        // label ink the 1x bar never drew. The card is inset above the taller bar, so nothing
        // else can put ink there.
        let mut widget = YrWeatherWidget::new();
        widget.forecast = WeatherForecast {
            today: sample_day(true, 21.5),
            tomorrow: sample_day(true, 19.0),
            fetched: true,
        };
        widget.day_buttons = true;
        widget.day_button_scale = 2.0;
        let area = Rect::new(0, 0, 140, 90);
        let style = WidgetStyle::new(Style::label());
        let resolved = style.resolve(VisualState::Normal);
        let inner = crate::Block::styled(resolved).inner(area);
        let font = resolved.font;
        let (_, tall) = day_button_rects(inner, font, 2.0);
        let (_, native) = day_button_rects(inner, font, 1.0);
        let mut buffer = TestBuffer::new(area.w, area.h);
        let mut ctx = RenderCtx::new(&mut buffer, area);
        widget
            .render(&mut ctx, area, WidgetStyle::new(Style::label()), VisualState::Normal)
            .unwrap();

        // The strip is read inside the 2x bar's ring and beside its outer columns, so what is
        // counted there is the magnified labels and not the buttons' own hairline.
        let mut ink_in_the_new_strip = 0;
        for y in (tall.y + 1)..native.y {
            for x in 1..(area.w as i32 - 1) {
                if buffer.pixel_at(x, y) == Some(Rgb565::WHITE) {
                    ink_in_the_new_strip += 1;
                }
            }
        }
        assert!(
            ink_in_the_new_strip > 0,
            "the 2x labels reach into the strip the 1x bar leaves to the card: {ink_in_the_new_strip} px"
        );
    }

    #[test]
    fn a_magnified_line_steps_by_the_scaled_advance() {
        use crate::render::RenderCtx;
        use crate::test_buffer::TestBuffer;
        use embedded_graphics_core::pixelcolor::RgbColor;

        // The box the canvas gives a magnified line is `chars * advance * scale` wide. A pen that
        // multiplied the scale a second time stepped two characters `advance * 4` apart at 2x, so
        // everything after the first glyph ran out of that box and was cut.
        let colour = Rgb565::new(31, 0, 0);
        let font = crate::font::FontId::Tiny3x5;
        let area = Rect::new(0, 0, 120, 20);
        let mut buffer = TestBuffer::new(area.w, area.h);
        let mut ctx = RenderCtx::new(&mut buffer, area);
        draw_scaled_text_in(&mut ctx, area, "00", font, colour, 2.0).unwrap();

        let mut max_x = -1;
        for y in 0..area.h as i32 {
            for x in 0..area.w as i32 {
                if buffer.pixel_at(x, y) == Some(colour) {
                    max_x = max_x.max(x);
                }
            }
        }
        // Two three-pixel-wide glyphs stepping by Tiny3x5's advance of 4 at 2x: the last ink column
        // is `(4 + 3) * 2 - 1 = 13`, inside the 16-pixel box the caller reserved for them.
        assert_eq!(max_x, 13, "the second glyph starts one scaled advance after the first");
    }

    #[test]
    fn symbol_bases_map_to_the_icon_families() {
        assert_eq!(Sky::from_base("clearsky"), Sky::Clear);
        assert_eq!(Sky::from_base("fair"), Sky::Fair);
        assert_eq!(Sky::from_base("partlycloudy"), Sky::PartlyCloudy);
        assert_eq!(Sky::from_base("cloudy"), Sky::Cloudy);
        assert_eq!(Sky::from_base("fog"), Sky::Fog);
        assert_eq!(Sky::from_base("heavyrain"), Sky::Rain);
        assert_eq!(Sky::from_base("rainshowers"), Sky::Rain);
        assert_eq!(Sky::from_base("snowshowers"), Sky::Sleet);
        assert_eq!(Sky::from_base("sleet"), Sky::Sleet);
        assert_eq!(Sky::from_base("heavythunder"), Sky::Thunder);
    }

    #[test]
    fn the_card_fills_the_cell_instead_of_hugging_the_top_left() {
        use crate::render::RenderCtx;
        use crate::style::{Border, Style, VisualState, WidgetStyle};
        use crate::test_buffer::TestBuffer;
        use embedded_graphics_core::pixelcolor::RgbColor;

        let mut widget = YrWeatherWidget::new();
        widget.forecast = WeatherForecast {
            today: sample_day(true, 21.5),
            tomorrow: sample_day(true, 19.0),
            fetched: true,
        };
        let mut style = Style::label();
        style.border = Border {
            color: Rgb565::new(0, 5, 31),
            width: 2,
        };
        style.corner_radius = 4;
        let area = Rect::new(0, 0, 140, 274);
        let mut buffer = TestBuffer::new(area.w, area.h);
        let mut ctx = RenderCtx::new(&mut buffer, area);
        widget
            .render(&mut ctx, area, WidgetStyle::new(style), VisualState::Normal)
            .unwrap();

        let mut count = 0;
        let mut min_x = i32::MAX;
        let mut max_x = i32::MIN;
        let mut max_y = i32::MIN;
        for y in 0..area.h as i32 {
            for x in 0..area.w as i32 {
                if buffer.pixel_at(x, y) == Some(Rgb565::WHITE) {
                    count += 1;
                    min_x = min_x.min(x);
                    max_x = max_x.max(x);
                    max_y = max_y.max(y);
                }
            }
        }
        assert!(
            count > 50,
            "the card drew something: count={count} x={min_x}..{max_x} max_y={max_y}"
        );
        assert!(
            min_x < 45 && max_x > 95,
            "the icon and rows span the width: x={min_x}..{max_x}"
        );
        assert!(
            max_y > 150,
            "the readings reach the lower part of the cell: max_y={max_y}"
        );
    }

    #[test]
    fn placed_fields_draw_at_their_positions_in_their_own_colours() {
        use crate::render::RenderCtx;
        use crate::style::{Style, VisualState, WidgetStyle};
        use crate::test_buffer::TestBuffer;
        let red_colour = Rgb565::new(31, 0, 0);
        let green_colour = Rgb565::new(0, 63, 0);

        let mut widget = YrWeatherWidget::new();
        widget.forecast = WeatherForecast {
            today: sample_day(true, 21.5),
            tomorrow: sample_day(true, 19.0),
            fetched: true,
        };
        widget.set_fields(&[
            WeatherField::new(WeatherFieldKind::Humidity, 10, 20, 20, red_colour),
            WeatherField::new(WeatherFieldKind::Temperature, 70, 20, 20, green_colour),
        ]);
        let area = Rect::new(0, 0, 140, 140);
        let mut buffer = TestBuffer::new(area.w, area.h);
        let mut ctx = RenderCtx::new(&mut buffer, area);
        widget
            .render(&mut ctx, area, WidgetStyle::new(Style::label()), VisualState::Normal)
            .unwrap();

        let mut red = (0usize, i32::MAX, i32::MIN);
        let mut lime = (0usize, i32::MAX, i32::MIN);
        for y in 0..area.h as i32 {
            for x in 0..area.w as i32 {
                match buffer.pixel_at(x, y) {
                    Some(colour) if colour == red_colour => {
                        red.0 += 1;
                        red.1 = red.1.min(x);
                        red.2 = red.2.max(x);
                    }
                    Some(colour) if colour == green_colour => {
                        lime.0 += 1;
                        lime.1 = lime.1.min(x);
                        lime.2 = lime.2.max(x);
                    }
                    _ => {}
                }
            }
        }
        assert!(red.0 > 5, "the first field drew in its own colour");
        assert!(
            red.1 >= 10 && red.2 < 70,
            "the first field is near the left where it was placed: {:?}",
            red
        );
        assert!(lime.0 > 5, "the second field drew in its own colour");
        assert!(
            lime.1 >= 70 && lime.2 < 130,
            "the second field is to the right: {:?}",
            lime
        );
    }

    #[test]
    fn a_fields_text_scale_magnifies_its_value() {
        use crate::render::RenderCtx;
        use crate::style::{Style, VisualState, WidgetStyle};
        use crate::test_buffer::TestBuffer;

        let colour = Rgb565::new(31, 0, 0);
        let render = |scale: f32| {
            let mut widget = YrWeatherWidget::new();
            widget.forecast = WeatherForecast {
                today: sample_day(true, 21.5),
                tomorrow: sample_day(true, 19.0),
                fetched: true,
            };
            widget.set_fields(&[
                WeatherField::new(WeatherFieldKind::Humidity, 5, 5, 14, colour)
                    .with_text_scale(scale),
            ]);
            let area = Rect::new(0, 0, 120, 120);
            let mut buffer = TestBuffer::new(area.w, area.h);
            let mut ctx = RenderCtx::new(&mut buffer, area);
            widget
                .render(&mut ctx, area, WidgetStyle::new(Style::label()), VisualState::Normal)
                .unwrap();
            let mut count = 0usize;
            let mut max_y = 0i32;
            for y in 0..area.h as i32 {
                for x in 0..area.w as i32 {
                    if buffer.pixel_at(x, y) == Some(colour) {
                        count += 1;
                        max_y = max_y.max(y);
                    }
                }
            }
            (count, max_y)
        };
        let (small, small_y) = render(1.0);
        let (large, large_y) = render(2.0);
        assert!(large > small, "the magnified value has more ink: {small} -> {large}");
        assert!(large_y > small_y, "and reaches lower: {small_y} -> {large_y}");
    }

    #[test]
    fn a_fields_orientation_moves_its_value_around_the_icon() {
        use crate::render::RenderCtx;
        use crate::style::{Style, VisualState, WidgetStyle};
        use crate::test_buffer::TestBuffer;

        let colour = Rgb565::new(31, 0, 0);
        // Renders the same item at (40, 40) size 14 with each orientation and returns the bounding
        // box of its ink: the icon square spans 40..54 on both axes, so each orientation pushes the
        // box past the icon's edge on exactly the side it names.
        let render = |orientation: WeatherFieldOrientation| {
            let mut widget = YrWeatherWidget::new();
            widget.forecast = WeatherForecast {
                today: sample_day(true, 21.5),
                tomorrow: sample_day(true, 19.0),
                fetched: true,
            };
            widget.set_fields(&[
                WeatherField::new(WeatherFieldKind::Humidity, 40, 40, 14, colour)
                    .with_orientation(orientation),
            ]);
            let area = Rect::new(0, 0, 120, 120);
            let mut buffer = TestBuffer::new(area.w, area.h);
            let mut ctx = RenderCtx::new(&mut buffer, area);
            widget
                .render(&mut ctx, area, WidgetStyle::new(Style::label()), VisualState::Normal)
                .unwrap();
            let mut bounds = (i32::MAX, i32::MAX, i32::MIN, i32::MIN);
            for y in 0..area.h as i32 {
                for x in 0..area.w as i32 {
                    if buffer.pixel_at(x, y) == Some(colour) {
                        bounds.0 = bounds.0.min(x);
                        bounds.1 = bounds.1.min(y);
                        bounds.2 = bounds.2.max(x);
                        bounds.3 = bounds.3.max(y);
                    }
                }
            }
            bounds
        };
        let (min_x, min_y, max_x, max_y) = render(WeatherFieldOrientation::Bottom);
        assert!(
            min_y >= 40 && max_y > 54,
            "the default value hangs below the icon: {min_x},{min_y}..{max_x},{max_y}"
        );
        let (_, top_y, _, _) = render(WeatherFieldOrientation::Top);
        assert!(top_y < 40, "top reads above the icon: {top_y}");
        let (left_x, _, _, _) = render(WeatherFieldOrientation::Left);
        assert!(left_x < 40, "left reads to the icon's left: {left_x}");
        let (_, _, right_x, _) = render(WeatherFieldOrientation::Right);
        assert!(right_x > 54, "right reads past the icon's right edge: {right_x}");
    }

    #[test]
    fn the_prelude_reaches_the_orientation_generated_firmware_names() {
        // Generated firmware says `use embedded_gui::prelude::*;` and then builds the widget with
        // unqualified names, so the enum must be reachable through the prelude and not just the
        // crate root -- otherwise a design with an oriented field generates code that does not
        // compile on the board.
        use crate::prelude::*;
        let field = WeatherField::new(WeatherFieldKind::Wind, 0, 0, 14, Rgb565::new(0, 0, 0))
            .with_orientation(WeatherFieldOrientation::Right);
        assert_eq!(field.orientation, WeatherFieldOrientation::Right);
    }
}
