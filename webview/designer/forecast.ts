/**
 * The weather widget's placed forecast items on the canvas.
 *
 * The extension fetches the forecast and sends the parsed report with its verdict; this module keeps
 * it for the duration of the panel and paints each placed item -- an icon over its value -- inside
 * the widget's own rectangle, in the design's order. Before the first fetch there is nothing to
 * paint but the layout: every value is a dash, the same dash the board's module shows.
 *
 * The icons are drawn here rather than kept as bitmap files: they are a designer preview of the
 * board's own symbol set, not the board's assets, and vector strokes scale with the item's size
 * without a second file per size.
 */

import type { YrForecastReport } from '../../src/designer/yrForecast';
import type { WeatherFieldId, WeatherFieldPlacement } from '../../src/designer/weatherFields';
import {
    weatherFieldFontSize,
    weatherFieldOrientation,
    weatherFieldTextScale,
    weatherFieldValue,
} from '../../src/designer/weatherFields';
import { drawCrateText, fromHex } from './preview';
import { glyphMetrics } from './glyphs';

let forecast: YrForecastReport | undefined;

/** Stores the report the extension's fetch brought back; `undefined` clears it (a new project). */
export function setForecast(next: YrForecastReport | undefined): void {
    forecast = next;
}

/** The report the canvas draws from, if a fetch has answered. */
export function getForecast(): YrForecastReport | undefined {
    return forecast;
}

/**
 * Paints one placed item at its spot inside the widget: the icon in its square, the value hanging
 * off the side the item's orientation names -- below by default -- both in the item's own colour.
 * The caller has already clipped to the widget, so an item dragged near an edge is cut the way the
 * board would cut it.
 */
export function paintWeatherField(
    context: CanvasRenderingContext2D,
    widget: {
        x: number;
        y: number;
        width: number;
        props?: Record<string, string | number | boolean>;
    },
    item: WeatherFieldPlacement,
): void {
    const left = widget.x + item.x;
    const top = widget.y + item.y;
    const chosen = typeof widget.props?.font === 'string' ? widget.props.font : '';
    const font = chosen === '' ? 'Tiny3x5' : chosen;
    context.save();
    context.strokeStyle = item.color;
    context.fillStyle = item.color;
    context.lineWidth = Math.max(1, item.size / 12);
    context.lineJoin = 'round';
    context.lineCap = 'round';
    paintFieldIcon(context, item.field, forecast?.now.symbolBase ?? '--', left, top, item.size);
    const value = weatherFieldValue(item.field, forecast);
    const colour = fromHex(item.color);
    const scale = weatherFieldTextScale(item);
    const orientation = weatherFieldOrientation(item);
    // The gap the board's renderer keeps between icon square and value, on every side.
    const gap = 2;
    const advance = glyphMetrics(font).advance * scale;
    const lineHeight = glyphMetrics(font).lineHeight * scale;
    // Where the value's box starts and how much room it has, per orientation: below or above the
    // icon on the axis the icon sits on, and centred on the icon for the two sides. The caller
    // clips to the widget, so a value that runs past an edge is cut where the board cuts it.
    let textX = left;
    let textY = top + item.size + gap;
    let available = widget.x + widget.width - left;
    if (orientation === 'top') {
        textY = top - gap - lineHeight;
    } else if (orientation === 'left') {
        available = Math.max(0, left - gap - widget.x);
        textY = top + item.size / 2 - lineHeight / 2;
    } else if (orientation === 'right') {
        textX = left + item.size + gap;
        available = Math.max(0, widget.x + widget.width - textX);
        textY = top + item.size / 2 - lineHeight / 2;
    }
    if (colour !== undefined) {
        const maxChars = Math.max(
            orientation === 'bottom' || orientation === 'top' ? 1 : 0,
            Math.floor(available / advance),
        );
        const shown = value.slice(0, maxChars);
        // Left reads toward its icon: the text ends at the gap instead of starting at the icon's edge.
        const drawX = orientation === 'left' ? left - gap - shown.length * advance : textX;
        drawCrateText(context, drawX, textY, shown, font, colour, {
            scale,
            opacity: 255,
        });
    } else {
        context.font = `${weatherFieldFontSize(item.size)}px sans-serif`;
        if (orientation === 'left' || orientation === 'right') {
            context.textAlign = orientation === 'left' ? 'right' : 'left';
            context.textBaseline = 'middle';
            context.fillText(
                value,
                orientation === 'left' ? left - gap : textX,
                top + item.size / 2,
                Math.max(1, available),
            );
        } else if (orientation === 'top') {
            context.textAlign = 'left';
            context.textBaseline = 'bottom';
            context.fillText(value, left, top - gap, Math.max(1, available));
        } else {
            context.textAlign = 'left';
            context.textBaseline = 'top';
            context.fillText(value, left, textY, Math.max(1, widget.x + widget.width - left));
        }
    }
    context.restore();
}

/**
 * The icon inside one item's square, in the item's colour, at the item's size.
 *
 * `conditionBase` is the symbol code's base from the last fetch (`partlycloudy`, `heavyrain`, ...):
 * the condition item draws the sky the service described, and every other item draws its own mark.
 * Unknown or missing codes fall back to the cloud -- the shape none of the others can be mistaken for.
 */
function paintFieldIcon(
    context: CanvasRenderingContext2D,
    field: WeatherFieldId,
    conditionBase: string,
    x: number,
    y: number,
    s: number,
): void {
    switch (field) {
        case 'condition':
            paintConditionIcon(context, conditionBase, x, y, s);
            return;
        case 'precipitation':
            cloudIcon(context, x, y, s * 0.9);
            dropsIcon(context, x, y + s * 0.55, s * 0.9, 2);
            return;
        case 'wind':
            windIcon(context, x, y, s);
            return;
        case 'temperature':
            thermometerIcon(context, x, y, s, false);
            return;
        case 'feels_like':
            thermometerIcon(context, x, y, s, true);
            return;
        case 'humidity':
            dropIcon(context, x + s * 0.25, y, s * 0.5, s);
            return;
        case 'pressure':
            gaugeIcon(context, x, y, s);
            return;
        case 'sunrise':
            horizonIcon(context, x, y, s, true);
            return;
        case 'sunset':
            horizonIcon(context, x, y, s, false);
            return;
    }
}

/** The sky as the service described it: the same families the board's symbol table distinguishes. */
function paintConditionIcon(
    context: CanvasRenderingContext2D,
    base: string,
    x: number,
    y: number,
    s: number,
): void {
    if (base.includes('thunder')) {
        cloudIcon(context, x, y, s * 0.9);
        context.beginPath();
        context.moveTo(x + s * 0.55, y + s * 0.5);
        context.lineTo(x + s * 0.42, y + s * 0.72);
        context.lineTo(x + s * 0.55, y + s * 0.72);
        context.lineTo(x + s * 0.42, y + s * 0.95);
        context.stroke();
        return;
    }
    if (base.includes('snow') || base.includes('sleet')) {
        cloudIcon(context, x, y, s * 0.9);
        dropsIcon(context, x, y + s * 0.55, s * 0.9, 3);
        return;
    }
    if (base.includes('rain') || base.includes('shower') || base.includes('drizzle')) {
        cloudIcon(context, x, y, s * 0.9);
        dropsIcon(context, x, y + s * 0.55, s * 0.9, 2);
        return;
    }
    if (base.includes('fog')) {
        fogIcon(context, x, y, s);
        return;
    }
    if (base.includes('partlycloudy')) {
        sunIcon(context, x + s * 0.3, y, s * 0.55);
        cloudIcon(context, x, y + s * 0.25, s * 0.8);
        return;
    }
    if (base.includes('cloudy')) {
        cloudIcon(context, x, y, s);
        return;
    }
    sunIcon(context, x, y, s);
}

function sunIcon(context: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    const cx = x + s / 2;
    const cy = y + s / 2;
    const r = s * 0.2;
    context.beginPath();
    context.arc(cx, cy, r, 0, Math.PI * 2);
    context.stroke();
    for (let i = 0; i < 8; i += 1) {
        const a = (Math.PI / 4) * i;
        context.beginPath();
        context.moveTo(cx + Math.cos(a) * r * 1.6, cy + Math.sin(a) * r * 1.6);
        context.lineTo(cx + Math.cos(a) * r * 2.3, cy + Math.sin(a) * r * 2.3);
        context.stroke();
    }
}

/** A cloud as two arcs and a base: the shape none of the other marks can be mistaken for. */
function cloudIcon(context: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    context.beginPath();
    context.arc(x + s * 0.36, y + s * 0.58, s * 0.2, Math.PI * 0.5, Math.PI * 1.5);
    context.arc(x + s * 0.54, y + s * 0.42, s * 0.26, Math.PI, Math.PI * 1.98);
    context.arc(x + s * 0.72, y + s * 0.58, s * 0.18, Math.PI * 1.5, Math.PI * 0.5);
    context.closePath();
    context.stroke();
}

function dropIcon(context: CanvasRenderingContext2D, x: number, y: number, w: number, s: number): void {
    context.beginPath();
    context.moveTo(x + w / 2, y + s * 0.12);
    context.bezierCurveTo(x + w * 1.05, y + s * 0.55, x + w * 0.92, y + s * 0.88, x + w / 2, y + s * 0.88);
    context.bezierCurveTo(x + w * 0.08, y + s * 0.88, x - w * 0.05, y + s * 0.55, x + w / 2, y + s * 0.12);
    context.closePath();
    context.stroke();
}

/** Short slanted strokes under a cloud: rain, and the same strokes upright read as snow. */
function dropsIcon(context: CanvasRenderingContext2D, x: number, y: number, s: number, count: number): void {
    for (let i = 0; i < count; i += 1) {
        const dx = x + s * (0.3 + i * 0.2);
        context.beginPath();
        context.moveTo(dx, y);
        context.lineTo(dx - s * 0.06, y + s * 0.3);
        context.stroke();
    }
}

function fogIcon(context: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    cloudIcon(context, x, y, s * 0.85);
    for (let i = 0; i < 3; i += 1) {
        const ly = y + s * (0.68 + i * 0.12);
        context.beginPath();
        context.moveTo(x + s * 0.15, ly);
        context.lineTo(x + s * 0.85, ly);
        context.stroke();
    }
}

/** Three lines of decreasing length with curled ends: the wind's own mark. */
function windIcon(context: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    const rows = [0.3, 0.5, 0.7];
    const lengths = [0.65, 0.8, 0.5];
    rows.forEach((row, index) => {
        const ly = y + s * row;
        const end = x + s * (0.15 + (lengths[index] ?? 0.5));
        context.beginPath();
        context.moveTo(x + s * 0.15, ly);
        context.lineTo(end, ly);
        context.arc(end, ly - s * 0.08, s * 0.08, Math.PI / 2, -Math.PI / 2, true);
        context.stroke();
    });
}

function thermometerIcon(
    context: CanvasRenderingContext2D,
    x: number,
    y: number,
    s: number,
    crossed: boolean,
): void {
    const cx = x + s * 0.5;
    context.beginPath();
    context.arc(cx, y + s * 0.72, s * 0.16, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(cx, y + s * 0.58);
    context.lineTo(cx, y + s * 0.16);
    context.stroke();
    if (crossed) {
        // The slash: the same instrument, with the wind and the sun's opinion of it taken out.
        context.beginPath();
        context.moveTo(x + s * 0.18, y + s * 0.85);
        context.lineTo(x + s * 0.82, y + s * 0.12);
        context.stroke();
    }
}

/** A half-circle gauge with a needle: pressure, the reading that never moves much. */
function gaugeIcon(context: CanvasRenderingContext2D, x: number, y: number, s: number): void {
    const cx = x + s * 0.5;
    const cy = y + s * 0.66;
    const r = s * 0.34;
    context.beginPath();
    context.arc(cx, cy, r, Math.PI, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(cx, cy);
    context.lineTo(cx + r * 0.6, cy - r * 0.7);
    context.stroke();
}

/** A half sun on a horizon with an arrow: up for sunrise, down for sunset. */
function horizonIcon(context: CanvasRenderingContext2D, x: number, y: number, s: number, up: boolean): void {
    const cx = x + s * 0.5;
    const horizon = y + s * 0.7;
    context.beginPath();
    context.moveTo(x + s * 0.1, horizon);
    context.lineTo(x + s * 0.9, horizon);
    context.stroke();
    context.beginPath();
    context.arc(cx, horizon, s * 0.18, Math.PI, Math.PI * 2);
    context.stroke();
    const tip = up ? y + s * 0.12 : y + s * 0.5;
    const base = up ? y + s * 0.42 : y + s * 0.12;
    context.beginPath();
    context.moveTo(cx, base);
    context.lineTo(cx, tip);
    context.stroke();
    context.beginPath();
    context.moveTo(cx - s * 0.09, tip + (up ? s * 0.1 : -s * 0.1));
    context.lineTo(cx, tip);
    context.lineTo(cx + s * 0.09, tip + (up ? s * 0.1 : -s * 0.1));
    context.stroke();
}