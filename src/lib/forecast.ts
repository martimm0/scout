import {
  fromWmoCode,
  FAIR_WEATHER,
  type Weather,
} from "@/features/game/world/weather";
import type { ParkId } from "@/features/game/world/park";
import { clamp01 } from "@/lib/math";

/**
 * The live weather over each park, for the home page: one Open-Meteo request
 * for all three, cached ten minutes on the server. The parks are a few miles
 * apart, so the skies are nearly the same sky; that is the city.
 */

/**
 * Where the parks are, from each one's Wikipedia article. Sourced, because a
 * remembered Frick sat eight kilometres west near downtown for months and nothing
 * looked wrong. Exported so `api/weather/route.ts` shares the one copy.
 */
export const PARK_COORDS: Record<ParkId, { lat: number; lon: number }> = {
  // https://en.wikipedia.org/wiki/Frick_Park
  frick: { lat: 40.4325, lon: -79.905 },
  // https://en.wikipedia.org/wiki/Schenley_Park
  schenley: { lat: 40.4344, lon: -79.9428 },
  // https://en.wikipedia.org/wiki/Highland_Park_(Pittsburgh)
  highland: { lat: 40.478, lon: -79.916 },
};

const PARK_ORDER: ParkId[] = ["frick", "schenley", "highland"];

export type ParkForecast = { park: ParkId; weather: Weather; live: boolean };

type UpstreamCurrent = {
  time?: string;
  temperature_2m?: number;
  weather_code?: number;
  cloud_cover?: number;
  wind_speed_10m?: number;
  precipitation?: number;
};

/** One park's current, from Open-Meteo's `current` block. */
function weatherFrom(current: UpstreamCurrent | undefined): Weather | null {
  if (!current || typeof current.weather_code !== "number") {
    return null;
  }

  const { condition, label } = fromWmoCode(current.weather_code);
  const precipitation = current.precipitation ?? 0;

  const weather: Weather = {
    condition,
    label,
    temperature: current.temperature_2m ?? FAIR_WEATHER.temperature,
    cloudCover: clamp01((current.cloud_cover ?? 0) / 100),
    wind: current.wind_speed_10m ?? 0,
    precipitation,
    falling:
      condition === "snow"
        ? "snow"
        : condition === "drizzle" ||
            condition === "rain" ||
            condition === "thunderstorm"
          ? "rain"
          : "none",
    intensity:
      condition === "thunderstorm"
        ? Math.max(0.7, Math.min(1, precipitation / 4))
        : Math.min(1, precipitation / 4),
    observedAt: current.time ?? "",
    // The home banner shows the sky, not the mushrooms, so it does not ask for
    // the rainfall history. Empty reads as a dry spell, which shows no flush.
    recentRain: [],
  };

  if (weather.falling !== "none" && weather.intensity < 0.15) {
    weather.intensity = 0.15;
  }

  return weather;
}

const fallback = (): ParkForecast[] =>
  PARK_ORDER.map((park) => ({ park, weather: FAIR_WEATHER, live: false }));

/**
 * How long to wait for Open-Meteo before settling for a fair day. A hung
 * request at build time could fail a deploy (Next allows sixty seconds). The
 * signal does not affect Next's data cache or its key, and Next drops it on
 * stale background refreshes, so this bounds only the cold fetch.
 */
export const UPSTREAM_TIMEOUT_MS = 5000;

export async function fetchParkForecasts(): Promise<ParkForecast[]> {
  const lats = PARK_ORDER.map((p) => PARK_COORDS[p].lat).join(",");
  const lons = PARK_ORDER.map((p) => PARK_COORDS[p].lon).join(",");

  const endpoint =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lats}&longitude=${lons}` +
    `&current=temperature_2m,weather_code,cloud_cover,wind_speed_10m,precipitation` +
    `&timezone=America%2FNew_York`;

  try {
    const response = await fetch(endpoint, {
      next: { revalidate: 600 },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (!response.ok) {
      return fallback();
    }

    // Multiple locations come back as an array, one location as an object. Fold
    // both to an array so the shape below is the same either way.
    const body = (await response.json()) as
      | { current?: UpstreamCurrent }
      | Array<{ current?: UpstreamCurrent }>;
    const list = Array.isArray(body) ? body : [body];

    return PARK_ORDER.map((park, i) => {
      const weather = weatherFrom(list[i]?.current);
      return weather
        ? { park, weather, live: true }
        : { park, weather: FAIR_WEATHER, live: false };
    });
  } catch {
    return fallback();
  }
}
