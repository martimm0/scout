"use client";

import type { CSSProperties } from "react";
import type { Pollinator } from "@/features/game/state/game-store";
import styles from "./starter-visual.module.css";

export function StarterVisual({ pollinator }: { pollinator: Pollinator }) {
  const cssVars = {
    // The player's own accent, not a hardcoded one, otherwise the preview
    // silently ignores the colour they just picked.
    "--starter-accent": pollinator.accentColor,
    "--starter-body": pollinator.bodyColor,
    "--starter-wing": pollinator.wingColor,
  } as CSSProperties;

  return (
    <div className={styles.visual} style={cssVars}>
      <div className={styles.insect} data-type={pollinator.type}>
        <span className={styles.wing} />
        <span className={styles.wing} />
        <span className={styles.wingLower} />
        <span className={styles.wingLower} />
        <span className={styles.body} />
        <span className={styles.head} />
        <span className={styles.tail} />
        <span className={`${styles.stripe} ${styles.stripeOne}`} />
        <span className={`${styles.stripe} ${styles.stripeTwo}`} />
        <span className={styles.eye} />
        <span className={styles.eye} />
        <span className={styles.antenna} />
        <span className={styles.antenna} />
      </div>
    </div>
  );
}
