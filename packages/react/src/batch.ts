import type {
  CreateEdgeCommand,
  CreateNodeCommand,
  DeleteElementsCommand,
  PatchEdgeCommand,
  PatchNodeCommand,
  ReconnectEdgeCommand,
  RegroupCommand,
  UngroupCommand,
} from "./commands.js";
export const FLOW_MUTATION_COMMAND_TYPES = [
  "create_node",
  "patch_node",
  "create_edge",
  "patch_edge",
] as const;

export const FLOW_OPERATION_COMMAND_TYPES = [
  "delete_elements",
  "reconnect_edge",
  "ungroup",
  "regroup",
] as const;

export type FlowMutationCommand =
  CreateNodeCommand | PatchNodeCommand | CreateEdgeCommand | PatchEdgeCommand;

export type FlowOperationCommand =
  | DeleteElementsCommand
  | ReconnectEdgeCommand
  | UngroupCommand
  | RegroupCommand;

export interface FlowCommandBatchRequest<TCommand> {
  batchId: string;
  commands: TCommand[];
}

export interface FlowCommandBatchResponse {
  batchId: string;
  applied: {
    commandIds: string[];
    nodeIds: string[];
    edgeIds: string[];
  };
}

export function isFlowMutationCommand(command: {
  type: string;
}): command is FlowMutationCommand {
  return (FLOW_MUTATION_COMMAND_TYPES as readonly string[]).includes(
    command.type,
  );
}

export function isFlowOperationCommand(command: {
  type: string;
}): command is FlowOperationCommand {
  return (FLOW_OPERATION_COMMAND_TYPES as readonly string[]).includes(
    command.type,
  );
}
