-- Public HackAI demo evidence for Vincent Wong → Jonathan David McKesey.
insert into public.people (profile_url, name)
values
  ('https://github.com/vinceklw', 'Vincent Wong'),
  ('https://github.com/jmckesey', 'Jonathan David McKesey'),
  ('https://github.com/juliancruzet', 'Julian Cruzet'),
  ('https://github.com/shamsharoon', 'Shams Haroon')
on conflict (profile_url) do nothing;

insert into public.relationships
  (from_profile_url, to_profile_url, type, date, evidence, source_url)
values
  ('https://github.com/jmckesey', 'https://github.com/vinceklw',
    'project_collaboration', '2026-01-25', 'Jonathan and Vincent built CutOS together at HackHive 2026.',
    'https://devpost.com/software/cutos'),
  ('https://github.com/juliancruzet', 'https://github.com/vinceklw',
    'project_collaboration', '2026-01-25', 'Julian and Vincent built CutOS together at HackHive 2026.',
    'https://devpost.com/software/cutos'),
  ('https://github.com/jmckesey', 'https://github.com/juliancruzet',
    'project_collaboration', '2026-01-25', 'Jonathan and Julian built CutOS together at HackHive 2026.',
    'https://devpost.com/software/cutos'),
  ('https://github.com/shamsharoon', 'https://github.com/vinceklw',
    'project_collaboration', '2026-01-25', 'Shams and Vincent built CutOS together at HackHive 2026.',
    'https://devpost.com/software/cutos'),
  ('https://github.com/shamsharoon', 'https://github.com/vinceklw',
    'project_collaboration', '2025-02-09', 'Shams and Vincent built Nexus AI together at HackHive.',
    'https://devpost.com/software/nexus-ai-g2eq10'),
  ('https://github.com/jmckesey', 'https://github.com/shamsharoon',
    'project_collaboration', '2026-01-25', 'Jonathan and Shams built CutOS together at HackHive 2026.',
    'https://devpost.com/software/cutos')
on conflict do nothing;
