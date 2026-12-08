/*
 * Supabase project configuration.
 *
 * Fill in the project URL and the PUBLIC anon key from:
 * Supabase Dashboard → Project Settings → API.
 *
 * The anon key is designed to be used in browser code and is safe to publish
 * together with Row Level Security policies. NEVER put a service_role key here.
 */
(function (global) {
  global.INK_SUPABASE = global.INK_SUPABASE || {
    url: 'https://dtvjqvhdcyqmkuunjnjo.supabase.co',
    anonKey: 'sb_publishable_r-mjBV599M4MqIzj8AYwoA_szwo-MgA',
    bucket: 'books'
  };
})(window);
