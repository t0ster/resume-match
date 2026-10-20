# Frontend

- Use shadcn/ui components for interface controls and presentation.
- `src/components/ui/` holds shadcn/ui and generic, domain-free components only.
- Each page lives in `src/pages/<page>/`: `<page>-page.tsx` composes it and owns page-level state such as selection; the page's UI blocks (owning their queries and mutations), state and model code stay inside its folder.
- Shared domain code (server functions, query options, options) lives in `src/features/<domain>/`.
- Routes in `src/routes/` configure the route (loader, headers, head) and render the page component.
- Country selection uses a searchable autocomplete.
