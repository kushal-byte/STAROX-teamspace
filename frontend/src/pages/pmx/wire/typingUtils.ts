export function formatTypingIndicatorText(names: string[]): string {
  if (!names || names.length === 0) return "";
  if (names.length === 1) return `${names[0]} is typing…`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing…`;
  return "Several people are typing…";
}

export function getActiveTypingUserIds(
  typingMap: Record<string, number> | undefined,
  now: number,
  selfId?: string
): string[] {
  if (!typingMap) return [];
  return Object.entries(typingMap)
    .filter(([uid, expiresAt]) => uid !== selfId && expiresAt > now)
    .map(([uid]) => uid);
}
