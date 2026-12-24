"use client";

import { Html } from "@react-three/drei";

import { useGameStore } from "../state/game-store";
import { keyFor, useKeyMap } from "../state/key-map";
import type { SignInstance } from "../world/sign-scatter";
import styles from "./species-tag.module.css";

/**
 * The card over a winter sign you have flown up to.
 *
 * The same card as a flower's, in winter's colours, so the way to use it is
 * already known: Land, and the sign asks what you want to do. There is no Read:
 * a sign has no entry to open until you have read it, and then it is in the
 * journal's Winter signs.
 */
export function SignTag({ instance }: { instance: SignInstance }) {
  const landSign = useGameStore((state) => state.landSign);
  const keyMap = useKeyMap();
  const done = useGameStore((state) => Boolean(state.signsDone[instance.sign.id]));
  const ref = { id: instance.sign.id, key: instance.key };
  const [x, y, z] = instance.position;

  return (
    <Html center distanceFactor={5} position={[x, y + 4, z]} zIndexRange={[12, 0]}>
      <div className={styles.tag} data-kind="sign" data-sign={instance.sign.id}>
        <p className={styles.kind}>Winter sign</p>
        <p className={styles.name}>{instance.sign.name}</p>
        <p className={styles.hook}>{instance.sign.hook}</p>

        <div className={styles.badges}>
          {done ? <span className={styles.done}>Read</span> : null}
        </div>

        <div className={styles.actions}>
          <button className={styles.primary} onClick={() => landSign(ref)} type="button">
            Land <kbd>{keyFor(keyMap, "land")}</kbd>
          </button>
        </div>
      </div>
    </Html>
  );
}
