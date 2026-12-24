import type { Plant } from "../data/plants";
import { PLANTS } from "../data/plants";
import { isInSeason, seasonFor, seasonWindow } from "./season";

/**
 * Winter identification: naming a plant with nothing left to look at. In
 * summer the card hands you the name; in winter what is left is a shape at a
 * height in a habitat, and naming it from that is a real skill.
 *
 * The evidence is structural on purpose. A twig-and-bud key cannot be built
 * honestly (Wikipedia has a winter character for three of these and nothing
 * for the rest, and rule 1 forbids inventing them), so the question is asked
 * from build, height and habitat, with `Plant.winter` adding a sourced detail
 * where one exists.
 */

/** December, January, February: the months the game draws bare and snow-lying. */
export function isWinterMonth(month: number): boolean {
  return seasonFor(month) === "winter";
}

/**
 * Whether this plant still stands in winter. Woody plants do by definition; so
 * does a tall stalk still flowering into autumn (a winter meadow is full of
 * goldenrod skeletons). Spring ephemerals are excluded: they are gone above
 * ground by midsummer, and asking about one would teach a lie.
 */
export function standsInWinter(plant: Plant): boolean {
  if (plant.archetype === "tree" || plant.archetype === "shrub") {
    return true;
  }

  // A sourced winter character IS the evidence that it has a winter. Nothing
  // gets one of those unless somebody found a description of what it looks like
  // bare, which is not a thing that exists for a plant that is not there.
  if (plant.winter) {
    return true;
  }

  const bloom = seasonWindow(plant.bloom);

  // All-year is not a real bloom for anything in this data, and a window with no
  // end month cannot say whether it ran into the autumn.
  if (bloom.allYear) {
    return false;
  }

  /**
   * Taller than the bee (about 1.6 units), so there is a shape to read.
   * Conservative on purpose: milkweed and coneflower really do stand but are left
   * out rather than special-cased without a source. Missing one costs a question;
   * asking about a plant that has rotted away teaches a lie. A sourced `winter`
   * line qualifies either.
   */
  return plant.height >= 1.6 && bloom.to >= 9;
}

/**
 * Whether this plant is asking to be named, right now. One definition, because
 * the tag hides the name and the landing menu offers the question, and two
 * copies would drift. All five must hold:
 *
 * - a month it is standing in;
 * - not in flower (witch-hazel blooms into December);
 * - a plant that stands through winter;
 * - already met in leaf, so it is never a wall for a January arrival;
 * - not already named.
 */
export function askingWinterName(
  plant: Plant,
  month: number,
  /** Whether this player has met it in leaf, and whether they have already named it. */
  known: { met: boolean; named: boolean },
): boolean {
  return (
    isWinterMonth(month) &&
    !isInSeason(seasonWindow(plant.bloom), month) &&
    standsInWinter(plant) &&
    known.met &&
    !known.named
  );
}

/** Everything that stands through winter in a given park. */
export function winterStanding(park: string): Plant[] {
  return PLANTS.filter(
    (plant) =>
      plant.homes.some((home) => home.park === park) && standsInWinter(plant),
  );
}

/**
 * The options for one winter question: the answer, and three others.
 *
 * The wrong answers come from the SAME park and are all plants that also stand
 * through winter, because an option you could rule out by knowing it is not here,
 * or by knowing it has no winter form at all, is not a wrong answer, it is
 * padding. They are picked deterministically from the plant's own id so a species
 * asks the same question every time rather than rerolling until it is easy.
 */
export function winterOptions(
  answer: Plant,
  park: string,
  count = 4,
): Plant[] {
  const others = winterStanding(park).filter((plant) => plant.id !== answer.id);

  // Seeded from the answer's id: same board every time, different per species.
  let seed = answer.id.length * 131 + answer.height * 17 + 11;
  const next = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  const pool = [...others];

  for (let i = pool.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }

  const board = [answer, ...pool.slice(0, Math.max(0, count - 1))];

  for (let i = board.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    [board[i], board[j]] = [board[j], board[i]];
  }

  return board;
}

/**
 * What you have to go on: how it is built, how tall, and where it is standing.
 *
 * Written from the data the game already holds rather than from prose somebody
 * had to author per species, which is what keeps this honest for all twenty-odd
 * of them instead of the three with a sourced twig.
 */
const SHAPE: Record<Plant["archetype"], string> = {
  tree: "A bare tree, well over your head",
  shrub: "A woody shrub, many stems from the base",
  spike: "A single tall stalk, dead and standing",
  umbel: "A stout stalk branching into flat heads, all of it dry",
  daisy: "A dry stalk with the old flower heads still on it",
  low: "Low, and mostly gone",
};

export function winterEvidence(plant: Plant, park: string): string[] {
  const home = plant.homes.find((entry) => entry.park === park);
  const lines = [SHAPE[plant.archetype]];

  lines.push(
    plant.height >= 4
      ? "Far taller than anything else standing here"
      : plant.height >= 2.2
        ? "Head-high on a bee, and then some"
        : "About twice your own length, standing",
  );

  if (home) {
    lines.push(`Standing in the ${home.area.replace(/-/g, " ")}`);
  }

  // The sourced winter character, for the few that have one documented.
  if (plant.winter) {
    lines.push(plant.winter);
  }

  return lines;
}
