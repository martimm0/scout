"use client";

import styles from "./rotate-notice.module.css";

/**
 * Turn the phone: a portrait phone gives the thumbs no corners. Phones only (an
 * upright tablet plays fine). It covers the scene rather than replacing it, so
 * the park is running when the phone comes round.
 */
export function RotateNotice() {
  return (
    <div className={styles.notice} role="status">
      <div className={styles.card}>
        <span aria-hidden className={styles.glyph}>
          ⟳
        </span>
        <p className={styles.title}>Turn your phone.</p>
        <p className={styles.body}>
          The park is wider than it is tall, and so are you. Scout plays in
          landscape.
        </p>
      </div>
    </div>
  );
}
