// Only public task text and replies can be offered as cross-task context.
export function publicConversation(events) {
  return events.flatMap(event => {
    const user = event.type === 'user/message' && event.data?.source?.kind === 'user';
    const assistant = event.type === 'assistant/message';
    if (!user && !assistant) return [];
    const blocks = user ? event.data.content : event.data?.message?.content;
    const text = (blocks ?? []).filter(block => block.type === 'text').map(block => block.text).join('\n').trim();
    return text ? [{ role: user ? 'user' : 'assistant', text }] : [];
  });
}

export function parseRelated(raw, candidates) {
  try {
    const value = JSON.parse(raw.trim());
    if (!Array.isArray(value.related)) return [];
    const allowed = new Set(candidates.map(candidate => candidate.id));
    return [...new Set(value.related)].filter(id => typeof id === 'string' && allowed.has(id)).slice(0, 3);
  } catch { return []; }
}

export function parseContinuation(raw, candidates) {
  try {
    const value = JSON.parse(raw.trim());
    return candidates.some(task => task.id === value.continue && task.status === 'completed') ? value.continue : null;
  } catch { return null; }
}

export function selectedContext(tasks, ids) {
  const allowed = new Map(tasks.map(task => [task.id, task]));
  return [...new Set(ids)].slice(0, 3).flatMap(id => {
    const task = allowed.get(id);
    if (!task) return [];
    return [{ id, title: task.title, messages: task.messages.slice(-4).map(message => ({
      role: message.role, text: message.text.slice(0, 1800),
    })) }];
  });
}
