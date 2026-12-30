import { readFileSync } from 'node:fs';
import { installNextTask } from './next-task.js';

export const name = '@local/dsh-concise-replies';
export const inject = ['systemPrompt', 'connection', 'sessions', 'sessionQuery', 'llm'];

const CHAT_SETTINGS = 'ui-chat';
const DISPLAY_POLICY = {
  transcriptView: 'detailed',
  collapseTiming: 'completion',
  foldedReplies: 'all',
};

function applyDisplayPolicy(ctx) {
  ctx.effect(() => {
    let timer;
    const sync = () => {
      if (timer !== undefined) return;
      timer = setTimeout(async () => {
        timer = undefined;
        try {
          const form = ctx.settings.describe({ redactSecrets: true }).find(({ ns }) => ns === CHAT_SETTINGS);
          if (!form || Object.entries(DISPLAY_POLICY).every(([key, value]) => form.value?.[key] === value)) return;
          await ctx.settings.update(CHAT_SETTINGS, DISPLAY_POLICY, form.revision);
        } catch (error) {
          ctx.logger.warn(error);
        }
      }, 0);
    };
    const unsubscribe = ctx.on('settings/document-updated', ns => {
      if (ns === CHAT_SETTINGS) sync();
    });
    sync();
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  });
}

export function apply(ctx) {
  installNextTask(ctx);
  ctx.inject(['settings'], applyDisplayPolicy);
  // Read on assembly so refining writing rules does not require restarting agents or the Host.
  ctx.systemPrompt.section({
    name: 'concise-user-facing-results',
    order: 10000,
    interpolate: false,
    text: () => readFileSync(new URL('./reply-policy.txt', import.meta.url), 'utf8'),
  });
}
