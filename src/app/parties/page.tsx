import type { Metadata } from "next";

import { requireSignIn } from "@/features/auth/components/sign-in-required";
import { PartyPicker } from "@/features/game/components/party-picker";

export const metadata: Metadata = {
  title: "Garden parties · Scout",
  description: "Fly a Pittsburgh park with up to nine other pollinators.",
};

/**
 * The three garden parties, signed in only: this page needs a session, and the
 * party server needs a ticket only a session can mint. A party does NOT require
 * the park to be unlocked: an invitation is not a locked door, and what you find
 * there counts.
 */
export default async function PartiesPage() {
  const gate = await requireSignIn();

  if (gate) {
    return gate;
  }

  return <PartyPicker />;
}
