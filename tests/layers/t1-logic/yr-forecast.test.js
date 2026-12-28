'use strict';

/**
 * The weather widget's design-time preview, without a network.
 *
 * The board fetches its own forecast over Wi-Fi and keeps today and tomorrow as data; the preview asks
 * the same service from the PC the designer runs on, so a location can be checked before a flash.
 * Everything asserted here is decided in `designer/yrForecast.ts`, which takes its getter as an
 * argument -- the tests pin the URL, the verdicts and the numbers the board's module computes, and
 * never open a socket.
 */

const { test, ok, equal, notOk, contains, notContains, throws, compiled } = require('../../lib/harness');
const {
    yrForecastUrl,
    yrSunUrl,
    apparentTemperature,
    cardinal,
    parseYrForecast,
    parseYrSun,
    formatYrForecast,
    fetchYrForecast,
} = compiled('designer/yrForecast');

/** A point in the service's corner of the world: Cape Town, at 200 m. */
const HERE = { lat: -33.96, lon: 22.46, alt: 200 };

/**
 * One hourly entry, the way the service writes it: `instant.details` carries the readings, and at most
 * one of the `next_*_hours` blocks carries the symbol. Fields left out are the ones the module defaults.
 */
function entry({ temperature, windMs, windDir = 0, humidity, cloud = 0, pressure = 0, symbol, rain = 0 }) {
    const details = {
        air_pressure_at_sea_level: pressure,
        wind_from_direction: windDir,
        cloud_area_fraction: cloud,
    };
    if (temperature !== undefined) details.air_temperature = temperature;
    if (windMs !== undefined) details.wind_speed = windMs;
    if (humidity !== undefined) details.relative_humidity = humidity;
    const data = { instant: { details } };
    if (symbol !== undefined) {
        data.next_1_hours = { summary: { symbol_code: symbol }, details: { precipitation_amount: rain } };
    }
    return { time: '2026-12-27T09:00:00Z', data };
}

/**
 * A full forecast body, the shape the live service answers with: the Feature carries `properties`
 * with the `timeseries` inside. The current entry opens today's 24-entry window, then 23 more hours
 * of today and 24 of tomorrow -- 48 entries, the two windows the board reads. Today is 20–30 °C with
 * 0.1 mm per hour; tomorrow 18–27 °C with 0.5 mm per hour. The numbers are round on purpose, so the
 * expected report is arithmetic rather than a transcription.
 */
function forecastBody({ nowTemp = 25 } = {}) {
    const timeseries = [
        entry({
            temperature: nowTemp,
            windMs: 3,
            windDir: 180,
            humidity: 50,
            cloud: 50,
            pressure: 1013,
            symbol: 'partlycloudy_day',
            rain: 0.1,
        }),
    ];
    for (let i = 0; i < 23; i++) {
        // Entries 1–22 are today's low and the last one its high, so the window's low and high are
        // 20 and 30 whichever way the current temperature lands inside that range.
        timeseries.push(entry({
            temperature: i < 22 ? 20 : 30,
            windMs: 2,
            windDir: 90,
            humidity: 60,
            cloud: 40,
            pressure: 1012,
            symbol: 'clearsky_day',
            rain: 0.1,
        }));
    }
    for (let i = 0; i < 24; i++) {
        timeseries.push(entry({
            temperature: i < 23 ? 18 : 27,
            windMs: 5,
            windDir: 270,
            humidity: 70,
            cloud: 80,
            pressure: 1009,
            symbol: 'rain',
            rain: 0.5,
        }));
    }
    return JSON.stringify({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [HERE.lon, HERE.lat, HERE.alt] },
        properties: { meta: { updated_at: '2026-12-27T15:00:00Z', units: { air_temperature: 'celsius' } }, timeseries },
    });
}

/**
 * A sun-endpoint body, the shape the live service answers with: the Feature carries `properties`
 * with the day's two times inside. Cape Town in December, the times as UTC the endpoint writes.
 */
function sunBody({ sunrise = '2026-12-28T03:19:00+00:00', sunset = '2026-12-28T16:47:00+00:00' } = {}) {
    return JSON.stringify({ properties: { sunrise: { time: sunrise }, sunset: { time: sunset } } });
}

test('the URL carries the place the design declares', () => {
    const url = yrForecastUrl(HERE);
    contains(url, 'https://api.met.no/weatherapi/locationforecast/2.0/compact', 'the service endpoint');
    contains(url, 'lat=-33.96', 'the latitude');
    contains(url, 'lon=22.46', 'the longitude');
    contains(url, 'altitude=200', 'the ground height, which the service reads when it is given');
});

test('the apparent temperature is the BOM formula the board computes', () => {
    // Ta = 25 °C, RH = 50 %, 10 km/h: es = 6.112*exp(17.67*25/268.5) = 31.67 hPa, e = 15.84 hPa,
    // ws = 10/3.6 = 2.78 m/s, so AT = 25 + 0.33*15.84 - 0.70*2.78 - 4.00 = 24.28.
    ok(Math.abs(apparentTemperature(25, 50, 10) - 24.28) < 0.01, 'a worked example');
    // Freezing, saturated and still: es = 6.112 hPa, e = 6.112, AT = 0.33*6.112 - 4.00 = -1.98.
    ok(Math.abs(apparentTemperature(0, 100, 0) + 1.98) < 0.01, 'the freezing corner of the formula');
    // Dry and still, the formula is its constant term alone: AT = Ta - 4.00.
    ok(Math.abs(apparentTemperature(20, 0, 0) - 16) < 0.01, 'dry and still subtracts exactly 4.00');
});

test('the cardinal name follows the board table, boundaries included', () => {
    equal(cardinal(0), 'N');
    equal(cardinal(11), 'N', '11 degrees is still north');
    equal(cardinal(12), 'NNE', '12 turns');
    equal(cardinal(90), 'E');
    equal(cardinal(180), 'S');
    equal(cardinal(270), 'W');
    equal(cardinal(348), 'NNW', '348 is the last NNW degree');
    equal(cardinal(349), 'N', '349 wraps back to north');
    equal(cardinal(-90), 'W', 'negative degrees count backwards to the same names');
    equal(cardinal(-12), 'NNW', 'twelve degrees west of north');
    equal(cardinal(360), 'N', 'a full turn is north again');
});
test('the condition is the symbol base, falling through the blocks and then to a dash', () => {
    equal(
        parseYrForecast(forecastBody()).now.condition,
        'Partly cloudy',
        "'partlycloudy_day' is read as its base, which the table knows",
    );

    // A head entry with the code in a different block, and bare copies behind it to fill the window.
    const bare = { data: { instant: { details: { air_temperature: 10 } } } };
    const bodyWith = (head) =>
        JSON.stringify({ properties: { timeseries: [head, ...Array.from({ length: 23 }, () => bare)] } });
    const at = (temperature, block, code) => ({
        data: { instant: { details: { air_temperature: temperature } }, [block]: { summary: { symbol_code: code } } },
    });
    equal(
        parseYrForecast(bodyWith(at(10, 'next_6_hours', 'cloudy'))).now.condition,
        'Cloudy',
        'the six-hour block answers when the one-hour has none',
    );
    equal(
        parseYrForecast(bodyWith(at(10, 'next_12_hours', 'rain'))).now.condition,
        'Rain',
        'and the twelve-hour when the six has none',
    );
    equal(parseYrForecast(bodyWith(bare)).now.condition, '--', 'and a dash when none of them carry a code');
    equal(
        parseYrForecast(bodyWith(at(10, 'next_1_hours', 'xyzzy_day'))).now.condition,
        'xyzzy',
        'a code the table does not know is shown as its base, not as nothing',
    );
});

test('a reading the service leaves out takes the board defaults', () => {
    const bare = { data: { instant: { details: { air_temperature: 10 } } } };
    const report = parseYrForecast(
        JSON.stringify({ properties: { timeseries: [bare, ...Array.from({ length: 23 }, () => bare)] } }),
    );
    equal(report.now.humidity, 50, 'humidity defaults to 50, as the board module does');
    equal(report.now.windSpeedKmh, 0, 'wind defaults to still');
    equal(report.now.pressure, 0, 'pressure defaults to 0');
    equal(report.now.cloudCover, 0, 'and cloud to 0');
});

test('the report reads the first entry as the now, and the two windows as the days', () => {
    const report = parseYrForecast(forecastBody());
    equal(report.now.temperature, 25, 'the current temperature is the first entry');
    equal(report.now.windSpeedKmh, 10.8, 'wind arrives in m/s and is reported in km/h');
    equal(report.now.windDirDeg, 180, 'the direction the wind comes from');
    equal(report.now.humidity, 50);
    equal(report.now.pressure, 1013);
    // feelsLike from the same readings: 25 C, 50 %, 10.8 km/h -> 24.13 (see the formula test).
    ok(Math.abs(report.now.feelsLike - 24.13) < 0.01, 'the apparent temperature comes from the same numbers');
    equal(report.today.tempMin, 20, "today's low");
    equal(report.today.tempMax, 30, "today's high");
    equal(report.today.rain24h.toFixed(1), '2.4', "today's rain, summed over the 24-entry window");
    ok(report.tomorrow !== undefined, 'tomorrow is there when the body carries the second window');
    equal(report.tomorrow.tempMin, 18, "tomorrow's low");
    equal(report.tomorrow.tempMax, 27, "tomorrow's high");
    equal(report.tomorrow.rain24h.toFixed(1), '12.0', "tomorrow's rain");
});

test('a body too short to fill a day is refused, and a short tomorrow is left out', () => {
    const short = JSON.parse(forecastBody());
    short.properties.timeseries = short.properties.timeseries.slice(0, 30);
    const report = parseYrForecast(JSON.stringify(short));
    ok(report.tomorrow === undefined, 'a half-day tomorrow is left out rather than shown as a whole');

    short.properties.timeseries = short.properties.timeseries.slice(0, 10);
    throws(
        () => parseYrForecast(JSON.stringify(short)),
        'a body that cannot fill the first day is not a forecast',
    );
});

test('a body that is not a forecast is refused with a reason', () => {
    throws(() => parseYrForecast('not json'), 'a body that is not JSON');
    throws(() => parseYrForecast(JSON.stringify({ properties: {} })), 'a body with no timeseries');
    throws(() => parseYrForecast(JSON.stringify({ properties: { timeseries: [] } })), 'an empty timeseries');
    const noTemp = { data: { instant: { details: { relative_humidity: 50 } } } };
    throws(
        () =>
            parseYrForecast(
                JSON.stringify({ properties: { timeseries: [noTemp, ...Array.from({ length: 23 }, () => noTemp)] } }),
            ),
        'a forecast whose entries carry no air temperature',
    );
});

test('the report is the lines the panel and the output show', () => {
    const text = formatYrForecast(parseYrForecast(forecastBody()), HERE);
    contains(text, 'YR forecast for -33.96, 22.46 at 200 m:', 'the place it asked for');
    contains(text, 'Now: 25.0 °C', 'the current temperature');
    contains(text, 'feels like 24.1 °C', 'the apparent temperature');
    contains(text, 'Partly cloudy', 'the condition');
    contains(text, 'wind 10.8 km/h from S', 'the wind, named as the glass will name it');
    contains(text, 'humidity 50 %', 'the humidity');
    contains(text, 'cloud 50 %', 'the cloud');
    contains(text, 'pressure 1013 hPa', 'the pressure');
    contains(text, 'Today: 20.0 – 30.0 °C, 2.4 mm rain', "today's window");
    contains(text, 'Tomorrow: 18.0 – 27.0 °C, 12.0 mm rain', "tomorrow's window");

    const short = JSON.parse(forecastBody());
    short.properties.timeseries = short.properties.timeseries.slice(0, 30);
    notContains(
        formatYrForecast(parseYrForecast(JSON.stringify(short)), HERE),
        'Tomorrow',
        'and a day the body did not carry is not invented',
    );
});

test('the fetch asks the forecast URL first, then the sun URL for the forecast date', async () => {
    const asked = [];
    const result = await fetchYrForecast({
        location: HERE,
        tzOffsetMinutes: 0,
        get: async (url) => {
            asked.push(url);
            return url.includes('/sunrise/')
                ? { status: 200, body: sunBody() }
                : { status: 200, body: forecastBody() };
        },
    });
    equal(asked[0], yrForecastUrl(HERE), 'the forecast first, at the URL the widget location builds');
    equal(
        asked[1],
        yrSunUrl(HERE, '2026-12-27'),
        'then the sun, for the date the forecast\'s first entry stands for',
    );
    ok(result.ok, 'both answered, so the fetch is a success');
    ok(result.report?.sun !== undefined, 'and the report carries the day\'s two times');
});

test('a sun endpoint that fails leaves the forecast ok with a note', async () => {
    const result = await fetchYrForecast({
        location: HERE,
        tzOffsetMinutes: 0,
        get: async (url) =>
            url.includes('/sunrise/')
                ? { status: 503, body: 'later' }
                : { status: 200, body: forecastBody() },
    });
    ok(result.ok, 'the forecast is still a success');
    ok(result.report?.sun === undefined, 'the report has no sun times to show');
    contains(result.message, 'Sunrise and sunset unavailable', 'and says so');
    contains(result.message, '503', 'with the status the sun endpoint answered');
});

test('the sun URL carries the place and the date, and no altitude', () => {
    const url = yrSunUrl(HERE, '2026-12-27');
    contains(url, 'https://api.met.no/weatherapi/sunrise/3.0/sun', 'the service endpoint');
    contains(url, 'lat=-33.96', 'the latitude');
    contains(url, 'lon=22.46', 'the longitude');
    contains(url, 'date=2026-12-27', 'the day the forecast stands for');
    notContains(url, 'altitude', 'the horizon does not move the times, so the endpoint takes no height');
});

test('the sun times are read as clocks, shifted into the display zone and wrapped', () => {
    equal(parseYrSun(sunBody()).sunrise, '03:19', 'the clock the endpoint wrote, unchanged in UTC');
    equal(parseYrSun(sunBody()).sunset, '16:47');
    equal(parseYrSun(sunBody(), 120).sunrise, '05:19', 'east-positive minutes shift the clock forward');
    equal(
        parseYrSun(sunBody({ sunrise: '2026-12-28T00:30:00+00:00' }), -60).sunrise,
        '23:30',
        'a shift before midnight wraps to the day before',
    );
    equal(
        parseYrSun(sunBody({ sunset: '2026-12-28T23:30:00+00:00' }), 120).sunset,
        '01:30',
        'and one past midnight wraps forward',
    );
    throws(() => parseYrSun('not json'), 'a body that is not JSON');
    throws(() => parseYrSun(JSON.stringify({ properties: {} })), 'a body with no times');
    throws(
        () => parseYrSun(JSON.stringify({ properties: { sunrise: { time: 'half past three' } } })),
        'a time the endpoint does not write',
    );
});

test('the fetch says what came back, and never throws', async () => {
    const good = await fetchYrForecast({
        location: HERE,
        get: async () => ({ status: 200, body: forecastBody() }),
    });
    ok(good.ok, 'a forecast is a success');
    contains(good.message, 'Now: 25.0 °C', 'and carries the report');

    const refused = await fetchYrForecast({
        location: HERE,
        get: async () => ({ status: 403, body: 'nope' }),
    });
    notOk(refused.ok, 'a refusal is not a success');
    contains(refused.message, '403', 'and says which status came back');
    contains(refused.message, 'User-Agent', 'with the reason the service usually refuses');

    const down = await fetchYrForecast({
        location: HERE,
        get: async () => {
            throw new Error('socket closed');
        },
    });
    notOk(down.ok, 'a connection that fails is not a success');
    contains(down.message, 'socket closed', 'and carries the error');

    const nonsense = await fetchYrForecast({
        location: HERE,
        get: async () => ({ status: 200, body: 'not json' }),
    });
    notOk(nonsense.ok, 'a body that is not a forecast is not a success');
    contains(nonsense.message, 'not a locationforecast', 'and says so');
});
