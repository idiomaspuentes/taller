/**
 * The Worker takes code of the app from `src/` (the words of the notices), and some of it asks Vite whether it runs
 * in development (`import.meta.env?.DEV`). Vite gives `import.meta.env`; the Worker, built by wrangler, does not, so
 * it is undefined there and those checks are skipped. Said here so the Worker's types know it may be there.
 */
interface ImportMeta {
  readonly env?: { readonly DEV?: boolean; readonly [key: string]: unknown };
}
