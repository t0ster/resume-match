# Frontend

- Use shadcn/ui components for interface controls and presentation.
- `src/components/ui/` holds shadcn/ui and generic, domain-free components only.
- Each widget in `src/widgets/<widget>/` is one logical UI block (e.g. `resume-list`, `resume-detail`, `add-resume`) that owns its queries and mutations; domain-specific components live with the widget that uses them.
- Shared domain code (server functions, query options, options) lives in `src/features/<domain>/`.
- Routes in `src/routes/` are the page layer: they load data, compose widgets and own page-level state such as selection; there is no `pages/` layer.
- Country selection uses a searchable autocomplete.
