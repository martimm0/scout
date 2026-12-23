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
 * True when ANYTHING else has the keyboard: a popover, or the party chat box.
 *
 * The chat is not a popover. It sits open beside the park with the game running
 * behind it, so it cannot join the list above, and it lives in a different store
 * besides. But for the keyboard it is the same question, asked in several
 * places, so it is answered once, here.
 *
 * Typing "wasd" into the chat box would otherwise fly the bee across the park
 * while you wrote a sentence. The input also stops its own events from reaching
 * the window, which handles most of it; this handles what that cannot, which is
 * holding a key down, clicking into the chat, and having the release swallowed
 * so the bee flies on forever.
 */
export function keyboardIsTaken() {
  return (
    inputSuspended(useGameStore.getState().ui) ||
    usePartyStore.getState().chatFocused
  );
}
