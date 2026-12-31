/**
 * Pre-flight credential checks for the Composio connectors that use a key or
 * a username/secret rather than OAuth.
 *
 * Composio does not check every submitted key against its provider, so a
 * connector is only shown as "Connected" after we make a real call ourselves.
 *
 * Inputs are keyed by Composio's own field names (`generic_api_key`,
 * `generic_id`, `username`, ...), taken straight from the toolkit metadata
 * the connect modal was built from — see lib/composio.ts `initiationFields`.
 *
 * OAuth connectors need nothing here: completing a real provider consent
 * screen is the proof.
 */
export interface VerifyResult {
  ok: boolean;
  error?: string;
}

type Values = Record<string, string>;

// Every connector in this edition signs in with OAuth, so there is nothing to
// check yet. Add one entry per key-based connector you enable.
const VERIFIERS: Record<string, (v: Values) => Promise<VerifyResult>> = {};

/** Runs the pre-flight check for `connectorId`, if it has one. A connector
 *  with no verifier (OAuth, or a credential toolkit added later) passes
 *  through — Composio remains the backstop. */
export async function verifyCredentials(connectorId: string, values: Values): Promise<VerifyResult> {
  const verifier = VERIFIERS[connectorId];
  if (!verifier) return { ok: true };
  try {
    return await verifier(values);
  } catch {
    return { ok: false, error: "Could not reach the provider to verify these credentials" };
  }
}
