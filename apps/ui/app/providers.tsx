"use client";

import { MastraReactProvider } from "@mastra/react";
import { TooltipProvider } from "@/components/ui/tooltip";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MastraReactProvider
      baseUrl={process.env.NEXT_PUBLIC_MASTRA_BASE_URL || "http://localhost:4111"}
      credentials="omit"
    >
      <TooltipProvider>{children}</TooltipProvider>
    </MastraReactProvider>
  );
}
