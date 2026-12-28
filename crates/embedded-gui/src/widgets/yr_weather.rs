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

use embedded_graphics_core::pixelcolor::Rgb565;
use heapless::String;

use crate::{
    block::Block,
    geometry::Rect,
    render::{count_lines, Compositor, RenderCtx, TextAlign, TextStyle, TextWrap, VerticalAlign},
    style::{VisualState, WidgetStyle},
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
        }
    }

    /// Sets the value's text magnification, clamped to the same range the designer offers.
    pub fn with_text_scale(mut self, scale: f32) -> Self {
        self.text_scale = scale.clamp(0.5, 4.0);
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
/// There is nothing to configure beyond the forecast itself -- the location lives in the design's
/// KDL and the fetch happens outside the widget -- so this is a wrapper around the [`WeatherForecast`]
/// with a card face drawn in its own cell.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct YrWeatherWidget {
    /// The forecast the widget shows; empty until the first fetch lands.
    pub forecast: WeatherForecast,
    fields: [WeatherField; WEATHER_FIELDS_MAX],
    field_count: u8,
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

impl YrWeatherWidget {
    /// A widget with no forecast yet.
    pub const fn new() -> Self {
        Self {
            forecast: WeatherForecast::empty(),
            fields: [WeatherField::EMPTY; WEATHER_FIELDS_MAX],
            field_count: 0,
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
        let resolved = style.resolve(state);
        Block::styled(resolved).render(rect, ctx)?;
        let inner = Block::styled(resolved).inner(rect);
        if inner.is_empty() {
            return Ok(());
        }
        if self.field_count > 0 {
            return self.render_fields(ctx, rect, resolved.font);
        }
        self.render_card(ctx, inner, resolved.font, resolved.text)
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
                    let sky = if self.forecast.fetched && self.forecast.today.valid {
                        self.forecast.today.sky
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
            let value = field_value(field.kind, &self.forecast);
            let width = (rect.right() - x).max(0) as u32;
            if width > 0 {
                let scale = field.text_scale.clamp(0.5, 4.0);
                if (scale - 1.0).abs() < 0.001 {
                    ctx.draw_text_in(
                        Rect::new(x, y + s + 2, width, line_h as u32),
                        value.as_str(),
                        TextStyle::new(color)
                            .with_font(font)
                            .with_vertical_align(VerticalAlign::Top)
                            .with_wrap(TextWrap::None),
                    )?;
                } else {
                    let height = (line_h as f32 * scale + 1.0) as u32;
                    draw_scaled_text_in(
                        ctx,
                        Rect::new(x, y + s + 2, width, height.max(1)),
                        value.as_str(),
                        font,
                        color,
                        scale,
                    )?;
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
        let day = &self.forecast.today;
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
            "Wind {:.1} km/h {}",
            day.wind_speed_ms * 3.6,
            cardinal(day.wind_from_deg)
        );
        row!("Rain {:.1} mm", day.precipitation_mm);
        row!("Humidity {} %", day.humidity_pct);
        row!("Pressure {:.0} hPa", day.pressure_hpa);
        row!("Sunrise {}", sunrise.as_str());
        row!("Sunset {}", sunset.as_str());
        row!(
            "Today {:.0}-{:.0}C {:.1}mm",
            day.temp_min_c,
            day.temp_max_c,
            day.rain24h_mm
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
        pen += font.advance() as f32 * scale;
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
fn field_value(kind: WeatherFieldKind, forecast: &WeatherForecast) -> String<48> {
    let fetched = forecast.fetched && forecast.today.valid;
    let day = &forecast.today;
    let mut text: String<48> = String::new();
    match kind {
        WeatherFieldKind::Condition => {
            let _ = write!(&mut text, "{}", if fetched { day.condition } else { "--" });
        }
        WeatherFieldKind::Precipitation => {
            if fetched {
                let _ = write!(&mut text, "{:.1} mm", day.precipitation_mm);
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::Wind => {
            if fetched {
                let _ = write!(
                    &mut text,
                    "{:.1} km/h {}",
                    day.wind_speed_ms * 3.6,
                    cardinal(day.wind_from_deg)
                );
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::Temperature => {
            if fetched {
                let _ = write!(&mut text, "{:.1} C", day.air_temperature_c);
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::FeelsLike => {
            if fetched {
                let _ = write!(&mut text, "{:.1} C", day.feels_like_c);
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::Humidity => {
            if fetched {
                let _ = write!(&mut text, "{} %", day.humidity_pct);
            } else {
                let _ = write!(&mut text, "--");
            }
        }
        WeatherFieldKind::Pressure => {
            if fetched {
                let _ = write!(&mut text, "{:.0} hPa", day.pressure_hpa);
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
}
