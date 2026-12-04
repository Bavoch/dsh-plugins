import { installProjectTasks } from './project-tasks.js';

export const name = '@local/dsh-task-board';
export const inject = ['connection', 'sessionController', 'sessionQuery', 'workspaceRegistry', 'storageDomain', 'llm'];

export async function apply(ctx) {
  await installProjectTasks(ctx);
}
