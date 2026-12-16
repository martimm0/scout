/**
 * Field notes: what the park is like right now, in words.
 *
 * The game already knows a great deal the player never sees: what hour it is in
 * Pittsburgh, what is falling out of the sky, which flowers are open at this
 * hour, how many the player has yet to meet. A returning bee is handed a park
 * that is genuinely different from the one they left and told none of it.
 *
 * This turns that knowledge into two or three short lines, in the game's voice.
 * Every clause is derived, not written: the sky from the real weather, the bloom
 * line from `isActive` over each species' window, the "not met" count from the
 * save, the closing line from an unearned badge's own hint. It never scolds and
 * never sets a quota; it describes the place and trusts the player, the same way
 * the failure messages do.
 *
 * It is deliberately a pure module with no React and no store: it takes plain
 * values and returns plain notes, so the picker and the HUD share it and a test
 * can pin the hour and the sky and read the copy back.
 */

import { BADGES } from "../data/badges";
import { PLANTS, SOLO_PLANTS } from "../data/plants";
import { isActive, type Daylight } from "./daylight";
import type { Park } from "./park";
import { isInSeason, seasonFor, seasonWindow } from "./season";
import { SIGNS, OWL_PHASES } from "../data/signs";
import { allAreas } from "./park";
import { freshSnow, fungusFlush, toFahrenheit, type Weather } from "./weather";
import { isWinterMonth } from "./winter";

export type FieldNote = {
  /** Stable key for React and for tests. */
  id: string;
  text: string;
  /** What kind of line it is, so the two surfaces can style them apart. */
  tone: "sky" | "bloom" | "goal";
};

export type FieldNotesInput = {
  park: Park;
  daylight: Daylight;
  /** Pittsburgh's month, fractional. Decides what is in season. */
  month: number;
  weather: Weather;
  discoveredPlants: Record<string, boolean>;
  unlockedBadges: Record<string, boolean>;
  /**
   * Whether the party-only species are in the park with you.
   *
   * The card counts what is out there to find, so it has to agree with what was
   * actually scattered. Counting all the plants regardless told a solo player
   * there were eighteen flowers here they had not met when only sixteen exist
   * for them, which is the card promising something the park cannot produce.
   */
  inParty?: boolean;
};

/** The part of the day, worded to read after a season: "Summer morning". */
function dayPart(daylight: Daylight): string {
  switch (daylight.phase) {
    case "night":
      return "night";
    case "dawn":
    case "morning":
      return "morning";
    case "midday":
      return "midday";
    case "afternoon":
      return "afternoon";
    case "dusk":
      return "evening";
  }
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The plants that grow in this park and can actually be found right now. */
function plantsIn(park: Park, inParty: boolean) {
  return (inParty ? PLANTS : SOLO_PLANTS).filter((plant) =>
    plant.homes.some((home) => home.park === park.id),
  );
}

/**
 * A soft goal, pulled from an unearned badge's own hint.
 *
 * The hints already exist and are already written to intrigue rather than
 * instruct ("There is another park in this city"). We surface the most relevant
 * one instead of hiding it behind a badge the player cannot see. Preference goes
 * to a hint that fits the hour, because "the ephemerals are shut by lunchtime"
 * lands harder at eleven than at midnight.
 */
function softGoal(input: FieldNotesInput): FieldNote | undefined {
  const { unlockedBadges, daylight } = input;
  const unearned = BADGES.filter((badge) => !unlockedBadges[badge.id]);

  if (unearned.length === 0) {
    return undefined;
  }

  // Hour-fit first: a handful of badges are really about being out at the right
  // time, and their hints are the ones worth leading with when that time is now.
  const byHour: Partial<Record<string, string[]>> = {
    dawn: ["dawn-chorus"],
    night: ["glow", "night-shift", "foxfire"],
    dusk: ["night-shift"],
  };

  const preferred = byHour[daylight.phase] ?? [];

  const pick =
    unearned.find((badge) => preferred.includes(badge.id)) ??
    // Otherwise the earliest unearned badge, which tracks roughly with how far
    // along the player is, so a new bee gets "go somewhere" and a deep one gets
    // something obscure.
    unearned[0];

  return { id: `goal:${pick.id}`, text: pick.hint, tone: "goal" };
}

/**
 * Two or three lines about the park, right now.
 *
 * Order is sky, then what is out, then one thing to look for. Any of them may be
 * dropped: a park with nothing left to meet does not pretend otherwise, and a
 * fully-badged player gets no goal line.
 */
export function fieldNotesFor(input: FieldNotesInput): FieldNote[] {
  const { park, daylight, month, weather, discoveredPlants } = input;
  const inParty = input.inParty ?? false;
  const notes: FieldNote[] = [];

  /**
   * Celsius, and it stays Celsius, because the cold note below is a RULE.
   *
   * "Too cold for most bees to be out" is ten degrees Celsius, a real threshold.
   * Converting this local so the sentence above could read Fahrenheit would move
   * that threshold to about minus twelve and the note would never fire again. The
   * conversion happens at the point of display, once, and nowhere else.
   */
  const temperature = Math.round(weather.temperature);
  const season = seasonFor(month);

  // 1. The sky, and the season. "Fog, 57F. Summer morning in Frick Park."
  notes.push({
    id: "sky",
    text: `${weather.label}, ${Math.round(toFahrenheit(weather.temperature))}°F. ${cap(season)} ${dayPart(daylight)} in ${park.label}.`,
    tone: "sky",
  });

  const here = plantsIn(park, inParty);
  // In season this month, regardless of the hour; and of those, open right now.
  const inSeason = here.filter((plant) =>
    isInSeason(seasonWindow(plant.bloom), month),
  );
  const openNow = inSeason.filter((plant) =>
    isActive(plant.window, daylight.hour),
  );

  /**
   * Winter signs: what there is to find when there is nothing to pollinate.
   * Only the kinds this park has (Schenley has no goldenrod, so no galls), and
   * only in the months they are out. Said inside the "what is out" line when
   * nothing is in flower, because "only the fungi are out" stopped being true
   * the day the signs went in.
   */
  const SIGN_WORDS: Record<string, string> = {
    gall: "galls on the goldenrod",
    queen: "a queen below ground",
    pellet: "an owl pellet under its perch",
  };
  const signsHere = SIGNS.filter((sign) =>
    sign.homes.some((home) => home.park === park.id),
  );
  const winterSigns = isWinterMonth(month)
    ? signsHere.map((sign) => SIGN_WORDS[sign.id]).filter(Boolean)
    : [];
  const signsList =
    winterSigns.length === 0
      ? ""
      : `${winterSigns.slice(0, -1).join(", ")}${winterSigns.length > 1 ? " and " : ""}${winterSigns[winterSigns.length - 1]}`;
  let signsSaid = false;

  // 2. What is out. After dark, or out of the flowering season, "nothing" is a
  // fact and not a disappointment: it is the point of night, and the point of
  // winter. Each says which door will open, and when.
  if (daylight.phase === "night") {
    /**
     * DERIVED, like every other line on this card.
     *
     * This used to assert that nothing is open to pollinate after dark, without
     * consulting `openNow` at all. That was true for as long as every flower
     * was a daylight flower, and then three species shipped that open only
     * after dark: the card went on telling players there was nothing out there
     * while the evening primrose was open beside them. A card whose whole
     * purpose is to say what the park is doing right now must not be the one
     * thing in the game that is not looking.
     *
     * And the moth flowers are the ones that OPEN at dusk, a window that runs
     * past midnight. Witch-hazel is open after dark in December too, but only
     * because it never shuts; it is yellow and nothing sourced says it is
     * scented at night, so the moth flower sentence must not be about it.
     */
    const mothFlowers = openNow.filter((plant) => plant.window.from > plant.window.to);
    const stillOpen = openNow.filter((plant) => plant.window.from <= plant.window.to);
    const moths =
      mothFlowers.length === 0
        ? ""
        : mothFlowers.length === 1
          ? "One flower is open after dark, and it is a moth flower: pale, and scented only now. "
          : `${mothFlowers.length} flowers are open after dark, and they are moth flowers: pale, and scented only now. `;
    const still =
      stillOpen.length === 0
        ? ""
        : `${stillOpen.map((plant) => plant.commonName).join(" and ")} ${stillOpen.length === 1 ? "is" : "are"} still open in the dark. `;

    notes.push({
      id: "bloom",
      text:
        openNow.length === 0
          ? signsList
            ? `Nothing is open to pollinate after dark, but winter has left signs to read: ${signsList}. The fungi keep their own hours, and something out here is glowing.`
            : "Nothing is open to pollinate after dark. The fungi keep their own hours, and something out here is glowing."
          : `${moths}${still}The fungi keep their own hours too, and something out here is glowing.`,
      tone: "bloom",
    });
    signsSaid = openNow.length === 0 && signsList !== "";
  } else if (inSeason.length === 0) {
    notes.push({
      id: "bloom",
      text: signsList
        ? `Nothing is in bloom in ${season}. The flowers are done, but the fungi are out, and winter has left signs to read: ${signsList}.`
        : `Nothing is in bloom in ${season}. The wood is bare, the flowers are done, and only the fungi are out.`,
      tone: "bloom",
    });
    signsSaid = signsList !== "";
  } else if (openNow.length === 0) {
    notes.push({
      id: "bloom",
      text: "The flowers are in season but shut for the hour. Come back within the daylight and they will be open.",
      tone: "bloom",
    });
  } else {
    // Ephemerals shut by mid-afternoon in real life; if any open flower closes
    // early, say so, because it is the one bit of timing that actually costs you.
    const closingEarly = openNow.filter((plant) => plant.window.to <= 15);

    if (closingEarly.length > 0 && daylight.hour < 15) {
      notes.push({
        id: "bloom",
        text: `${openNow.length} flowers are open. The spring ephemerals among them shut by mid-afternoon, so those first.`,
        tone: "bloom",
      });
    } else {
      notes.push({
        id: "bloom",
        // One, since witch-hazel: in December it is the only flower out.
        text:
          openNow.length === 1
            ? `One flower is open right now: ${openNow[0].commonName}.`
            : `${openNow.length} flowers are open right now.`,
        tone: "bloom",
      });
    }
  }

  // A cold park is a quiet park: honeybees do not fly much below ten degrees, so
  // on a cold day you may genuinely have the place to yourself.
  if (temperature < 10 && daylight.phase !== "night") {
    notes.push({
      id: "cold",
      text: "Too cold for most bees to be out. You may have the flowers to yourself.",
      tone: "bloom",
    });
  }

  /**
   * The wood is flushing. This is the line that sends somebody looking down.
   *
   * It is the only thing the card says about weather that has already gone: the
   * mushrooms are answering the rain of last week, and without being told, a
   * player has no way to know that today's clear sky is the good day rather than
   * the wet one that made it.
   */
  const flush = fungusFlush(weather);

  if (flush > 0.55) {
    notes.push({
      id: "flush",
      text: "The wood is full of mushrooms after the rain. They come up a few days behind the weather, so this is that few days.",
      tone: "bloom",
    });
  } else if (flush > 0) {
    notes.push({
      id: "flush",
      text: "A few mushrooms are up after the rain, and more may follow.",
      tone: "bloom",
    });
  }

  // Something is in flower (witch-hazel in December), so the line above was
  // about that: the signs get one of their own.
  if (signsList && !signsSaid) {
    notes.push({
      id: "signs",
      text: `Winter has left signs to read as well: ${signsList}.`,
      tone: "bloom",
    });
  }

  // The owl, which says where. Beside the list, never instead of it: the owl
  // used to replace it at dusk, which hid the galls and the queen all evening.
  const owlHome = SIGNS.find((sign) => sign.id === "pellet")?.homes.find(
    (home) => home.park === park.id,
  );

  if (isWinterMonth(month) && owlHome && OWL_PHASES.has(daylight.phase)) {
    const area = allAreas(park).find((entry) => entry.id === owlHome.area);

    notes.push({
      id: "owl",
      text: `A great horned owl is calling${area ? ` in ${area.label}` : ""}. Its pellets are under the tree it calls from.`,
      tone: "bloom",
    });
  }

  if (freshSnow(weather) && signsHere.some((sign) => sign.id === "tracks")) {
    notes.push({
      id: "tracks",
      text:
        weather.falling === "snow"
          ? "Snow is still falling, and it is filling in whatever walked across it."
          : "New snow on the ground. Anything that has walked across it since has left a trail.",
      tone: "bloom",
    });
  }

  // 3. How much is left to meet here, then one thing to look for.
  const notMet = here.filter((plant) => !discoveredPlants[plant.id]).length;

  if (notMet > 0) {
    notes.push({
      id: "unmet",
      text:
        notMet === 1
          ? "One flower here you have not met yet."
          : `${notMet} flowers here you have not met yet.`,
      tone: "goal",
    });
  }

  const goal = softGoal(input);

  if (goal) {
    notes.push(goal);
  }

  return notes;
}
