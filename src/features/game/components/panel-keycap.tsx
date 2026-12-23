import { PANEL_KEYS, type PanelKeyId } from "../hooks/use-panel-key";
import styles from "./game-scene.module.css";

/** The card's number key, in its header. Hidden on touch, where there are none. */
export function PanelKeycap({ panel }: { panel: PanelKeyId }) {
  return (
    <kbd aria-hidden className={styles.keycap}>
      {PANEL_KEYS[panel]}
    </kbd>
  );
}
