-- Owner, 12 Dec 2026: plans that limited clothes (the student plans) now cover any clothing.
-- Still not covered: bedding, heavy bedding, curtains and bags; Student Plus keeps its 3 shoe washes a month.
-- Household and business plans are unchanged.
update public.plans set category_limits = '{"bags": 0, "shoes": 0, "curtains": 0, "bedding-home": 0, "heavy-bedding": 0}'::jsonb,
       blurb = 'Any clothes, including uniforms and native wear (not bedding, curtains, bags or shoes). Drop off at the hub or book a paid pickup.',
       updated_at = now()
 where slug = 'student_basic';
update public.plans set category_limits = '{"bags": 0, "shoes": 3, "curtains": 0, "bedding-home": 0, "heavy-bedding": 0}'::jsonb,
       blurb = 'Any clothes plus 3 shoe washes a month (not bedding, curtains or bags). Drop off at the hub or book a paid pickup.',
       updated_at = now()
 where slug = 'student_plus';
