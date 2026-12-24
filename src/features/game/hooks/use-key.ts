"use client";

import { useEffect, useRef } from "react";

/** A text box, where a key is just a character. */
export function typingIn(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches("input, textarea, select"))
  );
}

/**
 * Runs `handler` on a keydown whose `code` is one of `codes`, while `enabled`.
 * The key's default is prevented unless the handler returns `false`, which is
 * how a handler with its own guards says "not mine". Always calls the latest
 * handler without re-subscribing.
 */
export function useKey(
  codes: string | readonly string[],
  handler: (event: KeyboardEvent) => void | false,
  enabled = true,
) {
  const handlerRef = useRef(handler);
  const list = typeof codes === "string" ? codes : codes.join(" ");

  useEffect(() => {
    handlerRef.current = handler;
  });

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const wanted = list.split(" ");
    const onKey = (event: KeyboardEvent) => {
      if (wanted.includes(event.code) && handlerRef.current(event) !== false) {
        event.preventDefault();
      }
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [list, enabled]);
}
