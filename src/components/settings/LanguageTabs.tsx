"use client";

import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { languageTabOf } from "./languages";

/** Indian | International segmented tabs matching app's shared/widgets/language_tabs.dart. */
export function LanguageTabs({
  codes,
  selected,
  onChange,
  className,
}: {
  codes: string[];
  selected: 0 | 1;
  onChange: (tab: 0 | 1) => void;
  className?: string;
}) {
  const t = useT();
  const indianCount = codes.filter((c) => languageTabOf(c) === 0).length;
  const intlCount = codes.length - indianCount;
  const tabs: Array<{ id: 0 | 1; label: string }> = [
    { id: 0, label: `${t("language_tab_indian", undefined, "Indian")} ${indianCount}` },
    { id: 1, label: `${t("language_tab_international", undefined, "International")} ${intlCount}` },
  ];

  return (
    <div
      role="tablist"
      className={cn(
        "flex items-center rounded-[22px] bg-[var(--bg-secondary)] p-[3px]",
        className
      )}
    >
      {tabs.map((tab) => {
        const active = selected === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={cn(
              "indoo-pressable flex min-h-[38px] flex-1 items-center justify-center rounded-[19px] px-3 text-[14.5px] font-semibold transition-all duration-150",
              active
                ? "bg-[var(--primary)] text-[var(--on-primary)] shadow-xs"
                : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            )}
          >
            <span className="truncate">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}
