/**
 * The weather widget's forecast items: the nine readings a design can place on its face.
 *
 * The board fetches the forecast and keeps it as data; this is the design's half of showing any of
 * it -- which readings, where on the widget, how big, in what colour, and on which side of its icon
 * the value reads. One ordered list per widget,
 * drawn in order, each item an icon over its value: the position is the item's own, moved by
 * dragging it on the canvas, so a design composes the face the way it composes every other widget.
 *
 * Pure module on purpose: the extension's state, the canvas drawing and the property panel all
 * need these rules, and only the extension talks to the network -- so the fetch side
 * (`yrForecast.ts`) is imported here as a *type* only, and the cardinal table lives in `compass.ts`
 * rather than in the fetcher.
 */

import { cardinal } from './compass';
import type { YrForecastReport } from './yrForecast';

/** The nine readings a forecast item can show. */
export type WeatherFieldId =
    | 'condition'
    | 'precipitation'
    | 'wind'
    | 'temperature'
    | 'feels_like'
    | 'humidity'
    | 'pressure'
    | 'sunrise'
    | 'sunset';

export interface WeatherFieldDef {
    id: WeatherFieldId;
    label: string;
    help: string;
}

/** The picker's list, in the order it is offered. */
export const WEATHER_FIELDS: readonly WeatherFieldDef[] = [
    {
        id: 'condition',
        label: 'Condition',
        help: 'The sky as the service describes it -- the symbol phrase the board\'s card shows, with its icon.',
    },
    {
        id: 'precipitation',
        label: 'Precipitation',
        help: 'Rain that fell in the last hour, in millimetres, from the current entry.',
    },
    {
        id: 'wind',
        label: 'Wind',
        help: 'Speed in km/h and the direction the wind comes from, named as the glass will name it.',
    },
    {
        id: 'temperature',
        label: 'Temperature',
        help: 'Air temperature in degrees Celsius.',
    },
    {
        id: 'feels_like',
        label: 'Feels like',
        help: 'Apparent temperature -- the same BOM formula the board\'s weather module computes.',
    },
    {
        id: 'humidity',
        label: 'Humidity',
        help: 'Relative humidity in per cent.',
    },
    {
        id: 'pressure',
        label: 'Pressure',
        help: 'Sea-level air pressure in hectopascals.',
    },
    {
        id: 'sunrise',
        label: 'Sunrise',
        help: "Today's sunrise time, from the service's sun endpoint for the widget's point.",
    },
    {
        id: 'sunset',
        label: 'Sunset',
        help: "Today's sunset time, from the service's sun endpoint for the widget's point.",
    },
];

/** The side of an item's icon square its value text hangs off. */
export type WeatherFieldOrientation = 'bottom' | 'top' | 'left' | 'right';

export interface WeatherFieldOrientationDef {
    id: WeatherFieldOrientation;
    /** Label shown in the property panel. */
    label: string;
}

/** The orientations the property panel offers, in the order it lists them. */
export const WEATHER_FIELD_ORIENTATIONS: readonly WeatherFieldOrientationDef[] = [
    { id: 'bottom', label: 'Bottom' },
    { id: 'top', label: 'Top' },
    { id: 'left', label: 'Left' },
    { id: 'right', label: 'Right' },
];

/**
 * One placed reading: where its icon sits inside the widget, how big, and in what colour.
 *
 * `x`/`y` are relative to the widget's top-left, not the canvas: the widget moves as one, and its
 * items move with it. The value text hangs off one side of the icon square, inside the widget's
 * clip.
 */
export interface WeatherFieldPlacement {
    field: WeatherFieldId;
    x: number;
    y: number;
    size: number;
    color: string;
    /**
     * Magnification of the value text relative to the widget's chosen font. Absent in a design written
     * before this field existed, which means `1`.
     */
    text_scale?: number;
    /**
     * The side of the icon square the value text hangs off. Absent in a design written before this
     * field existed, which means `'bottom'` -- the side every value was drawn on before.
     */
    orientation?: WeatherFieldOrientation;
}

/** Nothing may be drawn smaller than this, and nothing larger: the widget is a face, not a screen. */
export const WEATHER_FIELD_MIN_SIZE = 6;
export const WEATHER_FIELD_MAX_SIZE = 64;

/** What a freshly added item gets, so the first look at a new item is already readable. */
export const WEATHER_FIELD_DEFAULT_SIZE = 14;
export const WEATHER_FIELD_DEFAULT_COLOR = '#e6edf3';

/** The value text's magnification: what a freshly added item gets and the bounds the panel offers. */
export const WEATHER_FIELD_MIN_TEXT_SCALE = 0.5;
export const WEATHER_FIELD_MAX_TEXT_SCALE = 4;
export const WEATHER_FIELD_DEFAULT_TEXT_SCALE = 1;

/** The side a freshly added item's value reads on: the side the widget has always drawn its values on. */
export const WEATHER_FIELD_DEFAULT_ORIENTATION: WeatherFieldOrientation = 'bottom';

export function isWeatherFieldId(value: unknown): value is WeatherFieldId {
    return WEATHER_FIELDS.some((definition) => definition.id === value);
}

export function isWeatherFieldOrientation(value: unknown): value is WeatherFieldOrientation {
    return WEATHER_FIELD_ORIENTATIONS.some((definition) => definition.id === value);
}

/** The value text's font size: half the icon square, but never smaller than a readable line. */
export function weatherFieldFontSize(size: number): number {
    return Math.max(8, Math.round(size * 0.5));
}

/** An item's text magnification, defaulting to 1 when the design does not name one. */
export function weatherFieldTextScale(item: { text_scale?: number }): number {
    const value = item.text_scale;
    return typeof value === 'number' && Number.isFinite(value) ? value : WEATHER_FIELD_DEFAULT_TEXT_SCALE;
}

/**
 * An item's value-text orientation. A design written before the choice existed has no `orientation`
 * and reads as `'bottom'`, so old designs render exactly as they always did.
 */
export function weatherFieldOrientation(
    item: Pick<WeatherFieldPlacement, 'orientation'>,
): WeatherFieldOrientation {
    const value = item.orientation;
    return isWeatherFieldOrientation(value) ? value : WEATHER_FIELD_DEFAULT_ORIENTATION;
}

/** How tall an item is on the canvas: the icon square, a gap, and the value line. */
export function weatherFieldRowHeight(size: number, textScale = 1): number {
    return size + Math.max(2, Math.round(weatherFieldFontSize(size) * textScale)) + 2;
}

/**
 * The item's value as it is drawn: the reading in display units with its unit stuck to the number
 * the way the board draws it, or a dash when there is no forecast yet -- a widget before its first
 * fetch shows the layout, not invented numbers. The sun fields answer with the board's own `--:--`
 * for a missing time, the way the board's module does.
 */
export function weatherFieldValue(field: WeatherFieldId, forecast: YrForecastReport | undefined): string {
    const isSun = field === 'sunrise' || field === 'sunset';
    if (forecast === undefined) {
        return isSun ? '--:--' : '--';
    }
    switch (field) {
        case 'condition':
            return forecast.now.condition;
        case 'precipitation':
            return `${forecast.now.rain1h.toFixed(1)}mm`;
        case 'wind':
            return `${forecast.now.windSpeedKmh.toFixed(1)}km/h ${cardinal(forecast.now.windDirDeg)}`;
        case 'temperature':
            return `${forecast.now.temperature.toFixed(1)}\u00b0C`;
        case 'feels_like':
            return `${forecast.now.feelsLike.toFixed(1)}\u00b0C`;
        case 'humidity':
            return `${Math.round(forecast.now.humidity)}%`;
        case 'pressure':
            return `${Math.round(forecast.now.pressure)}hPa`;
        case 'sunrise':
            return forecast.sun?.sunrise ?? '--:--';
        case 'sunset':
            return forecast.sun?.sunset ?? '--:--';
    }
}

/**
 * What is wrong with a widget's placed items, in sentences the validator can prefix with the widget.
 *
 * The panel only ever offers known fields, so anything else here is a hand-edited design file --
 * which is exactly where a typo appears, and exactly where it would otherwise be drawn as nothing
 * and validated as fine.
 */
export function weatherFieldProblems(fields: readonly WeatherFieldPlacement[]): string[] {
    const problems: string[] = [];
    const seen = new Set<string>();
    for (const item of fields) {
        const name = `"${String(item.field)}"`;
        if (!isWeatherFieldId(item.field)) {
            problems.push(
                `${name} is not one of the forecast items (${WEATHER_FIELDS.map((d) => d.id).join(', ')})`,
            );
            continue;
        }
        if (seen.has(item.field)) {
            problems.push(`${name} is placed twice`);
        }
        seen.add(item.field);
        if (!Number.isFinite(item.x) || !Number.isFinite(item.y)) {
            problems.push(`${name} has no position`);
        }
        if (!Number.isFinite(item.size) || item.size < WEATHER_FIELD_MIN_SIZE || item.size > WEATHER_FIELD_MAX_SIZE) {
            problems.push(
                `${name}'s icon size is ${item.size}, outside ${WEATHER_FIELD_MIN_SIZE}..${WEATHER_FIELD_MAX_SIZE}`,
            );
        }
        if (typeof item.color !== 'string' || item.color === '') {
            problems.push(`${name} has no colour`);
        }
        if (
            item.text_scale !== undefined
            && (!Number.isFinite(item.text_scale)
                || item.text_scale < WEATHER_FIELD_MIN_TEXT_SCALE
                || item.text_scale > WEATHER_FIELD_MAX_TEXT_SCALE)
        ) {
            problems.push(
                `${name}'s text size is ${item.text_scale}, outside ${WEATHER_FIELD_MIN_TEXT_SCALE}..${WEATHER_FIELD_MAX_TEXT_SCALE}`,
            );
        }
        if (item.orientation !== undefined && !isWeatherFieldOrientation(item.orientation)) {
            problems.push(
                `${name}'s value side ${String(item.orientation)} is not one of ${WEATHER_FIELD_ORIENTATIONS.map((d) => d.id).join(', ')}`,
            );
        }
    }
    return problems;
}