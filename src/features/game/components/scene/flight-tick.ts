import type { Vector3 } from "three";
import { useGameStore, type PlayerMovementState } from "@/features/game/state/game-store";
import { trackEvent } from "@/lib/analytics";
import { playSound, setAreaAmbience } from "../../audio/sound";
import { sendPose } from "../../state/party-client";
import { updateVoiceDistances } from "../../state/party-voice";
import { outingTick } from "../../state/outing-flight";
import type { Daylight } from "../../world/daylight";
import { seasonFor } from "../../world/season";
import { trailEnd, type SignInstance } from "../../world/sign-scatter";
import { DISCOVERY_RADIUS, type SpeciesInstance } from "../../world/species-scatter";
import { areaAt } from "../../world/terrain";
import type { Weather } from "../../world/weather";
import { momentsNow } from "../../world/weather-moments";
import type { Gesture } from "../pollinator-model";
import type { DebugState } from "./r3f-viewport";
import { nearestFind } from "./nearest-find";

/** How often the store, the party and the debug readout hear about the flight. */
export const TICK_SECONDS = 0.15;

export type TickInput = {
  species: SpeciesInstance[];
  signs: SignInstance[];
  /** Where the player has flown the bee, not the flower the drawn bee stands on. */
  target: Vector3;
  /** Where the bee is drawn, which is what the party sees. */
  drawn: Vector3;
  yaw: number;
  /** The camera's pitch as drawn, in radians. */
  tilt: number;
  gesture: Gesture;
  movement: PlayerMovementState;
  speed: number;
  keys: Set<string>;
  elapsed: number;
  daylight: Daylight;
  month: number;
  weather: Weather;
  owlCalling: boolean;
  /** False under `?hour=`, `?month=`, `?weather=`: test hooks grant no progress. */
  clockIsReal: boolean;
  calendarIsReal: boolean;
  weatherIsReal: boolean;
  lastHoot: { current: number };
};

/**
 * Everything the flight tells the rest of the game, seven times a second:
 * what is near and newly found, the trail's end, the owl, the phases and skies
 * seen, the flight state, the party pose and voice levels, and the area.
 */
export function flightTick(input: TickInput) {
  const { target, drawn, signs, weather } = input;
  const store = useGameStore.getState();
  const following = store.ui.followingTrail;
  const { instance, sign } = nearestFind(
    input.species,
    signs,
    target,
    input.daylight.hour,
    input.month,
    weather,
    following?.key,
  );

  store.setNearby(
    instance
      ? {
          kind: instance.species.kind,
          id: instance.id,
          key: instance.key,
          // So a flower that takes can set seed where it stands.
          x: instance.position[0],
          z: instance.position[2],
        }
      : null,
  );

  // Getting close logs it; landing is what lets you do something with it.
  if (instance) {
    const id = instance.id;
    const found = instance.species.kind === "plant" ? store.discoveredPlants : store.discoveredFungi;

    if (!found[id]) {
      if (instance.species.kind === "plant") {
        store.discoverPlant(id);
      } else {
        store.discoverFungus(id);
      }

      playSound("discover");
      trackEvent({ name: "plant_discovered", plant: id });
    }
  }

  store.setNearbySign(sign ? { id: sign.sign.id, key: sign.key } : null);

  if (sign && !store.signsFound[sign.sign.id]) {
    store.discoverSign(sign.sign.id);
    playSound("discover");
  }

  // A trail's end, or where new snow has filled it in, opens the question.
  if (following) {
    const trail = signs.find((candidate) => candidate.key === following.key);
    const end = trail ? trailEnd(trail, weather) : null;

    if (!end) {
      store.stopFollowing();
    } else if (Math.hypot(end.x - target.x, end.y - target.y, end.z - target.z) < DISCOVERY_RADIUS) {
      document.exitPointerLock();
      store.arriveTrail();
    }
  }

  // The owl calls from over its pellet, within earshot, about every half minute.
  if (input.owlCalling) {
    const owl = signs.find((candidate) => candidate.owl)?.owl;

    if (
      owl &&
      input.elapsed - input.lastHoot.current > 24 &&
      Math.hypot(owl[0] - target.x, owl[2] - target.z) < 220
    ) {
      input.lastHoot.current = input.elapsed + Math.random() * 14;
      playSound("hoot");
    }
  }

  if (input.clockIsReal) {
    store.seePhase(input.daylight.phase);
  }

  if (input.calendarIsReal) {
    store.seeSeason(seasonFor(input.month));
  }

  if (input.weatherIsReal) {
    store.seeWeather(momentsNow(weather));
  }

  const area = areaAt(target.x, target.z);
  const player = {
    areaId: area.id,
    altitude: Number(target.y.toFixed(1)),
    heading: Number(((input.yaw * 180) / Math.PI).toFixed(0)),
    movement: input.movement,
    position: { x: Number(target.x.toFixed(1)), z: Number(target.z.toFixed(1)) },
    speed: Number(input.speed.toFixed(1)),
  };

  store.setPlayerFlightState(player);

  // The party hears the un-rounded pose on this tick, not every frame: other
  // clients ease between seven a second, and on a free tier traffic is the bill.
  sendPose({ x: drawn.x, z: drawn.z, altitude: drawn.y, heading: input.yaw, gesture: input.gesture });
  outingTick(drawn.x, drawn.z, drawn.y, input.yaw);
  // Voice gains are ramped, so seven updates a second is already smooth.
  updateVoiceDistances(drawn.x, drawn.z, drawn.y);

  if (!store.unlockedMapAreas[area.id]) {
    trackEvent({ name: "area_entered", area: area.id });
  }

  store.unlockMapArea(area.id);
  setAreaAmbience(area.id);

  const debug: DebugState = {
    areaId: area.id,
    area: area.label,
    altitude: player.altitude,
    heading: player.heading,
    tilt: Number(((input.tilt * 180) / Math.PI).toFixed(0)),
    movement: player.movement,
    speed: player.speed,
    x: player.position.x,
    z: player.position.z,
    input:
      [...input.keys].map((code) => code.replace(/^(Key|Arrow|Shift)/, "")).join(" ") || "none",
    score: store.lastMinigameScore,
  };

  return { instance, sign, debug };
}
