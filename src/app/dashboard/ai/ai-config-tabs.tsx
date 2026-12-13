"use client";

import type { ReactNode } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";

export type AiTabId = "features" | "connections" | "index" | "insights";

interface AiConfigTabsProps {
  initialTab: AiTabId;
  counts: {
    assignedFeatures: number;
    connections: number;
    openGaps: number;
  };
  featuresPanel: ReactNode;
  connectionsPanel: ReactNode;
  indexPanel: ReactNode;
  insightsPanel: ReactNode;
}

export function AiConfigTabs({
  initialTab,
  counts,
  featuresPanel,
  connectionsPanel,
  indexPanel,
  insightsPanel,
}: AiConfigTabsProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const activeTab: AiTabId =
    rawTab === "features" || rawTab === "connections" || rawTab === "index" || rawTab === "insights"
      ? rawTab
      : initialTab;

  function handleTabChange(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next);
    params.delete("status");
    router.replace(`/dashboard/ai?${params.toString()}`, { scroll: false });
  }

  return (
    <Tabs value={activeTab} onValueChange={handleTabChange} className="space-y-6">
      <TabsList className="grid h-auto w-full grid-cols-2 gap-1 p-1 sm:grid-cols-4">
        <TabsTrigger value="features" className="gap-2 py-2">
          <span>Features</span>
          <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">
            {counts.assignedFeatures}/4
          </Badge>
        </TabsTrigger>
        <TabsTrigger value="connections" className="gap-2 py-2">
          <span>Connections</span>
          <Badge variant="secondary" className="px-1.5 py-0 text-[11px]">
            {counts.connections}
          </Badge>
        </TabsTrigger>
        <TabsTrigger value="index" className="py-2">
          Index &amp; Limits
        </TabsTrigger>
        <TabsTrigger value="insights" className="gap-2 py-2">
          <span>Insights</span>
          {counts.openGaps > 0 && (
            <Badge variant="destructive" className="px-1.5 py-0 text-[11px]">
              {counts.openGaps}
            </Badge>
          )}
        </TabsTrigger>
      </TabsList>

      <TabsContent value="features" className="mt-0 space-y-5">
        {featuresPanel}
      </TabsContent>

      <TabsContent value="connections" className="mt-0 space-y-5">
        {connectionsPanel}
      </TabsContent>

      <TabsContent value="index" className="mt-0 space-y-5">
        {indexPanel}
      </TabsContent>

      <TabsContent value="insights" className="mt-0 space-y-5">
        {insightsPanel}
      </TabsContent>
    </Tabs>
  );
}
