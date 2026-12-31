import { create } from "zustand";

// In-app replacements for the browser's confirm()/prompt() — those render
// as an unstyled "localhost:5173 says" box that blocks the tab. Promise-
// based so call sites stay one line (UI: components/DialogHost.tsx):
//
//   if (!(await confirmDialog(`Delete "${t.title}"?`))) return;
//   const url = await promptDialog({ title: "Link URL", defaultValue: prev });
//
// A plain string is split into a title (first sentence) and a description
// (the rest). Destructive wording (Delete, Remove, Archive…) gets a red
// button labelled with that verb automatically; pass options to override.

export interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}
export interface PromptOptions {
  title: string;
  description?: string;
  label?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
}

export type DialogRequest =
  | { kind: "confirm"; opts: ConfirmOptions; resolve: (v: boolean) => void }
  | { kind: "prompt"; opts: PromptOptions; resolve: (v: string | null) => void };

export const useDialogStore = create<{ queue: DialogRequest[] }>(() => ({ queue: [] }));

const DANGER_VERBS = ["Delete", "Remove", "Revoke", "Archive", "Disconnect", "Leave", "Discard", "Cancel", "Unlink"];

function fromMessage(message: string): ConfirmOptions {
  const text = message.trim();
  // First sentence (ending in ? or .) is the title; the rest explains it.
  const m = text.match(/^(.+?[?.!])\s+(.+)$/s);
  const title = m ? m[1] : text;
  const description = m ? m[2] : undefined;
  const verb = DANGER_VERBS.find((v) => title.startsWith(v + " ") || title.startsWith(v + "?"));
  return {
    title, description, danger: !!verb,
    confirmLabel: verb ? (verb === "Cancel" ? "Yes, cancel it" : verb) : "Confirm",
    cancelLabel: verb === "Cancel" ? "Keep it" : undefined,
  };
}

export function confirmDialog(input: string | ConfirmOptions): Promise<boolean> {
  const opts = typeof input === "string" ? fromMessage(input) : input;
  return new Promise((resolve) => {
    useDialogStore.setState((s) => ({ queue: [...s.queue, { kind: "confirm", opts, resolve }] }));
  });
}

export function promptDialog(input: string | PromptOptions): Promise<string | null> {
  const opts = typeof input === "string" ? { title: input } : input;
  return new Promise((resolve) => {
    useDialogStore.setState((s) => ({ queue: [...s.queue, { kind: "prompt", opts, resolve }] }));
  });
}

