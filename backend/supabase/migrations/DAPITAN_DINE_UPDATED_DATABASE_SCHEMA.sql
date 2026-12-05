--
-- PostgreSQL database dump
--


-- Dumped from database version 18.6
-- Dumped by pg_dump version 18.6

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
-- Ensure btree_gist extension is installed (extensions schema on Supabase, default on local PG)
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

--
-- Name: dapitan_dine; Type: SCHEMA; Schema: -; Owner: -
--

CREATE SCHEMA IF NOT EXISTS dapitan_dine;


--
-- Name: account_role; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.account_role AS ENUM (
    'CUSTOMER',
    'RESTAURANT_OWNER',
    'RESTAURANT_MANAGER',
    'RESTAURANT_STAFF',
    'SYSTEM_ADMIN'
);


--
-- Name: admin_cancellation_target; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.admin_cancellation_target AS ENUM (
    'RESERVATION',
    'ORDER'
);


--
-- Name: fulfillment_type; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.fulfillment_type AS ENUM (
    'DINE_IN',
    'PICKUP',
    'DELIVERY'
);


--
-- Name: order_status; Type: TYPE; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: order_type; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.order_type AS ENUM (
    'DINE_IN',
    'TAKEOUT'
);


--
-- Name: payment_method_type; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.payment_method_type AS ENUM (
    'CASH',
    'ONLINE'
);


--
-- Name: payment_status; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.payment_status AS ENUM (
    'UNPAID',
    'AWAITING_VERIFICATION',
    'VERIFIED',
    'REJECTED',
    'CASH_RECEIVED',
    'REFUNDED'
);


--
-- Name: proof_status; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.proof_status AS ENUM (
    'SUBMITTED',
    'VERIFIED',
    'REJECTED'
);


--
-- Name: reservation_status; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.reservation_status AS ENUM (
    'PENDING',
    'CONFIRMED',
    'REJECTED',
    'CANCELLED',
    'COMPLETED',
    'NO_SHOW'
);


--
-- Name: restaurant_status; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.restaurant_status AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'SUSPENDED',
    'INACTIVE'
);


--
-- Name: review_status; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.review_status AS ENUM (
    'VISIBLE',
    'HIDDEN',
    'UNDER_REVIEW'
);


--
-- Name: verification_status; Type: TYPE; Schema: dapitan_dine; Owner: -
--

CREATE TYPE dapitan_dine.verification_status AS ENUM (
    'PENDING',
    'APPROVED',
    'REJECTED',
    'RESUBMISSION_REQUIRED'
);


--
-- Name: fn_audit_row_change(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_current_user_id(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

CREATE FUNCTION dapitan_dine.fn_current_user_id() RETURNS uuid
    LANGUAGE sql STABLE
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$ SELECT NULLIF(current_setting('app.user_id',true),'')::uuid; $$;


--
-- Name: fn_food_average_rating(uuid); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

CREATE FUNCTION dapitan_dine.fn_food_average_rating(p_menu_item_id uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
 SELECT COALESCE(ROUND(AVG(rating)::numeric,2),0.00)
 FROM food_reviews WHERE menu_item_id=p_menu_item_id AND status='VISIBLE';
$$;


--
-- Name: fn_guard_order_cancellation(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_guard_reservation_cancellation(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_is_restaurant_member(uuid); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

CREATE FUNCTION dapitan_dine.fn_is_restaurant_member(p_restaurant_id uuid) RETURNS boolean
    LANGUAGE sql STABLE
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
 SELECT EXISTS(SELECT 1 FROM restaurant_memberships
  WHERE restaurant_id=p_restaurant_id AND user_id=fn_current_user_id() AND is_active);
$$;


--
-- Name: fn_log_order_status(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_log_payment_status(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_log_reservation_status(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_recalculate_order_totals(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_restaurant_average_rating(uuid); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

CREATE FUNCTION dapitan_dine.fn_restaurant_average_rating(p_restaurant_id uuid) RETURNS numeric
    LANGUAGE sql STABLE
    SET search_path TO 'dapitan_dine', 'pg_catalog'
    AS $$
 SELECT COALESCE(ROUND(AVG(rating)::numeric,2),0.00)
 FROM restaurant_reviews WHERE restaurant_id=p_restaurant_id AND status='VISIBLE';
$$;


--
-- Name: fn_snapshot_order_item(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_table_is_available(uuid, timestamp with time zone, timestamp with time zone, uuid); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_validate_food_review(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_validate_payment_restaurant(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: fn_validate_restaurant_review(); Type: FUNCTION; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: sp_admin_emergency_cancel(dapitan_dine.admin_cancellation_target, uuid, uuid, text); Type: PROCEDURE; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: sp_create_order(uuid, uuid, dapitan_dine.order_type, dapitan_dine.fulfillment_type, uuid, uuid, numeric, text, uuid); Type: PROCEDURE; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: sp_create_reservation(uuid, uuid, uuid, integer, timestamp with time zone, timestamp with time zone, text, uuid); Type: PROCEDURE; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: sp_customer_cancel_order(uuid, uuid, text); Type: PROCEDURE; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: sp_customer_cancel_reservation(uuid, uuid, text); Type: PROCEDURE; Schema: dapitan_dine; Owner: -
--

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


--
-- Name: sp_review_payment_proof(uuid, uuid, boolean, numeric, text); Type: PROCEDURE; Schema: dapitan_dine; Owner: -
--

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


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: audit_logs; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.audit_logs (
    audit_log_id bigint NOT NULL,
    table_name character varying(120) NOT NULL,
    operation character varying(10) NOT NULL,
    record_id text,
    changed_by uuid,
    changed_at timestamp with time zone DEFAULT now(),
    old_data jsonb,
    new_data jsonb,
    change_reason text
);


--
-- Name: audit_logs_audit_log_id_seq; Type: SEQUENCE; Schema: dapitan_dine; Owner: -
--

CREATE SEQUENCE dapitan_dine.audit_logs_audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: audit_logs_audit_log_id_seq; Type: SEQUENCE OWNED BY; Schema: dapitan_dine; Owner: -
--

ALTER SEQUENCE dapitan_dine.audit_logs_audit_log_id_seq OWNED BY dapitan_dine.audit_logs.audit_log_id;


--
-- Name: customer_profiles; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.customer_profiles (
    customer_id uuid NOT NULL,
    birth_date date,
    address_line text,
    barangay character varying(120),
    city character varying(120) DEFAULT 'Dapitan City'::character varying,
    province character varying(120) DEFAULT 'Zamboanga del Norte'::character varying,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: delivery_addresses; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.delivery_addresses (
    delivery_address_id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    recipient_name character varying(180) NOT NULL,
    recipient_mobile character varying(30) NOT NULL,
    address_line text NOT NULL,
    barangay character varying(120),
    city character varying(120) NOT NULL,
    province character varying(120) NOT NULL,
    landmark text,
    delivery_instructions text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: delivery_records; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.delivery_records (
    delivery_record_id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    restaurant_id uuid NOT NULL,
    delivery_person_name character varying(180),
    delivery_person_mobile character varying(30),
    status character varying(30) DEFAULT 'PENDING'::character varying NOT NULL,
    assigned_at timestamp with time zone,
    picked_up_at timestamp with time zone,
    delivered_at timestamp with time zone,
    delivery_notes text,
    updated_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT delivery_records_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'ASSIGNED'::character varying, 'PICKED_UP'::character varying, 'DELIVERED'::character varying, 'FAILED'::character varying])::text[])))
);


--
-- Name: food_reviews; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.food_reviews (
    food_review_id uuid DEFAULT gen_random_uuid() NOT NULL,
    menu_item_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    order_item_id uuid NOT NULL,
    rating smallint NOT NULL,
    review_text text,
    status dapitan_dine.review_status DEFAULT 'VISIBLE'::dapitan_dine.review_status NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT food_reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5)))
);


--
-- Name: identity_documents; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.identity_documents (
    identity_document_id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    document_type character varying(100) NOT NULL,
    document_number_hash text,
    storage_key text NOT NULL,
    original_filename character varying(255),
    mime_type character varying(120),
    file_size_bytes bigint,
    uploaded_at timestamp with time zone DEFAULT now() NOT NULL,
    is_current boolean DEFAULT true NOT NULL,
    CONSTRAINT identity_documents_file_size_bytes_check CHECK (((file_size_bytes IS NULL) OR (file_size_bytes > 0)))
);


--
-- Name: menu_categories; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.menu_categories (
    category_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    category_name character varying(120) NOT NULL,
    description text,
    display_order integer DEFAULT 0,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: menu_item_images; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.menu_item_images (
    menu_item_image_id uuid DEFAULT gen_random_uuid() NOT NULL,
    menu_item_id uuid NOT NULL,
    storage_key text NOT NULL,
    caption character varying(255),
    display_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: menu_items; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.menu_items (
    menu_item_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    category_id uuid,
    item_name character varying(180) NOT NULL,
    description text,
    ingredients text,
    price numeric(12,2) NOT NULL,
    is_available boolean DEFAULT true NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    deleted_at timestamp with time zone,
    CONSTRAINT menu_items_price_check CHECK ((price >= (0)::numeric))
);


--
-- Name: notifications; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.notifications (
    notification_id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    title character varying(180) NOT NULL,
    message text NOT NULL,
    notification_type character varying(80),
    related_entity_type character varying(80),
    related_entity_id uuid,
    is_read boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    read_at timestamp with time zone
);


--
-- Name: order_items; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.order_items (
    order_item_id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    menu_item_id uuid,
    item_name_snapshot character varying(180) NOT NULL,
    unit_price_snapshot numeric(12,2) NOT NULL,
    quantity integer NOT NULL,
    line_total numeric(12,2) NOT NULL,
    special_instructions text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT order_items_line_total_check CHECK ((line_total >= (0)::numeric)),
    CONSTRAINT order_items_quantity_check CHECK ((quantity > 0)),
    CONSTRAINT order_items_unit_price_snapshot_check CHECK ((unit_price_snapshot >= (0)::numeric))
);


--
-- Name: order_status_history; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.order_status_history (
    order_status_history_id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    old_status dapitan_dine.order_status,
    new_status dapitan_dine.order_status NOT NULL,
    changed_by uuid,
    change_reason text,
    changed_at timestamp with time zone DEFAULT now()
);


--
-- Name: orders; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.orders (
    order_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    reservation_id uuid,
    order_number bigint NOT NULL,
    order_type dapitan_dine.order_type NOT NULL,
    fulfillment dapitan_dine.fulfillment_type NOT NULL,
    status dapitan_dine.order_status DEFAULT 'PENDING'::dapitan_dine.order_status NOT NULL,
    delivery_address_id uuid,
    delivery_fee numeric(12,2) DEFAULT 0 NOT NULL,
    subtotal numeric(12,2) DEFAULT 0 NOT NULL,
    total_amount numeric(12,2) DEFAULT 0 NOT NULL,
    customer_notes text,
    cancellation_reason text,
    cancelled_by uuid,
    cancelled_at timestamp with time zone,
    admin_intervention_reason text,
    admin_intervened_by uuid,
    admin_intervened_at timestamp with time zone,
    confirmed_by uuid,
    confirmed_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT orders_check CHECK ((((fulfillment = 'DELIVERY'::dapitan_dine.fulfillment_type) AND (delivery_address_id IS NOT NULL)) OR (fulfillment <> 'DELIVERY'::dapitan_dine.fulfillment_type))),
    CONSTRAINT orders_check1 CHECK ((((order_type = 'DINE_IN'::dapitan_dine.order_type) AND (fulfillment = 'DINE_IN'::dapitan_dine.fulfillment_type) AND (reservation_id IS NOT NULL)) OR ((order_type = 'TAKEOUT'::dapitan_dine.order_type) AND (fulfillment = ANY (ARRAY['PICKUP'::dapitan_dine.fulfillment_type, 'DELIVERY'::dapitan_dine.fulfillment_type]))))),
    CONSTRAINT orders_check2 CHECK (((status <> 'CANCELLED'::dapitan_dine.order_status) OR ((cancelled_by IS NOT NULL) AND (cancelled_at IS NOT NULL)))),
    CONSTRAINT orders_check3 CHECK (((admin_intervened_at IS NULL) OR ((admin_intervened_by IS NOT NULL) AND (admin_intervention_reason IS NOT NULL)))),
    CONSTRAINT orders_delivery_fee_check CHECK ((delivery_fee >= (0)::numeric)),
    CONSTRAINT orders_subtotal_check CHECK ((subtotal >= (0)::numeric)),
    CONSTRAINT orders_total_amount_check CHECK ((total_amount >= (0)::numeric))
);


--
-- Name: orders_order_number_seq; Type: SEQUENCE; Schema: dapitan_dine; Owner: -
--

CREATE SEQUENCE dapitan_dine.orders_order_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;


--
-- Name: orders_order_number_seq; Type: SEQUENCE OWNED BY; Schema: dapitan_dine; Owner: -
--

ALTER SEQUENCE dapitan_dine.orders_order_number_seq OWNED BY dapitan_dine.orders.order_number;


--
-- Name: payment_proofs; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.payment_proofs (
    payment_proof_id uuid DEFAULT gen_random_uuid() NOT NULL,
    payment_id uuid NOT NULL,
    storage_key text NOT NULL,
    original_filename character varying(255),
    mime_type character varying(120),
    file_size_bytes bigint,
    reference_number character varying(160),
    submitted_at timestamp with time zone DEFAULT now(),
    status dapitan_dine.proof_status DEFAULT 'SUBMITTED'::dapitan_dine.proof_status NOT NULL,
    reviewed_by uuid,
    reviewed_at timestamp with time zone,
    review_remarks text,
    CONSTRAINT payment_proofs_check CHECK ((((status = 'SUBMITTED'::dapitan_dine.proof_status) AND (reviewed_by IS NULL) AND (reviewed_at IS NULL)) OR ((status <> 'SUBMITTED'::dapitan_dine.proof_status) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL)))),
    CONSTRAINT payment_proofs_file_size_bytes_check CHECK (((file_size_bytes IS NULL) OR (file_size_bytes > 0)))
);


--
-- Name: payment_status_history; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.payment_status_history (
    payment_status_history_id uuid DEFAULT gen_random_uuid() NOT NULL,
    payment_id uuid NOT NULL,
    old_status dapitan_dine.payment_status,
    new_status dapitan_dine.payment_status NOT NULL,
    changed_by uuid,
    change_reason text,
    changed_at timestamp with time zone DEFAULT now()
);


--
-- Name: payments; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.payments (
    payment_id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    restaurant_id uuid NOT NULL,
    restaurant_payment_method_id uuid,
    method_type dapitan_dine.payment_method_type NOT NULL,
    amount_expected numeric(12,2) NOT NULL,
    amount_confirmed numeric(12,2),
    status dapitan_dine.payment_status DEFAULT 'UNPAID'::dapitan_dine.payment_status NOT NULL,
    reference_number character varying(160),
    verified_by uuid,
    verified_at timestamp with time zone,
    review_remarks text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT payments_amount_confirmed_check CHECK (((amount_confirmed IS NULL) OR (amount_confirmed >= (0)::numeric))),
    CONSTRAINT payments_amount_expected_check CHECK ((amount_expected >= (0)::numeric)),
    CONSTRAINT payments_check CHECK (((method_type <> 'CASH'::dapitan_dine.payment_method_type) OR (restaurant_payment_method_id IS NULL))),
    CONSTRAINT payments_check1 CHECK (((status <> ALL (ARRAY['VERIFIED'::dapitan_dine.payment_status, 'CASH_RECEIVED'::dapitan_dine.payment_status])) OR ((verified_by IS NOT NULL) AND (verified_at IS NOT NULL) AND (amount_confirmed IS NOT NULL))))
);


--
-- Name: reservation_status_history; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.reservation_status_history (
    reservation_status_history_id uuid DEFAULT gen_random_uuid() NOT NULL,
    reservation_id uuid NOT NULL,
    old_status dapitan_dine.reservation_status,
    new_status dapitan_dine.reservation_status NOT NULL,
    changed_by uuid,
    change_reason text,
    changed_at timestamp with time zone DEFAULT now()
);


--
-- Name: reservations; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.reservations (
    reservation_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    table_id uuid NOT NULL,
    guest_count integer NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    status dapitan_dine.reservation_status DEFAULT 'PENDING'::dapitan_dine.reservation_status NOT NULL,
    customer_notes text,
    cancellation_reason text,
    cancelled_by uuid,
    cancelled_at timestamp with time zone,
    admin_intervention_reason text,
    admin_intervened_by uuid,
    admin_intervened_at timestamp with time zone,
    confirmed_by uuid,
    confirmed_at timestamp with time zone,
    completed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT reservations_check CHECK ((ends_at > starts_at)),
    CONSTRAINT reservations_check1 CHECK (((status <> 'CANCELLED'::dapitan_dine.reservation_status) OR ((cancelled_by IS NOT NULL) AND (cancelled_at IS NOT NULL)))),
    CONSTRAINT reservations_check2 CHECK (((admin_intervened_at IS NULL) OR ((admin_intervened_by IS NOT NULL) AND (admin_intervention_reason IS NOT NULL)))),
    CONSTRAINT reservations_guest_count_check CHECK ((guest_count > 0))
);


--
-- Name: restaurant_approvals; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurant_approvals (
    restaurant_approval_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    business_document_id uuid,
    reviewed_by uuid NOT NULL,
    decision character varying(20) NOT NULL,
    remarks text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT restaurant_approvals_decision_check CHECK (((decision)::text = ANY ((ARRAY['APPROVED'::character varying, 'REJECTED'::character varying, 'SUSPENDED'::character varying, 'REACTIVATED'::character varying])::text[])))
);


--
-- Name: restaurant_business_documents; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurant_business_documents (
    business_document_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    document_type character varying(120) NOT NULL,
    storage_key text NOT NULL,
    original_filename character varying(255),
    mime_type character varying(120),
    uploaded_at timestamp with time zone DEFAULT now() NOT NULL,
    is_current boolean DEFAULT true NOT NULL
);


--
-- Name: restaurant_closures; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurant_closures (
    closure_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    reason text,
    created_by uuid NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT restaurant_closures_check CHECK ((ends_at > starts_at))
);


--
-- Name: restaurant_images; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurant_images (
    restaurant_image_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    storage_key text NOT NULL,
    image_type character varying(20) DEFAULT 'GALLERY'::character varying NOT NULL,
    caption character varying(255),
    display_order integer DEFAULT 0 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT restaurant_images_image_type_check CHECK (((image_type)::text = ANY ((ARRAY['COVER'::character varying, 'GALLERY'::character varying])::text[])))
);


--
-- Name: restaurant_memberships; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurant_memberships (
    membership_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    user_id uuid NOT NULL,
    member_role dapitan_dine.account_role NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    invited_by uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT restaurant_memberships_member_role_check CHECK ((member_role = ANY (ARRAY['RESTAURANT_OWNER'::dapitan_dine.account_role, 'RESTAURANT_MANAGER'::dapitan_dine.account_role, 'RESTAURANT_STAFF'::dapitan_dine.account_role])))
);


--
-- Name: restaurant_operating_hours; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurant_operating_hours (
    operating_hour_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    day_of_week smallint NOT NULL,
    opens_at time without time zone NOT NULL,
    closes_at time without time zone NOT NULL,
    is_closed boolean DEFAULT false NOT NULL,
    CONSTRAINT restaurant_operating_hours_check CHECK ((is_closed OR (opens_at <> closes_at))),
    CONSTRAINT restaurant_operating_hours_day_of_week_check CHECK (((day_of_week >= 0) AND (day_of_week <= 6)))
);


--
-- Name: restaurant_payment_methods; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurant_payment_methods (
    restaurant_payment_method_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    provider_name character varying(100) NOT NULL,
    account_name character varying(180),
    account_number_masked character varying(80),
    qr_storage_key text,
    payment_instructions text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: restaurant_reviews; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurant_reviews (
    restaurant_review_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    customer_id uuid NOT NULL,
    reservation_id uuid,
    order_id uuid,
    rating smallint NOT NULL,
    review_text text,
    status dapitan_dine.review_status DEFAULT 'VISIBLE'::dapitan_dine.review_status NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT restaurant_reviews_check CHECK ((((reservation_id IS NOT NULL) AND (order_id IS NULL)) OR ((reservation_id IS NULL) AND (order_id IS NOT NULL)))),
    CONSTRAINT restaurant_reviews_rating_check CHECK (((rating >= 1) AND (rating <= 5)))
);


--
-- Name: restaurant_tables; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurant_tables (
    table_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    table_code character varying(50) NOT NULL,
    description text,
    capacity integer NOT NULL,
    table_type character varying(80),
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT restaurant_tables_capacity_check CHECK ((capacity > 0))
);


--
-- Name: restaurants; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.restaurants (
    restaurant_id uuid DEFAULT gen_random_uuid() NOT NULL,
    owner_user_id uuid NOT NULL,
    restaurant_name character varying(180) NOT NULL,
    description text,
    contact_number character varying(30),
    email character varying(255),
    address_line text NOT NULL,
    barangay character varying(120),
    city character varying(120) DEFAULT 'Dapitan City'::character varying NOT NULL,
    province character varying(120) DEFAULT 'Zamboanga del Norte'::character varying NOT NULL,
    latitude numeric(10,7),
    longitude numeric(10,7),
    status dapitan_dine.restaurant_status DEFAULT 'PENDING'::dapitan_dine.restaurant_status NOT NULL,
    approved_by uuid,
    approved_at timestamp with time zone,
    rejection_reason text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT restaurants_check CHECK ((((latitude IS NULL) OR ((latitude >= ('-90'::integer)::numeric) AND (latitude <= (90)::numeric))) AND ((longitude IS NULL) OR ((longitude >= ('-180'::integer)::numeric) AND (longitude <= (180)::numeric))))),
    CONSTRAINT restaurants_check1 CHECK (((status <> 'APPROVED'::dapitan_dine.restaurant_status) OR ((approved_by IS NOT NULL) AND (approved_at IS NOT NULL))))
);


--
-- Name: review_moderation_history; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.review_moderation_history (
    moderation_id uuid DEFAULT gen_random_uuid() NOT NULL,
    review_type character varying(20) NOT NULL,
    review_id uuid NOT NULL,
    moderated_by uuid NOT NULL,
    old_status dapitan_dine.review_status,
    new_status dapitan_dine.review_status NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT review_moderation_history_review_type_check CHECK (((review_type)::text = ANY ((ARRAY['RESTAURANT'::character varying, 'FOOD'::character varying])::text[])))
);


--
-- Name: table_images; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.table_images (
    table_image_id uuid DEFAULT gen_random_uuid() NOT NULL,
    table_id uuid NOT NULL,
    storage_key text NOT NULL,
    caption character varying(255),
    display_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: users; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.users (
    user_id uuid DEFAULT gen_random_uuid() NOT NULL,
    role dapitan_dine.account_role NOT NULL,
    email character varying(255),
    mobile_number character varying(30),
    password_hash text NOT NULL,
    first_name character varying(100) NOT NULL,
    last_name character varying(100) NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    email_verified_at timestamp with time zone,
    mobile_verified_at timestamp with time zone,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    deleted_at timestamp with time zone,
    CONSTRAINT users_check CHECK (((email IS NOT NULL) OR (mobile_number IS NOT NULL)))
);


--
-- Name: verification_records; Type: TABLE; Schema: dapitan_dine; Owner: -
--

CREATE TABLE dapitan_dine.verification_records (
    verification_record_id uuid DEFAULT gen_random_uuid() NOT NULL,
    customer_id uuid NOT NULL,
    identity_document_id uuid,
    status dapitan_dine.verification_status DEFAULT 'PENDING'::dapitan_dine.verification_status NOT NULL,
    reviewed_by uuid,
    review_remarks text,
    reviewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT verification_records_check CHECK ((((status = 'PENDING'::dapitan_dine.verification_status) AND (reviewed_by IS NULL) AND (reviewed_at IS NULL)) OR ((status <> 'PENDING'::dapitan_dine.verification_status) AND (reviewed_by IS NOT NULL) AND (reviewed_at IS NOT NULL))))
);


--
-- Name: vw_public_menu_items; Type: VIEW; Schema: dapitan_dine; Owner: -
--

CREATE VIEW dapitan_dine.vw_public_menu_items AS
SELECT
    NULL::uuid AS menu_item_id,
    NULL::uuid AS restaurant_id,
    NULL::uuid AS category_id,
    NULL::character varying(180) AS item_name,
    NULL::text AS description,
    NULL::text AS ingredients,
    NULL::numeric(12,2) AS price,
    NULL::boolean AS is_available,
    NULL::numeric AS average_rating,
    NULL::bigint AS review_count;


--
-- Name: vw_public_restaurants; Type: VIEW; Schema: dapitan_dine; Owner: -
--

CREATE VIEW dapitan_dine.vw_public_restaurants AS
SELECT
    NULL::uuid AS restaurant_id,
    NULL::character varying(180) AS restaurant_name,
    NULL::text AS description,
    NULL::text AS address_line,
    NULL::character varying(120) AS barangay,
    NULL::character varying(120) AS city,
    NULL::character varying(120) AS province,
    NULL::character varying(30) AS contact_number,
    NULL::numeric AS average_rating,
    NULL::bigint AS review_count;


--
-- Name: vw_restaurant_orders; Type: VIEW; Schema: dapitan_dine; Owner: -
--

CREATE VIEW dapitan_dine.vw_restaurant_orders AS
 SELECT o.order_id,
    o.order_number,
    o.restaurant_id,
    r.restaurant_name,
    o.customer_id,
    (((u.first_name)::text || ' '::text) || (u.last_name)::text) AS customer_name,
    o.order_type,
    o.fulfillment,
    o.status,
    o.subtotal,
    o.delivery_fee,
    o.total_amount,
    o.created_at
   FROM ((dapitan_dine.orders o
     JOIN dapitan_dine.restaurants r ON ((r.restaurant_id = o.restaurant_id)))
     JOIN dapitan_dine.users u ON ((u.user_id = o.customer_id)));


--
-- Name: vw_restaurant_payment_summary; Type: VIEW; Schema: dapitan_dine; Owner: -
--

CREATE VIEW dapitan_dine.vw_restaurant_payment_summary AS
 SELECT p.payment_id,
    p.restaurant_id,
    r.restaurant_name,
    p.order_id,
    p.method_type,
    p.amount_expected,
    p.amount_confirmed,
    p.status,
    p.reference_number,
    p.verified_by,
    p.verified_at,
    p.created_at
   FROM (dapitan_dine.payments p
     JOIN dapitan_dine.restaurants r ON ((r.restaurant_id = p.restaurant_id)));


--
-- Name: vw_restaurant_reservations; Type: VIEW; Schema: dapitan_dine; Owner: -
--

CREATE VIEW dapitan_dine.vw_restaurant_reservations AS
 SELECT rs.reservation_id,
    rs.restaurant_id,
    rest.restaurant_name,
    rs.customer_id,
    (((u.first_name)::text || ' '::text) || (u.last_name)::text) AS customer_name,
    rs.table_id,
    rt.table_code,
    rt.capacity,
    rs.guest_count,
    rs.starts_at,
    rs.ends_at,
    rs.status,
    rs.created_at
   FROM (((dapitan_dine.reservations rs
     JOIN dapitan_dine.restaurants rest ON ((rest.restaurant_id = rs.restaurant_id)))
     JOIN dapitan_dine.users u ON ((u.user_id = rs.customer_id)))
     JOIN dapitan_dine.restaurant_tables rt ON ((rt.table_id = rs.table_id)));


--
-- Name: audit_logs audit_log_id; Type: DEFAULT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.audit_logs ALTER COLUMN audit_log_id SET DEFAULT nextval('dapitan_dine.audit_logs_audit_log_id_seq'::regclass);


--
-- Name: orders order_number; Type: DEFAULT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders ALTER COLUMN order_number SET DEFAULT nextval('dapitan_dine.orders_order_number_seq'::regclass);


--
-- Name: audit_logs audit_logs_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (audit_log_id);


--
-- Name: customer_profiles customer_profiles_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.customer_profiles
    ADD CONSTRAINT customer_profiles_pkey PRIMARY KEY (customer_id);


--
-- Name: delivery_addresses delivery_addresses_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.delivery_addresses
    ADD CONSTRAINT delivery_addresses_pkey PRIMARY KEY (delivery_address_id);


--
-- Name: delivery_records delivery_records_order_id_key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_order_id_key UNIQUE (order_id);


--
-- Name: delivery_records delivery_records_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_pkey PRIMARY KEY (delivery_record_id);


--
-- Name: food_reviews food_reviews_order_item_id_key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_order_item_id_key UNIQUE (order_item_id);


--
-- Name: food_reviews food_reviews_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_pkey PRIMARY KEY (food_review_id);


--
-- Name: identity_documents identity_documents_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.identity_documents
    ADD CONSTRAINT identity_documents_pkey PRIMARY KEY (identity_document_id);


--
-- Name: menu_categories menu_categories_category_id_restaurant_id_key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_categories
    ADD CONSTRAINT menu_categories_category_id_restaurant_id_key UNIQUE (category_id, restaurant_id);


--
-- Name: menu_categories menu_categories_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_categories
    ADD CONSTRAINT menu_categories_pkey PRIMARY KEY (category_id);


--
-- Name: menu_categories menu_categories_restaurant_id_category_name_key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_categories
    ADD CONSTRAINT menu_categories_restaurant_id_category_name_key UNIQUE (restaurant_id, category_name);


--
-- Name: menu_item_images menu_item_images_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_item_images
    ADD CONSTRAINT menu_item_images_pkey PRIMARY KEY (menu_item_image_id);


--
-- Name: menu_items menu_items_menu_item_id_restaurant_id_key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_items
    ADD CONSTRAINT menu_items_menu_item_id_restaurant_id_key UNIQUE (menu_item_id, restaurant_id);


--
-- Name: menu_items menu_items_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_items
    ADD CONSTRAINT menu_items_pkey PRIMARY KEY (menu_item_id);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (notification_id);


--
-- Name: order_items order_items_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (order_item_id);


--
-- Name: order_status_history order_status_history_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.order_status_history
    ADD CONSTRAINT order_status_history_pkey PRIMARY KEY (order_status_history_id);


--
-- Name: orders orders_order_number_key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_order_number_key UNIQUE (order_number);


--
-- Name: orders orders_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (order_id);


--
-- Name: payment_proofs payment_proofs_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payment_proofs
    ADD CONSTRAINT payment_proofs_pkey PRIMARY KEY (payment_proof_id);


--
-- Name: payment_status_history payment_status_history_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payment_status_history
    ADD CONSTRAINT payment_status_history_pkey PRIMARY KEY (payment_status_history_id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (payment_id);


--
-- Name: reservation_status_history reservation_status_history_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservation_status_history
    ADD CONSTRAINT reservation_status_history_pkey PRIMARY KEY (reservation_status_history_id);


--
-- Name: reservations reservations_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_pkey PRIMARY KEY (reservation_id);


--
-- Name: reservations reservations_table_id_tstzrange_excl; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_table_id_tstzrange_excl EXCLUDE USING gist (table_id WITH =, tstzrange(starts_at, ends_at, '[)'::text) WITH &&) WHERE ((status = ANY (ARRAY['PENDING'::dapitan_dine.reservation_status, 'CONFIRMED'::dapitan_dine.reservation_status])));


--
-- Name: restaurant_approvals restaurant_approvals_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_approvals
    ADD CONSTRAINT restaurant_approvals_pkey PRIMARY KEY (restaurant_approval_id);


--
-- Name: restaurant_business_documents restaurant_business_documents_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_business_documents
    ADD CONSTRAINT restaurant_business_documents_pkey PRIMARY KEY (business_document_id);


--
-- Name: restaurant_closures restaurant_closures_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_closures
    ADD CONSTRAINT restaurant_closures_pkey PRIMARY KEY (closure_id);


--
-- Name: restaurant_images restaurant_images_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_images
    ADD CONSTRAINT restaurant_images_pkey PRIMARY KEY (restaurant_image_id);


--
-- Name: restaurant_memberships restaurant_memberships_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_pkey PRIMARY KEY (membership_id);


--
-- Name: restaurant_memberships restaurant_memberships_restaurant_id_user_id_key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_restaurant_id_user_id_key UNIQUE (restaurant_id, user_id);


--
-- Name: restaurant_operating_hours restaurant_operating_hours_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_operating_hours
    ADD CONSTRAINT restaurant_operating_hours_pkey PRIMARY KEY (operating_hour_id);


--
-- Name: restaurant_operating_hours restaurant_operating_hours_restaurant_id_day_of_week_opens__key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_operating_hours
    ADD CONSTRAINT restaurant_operating_hours_restaurant_id_day_of_week_opens__key UNIQUE (restaurant_id, day_of_week, opens_at);


--
-- Name: restaurant_payment_methods restaurant_payment_methods_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_payment_methods
    ADD CONSTRAINT restaurant_payment_methods_pkey PRIMARY KEY (restaurant_payment_method_id);


--
-- Name: restaurant_reviews restaurant_reviews_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_pkey PRIMARY KEY (restaurant_review_id);


--
-- Name: restaurant_tables restaurant_tables_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_tables
    ADD CONSTRAINT restaurant_tables_pkey PRIMARY KEY (table_id);


--
-- Name: restaurant_tables restaurant_tables_restaurant_id_table_code_key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_tables
    ADD CONSTRAINT restaurant_tables_restaurant_id_table_code_key UNIQUE (restaurant_id, table_code);


--
-- Name: restaurant_tables restaurant_tables_table_id_restaurant_id_key; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_tables
    ADD CONSTRAINT restaurant_tables_table_id_restaurant_id_key UNIQUE (table_id, restaurant_id);


--
-- Name: restaurants restaurants_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurants
    ADD CONSTRAINT restaurants_pkey PRIMARY KEY (restaurant_id);


--
-- Name: review_moderation_history review_moderation_history_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.review_moderation_history
    ADD CONSTRAINT review_moderation_history_pkey PRIMARY KEY (moderation_id);


--
-- Name: table_images table_images_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.table_images
    ADD CONSTRAINT table_images_pkey PRIMARY KEY (table_image_id);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (user_id);


--
-- Name: verification_records verification_records_pkey; Type: CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.verification_records
    ADD CONSTRAINT verification_records_pkey PRIMARY KEY (verification_record_id);


--
-- Name: idx_audit_table_time; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_audit_table_time ON dapitan_dine.audit_logs USING btree (table_name, changed_at DESC);


--
-- Name: idx_food_reviews_rating; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_food_reviews_rating ON dapitan_dine.food_reviews USING btree (menu_item_id, status, rating);


--
-- Name: idx_identity_docs_customer; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_identity_docs_customer ON dapitan_dine.identity_documents USING btree (customer_id, uploaded_at DESC);


--
-- Name: idx_membership_user; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_membership_user ON dapitan_dine.restaurant_memberships USING btree (user_id, is_active);


--
-- Name: idx_menu_available; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_menu_available ON dapitan_dine.menu_items USING btree (restaurant_id, is_available, item_name) WHERE (is_active AND (deleted_at IS NULL));


--
-- Name: idx_notifications_unread; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_notifications_unread ON dapitan_dine.notifications USING btree (user_id, created_at DESC) WHERE (is_read = false);


--
-- Name: idx_order_items_order; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_order_items_order ON dapitan_dine.order_items USING btree (order_id);


--
-- Name: idx_orders_customer; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_orders_customer ON dapitan_dine.orders USING btree (customer_id, created_at DESC);


--
-- Name: idx_orders_restaurant_status; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_orders_restaurant_status ON dapitan_dine.orders USING btree (restaurant_id, status, created_at DESC);


--
-- Name: idx_payment_order; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_payment_order ON dapitan_dine.payments USING btree (order_id, created_at DESC);


--
-- Name: idx_payment_restaurant_status; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_payment_restaurant_status ON dapitan_dine.payments USING btree (restaurant_id, status, created_at DESC);


--
-- Name: idx_res_customer; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_res_customer ON dapitan_dine.reservations USING btree (customer_id, starts_at DESC);


--
-- Name: idx_res_restaurant_status; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_res_restaurant_status ON dapitan_dine.reservations USING btree (restaurant_id, status, starts_at);


--
-- Name: idx_rest_reviews_rating; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_rest_reviews_rating ON dapitan_dine.restaurant_reviews USING btree (restaurant_id, status, rating);


--
-- Name: idx_restaurants_public; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_restaurants_public ON dapitan_dine.restaurants USING btree (status, restaurant_name) WHERE (deleted_at IS NULL);


--
-- Name: idx_table_capacity; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_table_capacity ON dapitan_dine.restaurant_tables USING btree (restaurant_id, capacity) WHERE is_active;


--
-- Name: idx_verification_customer; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE INDEX idx_verification_customer ON dapitan_dine.verification_records USING btree (customer_id, status, created_at DESC);


--
-- Name: uq_payment_reference; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE UNIQUE INDEX uq_payment_reference ON dapitan_dine.payments USING btree (restaurant_id, reference_number) WHERE (reference_number IS NOT NULL);


--
-- Name: uq_rest_review_order; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE UNIQUE INDEX uq_rest_review_order ON dapitan_dine.restaurant_reviews USING btree (order_id) WHERE (order_id IS NOT NULL);


--
-- Name: uq_rest_review_reservation; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE UNIQUE INDEX uq_rest_review_reservation ON dapitan_dine.restaurant_reviews USING btree (reservation_id) WHERE (reservation_id IS NOT NULL);


--
-- Name: uq_users_email; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE UNIQUE INDEX uq_users_email ON dapitan_dine.users USING btree (lower((email)::text)) WHERE ((email IS NOT NULL) AND (deleted_at IS NULL));


--
-- Name: uq_users_mobile; Type: INDEX; Schema: dapitan_dine; Owner: -
--

CREATE UNIQUE INDEX uq_users_mobile ON dapitan_dine.users USING btree (mobile_number) WHERE ((mobile_number IS NOT NULL) AND (deleted_at IS NULL));


--
-- Name: vw_public_menu_items _RETURN; Type: RULE; Schema: dapitan_dine; Owner: -
--

CREATE OR REPLACE VIEW dapitan_dine.vw_public_menu_items AS
 SELECT mi.menu_item_id,
    mi.restaurant_id,
    mi.category_id,
    mi.item_name,
    mi.description,
    mi.ingredients,
    mi.price,
    mi.is_available,
    COALESCE(round(avg(fr.rating), 2), 0.00) AS average_rating,
    count(fr.food_review_id) AS review_count
   FROM ((dapitan_dine.menu_items mi
     JOIN dapitan_dine.restaurants r ON ((r.restaurant_id = mi.restaurant_id)))
     LEFT JOIN dapitan_dine.food_reviews fr ON (((fr.menu_item_id = mi.menu_item_id) AND (fr.status = 'VISIBLE'::dapitan_dine.review_status))))
  WHERE ((r.status = 'APPROVED'::dapitan_dine.restaurant_status) AND (r.deleted_at IS NULL) AND mi.is_active AND (mi.deleted_at IS NULL))
  GROUP BY mi.menu_item_id;


--
-- Name: vw_public_restaurants _RETURN; Type: RULE; Schema: dapitan_dine; Owner: -
--

CREATE OR REPLACE VIEW dapitan_dine.vw_public_restaurants AS
 SELECT r.restaurant_id,
    r.restaurant_name,
    r.description,
    r.address_line,
    r.barangay,
    r.city,
    r.province,
    r.contact_number,
    COALESCE(round(avg(rr.rating), 2), 0.00) AS average_rating,
    count(rr.restaurant_review_id) AS review_count
   FROM (dapitan_dine.restaurants r
     LEFT JOIN dapitan_dine.restaurant_reviews rr ON (((rr.restaurant_id = r.restaurant_id) AND (rr.status = 'VISIBLE'::dapitan_dine.review_status))))
  WHERE ((r.status = 'APPROVED'::dapitan_dine.restaurant_status) AND (r.deleted_at IS NULL))
  GROUP BY r.restaurant_id;


--
-- Name: orders trg_audit_orders; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_audit_orders AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.orders FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('order_id');


--
-- Name: payments trg_audit_payments; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_audit_payments AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.payments FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('payment_id');


--
-- Name: reservations trg_audit_reservations; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_audit_reservations AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.reservations FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('reservation_id');


--
-- Name: restaurants trg_audit_restaurants; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_audit_restaurants AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.restaurants FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('restaurant_id');


--
-- Name: users trg_audit_users; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_audit_users AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.users FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('user_id');


--
-- Name: orders trg_guard_order_cancellation; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_guard_order_cancellation BEFORE UPDATE OF status ON dapitan_dine.orders FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_guard_order_cancellation();


--
-- Name: reservations trg_guard_reservation_cancellation; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_guard_reservation_cancellation BEFORE UPDATE OF status ON dapitan_dine.reservations FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_guard_reservation_cancellation();


--
-- Name: orders trg_order_status_history; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_order_status_history AFTER INSERT OR UPDATE OF status ON dapitan_dine.orders FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_log_order_status();


--
-- Name: payments trg_payment_status_history; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_payment_status_history AFTER INSERT OR UPDATE OF status ON dapitan_dine.payments FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_log_payment_status();


--
-- Name: order_items trg_recalculate_order_totals; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_recalculate_order_totals AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.order_items FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_recalculate_order_totals();


--
-- Name: reservations trg_reservation_status_history; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_reservation_status_history AFTER INSERT OR UPDATE OF status ON dapitan_dine.reservations FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_log_reservation_status();


--
-- Name: order_items trg_snapshot_order_item; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_snapshot_order_item BEFORE INSERT OR UPDATE OF menu_item_id, quantity ON dapitan_dine.order_items FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_snapshot_order_item();


--
-- Name: food_reviews trg_validate_food_review; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_validate_food_review BEFORE INSERT OR UPDATE ON dapitan_dine.food_reviews FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_validate_food_review();


--
-- Name: payments trg_validate_payment_restaurant; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_validate_payment_restaurant BEFORE INSERT OR UPDATE ON dapitan_dine.payments FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_validate_payment_restaurant();


--
-- Name: restaurant_reviews trg_validate_restaurant_review; Type: TRIGGER; Schema: dapitan_dine; Owner: -
--

CREATE TRIGGER trg_validate_restaurant_review BEFORE INSERT OR UPDATE ON dapitan_dine.restaurant_reviews FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_validate_restaurant_review();


--
-- Name: customer_profiles customer_profiles_customer_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.customer_profiles
    ADD CONSTRAINT customer_profiles_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: delivery_addresses delivery_addresses_customer_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.delivery_addresses
    ADD CONSTRAINT delivery_addresses_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: delivery_records delivery_records_order_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);


--
-- Name: delivery_records delivery_records_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: delivery_records delivery_records_updated_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: food_reviews food_reviews_customer_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: food_reviews food_reviews_menu_item_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES dapitan_dine.menu_items(menu_item_id);


--
-- Name: food_reviews food_reviews_order_item_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES dapitan_dine.order_items(order_item_id);


--
-- Name: identity_documents identity_documents_customer_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.identity_documents
    ADD CONSTRAINT identity_documents_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: menu_categories menu_categories_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_categories
    ADD CONSTRAINT menu_categories_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: menu_item_images menu_item_images_menu_item_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_item_images
    ADD CONSTRAINT menu_item_images_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES dapitan_dine.menu_items(menu_item_id);


--
-- Name: menu_items menu_items_category_id_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_items
    ADD CONSTRAINT menu_items_category_id_restaurant_id_fkey FOREIGN KEY (category_id, restaurant_id) REFERENCES dapitan_dine.menu_categories(category_id, restaurant_id);


--
-- Name: menu_items menu_items_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.menu_items
    ADD CONSTRAINT menu_items_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: order_items order_items_menu_item_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.order_items
    ADD CONSTRAINT order_items_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES dapitan_dine.menu_items(menu_item_id);


--
-- Name: order_items order_items_order_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);


--
-- Name: order_status_history order_status_history_changed_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.order_status_history
    ADD CONSTRAINT order_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: order_status_history order_status_history_order_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.order_status_history
    ADD CONSTRAINT order_status_history_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);


--
-- Name: orders orders_admin_intervened_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_admin_intervened_by_fkey FOREIGN KEY (admin_intervened_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: orders orders_cancelled_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_cancelled_by_fkey FOREIGN KEY (cancelled_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: orders orders_confirmed_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: orders orders_customer_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: orders orders_delivery_address_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_delivery_address_id_fkey FOREIGN KEY (delivery_address_id) REFERENCES dapitan_dine.delivery_addresses(delivery_address_id);


--
-- Name: orders orders_reservation_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES dapitan_dine.reservations(reservation_id);


--
-- Name: orders orders_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: payment_proofs payment_proofs_payment_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payment_proofs
    ADD CONSTRAINT payment_proofs_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES dapitan_dine.payments(payment_id);


--
-- Name: payment_proofs payment_proofs_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payment_proofs
    ADD CONSTRAINT payment_proofs_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: payment_status_history payment_status_history_changed_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payment_status_history
    ADD CONSTRAINT payment_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: payment_status_history payment_status_history_payment_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payment_status_history
    ADD CONSTRAINT payment_status_history_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES dapitan_dine.payments(payment_id);


--
-- Name: payments payments_order_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);


--
-- Name: payments payments_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: payments payments_restaurant_payment_method_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_restaurant_payment_method_id_fkey FOREIGN KEY (restaurant_payment_method_id) REFERENCES dapitan_dine.restaurant_payment_methods(restaurant_payment_method_id);


--
-- Name: payments payments_verified_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: reservation_status_history reservation_status_history_changed_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservation_status_history
    ADD CONSTRAINT reservation_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: reservation_status_history reservation_status_history_reservation_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservation_status_history
    ADD CONSTRAINT reservation_status_history_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES dapitan_dine.reservations(reservation_id);


--
-- Name: reservations reservations_admin_intervened_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_admin_intervened_by_fkey FOREIGN KEY (admin_intervened_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: reservations reservations_cancelled_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_cancelled_by_fkey FOREIGN KEY (cancelled_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: reservations reservations_confirmed_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: reservations reservations_customer_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: reservations reservations_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: reservations reservations_table_id_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_table_id_restaurant_id_fkey FOREIGN KEY (table_id, restaurant_id) REFERENCES dapitan_dine.restaurant_tables(table_id, restaurant_id);


--
-- Name: restaurant_approvals restaurant_approvals_business_document_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_approvals
    ADD CONSTRAINT restaurant_approvals_business_document_id_fkey FOREIGN KEY (business_document_id) REFERENCES dapitan_dine.restaurant_business_documents(business_document_id);


--
-- Name: restaurant_approvals restaurant_approvals_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_approvals
    ADD CONSTRAINT restaurant_approvals_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: restaurant_approvals restaurant_approvals_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_approvals
    ADD CONSTRAINT restaurant_approvals_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: restaurant_business_documents restaurant_business_documents_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_business_documents
    ADD CONSTRAINT restaurant_business_documents_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: restaurant_closures restaurant_closures_created_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_closures
    ADD CONSTRAINT restaurant_closures_created_by_fkey FOREIGN KEY (created_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: restaurant_closures restaurant_closures_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_closures
    ADD CONSTRAINT restaurant_closures_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: restaurant_images restaurant_images_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_images
    ADD CONSTRAINT restaurant_images_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: restaurant_memberships restaurant_memberships_invited_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: restaurant_memberships restaurant_memberships_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: restaurant_memberships restaurant_memberships_user_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: restaurant_operating_hours restaurant_operating_hours_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_operating_hours
    ADD CONSTRAINT restaurant_operating_hours_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: restaurant_payment_methods restaurant_payment_methods_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_payment_methods
    ADD CONSTRAINT restaurant_payment_methods_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: restaurant_reviews restaurant_reviews_customer_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: restaurant_reviews restaurant_reviews_order_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);


--
-- Name: restaurant_reviews restaurant_reviews_reservation_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES dapitan_dine.reservations(reservation_id);


--
-- Name: restaurant_reviews restaurant_reviews_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: restaurant_tables restaurant_tables_restaurant_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurant_tables
    ADD CONSTRAINT restaurant_tables_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);


--
-- Name: restaurants restaurants_approved_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurants
    ADD CONSTRAINT restaurants_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: restaurants restaurants_owner_user_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.restaurants
    ADD CONSTRAINT restaurants_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: review_moderation_history review_moderation_history_moderated_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.review_moderation_history
    ADD CONSTRAINT review_moderation_history_moderated_by_fkey FOREIGN KEY (moderated_by) REFERENCES dapitan_dine.users(user_id);


--
-- Name: table_images table_images_table_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.table_images
    ADD CONSTRAINT table_images_table_id_fkey FOREIGN KEY (table_id) REFERENCES dapitan_dine.restaurant_tables(table_id);


--
-- Name: verification_records verification_records_customer_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.verification_records
    ADD CONSTRAINT verification_records_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);


--
-- Name: verification_records verification_records_identity_document_id_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.verification_records
    ADD CONSTRAINT verification_records_identity_document_id_fkey FOREIGN KEY (identity_document_id) REFERENCES dapitan_dine.identity_documents(identity_document_id);


--
-- Name: verification_records verification_records_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: dapitan_dine; Owner: -
--

ALTER TABLE ONLY dapitan_dine.verification_records
    ADD CONSTRAINT verification_records_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES dapitan_dine.users(user_id);


--
-- PostgreSQL database dump complete
--

-- Enforce security_invoker on views (PostgreSQL 15+ / Supabase best practice)
DO $$
BEGIN
    IF current_setting('server_version_num')::int >= 150000 THEN
        ALTER VIEW dapitan_dine.vw_public_menu_items SET (security_invoker = true);
        ALTER VIEW dapitan_dine.vw_public_restaurants SET (security_invoker = true);
        ALTER VIEW dapitan_dine.vw_restaurant_orders SET (security_invoker = true);
        ALTER VIEW dapitan_dine.vw_restaurant_payment_summary SET (security_invoker = true);
        ALTER VIEW dapitan_dine.vw_restaurant_reservations SET (security_invoker = true);
    END IF;
END $$;
