import type { ParkId } from "../world/park";

/**
 * Winter signs: four things to find in the park when there is nothing to
 * pollinate, and do something with when you land on them.
 *
 * In winter the meadow is stalks. What is left to find is evidence: a swelling
 * on a dead goldenrod stem with a larva in it, a queen somewhere under the
 * ground, an owl's pellet under the tree it calls from, and a line of prints in
 * new snow. Each one is found the way a flower is (fly close), landed on the way
 * a flower is (Space), and has a short task the way a flower does. The task can
 * come to nothing, and when it works it tells you what happened there.
 *
 * **Not a species.** Plants and fungi are branched on all over the game, and the
 * plant counts open parks and award badges. A sign is none of those things, so
 * it has its own list, its own records (`signsFound`, `signsDone`), its own
 * journal tab and its own two badges, and it never moves a park door.
 *
 * **Rule 1, and what it cut.** Every line below is from the article its finding
 * names, read in full before it was written. Several of the best lines did not
 * survive that:
 *
 * - Wikipedia says chickadees and downy woodpeckers both break galls open. It
 *   does not say how to tell the two holes apart, so the game does not either:
 *   there is one finding, "a bird", not two.
 * - It says bumblebee queens spend the winter in diapause "generally below
 *   ground". It does not say leaf litter shelters them, or that waking one costs
 *   her anything. So the task is to find her and leave her, not to tuck her in,
 *   and the miss says only that you could not tell.
 * - It has no description of a deer's, a fox's or a rabbit's print as a print.
 *   What it does have: a cloven hoof is "a hoof split into two toes", a fox's
 *   forefoot print is 60 mm long, and a cottontail has large hind feet on hind
 *   limbs longer than its front ones. The prints are drawn from those and the
 *   question is asked from those.
 * - It does not say how far apart two galls, two queens or two owls are, or
 *   which corner of a park any of them prefers. Where they are placed is the
 *   game's, and nothing on screen claims otherwise.
 */

export type SignId = "gall" | "queen" | "pellet" | "tracks";

/** What you find when the task works. One of these is drawn at random. */
export type SignFinding = {
  id: string;
  title: string;
  body: string;
  source: string;
};

export type Sign = {
  id: SignId;
  /** On the tag and the card. */
  name: string;
  /** The subject, for the card and the journal. */
  commonName: string;
  scientificName: string;
  wikipedia: string;
  /** Where in each park it is. A park missing from here has none. */
  homes: { park: ParkId; area: string }[];
  /** How many in each home. */
  count: number;
  /** Under the name on the tag. */
  hook: string;
  /** The journal entry, once it is done. */
  fact: string;
  /** The journal, before it is. */
  hint: string;
  /** The button on the landing card. */
  action: { title: string; note: string };
  /** What the task is asking, over the task itself. */
  instruction: string;
  /** Seconds. */
  duration: number;
  /** The task's score, 0 to 1, has to reach this for it to work. */
  pass: number;
  findings: SignFinding[];
  /** When it does not work. Rule 3: what happened, and the next one. */
  miss: string;
  /** Every article this entry leans on, each checked to return 200. */
  sources: string[];
};

const GALL_FLY = "https://en.wikipedia.org/wiki/Goldenrod_gall_fly";
const GALL = "https://en.wikipedia.org/wiki/Gall";
const BUMBLEBEE = "https://en.wikipedia.org/wiki/Bumblebee";
const EASTERN_BUMBLEBEE = "https://en.wikipedia.org/wiki/Bombus_impatiens";
const OWL = "https://en.wikipedia.org/wiki/Great_horned_owl";
const PELLET = "https://en.wikipedia.org/wiki/Pellet_(ornithology)";
const SHREW = "https://en.wikipedia.org/wiki/Shrew";
const TRACK = "https://en.wikipedia.org/wiki/Animal_track";
const CLOVEN = "https://en.wikipedia.org/wiki/Cloven_hoof";
const DEER = "https://en.wikipedia.org/wiki/White-tailed_deer";
const FOX = "https://en.wikipedia.org/wiki/Red_fox";
const COTTONTAIL = "https://en.wikipedia.org/wiki/Eastern_cottontail";
const RABBIT = "https://en.wikipedia.org/wiki/Rabbit";

export const SIGNS: Sign[] = [
  {
    id: "gall",
    name: "Goldenrod gall",
    commonName: "Goldenrod gall fly",
    scientificName: "Eurosta solidaginis",
    wikipedia: GALL_FLY,
    // Galls go on the goldenrod, which grows in these two and not in Schenley.
    homes: [
      { park: "frick", area: "bowling-green" },
      { park: "highland", area: "lake-carnegie" },
    ],
    count: 3,
    hook: "A swelling on a dead goldenrod stem. Something may be wintering in it.",
    fact: "A gall is a swelling growth on a plant, and this one is the work of the goldenrod gall fly. Its larva spends the winter inside. In mid-September it chewed a narrow exit tunnel out towards the surface without opening the gall to the outside. The gall itself barely insulates it: the larva gets through the cold on its own, making sorbitol and glycerol, which lower the point at which its body fluids freeze. A mild winter is harder on it than a cold one. The adult fly comes out of the gall in spring.",
    hint: "On the standing goldenrod, in winter. Look for a swelling on the stem.",
    action: {
      title: "Look closer",
      note: "Turn it to what light there is and read what happened to it.",
    },
    instruction: "Turn the gall into the light, and hold it where a mark shows.",
    duration: 16,
    pass: 0.6,
    findings: [
      {
        id: "alive",
        title: "Still in there",
        body: "The larva is alive, at the end of the tunnel it cut in September, with the outside wall left whole. It comes out as a fly in spring.",
        source: GALL_FLY,
      },
      {
        id: "bird",
        title: "A bird got there first",
        body: "Broken open and empty. Black-capped chickadees and downy woodpeckers go for the larger galls, break them open, and take the larva out.",
        source: GALL_FLY,
      },
      {
        id: "wasp",
        title: "A wasp got there first",
        body: "Not a fly. One Eurytoma wasp injects its eggs straight into the gall fly's larva before the gall has even formed; another lays them into the gall itself.",
        source: GALL_FLY,
      },
      {
        id: "beetle",
        title: "A beetle got there first",
        body: "The larva of a beetle, Mordellistena unicolor, has burrowed in and eaten the gall from the inside. It usually kills the fly larva, though it does not need to.",
        source: GALL_FLY,
      },
    ],
    miss: "You could not get a clear look at it in the time. It will still be on the stem. Come back to it.",
    sources: [GALL_FLY, GALL],
  },
  {
    id: "queen",
    name: "A queen, below",
    commonName: "Common eastern bumblebee",
    scientificName: "Bombus impatiens",
    wikipedia: EASTERN_BUMBLEBEE,
    homes: [
      { park: "frick", area: "blue-slide" },
      { park: "schenley", area: "flagstaff-hill" },
      { park: "highland", area: "highland-gates" },
    ],
    count: 2,
    hook: "Somewhere under here, a queen is waiting out the winter.",
    fact: "Every bumblebee you met in summer belonged to a colony that lasts a single season. As the weather turns cold the workers and the drones die. What carries on is the young queens. They mate, feed hard to build up stores of fat for the winter, and then wait it out in a resting state, diapause, generally below ground. A common eastern bumblebee queen can survive a week under water, which may be what gets her through a flooded or waterlogged winter. In spring she comes back up.",
    hint: "Below ground, in winter. Hold still over the right spot.",
    action: {
      title: "Keep still",
      note: "Hold steady over the spot long enough to be sure she is there.",
    },
    instruction: "Keep the ring on her. Drift off and it slips.",
    duration: 15,
    pass: 0.65,
    findings: [
      {
        id: "found",
        title: "She is there",
        body: "A queen, alone, in diapause. Her colony is gone; the workers and the drones died when it turned cold. The fat she put on in the autumn is what she has until spring.",
        source: BUMBLEBEE,
      },
    ],
    miss: "You could not hold still long enough to tell. Leave the spot be and try again another time.",
    sources: [BUMBLEBEE, EASTERN_BUMBLEBEE],
  },
  {
    id: "pellet",
    name: "Owl pellet",
    commonName: "Great horned owl",
    scientificName: "Bubo virginianus",
    wikipedia: OWL,
    homes: [
      { park: "frick", area: "fern-hollow" },
      { park: "schenley", area: "junction-hollow" },
      { park: "highland", area: "allegheny-slope" },
    ],
    count: 1,
    hook: "Bones and fur, under the tree an owl calls from.",
    fact: "A great horned owl swallows its prey whole when it can, and six to ten hours later brings up a pellet of the bone and fur it cannot digest. Its pellets are very large, about eight to ten centimetres long. Most of what is known about what these owls eat comes from pellets found under their perches and around their nests, which is a way of learning a bird's diet without harming the bird. Its hunting runs longest in winter, and in most of North America it courts from October to December. At dusk it gives a few calls: a low ho-ho-hoo hoo hoo.",
    hint: "Under a perch, in winter. Listen for it after dusk.",
    action: {
      title: "Pick it apart",
      note: "Sort the bones from the fur, then say whose skull it is.",
    },
    instruction: "Pick out the bones. Leave the fur.",
    duration: 18,
    pass: 0.5,
    findings: [
      {
        id: "rodent",
        title: "A rodent",
        body: "Gnawing front teeth: a rodent. Rats, mice and voles, with rabbits and hares, are most of what a great horned owl eats.",
        source: OWL,
      },
      {
        id: "shrew",
        title: "A shrew",
        body: "Sharp, spike-like teeth rather than a gnawing pair at the front: a shrew, which is not a rodent at all. Great horned owls take at least eight species of shrew when the chance comes. In some shrews the exposed tips of the teeth carry iron and show dark red.",
        source: SHREW,
      },
    ],
    miss: "Too little of the skull to go on. There will be another pellet under that perch.",
    sources: [OWL, PELLET, SHREW],
  },
  {
    id: "tracks",
    name: "Tracks in the snow",
    commonName: "Tracks",
    scientificName: "",
    wikipedia: TRACK,
    homes: [
      { park: "frick", area: "environmental-center" },
      { park: "schenley", area: "schenley-oval" },
      { park: "highland", area: "riverside-flats" },
    ],
    count: 1,
    hook: "A line of prints in new snow. Something came this way.",
    fact: "A track is the imprint an animal leaves in soil, snow or mud, and it says who came by. A deer walks on a cloven hoof, a hoof split into two toes. A red fox's forefoot leaves a print about six centimetres long. An eastern cottontail has large hind feet, on hind legs longer than its front ones.",
    hint: "In new snow. They are only there for a few days after it falls.",
    action: {
      title: "Follow them",
      note: "Fly the trail to where it ends, and say who made it.",
    },
    instruction: "Who made these?",
    duration: 0,
    pass: 1,
    findings: [
      {
        id: "deer",
        title: "A white-tailed deer",
        body: "Two halves side by side: a cloven hoof, split into two toes. White-tailed deer are most active at dawn and dusk.",
        source: CLOVEN,
      },
      {
        id: "fox",
        title: "A red fox",
        body: "A paw print about six centimetres long. Walking, a red fox covers 25 to 35 centimetres a stride, and it has moved into many suburbs and cities.",
        source: FOX,
      },
      {
        id: "rabbit",
        title: "An eastern cottontail",
        body: "Two long prints and two small ones: big hind feet on hind legs longer than the front, which is what hopping is built on. In winter, with the leaves down, a cottontail keeps to woody cover. In Pennsylvania its main predator is the great horned owl.",
        source: COTTONTAIL,
      },
    ],
    miss: "It is still snowing, and the far end of the trail has filled in. Whatever made it is somewhere ahead. Try again when it stops.",
    sources: [TRACK, CLOVEN, DEER, FOX, COTTONTAIL, RABBIT],
  },
];

export const SIGNS_BY_ID = new Map(SIGNS.map((sign) => [sign.id, sign]));

/** What a track trail's prints look like, in words, for the question. */
export const PRINT_EVIDENCE: Record<string, string> = {
  deer: "Each print is two halves side by side, with a gap down the middle.",
  fox: "Each print is a pad and its toes, about six centimetres long.",
  rabbit: "Two long prints and two small ones, again and again.",
};

/** The animals a trail can be, in the order the question offers them. */
export const TRACK_ANIMALS = ["deer", "fox", "rabbit"] as const;

export type TrackAnimal = (typeof TRACK_ANIMALS)[number];

/**
 * When the owl is heard: "At dusk, the owl utters a few calls", and its calling
 * peaks after midnight. Not dawn: nothing read says so.
 */
export const OWL_PHASES = new Set(["dusk", "night"]);

/** What the record says when a sign's finding is known: `gall:bird`. */
export function findingKey(sign: SignId, finding: string) {
  return `${sign}:${finding}`;
}
