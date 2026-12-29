# Phase 5 — Rider Dispatch & Assignment Engine Report

> **Service:** `DispatchEngineService` (`apps/api/src/modules/local-delivery/dispatch-engine.service.ts`)  
> **Endpoints:** `GET /admin/dispatch/unassigned`, `GET /admin/dispatch/eligible-riders`, `POST /admin/dispatch/:jobId/assign`, `POST /admin/dispatch/:jobId/reassign`, `POST /admin/dispatch/expire-timeouts`

---

## 1. Transparent Deterministic Scoring (Auto-Dispatch)

For each eligible rider, `evaluateRiderEligibility` calculates an auditable score clearly marked `MOCK_HAVERSINE_LOCAL_TEST_ONLY` (zero real maps/GPS claims):

$$\text{score} = 100 - (\text{activeJobs} \times 25) - \text{round}(\text{mockDistanceKm} \times 5) + \min(20, \text{priority} \times 5)$$

- Every assignment stores `selectionReason` and `scoringBreakdownJson` on `RiderAssignment`.
- If zero eligible riders exist during `AUTO` dispatch, returns `{ assigned: false, fallbackToManual: true, reason: 'NO_ELIGIBLE_RIDER_AVAILABLE' }` cleanly.

---

## 2. Concurrency, Idempotency & Timeout Protections

- **Single Active Assignment Guarantee:** PostgreSQL partial unique index `rider_assignments_single_active_per_job_idx` (`ON delivery_job_id WHERE is_active = true`) + `DeliveryJob.version` optimistic concurrency inside `Serializable` transactions guarantee two riders can NEVER hold an active assignment on the same job simultaneously.
- **Manual Dispatch Guardrails:** Manual assignment validates the exact same eligibility criteria — refuses `OFFLINE`, `SUSPENDED`, unapproved, over-capacity, out-of-area, or incompatible-vehicle riders (`400 RIDER_INELIGIBLE_FOR_DISPATCH`).
- **MFA-Protected Reassignment:** `POST /admin/dispatch/:jobId/reassign` requires `@RequireAdminMfa()`, mandatory `reason` (5+ chars), blocks post-pickup reassignment, atomically deactivates the prior assignment (`REASSIGNED`, `isActive = false`), notifies the previous rider, and assigns the replacement in one `Serializable` transaction.
- **Offer Timeout Sweeper:** `expireTimedOutAssignments` marks expired `OFFERED` rows `TIMED_OUT` + `isActive = false` and returns the job to `WAITING_FOR_ASSIGNMENT` with zero dual active assignments.
