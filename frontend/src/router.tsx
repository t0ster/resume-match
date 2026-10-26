import { QueryClient } from "@tanstack/react-query"
import { createRouter as createTanStackRouter } from "@tanstack/react-router"
import { setupRouterSsrQueryIntegration } from "@tanstack/react-router-ssr-query"
import { scheduleTask } from "@effect/atom-react"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import { setupRouterAtomIntegration } from "#vendor/effect-atom-tanstack-react-router/router-atom-integration"
import { routeTree } from "./routeTree.gen"

/**
 * Creates request-local Query and atom caches; their integrations own hydration and providers.
 * The atom registry is disposed with SSR, independently of the shared server todo store.
 */
export function getRouter() {
  const registry = AtomRegistry.make({ scheduleTask })
  // Fresh SSR data is not read again right after hydration.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000 } },
  })

  const router = createTanStackRouter({
    routeTree,
    context: { queryClient, registry },
    scrollRestoration: true,
    defaultPreload: "intent",
    // Query decides whether preloaded data is stale.
    defaultPreloadStaleTime: 0,
  })

  setupRouterSsrQueryIntegration({ router, queryClient })
  setupRouterAtomIntegration({ router, registry })
  router.serverSsrLifecycle = {
    ...router.serverSsrLifecycle,
    onServerSsrAttach: [
      ...(router.serverSsrLifecycle?.onServerSsrAttach ?? []),
      (serverSsr) => serverSsr.onCleanup(() => registry.dispose()),
    ],
  }

  return router
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
