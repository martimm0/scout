"use client";

import { useEffect, useRef, useState } from "react";

import { hash } from "../../world/park";
import { playSound } from "../../audio/sound";
import styles from "./seeds.module.css";
import type { MinigameProps } from "./types";
import { reducedMotionNow } from "../../hooks/use-media-query";

/**
 * Work the flower without getting hit: a woody plant drops acorns, twigs and
 * leaves past the bloom, and you dodge. Score starts at 1 and each hit takes a
 * slice; six hits is zero. Under reduced motion the field is fewer and slower,
 * with the hit budget scaled so the curve holds.
 */
const FALLERS = ["🌰", "🍂", "🌱", "🪵"] as const;
const MAX_HITS = 6;

type Drop = { id: number; x: number; y: number; glyph: string };

export function SeedsGame({
  duration,
  finishEarly,
  paused,
  reportScore,
}: MinigameProps) {
  const [beeX, setBeeX] = useState(0.5);
  const [drops, setDrops] = useState<Drop[]>([]);
  /**
   * The field itself, stepped here and only drawn from state. Hits used to be
   * counted inside a `setDrops` updater, and React may run an updater twice
   * (it does in development, every time), so a hit could count twice, and
   * finishing the round from in there updated the parent mid-render.
   */
  const dropsRef = useRef<Drop[]>([]);
  const hits = useRef(0);
  const [knocks, setKnocks] = useState(0);
  const beeXRef = useRef(0.5);
  const held = useRef<Set<string>>(new Set());
  const stageRef = useRef<HTMLDivElement>(null);
  /** Kept across a pause, so a resumed round does not reuse a drop's id. */
  const spawned = useRef(0);

  const calm = useRef(reducedMotionNow());

  // Untouched to begin with, once. Not in the loop's effect, which restarts
  // after a pause and would hand back every hit taken so far.
  useEffect(() => {
    reportScore(1);
  }, [reportScore]);

  useEffect(() => {
    if (paused) {
      return;
    }

    const spawnEvery = calm.current ? 900 : 480;
    const fallSpeed = calm.current ? 0.5 : 0.85; // fraction of the stage per second
    const budget = calm.current ? Math.ceil(MAX_HITS / 2) : MAX_HITS;

    let raf = 0;
    let last = performance.now();
    let spawnedAt = last;

    const step = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;

      // Steer. Arrows or A/D; the pointer path is handled separately.
      const dir =
        (held.current.has("ArrowRight") || held.current.has("KeyD") ? 1 : 0) -
        (held.current.has("ArrowLeft") || held.current.has("KeyA") ? 1 : 0);

      if (dir !== 0) {
        beeXRef.current = Math.max(
          0.06,
          Math.min(0.94, beeXRef.current + dir * dt * 1.1),
        );
        setBeeX(beeXRef.current);
      }

      if (now - spawnedAt > spawnEvery) {
        spawnedAt = now;
        spawned.current += 1;
        const id = spawned.current;
        const r = hash(id, 7);
        dropsRef.current = [
          ...dropsRef.current,
          {
            id,
            x: 0.08 + hash(id, 8) * 0.84,
            y: -0.05,
            glyph: FALLERS[Math.floor(r * FALLERS.length)],
          },
        ];
      }

      const next: Drop[] = [];
      let struck = 0;

      for (const drop of dropsRef.current) {
        const y = drop.y + fallSpeed * dt;

        // The bee sits near the bottom. A drop that reaches it within a bee's
        // width is a hit.
        if (y > 0.82 && y < 0.96 && Math.abs(drop.x - beeXRef.current) < 0.1) {
          struck += 1;
          continue; // consumed
        }

        if (y < 1.05) {
          next.push({ ...drop, y });
        }
      }

      dropsRef.current = next;
      setDrops(next);

      if (struck > 0) {
        hits.current += struck;
        setKnocks(hits.current);
        playSound("miss");
        reportScore(Math.max(0, 1 - hits.current / budget));

        if (hits.current >= budget) {
          finishEarly(0);
          return;
        }
      }

      raf = requestAnimationFrame(step);
    };

    raf = requestAnimationFrame(step);

    return () => cancelAnimationFrame(raf);
  }, [duration, finishEarly, paused, reportScore]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (["ArrowLeft", "ArrowRight", "KeyA", "KeyD"].includes(e.code)) {
        e.preventDefault();
        held.current.add(e.code);
      }
    };
    const up = (e: KeyboardEvent) => held.current.delete(e.code);

    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);

    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const onPointer = (event: React.PointerEvent) => {
    const rect = stageRef.current?.getBoundingClientRect();

    if (!rect) {
      return;
    }

    beeXRef.current = Math.max(
      0.06,
      Math.min(0.94, (event.clientX - rect.left) / rect.width),
    );
    setBeeX(beeXRef.current);
  };

  return (
    <>
      <div
        className={styles.stage}
        data-minigame="seeds"
        onPointerMove={onPointer}
        ref={stageRef}
      >
        {drops.map((drop) => (
          <span
            aria-hidden
            className={styles.drop}
            key={drop.id}
            style={{ left: `${drop.x * 100}%`, top: `${drop.y * 100}%` }}
          >
            {drop.glyph}
          </span>
        ))}

        <span
          aria-hidden
          className={styles.bee}
          style={{ left: `${beeX * 100}%` }}
        >
          🐝
        </span>
      </div>

      <p className={styles.hint}>
        {knocks === 0 ? "Stay under the flower" : `${knocks} knocks`}
      </p>
    </>
  );
}
