import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // 6 Dec 2026 (a beta tester: "clicking around in general hurts"): every page asked again for everything it shows
  // each time it opened, and every return to the tab asked again for everything on screen. A read is now fresh for
  // 30 seconds, the tab's focus asks nothing, and a failed read is tried once more (not three times) before saying
  // so. A save still asks again for what it changed (each one invalidates its own reads); a live view keeps its own
  // refetchInterval.
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
    },
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    // A page's code (and its route's own data) starts loading when the pointer rests on its link (6 Dec 2026, speed).
    defaultPreload: "intent",
  });

  return router;
};
