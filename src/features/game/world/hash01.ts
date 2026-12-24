/**
 * A stable number in 0..1 from a key and a channel, so a flower keeps the same
 * schedule on every machine and reload. `seedSpot` (seedlings.ts) and `seedOf`
 * (ambient-life.tsx) are deliberately different hashes: their outputs are baked
 * into saves and scenes, and changing them would move every seedling and
 * firefly.
 */
export function hash01(key: string, channel = 0): number {
  let hash = 2166136261 ^ channel;

  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  // murmur3's finalizer, and required: FNV-1a alone puts keys differing in the
  // last character (`goldenrod:0`, `goldenrod:1`) a few thousandths apart, so a
  // whole patch filled and emptied together in a wave.
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 2246822507);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 3266489909);
  hash ^= hash >>> 16;

  // >>> 0 first: the multiply leaves a signed 32-bit value, and a negative one
  // divided through would come out negative and quietly break every caller that
  // reasonably assumed a fraction.
  return (hash >>> 0) / 4294967296;
}
