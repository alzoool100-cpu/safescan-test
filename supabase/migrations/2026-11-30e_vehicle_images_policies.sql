-- Storage policies for the vehicle-images bucket (already run in production on 2026-11-30).
-- Each signed-in user can write only inside vehicles/<their uid>/ ; the bucket is public for reading.
drop policy if exists "waqen_img_insert" on storage.objects;
drop policy if exists "waqen_img_update" on storage.objects;
drop policy if exists "waqen_img_select" on storage.objects;
drop policy if exists "waqen_img_delete" on storage.objects;
create policy "waqen_img_insert" on storage.objects for insert to authenticated
with check (bucket_id = 'vehicle-images' and (storage.foldername(name))[1] = 'vehicles' and (storage.foldername(name))[2] = auth.uid()::text);
create policy "waqen_img_update" on storage.objects for update to authenticated
using (bucket_id = 'vehicle-images' and (storage.foldername(name))[2] = auth.uid()::text);
create policy "waqen_img_select" on storage.objects for select to authenticated
using (bucket_id = 'vehicle-images' and (storage.foldername(name))[2] = auth.uid()::text);
create policy "waqen_img_delete" on storage.objects for delete to authenticated
using (bucket_id = 'vehicle-images' and (storage.foldername(name))[2] = auth.uid()::text);
