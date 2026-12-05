SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
        EXECUTE 'CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions';
    ELSE
        EXECUTE 'CREATE EXTENSION IF NOT EXISTS btree_gist';
    END IF;
END $$;
SELECT pg_catalog.set_config('search_path', 'dapitan_dine, public, extensions', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;
CREATE SCHEMA IF NOT EXISTS dapitan_dine;
CREATE TYPE dapitan_dine.account_role AS ENUM (
    'CUSTOMER',
    'RESTAURANT_OWNER',
    'RESTAURANT_MANAGER',
    'RESTAURANT_STAFF',
    'SYSTEM_ADMIN'
);
CREATE TYPE dapitan_dine.admin_cancellation_target AS ENUM (
    'RESERVATION',
    'ORDER'
);
CREATE TYPE dapitan_dine.fulfillment_type AS ENUM (
    'DINE_IN',
    'PICKUP',
    'DELIVERY'
);
CREATE TYPE dapitan_dine.order_status AS ENUM (
    'PENDING',
    'CONFIRMED',
    'PREPARING',
    'READY',
    'OUT_FOR_DELIVERY',
    'COMPLETED',
    'REJECTED',
    'CANCELLED'
);
CREATE TYPE dapitan_dine.order_type AS ENUM (
    'DINE_IN',
    'TAKEOUT'
);
CREATE TYPE dapitan_dine.payment_method_type AS ENUM (
    'CASH',
    'ONLINE'
);
CREATE TYPE dapitan_dine.payment_status AS ENUM (
    'UNPAID',
    'AWAITING_VERIFICATION',
    'VERIFIED',
    'REJECTED',
    'CASH_RECEIVED',
    'REFUNDED'
);
CREATE TYPE dapitan_dine.proof_status AS ENUM (
    'SUBMITTED',
    'VERIFIED',
    'REJECTED'
);
CREATE TYPE dapitan_dine.reservation_status AS ENUM (
    'PENDING',
    'CONFIRMED',
    'REJECTED',
    'CANCELLED',
    'COMPLETED',
    'NO_SHOW'
);
CREATE TYPE dapitan_dine.restaurant_status AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'SUSPENDED',
    'INACTIVE'
);
CREATE TYPE dapitan_dine.review_status AS ENUM (
    'VISIBLE',
    'HIDDEN',
    'UNDER_REVIEW'
);
CREATE TYPE dapitan_dine.verification_status AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'RESUBMISSION_REQUIRED'
);
CREATE FUNCTION dapitan_dine.fn_audit_row_change() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
DECLARE v_old jsonb; v_new jsonb; v_id text;
BEGIN
 IF TG_OP='INSERT' THEN v_new:=to_jsonb(NEW); v_id:=v_new->>TG_ARGV[0];
 ELSIF TG_OP='UPDATE' THEN v_old:=to_jsonb(OLD); v_new:=to_jsonb(NEW); v_id:=v_new->>TG_ARGV[0];
 ELSE v_old:=to_jsonb(OLD); v_id:=v_old->>TG_ARGV[0]; END IF;
 INSERT INTO audit_logs(table_name,operation,record_id,changed_by,old_data,new_data)
 VALUES(TG_TABLE_NAME,TG_OP,v_id,fn_current_user_id(),v_old,v_new);
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_current_user_id() RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$ SELECT NULLIF(current_setting('app.user_id',true),'')::uuid; $$;
CREATE FUNCTION dapitan_dine.fn_food_average_rating(p_menu_item_id uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
 SELECT COALESCE(ROUND(AVG(rating)::numeric,2),0.00)
 FROM food_reviews WHERE menu_item_id=p_menu_item_id AND status='VISIBLE';
$$;
CREATE FUNCTION dapitan_dine.fn_guard_order_cancellation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
DECLARE v_admin_ok boolean;
BEGIN
 IF OLD.status <> 'CANCELLED' AND NEW.status = 'CANCELLED' THEN
  IF OLD.status = 'PENDING' AND NEW.cancelled_by = OLD.customer_id THEN
   RETURN NEW;
  END IF;
  SELECT EXISTS(SELECT 1 FROM users
   WHERE user_id=NEW.admin_intervened_by AND role='SYSTEM_ADMIN' AND is_active)
   AND NEW.admin_intervention_reason IS NOT NULL
   AND length(trim(NEW.admin_intervention_reason)) >= 5
   INTO v_admin_ok;
  IF NOT v_admin_ok THEN
   RAISE EXCEPTION 'Only the customer may cancel a pending order; confirmed/accepted orders require documented administrator emergency intervention.';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_guard_reservation_cancellation() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
DECLARE v_admin_ok boolean;
BEGIN
 IF OLD.status <> 'CANCELLED' AND NEW.status = 'CANCELLED' THEN
  IF OLD.status = 'PENDING' AND NEW.cancelled_by = OLD.customer_id THEN
   RETURN NEW;
  END IF;
  SELECT EXISTS(SELECT 1 FROM users
   WHERE user_id=NEW.admin_intervened_by AND role='SYSTEM_ADMIN' AND is_active)
   AND NEW.admin_intervention_reason IS NOT NULL
   AND length(trim(NEW.admin_intervention_reason)) >= 5
   INTO v_admin_ok;
  IF NOT v_admin_ok THEN
   RAISE EXCEPTION 'Only the customer may cancel a pending reservation; confirmed reservations require documented administrator emergency intervention.';
  END IF;
 END IF;
 RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_is_restaurant_member(p_restaurant_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
 SELECT EXISTS(SELECT 1 FROM restaurant_memberships
  WHERE restaurant_id=p_restaurant_id AND user_id=fn_current_user_id() AND is_active);
$$;
CREATE FUNCTION dapitan_dine.fn_log_order_status() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  INSERT INTO order_status_history(order_id,old_status,new_status,changed_by,change_reason)
  VALUES(NEW.order_id,CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.status END,
   NEW.status,fn_current_user_id(),NEW.cancellation_reason);
 END IF; RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_log_payment_status() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  INSERT INTO payment_status_history(payment_id,old_status,new_status,changed_by,change_reason)
  VALUES(NEW.payment_id,CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.status END,
   NEW.status,fn_current_user_id(),NEW.review_remarks);
 END IF; RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_log_reservation_status() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
BEGIN
 IF TG_OP='INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
  INSERT INTO reservation_status_history(reservation_id,old_status,new_status,changed_by,change_reason)
  VALUES(NEW.reservation_id,CASE WHEN TG_OP='INSERT' THEN NULL ELSE OLD.status END,
   NEW.status,fn_current_user_id(),NEW.cancellation_reason);
 END IF; RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_recalculate_order_totals() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
DECLARE v_oid uuid; v_subtotal numeric(12,2);
BEGIN
 v_oid:=COALESCE(NEW.order_id,OLD.order_id);
 SELECT COALESCE(SUM(line_total),0) INTO v_subtotal FROM order_items WHERE order_id=v_oid;
 UPDATE orders SET subtotal=v_subtotal,total_amount=v_subtotal+delivery_fee,updated_at=now()
  WHERE order_id=v_oid;
 IF TG_OP='DELETE' THEN
  RETURN OLD;
 END IF;
 RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_restaurant_average_rating(p_restaurant_id uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
 SELECT COALESCE(ROUND(AVG(rating)::numeric,2),0.00)
 FROM restaurant_reviews WHERE restaurant_id=p_restaurant_id AND status='VISIBLE';
$$;
CREATE FUNCTION dapitan_dine.fn_snapshot_order_item() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
DECLARE v_name varchar(180); v_price numeric(12,2); v_restaurant_id uuid;
BEGIN
 SELECT restaurant_id INTO v_restaurant_id FROM orders WHERE order_id=NEW.order_id;
 IF v_restaurant_id IS NULL THEN RAISE EXCEPTION 'Order does not exist.'; END IF;
 SELECT item_name,price INTO v_name,v_price FROM menu_items
  WHERE menu_item_id=NEW.menu_item_id AND restaurant_id=v_restaurant_id
   AND is_active AND is_available AND deleted_at IS NULL;
 IF v_name IS NULL THEN RAISE EXCEPTION 'Food item unavailable or belongs to another restaurant.'; END IF;
 NEW.item_name_snapshot:=v_name; NEW.unit_price_snapshot:=v_price;
 NEW.line_total:=v_price*NEW.quantity; RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_table_is_available(p_table_id uuid, p_start timestamp with time zone, p_end timestamp with time zone, p_exclude_reservation_id uuid DEFAULT NULL::uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
 SELECT p_end>p_start AND NOT EXISTS(
  SELECT 1 FROM reservations r WHERE r.table_id=p_table_id
   AND r.status IN ('PENDING','CONFIRMED')
   AND r.reservation_id IS DISTINCT FROM p_exclude_reservation_id
   AND tstzrange(r.starts_at,r.ends_at,'[)') && tstzrange(p_start,p_end,'[)')
 );
$$;
CREATE FUNCTION dapitan_dine.fn_validate_food_review() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM order_items oi JOIN orders o ON o.order_id=oi.order_id
  WHERE oi.order_item_id=NEW.order_item_id AND oi.menu_item_id=NEW.menu_item_id
   AND o.customer_id=NEW.customer_id AND o.status='COMPLETED') THEN
  RAISE EXCEPTION 'Food review requires a completed order containing this food item.';
 END IF; RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_validate_payment_restaurant() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM orders WHERE order_id=NEW.order_id AND restaurant_id=NEW.restaurant_id)
  THEN RAISE EXCEPTION 'Payment restaurant must match order restaurant.'; END IF;
 IF NEW.restaurant_payment_method_id IS NOT NULL AND NOT EXISTS(
  SELECT 1 FROM restaurant_payment_methods WHERE restaurant_payment_method_id=NEW.restaurant_payment_method_id
   AND restaurant_id=NEW.restaurant_id AND is_active)
  THEN RAISE EXCEPTION 'Payment method inactive or belongs to another restaurant.'; END IF;
 RETURN NEW;
END; $$;
CREATE FUNCTION dapitan_dine.fn_validate_restaurant_review() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
BEGIN
 IF NEW.order_id IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM orders WHERE order_id=NEW.order_id
   AND restaurant_id=NEW.restaurant_id AND customer_id=NEW.customer_id AND status='COMPLETED') THEN
   RAISE EXCEPTION 'Restaurant review requires a completed order from this restaurant.';
  END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM reservations WHERE reservation_id=NEW.reservation_id
   AND restaurant_id=NEW.restaurant_id AND customer_id=NEW.customer_id AND status='COMPLETED') THEN
   RAISE EXCEPTION 'Restaurant review requires a completed reservation at this restaurant.';
  END IF;
 END IF; RETURN NEW;
END; $$;
CREATE PROCEDURE dapitan_dine.sp_admin_emergency_cancel(IN p_target dapitan_dine.admin_cancellation_target, IN p_record_id uuid, IN p_admin_user_id uuid, IN p_reason text)
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
BEGIN
 IF p_reason IS NULL OR length(trim(p_reason))<5 THEN RAISE EXCEPTION 'A meaningful reason is required.'; END IF;
 IF NOT EXISTS(SELECT 1 FROM users WHERE user_id=p_admin_user_id
  AND role='SYSTEM_ADMIN' AND is_active) THEN RAISE EXCEPTION 'Active system administrator required.'; END IF;
 IF p_target='RESERVATION' THEN
  UPDATE reservations SET status='CANCELLED',cancelled_by=p_admin_user_id,cancelled_at=now(),
   cancellation_reason='Administrative emergency intervention',admin_intervention_reason=p_reason,
   admin_intervened_by=p_admin_user_id,admin_intervened_at=now(),updated_at=now()
  WHERE reservation_id=p_record_id AND status='CONFIRMED';
 ELSE
  UPDATE orders SET status='CANCELLED',cancelled_by=p_admin_user_id,cancelled_at=now(),
   cancellation_reason='Administrative emergency intervention',admin_intervention_reason=p_reason,
   admin_intervened_by=p_admin_user_id,admin_intervened_at=now(),updated_at=now()
  WHERE order_id=p_record_id AND status IN ('CONFIRMED','PREPARING','READY','OUT_FOR_DELIVERY');
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Record not found or not eligible for emergency cancellation.'; END IF;
END; $$;
CREATE PROCEDURE dapitan_dine.sp_create_order(IN p_customer_id uuid, IN p_restaurant_id uuid, IN p_order_type dapitan_dine.order_type, IN p_fulfillment dapitan_dine.fulfillment_type, IN p_reservation_id uuid, IN p_delivery_address_id uuid, IN p_delivery_fee numeric, IN p_customer_notes text, INOUT p_order_id uuid DEFAULT NULL::uuid)
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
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
           ) THEN
            RAISE EXCEPTION 'Dine-in pre-orders require a valid reservation and cannot use a delivery address.';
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
            IF NOT EXISTS (
                SELECT 1
                FROM dapitan_dine.delivery_addresses da
                WHERE da.delivery_address_id = p_delivery_address_id
                  AND da.customer_id = p_customer_id
            ) THEN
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
        p_delivery_fee,
        p_customer_notes
    )
    RETURNING order_id INTO p_order_id;
END;
$$;
CREATE PROCEDURE dapitan_dine.sp_create_reservation(IN p_customer_id uuid, IN p_restaurant_id uuid, IN p_table_id uuid, IN p_guest_count integer, IN p_starts_at timestamp with time zone, IN p_ends_at timestamp with time zone, IN p_customer_notes text, INOUT p_reservation_id uuid DEFAULT NULL::uuid)
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
DECLARE
    v_capacity integer;
BEGIN
    IF p_customer_id IS NULL OR p_restaurant_id IS NULL OR p_table_id IS NULL THEN
        RAISE EXCEPTION 'Customer, restaurant, and table are required.';
    END IF;
    IF p_starts_at IS NULL OR p_ends_at IS NULL OR p_ends_at <= p_starts_at THEN
        RAISE EXCEPTION 'Reservation end time must be later than its start time.';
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
CREATE PROCEDURE dapitan_dine.sp_customer_cancel_order(IN p_order_id uuid, IN p_customer_id uuid, IN p_reason text)
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
BEGIN
 UPDATE orders SET status='CANCELLED', cancelled_by=p_customer_id,
  cancelled_at=now(), cancellation_reason=p_reason, updated_at=now()
 WHERE order_id=p_order_id AND customer_id=p_customer_id AND status='PENDING';
 IF NOT FOUND THEN
  RAISE EXCEPTION 'Only the customer may cancel their own pending order.';
 END IF;
END; $$;
CREATE PROCEDURE dapitan_dine.sp_customer_cancel_reservation(IN p_reservation_id uuid, IN p_customer_id uuid, IN p_reason text)
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
BEGIN
 UPDATE reservations SET status='CANCELLED',cancelled_by=p_customer_id,cancelled_at=now(),
  cancellation_reason=p_reason,updated_at=now()
 WHERE reservation_id=p_reservation_id AND customer_id=p_customer_id AND status='PENDING';
 IF NOT FOUND THEN RAISE EXCEPTION 'Only the customer may cancel their pending reservation.'; END IF;
END; $$;
CREATE PROCEDURE dapitan_dine.sp_review_payment_proof(IN p_payment_proof_id uuid, IN p_staff_user_id uuid, IN p_approve boolean, IN p_amount_confirmed numeric, IN p_remarks text)
    LANGUAGE plpgsql
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
DECLARE
    v_payment_id uuid;
    v_restaurant_id uuid;
    v_amount_expected numeric;
    v_payment_status dapitan_dine.payment_status;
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
        p.status
    INTO
        v_payment_id,
        v_restaurant_id,
        v_amount_expected,
        v_payment_status
    FROM dapitan_dine.payment_proofs pp
    JOIN dapitan_dine.payments p
      ON p.payment_id = pp.payment_id
    WHERE pp.payment_proof_id = p_payment_proof_id
      AND pp.status = 'SUBMITTED'
    FOR UPDATE OF pp, p;
    IF v_payment_id IS NULL THEN
        RAISE EXCEPTION 'Submitted proof not found or already reviewed.';
    END IF;
    IF v_payment_status <> 'AWAITING_VERIFICATION' THEN
        RAISE EXCEPTION 'Payment is not awaiting verification.';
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
