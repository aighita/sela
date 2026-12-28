"use client";

import { useEffect, useState } from "react";

export function useAnalyzerHealth(capability: "embeddings" | "melody" = "embeddings") {
  const [health, setHealth] = useState<{ capability: string; status: "online" | "offline" } | null>(null);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    let request: AbortController;
    const check = async () => {
      request = new AbortController();
      try {
        const response = await fetch(`/api/analyzer/health?capability=${capability}`, { cache: "no-store", signal: request.signal });
        const health = await response.json();
        if (active) setHealth({ capability, status: response.ok && health.available === true ? "online" : "offline" });
      } catch { if (active) setHealth({ capability, status: "offline" }); }
      if (active) timer = setTimeout(check, 15000);
    };
    void check();
    return () => { active = false; clearTimeout(timer); request?.abort(); };
  }, [capability]);
  return health?.capability === capability ? health.status : "checking";
}
