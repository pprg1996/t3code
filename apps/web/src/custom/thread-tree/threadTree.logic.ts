import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type {
  OrchestrationV2AppThreadLineage,
  OrchestrationV2RunStatus,
} from "@t3tools/contracts/orchestrationV2";
import type { ProviderInteractionMode } from "@t3tools/contracts/providerPolicy";

import { THREAD_TREE_TAGS } from "../registry";

export type ThreadTreeVisualState = "needs_you" | "waiting" | "building" | "done" | "idle";
export type ThreadTreeMode = "discuss" | "build" | "subagent" | "fork" | null;
export type ThreadTreeFilter = "all" | "needs_you" | "building" | "waiting";
export type ThreadTreeEdgeKind = "lineage" | "unblocks";

export interface ThreadTreeSourceThread {
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly branch: string | null;
  readonly worktreePath: string | null;
  readonly interactionMode: ProviderInteractionMode;
  readonly lineage: Pick<
    OrchestrationV2AppThreadLineage,
    "parentThreadId" | "relationshipToParent" | "rootThreadId" | "sideChat" | "workflowStep"
  >;
  readonly forkedFrom:
    | { readonly type: "run"; readonly threadId: ThreadId }
    | { readonly type: string }
    | null;
  readonly runtime: { readonly status: OrchestrationV2RunStatus | "idle" } | null;
  readonly latestRun: { readonly status: OrchestrationV2RunStatus } | null;
  readonly blockedOnThreadWait?: boolean | undefined;
  readonly hasPendingApprovals: boolean;
  readonly hasPendingUserInput: boolean;
  readonly pendingSubagentRequest?: unknown;
  readonly pendingGuestMessageCount?: number | undefined;
  readonly hasActionableProposedPlan: boolean;
  readonly settledOverride: "settled" | "active" | null;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly source: {
    readonly tags?: ReadonlyArray<string> | undefined;
  };
}

export interface ThreadTreeBuildOptions {
  /** Scoped key (`${environmentId}:${projectId}`) or `"all"`. */
  readonly projectKey: string;
  readonly showSettled: boolean;
  readonly showArchived: boolean;
  readonly showSubagents: boolean;
  readonly filter: ThreadTreeFilter;
}

export interface ThreadTreeWaitingProgress {
  readonly settled: number;
  readonly total: number;
}

export interface ThreadTreeNodeModel {
  readonly key: string;
  readonly thread: ThreadTreeSourceThread;
  readonly state: ThreadTreeVisualState;
  readonly mode: ThreadTreeMode;
  readonly tags: ReadonlyArray<string>;
  readonly primaryParentKey: string | null;
  readonly waitingProgress: ThreadTreeWaitingProgress | null;
  readonly unblocksCount: number;
  readonly isSettled: boolean;
  readonly isArchived: boolean;
  readonly isSubagent: boolean;
  readonly matchesFilter: boolean;
  readonly depth: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface ThreadTreeEdgeModel {
  readonly id: string;
  readonly sourceKey: string;
  readonly targetKey: string;
  readonly kind: ThreadTreeEdgeKind;
  readonly isBlocking: boolean;
  readonly dimmed: boolean;
  readonly path: string;
}

export interface ThreadTreeFilterCounts {
  readonly all: number;
  readonly needs_you: number;
  readonly building: number;
  readonly waiting: number;
}

export interface ThreadTreeGraph {
  readonly nodes: ReadonlyArray<ThreadTreeNodeModel>;
  readonly edges: ReadonlyArray<ThreadTreeEdgeModel>;
  readonly bounds: { readonly width: number; readonly height: number };
  readonly counts: ThreadTreeFilterCounts;
  readonly totalInScope: number;
}

export const THREAD_TREE_LAYOUT = {
  nodeWidth: 268,
  nodeHeight: 112,
  horizontalGap: 36,
  verticalGap: 72,
  treeGap: 56,
  bandGap: 84,
  maxBandWidth: 1680,
  padding: 48,
} as const;

const ACTIVE_RUN_STATUSES = new Set<string>(["preparing", "queued", "starting", "running"]);
const FORKABLE_RUN_STATUSES = new Set<string>([
  "completed",
  "waiting",
  "failed",
  "interrupted",
  "cancelled",
]);

export function threadTreeNodeKey(environmentId: EnvironmentId, threadId: ThreadId): string {
  return `${environmentId}:${threadId}`;
}

export function threadTreeProjectKey(environmentId: EnvironmentId, projectId: ProjectId): string {
  return `${environmentId}:${projectId}`;
}

function readThreadTags(thread: Pick<ThreadTreeSourceThread, "source">): ReadonlyArray<string> {
  const raw = thread.source.tags;
  if (!raw || raw.length === 0) return [];
  const normalized: string[] = [];
  for (const tag of raw) {
    const trimmed = tag.trim();
    if (trimmed.length > 0) normalized.push(trimmed);
  }
  return normalized;
}

export function parseUnblocksPrefixes(tags: ReadonlyArray<string>): ReadonlyArray<string> {
  const prefix = THREAD_TREE_TAGS.unblocksPrefix;
  const result: string[] = [];
  for (const tag of tags) {
    if (!tag.toLowerCase().startsWith(prefix)) continue;
    const value = tag.slice(prefix.length).trim();
    if (value.length > 0 && !result.includes(value)) {
      result.push(value);
    }
  }
  return result;
}

function isThreadSettled(
  thread: Pick<ThreadTreeSourceThread, "settledOverride" | "archivedAt">,
): boolean {
  return thread.settledOverride === "settled" || thread.archivedAt !== null;
}

function isThreadBuilding(thread: Pick<ThreadTreeSourceThread, "runtime" | "latestRun">): boolean {
  if (thread.runtime !== null && ACTIVE_RUN_STATUSES.has(thread.runtime.status)) {
    return true;
  }
  return thread.latestRun !== null && ACTIVE_RUN_STATUSES.has(thread.latestRun.status);
}

export function canForkThreadFromLatestStable(
  thread: Pick<ThreadTreeSourceThread, "latestRun" | "archivedAt" | "deletedAt">,
): boolean {
  if (thread.archivedAt !== null || thread.deletedAt !== null) return false;
  return thread.latestRun !== null && FORKABLE_RUN_STATUSES.has(thread.latestRun.status);
}

function hasPendingUserRequests(thread: ThreadTreeSourceThread): boolean {
  return (
    thread.hasPendingApprovals ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest != null ||
    (thread.pendingGuestMessageCount ?? 0) > 0 ||
    thread.hasActionableProposedPlan
  );
}

function deriveThreadTreeMode(
  thread: Pick<ThreadTreeSourceThread, "interactionMode" | "lineage">,
  tags: ReadonlyArray<string>,
): ThreadTreeMode {
  const lowerTags = new Set(tags.map((tag) => tag.toLowerCase()));
  if (lowerTags.has(THREAD_TREE_TAGS.discuss)) return "discuss";
  if (lowerTags.has(THREAD_TREE_TAGS.build)) return "build";
  if (thread.lineage.relationshipToParent === "subagent") return "subagent";
  if (thread.interactionMode === "plan") return "discuss";
  if (thread.lineage.relationshipToParent === "fork") return "fork";
  return null;
}

function resolveLineageParentId(thread: ThreadTreeSourceThread): ThreadId | null {
  if (thread.lineage.parentThreadId !== null && thread.lineage.parentThreadId !== thread.id) {
    return thread.lineage.parentThreadId;
  }
  if (
    thread.forkedFrom !== null &&
    thread.forkedFrom.type === "run" &&
    "threadId" in thread.forkedFrom &&
    thread.forkedFrom.threadId !== thread.id
  ) {
    return thread.forkedFrom.threadId;
  }
  return null;
}

function matchesStateFilter(state: ThreadTreeVisualState, filter: ThreadTreeFilter): boolean {
  return filter === "all" || state === filter;
}

function compareDescByUpdated(a: ThreadTreeSourceThread, b: ThreadTreeSourceThread): number {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? -1 : 1;
  return a.id.localeCompare(b.id);
}

function compareAscByCreated(a: ThreadTreeSourceThread, b: ThreadTreeSourceThread): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id.localeCompare(b.id);
}

function bezierEdgePath(
  source: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
  target: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  },
): string {
  const x1 = source.x + source.width / 2;
  const y1 = source.y + source.height;
  const x2 = target.x + target.width / 2;
  const y2 = target.y;
  const deltaY = y2 - y1;
  if (deltaY >= 16) {
    const controlOffset = Math.max(28, deltaY * 0.5);
    return `M ${x1} ${y1} C ${x1} ${y1 + controlOffset}, ${x2} ${y2 - controlOffset}, ${x2} ${y2}`;
  }
  // Cross-band or sideways unblocks edge: arc cleanly around the side instead of pinching vertically.
  const lateralOffset = Math.max(48, Math.abs(x2 - x1) * 0.35);
  const midX = (x1 + x2) / 2;
  const arcY = Math.min(y1, y2) - Math.min(64, lateralOffset * 0.4);
  return `M ${x1} ${y1} Q ${midX} ${arcY}, ${x2} ${y2}`;
}

interface RawThreadRelation {
  readonly key: string;
  readonly thread: ThreadTreeSourceThread;
  readonly tags: ReadonlyArray<string>;
  readonly isSettled: boolean;
  readonly isArchived: boolean;
  readonly isSubagent: boolean;
  readonly lineageParentKey: string | null;
  readonly unblocksParentKeys: ReadonlyArray<string>;
}

/**
 * Pure deterministic builder and 2D hierarchical layout engine for T3 Code's Thread Tree.
 */
export function buildThreadTreeGraph(
  allThreads: ReadonlyArray<ThreadTreeSourceThread>,
  options: ThreadTreeBuildOptions,
): ThreadTreeGraph {
  // Scope to non-deleted threads in the selected project (plus exclude hidden side chats).
  const inProject = allThreads.filter((thread) => {
    if (thread.deletedAt !== null) return false;
    if (thread.lineage.sideChat === true) return false;
    if (
      options.projectKey !== "all" &&
      threadTreeProjectKey(thread.environmentId, thread.projectId) !== options.projectKey
    ) {
      return false;
    }
    return true;
  });

  const allByKey = new Map<string, ThreadTreeSourceThread>();
  const threadsByEnv = new Map<EnvironmentId, ThreadTreeSourceThread[]>();
  for (const thread of inProject) {
    const key = threadTreeNodeKey(thread.environmentId, thread.id);
    if (allByKey.has(key)) continue;
    allByKey.set(key, thread);
    const bucket = threadsByEnv.get(thread.environmentId);
    if (bucket) bucket.push(thread);
    else threadsByEnv.set(thread.environmentId, [thread]);
  }

  // Compute full relationships across the project scope so Waiting X/Y and unblocks N
  // remain accurate even when settled threads or subagents are toggled off.
  const relationsByKey = new Map<string, RawThreadRelation>();
  const childrenByParentAll = new Map<string, Set<string>>();
  const parentsByChildAll = new Map<string, Set<string>>();

  const recordDependency = (parentKey: string, childKey: string) => {
    if (parentKey === childKey) return;
    let children = childrenByParentAll.get(parentKey);
    if (!children) {
      children = new Set();
      childrenByParentAll.set(parentKey, children);
    }
    children.add(childKey);

    let parents = parentsByChildAll.get(childKey);
    if (!parents) {
      parents = new Set();
      parentsByChildAll.set(childKey, parents);
    }
    parents.add(parentKey);
  };

  for (const [key, thread] of allByKey) {
    const tags = readThreadTags(thread);
    const settled = isThreadSettled(thread);
    const archived = thread.archivedAt !== null;
    const isSubagent = thread.lineage.relationshipToParent === "subagent";

    const lineageParentId = resolveLineageParentId(thread);
    const candidateLineageParentKey =
      lineageParentId !== null ? threadTreeNodeKey(thread.environmentId, lineageParentId) : null;
    const lineageParentKey =
      candidateLineageParentKey !== null && allByKey.has(candidateLineageParentKey)
        ? candidateLineageParentKey
        : null;

    if (lineageParentKey !== null) {
      recordDependency(lineageParentKey, key);
    }

    const unblocksPrefixes = parseUnblocksPrefixes(tags);
    const unblocksParentKeys: string[] = [];
    if (unblocksPrefixes.length > 0) {
      const envThreads = threadsByEnv.get(thread.environmentId) ?? [];
      for (const prefix of unblocksPrefixes) {
        for (const candidate of envThreads) {
          if (candidate.id === thread.id) continue;
          if (!candidate.id.startsWith(prefix)) continue;
          const targetKey = threadTreeNodeKey(candidate.environmentId, candidate.id);
          if (!unblocksParentKeys.includes(targetKey)) {
            unblocksParentKeys.push(targetKey);
          }
          recordDependency(targetKey, key);
        }
      }
    }

    relationsByKey.set(key, {
      key,
      thread,
      tags,
      isSettled: settled,
      isArchived: archived,
      isSubagent,
      lineageParentKey,
      unblocksParentKeys,
    });
  }

  // Derive visual state, Waiting X/Y, and unblocks N for every thread in project scope.
  const derivedByKey = new Map<
    string,
    {
      readonly state: ThreadTreeVisualState;
      readonly mode: ThreadTreeMode;
      readonly waitingProgress: ThreadTreeWaitingProgress | null;
      readonly unblocksCount: number;
    }
  >();

  for (const [key, rel] of relationsByKey) {
    const childKeys = childrenByParentAll.get(key);
    let settledChildren = 0;
    let totalChildren = 0;
    if (childKeys) {
      for (const childKey of childKeys) {
        const child = relationsByKey.get(childKey);
        if (!child) continue;
        if (!options.showSubagents && child.isSubagent) continue;
        totalChildren += 1;
        if (child.isSettled) settledChildren += 1;
      }
    }
    const unsettledChildren = totalChildren - settledChildren;
    const waitingProgress =
      totalChildren > 0 ? { settled: settledChildren, total: totalChildren } : null;

    let unblocksCount = 0;
    if (!rel.isSettled) {
      const parentKeys = parentsByChildAll.get(key);
      if (parentKeys) {
        for (const parentKey of parentKeys) {
          const parent = relationsByKey.get(parentKey);
          if (parent && !parent.isSettled) {
            unblocksCount += 1;
          }
        }
      }
    }

    const mode = deriveThreadTreeMode(rel.thread, rel.tags);
    const hasDiscussTag = rel.tags.some((tag) => tag.toLowerCase() === THREAD_TREE_TAGS.discuss);
    const building = !rel.isSettled && isThreadBuilding(rel.thread);
    const needsUser =
      !rel.isSettled && (hasPendingUserRequests(rel.thread) || (hasDiscussTag && !building));

    let state: ThreadTreeVisualState;
    if (rel.isSettled) {
      state = "done";
    } else if (needsUser) {
      state = "needs_you";
    } else if (building) {
      state = "building";
    } else if (unsettledChildren > 0 || rel.thread.blockedOnThreadWait === true) {
      state = "waiting";
    } else {
      state = "idle";
    }

    derivedByKey.set(key, { state, mode, waitingProgress, unblocksCount });
  }

  // Apply visibility toggles (archived, settled, subagents).
  const toggledKeys = new Set<string>();
  for (const [key, rel] of relationsByKey) {
    if (rel.isArchived && !options.showArchived) continue;
    if (rel.isSettled && !rel.isArchived && !options.showSettled) continue;
    if (rel.isSubagent && !options.showSubagents) continue;
    toggledKeys.add(key);
  }

  const counts = {
    all: toggledKeys.size,
    needs_you: 0,
    building: 0,
    waiting: 0,
  };
  for (const key of toggledKeys) {
    const state = derivedByKey.get(key)?.state;
    if (state === "needs_you") counts.needs_you += 1;
    else if (state === "building") counts.building += 1;
    else if (state === "waiting") counts.waiting += 1;
  }

  // Build cycle-free primary spanning forest over toggled nodes.
  const primaryParentMap = new Map<string, string | null>();
  const wouldCreateCycle = (childKey: string, candidateParentKey: string): boolean => {
    let cursor: string | null = candidateParentKey;
    const seen = new Set<string>([childKey]);
    while (cursor !== null) {
      if (seen.has(cursor)) return true;
      seen.add(cursor);
      cursor = primaryParentMap.get(cursor) ?? null;
    }
    return false;
  };

  for (const key of toggledKeys) {
    const rel = relationsByKey.get(key);
    if (!rel) continue;
    let chosenParent: string | null = null;
    if (
      rel.lineageParentKey !== null &&
      toggledKeys.has(rel.lineageParentKey) &&
      !wouldCreateCycle(key, rel.lineageParentKey)
    ) {
      chosenParent = rel.lineageParentKey;
    } else {
      for (const unblocksTarget of rel.unblocksParentKeys) {
        if (toggledKeys.has(unblocksTarget) && !wouldCreateCycle(key, unblocksTarget)) {
          chosenParent = unblocksTarget;
          break;
        }
      }
    }
    primaryParentMap.set(key, chosenParent);
  }

  // Apply quick filter: keep matching nodes plus their ancestor chain so tree context stays intact.
  const visibleKeys = new Set<string>();
  const matchingKeys = new Set<string>();
  for (const key of toggledKeys) {
    const state = derivedByKey.get(key)?.state ?? "idle";
    if (!matchesStateFilter(state, options.filter)) continue;
    matchingKeys.add(key);
    let cursor: string | null = key;
    while (cursor !== null && !visibleKeys.has(cursor)) {
      visibleKeys.add(cursor);
      cursor = primaryParentMap.get(cursor) ?? null;
    }
  }

  if (visibleKeys.size === 0) {
    return {
      nodes: [],
      edges: [],
      bounds: { width: 0, height: 0 },
      counts,
      totalInScope: toggledKeys.size,
    };
  }

  // Build ordered adjacency list for visible spanning trees.
  const treeChildren = new Map<string, string[]>();
  const roots: string[] = [];
  for (const key of visibleKeys) {
    const parentKey = primaryParentMap.get(key) ?? null;
    if (parentKey !== null && visibleKeys.has(parentKey)) {
      const list = treeChildren.get(parentKey);
      if (list) list.push(key);
      else treeChildren.set(parentKey, [key]);
    } else {
      roots.push(key);
    }
  }

  roots.sort((a, b) => compareDescByUpdated(allByKey.get(a)!, allByKey.get(b)!));
  for (const children of treeChildren.values()) {
    children.sort((a, b) => compareAscByCreated(allByKey.get(a)!, allByKey.get(b)!));
  }

  // Measure subtree widths and depths deterministically.
  const subtreeWidthMap = new Map<string, number>();
  const subtreeDepthMap = new Map<string, number>();
  const measureSubtree = (key: string): { readonly width: number; readonly maxDepth: number } => {
    const children = treeChildren.get(key) ?? [];
    if (children.length === 0) {
      subtreeWidthMap.set(key, THREAD_TREE_LAYOUT.nodeWidth);
      subtreeDepthMap.set(key, 0);
      return { width: THREAD_TREE_LAYOUT.nodeWidth, maxDepth: 0 };
    }
    let totalChildrenWidth = 0;
    let maxChildDepth = 0;
    for (let i = 0; i < children.length; i += 1) {
      const childMetrics = measureSubtree(children[i]!);
      totalChildrenWidth += childMetrics.width;
      if (i > 0) totalChildrenWidth += THREAD_TREE_LAYOUT.horizontalGap;
      if (childMetrics.maxDepth + 1 > maxChildDepth) {
        maxChildDepth = childMetrics.maxDepth + 1;
      }
    }
    const width = Math.max(THREAD_TREE_LAYOUT.nodeWidth, totalChildrenWidth);
    subtreeWidthMap.set(key, width);
    subtreeDepthMap.set(key, maxChildDepth);
    return { width, maxDepth: maxChildDepth };
  };

  for (const rootKey of roots) {
    measureSubtree(rootKey);
  }

  // Place disconnected root trees into tidy horizontal bands so large workspaces stay navigable.
  const positions = new Map<
    string,
    { readonly x: number; readonly y: number; readonly depth: number }
  >();
  const placeSubtree = (key: string, leftX: number, topY: number, depth: number) => {
    const width = subtreeWidthMap.get(key) ?? THREAD_TREE_LAYOUT.nodeWidth;
    const x = leftX + (width - THREAD_TREE_LAYOUT.nodeWidth) / 2;
    const y = topY + depth * (THREAD_TREE_LAYOUT.nodeHeight + THREAD_TREE_LAYOUT.verticalGap);
    positions.set(key, { x, y, depth });

    const children = treeChildren.get(key) ?? [];
    if (children.length === 0) return;
    let childrenSpan = 0;
    for (let i = 0; i < children.length; i += 1) {
      childrenSpan += subtreeWidthMap.get(children[i]!) ?? THREAD_TREE_LAYOUT.nodeWidth;
      if (i > 0) childrenSpan += THREAD_TREE_LAYOUT.horizontalGap;
    }
    let cursorX = leftX + (width - childrenSpan) / 2;
    for (const childKey of children) {
      const childWidth = subtreeWidthMap.get(childKey) ?? THREAD_TREE_LAYOUT.nodeWidth;
      placeSubtree(childKey, cursorX, topY, depth + 1);
      cursorX += childWidth + THREAD_TREE_LAYOUT.horizontalGap;
    }
  };

  let bandCursorX: number = THREAD_TREE_LAYOUT.padding;
  let bandTopY: number = THREAD_TREE_LAYOUT.padding;
  let bandMaxHeight = 0;
  let maxRight = 0;
  let maxBottom = 0;

  for (const rootKey of roots) {
    const rootWidth = subtreeWidthMap.get(rootKey) ?? THREAD_TREE_LAYOUT.nodeWidth;
    const rootLevels = (subtreeDepthMap.get(rootKey) ?? 0) + 1;
    const rootHeight =
      rootLevels * THREAD_TREE_LAYOUT.nodeHeight +
      Math.max(0, rootLevels - 1) * THREAD_TREE_LAYOUT.verticalGap;

    if (
      bandCursorX > THREAD_TREE_LAYOUT.padding &&
      bandCursorX + rootWidth > THREAD_TREE_LAYOUT.maxBandWidth
    ) {
      bandCursorX = THREAD_TREE_LAYOUT.padding;
      bandTopY += bandMaxHeight + THREAD_TREE_LAYOUT.bandGap;
      bandMaxHeight = 0;
    }

    placeSubtree(rootKey, bandCursorX, bandTopY, 0);
    const right = bandCursorX + rootWidth;
    const bottom = bandTopY + rootHeight;
    if (right > maxRight) maxRight = right;
    if (bottom > maxBottom) maxBottom = bottom;
    if (rootHeight > bandMaxHeight) bandMaxHeight = rootHeight;
    bandCursorX += rootWidth + THREAD_TREE_LAYOUT.treeGap;
  }

  // Materialize node models in deterministic visual order.
  const nodes: ThreadTreeNodeModel[] = [];
  const nodeByKey = new Map<string, ThreadTreeNodeModel>();
  for (const [key, pos] of positions) {
    const rel = relationsByKey.get(key)!;
    const derived = derivedByKey.get(key)!;
    const primaryParentKey = primaryParentMap.get(key) ?? null;
    const node: ThreadTreeNodeModel = {
      key,
      thread: rel.thread,
      state: derived.state,
      mode: derived.mode,
      tags: rel.tags,
      primaryParentKey:
        primaryParentKey !== null && visibleKeys.has(primaryParentKey) ? primaryParentKey : null,
      waitingProgress: derived.waitingProgress,
      unblocksCount: derived.unblocksCount,
      isSettled: rel.isSettled,
      isArchived: rel.isArchived,
      isSubagent: rel.isSubagent,
      matchesFilter: matchingKeys.has(key),
      depth: pos.depth,
      x: pos.x,
      y: pos.y,
      width: THREAD_TREE_LAYOUT.nodeWidth,
      height: THREAD_TREE_LAYOUT.nodeHeight,
    };
    nodes.push(node);
    nodeByKey.set(key, node);
  }

  // Materialize SVG edges (both lineage parent edges and explicit `unblocks:` edges).
  const edges: ThreadTreeEdgeModel[] = [];
  const seenEdgeIds = new Set<string>();
  const addEdge = (parentKey: string, childKey: string, kind: ThreadTreeEdgeKind) => {
    const id = `${parentKey}->${childKey}:${kind}`;
    if (seenEdgeIds.has(id)) return;
    const sourceNode = nodeByKey.get(parentKey);
    const targetNode = nodeByKey.get(childKey);
    if (!sourceNode || !targetNode) return;
    seenEdgeIds.add(id);
    edges.push({
      id,
      sourceKey: parentKey,
      targetKey: childKey,
      kind,
      isBlocking: !targetNode.isSettled,
      dimmed: !sourceNode.matchesFilter && !targetNode.matchesFilter,
      path: bezierEdgePath(sourceNode, targetNode),
    });
  };

  for (const node of nodes) {
    const rel = relationsByKey.get(node.key)!;
    if (rel.lineageParentKey !== null && visibleKeys.has(rel.lineageParentKey)) {
      addEdge(rel.lineageParentKey, node.key, "lineage");
    }
    for (const unblocksTarget of rel.unblocksParentKeys) {
      if (visibleKeys.has(unblocksTarget) && unblocksTarget !== rel.lineageParentKey) {
        addEdge(unblocksTarget, node.key, "unblocks");
      }
    }
  }

  return {
    nodes,
    edges,
    bounds: {
      width: maxRight + THREAD_TREE_LAYOUT.padding,
      height: maxBottom + THREAD_TREE_LAYOUT.padding,
    },
    counts,
    totalInScope: toggledKeys.size,
  };
}
