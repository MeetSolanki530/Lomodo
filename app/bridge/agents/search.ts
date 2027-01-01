import { fetchText, plain, readPage } from './web.ts';

export interface Found { title: string; url: string; about: string }

/** The results on a page of DuckDuckGo, without its advertisements. */
export function resultsOf(html: string): Found[] {
  return html.split(/<div class="result results_links/).slice(1).filter((part) => !/^[^>]*result--ad/.test(part)).flatMap((part) => {
    const [, link = '', title = ''] = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(part) ?? [];
    const about = /class="result__snippet"[^>]*>([\s\S]*?)<\/a>/.exec(part)?.[1] ?? '';
    const to = /[?&]uddg=([^&]+)/.exec(link.replaceAll('&amp;', '&'))?.[1];
    let url: string;
    try { url = to ? decodeURIComponent(to) : new URL(link, 'https://duckduckgo.com').href; } catch { return []; }
    return title && /^https?:\/\//.test(url) && !/^https?:\/\/([\w-]+\.)*duckduckgo\.com\//.test(url) ? [{ title: plain(title), url, about: plain(about) }] : [];
  });
}

/** Wikipedia answers when the search does not. */
async function encyclopedia(words: string, signal: AbortSignal): Promise<Found[]> {
  const { text } = await fetchText(`https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: 'query', list: 'search', srsearch: words, srlimit: '5', format: 'json' })}`, signal);
  const found = (JSON.parse(text) as { query?: { search?: { title: string; snippet: string }[] } }).query?.search ?? [];
  return found.map(({ title, snippet }) => ({ title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replaceAll(' ', '_'))}`, about: plain(snippet) }));
}

const today = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export async function searchWeb(words: string, signal: AbortSignal): Promise<string> {
  const wanted = words.trim().slice(0, 300);
  if (!wanted) throw new Error('There are no words to search for.');
  let from = '';
  let found = await fetchText(`https://html.duckduckgo.com/html/?${new URLSearchParams({ q: wanted })}`, signal).then(({ text }) => resultsOf(text), (error) => { if (signal.aborted) throw error; return []; });
  if (!found.length) { found = await encyclopedia(wanted, signal); from = ' in Wikipedia, because the web search did not answer'; }
  if (!found.length) throw new Error(`Nothing was found for "${wanted}". Try fewer or other words.`);
  return `Found on ${today()}${from} for "${wanted}":\n\n${found.slice(0, 6).map(({ title, url, about }, i) => `${i + 1}. ${title}\n${url}\n${about}`).join('\n\n')}\n\nThese are only short excerpts. Open an address with read_web_page when more is needed.`;
}

/** The address of a video in any of its forms, or null. */
export function videoAddress(given: string): string | null {
  const text = given.trim();
  const id = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s#]*&)?v=|shorts\/|live\/|embed\/))([\w-]{11})/i.exec(text)?.[1] ?? (/^[\w-]{11}$/.test(text) ? text : null);
  return id && `https://www.youtube.com/watch?v=${id}`;
}
export async function aboutVideo(given: string, signal: AbortSignal): Promise<string> {
  const address = videoAddress(given);
  if (!address) throw new Error(`'${given.slice(0, 200)}' isn’t the address of a YouTube video.`);
  const text = await readPage(address, signal);
  if (!text.startsWith('Video on YouTube:')) throw new Error('This video is private, was deleted, or is only for signed-in people.');
  return `${text}\n\nThis is all that its public page tells. What is said in the video is not known. Say so, and do not make it up.`;
}

/** What the numbers of the World Meteorological Organization mean, as Open-Meteo lists them. */
const SKY: [number, string][] = [[0, 'clear sky'], [1, 'mainly clear'], [2, 'partly cloudy'], [3, 'overcast'], [48, 'fog'], [57, 'drizzle'], [65, 'rain'], [67, 'freezing rain'], [77, 'snow'], [82, 'rain showers'], [86, 'snow showers'], [99, 'thunderstorm']];
const sky = (code: number) => SKY.find(([most]) => code <= most)?.[1] ?? 'unknown';
interface Forecast { current: Record<string, number>; daily: Record<string, (number | string)[]> }
export async function weatherIn(place: string, signal: AbortSignal): Promise<string> {
  const wanted = place.trim().slice(0, 100);
  // Only the name of the town is known there: "Pune, India" finds nothing.
  const [town = '', ...rest] = wanted.split(',').map((p) => p.trim());
  const { results = [] } = JSON.parse((await fetchText(`https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: town, count: '10', language: 'en' })}`, signal)).text) as { results?: { name: string; country?: string; admin1?: string; country_code?: string; latitude: number; longitude: number }[] };
  const said = rest.join(' ').toLowerCase();
  const here = (said && results.find((r) => [r.country, r.admin1, r.country_code].some((n) => n && (said.includes(n.toLowerCase()) || n.toLowerCase().includes(said))))) || results[0];
  if (!here) throw new Error(`There is no place '${wanted}'. Give the name of a town, in English.`);
  const { current: now, daily } = JSON.parse((await fetchText(`https://api.open-meteo.com/v1/forecast?${new URLSearchParams({ latitude: String(here.latitude), longitude: String(here.longitude), timezone: 'auto', forecast_days: '7', current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max' })}`, signal)).text) as Forecast;
  const day = (i: number) => `${['Today, ', 'Tomorrow, '][i] ?? ''}${new Date(`${daily.time![i]}T12:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })}: ${sky(Number(daily.weather_code![i]))}, ${daily.temperature_2m_min![i]} to ${daily.temperature_2m_max![i]} °C, rain ${daily.precipitation_sum![i]} mm (chance ${daily.precipitation_probability_max![i] ?? 0}%), wind up to ${daily.wind_speed_10m_max![i]} km/h`;
  return `Weather in ${[here.name, here.admin1, here.country].filter(Boolean).join(', ')}, from Open-Meteo.\nNow: ${sky(now.weather_code!)}, ${now.temperature_2m} °C, feels like ${now.apparent_temperature} °C, humidity ${now.relative_humidity_2m}%, rain ${now.precipitation} mm, wind ${now.wind_speed_10m} km/h.\n${daily.time!.map((_, i) => day(i)).join('\n')}`;
}
