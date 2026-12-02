alter table public.classes
  drop constraint if exists classes_class_type_check;

alter table public.classes
  add constraint classes_class_type_check
  check (class_type = any (array['hifz', 'nazira', 'school_time', 'other', 'alim']::text[]));

alter table public.classes
  drop constraint if exists classes_school_time_session_check;

alter table public.classes
  add constraint classes_school_time_session_check
  check (
    (class_type = 'school_time' and session_time = any (array['morning', 'evening']::text[]))
    or (class_type <> 'school_time' and session_time is null)
  );
