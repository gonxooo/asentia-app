-- Cada cliente ve solo sus archivos y su perfil; el admin, los de su gestoría.
alter policy "ver facturas de mi gestoria" on storage.objects using (
  bucket_id = 'facturas'
  and (storage.foldername(name))[1] = public.mi_gestoria()::text
  and (public.soy_admin() or owner_id = auth.uid()::text)
);

alter policy "ver perfiles de mi gestoria" on public.perfiles using (
  id = auth.uid() or (public.soy_admin() and gestoria_id = public.mi_gestoria())
);
-- Duplicada: permitía a cualquier cliente ver los perfiles de toda la gestoría.
drop policy "admin ve perfiles de su gestoria" on public.perfiles;

alter function public.mi_gestoria() set search_path = public;
alter function public.soy_admin() set search_path = public;
