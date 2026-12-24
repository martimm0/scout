"use client";

import { useEffect, useState } from "react";
import { daylightAt, daylightForHour } from "../world/daylight";
import { pittsburghMonth } from "../world/season";
import { FAIR_WEATHER, type Weather } from "../world/weather";

/**
 * The park's clock and calendar: Pittsburgh's, not the player's, ticked once a
 * minute so the hour and the month roll over mid-flight. `?hour=` and
 * `?month=` pin them for tests, and a pinned value never moves.
 */
export function useParkClock(hour: number | undefined, forcedMonth: number | undefined) {
  const [daylight, setDaylight] = useState(() =>
    hour === undefined ? daylightAt() : daylightForHour(hour),
  );
  const [month, setMonth] = useState(() =>
    forcedMonth === undefined ? pittsburghMonth() : forcedMonth,
  );

  useEffect(() => {
    if (hour !== undefined) {
      return;
    }

    const tick = window.setInterval(() => {
      setDaylight(daylightAt());

      if (forcedMonth === undefined) {
        setMonth(pittsburghMonth());
      }
    }, 60_000);

    return () => window.clearInterval(tick);
  }, [hour, forcedMonth]);

  return { daylight, month };
}

/**
 * The weather over Pittsburgh. Starts fair and is replaced when the real
 * observation arrives, so a slow weather service never holds up the park.
 * Offline, the park keeps a fair day: no guess is better than a wrong one.
 */
export function useLiveWeather(forced: Weather | undefined): Weather {
  const [live, setLive] = useState<Weather>(FAIR_WEATHER);

  useEffect(() => {
    if (forced) {
      return;
    }

    let mounted = true;

    const pull = async () => {
      try {
        const response = await fetch("/api/weather");

        if (!response.ok) {
          return;
        }

        const body = (await response.json()) as { weather: Weather };

        if (mounted && body.weather) {
          setLive(body.weather);
        }
      } catch {
        // Offline.
      }
    };

    void pull();

    // Upstream moves every fifteen minutes and the route caches for ten.
    const tick = window.setInterval(pull, 10 * 60_000);

    return () => {
      mounted = false;
      window.clearInterval(tick);
    };
  }, [forced]);

  return forced ?? live;
}
