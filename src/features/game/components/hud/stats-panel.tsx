"use client";

import { countUnlocked, useGameStore } from "@/features/game/state/game-store";
import { PLANTS } from "../../data/plants";
import type { useAutoFold } from "../../hooks/use-auto-fold";
import { PANEL_KEYS } from "../../hooks/use-panel-key";
import { pittsburghDate, type Daylight } from "../../world/daylight";
import { toFahrenheit, type Weather } from "../../world/weather";
import { PanelKeycap } from "../panel-keycap";
import { PanelPin } from "../panel-pin";
import styles from "../game-scene.module.css";

export function StatsPanel({
  daylight,
  discoveredPlantCount,
  fold: statsFold,
  pollinatedPlantCount,
  weather,
}: {
  daylight: Daylight;
  discoveredPlantCount: number;
  fold: ReturnType<typeof useAutoFold>;
  pollinatedPlantCount: number;
  weather: Weather;
}) {
  const unlockedAreaCount = useGameStore((state) => countUnlocked(state.unlockedMapAreas));
  const unlockedBadgeCount = useGameStore((state) => countUnlocked(state.unlockedBadges));
  const unlockedJournalCount = useGameStore((state) =>
    countUnlocked(state.unlockedJournalEntries),
  );

  return (
      <aside
        className={styles.statePanel}
        aria-label="Scout stats"
        data-open={statsFold.open}
        {...statsFold.holdProps}
      >
        <div className={styles.panelHeader}>
          <button
            aria-expanded={statsFold.open}
            aria-keyshortcuts={PANEL_KEYS.stats}
            aria-label={statsFold.open ? "Hide the stats" : "Show the stats"}
            className={styles.controlsToggle}
            onClick={statsFold.toggle}
            type="button"
          >
            <span className={styles.debugLabel}>
              Scout Stats
              <PanelKeycap panel="stats" />
            </span>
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
  );
}
