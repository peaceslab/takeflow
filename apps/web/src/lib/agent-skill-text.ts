export function skillNamesInText(text: string) {
  const found = new Set<string>();
  for (const match of text.matchAll(/(?:^|\s)\/([a-z0-9]+(?:-[a-z0-9]+)*)/g)) {
    found.add(match[1]);
  }
  return [...found];
}

export function collectInvokedSkills(
  history: Array<{ role?: string; content?: string }>,
  current?: { content?: string },
) {
  const names = new Set<string>();
  for (const message of history) {
    if (message.role !== "user" || !message.content) continue;
    for (const name of skillNamesInText(message.content)) names.add(name);
  }
  if (current?.content) {
    for (const name of skillNamesInText(current.content)) names.add(name);
  }
  return [...names];
}
