// Turns a workspace name into its URL form ("Northwind Labs" -> "northwind-labs").
// Must stay identical to the frontend's copy (frontend/src/lib/pmxUrl.ts).
export function slugify(text: string): string {
  return (text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}
