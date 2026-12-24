/* oxlint-disable t3code/no-untranslated-copy -- custom fork extension stays English to avoid upstream i18n catalog rebase conflicts */
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { presentThreadShell } from "@t3tools/client-runtime/state/shell";
import { CommandId } from "@t3tools/contracts/baseSchemas";
import { useNavigate } from "@tanstack/react-router";
import { useMessages } from "gt-react";
import { Maximize2Icon, MinusIcon, NetworkIcon, PlusIcon, RotateCcwIcon } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";

import { getAppModalReturnThreadTarget } from "~/components/sidebar/mainAppLocation";
import { Button } from "~/components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { SidebarInset } from "~/components/ui/sidebar";
import { Switch } from "~/components/ui/switch";
import { toastManager } from "~/components/ui/toast";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbText,
} from "~/components/WorkspaceBreadcrumb";
import { WorkspacePageHeader } from "~/components/WorkspacePageHeader";
import { isElectron } from "~/env";
import { useArchivedThreadSnapshots } from "~/lib/archivedThreadsState";
import { cn, newThreadId, randomUUID } from "~/lib/utils";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import {
  readThreadShell,
  useProjects,
  useQuietThreadShells,
  waitForThreadShell,
} from "~/state/entities";
import { useConnectedEnvironmentIds, useEnvironments } from "~/state/environments";
import { orchestrationEnvironment } from "~/state/orchestration";
import { threadEnvironment } from "~/state/threads";
import { useOrchestrationCommand } from "~/state/use-orchestration-command";
import { buildThreadRouteParams } from "~/threadRoutes";
import { THREAD_TREE_TAGS } from "../registry";
import { ThreadTreeNode, type ThreadTreeForkMode } from "./ThreadTreeNode";
import {
  buildThreadTreeGraph,
  threadTreeNodeKey,
  threadTreeProjectKey,
  type ThreadTreeFilter,
  type ThreadTreeNodeModel,
  type ThreadTreeSourceThread,
} from "./threadTree.logic";

const MIN_SCALE = 0.25;
const MAX_SCALE = 2;
const ZOOM_STEP = 1.2;

interface ViewportTransform {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

const DEFAULT_VIEWPORT: ViewportTransform = { x: 0, y: 0, scale: 1 };

function clampScale(scale: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

function resolveInitialProjectKey(): string {
  const returnTarget = getAppModalReturnThreadTarget();
  if (returnTarget?.kind === "server") {
    const shell = readThreadShell(returnTarget.threadRef);
    if (shell) {
      return threadTreeProjectKey(shell.environmentId, shell.projectId);
    }
  }
  return "all";
}

function computeFitViewport(
  viewportWidth: number,
  viewportHeight: number,
  contentWidth: number,
  contentHeight: number,
): ViewportTransform {
  if (viewportWidth <= 0 || viewportHeight <= 0 || contentWidth <= 0 || contentHeight <= 0) {
    return DEFAULT_VIEWPORT;
  }
  const margin = 32;
  const availableWidth = Math.max(120, viewportWidth - margin * 2);
  const availableHeight = Math.max(120, viewportHeight - margin * 2);
  const scale = clampScale(
    Math.min(1, availableWidth / contentWidth, availableHeight / contentHeight),
  );
  const x = (viewportWidth - contentWidth * scale) / 2;
  const y = Math.max(margin, (viewportHeight - contentHeight * scale) / 2);
  return { x, y, scale };
}

export function ThreadTreePage() {
  const navigate = useNavigate();
  const messages = useMessages();
  const projects = useProjects();
  const liveShells = useQuietThreadShells();
  const connectedEnvironmentIds = useConnectedEnvironmentIds();
  const { environments } = useEnvironments();

  const [projectKey, setProjectKey] = useState<string>(resolveInitialProjectKey);
  const [showSettled, setShowSettled] = useState(true);
  const [showArchived, setShowArchived] = useState(false);
  const [showSubagents, setShowSubagents] = useState(true);
  const [filter, setFilter] = useState<ThreadTreeFilter>("all");
  const [busyNodeKey, setBusyNodeKey] = useState<string | null>(null);
  const [viewport, setViewport] = useState<ViewportTransform>(DEFAULT_VIEWPORT);
  const [isPanning, setIsPanning] = useState(false);

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    readonly pointerId: number;
    readonly startX: number;
    readonly startY: number;
    readonly originX: number;
    readonly originY: number;
    moved: boolean;
  } | null>(null);
  const didInitialFitRef = useRef(false);

  const archived = useArchivedThreadSnapshots(showArchived ? connectedEnvironmentIds : []);
  const dispatchCommand = useOrchestrationCommand(orchestrationEnvironment.v2.dispatchCommand, {
    reportFailure: false,
  });
  const setInteractionMode = useOrchestrationCommand(threadEnvironment.setInteractionMode, {
    reportFailure: false,
  });

  // Merge live and archived thread shells (deduplicated by scoped thread key).
  const mergedThreads: ThreadTreeSourceThread[] = [...liveShells];
  if (showArchived) {
    const seenKeys = new Set(
      liveShells.map((thread) => threadTreeNodeKey(thread.environmentId, thread.id)),
    );
    for (const entry of archived.snapshots) {
      for (const rawThread of entry.snapshot.threads) {
        const thread = presentThreadShell(entry.environmentId, rawThread);
        const key = threadTreeNodeKey(thread.environmentId, thread.id);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        mergedThreads.push(thread);
      }
    }
  }

  const environmentLabels = new Map(
    environments.map((environment) => [environment.environmentId, environment.label]),
  );
  const showEnvironmentLabel = environments.length > 1;

  const projectOptions = projects
    .map((project) => {
      const key = threadTreeProjectKey(project.environmentId, project.id);
      const envLabel = showEnvironmentLabel ? environmentLabels.get(project.environmentId) : null;
      const label = envLabel ? `${project.title} (${envLabel})` : project.title;
      return { key, title: project.title, label };
    })
    .sort((a, b) => a.label.localeCompare(b.label));

  const projectNameByKey = new Map(projectOptions.map((project) => [project.key, project.title]));
  const effectiveProjectKey =
    projectKey === "all" || projectOptions.some((project) => project.key === projectKey)
      ? projectKey
      : "all";
  const selectedProjectLabel =
    effectiveProjectKey === "all"
      ? "All projects"
      : (projectOptions.find((project) => project.key === effectiveProjectKey)?.label ??
        "All projects");

  const graph = buildThreadTreeGraph(mergedThreads, {
    projectKey: effectiveProjectKey,
    showSettled,
    showArchived,
    showSubagents,
    filter,
  });

  const fitToView = () => {
    const container = canvasRef.current;
    if (!container || graph.nodes.length === 0) {
      setViewport(DEFAULT_VIEWPORT);
      return;
    }
    setViewport(
      computeFitViewport(
        container.clientWidth,
        container.clientHeight,
        graph.bounds.width,
        graph.bounds.height,
      ),
    );
  };

  // Auto-fit once when the first graph becomes measurable on mount.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures canvas DOM size on first populated render to center the tree
  useEffect(() => {
    if (didInitialFitRef.current) return;
    const container = canvasRef.current;
    if (!container || graph.nodes.length === 0) return;
    didInitialFitRef.current = true;
    setViewport(
      computeFitViewport(
        container.clientWidth,
        container.clientHeight,
        graph.bounds.width,
        graph.bounds.height,
      ),
    );
  }, [graph.bounds.height, graph.bounds.width, graph.nodes.length]);

  const zoomAroundCenter = (factor: number) => {
    const container = canvasRef.current;
    const centerX = container ? container.clientWidth / 2 : 0;
    const centerY = container ? container.clientHeight / 2 : 0;
    setViewport((current) => {
      const nextScale = clampScale(current.scale * factor);
      const ratio = nextScale / current.scale;
      return {
        scale: nextScale,
        x: centerX - (centerX - current.x) * ratio,
        y: centerY - (centerY - current.y) * ratio,
      };
    });
  };

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    const container = canvasRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const cursorX = event.clientX - rect.left;
    const cursorY = event.clientY - rect.top;
    const zoomFactor = event.deltaY < 0 ? 1.1 : 1 / 1.1;
    setViewport((current) => {
      const nextScale = clampScale(current.scale * zoomFactor);
      const ratio = nextScale / current.scale;
      return {
        scale: nextScale,
        x: cursorX - (cursorX - current.x) * ratio,
        y: cursorY - (cursorY - current.y) * ratio,
      };
    });
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement | null;
    if (target?.closest("[data-thread-tree-node]") || target?.closest("[data-tree-controls]")) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragStateRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: viewport.x,
      originY: viewport.y,
      moved: false,
    };
    setIsPanning(true);
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      drag.moved = true;
    }
    setViewport((current) => ({
      ...current,
      x: drag.originX + dx,
      y: drag.originY + dy,
    }));
  };

  const endPan = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    dragStateRef.current = null;
    setIsPanning(false);
  };

  const handleOpenThread = (node: ThreadTreeNodeModel) => {
    const ref = scopeThreadRef(node.thread.environmentId, node.thread.id);
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(ref),
    });
  };

  const handleForkThread = async (node: ThreadTreeNodeModel, mode: ThreadTreeForkMode) => {
    if (busyNodeKey !== null) return;
    setBusyNodeKey(node.key);
    const environmentId = node.thread.environmentId;
    const targetThreadId = newThreadId();
    const targetRef = scopeThreadRef(environmentId, targetThreadId);
    const suffix = mode === "discuss" ? "Discuss" : "Build";
    const forkResult = await dispatchCommand({
      environmentId,
      input: {
        type: "thread.fork",
        commandId: CommandId.make(randomUUID()),
        createdBy: "user",
        creationSource: "web",
        sourceThreadId: node.thread.id,
        targetThreadId,
        sourcePoint: { type: "latest_stable" },
        title: `${node.thread.title} (${suffix})`,
      },
    });
    if (forkResult._tag === "Failure") {
      setBusyNodeKey(null);
      if (!isAtomCommandInterrupted(forkResult)) {
        const error = squashAtomCommandFailure(forkResult);
        toastManager.add({
          type: "error",
          title: `Could not create ${suffix} fork`,
          description:
            thrownErrorMessage(error, messages) ??
            "The source thread needs at least one completed run before forking.",
        });
      }
      return;
    }

    const ready = await waitForThreadShell(targetRef);
    if (!ready) {
      setBusyNodeKey(null);
      toastManager.add({
        type: "warning",
        title: `${suffix} fork created`,
        description: "The new thread did not sync in time. Open it from the sidebar.",
      });
      return;
    }

    const interactionMode = mode === "discuss" ? "plan" : "default";
    const tagValue = mode === "discuss" ? THREAD_TREE_TAGS.discuss : THREAD_TREE_TAGS.build;

    await Promise.all([
      setInteractionMode({
        environmentId,
        input: {
          threadId: targetThreadId,
          interactionMode,
        },
      }),
      dispatchCommand({
        environmentId,
        input: {
          type: "thread.tag.set",
          commandId: CommandId.make(randomUUID()),
          threadId: targetThreadId,
          tag: tagValue,
          tagged: true,
        },
      }),
    ]);

    setBusyNodeKey(null);
    await navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(targetRef),
    });
  };

  const gridSpacing = Math.max(12, 24 * viewport.scale);

  return (
    <SidebarInset
      {...workspaceAreaProps("chat", 1)}
      className="h-dvh min-h-0 overflow-hidden overscroll-y-none"
    >
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <WorkspacePageHeader
          electron={isElectron}
          className="justify-between gap-2 border-b border-border/70"
        >
          <div className="flex min-w-0 items-center gap-3">
            <WorkspaceBreadcrumb ariaLabel="Thread tree">
              <WorkspaceBreadcrumbItem current>
                <NetworkIcon className="mr-1.5 size-4 shrink-0 text-muted-foreground" />
                <WorkspaceBreadcrumbText>Thread Tree</WorkspaceBreadcrumbText>
              </WorkspaceBreadcrumbItem>
            </WorkspaceBreadcrumb>

            <div className="[-webkit-app-region:no-drag]">
              <Select
                value={effectiveProjectKey}
                onValueChange={(value) => {
                  if (value !== null) {
                    setProjectKey(value);
                    didInitialFitRef.current = false;
                  }
                }}
              >
                <SelectTrigger size="sm" className="w-auto max-w-60" aria-label="Project scope">
                  <SelectValue>{selectedProjectLabel}</SelectValue>
                </SelectTrigger>
                <SelectPopup>
                  <SelectItem value="all">All projects</SelectItem>
                  {projectOptions.map((project) => (
                    <SelectItem key={project.key} value={project.key}>
                      {project.label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 [-webkit-app-region:no-drag]">
            <ToggleGroup
              aria-label="Filter threads by status"
              size="sm"
              value={[filter]}
              onValueChange={(next) => {
                const candidate = next[0];
                if (
                  candidate === "all" ||
                  candidate === "needs_you" ||
                  candidate === "building" ||
                  candidate === "waiting"
                ) {
                  setFilter(candidate);
                }
              }}
            >
              <Toggle value="all">{`All (${graph.counts.all})`}</Toggle>
              <Toggle value="needs_you">{`Needs you (${graph.counts.needs_you})`}</Toggle>
              <Toggle value="building">{`Building (${graph.counts.building})`}</Toggle>
              <Toggle value="waiting">{`Waiting (${graph.counts.waiting})`}</Toggle>
            </ToggleGroup>
          </div>
        </WorkspacePageHeader>

        <div
          ref={canvasRef}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endPan}
          onPointerCancel={endPan}
          onDoubleClick={(event) => {
            const target = event.target as HTMLElement | null;
            if (!target?.closest("[data-thread-tree-node]")) {
              fitToView();
            }
          }}
          style={{
            backgroundImage:
              "radial-gradient(circle, color-mix(in srgb, var(--border) 75%, transparent) 1px, transparent 1px)",
            backgroundSize: `${gridSpacing}px ${gridSpacing}px`,
            backgroundPosition: `${viewport.x}px ${viewport.y}px`,
          }}
          className={cn(
            "relative min-h-0 flex-1 overflow-hidden select-none bg-background",
            isPanning ? "cursor-grabbing" : "cursor-grab",
          )}
        >
          {graph.nodes.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
              <NetworkIcon className="size-8 text-muted-foreground/60" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">No threads to display</p>
                <p className="max-w-sm text-xs text-muted-foreground">
                  {filter !== "all"
                    ? "No threads match this status filter in the selected scope."
                    : showArchived && archived.isLoading
                      ? "Loading archived threads…"
                      : "Fork a thread or run a subagent to see its lineage tree here."}
                </p>
              </div>
              {filter !== "all" || effectiveProjectKey !== "all" ? (
                <div data-tree-controls className="flex items-center gap-2 pt-1">
                  {filter !== "all" ? (
                    <Button size="sm" variant="outline" onClick={() => setFilter("all")}>
                      Clear filter
                    </Button>
                  ) : null}
                  {effectiveProjectKey !== "all" ? (
                    <Button size="sm" variant="outline" onClick={() => setProjectKey("all")}>
                      Show all projects
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : (
            <div
              style={{
                width: `${graph.bounds.width}px`,
                height: `${graph.bounds.height}px`,
                transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
                transformOrigin: "0 0",
              }}
              className="relative"
            >
              <svg
                aria-hidden="true"
                width={graph.bounds.width}
                height={graph.bounds.height}
                className="pointer-events-none absolute inset-0 overflow-visible"
              >
                {graph.edges.map((edge) => (
                  <path
                    key={edge.id}
                    d={edge.path}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={edge.kind === "unblocks" ? 1.75 : 1.5}
                    strokeDasharray={edge.isBlocking ? "6 4" : undefined}
                    className={cn(
                      edge.dimmed
                        ? "text-border/45"
                        : edge.isBlocking
                          ? "text-warning/75"
                          : "text-muted-foreground/45",
                    )}
                  />
                ))}
              </svg>

              {graph.nodes.map((node) => {
                const nodeProjectKey = threadTreeProjectKey(
                  node.thread.environmentId,
                  node.thread.projectId,
                );
                return (
                  <ThreadTreeNode
                    key={node.key}
                    node={node}
                    environmentLabel={
                      showEnvironmentLabel
                        ? (environmentLabels.get(node.thread.environmentId) ?? null)
                        : null
                    }
                    projectName={
                      effectiveProjectKey === "all"
                        ? (projectNameByKey.get(nodeProjectKey) ?? null)
                        : null
                    }
                    busy={busyNodeKey === node.key}
                    onOpenThread={handleOpenThread}
                    onForkThread={(target, mode) => {
                      void handleForkThread(target, mode);
                    }}
                  />
                );
              })}
            </div>
          )}

          <div
            data-tree-controls
            className="absolute bottom-4 left-4 z-10 flex flex-wrap items-center gap-3 rounded-lg border border-border/80 bg-popover/90 px-3 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur-sm"
          >
            <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
              <Switch
                checked={showSettled}
                onCheckedChange={setShowSettled}
                size="sm"
                aria-label="Show settled threads"
              />
              <span>Settled</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
              <Switch
                checked={showArchived}
                onCheckedChange={setShowArchived}
                size="sm"
                aria-label="Show archived threads"
              />
              <span>Archived</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
              <Switch
                checked={showSubagents}
                onCheckedChange={setShowSubagents}
                size="sm"
                aria-label="Show subagents"
              />
              <span>Subagents</span>
            </label>
          </div>

          <div
            data-tree-controls
            className="absolute right-4 bottom-4 z-10 flex items-center gap-1 rounded-lg border border-border/80 bg-popover/90 p-1 shadow-sm backdrop-blur-sm"
          >
            <Button
              aria-label="Zoom out"
              size="icon-xs"
              variant="ghost"
              onClick={() => zoomAroundCenter(1 / ZOOM_STEP)}
            >
              <MinusIcon className="size-3.5" />
            </Button>
            <span className="min-w-11 text-center font-mono text-2xs text-muted-foreground">
              {`${Math.round(viewport.scale * 100)}%`}
            </span>
            <Button
              aria-label="Zoom in"
              size="icon-xs"
              variant="ghost"
              onClick={() => zoomAroundCenter(ZOOM_STEP)}
            >
              <PlusIcon className="size-3.5" />
            </Button>
            <Button aria-label="Fit to view" size="xs" variant="ghost" onClick={fitToView}>
              <Maximize2Icon className="size-3.5" />
              <span>Fit</span>
            </Button>
            <Button
              aria-label="Reset zoom"
              size="icon-xs"
              variant="ghost"
              onClick={() => setViewport(DEFAULT_VIEWPORT)}
            >
              <RotateCcwIcon className="size-3.5" />
            </Button>
          </div>
        </div>
      </div>
    </SidebarInset>
  );
}
