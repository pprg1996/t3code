import { createFileRoute } from "@tanstack/react-router";

import { ThreadTreePage } from "../custom/thread-tree/ThreadTreePage";

export const Route = createFileRoute("/_chat/tree")({
  component: ThreadTreePage,
});
