create or replace function public.protect_profile_admin_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and auth.uid() = old.id
     and (
       new.role is distinct from old.role
       or new.is_blocked is distinct from old.is_blocked
     ) then
    raise exception 'You cannot change your own role or access status';
  end if;
  return new;
end;
$$;
drop trigger if exists protect_profile_admin_fields_trigger on public.profiles;
create trigger protect_profile_admin_fields_trigger
before update on public.profiles
for each row execute function public.protect_profile_admin_fields();
