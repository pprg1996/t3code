/* oxlint-disable t3code/no-untranslated-copy -- custom fork extension stays English to avoid upstream i18n catalog rebase conflicts */
import type { ComponentType } from "react";
import { NetworkIcon } from "lucide-react";

export type CustomUtilityRoute = "/tree";

export interface CustomUtilityNavItem {
  readonly id: string;
  readonly label: string;
  readonly to: CustomUtilityRoute;
  readonly Icon: ComponentType<{ readonly className?: string }>;
}

/**
 * Central registry for custom fork views mounted inside T3 Code's sidebar utility bar.
 * Keeping custom entry points here avoids repeated edits to upstream chrome files.
 */
export const CUSTOM_UTILITY_NAV_ITEMS: ReadonlyArray<CustomUtilityNavItem> = [
  {
    id: "thread-tree",
    label: "Tree",
    to: "/tree",
    Icon: NetworkIcon,
  },
];

export const THREAD_TREE_TAGS = {
  discuss: "tree:discuss",
  build: "tree:build",
  unblocksPrefix: "unblocks:",
} as const;
