-- 1. Keep dapitan_dine private from Supabase PostgREST Data API roles (anon / authenticated)
REVOKE ALL ON SCHEMA dapitan_dine FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA dapitan_dine FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA dapitan_dine FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL ROUTINES IN SCHEMA dapitan_dine FROM PUBLIC, anon, authenticated;

-- 2. Enable RLS across all dapitan_dine tables as defense-in-depth
--    (Express backend connects via the postgres role with BYPASSRLS;
--     no permissive anon/authenticated policies exist.)
DO $$
DECLARE
    tbl record;
BEGIN
    FOR tbl IN
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'dapitan_dine'
    LOOP
        EXECUTE format('ALTER TABLE dapitan_dine.%I ENABLE ROW LEVEL SECURITY;', tbl.tablename);
    END LOOP;
END $$;

-- 3. Create private Supabase Storage bucket for documents, proofs, QR codes & media
--    (All downloads remain gated by Express MVC RBAC & ownership controllers.)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'dapitan-dine-private',
    'dapitan-dine-private',
    false,
    10485760,
    ARRAY['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
    public = EXCLUDED.public,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;
