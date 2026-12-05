# Dapitan Dine Backend API

Production-ready TypeScript + Express + PostgreSQL (`pg`) REST API built specifically for the `dapitan_dine` PostgreSQL 14+ schema (`DAPITAN_DINE_UPDATED_DATABASE_SCHEMA.sql`).

## MVC Architecture

The backend follows a layered **Model–View–Controller (MVC)** structure under `src/`:

```text
src/
├── app.ts                 # Express app setup, security middleware, /api/v1 mount
├── server.ts              # Bootstrap, DB readiness check, graceful shutdown
├── config/                # Environment parsing & configurable business policies
├── db/                    # PostgreSQL pool & transactional session helpers
├── middleware/            # Auth, RBAC, Multer upload, and error middleware
├── routes/                # Declarative Express routers mapping paths to controllers
│   └── index.ts           # Central /api/v1 router registry
├── controllers/           # HTTP request orchestration, authz & domain workflows
├── models/                # PostgreSQL queries, views, row locks & stored procedures
├── views/                 # JSON response presenters, numeric coercion & redaction
├── validators/            # Zod schemas for request bodies and query parameters
├── services/              # Cross-cutting services (JWT/bcrypt, storage, notifications)
├── types/                 # Shared TypeScript domain types & Express augmentations
├── utils/                 # AppError, asyncHandler, pgError mapper, validation helpers
└── scripts/               # Standalone schema init and admin seeding scripts
```

- **Routes (`src/routes/`)**: Thin route declarations binding middleware (`authenticate`, `requireRole`, `requireRestaurantMember`, `upload*`) to controller handlers.
- **Controllers (`src/controllers/`)**: Parse/validate inputs via `src/validators/`, enforce workflow rules and transaction boundaries, invoke Models and Services, and emit HTTP responses formatted by Views.
- **Models (`src/models/`)**: Encapsulate all PostgreSQL queries, `FOR UPDATE` locks, SQL views, and stored procedure calls with zero Express coupling.
- **Views (`src/views/`)**: Format REST JSON responses, attach media/download URLs, coerce PostgreSQL numeric strings, redact sensitive fields in audit logs, and standardize pagination and error envelopes.

## Core Architecture & Guarantees

- **Direct PostgreSQL & Supabase Supavisor Integration**: Uses `pg` with SSL support and `SET LOCAL search_path TO dapitan_dine, public, extensions` + `SELECT set_config('app.user_id', $1, true)` inside every transactional write, and safe `search_path` management across Direct, Supavisor Session Pooler (`:5432`), and Supavisor Transaction Pooler (`:6543`) without unsupported startup `options`. All triggers (`fn_audit_row_change`, `fn_log_*_status`, `fn_guard_*_cancellation`, `fn_snapshot_order_item`, `fn_recalculate_order_totals`) and functions (`fn_current_user_id`, `fn_is_restaurant_member`, `fn_table_is_available`, `fn_restaurant_average_rating`, `fn_food_average_rating`) work accurately under connection pooling.
- **Stored Procedures Used Directly**:
  - `sp_create_reservation`
  - `sp_customer_cancel_reservation`
  - `sp_create_order`
  - `sp_customer_cancel_order`
  - `sp_review_payment_proof`
  - `sp_admin_emergency_cancel`
- **Public & Reporting Views**: Uses `vw_public_restaurants`, `vw_public_menu_items`, `vw_restaurant_reservations`, `vw_restaurant_orders`, and `vw_restaurant_payment_summary` (all configured with `security_invoker = true`).
- **Private Object/File Storage (Supabase Storage or Local Disk)**: Identity documents, business permits, payment proofs, QR codes, and images are stored with UUID-based opaque storage keys in either a private **Supabase Storage** bucket (`STORAGE_DRIVER=supabase`, `SUPABASE_STORAGE_BUCKET=dapitan-dine-private`) or local disk (`STORAGE_DRIVER=local`, `STORAGE_ROOT`); only `storage_key` is stored in PostgreSQL and all downloads flow through the Express REST API enforcing strict RBAC and ownership checks.

## Supabase Setup

1. Use `.env.supabase.example` as a template for `backend/.env`:
   - Set `DATABASE_URL` to your Supabase **Session Pooler (`:5432`, IPv4 — recommended for persistent Express servers)** or **Transaction Pooler (`:6543`, IPv4)** URI from **Supabase Dashboard → Connect**.
   - Set `DB_SSL=true` and `DB_POOL_MODE=auto` (auto-detects `:6543` transaction mode vs `:5432` session mode).
   - Set `SUPABASE_URL`, `SUPABASE_SECRET_KEY` (server-side `sb_secret_...` key; never expose to browsers), `SUPABASE_STORAGE_BUCKET=dapitan-dine-private`, and `STORAGE_DRIVER=supabase`.
2. Schema migrations live in `DAPITAN_DINE_UPDATED_DATABASE_SCHEMA.sql` (root) and `backend/supabase/migrations/` (including `btree_gist` in `extensions`, immutable function `search_path`, `security_invoker` views, RLS + private schema revocation for `anon`/`authenticated`, and the private Storage bucket).
3. Seed the initial `SYSTEM_ADMIN` account once `DATABASE_URL` points to Supabase:
   ```bash
   npm run build
   npm run db:seed-admin
   ```
- **Configurable Business Policies**: Reservation duration bounds, advance-booking window, pending expiry timeout, operating-hour enforcement, delivery coverage, and default delivery fee are all configurable via environment variables (see `.env.example`) and exposed at `GET /api/v1/policies`.

## Quick Start

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` with your PostgreSQL `DATABASE_URL` and strong JWT secrets.

2. Install dependencies & compile TypeScript:
   ```bash
   npm install
   npm run build
   ```

3. Initialize the `dapitan_dine` schema in your PostgreSQL database:
   ```bash
   npm run db:init
   ```

4. Seed the initial `SYSTEM_ADMIN` account:
   ```bash
   npm run db:seed-admin
   ```

5. Start the API server:
   ```bash
   npm start
   ```

## Running the Integration Tests

Point `DATABASE_URL` to a dedicated empty test database (the test suite resets the `dapitan_dine` schema before running):

```bash
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/dapitan_dine_test npm test
```

## API Endpoint Overview (`/api/v1`)

| Domain | Endpoints |
| --- | --- |
| **System** | `GET /health`, `GET /policies` |
| **Auth** | `POST /auth/register`, `POST /auth/login`, `POST /auth/refresh`, `GET /auth/me`, `PATCH /auth/me`, `POST /auth/change-password` |
| **Verification** | `POST /verifications/documents`, `GET /verifications/me`, `GET /verifications/documents/:documentId/file` |
| **Delivery Addresses** | `GET /delivery-addresses`, `POST /delivery-addresses`, `PATCH /delivery-addresses/:addressId`, `DELETE /delivery-addresses/:addressId` |
| **Restaurants** | `GET /restaurants`, `GET /restaurants/mine`, `POST /restaurants`, `GET /restaurants/:restaurantId`, `PATCH /restaurants/:restaurantId`, `POST/DELETE/GET /restaurants/:restaurantId/images...`, `POST/GET /restaurants/:restaurantId/business-documents...`, `GET/PUT /restaurants/:restaurantId/operating-hours`, `GET/POST/DELETE /restaurants/:restaurantId/closures...`, `GET/POST/PATCH /restaurants/:restaurantId/staff...` |
| **Tables** | `GET/POST/PATCH/DELETE /restaurants/:restaurantId/tables...`, `POST/DELETE/GET .../tables/:tableId/images...` |
| **Menu** | `GET/POST/PATCH/DELETE /restaurants/:restaurantId/menu/categories...`, `GET/POST/PATCH/DELETE /restaurants/:restaurantId/menu/items...`, `POST/DELETE/GET .../items/:menuItemId/images...` |
| **Payment Methods** | `GET/POST/PATCH /restaurants/:restaurantId/payment-methods...`, `GET .../payment-methods/:methodId/qr` |
| **Reservations** | `POST /reservations`, `GET /reservations/me`, `GET /reservations/restaurant/:restaurantId`, `GET /reservations/:reservationId`, `POST /reservations/:reservationId/cancel`, `PATCH /reservations/:reservationId/status` |
| **Orders & Delivery** | `POST /orders`, `GET /orders/me`, `GET /orders/restaurant/:restaurantId`, `GET /orders/:orderId`, `POST /orders/:orderId/cancel`, `PATCH /orders/:orderId/status`, `PATCH /orders/:orderId/delivery` |
| **Payments** | `POST/GET /payments/orders/:orderId`, `GET /payments/restaurant/:restaurantId`, `POST /payments/:paymentId/proofs`, `GET /payments/:paymentId/proofs/:proofId/file`, `POST /payments/proofs/:proofId/review`, `POST /payments/:paymentId/confirm-cash`, `POST /payments/:paymentId/refund` |
| **Reviews** | `POST /reviews/restaurants`, `GET /reviews/restaurants/:restaurantId`, `POST /reviews/food`, `GET /reviews/menu-items/:menuItemId` |
| **Notifications** | `GET /notifications`, `PATCH /notifications/:notificationId/read`, `POST /notifications/read-all` |
| **Admin** | `GET /admin/users`, `PATCH /admin/users/:userId/status`, `GET /admin/verifications`, `POST /admin/verifications/:verificationRecordId/review`, `GET /admin/restaurants`, `POST /admin/restaurants/:restaurantId/decision`, `POST /admin/emergency-cancel`, `POST /admin/reservations/expire-pending`, `POST /admin/reviews/:reviewType/:reviewId/moderate`, `GET /admin/audit-logs` |
