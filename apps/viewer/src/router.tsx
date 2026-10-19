import { createRouter as createTanStackRouter } from "@tanstack/react-router";

import {
  loadCandidateJobs,
  loadJobMatch,
  rerunMatch,
  runClassifiers,
  runMatch,
  setMessageSent,
} from "#/lib/match-store";
import { type ViewerContext, createViewerStore, toView } from "#/lib/viewer-store";

import { routeTree } from "./routeTree.gen";

export function getRouter() {
  // Created per router: one per request on the server, one per browser tab.
  const viewer = createViewerStore({
    navigate: (search) => router.navigate({ to: "/", search }),
    loadCandidateJobs: (data) => loadCandidateJobs({ data }),
    loadJobMatch: (data) => loadJobMatch({ data }),
    setMessageSent: (data) => setMessageSent({ data }),
    runClassifiers: (data) => runClassifiers({ data }),
    runMatch: (data) => runMatch({ data }),
    rerunMatch: (data) => rerunMatch({ data }),
  });

  const router = createTanStackRouter({
    routeTree,
    context: { viewer },
    scrollRestoration: true,
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
    dehydrate: () => ({ viewer: viewer.getSnapshot().context }),
    hydrate: (dehydrated: { viewer: ViewerContext }) =>
      viewer.trigger.hydrated({ context: dehydrated.viewer }),
  });

  // The view mirrors the URL. The server renders once every loader finishes, so it takes the view
  // before loading; the client switches it after loaders pushed the matching data.
  router.subscribe(router.isServer ? "onBeforeLoad" : "onResolved", ({ toLocation }) =>
    viewer.trigger.viewChanged({ view: toView(toLocation.search) }),
  );

  return router;
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
