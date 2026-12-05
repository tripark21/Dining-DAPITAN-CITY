SELECT pg_catalog.set_config('search_path', 'dapitan_dine, public, extensions', false);
SET default_tablespace = '';
SET default_table_access_method = heap;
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
CREATE SEQUENCE dapitan_dine.audit_logs_audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE dapitan_dine.audit_logs_audit_log_id_seq OWNED BY dapitan_dine.audit_logs.audit_log_id;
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
CREATE TABLE dapitan_dine.menu_categories (
    category_id uuid DEFAULT gen_random_uuid() NOT NULL,
    restaurant_id uuid NOT NULL,
    category_name character varying(120) NOT NULL,
    description text,
    display_order integer DEFAULT 0,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);
CREATE TABLE dapitan_dine.menu_item_images (
    menu_item_image_id uuid DEFAULT gen_random_uuid() NOT NULL,
    menu_item_id uuid NOT NULL,
    storage_key text NOT NULL,
    caption character varying(255),
    display_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now()
);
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
CREATE TABLE dapitan_dine.order_status_history (
    order_status_history_id uuid DEFAULT gen_random_uuid() NOT NULL,
    order_id uuid NOT NULL,
    old_status dapitan_dine.order_status,
    new_status dapitan_dine.order_status NOT NULL,
    changed_by uuid,
    change_reason text,
    changed_at timestamp with time zone DEFAULT now()
);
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
CREATE SEQUENCE dapitan_dine.orders_order_number_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;
ALTER SEQUENCE dapitan_dine.orders_order_number_seq OWNED BY dapitan_dine.orders.order_number;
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
CREATE TABLE dapitan_dine.payment_status_history (
    payment_status_history_id uuid DEFAULT gen_random_uuid() NOT NULL,
    payment_id uuid NOT NULL,
    old_status dapitan_dine.payment_status,
    new_status dapitan_dine.payment_status NOT NULL,
    changed_by uuid,
    change_reason text,
    changed_at timestamp with time zone DEFAULT now()
);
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
CREATE TABLE dapitan_dine.reservation_status_history (
    reservation_status_history_id uuid DEFAULT gen_random_uuid() NOT NULL,
    reservation_id uuid NOT NULL,
    old_status dapitan_dine.reservation_status,
    new_status dapitan_dine.reservation_status NOT NULL,
    changed_by uuid,
    change_reason text,
    changed_at timestamp with time zone DEFAULT now()
);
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
CREATE TABLE dapitan_dine.table_images (
    table_image_id uuid DEFAULT gen_random_uuid() NOT NULL,
    table_id uuid NOT NULL,
    storage_key text NOT NULL,
    caption character varying(255),
    display_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now()
);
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
