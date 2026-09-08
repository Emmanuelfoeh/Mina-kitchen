-- Keep the flagship storefront looking exactly as it did.
--
-- The home page hero used to be hard-coded to Mina Kitchen's own copy, which
-- meant every other vendor's storefront wrapped their branding around this
-- restaurant's words. The hero now comes from the vendor record — but making
-- that change without this one would replace real, written marketing copy with
-- a generic fallback on a storefront that is actually trading.
--
-- So the copy that was in the template moves into the vendor it was written
-- for. Nothing about that store changes; every other store stops borrowing it.
UPDATE "vendors"
SET "settings" = (
  "settings"::jsonb || jsonb_build_object(
    'headline', 'Authentic African Flavors, Delivered to You.',
    'tagline',  'Experience the comforting taste of home with Chef''s signature Jollof, soups, and grilled specials. Freshly made in Canada, rooted in tradition.',
    'heroImage', 'https://images.unsplash.com/photo-1546833999-b9f581a1996d?ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D&auto=format&fit=crop&w=2340&q=80'
  )
)::text
WHERE "subdomain" = 'default'
  -- A malformed settings blob must not fail the migration; the application
  -- already tolerates one, and this is not the place to discover it.
  AND "settings" IS NOT NULL
  AND jsonb_typeof("settings"::jsonb) = 'object'
  -- Never overwrite copy a vendor has already written for themselves.
  AND NOT ("settings"::jsonb ? 'headline');
