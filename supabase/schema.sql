-- Jalankan sekali melalui SQL Editor pada proyek Supabase baru.
begin;

create table public.jp_stores (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id),
  name text not null check (char_length(name) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$'),
  whatsapp text not null default '' check (whatsapp = '' or whatsapp ~ '^[1-9][0-9]{8,14}$'),
  created_at timestamptz not null default now(),
  active_until timestamptz not null default (now() + interval '14 days')
);
create table public.jp_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.jp_settings (
  id boolean primary key default true check (id),
  payment_instructions text not null default '' check (char_length(payment_instructions) <= 1500),
  qris_path text
);
insert into public.jp_settings default values;

create table public.jp_products (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.jp_stores(id),
  name text not null check (char_length(name) between 1 and 100),
  variant text not null default '' check (char_length(variant) <= 80),
  unit text not null check (char_length(unit) between 1 and 24),
  price integer not null check (price between 0 and 100000000),
  balance integer not null default 0 check (balance between 0 and 100000000),
  listed boolean not null default false,
  archived boolean not null default false,
  photo_path text,
  created_at timestamptz not null default now()
);
create index jp_products_store_idx on public.jp_products(store_id, archived, name, id);

create table public.jp_sales (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.jp_stores(id),
  sold_on date not null,
  kind text not null check (kind in ('direct','recap')),
  status text not null default 'recorded' check (status in ('recorded','canceled')),
  total bigint not null check (total >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jp_sales_store_idx on public.jp_sales(store_id, sold_on desc, created_at desc, id);
create table public.jp_sale_lines (
  id bigint generated always as identity primary key,
  sale_id uuid not null references public.jp_sales(id),
  product_id uuid not null references public.jp_products(id),
  product_name text not null,
  unit text not null,
  quantity integer not null check (quantity between 1 and 10000),
  price integer not null check (price between 0 and 100000000)
);
create index jp_sale_lines_sale_idx on public.jp_sale_lines(sale_id);
create table public.jp_sale_audit (
  id bigint generated always as identity primary key,
  sale_id uuid not null references public.jp_sales(id),
  action text not null check (action in ('edit','cancel')),
  reason text not null,
  previous jsonb not null,
  created_at timestamptz not null default now()
);
create index jp_sale_audit_sale_idx on public.jp_sale_audit(sale_id, id desc);
create table public.jp_stock (
  id bigint generated always as identity primary key,
  store_id uuid not null references public.jp_stores(id),
  product_id uuid not null references public.jp_products(id),
  delta integer not null check (delta <> 0),
  reason text not null,
  request_id uuid unique,
  created_at timestamptz not null default now()
);
create index jp_stock_store_idx on public.jp_stock(store_id, id desc);

create table public.jp_payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.jp_stores(id),
  proof_path text not null unique,
  method text not null check (method in ('transfer','qris')),
  reference text not null default '' check (char_length(reference) <= 100),
  amount integer not null default 25000 check (amount = 25000),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references public.jp_admins(user_id),
  covered_until timestamptz
);
create unique index jp_one_pending_payment on public.jp_payments(store_id) where status = 'pending';
create index jp_payments_store_idx on public.jp_payments(store_id, created_at desc, id);

alter table public.jp_stores enable row level security;
alter table public.jp_admins enable row level security;
alter table public.jp_settings enable row level security;
alter table public.jp_products enable row level security;
alter table public.jp_sales enable row level security;
alter table public.jp_sale_lines enable row level security;
alter table public.jp_sale_audit enable row level security;
alter table public.jp_stock enable row level security;
alter table public.jp_payments enable row level security;

revoke all on public.jp_stores, public.jp_admins, public.jp_settings, public.jp_products,
  public.jp_sales, public.jp_sale_lines, public.jp_sale_audit, public.jp_stock,
  public.jp_payments from public, anon, authenticated;
grant select on public.jp_stores, public.jp_products, public.jp_sales, public.jp_sale_lines,
  public.jp_sale_audit, public.jp_stock, public.jp_payments to authenticated;
create policy jp_stores_own on public.jp_stores for select to authenticated using (owner_id = (select auth.uid()));
create policy jp_products_own on public.jp_products for select to authenticated using (store_id in (select id from public.jp_stores));
create policy jp_sales_own on public.jp_sales for select to authenticated using (store_id in (select id from public.jp_stores));
create policy jp_lines_own on public.jp_sale_lines for select to authenticated using (sale_id in (select id from public.jp_sales));
create policy jp_audit_own on public.jp_sale_audit for select to authenticated using (sale_id in (select id from public.jp_sales));
create policy jp_stock_own on public.jp_stock for select to authenticated using (store_id in (select id from public.jp_stores));
create policy jp_payments_own on public.jp_payments for select to authenticated using (store_id in (select id from public.jp_stores));

create function public.jp_is_admin()
returns boolean language sql stable security definer set search_path = ''
as $$ select exists(select 1 from public.jp_admins a where a.user_id = auth.uid()) $$;

-- Semua perubahan persediaan mengunci toko yang sama sebelum membaca saldo.
create function public.jp_lock_store(p_active boolean)
returns public.jp_stores language plpgsql security definer set search_path = '' as $$
declare s public.jp_stores;
begin
  select * into s from public.jp_stores where owner_id = auth.uid() for update;
  if not found then raise exception 'Toko belum dibuat.'; end if;
  if p_active and s.active_until + interval '3 days' <= now() then
    raise exception 'Masa aktif berakhir. Perpanjang langganan untuk melanjutkan pencatatan.';
  end if;
  return s;
end $$;

create function public.jp_save_store(p_name text, p_whatsapp text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.jp_stores; new_id uuid := gen_random_uuid(); base text;
begin
  if auth.uid() is null then raise exception 'Masuk terlebih dahulu.'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 2 and 80 then
    raise exception 'Nama toko harus 2–80 karakter.';
  end if;
  if coalesce(p_whatsapp,'') <> '' and p_whatsapp !~ '^[1-9][0-9]{8,14}$' then
    raise exception 'Gunakan nomor WhatsApp dengan kode negara, misalnya 6281234567890.';
  end if;
  select * into s from public.jp_stores where owner_id = auth.uid() for update;
  if found then
    if s.active_until + interval '3 days' <= now() then raise exception 'Profil dapat diubah setelah langganan aktif.'; end if;
    update public.jp_stores set name=btrim(p_name), whatsapp=coalesce(p_whatsapp,'') where id=s.id;
    return s.id;
  end if;
  base := trim(both '-' from left(regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g'), 48));
  insert into public.jp_stores(id,owner_id,name,slug,whatsapp)
  values(new_id,auth.uid(),btrim(p_name),coalesce(nullif(base,''),'toko') || '-' || left(new_id::text,8),coalesce(p_whatsapp,''))
  on conflict(owner_id) do nothing returning id into new_id;
  if new_id is null then select id into new_id from public.jp_stores where owner_id=auth.uid(); end if;
  return new_id;
end $$;

create function public.jp_save_product(p_id uuid, p_name text, p_variant text, p_unit text, p_price integer, p_listed boolean, p_photo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.jp_stores := public.jp_lock_store(true); saved uuid;
begin
  if p_price is null or p_price not between 0 and 100000000 then raise exception 'Harga produk tidak valid.'; end if;
  if p_photo is not null and not exists (
    select 1 from storage.objects where bucket_id='jp-photos' and name=p_photo
      and split_part(name,'/',1)=auth.uid()::text
  ) then raise exception 'Foto produk tidak ditemukan.'; end if;
  if p_id is null then
    insert into public.jp_products(store_id,name,variant,unit,price,listed,photo_path)
    values(s.id,btrim(p_name),btrim(coalesce(p_variant,'')),btrim(p_unit),p_price,coalesce(p_listed,false),p_photo)
    returning id into saved;
  else
    -- Satuan historis tetap berlaku pada penjualan yang sudah tersimpan.
    update public.jp_products set name=btrim(p_name),variant=btrim(coalesce(p_variant,'')),unit=btrim(p_unit),
      price=p_price,listed=coalesce(p_listed,false),photo_path=p_photo
    where id=p_id and store_id=s.id and not archived
      and (unit=btrim(p_unit) or (balance=0 and not exists(select 1 from public.jp_sale_lines where product_id=p_id)
         and not exists(select 1 from public.jp_stock where product_id=p_id)))
    returning id into saved;
    if saved is null then raise exception 'Produk tidak ditemukan, sudah diarsipkan, atau satuannya sudah digunakan.'; end if;
  end if;
  return saved;
end $$;

create function public.jp_archive_product(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.jp_stores := public.jp_lock_store(true);
begin
  update public.jp_products set archived=true, listed=false where id=p_id and store_id=s.id and not archived;
  if not found then raise exception 'Produk tidak ditemukan atau sudah diarsipkan.'; end if;
end $$;

create function public.jp_adjust_stock(p_request uuid, p_id uuid, p_delta integer, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.jp_stores := public.jp_lock_store(true); previous public.jp_stock;
begin
  if p_request is null or p_delta is null or p_delta=0 or p_delta not between -10000000 and 10000000
     or char_length(btrim(coalesce(p_reason,''))) not between 2 and 200 then
    raise exception 'Jumlah atau alasan perubahan stok tidak valid.';
  end if;
  select * into previous from public.jp_stock where request_id=p_request;
  if found then
    if previous.store_id=s.id and previous.product_id=p_id and previous.delta=p_delta and previous.reason=btrim(p_reason) then return; end if;
    raise exception 'Permintaan stok sudah dipakai.';
  end if;
  update public.jp_products set balance=balance+p_delta
  where id=p_id and store_id=s.id and not archived and balance+p_delta between 0 and 100000000;
  if not found then raise exception 'Stok tidak cukup atau produk tidak tersedia.'; end if;
  insert into public.jp_stock(store_id,product_id,delta,reason,request_id) values(s.id,p_id,p_delta,btrim(p_reason),p_request);
end $$;

create function public.jp_write_sale(p_id uuid, p_mode text, p_date date, p_kind text, p_lines jsonb,
  p_reason text default '', p_version integer default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s public.jp_stores := public.jp_lock_store(true);
  sale public.jp_sales;
  item record;
  expected_count integer;
  sale_total bigint := 0;
  previous jsonb;
begin
  if p_id is null or p_mode is null or p_mode not in ('create','edit','cancel') then raise exception 'Aksi penjualan tidak valid.'; end if;
  if p_mode <> 'cancel' then
    if p_date is null or p_date > (now() at time zone 'Asia/Jakarta')::date or p_date < date '2000-01-01'
      or coalesce(p_kind,'') not in ('direct','recap') then raise exception 'Tanggal atau jenis penjualan tidak valid.'; end if;
    if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Isi produk penjualan tidak valid.'; end if;
    expected_count := jsonb_array_length(p_lines);
    if expected_count not between 1 and 100 then raise exception 'Penjualan harus berisi 1–100 baris.'; end if;
    if exists(select 1 from jsonb_to_recordset(p_lines) as l(product_id uuid, quantity integer, price integer)
      where l.product_id is null or l.quantity is null or l.quantity not between 1 and 10000 or l.price is null or l.price not between 0 and 100000000)
    then raise exception 'Produk, jumlah, atau harga tidak valid.'; end if;
    if (select count(*) from jsonb_to_recordset(p_lines) as l(product_id uuid,quantity integer,price integer)
        join public.jp_products p on p.id=l.product_id and p.store_id=s.id)<>expected_count
    then raise exception 'Ada produk yang bukan milik toko ini.'; end if;
    select sum(l.quantity::bigint*l.price) into sale_total
      from jsonb_to_recordset(p_lines) as l(product_id uuid,quantity integer,price integer);
  else
    p_lines := '[]'::jsonb;
  end if;

  select * into sale from public.jp_sales where id=p_id and store_id=s.id;
  if p_mode='create' then
    -- UUID yang sama dipakai kembali saat koneksi putus setelah penyimpanan.
    if found then
      if sale.version=1 and sale.sold_on=p_date and sale.kind=p_kind and
        (select jsonb_agg(jsonb_build_object('product_id',l.product_id,'quantity',l.quantity,'price',l.price) order by l.id)
         from public.jp_sale_lines l where l.sale_id=p_id) = p_lines
      then return p_id; end if;
      raise exception 'Nomor transaksi sudah dipakai. Buka riwayat untuk memeriksa.';
    end if;
    insert into public.jp_sales(id,store_id,sold_on,kind,total) values(p_id,s.id,p_date,p_kind,sale_total);
  else
    if not found or sale.status<>'recorded' then raise exception 'Transaksi tidak aktif atau tidak ditemukan.'; end if;
    if p_version is distinct from sale.version then raise exception 'Transaksi sudah berubah. Buka ulang riwayat.'; end if;
    if char_length(btrim(coalesce(p_reason,''))) not between 2 and 200 then raise exception 'Masukkan alasan perubahan (2–200 karakter).'; end if;
    select jsonb_build_object('sale',to_jsonb(sale),'lines',coalesce(jsonb_agg(to_jsonb(l) order by l.id),'[]'::jsonb))
      into previous from public.jp_sale_lines l where l.sale_id=p_id;
  end if;

  for item in
    with old_units as (
      select l.product_id,sum(l.quantity)::integer as quantity from public.jp_sale_lines l
      where l.sale_id=p_id and p_mode<>'create' group by l.product_id
    ), new_units as (
      select l.product_id,sum(l.quantity)::integer as quantity from jsonb_to_recordset(p_lines)
        as l(product_id uuid,quantity integer,price integer) group by l.product_id
    )
    select coalesce(n.product_id,o.product_id) as product_id,
      coalesce(o.quantity,0)-coalesce(n.quantity,0) as delta
      from new_units n full join old_units o on n.product_id=o.product_id
  loop
    if item.delta=0 then continue; end if;
    update public.jp_products set balance=balance+item.delta
    where id=item.product_id and store_id=s.id and balance+item.delta between 0 and 100000000
      and (not archived or item.delta>0);
    if not found then raise exception 'Stok tidak cukup atau produk sudah diarsipkan.'; end if;
    insert into public.jp_stock(store_id,product_id,delta,reason)
      values(s.id,item.product_id,item.delta,
        case p_mode when 'create' then 'Penjualan' when 'edit' then 'Koreksi penjualan' else 'Pembatalan penjualan' end || ' · ' || left(p_id::text,8));
  end loop;

  if p_mode='cancel' then
    update public.jp_sales set status='canceled',version=version+1,updated_at=now() where id=p_id;
  else
    if p_mode='edit' then
      update public.jp_sales set sold_on=p_date,kind=p_kind,total=sale_total,version=version+1,updated_at=now() where id=p_id;
      delete from public.jp_sale_lines where sale_id=p_id;
    end if;
    insert into public.jp_sale_lines(sale_id,product_id,product_name,unit,quantity,price)
      select p_id,p.id,concat_ws(' — ',p.name,nullif(p.variant,'')),p.unit,l.quantity,l.price
        from jsonb_array_elements(p_lines) with ordinality j(line,pos)
        cross join lateral jsonb_to_record(j.line) as l(product_id uuid,quantity integer,price integer)
        join public.jp_products p on p.id=l.product_id and p.store_id=s.id order by j.pos;
  end if;
  if p_mode<>'create' then
    insert into public.jp_sale_audit(sale_id,action,reason,previous) values(p_id,p_mode,btrim(p_reason),previous);
  end if;
  return p_id;
end $$;

create function public.jp_dashboard()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare store uuid; today date := (now() at time zone 'Asia/Jakarta')::date;
begin
  select id into store from public.jp_stores where owner_id=auth.uid();
  if not found then raise exception 'Toko belum dibuat.'; end if;
  return jsonb_build_object('today',today,'revenue',
    (select coalesce(sum(total),0) from public.jp_sales where store_id=store and sold_on=today and status='recorded'),
    'transactions',(select count(*) from public.jp_sales where store_id=store and sold_on=today and status='recorded'),
    'sold',(select coalesce(jsonb_agg(to_jsonb(x) order by x.name),'[]'::jsonb) from
      (select l.product_name as name,l.unit,sum(l.quantity) as quantity
       from public.jp_sale_lines l join public.jp_sales t on t.id=l.sale_id
       where t.store_id=store and t.sold_on=today and t.status='recorded' group by l.product_id,l.product_name,l.unit) x));
end $$;

create function public.jp_catalog(p_slug text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name',s.name,'whatsapp',s.whatsapp,'products',
    coalesce((select jsonb_agg(jsonb_build_object('name',p.name,'variant',p.variant,'unit',p.unit,
      'price',p.price,'available',p.balance>0,'photo_path',p.photo_path) order by p.name,p.variant,p.id)
      from public.jp_products p where p.store_id=s.id and p.listed and not p.archived),'[]'::jsonb))
  from public.jp_stores s where s.slug=p_slug and s.whatsapp<>'' and s.active_until+interval '3 days'>now()
$$;

create function public.jp_payment_info()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('instructions',payment_instructions,'qris_path',qris_path)
    from public.jp_settings where id and auth.uid() is not null
$$;
create function public.jp_save_payment_info(p_text text,p_qris text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.jp_is_admin() then raise exception 'Akses admin diperlukan.'; end if;
  if p_text is null or char_length(p_text)>1500 then raise exception 'Petunjuk pembayaran terlalu panjang.'; end if;
  if p_qris is not null and not exists(select 1 from storage.objects where bucket_id='jp-qris' and name=p_qris
    and (split_part(name,'/',1)=auth.uid()::text or name=(select qris_path from public.jp_settings where id)))
    then raise exception 'Gambar QRIS tidak ditemukan.'; end if;
  update public.jp_settings set payment_instructions=btrim(p_text),qris_path=p_qris where id;
end $$;
create function public.jp_submit_payment(p_proof text,p_method text,p_reference text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s public.jp_stores := public.jp_lock_store(false); payment uuid;
begin
  select id into payment from public.jp_payments where store_id=s.id and proof_path=p_proof;
  if found then return payment; end if;
  if p_proof is null or split_part(p_proof,'/',1)<>auth.uid()::text or not exists(
    select 1 from storage.objects where bucket_id='jp-proofs' and name=p_proof
  ) then raise exception 'Bukti pembayaran belum tersedia.'; end if;
  if exists(select 1 from public.jp_payments where store_id=s.id and status='pending')
  then raise exception 'Sudah ada pembayaran yang menunggu verifikasi.'; end if;
  insert into public.jp_payments(store_id,proof_path,method,reference)
    values(s.id,p_proof,p_method,btrim(coalesce(p_reference,''))) returning id into payment;
  return payment;
end $$;

create function public.jp_admin_payments(p_status text,p_offset integer default 0)
returns table(id uuid, store_name text, proof_path text, method text, reference text, amount integer,
  status text, note text, created_at timestamptz, active_until timestamptz, covered_until timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.jp_is_admin() then raise exception 'Akses admin diperlukan.'; end if;
  return query select p.id,s.name,p.proof_path,p.method,p.reference,p.amount,p.status,p.note,p.created_at,s.active_until,p.covered_until
    from public.jp_payments p join public.jp_stores s on s.id=p.store_id
    where p_status='all' or p.status=p_status order by p.created_at desc,p.id desc
    offset greatest(coalesce(p_offset,0),0) limit 20;
end $$;
create function public.jp_decide_payment(p_id uuid,p_approve boolean,p_note text default '')
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare payment public.jp_payments; until_at timestamptz; current_until timestamptz; acted_at timestamptz;
begin
  if not public.jp_is_admin() then raise exception 'Akses admin diperlukan.'; end if;
  if p_approve is null or char_length(btrim(coalesce(p_note,'')))>300
    or (not p_approve and char_length(btrim(coalesce(p_note,'')))<2)
  then raise exception 'Keputusan atau catatan tidak valid. Penolakan perlu alasan.'; end if;
  select * into payment from public.jp_payments where id=p_id for update;
  if not found then raise exception 'Pengajuan tidak ditemukan.'; end if;
  if payment.status<>'pending' then raise exception 'Pengajuan sudah diverifikasi.'; end if;
  if p_approve then
    select s.active_until into current_until from public.jp_stores s where s.id=payment.store_id for update;
    acted_at := clock_timestamp();
    until_at := greatest(current_until,acted_at)+interval '30 days';
    update public.jp_stores set active_until=until_at where id=payment.store_id;
  else
    acted_at := clock_timestamp();
  end if;
  update public.jp_payments set status=case when p_approve then 'approved' else 'rejected' end,
    note=nullif(btrim(coalesce(p_note,'')),''),decided_at=acted_at,decided_by=auth.uid(),covered_until=until_at
    where id=p_id;
  return until_at;
end $$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('jp-photos','jp-photos',false,3145728,array['image/jpeg','image/png','image/webp']),
       ('jp-proofs','jp-proofs',false,5242880,array['image/jpeg','image/png','image/webp','application/pdf']),
       ('jp-qris','jp-qris',false,3145728,array['image/jpeg','image/png','image/webp']);

create function public.jp_can_upload(p_bucket text,p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and split_part(p_name,'/',1)=auth.uid()::text
    and ((p_bucket='jp-qris' and public.jp_is_admin()) or
      exists(select 1 from public.jp_stores s where s.owner_id=auth.uid()
        and (p_bucket='jp-proofs' or (p_bucket='jp-photos' and s.active_until+interval '3 days'>now()))))
$$;
create function public.jp_can_read_file(p_bucket text,p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case p_bucket
    when 'jp-qris' then auth.uid() is not null and
      (public.jp_is_admin() or exists(select 1 from public.jp_settings s where s.qris_path=p_name))
    when 'jp-proofs' then coalesce(split_part(p_name,'/',1)=auth.uid()::text,false) or
      (public.jp_is_admin() and exists(select 1 from public.jp_payments p where p.proof_path=p_name))
    when 'jp-photos' then coalesce(split_part(p_name,'/',1)=auth.uid()::text,false) or
      exists(select 1 from public.jp_products p join public.jp_stores s on s.id=p.store_id where
      p.photo_path=p_name and p.listed and not p.archived and s.whatsapp<>'' and s.active_until+interval '3 days'>now())
    else false end
$$;
create policy jp_upload_file on storage.objects for insert to authenticated
  with check (public.jp_can_upload(bucket_id,name));
create policy jp_read_file on storage.objects for select to anon, authenticated
  using (case when bucket_id in ('jp-photos','jp-proofs','jp-qris') then public.jp_can_read_file(bucket_id,name) else false end);

-- Supabase memberi EXECUTE pada fungsi public secara default. Batasi setiap RPC.
do $$
declare fn record;
begin
  for fn in select p.oid::regprocedure as signature from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and left(p.proname,3)='jp_'
  loop
    execute format('revoke all on function %s from public, anon, authenticated',fn.signature);
  end loop;
end $$;
grant execute on function public.jp_is_admin(), public.jp_save_store(text,text),
  public.jp_save_product(uuid,text,text,text,integer,boolean,text), public.jp_archive_product(uuid),
  public.jp_adjust_stock(uuid,uuid,integer,text), public.jp_write_sale(uuid,text,date,text,jsonb,text,integer),
  public.jp_dashboard(), public.jp_payment_info(), public.jp_save_payment_info(text,text),
  public.jp_submit_payment(text,text,text), public.jp_admin_payments(text,integer),
  public.jp_decide_payment(uuid,boolean,text), public.jp_can_upload(text,text) to authenticated;
grant execute on function public.jp_catalog(text), public.jp_can_read_file(text,text) to anon, authenticated;
commit;
