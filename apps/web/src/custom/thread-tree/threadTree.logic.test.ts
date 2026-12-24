import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "vite-plus/test";

import {
  buildThreadTreeGraph,
  canForkThreadFromLatestStable,
  parseUnblocksPrefixes,
  THREAD_TREE_LAYOUT,
  threadTreeNodeKey,
  threadTreeProjectKey,
  type ThreadTreeBuildOptions,
  type ThreadTreeSourceThread,
} from "./threadTree.logic";

const ENV_A = EnvironmentId.make("env-a");
const PROJ_1 = ProjectId.make("proj-1");
const PROJ_2 = ProjectId.make("proj-2");

const DEFAULT_OPTIONS: ThreadTreeBuildOptions = {
  projectKey: "all",
  showSettled: true,
  showArchived: false,
  showSubagents: true,
  filter: "all",
};

function makeThread(
  id: string,
  overrides: Partial<Omit<ThreadTreeSourceThread, "id" | "lineage" | "source">> & {
    readonly lineage?: Partial<ThreadTreeSourceThread["lineage"]>;
    readonly tags?: ReadonlyArray<string>;
  } = {},
): ThreadTreeSourceThread {
  const threadId = ThreadId.make(id);
  const { lineage, tags, ...rest } = overrides;
  return {
    environmentId: ENV_A,
    id: threadId,
    projectId: PROJ_1,
    title: `Thread ${id}`,
    branch: "main",
    worktreePath: null,
    interactionMode: "default",
    lineage: {
      parentThreadId: null,
      relationshipToParent: null,
      rootThreadId: threadId,
      ...lineage,
    },
    forkedFrom: null,
    runtime: { status: "idle" },
    latestRun: { status: "completed" },
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    settledOverride: null,
    archivedAt: null,
    deletedAt: null,
    createdAt: "2026-12-24T10:00:00.000Z",
    updatedAt: "2026-12-24T10:00:00.000Z",
    source: {
      tags,
    },
    ...rest,
  };
}

describe("threadTree.logic", () => {
  it("parses unique unblocks:<prefix> tags case-insensitively", () => {
    expect(
      parseUnblocksPrefixes([
        "tree:build",
        "unblocks:abc123",
        "UNBLOCKS:def456",
        "unblocks:abc123",
        "unblocks:   ",
      ]),
    ).toEqual(["abc123", "def456"]);
  });

  it("derives visual states, Waiting X/Y, and unblocks N across lineage children", () => {
    const root = makeThread("root-1", {
      updatedAt: "2026-12-24T12:00:00.000Z",
    });
    const childDone = makeThread("child-done", {
      lineage: {
        parentThreadId: root.id,
        relationshipToParent: "fork",
        rootThreadId: root.id,
      },
      settledOverride: "settled",
      tags: ["tree:build"],
      createdAt: "2026-12-24T10:01:00.000Z",
    });
    const childBuilding = makeThread("child-building", {
      lineage: {
        parentThreadId: root.id,
        relationshipToParent: "fork",
        rootThreadId: root.id,
      },
      runtime: { status: "running" },
      latestRun: { status: "running" },
      tags: ["tree:build"],
      createdAt: "2026-12-24T10:02:00.000Z",
    });
    const childDiscuss = makeThread("child-discuss", {
      lineage: {
        parentThreadId: root.id,
        relationshipToParent: "fork",
        rootThreadId: root.id,
      },
      interactionMode: "plan",
      tags: ["tree:discuss"],
      createdAt: "2026-12-24T10:03:00.000Z",
    });

    const graph = buildThreadTreeGraph(
      [root, childDone, childBuilding, childDiscuss],
      DEFAULT_OPTIONS,
    );
    const byId = new Map(graph.nodes.map((node) => [node.thread.id, node]));

    expect(byId.get(root.id)?.state).toBe("waiting");
    expect(byId.get(root.id)?.waitingProgress).toEqual({ settled: 1, total: 3 });

    expect(byId.get(childDone.id)?.state).toBe("done");
    expect(byId.get(childDone.id)?.mode).toBe("build");
    expect(byId.get(childDone.id)?.unblocksCount).toBe(0);

    expect(byId.get(childBuilding.id)?.state).toBe("building");
    expect(byId.get(childBuilding.id)?.unblocksCount).toBe(1);

    expect(byId.get(childDiscuss.id)?.state).toBe("needs_you");
    expect(byId.get(childDiscuss.id)?.mode).toBe("discuss");
    expect(byId.get(childDiscuss.id)?.unblocksCount).toBe(1);

    expect(graph.counts).toEqual({
      all: 4,
      needs_you: 1,
      building: 1,
      waiting: 1,
    });

    const blockingEdges = graph.edges.filter((edge) => edge.isBlocking);
    const resolvedEdges = graph.edges.filter((edge) => !edge.isBlocking);
    expect(blockingEdges).toHaveLength(2);
    expect(resolvedEdges).toHaveLength(1);
    expect(resolvedEdges[0]?.targetKey).toBe(threadTreeNodeKey(ENV_A, childDone.id));
  });

  it("prioritizes needs_you over building when a running thread has pending approvals", () => {
    const awaitingApproval = makeThread("approval-1", {
      runtime: { status: "running" },
      hasPendingApprovals: true,
    });
    const graph = buildThreadTreeGraph([awaitingApproval], DEFAULT_OPTIONS);
    expect(graph.nodes[0]?.state).toBe("needs_you");
  });

  it("links unblocks:<threadIdPrefix> tags and counts multi-parent blockers", () => {
    const parentA = makeThread("alpha-1111", { updatedAt: "2026-12-24T12:00:00.000Z" });
    const parentB = makeThread("beta-2222", { updatedAt: "2026-12-24T11:00:00.000Z" });
    const blocker = makeThread("blocker-3333", {
      lineage: {
        parentThreadId: parentA.id,
        relationshipToParent: "fork",
        rootThreadId: parentA.id,
      },
      tags: ["unblocks:beta-22"],
    });

    const graph = buildThreadTreeGraph([parentA, parentB, blocker], DEFAULT_OPTIONS);
    const blockerNode = graph.nodes.find((node) => node.thread.id === blocker.id);
    const parentBNode = graph.nodes.find((node) => node.thread.id === parentB.id);

    expect(blockerNode?.unblocksCount).toBe(2);
    expect(parentBNode?.state).toBe("waiting");
    expect(parentBNode?.waitingProgress).toEqual({ settled: 0, total: 1 });
    expect(graph.edges.some((edge) => edge.kind === "lineage")).toBe(true);
    expect(
      graph.edges.some(
        (edge) =>
          edge.kind === "unblocks" &&
          edge.sourceKey === threadTreeNodeKey(ENV_A, parentB.id) &&
          edge.targetKey === threadTreeNodeKey(ENV_A, blocker.id) &&
          edge.isBlocking,
      ),
    ).toBe(true);
  });

  it("guards against cycles in lineage or unblocks tags without infinite recursion", () => {
    const a = makeThread("cycle-a", { tags: ["unblocks:cycle-b"] });
    const b = makeThread("cycle-b", { tags: ["unblocks:cycle-a"] });

    const graph = buildThreadTreeGraph([a, b], DEFAULT_OPTIONS);
    expect(graph.nodes).toHaveLength(2);
    // At least one remains a root so layout terminates deterministically.
    expect(graph.nodes.some((node) => node.primaryParentKey === null)).toBe(true);
  });

  it("filters by project, settled, archived, subagents, and quick state filter while preserving ancestor context", () => {
    const root = makeThread("root-1");
    const subagent = makeThread("sub-1", {
      lineage: {
        parentThreadId: root.id,
        relationshipToParent: "subagent",
        rootThreadId: root.id,
      },
      runtime: { status: "running" },
    });
    const archived = makeThread("arch-1", {
      archivedAt: "2026-12-24T09:00:00.000Z",
    });
    const otherProject = makeThread("other-1", {
      projectId: PROJ_2,
    });

    const filteredBuilding = buildThreadTreeGraph([root, subagent, archived, otherProject], {
      projectKey: threadTreeProjectKey(ENV_A, PROJ_1),
      showSettled: false,
      showArchived: false,
      showSubagents: true,
      filter: "building",
    });

    // Root is preserved as dimmed ancestor context for the matching building subagent.
    expect(filteredBuilding.nodes).toHaveLength(2);
    const rootNode = filteredBuilding.nodes.find((n) => n.thread.id === root.id);
    const subNode = filteredBuilding.nodes.find((n) => n.thread.id === subagent.id);
    expect(rootNode?.matchesFilter).toBe(false);
    expect(subNode?.matchesFilter).toBe(true);
    expect(subNode?.mode).toBe("subagent");

    // Hiding subagents removes sub-1 and returns root-1 to idle.
    const withoutSubagents = buildThreadTreeGraph([root, subagent], {
      ...DEFAULT_OPTIONS,
      showSubagents: false,
    });
    expect(withoutSubagents.nodes).toHaveLength(1);
    expect(withoutSubagents.nodes[0]?.state).toBe("idle");

    // Enabling archived reveals archived thread as done.
    const withArchived = buildThreadTreeGraph([root, archived], {
      ...DEFAULT_OPTIONS,
      showArchived: true,
    });
    expect(withArchived.nodes.find((n) => n.thread.id === archived.id)?.state).toBe("done");
  });

  it("lays out parent centered over non-overlapping children with valid SVG Bezier paths", () => {
    const root = makeThread("parent");
    const c1 = makeThread("c1", {
      lineage: { parentThreadId: root.id, relationshipToParent: "fork", rootThreadId: root.id },
      createdAt: "2026-12-24T10:01:00.000Z",
    });
    const c2 = makeThread("c2", {
      lineage: { parentThreadId: root.id, relationshipToParent: "fork", rootThreadId: root.id },
      createdAt: "2026-12-24T10:02:00.000Z",
    });
    const c3 = makeThread("c3", {
      lineage: { parentThreadId: root.id, relationshipToParent: "fork", rootThreadId: root.id },
      createdAt: "2026-12-24T10:03:00.000Z",
    });

    const graph = buildThreadTreeGraph([root, c1, c2, c3], DEFAULT_OPTIONS);
    const parentNode = graph.nodes.find((n) => n.thread.id === root.id)!;
    const childNodes = [c1, c2, c3].map((child) =>
      graph.nodes.find((n) => n.thread.id === child.id)!,
    );

    // Parent centered horizontally over its 3 children.
    const childrenCenter = (childNodes[0]!.x + childNodes[2]!.x + THREAD_TREE_LAYOUT.nodeWidth) / 2;
    const parentCenter = parentNode.x + THREAD_TREE_LAYOUT.nodeWidth / 2;
    expect(parentCenter).toBeCloseTo(childrenCenter, 4);

    // Children do not overlap and sit one level below parent.
    for (let i = 0; i < childNodes.length; i += 1) {
      expect(childNodes[i]!.y).toBe(
        parentNode.y + THREAD_TREE_LAYOUT.nodeHeight + THREAD_TREE_LAYOUT.verticalGap,
      );
      if (i > 0) {
        expect(childNodes[i]!.x).toBeGreaterThanOrEqual(
          childNodes[i - 1]!.x + THREAD_TREE_LAYOUT.nodeWidth + THREAD_TREE_LAYOUT.horizontalGap,
        );
      }
    }

    // Smooth SVG cubic Bezier paths for every lineage edge.
    expect(graph.edges).toHaveLength(3);
    for (const edge of graph.edges) {
      expect(edge.path).toMatch(/^M [\d.-]+ [\d.-]+ C /);
    }
    expect(graph.bounds.width).toBeGreaterThan(THREAD_TREE_LAYOUT.nodeWidth * 3);
    expect(graph.bounds.height).toBeGreaterThan(THREAD_TREE_LAYOUT.nodeHeight * 2);
  });

  it("checks forkability from latest stable run accurately", () => {
    expect(
      canForkThreadFromLatestStable(makeThread("ok", { latestRun: { status: "completed" } })),
    ).toBe(true);
    expect(
      canForkThreadFromLatestStable(makeThread("running", { latestRun: { status: "running" } })),
    ).toBe(false);
    expect(canForkThreadFromLatestStable(makeThread("empty", { latestRun: null }))).toBe(false);
    expect(
      canForkThreadFromLatestStable(
        makeThread("archived", { archivedAt: "2026-12-24T09:00:00.000Z" }),
      ),
    ).toBe(false);
  });
});
