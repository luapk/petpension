# The Pet Pension — IAMS US Trial

Confidential strategy preview for Mars Petcare. Two tabs behind a password gate:

- **01 · The pitch** — CMO executive summary (idea, consumer truth, closed-loop diagram, consumer journey, marketing approach).
- **02 · The model** — interactive single-cohort financial sensitivity model (tiered accrual, retention + share-of-wallet as the primary lever, Banfield recirculation as secondary).

**Access password:** `petpension`
(Soft client-side gate for sharing a private preview — not real security.)

## Run locally

```bash
npm install
npm run dev
```

Open the printed localhost URL.

## Build

```bash
npm run build      # outputs to /dist
npm run preview    # preview the production build
```

## Deploy to Vercel

1. Push this folder to a GitHub repo.
2. In Vercel, **Add New → Project** and import the repo.
3. Vercel auto-detects **Vite**. Confirm the settings:
   - Framework Preset: **Vite**
   - Build Command: `npm run build`
   - Output Directory: `dist`
4. Deploy.

Or from the CLI in this folder: `npx vercel` (then `npx vercel --prod`).

## Stack

Vite + React 18, Recharts for the charts, inline styles with Google Fonts (Fraunces / IBM Plex Mono / Inter). No backend, no environment variables.
