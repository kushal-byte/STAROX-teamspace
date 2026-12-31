/**
 * What can be imported, and the consent text shown first.
 *
 *  - Task tools (Jira, Linear, Asana, ClickUp, Monday) copy their issues into
 *    the Ops backlog once. Jira also has an optional two-way sync.
 *  - Slack has an optional live Wire mirror. Slack *history* is imported only
 *    from the customer's own Slack export file, never through the API: Slack's
 *    API terms bar third-party apps from bulk-exporting message data or
 *    keeping persistent copies of it.
 */
import type { PmxImportKind } from "../../models/Pmx";
import { IMPORTERS } from "./importers";

export const LIVE_CONNECTORS = ["github", "slack", "googlecalendar", "outlook"] as const;

/** Pseudo-connector for the Slack export file upload. */
export const SLACK_EXPORT_ID = "slack-export";

export const CONNECTOR_LABELS: Record<string, string> = {
  jira: "Jira", linear: "Linear", asana: "Asana", clickup: "ClickUp", monday: "Monday",
  [SLACK_EXPORT_ID]: "Slack export",
  "csv-tasks": "CSV file",
};

/** What the import produces, shown before the user starts it. */
export const KIND_DESCRIPTIONS: Record<PmxImportKind, string> = {
  tasks: "Issues become tasks in your Ops backlog.",
  chat: "Public channels become Wire channels with their history.",
};

export function importKindFor(connectorId: string): PmxImportKind | null {
  if (connectorId === SLACK_EXPORT_ID) return "chat";
  return IMPORTERS[connectorId]?.kind ?? null;
}

export function isImportConnector(connectorId: string): boolean {
  return importKindFor(connectorId) !== null;
}

// ── Consent ─────────────────────────────────────────────────────────────────
// Shown verbatim in the import dialog and recorded (version + time + user)
// on every import. Bump the version whenever the wording changes, so a
// stored consent always points at the exact text that was agreed to.

export const IMPORT_CONSENT_VERSION = "2026-10-04";

export const IMPORT_CONSENT_TEXT = [
  "I am authorized by my organization to copy this data into this workspace.",
  "The imported copy is stored in this workspace's database.",
  "Anyone in this workspace can see what is imported. I can delete an import, and everything it created, at any time.",
];
