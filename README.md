<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="public/logo-dark.svg" />
    <img src="public/logo.svg" alt="Parcela" width="186" height="48" />
  </picture>
</p>

<p align="center"><strong>A land marketplace with map-first search.</strong><br />
Every plot is shown as its real boundary, with its area and price per m² worked out from the geometry.</p>

<p align="center">
  <a href="https://github.com/ishruq1317/parcela/actions/workflows/ci.yml"><img src="https://github.com/ishruq1317/parcela/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-1E3A2F" alt="Licence: MIT" /></a>
  <a href="https://parcela-five.vercel.app"><img src="https://img.shields.io/badge/live-parcela--five.vercel.app-C4613B" alt="Live site" /></a>
</p>

<p align="center">
  <a href="https://parcela-five.vercel.app">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/search-dark.jpg" />
      <img src="docs/screenshots/search-light.jpg" alt="The search page: a list of plots next to a map on which each plot is drawn as its boundary" width="860" />
    </picture>
  </a>
</p>

> **Status.** The site is live at **https://parcela-five.vercel.app**. Sign-in, the demo and the listings need a
> Supabase project, which is connected by setting two values (see [Connect a hosted backend](#connect-a-hosted-backend)).
> Until then the live site says so in a banner, and everything runs locally and in CI against a real database.
> All listings, people and prices in the product are **demo content** and are labelled as such.

## What it does

| | |
| --- | --- |
| <img src="docs/screenshots/search-light.jpg" alt="Search page with list and map" width="420" /> | **Search on the map.** Plots appear as their outlines, not as pins. Filter by land use, price, area, road access, water and electricity, draw an area to search in, and share the address: it restores the map and the filters. |
| <img src="docs/screenshots/plot-light.jpg" alt="A plot page with its boundary, area and price per square metre" width="420" /> | **What the boundary says.** Area, perimeter and price per m² come from the shape itself, computed in the database with PostGIS. The price is compared with the median of similar plots within 10 km. |
| <img src="docs/screenshots/draw-boundary.gif" alt="Drawing a plot boundary corner by corner; the measured area appears below the map" width="420" /> | **Draw the boundary.** Sellers click the corners on the map or upload a GeoJSON or KML file. A shape that crosses itself is refused with a plain message. The draft is saved as they go. |
| <img src="docs/screenshots/wizard-light.jpg" alt="The listing wizard" width="420" /> | **List in four steps.** Boundary, details, photos and an ownership document that only the owner and the reviewers can open. A reviewer publishes the listing or sends it back with a reason. |
| <img src="docs/screenshots/thread-light.jpg" alt="A conversation between buyer and seller with a viewing request" width="420" /> | **Enquiries that go somewhere.** A buyer says what they plan and how they would pay. The conversation moves through stages, and either side can propose a viewing. |
| <img src="docs/screenshots/pipeline-light.jpg" alt="The seller's pipeline of enquiries by stage" width="420" /> | **A pipeline for sellers.** Enquiries by stage, and views, saves and enquiries per listing over time. |
| <img src="docs/screenshots/compare-light.jpg" alt="Three plots compared side by side" width="420" /> | **Favourites, comparison, saved searches.** Up to three plots side by side. A saved search shows how many new plots match since the last visit. |

Also:

- **Location privacy.** A seller can show an approximate circle instead of the outline and share the exact
  boundary with chosen buyers only. The database enforces this, not the page.
- **A demo in one click.** "Try as a buyer" and "Try as a seller" open a private sandbox with sample data. A demo
  enquiry never reaches a real seller.
- **Six languages** (English, Deutsch, Français, Español, Italiano, Português) with the language in the address,
  and numbers, prices, areas and dates formatted by the browser for that language.
- **Light and dark themes**, a command palette (Ctrl/⌘ K), and layouts that work from 360 px up.
- **Your data.** Download everything stored about you as a file, or delete the account, from the account page.

## Built with

| Part | Choice |
| --- | --- |
| Interface | React 19, TypeScript (strict), Vite, React Router |
| Styling | Tailwind CSS 4, shadcn/ui on Radix, lucide icons, Plus Jakarta Sans (self-hosted) |
| Maps | MapLibre GL, Terra Draw for drawing, OpenFreeMap tiles, Photon for place search |
| Geometry | PostGIS on the server; Turf in the browser for the live figures while drawing |
| Backend | Supabase: Postgres with Row Level Security, Auth, Storage, Realtime |
| Validation | Zod in the browser, constraints and checks again in the database |
| Languages | i18next, one JSON file per language |
| Consent | vanilla-cookieconsent |
| Tests | Vitest (unit and database), Playwright with axe (end to end and accessibility), Oxlint |
| Delivery | GitHub Actions, Vercel |

Licences of everything shipped to the browser are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

## How it fits together

```mermaid
flowchart LR
  visitor([Browser])
  subgraph host [Vercel]
    app["Static site<br/>React single-page app"]
  end
  subgraph supabase ["Supabase, EU region"]
    auth[Auth]
    api["PostgREST<br/>SQL functions"]
    db[("Postgres + PostGIS<br/>Row Level Security")]
    files["Storage<br/>photos, private documents"]
    live[Realtime]
  end
  subgraph optional ["Only after External media is accepted"]
    tiles[OpenFreeMap tiles]
    places[Photon place search]
  end
  visitor --> app
  visitor -- "anon key and user session" --> auth & api & files & live
  api --> db
  files --> db
  live --> db
  visitor -. consent .-> tiles & places
```

The browser talks to the database only through the public anon key and the signed-in user's session. What a
person may read or change is decided in the database: every table has Row Level Security, and anything with a
rule (publishing, reviewing, sharing a boundary, sending a message) is a SQL function that checks who is asking.
The service-role key is not part of the site, and CI fails if it ever appears in the build.

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> in_review: seller submits
  in_review --> published: reviewer approves
  in_review --> rejected: reviewer gives a reason
  in_review --> draft: seller withdraws
  rejected --> draft: seller edits
  rejected --> in_review: seller submits again
  published --> sold: seller marks as sold
  sold --> published: seller reopens
  published --> draft: seller unpublishes
  published --> rejected: reviewer takes it down after a report
```

```mermaid
erDiagram
  profiles ||--o{ listings : owns
  listings ||--o{ listing_photos : has
  listings ||--o{ listing_documents : "has (private)"
  listings ||--o{ listing_views : "counted in"
  listings ||--o{ reports : "reported in"
  profiles ||--o{ favourites : keeps
  listings ||--o{ favourites : "saved in"
  profiles ||--o{ saved_searches : keeps
  profiles ||--o{ enquiries : sends
  listings ||--o{ enquiries : receives
  enquiries ||--o{ messages : contains
  profiles ||--o{ audit_log : "acts in"
```

## Privacy

- **Nothing optional before consent.** Until a visitor accepts "External media", public pages show a drawn
  picture of the map with a "Load interactive map" button; no tile or geocoder request is made. Preferences such
  as the theme stay in memory unless "Preferences" is accepted.
- **Reject is as easy as accept.** Both buttons look the same, nothing is pre-ticked, and "Cookie settings" in
  the footer reopens the choices. A changed choice takes effect without a reload.
- **One source.** The banner, the settings dialog and the Cookie Policy page are generated from the same list in
  [`src/lib/consent.ts`](src/lib/consent.ts).
- **No third parties by default.** Fonts are self-hosted. There is no analytics unless a Plausible domain is
  configured, and then only after consent.
- **A Content Security Policy** in the page allows the site itself, the Supabase project, the tile provider and
  the geocoder, and nothing else.
- These points are checked by tests: after "Reject all", a full page load makes no third-party request and
  writes no optional storage.

> **The legal pages are templates awaiting legal review.** Privacy Policy, Cookie Policy, Terms and Imprint
> contain `[PLACEHOLDERS]` for the operator's details and say so at the top of each page. They are not legal
> advice. Have them reviewed before the site is used for real.

> **The translations are awaiting review by native speakers.** See
> [docs/TRANSLATION-REVIEW.md](docs/TRANSLATION-REVIEW.md).

## Accessibility

The target is WCAG 2.2 AA. Every page is checked with axe in the light and the dark theme as part of the test
suite. Controls are at least 44 px, everything works with the keyboard, focus is visible, motion respects
"reduce motion", and the map is never the only way to reach something: the list beside it has the same plots.
Automated checks do not replace testing with people who use assistive technology, which has not been done yet.

## Run it locally

You need Node 24 and Docker (for the local Supabase stack).

```sh
npm install
npx supabase start            # Postgres + PostGIS, Auth, Storage; applies the migrations and the demo data
node scripts/local-env.mjs    # writes .env.e2e.local from the running stack
npm run dev -- --mode e2e     # http://localhost:5173
```

Then use "Try as a buyer" or "Try as a seller" on the sign-in page.

Without Docker the site still starts with `npm run dev`; it shows a banner saying no backend is connected.

### Connect a hosted backend

1. Create a Supabase project in an EU region.
2. Apply the database: `npx supabase link --project-ref <ref>` then `npx supabase db push --include-seed`
   (needs `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` in your shell).
3. In Supabase Auth, set the Site URL to the site's address and add `<address>/**` to the redirect allow-list.
   Enable anonymous sign-ins: the demo uses them.
4. Copy `.env.example` to `.env.local` and fill in `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Set the same
   two values in the Vercel project and redeploy.

Optional, each with its own line in [`.env.example`](.env.example): SMTP (e-mail confirmation and magic links),
Google sign-in, a MapTiler key, a Plausible domain. The app works without each of them.

Never put the service-role key in a variable that starts with `VITE_`.

## Tests

```sh
npm run typecheck
npm run lint
npm test                 # unit: geometry, price logic, form rules, language files
npm run test:db          # database: Row Level Security and the SQL functions, against the local stack
npm run test:e2e         # browser: sign-up to enquiry, consent, languages, layouts, accessibility
LIVE_URL=https://parcela-five.vercel.app npm run test:smoke   # a few checks against the deployed site
```

CI runs all of them on every push, with a real Postgres, and deploys `main` only when they pass.

`npm run screenshots` retakes the pictures in `docs/screenshots` (and the GIF) from the running app.

### Measured

Lighthouse, mobile, against the live site on 6 December 2026, one run per page (performance moves by a few
points from run to run):

| Page | Performance | Accessibility | Best practices | SEO |
| --- | --- | --- | --- | --- |
| Landing (`/en`) | 93 | 100 | 100 | 100 |
| Sign in (`/en/login`) | 95 | 100 | 100 | 100 |

## Roadmap

Not built yet:

- E-mail. Notification choices are saved, but nothing is sent: that needs SMTP and a small server function.
- Payments. The prices on the pricing page are examples; there is no checkout.
- Alerts for saved searches (today the count of new plots is shown on the next visit).
- Cadastre overlays and official parcel look-up per country.
- Testing with screen-reader users, and a review of the translations and the legal texts.

## Licence

[MIT](LICENSE). Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, tiles by
[OpenFreeMap](https://openfreemap.org), place search by [Photon](https://photon.komoot.io).
