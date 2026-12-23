# Architecture and MVP boundaries

## Initial scope

Initial product market: Cameroon. Hosting region/provider, including possible Mumbai infrastructure, is undecided. The application uses provider-configured Supabase environment variables; do not host sensitive production information in an unassessed region or third-party account.

This repository starts an authenticated development MVP. It records SOS requests and supports authorized responder status updates in the database. It does not notify emergency services, trusted contacts, or SMS providers. There is no dispatch integration, evidence vault, or production-ready operational staffing.

## Components

- `apps/mobile`: Expo/React Native user app; email OTP authentication, emergency category selection, foreground location capture, SOS request creation, and own-alert history.
- `apps/web-dashboard`: React/Vite responder console; email OTP authentication, organization membership check, scoped alert listing, and responder status updates.
- `packages/shared`: common emergency categories and TypeScript contracts.
- `supabase/migrations`: PostgreSQL schema, RLS policies, and narrowly granted RPC functions.

Mobile/web clients use only the Supabase anon key. Service-role credentials must remain server-side. No production service-role integration is included.

## Data and access model

`profiles` references Supabase Auth users. Trusted contacts belong to a profile. `organizations` and `organization_memberships` define responder access; memberships and organizations are inactive unless provisioned by a trusted administrator. Alerts belong to a user and may be explicitly routed to one organization. `alert_events` records creation and status changes.

Users can read their own alerts and events. Responders can read alerts only when their active membership's organization matches the alert's assigned organization. Alert creation is through `request_sos`, which requires an authenticated user, validates category/location, and deduplicates retries using a caller-generated idempotency key. Only the responder status RPC may change an alert's status.

No automatic organization routing is implemented. An alert with no organization assignment is not visible to responders. Establishing safe routing requires an authorized response partner and an operational agreement.

## Alert lifecycle represented in the MVP

1. Authenticated client asks for optional foreground location and calls `request_sos`.
2. The database inserts an alert and a `received` event in one transaction.
3. Repeating the same request with the same idempotency key returns the existing alert.
4. An authorized responder may record `acknowledged`, `assigned`, `dispatch_confirmed`, or `resolved` via the status RPC.
5. `dispatch_confirmed` is an explicit responder action, not an automatic consequence of alert creation or acknowledgement.

Notification delivery, retry/outbox, delivery receipts, cancellation by the user, and status push updates remain future work. The UI distinguishes service receipt from responder confirmation and warns that dispatch is not connected.

## Decisions requiring partner/product review

- Cameroon pilot city/region, operating hours, response partner, escalation path, and who is authorized to acknowledge/confirm dispatch.
- Applicable Cameroonian privacy, consent, retention, mandatory-reporting, evidence-preservation, and cross-border transfer obligations.
- Hosting owner, physical region, subprocessors, backups, incident response, access control, and recovery objectives before deciding on Mumbai or any alternative.
- Whether initial contact/notification should use push, SMS, voice, or a staffed call centre, and the providers and costs for the launch region.
- Supported device platforms and whether OTP email is appropriate for the user population.

## Platform limitations and risks

- iOS and Android do not provide a dependable cross-platform API for third-party apps to intercept arbitrary power/volume button sequences in the background. Hardware activation is not part of this MVP.
- Foreground GPS permission may be declined or location may be unavailable; an alert can still be submitted without coordinates.
- Database persistence does not mean notification delivery, responder acknowledgement, or dispatch. The product must not claim those states without evidence.
- The database currently has no durable notification outbox, contacts notification, evidence storage, admin console, audit log beyond alert events, or tested disaster recovery.
- A responder account must be safely provisioned with active membership and an alert must have an explicit organization assignment. Do not activate unverified responder accounts.
- Before pilot: security review of RLS and RPC functions, abuse/rate-limit controls, recovery and backups, privacy review, accessibility testing, network failure testing, and partner-led operational exercises.

## Development sequence

1. Foundation and access-controlled alert schema (started).
2. Test authentication and SOS lifecycle with non-sensitive test users.
3. Use `supabase/tests/dev_responder_setup.sql` to manually enable one development responder and route one unassigned test alert. The script is not a migration and must not be run in production.
4. Add a verified responder assignment workflow for an authorized partner.
5. Design and test durable alert notification/outbox and delivery states.
6. Add trusted contacts with explicit consent and local-provider evaluation.
7. Threat-model and implement private evidence storage, consent-based sharing, integrity metadata, and retention.
8. Complete operational, security, privacy, accessibility, and resilience testing.
9. Pilot only after formal authorization and a staffed response process.

## Development responder smoke test

After creating a test user and submitting a test SOS, get the responder profile UUID from Supabase Authentication → Users and the alert owner UUID and alert UUID from the `alerts` row. Edit the three UUID declarations in `supabase/tests/dev_responder_setup.sql`, then run that script manually in the development project's SQL Editor. The script verifies that it will activate only the specified test user and route exactly one unassigned `received` alert; it records the routing action in `alert_events`.

Sign in to the dashboard with the responder account and refresh. This is only test provisioning: it does not create partner authorization, notification delivery, or real dispatch capability.

If mobile testing is unavailable, `supabase/tests/dev_dashboard_smoke_test.sql` creates one synthetic, idempotent alert and activates a responder membership for the one test email entered in the script. Run it manually in the DEV project's SQL Editor only; never run it in production. Refresh the dashboard afterward.

## Development passwordless sign-in

The mobile app and dashboard use Supabase's existing magic-link email template; no template edit is required. The mobile app handles the Expo deep-link callback and the dashboard handles its local web callback.

In the DEV project's Authentication → URL Configuration → Redirect URLs, add:

- `http://localhost:5173/**` for the local web dashboard.
- `exp://**/--/auth/callback` for Expo Go tunnel/local development. This broad pattern is for the isolated development project only.
- `sosassist://auth/callback` for a native development/production build using the configured app scheme.

After changing redirect URLs, restart the app. A user must open the email link on the same phone running Expo Go; dashboard users open it in the same browser where the dashboard is running.
