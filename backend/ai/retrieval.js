// Truy hoi lai cho tro ly ao.
//
// Ba nhanh tim kiem va phep hop nhat RRF nam o lib/productSearch.js, dung
// chung voi o tim kiem san pham. File nay chi lo phan rieng cua chatbot:
// them nhanh vector va phoi hop ca ba nhanh.

import {
  fetchRowsByIds,
  fuseByRRF,
  putNamedFirst,
  searchFullText,
  searchTrigram,
  searchVector,
  tokenize,
} from "../lib/productSearch.js";
import { normalizeText } from "../lib/vietnamese.js";

// Cache TTL cho hang xep hang (id + diem RRF), KHONG cache gia/ton kho/mo ta:
// nhung truong do luon duoc doc lai tu DB o fetchRowsByIds moi lan dung, kieu
// cau hoi lap lai moi thay doi la thu tu san pham chu khong phai so lieu gia.
const RANK_CACHE_TTL_MS = Number(
  process.env.AI_RETRIEVAL_CACHE_TTL_MS || 120000
);
const rankCache = new Map();
const rankCacheGet = (key) => {
  const hit = rankCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expires) {
    rankCache.delete(key);
    return null;
  }
  return hit.fused;
};
// Chan tren so khoa: khoa la cau hoi nguoi dung go, moi cau moi la mot khoa,
// khong chan thi Map lon vo han. Map giu thu tu chen nen xoa khoa dau = cu nhat.
const RANK_CACHE_MAX = 1000;
const rankCacheSet = (key, fused) => {
  if (RANK_CACHE_TTL_MS <= 0) return; // TTL <= 0: tat cache (script do dung de so khong bi cache do)
  rankCache.delete(key);
  if (rankCache.size >= RANK_CACHE_MAX) rankCache.delete(rankCache.keys().next().value);
  rankCache.set(key, { fused, expires: Date.now() + RANK_CACHE_TTL_MS });
};

// Cau hoi goi dung ten san pham ("Dell XPS 15 gia bao nhieu", "iphon 15 pro")
// thi full-text va trigram cung chon mot san pham dung dau VA ten san pham do
// chua it nhat 2 token cua cau hoi: luc do nhanh vector khong doi duoc ket qua
// nen bo qua luot goi API nhung (~0.5s). Chi dong thuan thoi la chua du: "sac
// nhanh cho iPhone" co ca hai nhanh cung chon mot chiec iPhone chi vi mot chu
// thuong hieu, trong khi vector moi tim ra cu sac. Cau theo nhu cau van chay
// vector. AI_RETRIEVAL_LEXICAL_GATE=0 de luon chay ca ba nhanh.
const LEXICAL_GATE = process.env.AI_RETRIEVAL_LEXICAL_GATE !== "0";
const MIN_NAME_TOKEN_HITS = 2;
// Tu hoi gia/ton kho khong mang nghia san pham, bo ra truoc khi tinh ty le khop.
const QUERY_FILLER = new Set(["gia", "bao", "nhieu", "con", "hang", "khong", "cho", "cua", "the", "nao", "mua", "co"]);
// Cau hoi phu kien / so sanh nhac ten may nhung dang tim THU KHAC ("op lung
// iphone 15", "so sanh X va Y"): luon chay vector, khong de cong cat ngu canh.
const NOT_THE_PRODUCT = new Set(["op", "lung", "sac", "cap", "dan", "cuong", "phu", "kien", "sanh", "vs", "tuong", "thich", "case", "adapter"]);

const nameTokenHits = (questionTokens, name) => {
  const words = normalizeText(name || "").split(/[^a-z0-9]+/).filter(Boolean);
  return questionTokens.filter((t) =>
    words.some(
      (w) =>
        w === t ||
        // tien to cho loi go thieu chu ("iphon" -> "iphone"), chi voi token du dai
        (t.length >= 4 && w.startsWith(t)) ||
        (w.length >= 4 && t.startsWith(w))
    )
  ).length;
};

export const isLexicalDecisive = (lexicalFused, questionTokens = [], topName = "") => {
  const sources = lexicalFused[0]?.sources ?? [];
  if (!sources.includes("fulltext") || !sources.includes("trigram")) return false;
  if (questionTokens.some((t) => NOT_THE_PRODUCT.has(t))) return false;
  const meaningful = questionTokens.filter((t) => !QUERY_FILLER.has(t));
  const hits = nameTokenHits(meaningful, topName);
  // Ten phai phu it nhat nua so token co nghia: "Canon EOS R5 chup anh" la 3/5.
  return hits >= MIN_NAME_TOKEN_HITS && hits * 2 >= meaningful.length;
};

// Tai xuat de noi nao dang import tu day khong phai doi mot luot.
export {
  RRF_K,
  fuseByRRF,
  searchFullText,
  searchTrigram,
  searchVector,
  tokenize,
} from "../lib/productSearch.js";

// Nhung cau hoi thuong mat ~0.5 s. Google treo hoac mat mang thi thu vien cho / thu lai ca phut,
// trong khi hai nhanh tu khoa da co ket qua: qua moc nay thi tra loi bang hai nhanh do.
const EMBED_TIMEOUT_MS = 3000;

const withDeadline = (promise, ms) => {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`nhung cau hoi qua ${ms} ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

/**
 * Chạy cả ba nhánh rồi hợp nhất.
 *
 * Dùng allSettled chứ không dùng all: nhánh vector phụ thuộc dịch vụ nhúng bên
 * ngoài, khi hết hạn mức hoặc mất mạng thì hai nhánh còn lại vẫn phải trả được
 * kết quả. Trước đây lỗi ở nhánh vector làm rỗng toàn bộ ngữ cảnh.
 *
 * @param {object} opts.embedQuery hàm async (text) => number[]; bỏ trống thì
 *   chỉ chạy hai nhánh trên cơ sở dữ liệu.
 */
export const retrieveHybrid = async (
  prisma,
  question,
  {
    topK = 5,
    embedQuery = null,
    embedTimeoutMs = EMBED_TIMEOUT_MS,
    candidateLimit = 30,
    onError = null,
  } = {}
) => {
  let branchFailed = false;
  const report = (branch, err) => {
    branchFailed = true;
    if (onError) onError(branch, err);
    else console.error(`[retrieval:${branch}]`, err?.message || err);
  };

  // Cache tra ve THU TU san pham (id + diem), khong phai gia/ton kho - nen
  // cache hit van bo qua duoc ca ba nhanh tim kiem (ke ca lan goi API nhung)
  // ma khong lam cu di so lieu tien, vi byId luon duoc doc lai ben duoi.
  // Co/khong nhanh vector cho ra thu hang khac nhau, nen phai nam trong khoa.
  const cacheKey = `${normalizeText(question).slice(0, 500)}|${candidateLimit}|${embedQuery ? "v" : "nv"}`;
  let fused = rankCacheGet(cacheKey);
  let byId = null;

  if (!fused) {
    const tokens = [...new Set(tokenize(question))].slice(0, 12);
    // Hai nhanh tu khoa chay tren DB, mat vai ms. Nhanh vector phai goi API
    // nhung (~0.5s, gan mot phan ba TTFT) nen chay SAU va chi khi can.
    const [ftsRows, trgmRows] = await Promise.all([
      searchFullText(prisma, tokens, candidateLimit).catch((e) => {
        report("fulltext", e);
        return [];
      }),
      searchTrigram(prisma, tokens, candidateLimit).catch((e) => {
        report("trigram", e);
        return [];
      }),
    ]);

    const lexicalBranches = [
      { key: "fulltext", rows: ftsRows, weight: 1 },
      // Trigram chỉ là lưới an toàn cho lỗi gõ phím, nhiễu hơn hai nhánh kia nên
      // đóng góp ít hơn vào điểm hợp nhất.
      { key: "trigram", rows: trgmRows, weight: 0.5 },
    ];
    const namedFirst = (entries, rows) =>
      putNamedFirst(entries, question, rows, { ignore: QUERY_FILLER });
    const lexical = namedFirst(fuseByRRF(lexicalBranches), [...ftsRows, ...trgmRows]);

    const topId = lexical[0]?.id;
    const topName = [...ftsRows, ...trgmRows].find((r) => String(r?.id) === topId)?.name;
    const vectorSkipped =
      Boolean(embedQuery) && LEXICAL_GATE && isLexicalDecisive(lexical, tokens, topName);

    let vecRows = [];
    if (embedQuery && !vectorSkipped) {
      vecRows = await Promise.resolve()
        .then(() => withDeadline(embedQuery(question), embedTimeoutMs))
        .then((v) => searchVector(prisma, v, candidateLimit))
        .catch((e) => {
          report("vector", e);
          return [];
        });
    }

    fused = vectorSkipped
      ? lexical.map((e) => ({ ...e, vectorSkipped: true }))
      : vecRows.length === 0
        ? lexical
        : namedFirst(
            fuseByRRF([
              lexicalBranches[0],
              { key: "vector", rows: vecRows, weight: 1 },
              lexicalBranches[1],
            ]),
            [...ftsRows, ...vecRows, ...trgmRows]
          );
    // Mot nhanh loi thi thu hang bi thieu: khong cache de lan sau duoc thu lai.
    if (!branchFailed) rankCacheSet(cacheKey, fused);

    byId = new Map();
    for (const row of [...ftsRows, ...vecRows, ...trgmRows]) {
      const id = String(row?.id ?? "");
      if (!id) continue;
      const prev = byId.get(id);
      if (!prev) {
        byId.set(id, row);
        continue;
      }
      // Giữ bản ghi giàu thông tin nhất giữa các nhánh.
      if (!prev.content && row.content) prev.content = row.content;
      if ((!prev.img || prev.img.length === 0) && row.img) prev.img = row.img;
    }
  }

  const topEntries = fused.slice(0, topK);

  if (!byId) {
    // Cache hit: thu hang da co san nhung gia/ton kho/mo ta phai doc lai tuoi.
    const freshRows = await fetchRowsByIds(
      prisma,
      topEntries.map((e) => e.id)
    );
    byId = new Map(freshRows.map((row) => [String(row.id), row]));
  }

  // San pham bi xoa/shop bi dinh chi sau khi cache: bo qua, khong tra muc rong.
  return topEntries.filter((entry) => byId.has(entry.id)).map((entry) => ({
    ...byId.get(entry.id),
    _rrfScore: entry.score,
    _sources: entry.sources,
    _ranks: entry.ranks,
    _vectorSkipped: entry.vectorSkipped === true,
  }));
};

/**
 * Giam so ung vien DUA VAO NGU CANH LLM khi ca ba nhanh tim kiem (full-text,
 * vector, trigram) cung dong y tren ung vien dau tien trong khi ung vien thu
 * hai yeu dong thuan hon han - dau hieu cau hoi neu dich danh mot san pham
 * cu the, chi can 1-2 ung vien thay vi ca 5.
 *
 * Dung diem RRF (weight/(k+rank), k=60) lam ty le so sanh KHONG dung: cong
 * thuc nen diem giua cac hang rat gan nhau (vd. hang 1 va hang 2 cung mot
 * nhanh chi lech ~2%), nen moi nguong ty le hop ly gan nhu khong bao gio dat.
 * So nhanh dong y la tin hieu ro rang va de giai thich hon.
 *
 * KHONG duoc dung lai cho do Recall@5: chi so do dung dinh nghia "trong topK
 * tra ve" nen can retrieveHybrid tra du so luong duoc yeu cau.
 */
export const pickConfidentSubset = (retrieved, { maxWhenConfident = 2 } = {}) => {
  if (!retrieved || retrieved.length < 2) return retrieved;
  const topSources = retrieved[0]._sources?.length ?? 0;
  const secondSources = retrieved[1]._sources?.length ?? 0;
  // Cong tu khoa bo qua vector thi chi co 2 nhanh: hang 1 duoc ca hai chon
  // (cong da kiem them ten khop >= 2 token) la du tin cay nhu 3/3 khi co vector.
  const required = retrieved[0]._vectorSkipped ? 2 : 3;
  if (topSources >= required && secondSources < topSources) {
    // Qua cong tu khoa nghia la ten da khop cau hoi: chi 1 san pham lien quan.
    // Do 2026-11-05: giu 2 thi CR cua nhom cau hoi theo ten dung o 0.5.
    return retrieved.slice(0, retrieved[0]._vectorSkipped ? 1 : maxWhenConfident);
  }
  return retrieved;
};

// "16GB", "512GB", "5G", "15 inch" describe a variant, they do not name a product.
const UNIT = /^\d+(?:gb|tb|g|k|hz|mah|w|mp|inch|mm|cm|kg)?$/;

/** Does the text name this product: its brand or line, or its model ("s25 ultra")? */
const namesProduct = (words, name) => {
  const nameWords = tokenize(name);
  if (words.includes(nameWords[0])) return true;
  const hits = words.filter((w) => nameWords.includes(w));
  return (
    hits.length >= 2 &&
    (hits.includes(nameWords[1]) || hits.some((w) => /[a-z]/.test(w) && /\d/.test(w) && !UNIT.test(w)))
  );
};

/** Products the text names, best match first. Keyword branches only, no embedding call. */
export const findNamedProducts = async (prisma, text, limit = 2) => {
  const words = tokenize(text).filter((w) => !QUERY_FILLER.has(w));
  if (words.length === 0) return [];
  const rows = await retrieveHybrid(prisma, text, { topK: 10 });
  return rows.filter((r) => namesProduct(words, r.name)).slice(0, limit);
};

const BETWEEN_PRODUCTS = /\b(?:so sanh|so voi|va|voi|hay|hoac|vs)\b/;

/**
 * Products of a question that names two or more ("iPhone 16 or Galaxy S25 Edge?"),
 * the best match of each name first; empty when it names fewer.
 *
 * Searched as one text, the longer name takes all five places and the assistant
 * says the other product is not sold here.
 */
export const findComparedProducts = async (prisma, question, topK = 5) => {
  const parts = normalizeText(question.replace(/[,;]/g, " va ")).split(BETWEEN_PRODUCTS);
  if (parts.length < 2) return [];
  const named = (await Promise.all(parts.map((p) => findNamedProducts(prisma, p)))).filter(
    (rows) => rows.length > 0
  );
  if (named.length < 2) return [];
  const best = named.map((rows) => rows[0]);
  const second = named.flatMap((rows) => rows.slice(1));
  return [...new Map([...best, ...second].map((r) => [String(r.id), r])).values()].slice(0, topK);
};
