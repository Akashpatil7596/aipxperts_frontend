# Content Delivery & Publishing Platform: web client

The web interface for the multi-tenant CMS. Tenant users write content in several languages, send it through review, and publish or schedule it. Admins manage users, roles and the audit log, and a Super Admin manages tenants. Built with Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4 and TanStack Query. It talks to the NestJS API in [`../server`](../server/README.md). The requirements are in [SPEC.md](SPEC.md).

- [Setup](#setup)
- [Environment variables](#environment-variables)
- [Pages](#pages)
- [Architecture](#architecture)
- [Limitations](#limitations)

## Setup

Requirements: Node.js 22 (the version it was built and tested with; Next.js needs at least 20.9), and the API server running. The server's [README](../server/README.md#setup) covers MongoDB, its `.env` and the seed data.

```bash
# 1. The API, in ../server (see its README)
npm install && cp .env.example .env    # set JWT_SECRET
npm run seed && npm run start:dev       # http://localhost:4000

# 2. This client
npm install
cp .env.example .env.local              # points at http://localhost:4000
npm run dev                             # http://localhost:3000
```

Sign in with any seeded account. Every seeded password is `Password@123`:

| Email | What you'll see |
|---|---|
| `superadmin@cms.test` | Every tenant, through the tenant selector in the header |
| `admin@acme.test` | Everything in Acme Media, including users, roles and the audit log |
| `editor@acme.test` | Content: create, edit, translate, restore, submit for review |
| `reviewer@acme.test` | The review queue: approve or reject |
| `publisher@acme.test` | Publish, schedule and unpublish approved versions |

Scripts:

| Script | What it does |
|---|---|
| `npm run dev` | Development server with Turbopack, on port 3000 |
| `npm run build` / `npm start` | Production build, then serve it |
| `npm run lint` | ESLint (`eslint-config-next`) |
| `npx tsc --noEmit` | Type-check. Run it after `npm run build`, which generates the route types in `.next/types`. |

## Environment variables

| Variable | Required | Example | Notes |
|---|---|---|---|
| `NEXT_PUBLIC_API_URL` | yes | `http://localhost:4000` | The API's base URL, without a trailing slash. Next.js inlines it into the browser bundle at build time, so rebuild after changing it. Without it, the dev server logs a warning and every API call fails. |

The browser calls the API directly, so the API must allow this site's origin. The server allows any origin when `CORS_ORIGIN` is unset; if you set it, include the client's origin, e.g. `CORS_ORIGIN=http://localhost:3000`.

## Pages

The sidebar shows only the pages your permissions allow, and a page you can't use shows a "no access" message instead of its content. The API enforces the same rules, so hiding things is a convenience, not the security boundary.

| Route | Who | What it does |
|---|---|---|
| `/login` | everyone | Sign in. After an expired session, it says so and returns you to the page you were on. |
| `/dashboard` | tenant members | Counts of drafts, pending, approved, published and scheduled content, with a language filter. Recent activity from the audit log, or recently updated content without `audit.view`. |
| `/content` | tenant members | Search, filter by status, language, type and category, sort and paginate. Filters are kept in the URL. |
| `/content/new` | `content.create` | Create an item in a language, with slug checks. |
| `/content/[id]` | tenant members (editing needs `content.edit`) | The editor. Its parts are listed below the table. |
| `/content/[id]/versions/[versionId]` | tenant members | One version's snapshot, what changed since the live version, the review decision and its history. Approve or reject from here. |
| `/reviews` | `review.approve` | Versions waiting for review. Approve, or reject with a required reason. |
| `/schedules` | tenant members | Upcoming and past scheduled publications, with each one's outcome and any skip reason. Cancel needs `publish.schedule`. |
| `/settings/users` | `users.manage` | List, create and edit users, and assign roles. |
| `/settings/roles` | `users.manage` | The role and permission matrix. |
| `/audit` | `audit.view` | The audit log: filter by action, record type, user and date, with pagination. |
| `/admin/tenants` | Super Admin | Create and edit tenants, and switch to one. |

The editor at `/content/[id]` has these parts:

- **Version line.** "Live version: vX" next to "Current draft: vY".
- **Review.** A Submit-for-review button, and a banner for the current review state.
- **Translations.** A panel that lists the item's other languages and adds new ones.
- **Version history.** A drawer that lists versions and restores one, after a confirmation.
- **Publishing.** A panel to publish now, schedule, cancel a schedule or unpublish, each gated by its own permission.
- **Publication history.** A table of every publish and unpublish.

## Architecture

### Folders

```
app/
  layout.tsx, providers.tsx   root layout; QueryClient, toasts and auth providers
  login/                      the only public page
  (app)/                      everything behind sign-in, inside the app shell
    dashboard/ content/ reviews/ schedules/ audit/ settings/ admin/
components/
  ui/          Button, Modal/ConfirmDialog, Drawer, Field, Loading/Skeleton, Empty/Error states, Toast, Pagination
  layout/      AppShell (auth gate, route guard), Sidebar, Header, TenantSelector, PageHeader
  content/     content form, status badges, translations, version history, review and publishing panels
  audit/       turns audit entries into sentences, shared by the dashboard and /audit
context/       AuthContext: the signed-in user, permissions, active tenant, login/logout/switchTenant
lib/           axios client, session storage, API types, query keys, navigation rules, helpers
proxy.ts       the request-time redirect for signed-out users
```

Pages are thin server components that set the page title. The interactive part of each page is a client component beside it, such as `content-list.tsx` or `audit-log.tsx`.

### Session and API client

- **Login.** `POST /auth/login` returns a JWT. It's stored in the `cms_token` cookie (`SameSite=Strict`), which expires when the token does.
- **The user.** `GET /auth/me` loads the user and their permissions into `AuthContext`. The rest of the app reads them through `useAuth()`.
- **API calls.** [`lib/api.ts`](lib/api.ts) is a single axios instance that adds `Authorization: Bearer …` to every request. For a Super Admin it also sends `X-Tenant-Id`.
- **Expired sessions.** Any `401` (except from login itself) clears the session and sends the browser to `/login?reason=expired&next=<current page>`.
- **Error messages.** `getErrorMessage()` turns API errors into readable text, including the server's validation messages and its `409` conflict messages.
- **Two gates.** [`proxy.ts`](proxy.ts) sends requests without the cookie to `/login`, and sends `/login` to the dashboard when the cookie is present. It only checks that the cookie exists. The API checks the token itself, and `AppShell` waits for `/auth/me` before rendering anything.

### Tenant context

- **Tenant users** belong to one tenant, taken from `/auth/me`. They never see a tenant selector, and the client never sends `X-Tenant-Id` for them.
- **A Super Admin** picks a tenant in the header. The choice is stored in `localStorage` (`cms.activeTenant`), so it survives a reload. Pages that read tenant data ask them to pick one first.
- **Switching tenants** cancels requests in flight, changes the header and resets every cached tenant query, so nothing from the previous tenant can be shown. Tenant-scoped pages remount, so their filters start over.

### Data fetching

All server data goes through TanStack Query (staleTime 30 seconds, retries only on network and 5xx errors). Every query key includes the tenant id. Content-related data shares one root key, `["content", tenantId, …]`: lists, items, versions, translations, the review queue, schedules and publication history. After any content change, one invalidation therefore refreshes all of it.

The publishing panel and `/schedules` poll while a schedule is waiting, every 30 to 60 seconds, and every 5 to 10 seconds once it's due. The server's scheduler runs every 30 seconds, and the page shows its result (published, or skipped with the reason) without a reload.

### Permissions in the UI

- **Navigation.** [`lib/nav.ts`](lib/nav.ts) declares each page's access: `anyOf` permissions, `superAdminOnly` and `tenantScoped`. The sidebar and the route guard both read it, so they can't disagree.
- **Buttons.** Controls inside a page check `hasPermission()`, so you only see buttons you can use.
- **Self-approval.** When the tenant forbids it, Approve is hidden on your own submissions, with a note that explains why.

### Forms and conflicts

- **Validation.** Forms use react-hook-form with zod schemas that mirror the server's rules, such as the slug and locale patterns and the length limits.
- **Server errors.** Errors from the server are shown on the field they concern, e.g. a duplicate slug.
- **Concurrent edits.** The editor checks for a newer version before saving and offers "Load latest" or "Save mine anyway". It sends only the fields that changed.
- **Unsaved changes.** Leaving with unsaved changes asks for confirmation.

### Next.js 16 specifics

This project runs Next.js 16 with `cacheComponents` and `partialPrefetching` on (see [`next.config.ts`](next.config.ts)), which differ from older versions:

- **`proxy.ts` replaces `middleware.ts`.**
- **Suspense for URL hooks.** A client component that reads `useSearchParams`, `useParams` or `usePathname` on a dynamic route has to be inside `<Suspense>`, or the build fails. The app keeps those reads in small leaf components: the content list's and the audit log's filters, the route guard and the active sidebar link.
- **Tailwind CSS 4** is loaded through the `@tailwindcss/turbopack` loader. There is no PostCSS config.

## Limitations

- **The token is readable by JavaScript.** It's a plain cookie, not `HttpOnly`, because the browser calls the API directly. `SameSite=Strict` blocks cross-site requests, but an XSS bug could read the token. Moving the token server-side would mean proxying API calls through Next.js.
- **Signing out is local.** The API has no token revocation, so "Log out" deletes the cookie, but a copied token stays valid until it expires.
- **Names in the audit log need `users.manage`.** The "Who" filter and the user and role names in "role changed" entries come from the user and role lists, which need that permission. Without it, the filter is "Only my actions" and those entries say "a user" or "a role". The user list covers the first 100 users.
- **The audit log fetches titles one by one.** Most records only store a content id, so the page fetches each distinct item on screen (up to 25 per page). The results are cached and shared with the editor.
- **Existing tenants may not have `audit.view` yet.** The permission is newer than older databases. Grant it in Roles & Permissions, or re-run the server's seed.
- **The publishing panel looks at the newest 20 versions** to find one that's approved and can be published.
- **No automated tests in the client.** It has been checked with the linter, type-checker and production build, and against the running API, but there are no unit or browser tests.
- **Light theme only, English only.** Dates and times use the browser's time zone.
