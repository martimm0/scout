"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useRef, useState } from "react";

/**
 * What can sit in one of these.
 *
 * Three kinds, because the account menu needs all three: places to go, a thing
 * to do, and a line that is just information. A menu that only held links would
 * have pushed Sign out back out onto the bar, which is the crowding this exists
 * to remove.
 */
export type NavItem =
  | { kind: "link"; href: string; label: string }
  | { kind: "action"; label: string; onSelect: () => void }
  | { kind: "note"; label: string };

/**
 * The rest of the nav, folded behind a button. A disclosure (`aria-expanded` and
 * a list), not `role="menu"`, which tells a screen reader these are commands.
 *
 *  - **Escape** closes it and returns focus to the button.
 *  - **A click elsewhere** closes it.
 *  - **Navigating** closes it (the app-router layout does not remount).
 */
export function NavMenu({
  items,
  label,
}: {
  items: NavItem[];
  label: string;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const id = useId();

  /**
   * Open, and the page it was opened on: if the path has moved on (a link or the
   * back button), it is shut. Derived, not an effect calling setState.
   */
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const open = openedOn === pathname;

  // Stable, so the effect below can depend on it honestly rather than being
  // told to ignore the rule.
  const setOpen = useCallback(
    (next: boolean) => setOpenedOn(next ? pathname : null),
    [pathname],
  );

  useEffect(() => {
    if (!open) {
      return;
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };

    const onPointer = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    window.addEventListener("keydown", onKey);
    // Capture, so a click on a link elsewhere still closes this first.
    window.addEventListener("pointerdown", onPointer, true);

    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [open, setOpen]);

  return (
    <div className="nav-menu" ref={wrap}>
      <button
        aria-controls={id}
        aria-expanded={open}
        className="nav-menu__button"
        onClick={() => setOpen(!open)}
        ref={button}
        type="button"
      >
        {label}
        <span aria-hidden className="nav-menu__chevron" data-open={open}>
          ▾
        </span>
      </button>

      {/* Rendered only when open. A hidden list that is merely invisible is
          still in the tab order in some browsers, which is a keyboard user
          tabbing through six things that are not on screen. */}
      {open ? (
        <ul className="nav-menu__list" id={id}>
          {items.map((item) => (
            /* Keyed by kind AND label. The label alone is not safe: one of
               these is the player's own display name, so somebody called
               "Profile" would collide with the link below them. */
            <li key={`${item.kind}:${item.label}`}>
              {item.kind === "link" ? (
                <Link
                  aria-current={pathname === item.href ? "page" : undefined}
                  href={item.href}
                  onClick={() => setOpen(false)}
                >
                  {item.label}
                </Link>
              ) : item.kind === "action" ? (
                <button
                  className="nav-menu__action"
                  onClick={() => {
                    setOpen(false);
                    item.onSelect();
                  }}
                  type="button"
                >
                  {item.label}
                </button>
              ) : (
                // Who you are, said once at the top. Not a control, so not
                // focusable: a keyboard user tabbing onto a dead line is a
                // keyboard user wondering what they just landed on.
                <span className="nav-menu__note">{item.label}</span>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
