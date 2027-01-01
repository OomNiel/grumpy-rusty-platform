use crate::ast::*;
use core::fmt::Write as _;

/// Serializes a `ScreenDef` back into clean, formatted KDL markup.
pub fn serialize_kdl_screen(screen: &ScreenDef) -> String {
    let mut out = String::new();
    let theme_attr = match &screen.theme {
        Some(t) => format!(" theme=\"{}\"", t),
        None => String::new(),
    };
    let transition_attr = screen
        .transition
        .as_ref()
        .map(|transition| {
            format!(
                " transition=\"{}\" transition_duration={} transition_easing=\"{}\" transition_origin=\"{}\"",
                transition.preset,
                transition.duration_ms,
                transition.easing,
                transition.origin
            )
        })
        .unwrap_or_default();
    let _ = writeln!(
        &mut out,
        "screen id=\"{}\" width={} height={}{}{} {{",
        screen.id, screen.width, screen.height, theme_attr, transition_attr
    );

    for font in &screen.fonts {
        let chars_attr = if font.chars.is_empty() {
            String::new()
        } else {
            format!(" chars=\"{}\"", font.chars)
        };
        let _ = writeln!(
            &mut out,
            "    font id=\"{}\" src=\"{}\"{}",
            font.name, font.source, chars_attr
        );
    }

    let cols_str: Vec<String> = screen
        .grid
        .cols
        .iter()
        .map(|t| match t {
            GridTrackDef::Px(px) => format!("{}px", px),
            GridTrackDef::Fr(fr) => format!("{}fr", fr),
            GridTrackDef::Auto => "auto".to_string(),
        })
        .collect();

    let rows_str: Vec<String> = screen
        .grid
        .rows
        .iter()
        .map(|t| match t {
            GridTrackDef::Px(px) => format!("{}px", px),
            GridTrackDef::Fr(fr) => format!("{}fr", fr),
            GridTrackDef::Auto => "auto".to_string(),
        })
        .collect();

    let grid_id_attr = match &screen.grid.id {
        Some(id) => format!(" id=\"{}\"", id),
        None => String::new(),
    };

    let _ = writeln!(
        &mut out,
        "    grid{} cols=\"{}\" rows=\"{}\" gap={} padding={} {{",
        grid_id_attr,
        cols_str.join(" "),
        rows_str.join(" "),
        screen.grid.gap,
        screen.grid.padding
    );

    for (p, w) in &screen.grid.children {
        let span_attrs = {
            let mut s = String::new();
            if p.col_span > 1 {
                let _ = write!(&mut s, " col_span={}", p.col_span);
            }
            if p.row_span > 1 {
                let _ = write!(&mut s, " row_span={}", p.row_span);
            }
            if let Some(animation) = &p.animation {
                let _ = write!(
                    &mut s,
                    " animation=\"{}\" animation_trigger=\"{}\" animation_duration={} animation_delay={} animation_easing=\"{}\" animation_repeat={}",
                    animation.preset,
                    animation.trigger,
                    animation.duration_ms,
                    animation.delay_ms,
                    animation.easing,
                    animation.repeat
                );
            }
            s
        };

        match w {
            WidgetDef::Label {
                id,
                text,
                style,
                font,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let font_attr = font
                    .as_ref()
                    .map(|s| format!(" font=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        label{} text=\"{}\"{}{}{} col={} row={}",
                    id_attr, text, style_attr, font_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::TextLines {
                id,
                lines,
                gap,
                style,
                font,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let font_attr = font
                    .as_ref()
                    .map(|s| format!(" font=\"{}\"", s))
                    .unwrap_or_default();
                let gap_attr = if *gap == 0 {
                    String::new()
                } else {
                    format!(" gap={}", gap)
                };
                if lines.is_empty() {
                    let _ = writeln!(
                        &mut out,
                        "        text_lines{}{}{}{} col={} row={}",
                        id_attr, style_attr, font_attr, gap_attr, p.col, p.row
                    );
                } else {
                    let _ = writeln!(
                        &mut out,
                        "        text_lines{}{}{}{} col={} row={} {{",
                        id_attr, style_attr, font_attr, gap_attr, p.col, p.row
                    );
                    for line in lines {
                        let _ = writeln!(&mut out, "            line \"{}\"", line);
                    }
                    let _ = writeln!(&mut out, "        }}");
                }
            }
            WidgetDef::Button {
                id,
                text,
                on_click,
                style,
                bg,
                fg,
                text_color,
                pressed_bg,
                pressed_fg,
                pressed_text,
                disabled_bg,
                disabled_fg,
                disabled_text,
                focused_bg,
                focused_fg,
                focused_text,
                border_color,
                corner_radius,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let click_attr = on_click
                    .as_ref()
                    .map(|s| format!(" on_click=\"{}\"", s))
                    .unwrap_or_default();
                let mut extra_props = String::new();
                if let Some(c) = bg {
                    extra_props.push_str(&format!(" bg=\"{}\"", c));
                }
                if let Some(c) = fg {
                    extra_props.push_str(&format!(" fg=\"{}\"", c));
                }
                if let Some(c) = text_color {
                    extra_props.push_str(&format!(" text_color=\"{}\"", c));
                }
                if let Some(c) = pressed_bg {
                    extra_props.push_str(&format!(" pressed_bg=\"{}\"", c));
                }
                if let Some(c) = pressed_fg {
                    extra_props.push_str(&format!(" pressed_fg=\"{}\"", c));
                }
                if let Some(c) = pressed_text {
                    extra_props.push_str(&format!(" pressed_text=\"{}\"", c));
                }
                if let Some(c) = disabled_bg {
                    extra_props.push_str(&format!(" disabled_bg=\"{}\"", c));
                }
                if let Some(c) = disabled_fg {
                    extra_props.push_str(&format!(" disabled_fg=\"{}\"", c));
                }
                if let Some(c) = disabled_text {
                    extra_props.push_str(&format!(" disabled_text=\"{}\"", c));
                }
                if let Some(c) = focused_bg {
                    extra_props.push_str(&format!(" focused_bg=\"{}\"", c));
                }
                if let Some(c) = focused_fg {
                    extra_props.push_str(&format!(" focused_fg=\"{}\"", c));
                }
                if let Some(c) = focused_text {
                    extra_props.push_str(&format!(" focused_text=\"{}\"", c));
                }
                if let Some(c) = border_color {
                    extra_props.push_str(&format!(" border_color=\"{}\"", c));
                }
                if let Some(r) = corner_radius {
                    extra_props.push_str(&format!(" corner_radius={}", r));
                }
                let _ = writeln!(
                    &mut out,
                    "        button{} text=\"{}\"{}{}{}{} col={} row={}",
                    id_attr, text, style_attr, click_attr, extra_props, span_attrs, p.col, p.row
                );
            }
            WidgetDef::Toggle {
                id,
                label,
                checked,
                off_color,
                track_border,
                track_border_width,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let off_attr = off_color
                    .as_ref()
                    .map(|s| format!(" off_color=\"{}\"", s))
                    .unwrap_or_default();
                let track_attr = track_border
                    .as_ref()
                    .map(|s| format!(" track_border=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        toggle{} label=\"{}\" checked={} track_border_width={}{}{}{}{} col={} row={}",
                    id_attr,
                    label,
                    checked,
                    track_border_width,
                    off_attr,
                    track_attr,
                    style_attr,
                    span_attrs,
                    p.col,
                    p.row
                );
            }
            WidgetDef::Checkbox {
                id,
                label,
                checked,
                box_width,
                box_height,
                label_position,
                box_color,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let box_color_attr = box_color
                    .as_ref()
                    .map(|s| format!(" box_color=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        checkbox{} label=\"{}\" checked={} box_width={} box_height={} label_position=\"{}\"{}{}{} col={} row={}",
                    id_attr,
                    label,
                    checked,
                    box_width,
                    box_height,
                    label_position,
                    box_color_attr,
                    style_attr,
                    span_attrs,
                    p.col,
                    p.row
                );
            }
            WidgetDef::Keypad {
                id,
                mode,
                shift,
                text_color,
                key_color,
                legend_color,
                pressed_key_color,
                accent_color,
                entry_face,
                entry_border,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let colour = |value: &Option<String>, name: &str| {
                    value
                        .as_ref()
                        .map(|c| format!(" {}=\"{}\"", name, c))
                        .unwrap_or_default()
                };
                let _ = writeln!(
                    &mut out,
                    "        keypad{} mode=\"{}\" shift={}{}{}{}{}{}{}{}{}{} col={} row={}",
                    id_attr,
                    mode,
                    shift,
                    colour(text_color, "text_color"),
                    colour(key_color, "key_color"),
                    colour(legend_color, "legend_color"),
                    colour(pressed_key_color, "pressed_key_color"),
                    colour(accent_color, "accent_color"),
                    colour(entry_face, "entry_face"),
                    colour(entry_border, "entry_border"),
                    style_attr,
                    "",
                    p.col,
                    p.row
                );
            }
            WidgetDef::Clock {
                id,
                hour,
                minute,
                second,
                year,
                month,
                day,
                hour_color,
                minute_color,
                second_color,
                hour_width,
                minute_width,
                second_width,
                hour_tick_color,
                minute_tick_color,
                label_color,
                label_scale,
                label_inset,
                show_labels,
                date_font,
                date_color,
                weekday_scale,
                month_scale,
                day_scale,
                date_offset,
                show_weekday,
                show_month,
                show_date,
                date_box_fill,
                date_box_border,
                date_box_border_width,
                date_box_radius,
                date_box_opacity,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let colour = |value: &Option<String>, name: &str| {
                    value
                        .as_ref()
                        .map(|c| format!(" {}=\"{}\"", name, c))
                        .unwrap_or_default()
                };
                let _ = writeln!(
                    &mut out,
                    "        clock{} hour={} minute={} second={} year={} month={} day={}{}{}{}{}{}{} hour_width={} minute_width={} second_width={} label_scale={} label_inset={:.1} show_labels={}{}{} weekday_scale={} month_scale={} day_scale={} date_offset={} show_weekday={} show_month={} show_date={}{}{} date_box_border_width={} date_box_radius={} date_box_opacity={}{} col={} row={}",
                    id_attr,
                    hour,
                    minute,
                    second,
                    year,
                    month,
                    day,
                    colour(hour_color, "hour_color"),
                    colour(minute_color, "minute_color"),
                    colour(second_color, "second_color"),
                    colour(hour_tick_color, "hour_tick_color"),
                    colour(minute_tick_color, "minute_tick_color"),
                    colour(label_color, "label_color"),
                    hour_width,
                    minute_width,
                    second_width,
                    label_scale,
                    label_inset,
                    show_labels,
                    colour(date_font, "date_font"),
                    colour(date_color, "date_color"),
                    weekday_scale,
                    month_scale,
                    day_scale,
                    date_offset,
                    show_weekday,
                    show_month,
                    show_date,
                    colour(date_box_fill, "date_box_fill"),
                    colour(date_box_border, "date_box_border"),
                    date_box_border_width,
                    date_box_radius,
                    date_box_opacity,
                    style_attr,
                    p.col,
                    p.row
                );
            }
            WidgetDef::YrWeather {
                id,
                lat,
                lon,
                alt,
                fields,
                day_buttons,
                button_font,
                button_color,
                button_scale,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                // The button bar rides only when it is placed, and its face, ink and size only
                // when the design gave them their own -- a widget that kept every default
                // re-serializes exactly as it always did.
                let buttons_attr = if *day_buttons {
                    let font_attr = button_font
                        .as_ref()
                        .map(|f| format!(" button_font=\"{}\"", f))
                        .unwrap_or_default();
                    let colour_attr = button_color
                        .as_ref()
                        .map(|c| format!(" button_color=\"{}\"", c))
                        .unwrap_or_default();
                    let scale_attr = if (*button_scale - 1.0).abs() > 0.0001 {
                        format!(" button_scale={}", button_scale)
                    } else {
                        String::new()
                    };
                    format!(" day_buttons=true{font_attr}{colour_attr}{scale_attr}")
                } else {
                    String::new()
                };
                let fields_attr = if fields.is_empty() {
                    String::new()
                } else {
                    let items = fields
                        .iter()
                        .map(|f| {
                            // Scale and orientation ride as trailing parts, emitted only when not
                            // their defaults, so a design with every value at native size under its
                            // icon re-serializes exactly as it always did. An orientation without a
                            // custom scale keeps a `1` placeholder so the parts line up.
                            let scale = if (f.text_scale - 1.0).abs() > 0.0001 {
                                format!(",{}", f.text_scale)
                            } else if f.orientation != WeatherFieldOrientation::Bottom {
                                ",1".to_string()
                            } else {
                                String::new()
                            };
                            let orientation = match f.orientation {
                                WeatherFieldOrientation::Bottom => String::new(),
                                WeatherFieldOrientation::Top => ",top".to_string(),
                                WeatherFieldOrientation::Left => ",left".to_string(),
                                WeatherFieldOrientation::Right => ",right".to_string(),
                            };
                            format!(
                                "{}:{},{},{},{}{}{}",
                                f.field, f.x, f.y, f.size, f.color, scale, orientation
                            )
                        })
                        .collect::<Vec<_>>()
                        .join(";");
                    format!(" fields=\"{}\"", items)
                };
                let _ = writeln!(
                    &mut out,
                    "        yr_weather{} lat={} lon={} alt={}{}{}{} col={} row={}",
                    id_attr,
                    lat,
                    lon,
                    alt,
                    fields_attr,
                    buttons_attr,
                    style_attr,
                    p.col,
                    p.row
                );
            }
            WidgetDef::Slider {
                id,
                min,
                max,
                value,
                style,
                knob_width,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let knob_attr = knob_width
                    .map(|w| format!(" knob_width={}", w))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        slider{} min={} max={} value={}{}{}{} col={} row={}",
                    id_attr, min, max, value, knob_attr, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::Dropdown {
                id,
                options,
                selected,
                style,
                align,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let align_attr = align
                    .as_ref()
                    .map(|a| format!(" align=\"{}\"", a))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        dropdown{} selected={}{}{}{} col={} row={} {{",
                    id_attr, selected, align_attr, style_attr, span_attrs, p.col, p.row
                );
                for opt in options {
                    let _ = writeln!(&mut out, "            option \"{}\"", opt);
                }
                let _ = writeln!(&mut out, "        }}");
            }
            WidgetDef::Roller {
                id,
                options,
                selected,
                selection,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        roller{} selected={} selection=\"{}\"{}{} col={} row={} {{",
                    id_attr, selected, selection, style_attr, span_attrs, p.col, p.row
                );
                for opt in options {
                    let _ = writeln!(&mut out, "            option \"{}\"", opt);
                }
                let _ = writeln!(&mut out, "        }}");
            }
            WidgetDef::Scale {
                id,
                mode,
                min,
                max,
                value,
                major_ticks,
                minor_ticks,
                start_angle,
                end_angle,
                show_labels,
                show_needle,
                tick_color,
                needle_color,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let tick_attr = tick_color
                    .as_ref()
                    .map(|s| format!(" tick_color=\"{}\"", s))
                    .unwrap_or_default();
                let needle_attr = needle_color
                    .as_ref()
                    .map(|s| format!(" needle_color=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                // The sweep and the two switches are always written: they have parser defaults,
                // and a round trip through this file must not depend on the parser's memory.
                let _ = writeln!(
                    &mut out,
                    "        scale{} mode=\"{}\" min={:.1} max={:.1} value={:.1} major_ticks={} minor_ticks={} start_angle={} end_angle={} show_labels={} show_needle={}{}{}{}{} col={} row={}",
                    id_attr,
                    mode,
                    min,
                    max,
                    value,
                    major_ticks,
                    minor_ticks,
                    start_angle,
                    end_angle,
                    show_labels,
                    show_needle,
                    tick_attr,
                    needle_attr,
                    style_attr,
                    span_attrs,
                    p.col,
                    p.row
                );
            }
            WidgetDef::Spinbox {
                id,
                min,
                max,
                value,
                digits,
                decimals,
                accent_color,
                chevron_color,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let accent_attr = accent_color
                    .as_ref()
                    .map(|s| format!(" accent_color=\"{}\"", s))
                    .unwrap_or_default();
                let chevron_attr = chevron_color
                    .as_ref()
                    .map(|s| format!(" chevron_color=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        spinbox{} min={} max={} value={} digits={} decimals={}{}{}{}{} col={} row={}",
                    id_attr,
                    min,
                    max,
                    value,
                    digits,
                    decimals,
                    accent_attr,
                    chevron_attr,
                    style_attr,
                    span_attrs,
                    p.col,
                    p.row
                );
            }
            WidgetDef::ProgressBar { id, value, style } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        progress{} value={:.2}{}{} col={} row={}",
                    id_attr, value, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::SweepingArc {
                id,
                progress,
                clockwise,
                arc_radius,
                frame_inset,
                corner_radius,
                bg_color,
                arc_color,
                frame_color,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        sweeping_arc{} progress={:.2} clockwise={} arc_radius={} frame_inset={} corner_radius={} bg_color=\"{}\" arc_color=\"{}\" frame_color=\"{}\"{}{} col={} row={}",
                    id_attr,
                    progress,
                    clockwise,
                    arc_radius,
                    frame_inset,
                    corner_radius,
                    bg_color,
                    arc_color,
                    frame_color,
                    style_attr,
                    span_attrs,
                    p.col,
                    p.row
                );
            }
            WidgetDef::BusyWheel { id, phase, style } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        busy_wheel{} phase={:.2}{}{} col={} row={}",
                    id_attr, phase, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::Chart {
                id,
                values,
                min,
                max,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let values_attr = serialize_value_series(values);
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        chart{} values=\"{}\" min={} max={}{}{} col={} row={}",
                    id_attr, values_attr, min, max, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::Plotter {
                id,
                values,
                head,
                min,
                max,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let values_attr = serialize_value_series(values);
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        plotter{} values=\"{}\" head={} min={} max={}{}{} col={} row={}",
                    id_attr, values_attr, head, min, max, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::StatusBar {
                id,
                label,
                time,
                show_clock,
                clock_align,
                show_battery,
                battery_align,
                font_scale,
                label_color,
                clock_color,
                battery_color,
                battery_pin,
                battery_scale,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let colour_attr = |name: &str, value: &Option<String>| match value {
                    Some(value) => format!(" {name}=\"{value}\""),
                    None => String::new(),
                };
                let mut options = String::new();
                if !show_clock {
                    options.push_str(" show_clock=false");
                }
                if clock_align == "right" {
                    options.push_str(" clock_align=\"right\"");
                }
                if !show_battery {
                    options.push_str(" show_battery=false");
                }
                if battery_align == "center" {
                    options.push_str(" battery_align=\"center\"");
                }
                if (font_scale - 1.0).abs() > f32::EPSILON {
                    let _ = write!(options, " font_scale={font_scale}");
                }
                let _ = write!(
                    options,
                    "{}{}{}",
                    colour_attr("label_color", label_color),
                    colour_attr("clock_color", clock_color),
                    colour_attr("battery_color", battery_color),
                );
                if let Some(pin) = battery_pin {
                    let _ = write!(options, " battery_pin={pin}");
                }
                if (battery_scale - 2.0).abs() > f32::EPSILON {
                    let _ = write!(options, " battery_scale={battery_scale}");
                }
                let _ = writeln!(
                    &mut out,
                    "        status_bar{} label=\"{}\" time=\"{}\"{}{}{} col={} row={}",
                    id_attr, label, time, options, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::TimePicker {
                id,
                hour,
                minute,
                is_12h,
                is_pm,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        time_picker{} hour={} minute={} is_12h={} is_pm={}{}{} col={} row={}",
                    id_attr, hour, minute, is_12h, is_pm, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::NumberPicker {
                id,
                min,
                max,
                value,
                unit,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        number_picker{} min={} max={} value={} unit=\"{}\"{}{} col={} row={}",
                    id_attr, min, max, value, unit, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::Dialog {
                id,
                title,
                message,
                dialog_type,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        dialog{} title=\"{}\" message=\"{}\" type=\"{}\"{}{} col={} row={}",
                    id_attr, title, message, dialog_type, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::ContentIndicator {
                id,
                count,
                active,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        content_indicator{} count={} active={}{}{} col={} row={}",
                    id_attr, count, active, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::CrumbsIndicator {
                id,
                count,
                active,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        crumbs{} count={} active={}{}{} col={} row={}",
                    id_attr, count, active, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::Panel { id, style } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        panel{}{}{} col={} row={}",
                    id_attr, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::SdImage {
                id,
                path,
                fit,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        image{} src=\"sd:{}\" fit=\"{}\"{}{} col={} row={}",
                    id_attr, path, fit, style_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::Image {
                id,
                source,
                fit,
                mode,
                tint,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let tint_attr = tint
                    .as_ref()
                    .map(|s| format!(" tint=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        image{} src=\"{}\" fit=\"{}\" mode=\"{}\"{}{} col={} row={}",
                    id_attr, source, fit, mode, tint_attr, style_attr, p.col, p.row
                );
            }
            WidgetDef::Carousel {
                id,
                items,
                selected,
                item_step,
                visible,
                shift,
                mask_top,
                mask_bottom,
                fade,
                indicator,
                pulse,
                style,
                font,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let font_attr = font
                    .as_ref()
                    .map(|s| format!(" font=\"{}\"", s))
                    .unwrap_or_default();
                let mut optional = String::new();
                if *shift != 0 {
                    let _ = write!(&mut optional, " shift={}", shift);
                }
                if *mask_top != 0 {
                    let _ = write!(&mut optional, " mask_top={}", mask_top);
                }
                if *mask_bottom != 0 {
                    let _ = write!(&mut optional, " mask_bottom={}", mask_bottom);
                }
                if !*fade {
                    let _ = write!(&mut optional, " fade=false");
                }
                if *indicator {
                    let _ = write!(&mut optional, " indicator=true pulse={}", pulse);
                }
                let _ = writeln!(
                    &mut out,
                    "        carousel{} selected={} item_step={} visible={}{}{}{}{} col={} row={} {{",
                    id_attr,
                    selected,
                    item_step,
                    visible,
                    optional,
                    style_attr,
                    font_attr,
                    span_attrs,
                    p.col,
                    p.row
                );
                for item in items {
                    let _ = writeln!(&mut out, "            option \"{}\"", item);
                }
                let _ = writeln!(&mut out, "        }}");
            }
            WidgetDef::CompositeIcon {
                id,
                parts,
                scale,
                align,
                tint,
                threshold,
                invert,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let tint_attr = tint
                    .as_ref()
                    .map(|s| format!(" tint=\"{}\"", s))
                    .unwrap_or_default();
                let mut optional = String::new();
                if *threshold != 128 {
                    let _ = write!(&mut optional, " threshold={}", threshold);
                }
                if *invert {
                    let _ = write!(&mut optional, " invert=true");
                }
                let _ = writeln!(
                    &mut out,
                    "        icon{} scale={} align=\"{}\"{}{}{} col={} row={} {{",
                    id_attr, scale, align, tint_attr, optional, span_attrs, p.col, p.row
                );
                for part in parts {
                    let part_tint = part
                        .tint
                        .as_ref()
                        .map(|s| format!(" tint=\"{}\"", s))
                        .unwrap_or_default();
                    let visible = if part.visible {
                        String::new()
                    } else {
                        " visible=false".to_string()
                    };
                    let _ = writeln!(
                        &mut out,
                        "            part src=\"{}\" x={} y={}{}{}",
                        part.source, part.dx, part.dy, visible, part_tint
                    );
                }
                let _ = writeln!(&mut out, "        }}");
            }
            WidgetDef::Mesh3d {
                id,
                source,
                shading,
                color,
                scale,
                roll,
                pitch,
                yaw,
                camera_distance,
                fov,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let color_attr = color
                    .as_ref()
                    .map(|s| format!(" color=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        mesh{} src=\"{}\" shading=\"{}\"{} scale={} roll={} pitch={} yaw={} camera_distance={} fov={}{} col={} row={}",
                    id_attr,
                    source,
                    shading,
                    color_attr,
                    scale,
                    roll,
                    pitch,
                    yaw,
                    camera_distance,
                    fov,
                    span_attrs,
                    p.col,
                    p.row
                );
            }
            WidgetDef::Spacer => {
                let _ = writeln!(
                    &mut out,
                    "        spacer{} col={} row={}",
                    span_attrs, p.col, p.row
                );
            }
            WidgetDef::VectorPath {
                id,
                stroke_width,
                colour,
                verbs,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let colour_attr = colour
                    .as_ref()
                    .map(|s| format!(" colour=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        vector_path{} stroke_width={}{}{} col={} row={} {{",
                    id_attr, stroke_width, colour_attr, span_attrs, p.col, p.row
                );
                for v in verbs {
                    match v {
                        PathVerbDef::MoveTo(x, y) => {
                            let _ = writeln!(&mut out, "            move_to {} {}", x, y);
                        }
                        PathVerbDef::LineTo(x, y) => {
                            let _ = writeln!(&mut out, "            line_to {} {}", x, y);
                        }
                        PathVerbDef::QuadTo(cx, cy, x, y) => {
                            let _ =
                                writeln!(&mut out, "            quad_to {} {} {} {}", cx, cy, x, y);
                        }
                        PathVerbDef::CubicTo(c1x, c1y, c2x, c2y, x, y) => {
                            let _ = writeln!(
                                &mut out,
                                "            cubic_to {} {} {} {} {} {}",
                                c1x, c1y, c2x, c2y, x, y
                            );
                        }
                        PathVerbDef::Close => {
                            let _ = writeln!(&mut out, "            close");
                        }
                    }
                }
                let _ = writeln!(&mut out, "        }}");
            }
            WidgetDef::RectShape {
                id,
                radius,
                stroke_width,
                fill_color,
                stroke_color,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let fill_attr = fill_color
                    .as_ref()
                    .map(|s| format!(" fill=\"{}\"", s))
                    .unwrap_or_default();
                let stroke_attr = stroke_color
                    .as_ref()
                    .map(|s| format!(" stroke=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        rect{} radius={} stroke_width={}{}{}{} col={} row={}",
                    id_attr, radius, stroke_width, fill_attr, stroke_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::LineShape {
                id,
                stroke_width,
                color,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let col_attr = color
                    .as_ref()
                    .map(|s| format!(" color=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        line{} stroke_width={}{}{} col={} row={}",
                    id_attr, stroke_width, col_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::CircleShape {
                id,
                radius,
                stroke_width,
                fill_color,
                stroke_color,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let fill_attr = fill_color
                    .as_ref()
                    .map(|s| format!(" fill=\"{}\"", s))
                    .unwrap_or_default();
                let stroke_attr = stroke_color
                    .as_ref()
                    .map(|s| format!(" stroke=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        circle{} radius={} stroke_width={}{}{}{} col={} row={}",
                    id_attr, radius, stroke_width, fill_attr, stroke_attr, span_attrs, p.col, p.row
                );
            }
            WidgetDef::TriangleShape {
                id,
                stroke_width,
                fill_color,
                stroke_color,
                points,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let fill_attr = fill_color
                    .as_ref()
                    .map(|s| format!(" fill=\"{}\"", s))
                    .unwrap_or_default();
                let stroke_attr = stroke_color
                    .as_ref()
                    .map(|s| format!(" stroke=\"{}\"", s))
                    .unwrap_or_default();
                // The vertices are the design's, so they are written back: a round trip through the serializer
                // must not quietly turn a chosen triangle into an isosceles one.
                let _ = writeln!(
                    &mut out,
                    "        triangle{} stroke_width={} p1x={} p1y={} p2x={} p2y={} p3x={} p3y={}{}{}{} col={} row={}",
                    id_attr,
                    stroke_width,
                    points[0],
                    points[1],
                    points[2],
                    points[3],
                    points[4],
                    points[5],
                    fill_attr,
                    stroke_attr,
                    span_attrs,
                    p.col,
                    p.row
                );
            }
            WidgetDef::Table {
                id,
                headers,
                rows,
                style,
            } => {
                let id_attr = id
                    .as_ref()
                    .map(|s| format!(" id=\"{}\"", s))
                    .unwrap_or_default();
                let style_attr = style
                    .as_ref()
                    .map(|s| format!(" style=\"{}\"", s))
                    .unwrap_or_default();
                let _ = writeln!(
                    &mut out,
                    "        table{}{}{} col={} row={} {{",
                    id_attr, style_attr, span_attrs, p.col, p.row
                );
                if let Some(h) = headers {
                    let quoted: Vec<String> = h.iter().map(|s| format!("\"{}\"", s)).collect();
                    let _ = writeln!(&mut out, "            headers {}", quoted.join(" "));
                }
                for r in rows {
                    let quoted: Vec<String> = r.iter().map(|s| format!("\"{}\"", s)).collect();
                    let _ = writeln!(&mut out, "            row {}", quoted.join(" "));
                }
                let _ = writeln!(&mut out, "        }}");
            }
        }
    }

    let _ = writeln!(&mut out, "    }}");
    let _ = writeln!(&mut out, "}}");
    out
}

/// Writes a chart/plotter series back as the `values="a, b, c"` text attribute the parser reads.
fn serialize_value_series(values: &[f32]) -> String {
    values
        .iter()
        .map(|value| value.to_string())
        .collect::<Vec<_>>()
        .join(", ")
}
