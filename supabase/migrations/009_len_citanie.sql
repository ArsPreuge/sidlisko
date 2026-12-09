-- Supabase len na čítanie.
-- Spustiť AŽ PO prenose údajov do WordPressu (Nástroje → Sídlisko Píly).
-- Odvtedy sa pasport upravuje len vo WordPresse; Supabase zostáva ako
-- záloha, ktorú môže ktokoľvek čítať, ale nikto bez hesla nemôže meniť.

do $$
declare p record;
begin
  -- 1) tabuľky pasportu: zrušiť všetky doterajšie pravidlá (aj „public rw …“)
  for p in
    select policyname, tablename from pg_policies
    where schemaname = 'public'
      and tablename in ('budovy','priecelia','vyskyty','motivy','umelci')
  loop
    execute format('drop policy if exists %I on public.%I', p.policyname, p.tablename);
  end loop;

  -- 2) úložisko fotiek: zrušiť pravidlá na nahrávanie/úpravu/mazanie v priečinku sidlisko-pily
  for p in
    select policyname from pg_policies
    where schemaname = 'storage' and tablename = 'objects' and cmd <> 'SELECT'
      and (coalesce(qual,'') ilike '%sidlisko-pily%' or coalesce(with_check,'') ilike '%sidlisko-pily%')
  loop
    execute format('drop policy if exists %I on storage.objects', p.policyname);
  end loop;
end $$;

-- 3) verejne povolené len čítanie
alter table public.budovy    enable row level security;
alter table public.priecelia enable row level security;
alter table public.vyskyty   enable row level security;
alter table public.motivy    enable row level security;
alter table public.umelci    enable row level security;

create policy "public read budovy"    on public.budovy    for select using (true);
create policy "public read priecelia" on public.priecelia for select using (true);
create policy "public read vyskyty"   on public.vyskyty   for select using (true);
create policy "public read motivy"    on public.motivy    for select using (true);
create policy "public read umelci"    on public.umelci    for select using (true);
