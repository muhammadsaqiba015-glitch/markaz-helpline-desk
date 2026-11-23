-- ── 1. internal_notes — agents + service role only, never public ─────────────
ALTER TABLE internal_notes ENABLE ROW LEVEL SECURITY;

CREATE POLICY "internal_notes_agents"
  ON internal_notes FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

CREATE POLICY "internal_notes_service"
  ON internal_notes FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- ── 2. reseller_profiles — agents + service role only ────────────────────────
ALTER TABLE reseller_profiles ENABLE ROW LEVEL SECURITY;

CREATE POLICY "reseller_profiles_agents"
  ON reseller_profiles FOR ALL TO authenticated
  USING (true) WITH CHECK (true);

CREATE POLICY "reseller_profiles_service"
  ON reseller_profiles FOR ALL TO service_role
  USING (true) WITH CHECK (true);

-- ── 3. tickets — drop open public policy, replace with reseller-scoped one ───
DROP POLICY IF EXISTS "Public temporary access" ON tickets;

CREATE POLICY "tickets_own_reseller"
  ON tickets FOR ALL TO anon
  USING  ((auth.jwt() -> 'app_metadata' ->> 'reseller_id') = reseller_id)
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'reseller_id') = reseller_id);

-- ── 4. messages — drop "Allow all" for public, scope to own tickets ───────────
DROP POLICY IF EXISTS "Allow all" ON messages;

CREATE POLICY "messages_own_reseller_read"
  ON messages FOR SELECT TO anon
  USING (
    EXISTS (
      SELECT 1 FROM tickets t
      WHERE t.id = ticket_id
        AND (auth.jwt() -> 'app_metadata' ->> 'reseller_id') = t.reseller_id
    )
  );

CREATE POLICY "messages_own_reseller_insert"
  ON messages FOR INSERT TO anon
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM tickets t
      WHERE t.id = ticket_id
        AND (auth.jwt() -> 'app_metadata' ->> 'reseller_id') = t.reseller_id
    )
  );

CREATE POLICY "messages_service"
  ON messages FOR ALL TO service_role
  USING (true) WITH CHECK (true);

CREATE POLICY "messages_authenticated"
  ON messages FOR ALL TO authenticated
  USING (true) WITH CHECK (true);
