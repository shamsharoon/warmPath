-- The ranker scores each link by its kind, so store it. `type` keeps the
-- finer label Autumn used (work_overlap, hackathon_teammates, ...).
-- Kinds: documented_collaboration (3), team_overlap (2),
-- shared_affiliation (1), none (0). Mirrors KIND_FOR_TYPE in
-- src/features/research/kinds.ts.

alter table public.relationships add column if not exists kind text;

update public.relationships set kind = case
  when type in ('documented_collaboration', 'project_collaboration', 'hackathon_teammates', 'co_authors')
    then 'documented_collaboration'
  when type in ('team_overlap', 'work_overlap', 'public_recognition', 'coworkers')
    then 'team_overlap'
  when type in ('shared_affiliation', 'education_overlap', 'event_colocation', 'social_signal',
                'public_discourse', 'classmates', 'event_co_speakers', 'public_interaction')
    then 'shared_affiliation'
  else 'none'
end
where kind is null;
