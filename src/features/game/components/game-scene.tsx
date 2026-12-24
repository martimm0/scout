"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { countUnlocked, useGameStore } from "@/features/game/state/game-store";
import { setSoundEnabled, setVolume, stopAllAudio } from "../audio/sound";

import { usePartyStore } from "../state/party-store";
import { parkOf } from "@party/protocol";

import { PartyChat } from "./party-chat";
import { PartyGames } from "./party-games";

import { FieldNotes } from "./field-notes";
import { LandingMenu } from "./landing-menu";

import { ParksCard } from "./parks-card";
import { RotateNotice } from "./rotate-notice";
import { TouchControls } from "./touch-controls";
import { useAutoFold } from "../hooks/use-auto-fold";
import { usePanelKey } from "../hooks/use-panel-key";
import { inputSuspended } from "../state/keyboard";
import { useCoarsePointer, usePortraitPhone } from "../hooks/use-media-query";
import { Quiz } from "./quiz";
import { WinterId } from "./winter-id";
import { FirstFlight } from "./first-flight";
import { PlantEntry } from "./plant-entry";
import { PollinationMinigame } from "./pollination-minigame";
import { Moments } from "./moments";
import { ProgressionWatcher } from "./progression-watcher";

import { pinQuality, type Quality } from "../models/quality";
import { CloudSync } from "./cloud-sync-badge";
import { KeyHints } from "./key-hints";
import { SignCard, TrailPrompt } from "./sign-card";
import { SignTask } from "./sign-task";
import { OWL_PHASES } from "../data/signs";
import { isWinterMonth } from "../world/winter";

import { type Weather } from "../world/weather";
import { activePark, setActivePark, type ParkId } from "../world/terrain";
import styles from "./game-scene.module.css";
import { R3FViewport, type DebugState } from "./scene/r3f-viewport";
import { ControlsPanel } from "./hud/controls-panel";
import { DebugPanel } from "./hud/debug-panel";
import { PreviewModal } from "./hud/preview-modal";
import { StatsPanel } from "./hud/stats-panel";
import { useLiveWeather, useParkClock } from "../hooks/use-park-sky";
import { usePhoto } from "../hooks/use-photo";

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
  const discoveredPlants = useGameStore((state) => state.discoveredPlants);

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

  const discoveredPlantCount = useGameStore((state) =>
    countUnlocked(state.discoveredPlants),
  );
  const pollinatedPlantCount = useGameStore((state) =>
    countUnlocked(state.pollinatedPlants),
  );
  const unlockedBadges = useGameStore((state) => state.unlockedBadges);
  const openModal = useGameStore((state) => state.openModal);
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
  const controlsFold = useAutoFold("controls", !partyAtStart && !coaching);
  const statsFold = useAutoFold("stats", !coaching);
  usePanelKey("controls", controlsFold.toggle);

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
  usePanelKey("stats", statsFold.toggle, showStats);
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

  const { daylight, month } = useParkClock(hour, forcedMonth);


  const weather = useLiveWeather(forcedWeather);


  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [debugState, setDebugState] = useState<DebugState>({
    areaId: "environmental-center",
    area: "Environmental Center",
    altitude: 2.1,
    heading: 0,
    tilt: 10,
    movement: "Hovering",
    speed: 0,
    x: 0,
    z: 0,
    input: "none",
    score: 0,
  });

  const { takePhoto, flashing, notice } = usePhoto(canvasRef, debugState.area, daylight);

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
      {debugVisible ? <DebugPanel state={debugState} /> : null}

      <ControlsPanel fold={controlsFold} takePhoto={takePhoto} />

      {/* The left side is one column: Field Notes from the top, Parks and the
          stats from the bottom. They share its height rather than overlapping,
          and Field Notes scrolls when they meet. */}
      <div className={styles.leftColumn}>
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

      {showStats ? (
      // Parks above Scout Stats, so the card sits on top of the stats however
      // tall they are. A park you have earned is somewhere you can simply go.
      <div className={styles.leftStack}>
      {partyPark ? null : (
        <ParksCard here={park.id} pinnedByAddress={forcedPark !== undefined} />
      )}
      <StatsPanel
        daylight={daylight}
        discoveredPlantCount={discoveredPlantCount}
        fold={statsFold}
        pollinatedPlantCount={pollinatedPlantCount}
        weather={weather}
      />
      </div>
      ) : null}
      </div>

      <CloudSync />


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

      <PreviewModal />
    </section>
  );
}
