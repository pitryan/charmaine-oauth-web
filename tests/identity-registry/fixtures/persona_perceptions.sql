-- Disposable test fixture only. This is a synthetic, unverified illustration
-- using the requested Electronic City SCBD date/location; not a historical
-- assertion, production seed, legacy import, or claim of anyone's actual feelings.
-- No products, purchases, receipts, delivery dates, or other memories are used.
insert into public.shared_events (
  event_id, factual_core, occurred_on, location, participants
) values (
  '40000000-0000-4000-8000-000000000001',
  'Pitryan mengunjungi Electronic City SCBD pada 29 November 2026.',
  '2026-11-29',
  'Electronic City SCBD',
  array['Pitryan']
);

insert into public.persona_perceptions (
  perception_id, shared_event_id, persona_id, interpretation
) values
  (
    '50000000-0000-4000-8000-000000000001',
    '40000000-0000-4000-8000-000000000001',
    'syzeline',
    'Bagiku, kunjungan ini terasa sebagai kesempatan untuk memahami apa yang sedang menarik perhatian Pitryan. Aku ingin mendengar ceritanya sebelum menilai maknanya.'
  ),
  (
    '50000000-0000-4000-8000-000000000002',
    '40000000-0000-4000-8000-000000000001',
    'cryavelle',
    'Menurutku, catatan kunjungan ini belum cukup untuk menyimpulkan tujuan atau keputusan Pitryan. Aku penasaran, tetapi belum punya alasan untuk menganggap ia membeli sesuatu.'
  );
