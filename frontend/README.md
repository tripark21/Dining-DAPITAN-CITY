# DAPITAN DINE — Web Frontend

Responsive, multi-role web frontend for **DAPITAN DINE** (Dapitan City, Zamboanga del Norte), built with semantic HTML5, modular CSS3 design tokens, and ES2022 JavaScript modules integrated directly with the existing PostgreSQL + Express backend API.

## Architecture & Folder Structure

```text
frontend/
├── .env.example              # Environment template (PORT, API_BASE_URL)
├── .env                      # Local development configuration
├── package.json              # Scripts: start, dev, test
├── server.js                 # Zero-dependency Node HTTP server + dynamic /config.js
├── public/
│   ├── index.html            # SPA shell
│   ├── styles/               # Shared design system (Deep Forest Green, Warm Cream, Muted Gold)
│   │   ├── tokens.css
│   │   ├── base.css
│   │   ├── components.css
│   │   └── layouts.css
│   └── js/
│       ├── main.js           # Router, role route guards, live badge reactivity
│       ├── core/             # config, reactive store + cart, apiClient (JWT refresh & blob media), XSS-safe dom, icons, formatters
│       ├── services/         # 11 modular API services matching verified backend endpoints
│       ├── components/       # navbar, dashboardShell, modal + secure doc viewer, secureMedia, cartDrawer + checkout, notificationsPanel, badges, toast
│       └── pages/            # authPages, customerHome, customerRestaurant, customerVerification, customerTransactions, restaurantDashboard, restaurantCatalog, restaurantOperations, adminPages
└── tests/
    └── frontend.integration.test.mjs
```

## Setup & Running Locally

1. **Ensure the Backend API is running** (default `http://localhost:4000/api/v1`):
   ```powershell
   cd backend
   npm start
   ```

2. **Configure environment** in `frontend/.env` (copy from `.env.example` if needed):
   ```env
   PORT=5173
   API_BASE_URL=http://localhost:4000/api/v1
   ```

3. **Start the Frontend server** (zero external dependencies required):
   ```powershell
   cd frontend
   npm start
   ```

4. Open **`http://localhost:5173`** in your browser.

## Supported Roles & Portals

| Role | Portal Entry | Core Features |
|---|---|---|
| **Public / `CUSTOMER`** | `#/restaurants`, `#/customer/dashboard` | Restaurant discovery & preview modal, dedicated restaurant page, separate restaurant & food reviews, exact-capacity-first table picker with actual table photos, dine-in pre-orders, takeout pickup & restaurant-managed delivery, direct online payment proof upload & resubmission, verification upload, transaction history |
| **`RESTAURANT_OWNER`** | `#/owner/dashboard` | Multi-restaurant onboarding + private business permit upload, profile & gallery images, weekly operating hours & closures, table & photo management, full menu CRUD, online payment accounts & QR upload, manager & staff membership management, reservations, orders, delivery tracking, payment proof verification, cash confirmation, refunds, operational reports |
| **`RESTAURANT_MANAGER`** | `#/manager/dashboard` | Assigned restaurant operations, profile, tables, menu, hours, closures, payment accounts, `RESTAURANT_STAFF` management (restricted from owner/manager privileges), reservations, orders, delivery tracking, payment verification, refunds, reports |
| **`RESTAURANT_STAFF`** | `#/staff/dashboard` | Streamlined shift dashboard, reservations confirm/reject/complete/no-show, incoming orders state machine & delivery tracking, payment proof verification & cash confirmation, live menu item availability toggle only |
| **`SYSTEM_ADMIN`** | `#/admin/dashboard` | Distinct Admin Console: platform counts, user activate/deactivate, customer verification queue with secure ID viewer, restaurant approval queue with secure permit viewer, emergency cancellation (`sp_admin_emergency_cancel`) with lookup & warning confirmation, stale pending reservation expiry, review moderation, and `password_hash`-redacted audit logs |

## Security & Integration Highlights

- **Private Media Security**: Identity documents, business permits, and payment proofs are fetched via authenticated CORS `fetch()` with `Authorization: Bearer <token>` and rendered as in-memory `blob:` URLs—never exposed via public URLs and never blocked by `helmet()`'s default `Cross-Origin-Resource-Policy: same-origin`.
- **No Mock Data or Invented Endpoints**: Every service module calls only verified routes from the Phase 1 Backend Audit.
- **Authoritative Backend Pricing**: Cart subtotals are marked as estimates; final order prices, delivery fees, and totals come strictly from PostgreSQL triggers (`trg_snapshot_order_item` and `trg_recalculate_order_totals`).
- **Non-Gateway Payment Compliance**: Clear payment disclaimers are shown at checkout; transfers go directly to the restaurant's own account with proof verification via `sp_review_payment_proof`.

## Remaining Backend Dependencies / Optional Enhancements

The frontend works end-to-end with the existing backend untouched. If future backend iterations are planned, consider adding:
1. `GET /api/v1/admin/reservations`, `GET /api/v1/admin/orders`, `GET /api/v1/admin/payments` (or `/admin/stats`) for platform-wide admin transaction tables and aggregate counts.
2. `GET /api/v1/reviews/me` for a dedicated Customer "My Reviews" tab, and `GET /api/v1/admin/reviews` for listing all hidden/flagged reviews.
3. `Cross-Origin-Resource-Policy: cross-origin` on public image endpoints if direct `<img>` hotlinking without `fetch()` blob hydration is ever desired.
4. `GET /api/v1/restaurants/:restaurantId/approvals` to display full historical restaurant approval logs.
