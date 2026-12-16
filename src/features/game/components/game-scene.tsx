"use client";

import { createRoot, extend, useFrame, useThree } from "@react-three/fiber";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import type { DirectionalLight, Group, Mesh, MeshBasicMaterial, PerspectiveCamera } from "three";
import { Color, Vector3 } from "three";
import {
  countUnlocked,
  DEFAULT_POLLINATOR,
  parkUnlocked,
  useGameStore,
  type PlayerMovementState,
} from "@/features/game/state/game-store";
import { trackEvent } from "@/lib/analytics";
import {
  playSound,
  setAreaAmbience,
  setSoundEnabled,
  setVolume,
  stopAllAudio,
} from "../audio/sound";
import { speciesFor } from "../models/pollinators";
import { PollinatorModel } from "./pollinator-model";
import { sendMark, sendPose } from "../state/party-client";
import { updateVoiceDistances } from "../state/party-voice";
import { outingFlight, usePartyStore } from "../state/party-store";
import { outingTick } from "../state/outing-flight";
import { parkOf } from "@party/protocol";
import { PollinatorTrail } from "./pollinator-trail";
import { PollinatorPreview } from "./pollinator-preview";
import { Creek, Foliage, Landmarks, Terrain } from "./frick-park";
import { OtherBees, SceneHandle } from "./other-bees";
import { PartyChat } from "./party-chat";
import { PartyGames } from "./party-games";
import { SpeciesField } from "./species-field";
import { WeatherLayer } from "./weather";
import { AmbientLife } from "./ambient-life";
import { FieldNotes } from "./field-notes";
import { FlowerVisitors } from "./flower-visitors";
import { LandingMenu } from "./landing-menu";
import { PatchMarks } from "./patch-marks";
import { OutingMarks } from "./outing-marks";
import { PanelPin } from "./panel-pin";
import { RotateNotice } from "./rotate-notice";
import { TouchControls } from "./touch-controls";
import { useAutoFold } from "../hooks/use-auto-fold";
import {
  coarsePointerNow,
  useCoarsePointer,
  usePortraitPhone,
} from "../hooks/use-media-query";
import { Quiz } from "./quiz";
import { WinterId } from "./winter-id";
import { SpeciesTag } from "./species-tag";
import { FirstFlight } from "./first-flight";
import { PlantEntry } from "./plant-entry";
import { PollinationMinigame } from "./pollination-minigame";
import { Moments } from "./moments";
import { ProgressionWatcher } from "./progression-watcher";
import { DetailToggle, UltraToggle } from "./detail-toggle";
import { QualityGuard } from "./quality-guard";
import { air, cloudShadow, mistiness } from "../world/air";
import { still } from "../world/still";
import { UltraDust, UltraLeaves } from "./ultra-dust";
import { UltraNight } from "./ultra-night";
import { UltraPipeline } from "./ultra-pipeline";
import { useQuality } from "../hooks/use-quality";
import { SkyDome } from "./sky-dome";
import { SoundToggle } from "./sound-toggle";
import { pinQuality, pinnedQuality, type Quality } from "../models/quality";
import { perchPoint } from "../world/perch";
import { wind, windStrength } from "../world/wind";
import { buzz } from "../audio/haptics";
import { CloudSync, SyncStatus } from "./cloud-sync-badge";
import { KeyHints } from "./key-hints";
import { SignCard, TrailPrompt } from "./sign-card";
import { SignMarks } from "./sign-marks";
import { SignTag } from "./sign-tag";
import { SignTask } from "./sign-task";
import { OWL_PHASES } from "../data/signs";
import {
  distanceToSign,
  nearestPrint,
  signDay,
  signIsOut,
  signsToday,
  trailEnd,
  type SignInstance,
} from "../world/sign-scatter";
import { isWinterMonth } from "../world/winter";
import { MAX_PHOTOS, usePhotoStore } from "../state/photo-store";
import { PLANTS, PLANTS_BY_ID } from "../data/plants";
import {
  scatterSpecies,
  hasComeUp,
  landingHeight,
  isFindable,
  DISCOVERY_RADIUS,
  type SpeciesInstance,
} from "../world/species-scatter";
import { seedlingInstances } from "../world/seedlings";
import { resolveCollision } from "../world/collision";
import {
  daylightAt,
  daylightForHour,
  pittsburghDate,
  type Daylight,
} from "../world/daylight";
import { pittsburghMonth, seasonFor } from "../world/season";
import { resetVirtualInput, virtualInput } from "../state/virtual-input";
import {
  applyWeather,
  FAIR_WEATHER,
  fungusFlush,
  toFahrenheit,
  type Weather,
} from "../world/weather";
import { momentsNow } from "../world/weather-moments";
import {
  activePark,
  areaAt,
  ceiling,
  setActivePark,
  startPosition,
  groundDrop,
  terrainHeight,
  waterLevel,
  world,
  GROUND_CLEARANCE,
  PARK_LIST,
  type ParkId,
} from "../world/terrain";
import { slideRide, type SlideRide } from "../world/slide-ride";
import styles from "./game-scene.module.css";

extend(THREE as unknown as Parameters<typeof extend>[0]);

type DebugState = {
  areaId: string;
  area: string;
  altitude: number;
  heading: number;
  movement: PlayerMovementState;
  speed: number;
  x: number;
  z: number;
  /** Which physical keys the game is currently seeing held. */
  input: string;
  /** The last minigame score, 0 to 1. The only window onto the difficulty. */
  score: number;
};

/**
 * The bee is now roughly bee-sized, under a unit long against seventy-unit
 * trees: so everything that used to be tuned against a bee the size of a shrub
 * has to be retuned. It flies faster because the park is enormous, and the
 * camera sits close because at this scale a few units back is already a long way.
 */
const BASE_SPEED = 26;
const BOOST_MULTIPLIER = 2.2;
const ALTITUDE_SPEED = 17;
const MOUSE_SENSITIVITY = 0.0024;
/** Radians per second when steering with the arrow keys. */
const TURN_SPEED = 2;
/**
 * Radians per second the right stick tilts the view.
 *
 * Its own constant rather than a reuse of `MOUSE_SENSITIVITY`, because that one is
 * per pixel of mouse travel and this one is per second of held thumb. They are
 * different units for different hands.
 */
const TOUCH_PITCH_SPEED = 1.1;
const CAMERA_DISTANCE = 4.4;
const CAMERA_HEIGHT = 1.5;

/** The Blue Slide ride: how close to the top catches you, how long the ride
 *  lasts, how far the bee tips nose-down on the way, and the pause after so the
 *  run-out does not throw you straight back on. */
const SLIDE_CATCH_XZ = 12;
const SLIDE_CATCH_Y = 10;
const SLIDE_SECONDS = 3.6;
const SLIDE_PITCH = 0.34;

/** How hard you have to fly into something for it to count as a bump. */
const BUMP_SPEED = 12;
/** The lens: as it was, and a little wider when the bee hurries. */
const BASE_FOV = 52;
const BOOST_FOV = 58;
const SLIDE_COOLDOWN = 1.5;

/**
 * The control scheme, as physical keys.
 *
 *   turn     Mouse, or Left / Right, or A / D
 *   fly      Up / Down, or W / S
 *   climb    E / Q, or the scroll wheel
 *   boost    Shift
 *   act      Space
 *   read     R
 *   greet    F
 *   dance    G
 *
 * The mouse and the turn keys drive one and the same yaw. The bee points where
 * you're looking, and that is also the direction it flies.
 */
const TURN_LEFT = ["ArrowLeft", "KeyA"];
const TURN_RIGHT = ["ArrowRight", "KeyD"];
const FLY_FORWARD = ["ArrowUp", "KeyW"];
const FLY_BACK = ["ArrowDown", "KeyS"];
const CLIMB = ["KeyE"];
const DIVE = ["KeyQ"];
const BOOST = ["ShiftLeft", "ShiftRight"];
const GREET_KEY = "KeyF";
const DANCE_KEY = "KeyG";
const RAINCOAT_KEY = "KeyC";
const READ_KEY = "KeyR";
const PHOTO_KEY = "KeyP";

const STEER_CODES = new Set([
  ...TURN_LEFT,
  ...TURN_RIGHT,
  ...FLY_FORWARD,
  ...FLY_BACK,
  ...CLIMB,
  ...DIVE,
]);

const ACTION_CODES = new Set([
  ...BOOST,
  "Space",
  GREET_KEY,
  DANCE_KEY,
  READ_KEY,
  PHOTO_KEY,
]);

/**
 * True when a popover owns the keyboard.
 *
 * The scene listens on WINDOW and calls preventDefault on every key it knows,
 * which is A, D, W, S, E, Q, F, G, R, P, Space and Shift. Ungated, that means
 * two things, and both were live bugs:
 *
 *  - You cannot type. Both common vowels are in that set, so an input inside a
 *    popover never sees most letters. There is no way to write PETAL.
 *  - The keys still FIRE. P during the quiz took a photograph. G during the quiz
 *    made the bee waggle-dance behind the dialog.
 *
 * So while anything is open, the scene takes its hands off the keyboard
 * entirely. Escape is handled before this gate, because it is how the popovers
 * are closed.
 */

/**
 * A dance beside a flower marks it, for you and for the room.
 *
 * One function for the key and the touch tray, so the two cannot drift apart
 * again. Only beside a plant: a mushroom is not forage.
 */
function danceMarksPatch() {
  const store = useGameStore.getState();
  const near = store.ui.nearby;

  if (near?.kind !== "plant" || near.x === undefined) {
    return;
  }

  // A hider may still dance, and the dance must not stand a column of light
  // 130 units tall over the flower they are hiding on.
  if (outingFlight.hiding) {
    return;
  }

  const patch = {
    species: near.id,
    commonName: PLANTS_BY_ID.get(near.id)?.commonName ?? near.id,
    x: near.x,
    z: near.z ?? 0,
  };

  store.markPatch(patch);
  // Tell the room, so the dance reaches somebody. This is the whole point of a
  // dance: it is addressed to other bees.
  sendMark(patch);
}

export function inputSuspended(ui: {
  activeEntry: unknown;
  landedOn: unknown;
  minigamePlantId: unknown;
  pollinatorPreviewOpen: boolean;
  quiz: unknown;
  winterId: unknown;
  landedSign: unknown;
  signTask: unknown;
}) {
  return Boolean(
    ui.activeEntry ||
      ui.landedOn ||
      ui.minigamePlantId ||
      ui.quiz ||
      ui.winterId ||
      ui.landedSign ||
      ui.signTask ||
      ui.pollinatorPreviewOpen,
  );
}

/**
 * True when ANYTHING else has the keyboard: a popover, or the party chat box.
 *
 * The chat is not a popover. It sits open beside the park with the game running
 * behind it, so it cannot join the list above, and it lives in a different store
 * besides. But for the keyboard it is the same question, asked in five places,
 * and writing `|| chatFocused` at each of the five is precisely the drift the
 * comment above is about.
 *
 * Typing "wasd" into the chat box would otherwise fly the bee across the park
 * while you wrote a sentence. The input also stops its own events from reaching
 * the window, which handles most of it; this handles what that cannot, which is
 * holding a key down, clicking into the chat, and having the release swallowed
 * so the bee flies on forever.
 */
/**
 * The nearest thing under the pointer that scrolls by itself and has somewhere
 * to scroll to, or null over the park. With the pointer locked for flying the
 * event's target is the canvas, which is the park.
 */
function scrollerUnder(target: EventTarget | null): Element | null {
  for (
    let node = target instanceof Element ? target : null;
    node && node !== document.body;
    node = node.parentElement
  ) {
    if (node.scrollHeight > node.clientHeight + 1) {
      const overflow = getComputedStyle(node).overflowY;

      if (overflow === "auto" || overflow === "scroll") {
        return node;
      }
    }
  }

  return null;
}

export function keyboardIsTaken() {
  return (
    inputSuspended(useGameStore.getState().ui) ||
    usePartyStore.getState().chatFocused
  );
}

export type Gesture = "none" | "greet" | "dance" | "celebrate";

/** How long the bee holds an about-face before turning back to fly on. */
const GESTURE_DURATION: Record<Gesture, number> = {
  none: 0,
  greet: 1.7,
  dance: 3.4,
  // A quick joyful hop and barrel roll when a flower takes. Short, so it never
  // gets in the way of flying on to the next one.
  celebrate: 1.6,
};

const MIST_WHITE = new Color("#ffffff");

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** True if any of these physical keys is currently held. */
function held(keys: Set<string>, codes: string[]) {
  return codes.some((code) => keys.has(code));
}

/** -1, 0 or 1 from an opposing pair of keys. */
function axis(keys: Set<string>, negative: string[], positive: string[]) {
  return (held(keys, positive) ? 1 : 0) - (held(keys, negative) ? 1 : 0);
}

function R3FViewport({
  busy,
  canvasRef,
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
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  daylight: Daylight;
  month: number;
  onDebugChange: (state: DebugState) => void;
  weather: Weather;
  /** False when `?weather=` pinned the sky. Only a real one earns a moment. */
  weatherIsReal: boolean;
  /** False when `?hour=` pinned the clock. Only a real hour is a phase seen. */
  clockIsReal: boolean;
  /** False when `?month=` pinned the calendar. Same, for the seasons. */
  calendarIsReal: boolean;
}) {
  /**
   * The scene lives in an imperative R3F root, so it does not re-render when the
   * outer component does. When the hour ticks over, the new daylight has to be
   * pushed into the tree by hand, or the sun would be frozen at whatever time
   * the page happened to load.
   */
  const rootRef = useRef<ReturnType<typeof createRoot> | null>(null);
  const disposeTimer = useRef<number | null>(null);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;

    if (!canvas || !container) {
      return;
    }

    /**
     * Survive React's development double-invoke.
     *
     * With `reactStrictMode`, dev mounts, tears down and remounts every effect
     * once. A synchronous `root.unmount()` in the cleanup disposes the WebGL
     * context that the immediate remount then reuses, and R3F, told to
     * `createRoot` a second time on the same canvas, warns and loses the context:
     * the canvas goes transparent and the whole park is replaced by the shell's
     * flat background for the rest of the session. This never bit a hard page load
     * (the root is created once and never torn down), but it bit every CLIENT-side
     * mount of the scene: the offline run, reached by clicking Begin, and /play
     * reached by an in-app link rather than a reload.
     *
     * So the teardown below is DEFERRED to the next tick, and a remount that
     * arrives first cancels it and reuses the existing root rather than building a
     * second one. On a real unmount nothing cancels it and the root is disposed.
     */
    if (disposeTimer.current !== null) {
      window.clearTimeout(disposeTimer.current);
      disposeTimer.current = null;
    }

    const root = rootRef.current ?? createRoot(canvas);
    rootRef.current = root;
    let mounted = true;

    const configure = async () => {
      const rect = container.getBoundingClientRect();

      if (!mounted || rect.width <= 0 || rect.height <= 0) {
        return;
      }

      // Do NOT touch canvas.width/height here. Those are the drawing buffer, and
      // three sizes it as CSS size x pixel ratio. Forcing it to the CSS size on a
      // retina screen leaves the GL viewport twice the buffer, so you render the
      // bottom-left quadrant blown up 2x, the bee ends up in the top-right
      // corner instead of centred, and only on HiDPI displays.
      /**
       * A phone is not a desktop GPU, and this scene was tuned for one.
       *
       * A modern phone reports a device pixel ratio of 3, so an uncapped buffer
       * would be nine times the pixels of the same view on a laptop, for a screen
       * you hold at arm's length. Capping at 1.5 and dropping antialiasing is most
       * of the cost back for very little that is visible at that size.
       *
       * These numbers are a considered starting point rather than a measured one:
       * they want tuning against a real mid-range phone, which is not something
       * emulation can tell us.
       */
      const coarse = coarsePointerNow();

      await root.configure({
        camera: { fov: 52, position: [0, 4.8, 8.2] },
        dpr: Math.min(window.devicePixelRatio, coarse ? 1.5 : 2),
        gl: { antialias: !coarse, preserveDrawingBuffer: true },
        shadows: true,
        size: {
          height: rect.height,
          left: rect.left,
          top: rect.top,
          width: rect.width,
        },
      });

      if (mounted) {
        root.render(
          <ScoutScene
            busy={busy}
            daylight={daylight}
            month={month}
            onDebugChange={onDebugChange}
            weather={weather}
            weatherIsReal={weatherIsReal}
            clockIsReal={clockIsReal}
            calendarIsReal={calendarIsReal}
          />,
        );
      }
    };

    void configure();

    const observer = new ResizeObserver(() => {
      void configure();
    });
    observer.observe(container);

    return () => {
      mounted = false;
      observer.disconnect();

      // Defer the teardown so a StrictMode remount (which runs before this timer
      // fires) can cancel it above and keep the root. On a genuine unmount the
      // timer fires and the root and its GL context are released.
      disposeTimer.current = window.setTimeout(() => {
        disposeTimer.current = null;
        rootRef.current = null;
        root.unmount();
      }, 0);
    };
    // Deliberately NOT depending on daylight: rebuilding the whole WebGL root
    // every minute would regenerate the terrain and every prop in the park.
    // The hour is pushed in separately, below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onDebugChange]);

  // Push the new hour into the existing tree. React reconciles; nothing is torn
  // down, and the scatter and geometry stay memoised across the re-render.
  useEffect(() => {
    rootRef.current?.render(
      <ScoutScene
        busy={busy}
        daylight={daylight}
        month={month}
        onDebugChange={onDebugChange}
        weather={weather}
        weatherIsReal={weatherIsReal}
        clockIsReal={clockIsReal}
        calendarIsReal={calendarIsReal}
      />,
    );
  }, [
    busy,
    calendarIsReal,
    clockIsReal,
    daylight,
    month,
    onDebugChange,
    weather,
    weatherIsReal,
  ]);

  return <canvas className={styles.canvas} ref={canvasRef} />;
}

function ScoutScene({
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

  // Rain is the only time the coat means anything. A ref so the keyboard handler,
  // which is registered once, can still ask whether it is raining right now.
  const raining = weather.falling === "rain";
  const rainingRef = useRef(raining);
  useEffect(() => {
    rainingRef.current = raining;
  }, [raining]);
  // This scene's own canvas. A document-wide query would grab whichever canvas
  // mounted first, which is the preview modal's as soon as that opens.
  const canvas = useThree((state) => state.gl.domElement);
  const pollinatorRef = useRef<Group>(null);
  const keysRef = useRef(new Set<string>());
  const lastDebugUpdate = useRef(0);
  const movementState = useRef<PlayerMovementState>("Hovering");
  const pollinatorYawRef = useRef(0);
  const scrollAltitudeRef = useRef(0);
  /**
   * One yaw for everything: where you look, where the bee points, and where it
   * flies. The mouse turns it and the arrow keys turn it, and both mean the
   * same thing.
   *
   * An earlier version split this into a separate heading and camera-look. That
   * is a two-stick idea, and on a mouse and keyboard it just means the bee can
   * fly one way while facing another. What you are looking at IS forward.
   */
  const yawRef = useRef(0);
  const pitchRef = useRef(0.18);
  /** Last pointer position, for engines that don't give us movementX outside pointer lock. */
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  /** An in-progress gesture: the bee turning to face the player. */
  const gestureRef = useRef<{ kind: Gesture; time: number }>({
    kind: "none",
    time: 0,
  });

  // A flower just took, and the panel that was covering the bee has closed.
  // Celebrate now, where it can actually be seen. The cue only ever bumps on a
  // successful dismissal, so no guard beyond skipping the initial zero.
  const pollinationCue = useGameStore((state) => state.pollinationCue);
  useEffect(() => {
    if (pollinationCue === 0) {
      return;
    }

    gestureRef.current = { kind: "celebrate", time: 0 };
  }, [pollinationCue]);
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
  const stillAir = useRef(false);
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
    air.night.value = Math.min(1, Math.max(0, (0.32 - sky.brightness) / 0.22));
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
    Math.min(1, Math.max(0, sky.sun[1] * 6)) *
    (sky.brightness > 0.3 ? 1 : 0);
  const fineRef = useRef(quality !== "low");
  const ultraRef = useRef(ultra);

  useEffect(() => {
    fineRef.current = quality !== "low";
    ultraRef.current = quality === "ultra";
  }, [quality]);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      stillAir.current = query.matches;
    };

    sync();
    query.addEventListener("change", sync);

    return () => query.removeEventListener("change", sync);
  }, []);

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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Keyed off event.code (the physical key) rather than event.key, which
      // is whatever the OS layout decided to produce. On a Dvorak or AZERTY
      // layout, or with a modifier held, event.key for the D key is not "d".
      const code = event.code;

      // Escape first, and always: it is how the popovers are dismissed, so it
      // has to work even while one of them owns everything else.
      if (code === "Escape") {
        const store = useGameStore.getState();

        store.closeEntry();

        // Following a trail is flying, not a popover, so nothing else would
        // hear the Escape that means "stop".
        if (store.ui.followingTrail && !store.ui.landedSign && !store.ui.signTask) {
          store.stopFollowing();
        }

        return;
      }

      // A popover is up. Not our keyboard.
      if (keyboardIsTaken()) {
        return;
      }

      if (STEER_CODES.has(code) || ACTION_CODES.has(code)) {
        event.preventDefault();
      }

      // Gestures. Ignore auto-repeat, and don't let one interrupt another
      // mid-spin, otherwise leaning on the key leaves the bee stuck facing you.
      if (
        (code === GREET_KEY || code === DANCE_KEY) &&
        !event.repeat &&
        gestureRef.current.kind === "none"
      ) {
        gestureRef.current = {
          kind: code === GREET_KEY ? "greet" : "dance",
          time: 0,
        };

        /**
         * And a dance beside a flower MARKS it.
         *
         * The animation already existed and meant nothing, which is a waste of
         * the most famous fact in insect biology: a bee dances to tell the hive
         * where the forage is. Now it does that. Only beside something (there is
         * nothing to say about an empty patch of grass) and only about plants,
         * because a mushroom is not forage and never was.
         */
        if (code === DANCE_KEY) {
          danceMarksPatch();
        }
      }

      // Take the raincoat off, or put it back on. Only while it is raining: you
      // cannot equip a coat there is no weather for.
      if (code === RAINCOAT_KEY && !event.repeat && rainingRef.current) {
        useGameStore.getState().toggleRaincoat();
      }

      // Space LANDS on whatever you are beside. Landing is the interaction now:
      // you settle onto the thing and it asks what you want to do with it.
      if (code === "Space" && !event.repeat) {
        const store = useGameStore.getState();
        const { landedOn, minigamePlantId, nearby, quiz, activeEntry } = store.ui;

        if (nearby && !landedOn && !minigamePlantId && !quiz && !activeEntry) {
          document.exitPointerLock();
          store.land(nearby);
        } else if (!nearby && store.ui.nearbySign && !landedOn && !activeEntry) {
          document.exitPointerLock();
          store.landSign(store.ui.nearbySign);
        }
      }

      // R goes straight to the entry, without landing.
      if (code === READ_KEY && !event.repeat) {
        const store = useGameStore.getState();
        const nearby = store.ui.nearby;

        if (nearby && !store.ui.activeEntry) {
          document.exitPointerLock();
          store.openEntry(nearby);
        }
      }

      keysRef.current.add(code);
    };

    const handleKeyUp = (event: KeyboardEvent) => {
      keysRef.current.delete(event.code);
    };

    /**
     * Drop every held key.
     *
     * Without this, losing focus mid-press strands that key in the set forever:
     * alt-tab while turning and the bee turns for the rest of the session, with
     * no keyup ever arriving to stop it. Steering feels dead or possessed and
     * only a reload clears it.
     */
    const releaseAll = () => {
      keysRef.current.clear();
    };

    const handleMouseMove = (event: MouseEvent) => {
      // Look on plain mouse movement over the scene. Requiring a held button
      // (or a click into pointer lock) first meant that simply moving the mouse
      // did nothing at all, so the view never turned, and the bee dutifully
      // following a view that never moved looked exactly like a bee that
      // followed nothing.
      //
      // Movement over the HUD panels is ignored: their event target isn't the
      // canvas, so reaching for a button doesn't spin the camera.
      const locked = document.pointerLockElement === canvas;

      if (!locked && event.target !== canvas) {
        lastPointerRef.current = null;

        return;
      }

      // Don't swing the camera around behind anything that is open.
      const modal = useGameStore.getState().ui;

      if (
        modal.activeEntry ||
        modal.minigamePlantId ||
        modal.landedOn ||
        modal.quiz ||
        modal.landedSign ||
        modal.signTask
      ) {
        return;
      }

      let deltaX: number;
      let deltaY: number;

      if (locked) {
        deltaX = event.movementX;
        deltaY = event.movementY;
      } else {
        // WebKit only populates movementX/movementY while the pointer is LOCKED.
        // Outside pointer lock it reports 0, so hover-to-look, which is how the
        // game is actually played, simply does nothing in Safari. Deriving the
        // delta from clientX/clientY ourselves works in every engine.
        const last = lastPointerRef.current;

        deltaX = last ? event.clientX - last.x : 0;
        deltaY = last ? event.clientY - last.y : 0;

        lastPointerRef.current = { x: event.clientX, y: event.clientY };
      }

      // The mouse turns you. Yaw grows clockwise: forward is (sin y, 0, -cos y)
      // so moving the mouse right must ADD, or the world comes out mirrored.
      yawRef.current += deltaX * MOUSE_SENSITIVITY;
      // Positive pitch lifts the camera and tips the view DOWN at the park, so
      // pushing the mouse forward (negative delta) has to lower it, i.e. look up.
      // Getting this backwards inverts the vertical axis.
      pitchRef.current = clamp(
        pitchRef.current + deltaY * MOUSE_SENSITIVITY,
        -0.55,
        1.05,
      );
    };

    const handleWheel = (event: WheelEvent) => {
      // Registered passive:false, so this preventDefault stops the page
      // scrolling. A popover taller than the viewport could not be scrolled.
      if (keyboardIsTaken()) {
        return;
      }

      /**
       * A wheel over a list is for the list.
       *
       * This listens on the window, so it heard a wheel turned over a panel
       * as well as one turned over the park, and it took both: the bee
       * climbed and the panel stayed where it was. That went unnoticed while
       * no panel was longer than its box. The Games list is, on anything the
       * size of a laptop, and the rounds out in the park are at the bottom of
       * it, where a mouse could not get.
       *
       * At the end of the list the wheel is swallowed and not passed on, or
       * it would carry on into the page and pull the park up off the screen.
       */
      const list = scrollerUnder(event.target);

      if (list) {
        const room =
          event.deltaY > 0
            ? list.scrollHeight - list.clientHeight - list.scrollTop
            : list.scrollTop;

        if (room < 1) {
          event.preventDefault();
        }

        return;
      }

      event.preventDefault();
      scrollAltitudeRef.current += clamp(-event.deltaY * 0.006, -1, 1);
    };

    const handleCanvasClick = () => {
      // Never on a touch device. Pointer lock is a mouse idea: iOS Safari does not
      // implement it at all, and where it does exist on touch it would only make
      // the browser refuse a request that the player never asked for. A tap on the
      // park should just be a tap on the park.
      if (window.matchMedia("(pointer: coarse)").matches) {
        return;
      }

      // Not while landed. Landing hands the pointer back so the card can be
      // pressed, and the card comes up a moment after the bee has settled: a
      // click on the park in that moment locked the pointer again, and the card
      // arrived with no cursor to press it with.
      const held = useGameStore.getState().ui;

      if (held.landedOn || held.landedSign || held.signTask) {
        return;
      }

      if (document.pointerLockElement === null) {
        void canvas?.requestPointerLock();
      }
    };

    // Entering or leaving pointer lock switches which source the delta comes
    // from. Drop the anchor, or the first move afterwards is a wild jump.
    const handlePointerLockChange = () => {
      lastPointerRef.current = null;
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", releaseAll);
    document.addEventListener("visibilitychange", releaseAll);
    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("wheel", handleWheel, { passive: false });
    document.addEventListener("pointerlockchange", handlePointerLockChange);
    canvas?.addEventListener("click", handleCanvasClick);

    return () => {
      window.removeEventListener("blur", releaseAll);
      document.removeEventListener("visibilitychange", releaseAll);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("wheel", handleWheel);
      document.removeEventListener("pointerlockchange", handlePointerLockChange);
      canvas?.removeEventListener("click", handleCanvasClick);
    };
  }, [canvas]);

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
    const turnInput = axis(keys, TURN_LEFT, TURN_RIGHT) || virtualInput.turn;

    if (!riding) {
      yawRef.current += turnInput * TURN_SPEED * flight.turn * delta;
      // The right stick tilts the view, as the mouse's vertical axis does.
      if (virtualInput.lookPitch !== 0) {
        pitchRef.current = clamp(
          pitchRef.current + virtualInput.lookPitch * TOUCH_PITCH_SPEED * delta,
          -0.55,
          1.05,
        );
      }
    }

    const yaw = yawRef.current;
    const throttle = outingHeld
      ? 0
      : axis(keys, FLY_BACK, FLY_FORWARD) || virtualInput.throttle;

    // Forward is wherever you are looking.
    forward.set(Math.sin(yaw), 0, Math.cos(yaw) * -1).normalize();
    right.set(Math.cos(yaw), 0, Math.sin(yaw)).normalize();
    direction.copy(forward).multiplyScalar(throttle);

    const hasMovementInput = throttle !== 0;
    const isBoosting =
      (held(keys, BOOST) || virtualInput.boost) && hasMovementInput;
    const isPollinating = keys.has("Space");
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
      : axis(keys, DIVE, CLIMB) +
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

    // The camera orbits the bee on a sphere. It used to only shift its HEIGHT by
    // a few units with pitch, which meant you could never actually tilt the view
    // down and look at the park you were flying over, the horizon stayed pinned
    // at the bee no matter what you did with the mouse.
    const pitch = pitchRef.current;
    const cosPitch = Math.cos(pitch);

    // The camera answers the bee: it hangs back a little at speed, looks a
    // little ahead of where the bee is going, widens when it boosts, and comes
    // in close when it lands. None of it for anybody who asked for less motion.
    const calm = stillAir.current;
    const pace = clamp(velocity.length() / (BASE_SPEED * BOOST_MULTIPLIER), 0, 1);

    cameraPullRef.current += (pace - cameraPullRef.current) * (1 - Math.exp(-delta * 3));

    const cameraDistance =
      CAMERA_DISTANCE * (1 + (calm ? 0 : cameraPullRef.current * 0.16 - onPerch * 0.2));

    cameraTarget.copy(pollinator.position);

    if (!calm) {
      cameraTarget.addScaledVector(velocity, 0.045 * (1 - onPerch));
    }

    cameraPosition.set(
      pollinator.position.x - Math.sin(yaw) * cameraDistance * cosPitch,
      pollinator.position.y + CAMERA_HEIGHT + Math.sin(pitch) * cameraDistance,
      pollinator.position.z + Math.cos(yaw) * cameraDistance * cosPitch,
    );

    const lens = camera as PerspectiveCamera;
    const fovTarget = !calm && isBoosting ? BOOST_FOV : BASE_FOV;

    fovRef.current += (fovTarget - fovRef.current) * (1 - Math.exp(-delta * 4.5));

    if (Math.abs(lens.fov - fovRef.current) > 0.01) {
      lens.fov = fovRef.current;
      lens.updateProjectionMatrix();
    }

    // The bee's own shadow, straight down. Not the sun's: this one is for
    // judging height, so it sits under the bee whatever the hour, grows as the
    // bee climbs and fades as it goes.
    const blob = shadowRef.current;

    if (blob) {
      // On the ground as it is DRAWN: the fine park's steps sit up to a unit
      // under the real height, and a shadow laid on the real one hung in the
      // air over them.
      const floor =
        Math.max(
          terrainHeight(pollinator.position.x, pollinator.position.z) +
            groundDrop(pollinator.position.x, pollinator.position.z, fineRef.current ? "high" : "low"),
          waterLevel(),
        ) + 0.14;
      const height = Math.max(0, pollinator.position.y - floor);

      blob.position.set(pollinator.position.x, floor, pollinator.position.z);
      blob.scale.setScalar(0.45 + Math.min(height, 70) * 0.03);
      // Gone while standing on a flower: a flat disc on the ground under a bloom
      // shows through the petals as a grey patch, and you are not judging
      // height with your feet down anyway.
      (blob.material as MeshBasicMaterial).opacity =
        clamp(0.32 - height * 0.0042, 0.05, 0.32) * (1 - onPerch);
    }
    // Delta-scaled, like every other smoothing term in this loop. A flat 0.08
    // ties camera follow speed to frame rate.
    camera.position.lerp(cameraPosition, 1 - Math.exp(-delta * 5));

    // Never let the camera clip through a hillside behind the bee.
    // Whichever is higher of the real ground and the drawn one: at the foot of
    // a steep bank the fine park's step stands a little over the real height.
    const cameraGround =
      terrainHeight(camera.position.x, camera.position.z) +
      Math.max(0, groundDrop(camera.position.x, camera.position.z, fineRef.current ? "high" : "low")) +
      0.7;

    if (camera.position.y < cameraGround) {
      camera.position.y = cameraGround;
    }

    camera.lookAt(cameraTarget);

    // The sun rides along with the bee. A directional light's shadow camera can
    // only cover a small box, and the world is 140x110, parking it at the
    // origin would leave the bee shadowless almost everywhere.
    // The wind, for everything rooted: one clock and one strength, read by
    // every swaying material on the graphics card. Still for anybody who has
    // asked for less motion.
    wind.time.value = elapsed;
    wind.strength.value = stillAir.current ? 0 : windStrength(weather.wind);

    if (!stillAir.current) {
      wind.flow.value += delta;
      // The cloud shadows go over on the wind, faster when it blows.
      air.drift.value.x += delta * (1.6 + wind.strength.value * 4);
      air.drift.value.y += delta * (0.7 + wind.strength.value * 1.6);
    }

    const sun = sunRef.current;

    if (sun) {
      // The light rides along with the bee (a directional light's shadow camera
      // covers only a small box, and the world is 700x520), but its DIRECTION is
      // the real sun's: low and long at dawn, overhead at noon, gone at night.
      const [sx, sy, sz] = sky.sun;

      // Further back on Ultra, where the shadow box is twice the size: a
      // tall tree at the edge of it has to be in front of the light to be seen.
      const back = ultraRef.current ? 230 : 140;

      sun.position.set(
        pollinator.position.x + sx * back,
        pollinator.position.y + sy * back,
        pollinator.position.z + sz * back,
      );
      sun.target.position.copy(pollinator.position);
      sun.target.updateMatrixWorld();
      sun.intensity = sky.sunIntensity;
      sun.color.set(sky.sunColor);
    }

    if (elapsed - lastDebugUpdate.current > 0.15) {
      lastDebugUpdate.current = elapsed;

      // The nearest thing within reach that can be FOUND right now: open at this
      // hour, and for a fungus, fruiting this month. A flower shut for the night
      // is unreachable and a fungus out of its season is genuinely not there, but
      // a plant out of its bloom is still a plant, and meeting it is how the
      // journal fills in a month when little is flowering.
      const hour = daylight.hour;

      let nearestInstance: SpeciesInstance | null = null;
      let nearestDistance = DISCOVERY_RADIUS;

      for (const instance of species) {
        // Findable, not workable. A plant out of bloom is still a plant you can
        // meet, read and be quizzed on; only the pollinating waits for its season.
        if (!isFindable(instance, hour, month)) {
          continue;
        }

        /**
         * Measure to the BLOOM or the cap, not the base. A Joe-Pye weed is twenty
         * units tall and its base is nowhere near where a bee would visit it.
         *
         * The 88% is of the PLANT, not of the world.
         *
         * This used to be `landingHeight(instance) * 0.88`, which scales the
         * absolute world height and so is only correct where the ground happens to
         * be at zero. Down in the creek, where the ground is at -70, it put the
         * bloom of a cardinal flower at -46.8: eight units ABOVE the top of the
         * plant, and the discovery radius is nine. Every flower in the ravine has
         * been harder to find than it should be, and you had to hover over it
         * rather than fly up to it. The meadow flowers sit near zero and were
         * fine, which is exactly why nobody noticed.
         */
        const base = instance.position[1];
        const top = base + (landingHeight(instance) - base) * 0.88;

        // From where the bee is FLYING, not where it is drawn: once it has
        // settled on a flower the drawn bee is on the bloom, and measuring from
        // there would let it creep from one flower to the next without moving.
        const distance = Math.hypot(
          instance.position[0] - targetPosition.x,
          top - targetPosition.y,
          instance.position[2] - targetPosition.z,
        );

        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearestInstance = instance;
        }
      }

      /**
       * The winter signs, when nothing that grows is nearer.
       *
       * Whichever is closer wins, the same as between two flowers. A gall sits
       * part way up a goldenrod stalk, and in daylight the stalk is findable
       * too, so "flowers always first" would have hidden every gall behind the
       * plant it is on. The trail you are already following is not offered
       * again; its end is the target.
       */
      const following = useGameStore.getState().ui.followingTrail;
      let nearestSign: SignInstance | null = null;
      let signDistance = nearestDistance;

      for (const sign of signs) {
        if (sign.key === following?.key || !signIsOut(sign, month, weather)) {
          continue;
        }

        const distance = distanceToSign(
          sign,
          weather,
          targetPosition.x,
          targetPosition.y,
          targetPosition.z,
        );

        if (distance < signDistance) {
          signDistance = distance;
          nearestSign = sign;
        }
      }

      if (nearestSign) {
        nearestInstance = null;
      }

      const store = useGameStore.getState();

      store.setNearby(
        nearestInstance
          ? {
              kind: nearestInstance.species.kind,
              id: nearestInstance.id,
              key: nearestInstance.key,
              // Carried so a flower that takes can set seed where it stands.
              x: nearestInstance.position[0],
              z: nearestInstance.position[2],
            }
          : null,
      );

      if (nearestInstance?.key !== nearbyInstance?.key) {
        setNearbyInstance(nearestInstance);
      }

      // Getting close logs it. Landing is what lets you do something with it.
      if (nearestInstance) {
        const id = nearestInstance.id;

        if (nearestInstance.species.kind === "plant") {
          if (!store.discoveredPlants[id]) {
            store.discoverPlant(id);
            playSound("discover");
            trackEvent({ name: "plant_discovered", plant: id });
          }
        } else if (!store.discoveredFungi[id]) {
          store.discoverFungus(id);
          playSound("discover");
          trackEvent({ name: "plant_discovered", plant: id });
        }
      }

      store.setNearbySign(
        nearestSign ? { id: nearestSign.sign.id, key: nearestSign.key } : null,
      );

      if (nearestSign?.key !== nearbySign?.key) {
        setNearbySignInstance(nearestSign);
      }

      if (nearestSign && !store.signsFound[nearestSign.sign.id]) {
        store.discoverSign(nearestSign.sign.id);
        playSound("discover");
      }

      // Following a trail: reaching its end, or where the snow has filled it
      // in, is what opens the question.
      if (following) {
        const trail = signs.find((sign) => sign.key === following.key);
        const end = trail ? trailEnd(trail, weather) : null;

        if (!end) {
          store.stopFollowing();
        } else if (
          Math.hypot(
            end.x - targetPosition.x,
            end.y - targetPosition.y,
            end.z - targetPosition.z,
          ) < DISCOVERY_RADIUS
        ) {
          document.exitPointerLock();
          store.arriveTrail();
        }
      }

      /**
       * The owl, calling. A few calls at dusk and on through the night, from
       * the tree over its pellet, and only when you are near enough to hear it
       * over the wind. Every half minute or so, not on a metronome.
       */
      if (owlCalling) {
        const owl = signs.find((sign) => sign.owl)?.owl;

        if (
          owl &&
          elapsed - lastHootRef.current > 24 &&
          Math.hypot(owl[0] - targetPosition.x, owl[2] - targetPosition.z) < 220
        ) {
          lastHootRef.current = elapsed + Math.random() * 14;
          playSound("hoot");
        }
      }

      // Which times of day AND which seasons the player has actually seen. Badge
      // fodder, and the record behind the merit badges for keeping the whole
      // clock and the whole calendar. Only the real ones, for the same reason
      // as the weather below: `?hour=2` earned Night Shift, and four visits
      // with `?month=` earned the whole year.
      if (clockIsReal) {
        store.seePhase(daylight.phase);
      }

      if (calendarIsReal) {
        store.seeSeason(seasonFor(month));
      }

      /**
       * And which rare skies you were actually out in.
       *
       * Only from the REAL observation. A moment is supposed to mean it genuinely
       * thundered over Pittsburgh while somebody was flying, and `?weather=storm`
       * handing out the thunderstorm would make the whole page worthless. The test
       * hooks are documented to grant no progress and this is no exception.
       */
      if (weatherIsReal) {
        store.seeWeather(momentsNow(weather));
      }

      // The flight position throughout: where the player has flown the bee to,
      // not the flower the drawn bee is standing on.
      const area = areaAt(targetPosition.x, targetPosition.z);
      const areaId = area.id;
      const nextPlayerState = {
        areaId,
        altitude: Number(targetPosition.y.toFixed(1)),
        heading: Number(((yawRef.current * 180) / Math.PI).toFixed(0)),
        movement: movementState.current,
        position: {
          x: Number(targetPosition.x.toFixed(1)),
          z: Number(targetPosition.z.toFixed(1)),
        },
        speed: Number(velocity.length().toFixed(1)),
      };

      store.setPlayerFlightState(nextPlayerState);

      /**
       * Tell the party where this bee is.
       *
       * On the same 0.15s tick as everything else here rather than every frame:
       * about seven updates a second, which the other clients ease between into
       * something that looks like flight. Sending sixty would be nine times the
       * traffic for a smoothness nobody can see, and on a free tier the traffic
       * is the bill.
       *
       * Sends the un-rounded position; the rounding above is for a debug readout
       * meant to be read by a human.
       */
      sendPose({
        x: pollinator.position.x,
        z: pollinator.position.z,
        altitude: pollinator.position.y,
        heading: yawRef.current,
        gesture: gestureRef.current.kind,
      });

      // And read the round off the pose that was just sent: the gate it
      // passed, which way the next one is, how warm a seeker is.
      outingTick(
        pollinator.position.x,
        pollinator.position.z,
        pollinator.position.y,
        yawRef.current,
      );

      /**
       * And set how loud everybody is, from how far away they are.
       *
       * On this tick rather than every frame because the gains are RAMPED, not
       * assigned: each one eases toward its target over about a tenth of a
       * second, so seven updates a second is already smoother than the ear can
       * follow. Does nothing at all until somebody has opened a microphone.
       */
      updateVoiceDistances(
        pollinator.position.x,
        pollinator.position.z,
        pollinator.position.y,
      );

      if (!store.unlockedMapAreas[areaId]) {
        trackEvent({ name: "area_entered", area: areaId });
      }

      store.unlockMapArea(areaId);
      setAreaAmbience(areaId);

      onDebugChange({
        areaId,
        area: area.label,
        altitude: nextPlayerState.altitude,
        heading: nextPlayerState.heading,
        movement: nextPlayerState.movement,
        speed: nextPlayerState.speed,
        x: nextPlayerState.position.x,
        z: nextPlayerState.position.z,
        input:
          [...keys]
            .map((code) => code.replace(/^(Key|Arrow|Shift)/, ""))
            .join(" ") || "none",
        score: store.lastMinigameScore,
      });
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

export function GameScene({
  busy,
  debug = false,
  hour,
  month: forcedMonth,
  park: forcedPark,
  quality: forcedQuality,
  weather: forcedWeather,
}: {
  /** Pins who is on the flowers. Test hook, same as `hour`. */
  busy?: "on" | "off";
  debug?: boolean;
  /** Pins the park's clock. Test hook; undefined in every real session. */
  hour?: number;
  /** Pins the park's calendar. Test hook, same as `hour`: half the flora is out
   *  of season at any month, so a suite on the real calendar would find nothing
   *  in January and everything in July. */
  month?: number;
  /** Pins the park. Test hook, same as `hour`. */
  park?: ParkId;
  /** Pins how finely the park is drawn. Test hook, same as `hour`. */
  quality?: Quality;
  /** Pins the sky. Test hook, same as `hour`. */
  weather?: Weather;
}) {
  const debugVisible = debug;

  // Before anything below builds a mesh: the pin is read on the first render.
  useState(() => pinQuality(forcedQuality ?? null));

  const storedPark = useGameStore((state) => state.currentPark);

  /**
   * In a party, the park is the party's, not your save's.
   *
   * A garden party IS a park, so being in one settles the question before the
   * stored preference or the unlock ladder get a say. It sits above `forcedPark`
   * for a reason too: `?park=` is a test hook, and a test hook that could move
   * one player out of the room everybody else is standing in would be a way to
   * be in a party alone.
   *
   * Survives client-side navigation because the socket and the store are both
   * module state. It does NOT survive a hard refresh, and it should not: the
   * connection is gone, so there is no party to be in, and you land in your own
   * park playing on your own, which is the honest thing for the game to do.
   *
   * Still the party's park while a dropped connection is being retried. It
   * fell back to the saved park, so a blip rebuilt the world somewhere else and
   * then rebuilt it again when the room answered.
   */
  const partyPark = usePartyStore((state) =>
    (state.status === "in" || state.status === "lost") && state.party
      ? parkOf(state.party)
      : null,
  );

  const currentPark = partyPark ?? forcedPark ?? storedPark;
  const unlockedParks = useGameStore((state) => state.unlockedParks);
  const discoveredPlants = useGameStore((state) => state.discoveredPlants);
  const enterPark = useGameStore((state) => state.enterPark);

  /**
   * Point the world module at the right park BEFORE anything under it renders.
   *
   * This runs during render on purpose, not in an effect. Every piece of the
   * scene (the terrain mesh, the scatter, the collision grid) reads the active
   * park at build time, and children render before a parent's effects fire. Do
   * this in a useEffect and the first frame builds Frick's world and then hears
   * about Schenley afterwards.
   */
  useMemo(() => setActivePark(currentPark), [currentPark]);

  /**
   * The park that was actually BUILT, not the id the save asked for.
   *
   * `setActivePark` falls back to Frick on an id the game no longer has, so the
   * world is always something. `PARKS[currentPark]` had no such fallback, and
   * `park.label` a few hundred lines down would throw on the same input: the
   * terrain would build perfectly and the page would go white on the loading
   * title. A save is allowed to be older than the code, and `/api/progress`
   * stores whatever JSON it is handed, so this is not only a hand-edited
   * localStorage away.
   *
   * Reading the world back is also the honest answer, for the same reason the
   * seedlings and the marks read it: whatever is under you is what should be
   * named on screen.
   */
  const park = activePark();
  const elsewhere = PARK_LIST.filter(
    (other) =>
      other.id !== currentPark &&
      parkUnlocked({ unlockedParks, discoveredPlants }, other.id),
  );

  const selectedPollinator = useGameStore((state) => state.pollinator);
  const discoveredPlantCount = useGameStore((state) =>
    countUnlocked(state.discoveredPlants),
  );
  const pollinatedPlantCount = useGameStore((state) =>
    countUnlocked(state.pollinatedPlants),
  );
  const unlockedAreaCount = useGameStore((state) =>
    countUnlocked(state.unlockedMapAreas),
  );
  const unlockedBadgeCount = useGameStore((state) =>
    countUnlocked(state.unlockedBadges),
  );
  const unlockedBadges = useGameStore((state) => state.unlockedBadges);
  const unlockedJournalCount = useGameStore((state) =>
    countUnlocked(state.unlockedJournalEntries),
  );
  const isPreviewOpen = useGameStore(
    (state) => state.ui.pollinatorPreviewOpen,
  );
  const openModal = useGameStore((state) => state.openModal);
  const closeModal = useGameStore((state) => state.closeModal);
  const toggleRaincoat = useGameStore((state) => state.toggleRaincoat);
  // A derived boolean, so the HUD only re-renders when the answer actually flips
  // rather than on every change to the ui slice.
  /**
   * Hide the thumbsticks while anything owns the keyboard.
   *
   * Two subscriptions rather than `keyboardIsTaken`, because this one has to
   * re-render when the answer changes and that function is a snapshot read for
   * the frame loop. Same question, and the pair must stay in step.
   */
  const popoverOpen = useGameStore((state) => inputSuspended(state.ui));
  const chatFocused = usePartyStore((state) => state.chatFocused);
  const uiSuspended = popoverOpen || chatFocused;
  /**
   * Whether to offer the touch pad at all.
   *
   * Asked of the POINTER, not the viewport: a narrow desktop window should not
   * sprout thumbsticks, and a large tablet should have them.
   */
  const coarsePointer = useCoarsePointer();
  /** A phone held upright. Tablets are exempt: upright is fine on those. */
  const portraitPhone = usePortraitPhone();
  /**
   * The controls panel, open by default alone and shut by default in a party.
   *
   * It is a tall column down the right-hand side, and in a party the chat has to
   * live somewhere a player can read it and type into it without hunting for it
   * first. Both cannot have that corner. Alone the controls are the more useful
   * thing there; in company the conversation is.
   *
   * Read once, as the initial state, rather than tracked: this is a starting
   * position, not a rule. Somebody who opens the controls mid-party keeps them
   * open, which is the whole point of it being a toggle.
   *
   * Open or not, it folds itself away a few seconds later unless pinned, and so
   * do the stats and the field notes (`useAutoFold`). All three start folded
   * while the first flight is coaching, so its card is the only text on screen.
   */
  const [partyAtStart] = useState(() => usePartyStore.getState().status === "in");
  const coaching = useGameStore((state) => !state.tutorialSeen || state.tutorialReplay);
  const replayTutorial = useGameStore((state) => state.replayTutorial);
  const controlsFold = useAutoFold("controls", !partyAtStart && !coaching);
  const statsFold = useAutoFold("stats", !coaching);
  const controlsOpen = controlsFold.open;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreKeys, setMoreKeys] = useState(false);
  const settingsRef = useRef<HTMLDivElement>(null);
  const gearRef = useRef<HTMLButtonElement>(null);

  // The settings close on Escape and on a press anywhere else, like any popover.
  useEffect(() => {
    if (!settingsOpen) {
      return;
    }

    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null;

      if (settingsRef.current?.contains(target) || gearRef.current?.contains(target)) {
        return;
      }

      setSettingsOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSettingsOpen(false);
        gearRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [settingsOpen]);

  /**
   * The HUD arrives as it becomes useful.
   *
   * A first flight starts with the coach card and the Controls pill and nothing
   * else: "0 / 43 found" means nothing before the first find, and the field
   * notes are about the park, which is the second thing to care about, not the
   * first. Stats come with the first discovery and the field notes with the
   * first landing. A player who has finished or skipped the walkthrough has
   * said they know their way round, and gets everything.
   */
  const tutorialSeen = useGameStore((state) => state.tutorialSeen);
  const landed = useGameStore(
    (state) => state.ui.landedOn !== null || state.ui.landedSign !== null,
  );
  const [landedOnce, setLandedOnce] = useState(false);

  if (landed && !landedOnce) {
    setLandedOnce(true);
  }

  const showStats = tutorialSeen || discoveredPlantCount > 0;
  const showFieldNotes = tutorialSeen || landedOnce || pollinatedPlantCount > 0;
  // The scene generates terrain, scatters thousands of props and compiles all the
  // geometry before its first frame. Without this the player stares at a blank
  // canvas and assumes it is broken.
  const [ready, setReady] = useState(false);

  // The sound settings apply here rather than in the toggle, which lives in a
  // panel that can be closed (and starts closed at a party). The audio engine
  // and its timers live at module level, so they also stop here: the site
  // navigates client side, and nothing else would silence the park on /pocket.
  const soundOn = useGameStore((state) => state.settings.soundOn);
  const volume = useGameStore((state) => state.settings.volume);

  useEffect(() => {
    setVolume(volume);
    setSoundEnabled(soundOn);
  }, [soundOn, volume]);

  useEffect(() => () => stopAllAudio(), []);

  useEffect(() => {
    const timer = window.setTimeout(() => setReady(true), 900);

    return () => window.clearTimeout(timer);
  }, []);

  /**
   * The park's own clock.
   *
   * Pittsburgh time, not the player's. If it is dusk in Squirrel Hill then it is
   * dusk in the game, whether you are in Tokyo or Toronto. Ticked once a minute,
   * which is far more often than the light visibly changes but cheap enough not
   * to care, and it means the hour rolls over while you are flying rather than
   * only when you reload.
   */
  const [daylight, setDaylight] = useState(() =>
    hour === undefined ? daylightAt() : daylightForHour(hour),
  );

  /**
   * The park's own calendar, Pittsburgh's month. Like the clock, it decides what
   * is out: goldenrod in the fall, trout lily in April, and across the deep of
   * winter nothing at all but the fungi and the bare wood. Pinned by `?month=`
   * for the suite; otherwise the real month, which the daylight tick refreshes.
   */
  const [month, setMonth] = useState(() =>
    forcedMonth === undefined ? pittsburghMonth() : forcedMonth,
  );

  /**
   * The weather over Pittsburgh, right now.
   *
   * Starts fair and is replaced the moment the real observation arrives, rather
   * than holding the park hostage behind a network request. A weather service
   * being slow is not a reason to stare at a loading spinner instead of a meadow.
   */
  const [live, setLive] = useState<Weather>(FAIR_WEATHER);
  const weather = forcedWeather ?? live;

  useEffect(() => {
    // A pinned sky does not go and ask what the weather is.
    if (forcedWeather) {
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
        // Offline. The park gets a fair day, which is the honest fallback: a
        // guess about the weather is worse than no weather at all.
      }
    };

    void pull();

    // The observation only moves every fifteen minutes upstream, and the route
    // caches for ten. Asking more often would be asking the same question.
    const tick = window.setInterval(pull, 10 * 60_000);

    return () => {
      mounted = false;
      window.clearInterval(tick);
    };
  }, [forcedWeather]);

  useEffect(() => {
    // A pinned hour does not tick. It was already set when the state was seeded.
    if (hour !== undefined) {
      return;
    }

    const tick = window.setInterval(() => {
      setDaylight(daylightAt());
      // Cheap to recompute on the same tick, and it means midnight on the last of
      // the month rolls the season over while you are flying rather than only on
      // a reload. A pinned month never moves.
      if (forcedMonth === undefined) {
        setMonth(pittsburghMonth());
      }
    }, 60_000);

    return () => window.clearInterval(tick);
  }, [hour, forcedMonth]);

  /**
   * The shutter.
   *
   * The canvas is reached by ref, never by `document.querySelector("canvas")`.
   * There is a second canvas on this page (the pollinator preview), and a
   * querySelector grabs whichever one happens to be first in the document. That
   * exact bug has already been in this file once.
   *
   * The capture works at all only because the GL context is created with
   * `preserveDrawingBuffer: true`. Without it the drawing buffer is thrown away
   * after each frame and `toDataURL` hands back a blank rectangle.
   */
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const capturePhoto = usePhotoStore((state) => state.capture);
  const [flashing, setFlashing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const [debugState, setDebugState] = useState<DebugState>({
    areaId: "environmental-center",
    area: "Environmental Center",
    altitude: 2.1,
    heading: 0,
    movement: "Hovering",
    speed: 0,
    x: 0,
    z: 0,
    input: "none",
    score: 0,
  });

  const takePhoto = useCallback(() => {
    const canvas = canvasRef.current;

    if (!canvas) {
      return;
    }

    // Downscale on the way out. A full retina buffer is a 2560px JPEG, which is
    // most of a megabyte of base64, and about four of those would fill the whole
    // localStorage budget for the origin.
    const width = 720;
    const ratio = canvas.clientHeight / (canvas.clientWidth || 1);
    const height = Math.max(1, Math.round(width * (ratio || 0.5625)));

    const scaled = document.createElement("canvas");
    scaled.width = width;
    scaled.height = height;

    const context = scaled.getContext("2d");

    if (!context) {
      return;
    }

    // On Ultra the picture kept is a better one than the frame on screen: see
    // `world/still.ts`. Drawn now, copied out, and then the settings put back.
    const restore = still.take?.();

    context.drawImage(canvas, 0, 0, width, height);
    restore?.();

    // Deliberately NOT fire-and-forget. The flash is a promise that the picture
    // was kept, and firing it before the album has accepted the photograph would
    // make that promise on the album's behalf without asking.
    void capturePhoto({
      src: scaled.toDataURL("image/jpeg", 0.72),
      area: debugState.area,
      clock: daylight.clock,
      phase: daylight.label,
    }).then((result) => {
      if (result === "album-full") {
        playSound("pollinateFail");
        setNotice(
          `Your album is full at ${MAX_PHOTOS}. Delete one in your journal to make room, and download it first if you want to keep it.`,
        );
        window.setTimeout(() => setNotice(null), 5200);

        return;
      }

      // Nothing was stored anywhere, so no flash: the flash is the promise.
      if (result === "signed-out" || result === "not-kept" || result === "no-room") {
        playSound("pollinateFail");
        setNotice(
          result === "signed-out"
            ? "That photograph was not kept. Photographs live in your account, and you are not signed in."
            : result === "no-room"
              ? "That photograph was not kept. This browser has no room left for it, so delete one in your journal to make some."
              : "That photograph was not kept. The album could not be reached, so try again in a moment.",
        );
        window.setTimeout(() => setNotice(null), 5200);

        return;
      }

      playSound("ui");
      setFlashing(true);
      window.setTimeout(() => setFlashing(false), 240);
    });
  }, [capturePhoto, daylight.clock, daylight.label, debugState.area]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== PHOTO_KEY || event.repeat) {
        return;
      }

      // Its own listener, and it had its own copy of the bug: P during the quiz
      // took a photograph of the dialog you were reading.
      if (keyboardIsTaken()) {
        return;
      }

      event.preventDefault();
      takePhoto();
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [takePhoto]);

  return (
    <section className={styles.shell} aria-label="Scout 3D game scene">
      <div className={styles.canvasWrap}>
        {/* Keyed by park: changing park tears the WebGL root down and builds the
            new world from scratch. The scatter, the terrain geometry and the
            collision grid are all memoised for the life of the scene, so
            anything less than a remount would leave one park's trees standing in
            another park's ground. */}
        <R3FViewport
          busy={busy}
          canvasRef={canvasRef}
          daylight={daylight}
          key={currentPark}
          month={month}
          onDebugChange={setDebugState}
          weather={weather}
          weatherIsReal={forcedWeather === undefined}
          clockIsReal={hour === undefined}
          calendarIsReal={forcedMonth === undefined}
        />
        {/* The touch pad, on a touch device, once the park is up and while
            nothing is covering it. It sits inside the canvas wrapper so it is
            positioned against the park rather than the page. */}
        {coarsePointer && ready && !uiSuspended && !portraitPhone ? (
          <TouchControls
            onPhoto={takePhoto}
            onPreview={() => openModal("pollinatorPreviewOpen")}
            onRaincoat={toggleRaincoat}
            showRaincoat={weather.falling === "rain"}
          />
        ) : null}

        {/* Over the park rather than instead of it: the scene keeps running, so
            turning the phone puts you straight back into a live world. */}
        {portraitPhone ? <RotateNotice /> : null}

        {flashing ? <div className={styles.flash} aria-hidden /> : null}

        {notice ? (
          <p className={styles.notice} role="status">
            {notice}
          </p>
        ) : null}

        {ready ? null : (
          <div className={styles.loading} role="status">
            <span className={styles.loadingBee} aria-hidden>
              🐝
            </span>
            <p className={styles.loadingTitle}>Growing {park.label}…</p>
            <p className={styles.loadingNote}>
              One blade of grass at a time.
            </p>
          </div>
        )}
      </div>

      {/* Not shown to players. Open /play?debug=1 to bring it back. The e2e
          suite reads flight state (area, heading, position) out of this panel,
          and deleting it outright would blind the tests as well as tidy the HUD. */}
      {debugVisible ? (
      <aside className={styles.debugPanel} aria-label="Debug flight readout">
        <p className={styles.debugLabel}>Debug Overlay</p>
        <dl>
          <div>
            <dt>Area</dt>
            <dd>{debugState.area}</dd>
          </div>
          <div>
            <dt>Position</dt>
            <dd>
              x {debugState.x}, z {debugState.z}
            </dd>
          </div>
          <div>
            <dt>Altitude</dt>
            <dd>{debugState.altitude}</dd>
          </div>
          <div>
            <dt>Heading</dt>
            <dd>{debugState.heading} deg</dd>
          </div>
          <div>
            <dt>Movement</dt>
            <dd>{debugState.movement}</dd>
          </div>
          <div>
            <dt>Speed</dt>
            <dd>{debugState.speed}</dd>
          </div>
          <div>
            <dt>Score</dt>
            <dd>{debugState.score.toFixed(2)}</dd>
          </div>
          <div>
            <dt>Input</dt>
            <dd>{debugState.input}</dd>
          </div>
        </dl>
      </aside>
      ) : null}

      <aside
        className={styles.controlsPanel}
        aria-label="Flight controls"
        data-open={controlsOpen}
        data-settings={settingsOpen}
        {...controlsFold.holdProps}
      >
        <div className={styles.panelHeader}>
          <button
            aria-expanded={controlsOpen}
            aria-label={controlsOpen ? "Hide the controls" : "Show the controls"}
            className={styles.controlsToggle}
            onClick={controlsFold.toggle}
            type="button"
          >
            <span className={styles.debugLabel}>Controls</span>
            <span className={styles.controlsToggleCue} data-open={controlsOpen}>
              <span>{controlsOpen ? "Hide" : "Show"}</span>
              <span aria-hidden className={styles.controlsChevron}>
                ▾
              </span>
            </span>
          </button>
          <button
            aria-controls="scene-settings"
            aria-expanded={settingsOpen}
            aria-label={settingsOpen ? "Close settings" : "Settings"}
            className={styles.gear}
            data-open={settingsOpen}
            onClick={() => setSettingsOpen((value) => !value)}
            ref={gearRef}
            title="Settings"
            type="button"
          >
            <svg aria-hidden viewBox="0 0 24 24" width="16" height="16">
              <path
                d="M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4L6.6 11a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"
                fill="currentColor"
              />
            </svg>
          </button>
          <PanelPin
            label="Controls"
            pinned={controlsFold.pinned}
            onToggle={controlsFold.togglePin}
          />
        </div>

        {/* Settings, behind the gear: things you set once, not things you fly
            with. Its own state, so it neither folds with the panel nor needs
            the panel open. */}
        {settingsOpen ? (
          <div
            aria-label="Settings"
            className={styles.settings}
            id="scene-settings"
            ref={settingsRef}
            role="group"
          >
            <SoundToggle />
            <DetailToggle />
            <UltraToggle />
            <button
              className={styles.travel}
              onClick={() => {
                setSettingsOpen(false);
                replayTutorial();
              }}
              type="button"
            >
              Show me again
            </button>
            <SyncStatus />
          </div>
        ) : null}

        {controlsOpen ? (
          <div className={styles.panelBody}>
            {/* The five a first flight uses. The rest are taught when they
                first matter (`KeyHints`) and kept here for looking up. */}
            <ul>
              <li>Move the mouse to look, and the bee turns to follow</li>
              <li>Up / Down or W / S fly forward and back</li>
              <li>E / Q or scroll changes altitude</li>
              <li>Shift boosts</li>
              <li>Space lands you on a nearby plant or fungus</li>
              {moreKeys ? (
                <>
                  <li>Left / Right or A / D also turn</li>
                  <li>
                    <kbd>R</kbd> reads its full entry
                  </li>
                  <li>
                    <kbd>P</kbd> takes a photograph, kept in your journal
                  </li>
                  <li>
                    <kbd>F</kbd> look at me · <kbd>G</kbd> dance
                  </li>
                  <li>
                    <kbd>C</kbd> take the raincoat off or on, when it rains
                  </li>
                  <li>
                    <kbd>Esc</kbd> releases the mouse cursor
                  </li>
                  <li>Follow the drifting motes to find flora</li>
                </>
              ) : null}
            </ul>
            <button
              aria-expanded={moreKeys}
              className={styles.moreKeys}
              onClick={() => setMoreKeys((value) => !value)}
              type="button"
            >
              {moreKeys ? "Fewer keys" : "All keys"}
            </button>
            <p className={styles.pollinatorStatus}>
              {selectedPollinator.name} the {selectedPollinator.type}
            </p>
            <button
              className={styles.previewButton}
              onClick={() => openModal("pollinatorPreviewOpen")}
              type="button"
            >
              View pollinator
            </button>
            <button
              className={styles.shutter}
              onClick={takePhoto}
              type="button"
            >
              Take a photo <kbd>P</kbd>
            </button>

            {/* The warp. You do not have to go back to a menu to cross the city:
                a park you have earned is somewhere you can simply go. */}
            {elsewhere.map((other) => (
              <button
                className={styles.travel}
                key={other.id}
                onClick={() => enterPark(other.id)}
                type="button"
              >
                Fly to {other.label}
              </button>
            ))}
          </div>
        ) : null}
      </aside>

      {showStats ? (
      <aside
        className={styles.statePanel}
        aria-label="Scout stats"
        data-open={statsFold.open}
        {...statsFold.holdProps}
      >
        <div className={styles.panelHeader}>
          <button
            aria-expanded={statsFold.open}
            aria-label={statsFold.open ? "Hide the stats" : "Show the stats"}
            className={styles.controlsToggle}
            onClick={statsFold.toggle}
            type="button"
          >
            <span className={styles.debugLabel}>Scout Stats</span>
            <span className={styles.controlsToggleCue} data-open={statsFold.open}>
              {/* Keyed by the count, so it is a new element each time the count
                  changes and the little bounce plays again. */}
              <span className={styles.countPulse} key={discoveredPlantCount}>
                {statsFold.open
                  ? "Hide"
                  : `${discoveredPlantCount} / ${PLANTS.length} found`}
              </span>
              <span aria-hidden className={styles.controlsChevron}>
                ▾
              </span>
            </span>
          </button>
          <PanelPin
            label="Scout Stats"
            pinned={statsFold.pinned}
            onToggle={statsFold.togglePin}
          />
        </div>
        {statsFold.open ? (
        <dl>
          <div>
            <dt>Areas</dt>
            <dd>{unlockedAreaCount}</dd>
          </div>
          <div>
            <dt>Found</dt>
            <dd>
              {discoveredPlantCount} / {PLANTS.length}
            </dd>
          </div>
          <div>
            <dt>Pollinated</dt>
            <dd>{pollinatedPlantCount}</dd>
          </div>
          <div>
            <dt>Badges</dt>
            <dd>{unlockedBadgeCount}</dd>
          </div>
          <div>
            <dt>Journal</dt>
            <dd>{unlockedJournalCount}</dd>
          </div>
          <div>
            <dt>Pittsburgh</dt>
            <dd className={styles.clock}>
              {daylight.clock}
              <span>
                {pittsburghDate()} · {daylight.label}
              </span>
            </dd>
          </div>
          <div>
            <dt>Weather</dt>
            <dd className={styles.clock}>
              {weather.label}
              {/* Fahrenheit on screen, Celsius underneath: `weather.temperature`
                  is what the bee's shiver and the foragers' ten degrees read. */}
              <span>{Math.round(toFahrenheit(weather.temperature))}°F, real</span>
            </dd>
          </div>
        </dl>
        ) : null}
      </aside>
      ) : null}

      <CloudSync />

      {showFieldNotes ? (
      <FieldNotes
        park={park}
        daylight={daylight}
        month={month}
        weather={weather}
        discoveredPlants={discoveredPlants}
        unlockedBadges={unlockedBadges}
        coaching={coaching}
      />
      ) : null}

      {/* Sits above the controls panel, which is why the controls default to
          collapsed in a party. Renders nothing outside one. */}
      <PartyChat />

      {/* Opposite the chat. Also nothing outside a party. */}
      <PartyGames />

      <PlantEntry />
      <LandingMenu busy={busy} month={month} />
      <WinterId />
      <Quiz />
      <PollinationMinigame />
      <SignCard weather={weather} />
      <SignTask
        clockIsReal={hour === undefined}
        owlCalling={isWinterMonth(month) && OWL_PHASES.has(daylight.phase)}
        weather={weather}
      />
      <TrailPrompt />
      <ProgressionWatcher />
      <Moments />
      <FirstFlight />
      {coarsePointer ? null : <KeyHints busy={popoverOpen} coaching={coaching} raining={weather.falling === "rain"} />}

      {isPreviewOpen ? (
        <div className={styles.modalBackdrop} role="presentation">
          <section
            aria-label="Pollinator face-on preview"
            aria-modal="true"
            className={styles.previewModal}
            role="dialog"
          >
            <div className={styles.previewHeader}>
              <div>
                <p className={styles.debugLabel}>Character Preview</p>
                <h2>Your Pollinator</h2>
              </div>
              <button
                aria-label="Close pollinator preview"
                className={styles.closeButton}
                onClick={() => closeModal("pollinatorPreviewOpen")}
                type="button"
              >
                Close
              </button>
            </div>
            <div className={styles.previewStage}>
              <div className={styles.previewCanvasWrap}>
                <PollinatorPreview pollinator={selectedPollinator} />
              </div>
              <dl className={styles.previewDetails}>
                <div>
                  <dt>Name</dt>
                  <dd>{selectedPollinator.name}</dd>
                </div>
                <div>
                  <dt>Type</dt>
                  <dd>{selectedPollinator.type}</dd>
                </div>
                <div>
                  <dt>Wings</dt>
                  <dd>{selectedPollinator.wingStyle}</dd>
                </div>
                <div>
                  <dt>Trail</dt>
                  <dd>{selectedPollinator.trailEffect}</dd>
                </div>
              </dl>
            </div>
          </section>
        </div>
      ) : null}
    </section>
  );
}
