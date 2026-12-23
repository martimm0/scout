"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { PANEL_KEYS, usePanelKey } from "../hooks/use-panel-key";
import { parkUnlocked, requirementFor, useGameStore } from "../state/game-store";
import { parksOpened } from "../state/moments";
import { PARK_LIST, type ParkId } from "../world/terrain";
import scene from "./game-scene.module.css";
import { PanelKeycap } from "./panel-keycap";
import styles from "./parks-card.module.css";

/**
 * Every park, from inside the game: where you are, a way into each one you have
 * earned, and what each one you have not still asks of you.
 *
 * Folded to its header until it is opened, above Scout Stats. It opens itself
 * once when a park unlocks, which is the moment somebody wants to go, and folds
 * again on the way into a park. Not shown in a garden party: the room decides
 * the park there, and the parent leaves this out.
 */
export function ParksCard({
  here,
  pinnedByAddress,
}: {
  /** The park that was built, which a party or the address can make not the save's. */
  here: ParkId;
  /** `?park=` is set, so the address and not the save decides the park. */
  pinnedByAddress: boolean;
}) {
  const unlockedParks = useGameStore((state) => state.unlockedParks);
  const discoveredPlants = useGameStore((state) => state.discoveredPlants);
  const enterPark = useGameStore((state) => state.enterPark);
  const router = useRouter();
  const [open, setOpen] = useState(false);

  // A park opening, by the same rule as the moments line: a save arriving from
  // the cloud with a park in it, even mid-flight after a failed pull, is not one.
  useEffect(
    () =>
      useGameStore.subscribe((state, previous) => {
        if (parksOpened(previous, state).length > 0) {
          setOpen(true);
        }
      }),
    [],
  );

  usePanelKey("parks", () => setOpen((value) => !value));

  const enter = (id: ParkId) => {
    enterPark(id);
    setOpen(false);

    // The address wins over the save, so a park named in it has to change there
    // too, or the button would set a preference and leave you where you are.
    if (pinnedByAddress) {
      const url = new URL(window.location.href);

      url.searchParams.set("park", id);
      router.replace(`${url.pathname}${url.search}`);
    }
  };

  return (
    <aside aria-label="Parks" className={scene.statePanel} data-open={open}>
      <div className={scene.panelHeader}>
        <button
          aria-expanded={open}
          aria-keyshortcuts={PANEL_KEYS.parks}
          aria-label={open ? "Hide the parks" : "Show the parks"}
          className={scene.controlsToggle}
          onClick={() => setOpen((value) => !value)}
          type="button"
        >
          <span className={scene.debugLabel}>
            Parks
            <PanelKeycap panel="parks" />
          </span>
          <span className={scene.controlsToggleCue} data-open={open}>
            {open ? "Hide" : null}
            <span aria-hidden className={scene.controlsChevron}>
              ▾
            </span>
          </span>
        </button>
      </div>
      {open ? (
        <ul className={styles.list}>
          {PARK_LIST.map((park) => {
            if (park.id === here) {
              return (
                <li className={styles.row} data-park={park.id} data-state="here" key={park.id}>
                  <span className={styles.name}>{park.label}</span>
                  <span className={styles.note}>You&rsquo;re here</span>
                </li>
              );
            }

            if (parkUnlocked({ unlockedParks, discoveredPlants }, park.id)) {
              return (
                <li className={styles.row} data-park={park.id} data-state="open" key={park.id}>
                  <span className={styles.name}>{park.label}</span>
                  <button
                    aria-label={`Enter ${park.label}`}
                    className={styles.enter}
                    onClick={() => enter(park.id)}
                    type="button"
                  >
                    Enter
                  </button>
                </li>
              );
            }

            return (
              <li className={styles.row} data-park={park.id} data-state="locked" key={park.id}>
                <span className={styles.name}>{park.label}</span>
                <span className={styles.note}>{stillNeeded(park.id, discoveredPlants)}</span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </aside>
  );
}

/** "Find 3 more plants in Frick Park", from the park's own pinned requirement. */
export function stillNeeded(park: ParkId, discoveredPlants: Record<string, boolean>) {
  const requirement = requirementFor(park, discoveredPlants);

  if (!requirement) {
    return "";
  }

  const left = Math.max(0, requirement.needed - requirement.found);
  const plants = left === 1 ? "plant" : "plants";

  return requirement.found === 0
    ? `Find ${left} ${plants} in ${requirement.from.label}`
    : `Find ${left} more ${plants} in ${requirement.from.label}`;
}
