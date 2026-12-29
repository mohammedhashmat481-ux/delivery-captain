# Phase 5 — Rider Android Application Report

> **Application:** `apps/rider-android` (React Native 0.76.7 + Expo 52 CNG / Prebuild, TypeScript, Android-first, `@dc/ui-tokens`)  
> **Android APK / Live Device Build Verification:** **`NOT VERIFIED — ANDROID SDK / EMULATOR / EAS BUILD NOT EXECUTED IN LOCAL WINDOWS ENVIRONMENT`** (TypeScript compilation and Vitest unit tests executed and verified).

---

## 1. Real API Integration & Security Foundations

- **API Client (`apps/rider-android/src/api/riderApi.ts`):** Connected to all real `/api/dc/v1/auth/login` and `/api/dc/v1/rider/*` endpoints with structured `RiderApiError` handling for offline and server errors.
- **Hardware Token Storage (`src/storage/secureTokens.ts`):** Preserves `expo-secure-store` Keystore storage (never plaintext `AsyncStorage`).
- **Offline Queue (`src/storage/offlineQueue.ts`):** Preserves FIFO `OfflineMutationQueue` while ensuring contended security mutations (Accept Offer, Verify Customer OTP, POD Completion) require live server confirmation.
- **No Expo Go Assumption:** Retains Expo CNG / Prebuild (`expo-dev-client`, `app.config.ts`, `eas.json`, `plugins/withDeliveryCaptainAndroid.js`).
- **Phase Boundary Enforced:** Zero fake completed deliveries and **zero earnings or payout screens** (deferred to Phase 6).

---

## 2. Complete 17-Screen Operational Inventory (`src/screens/RiderScreens.tsx` & `src/App.tsx`)

1. Rider Login (`LOGIN`)
2. Application & Onboarding Status (`APPLICATION_STATUS`, includes mock phone OTP verification & submit)
3. Rider Profile (`PROFILE`)
4. Document Submission (`DOCUMENTS` -> `dc-private-kyc`)
5. Online / Offline Availability (`AVAILABILITY`, includes Google Play Prominent Disclosure copy)
6. Available Assignments (`ASSIGNMENTS`)
7. Assignment Details (`JOB_DETAIL`)
8. Accept / Reject Job (`ACCEPT_REJECT` with mandatory rejection reason)
9. Navigation Destination Details (`NAVIGATION` — addresses, instructions, explicit local test notice; zero live Maps API)
10. Pickup Confirmation (`PICKUP`)
11. Delivery Details (`DELIVERY_DETAILS`)
12. Customer OTP Verification (`OTP_VERIFY`)
13. Proof of Delivery (`PROOF_OF_DELIVERY`)
14. Failed Delivery (`FAILED_DELIVERY` with mandatory reason)
15. Return-to-Seller Workflow (`RETURN_WORKFLOW`)
16. Delivery History (`HISTORY` — real API completed/returned jobs only)
17. Notifications (`NOTIFICATIONS`)
