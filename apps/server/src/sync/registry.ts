import { agentCommands } from '../domain/agents';
import type { CommandRegistry } from './engine';

export const registry: CommandRegistry = {
  ...agentCommands,
};
