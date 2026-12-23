# SOS Assist

Safety-first emergency assistance platform, initially scoped for Cameroon. This repository is an early development MVP foundation, not an operational emergency dispatch service.

## Current foundation

- Shared TypeScript emergency categories and alert contracts.
- Supabase schema for user profiles, organizations, trusted contacts, alerts, and an append-only alert event history.
- Authenticated `request_sos` database function with duplicate-request protection.
- Mobile and responder dashboard starter applications.

Real dispatch, SMS fallback, evidence uploads, responder onboarding, and production hosting are not enabled. Do not use this MVP to request real-world emergency assistance.

## Prerequisites

- Node.js 20 or newer and pnpm 9.
- Expo Go or a development build for mobile.
- A Supabase project for authenticated backend testing.

Copy the app-specific `.env.example` files to `.env` in `apps/mobile` and `apps/web-dashboard`, then provide the development project URL and anon key. Never put a service-role key in either client application.

## Start

```sh
pnpm install
pnpm dev:web
pnpm dev:mobile
```

Apply database changes using the Supabase CLI after configuring a development project:

```sh
supabase db push
```

The mobile app and dashboard require authenticated Supabase users. The dashboard will only show alerts authorized by database policies; no sample or fabricated alerts are included.

## Security and operations

Read [the architecture and MVP boundaries](./docs/architecture.md) before connecting real people or services. Production use requires an authorized response partner, legal/privacy review for Cameroon and any hosting jurisdiction, threat modeling, tested backups, and security review.
