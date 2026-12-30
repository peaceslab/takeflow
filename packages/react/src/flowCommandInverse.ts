import type {
  CanvasCommandCause,
  FlowCanvasEdge,
  FlowCanvasNode,
  FlowChildPatch,
  FlowEdgePatch,
  FlowNodePatch,
  FlowPosition,
  FlowRegroupGroup,
  PersistedCanvasCommand,
} from "./commands.js";

export interface InvertConnection {
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

/**
 * Prior values captured at dispatch time. Never derived from current React Flow state.
 */
export interface InvertCanvasCommandPriorState {
  cause: Extract<CanvasCommandCause, "undo" | "redo">;
  previousPatch?: FlowNodePatch | FlowEdgePatch;
  deletedNodes?: FlowCanvasNode[];
  deletedEdges?: FlowCanvasEdge[];
  previousConnection?: InvertConnection;
  group?: FlowRegroupGroup;
  previousGroupingPatches?: FlowChildPatch[];
  /** regroup 吞掉并物理删除的旧分组：逆命令必须先重建，子节点 patch 才有合法 parent。 */
  removedGroupNodes?: FlowCanvasNode[];
}

function inverseCommandId(commandId: string, index: number): string {
  return `${commandId}:inv:${index}`;
}

function clonePosition(position: FlowPosition): FlowPosition {
  return { x: position.x, y: position.y };
}

function toRelative(
  absolute: FlowPosition,
  groupPosition: FlowPosition,
): FlowPosition {
  return { x: absolute.x - groupPosition.x, y: absolute.y - groupPosition.y };
}

function toAbsolute(
  relative: FlowPosition,
  groupPosition: FlowPosition,
): FlowPosition {
  return { x: relative.x + groupPosition.x, y: relative.y + groupPosition.y };
}

function requirePrior<T>(value: T | undefined, message: string): T {
  if (value == null) {
    throw new Error(message);
  }
  return value;
}

function invertChildPatchesToRelative(
  patches: FlowChildPatch[],
  groupId: string,
  groupPosition: FlowPosition,
): FlowChildPatch[] {
  return patches.map((patch) => ({
    nodeId: patch.nodeId,
    parentId: groupId,
    position: toRelative(patch.position, groupPosition),
  }));
}

function invertChildPatchesToAbsolute(
  patches: FlowChildPatch[],
  groupPosition: FlowPosition,
): FlowChildPatch[] {
  return patches.map((patch) => ({
    nodeId: patch.nodeId,
    parentId: null,
    position: toAbsolute(patch.position, groupPosition),
  }));
}

/**
 * Build inverse persisted commands. Patch/delete require captured prior payloads.
 */
export function invertCanvasCommand(
  command: PersistedCanvasCommand,
  prior: InvertCanvasCommandPriorState,
): PersistedCanvasCommand[] {
  const cause = prior.cause;
  const projectId = command.projectId;

  switch (command.type) {
    case "create_node":
      return [
        {
          type: "delete_elements",
          commandId: inverseCommandId(command.commandId, 0),
          projectId,
          cause,
          nodeIds: [command.node.id],
          edgeIds: [],
        },
      ];

    case "create_edge":
      return [
        {
          type: "delete_elements",
          commandId: inverseCommandId(command.commandId, 0),
          projectId,
          cause,
          nodeIds: [],
          edgeIds: [command.edge.id],
        },
      ];

    case "patch_node": {
      const previousPatch = requirePrior(
        prior.previousPatch as FlowNodePatch | undefined,
        "invert patch_node requires previousPatch prior state",
      );
      return [
        {
          type: "patch_node",
          commandId: inverseCommandId(command.commandId, 0),
          projectId,
          cause,
          nodeId: command.nodeId,
          patch: {
            ...previousPatch,
            ...(previousPatch.position
              ? { position: clonePosition(previousPatch.position) }
              : {}),
            ...(previousPatch.data ? { data: { ...previousPatch.data } } : {}),
          },
        },
      ];
    }

    case "patch_edge": {
      const previousPatch = requirePrior(
        prior.previousPatch as FlowEdgePatch | undefined,
        "invert patch_edge requires previousPatch prior state",
      );
      return [
        {
          type: "patch_edge",
          commandId: inverseCommandId(command.commandId, 0),
          projectId,
          cause,
          edgeId: command.edgeId,
          patch: {
            ...previousPatch,
            ...(previousPatch.data ? { data: { ...previousPatch.data } } : {}),
          },
        },
      ];
    }

    case "delete_elements": {
      if (command.nodeIds.length > 0) {
        requirePrior(
          prior.deletedNodes,
          "invert delete_elements requires deletedNodes prior state",
        );
      }
      if (command.edgeIds.length > 0) {
        requirePrior(
          prior.deletedEdges,
          "invert delete_elements requires deletedEdges prior state",
        );
      }
      const creates: PersistedCanvasCommand[] = [];
      for (const node of prior.deletedNodes ?? []) {
        creates.push({
          type: "create_node",
          commandId: inverseCommandId(command.commandId, creates.length),
          projectId,
          cause,
          node: {
            ...node,
            position: clonePosition(node.position),
            data: { ...node.data },
          },
        });
      }
      for (const edge of prior.deletedEdges ?? []) {
        creates.push({
          type: "create_edge",
          commandId: inverseCommandId(command.commandId, creates.length),
          projectId,
          cause,
          edge: {
            ...edge,
            ...(edge.data ? { data: { ...edge.data } } : {}),
          },
        });
      }
      return creates;
    }

    case "reconnect_edge": {
      const previous = requirePrior(
        prior.previousConnection,
        "invert reconnect_edge requires previousConnection prior state",
      );
      return [
        {
          type: "reconnect_edge",
          commandId: inverseCommandId(command.commandId, 0),
          projectId,
          cause,
          edgeId: command.edgeId,
          source: previous.source,
          target: previous.target,
          sourceHandle: previous.sourceHandle,
          targetHandle: previous.targetHandle,
        },
      ];
    }

    case "ungroup": {
      const group = requirePrior(
        prior.group,
        "invert ungroup requires group prior state",
      );
      return [
        {
          type: "regroup",
          commandId: inverseCommandId(command.commandId, 0),
          projectId,
          cause,
          removeGroupIds: [],
          group: {
            ...group,
            position: clonePosition(group.position),
            data: { ...group.data },
          },
          childPatches: invertChildPatchesToRelative(
            command.childPatches,
            group.id,
            group.position,
          ),
        },
      ];
    }

    case "regroup": {
      const inverse: PersistedCanvasCommand[] = [
        {
          type: "ungroup",
          commandId: inverseCommandId(command.commandId, 0),
          projectId,
          cause,
          groupId: command.group.id,
          childPatches: invertChildPatchesToAbsolute(
            command.childPatches,
            command.group.position,
          ),
        },
      ];
      for (const node of prior.removedGroupNodes ?? []) {
        inverse.push({
          type: "create_node",
          commandId: inverseCommandId(command.commandId, inverse.length),
          projectId,
          cause,
          node: {
            ...node,
            position: clonePosition(node.position),
            data: { ...node.data },
          },
        });
      }
      for (const patch of prior.previousGroupingPatches ?? []) {
        if (
          Object.prototype.hasOwnProperty.call(patch, "parentId") &&
          patch.position == null
        ) {
          throw new Error("patch that changes parentId must include position");
        }
        inverse.push({
          type: "patch_node",
          commandId: inverseCommandId(command.commandId, inverse.length),
          projectId,
          cause,
          nodeId: patch.nodeId,
          patch: {
            parentId: patch.parentId,
            position: clonePosition(patch.position),
          },
        });
      }
      return inverse;
    }

    default: {
      const exhaustive: never = command;
      throw new Error(
        `unknown canvas command: ${(exhaustive as { type: string }).type}`,
      );
    }
  }
}
