"use client";

/*
 * Updates and Calls tabs. Each mirrors its phone screen:
 *   StatusPanel → features/status/screen/updates_screen.dart (+ viewer / composers in components/status)
 *   CallsPanel  → features/calls/screen/calls_screen.dart (+ new-call picker in components/calls)
 */
import { UpdatesPanel } from "@/components/status/UpdatesPanel";
import { CallsPanel as CallsTab } from "@/components/calls/CallsPanel";

export function StatusPanel() {
  return <UpdatesPanel />;
}

export function CallsPanel() {
  return <CallsTab />;
}
