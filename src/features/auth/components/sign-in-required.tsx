import Link from "next/link";
import { redirect } from "next/navigation";

import { isSuspended } from "@/lib/accounts";
import { auth } from "@/lib/auth";
import { authConfigured } from "@/lib/env";
import { SignInButton } from "./sign-in-button";
import styles from "./sign-in-required.module.css";

/**
 * The gate on the saved game: a save has to belong to somebody. The ten-minute
 * run is not behind it (it saves nothing). With auth not configured the gate
 * does not exist, so local mode stays playable.
 */
/**
 * The suspension half of the gate, for pages that are open to everybody but
 * still sync a signed-in player's save: Pocket and Customize. A suspended
 * account went on saving to itself there, and the doc says pages redirect.
 */
export async function redirectIfSuspended() {
  if (!authConfigured) {
    return;
  }

  const session = await auth();

  if (session?.user?.id && (await isSuspended(session.user.id))) {
    redirect("/suspended");
  }
}

export async function requireSignIn() {
  if (!authConfigured) {
    return null;
  }

  const session = await auth();

  if (session?.user) {
    // A suspension has to bite even on a session that is already signed in, not
    // only at the next sign-in, so the gate checks it here. Fails open: a missing
    // account row or a database hiccup reads as "not suspended", so no real player
    // is locked out by an outage.
    if (session.user.id && (await isSuspended(session.user.id))) {
      redirect("/suspended");
    }

    return null;
  }

  return (
    <main className="page-container">
      <section className={styles.gate}>
        <p className="eyebrow">Frick Park, Pittsburgh</p>
        <h1>Sign in to fly</h1>
        <p className="lead">
          The park remembers you: the plants you found, the fungi you turned up
          after dark, the quizzes you passed, the corners you have been to. That
          record has to belong to somebody, so it is kept against your account
          rather than against a browser you might not be sitting at tomorrow.
        </p>

        <div className={styles.actions}>
          <SignInButton />
          <Link className={styles.secondary} href="/offline">
            Or take the ten-minute run
          </Link>
        </div>

        <p className={styles.note}>
          The ten-minute run needs no account. It saves nothing, which is exactly
          why it can ask nothing of you.
        </p>
      </section>
    </main>
  );
}
