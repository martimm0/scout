"use client";

import { useGameStore } from "@/features/game/state/game-store";
import { PollinatorPreview } from "../pollinator-preview";
import styles from "../game-scene.module.css";

/** Your pollinator, face on, from Controls or the touch tray. */
export function PreviewModal() {
  const isPreviewOpen = useGameStore((state) => state.ui.pollinatorPreviewOpen);
  const selectedPollinator = useGameStore((state) => state.pollinator);
  const closeModal = useGameStore((state) => state.closeModal);

  if (!isPreviewOpen) {
    return null;
  }

  return (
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
  );
}
