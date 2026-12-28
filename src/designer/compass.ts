/**
 * Degrees to a cardinal name -- the same table the board's weather module keeps, so the preview
 * names the wind as the glass will.
 *
 * Its own module because the weather items need it on the canvas side too, and the canvas bundle
 * must not pull in the forecast fetcher's HTTP half for one lookup table.
 */
export function cardinal(deg: number): string {
    const d = Math.floor(((deg % 360) + 360) % 360);
    if (d <= 11 || d >= 349) return 'N';
    if (d <= 33) return 'NNE';
    if (d <= 56) return 'NE';
    if (d <= 78) return 'ENE';
    if (d <= 101) return 'E';
    if (d <= 123) return 'ESE';
    if (d <= 146) return 'SE';
    if (d <= 168) return 'SSE';
    if (d <= 191) return 'S';
    if (d <= 213) return 'SSW';
    if (d <= 236) return 'SW';
    if (d <= 258) return 'WSW';
    if (d <= 281) return 'W';
    if (d <= 303) return 'WNW';
    if (d <= 326) return 'NW';
    return 'NNW';
}