-- Idempotent demo-only user_account credentials for isolated classroom runs.
-- Only applies to untouched demo officials without an account yet.
-- Demo passwords (isolated demo DB only):
--   admin     / Admin123!     (ADMIN)
--   responder / Responder123! (RESPONDER)
BEGIN;
SET LOCAL search_path = safetynet_dataad, public, extensions;

INSERT INTO user_account(official_id, username, password_hash, role, is_active)
SELECT o.official_id,
       'responder',
       'scrypt$16384$8$1$580cdc085a6510f6eb781b66b94ea792$a78b06515a699734f32ab68f76972f69b0470836728e1fef224da49bad31383c32645ee2ba0511fd9574b7517f771ee8282ec7a978993fbce32c802ccde30fa4',
       'RESPONDER',
       TRUE
FROM barangay_official o
WHERE o.full_name = 'Demo Official A'
  AND NOT EXISTS (SELECT 1 FROM user_account ua WHERE ua.official_id = o.official_id)
  AND NOT EXISTS (SELECT 1 FROM user_account ua WHERE LOWER(ua.username) = 'responder');

INSERT INTO user_account(official_id, username, password_hash, role, is_active)
SELECT o.official_id,
       'admin',
       'scrypt$16384$8$1$0a8be3137baf4e2d2093c9fa5b214103$f2ce9cd480de0e43029bb62b055f34ae163abb42136ff4ab9ac29c780468b8f448149d81956e7d166e57e4f183d8c66f289fd8a20e9abb724ac65ec1c7c05d86',
       'ADMIN',
       TRUE
FROM barangay_official o
WHERE o.full_name = 'Demo Official B'
  AND NOT EXISTS (SELECT 1 FROM user_account ua WHERE ua.official_id = o.official_id)
  AND NOT EXISTS (SELECT 1 FROM user_account ua WHERE LOWER(ua.username) = 'admin');

COMMIT;
