"use client";

import { useCallback } from "react";
import { useChatStore } from "@/store/useChatStore";
import { DEFAULT_EN_STRINGS } from "@/services/i18nService";

export type TParams = Record<string, string | number>;

/** Index of the brace that closes the one at `open`. */
function matchBrace(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

/** `{count, plural, =0{…} one{…} other{…}}` → the chosen branch (ICU subset). */
function expandPlurals(template: string, params: TParams): string {
  const re = /\{(\w+),\s*plural,/g;
  let out = template;
  let m: RegExpExecArray | null;
  while ((m = re.exec(out))) {
    const start = m.index;
    const end = matchBrace(out, start);
    if (end < 0) break;
    const n = Number(params[m[1]] ?? 0);
    const body = out.slice(start + m[0].length, end);
    const branches: Record<string, string> = {};
    const br = /\s*(=\d+|zero|one|two|few|many|other)\s*\{/g;
    let b: RegExpExecArray | null;
    while ((b = br.exec(body))) {
      const open = b.index + b[0].length - 1;
      const close = matchBrace(body, open);
      if (close < 0) break;
      branches[b[1]] = body.slice(open + 1, close);
      br.lastIndex = close + 1;
    }
    const chosen = branches[`=${n}`] ?? (n === 1 ? branches.one : undefined) ?? branches.other ?? "";
    out = out.slice(0, start) + chosen.replace(/#/g, String(n)) + out.slice(end + 1);
    re.lastIndex = 0;
  }
  return out;
}

/** Fill `{name}` placeholders (and ICU plurals) the way Flutter's gen-l10n does. */
export function formatString(template: string, params?: TParams): string {
  if (!params) return template;
  return expandPlurals(template, params).replace(/\{(\w+)\}/g, (m, k: string) =>
    params[k] !== undefined ? String(params[k]) : m
  );
}

/** Non-hook lookup for services/toasts. */
export function translate(key: string, params?: TParams, fallback?: string): string {
  const bundle = useChatStore.getState().i18nStrings;
  return formatString(bundle[key] ?? DEFAULT_EN_STRINGS[key] ?? fallback ?? key, params);
}

/**
 * `const t = useT(); t("chat_action_reply")` — strings come from `/i18n`
 * (admin panel) with the phone's English bundle as fallback.
 */
export function useT() {
  const bundle = useChatStore((s) => s.i18nStrings);
  return useCallback(
    (key: string, params?: TParams, fallback?: string) =>
      formatString(bundle[key] ?? DEFAULT_EN_STRINGS[key] ?? fallback ?? key, params),
    [bundle]
  );
}
