"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { buzz } from "../audio/haptics";
import { playSound } from "../audio/sound";
import {
  PRINT_EVIDENCE,
  SIGNS_BY_ID,
  TRACK_ANIMALS,
  findingKey,
  type Sign,
  type SignFinding,
  type TrackAnimal,
} from "../data/signs";
import { useGameStore } from "../state/game-store";
import { signByKey, trailFilledIn } from "../world/sign-scatter";
import type { Weather } from "../world/weather";
import shell from "./pollination-minigame.module.css";
import quiz from "./quiz.module.css";
import styles from "./sign-task.module.css";

/**
 * A winter sign's task, and what it came to.
 *
 * Built like the pollination minigame: a short task with a real spread between
 * doing it well and doing it badly, then an outcome card that says what
 * happened. Rule 3 holds here too. A miss costs nothing, says why, and points
 * at the next one; and most of what a gall can tell you is that the fly inside
 * did not make it, which is the subject rather than a punishment.
 */

type Result =
  | { success: true; finding: SignFinding }
  | { success: false; message: string; finding?: SignFinding };

export function SignTask({
  clockIsReal,
  owlCalling,
  weather,
}: {
  /** The real clock, not `?hour=`: only that earns the night pellet. */
  clockIsReal: boolean;
  owlCalling: boolean;
  weather: Weather;
}) {
  const ref = useGameStore((state) => state.ui.signTask);

  if (!ref) {
    return null;
  }

  return (
    <SignTaskRun
      clockIsReal={clockIsReal}
      instanceKey={ref.key}
      key={ref.key}
      owlCalling={owlCalling}
      signId={ref.id}
      weather={weather}
    />
  );
}

function SignTaskRun({
  clockIsReal,
  instanceKey,
  owlCalling,
  signId,
  weather,
}: {
  clockIsReal: boolean;
  instanceKey: string;
  owlCalling: boolean;
  signId: Sign["id"];
  weather: Weather;
}) {
  const end = useGameStore((state) => state.endSignTask);
  const record = useGameStore((state) => state.recordSign);
  const sign = SIGNS_BY_ID.get(signId)!;
  const animal = signByKey(instanceKey)?.animal ?? "deer";
  // Decided once, when the task opens: a trail that has filled in has filled in.
  const [filledIn] = useState(() => sign.id === "tracks" && trailFilledIn(weather));
  const [result, setResult] = useState<Result | null>(() =>
    filledIn ? { success: false, message: sign.miss } : null,
  );

  /**
   * Once, and guarded by a ref rather than inside a state updater: a task that
   * ends early can race its own clock in one frame, and an updater is run twice
   * in development, which would record it and play its sound twice.
   */
  const resolvedRef = useRef(filledIn);

  const resolve = useCallback(
    (next: Result) => {
      if (resolvedRef.current) {
        return;
      }

      resolvedRef.current = true;

      if (next.success) {
        const keys = [sign.id, findingKey(sign.id, next.finding.id)];

        // Read under the owl while it is calling, on the real clock. A pinned
        // hour earns nothing, as with every other badge about the time of day.
        if (sign.id === "pellet" && owlCalling && clockIsReal) {
          keys.push("pellet:night");
        }

        record(keys);
        playSound("pollinateSuccess");
        buzz("success");
      } else {
        playSound("pollinateFail");
        buzz("fail");
      }

      setResult(next);
    },
    [clockIsReal, owlCalling, record, sign.id],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code === "Escape") {
        event.preventDefault();
        end();

        return;
      }

      if (result && (event.code === "Enter" || event.code === "Space")) {
        event.preventDefault();
        end();
      }
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [end, result]);

  return (
    <div className={shell.scrim} role="presentation">
      <section
        aria-label={sign.name}
        aria-modal="true"
        className={`${shell.panel} ${styles.panel}`}
        data-sign={sign.id}
        role="dialog"
      >
        <p className={`${shell.eyebrow} ${styles.eyebrow}`}>Winter sign</p>
        <h2 className={shell.name}>{sign.name}</h2>

        {result ? (
          <Outcome onDone={end} result={result} sign={sign} />
        ) : sign.id === "gall" ? (
          <GallTask resolve={resolve} sign={sign} />
        ) : sign.id === "queen" ? (
          <HushTask resolve={resolve} sign={sign} />
        ) : sign.id === "pellet" ? (
          <PelletTask resolve={resolve} sign={sign} />
        ) : (
          <TrackQuestion animal={animal} resolve={resolve} sign={sign} />
        )}
      </section>
    </div>
  );
}

function Outcome({
  onDone,
  result,
  sign,
}: {
  onDone: () => void;
  result: Result;
  sign: Sign;
}) {
  return (
    <div className={shell.outcome} data-success={result.success}>
      <p className={shell.outcomeTitle}>
        {result.success ? result.finding.title : "Not this time"}
      </p>
      <p className={shell.outcomeMessage}>
        {result.success ? result.finding.body : result.message}
      </p>
      {result.success ? (
        <p className={shell.fact}>
          <a href={result.finding.source} rel="noreferrer" target="_blank">
            Read more on Wikipedia
          </a>
        </p>
      ) : result.finding ? (
        <p className={shell.fact}>{result.finding.body}</p>
      ) : null}
      <button autoFocus className={shell.dismiss} onClick={onDone} type="button">
        {result.success ? "Carry on" : sign.id === "tracks" ? "Fly on" : "Try another"}
      </button>
    </div>
  );
}

/** A countdown that ends the task. Returns how much of it has gone, 0 to 1. */
function useCountdown(duration: number, onEnd: () => void, running = true) {
  const [progress, setProgress] = useState(0);
  const endRef = useRef(onEnd);
  const lastTick = useRef(0);

  useEffect(() => {
    endRef.current = onEnd;
  }, [onEnd]);

  useEffect(() => {
    if (!running) {
      return;
    }

    const started = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const elapsed = (now - started) / 1000;
      const left = Math.ceil(duration - elapsed);

      setProgress(Math.min(1, elapsed / duration));

      if (left <= 3 && left >= 1 && left !== lastTick.current) {
        lastTick.current = left;
        playSound("tick");
      }

      if (elapsed >= duration) {
        endRef.current();

        return;
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(raf);
  }, [duration, running]);

  return progress;
}

function Timer({ progress }: { progress: number }) {
  return (
    <div className={shell.timer}>
      <span style={{ width: `${(1 - progress) * 100}%` }} />
    </div>
  );
}

type TaskProps = { resolve: (result: Result) => void; sign: Sign };

/** The outcome of a task that worked or did not, by its score. */
function byScore(sign: Sign, score: number, pick: () => SignFinding): Result {
  return score >= sign.pass
    ? { success: true, finding: pick() }
    : { success: false, message: sign.miss };
}

/* ------------------------------------------------------------------------- *
 * The gall: turn it into the light and hold it where a mark shows.
 *
 * The marks are hidden. The light at the top warms as one comes round to it,
 * which is the only clue, and a mark is read once it has been held in the light
 * for half a second. Four marks in the time is a gall read well; two is a gall
 * you did not get a clear look at.
 * ------------------------------------------------------------------------- */

/** Degrees either side of the top that count as in the light. */
const LIGHT_HALF = 11;
/** Seconds a mark has to be held there. */
const DWELL = 0.5;
/** Degrees a second, turning with the keys. */
const TURN_RATE = 170;
export const GALL_MARKS = 4;

function angleGap(a: number, b: number) {
  const d = (((a - b) % 360) + 540) % 360 - 180;

  return Math.abs(d);
}

function GallTask({ resolve, sign }: TaskProps) {
  const [rotation, setRotation] = useState(0);
  const [target, setTarget] = useState(() => 90 + Math.random() * 180);
  const [found, setFound] = useState(0);
  const [flash, setFlash] = useState(0);
  const state = useRef({ rotation: 0, target, found: 0, dwell: 0 });
  const keys = useRef(new Set<string>());
  const drag = useRef<number | null>(null);

  const finish = useCallback(() => {
    const score = state.current.found / GALL_MARKS;
    const findings = sign.findings;

    resolve(byScore(sign, score, () => findings[Math.floor(Math.random() * findings.length)]));
  }, [resolve, sign]);

  const progress = useCountdown(sign.duration, finish);

  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (["ArrowLeft", "ArrowRight", "KeyA", "KeyD"].includes(event.code)) {
        event.preventDefault();
        keys.current.add(event.code);
      }
    };
    const up = (event: KeyboardEvent) => keys.current.delete(event.code);

    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);

    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      const held = keys.current;
      const turn =
        (held.has("ArrowRight") || held.has("KeyD") ? 1 : 0) -
        (held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0);
      const s = state.current;

      s.rotation = (s.rotation + turn * TURN_RATE * dt + 360) % 360;

      if (angleGap(s.target, s.rotation) <= LIGHT_HALF) {
        s.dwell += dt;

        if (s.dwell >= DWELL && s.found < GALL_MARKS) {
          s.found += 1;
          s.dwell = 0;
          // The next mark somewhere round the back, never right beside this one.
          s.target = (s.target + 100 + Math.random() * 160) % 360;
          playSound("match");
          setFound(s.found);
          setTarget(s.target);
          setFlash((count) => count + 1);

          if (s.found >= GALL_MARKS) {
            finish();
          }
        }
      } else {
        s.dwell = 0;
      }

      setRotation(s.rotation);
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => cancelAnimationFrame(raf);
  }, [finish]);

  // How warm the light is: 1 with a mark in it, 0 with it round the back.
  const warmth = Math.max(0, 1 - angleGap(target, rotation) / 120);

  return (
    <>
      <p className={shell.instruction}>{sign.instruction}</p>
      <div
        aria-label={`A gall, turned ${Math.round(rotation)} degrees. ${found} of ${GALL_MARKS} marks read.`}
        className={styles.gallStage}
        data-found={found}
        data-rotation={Math.round(rotation)}
        data-target={Math.round(target)}
        onPointerDown={(event) => {
          drag.current = event.clientX;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (drag.current === null) {
            return;
          }

          const dx = event.clientX - drag.current;
          drag.current = event.clientX;
          state.current.rotation = (state.current.rotation + dx * 0.9 + 360) % 360;
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        role="img"
      >
        <div
          className={styles.light}
          key={flash}
          style={{ opacity: 0.25 + warmth * 0.75 }}
        />
        <svg className={styles.gall} viewBox="-60 -60 120 120">
          <g transform={`rotate(${-rotation})`}>
            <ellipse cx="0" cy="0" fill="#8a6a45" rx="46" ry="44" />
            <ellipse cx="-10" cy="-12" fill="#a4835b" rx="26" ry="20" />
            {/* The stem runs through it. */}
            <rect fill="#6b5236" height="120" width="9" x="-4.5" y="-60" />
          </g>
        </svg>
        <p className={styles.marks}>
          {Array.from({ length: GALL_MARKS }, (_, index) => (
            <span data-on={index < found} key={index} />
          ))}
        </p>
      </div>
      <p className={styles.help}>Turn it with ← → or drag. The light warms as a mark comes round.</p>
      <Timer progress={progress} />
    </>
  );
}

/* ------------------------------------------------------------------------- *
 * The queen: keep the ring over the spot while the air moves you about.
 * ------------------------------------------------------------------------- */

const HUSH_W = 300;
const HUSH_H = 190;
const HUSH_RADIUS = 24;
const HUSH_SPEED = 130;

function HushTask({ resolve, sign }: TaskProps) {
  const [view, setView] = useState({ rx: HUSH_W / 2, ry: HUSH_H / 2, tx: HUSH_W / 2, ty: HUSH_H / 2, on: 0, inside: 0 });
  const s = useRef({ rx: HUSH_W / 2, ry: HUSH_H / 2, aim: null as null | { x: number; y: number }, inside: 0, t: 0 });
  const keys = useRef(new Set<string>());
  const [phase] = useState(() => Math.random() * 10);

  const finish = useCallback(() => {
    resolve(byScore(sign, s.current.inside / sign.duration, () => sign.findings[0]));
  }, [resolve, sign]);

  const progress = useCountdown(sign.duration, finish);

  useEffect(() => {
    const steer = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "KeyA", "KeyD", "KeyW", "KeyS"];
    const down = (event: KeyboardEvent) => {
      if (steer.includes(event.code)) {
        event.preventDefault();
        keys.current.add(event.code);
        s.current.aim = null;
      }
    };
    const up = (event: KeyboardEvent) => keys.current.delete(event.code);

    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);

    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      const state = s.current;
      const held = keys.current;

      state.t += dt;

      // Where she is, as the air carries you about over her: two slow sines
      // that never quite repeat, so it cannot be learned, only followed.
      const t = state.t + phase;
      const tx = HUSH_W / 2 + Math.sin(t * 0.83) * 95 + Math.sin(t * 2.1 + 1) * 22;
      const ty = HUSH_H / 2 + Math.sin(t * 0.61 + 2) * 55 + Math.cos(t * 1.7) * 14;

      if (state.aim) {
        // A pointer pulls the ring towards it, with a little lag: you are a bee
        // in moving air, not a cursor.
        const k = 1 - Math.exp(-dt * 7);
        state.rx += (state.aim.x - state.rx) * k;
        state.ry += (state.aim.y - state.ry) * k;
      } else {
        const x =
          (held.has("ArrowRight") || held.has("KeyD") ? 1 : 0) -
          (held.has("ArrowLeft") || held.has("KeyA") ? 1 : 0);
        const y =
          (held.has("ArrowDown") || held.has("KeyS") ? 1 : 0) -
          (held.has("ArrowUp") || held.has("KeyW") ? 1 : 0);

        state.rx = Math.min(HUSH_W, Math.max(0, state.rx + x * HUSH_SPEED * dt));
        state.ry = Math.min(HUSH_H, Math.max(0, state.ry + y * HUSH_SPEED * dt));
      }

      const on = Math.hypot(tx - state.rx, ty - state.ry) <= HUSH_RADIUS ? 1 : 0;

      state.inside += on * dt;
      setView({ rx: state.rx, ry: state.ry, tx, ty, on, inside: state.inside });
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const share = Math.min(1, view.inside / (sign.duration * sign.pass));

  return (
    <>
      <p className={shell.instruction}>{sign.instruction}</p>
      <div
        aria-label="Keep the ring over the spot where she is."
        className={styles.hushStage}
        data-inside={view.on}
        data-ring-x={Math.round(view.rx)}
        data-ring-y={Math.round(view.ry)}
        data-target-x={Math.round(view.tx)}
        data-target-y={Math.round(view.ty)}
        onPointerLeave={() => {
          s.current.aim = null;
        }}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();

          s.current.aim = {
            x: ((event.clientX - box.left) / box.width) * HUSH_W,
            y: ((event.clientY - box.top) / box.height) * HUSH_H,
          };
        }}
        role="img"
        style={{ aspectRatio: `${HUSH_W} / ${HUSH_H}` }}
      >
        <span
          className={styles.spot}
          style={{ left: `${(view.tx / HUSH_W) * 100}%`, top: `${(view.ty / HUSH_H) * 100}%` }}
        />
        <span
          className={styles.ring}
          data-on={view.on === 1}
          style={{ left: `${(view.rx / HUSH_W) * 100}%`, top: `${(view.ry / HUSH_H) * 100}%` }}
        />
      </div>
      <div aria-hidden className={styles.sure}>
        <span style={{ width: `${share * 100}%` }} />
      </div>
      <p className={styles.help}>Move the pointer, or steer with the arrow keys.</p>
      <Timer progress={progress} />
    </>
  );
}

/* ------------------------------------------------------------------------- *
 * The pellet: take the bones as they come up out of the fur, then say whose
 * skull it is.
 * ------------------------------------------------------------------------- */

const PIECE_SHOWN = 0.95;
const PIECE_GAP = 0.18;
const CELLS = 12;

type Piece = { kind: "bone" | "fur"; cell: number };

function makePieces(duration: number): Piece[] {
  const count = Math.floor(duration / (PIECE_SHOWN + PIECE_GAP));
  const pieces: Piece[] = [];
  let lastCell = -1;

  for (let index = 0; index < count; index += 1) {
    let cell = Math.floor(Math.random() * CELLS);

    if (cell === lastCell) {
      cell = (cell + 5) % CELLS;
    }

    lastCell = cell;
    pieces.push({ kind: Math.random() < 0.55 ? "bone" : "fur", cell });
  }

  // At least a handful of bones, or there is nothing to sort.
  if (pieces.filter((piece) => piece.kind === "bone").length < 6) {
    pieces.slice(0, 6).forEach((piece) => (piece.kind = "bone"));
  }

  return pieces;
}

/**
 * Whose skull. Rats, mice and voles are most of what it eats; shrews are taken
 * "by opportunity". The split is the game's, leaning the way the article does.
 */
const SHREW_SHARE = 0.3;

function PelletTask({ resolve, sign }: TaskProps) {
  const [pieces] = useState(() => makePieces(sign.duration));
  const [index, setIndex] = useState(-1);
  const [taken, setTaken] = useState<Record<number, "hit" | "wrong">>({});
  const [stage, setStage] = useState<"sort" | "skull">("sort");
  const [skull] = useState<"rodent" | "shrew">(() => (Math.random() < SHREW_SHARE ? "shrew" : "rodent"));
  const tally = useRef({ hits: 0, wrong: 0 });

  const finishSort = useCallback(() => {
    const bones = pieces.filter((piece) => piece.kind === "bone").length;
    const score = Math.max(0, tally.current.hits - tally.current.wrong) / bones;

    if (score >= sign.pass) {
      setStage("skull");
    } else {
      resolve({ success: false, message: sign.miss });
    }
  }, [pieces, resolve, sign]);

  const progress = useCountdown(sign.duration, finishSort, stage === "sort");

  // Which piece is up, from the clock.
  useEffect(() => {
    if (stage !== "sort") {
      return;
    }

    const started = performance.now();
    let raf = 0;

    const frame = (now: number) => {
      const elapsed = (now - started) / 1000;
      const slot = Math.floor(elapsed / (PIECE_SHOWN + PIECE_GAP));
      const within = elapsed - slot * (PIECE_SHOWN + PIECE_GAP);

      setIndex(within <= PIECE_SHOWN && slot < pieces.length ? slot : -1);
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => cancelAnimationFrame(raf);
  }, [pieces.length, stage]);

  const take = useCallback(
    (at: number) => {
      if (at < 0 || taken[at]) {
        return;
      }

      const piece = pieces[at];

      if (piece.kind === "bone") {
        tally.current.hits += 1;
        playSound("match");
      } else {
        tally.current.wrong += 1;
        playSound("miss");
      }

      setTaken((was) => ({ ...was, [at]: piece.kind === "bone" ? "hit" : "wrong" }));
    },
    [pieces, taken],
  );

  // Space or Enter takes whatever is showing, for anybody not using a pointer.
  useEffect(() => {
    if (stage !== "sort") {
      return;
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.code === "Enter") {
        event.preventDefault();
        take(index);
      }
    };

    window.addEventListener("keydown", onKey);

    return () => window.removeEventListener("keydown", onKey);
  }, [index, stage, take]);

  if (stage === "skull") {
    const rodent = sign.findings.find((finding) => finding.id === "rodent")!;
    const shrew = sign.findings.find((finding) => finding.id === "shrew")!;
    const answer = skull === "rodent" ? rodent : shrew;

    const choose = (id: "rodent" | "shrew") =>
      resolve(
        id === skull
          ? { success: true, finding: answer }
          : {
              success: false,
              message: `That was ${skull === "rodent" ? "a rodent's" : "a shrew's"}. Look at the front teeth next time.`,
              finding: answer,
            },
      );

    return (
      <>
        <p className={shell.instruction}>Here is the skull. Whose is it?</p>
        <Skull kind={skull} />
        <div className={quiz.options}>
          <button className={quiz.option} onClick={() => choose("rodent")} type="button">
            A rodent: a mouse, a rat or a vole
          </button>
          <button className={quiz.option} onClick={() => choose("shrew")} type="button">
            A shrew
          </button>
        </div>
      </>
    );
  }

  const current = index >= 0 ? pieces[index] : null;

  return (
    <>
      <p className={shell.instruction}>{sign.instruction}</p>
      <div
        className={styles.pelletGrid}
        data-index={index}
        data-showing={current?.kind ?? "none"}
      >
        {Array.from({ length: CELLS }, (_, cell) => {
          const up = current && current.cell === cell ? current : null;

          return (
            <button
              aria-label={up ? (up.kind === "bone" ? "A bone" : "Fur") : "Fur and grit"}
              className={styles.cell}
              data-kind={up?.kind ?? "empty"}
              data-taken={up ? (taken[index] ?? "no") : "no"}
              key={cell}
              onPointerDown={() => (up ? take(index) : undefined)}
              tabIndex={-1}
              type="button"
            >
              {up ? (up.kind === "bone" ? <BoneGlyph /> : <FurGlyph />) : null}
            </button>
          );
        })}
      </div>
      <p className={styles.help}>Click a bone as it shows, or press Space. Fur costs you one.</p>
      <Timer progress={progress} />
    </>
  );
}

function BoneGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 40 20">
      <path
        d="M6 4a4 4 0 0 1 6 2h16a4 4 0 1 1 6 4 4 4 0 1 1-6 4H12a4 4 0 1 1-6-4 4 4 0 0 1 0-6z"
        fill="#f1eadb"
        stroke="#b7a98c"
        strokeWidth="1.2"
      />
    </svg>
  );
}

function FurGlyph() {
  return (
    <svg aria-hidden viewBox="0 0 40 20">
      {Array.from({ length: 9 }, (_, index) => (
        <path
          d={`M${4 + index * 4} 17 q2 -9 ${index % 2 ? 3 : -2} -14`}
          fill="none"
          key={index}
          stroke="#7c6a58"
          strokeLinecap="round"
          strokeWidth="2"
        />
      ))}
    </svg>
  );
}

/**
 * A skull in profile. The front teeth are the whole question: a gnawing pair
 * for a rodent, a row of spikes for a shrew, red at the tips as some are.
 */
function Skull({ kind }: { kind: "rodent" | "shrew" }) {
  return (
    <svg
      aria-label={
        kind === "rodent"
          ? "A small skull with two long, curved front teeth."
          : "A small, narrow skull with a row of sharp, pointed teeth, dark red at the tips."
      }
      className={styles.skull}
      data-skull={kind}
      role="img"
      viewBox="0 0 160 80"
    >
      <path
        d={
          kind === "rodent"
            ? "M20 40 Q30 12 80 14 Q130 16 140 38 Q120 52 70 54 Q40 56 20 40z"
            : "M14 42 Q24 22 70 22 Q120 22 146 40 Q120 52 70 52 Q30 54 14 42z"
        }
        fill="#efe7d6"
        stroke="#a99a7c"
        strokeWidth="2"
      />
      <circle cx={kind === "rodent" ? 104 : 96} cy="30" fill="#5d5444" r="7" />
      {kind === "rodent" ? (
        <path d="M134 40 q10 10 0 24 M128 44 q8 9 0 20" fill="none" stroke="#e8b84a" strokeLinecap="round" strokeWidth="5" />
      ) : (
        Array.from({ length: 7 }, (_, index) => (
          <path
            d={`M${92 + index * 7} 50 l3 9 l3 -9`}
            fill="#f6f1e6"
            key={index}
            stroke="#7a2a1e"
            strokeWidth="1.6"
          />
        ))
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------------- *
 * The tracks: you have followed them to the end. Who made them?
 * ------------------------------------------------------------------------- */

const ANIMAL_LABEL: Record<TrackAnimal, string> = {
  deer: "A white-tailed deer",
  fox: "A red fox",
  rabbit: "An eastern cottontail",
};

function TrackQuestion({
  animal,
  resolve,
  sign,
}: TaskProps & { animal: TrackAnimal }) {
  const answer = sign.findings.find((finding) => finding.id === animal)!;

  const choose = (id: TrackAnimal) =>
    resolve(
      id === animal
        ? { success: true, finding: answer }
        : {
            success: false,
            message: `They were ${ANIMAL_LABEL[animal].toLowerCase()}'s. Look at the shape of the print next time.`,
            finding: answer,
          },
    );

  return (
    <>
      <p className={shell.instruction}>{sign.instruction}</p>
      <div className={quiz.because}>
        <p>{PRINT_EVIDENCE[animal]}</p>
      </div>
      <div className={quiz.options}>
        {TRACK_ANIMALS.map((id) => (
          <button className={quiz.option} key={id} onClick={() => choose(id)} type="button">
            {ANIMAL_LABEL[id]}
          </button>
        ))}
      </div>
    </>
  );
}
