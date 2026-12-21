// Copyright (c) 2026. Licensed under AGPLv3.
// Google Keep–clean seamless sidebar navigation with uniform 16px (12pt) typography.

import React from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Lightbulb, Tag, Archive, Pencil, Trash2, Sparkles } from "lucide-react";
import { t } from "@/i18n";
import { useVaultLocale } from "@/lib/vault-i18n";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface SidebarNavProps {
  uniqueTags: string[];
  tagCounts?: Record<string, number>;
  onClose?: () => void;
  onEditLabels?: () => void;
  onBatchAiTag?: () => void;
  collapsed?: boolean;
}

// Flush-left Google Keep pill shape (`rounded-e-full`) with uniform 48px row height,
// 20px icons, and unified 16px (12pt) text size for sharp Traditional Chinese legibility.
const itemClass =
  "h-12 w-full justify-start gap-0 rounded-none rounded-e-full ps-6 pe-5 text-base font-medium text-foreground select-none whitespace-nowrap overflow-hidden transition-colors hover:bg-muted/70 [&_svg]:size-5 [&_svg]:shrink-0";
const selectedClass =
  "bg-brand-container text-brand-container-foreground hover:bg-brand-container/90";

const SidebarNav: React.FC<SidebarNavProps> = ({ uniqueTags, tagCounts, onClose, onEditLabels, onBatchAiTag, collapsed = false }) => {
  const [searchParams] = useSearchParams();
  const selectedTag = searchParams.get("tag");
  const { tVault } = useVaultLocale();

  const sortedTags = React.useMemo(() => {
    if (!tagCounts) return uniqueTags;
    return [...uniqueTags].sort((a, b) => {
      const diff = (tagCounts[b] ?? 0) - (tagCounts[a] ?? 0);
      return diff !== 0 ? diff : a.localeCompare(b);
    });
  }, [uniqueTags, tagCounts]);

  const handleNavigation = () => {
    if (onClose) {
      onClose();
    }
  };

  const labelClass = cn(
    "ms-5 min-w-0 flex-1 truncate text-start transition-opacity duration-md3-short4",
    collapsed && "opacity-0 group-hover/sidebar:opacity-100",
  );

  const navItem = (to: string, icon: React.ReactNode, label: string, selected: boolean) => (
    <Button
      key={to}
      variant="ghost"
      className={cn(
        itemClass,
        collapsed && "ps-[26px]",
        selected && selectedClass,
      )}
      asChild
      onClick={handleNavigation}
    >
      <Link to={to} draggable={false} title={collapsed ? label : undefined} aria-label={collapsed ? label : undefined}>
        {icon}
        <span className={labelClass}>{label}</span>
      </Link>
    </Button>
  );

  return (
    <nav
      className={cn(
        "flex h-full flex-col gap-0.5 overflow-y-auto overflow-x-hidden py-2 pe-3 [scrollbar-width:thin]",
        collapsed && "pe-0 group-hover/sidebar:pe-3 [scrollbar-width:none] group-hover/sidebar:[scrollbar-width:thin]",
      )}
    >
      {navItem("/", <Lightbulb />, t("Notes"), !selectedTag)}

      {sortedTags.map((tag) => {
        const count = tagCounts?.[tag];
        return (
        <Button
          key={tag}
          variant="ghost"
          className={cn(
            itemClass,
            collapsed && "ps-[26px]",
            selectedTag === tag && selectedClass,
          )}
          asChild
          onClick={handleNavigation}
        >
          <Link to={`/?tag=${encodeURIComponent(tag)}`} draggable={false} title={tag} aria-label={collapsed ? tag : undefined}>
            <Tag />
            <span dir="auto" className={labelClass}>{tag}</span>
            {typeof count === "number" && count > 0 && (
              <span
                className={cn(
                  "ms-2 text-xs tabular-nums text-muted-foreground shrink-0 transition-opacity duration-md3-short4",
                  collapsed && "opacity-0 group-hover/sidebar:opacity-100",
                )}
              >
                {count}
              </span>
            )}
          </Link>
        </Button>
        );
      })}

      {onEditLabels && (
        <Button
          variant="ghost"
          className={cn(itemClass, collapsed && "ps-[26px]")}
          onClick={onEditLabels}
          title={collapsed ? t("Edit labels") : undefined}
          aria-label={collapsed ? t("Edit labels") : undefined}
        >
          <Pencil />
          <span className={labelClass}>{t("Edit labels")}</span>
        </Button>
      )}

      {onBatchAiTag && (
        <Button
          variant="ghost"
          className={cn(itemClass, "text-brand hover:text-brand", collapsed && "ps-[26px]")}
          onClick={() => {
            onBatchAiTag();
            handleNavigation();
          }}
          title={collapsed ? tVault("batchTag.menu") : undefined}
          aria-label={collapsed ? tVault("batchTag.menu") : undefined}
        >
          <Sparkles />
          <span className={labelClass}>{tVault("batchTag.menu")}</span>
        </Button>
      )}

      {navItem("/?tag=archive", <Archive />, t("Archive", { context: "section" }), selectedTag === "archive")}
      {navItem("/?tag=bin", <Trash2 />, t("Bin"), selectedTag === "bin")}
    </nav>
  );
};

export default SidebarNav;
