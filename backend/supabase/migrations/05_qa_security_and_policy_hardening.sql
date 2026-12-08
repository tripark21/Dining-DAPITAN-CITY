-- =============================================================================
-- Migration 05: QA Security, Integrity & Policy Hardening
-- Covers:
--   P0-03 / P2-07 : Expanded audit_logs triggers for financial, staff & policy tables
--   P0-04         : Immutable delivery_address_snapshot jsonb on orders
--   P0-05         : token_version column on users for server-side JWT revocation
--   P1-01         : sp_create_order blocks past reservations & snapshots delivery address
--   P1-02         : sp_review_payment_proof blocks approving payment on CANCELLED/REJECTED orders
--   P1-07 / P1-08 : sp_create_reservation enforces exact-capacity-first & anti-hoarding limits
-- =============================================================================

-- 1. P0-05: Token revocation version on users
ALTER TABLE dapitan_dine.users
  ADD COLUMN IF NOT EXISTS token_version integer NOT NULL DEFAULT 1;

-- 2. P0-04: Immutable delivery address snapshot on orders
ALTER TABLE dapitan_dine.orders
  ADD COLUMN IF NOT EXISTS delivery_address_snapshot jsonb;

-- Backfill any existing DELIVERY orders that have a delivery_address_id but no snapshot yet
UPDATE dapitan_dine.orders o
SET delivery_address_snapshot = jsonb_build_object(
      'delivery_address_id', da.delivery_address_id,
      'recipient_name', da.recipient_name,
      'recipient_mobile', da.recipient_mobile,
      'address_line', da.address_line,
      'barangay', da.barangay,
      'city', da.city,
      'province', da.province,
      'landmark', da.landmark,
      'delivery_instructions', da.delivery_instructions
    )
FROM dapitan_dine.delivery_addresses da
WHERE o.delivery_address_id = da.delivery_address_id
  AND o.delivery_address_snapshot IS NULL;

-- 3. Performance indexes for anti-hoarding & expiry queries
CREATE INDEX IF NOT EXISTS idx_res_customer_active_window
  ON dapitan_dine.reservations (customer_id, starts_at, ends_at)
  WHERE status IN ('PENDING', 'CONFIRMED');

CREATE INDEX IF NOT EXISTS idx_orders_pending_created
  ON dapitan_dine.orders (status, created_at)
  WHERE status = 'PENDING';

-- 4. P0-03 & P2-07: Expand audit_logs triggers to critical security, financial & operational tables
DROP TRIGGER IF EXISTS trg_audit_restaurant_payment_methods ON dapitan_dine.restaurant_payment_methods;
CREATE TRIGGER trg_audit_restaurant_payment_methods
  AFTER INSERT OR UPDATE OR DELETE ON dapitan_dine.restaurant_payment_methods
  FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('restaurant_payment_method_id');

DROP TRIGGER IF EXISTS trg_audit_restaurant_memberships ON dapitan_dine.restaurant_memberships;
CREATE TRIGGER trg_audit_restaurant_memberships
  AFTER INSERT OR UPDATE OR DELETE ON dapitan_dine.restaurant_memberships
  FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('membership_id');

DROP TRIGGER IF EXISTS trg_audit_verification_records ON dapitan_dine.verification_records;
CREATE TRIGGER trg_audit_verification_records
  AFTER INSERT OR UPDATE OR DELETE ON dapitan_dine.verification_records
  FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('verification_record_id');

DROP TRIGGER IF EXISTS trg_audit_menu_items ON dapitan_dine.menu_items;
CREATE TRIGGER trg_audit_menu_items
  AFTER INSERT OR UPDATE OR DELETE ON dapitan_dine.menu_items
  FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('menu_item_id');

DROP TRIGGER IF EXISTS trg_audit_restaurant_operating_hours ON dapitan_dine.restaurant_operating_hours;
CREATE TRIGGER trg_audit_restaurant_operating_hours
  AFTER INSERT OR UPDATE OR DELETE ON dapitan_dine.restaurant_operating_hours
  FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('operating_hour_id');

DROP TRIGGER IF EXISTS trg_audit_restaurant_closures ON dapitan_dine.restaurant_closures;
CREATE TRIGGER trg_audit_restaurant_closures
  AFTER INSERT OR UPDATE OR DELETE ON dapitan_dine.restaurant_closures
  FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('closure_id');

DROP TRIGGER IF EXISTS trg_audit_payment_proofs ON dapitan_dine.payment_proofs;
CREATE TRIGGER trg_audit_payment_proofs
  AFTER INSERT OR UPDATE OR DELETE ON dapitan_dine.payment_proofs
  FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('payment_proof_id');

-- 5. P1-01 & P0-04: Harden sp_create_order (require future reservation ends_at + snapshot delivery address)
CREATE OR REPLACE PROCEDURE dapitan_dine.sp_create_order(
  IN p_customer_id uuid,
  IN p_restaurant_id uuid,
  IN p_order_type dapitan_dine.order_type,
  IN p_fulfillment dapitan_dine.fulfillment_type,
  IN p_reservation_id uuid,
  IN p_delivery_address_id uuid,
  IN p_delivery_fee numeric,
  IN p_customer_notes text,
  INOUT p_order_id uuid DEFAULT NULL::uuid
)
LANGUAGE plpgsql
SET search_path TO 'dapitan_dine', 'pg_catalog'
AS $$
DECLARE
    v_address_snapshot jsonb := NULL;
BEGIN
    IF p_customer_id IS NULL OR p_restaurant_id IS NULL
       OR p_order_type IS NULL OR p_fulfillment IS NULL THEN
        RAISE EXCEPTION 'Customer, restaurant, order type, and fulfillment are required.';
    END IF;
    IF NOT EXISTS (
        SELECT 1
        FROM dapitan_dine.users u
        WHERE u.user_id = p_customer_id
          AND u.role = 'CUSTOMER'
          AND u.is_active
          AND u.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Customer account is not active.';
    END IF;
    -- The most recent verification attempt must be approved.
    IF NOT EXISTS (
        SELECT 1
        FROM (
            SELECT vr.status
            FROM dapitan_dine.verification_records vr
            WHERE vr.customer_id = p_customer_id
            ORDER BY vr.created_at DESC, vr.verification_record_id DESC
            LIMIT 1
        ) latest_verification
        WHERE latest_verification.status = 'APPROVED'
    ) THEN
        RAISE EXCEPTION 'The latest customer identity verification must be approved.';
    END IF;
    IF NOT EXISTS (
        SELECT 1
        FROM dapitan_dine.restaurants r
        WHERE r.restaurant_id = p_restaurant_id
          AND r.status = 'APPROVED'
          AND r.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Restaurant is not approved.';
    END IF;
    IF p_order_type = 'DINE_IN' THEN
        IF p_fulfillment <> 'DINE_IN'
           OR p_reservation_id IS NULL
           OR p_delivery_address_id IS NOT NULL
           OR NOT EXISTS (
                SELECT 1
                FROM dapitan_dine.reservations r
                WHERE r.reservation_id = p_reservation_id
                  AND r.customer_id = p_customer_id
                  AND r.restaurant_id = p_restaurant_id
                  AND r.status IN ('PENDING', 'CONFIRMED')
                  AND r.ends_at > now()
           ) THEN
            RAISE EXCEPTION 'Dine-in pre-orders require an active upcoming reservation and cannot use a delivery address.';
        END IF;
    ELSIF p_order_type = 'TAKEOUT' THEN
        IF p_fulfillment NOT IN ('PICKUP', 'DELIVERY')
           OR p_reservation_id IS NOT NULL THEN
            RAISE EXCEPTION 'Takeout must use pickup or delivery without a reservation.';
        END IF;
        IF p_fulfillment = 'DELIVERY' THEN
            IF p_delivery_address_id IS NULL THEN
                RAISE EXCEPTION 'Delivery address required.';
            END IF;
            SELECT jsonb_build_object(
                'delivery_address_id', da.delivery_address_id,
                'recipient_name', da.recipient_name,
                'recipient_mobile', da.recipient_mobile,
                'address_line', da.address_line,
                'barangay', da.barangay,
                'city', da.city,
                'province', da.province,
                'landmark', da.landmark,
                'delivery_instructions', da.delivery_instructions
            )
            INTO v_address_snapshot
            FROM dapitan_dine.delivery_addresses da
            WHERE da.delivery_address_id = p_delivery_address_id
              AND da.customer_id = p_customer_id;

            IF v_address_snapshot IS NULL THEN
                RAISE EXCEPTION 'Delivery address does not belong to this customer.';
            END IF;
        ELSIF p_delivery_address_id IS NOT NULL THEN
            RAISE EXCEPTION 'A delivery address must not be supplied for pickup orders.';
        END IF;
    ELSE
        RAISE EXCEPTION 'Unsupported order type.';
    END IF;
    IF p_delivery_fee IS NULL OR p_delivery_fee < 0 THEN
        RAISE EXCEPTION 'Invalid delivery fee.';
    END IF;
    INSERT INTO dapitan_dine.orders (
        restaurant_id,
        customer_id,
        reservation_id,
        order_type,
        fulfillment,
        delivery_address_id,
        delivery_address_snapshot,
        delivery_fee,
        customer_notes
    )
    VALUES (
        p_restaurant_id,
        p_customer_id,
        p_reservation_id,
        p_order_type,
        p_fulfillment,
        p_delivery_address_id,
        v_address_snapshot,
        p_delivery_fee,
        p_customer_notes
    )
    RETURNING order_id INTO p_order_id;
END;
$$;

-- 6. P1-07 & P1-08: Harden sp_create_reservation (exact-capacity-first + anti-hoarding caps)
CREATE OR REPLACE PROCEDURE dapitan_dine.sp_create_reservation(
  IN p_customer_id uuid,
  IN p_restaurant_id uuid,
  IN p_table_id uuid,
  IN p_guest_count integer,
  IN p_starts_at timestamp with time zone,
  IN p_ends_at timestamp with time zone,
  IN p_customer_notes text,
  INOUT p_reservation_id uuid DEFAULT NULL::uuid
)
LANGUAGE plpgsql
SET search_path TO 'dapitan_dine', 'pg_catalog'
AS $$
DECLARE
    v_capacity integer;
    v_min_available_capacity integer;
    v_pending_count integer;
    v_same_day_count integer;
BEGIN
    IF p_customer_id IS NULL OR p_restaurant_id IS NULL OR p_table_id IS NULL THEN
        RAISE EXCEPTION 'Customer, restaurant, and table are required.';
    END IF;
    IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at THEN
        RAISE EXCEPTION 'Reservation end time must be later than its start time.';
    END IF;
    -- Lock the customer row briefly to serialize concurrent anti-hoarding checks for this customer.
    PERFORM 1
    FROM dapitan_dine.users u
    WHERE u.user_id = p_customer_id
      AND u.role = 'CUSTOMER'
      AND u.is_active
      AND u.deleted_at IS NULL
    FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Customer account is not active.';
    END IF;
    -- The most recent verification attempt must be approved.
    IF NOT EXISTS (
        SELECT 1
        FROM (
            SELECT vr.status
            FROM dapitan_dine.verification_records vr
            WHERE vr.customer_id = p_customer_id
            ORDER BY vr.created_at DESC, vr.verification_record_id DESC
            LIMIT 1
        ) latest_verification
        WHERE latest_verification.status = 'APPROVED'
    ) THEN
        RAISE EXCEPTION 'The latest customer identity verification must be approved.';
    END IF;
    IF NOT EXISTS (
        SELECT 1
        FROM dapitan_dine.restaurants r
        WHERE r.restaurant_id = p_restaurant_id
          AND r.status = 'APPROVED'
          AND r.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'Restaurant is not approved.';
    END IF;

    -- P1-08 Anti-Hoarding Rule 1: Customer cannot hold two overlapping active reservations.
    IF EXISTS (
        SELECT 1
        FROM dapitan_dine.reservations r
        WHERE r.customer_id = p_customer_id
          AND r.status IN ('PENDING', 'CONFIRMED')
          AND tstzrange(r.starts_at, r.ends_at, '[)') && tstzrange(p_starts_at, p_ends_at, '[)')
    ) THEN
        RAISE EXCEPTION 'You already have an active reservation during this time slot.';
    END IF;

    -- P1-08 Anti-Hoarding Rule 2: Cap concurrent PENDING reservations per customer at 2.
    SELECT COUNT(*)
    INTO v_pending_count
    FROM dapitan_dine.reservations r
    WHERE r.customer_id = p_customer_id
      AND r.status = 'PENDING'
      AND r.ends_at > now();

    IF v_pending_count >= 2 THEN
        RAISE EXCEPTION 'You already have 2 pending reservations awaiting confirmation. Please wait for a response or cancel one before creating another.';
    END IF;

    -- P1-08 Anti-Hoarding Rule 3: Cap active reservations on the same Manila calendar day at 3.
    SELECT COUNT(*)
    INTO v_same_day_count
    FROM dapitan_dine.reservations r
    WHERE r.customer_id = p_customer_id
      AND r.status IN ('PENDING', 'CONFIRMED')
      AND (r.starts_at AT TIME ZONE 'Asia/Manila')::date = (p_starts_at AT TIME ZONE 'Asia/Manila')::date;

    IF v_same_day_count >= 3 THEN
        RAISE EXCEPTION 'You have reached the daily limit of 3 active reservations for this date.';
    END IF;

    -- Lock selected table row to prevent double-booking races.
    SELECT rt.capacity
    INTO v_capacity
    FROM dapitan_dine.restaurant_tables rt
    WHERE rt.table_id = p_table_id
      AND rt.restaurant_id = p_restaurant_id
      AND rt.is_active
    FOR UPDATE;

    IF v_capacity IS NULL THEN
        RAISE EXCEPTION 'Selected table is unavailable or belongs to another restaurant.';
    END IF;
    IF p_guest_count IS NULL OR p_guest_count <= 0 OR p_guest_count > v_capacity THEN
        RAISE EXCEPTION 'Guest count exceeds table capacity or is invalid.';
    END IF;
    IF NOT dapitan_dine.fn_table_is_available(
        p_table_id,
        p_starts_at,
        p_ends_at,
        NULL
    ) THEN
        RAISE EXCEPTION 'Selected table is already reserved for this time.';
    END IF;

    -- P1-07 Exact-Capacity-First Rule: Require choosing from the smallest available fitting capacity tier.
    SELECT MIN(rt.capacity)
    INTO v_min_available_capacity
    FROM dapitan_dine.restaurant_tables rt
    WHERE rt.restaurant_id = p_restaurant_id
      AND rt.is_active
      AND rt.capacity >= p_guest_count
      AND dapitan_dine.fn_table_is_available(rt.table_id, p_starts_at, p_ends_at, NULL);

    IF v_min_available_capacity IS NOT NULL AND v_capacity > v_min_available_capacity THEN
        RAISE EXCEPTION
            'Exact-capacity policy: please select an available %-seat table for % guest(s) before booking larger tables.',
            v_min_available_capacity,
            p_guest_count;
    END IF;

    INSERT INTO dapitan_dine.reservations (
        restaurant_id,
        customer_id,
        table_id,
        guest_count,
        starts_at,
        ends_at,
        customer_notes
    )
    VALUES (
        p_restaurant_id,
        p_customer_id,
        p_table_id,
        p_guest_count,
        p_starts_at,
        p_ends_at,
        p_customer_notes
    )
    RETURNING reservation_id INTO p_reservation_id;
END;
$$;

-- 7. P1-02: Harden sp_review_payment_proof (block approving payment for CANCELLED/REJECTED orders)
CREATE OR REPLACE PROCEDURE dapitan_dine.sp_review_payment_proof(
  IN p_payment_proof_id uuid,
  IN p_staff_user_id uuid,
  IN p_approve boolean,
  IN p_amount_confirmed numeric,
  IN p_remarks text
)
LANGUAGE plpgsql
SET search_path TO 'dapitan_dine', 'pg_catalog'
AS $$
DECLARE
    v_payment_id uuid;
    v_restaurant_id uuid;
    v_amount_expected numeric;
    v_payment_status dapitan_dine.payment_status;
    v_order_status dapitan_dine.order_status;
    v_restaurant_status dapitan_dine.restaurant_status;
BEGIN
    IF p_payment_proof_id IS NULL OR p_staff_user_id IS NULL THEN
        RAISE EXCEPTION 'Payment proof and reviewing staff member are required.';
    END IF;
    IF p_approve IS NULL THEN
        RAISE EXCEPTION 'A payment approval or rejection decision is required.';
    END IF;
    SELECT
        pp.payment_id,
        p.restaurant_id,
        p.amount_expected,
        p.status,
        o.status,
        r.status
    INTO
        v_payment_id,
        v_restaurant_id,
        v_amount_expected,
        v_payment_status,
        v_order_status,
        v_restaurant_status
    FROM dapitan_dine.payment_proofs pp
    JOIN dapitan_dine.payments p
      ON p.payment_id = pp.payment_id
    JOIN dapitan_dine.orders o
      ON o.order_id = p.order_id
    JOIN dapitan_dine.restaurants r
      ON r.restaurant_id = p.restaurant_id
    WHERE pp.payment_proof_id = p_payment_proof_id
      AND pp.status = 'SUBMITTED'
    FOR UPDATE OF pp, p, o;

    IF v_payment_id IS NULL THEN
        RAISE EXCEPTION 'Submitted proof not found or already reviewed.';
    END IF;
    IF v_payment_status <> 'AWAITING_VERIFICATION' THEN
        RAISE EXCEPTION 'Payment is not awaiting verification.';
    END IF;
    IF v_restaurant_status IN ('SUSPENDED', 'INACTIVE') THEN
        RAISE EXCEPTION 'Restaurant operations are currently suspended.';
    END IF;
    IF p_approve AND v_order_status IN ('CANCELLED', 'REJECTED') THEN
        RAISE EXCEPTION 'Cannot verify payment proof for a % order.', v_order_status;
    END IF;
    IF NOT EXISTS (
        SELECT 1
        FROM dapitan_dine.restaurant_memberships rm
        JOIN dapitan_dine.users u
          ON u.user_id = rm.user_id
        WHERE rm.restaurant_id = v_restaurant_id
          AND rm.user_id = p_staff_user_id
          AND rm.is_active
          AND rm.member_role IN (
              'RESTAURANT_OWNER',
              'RESTAURANT_MANAGER',
              'RESTAURANT_STAFF'
          )
          AND u.role = rm.member_role
          AND u.is_active
          AND u.deleted_at IS NULL
    ) THEN
        RAISE EXCEPTION 'An active authorized member of this restaurant is required.';
    END IF;
    IF p_approve THEN
        -- Full payment only: no partial or overpayment confirmation.
        IF p_amount_confirmed IS NULL
           OR p_amount_confirmed IS DISTINCT FROM v_amount_expected THEN
            RAISE EXCEPTION
                'Confirmed amount must exactly match the full expected payment amount (%).',
                v_amount_expected;
        END IF;
        UPDATE dapitan_dine.payment_proofs
        SET status = 'VERIFIED',
            reviewed_by = p_staff_user_id,
            reviewed_at = now(),
            review_remarks = p_remarks
        WHERE payment_proof_id = p_payment_proof_id;
        UPDATE dapitan_dine.payments
        SET status = 'VERIFIED',
            amount_confirmed = p_amount_confirmed,
            verified_by = p_staff_user_id,
            verified_at = now(),
            review_remarks = p_remarks,
            updated_at = now()
        WHERE payment_id = v_payment_id;
    ELSE
        IF p_remarks IS NULL OR length(trim(p_remarks)) < 5 THEN
            RAISE EXCEPTION 'A meaningful reason is required when rejecting payment proof.';
        END IF;
        UPDATE dapitan_dine.payment_proofs
        SET status = 'REJECTED',
            reviewed_by = p_staff_user_id,
            reviewed_at = now(),
            review_remarks = p_remarks
        WHERE payment_proof_id = p_payment_proof_id;
        UPDATE dapitan_dine.payments
        SET status = 'REJECTED',
            verified_by = p_staff_user_id,
            verified_at = now(),
            review_remarks = p_remarks,
            updated_at = now()
        WHERE payment_id = v_payment_id;
    END IF;
END;
$$;
