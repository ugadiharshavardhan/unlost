# PROJECT_CONTEXT.md

## Project Name
**Reclaim AI — The Autonomous Lost & Found Detective**  
Tagline: *You lose it. AI finds it.*

## Project Objective
Build an AI-powered Lost & Found platform that autonomously matches lost and found items using images, descriptions, timestamps, and locations, verifies ownership, detects suspicious claims, notifies users, and facilitates secure item recovery.

## Architecture Overview
Reclaim AI is built as a modular Next.js App Router application with server-side AI orchestration:
- `app/`: Next.js App Router pages, layouts, and API route handlers.
- `components/`: Reusable UI components and shadcn/ui primitives.
- `lib/`: Core infrastructure clients (`supabase/client.ts`, `supabase/server.ts`, `gemini/client.ts`, `utils.ts`).
- `services/`: Domain service layer for items, claims, notifications, and storage.
- `agents/`: Custom TypeScript agent orchestration for multimodal matching, ownership verification, and fraud/suspicious claim detection.
- `hooks/`: Custom React hooks for client state and Supabase Realtime subscriptions.
- `types/`: Shared TypeScript interfaces and Zod schemas.
- `utils/`: Pure helper functions.

## Technology Stack
- **Framework**: Next.js (App Router) + TypeScript
- **Styling & UI**: Tailwind CSS, shadcn/ui, Lucide React, Framer Motion
- **Backend & Data**: Supabase (PostgreSQL, Auth, Storage, Realtime)
- **AI**: Google Gemini Multimodal API (`@google/genai`) + Custom TypeScript agent orchestration
- **Mapping**: Leaflet + OpenStreetMap
- **Validation**: Zod
- **Deployment**: Vercel

## Implementation Phases
1. **Phase 1 — Project Foundation (Current)**: Next.js, TypeScript, Tailwind CSS, ESLint, shadcn/ui config, directory structure, Supabase & Gemini clients, `.env.example`, `.gitignore`, and project documentation.
2. **Phase 2 — Database Schema & Auth**: Supabase PostgreSQL schema, RLS policies, Storage buckets, and Auth integration.
3. **Phase 3 — Core Item Reporting & Map**: Lost/Found item submission with image upload and Leaflet/OpenStreetMap location picker.
4. **Phase 4 — Autonomous AI Matching & Verification Agents**: Gemini multimodal feature extraction, matching agent, ownership verification Q&A, and suspicious claim detection.
5. **Phase 5 — Realtime Notifications & Recovery Flow**: Supabase Realtime alerts, secure handoff workflow, and dashboard UI polish.

## Permanent Engineering Constraints
- Do not use Docker, Python servers, LangGraph, or unnecessary microservices.
- Do not introduce paid services.
- Never expose private API keys to the browser (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
- Do not hardcode AI responses or fake agent execution results.
- Do not modify unrelated files or remove existing working functionality.
- Do not downgrade dependencies unnecessarily.
- Keep the code modular, strongly typed, and maintainable.
- Validate external inputs and AI-generated outputs with Zod.
- Read `PROJECT_CONTEXT.md` and `IMPLEMENTATION_STATUS.md` before every subsequent implementation phase.
- Update `IMPLEMENTATION_STATUS.md` after completing each phase.
- Run relevant linting, type checking, and build validation after each phase.
