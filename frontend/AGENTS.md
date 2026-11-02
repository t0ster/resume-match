# Frontend

- Use shadcn/ui components for interface controls and presentation.
- `src/components/ui/` holds shadcn/ui and generic, domain-free components only.
- Each page lives in `src/pages/<page>/`: a page component composes it and owns page-level state such as selection; the page's UI blocks, state and pure logic stay inside its folder, and imports between them only point down (UI → state → pure logic).
- Routes in `src/routes/` configure the route (loader, headers, head) and render the page component.
