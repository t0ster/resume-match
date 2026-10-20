# Frontend

- Use shadcn/ui components for interface controls and presentation.
- `src/components/ui/` holds shadcn/ui and generic, domain-free components only.
- Domain-specific components live with the widget that uses them, e.g. `src/widgets/profile/`; widgets own workflow state.
- Routes in `src/routes/` are the page layer: they load data and render widgets; there is no `pages/` layer.
- Country selection uses a searchable autocomplete.
