"use client";

import { useEffect, useRef, useState } from "react";
import { useGameStore } from "@/features/game/state/game-store";
import type { useAutoFold } from "../../hooks/use-auto-fold";
import { PANEL_KEYS } from "../../hooks/use-panel-key";
import {
  CONTROL_SCHEMES,
  keyFor,
  keyName,
  schemeOf,
  useKeyMap,
} from "../../state/key-map";
import { SyncStatus } from "../cloud-sync-badge";
import { DetailToggle, UltraToggle } from "../detail-toggle";
import { PanelKeycap } from "../panel-keycap";
import { PanelPin } from "../panel-pin";
import { SoundToggle } from "../sound-toggle";
import soundStyles from "../sound-toggle.module.css";
import styles from "../game-scene.module.css";

/** The right-hand column: the keys, the settings behind the gear, the camera. */
export function ControlsPanel({
  fold: controlsFold,
  takePhoto,
}: {
  fold: ReturnType<typeof useAutoFold>;
  takePhoto: () => void;
}) {
  const controlsOpen = controlsFold.open;
  const selectedPollinator = useGameStore((state) => state.pollinator);
  const openModal = useGameStore((state) => state.openModal);
  const replayTutorial = useGameStore((state) => state.replayTutorial);
  const scheme = useGameStore((state) => schemeOf(state.settings));
  const updateSettings = useGameStore((state) => state.updateSettings);
  const keyMap = useKeyMap();
  const key = (action: Parameters<typeof keyFor>[1]) => <kbd>{keyFor(keyMap, action)}</kbd>;
  const otherScheme = scheme === "standard" ? "classic" : "standard";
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

  return (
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
            aria-keyshortcuts={PANEL_KEYS.controls}
            aria-label={controlsOpen ? "Hide the controls" : "Show the controls"}
            className={styles.controlsToggle}
            onClick={controlsFold.toggle}
            type="button"
          >
            <span className={styles.debugLabel}>
              Controls
              <PanelKeycap panel="controls" />
            </span>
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
            <button
              aria-label={`Keys: ${CONTROL_SCHEMES[scheme]}. Switch to ${CONTROL_SCHEMES[otherScheme]}.`}
              className={soundStyles.button}
              data-controls={scheme}
              onClick={() => updateSettings({ controls: otherScheme })}
              type="button"
            >
              Keys: {CONTROL_SCHEMES[scheme]}
            </button>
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
              <li>
                {key("climb")} / {key("dive")} or scroll changes altitude
              </li>
              <li>Shift boosts</li>
              <li>{key("land")} lands you on a nearby plant or fungus</li>
              {moreKeys ? (
                <>
                  <li>Left / Right or A / D also turn</li>
                  <li>{key("read")} reads its full entry</li>
                  <li>{key("photo")} takes a photograph, kept in your journal</li>
                  <li>
                    {key("greet")} look at me · {key("dance")} dance
                  </li>
                  <li>
                    {keyMap.raincoat.map((code, index) => (
                      <span key={code}>
                        {index ? " or " : null}
                        <kbd>{keyName(code)}</kbd>
                      </span>
                    ))}{" "}
                    take the raincoat off or on, when it rains
                  </li>
                  <li>
                    {key("cycle")} picks between finds in reach · hold {key("steer")} to fly to it
                  </li>
                  <li>
                    {key("tiltUp")} / {key("tiltDown")} tilt the view · {key("resetView")} levels it
                  </li>
                  <li>
                    <kbd>Esc</kbd> releases the mouse cursor
                  </li>
                  <li>
                    <kbd>1</kbd> <kbd>2</kbd> <kbd>3</kbd> <kbd>4</kbd> open and close the
                    cards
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
              Take a photo {key("photo")}
            </button>

          </div>
        ) : null}
      </aside>
  );
}
