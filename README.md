# Unlost — Autonomous AI Lost & Found Platform

**Tagline:** *Lost doesn't mean gone.*  
**Live Deployment:** https://unlost-a.vercel.app/  
**Repository:** https://github.com/ugadiharshavardhan/unlost

Unlost is an intelligent lost and found platform that connects people with their belongings through AI-powered image and description matching, blind ownership verification, fraud anomaly screening, Supabase Realtime alerts, and dual-confirmed 6-digit recovery handoffs.

---

## 1. Problem Statement

Traditional lost-and-found portals rely on manual keyword searches across unverified listings. Finders hesitate to publish detailed item photos or serial numbers publicly because anyone can falsely claim an unverified item, while legitimate owners rarely know where or how to verify what was turned in. Existing workflows fail on three fronts:
1. **Poor discovery across vague descriptions:** Keyword search misses visual and semantic similarities when reporters use different terminology or lack brand knowledge.
2. **Fraud and social engineering risk:** Exposing distinguishing item attributes publicly lets bad actors mimic identifying details.
3. **Unstructured, unsafe handovers:** Once matched, platforms offer no cryptographic handoff validation or dual confirmation to close cases cleanly.

## 2. Solution Overview

Reclaim AI replaces manual guesswork with a five-agent server-side investigation pipeline backed by a persistent 14-state workflow machine in PostgreSQL:
- Reporters submit item photos, public descriptions, interactive map coordinates, timestamps, and server-only **private identifying details** (`private_item_details`).
- A **Vision Agent** extracts structured, observable visual metadata without hallucination.
- A **Detective Agent** shortlists compatible opposite-type reports and evaluates candidate pairs using multimodal comparison + deterministic Haversine spatial and temporal scoring.
- A **Verification Agent** generates blind ownership questions from the finder's private evidence—without revealing expected answers in database queries or browser responses—and evaluates claimant answers semantically.
- A **Fraud Detection Agent** evaluates behavioral velocity, contradictions, and prompt-injection attempts before allowing finder review. Claimants are never auto-approved; explicit finder approval is always mandatory.
- A **Recovery Agent** issues single-use, HMAC-SHA256-hashed 6-digit pickup codes, tracks pickup coordination, enforces both-party confirmation, and atomically closes all competing claims and matches in PostgreSQL (`resolve_recovery_case`).

## 3. Architecture

Reclaim AI is structured as a modular Next.js App Router application with strict client/server privilege separation:

```text
Browser (Next.js App Router + Supabase SSR + Realtime + Leaflet)
   │
   ├── Public Routes: /, /browse, /login, /register, /auth/callback
   ├── Authenticated Workspace: /dashboard, /dashboard/reports, /dashboard/report-lost,
   │   /dashboard/report-found, /dashboard/matches, /dashboard/claims/[id],
   │   /dashboard/investigations, /dashboard/recovery, /dashboard/notifications,
   │   /dashboard/settings
   │
   ▼ HTTPS Route Handlers (app/api/* — Zod validation, rate limits, maxDuration=60s)
   │
   ├── Services Layer (services/)
   │     ├── reports.service.ts       (Storage upload, signed URL batching, RLS insert)
   │     ├── public-items.service.ts  (Public safe listing projection + signed URLs)
   │     ├── matches.service.ts       (Matched pair views & score breakdown)
   │     ├── claims.service.ts        (Claim lifecycle, blind Q&A, finder approval)
   │     ├── recovery.service.ts      (Pickup scheduling, 6-digit code, dual handoff)
   │     ├── investigations-centre.service.ts (Persisted workflow & agent logs)
   │     ├── email.service.ts         (Optional Resend email alert integration)
   │     └── gemini.service.ts        (Retry, timeout, rate-limit, Zod-validated Gemini)
   │
   ├── Agent Orchestration (agents/)
   │     ├── orchestrator/state-machine.ts  (14-state transitions + agent contracts)
   │     ├── orchestrator/tools.ts          (Zod-validated restricted server tools)
   │     ├── orchestrator/index.ts          (Bounded 55s pipeline & monitoring re-checks)
   │     ├── vision.agent.ts
   │     ├── detective.agent.ts
   │     ├── verification.agent.ts
   │     ├── fraud.agent.ts
   │     └── recovery.agent.ts
   │
   ▼ Supabase PostgreSQL + Auth + Private Storage (item-images) + Realtime Publication
```

## 4. Technology Stack

- **Framework:** Next.js `16.5.1` (App Router, Turbopack, Cache Components & Partial Prefetching, React Compiler enabled, `proxy.ts` session handler) + TypeScript `^5`
- **UI & Styling:** React `19.3.1`, Tailwind CSS `4.3.3`, Lucide React icons, Inter typography
- **Backend & Data:** Supabase (`@supabase/supabase-js`, `@supabase/ssr`) — PostgreSQL with Row Level Security (RLS), Auth, Private Storage bucket (`item-images`), and Realtime subscriptions
- **AI Engine:** Google Gen AI SDK (`@google/genai`) configured for multimodal structured JSON extraction and verification (`GEMINI_API_KEY`, `GEMINI_MODEL`)
- **Mapping:** Leaflet (`leaflet` + OpenStreetMap) for privacy-safe general location pinning
- **Validation:** Zod (`^4.6.7`) for API request validation, environment boundaries, tool inputs, and all Gemini structured responses
- **Deployment Target:** Vercel (serverless Node route handlers with bounded execution `maxDuration = 60`)

## 5. Five AI Agents

All five agents carry explicit typed contracts (`agents/orchestrator/state-machine.ts`) and run exclusively on the server:

1. **Vision Agent (`agents/vision.agent.ts`):** Analyzes uploaded photographs with Gemini multimodal structured JSON output to extract category, primary/secondary colours, identifiable brand/model, material, shape, visible text/markings, distinctive features, damage, and image quality. Strictly instructs the model to return `null`/`unknown` for unobservable attributes.
2. **Detective Agent (`agents/detective.agent.ts`):** Compares compatible opposite-type (`LOST` vs `FOUND`) reports using both attached photographs (if present), metadata, and deterministic spatial/temporal checks. Outputs supporting evidence, contradictions, missing evidence, and recommended next action (`NOTIFY_POTENTIAL_MATCH`, `REQUEST_MORE_EVIDENCE`, `CONTINUE_MONITORING`, or `FLAG_CONTRADICTION`).
3. **Verification Agent (`agents/verification.agent.ts`):** Reads server-only `private_item_details` to generate blind ownership questions that never leak secret answers, then semantically evaluates claimant answers—crediting valid paraphrasing while exposing factual contradictions.
4. **Fraud Detection Agent (`agents/fraud.agent.ts`):** Evaluates claim velocity metrics, attempt counts (`MAX_VERIFICATION_ATTEMPTS = 3`), semantic contradictions, and prompt-injection manipulation. Enforces deterministic server-side thresholds (`resolveServerClaimDecision`) so high-consistency claims become `ELIGIBLE_FOR_FINDER_APPROVAL` rather than auto-approved.
5. **Recovery Agent (`agents/recovery.agent.ts`):** Handles approved handoff security using `crypto.randomInt(100000, 1000000)` 6-digit pickup codes, keyed HMAC-SHA256 digests verified with `crypto.timingSafeEqual`, 24-hour code expiration (`PICKUP_CODE_TTL_MS`), max 5 verification attempts (`MAX_PICKUP_CODE_ATTEMPTS`), single-use consumption, and atomic PostgreSQL case closure (`resolve_recovery_case`).

## 6. Matching Algorithm

Candidate matching combines deterministic pre-filtering with hybrid multimodal scoring (`utils/matching-math.ts`):
- **Pre-filtering (`shortlistCandidates`):** Excludes cancelled/recovered/closed reports and ranks opposite-type candidates (up to `MAX_CANDIDATES_PER_INVESTIGATION = 5` per run) by category compatibility (`RELATED_CATEGORIES`), spatial proximity, and timestamp plausibility before invoking Gemini.
- **Weighted Hybrid Score (`MATCH_WEIGHTS`):**
  - **Visual similarity:** `40%` (`0.40`)
  - **Semantic metadata & evidence similarity:** `30%` (`0.30`)
  - **Spatial proximity (`Haversine` distance decay):** `20%` (`0.20`)
  - **Temporal plausibility (`event_timestamp` alignment):** `10%` (`0.10`)
- **Graceful Weight Normalization:** When images or GPS coordinates are absent, missing dimensions are excluded and weights re-normalize proportionally, while **evidence completeness** (`0–100`) tracks missing fields and enforces safety gates (`MATCH_THRESHOLDS`: `strongMin: 85`, `investigateMin: 65`, `minCompletenessForStrong: 70`).
- **Monitoring Reconsideration:** Reports without an immediate match transition to `MONITORING` and are automatically re-evaluated when compatible new opposite-type reports arrive.

## 7. Ownership Verification

1. Only the owner of a matched `LOST` report may initiate an ownership claim (`POST /api/matches/[id]/verify`); finders are blocked from claiming their own found reports (`403`), and duplicate active claims return the existing claim.
2. Private evidence (`private_item_details`) must contain meaningful identifying facts; otherwise the claim is flagged for manual finder review rather than relying on fragile automated guesses.
3. Generated `verification_questions` store `expected_evidence` strictly server-side. Client endpoints (`GET /api/claims/[id]` and `/dashboard/claims/[id]`) return only `id`, `question`, `user_answer`, `evaluation_result`, and timestamps.
4. Claimant submissions (`POST /api/claims/[id]`) run semantic evaluation + Fraud Detection scoring, capping retries at `3` attempts.
5. Even with a `100%` consistency score, the system transitions to `AWAITING_FINDER_APPROVAL` until the finder explicitly approves or rejects via `POST /api/claims/[id]/approve`.

## 8. Security Features

- **Server-Only Secrets:** `GEMINI_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are imported only in server-only modules (guarded with `typeof window !== "undefined"` assertions) and excluded from client bundles and `.env*` git commits (`.gitignore`).
- **Supabase Row Level Security (RLS):** Enabled across tables (`0002_rls_and_storage.sql`). Browser clients receive `0` rows from `private_item_details` and `verification_questions`.
- **Private Storage Signed URLs:** Uploaded item photos reside in a private Supabase Storage bucket (`item-images`, `public: false`) and are served exclusively via short-lived batched signed URLs (`3600s` TTL).
- **Cryptographic Single-Use Pickup Codes:** Plaintext 6-digit pickup codes are never persisted; only keyed HMAC-SHA256 digests (`recovery_code_hash`) are stored, checked in constant time (`crypto.timingSafeEqual`), expired after 24 hours, locked after 5 wrong attempts, and invalidated immediately upon use (`code_used_at`).
- **Prompt Injection Defense:** User-supplied titles, descriptions, images, and verification answers are delimited and framed as untrusted evidence in system instructions across Vision, Detective, Verification, and Fraud agents; all model outputs pass strict Zod schemas before persistence.
- **API Authorization & Rate Limiting:** Route handlers enforce authenticated `supabase.auth.getUser()` checks, role checks (owner vs finder vs claimant), per-user rate limits (`utils/rate-limit.ts`), single active recovery locking per report, and per-route `InstanceId`-scoped Supabase Realtime channels (`useId()`) to prevent duplicate callback subscription errors.

## 9. Setup Instructions

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env.local
# Fill in your Supabase and Gemini credentials in .env.local

# 3. Apply SQL migrations in Supabase (see Section 11)

# 4. Run automated tests
npm test

# 5. Run local development server
npm run dev
```

Open `http://localhost:3000` in your browser.

## 10. Environment Variables

Defined in `.env.example`:

| Variable | Visibility | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public | Supabase anonymous key (enforces RLS) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server-only** | Admin Supabase client & HMAC key derivation for recovery digests |
| `GEMINI_API_KEY` | **Server-only** | Google Gemini API key (`@google/genai`) |
| `GEMINI_MODEL` | **Server-only** | Gemini model ID verified for multimodal + structured JSON output (default configured: `gemini-3.5-flash-lite`) |
| `NEXT_PUBLIC_APP_URL` | Public | Canonical site URL (`http://localhost:3000` locally, production Vercel URL in deployment) |
| `GMAIL_USER` | **Server-only (Optional)** | Gmail address used with Nodemailer SMTP for OTP and notification emails |
| `GMAIL_APP_PASSWORD` | **Server-only (Optional)** | 16-character Gmail App Password for SMTP delivery |

## 11. Database Migration Instructions

Execute the five version-controlled SQL migrations sequentially in your **Supabase SQL Editor** (`supabase/migrations/`):
1. `0001_initial_schema.sql` — Core tables (`profiles`, `item_reports`, `private_item_details`, `matches`, `investigations`, `agent_logs`, `ownership_claims`, `verification_questions`, `recovery_sessions`, `notifications`).
2. `0002_rls_and_storage.sql` — RLS policies and private `item-images` bucket policies.
3. `0003_phase5_6_detective_fields.sql` — Hybrid Detective scoring breakdown fields and matching metadata.
4. `0004_phase7_verification_fields.sql` — Claim attempt counters, consistency scores, contradictions, and finder decision timestamps.
5. `0005_phase8_9_orchestration_recovery.sql` — 14-state `investigations.workflow_state`, recovery coordination/code-attempt tracking, atomic `resolve_recovery_case` RPC, and Realtime publications (`notifications`, `investigations`, `agent_logs`, `matches`, `ownership_claims`).

## 12. Deployment Instructions (Vercel)

1. Ensure the Git repository is clean (`.env.local` ignored, single `main` branch if required by submission rules) and pushed to GitHub.
2. Import the repository into **Vercel** (Next.js preset detected automatically; serverless route handlers requiring Gemini calls set `export const maxDuration = 60`).
3. Configure all required Environment Variables in Vercel Project Settings (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `NEXT_PUBLIC_APP_URL`, plus optional `RESEND_API_KEY`/`EMAIL_FROM`).
4. In **Supabase Dashboard -> Authentication -> URL Configuration**:
   - Set **Site URL** to your production Vercel URL (`https://<your-app>.vercel.app`).
   - Add `https://<your-app>.vercel.app/auth/callback` and `http://localhost:3000/auth/callback` to **Redirect URLs**.
5. Verify private storage bucket `item-images` (`public = false`) exists and all 5 SQL migrations are applied.
6. Deploy on Vercel and verify `/`, `/browse`, sign-in/sign-up, report submission, and `/dashboard/notifications` Realtime connectivity.

## 13. Demo Walkthrough

1. **Account A (Owner):** Sign in, open **Report Lost**, upload an item photo, fill description, location pin, date/time, and private identifying details (e.g., hidden sticker code or engraving), and submit.
2. **Account B (Finder):** Sign in, open **Report Found**, upload a photo of the found item, enter location, date/time, and matching private evidence, and submit.
3. **Autonomous Match & Alert:** The orchestrator runs Vision -> Candidate Shortlisting -> Detective comparison, logs actions in **AI Investigation Centre**, and triggers a **Realtime notification** to Account A.
4. **Blind Verification:** Account A clicks **Claim Ownership** in **AI Matches**, inspects private-evidence-derived questions in **Verification**, and submits answers. Fraud Detection & Semantic Evaluation score the submission and notify Account B.
5. **Finder Approval & Safe Recovery:** Account B reviews the score summary and approves the claim. Both accounts coordinate pickup in **Recovery**, Account A generates a 6-digit code and confirms receipt upon handoff, and Account B enters the 6-digit code to atomically mark both reports `recovered` and the investigation `RESOLVED`.

## 14. Known Limitations

- **In-memory rate limiting (`utils/rate-limit.ts`):** Rate limits track counters per serverless instance in memory rather than a distributed store (e.g., Upstash Redis), meaning counters reset across cold starts or separate Vercel regions.
- **Serverless timeout ceiling:** Investigation orchestration bounds execution to `55s` (`PIPELINE_TIMEOUT_MS`) inside Next.js `maxDuration = 60` routes, capping candidate comparisons at 5 opposite-type reports per investigation run. Vercel Hobby plan deployments enforce lower default execution ceilings unless upgraded or kept within fast model responses.
- **Email delivery requires Resend:** Without `RESEND_API_KEY` set, alert notifications deliver strictly in-app via Supabase Realtime; email notification tests gracefully report disabled state until configured.
- **Model availability dependence:** Configured `GEMINI_MODEL` must be active and enabled for the project's `GEMINI_API_KEY`; automated integration checks depend on Gemini API quota limits.
