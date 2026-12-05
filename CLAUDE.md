# Orchidex

Orchidex is a web app for exploring orchid species and hybrids. Users can visualize complex ancestries, search hybrid registrations, and learn about the people and organizations who grow and discover orchids. Data comes from the Royal Horticultural Society (RHS) orchid registry and Kew's World Checklist of Vascular Plants (WCVP).

## Tech Stack

- **Framework**: Next.js 16 (App Router, React 19, Server Components)
- **Language**: TypeScript (strict null checks, but `strict: false` overall)
- **Database**: PostgreSQL via Supabase, queried directly with `pg` (no ORM)
- **Auth**: Supabase Auth (OTP-based email login)
- **Styling**: Tailwind CSS v4 + SCSS modules for component-level styles
- **UI Components**: shadcn/ui (new-york style, Radix primitives, Lucide icons)
- **Data Fetching**: SWR for client-side, direct SQL for server-side
- **Visualization**: Vega-Lite, Cytoscape (network graphs)
- **Deployment**: Vercel

## Commands

- `npm run dev` — start dev server
- `npm run build` — production build
- `npm run start` — start production server

No test runner or linter is configured.

## Project Structure

```
app/                          # Next.js App Router
  (default)/                  # Layout group with header/search
    (authenticated)/          # Protected routes (account, lists)
    [genus]/                  # Dynamic genus detail pages
    learn/                    # Educational tools (hybridize, parentage, etc.)
    registrant/[r]/           # Individual registrant pages
    recent/                   # Recently registered hybrids
  (noSearch)/                 # Layout group without search bar
    (index)/                  # Home page
    search/                   # Search interfaces
  api/                        # REST API routes (GET-only, direct SQL)
    mcp/                      # MCP server endpoint (POST /api/mcp)
components/                   # React components
  grex/                       # Hybrid display (card, name, parentage, etc.)
  search/                     # Search UI (autocomplete)
  viz/                        # Visualizations (ancestry, parentage treemap)
  vega-lite/                  # Vega-Lite chart wrappers
  components/ui/              # shadcn/ui primitives
lib/
  fetchers/                   # Server-side data fetching functions
  mcp/                        # MCP server: protocol, tool framework, tools/
  queries/                    # Parameterized SQL (search, grex, lineage, genera, people, registry)
  hooks/                      # Client-side SWR hooks (useGrex, useProgeny, etc.)
  storage/                    # DB connection pool and query execution
  supabase/                   # Supabase client/server setup
  serverActions/              # Next.js Server Actions (auth, lists)
  types.ts                    # Core types (Grex, Stat)
  constants.ts                # App constants
```

## Path Aliases

- `@/components/*` → `components/components/*` (shadcn components)
- `components/*` → `components/*`
- `lib/*` → `lib/*`

## Key Patterns

- **Server Components by default**; use `'use client'` only when needed
- **`'use server'`** for Server Actions in `lib/serverActions/`
- **Direct SQL queries** via `pg` pool — no ORM, no query builder
- **SWR hooks** (`useGrex`, `useDate`, `useProgeny`, etc.) wrap client-side fetches to `/api/` routes
- **SCSS modules** (`*.module.scss`) for component-scoped styles alongside Tailwind utilities
- **Dynamic route params** are typed as Promises in Next.js 15+ (e.g., `params: Promise<{ genus: string }>`)
- **Next.js docs** for the installed version ship in `node_modules/next/dist/docs/`; check them before relying on remembered Next.js APIs, since Next 16 changed several

## Sitemaps

`app/sitemap.ts` lists the site's public pages for search engines, in the files `lib/sitemap.ts` names (`pages`, `genera`, `people`, `grex-0` to `grex-9`). `/sitemap_index.xml` lists them, and `robots.txt` points there.

**When a public route is added, removed, renamed or changes its URL shape, update the sitemaps in the same change:**
- A static page: add it to `PAGES` in `app/sitemap.ts`, or remove it.
- Orchid, registrant, genus or parentage URLs: the sitemaps build them with `makeHrefGrex`, `makeHrefPeople` and the genus paths in `app/sitemap.ts`. A new URL shape must go through those, or the sitemaps list URLs that redirect or 404.
- A new kind of page with one URL per row (e.g. one per node or per person): give it a file in `SITEMAP_IDS` and a case in `app/sitemap.ts`.
- Pages behind login, API routes and search results stay out.

Next writes URLs into `<loc>` unescaped, so percent-encode each path segment.

## MCP Server

`/api/mcp` is a stateless Model Context Protocol server (Streamable HTTP, JSON responses, no SDK dependency). `app/api/mcp/route.ts` is the transport; `lib/mcp/server.ts` handles JSON-RPC and lists the tools; each file in `lib/mcp/tools/` defines a domain's tools with `defineTool` (JSON Schema input, validated before the handler runs). Tools are read-only, take orchids as an id or a "Genus epithet" name (`lib/mcp/resolve.ts`), and return shapes from `lib/mcp/format.ts` with links back to the site. Throw `ToolError` for messages the model should see. Every result starts with an `attribution` block (`lib/mcp/attribution.ts`): Orchidex is the credited source, and underneath it the publishers the result actually used (RHS, WCVP). Records cite themselves through `toOrchid`/`toSummary`; a tool that returns only counts must call `ctx.cite(...)` itself. SQL lives in `lib/queries/` and always uses `$n` parameters.

## Database

The app reads the `core` schema:
- `core.node`: one row per orchid. WCVP taxa have ids like `K36003`, RHS registrations numeric ids like `902754`. WCVP decides species, RHS decides hybrids.
- `core.edge`: resolved parent links (`child_id`, `parent_id`, `role` seed/pollen).
- `core.names`: every name either source uses, with the node it means. Old RHS species ids resolve through it, and grex pages redirect them to the K node.
- `core.search(q)`, `core.progeny(id, generations)`, `core.ancestry(id)`.

`lib/queries/core.ts` maps a node to the `Grex` type (`GREX_COLUMNS`, `GREX_JOINS`) and defines a registration (`IS_REGISTRATION`), which every registration count and chart uses.

Search must be a one-off query with the text as a parameter (which `pg` does by default), so the planner can see it, and runs with `SET LOCAL work_mem = '8MB'` (`queryWithSettings`).

Connection uses `SB_PG_POOL_URL` env variable via `lib/storage/pool.ts`.

## Code Style

- **Prettier**: single quotes, JSX single quotes
- **Naming**: PascalCase components, camelCase functions/hooks, UPPER_SNAKE_CASE constants
- **Imports**: ordered by builtin → external → internal → parent → sibling → index → type

## Environment Variables

- `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Supabase client
- `SB_PG_POOL_URL` — PostgreSQL connection string
- `BETTER_AUTH_SECRET` / `BETTER_AUTH_URL` — Auth config
