/* oxlint-disable t3code/no-untranslated-copy -- custom fork extension stays English to avoid upstream i18n catalog rebase conflicts */
import {
  AlertCircleIcon,
  ArrowUpRightIcon,
  BotIcon,
  CheckCircle2Icon,
  ClockIcon,
  GitBranchIcon,
  GitForkIcon,
  HammerIcon,
  MessageSquareTextIcon,
  PlusIcon,
} from "lucide-react";

import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "~/components/ui/menu";
import { cn } from "~/lib/utils";
import { textDirection } from "~/textDirection";
import {
  canForkThreadFromLatestStable,
  type ThreadTreeMode,
  type ThreadTreeNodeModel,
  type ThreadTreeVisualState,
} from "./threadTree.logic";

export type ThreadTreeForkMode = "discuss" | "build";

interface ThreadTreeNodeProps {
  readonly node: ThreadTreeNodeModel;
  readonly environmentLabel: string | null;
  readonly projectName: string | null;
  readonly busy: boolean;
  readonly onOpenThread: (node: ThreadTreeNodeModel) => void;
  readonly onForkThread: (node: ThreadTreeNodeModel, mode: ThreadTreeForkMode) => void;
}

const STATE_BORDER_CLASS: Record<ThreadTreeVisualState, string> = {
  needs_you: "border-warning/60 hover:border-warning",
  building: "border-info/60 hover:border-info",
  waiting: "border-border hover:border-foreground/35",
  done: "border-success/45 hover:border-success/70",
  idle: "border-border hover:border-foreground/35",
};

const STATE_ACCENT_BAR_CLASS: Record<ThreadTreeVisualState, string> = {
  needs_you: "bg-warning",
  building: "bg-info",
  waiting: "bg-muted-foreground/45",
  done: "bg-success",
  idle: "bg-border",
};

function modeLabel(mode: ThreadTreeMode): string | null {
  switch (mode) {
    case "discuss":
      return "Discuss";
    case "build":
      return "Build";
    case "subagent":
      return "Subagent";
    case "fork":
      return "Fork";
    case null:
      return null;
  }
}

function ModeIcon({ mode }: { readonly mode: ThreadTreeMode }) {
  switch (mode) {
    case "discuss":
      return <MessageSquareTextIcon className="size-3" />;
    case "build":
      return <HammerIcon className="size-3" />;
    case "subagent":
      return <BotIcon className="size-3" />;
    case "fork":
      return <GitForkIcon className="size-3" />;
    case null:
      return null;
  }
}

function StatusBadge({ node }: { readonly node: ThreadTreeNodeModel }) {
  switch (node.state) {
    case "needs_you":
      return (
        <Badge size="sm" variant="warning">
          <AlertCircleIcon className="size-3" />
          <span>Needs you</span>
        </Badge>
      );
    case "building":
      return (
        <Badge size="sm" variant="info">
          <span
            aria-hidden="true"
            className="size-1.5 rounded-full bg-info motion-safe:animate-pulse"
          />
          <span>Building</span>
        </Badge>
      );
    case "waiting": {
      const label = node.waitingProgress
        ? `Waiting ${node.waitingProgress.settled}/${node.waitingProgress.total}`
        : "Waiting";
      return (
        <Badge size="sm" variant="secondary">
          <ClockIcon className="size-3" />
          <span>{label}</span>
        </Badge>
      );
    }
    case "done":
      return (
        <Badge size="sm" variant="success">
          <CheckCircle2Icon className="size-3" />
          <span>{node.isArchived ? "Archived" : "Done"}</span>
        </Badge>
      );
    case "idle":
      return (
        <Badge size="sm" variant="outline">
          <span>Idle</span>
        </Badge>
      );
  }
}

export function ThreadTreeNode({
  node,
  environmentLabel,
  projectName,
  busy,
  onOpenThread,
  onForkThread,
}: ThreadTreeNodeProps) {
  const modeText = modeLabel(node.mode);
  const forkable = canForkThreadFromLatestStable(node.thread);
  const subtitleParts: string[] = [];
  if (projectName) subtitleParts.push(projectName);
  if (environmentLabel) subtitleParts.push(environmentLabel);

  return (
    <article
      data-thread-tree-node={node.key}
      style={{
        left: `${node.x}px`,
        top: `${node.y}px`,
        width: `${node.width}px`,
        height: `${node.height}px`,
      }}
      className={cn(
        "group absolute flex flex-col justify-between overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm transition-[border-color,box-shadow,opacity] duration-150 hover:shadow-md",
        STATE_BORDER_CLASS[node.state],
        !node.matchesFilter && "opacity-45 hover:opacity-80",
        node.state === "done" && node.matchesFilter && "opacity-85 hover:opacity-100",
      )}
    >
      <div
        aria-hidden="true"
        className={cn("absolute inset-y-0 left-0 w-1", STATE_ACCENT_BAR_CLASS[node.state])}
      />
      <div
        role="button"
        tabIndex={0}
        onClick={() => onOpenThread(node)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            onOpenThread(node);
          }
        }}
        className="flex min-h-0 flex-1 cursor-pointer flex-col justify-between py-2.5 pr-2.5 pl-3.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
            <StatusBadge node={node} />
            {modeText ? (
              <Badge size="sm" variant="secondary">
                <ModeIcon mode={node.mode} />
                <span>{modeText}</span>
              </Badge>
            ) : null}
          </div>
          <div
            onClick={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            className="shrink-0"
          >
            <Menu>
              <MenuTrigger
                render={
                  <Button
                    aria-label={`Actions for ${node.thread.title}`}
                    disabled={busy}
                    size="icon-xs"
                    variant="ghost"
                  />
                }
              >
                <PlusIcon className="size-3.5" />
              </MenuTrigger>
              <MenuPopup align="end" side="bottom">
                <MenuItem
                  disabled={!forkable || busy}
                  onClick={() => onForkThread(node, "discuss")}
                >
                  <MessageSquareTextIcon />
                  <MenuItemLabel>
                    {forkable ? "+ Discuss (plan fork)" : "+ Discuss (needs completed run)"}
                  </MenuItemLabel>
                </MenuItem>
                <MenuItem disabled={!forkable || busy} onClick={() => onForkThread(node, "build")}>
                  <HammerIcon />
                  <MenuItemLabel>
                    {forkable ? "+ Build (fork)" : "+ Build (needs completed run)"}
                  </MenuItemLabel>
                </MenuItem>
                <MenuSeparator />
                <MenuItem onClick={() => onOpenThread(node)}>
                  <ArrowUpRightIcon />
                  <MenuItemLabel>Open thread</MenuItemLabel>
                </MenuItem>
              </MenuPopup>
            </Menu>
          </div>
        </div>

        <h3
          dir={textDirection(node.thread.title)}
          className="line-clamp-2 text-xs font-medium leading-snug text-foreground"
        >
          {node.thread.title}
        </h3>

        <div className="flex items-center justify-between gap-2 text-2xs text-muted-foreground">
          <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
            {node.thread.branch ? (
              <span
                dir="ltr"
                className="inline-flex min-w-0 items-center gap-1 truncate font-mono text-3xs"
              >
                <GitBranchIcon className="size-3 shrink-0 opacity-70" />
                <span className="truncate">{node.thread.branch}</span>
              </span>
            ) : null}
            {subtitleParts.length > 0 ? (
              <span className="truncate text-3xs opacity-80">
                {node.thread.branch ? "· " : ""}
                {subtitleParts.join(" · ")}
              </span>
            ) : null}
          </div>
          {node.unblocksCount > 0 ? (
            <Badge size="sm" variant="warning">
              <span>{`unblocks ${node.unblocksCount}`}</span>
            </Badge>
          ) : null}
        </div>
      </div>
    </article>
  );
}
