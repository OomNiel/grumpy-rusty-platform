/**
 * The design-time half of the weather widget: one forecast, asked from this PC.
 *
 * The board fetches its own forecast over Wi-Fi -- the generated weather module asks api.met.no at
 * boot and every twenty minutes, and keeps today and tomorrow as data. This is the same question
 * asked from the machine the designer runs on, once, so a location can be checked before a flash:
 * the widget's Fetch Forecast button, and the rules behind it.
 *
 * The rules live here, so they can be tested without a network:
 *
 * - **The URL is the service's, with the widget's location.** api.met.no wants `lat`, `lon` and an
 *   `altitude`, and a User-Agent that identifies the caller; `httpGetText` carries the latter,
 *   `yrForecastUrl` the former.
 * - **The body is the compact locationforecast.** The first entry is the current conditions and opens
 *   today's 24-entry window; the 24 entries after that are tomorrow's -- the same two windows the
 *   board's module reads, so the preview and the glass agree on what "today" means.
 * - **A failure is a message, never an exception.** No connection, a refusal status and a body that
 *   is not a forecast are all results with `ok: false`, the same shape the clock hand-over uses.
 */

import { cardinal } from './compass';
import { httpGetText, type HttpGetText } from '../util/http';

// Re-exported so the existing import path keeps working: `cardinal` moved to `compass.ts` because
// the canvas side needs the table and must not pull in this module's HTTP half.
export { cardinal } from './compass';

/** Where the widget asks for a forecast: the design's own point. */
export interface YrLocation {
    lat: number;
    lon: number;
    alt: number;
}

/** What pressing the button did, in the words the panel can show as-is. */
export interface YrForecastResult {
    ok: boolean;
    message: string;
    /** What came back, when something did: the canvas draws its placed items from this. Absent on
     * a failure -- there is nothing to draw then, and the items fall back to their dashes. */
    report?: YrForecastReport;
}

/** One entry's readings, as the preview reports them: the numbers the widget holds, in display units. */
export interface YrEntry {
    /** Air temperature in degrees Celsius. */
    temperature: number;
    /** Apparent temperature from the same numbers, in degrees Celsius (see `apparentTemperature`). */
    feelsLike: number;
    /** Wind speed in km/h; the service reports m/s and the board's cards show km/h. */
    windSpeedKmh: number;
    /** The direction the wind comes from, in degrees. */
    windDirDeg: number;
    humidity: number;
    cloudCover: number;
    /** Sea-level pressure in hPa. */
    pressure: number;
    /** The short phrase for the entry's symbol code; the code's base when it is not listed. */
    condition: string;
    /** Rain that fell in the hour the entry stands for, in mm -- the item's own reading. */
    rain1h: number;
    /** The symbol code's base (`partlycloudy` from `partlycloudy_day`), `--` when there is none:
     * the item that draws the icon keys off this rather than the phrase. */
    symbolBase: string;
}

/** One 24-hour window: the day's low and high, and the rain that falls in it. */
export interface YrWindow {
    tempMin: number;
    tempMax: number;
    /** The summed `next_1_hours` rainfall of the window, in mm. */
    rain24h: number;
}

/** A parsed forecast: the current conditions plus the two daily windows. */
export interface YrForecastReport {
    now: YrEntry;
    today: YrWindow;
    /** Absent when the body did not carry the second window. */
    tomorrow: YrWindow | undefined;
    /** The date the first entry stands for, in this PC's zone -- the date the sun times are asked for. */
    localDate: string;
    /** Today's sun times for the widget's point; absent when the sun endpoint failed, which does not
     * fail the forecast: the board's module shows `--:--` and carries on the same way. */
    sun?: YrSunTimes;
}

/** Today's sun times for a point: local wall-clock times, `HH:MM`. */
export interface YrSunTimes {
    sunrise: string;
    sunset: string;
}

/** The service's endpoint: the compact locationforecast, which is metric and needs no accept header. */
const API_URL = 'https://api.met.no/weatherapi/locationforecast/2.0/compact';

/** The service's sunrise/sunset endpoint: a date and a point, no altitude -- the horizon does not
 * move the times the way it moves the forecast, so the URL leaves `alt` out. */
const SUN_API_URL = 'https://api.met.no/weatherapi/sunrise/3.0/sun';

/**
 * The hourly entries of one daily window. The board's module reads the same two windows of 24 --
 * window 0 is today, window 1 tomorrow -- so the preview and the glass read the same day the same way.
 */
const WINDOW_ENTRIES = 24;

/**
 * MET Norway symbol codes -- the base, without their `_day`/`_night`/`_polarday`/`_polarnight`
 * suffix -- to the short phrase the condition card shows. The same table the board's module keeps,
 * so the preview names the weather as the glass will.
 */
const SYMBOL_TEXT: Record<string, string> = {
    clearsky: 'Clear',
    fair: 'Fair',
    partlycloudy: 'Partly cloudy',
    cloudy: 'Cloudy',
    rain: 'Rain',
    lightrain: 'Light rain',
    heavyrain: 'Heavy rain',
    showers: 'Showers',
    rainshowers: 'Rain showers',
    lightrainshowers: 'Light showers',
    heavyrainshowers: 'Heavy showers',
    sleet: 'Sleet',
    sleetshowers: 'Sleet showers',
    snow: 'Snow',
    snowshowers: 'Snow showers',
    fog: 'Fog',
    thunder: 'Thunder',
    heavythunder: 'Heavy thunder',
    rainandthunder: 'Thundery rain',
    lightrainandthunder: 'Light thunder',
};

/** The payload's shape, as far as the preview reads it: everything else is the service's to change. */
interface YrInstantDetails {
    air_temperature?: number;
    wind_speed?: number;
    wind_from_direction?: number;
    relative_humidity?: number;
    cloud_area_fraction?: number;
    air_pressure_at_sea_level?: number;
}

interface YrSummary {
    symbol_code?: string;
}

interface YrEntryPayload {
    time?: string;
    data?: {
        instant?: { details?: YrInstantDetails };
        next_1_hours?: { summary?: YrSummary; details?: { precipitation_amount?: number } };
        next_6_hours?: { summary?: YrSummary };
        next_12_hours?: { summary?: YrSummary };
    };
}

interface YrDocument {
    properties?: { timeseries?: YrEntryPayload[] };
}

/**
 * The URL the service is asked at: the widget's location, in the parameters it wants.
 *
 * The board's module asks for the same point without the altitude; the widget's own note says the
 * module "asks for that exact point", and the endpoint reads `altitude` when it is given, so the
 * preview asks for the full point the design declares.
 */
export function yrForecastUrl(location: YrLocation): string {
    const params = new URLSearchParams({
        lat: String(location.lat),
        lon: String(location.lon),
        altitude: String(location.alt),
    });
    return `${API_URL}?${params.toString()}`;
}

/**
 * Apparent (feels-like) temperature, the Australian BOM formula the board's module uses:
 * `AT = Ta + 0.33*e - 0.70*ws - 4.00`, with `e` the vapour pressure in hPa and `ws` the wind in
 * m/s. Valid roughly for -40..50 C with typical wind and humidity.
 */
export function apparentTemperature(airTempC: number, humidityPct: number, windKmh: number): number {
    const ws = windKmh / 3.6;
    const rh = Math.min(100, Math.max(0, humidityPct));
    const es = 6.112 * Math.exp((17.67 * airTempC) / (airTempC + 243.5));
    const e = (rh / 100) * es;
    return airTempC + 0.33 * e - 0.7 * ws - 4.0;
}

/**
 * Degrees to a cardinal name lives in `compass.ts` (re-exported above): the canvas side needs the
 * table, and the canvas bundle must not pull in this module's HTTP half for one lookup table.
 */

/** A symbol code to the phrase its card shows: the code's base (everything before the first
 * underscore) looked up in the table, or the base itself when it is not listed -- shown as-is
 * rather than as nothing, the same fallback the board's module makes. */
function conditionText(code: string): string {
    const base = symbolBase(code);
    return SYMBOL_TEXT[base] ?? base;
}

/** The code's base: everything before the first underscore, or `--` when there is no code. The
 * icon item keys off this -- `partlycloudy_day` and `partlycloudy_night` draw the same sun behind
 * the same cloud, exactly as the board's module treats them. */
function symbolBase(code: string | undefined): string {
    if (code === undefined) {
        return '--';
    }
    return code.split('_')[0] ?? code;
}

/** The value when it is a finite number, otherwise the reading's own default (the board's module
 * keeps the same defaults: humidity 50, everything else 0 when a field has not arrived). */
function numberOr(value: number | undefined, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The entry's condition: the `next_1_hours` symbol, falling back to the 6-hour and then the
 * 12-hour summary when a block carries no code -- the same cascade the board's module reads. */
function symbolCode(entry: YrEntryPayload | undefined): string | undefined {
    const data = entry?.data;
    const code = data?.next_1_hours?.summary?.symbol_code
        ?? data?.next_6_hours?.summary?.symbol_code
        ?? data?.next_12_hours?.summary?.symbol_code;
    return typeof code === 'string' ? code : undefined;
}

/** One entry's readings, as the preview reports them. Throws when the entry carries no air
 * temperature: a forecast without a temperature is not a forecast, and the board's module drops
 * the whole reading in that case too. */
function parseEntry(entry: YrEntryPayload | undefined): YrEntry {
    const details = entry?.data?.instant?.details;
    const temperature = details?.air_temperature;
    if (typeof temperature !== 'number' || !Number.isFinite(temperature)) {
        throw new Error('the body carried no air temperature');
    }
    const humidity = numberOr(details?.relative_humidity, 50);
    const windKmh = numberOr(details?.wind_speed, 0) * 3.6;
    const code = symbolCode(entry);
    return {
        temperature,
        feelsLike: apparentTemperature(temperature, humidity, windKmh),
        windSpeedKmh: windKmh,
        windDirDeg: numberOr(details?.wind_from_direction, 0),
        humidity,
        cloudCover: numberOr(details?.cloud_area_fraction, 0),
        pressure: numberOr(details?.air_pressure_at_sea_level, 0),
        condition: conditionText(code ?? '--'),
        rain1h: numberOr(entry?.data?.next_1_hours?.details?.precipitation_amount, 0),
        symbolBase: symbolBase(code),
    };
}

/** One window's scan: the min and max `air_temperature` of its entries and the summed
 * `next_1_hours` rainfall -- the same numbers the board's module sums for its daily cards.
 * Throws when the window carries no temperature at all. */
function scanWindow(entries: YrEntryPayload[]): YrWindow {
    let tempMin = Number.POSITIVE_INFINITY;
    let tempMax = Number.NEGATIVE_INFINITY;
    let rain = 0;
    let temps = 0;
    for (const entry of entries) {
        const temperature = entry?.data?.instant?.details?.air_temperature;
        if (typeof temperature === 'number' && Number.isFinite(temperature)) {
            tempMin = Math.min(tempMin, temperature);
            tempMax = Math.max(tempMax, temperature);
            temps += 1;
        }
        const amount = entry?.data?.next_1_hours?.details?.precipitation_amount;
        if (typeof amount === 'number' && Number.isFinite(amount)) {
            rain += amount;
        }
    }
    if (temps === 0) {
        throw new Error('the window carried no hourly temperatures');
    }
    return { tempMin, tempMax, rain24h: rain };
}

/** The date an entry's `time` stands for in the given zone: `YYYY-MM-DD`. The sun endpoint wants a
 * date, and the date the board asks for is the one its own clock reads -- here that is this PC's,
 * shifted by `tzOffsetMinutes` (east positive), the same zone the times will be shown in. */
function localDateOf(time: string | undefined, tzOffsetMinutes: number): string {
    const stamp = typeof time === 'string' ? Date.parse(time) : Number.NaN;
    const shifted = new Date((Number.isNaN(stamp) ? Date.now() : stamp) + tzOffsetMinutes * 60_000);
    return shifted.toISOString().slice(0, 10);
}

/**
 * Parse a locationforecast body into the report the preview shows.
 *
 * The PC has a JSON parser, so this walks the document instead of the board's byte search -- but it
 * reads the same fields the same way: the first entry is the current conditions and opens today's
 * 24-entry window; the 24 entries after that are tomorrow's. Throws when the body is not a forecast,
 * so the caller can turn the reason into a message.
 *
 * `tzOffsetMinutes` is the zone the times are read in, east positive -- this PC's own when the
 * caller has nothing better, which is exactly the zone the designer shows.
 */
export function parseYrForecast(body: string, tzOffsetMinutes = 0): YrForecastReport {
    let doc: YrDocument;
    try {
        doc = JSON.parse(body) as YrDocument;
    } catch {
        throw new Error('the body was not JSON');
    }
    const series = doc.properties?.timeseries;
    if (!Array.isArray(series) || series.length === 0) {
        throw new Error('the body carried no timeseries');
    }
    const now = parseEntry(series[0]);
    // The board's cards show a whole day or nothing: a window whose entries ran out is refused rather
    // than half a day's numbers shown as the whole. The preview reads the same two windows, so it
    // refuses a body that cannot fill the first one, and leaves the second out when it cannot fill it.
    if (series.length < WINDOW_ENTRIES) {
        throw new Error('the body carried less than a full day of hourly entries');
    }
    const today = scanWindow(series.slice(0, WINDOW_ENTRIES));
    const tomorrowSeries = series.slice(WINDOW_ENTRIES, WINDOW_ENTRIES * 2);
    const tomorrow = tomorrowSeries.length === WINDOW_ENTRIES ? scanWindow(tomorrowSeries) : undefined;
    return { now, today, tomorrow, localDate: localDateOf(series[0]?.time, tzOffsetMinutes) };
}

/** The report, in the words the panel and the output show: one line per thing the widget holds. */
export function formatYrForecast(report: YrForecastReport, location: YrLocation): string {
    const lines = [
        `YR forecast for ${location.lat}, ${location.lon} at ${location.alt} m:`,
        `Now: ${report.now.temperature.toFixed(1)} °C, feels like ${report.now.feelsLike.toFixed(1)} °C, `
            + `${report.now.condition}, wind ${report.now.windSpeedKmh.toFixed(1)} km/h from `
            + `${cardinal(report.now.windDirDeg)}, humidity ${Math.round(report.now.humidity)} %, `
            + `cloud ${Math.round(report.now.cloudCover)} %, pressure ${Math.round(report.now.pressure)} hPa, `
            + `rain ${report.now.rain1h.toFixed(1)} mm`,
        `Today: ${report.today.tempMin.toFixed(1)} – ${report.today.tempMax.toFixed(1)} °C, `
            + `${report.today.rain24h.toFixed(1)} mm rain`,
    ];
    if (report.sun !== undefined) {
        lines.push(
            `Sun on ${report.localDate}: rises ${report.sun.sunrise}, sets ${report.sun.sunset}`,
        );
    }
    if (report.tomorrow !== undefined) {
        lines.push(
            `Tomorrow: ${report.tomorrow.tempMin.toFixed(1)} – ${report.tomorrow.tempMax.toFixed(1)} °C, `
                + `${report.tomorrow.rain24h.toFixed(1)} mm rain`,
        );
    }
    return lines.join('\n');
}

/** The error's own words, when it has any. */
function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * The sun endpoint's URL: the point and the date. No altitude -- the horizon does not move the
 * times the way it moves the forecast, and the endpoint does not take the parameter.
 */
export function yrSunUrl(location: YrLocation, date: string): string {
    const params = new URLSearchParams({
        lat: String(location.lat),
        lon: String(location.lon),
        date,
    });
    return `${SUN_API_URL}?${params.toString()}`;
}

/** The clock part of an ISO-8601 time: `HH:MM` out of `2026-12-28T03:19+00:00`. */
const CLOCK_PART = /T(\d{2}):(\d{2})/;

/** The endpoint's time shifted into the display zone: the service writes offsets it computed for
 * the point, the designer shows the PC's zone, and a shift past midnight wraps -- a Cape Town
 * sunrise is never at 25:19. */
function shiftClock(iso: string, tzOffsetMinutes: number): string {
    const match = CLOCK_PART.exec(iso);
    if (match === null) {
        throw new Error(`"${iso}" is not a time the sun endpoint writes`);
    }
    const minutes = (Number(match[1]) * 60 + Number(match[2]) + tzOffsetMinutes + 1440) % 1440;
    return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Parse a sun-endpoint body into the day's two times. Throws when the body carries neither, so the
 * caller can turn the reason into a note the way a forecast failure becomes one.
 */
export function parseYrSun(body: string, tzOffsetMinutes = 0): YrSunTimes {
    let doc: { properties?: { sunrise?: { time?: unknown }; sunset?: { time?: unknown } } };
    try {
        doc = JSON.parse(body) as typeof doc;
    } catch {
        throw new Error('the body was not JSON');
    }
    const sunrise = doc.properties?.sunrise?.time;
    const sunset = doc.properties?.sunset?.time;
    if (typeof sunrise !== 'string' || typeof sunset !== 'string') {
        throw new Error('the body carried no sunrise or sunset time');
    }
    return { sunrise: shiftClock(sunrise, tzOffsetMinutes), sunset: shiftClock(sunset, tzOffsetMinutes) };
}

/** Fetch the widget's forecast from this PC, and say what came back.
 *
 * `get` is the getter rather than the fetch itself, so a test can pin the exact URL and the exact
 * verdict for a body that is not a forecast. Nothing here throws: no connection, a refusal status
 * and a body that is not a forecast are all results with `ok: false`.
 *
 * The forecast is the whole answer only when the sun endpoint also answered; when it did not, the
 * forecast still comes back `ok` with a note about the sun -- the board's module shows `--:--` and
 * carries on, and the design's sunrise and sunset items fall back to the same dash. `tzOffsetMinutes`
 * is the zone the times are read in, east positive; this PC's own unless a caller has reason not.
 */
export async function fetchYrForecast(options: {
    location: YrLocation;
    get?: HttpGetText;
    tzOffsetMinutes?: number;
}): Promise<YrForecastResult> {
    const get = options.get ?? httpGetText;
    const tzOffsetMinutes = options.tzOffsetMinutes ?? -new Date().getTimezoneOffset();
    const url = yrForecastUrl(options.location);
    let response;
    try {
        response = await get(url);
    } catch (error) {
        return { ok: false, message: `Could not fetch the forecast from api.met.no: ${errorMessage(error)}.` };
    }
    if (response.status !== 200) {
        return {
            ok: false,
            message:
                `api.met.no answered ${response.status} for ${url}. A refusal usually means the request `
                + 'was not accepted: the service wants a User-Agent that identifies the caller and a '
                + 'location it can place.',
        };
    }
    let report;
    try {
        report = parseYrForecast(response.body, tzOffsetMinutes);
    } catch (error) {
        return {
            ok: false,
            message: `api.met.no answered, but the body was not a locationforecast: ${errorMessage(error)}.`,
        };
    }
    // The sun endpoint is asked second, for the date the forecast's first entry stands for: the
    // board asks for its own boot day, and the design shows what the board would have fetched.
    let sunProblem: string | undefined;
    try {
        const sunResponse = await get(yrSunUrl(options.location, report.localDate));
        if (sunResponse.status !== 200) {
            throw new Error(`api.met.no answered ${sunResponse.status}`);
        }
        report.sun = parseYrSun(sunResponse.body, tzOffsetMinutes);
    } catch (error) {
        sunProblem = errorMessage(error);
    }
    const message = formatYrForecast(report, options.location)
        + (sunProblem === undefined ? '' : `\nSunrise and sunset unavailable: ${sunProblem}.`);
    return { ok: true, message, report };
}
