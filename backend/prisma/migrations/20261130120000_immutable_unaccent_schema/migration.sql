-- pg_dump/pg_restore chạy với search_path rỗng. immutable_unaccent nằm trong biểu thức
-- index products_name_trgm_idx, nên khi restore lời gọi unaccent() không ghi schema
-- không tìm thấy hàm và cả bản restore thất bại (backup không dùng được).
-- Ghi rõ schema cho hàm và từ điển; kết quả không đổi nên index không cần build lại.
CREATE OR REPLACE FUNCTION public.immutable_unaccent(text)
RETURNS text AS $$
  SELECT public.unaccent('public.unaccent'::regdictionary, $1)
$$ LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE;
