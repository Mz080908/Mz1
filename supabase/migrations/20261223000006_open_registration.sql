-- =====================================================================
-- 006 — Open registration
--  * Removes the invitation-only signup gate on auth.users.
--  * Anyone can sign up with email/password or Google.
--  * New accounts get the 'user' role by default; the bootstrap admin
--    still becomes 'admin', and a pending invitation can still assign a role.
-- =====================================================================

drop trigger if exists enforce_invitation_only_signup on auth.users;
drop function if exists public.enforce_invitation_only_signup();
