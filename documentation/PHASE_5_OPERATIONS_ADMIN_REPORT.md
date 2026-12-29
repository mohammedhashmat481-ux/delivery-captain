# Phase 5 — Operations Admin Rider & Dispatch Console Report

> **Application:** `apps/operations-admin` (React 19, Vite 6, Tailwind CSS 4, `@dc/ui-tokens`)  
> **Isolation:** Independent DeliveryCaptain Operations Console; Bellary Online Super Admin remains untouched.

---

## 1. Implemented Phase 5 Admin Panels

- **API Client Extensions (`apps/operations-admin/src/api/opsApi.ts`):**
  - Added `listRiders`, `riderDecision` (`approve`, `reject`, `request-information`, `suspend`, `reactivate`), `listUnassignedJobs`, `listEligibleRiders`, `assignJob`, `reassignJob`, and `listDeliveriesQueue` (`active`, `failed`, `returns`).
- **Riders & Onboarding Panel (`AdminRidersPanel` in `src/components/AdminRiderDispatchPanels.tsx`):**
  - Displays rider applications, directory, vehicle type, city, capacity, private KYC document count, onboarding status, and live duty status.
  - Surfaces clear MFA notice when the admin session is not MFA-verified; invokes MFA-gated Approve, Request Info, Reject, Suspend, and Reactivate actions with mandatory reason support.
- **Dispatch Board & Delivery Monitor (`AdminDispatchBoardPanel`):**
  - Sub-tabs for **Unassigned Jobs**, **Active Deliveries**, **Failed Deliveries**, and **Return-to-Seller Queue** with attempt counts and failure reasons.
  - Supports both deterministic **Auto-Assign** and **Manual Assign** rider selection right from the dispatch queue.
- **Navigation (`apps/operations-admin/src/App.tsx`):**
  - Added RBAC-gated tabs: `Riders & Onboarding` (`OPS_RIDERS_MANAGE`) and `Dispatch & Deliveries` (`OPS_ORDERS_READ`).
