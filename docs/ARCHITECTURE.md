# Scout: architecture

How the thing is put together, and why it is put together that way. For what the
game IS, see [GAMEPLAN.md](GAMEPLAN.md). For how the data is shaped, see
[DATA.md](DATA.md).

## Stack

- **Next.js (App Router), React, TypeScript.** No Tailwind: CSS Modules, and a
  small set of design tokens in `globals.css`. Scoping is per file, which is
  worth remembering when hunting dead rules: `styles.stage` appears in four
  stylesheets and means something different in each, so a class is only unused if
  it is unused in **the files that import its own sheet**. Grepping the whole tree
  gives false negatives and hides the dead ones; grepping a single importer misses
  that some sheets have several. Rules reached through `styles[variant]`, as the
  Button's do, look dead to any grep and are not.
- **three.js + React Three Fiber + drei.** The scene uses R3F's *imperative*
  root (`createRoot` / `configure` / `render`) rather than `<Canvas>`, because
  the game needs to own its own sizing and lifecycle.
- **postprocessing + n8ao**, for the Ultra detail setting and nothing else: the
  lens, the bloom, the ambient occlusion. Neither is loaded into a frame on Low
  or High (section 1b).
- **Zustand** for game state, with `persist` to localStorage.
- **Auth.js v5** with Google, JWT sessions.
- **Neon Postgres** via `@vercel/postgres`.
- **Cloudflare Workers + Durable Objects** for garden parties, via
  [`partyserver`](https://github.com/cloudflare/partyserver). This is the one
  piece that does not run on Vercel: a room needs a socket that outlives a
  request, and a serverless function does not have one. `wrangler dev --local`
  in development, a deployed Worker in production.

  It was written against PartyKit's hosted platform first, and that platform is
  full: `partykit.dev` has hit Cloudflare's limit of 10,000 custom domains per
  zone, so no new project can be deployed to it. The port cost very little,
  because everything that matters was already in pure modules (the board
  rules, the quip state machine, the table transitions, the protocol) and only
  the shell of `party/garden.ts` had to change.
- **Web Audio**, synthesized. No audio files. The engine is module state, so the
  scene applies the sound settings (not the toggle, which sits in a panel that
  can be closed and starts closed at a party) and stops everything on unmount:
  the site navigates client side, and the park's music used to play on over
  Pocket. Turning sound on starts the ambience for the area you are standing
  in, which used to wait until you crossed into another. `music.spec.ts`.
  The ambience sits behind its own highpass wall (450Hz, under the lowest wind;
  the music's is 300Hz), because the wind's bandpass wanders low and its bottom
  half reached the output.
  `audio-spectrum.spec.ts`.
- **Playwright** across Chromium, Firefox and WebKit, plus `phone` and `tablet`
  projects with `hasTouch` for the touch controls. Those two are Chromium only,
  because the GL flags that make the canvas render headless are Chromium's: they
  prove the controls, not iOS Safari, which still wants a real device.

Everything runs on a fresh clone with an empty `.env`. With no Google client and
no database the game is fully playable in "local mode": progress lives in
localStorage, sign-in is hidden, and nothing on screen promises a feature that is
not there. That is a hard requirement, not a nicety, and it is why every
integration is behind a `configured` boolean rather than an assumption.

## The shape

```
src/
  app/                      routes and API
    api/
      auth/[...nextauth]/   Auth.js
      progress/             the save file (GET, POST)
      photos/, photos/[id]/ the album
      weather/             the real Pittsburgh sky, cached
    play/ journal/ customize/ profile/ about/ credits/ offline/
  components/ui/            Button, Card, the generic furniture
  features/
    auth/components/        sign-in, the gate
    game/
      audio/                sound.ts: music, ambience, effects
      components/           game-scene.tsx (the shell), every overlay, the touch pad
        scene/              the GL root, ScoutScene, flight input, the frame loop's parts
        hud/                controls, stats, debug readout, pollinator preview
      data/                 plants, fungi, trivia, badges, photos, accessories
      hooks/                media queries, keys, the park's clock and sky, photos
      models/               voxel builders: bee, flora, fungi, landmarks
      state/                game-store, cloud-sync, merge (shared with the save
                            route), photo-store, progression,
                            virtual-input (the touch bridge)
      world/                terrain, scatter, collision, daylight, season, weather
        parks/              one file per park, plus props and obstacles
  lib/                      auth, env, accounts, progress, photos, analytics
```

## The load-bearing ideas

### 1. Models are data, not code

Nothing in this game is a 3D asset. Every model is authored as **layered ASCII
text art** and compiled to merged geometry with colour and ambient occlusion
baked into vertex colours.

```ts
head: {
  palette: { B: "body", D: "dark", E: "eye" },
  layers: [
    [".DDDD.",
     "DDDDDD",
     "DEEDEE",   // big eyes, set wide: this is where the cuteness lives
     ".DDDD."],
  ],
}
```

Editing the bee means editing a picture, not tweaking forty `position={[0.32,
0.16, -0.08]}` triples. `buildVoxelGeometry` compiles the text art (the bee, the
accessories).

Everything that is not text art is drawn on a **voxel canvas**
(`models/voxel-grid.ts`). A model is described in world units by stamping shapes
into a grid: `ball`, `limb`, `column`, `blade`, `box`. The voxel size belongs to
the grid, not to the model, so one description compiles at two resolutions, and
that is what the quality setting is (below). `build()` drops hidden faces, shades
every visible corner by what crowds it (the rule the bee always used), and merges
flat runs of one colour and one shade into single quads. The merge is what makes
fine voxels affordable: a trunk is a few dozen quads, not a few thousand.

Three things follow from the merge and are easy to break:

- **Speckle is expensive.** A face that differs from its neighbour cannot merge
  with it. `mottle` is three tones and no more; `patches` varies a colour in
  block-sized cubes so a hundred-unit bridge still merges; a paint rule that
  flecks single voxels can triple a model's cost.
- **Shaded faces do not merge with clear ones.** Grass blades are placed two
  cells apart for exactly this reason, and it is a third of the lawn's cost.
- **`grounded: true`** leaves out the faces looking down from the lowest layer,
  for anything standing on the ground.

`e2e/models.spec.ts` builds every model in Node, with no browser, and holds each
to a triangle budget at both qualities.

**Every species has a form of its own.** There were six plant shapes for
forty-three plants and six fungus shapes for twenty-one fungi, so a trillium and
a bloodroot were one model in two whites, in a game about telling them apart.
`models/plant-forms.ts` and `models/fungus-forms.ts` hold one function per
species, assembled from a shared kit (`models/plant-kit.ts`: `stem`, `leaves`,
`petals`, `bell`, `tube`, `cluster`, `spire`, `canes`). Each is built round the
feature you would point at in the field: the milkweed's ball of flowers and its
warty pod, the mayapple hiding its one flower under two umbrellas, the ink
dripping off a shaggy mane. A form returns its **perch**, the point a bee sets
down on, which is not always the top: the mayapple's is in the fork.
`models.spec.ts` fails if a species has no form, or if two species share a
silhouette once size and colour are divided out.

`/dev/models` (development only, 404 in production) lays every model out side by
side: `?set=plants|fungi|foliage|landmarks|pollinators`, `?quality=high|low`,
and `?only=`, `?cols=`, `?turn=` for a closer look. It is how sixty-four species
get checked without sixty-four flights.

**Two qualities, and a third on top.** `settings.quality` is `"high"`, `"low"`,
`"ultra"`, or unset, meaning whatever suits the device: high for a mouse, low
for a thumb (`useQuality`). Nothing ever defaults to Ultra. The player's switch
is "Detail" in the settings (the gear on the Controls panel) and the touch tray, and `?quality=` pins it
for a test. Ultra is High's park lit and shaded differently, with its own
switch, and has a section to itself (1b); `isFine(quality)` is the question
most code actually wants to ask, and it is true of both.

| | High | Low |
|---|---|---|
| Plants, fungi, foliage | fine voxels, roughened surfaces, speckle | the same forms in larger blocks, plain |
| Trees | three variants of each kind | one |
| Pollinators | the text art at four times its resolution, corners rounded twice, fur in two tones (`refineLayers`) | the text art as drawn |
| Landmarks | boxes dropped on a voxel grid and dressed by material: glazing bars, boards, shingles, masonry | the boxes as authored |
| Ground | voxel columns two units square, stepped a unit at a time, with turf or earth risers | the smooth four-unit facets |
| Ground cover | wildflowers, tufts, fallen leaves, stones; nearly twice the grass | none; the old lawn |
| Tree shadows | cast, by a coarse stand-in for each tree (`buildFoliageShadow`) | not cast |

Low is **held to what the park cost before the fine models existed**, because
Low is what a phone runs. `quality.spec.ts` asks the renderer how many triangles
it drew and compares it with the figure measured on the commit before
(236,486 for Frick), plus whatever has been planted in view since, counted from
that species' own geometry: four witch-hazel shrubs since it started growing
alone. The promise is about the detail, not a freeze on the park. High is roughly
sixteen times that, about 3.9 million triangles, and holds 120 frames a second on the machine it was authored on with
the odd dropped frame; nothing has measured it on a phone, which is why a phone
does not start there.

**High is offered, not imposed.** `QualityGuard` watches the frame rate for four
seconds after the park has finished sharpening, and if it cannot hold about
thirty it switches the park to Low and says so on the moments line. Once, and
only when nobody has chosen: a player who picked High keeps it, a pinned test
keeps its pin, and it never runs under automation (`navigator.webdriver`),
where a slow software renderer would rebuild the park in the middle of a test.
The rate is the TYPICAL frame's, the middle one by length (`world/pace.ts`),
not the number of frames that arrived. A page that is not really being shown
(a window behind another, a pane put away) is still handed frames, in short
bursts with long gaps or at exactly one a second, and each of those frames is
as quick as ever. Counted per second that is a slow machine, and it dropped
the park to Low on a fast computer whose window was simply not in front. The
middle frame of a burst is short; the middle frame of a slow machine is long.
A frame of most of a second or more is not counted at all, since one a second
is the cadence a browser gives a page in the background. That line was a
quarter of a second at first, which threw away every frame of a machine
drawing four a second: the one machine the guard most needs to catch was the
one it could never see.

**The fine ground is drawn lower than the real one, and what stands on it is
drawn to match.** `terrainHeight` is a smooth field, and it is what the flight
floor, the collisions and every scatter are measured against at either quality.
High draws it as flat-topped columns a whole unit at a time (`columnTop`, the
same sum `buildTerrainGeometry` uses), so on the flat the drawn ground is up to
a unit under the real one, and at the foot of a steep bank a step can stand a
little over it. `groundDrop(x, z, quality)` is that difference, zero on Low,
and everything that has to look as if it stands on the ground adds it when it
draws: foliage, grass and pebbles (`standing` in `frick-park.tsx`), each
flower and fungus, its seed head, its visitors and the perch the bee lands on
(`plantDrop`, kept per plant), the bee's height shadow, and the floors the
drawn bee and the camera are kept above. Nothing that decides where a thing
IS reads it: finding, landing and bumping are the same at both qualities, which
is what lets one set of flight tests cover both. Before this the flowers
hovered over the steps by up to half a unit and the grass by as much again.
`world-art.spec.ts` reads every planted thing out of the scene and checks none
is over its column.

**The park arrives coarse and sharpens** (`hooks/use-progressive.ts`). Compiling
every fine model on load froze the page for seconds before the first frame;
on Firefox the canvas was not there yet when a test went looking for it. So
everything is built at Low first, which is quick, and the park is on screen and
flyable at once. The High versions are then compiled one at a time between
frames and swapped in a few at a time. `document.documentElement.dataset
.scoutBuilding` is the number still to do, and a spec that counts triangles at
High waits for it to reach zero. Landmarks are compiled only for the park being
flown; every park used to build all three parks' worth.

Three things about the swap that each went wrong once:

- **An instanced mesh is remounted with its model**, because it keeps the count
  it was built with, and a new one starts with every instance at the origin. So
  the effect that lays the instances out depends on the geometry as well as the
  placements. Grass hands over the same placements array every render, and
  until the geometry was in that list the whole lawn was stacked on one spot at
  the middle of the map as soon as the fine blade arrived.
- **Leaving High lets go of the fine set as well as disposing it.** The hook
  used to keep it in state, and since the Low set under it had not changed it
  still looked current: back on High the scene was handed the disposed models,
  the renderer uploaded them again, the fresh build replaced them, and nothing
  was left holding the first lot to free it. A whole park of geometry per round
  trip. `quality.spec.ts` counts what the renderer holds across two of them.
- **One model that throws does not stop the pump.** The queue is the page's,
  not the model's, and a stalled one would leave the park coarse and
  `scoutBuilding` above zero for good.

**Colours go to the mesh once.** `Color.set("#hex")` already converts sRGB to the
linear space the renderer works in. Every vertex-colour path used to convert a
second time on top, so every model was drawn far darker and more saturated than
its palette (a `#5f8a4e` leaf came out near black) and the lights were turned up
to around five times the physically sensible total to compensate. The second
conversion is gone, the lights in `daylight.ts` are back near a sum of pi, and a
palette entry now looks like itself. If a model ever looks crushed and inky,
somebody has added `convertSRGBToLinear()` to a colour that had already been
`set`.

The pipeline is **axis-aligned on purpose**. `Box` has no rotation. When the
reservoir wanted a ring, it got a stair-stepped circle of axis-aligned segments
rather than a rotation parameter threaded through every model in the game. In a
park built out of cubes, a stair-stepped circle is the honest answer.

Because the colour is baked into the mesh, **the season is the wood turning, not a
light**. `Terrain` and `Foliage` (`frick-park.tsx`) mix the geometry's vertex
colours toward a seasonal target (`seasonLook`) once when the month rolls over:
gold and rust in October, bare grey-brown and snow-white in January, fresh green
in spring. The scatter placements never change, only the colour, so it is a cheap
pass over the colour attribute rather than a rebuild of the world.

That rebuild-on-the-month is why the look is sampled at the month's **middle**
(`lookForMonth`) rather than its first day. One sample has to stand for the whole
month, and the seasonal curves are ramps and bumps: the snow bump is zero at both
of its ends, so sampling the first of the month left December with no snow on the
ground for all thirty-one days of it. The winter index also has to be stitched
across the turn of the year, because December is month 12 and January is month 1,
and getting that a month out sent the index straight over the point where the snow
peaks. Between the two, the game rendered snow in January and nowhere else, and
nothing about it threw or looked obviously wrong. `season.spec.ts` asserts the
shape of the curve and that every winter month has white ground.

### 1a. The park moves on the graphics card

Nothing rooted used to move: the grass stood to attention in a thunderstorm.
`world/wind.ts` holds three shared uniforms (`time`, `strength`, and `flow`, the
water's clock) which the scene writes once a frame, and three shader patches that
read them:

- **`sway(material, height, amount)`** bends vertices by how high up their own
  model they are, squared, so roots stay put and tips travel. Each instance takes
  its phase from its own position, or the whole meadow nods in unison. Applied to
  the foliage kinds listed in `SWAY` (`models/foliage.ts`) and to every plant.
  Rocks, logs, stumps and fungi do not sway.
- **`flap(material, body, speed, amount)`** beats the wings of the small
  creatures (`models/creatures.ts`), which are drawn wings out along X so one
  line of shader can do it.
- **`ripple(material)`** cuts the creek's single quad into two-unit blocks in the
  fragment shader and lights a block when two slow waves agree, so glints drift
  downstream in steps. Still one quad: it costs a phone what the flat sheet did.

All of it is free on the CPU, which is the point: a gale costs a phone the same
as a calm. `strength` is zero and `flow` stops under `prefers-reduced-motion`.

The rest of the same pass:

- **The sky is painted, in bands** (`sky-dome.tsx`). It was a physical sky
  model, which at noon is a pale haze the colour of the fog under it. The dome
  takes the fog's colour at the horizon, so the far edge of the park still
  dissolves into it, and climbs to blue in ten flat steps. It warms at the rim
  under a low sun, greys under cloud and goes navy at night. The sun is a
  square.
- **A second, cool light** comes from the side the sun is not on, with no
  shadows of its own, so the shaded side of everything is not one flat dark.
- **Shade is baked into the ground.** `buildTerrainGeometry(quality, shades)`
  darkens faces under trees, shrubs, rocks and logs, so even Low, which casts no
  tree shadows, has trees that sit on the ground rather than float over it. High
  also casts real shadows from trees and draws the ground on a 2-unit grid
  rather than a 4-unit one.
- **Clouds wrap one at a time.** They were one group that snapped back 680 units
  together every few minutes. Each now crosses the sky on its own and shrinks to
  nothing at the edge, in one instanced draw.
- **The waterline is dressed** on High with pebbles and lily pads
  (`world/shoreline.ts`, `models/shore.ts`).
- **Snow lies on top faces.** `tintGeometry` reads the normal: tops take most of
  the snow and sides a dusting.

`world-art.spec.ts` covers these. The creek is checked by reading the flow
uniform out of the program the renderer compiled, not by diffing pixels: the
camera bobs with the bee, so the creek changes on screen whether it is running
or not, and a pixel test of it measures the bee.

### 1b. Ultra: the park, photographed

Ultra is the third detail setting. The blocks, the colours and the shapes are
High's. What changes is how they answer the light and what happens to the
picture afterwards, the aim being a photograph of a model on a table rather
than a drawing of one. It is opt-in, desktop only, and everything it adds is
mounted when it is on and gone when it is off, so Low and High pay nothing.

**The picture goes through a lens** (`components/ultra-pipeline.tsx`). The
scene is drawn into a floating-point buffer and then, in order:

- **Ambient occlusion** (`n8ao`, half resolution). Where two blocks meet, less
  sky can see in. This is what sits a tree on the ground.
- **Steadying** (`ultra-temporal.ts`). Each frame is drawn a fraction of a
  pixel off from the last, in a fixed eight-frame pattern, and blended into a
  running picture of the frames before it, read back from where each pixel
  WAS on screen (its depth says where it is in the park). The history is held
  to the range of the pixels round it now, so a wing or a leaf in the wind
  does not leave a ghost, and the result is sharpened slightly on the way
  out, never on the way into the history. This replaced smoothing each frame
  on its own, which cannot stop a thin edge crawling from one frame to the
  next. The offset is on the camera itself (`camera.view`), and is cleared
  when Ultra is.
- **Depth of field**, focused on the bee. The library's lens blurs from the
  focal plane outward, which softened the bee's own wings, so its shader is
  patched to give a zone that is simply sharp (`focusSharp`) before the
  falloff. Flying, that zone is seventy units either side, because the game
  cannot blur the flowers it is asking you to find. Landed, the lens eases in
  to seven and the far bank melts.
- **Shafts of light** from the sun (found in the scene by `userData.sun`),
  faded out at night and under cloud.
- **Bloom** on whatever is brighter than white, then **filmic tone**, a small
  **saturation and contrast** grade, and a **vignette**.

It takes the frame over with `useFrame(..., 1)`, which is why it is a component
and not a flag. `document.documentElement.dataset.scoutUltra` is `"on"` while
it is drawing, and in development `window.__scoutUltra` holds the pipeline for
the specs and for tuning.

**The materials are physical** (`world/surface.ts`). `surface(quality, look,
geometry)` is the one place a vertex-coloured model gets its material: the
matte Lambert on Low and High, exactly as before, and on Ultra a
`MeshStandardMaterial` with one shader patch that does all of this:

- **A roughness, and the sky.** `LOOKS` says what each kind of thing is made
  of. The sky lights it: `SkyLight` (`sky-dome.tsx`) paints a small smooth copy
  of the sky with the ground's colour under it, blurs it into an environment,
  and the two flat lamps that stand in for the sky elsewhere are turned most
  of the way down (and back up at night, when a true night sky would light
  nothing and the fungi still have to be found).
- **What each block is made of** (`models/made.ts`). One material for a whole
  model is wrong as soon as the model is two things. A paint can be tagged
  (`made("#hex", MADE.glass)`, or `madeOf(paint, MADE.wood)` for a whole
  rule), the grid keeps the tag with the colour so the two never merge, and
  the mesher writes it to a `made` attribute, one float a vertex, only on
  fine models that used a tag at all. Bark, timber, glass in its metal
  frames, bronze, still water, and every plant's stem and leaves are tagged
  where they are drawn (`bark`, `dressed`, `stem`, `leaves`), so no model
  had to be redrawn. `MADE_FRAGMENT` is the table of what each tag means.
- **Bevelled blocks.** A real block's edge is slightly round and that is what
  catches light. Every face of a voxel model points along one axis, so the
  other two say how near a point is to the edge of its block; the shader leans
  the surface direction over as it gets there. For that it has to know where
  the blocks are, which a greedy-merged mesh has forgotten, so every builder
  records its lattice on the geometry it returns (`models/lattice.ts`). A
  geometry scaled after it is built (the fungi are) must scale its lattice too.
- **Blocks within blocks.** `split` cuts each voxel into smaller ones in the
  same arithmetic, each with a very slight tone of its own, and `fine` halves
  them once more where the camera is close enough to see it. The ground's
  two-unit columns read as half-unit blocks, and quarter-unit ones as the bee
  comes down to them, for no triangles at all.
- **Light through thin things.** Leaves and petals glow with the sun behind
  them; wood, stone, glass and metal do not. The first directional light is
  the sun, and the shader relies on that.
- **Weather**, read from `world/air.ts`, which the scene writes when the hour
  or the sky changes: rain darkens and smooths everything and stands in
  puddles on flat ground; cloud shadows drift over on the wind under a broken
  sky; mist lies low, thick at the water and gone a tree's height above it;
  after dark about half the windows are lit.
- **The water's edge.** Ground just above the creek is dark and wet, and
  ground under it has the sun's light moving on it, a block at a time.

The block detail fades out by screen size (`fwidth`): a bevel narrower than a
pixel is only shimmer. The wind patch is folded into the same shader, so a
material is either `scout-ultra` or `scout-ultra-sway` and everything else is
uniforms.

**The sky is drawn, not painted** (`PhotographedSky`). Per pixel, from the same
three colours the banded sky is mixed from: pale at the rim and deep overhead,
a glow round wherever the light is coming from, a warm band along the horizon
under a low sun, and at night stars, which are squares on a grid and twinkle on
the water's clock. The square sun is still a mesh, because the shafts need one.

**Shadows** reach twice as far (a 280-unit box, on the same 4096 map), have a
soft edge, and sway: the light draws the scene with a material of its own that
knows nothing about the wind, so anything that sways and casts hands it a
`customDepthMaterial` that does. What they do not do is soften with distance
from the thing casting them. three reads its shadow map through a comparison
sampler, which answers "lit or not" and never "how far away was the blocker",
and that distance is what a contact-hardening shadow is made from.

**Finer blocks where the lens goes.** The flowers and fungi are built on a
finer grid on Ultra (0.025 against 0.034) and the bee is refined a third time,
to eight times its drawn resolution. Trees, ground and buildings are not:
`split` does that work in the shader, they are most of the triangles, and
`sharedDetail` keeps Ultra from rebuilding them when the switch moves. Close
to, the ground is thickened instead: `NearGrass` plants a second, much denser
set of small blades within thirty-odd units of the bee (`scatterGrassNear`,
cells fixed to the world and seeded apart from the lawn's) and re-plants as
the bee moves on.

**The water** (`world/water.ts`) is still one sheet in two-unit blocks, and on
Ultra the sheet is a mirror: three's `Reflector`, which before it is drawn
takes a picture of the scene from under its own surface, with its flat
material thrown away and the water's put in its place. Each block looks into
that picture at its own slight angle, tilted by the waves that used to switch
its glint on and off. The picture is a second drawing of the park, so the
grass, the flowers and the small stuff are moved to a layer of their own
(`UNREFLECTED`) that the camera under the water does not look at, and the
main camera is told to look at both. The water is clear over the shallows and
dark over the deep, from a one-texel-per-column map of `waterLevel -
columnTop`; the blocks in the thinnest water foam; rain knocks blocks to a new
angle; mist lies on it.

**The air** (`ultra-dust.tsx`) has pollen and dust in it, lit only when there
is direct sun, and leaves coming down: a trickle all summer, a great many in
late October, none once the trees are bare (`leafFall`). Both are points in a
box that travels with the camera, drifted and wrapped in the vertex shader.

**What glows, lights** (`ultra-night.tsx`). Four point lamps, mounted together
once it is dark and unmounted together at dawn. The number of lights is
compiled into every material, so they never come or go one at a time. Two go
to the nearest glowing fungi and two to the nearest fireflies, whose positions
the loop that moves them leaves in `world/sparks.ts`.

**A photograph is a better frame than the one on screen** (`world/still.ts`).
Pressing P on Ultra draws eight frames at full resolution (capped, so a very
large window does not ask for more memory than a card has) with the shading
sampled properly and the lens at full size, each a fraction of a pixel from
the last and each given an equal say, into the canvas; the camera copies that
out and the settings are put back, whatever happens in between. It is the one place Ultra can afford everything, because it is one
frame.

**Holding the frame rate.** Nearly all of this is paid per pixel, so Ultra
draws at one and three quarter real pixels per pixel at most, where High draws
at two, and `UltraPipeline` watches the rate once a second: under about
fifty-five it steps the pixel ratio down a quarter, and back up once it has
been steady, never below one. It reads the typical frame, as the guard does,
waits out the first few seconds (Ultra's shaders are built the first time each
is drawn, and stepping down on that took a fast machine from 1.75 to 1.25 for
nothing) and wants two slow seconds running. If a step down buys nothing, the screen is the
limit and not the card (a fifty hertz display never reaches fifty-five), so
the pixels are given back and the steering stops. The fibre root resets the
ratio to the device's on every resize, so Ultra's is put back after one. If Ultra still cannot hold twenty-four frames a
second, `QualityGuard` puts the park back on High and says so: Ultra is the
one chosen setting the guard will overrule, because it is the one that can
make the switch to turn it off unreachable. Neither runs under automation.

Measured on the machine it was authored on (an M4 Pro, a 1440 by 827 window on
a retina screen, headless on the real graphics card with the frame rate
uncapped): High about 3 ms a frame at two pixels per pixel; Ultra about 11.5 ms
at one and a half, 13 at one and three quarters, 15 at two. Full resolution
was the aim. It fits inside a sixty-a-second frame on this machine with
nothing to spare, so the ceiling is one and three quarters. What it costs,
roughly, by part: ambient occlusion 3 ms, the physical materials 3 to 4 over
High's, the mirror 1, the steadying pass under 2, the wider shadows 1. Three
things found by measuring or by review rather than by guessing, all worth
remembering:

- **A light that is switched off is not free.** Four point lamps left in the
  scene at zero intensity all day were 2.4 ms of every frame, because every
  pixel of every surface loops over them regardless. They are mounted at dusk
  now and unmounted at dawn, with a gap between the two thresholds so a sky
  on the line does not rebuild the park's shaders over and over.
- **A mirror draws the park twice.** As first written the creek's reflection
  cost 3 ms, as much as the whole of High. Leaving out the small stuff and
  reflecting the trees' shadow stand-ins instead of the trees took it to 1.
- **The occlusion pass will redraw the scene if it is not told not to.**
  `n8ao` looks for transparent things each frame, and on finding any (the
  water, the wings, the dust) switches on a mode that draws the whole scene
  twice more to work round them: two more shadow maps and another reflection
  with it. `transparencyAware` is set to false in so many words.

The harness reports an occasional frame of twice the usual length followed by
a very short one. That is the browser's graphics process catching up with
itself, not extra work (the two together come to two ordinary frames), so the
median is the figure to read. Nothing has measured Ultra on any other machine.

**Switching it off has to put everything back,** and four things it did not,
at first, each of which left High or Low wrong afterwards:

- The composer turns off the renderer's own clearing of the frame and never
  turns it back on. High then drew every frame over the last. `autoClear` is
  restored when the pipeline goes.
- An instanced mesh is rebuilt when its material is, as when its geometry is
  (section 1), and the material now depends on the quality. The pebbles and
  the ground cover never change their geometry or placements, so nothing laid
  them out again and they stood at the origin. The layout effect depends on
  the material too.
- A shadow camera works out its box once, when its map is made. The wider box
  for Ultra (or the narrower one for High) needs `updateProjectionMatrix`
  called when the number changes.
- A prop that goes back to `undefined` is left as it was. A flower's mesh
  carried across the switch kept Ultra's swaying shadow material, so the mesh
  is keyed by which it is.

And one within Ultra: the bevel is cut along the model's blocks, which the
shader reads once, when it is built. A flower that kept its material while its
model sharpened kept the coarse model's blocks. Each physical material is
keyed by its geometry.

`ultra.spec.ts` checks that it is off until asked for; that when on the lens
is really drawing, the planted meshes are really the physical material, the
creek is really a mirror with the grass left out of it, shadows sway and the
frames are offset for the steadying pass, and that none of that is true on
High; that the picture is neither blank nor High's; that the lens tracks the
bee and comes in on a landing; that there are no lamps by day and four lit
ones by night; that a photograph is taken and the canvas comes back to its
size; that a resize does not undo the resolution ceiling; and that turning it
off leaves no textures behind, the frame clearing, nothing stacked at the
origin, the shadows' box as it was and no flower with Ultra's shadow. As data, in Node: the material
tags, the weather arithmetic, and the grass round the bee.

### 2. Species are specs, not subclasses

Bee, hoverfly, butterfly and moth are four `SpeciesSpec` data objects feeding
**one** shared model component and **one** animation rig. There is no
per-species branching anywhere in the render path. A hoverfly is different
because its spec says two wings and halteres, not because a component checks
`if (type === "hoverfly")`.

The moth was the test of that claim, which had been sitting in this file
untested since there were three. It cost one spec file and four one-line
additions (the two type unions, the registry, the starter list) and nothing in
the model component, the flight loop or the customize screen had to learn it
exists. The two tests that cover the picker used to name three species by hand,
so they went on passing when a fourth arrived and would have gone on passing had
it been broken; they read `SPECIES_LIST` now.

### 3. A park is data, and `terrain.ts` is a facade

This is the biggest structural idea in the codebase, and it was retrofitted.

For most of the project's life there was one park, and it showed: world bounds,
the height function, the creek, the areas and the landmarks all sat as module
constants in `terrain.ts`, and every function in `world/` read them out of file
scope. Nothing took a park as an argument because there was only ever one.

Now a `Park` is a data object (`world/park.ts`) and each park is one file
(`world/parks/frick.ts`, `schenley.ts`, `highland.ts`). `terrain.ts` keeps the
names it always had (`terrainHeight`, `areaAt`, `creekX`) and reads whichever
park is active, so the frame loop, the scatter and the collision grid never had
to learn about parks.

**Adding a park is a data change.** A park declares its own bounds, height
function, areas, valley, basins, landmarks, trails, biome colours, densities, and
what it costs to unlock.

### 4. Caches are keyed by park, never invalidated

The collision cylinders, the obstacle boxes and the spatial grid are all keyed by
park id in a `Map`.

This is not fussiness. They used to be module singletons guarded by `if (grid)
return;`, which meant the **first park to load won for the whole page session**:
cross from Frick to Schenley and you would get Schenley's terrain with Frick's
oaks still solid in the air around you. No crash, no error, just a park full of
invisible trees.

A cache you invalidate is a cache somebody forgets to invalidate. A cache you key
cannot be wrong.

### 5. Rules live in the store, not on the button

A disabled button is a suggestion. Every rule that matters is enforced in the
state layer, where it cannot be routed around:

- `canPollinate` is what `startMinigame` consults. A demanding flower refuses
  whoever calls it.
- `accessoryUnlocked` is what `updatePollinator` consults. It also catches the
  case nobody clicks: a save arriving from the cloud wearing something this
  player never earned falls back to bare.
- `parkUnlocked` gates travel, and is OR'd with a derived check so a save file
  written before the field existed still honours a park the player earned months
  ago.

### 6. The scene is an imperative R3F root

`scene/r3f-viewport.tsx` creates the GL root by hand. Two rules come with that, and both
were learned the hard way:

- **Create the root once.** Anything that changes (the hour, the weather, the
  bee) is *re-rendered into* the existing root. Putting a value in the effect's
  dependency array rebuilds the whole WebGL context on every change, and R3F
  warns "createRoot should only be called once" into a console nobody reads while
  the canvas renders transparent.
- **Survive the dev double-invoke.** `reactStrictMode` is on, so in development
  React mounts, tears down and remounts every effect once. A synchronous
  `root.unmount()` in the cleanup disposes the context the immediate remount then
  reuses, so `createRoot` runs a second time on the same canvas, the context is
  lost, and the park is replaced by the shell's flat background for the rest of
  the session. A hard page load never showed it (the root is created once and
  never torn down), which is exactly why it hid: it only bit a CLIENT-side mount
  of the scene, the offline run reached by clicking Begin and /play reached by an
  in-app link. The fix is to DEFER the teardown to the next tick and reuse the
  existing root if a remount arrives first, so the double-invoke collapses back to
  one live root. The offline test asserts the canvas actually draws the park
  rather than the flat fill, because the old test watched the HUD and passed
  straight through a blank scene.
- **Never touch `canvas.width/height`.** three owns the drawing buffer and sizes
  it as CSS size times pixel ratio. Forcing it to CSS size leaves the GL viewport
  at twice the buffer, so you render the bottom-left quadrant blown up 2x, on
  retina displays only.
- **The canvas must not be able to size the box that measures it.** A root sizes
  its buffer from its container, and three writes an inline width and height onto
  the canvas on every `setSize`. If the canvas is in normal flow, that inline
  height *becomes* the container's height, the ResizeObserver sees it grow, and
  the two feed each other. The in-game pollinator preview grew a few pixels a
  frame, and because every resize reallocates and clears the drawing buffer,
  nothing it drew ever reached the screen: a blank rectangle, no errors, no
  warnings, a live GL context and a scene with a bee in it. So the preview's
  canvas is `position: absolute` and its container carries a positioning context
  and a real height of its own. The regression test in `pages.spec.ts` reads the
  canvas back and watches the box for a second, because every softer check
  ("is the canvas visible") passed throughout.
- **`extend(THREE)` is not boilerplate.** R3F only knows the classes it has been
  handed. Any file that renders `<color>` or `<ambientLight>` into its own root
  must extend, or it throws into a canvas nobody is watching.

### 7. A popover owns the keyboard

The scene listens for keys on `window` and `preventDefault`s every one it uses,
which is most of the alphabet including both common vowels. So while any popover
is open (`inputSuspended` in `state/keyboard.ts`), the scene takes its hands off the
keyboard entirely, and the popover, including a text input, gets the keys. Without
this you could not type anywhere in the game, and two keys had their own copies of
the bug: P photographed the dialog you were reading, and G made the bee dance
behind it. Escape is handled before the gate, because it is how popovers close.

A winter sign's card and task count as popovers (`landedSign`, `signTask`).
Following a trail does not: you are flying, and Escape stops it from the scene's
own handler, since no popover is there to hear it. A focused text box anywhere
(`typingIn` in `hooks/use-key.ts`) gates the flight keys the same way.

### 7a. One table of keys, two layouts

`state/key-map.ts` maps each action (climb, land, raincoat, tilt and so on) to
physical keys, `event.code`, so Dvorak and AZERTY work. Everything that names or
reads a key goes through it: the flight input and frame loop, the Controls list,
`KeyHints`, the first flight, the Land and Read prompts on the tags, the photo
key. What the screen says cannot drift from what the keys do.

- **Standard** is everyone's default: Space climbs, C dives, E lands, the way
  most browser and PC games put "up" and "use".
- **Classic** is the layout the game started with: E climbs, Q dives, Space
  lands, and C also works the raincoat.
- **Shared:** L is the raincoat in both. Page Up and Page Down tilt the view, Home
  levels it, and the view also tips up as you climb and down as you dive, then
  settles (`AUTO_TILT`, off for reduced motion). Tab picks between finds in
  reach (`targeting` in `scene/nearest-find.ts`), but only over the park and
  only when there is a choice, so Tab still moves focus through the page
  otherwise. Holding Enter flies to the pick.

The choice is `settings.controls`, unset meaning Standard, switched by "Keys:" in
the settings gear. It stays with the device, as the pins and the detail level do:
it is a fact about the keyboard in front of you.

**Cards take the keyboard** (`hooks/use-card-keys.ts`, on the landing card, the
sign card, the quiz and the winter question). A card opens with its first button
selected, ↑ and ↓ move between buttons, a number presses that button, and Enter
presses the selected one. A Space or Enter that was already held when the card
opened presses nothing, so landing never also chooses. The number keys are free
for this because the HUD's 1 to 4 stand down while a popover is open. The memory
board walks on the arrows; the anagram already plays from its text box.

### 7b. What most flights never open loads later

`components/lazy-runs.tsx` holds the small wrappers that decide whether the quiz,
the winter question, a sign task, a minigame, the party games or Ultra's
post-processing is showing, and loads the body behind each with `React.lazy`.
None of them is in /play's first load. `usePrefetchRuns` (called by `GameScene`)
fetches them all once the park is idle, so the first landing or quiz opens as
quickly as before. The bodies live where they always did and export their `Run`
component; nothing imports them but `lazy-runs.tsx`.

### 8. The minigame shell

`pollination-minigame.tsx` is a shell that owns the frame (scrim, panel, name,
clock, timer, resolve, outcome) and nothing about how any game is played. Each
game is a component under `minigames/` behind one contract (`minigames/types.ts`),
registered in `minigames/index.ts`. It was one component holding all three games'
state at once.

Three details of the contract each avoid a bug: it passes a `duration` number, not
a `performance.now()` deadline (recovering a duration from a deadline is an impure
read during render); `reportScore` writes a ref, not state (or the shell
re-renders the board at 60fps); and `finish` guards on a synchronous ref, because
a game ending early can race the clock in one frame and double-count the attempt.

**Escape pauses the game, it does not take it away.** The give-up question used
to replace the board, so "Keep going" mounted a fresh one: the seeds game handed
back every hit, the anagram forgot its words, and memory dealt again, which is
the free reroll the question was there to prevent. The game now stays mounted,
hidden, under the question, and gets `paused`; the seeds game stops its loop on
it. `minigames.spec.ts`.

**Giving up comes to nothing.** It went through the resolver with the score so
far, which never fails more than two visits in five, and the seeds game starts
whole, so Escape and Give up at once pollinated the flower nineteen times in
twenty. A forfeit is a failed visit now, as the question says.

**The seeds game counts a hit once.** Hits were counted inside a `setDrops`
updater, which React runs twice in development, so the count went up two at a
time and finishing from in there updated the parent mid-render. The field is
stepped in a ref and only drawn from state.

### 9. The world is deterministic

No `Math.random` anywhere in world generation. Scatter, terrain and placement are
all seeded hash noise, so the park is laid out identically every visit and a
player can learn where things are and come back to them.

This is also what lets the e2e suite *import the scatter* and fly to a known
plant, instead of flying a random spiral and hoping.

### 10. The HUD keeps its own light

The park is always lit: the 3D scene has its own day and night and pays no
attention to the site's light/dark toggle. So the HUD that floats over it stays a
**light island** whatever the page theme is, by pinning the light-mode design
tokens as locals on the scene's `.shell`. Everything inside then resolves to light
values, and the Scout Stats and Controls panels read as dark ink on white even in
dark mode.

Without this the panels inherited the page's dark tokens and drew pale text on
their own pale surfaces: light-on-light, unreadable, over a scene that was bright
regardless. A panel that sits over the game answers to the game, not to the
chrome around it.

### 10a. The first flight is taught by doing, and the HUD folds away

The play screen used to keep three text panels open at once (Controls, Field
Notes, Scout Stats) behind a four-card tutorial read in front of the park.
Neither taught much: the cards were read once and forgotten, and the panels sat
over the meadow for good.

**The first flight** (`first-flight.tsx`) is a card over the live park, not a
scrim in front of it: the wrapper lets clicks through, so the park still takes
the pointer and the touch pad still takes thumbs. Each step waits for the player
to do the thing, watched through `useGameStore.subscribe` against where the bee
was when the step began: turn 60 degrees (summed, so it wraps), fly 30 units,
climb or drop 4, come near something (`ui.nearby`), land (`ui.landedOn`). Landing
early skips to the end. The last card, the one-in-five line and the sound choice,
waits until nothing else has the screen (`inputSuspended`), so it never sits on
the landing menu. Touch players get the pad's wording, chosen by
`useCoarsePointer`. Skip is on every step, and "Show me again" (the settings gear
on a desktop, the tray on touch) replays it through a session-only
`tutorialReplay`, because clearing `tutorialSeen` would be undone by the next
sync's OR.

**The panels fold themselves away** (`useAutoFold`). Each folds to its header
eight seconds after it opens, unless pinned. The count waits while a mouse is
over the panel or keyboard focus is inside it, and restarts when the panel is
opened again. A tap does not hold it: a tap leaves focus on the button it hit,
and counting that held a phone's panels open for good. Pins are
`settings.pinnedPanels`, which persist with the device's settings and do not
follow the account. During the first flight all three start folded, so its card
is the only text on screen, and they open when it ends and then fold again.
Folded, a panel shrinks to its header rather than keeping a card's width.

**The rest of the HUD arrives as it becomes useful.** A first flight opens on
the park, the coach card and the Controls pill, and nothing else: Scout Stats
appears with the first discovery ("0 / 43 found" means nothing before it), and
Field Notes with the first landing. Finishing or skipping the walkthrough brings
both, since a player who skips has said they know their way round. The test is
`tutorialSeen` (synced) plus this session's first landing, so a returning player
on a new device sees everything at once.

**Controls lists five keys,** the ones a first flight uses (look, fly, climb,
boost, land), with "All keys" for the rest (not "More keys", which a
substring match for the header's More menu would also find). Each of those is said once, when it
first matters, by `KeyHints` (`key-hints.tsx`): R on the first landing, Esc the
first time the park takes the mouse, P after the first pollination, L in the
first rain, G and F after three finds. One at a time, six seconds each with a
pause between, top centre where nothing else sits, never during the first flight
and never on touch, where the pad's buttons say what they do. Which have been
said is `scout-key-hints` in localStorage, per device (see DATA.md).

**Parks sit above Scout Stats** (`parks-card.tsx`), folded to its header. Open,
it lists every park: the one you are in, Enter for each one earned, and what each
locked one still asks ("Find 3 more plants in Frick Park"). It opens itself when a
park unlocks, by the moment line's own rule (`parksOpened` in `moments.ts`: in the
same update as a single find beside the bee), so a save arriving mid-flight does
not open it. A plain toggle, with no timer or pin, and not shown in a garden
party, where the room decides the park. With `?park=` in the address, Enter
changes the address too, since the address beats the save. Field Notes, Parks and
the stats share one left column, Field Notes from the top and the other two from
the bottom, and Field Notes scrolls where they meet: on a short window a winter
night's notes covered the Parks header. The card is hidden on touch, like the stats; there
the Journal's park list is the way across. `parks-card.spec.ts`.

**The number keys toggle the cards,** in screen order (`use-panel-key.ts`): 1
Field Notes, 2 Parks, 3 Scout Stats, 4 Controls. Each header shows its number
(not on touch) and names it in `aria-keyshortcuts`. A key does nothing on
auto-repeat, with a modifier, in a text box, or while `keyboardIsTaken()`.
`panel-keys.spec.ts`.

**Settings are behind a gear** in the Controls panel's header: sound and volume,
Detail, Ultra, "Show me again" and the save badge. Things you set once, not
things you fly with. The popover hangs above the panel, folded or open, has its
own state so it neither folds with the panel nor needs it open, sits above the
coach card while open, and closes on Escape (focus back to the gear) or a press
anywhere else. The save badge used to be what ran the autosave, so it could not
move behind a gear, or a fold, without taking the save with it; see "The park
saved nothing to the account" in DATA.md.

**The park is the whole window.** The shell is `100dvh` with a 320px floor; it
was `100dvh - 73px` with a 560px floor, which on a short window pushed the coach
card's title off the top and every bottom panel off the bottom, with no way back
because the wheel flies the bee. The site header slides up out of sight while the
park is on the page (`html:has(.shell)`), leaving its bottom 6px as a strip: the
pointer at the top edge brings it back, and so does Tab. The footer is hidden
there, so the page is exactly the park and there is nothing to scroll; Credits
are in the header's More menu. A panel taller than the window scrolls inside
itself. On touch the shell already covered the whole screen, header included.
`first-minute.spec.ts`; tests that use the header over the park move the pointer
to the top first (`revealHeader`), and tests that use a setting open the gear
(`openSettings`).

On a desktop the card sits top right, the one corner nothing else uses. On touch
it sits in the column between the two sticks, its edges taken from the pad's own
sizes, because a landscape Pixel 5 is 293px tall and a card above the FLY zone
does not fit. `first-flight.spec.ts`, `hud-fold.spec.ts`,
`onboarding.mobile.spec.ts`, `first-minute.spec.ts`. The suite's
`dismissTutorial` pins every panel it can see, which puts the screen back the way
the older tests were written.

### 10b. Feel: the bee that is flown and the bee that is drawn

The speeds are fixed: forward 26, turn 2 rad/s, climb 17. The suite steers by
dead reckoning at those numbers (`flyTo`, `flyToPlant`) and so does a player's
hand, so the feel pass changed how the bee gets to them and nothing about what
they are.

- **Climb and dive are eased** (`climbRef`), the same way the horizontal always
  was. What is lost easing in is coasted back easing out, so a held key covers
  the distance it always did. `flight-feel.spec.ts` pins that first, because
  every other flight test depends on it.
- **The body follows the motion.** Nose up into a climb and down into a dive;
  bank from how fast the heading is actually changing, so the mouse leans the
  bee as well as the keys do. The group is rotated in `YXZ` order so pitch is
  about the bee's own side-to-side axis (the slide keeps `XYZ`, which it was
  tuned in).
- **The camera answers.** It hangs back a little at speed, looks slightly ahead,
  widens from 52 to 58 degrees on a boost and comes in close on a landing. None
  of it under reduced motion, and no hop on the way onto the flower either: the
  bee is moved to it and that is all.
- **A bump is one bump.** Flying into something at more than `BUMP_SPEED` plays
  a bonk, flinches the bee and throws a puff, at most once per 0.4 s. Brushing
  along a trunk does nothing.
- **A height shadow** sits on the ground straight under the bee, growing and
  fading with altitude, for judging a landing. It is hidden while perched, when
  a flat disc under a bloom would show through the petals.

**The landing is shown before the card.** Landing freezes the controls
at once, because that is the store's doing, but the landing card waits
`SETTLE_MS` (three quarters of a second, measured from the stamp `land` puts on
the arrival) so the bee is seen flying down and setting its feet on the flower
first. Coming back to the card from an entry does not wait again, and nobody
who has asked for less motion waits at all. For that moment there is no card
over the park, so a click on the canvas is ignored while landed: it used to
take the pointer lock back, and the card then came up with no cursor to press
it with.

**Landing is drawn, not simulated.** While a flower has the player (the landing
card, its minigame, its quiz), the bee that is drawn eases onto that flower's
perch (`world/perch.ts`, from the form's own perch point) and lifts off when it
lets go. `targetPosition`, the bee that is flown, does not move. Everything that
is LOGIC reads the flown position: the debug readout, the nearest-species
search, the area. Everything that is LOOK reads the drawn one: the camera, the
sun's shadow box, the pose sent to a party. Mixing them up is the bug to watch
for: measured from the drawn bee, a landed player would creep from one flower to
the next without touching a key. `landing.spec.ts` checks both halves.

**The game notices.** `state/moments.ts` compares the store before and after a
change and returns the moments in it: a first find, a park opening, a streak of
3, 5 or 10, the last plant of a park. Each must tell playing from loading, since
a save arriving from the cloud adds forty discoveries in one update: a find only
counts if it is the single new one and the bee is beside it, a park only if it
opened in the same update as a find, a streak only if it rose by exactly one.
The last plant of a park means the park being FLOWN (`activePark()`), which in
a party or under `?park=` is not the one the save prefers.
`rewards.spec.ts` runs that function in Node against both cases.

**Sound and touch.** Ten new synthesized sounds mark what used to be silent
(`land`, `takeoff`, `boost`, `bump`, `match`, `word`, `miss`, `tick`, `streak`,
`parkUnlock`). All of them are short: a continuous wing hum was tried and
taken out again, because `music.spec.ts` and `audio-spectrum.spec.ts` hold the
game to having nothing that drones and nothing in the bass, and a hum is both.
`audio/haptics.ts` answers the same moments in the hand on
a touch device, with a switch in the tray. It is Android only in practice:
Safari on an iPhone has no vibration API, and the switch is not shown where
nothing can buzz. A spec that wants to know a moment was marked sets
`window.__scoutSounds = []` and reads what was asked for.

### 10c. Winter signs ride beside the species, not inside them

The gall, the queen, the pellet and the tracks (`data/signs.ts`) are found,
landed on and worked like a flower, and share none of a flower's code paths.
`world/sign-scatter.ts` places them; `signsToday(day)` caches the result by park
and Pittsburgh calendar day, because two React roots read it (the park, and the
HUD over it) and both must land on the same trail.

- **Finding.** The frame loop's nearest-thing check weighs the nearest sign
  against the nearest species and takes the nearer, then writes `nearbySign`
  instead of `nearby`. A trail is measured to its nearest print, not its first.
- **Landing.** The land key lands on `nearbySign` when there is no `nearby`. The
  perch reads `landedSign ?? signTask` after the species refs, and a trail
  lands the bee on the print it came to.
- **Card and task.** `sign-card.tsx` is the landing card cut down to one
  action; `sign-task.tsx` is the minigame shell's frame with four tasks in it.
  The tasks keep the shell's rules: a real spread between well and badly, and
  test hooks in `data-` attributes rather than reaching into state.
- **Following.** "Follow them" sets `followingTrail`, which is not a popover.
  The frame loop opens the question when the bee comes within reach of the
  trail's last visible print.
- **Drawn.** `sign-marks.tsx`: plain meshes, a few dozen at most, plus one
  instanced mesh of print shapes per trail. The owl is up in its tree only while
  it is calling (winter, dusk and night), and the same check plays its hoot
  every half minute or so when you are near enough.

### 11. Touch is a second pair of hands on the same loop

The game is played by keyboard and mouse on a desktop and by two thumbs on a
phone, and there is exactly one flight loop underneath both.

The obstacle is idea 6: the scene renders into its OWN imperative root, so
`ScoutScene` and the HUD around it are in **separate React roots** and context does
not cross between them. The flight refs (`keysRef`, `yawRef`, `pitchRef`) are
private to the scene, and the on-screen sticks have to live in the outer DOM.

So the bridge is a module singleton, `state/virtual-input.ts`, in the same spirit
as `setActivePark` / `activePark`. Zustand would have been the wrong tool and the
reason is idea 8's: these are per-frame values, and a per-frame value in state
re-renders its subscribers sixty times a second.

Two properties make it cheap:

- **Every field is a rate, not a delta.** A stick is held, and the loop already
  multiplies by `delta` itself, so `turn` and `throttle` are literally the same
  `-1..1` the arrow keys produce through `axis()`, only continuous. The loop
  needed five `||` and `+` reads, no new machinery.
- **Zeroes are invisible.** With no pad mounted every field stays at its zero and
  every one of those reads folds back to exactly the keyboard's answer, which is
  what let touch be added without the desktop game changing at all.

`(pointer: coarse)` decides whether the pad is mounted, asked of the pointer rather
than the viewport, so a narrow desktop window does not sprout thumbsticks and a
large tablet does. And because a touch control never sends a release when it is
unmounted or covered, `resetVirtualInput()` runs whenever a popover takes over:
the touch twin of the loop clearing `keysRef` on blur. The preview modal is in that
pause list now: it was not before, because it does not capture the keyboard, but a
THUMB held on the throttle when it opened never let go.

## The frame loop

`ScoutScene` in `scene/scout-scene.tsx`. The keyboard and mouse write refs in
`scene/use-flight-input.ts`, and the tuning numbers and key lists are in
`scene/flight.ts`. Per frame, in order:

1. Read held keys, derive yaw from mouse and arrows (one yaw: the bee's nose, the
   camera and the flight direction are the same thing).
2. The Blue Slide check. Fly into the box at the top of Frick's slide and the
   frame loop stops integrating flight and instead runs the bee down a scripted
   line (`world/slide-ride.ts`), which reads the slide's OWN position and rotation
   off the prop the scene renders, so the ride cannot drift from the model. It
   owns the bee's position and heading until the run-out, then hands back with a
   shove and a celebrate gesture. Collision is skipped: the ride is the one time
   the bee is meant to be inside a landmark.
3. Otherwise integrate velocity, clamp to world bounds and to the terrain.
4. `resolveCollision` pushes out of anything solid. Only the velocity going
   *into* a surface is killed; whatever runs along it survives, so you slide
   around a trunk rather than sticking to it.
5. Camera follow, the height shadow and the sun (`scene/follow.ts`).
6. Every 0.15 s, `flightTick` (`scene/flight-tick.ts`): discovery (`nearestFind`,
   the nearest findable species or sign within `DISCOVERY_RADIUS`, measured to the
   bloom in 3D), the trail's end, the owl, the party pose, area, ambience and the
   debug readout.

Two cosmetic systems hang off the bee's position rather than the loop. The
**trail** (`pollinator-trail.tsx`) is a particle pool built the same way as the
weather: a fixed ring of motes dropped into WORLD space at the bee and left
behind, which is what makes it a trail rather than a cloud pinned to her. Its
colour is the player's, kept apart from the accent. The **gestures** (`greet`,
`dance`, `celebrate`) live in a ref the model reads, off the render path; a
successful pollination bumps a session cue that fires `celebrate` once the panel
that was covering the bee has closed, so the dance happens where it can be seen.
At a party the gesture goes out with every pose, and the other bees play it from
there (`other-bees.tsx`); they were drawn with it fixed at none, so nobody else
ever saw you greet or dance.

**Ambient life** (`ambient-life.tsx`) is a third system of the same shape, and it
is a sibling of the bee, not a child: it reads nothing back from the player,
because ambience does not chase you. Each cohort (foragers, birds, fireflies from
`data/ambient.ts`) is one `InstancedMesh` with a fixed pool mutated in place in
`useFrame`, and its homes are seeded from `hash` so the same bees are over the
same meadow every visit. Which cohorts exist at all is decided by the cohort's own
`active(phase, weather)` predicate, so the set is rebuilt only when the hour or
the sky crosses a boundary, never per frame. The whole thing follows rule 9: no
`Math.random`, so the park is populated identically every visit and a test can
assert what is out at a given hour.

### Field notes are a pure module

`world/field-notes.ts` is the "what is out today" card, and it is deliberately a
pure function with no React and no store: it takes a park, a `Daylight`, a
`Weather` and the two records it needs off the save, and returns plain notes. That
is why the same words can serve the HUD panel (`field-notes.tsx`) and, later, the
picker, without drifting, and why a test can pin the hour and the sky and read the
copy back. It is the same discipline as `daylight.ts` and `weather.ts`: the logic
lives in a module that can be reasoned about, and the component only draws it.

The night line splits the open flowers by their window. A window that runs past
midnight is a flower that opens at dusk, and only those are called moth flowers;
witch-hazel is open after dark in December because it never shuts, and it is
named as still open rather than described as pale and night-scented, which
nothing sourced says it is.

In winter the same line names the signs that park has (galls, queen, pellet),
alongside the owl's line at dusk rather than replaced by it, and as a line of
their own when something is in flower. `winter-signs.spec.ts` reads the card in
every park at noon, dusk and midnight.

## Testing

The suite drives a real browser, because **every serious bug in this project's
history typechecked cleanly**. A partial list of what only surfaced when
something actually flew the bee: the mirrored steering, the retina quadrant crop,
the invisible terrain (backface-culled by triangle winding), Safari's dead mouse
look, grass growing on a reservoir, and a preview that rendered nothing at all.

The rule that follows: **assert the thing, not the proxy for it.**

- "The canvas is visible" was true the entire time the preview drew nothing. The
  test reads the pixels back.
- "The label says Rain" would pass if weather changed nothing but a word. The
  test renders the park clear and stormy and compares mean brightness.
- "The music has no drone" cannot be read off a source file. The test taps the
  master output and measures the spectrum.

**Specs press keys through the key map.** `KEYS` in `e2e/helpers.ts` is the
first key for each action in the Standard layout, so a spec lands with
`KEYS.land` and climbs with `KEYS.climb`, and a change to the layout moves every
spec with it. `controls.spec.ts` covers both layouts, the camera keys, Tab and
Enter, and the cards, reading the view's tilt off the debug readout.

**Locators that read the page filter to what is visible.** Under load the page
can briefly hold a second, hidden copy of an earlier render of the same route.
Nobody sees it and the accessibility tree does not contain it, but Playwright's
strict mode counts it, so a plain `getByLabel` resolved to two identical
elements. That was the admin "snaps back" test failing deep in full runs for
weeks, and the journal's quiz count once. `.filter({ visible: true })` keeps the
check honest: a second copy a player could see would still fail.

**The flight helper closes the gap the game measures.** `flyTo` counts anything
within 12 units as arrived, and a flower's reach is 9, in three dimensions.
`flyToPlant` used to only climb or descend from there, so a bee that stopped 9.1
units off hovered beside the flower at every altitude and never reached it. That
was the Schenley flake in `waggle.spec.ts` and `seed-set.spec.ts`, WebKit only,
deep in full runs: the trace showed the bee nine units sideways, not lost. It now
steers the last few units on the way down.

It also comes down in small steps once it is near, and waits for the bee to stop
before looking for the tag. A long press is about twelve units, nearly the height
of the reach, and the bee coasts on after the key is let go: under a spicebush,
whose flowers are well above its base, the tag showed at the check and the bee had
sunk out of reach by the time the test pressed the land key. Because it now ends close
over the flower, and the camera looks ahead rather than down, the touch test for
tapping a tag drops toward the flower until the tag is on screen before it taps.
And `nearestPlantToSpawn` skips demanding flowers as well as shut ones, and any
flower with one of those within 20 units, because the bee lands on whatever is
nearest it. Schenley's nearest was a milkweed, which has no Pollinate button
before its quiz, and the Schenley seed test only passed while the bee happened to
stop nearer a neighbour.

**A test that pollinates pins the other insects off** (`?busy=off`). One flower
in twelve is busy at any moment, by the wall clock, and a busy flower offers no
Pollinate button, so the minigame tests failed one run in a few for no reason
but the time of day.

Test hooks are query params on `/play`, and they exist because the real world is
not reproducible: `?hour=13` pins the clock (half the flowers are shut at night),
`?month=7` pins the calendar (half the flora is out of season in any given month,
and nothing at all is in bloom in January), `?weather=rain` pins the sky (there is
no rain in Pittsburgh today), `?park=schenley` pins the park, `?debug=1` shows the
readout. None of them grant progress. A park the game does not have is Frick, and
"has" means an own key of `PARKS`: `in` also said yes to `toString`, which reached
the world as a park and threw.

Two of the weather presets pin something you cannot see by looking up. `?weather=
flush` is a clear afternoon with a soaking five days behind it, and `?weather=dry`
is the same clear afternoon after a dry fortnight. They exist because the fungus
flush is the one thing in the game that is not about the current sky at all: both
presets look identical out of the window, and one of them fills the wood with
mushrooms. There is no other way to drive that from a test.

`?busy=on` and `?busy=off` pin who is on the flowers. Which of them have another
insect working them is a function of the wall clock, so without the pin a test
would have to wait for the meadow to come round to the flower it is standing on,
and would be asserting against a moving target by the time it got there.

`?month=` earns its place the same way `?hour=` did. The suite flies in **July**,
when the most is in bloom at once, except the minigame tests, which pick a month
per game: Frick's shrubs and trees play `seeds` and flower in spring, while its
spikes and umbels play `memory` and flower in summer, so no single month has all
three games available.

`offline.spec.ts` covers the other thing the run must do, which is leave the real
save alone; DATA.md has the account of how it did not, and why the order on the
way out matters. Its seed is written only when nothing is on disk: an init script
runs on every document, so a plain `setItem` would put the save back after
anything erased it and the test would pass against the bug.

One more thing the suite cannot pin: `/offline` takes no query params at all, so it
draws whatever Pittsburgh is really doing. Any assertion about its pixels has to
clear a flat fill rather than a sunny afternoon, or it passes all day and fails at
sunset.

### `setActivePark` is module state in the TEST process too

The world module is a facade over whichever park is active, and `setActivePark`
moves it. That is true inside the browser AND inside the Playwright process,
where helpers like `nearestPlantToSpawn` read it to work out where to fly.

So a test that moves the park and does not move it back hands the wrong park to
every test after it in the same worker. Those tests then compute one park's
coordinates and fly to them inside another, land on nothing, and fail in ways
that look like anything except the actual cause: a dance that records nothing, a
pollination that never takes, "six visits and not one of them took". It hides
completely when you run one test by name, because that skips whatever did the
moving.

Every file that moves the park now ends each test with
`test.afterEach(() => setActivePark("frick"))`. Four of the six were missing it,
two of those long-standing. It is worth knowing how badly this reads from the
outside: it produced a hundred failures in one project and looked exactly like a
loaded machine, and a run genuinely starved at the same time made that story fit
well enough to survive a first look.

### Telling a regression from a tired machine

A full run is three projects of about 250 tests each, and on a loaded machine
some of them fail for reasons that have nothing to do with the code. The
difference is worth stating, because getting it wrong has cost this project both
ways: a whole afternoon chasing a hundred phantom failures, and separately a
real bug nearly waved through as noise.

**A regression fails in every project, reproduces on its own, and fails the same
way twice.** The copy change that broke the field notes card failed in Chromium,
Firefox and WebKit, at the same assertion, every time.

**A tired machine fails one test per run, a different one each time, and passes
in isolation in twenty seconds.** WebKit in particular hangs on `page.goto` into
`/play` under sustained load: the navigation never completes, the whole test
budget goes with it, and the same test is fine on its own in half a minute. It
has done this twice in different tests.

So the first question about a failure is not what it says, it is whether it says
it again. Runtime is the cheap tell: a full project is about twenty-six minutes,
and a run that has taken two hours is reporting on the machine rather than on
the code.

### The suite has a real account in a real database

Tests mint session cookies directly, which is the right way to reach the signed-in
paths and means the app cannot tell an invented player from anybody else. That is
the point, and it has two consequences worth stating.

The first is that **a test needing an account has to create one**, through
`registerAccount` in `e2e/helpers.ts`, which calls the same `registerSignIn` the
Auth.js callback calls. A signed-in cookie alone leaves no `accounts` row, and
since claiming a username is UPDATE-only it answers 403 rather than creating one.
Two admin tests were passing without this, on a row an older upserting version had
left behind months earlier; a fresh database would have failed both, and it would
have looked like the deploy's fault.

The second is that **invented players are real rows**, so `e2e/global-teardown.ts`
removes them at the end of a run. It matches on `@example.com`, which RFC 2606
reserves so it can never belong to a real person, so it cannot reach a player's
account however the suite is run. This mattered more once the admin tool existed:
"Accounts: 10 of 100" is a number somebody acts on, and eight of those ten were
Ada, Bo and other people who do not exist, each holding a seat against the ceiling.

`playwright.config.ts` loads `.env.local` into the test process before any spec is
imported. Modules under `src/lib` decide **once, at import time**, whether there is
a database, so without this it came down to import order: `admin.spec.ts` pulls in
`src/lib/env` at the top of the file, which fixed the answer at "no database" before
any helper could set `POSTGRES_URL`, and every account those helpers tried to create
was silently discarded.

### The park changes, and the save is why

Three of the newer systems put things in the world that no scatter produced, and
they share one rule: the world is built from pure data PLUS the player's save,
and the save half is subscribed rather than read once.

- **`world/seedlings.ts`.** A flower that takes sets seed, and the seedling is
  emitted as an ordinary `SpeciesInstance`. That is the whole trick: it needs no
  branch in the field, the discovery sweep, the landing code or the tag, because
  it IS a plant of a species that already exists. It refuses to build for a park
  that is not the active one, because `terrainHeight` is a facade over whichever
  park is loaded and would otherwise plant Schenley's seedlings at Frick's ground
  heights, silently.
- **`world/foragers.ts`.** Who is on which flower, as a pure function of the
  instance key and the wall clock. Deterministic like the scatter, and for the
  same reason. It carries half of an arithmetic contract with
  `data/pollination.ts`, which derives its own failure rate from this one so the
  documented one visit in five stays true.
- **`world/marks.ts`.** Patches somebody danced about. The only part of the save
  that is not monotonic: marks expire after three days, because a dance is about
  where the forage is now.

The scatter is memoised once at mount and these are not, which is exactly the
difference: nothing a player does changes the scatter, and changing the world is
the entire point of these.

**Everything here reads the park you are FLYING, from `activePark()`, never
`currentPark`.** Writers and readers both, which took two passes to get right:
fixing the writers left the renderers filtering by the save's park, so a garden
party drew none of your seedlings and none of the marks anybody danced. They are not the same thing and assuming they were was a real
bug. The scene builds `partyPark ?? forcedPark ?? storedPark` and points the
world module at that, but `currentPark` in the save is only ever written by
`enterPark`: join a party at Highland with a save that says Frick and every seed
you set was filed under Frick at Highland's coordinates, to surface in the wrong
park in a nonsense spot or vanish into the waterline check, silently. The store
now takes the park from the world rather than accepting it from a caller, so
there is no longer a parameter two call sites can each get wrong, and the two
components that draw this state read `activePark()` directly. They may read it
rather than subscribe because `R3FViewport` is keyed on the derived park, so the
whole tree remounts when it changes.

The seedling record also has a real cap, and the cap has to survive a sync. The
first version of the cloud merge spread one save over the other and returned it,
so two devices each sitting at the limit came back with twice the limit: syncing
was itself the way around the bound. `mergeSeedlings` owns both the tie-break
and the trim, so there is one set of rules rather than two that can disagree.

### A save is allowed to be older than the code

Species, parks and badges are data, so any of them can be removed, and a save
written before that removal still names the thing. `/api/progress` puts every
field in the right shape, but the ids inside are still whatever was sent, so a
bad value is not only a hand-edited localStorage away.

Every read of saved data against a registry therefore has to survive a miss, and
three of them did not:

- **A seedling naming a species that is gone** is skipped rather than crashing
  the scatter. This one was written that way from the start and is the reason
  the other two were found.
- **A mark naming a park that is gone** used to reach `PARKS[id].label`, and the
  marks tab is a LIST: one stale row took the whole journal page down rather
  than rendering one odd line.
- **A save naming a park that is gone** used to do the same on `/play`.
  `setActivePark` has always fallen back to Frick, so the terrain built
  perfectly and then the loading title threw. The world was fine and the page
  was white.

The last two now read the world back rather than the save, which is the same
move the seedlings and the marks already make for the park they record against:
whatever is actually under you is what should be named on screen. Both have a
test that seeds a save naming a park that does not exist and asserts nothing
throws.

### The park unlock is a pinned number, not a fraction

`requires` used to say `fraction: 0.5` and the threshold was computed against
however many plants that park currently had. That makes the door move every time
a species ships: the day three plants landed in Frick, every player halfway
through it would have been told they now needed nine flowers instead of eight,
having done nothing wrong.

It is a count now (Frick 8, Schenley 7), pinned to exactly what the fractions
produced on the day it changed, so nobody's progress moved by a single flower.
Adding content is free from here.

## Garden parties

Three standing rooms, one per park, up to ten players in each. Nobody creates
one: a party you have to arrange is a party that never happens, and a lobby full
of abandoned rooms is worse than no lobby.

**The room server is a relay and a referee, never a database.** It holds who is
here, where they are flying, and nothing else, and it never touches storage.
That is one decision serving three purposes at once. Chat that is promised to
vanish has actually vanished, rather than living on in a log. There is nothing
to moderate a backlog of. And a Durable Object that never writes stays inside
the free tier by construction rather than by watching a dashboard.

### Two gates, neither trusting the other

The browser cannot read its own session cookie: it is httpOnly, and the party
server is a different host anyway. So `/api/party/ticket` mints a five-minute
JWT signed with the same `AUTH_SECRET`, and the room verifies it on the far
side. `/parties` also refuses to render without a session, but **that page is
the courtesy, not the enforcement.** The socket is the enforcement, and
`party.spec.ts` proves it by opening one with no ticket at all.

The ticket also carries **the species you fly as** (`?pollinator=`, checked
against the starter types, anything else a bee), because the room learns about
you from the ticket and nothing else. It never did, so the room defaulted every
guest to a bee and everybody else in the park saw a bee whatever they had
picked. `party.spec.ts` joins as a butterfly and reads the room's welcome.

**A message the room cannot use is dropped, never thrown.** Anything that is not
an object (`null`, a number, an array all parse) is ignored before the room reads
`message.t`, which used to throw out of the handler once per message for anybody
holding a ticket. A pose must be four **finite** numbers: `1e999` parses as
Infinity, which passes `typeof === "number"`, and JSON carried it to every other
player as `null`, so their copy of that bee sat at NaN. `party.spec.ts` sends a
handful of each and asserts that no pose reaching another player is anything but
a place, and that chat still crosses afterwards.

The five minutes is why the client hands partysocket a **function** rather than a
ticket. It calls that function on every connection attempt, so a fixed value meant
every reconnect after the first five minutes presented an expired pass and was
refused forever, against a server that was perfectly healthy, with a page reload
the only way back. From the console it looks exactly like a broken server.

Fetching per attempt then raises the opposite question: when to stop asking. A 401
or 403 is a settled fact (signed out in another tab, or an account deleted
mid-session) and asking again in four seconds gets the same answer, so the client
gives up and says so. Anything else, including a network failure or a 500 from a
deploy mid-flight, is a bad moment rather than a verdict and is worth retrying.
Getting this wrong is not a broken feature but a quiet one: a tab left open all
afternoon, spending a Worker request and a serverless invocation per attempt, on a
free tier, to be told no every time.

`onBeforeRequest` guards the room NAME, in the lobby, before the room object is
addressed. Without it `GET /parties/garden/<anything>` answered 200 and brought a
Durable Object into being for whatever name was asked for, so an unauthenticated
stranger with a for-loop could mint unbounded rooms on the account. There are
exactly three parties and the names are a closed set.

### A party does not require the park to be unlocked

Highland is earned by learning Frick when you are playing alone. Being invited
somewhere is not the same as earning it, and a friend saying "come to Highland"
should not be answered with a locked door. What you find there counts toward
your own save, which is what makes the invitation worth accepting.

### One seat per account

Not per socket. A second tab replaces the first rather than taking a second
chair, and the older socket is hung up on: a tab that keeps its connection after
being replaced is a bee standing in the park that never moves again, holding a
seat nobody can use. The seat map is keyed by account, which is what actually
provides the guarantee, and the test bites when that keying changes.

The cap is ten because the voices are a full mesh, and a mesh is the right shape
at ten and the wrong shape at fifty. The eleventh is **told** `full` and then
closed: a silent refusal is indistinguishable from a flaky network, and the
client would sit reconnecting into a wall forever.

### Presence: poses are not React state

Every player broadcasts a pose on the frame loop's existing 0.15s tick, about
seven a second, and the other clients ease between them. Sixty a second would be
nine times the traffic for a smoothness nobody can see, and on a free tier the
traffic is the bill.

They arrive in a plain `Map` that the frame loop reads directly, never through
`setState`: nine players at seven updates a second is sixty-odd renders a second
of a HUD that draws none of it. Same reason the rest of the scene keeps
per-frame values in refs.

**The first pose is a placement, not a movement.** A `join` carries no position,
so between somebody arriving and their first update there is a bee with nowhere
to be. Easing from the group's default put them at the world origin and flew
them 240 units across Frick to where they really were, every time anybody
joined. Now the bee is not drawn at all until a pose arrives. Briefly absent is
honest; somewhere they are not is not.

### Chat forgets, and the server never knew

Messages are relayed and dropped. Nothing is stored server-side, so a latecomer
is sent no history, and `party.spec.ts` proves that from a fresh socket, which is
the only vantage point that can tell "kept no history" apart from "kept it and
did not send it". The sixty-second expiry is then a client tick over `seenAt`.

**Typing must not fly the bee.** Every letter of "wasd" steers and the scene
listens on window. The input stops its own events from reaching the window, and
`keyboardIsTaken()` (`state/keyboard.ts`) covers what that cannot: holding a
key, clicking into the chat, and having the release swallowed so the bee flies
on forever. It is the single definition, because the same question is asked in
several places, and repeating `|| chatFocused` at each is the drift that lost
`pollinatorPreviewOpen` once already.

The controls panel defaults to collapsed in a party. It is a tall column in the
same corner the chat needs, and in company the conversation is the more useful
thing to have there. A starting position, not a rule: open it and it stays open
for as long as any open panel does (see below).

### Joining, leaving, and dropping out

**The lobby is where you leave.** Nothing called `leaveParty`, and the lobby
sent anybody already in a party straight back to it, so the only way out was a
reload. It now redirects only after a join made on that page, and otherwise says
which party you are at with Back to it and Leave.

**A knock nobody answers says so.** A ticket fetch the network dropped left the
button on "Going in" for good, and a server error said a party needs an account,
to somebody signed in. Only a 401 or 403 is `unauthorized` now; anything else on
a first join is `unreachable`, which says try again. A reconnect that gets no
ticket stays `lost`, because its retry loop is already on it.

**Only the last Join counts.** A join waits for a ticket before it opens its
socket, so two buttons pressed together opened two, the first after the second
had cleared the way: a frozen bee in the other room, writing into the same
store. Each join is numbered, and one overtaken while it waited stops.

**A drop keeps the party's park.** The scene took the park from the party only
while the status was "in". A drop is "lost" while the socket retries, so the
world was rebuilt in the saved park and then again when the room answered. Both
statuses count now. `party.spec.ts` drops the socket by delivering the close
event, because the local room never answers a close and the browser would sit
in "closing".

### Proximity voice is a mesh, and nobody offers blind

Voices go browser to browser over WebRTC. The party socket carries offers,
answers and ICE and nothing else, so no conversation passes through Cloudflare
at all: a privacy property and a free-tier property in one decision. A full mesh
is the right shape at ten and the wrong shape at fifty, which is another thing
the seat cap is buying.

Distance is a plain `GainNode`, not a `PannerNode`. The camera sits behind the
bee, so head-relative stereo would put a voice hard left of a listener facing the
other way; the only thing worth saying is who is close enough to talk to. Full
volume inside 12 units, silent past 70, squared in between because loudness is
not linear in distance. Gains are ramped rather than assigned, or flying past
somebody clicks.

**Nobody offers to a peer who has not said their microphone is on.** This is the
subtle one. Offering blind delivers the offer to a client that has not registered
an RTC handler yet, so it is dropped, and the glare tie-break then stops the
other side from ever offering back: whoever unmuted **second** was connected to
nobody. Silence is exactly what working voice chat looks like, so nothing about
it seemed wrong. So unmuting announces to the room, an announcement is
acknowledged, and only then does the lower id offer.

Both unmute orders are tested, and only one of them was ever broken. The suite
runs Chromium with a fake microphone (`--use-fake-device-for-media-stream`) so
the whole path is real: offer, answer, ICE, and a live inbound audio track. The
assertion is the track, not the offer, because signalling that completes and
carries no audio is the failure you cannot hear in a test.

### The party games are hosted as tables

The room holds a LIST of tables rather than "the current game", because several
at once is the point: two people can play Leaf Turn in the corner while five
others write Field Notes.

**The room referees every move.** A board each browser works out for itself is a
board two browsers can disagree about, and the first disagreement is
unrecoverable because neither side is wrong by its own reckoning. Every rules
function returns null for an illegal move, so the server's handler is "apply it,
and if nothing comes back, nothing happened": a malformed move from a broken
client and a cheat from a clever one take exactly the same path. The board greys
out what it cannot play using the SAME functions, because two implementations of
"is this legal" would eventually disagree and the one the player sees would be
the wrong one.

Tables are never stored, like everything else here. **What makes that safe is
the pose stream**: every player broadcasts about seven times a second for as long
as their tab is open, so an occupied room is never idle and never evicted, and a
room only hibernates once it is empty. That does mean presence traffic is
load-bearing for the games. If poses ever stop while somebody is still
connected, a Field Notes round would quietly vanish during its own writing phase.

Field Notes gets one alarm for the whole room, set to the earliest deadline any
table has. One rather than one per table, because a Durable Object gets one and
because a timer per table is a timer per table to leak. When it fires, only a
table whose own deadline has passed moves: it used to move every table, so a
round dealt thirty seconds after another lost half its writing time. The board games have no
clock at all: a turn timer on a friendly game of noughts and crosses would invent
a pressure nobody asked for.

**You leave a table by standing up, not by winning.** Filtering finished games
out of "the table you are at" meant the board vanished the instant somebody won
and the panel snapped back to the lobby, so the one thing you were waiting to see
went by in a single frame.

**And Done keeps the result.** Pressing Done took your chair, and a game short a
player reads as abandoned, so the winner's "You won that one" turned into "They
stood up" the moment the loser pressed Done or closed the tab. A finished table
keeps its chairs, because the result and the seat numbers are read from them, and
notes who has pressed Done in `done`; it goes once everybody has.
`party-games.spec.ts`.

**A dealt Field Notes round takes no more chairs**, because a late chair was not
a player and got a blank panel. The lobby asks the room's own `tableIsOpen`
before it offers one, so it no longer shows a Sit down that does nothing. **A
vote counts only while its voter is here**: a matchup closed when the votes
reached the voters left, counting votes from players who had gone, so the last
voter could be skipped.

**A round that ends early says it is over.** A round ended by somebody leaving
is below the minimum by then, and the status checked the minimum first, so it
said "Waiting for players" over the final scores. The one out in front is ranked
among those still seated (`quipLeader`), with nobody named on no points and two
on the same top score level.

**One table each.** Opening a second table was refused and sitting at one was
not, so a double click seated a player in two games, and their screen only ever
showed the first.

**Moves have their own rate limit.** They shared chat's four lines in ten
seconds, so a quick game of noughts and crosses used it up and the "gg" after was
dropped without a word. `party.spec.ts`.

### Rounds out in the park: races, and hide and seek

Two games are played by flying and not at a table. In code a round of either is
an **outing**, so it is never confused with a table. The rules are pure
transitions in `party/games/outings.ts`, the courses and hiding places are plain
numbers in `party/games/courses.ts`, and `party/games/outing-room.ts` holds the
list for one room so that `garden.ts` stays a socket handler.

**The room referees from the poses it was already relaying.** Nobody sends "I
passed the gate" or "I found her". Every bee already says where it is about six
times a second, and the `pos` handler keeps each seat's previous pose and when
it arrived, then hands both to `outingPose`. So every player in a round is
judged from the same stream by the same code, and no one browser is the one
that decides.

**The line is judged, not the points.** A boosting bee covers nearly ten units
between two poses and could step clean over the middle of a gate. `gateCrossed`
tests the segment between the two poses against the gate's circle, so how often
poses arrive stops mattering to whether a gate counts. Only the NEXT gate is
credited, however many the line went through. A finish time is read off where
on the line the gate was, so two racers a tenth of a second apart are not
ordered by whose packet arrived first; finishes closer than 0.15 s are called
level. A previous pose more than a second old is not joined to the next one: it
is from before a sleeping tab, and the line between them is not a path anybody
flew. Finding a hider is the same segment test in three dimensions, within six
units.

**Poses are still only claims.** The room does not check that a bee could have
flown where it says it is. That is acceptable for exactly as long as a round is
worth nothing, which is the rule in GAMEPLAN: no time is saved and nobody is
ranked. Rewards would need real checks first.

**The pose stream is the clock, and the alarm is not used.** A room with
anybody in it hears about six poses a second from each of them, so the `pos`
handler compares its own time against `outings.nextDeadline` and ticks. A bee
flying a course alone therefore has its countdown end up to a sixth of a second
late, and its clock starts from when the room says go, so it loses nothing. The Durable Object's one
alarm belongs to the tables and is replaced every time one of them changes,
which would move it off a five-second countdown the first time a Field Notes
round was dealt.

**A counting seeker is sent nothing.** A screen that merely does not draw the
hiders is one browser console away from showing them. While the seeker counts,
the room does not relay a hider's poses to a seeker, leaves them out of the
welcome a seeker's second tab is sent, and never puts where a hider settled in
the view at all. On the client, a hider is un-placed as well as hidden
(`other-bees.tsx`): a bee that stayed placed eased from where it set off to
where it hid when its poses came back, a streak across the park pointing at the
hiding place.

**When the count ends, the room says where each hider is, once.** Relaying
their poses again is not enough. The seeker's screen threw the last one away
when the count began, and a hider who hid and then looked at another tab never
sends another: not drawn, "cold" everywhere, and unfindable for four minutes.
So `OutingRoom.takeRevealed` hands the room every pair that has just stopped
being blind, and the room sends the seeker that hider's latest pose, after the
list that says the count is over, because a seeker's screen ignores a hider's
pose until it has been told so.

**Where a hider settled is noted late, and the tolerance is wide.** The spot is
taken a second and a half into the seeking, because the last pose the room held
when the count ended described a bee that had not yet been told to stop. A
hider has moved when they are more than twenty units from it. Twenty and not
three, because a pose is where the bee is DRAWN and a hider who lands on a
flower is drawn easing onto a perch a dozen units away. The client is what
actually holds a hider still; this only catches one that does not. A hider
outside the hiding place when the count ends, or above its ceiling, is caught
at once: without a ceiling the best hiding place in every round is the sky.

**A hold cannot outlive its round.** `outingFlight` (in `party-store.ts`) is
what the frame loop reads: `held`, `racing`, `hiding`, and the bees not to
draw. It is written in exactly one place, `syncOutingFlight`, from the rounds
and the connection together, on every change to either. A hold set by one
message and cleared by another would be a hold a dropped connection leaves on
for ever. Leaving is applied to this screen before the room answers, for the
same reason, and stays applied: a list the room sent a moment before it heard
you still has you in the round, so `withoutLeft` keeps a round you left off
your screen until the room's own list agrees. When a hold begins the loop stops the bee dead once: zeroing the
throttle alone left a butterfly coasting sixteen units past its start line.

**A room that slept says so when it wakes.** Rounds live in memory, like
tables. If every tab in a party is hidden at once the pose stream stops, the
room hibernates, and the round is gone while its players still hold it.
`ensureSeats` notices that it rebuilt seats from nothing and broadcasts the now
empty lists, which loses the round and strands nobody. `wrangler dev` puts a
room to sleep for real about ten seconds after its last message, sockets left
open, so this is tested as it happens: two players held in a countdown go
quiet for fifteen seconds, one comes back, and both are told there is nothing
on; and a browser that was counting as the seeker has its veil lifted and its
bee let go. Both fail without the broadcast. (This paragraph used to say it
could not be tested. Nobody had tried going quiet.)

**Every pollinator flies a race at the bee's speed**, and rain slows nobody,
from the countdown to the finish. How quickly each turns and answers the stick
is left alone. The Blue Slide does not catch a racer: one leg of the Frick loop
passes eleven units from the top of it.

**Courses are held against the real parks.** The room cannot load the park
modules, so the gates are written out as numbers and `party-outings.spec.ts`
checks every one against the real terrain and collision: inside the bounds,
clear of anything solid, not on top of the next gate, room to fly under a
bridge gate. Each sprint starts where you arrive, so somebody who has only just
come in is already at the start. In Schenley that is thirty units west of the
arrival point, which sits under the lip of the Panther Hollow Bridge.

**Two gates of a course are lit, never the whole of it**: the one you are
flying at and the one after. A race that is still gathering shows one more,
green, at its start, to the whole room, which is how anybody finds it to join. They are strong colours and not the pale gold of a dance mark,
because a gate is looked for against a noon sky, and each thins to nothing as
the camera reaches it. A column you are standing inside is a milky wash over
the whole view, and the start of a race is where everybody stands.

**The client reads the round off the pose it just sent** (`outing-flight.ts`).
It runs the room's own `gateCrossed` on the same two poses the room will judge,
so the chime for a gate is instant and agrees with the room whenever both poses
arrive as they left. It decides nothing: when one is lost or late and the room
has not agreed within two seconds, the room's count is the count. The
same tick works out what the room never says: which way the next gate is, and
how warm a seeker is, as one of four words.

**Leave is never refused.** Every other request for a round is on the moves
budget, twelve in ten seconds. Leave is not, because a screen shows it as done
the moment it is pressed: dropped by the budget, the player was out of the
round on their own screen and in it on everybody else's. The client also says
it again after a reconnect, for a Leave pressed just as the connection went.
And a hold ends a ride on the Blue Slide, which otherwise carried a "held" bee
ninety units and threw it off the bottom. Each of the three has a test in
`party-outings-live.spec.ts`. The one for the lost Leave drops the frame on its
way out and keeps the old socket from closing, so the new connection arrives
beside it: without the second saying, the round keeps a member who is gone.

**One thing each, and several rounds at once.** A bee in a round is not also at
a table, in either direction. Rounds are a list, as tables are, so one bee
flying a course alone does not take the park's only race from the other nine.
A dropped connection is out of the round, as it is out of its chair. One that
comes back before the room has noticed the old one go was never out: the room
keeps a seat while any connection for the account is open, so the round is
still theirs when the welcome arrives. A hider
leaving during the count ends it at once if everybody still hiding has said
they are hidden. A round
that has been gathering for ten minutes with nobody starting it is cleared
away, because its host has wandered off and its start column is a light left on
over the park; somebody joining starts the ten minutes again.

**The card says what the room is about to do, in the room's own words.** Four
things it got wrong were found by following each round from the button to the
result, and all four are the card and the room disagreeing:

- A race begins without anybody who is not at its start, and the card listed
  every member under "At the start" wherever they were. A joiner who drifted
  forty units while they waited was dropped as the countdown began, with no
  word on either screen. `awayFromStart` is now the one function the room
  asks when Start is pressed and the card asks while everybody waits: the host
  reads "On the way" and "Started now, it goes without" them, and the one who
  wandered is told to be back at the green column.
- A racer who was home could only put the card away with Leave, and leaving
  took them out of the race, time and all, so the next one in read "1." beside
  their own name. Somebody who is home and goes is now kept in `members` and
  noted in `done`, as on a finished round: the time stays, the button says
  Done, and `inOuting` no longer counts them, so they can start something else.
  If the last racer still flying then gives up, nobody is left to read the
  result and the round is cleared.
- "Found by" looked the finder up in `members`, and a seeker who found one
  hider and went home was "A bee" for the rest of the round. A find carries the
  finder's name (`byName`), as it already carried the name of the one found.
  The field is optional on the wire, because the room and the screens are put
  out separately.
- A hider over the hiding place and above its ceiling was told they were
  outside it and pointed at the spot directly underneath: "0 ahead".
  `whereInArea` gives three answers, and the card tells "above" to come down.

Each has a browser test as well as the rules.

**A wheel over a list is for the list.** The park takes the wheel for climbing
and diving, on a listener on the window, and it took a wheel turned over a
panel as well: the bee climbed and the panel stayed where it was. Nothing
noticed while no panel was longer than its box. The Games list is, on anything
the size of a laptop, and the rounds out in the park are at the bottom of it,
so the buttons for a race and for hide and seek could be reached by nobody who
did not think to press Tab. `scrollerUnder` now asks whether the wheel is over
something that scrolls by itself, and if it is the list gets the wheel and the
bee does not. At the end of the list the wheel is swallowed, or it would carry
on into the page and pull the park up off the screen.

Every test had pressed those buttons through Playwright, which scrolls a button
into view before it clicks it, so none of them could have seen this. The one
that does (`the wheel scrolls the list`) turns the wheel and clicks where the
button actually is, and the phone test now drags the list with a real touch
before it asks whether anything on it can be pressed.

**The room is also played by nobody in particular.** One test in
`party-outings.spec.ts` has six players do whatever they like for three
hundred steps, four hundred times over from fixed seeds: open, join, begin,
say they are hidden, leave, drop out, fly at gates and hiding places and each
other, and let time pass. After every step it asks whether the room still
makes sense (nobody in two rounds, the seekers and hiders are the members once
each, a finish once given is kept, a counting seeker is blind to every hider,
the room's next deadline is no later than any round's), and at the end that
twenty minutes of nothing but a bystander's poses leaves no round on the list.
Its first run found a hider who had been found still listed as "ready", which
no screen reads and is now taken off the list with them.

**The scene is clipped, not hidden.** The round card found this on a phone: a
box with `overflow: hidden` can still be scrolled by anything that asks for a
control to be brought into view, and a scrolled shell is the whole park shifted
up the screen with a band of background under it. `.shell` is `overflow: clip`.
`mobile.spec.ts` fails four times in six without it. A clipped box is not a
scroll container, so the phone rule that stopped a drag chaining out of the
park (`overscroll-behavior: none` on the shell) no longer means anything there,
and the same rule is put on the page itself while the park is on it. That half
is asserted as a computed style only: pull-to-refresh cannot be driven in an
emulated phone, and it has not been tried on a real one.

Tests: `party-outings.spec.ts` (the rules, the courses against the parks, and
the room under whatever anybody does), `party-outings-live.spec.ts` (the real
room, with raw sockets and a browser, one dash flown from open to result by two
browsers and no sockets, and a bee flown under the Panther Hollow Bridge for
the gate that only counts from under the deck), and one in `mobile.spec.ts`.

### Working one flower together

Two or more bees landed on the same stalk play one board. Keyed by the scatter
INSTANCE, not the species: two players on two different black-eyed susans forty
units apart are doing two different things, and joining them would be baffling.

Finds are opaque tokens whose meaning is the game's own business, a matched
floret or a word made. The room keeps the set and passes it around without
knowing what any of it means, which is what lets a game pick its own currency
without the protocol learning about it.

**One roll, not one each.** Drawn when the session opens and used by everybody,
so two people who did the same work on the same flower are told the same thing
about it. Per-player rolls would also quietly change the failure rate the whole
game is built on: "at least one of us managed it" is a different number from
"one visit in five comes to nothing".

**The seeds game is deliberately not co-operative.** Memory and anagram are
shared-progress games where a floret matched by anybody is matched, so
co-operating changes nothing about what they mean. Seeds is a dodge: its score
is what survives the hits, and pooling that makes a careful player's outcome
depend on a stranger's reflexes, which is rule 3's punishment-for-failure in
another coat. A tree is worked alone even in company, and an honest asymmetry
beats inventing a co-operative dodge the game does not otherwise have.

The party picker carries URL params through to `/play`, so `?debug=1&hour=12`
survives joining. Without it a party is the one place in the game the test hooks
cannot reach, which is also the one place hardest to reach by hand.

### The head-count is CORS-open

Deliberately, and safely: the only thing behind it is how many bees are in a
public park. It has to be, because the lobby polls it from the browser and the
party server is a different origin. This was missed first time round and failed
silently, because the picker swallows a dead party server rather than putting a
red box on a page whose other job is to show you three parks. Node-side tests
passed the whole time; only driving a real browser found it.

## Pocket and the camera

`/pocket` is the surface that does not need the park: a fact of the day, a box
you can type questions into, and an AR viewfinder that stands your pollinator in
the room you are in.

It has **its own manifest**, `/pocket/manifest.webmanifest`, which is the game's
with Pocket's name and `start_url: "/pocket"`. Pocket is the part meant to live on
a phone's home screen, and the site used to have one manifest starting at `/play`,
so installing Pocket and opening it launched the whole 3D park on a phone.
`pocket.spec.ts` reads the manifest each page actually links to.

### The gate that is not a gate

It is the only page that reads the session itself instead of calling
`requireSignIn()`, because that helper is all or nothing and this page has a real
signed-out mode. `src/app/pocket/page.tsx` does `await auth()` and hands
`signedIn` down as a prop, alongside `authConfigured` from env, the same way
`/profile` does. Signed out you get the camera, the default bee and the badge,
and no dead sign-in button in local mode. It is deliberately absent from the
gated-route loop in `pages.spec.ts`, and there is a test that says so out loud so
the absence reads as a decision rather than an oversight.

### Whose bee it is, which is not who is signed in

The camera-only page is for somebody who **could** sign in and has not: they get
the default bee and the badge, because there is no save of theirs to talk about.
Local mode is a different thing entirely. There is no sign-in to be had, the
player's save is real and sitting in that browser, and every other page works
fully. Keying the page on `signedIn` alone left local mode staring at a locked
feature with no key anywhere on the site, which is the one thing local mode may
not do: nothing on screen may promise something the build cannot deliver.

So the condition is `signedIn || !authConfigured`, and the signed-out branch no
longer has to carry a second sentence for a case it can no longer reach.

This was found by running the app with the auth and database variables cleared,
which nothing in the suite does. **Local mode has no e2e coverage at all**:
grepping `e2e/` for `authConfigured`, "local mode" or "not configured" returns
nothing, so every `authConfigured === false` branch in `sign-in.tsx`,
`sign-in-required.tsx`, `profile.tsx` and `pocket.tsx` is untested. The obstacle
is that Playwright's `webServer` is global rather than per-project, so covering
it needs a second config file with its own environment.

### Holding still

`globals.css` says it plainly: "Respect the system setting everywhere, not only
where a component happens to remember to. Vestibular disorders are not an edge
case." A pollinator bobbing, turning and beating its wings in a box is exactly
that kind of movement, and both surfaces on this page were doing it regardless.

`PollinatorModel` takes a `still` prop now, defaulting false. It is deliberately
**not** a new `PollinatorAnimationState`: the flight loop must never reach it,
because your own bee freezing its wings mid-air while you steer it would be a
bug rather than an accessibility win. Only the preview and the viewfinder set
it, where the model is a picture of a bee rather than one you are flying. The
wings keep their amplitude and lose their speed, so they sit open where they
were instead of snapping shut into something that reads as dead.

Two findings from making it true rather than approximately true, both worth
keeping:

- **The antennae were the thing that kept moving.** They wave off the clock
  (`Math.sin(elapsed * 5.5)`) rather than off the wing phase, so they carried on
  after the wings, the bob and the turn had all been stopped. Reverting just
  that line fails the test; reverting the tuning snap below does not.
- **`approach` is exponential, so a speed heading for zero never arrives.** The
  wing phase went on creeping and the pose went on drifting by a hair a frame.
  The tuning is snapped to the held pose rather than eased toward it, which
  makes "still" exact. That one is correctness rather than the thing the test
  catches, and the comment says so.

The test asserts the **pixels**: two frames a second apart, identical with the
preference set. It then reloads without the preference and asserts they differ,
because otherwise it would pass just as happily against a canvas that had
stopped drawing entirely.

### Camera passthrough, not WebXR

WebXR AR does not exist in iOS Safari, and an AR feature that does not work on an
iPhone is not an AR feature. So: `getUserMedia({ video: { facingMode: { ideal:
"environment" } } })` into a plain `<video>`, a transparent WebGL canvas over it,
and the two flattened into one JPEG on the shutter.

`ideal` rather than `exact`, so a laptop with no environment-facing camera falls
back to the one it has instead of throwing.

**The video is an HTML element, not a `THREE.VideoTexture`.** The browser
composites video natively for free, so a mid-range phone spends its GPU on the
bee rather than uploading thirty texture frames a second; the capture wants the
raw frame anyway and `drawImage` takes it at full intrinsic resolution rather
than at whatever the GL viewport happens to be. The cost is that the two layers
can be a frame apart in the photo, which does not matter for something hovering
in place.

### The second GL root

`ar-camera.tsx` repeats the root lifecycle from `pollinator-preview.tsx` rather
than sharing it. Read that file first: `extend(THREE)` at module scope, create
the root ONCE with an empty dependency array, push prop changes in with a second
`root.render`, defer the teardown past React's development double invoke, and
never touch `canvas.width` / `canvas.height`. All four are load-bearing and all
four are repeated here.

What differs is that this one passes `gl: { alpha: true }` and draws **no**
`<color attach="background">`, so the camera shows through. Extracting a shared
`useR3FRoot` would save forty lines and put the working Customize page at risk to
do it. Worth doing if a third surface appears, not for the second.

The canvas is `position: absolute; inset: 0` for the same reason as the preview,
and the stage supplies the height. That height is `aspect-ratio: 3 / 4` rather
than a `vh` figure: a viewport-relative height is zero in any context where the
viewport has not been laid out, and a zero-height box means three configures a
zero drawing buffer and the viewfinder is an invisible nothing with no error
attached. A ratio cannot be zero while the box has a width.

### The badge is in the scene, not on the photo

Signed out, the game's name and tagline hang under the character as a plane with
a `CanvasTexture` on it, parented into the same group, so it moves and scales
with the bee and appears in the photo because the scene appears in the photo.
Drawing it on at capture time would mean it followed nothing, and the player
would not see it until after the shutter. `meshBasicMaterial`, not lambert: a
label that dims with the scene lighting is a label somebody cannot read.

Both lines are copy that already ships. There is no text mesh library here and
drei's `Html` renders DOM outside the canvas, so it would be absent from exactly
the thing it needs to be in.

`roundRect` is feature-detected and falls back to a square corner. It is Safari
16.4 and up, and the texture is built inside a `useMemo` during render, so on an
older iPhone a throw there did not cost a rounded corner, it took down the whole
camera view on the one device passthrough exists to support. There is a test
that deletes the method and checks the badge still reaches the photograph.

### The composite

The video is `object-fit: cover`, so what is on screen is a **crop** of the
intrinsic frame, and reproducing that crop is the whole job. A camera that does
not give you the picture you framed is not a camera. The source rectangle is
computed from the video's intrinsic aspect against the box aspect, then the video
is drawn, then the GL canvas over it, then `toDataURL("image/jpeg", 0.85)` at
1080 wide.

1080 at 0.85, not the album's 720 at 0.72. Those numbers exist because
`/api/photos` posts to Postgres under a 400kB ceiling. **The AR photo never
touches the server**, for anybody, so that ceiling does not apply and somebody is
going to look at this one full screen. It leaves through the share sheet first
(the only reliable route to an iPhone camera roll) and a blob-URL download
second, with the image on screen either way so no path is a dead end. Closing
the share sheet is an answer, not a failure: it used to fall through to the
download, so the file arrived anyway and the hint said it was saved. The blob
URL is revoked a minute later rather than in the same tick, which Safari drops.

**Copy that is true on one device and false on another is still false copy**,
and this surface has produced three of them, so it is worth stating as a rule
rather than as three fixes.

- Press and hold is a touch gesture, so the hint under a photo is gated on
  `useCoarsePointer()`. A laptop is told where the file went instead.
- Pinch needs two touches, so "drag to turn it, pinch to change its size" is
  gated the same way. A mouse cannot pinch however hard it tries.
- The refused-camera line said "your phone's settings", which is advice about a
  device that is not in the room when the refusal happens on a laptop. It says
  "your browser's settings" now, which is true everywhere.

The gesture hint is tested in both directions in one test, branching on
`matchMedia("(pointer: coarse)")`, so neither half can rot unseen: the desktop
projects assert the sentence does NOT offer pinch and the touch projects assert
it does.

### Giving the camera back

Tracks are stopped on unmount and on `visibilitychange` to hidden. iOS can kill a
backgrounded track outright while the video element keeps showing its last frame,
which looks exactly like a working camera pointed at a photograph, so
`track.onended` drops the state back to a button rather than leaving that in
place.

**Stopping on unmount is not enough on its own**, and this is the subtle one.
`getUserMedia` is a promise, and the thing it waits on is a permission prompt,
which is seconds rather than milliseconds the first time somebody visits. Leave
the page inside that window and the ordering is: teardown runs, finds
`stream.current` still null, stops nothing; then the promise resolves into a
component that no longer exists and hands it a live camera nothing holds a
reference to. The indicator light stays on until the tab is closed. So there is
an `alive` ref, set false by the teardown and checked after the await, and a
stream that arrives late is stopped immediately instead of stored. The ref is set
true in the effect body rather than only at declaration, because React's
development double invoke mounts, tears down and mounts again on one instance.

`pocket-ar.spec.ts` drives it by wrapping `getUserMedia` in a delay that stands
in for the prompt, clicking the button, navigating away client side before it
resolves, and then reading `readyState` off the tracks that were handed out.
Client-side navigation on purpose: `window` survives it, so the tracks are still
inspectable afterwards. Without the guard they read `live`.

### Two GL roots on one page

Signed in, Pocket mounts the preview's root and the camera's root at once. That
is fine (browsers allow around sixteen contexts) but it doubles the exposure to
the teardown bug this repository already has a history with, so there is a test
that drives client-side navigation away from Pocket and back four times and then
checks three things: the canvases are still there, they are still **drawing**,
and contexts are not accumulating.

The last one is worth stating precisely, because the obvious assertion is wrong.
Contexts being lost is not a leak: R3F's unmount calls `forceContextLoss`, so one
lost per teardown is the cleanup working, and asserting `lost === 0` fails on
healthy code. A leak looks like `created` climbing while `lost` stays put, until
the browser silently drops the oldest one. So the assertion is
`created - lost === the number of canvases on screen`.

### Testing a camera on a machine that has none

Chromium already carried `--use-fake-device-for-media-stream` and
`--use-fake-ui-for-media-stream` for the party microphone, and the same pair
gives a fake camera. They were added to the `phone` and `tablet` projects, whose
`testMatch` was widened to take the AR spec. Firefox gets the equivalent through
`firefoxUserPrefs`. **WebKit headless has neither and is skipped by name**, with
the reason in the skip message, because a silently empty test is worse than an
absent one.

The refusal paths cannot be reached while the fake-UI flag grants everything, so
they are driven by stubbing `getUserMedia` to reject with a real `NotAllowedError`
through `addInitScript`.

What is asserted is the photograph, not that a button was clickable. The
signed-out shot proves the WebGL layer reaches the file, because the badge is in
that layer and nothing else in a fake camera feed is dark. The signed-in shot
proves the camera reaches the file, because with the badge gone the GL layer is
transparent across that band and only the video underneath can make it bright.
Measured at 0.29 and 0.00 against thresholds of 0.08 and 0.03. And the output is
1080 by 1440 against a 3:4 stage, which is the tripwire for getting the crop
wrong.

## Deployment

Vercel for the game, and one Cloudflare Worker for the room server:

```
npx wrangler deploy
npx wrangler secret put AUTH_SECRET     # the SAME secret the app signs with
```

`NEXT_PUBLIC_PARTYKIT_HOST` tells the browser where that Worker is. It is baked
in at build time, so it belongs on the Vercel project rather than on the Worker
or the test process, and deliberately NOT in `.env.local`: local development
should talk to `wrangler dev`, not to production.

`AUTH_SECRET` must match on both sides. It is the only thing making a ticket
mean anything, and a mismatch does not fail loudly: the app keeps minting
passes and the room keeps refusing them, so parties simply never open.

### The primary domain, and the one variable that pins it

The game is served from **scout-game.3sb.io**.

Nothing in the code knows that. No URL is hardcoded anywhere, the manifest's
`start_url` is relative, and Auth.js infers its own base URL from the request
host on Vercel. Pointing a new domain at the project is genuinely a DNS change
and nothing else.

With one exception, and it is the one that bites. If `AUTH_URL` is set in the
Vercel environment it overrides that inference, and it overrides it everywhere:
every callback Auth.js advertises, and the address it sends you back to after
Google. A domain whose `AUTH_URL` still names the previous one loads perfectly,
plays perfectly, and quietly deposits anybody who signs in back on the old
address. `/api/auth/providers` is where to look; it prints the callback URL it
believes in.

So `AUTH_URL` either names the primary domain or is absent, and absent is the
better answer: unset, Auth.js follows whatever host the request arrived on, which
is right for the primary domain, for a second domain, and for every preview
deployment without any of them being listed anywhere.

Each domain that people actually sign in from has to be registered with Google
as an authorised redirect URI (`https://<domain>/api/auth/callback/google`).
That one does fail loudly, with `redirect_uri_mismatch`.

### Two TypeScript projects

`party/tsconfig.json` exists because `@cloudflare/workers-types` redefines
globals the app also has. Referencing them from one file leaked into the whole
program: the app's own `Response.json()` started resolving to the Workers
signature and an unrelated file stopped compiling. Two runtimes, two configs,
and `npm run typecheck` runs both.

Everything else under `party/` is plain TypeScript with no runtime globals, so
the protocol and the game rules compile under both and are shared by the app,
the tests and the Worker. That sharing is the point: the client cannot disagree
with the server about what a legal move is.

### A close is not a delivery

One real behavioural difference between the two runtimes, and it cost a bug.
One-seat-per-account worked by closing the replaced tab's socket. On workerd a
hibernatable socket goes to CLOSING and the far end never hears the handshake
finish, so a replaced tab sat there believing it was still in the party.

Relying on a transport state was the wrong instinct anyway. The room now sends
`refused: "replaced"` and closes afterwards; being told is the guarantee and the
close is a courtesy on top of it.

Analytics and Speed Insights are first-party, cookieless, and therefore
need no consent banner.

**Do not run `vercel env pull` over `.env.local`.** Vercel marks integration
secrets as write-only, so the pull returns every key with an empty value and
silently wipes working credentials. There is a warning comment at the top of the
file.
