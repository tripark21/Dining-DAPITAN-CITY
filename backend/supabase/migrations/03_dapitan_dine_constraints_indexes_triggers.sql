SELECT pg_catalog.set_config('search_path', 'dapitan_dine, public, extensions', false);
ALTER TABLE ONLY dapitan_dine.audit_logs ALTER COLUMN audit_log_id SET DEFAULT nextval('dapitan_dine.audit_logs_audit_log_id_seq'::regclass);
ALTER TABLE ONLY dapitan_dine.orders ALTER COLUMN order_number SET DEFAULT nextval('dapitan_dine.orders_order_number_seq'::regclass);
ALTER TABLE ONLY dapitan_dine.audit_logs
    ADD CONSTRAINT audit_logs_pkey PRIMARY KEY (audit_log_id);
ALTER TABLE ONLY dapitan_dine.customer_profiles
    ADD CONSTRAINT customer_profiles_pkey PRIMARY KEY (customer_id);
ALTER TABLE ONLY dapitan_dine.delivery_addresses
    ADD CONSTRAINT delivery_addresses_pkey PRIMARY KEY (delivery_address_id);
ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_order_id_key UNIQUE (order_id);
ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_pkey PRIMARY KEY (delivery_record_id);
ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_order_item_id_key UNIQUE (order_item_id);
ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_pkey PRIMARY KEY (food_review_id);
ALTER TABLE ONLY dapitan_dine.identity_documents
    ADD CONSTRAINT identity_documents_pkey PRIMARY KEY (identity_document_id);
ALTER TABLE ONLY dapitan_dine.menu_categories
    ADD CONSTRAINT menu_categories_category_id_restaurant_id_key UNIQUE (category_id, restaurant_id);
ALTER TABLE ONLY dapitan_dine.menu_categories
    ADD CONSTRAINT menu_categories_pkey PRIMARY KEY (category_id);
ALTER TABLE ONLY dapitan_dine.menu_categories
    ADD CONSTRAINT menu_categories_restaurant_id_category_name_key UNIQUE (restaurant_id, category_name);
ALTER TABLE ONLY dapitan_dine.menu_item_images
    ADD CONSTRAINT menu_item_images_pkey PRIMARY KEY (menu_item_image_id);
ALTER TABLE ONLY dapitan_dine.menu_items
    ADD CONSTRAINT menu_items_menu_item_id_restaurant_id_key UNIQUE (menu_item_id, restaurant_id);
ALTER TABLE ONLY dapitan_dine.menu_items
    ADD CONSTRAINT menu_items_pkey PRIMARY KEY (menu_item_id);
ALTER TABLE ONLY dapitan_dine.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (notification_id);
ALTER TABLE ONLY dapitan_dine.order_items
    ADD CONSTRAINT order_items_pkey PRIMARY KEY (order_item_id);
ALTER TABLE ONLY dapitan_dine.order_status_history
    ADD CONSTRAINT order_status_history_pkey PRIMARY KEY (order_status_history_id);
ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_order_number_key UNIQUE (order_number);
ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (order_id);
ALTER TABLE ONLY dapitan_dine.payment_proofs
    ADD CONSTRAINT payment_proofs_pkey PRIMARY KEY (payment_proof_id);
ALTER TABLE ONLY dapitan_dine.payment_status_history
    ADD CONSTRAINT payment_status_history_pkey PRIMARY KEY (payment_status_history_id);
ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (payment_id);
ALTER TABLE ONLY dapitan_dine.reservation_status_history
    ADD CONSTRAINT reservation_status_history_pkey PRIMARY KEY (reservation_status_history_id);
ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_pkey PRIMARY KEY (reservation_id);
ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_table_id_tstzrange_excl EXCLUDE USING gist (table_id WITH =, tstzrange(starts_at, ends_at, '[)'::text) WITH &&) WHERE ((status = ANY (ARRAY['PENDING'::dapitan_dine.reservation_status, 'CONFIRMED'::dapitan_dine.reservation_status])));
ALTER TABLE ONLY dapitan_dine.restaurant_approvals
    ADD CONSTRAINT restaurant_approvals_pkey PRIMARY KEY (restaurant_approval_id);
ALTER TABLE ONLY dapitan_dine.restaurant_business_documents
    ADD CONSTRAINT restaurant_business_documents_pkey PRIMARY KEY (business_document_id);
ALTER TABLE ONLY dapitan_dine.restaurant_closures
    ADD CONSTRAINT restaurant_closures_pkey PRIMARY KEY (closure_id);
ALTER TABLE ONLY dapitan_dine.restaurant_images
    ADD CONSTRAINT restaurant_images_pkey PRIMARY KEY (restaurant_image_id);
ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_pkey PRIMARY KEY (membership_id);
ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_restaurant_id_user_id_key UNIQUE (restaurant_id, user_id);
ALTER TABLE ONLY dapitan_dine.restaurant_operating_hours
    ADD CONSTRAINT restaurant_operating_hours_pkey PRIMARY KEY (operating_hour_id);
ALTER TABLE ONLY dapitan_dine.restaurant_operating_hours
    ADD CONSTRAINT restaurant_operating_hours_restaurant_id_day_of_week_opens__key UNIQUE (restaurant_id, day_of_week, opens_at);
ALTER TABLE ONLY dapitan_dine.restaurant_payment_methods
    ADD CONSTRAINT restaurant_payment_methods_pkey PRIMARY KEY (restaurant_payment_method_id);
ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_pkey PRIMARY KEY (restaurant_review_id);
ALTER TABLE ONLY dapitan_dine.restaurant_tables
    ADD CONSTRAINT restaurant_tables_pkey PRIMARY KEY (table_id);
ALTER TABLE ONLY dapitan_dine.restaurant_tables
    ADD CONSTRAINT restaurant_tables_restaurant_id_table_code_key UNIQUE (restaurant_id, table_code);
ALTER TABLE ONLY dapitan_dine.restaurant_tables
    ADD CONSTRAINT restaurant_tables_table_id_restaurant_id_key UNIQUE (table_id, restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurants
    ADD CONSTRAINT restaurants_pkey PRIMARY KEY (restaurant_id);
ALTER TABLE ONLY dapitan_dine.review_moderation_history
    ADD CONSTRAINT review_moderation_history_pkey PRIMARY KEY (moderation_id);
ALTER TABLE ONLY dapitan_dine.table_images
    ADD CONSTRAINT table_images_pkey PRIMARY KEY (table_image_id);
ALTER TABLE ONLY dapitan_dine.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (user_id);
ALTER TABLE ONLY dapitan_dine.verification_records
    ADD CONSTRAINT verification_records_pkey PRIMARY KEY (verification_record_id);
CREATE INDEX idx_audit_table_time ON dapitan_dine.audit_logs USING btree (table_name, changed_at DESC);
CREATE INDEX idx_food_reviews_rating ON dapitan_dine.food_reviews USING btree (menu_item_id, status, rating);
CREATE INDEX idx_identity_docs_customer ON dapitan_dine.identity_documents USING btree (customer_id, uploaded_at DESC);
CREATE INDEX idx_membership_user ON dapitan_dine.restaurant_memberships USING btree (user_id, is_active);
CREATE INDEX idx_menu_available ON dapitan_dine.menu_items USING btree (restaurant_id, is_available, item_name) WHERE (is_active AND (deleted_at IS NULL));
CREATE INDEX idx_notifications_unread ON dapitan_dine.notifications USING btree (user_id, created_at DESC) WHERE (is_read = false);
CREATE INDEX idx_order_items_order ON dapitan_dine.order_items USING btree (order_id);
CREATE INDEX idx_orders_customer ON dapitan_dine.orders USING btree (customer_id, created_at DESC);
CREATE INDEX idx_orders_restaurant_status ON dapitan_dine.orders USING btree (restaurant_id, status, created_at DESC);
CREATE INDEX idx_payment_order ON dapitan_dine.payments USING btree (order_id, created_at DESC);
CREATE INDEX idx_payment_restaurant_status ON dapitan_dine.payments USING btree (restaurant_id, status, created_at DESC);
CREATE INDEX idx_res_customer ON dapitan_dine.reservations USING btree (customer_id, starts_at DESC);
CREATE INDEX idx_res_restaurant_status ON dapitan_dine.reservations USING btree (restaurant_id, status, starts_at);
CREATE INDEX idx_rest_reviews_rating ON dapitan_dine.restaurant_reviews USING btree (restaurant_id, status, rating);
CREATE INDEX idx_restaurants_public ON dapitan_dine.restaurants USING btree (status, restaurant_name) WHERE (deleted_at IS NULL);
CREATE INDEX idx_table_capacity ON dapitan_dine.restaurant_tables USING btree (restaurant_id, capacity) WHERE is_active;
CREATE INDEX idx_verification_customer ON dapitan_dine.verification_records USING btree (customer_id, status, created_at DESC);
CREATE UNIQUE INDEX uq_payment_reference ON dapitan_dine.payments USING btree (restaurant_id, reference_number) WHERE (reference_number IS NOT NULL);
CREATE UNIQUE INDEX uq_rest_review_order ON dapitan_dine.restaurant_reviews USING btree (order_id) WHERE (order_id IS NOT NULL);
CREATE UNIQUE INDEX uq_rest_review_reservation ON dapitan_dine.restaurant_reviews USING btree (reservation_id) WHERE (reservation_id IS NOT NULL);
CREATE UNIQUE INDEX uq_users_email ON dapitan_dine.users USING btree (lower((email)::text)) WHERE ((email IS NOT NULL) AND (deleted_at IS NULL));
CREATE UNIQUE INDEX uq_users_mobile ON dapitan_dine.users USING btree (mobile_number) WHERE ((mobile_number IS NOT NULL) AND (deleted_at IS NULL));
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
CREATE TRIGGER trg_audit_orders AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.orders FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('order_id');
CREATE TRIGGER trg_audit_payments AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.payments FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('payment_id');
CREATE TRIGGER trg_audit_reservations AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.reservations FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('reservation_id');
CREATE TRIGGER trg_audit_restaurants AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.restaurants FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('restaurant_id');
CREATE TRIGGER trg_audit_users AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.users FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_audit_row_change('user_id');
CREATE TRIGGER trg_guard_order_cancellation BEFORE UPDATE OF status ON dapitan_dine.orders FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_guard_order_cancellation();
CREATE TRIGGER trg_guard_reservation_cancellation BEFORE UPDATE OF status ON dapitan_dine.reservations FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_guard_reservation_cancellation();
CREATE TRIGGER trg_order_status_history AFTER INSERT OR UPDATE OF status ON dapitan_dine.orders FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_log_order_status();
CREATE TRIGGER trg_payment_status_history AFTER INSERT OR UPDATE OF status ON dapitan_dine.payments FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_log_payment_status();
CREATE TRIGGER trg_recalculate_order_totals AFTER INSERT OR DELETE OR UPDATE ON dapitan_dine.order_items FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_recalculate_order_totals();
CREATE TRIGGER trg_reservation_status_history AFTER INSERT OR UPDATE OF status ON dapitan_dine.reservations FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_log_reservation_status();
CREATE TRIGGER trg_snapshot_order_item BEFORE INSERT OR UPDATE OF menu_item_id, quantity ON dapitan_dine.order_items FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_snapshot_order_item();
CREATE TRIGGER trg_validate_food_review BEFORE INSERT OR UPDATE ON dapitan_dine.food_reviews FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_validate_food_review();
CREATE TRIGGER trg_validate_payment_restaurant BEFORE INSERT OR UPDATE ON dapitan_dine.payments FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_validate_payment_restaurant();
CREATE TRIGGER trg_validate_restaurant_review BEFORE INSERT OR UPDATE ON dapitan_dine.restaurant_reviews FOR EACH ROW EXECUTE FUNCTION dapitan_dine.fn_validate_restaurant_review();
ALTER TABLE ONLY dapitan_dine.customer_profiles
    ADD CONSTRAINT customer_profiles_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.delivery_addresses
    ADD CONSTRAINT delivery_addresses_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);
ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.delivery_records
    ADD CONSTRAINT delivery_records_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES dapitan_dine.menu_items(menu_item_id);
ALTER TABLE ONLY dapitan_dine.food_reviews
    ADD CONSTRAINT food_reviews_order_item_id_fkey FOREIGN KEY (order_item_id) REFERENCES dapitan_dine.order_items(order_item_id);
ALTER TABLE ONLY dapitan_dine.identity_documents
    ADD CONSTRAINT identity_documents_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.menu_categories
    ADD CONSTRAINT menu_categories_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.menu_item_images
    ADD CONSTRAINT menu_item_images_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES dapitan_dine.menu_items(menu_item_id);
ALTER TABLE ONLY dapitan_dine.menu_items
    ADD CONSTRAINT menu_items_category_id_restaurant_id_fkey FOREIGN KEY (category_id, restaurant_id) REFERENCES dapitan_dine.menu_categories(category_id, restaurant_id);
ALTER TABLE ONLY dapitan_dine.menu_items
    ADD CONSTRAINT menu_items_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.order_items
    ADD CONSTRAINT order_items_menu_item_id_fkey FOREIGN KEY (menu_item_id) REFERENCES dapitan_dine.menu_items(menu_item_id);
ALTER TABLE ONLY dapitan_dine.order_items
    ADD CONSTRAINT order_items_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);
ALTER TABLE ONLY dapitan_dine.order_status_history
    ADD CONSTRAINT order_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.order_status_history
    ADD CONSTRAINT order_status_history_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);
ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_admin_intervened_by_fkey FOREIGN KEY (admin_intervened_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_cancelled_by_fkey FOREIGN KEY (cancelled_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_delivery_address_id_fkey FOREIGN KEY (delivery_address_id) REFERENCES dapitan_dine.delivery_addresses(delivery_address_id);
ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES dapitan_dine.reservations(reservation_id);
ALTER TABLE ONLY dapitan_dine.orders
    ADD CONSTRAINT orders_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.payment_proofs
    ADD CONSTRAINT payment_proofs_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES dapitan_dine.payments(payment_id);
ALTER TABLE ONLY dapitan_dine.payment_proofs
    ADD CONSTRAINT payment_proofs_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.payment_status_history
    ADD CONSTRAINT payment_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.payment_status_history
    ADD CONSTRAINT payment_status_history_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES dapitan_dine.payments(payment_id);
ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);
ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_restaurant_payment_method_id_fkey FOREIGN KEY (restaurant_payment_method_id) REFERENCES dapitan_dine.restaurant_payment_methods(restaurant_payment_method_id);
ALTER TABLE ONLY dapitan_dine.payments
    ADD CONSTRAINT payments_verified_by_fkey FOREIGN KEY (verified_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.reservation_status_history
    ADD CONSTRAINT reservation_status_history_changed_by_fkey FOREIGN KEY (changed_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.reservation_status_history
    ADD CONSTRAINT reservation_status_history_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES dapitan_dine.reservations(reservation_id);
ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_admin_intervened_by_fkey FOREIGN KEY (admin_intervened_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_cancelled_by_fkey FOREIGN KEY (cancelled_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.reservations
    ADD CONSTRAINT reservations_table_id_restaurant_id_fkey FOREIGN KEY (table_id, restaurant_id) REFERENCES dapitan_dine.restaurant_tables(table_id, restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurant_approvals
    ADD CONSTRAINT restaurant_approvals_business_document_id_fkey FOREIGN KEY (business_document_id) REFERENCES dapitan_dine.restaurant_business_documents(business_document_id);
ALTER TABLE ONLY dapitan_dine.restaurant_approvals
    ADD CONSTRAINT restaurant_approvals_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurant_approvals
    ADD CONSTRAINT restaurant_approvals_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.restaurant_business_documents
    ADD CONSTRAINT restaurant_business_documents_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurant_closures
    ADD CONSTRAINT restaurant_closures_created_by_fkey FOREIGN KEY (created_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.restaurant_closures
    ADD CONSTRAINT restaurant_closures_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurant_images
    ADD CONSTRAINT restaurant_images_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_invited_by_fkey FOREIGN KEY (invited_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurant_memberships
    ADD CONSTRAINT restaurant_memberships_user_id_fkey FOREIGN KEY (user_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.restaurant_operating_hours
    ADD CONSTRAINT restaurant_operating_hours_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurant_payment_methods
    ADD CONSTRAINT restaurant_payment_methods_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_order_id_fkey FOREIGN KEY (order_id) REFERENCES dapitan_dine.orders(order_id);
ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_reservation_id_fkey FOREIGN KEY (reservation_id) REFERENCES dapitan_dine.reservations(reservation_id);
ALTER TABLE ONLY dapitan_dine.restaurant_reviews
    ADD CONSTRAINT restaurant_reviews_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurant_tables
    ADD CONSTRAINT restaurant_tables_restaurant_id_fkey FOREIGN KEY (restaurant_id) REFERENCES dapitan_dine.restaurants(restaurant_id);
ALTER TABLE ONLY dapitan_dine.restaurants
    ADD CONSTRAINT restaurants_approved_by_fkey FOREIGN KEY (approved_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.restaurants
    ADD CONSTRAINT restaurants_owner_user_id_fkey FOREIGN KEY (owner_user_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.review_moderation_history
    ADD CONSTRAINT review_moderation_history_moderated_by_fkey FOREIGN KEY (moderated_by) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.table_images
    ADD CONSTRAINT table_images_table_id_fkey FOREIGN KEY (table_id) REFERENCES dapitan_dine.restaurant_tables(table_id);
ALTER TABLE ONLY dapitan_dine.verification_records
    ADD CONSTRAINT verification_records_customer_id_fkey FOREIGN KEY (customer_id) REFERENCES dapitan_dine.users(user_id);
ALTER TABLE ONLY dapitan_dine.verification_records
    ADD CONSTRAINT verification_records_identity_document_id_fkey FOREIGN KEY (identity_document_id) REFERENCES dapitan_dine.identity_documents(identity_document_id);
ALTER TABLE ONLY dapitan_dine.verification_records
    ADD CONSTRAINT verification_records_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES dapitan_dine.users(user_id);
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
