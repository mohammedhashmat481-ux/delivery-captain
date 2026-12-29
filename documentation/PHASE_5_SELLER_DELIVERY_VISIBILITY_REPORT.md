# Phase 5 — Seller Delivery Visibility Report

> **Backend Endpoints:** `GET /api/dc/v1/seller/delivery-jobs`, `GET /api/dc/v1/seller/delivery-jobs/:jobId`  
> **Frontend Component:** `apps/seller-web/src/components/SellerDeliveryPanel.tsx` (`Delivery Tracking` tab in `apps/seller-web/src/App.tsx`)

---

## 1. Read-Only Tenant-Isolated Delivery Visibility

Sellers receive strictly scoped, read-only operational visibility into local delivery jobs belonging to their own seller tenant (and assigned branches for Branch Managers):

- Displays: `jobType`, `status`, rider assignment status, sanitized `riderSummary` (`riderCode`, `displayName`, `vehicleType` only), pickup confirmation (`pickupConfirmed`, `pickedUpAt`), delivery completion (`deliveredAt`), and failed delivery / return-to-seller status (`failureReason`, `failureNote`, `returnInitiatedAt`, `returnedToSellerAt`, `attemptCount`).
- **Strictly Prohibited for Sellers:**
  - Cannot assign or reassign riders (zero mutation controls or endpoints).
  - Cannot view another seller's delivery jobs (`404 SELLER_DELIVERY_JOB_NOT_FOUND`).
  - Cannot access private rider KYC documents (`403`) or private customer POD photographs (`403 PRIVATE_PROOF_ACCESS_DENIED`).
  - Cannot view rider phone numbers, emergency contacts, or internal admin notes.
