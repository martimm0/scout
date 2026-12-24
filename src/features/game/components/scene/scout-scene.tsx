"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import type { DirectionalLight, Group, Mesh } from "three";
import { Color, Vector3 } from "three";
import {
  countUnlocked,
  DEFAULT_POLLINATOR,
  useGameStore,
  type PlayerMovementState,
} from "@/features/game/state/game-store";

import { playSound } from "../../audio/sound";
import { speciesFor } from "../../models/pollinators";
import { PollinatorModel } from "../pollinator-model";
import {
  ALTITUDE_SPEED,
  axis,
  BASE_SPEED,
  BOOST_MULTIPLIER,
  BUMP_SPEED,
  GESTURE_DURATION,
  held,
  PITCH_MAX,
  PITCH_MIN,
  SLIDE_CATCH_XZ,
  SLIDE_CATCH_Y,
  SLIDE_COOLDOWN,
  SLIDE_PITCH,
  SLIDE_SECONDS,
  TOUCH_PITCH_SPEED,
  TURN_SPEED,
  AUTO_TILT,
  TILT_SPEED,
} from "./flight";
import { flightTick, TICK_SECONDS } from "./flight-tick";
import { targeting } from "./nearest-find";
import { keysNow } from "../../state/key-map";
import { followCamera, followSun, placeHeightShadow } from "./follow";
import { danceMarksPatch, useFlightInput } from "./use-flight-input";

import { outingFlight, usePartyStore } from "../../state/party-store";

import { PollinatorTrail } from "../pollinator-trail";
import { Creek, Foliage, Landmarks, Terrain } from "../frick-park";
import { OtherBees, SceneHandle } from "../other-bees";
import { SpeciesField } from "../species-field";
import { WeatherLayer } from "../weather";
import { AmbientLife } from "../ambient-life";
import { FlowerVisitors } from "../flower-visitors";
import { PatchMarks } from "../patch-marks";
import { OutingMarks } from "../outing-marks";
import { keyboardIsTaken } from "../../state/keyboard";
import { coarsePointerNow, useReducedMotionRef } from "../../hooks/use-media-query";
import { SpeciesTag } from "../species-tag";
import { QualityGuard } from "../quality-guard";
import { air, cloudShadow, mistiness } from "../../world/air";
import { UltraDust, UltraLeaves } from "../ultra-dust";
import { UltraNight } from "../ultra-night";
import { UltraPipeline } from "../ultra-pipeline";
import { useQuality } from "../../hooks/use-quality";
import { SkyDome } from "../sky-dome";
import { pinnedQuality } from "../../models/quality";
import { perchPoint } from "../../world/perch";
import { wind, windStrength } from "../../world/wind";
import { buzz } from "../../audio/haptics";
import { SignMarks } from "../sign-marks";
import { SignTag } from "../sign-tag";
import { OWL_PHASES } from "../../data/signs";
import { nearestPrint, signDay, signsToday, type SignInstance } from "../../world/sign-scatter";
import { isWinterMonth } from "../../world/winter";
import { scatterSpecies, hasComeUp, type SpeciesInstance } from "../../world/species-scatter";
import { seedlingInstances } from "../../world/seedlings";
import { resolveCollision } from "../../world/collision";
import { type Daylight } from "../../world/daylight";

import { resetVirtualInput, virtualInput } from "../../state/virtual-input";
import { applyWeather, fungusFlush, type Weather } from "../../world/weather";

import {
  activePark,
  ceiling,
  startPosition,
  groundDrop,
  terrainHeight,
  waterLevel,
  world,
  GROUND_CLEARANCE,
} from "../../world/terrain";
import { slideRide, type SlideRide } from "../../world/slide-ride";
import { clamp, clamp01 } from "@/lib/math";
import type { DebugState } from "./r3f-viewport";

const MIST_WHITE = new Color("#ffffff");

export function ScoutScene({
  busy,
  daylight,
  month,
  onDebugChange,
  weather,
  weatherIsReal,
  clockIsReal,
  calendarIsReal,
}: {
  /** Pins who is on the flowers. Test hook, same as the pinned hour. */
  busy?: "on" | "off";
  daylight: Daylight;
  month: number;
  onDebugChange: (state: DebugState) => void;
  weather: Weather;
  /**
   * Whether this sky came from the weather service or from `?weather=`.
   *
   * Only the real one earns a weather moment. The test hooks are documented to
   * grant no progress, and a moment is supposed to be evidence that it really
   * thundered over Pittsburgh while somebody was flying; a URL that hands out the
   * thunderstorm makes the whole record worthless.
   */
  weatherIsReal: boolean;
  /** False when `?hour=` pinned the clock. See `weatherIsReal`. */
  clockIsReal: boolean;
  /** False when `?month=` pinned the calendar. See `weatherIsReal`. */
  calendarIsReal: boolean;
}) {
  /**
   * The sky, once the weather has had its say.
   *
   * The hour decides where the sun is; the weather decides whether you can see
   * it. Folding them together here means every light, the fog and the sky itself
   * all read one answer, rather than each of them separately remembering to check
   * whether it is raining.
   */
  const sky = useMemo(
    () => applyWeather(daylight, weather),
    [daylight, weather],
  );

  const playerMovement = useGameStore((state) => state.player.movement);
  const selectedPollinator = useGameStore((state) => state.pollinator);
  const wearingRaincoat = useGameStore((state) => state.wearingRaincoat);
  const pollinatedCount = useGameStore((state) =>
    countUnlocked(state.pollinatedPlants),
  );

  // This scene's own canvas. A document-wide query would grab whichever canvas
  // mounted first, which is the preview modal's as soon as that opens.
  const canvas = useThree((state) => state.gl.domElement);
  const raining = weather.falling === "rain";
  const {
    keys: keysRef,
    gesture: gestureRef,
    yaw: yawRef,
    pitch: pitchRef,
    scrollAltitude: scrollAltitudeRef,
  } = useFlightInput(canvas, raining);
  const pollinatorRef = useRef<Group>(null);
  const lastDebugUpdate = useRef(0);
  const movementState = useRef<PlayerMovementState>("Hovering");
  const pollinatorYawRef = useRef(0);

  // A flower just took, and the panel that was covering the bee has closed.
  // Celebrate now, where it can actually be seen. The cue only ever bumps on a
  // successful dismissal, so no guard beyond skipping the initial zero.
  const pollinationCue = useGameStore((state) => state.pollinationCue);
  useEffect(() => {
    if (pollinationCue === 0) {
      return;
    }

    gestureRef.current = { kind: "celebrate", time: 0 };
  }, [gestureRef, pollinationCue]);
  /** The Blue Slide ride, if one is in progress. Kept off React, like the
   *  gesture: it changes every frame and nothing renders off it. */
  const slideRef = useRef<{
    riding: boolean;
    t: number;
    cooldown: number;
    ride: SlideRide | null;
    forPark: string;
  }>({ riding: false, t: 0, cooldown: 0, ride: null, forPark: "" });
  const cameraTargetRef = useRef(new Vector3());
  const cameraPositionRef = useRef(new Vector3());
  const directionRef = useRef(new Vector3());
  const forwardRef = useRef(new Vector3());
  const renderPositionRef = useRef(new Vector3());
  const rightRef = useRef(new Vector3());
  const targetPositionRef = useRef(new Vector3(...startPosition()));

  /**
   * Feel. None of this changes where the bee goes or how fast it gets there;
   * it is how the going looks and sounds.
   *
   * Vertical speed is eased like the horizontal. Climb and dive used to be
   * written straight into the position, so the bee went from still to seventeen
   * units a second in one frame and stopped the same way.
   */
  const climbRef = useRef(0);
  const autoTiltRef = useRef(0);
  const bodyPitchRef = useRef(0);
  const bankRef = useRef(0);
  const lastYawRef = useRef(0);
  const fovRef = useRef(52);
  /** How fast the bee is going, 0 to 1, eased: the camera hangs back with it. */
  const cameraPullRef = useRef(0);
  const squashRef = useRef(0);
  const lastBumpRef = useRef(-10);
  /** The last hold a round put on this bee. See `outingFlight.epoch`. */
  const holdEpochRef = useRef(outingFlight.epoch);
  const wasBoostingRef = useRef(false);
  const shadowRef = useRef<Mesh>(null);
  /** The flower being stood on, and how settled onto it the bee is, 0 to 1. */
  const perchRef = useRef(new Vector3());
  const perchKeyRef = useRef<string | null>(null);
  const settleRef = useRef(0);
  const [perched, setPerched] = useState(false);
  /** Bumped for a puff of pollen: touching down, or flying into something. */
  const [puffs, setPuffs] = useState(0);
  const velocityRef = useRef(new Vector3());
  /** Scratch vector for the collision slide. Reused so the loop allocates nothing. */
  const pushOutRef = useRef(new Vector3());
  const sunRef = useRef<DirectionalLight>(null);
  // Sharper shadows on the fine park. Read once: a shadow map cannot be resized
  // while it is in use, and the switch rebuilds everything else anyway.
  const [fineShadows] = useState(() => pinnedQuality() !== "low" && useGameStore.getState().settings.quality !== "low");
  // Less motion asked for: read once a frame, so kept in a ref and out of render.
  const stillAir = useReducedMotionRef();
  // Whether the ground is the fine park's stepped one, for the frame loop.
  const quality = useQuality();
  const ultra = quality === "ultra";
  const shadowReach = ultra ? 140 : 70;

  // A shadow camera works out its box once, when its map is first made, and
  // nothing recalculates it when these numbers change. Without this the box
  // stayed whatever size the page loaded with, whichever way the switch went.
  useEffect(() => {
    sunRef.current?.shadow.camera.updateProjectionMatrix();
  }, [shadowReach]);

  // Dark enough for the lamps. With a gap between on and off, because the
  // lamps coming or going rebuilds every shader in the park, and a sky that
  // hovered on the line would do that over and over.
  const [lampsLit, setLampsLit] = useState(false);

  // A night sky lights almost nothing, which is true and unplayable: the fungi
  // are found after dark. So as the day goes the lamps come back up.
  const lampsAtNight = (1 - sky.brightness) * 0.8;
  const lampsWanted = lampsLit ? sky.brightness < 0.36 : sky.brightness < 0.3;

  // Adjusted while rendering, which React allows for state worked out from
  // what was just rendered: no extra frame with the wrong answer in it.
  if (lampsWanted !== lampsLit) {
    setLampsLit(lampsWanted);
  }

  // The state of the air, for every Ultra surface at once: see `world/air.ts`.
  // Written here because this is where the hour and the weather arrive.
  const rainfall = weather.falling === "rain" ? 0.4 + weather.intensity * 0.6 : 0;

  useEffect(() => {
    air.night.value = clamp01((0.32 - sky.brightness) / 0.22);
    // Still drying for a while after it stops.
    air.wet.value = Math.max(rainfall, weather.precipitation > 0.2 ? 0.3 : 0);
    air.mist.value = mistiness(daylight.hour, weather.condition === "fog" ? 1 : 0, rainfall);
    // The colour of the haze, a little paler, and only as bright as the hour:
    // mist at night is not a white sheet.
    air.mistColor.value.set(sky.fogColor).lerp(MIST_WHITE, 0.35 * sky.brightness);
    air.cloud.value = cloudShadow(weather.cloudCover) * Math.min(1, sky.brightness * 2);
    air.water.value = waterLevel();
  }, [daylight.hour, rainfall, sky.brightness, sky.fogColor, weather.cloudCover, weather.condition, weather.precipitation]);

  // How much direct sun there is, 0 to 1: up, and with a sky that lets it
  // through. It is what throws shafts and lights the dust in the air.
  const directSun =
    Math.max(0, 1 - weather.cloudCover * 1.2) *
    clamp01(sky.sun[1] * 6) *
    (sky.brightness > 0.3 ? 1 : 0);
  const fineRef = useRef(quality !== "low");
  const ultraRef = useRef(ultra);

  useEffect(() => {
    fineRef.current = quality !== "low";
    ultraRef.current = quality === "ultra";
  }, [quality]);

  // How the chosen species handles. A hoverfly darts and stops dead; a butterfly
  // floats and drifts. Without this the species picker is a costume change.
  const flight = speciesFor(selectedPollinator.type).flight;

  // Laid out once. Deterministic, so the park is the same park every session.
  /**
   * The park's flora, including the party-only species when you are in a party.
   *
   * Read once at mount rather than subscribed: joining or leaving a party is a
   * navigation, so the scene is rebuilt anyway, and re-scattering mid-flight
   * would pop twelve species in or out of the world around a flying bee.
   */
  const scattered = useMemo(
    () => scatterSpecies(usePartyStore.getState().status === "in"),
    [],
  );

  /**
   * How hard the mushrooms are fruiting, from the last ten days of real rain.
   *
   * Read here rather than inside the scatter because the scatter is built once
   * and the weather is not: the flush extras are always laid out, and this is the
   * only thing that decides whether they are standing in the wood today.
   */
  const flush = fungusFlush(weather);

  /**
   * What the WORLD draws, which on a phone is half of what the sky says.
   *
   * The render budget for coarse pointers caps the pixel ratio, turns off
   * antialiasing, halves the shadow map and thins the ambient pools, and it says
   * of itself that it is a considered starting point rather than a measured one.
   * It never thinned the species scatter, and a full flush is a quarter again as
   * many meshes as the park otherwise draws, each its own draw call. Adding that
   * to the weakest target on top of a budget that was already a guess is the kind
   * of thing worth not doing.
   *
   * Safe for the same reason the flush is additive at all: every extra is another
   * of a species the base scatter already has, so halving them costs abundance and
   * never a discovery. The field notes still report the real flush, because the
   * sky is the sky whatever the device is drawing.
   *
   * Precautionary, and still unmeasured. It wants a real mid-range phone.
   */
  const drawnFlush = coarsePointerNow() ? Math.min(flush, 0.5) : flush;

  /**
   * What YOU put here.
   *
   * Subscribed rather than read once, unlike the scatter: a seed set this
   * afternoon should appear beside the flower that set it while you are still
   * standing there, not on your next visit. The scatter can be read once because
   * nothing a player does changes it, and that is exactly what stopped being
   * true here.
   */
  const seedlings = useGameStore((state) => state.seedlings);

  /**
   * The park being FLOWN, not the one the save prefers.
   *
   * `state.currentPark` is the wrong question here for the same reason it was
   * the wrong one in `setSeed`: it is only written by entering a park
   * deliberately, so in a garden party it still names your own park while you
   * are standing in somebody else's. Filtering seedlings by it meant a party
   * showed none of yours at all, because `seedlingInstances` refuses a park
   * that is not the one built.
   *
   * Safe to read rather than subscribe: `R3FViewport` is keyed on the derived
   * park, so this whole tree is remounted when it changes, and `setActivePark`
   * runs in the parent's render before any child of it renders.
   */
  const park = activePark().id;

  /**
   * Rebuilt when the save changes, and otherwise every few minutes.
   *
   * A seedling grows continuously, so its scale is a function of the clock. It
   * does NOT need to be a function of the frame: a plant that takes eight days
   * to reach full size grows about a thousandth of itself in a minute, and
   * rebuilding the world's geometry sixty times a second to show that would be
   * absurd. `grownAt` ticks slowly and the geometry follows it.
   */
  const [grownAt, setGrownAt] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setGrownAt(Date.now()), 60_000);

    return () => clearInterval(timer);
  }, []);

  const species = useMemo(
    () => [
      ...scattered.filter((instance) => hasComeUp(instance, drawnFlush)),
      ...seedlingInstances(seedlings, park, grownAt),
    ],
    [drawnFlush, grownAt, park, scattered, seedlings],
  );
  /** What the floating card is attached to. */
  const [nearbyInstance, setNearbyInstance] = useState<SpeciesInstance | null>(
    null,
  );

  /**
   * The winter signs, for today's calendar day in Pittsburgh: the trail of
   * prints is a different walk each day. Read from the same cache the HUD reads,
   * so the card over the park and the task under it agree on the same trail.
   */
  const day = signDay(new Date(grownAt));
  const signs = useMemo(() => signsToday(day), [day]);
  /** The sign the floating card is over, when no flower or fungus is nearer. */
  const [nearbySign, setNearbySignInstance] = useState<SignInstance | null>(null);
  const lastHootRef = useRef(-20);
  const owlCalling = isWinterMonth(month) && OWL_PHASES.has(daylight.phase);

  useFrame(({ camera, clock }, delta) => {
    const pollinator = pollinatorRef.current;

    if (!pollinator) {
      return;
    }

    const elapsed = clock.getElapsedTime();

    // While anything is up on screen, the bee holds still. Otherwise you would
    // carry on flying blind behind it and surface somewhere else entirely.
    //
    // The preview modal is in this list now, and was not before: it does not
    // capture the keyboard the way the others do, but a THUMB held on the throttle
    // when it opens never sends its release, so a touch player would come back to
    // a bee that had flown off on its own.
    // `keyboardIsTaken`, not a second copy of its condition. This list used to
    // be written out again here and drifted: it was missing
    // `pollinatorPreviewOpen`, so a thumb held on the throttle when the preview
    // opened never sent its release and the bee flew off on its own. Adding a
    // modal, or the chat box, should not require remembering two places.
    const paused = keyboardIsTaken();

    if (paused) {
      keysRef.current.clear();
      resetVirtualInput();
    }

    const keys = keysRef.current;
    const map = keysNow();
    const cameraTarget = cameraTargetRef.current;
    const cameraPosition = cameraPositionRef.current;
    const direction = directionRef.current.set(0, 0, 0);
    const forward = forwardRef.current;
    const renderPosition = renderPositionRef.current;
    const right = rightRef.current;
    const targetPosition = targetPositionRef.current;
    const velocity = velocityRef.current;
    const pushOut = pushOutRef.current;

    // The Blue Slide. Fly to the top of Frick's slide and you ride it down: a
    // silly, discoverable thing the park's most recognisable landmark has always
    // wanted to let you do. Handled here, before flight, because while riding it
    // owns the bee's position and heading outright.
    const slide = slideRef.current;
    const parkId = activePark().id;

    if (slide.forPark !== parkId) {
      slide.forPark = parkId;
      slide.ride = slideRide();
      slide.riding = false;
      slide.t = 0;
    }

    if (slide.cooldown > 0) {
      slide.cooldown = Math.max(0, slide.cooldown - delta);
    }

    /**
     * What a round out in the park is doing to this bee, read once a frame.
     *
     * Held is a racer waiting for "go", a seeker counting, or a hider who has
     * hidden: it cannot fly or climb, and it can still turn and look. Racing is
     * every pollinator at the bee's speed, so the race is flown and not chosen
     * on the pollinator screen.
     */
    const outingHeld = outingFlight.held;
    const outingRacing = outingFlight.racing;

    if (holdEpochRef.current !== outingFlight.epoch) {
      holdEpochRef.current = outingFlight.epoch;
      // Stopped dead, once, as the hold begins. Zeroing the throttle alone
      // leaves the bee coasting on what it had: a butterfly drifts sixteen
      // units past a start line it is supposed to be held on.
      velocity.set(0, 0, 0);
      climbRef.current = 0;
      scrollAltitudeRef.current = 0;

      // Off the Blue Slide, if that is where the hold found them. The ride
      // owns the bee for three and a half seconds and ends with a shove, and
      // a seeker who is counting was carried ninety units down it and thrown
      // off the bottom while "held".
      if (slide.riding) {
        slide.riding = false;
        slide.cooldown = SLIDE_COOLDOWN;
      }

      // A racer standing on a flower when the countdown starts is in the air
      // for it. Only off a plain landing, never out of a minigame or a quiz.
      const ui = useGameStore.getState().ui;

      if (outingRacing && ui.landedOn && !ui.minigamePlantId && !ui.quiz) {
        useGameStore.getState().takeOff();
      }
    }

    // The Blue Slide catches any bee that comes near the top of it and owns it
    // for three and a half seconds, and one leg of the Frick loop passes eleven
    // units away. Not during a race, and not out from under a hold.
    if (
      !paused &&
      !outingRacing &&
      !outingHeld &&
      slide.ride &&
      !slide.riding &&
      slide.cooldown === 0
    ) {
      const top = slide.ride.top;
      const caught =
        Math.hypot(
          pollinator.position.x - top.x,
          pollinator.position.z - top.z,
        ) < SLIDE_CATCH_XZ &&
        Math.abs(pollinator.position.y - top.y) < SLIDE_CATCH_Y;

      if (caught) {
        slide.riding = true;
        slide.t = 0;
        // Face straight down the slope, at once, and swoosh.
        yawRef.current = slide.ride.yaw;
        pollinatorYawRef.current = -slide.ride.yaw;
        playSound("wing");
      }
    }

    const riding = slide.riding && slide.ride !== null;

    /**
     * Arrows turn the same yaw the mouse turns. There is only one. The slide
     * steers for you, so the keys are ignored while you are on it.
     *
     * The touch stick folds in here rather than anywhere new: it produces the same
     * -1..1 the arrow keys do, only continuous, so `turnInput` and `throttle` are
     * the one place the pad has to reach. With no pad mounted the singleton is all
     * zeroes and every one of these reads is exactly what it was.
     */
    /**
     * Holding Enter flies you to the find in front of you (Tab picks which):
     * it turns you toward it, flies on while it is ahead, and matches its height.
     * Any key of your own wins.
     */
    let steerTurn = 0;
    let steerThrottle = 0;
    let steerClimb = 0;
    const steerTo = targeting.point;

    if (steerTo && held(keys, map.steer) && !riding && !outingHeld) {
      const dx = steerTo.x - targetPosition.x;
      const dz = steerTo.z - targetPosition.z;
      // Forward is (sin yaw, -cos yaw); the signed turn to face the find.
      const turn = Math.atan2(dx, -dz) - yawRef.current;
      const off = Math.atan2(Math.sin(turn), Math.cos(turn));

      steerTurn = clamp(off * 3, -1, 1);
      steerThrottle = Math.hypot(dx, dz) > 2.5 && Math.abs(off) < 1 ? 1 : 0;
      steerClimb = clamp((steerTo.y + 1.5 - targetPosition.y) / 3, -1, 1);
    }

    const turnInput = axis(keys, map.left, map.right) || virtualInput.turn || steerTurn;

    if (!riding) {
      yawRef.current += turnInput * TURN_SPEED * flight.turn * delta;

      // Page Up and Page Down tilt the view; Home (in the input hook) levels it.
      const tilt = axis(keys, map.tiltUp, map.tiltDown);

      if (tilt !== 0) {
        pitchRef.current = clamp(pitchRef.current + tilt * TILT_SPEED * delta, PITCH_MIN, PITCH_MAX);
      }

      // The right stick tilts the view, as the mouse's vertical axis does.
      if (virtualInput.lookPitch !== 0) {
        pitchRef.current = clamp(
          pitchRef.current + virtualInput.lookPitch * TOUCH_PITCH_SPEED * delta,
          PITCH_MIN,
          PITCH_MAX,
        );
      }
    }

    const yaw = yawRef.current;
    const throttle = outingHeld
      ? 0
      : axis(keys, map.back, map.forward) || virtualInput.throttle || steerThrottle;

    // Forward is wherever you are looking.
    forward.set(Math.sin(yaw), 0, Math.cos(yaw) * -1).normalize();
    right.set(Math.cos(yaw), 0, Math.sin(yaw)).normalize();
    direction.copy(forward).multiplyScalar(throttle);

    const hasMovementInput = throttle !== 0;
    const isBoosting =
      (held(keys, map.boost) || virtualInput.boost) && hasMovementInput;
    const isPollinating = held(keys, map.land);
    // Rain slows a bare bee: wet wings are heavy wings. The coat keeps it dry and
    // quick, which is the whole point of putting one on.
    const rainSlow =
      weather.falling === "rain" && !useGameStore.getState().wearingRaincoat
        ? 0.62
        : 1;
    // In a race the moth is not half as fast again as the butterfly, and a
    // bee without a coat is not slower than one with. How quickly each turns
    // and answers the stick is left alone: that is what they feel like.
    const speed =
      BASE_SPEED *
      (outingRacing ? 1 : flight.speed * rainSlow) *
      (isBoosting ? BOOST_MULTIPLIER : 1);
    const altitudeInput = outingHeld
      ? 0
      : (axis(keys, map.dive, map.climb) || steerClimb) +
        scrollAltitudeRef.current +
        virtualInput.altitude;

    scrollAltitudeRef.current *= 0.82;

    // A gesture from the tray. An event rather than a rate, so it is taken once
    // and put back, and it defers to a gesture already running exactly as the
    // keyboard's F and G do.
    if (virtualInput.pendingGesture && gestureRef.current.kind === "none") {
      // The tray's Dance marks a patch exactly as G does. It played the
      // animation and said nothing, so a phone could never tell anybody.
      if (virtualInput.pendingGesture === "dance") {
        danceMarksPatch();
      }

      gestureRef.current = { kind: virtualInput.pendingGesture, time: 0 };
      virtualInput.pendingGesture = null;
    }

    if (hasMovementInput) {
      direction.normalize().multiplyScalar(speed);
    }

    if (riding) {
      // On the slide, the path owns the bee. Run t down it, accelerating like
      // gravity (slow at the lip, quick at the bottom), and bounce a little on
      // every slab. No collision: the ride is the one time the bee is meant to
      // be inside the landmark.
      const ride = slide.ride as SlideRide;
      slide.t += delta / SLIDE_SECONDS;
      const t = Math.min(1, slide.t);
      // Ease out onto the run-out rather than accelerating like the old t-squared
      // did: that made the bottom a blur that clipped through the concrete. The
      // path already hugs the steps, so the bounce only nudges the bee UP, never
      // down into them.
      const eased = t * (2 - t);
      const point = ride.at(eased);
      const bounce = Math.abs(Math.sin(t * Math.PI * 7)) * 0.14;

      targetPosition.set(point.x, point.y + bounce, point.z);
      velocity.set(0, 0, 0);
      climbRef.current = 0;

      if (slide.t >= 1) {
        // Off the run-out: a shove downhill, a little air, and a cheer.
        slide.riding = false;
        slide.cooldown = SLIDE_COOLDOWN;
        velocity.copy(forward).multiplyScalar(BASE_SPEED * flight.speed * 0.7);
        velocity.y = 5;
        gestureRef.current = { kind: "celebrate", time: 0 };
      }
    } else {
      // Responsiveness is what actually separates the species in the hand. A
      // hoverfly snaps to its target velocity; a butterfly drifts toward it and
      // keeps drifting after you let go.
      velocity.lerp(direction, 1 - Math.exp(-delta * 8 * flight.responsiveness));
      targetPosition.addScaledVector(velocity, delta);
      // Eased, not written in: the same top speed, reached over a tenth of a
      // second and let go of over a tenth. What is lost easing in is coasted
      // back easing out, so a held key still covers the distance it always did.
      climbRef.current +=
        (altitudeInput * ALTITUDE_SPEED - climbRef.current) * (1 - Math.exp(-delta * 10));
      targetPosition.y += climbRef.current * delta;

      targetPosition.x = clamp(targetPosition.x, world().minX + 2, world().maxX - 2);
      targetPosition.z = clamp(targetPosition.z, world().minZ + 2, world().maxZ - 2);

      // The floor follows the ground rather than sitting at a fixed altitude, so
      // the bee can drop all the way down into the ravine and skim the creek.
      const ground = terrainHeight(targetPosition.x, targetPosition.z);
      const wanted = targetPosition.y;

      targetPosition.y = clamp(
        targetPosition.y,
        ground + GROUND_CLEARANCE,
        ceiling(),
      );

      // Stopped by the ground or the ceiling: the speed that way is gone too,
      // or the bee would keep pressing into the floor after the key came up.
      if (targetPosition.y !== wanted) {
        climbRef.current = 0;
      }

      // The park is solid. Push out of anything the bee is inside, then re-clamp
      // to the ground: a push-out can shove you sideways into a hillside, and the
      // terrain has to win that argument or you end up buried.
      const resolved = resolveCollision(
        targetPosition.x,
        targetPosition.y,
        targetPosition.z,
      );

      if (resolved.hit) {
        // Which way the world had to shove us. That is the surface normal, near
        // enough, and it is the only direction the bee is not allowed to travel.
        pushOut
          .set(
            resolved.x - targetPosition.x,
            resolved.y - targetPosition.y,
            resolved.z - targetPosition.z,
          )
          .normalize();

        targetPosition.set(resolved.x, resolved.y, resolved.z);
        targetPosition.y = Math.max(
          targetPosition.y,
          terrainHeight(targetPosition.x, targetPosition.z) + GROUND_CLEARANCE,
        );

        // Kill only the velocity going INTO the wall, and keep whatever was
        // running along it, so the bee slides down a trunk rather than sticking
        // to it. Damping the whole vector instead would cut your speed by two
        // thirds for every frame you so much as brushed a leaf.
        const into = velocity.dot(pushOut);

        if (into < 0) {
          velocity.addScaledVector(pushOut, -into);
        }

        // Flown INTO it, not brushed along it: a bonk, a flinch and a puff. Once
        // per collision, not once per frame of leaning on the trunk.
        if (into < -BUMP_SPEED && elapsed - lastBumpRef.current > 0.4) {
          lastBumpRef.current = elapsed;
          squashRef.current = 1;
          playSound("bump");
          buzz("bump");
          setPuffs((count) => count + 1);
        }
      }
    }

    /**
     * Landing is a thing the bee does, not a menu that opens.
     *
     * While a flower has the player (the landing card, its minigame, its quiz),
     * the bee that is DRAWN flies down and settles on that flower's perch, and
     * lifts off again when it lets go. The bee that is SIMULATED does not move:
     * `targetPosition` stays where the player parked it, so what the debug
     * readout reports, what the flight helpers steer by and where the player
     * resumes from are all exactly what they were.
     */
    const ui = useGameStore.getState().ui;
    const flower =
      ui.landedOn ?? ui.quiz ?? ui.winterId ?? ui.landedSign ?? ui.signTask ?? null;
    const heldKey = flower?.key ?? (ui.minigamePlantId ? perchKeyRef.current : null);

    if (heldKey !== perchKeyRef.current) {
      const landing = heldKey !== null;

      if (landing) {
        const instance = species.find((candidate) => candidate.key === heldKey);
        const sign = instance
          ? undefined
          : signs.find((candidate) => candidate.key === heldKey);

        if (instance) {
          perchRef.current.set(...perchPoint(instance, fineRef.current ? "high" : "low"));
          // Standing on it, not sunk into it.
          perchRef.current.y += 0.26;
          playSound("land");
          buzz("land");
          setPuffs((count) => count + 1);
        } else if (sign) {
          // On a trail, down on the print you came to, not back at the start.
          const print = sign.prints
            ? nearestPrint(sign, weather, targetPosition.x, targetPosition.z)
            : null;

          if (print) {
            perchRef.current.set(print.x, print.y + 0.4, print.z);
          } else {
            perchRef.current.set(...sign.perch);
          }

          perchRef.current.y += 0.26;
          playSound("land");
          buzz("land");
          setPuffs((count) => count + 1);
        } else {
          // The flower has left the park's list in the moment between the card
          // opening and this frame (the hour rolled, the park changed). Settle
          // where the bee already is: the perch still held the LAST flower, or
          // the origin on a first landing, and the bee and the camera eased
          // off to it.
          perchRef.current.copy(targetPosition);
        }
      } else {
        playSound("takeoff");
      }

      perchKeyRef.current = heldKey;
      setPerched(landing);
    }

    const settling = perchKeyRef.current !== null ? 1 : 0;

    settleRef.current += (settling - settleRef.current) * (1 - Math.exp(-delta * 5.5));

    const settle = settleRef.current;
    // Smoothstep, so it eases off the flight path and eases onto the flower.
    const onPerch = settle * settle * (3 - 2 * settle);
    const bob =
      Math.sin(elapsed * (hasMovementInput ? 9 : 3.2)) * 0.08 * (1 - onPerch);

    renderPosition.set(targetPosition.x, targetPosition.y + bob, targetPosition.z);

    if (fineRef.current) {
      // Drawn clear of the fine park's steps as well as of the real ground:
      // at the foot of a steep bank a step can stand over the height the
      // flight floor is measured from, and the bee skimmed along inside it.
      const rise = groundDrop(targetPosition.x, targetPosition.z, "high");

      if (rise > 0) {
        renderPosition.y = Math.max(
          renderPosition.y,
          terrainHeight(targetPosition.x, targetPosition.z) + rise + GROUND_CLEARANCE,
        );
      }
    }

    renderPosition.lerp(perchRef.current, onPerch);
    // A little hop on the way down and on the way back up. Not for anybody
    // who asked for less motion: they get the bee moved to the flower and
    // nothing more.
    renderPosition.y += stillAir.current ? 0 : Math.sin(Math.PI * settle) * 0.7;
    pollinator.position.lerp(
      renderPosition,
      1 - Math.exp(-delta * 12),
    );

    // The flinch after a bump: squashed flat for an instant, then round again.
    squashRef.current *= Math.exp(-delta * 9);
    pollinator.scale.set(
      1 + squashRef.current * 0.16,
      1 - squashRef.current * 0.2,
      1 + squashRef.current * 0.16,
    );

    // Run down any gesture in progress.
    const gesture = gestureRef.current;

    if (gesture.kind !== "none") {
      gesture.time += delta;

      // Flying cancels it: you shouldn't be stuck admiring the bee's back while
      // trying to get somewhere.
      if (gesture.time >= GESTURE_DURATION[gesture.kind] || throttle !== 0) {
        gestureRef.current = { kind: "none", time: 0 };
      }
    }

    const activeGesture = gestureRef.current.kind;

    // The bee faces where you're looking, which is also where it flies. During
    // a gesture it swings a half-turn to face the camera instead, then comes
    // back on its own.
    //
    // Note the NEGATED yaw. three's rotation.y = t sends the model's -Z nose to
    // (-sin t, 0, -cos t), while the camera's forward is (+sin t, 0, -cos t).
    // The X components have opposite signs, so feeding yaw in directly turns the
    // bee the wrong way: mirrored about the view axis. At yaw 0 the two agree,
    // which is exactly why this survived so long: every screenshot taken facing
    // straight ahead looks perfect, and the bee only peels away once you turn.
    const facing = activeGesture === "none" ? -yaw : -yaw + Math.PI;
    const turnDelta = Math.atan2(
      Math.sin(facing - pollinatorYawRef.current),
      Math.cos(facing - pollinatorYawRef.current),
    );
    pollinatorYawRef.current += turnDelta * (1 - Math.exp(-delta * 9));

    pollinator.rotation.y = pollinatorYawRef.current;

    // Bank into the turn. Roll comes from how fast the heading is actually
    // changing, so the mouse leans the bee as well as the keys do, eased so it
    // rolls into the lean rather than snapping to it.
    const yawRate = delta > 0 ? (yaw - lastYawRef.current) / delta : 0;

    lastYawRef.current = yaw;

    const bankTarget = clamp(
      -yawRate * 0.1 * (hasMovementInput ? 1 : 0.45) * (isBoosting ? 1.4 : 1),
      -0.36,
      0.36,
    );

    bankRef.current += (bankTarget - bankRef.current) * (1 - Math.exp(-delta * 7));
    pollinator.rotation.z =
      bankRef.current + (hasMovementInput ? 0 : Math.sin(elapsed * 3) * 0.03);

    // Nose up into a climb, down into a dive, and a touch down when hurrying.
    // Pitched about the bee's OWN side-to-side axis, which needs the yaw applied
    // first; the slide keeps the old order, since it was tuned in it.
    pollinator.rotation.order = riding ? "XYZ" : "YXZ";

    const pitchTarget =
      clamp(climbRef.current / ALTITUDE_SPEED, -1, 1) * 0.3 * (1 - onPerch) -
      (isBoosting ? 0.1 : 0);

    bodyPitchRef.current += (pitchTarget - bodyPitchRef.current) * (1 - Math.exp(-delta * 8));
    pollinator.rotation.x = riding ? SLIDE_PITCH : bodyPitchRef.current;

    if (isBoosting && !wasBoostingRef.current) {
      playSound("boost");
    }

    wasBoostingRef.current = isBoosting;
    movementState.current = riding
      ? "Flying"
      : isPollinating
      ? "Pollinating"
      : isBoosting
      ? "Boosting"
      : hasMovementInput
        ? "Flying"
        : "Hovering";

    const calm = stillAir.current;
    // The view tips up as you climb and down as you dive, then settles back.
    const tiltTarget = calm ? 0 : -clamp(climbRef.current / ALTITUDE_SPEED, -1, 1) * AUTO_TILT * (1 - onPerch);

    autoTiltRef.current += (tiltTarget - autoTiltRef.current) * (1 - Math.exp(-delta * 2.5));

    if (shadowRef.current) {
      placeHeightShadow(shadowRef.current, pollinator.position, onPerch, fineRef.current);
    }

    followCamera(
      camera,
      pollinator.position,
      {
        yaw,
        pitch: clamp(pitchRef.current + autoTiltRef.current, PITCH_MIN, PITCH_MAX),
        velocity,
        onPerch,
        calm,
        boosting: isBoosting,
        fine: fineRef.current,
        delta,
      },
      { target: cameraTarget, position: cameraPosition, pull: cameraPullRef, fov: fovRef },
    );


    // One wind clock and strength for every swaying material; still for less motion.
    wind.time.value = elapsed;
    wind.strength.value = stillAir.current ? 0 : windStrength(weather.wind);

    if (!stillAir.current) {
      wind.flow.value += delta;
      // The cloud shadows go over on the wind, faster when it blows.
      air.drift.value.x += delta * (1.6 + wind.strength.value * 4);
      air.drift.value.y += delta * (0.7 + wind.strength.value * 1.6);
    }

    if (sunRef.current) {
      followSun(sunRef.current, pollinator.position, sky, ultraRef.current);
    }

    if (elapsed - lastDebugUpdate.current > TICK_SECONDS) {
      lastDebugUpdate.current = elapsed;

      const { instance, sign, debug } = flightTick({
        species,
        signs,
        target: targetPosition,
        drawn: pollinator.position,
        yaw: yawRef.current,
        tilt: clamp(pitchRef.current + autoTiltRef.current, PITCH_MIN, PITCH_MAX),
        gesture: gestureRef.current.kind,
        movement: movementState.current,
        speed: velocity.length(),
        keys,
        elapsed,
        daylight,
        month,
        weather,
        owlCalling,
        clockIsReal,
        calendarIsReal,
        weatherIsReal,
        lastHoot: lastHootRef,
      });

      if (instance?.key !== nearbyInstance?.key) {
        setNearbyInstance(instance);
      }

      if (sign?.key !== nearbySign?.key) {
        setNearbySignInstance(sign);
      }

      onDebugChange(debug);
    }
  });

  return (
    <>
      {/* The sky is the real Pittsburgh sky in its colours and its sun: blue at
          noon, warm at the rim when the sun is low, grey under cloud, navy at
          night. Painted in bands rather than modelled; see sky-dome.tsx. */}
      <SkyDome cloudCover={weather.cloudCover} lit={ultra} sky={sky} />
      {/* On Ultra the sky itself lights the park (see `SkyLight`), so the two
          flat lamps that stand in for it are turned most of the way down. */}
      <ambientLight
        color={sky.ambientColor}
        intensity={sky.ambientIntensity * (ultra ? 0.3 + lampsAtNight : 1)}
      />
      <directionalLight
        castShadow
        color={sky.sunColor}
        intensity={sky.sunIntensity}
        ref={sunRef}
        shadow-bias={-0.0012}
        // A soft edge on Ultra: the sun is a disc, not a point.
        shadow-radius={ultra ? 2.6 : 1}
        // Twice as far in every direction on Ultra, so the trees across the
        // creek throw shadows too. The map is 4096 across there, which keeps a
        // texel under a tenth of a unit: fine under a soft edge.
        shadow-camera-bottom={-shadowReach}
        shadow-camera-far={ultra ? 420 : 300}
        shadow-camera-left={-shadowReach}
        shadow-camera-right={shadowReach}
        shadow-camera-top={shadowReach}
        // A quarter of the texels on a phone. The shadows are soft and the screen
        // is small; the difference is hard to see and easy to feel.
        shadow-mapSize={
          coarsePointerNow() ? [1024, 1024] : fineShadows ? [4096, 4096] : [2048, 2048]
        }
      />
      {/* The sky's own light, from the side the sun is not on. Cool against the
          sun's warm, and with no shadows of its own: it is what stops the
          shaded side of everything being one flat dark, and it is the cheapest
          depth in the scene. */}
      <directionalLight
        color="#bcd4ff"
        intensity={sky.sunIntensity * 0.2}
        position={[-sky.sun[0] * 100, 40, -sky.sun[2] * 100]}
      />
      <hemisphereLight
        args={[
          sky.ambientColor,
          sky.groundColor,
          sky.hemiIntensity * (ultra ? 0.35 + lampsAtNight : 1),
        ]}
      />
      {/* Haze at the far edge of the park, so the map ends in distance rather
          than at a hard border. Night closes in tighter. */}
      <fogExp2 args={[sky.fogColor, sky.fogDensity]} attach="fog" />

      <Terrain month={month} />
      <Creek />
      <Landmarks />
      <Foliage month={month} />
      <SpeciesField hour={daylight.hour} month={month} instances={species} />
      {/* The insects already on the flowers. Drawn after the field so they sit
          on top of the blooms they are working rather than inside them. */}
      <FlowerVisitors
        busy={busy}
        hour={daylight.hour}
        instances={species}
        month={month}
      />
      {/* Columns of light over patches somebody danced about. */}
      <PatchMarks />
      {/* The gates of a race, and the ring round a hiding place. */}
      <OutingMarks />

      {/* What is actually falling on Pittsburgh right now. */}
      <WeatherLayer weather={weather} />

      {/* The other things alive in the park: foragers by day, fireflies at dusk,
          a bird turning overhead. Gated by the hour and the sky, like the rest
          of it. */}
      <AmbientLife daylight={daylight} weather={weather} />

      {/* Anchored over the thing itself, not pinned to the screen. */}
      {nearbyInstance ? (
        <SpeciesTag daylight={daylight} month={month} instance={nearbyInstance} />
      ) : nearbySign ? (
        <SignTag instance={nearbySign} />
      ) : null}

      {/* Galls, a queen's spot, a pellet and its owl, prints in new snow. */}
      <SignMarks
        fine={quality !== "low"}
        month={month}
        owlCalling={owlCalling}
        signs={signs}
        weather={weather}
      />

      {/* Everybody else in the party. Renders nothing at all when you are alone,
          which is every solo session. */}
      <OtherBees />
      <SceneHandle />
      <QualityGuard />
      {/* The park, photographed. Mounted is on: see ultra-pipeline.tsx. */}
      {ultra ? (
        <>
          <UltraPipeline clear={directSun} focus={pollinatorRef} landed={perched} />
          <UltraDust clear={directSun} />
          <UltraLeaves month={month} />
          {/* Only once it is dark. A lamp that is switched off still costs
              what a lit one does, in every pixel of every surface, and four
              of them were a fifth of the frame at midday. Mounting them at
              dusk rebuilds the park's shaders once, which is a stutter of a
              moment, twice a day. */}
          {lampsLit ? (
            <UltraNight focus={pollinatorRef} hour={daylight.hour} instances={species} month={month} />
          ) : null}
        </>
      ) : null}

      {/* How high up you are, drawn on the ground. Eight-sided, like everything. */}
      <mesh ref={shadowRef} renderOrder={2} rotation={[-Math.PI / 2, 0, 0]} userData={{ heightShadow: true }}>
        <circleGeometry args={[1, 8]} />
        <meshBasicMaterial color="#1b2416" depthWrite={false} opacity={0.3} transparent />
      </mesh>

      {/* Actual bee size, near enough. The world grew around it instead. */}
      <group
        ref={pollinatorRef}
        position={startPosition()}
        scale={1}
        // Names this node in the graph, the way the remote bees are named. The
        // flight position lives here and nowhere else: it is deliberately not
        // persisted, so a test that reads the save file to find out where the
        // bee is reads `null` and passes against anything.
        userData={{ playerBee: true }}
      >
        <PollinatorModel
          photographed
          animationState={
            // Feet down, wings folded to an idle flick.
            perched
              ? "idle"
              : playerMovement === "Pollinating"
              ? "pollinating"
              : playerMovement === "Flying" || playerMovement === "Boosting"
                ? "flying"
                : "hovering"
          }
          // How cold Pittsburgh is, 0 warm to 1 freezing. A bee shivers below
          // about twelve degrees, the same cold that grounds the foragers.
          chill={clamp((12 - weather.temperature) / 12, 0, 1)}
          gestureRef={gestureRef}
          // The coat only appears while it is raining and the player is wearing
          // it. Take it off in the rain and the bee gets wet, and slow.
          showRaincoat={raining && wearingRaincoat}
          // Pollen baskets on the hind legs, once you're actually carrying some.
          hasPollen={pollinatedCount > 0}
          pollinator={selectedPollinator}
        />
      </group>

      {/* A sibling, NOT a child of the group above: the motes are dropped into
          world space and left behind, which is what makes it a trail. It reads
          the bee's position from the same ref. `burst` puffs on a success. */}
      <PollinatorTrail
        burst={pollinationCue + puffs}
        color={selectedPollinator.trailColor ?? DEFAULT_POLLINATOR.trailColor}
        effect={selectedPollinator.trailEffect}
        sourceRef={pollinatorRef}
      />
    </>
  );
}
