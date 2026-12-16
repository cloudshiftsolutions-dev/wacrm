/**
 * Genesis writes the context as labelled lines. Split it into what the
 * customer said (shown as chat bubbles, oldest first) and the notes
 * around it. Anything it does not recognise is kept as a note.
 */
export function parseChatContext(context: string | null | undefined): {
  said: string[];
  notes: string[];
  summary: string | null;
} {
  const said: string[] = [];
  const earlier: string[] = [];
  const notes: string[] = [];
  let summary: string | null = null;
  const split = (text: string) =>
    text
      .split(' → ')
      .map((part) => part.trim())
      .filter(Boolean);

  for (const raw of (context ?? '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('Latest from customer:')) said.push(...split(line.slice(21)));
    else if (line.startsWith('Earlier:')) earlier.push(...split(line.slice(8)));
    else if (line.startsWith('Summary:')) summary = line.slice(8).trim() || null;
    // The cart has its own place under the thread.
    else if (!line.startsWith('Cart:')) notes.push(line);
  }
  return { said: [...earlier, ...said], notes, summary };
}
