import { useGameStore } from "./game-store";
import { usePartyStore } from "./party-store";

/** A popover is up: a card, a minigame, the quiz, a sign's task. */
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
 * True when ANYTHING else has the keyboard: a popover, or the party chat box (in
 * another store, with the game running behind it). Without this, a key held
 * while clicking into chat had its release swallowed and the bee flew on.
 */
export function keyboardIsTaken() {
  return (
    inputSuspended(useGameStore.getState().ui) ||
    usePartyStore.getState().chatFocused
  );
}
