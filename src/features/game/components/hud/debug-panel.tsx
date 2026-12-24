import type { DebugState } from "../scene/r3f-viewport";
import styles from "../game-scene.module.css";

/**
 * Flight state for `?debug=1`. Hidden from players; the e2e suite reads area,
 * heading and position out of it.
 */
export function DebugPanel({ state: debugState }: { state: DebugState }) {
  return (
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
            <dt>Tilt</dt>
            <dd>{debugState.tilt} deg</dd>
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
  );
}
