import { fungusFlush, isPrecipitating, type Weather } from "./weather";

/**
 * The skies worth having been there for: the uncommon ones, remembered in the
 * journal when you were actually flying through them. Three rules:
 *
 * - **The real observation, never a roll.** A weather moment is evidence of a
 *   real afternoon.
 * - **Waited for, never missed.** Pittsburgh gets each of these every year.
 * - **Nothing is gated on one.** They earn badges; a player cannot make it rain.
 */

export type WeatherMoment = {
  id: string;
  /** What the journal calls it. */
  name: string;
  /** What you were in the middle of, said once you have it. */
  description: string;
  /** What it takes, for somebody who has not had it yet. */
  hint: string;
};

export const WEATHER_MOMENTS: WeatherMoment[] = [
  {
    id: "thunderstorm",
    name: "Caught in the Storm",
    description:
      "Thunder over the park, and the far bank of the creek gone. A bee this size does not fly in it, and neither should you have been.",
    hint: "Be in the park when it is actually thundering over Pittsburgh.",
  },
  {
    id: "fog",
    name: "The Park in Fog",
    description:
      "Fog closed the wood down to a few dozen feet. You had to fly low and follow the trails, because there were no landmarks left to steer by.",
    hint: "Fog closes the park down to almost nothing. Be here for one.",
  },
  {
    id: "snowfall",
    name: "Snow Falling",
    description:
      "Snow coming down over Frick. Nothing is in bloom, nothing is open, and it is one of the best-looking afternoons the park has.",
    hint: "Be in the park while snow is actually falling on Pittsburgh.",
  },
  {
    id: "hard-freeze",
    name: "Hard Freeze",
    description:
      "Well below freezing. Nothing was flying but you, and you were shivering to do it, the way a real bee warms its flight muscles before it can move at all.",
    hint: "Come out on a genuinely bitter day, several degrees below freezing.",
  },
  {
    id: "downpour",
    name: "A Proper Soaking",
    description:
      "Rain hard enough to fly heavy in. Somewhere under it the mycelium is taking a long drink, and in a few days the wood will be full of mushrooms.",
    hint: "Fly through real rain, the heavy kind rather than a drizzle.",
  },
  {
    id: "flush",
    name: "The Wood Flushing",
    description:
      "You came out in the few days after a soaking, when the mushrooms answer it. This is the one that has nothing to do with the sky you flew under.",
    hint: "Mushrooms come up a few days behind the rain. Be here for those days.",
  },
];

/**
 * Which moments the park is in now, as ids (the save keeps ids, so the list can
 * grow without a migration). Thresholds match what the player sees: a hard
 * freeze is below -5 C, and a downpour is the intensity already drawn as hard
 * rain.
 */
export function momentsNow(weather: Weather): string[] {
  const found: string[] = [];

  if (weather.condition === "thunderstorm") {
    found.push("thunderstorm");
  }

  if (weather.condition === "fog") {
    found.push("fog");
  }

  if (weather.falling === "snow") {
    found.push("snowfall");
  }

  // Celsius, like everything the biology reads. Minus five is a real freeze
  // rather than a chilly morning.
  if (weather.temperature <= -5) {
    found.push("hard-freeze");
  }

  // Rain you would notice, not a drizzle. `isPrecipitating` keeps snow out of it.
  if (
    isPrecipitating(weather.condition) &&
    weather.falling === "rain" &&
    weather.intensity >= 0.5
  ) {
    found.push("downpour");
  }

  if (fungusFlush(weather) > 0.55) {
    found.push("flush");
  }

  return found;
}
