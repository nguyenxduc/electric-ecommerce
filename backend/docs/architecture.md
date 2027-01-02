# Kien truc he thong va cac luong chinh

Tai lieu nay mo ta *hanh vi* cua he thong. So do cau truc du lieu nam o
[`erd.md`](./erd.md) va duoc sinh tu dong tu schema.

Moi so do duoi day viet bang Mermaid nen hien thi truc tiep tren GitHub va
trong VS Code (extension Markdown Preview Mermaid Support).

---

## 1. Kien truc tong the

```mermaid
flowchart TB
  subgraph client["Trinh duyet"]
    buyer["Trang mua sam<br/>React + Vite"]
    seller["Trang nguoi ban"]
    admin["Trang quan tri"]
  end

  subgraph server["Backend — Node.js / Express"]
    mw["Middleware<br/>helmet · rate limit · JWT<br/>validate ID · error handler"]
    api["23 nhom route REST<br/>~150 endpoint"]
    ai["Module AI<br/>agent · imageSearch<br/>comparison · moderation"]
    jobs["Job chay nen<br/>similarity · recommendation<br/>rollup · prune"]
    io["Socket.IO<br/>chat & thong bao"]
  end

  subgraph data["Luu tru"]
    pg[("PostgreSQL<br/>34 bang")]
    vec[("pgvector<br/>product_embeddings")]
  end

  subgraph ext["Dich vu ngoai"]
    gemini["Google Gemini<br/>chat · embedding · vision"]
    cloud["Cloudinary<br/>anh"]
    pay["VNPay · MoMo"]
    smtp["SMTP<br/>email xac thuc"]
  end

  client --> mw --> api
  api --> ai
  api --> pg
  ai --> vec
  ai --> gemini
  api --> cloud
  api --> pay
  api --> smtp
  jobs --> pg
  io --> pg
  client <-.->|websocket| io
  pay -.->|IPN callback| api
```

**Diem dang chu y**: callback IPN tu cong thanh toan di *nguoc* vao backend
qua duong cong khai, khong co JWT — nen chu ky HMAC la lop xac thuc duy nhat
o day (xem muc 4).

---


### Phan tang trong backend

```mermaid
flowchart LR
  R["routes/<br/>khai bao duong dan<br/>gan middleware"]
  C["controllers/<br/>bo chuyen doi HTTP<br/>doc req, tra res"]
  S["services/<br/>quy tac nghiep vu<br/>pricing · loyalty · audit<br/>filterSync · productFilter"]
  L["lib/<br/>ha tang dung chung<br/>db · pagination · vietnamese<br/>productSearch · productQuery"]
  D[("PostgreSQL")]

  R --> C --> S --> D
  C --> L
  S --> L
  C -.-> D

  classDef pure fill:#eef7ee,stroke:#4a7
  class S pure
```

Quy tac mot chieu: **route → controller → service → du lieu**. Khong bao gio
nguoc lai, va **khong bao gio controller import controller**.

Truoc dot don kien truc, quy tac nay bi pha o 8 cho: `writeAuditLog` nam trong
`audit.controller.js` va duoc 5 controller khac import nguoc ra, con quy tac
tich diem va hang thanh vien thi nam trong `loyalty.controller.js` va bi
`order.controller.js`, `return.controller.js`, `customer.controller.js` keo ra
dung. Hau qua khong chi la kho doc: mot job chay nen hay mot bai test muon cong
diem cho don hang deu phai import ca mot module HTTP, keo theo ca tang khong
lien quan gi den viec no can lam.

| Tang | Duoc phep biet | Khong duoc biet |
|---|---|---|
| `routes/` | controller, middleware | nghiep vu, DB |
| `controllers/` | service, lib, prisma | controller khac |
| `services/` | lib, prisma, service khac | req, res, ma trang thai HTTP |
| `lib/` | khong gi trong hai tang tren | controller, service |

### Hai thu bi dat nham tang

Ngoai huong phu thuoc, con hai cho bi dat sai cho ma chi lo ra khi doc lai ca cay thu muc:

- **Kha nang tim kiem nam trong `ai/`.** Full-text, trigram va phep hop nhat RRF
  duoc viet trong `ai/retrieval.js` vi chatbot can chung truoc. Nhung chung khong
  co gi rieng cua AI ca - do la kha nang tim kiem cua chinh catalog. Hau qua rat cu
  the: o tim kiem cua nguoi dung, thu can chiu loi go phim nhat, van ket o `contains`
  va tra ve rong khi go "iphon", trong khi chatbot ngay ben canh da co day du cong cu.
  Chuyen sang `lib/productSearch.js` thi ca hai cung dung mot duong.
- **Goi y o tim kiem.** `GET /products/suggest?q=` (`services/searchSuggest.service.js`)
  tra san pham (tai dung `findSearchCandidateIds` + `buyerVisibilityWhere`), danh muc,
  gian hang dang hoat dong. `q` rong tra `trending` (2 tu dau ten san pham ban chay +
  danh muc, cache trong bo nho 60s); `q` > 100 ky tu tra 400.
- **Goi y ca nhan hoa** (`npm run reco:compute`, chay nen moi ngay). `computeProductSimilarity`
  dem cap san pham mua chung mot gio; `computeUserRecommendations` lay 6 mon khach vua xem hoac
  them gio, tim hang hay mua kem, **bo hang khach da mua** (tru don da huy) roi bu bang hang ban
  chay cho du 24 mon. Trang chu chi doc ket qua tinh san, chua co thi tra hang ban chay.
- **Xu ly loi lap 147 lan.** `asyncHandler` va `AppError` da duoc viet san trong
  `middleware/error.middleware.js` nhung khong noi nao dung, con moi handler thi tu
  viet mot khoi `try/catch` chi de log roi tra 500. Ha tang co san ma khong ai dung
  la ha tang chet. Da boc 129 handler bang `asyncHandler`; loi bay gio di ve mot cho,
  va ma loi cua Prisma duoc anh xa sang status co nghia thay vi 500 cho tat ca.

`services/pricing.service.js` la vi du ro nhat cho cot cuoi: khi voucher khong
hop le, no tra ve `{ ok: false, code: "COUPON_EXPIRED" }` chu khong tra
`res.status(400)`. Tang HTTP la noi duy nhat biet ma trang thai la gi. Nho vay
toan bo quy tac tinh tien kiem thu duoc bang ham thuan, khong can dung mot
request nao — xem `tests/15-pricing.test.mjs`.

### Voucher rules (one place only)

`resolveCouponDiscount` in `services/pricing.service.js` is the ONLY place that decides
whether a voucher can be used. `createOrder`, `POST /coupons/validate`,
`POST /coupons/validate-my` and `POST /coupons/quote` all call it (the three previews take
`amount` + `shop_amounts`). It checks in this order:

1. `couponStatus`: `is_active=false` → `COUPON_PAUSED`; `starts_at` in the future →
   `COUPON_NOT_STARTED`; past `expires_at` → `COUPON_EXPIRED`; `usage_limit` reached →
   `COUPON_LIMIT_REACHED`; the buyer reached `per_user_limit` (null = no limit) →
   `used_by_you` / `COUPON_ALREADY_USED` ("You have already used this voucher").
   `countUserCouponUses` in `coupon.service.js` counts the earlier uses: a platform voucher
   once per `order_group` that still has a live order (a checkout with several shops counts
   once), a shop voucher once per live order of that shop. Cancelling gives the use back.
   The voucher warehouse shows `used_by_you` in the Expired / Used tab.
2. A personal voucher (`Coupon.users` is not empty) works only for its owner →
   `COUPON_NOT_OWNED` (403).
3. Scope: a shop voucher only looks at the goods of that shop (`COUPON_SHOP_MISSING`) and
   compares `min_order` with them; a platform voucher looks at the whole cart.
4. A percent voucher is capped by `max_discount`, and no voucher takes off more than the goods.

In `createOrder`, `updateMany` takes the use (`used_count`) and keeps the voucher row locked,
then the buyer's uses are counted again in the same transaction. Above `per_user_limit` it
rolls back → 400, so two checkouts of one buyer at the same time cannot pass the limit.

`couponStatus` also feeds the status chips of the voucher warehouse and of the seller and
admin pages.

**Saving a voucher.** `services/coupon.service.js`: `POST /coupons/:id/claim` writes
`coupon_claims` (unique user + coupon, calling it again keeps one row). Only public vouchers
(`users` is empty) that are on, not expired and not used up. The warehouse
(`GET /coupons/my`) = personal vouchers + saved vouchers, with `status` and `source`.
`GET /coupons/claimable` and `GET /coupons/shop/:slug` add `claimed` for the viewer. A public
code typed at checkout works without saving it; saving shows it in the warehouse and lets
checkout pick the best saved voucher of every level by itself.

### Platform and shop vouchers in one checkout

One checkout takes at most **one platform voucher and one voucher per shop**.
`resolveCheckoutCoupons` (`services/pricing.service.js`) runs every voucher through
`resolveCouponDiscount` and adds the rules for using them together:

| Rule | Why |
|---|---|
| Shop vouchers come off first, the platform voucher is worked out on what they leave | the discounts can never add up to more than the goods |
| `min_order` of the platform voucher is checked on the amount before the shop vouchers | choosing a shop voucher never makes the platform voucher unusable |
| A second voucher of the same level is refused with `COUPON_LEVEL_TAKEN` | one per level |
| One bad voucher refuses the whole order; the answer carries `code` and `coupon_code` | the buyer never pays more than the total on screen |

`POST /orders` takes `coupon_codes: string[]` (`coupon_code` still works for a single one).
What was used is stored with the order, so nobody has to work it out again:

| Column | Meaning |
|---|---|
| `order_groups.coupon_id` | the platform voucher |
| `order_groups.coupon_discount` | all vouchers of the checkout together |
| `orders.coupon_id`, `orders.shop_discount` | the voucher of this order's shop and what it took off |
| `orders.platform_discount` | this order's share of the platform voucher |

What is left of an order's discount is the member discount. The platform pays for its own
vouchers, see "Who gets the money of an order" below.

Uses are taken by `claimCouponUses` and given back by `releaseCouponUses`, both in id order,
so two checkouts with the same vouchers cannot deadlock. Cancelling an order gives back its
shop voucher; the platform voucher comes back with the last order of the checkout.
`onSuborderCancelled` locks the `order_groups` row first: two orders cancelled at the same
moment used to each see the other as active, and the use was lost.

`POST /coupons/quote` prices a selection for the checkout page (`codes`; without it the best
saved voucher of every level) and lists every voucher with what it would save next to that
selection. The page shows and sends exactly what the quote returned. Tests:
`15-pricing`, `74-two-level-vouchers`, e2e `34-two-vouchers`.

### Who gets the money of an order

The platform earns a fee on what each shop sells; the shop earns the rest. All the sums are in
`services/finance.service.js`, nothing else works them out:

| Who | Amount |
|---|---|
| Buyer pays | `total_amount` |
| Shop sold (gross) | `total_amount + platform_discount` |
| Platform fee | `platform_fee` = gross x rate, rounded once per order |
| Shop earns | gross - `platform_fee` |
| Platform profit | `platform_fee - platform_discount`, negative when a voucher costs more than the fee |

- The rate is the setting `platform_commission_rate` (default 0.05), changed under Admin >
  Settings > Platform fee (%). `settingValueError` (`lib/settings.js`) refuses anything outside
  0-50% on both write endpoints.
- `platform_fee` is fixed when the order is placed, so a new rate only counts for new orders.
- Issuing a platform voucher is not tied to the profit: the admin sees the cost on the dashboard
  (`GET /dashboard/stats` -> `platform`), nothing blocks it.
- Income counts delivered orders. A returned order drops out of the fee, the voucher cost and
  the shop's income together.
- Tax is withheld on what the shop earned (gross without shipping). The invoice shows what the
  buyer paid.
- The member discount still lowers the shop's gross; only vouchers of the platform are paid back.

Tests: `75-platform-income`, `40-seller-tools`, e2e `35-platform-income`.

**Tien te.** DB, API, checkout, voucher, loyalty luu USD `Decimal(10,2)`. Nguoi
dung chi thay VND, doi o bien theo `USD_TO_VND_RATE` (mac dinh 25000):
- Hien thi frontend: `formatPrice` (`client/utils/formatMoney.ts`).
- Form seller/admin (gia, giam gia, bien the, voucher, phi ship shop): nhap VND,
  `usdToVnd` khi tai, `vndToUsd` khi luu. Gia lam tron toi boi so 250₫.
- Backend: `formatVnd`/`toDisplayVnd` (`lib/gatewayAmount.js`) cho dashboard, thong
  bao giam gia, loyalty, tro ly AI, hoa don HTML, CSV xuat don (`*_vnd`).
- MoMo/VNPay: `usdToGatewayVnd`. Van don luu `*_vnd` that.
Khong dinh dang tien bang `$`/`toFixed(2)` o cho moi.

---

## 2. Luong then chot: tach don khi thanh toan

Day la bai toan kho nhat cua mo hinh da gian hang. Mot lan bam mua tao ra
**mot `OrderGroup`** va **N `Order`** — moi shop mot don voi trang thai rieng —
nhung tong tien cac don con phai khop *tuyet doi* voi so tien thanh toan.

```mermaid
sequenceDiagram
  autonumber
  actor B as Buyer
  participant API as POST /api/orders
  participant DB as PostgreSQL

  B->>API: items[] + address + voucher codes<br/>(one of the platform, one per shop)
  API->>DB: read products, stock, shops
  API->>API: check stock and color of every item
  API->>API: group the items by shop
  API->>API: shipping fee per shop<br/>(the shop's own fee, or the platform's)
  API->>API: member discount (rounded once per shop)
  API->>API: shop vouchers — only the goods of that shop
  API->>API: platform voucher on what is left,<br/>shared between the orders

  rect rgb(238, 246, 242)
    note over API,DB: All in ONE transaction
    API->>DB: create the OrderGroup
    loop every item of the checkout, sorted by (product_id, variant_id, color)
      API->>DB: take stock CONDITIONALLY (quantity >= needed)
      alt not enough stock
        DB-->>API: count = 0
        API-->>B: 400 — the product just sold out
      end
    end
    loop every shop
      API->>DB: create Order + OrderItem
    end
    loop every voucher, sorted by id
      API->>DB: take one use CONDITIONALLY (used_count < usage_limit)
      alt voucher used up
        DB-->>API: count = 0
        API-->>B: 400 — the voucher has no uses left
      end
    end
  end

  API-->>B: 201 — 1 checkout number + N order numbers
```

### Payment methods on offer

`GET /payments/methods` (`services/paymentMethod.service.js`) lists what the server accepts now:
`cod` always, MoMo and VNPay only when their keys are set and no admin switched them off
(`enable_momo`, `enable_vnpay` in Settings). Checkout shows that list and
`POST /orders` refuses anything else with `PAYMENT_METHOD_UNAVAILABLE`. Orders already placed can
still be paid.

### Hai bat bien phai giu

**The money must add up.** The platform voucher is shared in proportion to what is left to
pay for each shop, and **the last order takes the rounding difference**, so the orders always
add up to exactly the checkout total. Every discount is rounded *once, where it is worked
out*: rounding on save while the total uses unrounded values would put the breakdown one cent
off. The member discount is rounded per shop and then added up, so the preview and the real
order use the same numbers.

**Khong ban vuot kho.** Ca tru ton kho lan chiem luot voucher deu dung *cap
nhat co dieu kien* thay vi doc-roi-ghi. PostgreSQL danh gia lai menh de `WHERE`
sau khi giao dich truoc commit, nen nguoi den sau nhan `count = 0` va giao dich
cua ho bi huy — thay vi ca hai cung di lot.

**Khoa theo mot thu tu co dinh.** Moi UPDATE khoa dong toi cuoi giao dich. Neu
tru kho theo thu tu trong gio, hai gio {X, Y} va {Y, X} dat cung luc se moi ben
giu mot dong va cho dong kia — Postgres bao deadlock (40P01) va huy mot ben, nguoi
mua nhan loi du hang con du. Vi vay buoc tru kho chay mot lan cho ca checkout,
sap theo `(product_id, variant_id, mau)`. Lop phong ho: `lib/transaction.js`
(`withTxConflictRetry`) chay lai giao dich bi huy vi deadlock/xung dot toi da 3
lan; van khong duoc thi tra 409 `CHECKOUT_BUSY`. Loi 500 khong tra
`error.message` ra ngoai. Xem `tests/51-order-concurrency`.

**Hoan kho khoa cung thu tu.** Huy don, duyet tra hang va xoa don deu cong kho
qua `lib/restock.js`, cung khoa cac dong ay. Thu tu khoa nam o MOT cho,
`lib/stockLock.js`: sap mon theo `(product_id, variant_id, mau)`, trong moi mon
bien the -> mau -> san pham. Ca checkout lan hoan kho dung no; them noi nao cham
vao kho thi cung phai dung. Ba giao dich hoan kho (`transitionOrderStatus`,
duyet tra hang, `deleteOrder`) cung boc `withTxConflictRetry`, het luot thi tra
409. Xem `tests/53-restock-concurrency`.

**Diem loyalty.** Doi diem (`redeemPoints`) tru bang cap nhat co dieu kien
(`updateMany where loyalty_points >= points`) trong giao dich, TRUOC khi tao
voucher; khong tru duoc thi rollback, tra 400. Kiem so du phia tren chi de bao loi
nhanh. Ma voucher `RD-<user>-<ms>-<6 hex>` de hai request cung mili giay khong
trung (truoc do nhan 409). Cong diem, thu hoi diem (huy/tra hang) va admin sua
diem/hang doc so diem qua `lockUserPoints` (`SELECT ... FOR NO KEY UPDATE`) trong
giao dich, nen khong ghi de mat lan cong/tru song song; thu hoi kiem "da thu hoi
chua" sau khi khoa nen hai lan huy cung don chi tru mot lan. Don khong duoc cong
diem thi thu hoi khong khoa gi. Dung `FOR NO KEY UPDATE`, khong dung `FOR UPDATE`:
moi dong tro toi `users` (don, giao dich diem) giu khoa KEY SHARE tren dong user
toi het giao dich, `FOR UPDATE` xung dot voi khoa do nen checkout va huy don cua
cung nguoi xep hang toi khi qua 5s (test 53 do). Xem `tests/65-loyalty-race`.

---

## 3. Luong AI: tro ly ao (truy hoi lai + goi cong cu + phong thu tiem lenh)

```mermaid
sequenceDiagram
  autonumber
  actor B as Nguoi mua
  participant API as /api/ai-assistant
  participant G as ai/guard.js
  participant R as ai/retrieval.js
  participant PG as Postgres
  participant EMB as Gemini Embedding
  participant LLM as Gemini Chat
  participant T as ai/tools.js

  B->>API: cau hoi tieng Viet
  API->>G: lop 1 - soi dau vao
  alt phat hien tiem lenh
    G-->>B: tu choi ngay, ghi audit log, khong ton mot luot goi model nao
  else hop le
    API->>R: truy hoi lai
    par ba nhanh chay song song
      R->>PG: full-text, xep hang bang ts_rank
    and
      R->>PG: trigram, word_similarity (chiu loi chinh ta)
    and
      R->>EMB: nhung cau hoi thanh vector
      EMB-->>R: vector
      R->>PG: tuong dong vector (pgvector)
    end
    R->>R: hop nhat ba bang xep hang bang RRF
    R-->>API: top-K kem gia va ton kho tai thoi diem hoi
    API->>G: lop 2 - vo hieu hoa cau lenh nam trong mo ta nguoi ban
    G-->>API: khoi du lieu boc trong nonce ngau nhien
    API->>LLM: system prompt + khoi du lieu + lich su hoi thoai
    opt khoi du lieu khong du
      LLM->>T: goi cong cu (lookup_product / check_stock / get_shop_policy)
      T->>PG: doc truc tiep
      T-->>LLM: so lieu tai dung thoi diem tra loi
    end
    LLM-->>API: tra loi theo luong
    API->>G: lop 3 - soi dau ra
    API-->>B: day tung mau chu qua SSE, kem su kien replace neu bi chan
  end
```

### Vi sao hop nhat bang RRF chu khong cong diem

Ba nhanh tra ve ba thang do khac nhau: `ts_rank` la so thuc khong chan tren,
`word_similarity` nam trong khoang 0-1, con vector tra ve *khoang cach* (cang
nho cang tot). Cong thang ba so nay lai la so sanh khap khieng. Reciprocal Rank
Fusion chi dung **thu hang**:

```
score(d) = tong cua  weight_i / (k + rank_i(d)),   k = 60
```

Nho vay khong can chuan hoa thang do, va tai lieu duoc nhieu nhanh cung tim
thay se tu dong len tren. Nhanh trigram mang trong so 0.5 vi no la luoi an toan
cho loi go phim, nhieu hon hai nhanh kia.

Rieng o tim kiem cua nguoi dung (`findSearchCandidateIds`) con mot nhanh phu
`searchSubstring`, trong so 0.5: khop chuoi con khong dau tren ten san pham + ten
danh muc, moi token deu phai xuat hien. Nho no ma go do "lap" ra laptop, "xiao"
ra Xiaomi - full-text chi khop tron tu, trigram can token >= 4 ky tu. Chatbot
khong dung nhanh nay.

Hai chi tiet chi lo ra khi catalog lon (seed ~300 san pham, nhieu doi may cung
ten):

- `tokenize` bo token 1 ky tu nhung **giu so don**. Truoc day "Apple Watch Series 9"
  mat chu "9" nen xep ngang Series 12 / SE 3 / Ultra 4.
- Nhanh trigram xep theo **tong** `word_similarity` cua cac token, khong phai max:
  moi ten chua "apple" deu dat max 1.0, `LIMIT` cat ngau nhien va ten khop du ca
  cau co the rot khoi danh sach, mat diem RRF cua nhanh nay.

Du lieu seed: `seed/data/catalog.json` sinh mot lan tu catalog cong khai cua
CellphoneS (`scripts/build-seed-catalog.mjs`, anh dung link CDN, khong tai ve).
`seed/marketplaceCatalog.js` chia san pham cho 10 shop, tu viet mo ta tieng Anh tu
thong so va them mot dong "Loai san pham" tieng Viet (cum danh tu, khong hu tu)
de khach hoi "chuot khong day", "sac du phong" khop duoc ca full-text lan vector.

Phan cong vai tro giua hai tang:

| Tang | Nhiem vu | Khong lam gi |
|---|---|---|
| Truy hoi lai | TIM ung vien phu hop voi cau hoi | Khong phai nguon so lieu |
| Cong cu / khoi du lieu | Cung cap SO LIEU tai thoi diem tra loi | Khong quyet dinh san pham nao lien quan |

Day la diem mau chot voi du lieu thuong mai dien tu: gia va ton kho doi lien
tuc, trong khi vector nhung chi duoc sinh lai theo chu ky. Neu de mo hinh doc
gia tu noi dung da nhung thi cau tra loi la anh chup cua qua khu.

### Products named in the text go first

`putNamedFirst` (`lib/productSearch.js`) reorders the fused list for the search box and the
assistant: a product whose whole name is in the text comes first (longest name wins), then names
that hold every word of the text, then the RRF order. Without it "iphone 17" listed iPhone 17 Pro
first, because a longer spec sheet repeats the same words more often.

### What one chat turn reads (`ai/turnContext.js`)

`resolveTurn` picks the products for the context and decides whether earlier messages still matter.

| Question | Products in the context | Earlier messages |
|---|---|---|
| Names two or more products ("iPhone 16 or Galaxy S25 Edge?") | best match of each name first (`findComparedProducts`) | dropped when it shares few words with the last question |
| Names its own subject: product type, brand or model | search result of this question | same as above |
| Names none ("Máy đầu tiên còn mấy cái?", "Chơi game, tầm 30 triệu") | products linked in the last answer, numbered as the customer saw them, plus up to 3 new results searched together with the last question that had a subject | kept |
| Names one and points back ("So với MacBook Air thì sao?") | both of the above | kept |

The products of the last answer are read from its `/product/...-p<id>` links, then loaded again so
price and stock are current.

### Khi Gemini treo hoac qua tai

Goi mien phi cua Gemini hong theo hai kieu, **deu tra HTTP 200**:

- Treo: khong gui gi (2026-11-28 co luot 97 s, 2026-12-22 co cau hoi cho hon 2 phut).
- Dut giua luong: gui vai mau chu roi chen mot cuc JSON loi 503 vao luong (2026-12-22).

Hai ban flash-lite thay nhau qua tai theo gio, nen luot goi lai dung model khac:
`GEMINI_FALLBACK_MODEL` (de trong = ban flash-lite con lai).

| Tinh nang | Cach xu ly |
|---|---|
| Nhung cau hoi (chatbot) | `retrieveHybrid` (`ai/retrieval.js`): qua 3 giay hoac loi thi bo nhanh vector, tra loi bang hai nhanh tu khoa; khong cache thu hang thieu do |
| Chatbot (`/messages/stream` va `/messages`) | `runModelTurn` (`ai/agent.js`): im lang qua `AI_FIRST_CHUNK_TIMEOUT_MS` (mac dinh 8000) hoac luong dut thi goi lai bang model du phong, van hong thi quay lai model chinh mot lan nua (toi da 3 luot). Da hien chu roi moi dut thi gui su kien `replace` rong de web xoa phan do truoc khi tra loi lai |
| So sanh AI | Cung `runModelTurn`; chua co gi hien ra nen dut luc nao cung lam lai duoc |
| Tim bang anh | Khong stream: huy theo tong thoi gian `IMAGE_SEARCH_TIMEOUT_MS` (mac dinh 15000) roi sang `IMAGE_SEARCH_FALLBACK_MODEL` |
| Kiem duyet danh gia | Model chinh bao loi thi hoi model du phong, tong cong toi da `REVIEW_MODERATION_TIMEOUT_MS` (6000); qua han thi cho qua va danh dau `skipped` |

Hong het cac luot thi nem loi nhu truoc. Thu vien `@google/generative-ai` doc luong thanh hai
nhanh va LangChain bo quen nhanh `response`: luong dut thi nhanh do nem loi khong ai bat, Node dung
ca server. `createGeminiChatModel` bat san loi nay, nen **luon tao model qua ham do**.

Xem `tests/59-first-chunk-timeout` (model gia, khong goi Gemini). `npm run ai:check` do hai model
ngay luc chay, goi theo luong vi goi thuong khong thay kieu hong thu hai.

### Doc cau tra loi cua Gemini

`content` cua LangChain khong phai luc nao cung la chuoi: Gemini 3.5 co luc tach cau
tra loi thanh mang `[{ type: "text", text }]`. Moi noi doc `content` phai di qua
`contentToText` (`ai/geminiConfig.js`); ghep mang bang `join()` ra "[object Object]",
JSON hong, lam so sanh AI tra 502 va kiem duyet an nham danh gia sach. Cho nao can
JSON dai (so sanh) thi them `json: true` khi tao model de Gemini bao dam dung cu phap.
So sanh gui gia cho model bang VND sau giam (`final_price_vnd`), cung con so nguoi mua thay; cac
dong gia, sao, da ban, giam gia, mau do trang tu ve tu DB nen dong trung cua AI bi bo. Ca hai model
deu hong thi tra 502 `AI_COMPARISON_FAILED`. Xem `tests/71-ai-data-format`.

### Ba lop phong thu tiem lenh

San da gian hang co mot be mat tan cong ma cua hang mot chu khong co: **mo ta
san pham do nguoi ban tu nhap duoc nap thang vao ngu canh cua phien chat cua
nguoi mua khac**. Vi vay phong thu khong the chi loc dau vao.

| Lop | Cho | Chan gi |
|---|---|---|
| 1. Dau vao | truoc khi goi model | ep vai, doi voucher, moi lo system prompt, payload qua dai |
| 2. Ngu canh | khi dung khoi du lieu | cau lenh giau trong mo ta nguoi ban; boc trong nonce de khong the dong khoi som |
| 3. Dau ra | truoc khi tra ve | tu hua gia rieng, tu cap ma giam gia khong co trong DB, lo nonce |

Lop 1 dang gia nhat ve mat chi phi: chan tai cho, khong ton luot goi model nao.
Moi lan chan deu ghi `AI_GUARD_BLOCK` vao nhat ky thao tac, vua de quan tri vien
xem duoc, vua la nguon so lieu cho chi tieu ti le chan tan cong.

Lop 2 ap cho **moi** cho dua chu cua nguoi ban vao model, khong rieng chatbot. So
sanh san pham (`ai/productComparison.js`) cung nhan ten, mo ta, mau va thong so do
nguoi ban nhap, va ket qua hien cho moi nguoi mua: `buildComparisonCatalog` go cau
lenh giau, khoi du lieu boc trong nonce, va system prompt dan rang chu cua mot san
pham chi noi ve chinh no (khong duoc che may khac bi thu hoi hay loi). Truoc khi co
lop nay, mot cau giau trong mo ta lam bang so sanh ghi "cac may khac bi thu hoi vi
no pin". Xem `tests/70-compare-ai-guard`.

Danh doi cua streaming: lop 3 chi chay duoc khi da co tron cau tra loi, luc do
nguoi dung da doc duoc vai dong. Vi vay endpoint SSE phat them su kien
`replace` de client thay toan bo noi dung; ban ghi luu vao co so du lieu luon la
ban da qua kiem tra.

---


## 4. Luong thanh toan MoMo va xac thuc callback

```mermaid
sequenceDiagram
  autonumber
  actor B as Nguoi mua
  participant API as Backend
  participant MoMo as Cong MoMo

  B->>API: chon thanh toan MoMo
  API->>API: tao Order + Payment (pending)
  API->>API: ky HMAC-SHA256 yeu cau
  API->>MoMo: tao giao dich
  MoMo-->>API: payUrl
  API-->>B: chuyen huong sang payUrl
  B->>MoMo: thanh toan

  rect rgb(253, 241, 229)
    note over MoMo,API: Callback cong khai — khong co JWT
    MoMo->>API: POST /payments/momo-ipn + signature
    API->>API: tinh lai HMAC tu cac truong nhan duoc
    alt chu ky khong khop
      API-->>MoMo: 400 — tu choi
    end
    API->>API: doi chieu so tien VND voi Payment.amount_vnd
    alt so tien khong khop
      API-->>MoMo: 400 — tu choi
    end
    API->>API: Payment = paid, moi don con pending -> processing
    API-->>MoMo: 200
  end
```

Buoc tinh lai chu ky la **bat buoc**: neu bo qua, bat ky ai doan duoc
`requestId` cung co the gui callback gia de danh dau don da thanh toan ma
khong tra dong nao. Suite `09-payment-security` khoa lai dung truong hop nay.

Thanh toan lai ("Pay now" o trang don hang): `POST /payments/momo/retry
{order_group_id}` chi chay khi checkout thuoc nguoi goi, moi don con song deu
`pending` va khong phai COD, chua co Payment `paid`, va chua qua
`order_payment_timeout_minutes` (cung moc voi job `expire-unpaid-orders`).
Payment `pending` cu bi chuyen `canceled` roi tao giao dich moi qua dung code
`createMomoPayment`. Suite `36-momo-retry` kiem cac nhanh tu choi.

**Ghi ket qua dung chung.** Sau khi xac minh chu ky, ca hai cong goi
`settleGatewayPayment` (`services/payment.service.js`): cap nhat co dieu kien
(chi ban ghi chua `paid`) nen callback phat lai khong ghi de, dua don con
`pending` sang `processing`, khong hoi sinh don da huy, ghi `REFUND_OWED` khi tien
ve sau khi don bi huy. So tien doi chieu la `Payment.amount_vnd` (so VND da gui
cong luc tao link); cong tra IPN bang VND, con `amount` luu USD. Truoc day MoMo
so VND voi USD nen moi IPN that deu bi "Amount mismatch". Ban ghi cu chua co
`amount_vnd` quy doi lai tu USD (`expectedGatewayVnd`).

**VNPay.** `POST /payments/vnpay {order_group_id}`: so tien tinh tu cac don con
song, toi thieu 5.000d (`VNPAY_MIN_AMOUNT_VND`), checkout da `paid` thi 400; luu
Payment `pending` voi `txn_ref` (unique, gui lam `vnp_TxnRef`) va `amount_vnd`.
Xac minh callback o `confirmVnpayCallback` theo thu tu VNPay quy dinh: chu ky
HMAC-SHA512 (thu vien `vnpay`) -> tim `txn_ref` -> so tien -> trang thai. Thanh
cong khi `vnp_ResponseCode` va `vnp_TransactionStatus` deu `00`, con lai `failed`.

- `GET /payments/vnpay-ipn` (VNPay goi tu may chu cua ho, public): luon 200 + JSON
  `{RspCode, Message}`: 97 sai chu ky, 01 khong co giao dich, 04 lech tien, 02 da
  xac nhan, 00 xac nhan xong, 99 loi khac. URL IPN khai bao trong trang merchant
  sandbox VNPay, khong gui kem link thanh toan.
- `GET /payments/vnpay-return` (trang `/payment-result` goi kem nguyen query VNPay
  tra ve): chu ky dung thi ghi ket qua nhu IPN roi tra trang thai that tu DB;
  sai chu ky/lech tien 400, khong co giao dich 404. Ghi o day an toan vi chu ky
  chi VNPay tao duoc, va may dev khong co URL public cho IPN. Trang ket qua hien
  theo trang thai server tra, khong tin `vnp_ResponseCode` tren URL.
- Job `expire-unpaid-orders` huy ca don `vnpay` qua han chua tra.
- "Pay now" voi don VNPay goi lai `POST /payments/vnpay` (tao link moi; link cu
  van ghi duoc neu khach tra qua no). Suite `66-vnpay`.

---

## 5. May trang thai don hang

```mermaid
stateDiagram-v2
  [*] --> pending: dat hang

  pending --> processing
  pending --> shipped
  pending --> delivered
  pending --> cancelled

  processing --> shipped
  processing --> delivered
  processing --> cancelled

  shipped --> delivered
  shipped --> cancelled

  delivered --> returned: return approved by the seller or an admin

  delivered --> [*]
  cancelled --> [*]
  returned --> [*]
```

Ba trang thai cuoi la `delivered`, `cancelled`, `returned`. Rieng `returned`
**khong** dat duoc bang cach doi trang thai truc tiep — chi luong duyet yeu cau
tra hang moi dua don sang do, dong thoi hoan kho va thu hoi diem thuong.

`shipped` and `delivered` come from the shipment. `PATCH /orders/:id/update_status`
answers 409 when a seller sets them; only an admin can. `delivered` also sets
`orders.delivered_at`, the start of the return window.

`POST /orders` needs a receiver (`validateReceiver`: name, address, Vietnamese phone,
stored as `0xxxxxxxxx`) and a `payment_method` of `cod`, `momo` or `vnpay`.

Nguoi mua chi tu huy duoc khi don con o `pending` hoac `processing`.
`PATCH /orders/:id/cancel` nhan `reason` tuy chon (chuoi, cat 200 ky tu): luu vao
`metadata.reason` cua audit log `ORDER_CANCEL` va gui kem thong bao cho seller,
khong co cot rieng trong schema.

> Bang chuyen trang thai nay dat tai `constants/status.js` va la nguon su that
> duy nhat. Truoc day seed tung sinh trang thai `confirmed` khong co trong bang,
> khien nhung don do ket vinh vien — khong chuyen tiep duoc ma cung khong huy
> duoc. Suite `11-business-rules` kiem tra khong con trang thai la nao.

Moi lan doi trang thai (seller, buyer huy, webhook van chuyen, job het han)
deu di qua `services/orderLifecycle.service.js` (`transitionOrderStatus`): cap
nhat co dieu kien theo trang thai cu nen hai yeu cau dong thoi chi mot cai
thang; huy thi hoan kho + thu hoi diem trong cung giao dich; giao thi phat
hanh hoa don + ghi khau tru thue. Don con van don dang chay bi chan huy
(`SHIPMENT_ACTIVE`) cho toi khi seller huy van don. Don online (MoMo) chua
tra tien chi duoc huy (`UNPAID`): chi callback thanh toan moi day no ra khoi
`pending`, vi job het han chi quet `pending` - seller "Confirm" som se lam don
ket mai.

### What happens at delivery, and when nobody acts

- **Reward points** are added when the order is delivered (`earnPointsForOrder` in
  `transitionOrderStatus`), on the goods without shipping, at most once per order. A return takes
  them back. Orders placed before 2027-01-02 got theirs at checkout and do not earn again.
- **Unconfirmed cash orders** are cancelled after `order_confirm_timeout_days` (default 3, 0 = never)
  by the `expire-unpaid-orders` job. Stock and vouchers come back, buyer and shop are told.
- **Order mail** (`emailBuyer` in `lib/mailer.js`): order placed, shipped, delivered, cancelled and
  refund sent. Nothing is sent without `SMTP_HOST` or to reserved domains such as `example.com`
  (the sample accounts), and a mail that fails never fails the order.

Test: `83-store-rules`.

### Returns, disputes and refunds

```mermaid
stateDiagram-v2
  [*] --> pending: buyer asks, up to 15 days after delivery
  pending --> approved: seller or admin
  pending --> rejected: seller or admin, a reason is required
  rejected --> disputed: buyer, once, up to 7 days later
  disputed --> approved: admin only
  disputed --> rejected: admin only, final
```

| Endpoint | Who |
|---|---|
| `POST /returns` `{order_id, reason}`, JSON or multipart with up to 5 `images` | buyer |
| `POST /returns/:id/dispute` `{reason}` | buyer |
| `PATCH /returns/:id/resolve` `{action, note}` | seller of the order, admin |
| `GET /returns?status&page&limit` | admin |
| `GET /refunds?status&page&limit`, `PATCH /refunds/:id/complete` `{reference}` | admin |
| `POST /refunds/:id/gateway`, `PATCH /refunds/:id/reopen`, `POST /refunds/:id/transfer` | admin |
| `PUT /refunds/:id/bank-account` `{bank_bin, bank_account_no, bank_account_name}` | the buyer it is owed to |

The windows are in `services/return.service.js`. `services/refund.service.js` keeps the
ledger (`refunds`): `oweRefund` writes the debt in the transaction that causes it, which is
a cancelled order that was already paid, an approved return (cash orders too), or money
that arrives twice or after the orders were cancelled. `orders` and `refunds` are one to one, so an
order is never refunded twice.

No money moves by itself: an admin starts every refund.

- **Paid online:** `lib/gatewayRefund.js` calls the MoMo or VNPay refund API, for the whole payment or
  for the part of one order. The row goes `pending` -> `processing` before the call, so two clicks send
  one request. It is `done` on success and `pending` again when the gateway clearly refused or was never
  reached. Any other answer (timeout, unknown code, wrong signature) leaves it in `processing`: the admin
  looks the request id up in the gateway portal, then closes it or reopens it (after 2 minutes). Trying
  again blindly could pay twice.
- **Cash on delivery**, or when the gateway refused: the buyer gives a bank account on the order page (bank
  from `constants/banks.js`, `GET /payments/banks`) and an admin sends the money by bank transfer, see
  below. Shops never see the account.

Tests: `77-order-input`, `78-returns-refunds`, `80-gateway-refunds`, e2e `37-returns-refunds`.

### Seller payouts

`services/payout.service.js`. Available balance = settled orders, net of platform fee and withheld tax,
minus payouts asked for or paid. An order is settled 16 days after delivery (one more than the return
window) when it has no open return, its dispute window is over, no "not received" report is open or
confirmed, and the carrier has handed over the cash (`cod_settlement_id`). So money that was paid out
never has to come back. A cash order an admin marked delivered has no shipment and counts as collected.

| Endpoint | Who |
|---|---|
| `GET /payouts/mine`, `POST /payouts/mine` `{bank_bin, bank_account_no, bank_account_name}` | seller, own shop |
| `GET /payouts?status&page&limit` | admin |
| `POST /payouts/:id/transfer`, `PATCH /payouts/:id/complete` `{reference}`, `PATCH /payouts/:id/reject` `{note}` | admin |

A request takes the whole balance, one open request per shop (the shop row is locked), active shops only.
Tests: `81-seller-payouts`, e2e `38-seller-payout`.

### Bank transfers (refunds and payouts)

Both ledgers are paid in one of two ways:

- **By QR:** `lib/vietqr.js` builds a VietQR code with the account, the amount in VND and a message
  (`NGX REFUND 12`). The admin scans it with a banking app, then records the reference.
- **Through payOS** (`PAYOS_PAYOUT_*` set): `services/bankTransfer.service.js` claims the row
  (`processing`, id `BTR...`/`BTP...` in `gateway_request_id`) and orders the transfer with `lib/payos.js`.
  payOS answers before the money arrives, so the job `sync-bank-transfers` (every 2 minutes) asks for the
  result: `SUCCEEDED` closes the row, `FAILED`/`CANCELLED`/`REVERSED` puts it back with the reason and tells
  the admins.

Money never goes out twice. While a row is `processing` an admin can neither close, refuse nor reopen it. It
goes back when payOS reports a failure, when payOS said no and has no order with our id 2 minutes later, or when
payOS was silent and has none after 10 minutes. In the last case the next try looks the order up first and uses
the same id, which payOS accepts once. payOS has no sandbox. Test: `84-bank-transfers` (payOS faked).

### Van don dieu khien don hang

```mermaid
stateDiagram-v2
  [*] --> created: seller tao van don (don -> processing)
  created --> picking
  picking --> in_transit
  created --> in_transit
  in_transit --> failed: giao that bai
  failed --> in_transit: giao lai
  in_transit --> delivered: don -> delivered, ghi nhan da thu COD
  in_transit --> returned: don -> cancelled, hoan kho
  failed --> returned
  created --> cancelled: seller huy / carrier huy
  delivered --> [*]
  returned --> [*]
  cancelled --> [*]
```

Trang thai den tu webhook (`/api/shipments/webhook/:carrier`, token rieng moi
hang) hoac job `sync-shipments`. Su kien den tre/trung bi bo qua theo thu hang
trang thai. `in_transit` dua don sang `shipped`. Van don da thu COD cho doi
soat (`CodSettlement`); job `shipper-fraud-scan` dung chinh lich su su kien nay
de phat hien giao gia va giu COD.

Bao phi va tao van don GHN dung danh muc 2 cap (ma tinh/phuong cua nguoi mua
va diem lay hang cua shop), xem muc 8 "Danh muc tinh/phuong 2 cap".

### Cong cu seller: xac nhan hang loat, xuat CSV, thu nhap

| Endpoint | Viec |
|---|---|
| `POST /orders/shop/bulk-status` `{order_ids[], status:"processing"}` | toi da 100 id; loc `shop_id = req.shop.id` truoc (id shop khac -> skipped "Order not found"), roi goi `transitionOrderStatus` tung don voi `allowedFrom: [pending]` - van giu khoa compare-and-set va chan `UNPAID`. Tra `{updated[], skipped[{id, reason}]}` |
| `GET /orders/shop/export.csv?status&q&from&to` | cung bo loc `applyOrderListFilters` (`lib/orderFilters.js`, dung chung admin/seller/finance); `lib/csv.js` boc ngoac kep moi o va them `'` truoc o bat dau bang `= + - @` (chong CSV injection); toi da 5000 dong |
| `GET /dashboard/shop/finance?from&to` | `services/finance.service.js`: released = `delivered` orders, pending = `processing`/`shipped`. Fee and net are sums of the fee stored with each order, same as "Est. platform fee / net payout" on the seller dashboard |

### Theo doi shop

`services/shopFollow.service.js` (bang `shop_follows`, unique user+shop). `POST|DELETE /shops/:slug/follow`
(dang nhap, idempotent, chi shop active; theo doi shop cua minh -> 400) tra `{is_following, follower_count}`.
`GET /shops/following/mine?page&limit` liet ke shop da theo doi (kem `product_count`, `follower_count`).
`GET /shops/:slug` them `follower_count` va `is_following` (optionalAuth); `GET /dashboard/shop/stats` them `followers`.

`PATCH /shops/me` nhan logo/banner multipart chi JPG/PNG/WebP <= 2MB (loi -> 400).
Trang Shop Profile gui anh trong request rieng sau khi luu thong tin, nen upload
loi (Cloudinary) khong lam mat cac truong khac (tests/40-seller-tools).

### Danh gia san pham: anh, bo loc, seller tra loi

`POST /reviews` va `PUT /reviews/:id` nhan multipart (field `images`, toi da 5
anh JPG/PNG/WebP <= 2MB; multer loi -> 400, file tam xoa khi dong ket noi) va
JSON nhu cu. Van chi nguoi mua co don `delivered` moi danh gia, moi san pham
mot lan. Khi sua, `keep_images` (mang/chuoi JSON) la anh cu giu lai; khong gui
= giu het. `GET /reviews/product/:productId?rating=1..5&has_images=true` loc
danh sach (`summary` van la tong cua san pham); `/stats` them `withImages`.

Seller: `GET /reviews/shop/mine?filter=unreplied&rating=` (danh gia san pham
shop minh), `PUT /reviews/:id/reply {reply}` (1-1000 ky tu, sua duoc) va
`DELETE /reviews/:id/reply`, ca hai qua `sellerRoute`; review khong thuoc shop
-> 404. Lan tra loi dau `notifyUser` bao nguoi mua kem link
`/product/<ten>-p<id>#reviews`. To-do seller dem `unreplied_reviews`
(tests/41-reviews).

---

### Flash sale (giam gia theo khung gio)

San pham co 3 cot `flash_discount`, `flash_starts_at`, `flash_ends_at`. Khi `now` thuoc `[starts, ends)` va `flash_discount > 0`, giam gia hieu dung la `flash_discount` THAY cho `discount`. Quy tac nam o MOT cho: `isFlashActive` / `effectiveDiscount` trong `lib/productQuery.js`.

- Di qua `effectiveDiscount`: `calculateProductPrices` (tra them `flash_sale {active, ends_at, original_discount}`), gio hang (dong + `summarizeCart`), **tao don** (gia chot `unit_price` tren order item), bao gia van chuyen, top san pham dashboard. Cac select/raw SQL (`productSearch`, similar, suggest, AI tools) lay them 3 cot flash de tinh dung.
- `?discount=true` va bo loc discount `>=` gom ca san pham dang flash (OR voi `discount`).
- Loc `price_min`/`price_max` va sap `price-asc`/`price-desc`/`discount` o moi danh sach san pham (`GET /products`, `/products/search`, theo danh muc, trang shop, trang seller) di qua `fetchProductListPage` (`lib/productQuery.js`): tinh `final_price = price - effectiveDiscount` cho moi san pham khop roi loc/xep bang JS, thu hep `where` theo id con lai de dem tong dung. Truoc day loc/sap theo cot `price` goc nen san pham flash sale nam sai cho. Doc toan bo san pham khop (chi cac cot gia) - doi sang SQL `CASE` khi catalog lon. Xem `tests/67-flash-price-sort`.
- Seller dat/doi flash sale (chua het han) hoac tao voucher shop dang chay -> `notifyFollowers(shopId, {title,message,link})` (`shopFollow.service.js`) ghi 1 thong bao `PROMO`/nguoi theo doi bang `createMany`, fire-and-forget (loi chi log), khong bao chu shop.
- Chan gia tang luc dat: `POST /orders` nhan `expected_total` (tuy chon) = tien hang sau giam gia san pham, truoc tier/voucher/ship (bang `summarizeItems().total` o gio hang). Server tinh lai, neu lon hon `expected_total` qua 0.01 -> 409 `{code:"PRICE_CHANGED", expected, actual}` TRUOC moi thao tac ghi; gia giam thi tinh gia thap; khong gui thi nhu cu.
- Seller/admin dat qua `PATCH /products/:id` (`flash_discount`, `flash_starts_at`, `flash_ends_at`): end > start, toi da 7 ngay, 0 < giam < gia, end o tuong lai; gui `flash_discount` rong de xoa. Chi dat duoc khi sua san pham da co, khong dat luc tao.
- `GET /products/flash-sale?limit=` tra san pham dang chay (qua `buyerVisibilityWhere`), het som nhat truoc. Frontend: dai Flash Sale o Home, banner o trang chi tiet, `Countdown` tu invalidate query khi ve 0.

## 6. Vong doi gian hang

```mermaid
stateDiagram-v2
  [*] --> pending: nguoi dung nop don mo shop
  pending --> active: admin duyet / KYC Dat (tu duyet)
  pending --> rejected: admin tu choi kem ly do / KYC Khong dat
  rejected --> pending: nop lai sau khi sua
  active --> suspended: admin dinh chi
  suspended --> active: admin go dinh chi
```

Khi shop roi khoi `active`, toan bo san pham cua shop bien mat khoi trang chu,
tim kiem, goi y AI va khong the them vao gio. Rang buoc nay ap o **tang truy
van du lieu** (`buyerVisibilityWhere` trong `lib/productQuery.js`) chu khong va
o tung man hinh — nen khong co duong nao lot.

Tung san pham con co co `is_active` (nguoi ban bat/tat qua
`PATCH /products/:id/visibility`). `buyerVisibilityWhere` loc ca `is_active`
voi nguoi khong phai admin; chu shop van thay hang an trong
`GET /products/shop/mine` (`?status=live|hidden`) va `GET /products/:id`.

`GET /products` (danh sach) gop cac request giong het dang chay cung luc qua
`lib/singleFlight.js`: mot lan query + `JSON.stringify`, cac request con lai cho
chung ket qua; xong la xoa, khong phai cache nen gia/ton kho van moi. Khoa gop la
vai tro (admin / khong phai admin) + URL, vi `buyerVisibilityWhere` chi phan biet
admin. Neu danh sach bat dau phu thuoc nguoi xem cu the (vd gia rieng tung user),
phai dua user id vao khoa. Do tai 300 nguoi: p95 964 ms → ~250 ms.

### Kiem duyet san pham (takedown)

Admin go san pham vi pham bang `PATCH /products/:id/takedown { reason }` (ly do
>= 5 ky tu): dat `is_active = false`, `takedown_reason`, `taken_down_at`, ghi
audit `PRODUCT_TAKEDOWN` va bao chu shop. `PATCH /products/:id/restore` xoa ca
ba truong va hien lai san pham (`PRODUCT_RESTORE`). Ca hai chi qua `adminRoute`.

Khong can them dieu kien moi cho nguoi mua: hang bi go co `is_active = false`
nen `buyerVisibilityWhere` da loc. Cho chan la cong tac cua nguoi ban:
`setProductVisibility` them `taken_down_at: null` vao `where` cua
`updateMany` khi nguoi goi khong phai admin bat san pham len, nen kiem tra va
ghi la mot cau lenh (khong co khe chen ngang). Khong cap nhat duoc dong nao ma
san pham con ton tai -> 403 kem ly do bi go.

`GET /products?status=live|hidden|taken_down` (chi admin) loc danh sach o trang
admin; `hidden` la nguoi ban tu an (`is_active = false`, chua bi go).

Ho so mo shop (`POST /shops/apply`) gom thong tin shop, dia chi lay hang
(`pickup_*`) va thue (`tax_entity_type`, `tax_code`). `validateTax` trong
`shop.controller.js` bat buoc doanh nghiep co MST o ca ba duong: nop ho so,
chu shop sua (`PATCH /shops/me`) va admin sua (`PATCH /shops/:id/tax`).
Admin xem toan bo ho so truoc khi duyet; trang shop cong khai chi lo quan/tinh.

### Xac minh danh tinh chu shop (KYC) va tu duyet

Duyet / tu choi nam o `services/shopLifecycle.service.js` (`approveShopTx`,
`rejectShopTx` + audit/thong bao), dung chung cho admin bam tay va KYC.

`services/kyc/index.js` + `providers/{mock,shufti}.js`, chon bang `KYC_PROVIDER`
(`getKycMode`: mac dinh `mock`; `mock` tren production -> `off` tru khi
`KYC_MOCK_ALLOWED=1`; `shufti` thieu key -> `off`, **khong** lui ve gia lap vi gia
lap cho nguoi dung tu chon Dat). Bang `shop_verifications` (provider, reference
unique, status `pending|accepted|declined|review|expired`, ly do, `raw_response`
da bo `proofs`/`verification_data`). Server khong luu anh giay to.

- `POST /shops/me/verification`: chi shop `pending`; khoa dong shop
  (`FOR NO KEY UPDATE`); lan dang mo -> tra lai; toi da 3 lan / shop / 24h (429).
  Tao ban ghi truoc, goi dich vu sau; dich vu loi -> xoa ban ghi (khong tinh luot),
  503 `details.code = KYC_UNAVAILABLE`, shop van cho admin.
- `GET /shops/me/verification`: `{ mode, shop_status, verification }`. Shufti dang
  cho -> hoi `POST https://api.shuftipro.com/status` (du phong mat callback,
  localhost khong co URL public).
- `applyVerificationResult` (mot cho cho ca hai provider): `updateMany` co dieu
  kien `pending -> ket qua` (phat lai = khong doi gi); chi khi shop **con
  `pending`** moi doi shop: Dat -> active, `approved_by = null`, audit
  `SHOP_AUTO_APPROVE`; Khong dat -> rejected "Identity verification failed: ...",
  `SHOP_AUTO_REJECT`; Nghi ngo -> giu pending, `SHOP_KYC_REVIEW`. Admin da quyet
  truoc -> chi luu ket qua. Het han 30 phut (+10 phut nhan ket qua tre -> 409).
- Gia lap: trang `/kyc/mock/:reference` (anh chi xem truoc trong trinh duyet) ->
  `POST /kyc/mock/complete { reference, outcome }`, chi chu shop, chi khi `mock`.
- Shufti: trang chup mo o tab moi (`redirect_url` chi gui khi dat
  `SHUFTI_REDIRECT_URL`, domain phai khai bao trong Backoffice). Tai khoan trial dat
  `SHUFTI_SANDBOX=1` (gui `sandbox: true`, mac dinh Dat) hoac `SHUFTI_SANDBOX_JOURNEY_ID`:
  Shufti khong xu ly anh, tra ket qua cai san. `POST /kyc/shufti/callback` cong khai; `server.js` giu body tho
  (`req.rawBody`) cho duong nay; header `Signature` =
  `sha256(body + sha256(secret))` (tai khoan cu: `sha256(body + secret)`), so
  sanh hang so thoi gian. Su kien: `verification.accepted|declined` -> Dat/Khong dat;
  `verification.cancelled`, `request.timeout` -> het han (thu lai); `review.pending`,
  `request.invalid|unauthorized|deleted` -> Nghi ngo.
- Admin: `GET /shops/admin/all` tra `verification` (lan moi nhat) moi shop,
  `?kyc=review` loc don can xem tay. Admin van duyet/tu choi tay bat cu luc nao.

Test: `tests/68-shop-kyc` (Shufti chay trong tien trinh, `fetch` gia lap), e2e
`30-seller-kyc`.

**`KYC_PROVIDER=documents`** (`services/kyc/documents.js`) needs no outside service: the applicant sends photos
(`POST /shops/me/verification/documents`, `front`, `selfie`, optional `back`), the attempt becomes `review` and an
admin compares them (`GET /shops/admin/:id/identity`), then approves or rejects the shop. The photos are
Cloudinary `authenticated` images: no public URL, signed links that end after 5 minutes, every look is in the audit
log (`SHOP_KYC_VIEW`). They are deleted when the shop is rejected, new photos are sent or an admin deletes the
account; an approved shop keeps them. Their ids are saved before the upload, so the daily job
`purge-identity-photos` can delete what was left behind when Cloudinary or the server was down.
Test: `85-identity-photos`.

With `NODE_ENV=production` a simulated "Pass" never opens the shop: the applicant picks that result, so it
is stored as `review` and an admin decides (test `68-shop-kyc`).

### Khoi "To-do" tren dashboard

`services/todo.service.js` dem viec can xu ly, dung cho
`GET /dashboard/shop/todo` (seller: don cho xac nhan/giao/dang giao, yeu cau
tra hang, tin nhan chua doc, san pham con <= `LOW_STOCK_THRESHOLD`, danh gia
chua tra loi) va
`GET /dashboard/todo` (admin: shop cho duyet, chat ho tro chua doc, co gian lan
dang mo, san pham dang bi go, bao cao san pham dang mo). Moi o tren giao dien link toi danh sach da loc
san qua `?status=`.

### Bao cao san pham

Nguoi mua `POST /products/:id/report { reason, detail? }` (reason: counterfeit |
prohibited | misleading | offensive | other; `other` bat buoc detail; moi nguoi
mot bao cao moi san pham, trung khi con mo -> 409 `ALREADY_REPORTED`; bao cao cu da
xu ly thi bao lai se mo lai chinh dong do; khong bao cao duoc
san pham shop minh). Admin xu ly o `/product-reports` (`services/productReport.service.js`):
`GET ?status=open|resolved|dismissed` gom theo san pham; `POST /:productId/resolve
{ reason }` go san pham qua `productModeration.service.js` (dung chung voi
`PATCH /products/:id/takedown`, bao seller), dong moi bao cao dang mo va
thong bao nguoi bao cao; `POST /:productId/dismiss` chi dong bao cao, khong
thong bao. Ca hai ghi audit log.

### Bao giam gia cho wishlist

`updateProduct` so gia ban thuc te truoc/sau (gia - giam gia thuong hoac flash dang chay,
`effectiveDiscount`). Giam thi `services/priceAlert.service.js` gui PROMO "Price drop on your
wishlist" cho nguoi co san pham trong wishlist (tru chu shop; bo qua san pham an/bi go, shop
khong active). Chong spam chung voi thong bao flash cua shop: moi nguoi 1 PROMO cung link
san pham trong 24h; thong bao flash chay sau thong bao gia de dedupe khong bi dua.
Test: `tests/52-wishlist-price-alert`.

### Hoi dap san pham

`GET /products/:id/questions` cong khai (cau da tra loi len truoc). Nguoi mua
`POST /products/:id/questions { question }` (5-500 ky tu, san pham dang ban, khong
hoi san pham shop minh, toi da 3 cau chua tra loi moi nguoi moi san pham -> 429),
bao chu shop. Shop tra loi `PUT /product-questions/:id/answer` (sua duoc, chi lan
dau bao nguoi hoi, link `#questions`), hop thu `GET /product-questions/shop/mine?filter=unanswered`,
dem vao to-do `unanswered_questions`. `DELETE /product-questions/:id`: nguoi hoi hoac
admin. Service: `services/productQuestion.service.js`. `GET /products/:id` tra them
`is_owner` de frontend an nut Report/o hoi voi chu shop.

---

## 7. Phan quyen ba lop

```mermaid
flowchart LR
  req["Request"] --> l1

  l1{"protectRoute<br/>JWT hop le?"}
  l1 -->|khong| e401["401"]
  l1 -->|co| l2

  l2{"adminRoute / sellerRoute<br/>dung vai tro?"}
  l2 -->|khong| e403["403"]
  l2 -->|co| l3

  l3{"requireShopOwnership<br/>dung shop so huu?"}
  l3 -->|khong| e403b["403"]
  l3 -->|co| ok["Controller"]
```

Lop thu ba la lop quan trong nhat va cung de quen nhat: no ngan seller A doc
don hang hay sua san pham cua seller B. Chi kiem tra vai tro thoi thi *chua du*,
vi ca hai deu co vai tro `seller`.

Before all three layers, `middleware/scalarBody.middleware.js` requires `email`, `password`,
`new_password`, `code` and `coupon_code` in the body to be text (`parseCouponCodes` checks the
list `coupon_codes`). Prisma reads an object inside `where` as a filter, so
`{"email": {"contains": "@"}}` once allowed signing in with a guessed password and no email
(tests/29-scalar-inputs).

### Deleted accounts and private settings

`protectRoute` and `optionalAuth` refuse the token of a deleted account at once. `GET /settings/:key`
answers 404 for a setting that is not public unless the caller is an admin: fraud limits are stored there.

### Chat access

Only the buyer, the owner of the shop (shop chats) and the admin may read or write a chat. The rule is
`canAccessChat` in `services/chat.service.js`, used by the HTTP controller and by the Socket.IO events
`join_chat` and `send_message` in `server.js`. A refused event gets an `error` event back.

See `tests/76-chat-socket-access`.

A socket proves who it is only once, at the handshake. `disconnectUser` closes the sockets of a user on a
new password or a suspension, and `disconnectStaleSockets` (`lib/socketSessions.js`) checks all open sockets
every 30 seconds for any other change: role, deleted account, an update made outside this server. The web
app reconnects by itself with its current token (`frontend/src/lib/chatSocket.ts`).

### Khoa tai khoan (suspension)

Admin khoa qua `PATCH /customers/:id/suspend { reason }` va mo qua
`PATCH /customers/:id/unsuspend` (audit `USER_SUSPEND` / `USER_UNSUSPEND`, bao
nguoi dung). Khong khoa duoc chinh minh (400) hay admin khac (403).

`users.suspended_at` duoc kiem tra o moi cua vao, khong them truy van nao vi
cac cho nay von da doc ban ghi user:

- `login`: sau khi dung mat khau -> 403 `code: "ACCOUNT_SUSPENDED"` (khong lo
  trang thai khoa voi nguoi doan sai mat khau).
- `protectRoute`: token cu cua tai khoan bi khoa bi tu choi ngay (403 cung ma
  tren), khong doi JWT het han. Frontend (`lib/axios.ts`) thay ma nay thi xoa
  token va ve trang chu.
- `optionalAuth`: coi nhu khach vang lai. Socket.IO: tu choi ket noi.

Xem `tests/39-moderation`.

### Quen mat khau

`POST /auth/forgot-password { email }` -> ma 6 so qua email, `POST
/auth/reset-password { email, code, new_password }` doi mat khau. Nghiep vu o
`services/passwordReset.service.js`, dung chung bang `otp_codes` voi OTP so dien
thoai (`purpose = "reset_password"`, cot `phone` chua email nhan ma):

- Khong do duoc tai khoan: email co hay khong ton tai deu nhan cung 200 va cung
  cau tra loi; dang cooldown / qua han muc cung 200 (khong tao ma moi, khong 429);
  loi gui mail chi ghi log.
- Ma bam sha256 (gan email + purpose + secret), het han 10 phut, cooldown 60 s,
  toi da 5 ma/gio, toi da 5 lan nhap sai moi ma (tang `attempts` nguyen tu truoc
  khi so sanh), dung mot lan; doi xong thi cac ma con lai het hieu luc. Audit
  `RESET_PASSWORD`.
- Dev/test (`exposeDevCode()`, nhu OTP SMS console): tra `dev_code`, khong gui mail.
- OTP so dien thoai loc theo `purpose = "verify_phone"` de ma quen mat khau khong
  chan cooldown/han muc cua no.

**Password rule.** `lib/password.js`, for sign-up, change and reset: 8 characters or more, not one of the
common passwords or a sequence, not the name in the email address. Test `82-passwords-and-sessions`.

**Thu hoi phien cu.** Doi (`/auth/change_password`) hoac reset mat khau ghi
`users.password_changed_at`. `isTokenRevoked` (`middleware/auth.middleware.js`)
tu choi JWT co `iat` truoc moc do o `protectRoute` (401 `code: "SESSION_REVOKED"`),
`optionalAuth` (coi nhu khach) va Socket.IO. `iat` tinh theo giay nen token cap
cung giay voi lan doi van qua; `change_password` tra `accessToken` moi de thiet bi
dang doi khong bi dang xuat, frontend luu lai. `lib/axios.ts` gap `SESSION_REVOKED`
thi xoa token, hien ly do. Xem `tests/58-password-reset`, `e2e/27-forgot-password`.

---

## 8. So dia chi nguoi mua

`routes/address.route.js` -> `controllers/address.controller.js` ->
`services/address.service.js`, bang `user_addresses` (xoa mem qua `deleted_at`).
Moi route deu `protectRoute`; moi thao tac theo `:id` tim ban ghi bang
`user_id = req.user.id` nen dia chi cua nguoi khac tra 404 (khong lo su ton tai).

| Endpoint | Viec |
|---|---|
| `GET /addresses` | danh sach cua minh, mac dinh dung dau |
| `POST /addresses` | tao; toi da `MAX_ADDRESSES` = 10; dia chi dau tien tu la mac dinh |
| `PATCH /addresses/:id` | sua mot phan truong |
| `DELETE /addresses/:id` | xoa mem; neu la mac dinh thi day dia chi moi nhat con lai len |
| `POST /addresses/:id/default` | dat mac dinh trong mot giao dich, luon chi mot mac dinh |

SDT chuan hoa bang `normalizeVnPhone` (`lib/sms.js`). Checkout dien san tu dia
chi mac dinh, cho doi qua picker, va co o "Save this address" luu dia chi nhap
tay sau khi dat don thanh cong (tests/37-address-book).

### Danh muc tinh/phuong 2 cap

`services/location.service.js` nap `data/vn-admin-units.json` (34 tinh, 3321
phuong/xa sau sap nhap 01/07/2025; nguon va lenh build lai o `data/README.md`)
mot lan luc import. API cong khai, `Cache-Control: public, max-age=86400`:

| Endpoint | Viec |
|---|---|
| `GET /locations/provinces` | `[{ code, name }]` theo thu tu file |
| `GET /locations/provinces/:code/wards` | phuong/xa cua tinh; tinh la -> 404 |

Ham dung chung cho cac tang sau: `applyAddressCodes(input, { provinceKey,
wardKey, provinceCodeKey, wardCodeKey })` kiem ma ton tai va phuong thuoc tinh
(sai -> `ok: false`), ghi de ten bang ten chuan; co ten ma khong ma thi dat ma
`null` (ten tu do nhu cu). `matchByName` doan ma tu ten cu bang
`normalizeAdminName` (bo dau, bo tien to "Tỉnh", "Phường"...). Tien to chi bi bo
khi khop dung dang co dau (hoac ca chuoi khong dau), vi nhieu ten that bat dau
bang chu trung tien to khi bo dau: "Phương Liệt", "Quan Sơn", "Tịnh Biên",
"Xà Phiên". Chuoi khong dau mo ho ("phuong liet") thi `adminNameKeys` tra ca hai
khoa; `sameAdminName(a, b)` so hai ten qua cac khoa do (dung cho doi chieu ten
GHN). 10 cap phuong trung ten khi bo dau (VD "Tân Thành"/"Tân Thạnh" o Tay Ninh)
duoc phan biet bang dau neu ten gui co dau; go khong dau thi tra `null`, khong
doan; `sameAccentedAdminName(a, b)` lo phan so theo dau (bo tien to chac chan,
dau cau, hoa/thuong) cho noi khac can (adapter GHN). Frontend
(`AdminUnitPicker` -> `matchAdminUnit`, `utils/vnText.ts`) dung cung quy tac khi
mo dia chi cu o so dia chi/checkout: nhieu ung vien ma khong tach duoc bang dau
thi de trong bat chon lai. Xem `tests/61-locations` (vong lap 3321 phuong) va
e2e `14-address-book`.

Ma duoc luu o `user_addresses.province_code/ward_code` va
`shops.pickup_province_code/pickup_ward_code` (chuoi, co the `null`).
`validateAddress` (so dia chi) va `pickupData` trong `shop.controller.js`
(`POST /shops/apply`, `PATCH /shops/me`) nhan them hai ma (chuoi <= 10 ky tu) roi
dua qua `applyAddressCodes`: ma sai hoac phuong khong thuoc tinh -> 400. Khi sua
(PATCH) chi xet ma neu request dong toi tinh/phuong/ma; doi hay xoa ten ma khong
kem ma thi ma cu bi bo (`null`). Xem `tests/62-address-codes`.

Bao phi (`POST /shipping/quote`) va dat hang (`POST /orders`) dua
`shipping_address` qua `normalizeShippingAddress` (`services/shipping/index.js`):
chuoi JSON thi parse; chuoi thuong / khong phai object giu nguyen (phi co dinh nhu
cu); object co `province_code`/`ward_code` thi kiem bang `applyAddressCodes` (sai
-> 400, dat hang chua ghi gi) va luu ten chuan + ma vao `orders.shipping_address`.
Dia chi cu chi co ten giu nguyen, khong them khoa ma. `toParts` tra them
`province_code`, `ward_code` cho provider. Xem `tests/63-order-address-codes`.

GHN adapter (`services/shipping/providers/ghn.js`): GHN keeps two address schemes and every
address of a request says which one it uses. `resolveAddress(addr)` picks the scheme:

| Address | Master data | Result | Sent to GHN (`from_`/`to_`) |
|---|---|---|---|
| New: province -> ward | v3, rows `{ _id, name, extension_names }` | `{ wardId }` | `ward_id_v2`, `is_new_*_address: true` |
| Old: has `district`, no `ward_code` | v2, province -> district -> ward | `{ districtId, wardCode }` | `district_id`, `ward_code` |

- Wards are asked for 200 at a time until a page is empty or brings nothing new (50 pages at most).
- Names are compared with `sameAdminName` on the name and `extension_names`; several hits are told
  apart by `sameAccentedAdminName`, and a name that stays unclear is an error.
- A missing ward or a unit GHN does not know is `AppError` 502 "GHN: ...": the checkout falls back
  to the fixed fee. Master data is cached in memory for 24 hours.
- Checked on the real sandbox on 2026-12-26 with `npm run ghn:smoke` (without a token it prints how
  to get one; it only creates and cancels a test order on the sandbox host unless
  `--allow-production`). 3315 of our 3321 wards are found there; the other 6 are spelled differently
  or appear twice at GHN.

See `tests/64-ghn-adapter`.

### Chon tinh/thanh trong form dia chi

So dia chi (`AddressFormModal`), form nhap tay o Checkout, wizard dang ky shop va trang Shop Profile cua seller dung chung `AdminUnitPicker` (`frontend/src/client/components/address/`): hai combobox ARIA "Province / City" -> "Ward / Commune" lay tu `GET /api/locations/provinces[/:code/wards]` (`useProvinces`/`useWards`, `staleTime: Infinity`). Go de loc khong dau (`foldVietnamese` trong `frontend/src/client/utils/vnText.ts`, helper tieng Viet duy nhat cua frontend), toi da 50 dong; chon bang chuot hoac ↑↓ + Enter; roi o ma chua chon thi tra ve gia tri cu; doi tinh thi xoa phuong. Phai chon tu danh sach (co `province_code`/`ward_code`) moi luu/dat hang duoc; Checkout chi bat buoc khi nhap tay, dia chi da luu duoc ap dung thi gui kem ma cua no (dia chi cu khong ma -> chi gui ten nhu truoc). Rieng Shop Profile cua seller chi bat buoc (va chi gui cac khoa `pickup_*`) khi seller tu chon lai tinh/phuong, de shop cu chua co/ten khong khop van luu duoc mo ta, anh, phi ship. `onChange(v, source)` cua picker phan biet `'user'` voi `'auto'` (tu khop ten cu luc mo form). Form moi khong con o quan/huyen: chi khi nguoi dung chon lai tinh/phuong moi xoa quan cu; noi chi hien dia chi van in quan cu. Dia chi cu chi co ten khi mo form sua: so ten (fold + bo tien to "thanh pho/tinh/phuong/xa/...") voi danh muc, khong khop thi de trong bat chon lai.

## 9. Trung tam thong bao

Moi thong bao ghi qua `notifyUser` (`lib/notify.js`), kem `link` tuy chon: duong
dan noi bo bat dau bang `/` (link ngoai hoac `//...` bi bo qua, luu `null`).

| Su kien | Nguoi nhan | `link` |
|---|---|---|
| Dat don (moi don con) | nguoi mua / seller | `/profile?tab=orders&order=<id>` / `/seller/orders/<id>` |
| Doi trang thai don, quyet dinh tra hang | nguoi mua | `/profile?tab=orders&order=<id>` |
| Nguoi mua huy don | seller | `/seller/orders/<id>` |
| Yeu cau tra hang | seller | `/seller/returns` |
| Return disputed | every admin | none |
| Refund sent | buyer | `/profile?tab=orders&order=<id>` |
| Duyet / tu choi / treo gian hang | chu shop | `/profile?tab=seller` |
| Takedown / khoi phuc san pham | seller | `/seller/products/<id>` |

- `GET /notifications?type=ORDER|PROMO|SYSTEM&page&limit&unreadOnly`: pham vi chi la
  dong cua chinh user (`user_id`). Tab `SYSTEM` gom moi loai khac
  ORDER/PROMO (SHOP, SYSTEM, null). `data.unread = { total, ORDER, PROMO, SYSTEM }`.
- `POST /notifications/mark-read`: `{ ids: [...] }` (id cua nguoi khac khong khop
  pham vi nen bi bo qua) hoac `{ all: true }`.
- Frontend: `NotificationBell` co tab + badge, bam muc thi danh dau da doc va
  `navigate(link)`. `Order.tsx` doc `?order=<id>` de mo chi tiet don roi xoa param.
- Broadcast cua admin (`POST /notifications` khong co `user_id`) tach thanh mot dong
  rieng cho tung user dang hoat dong, nen moi nguoi doc rieng. `notifyUser` khong
  ghi dong `user_id` null. Dong null kieu cu khong danh dau rieng ai duoc (badge ket,
  "Mark all as read" khong het): migration `fan_out_legacy_broadcasts` tach chung ra
  roi xoa. Bang khong co khoa ngoai toi `users` nen seed xoa rieng `notifications`.

### Da xem gan day (recently viewed)

Danh sach id luu o `localStorage` (khoa `recentlyViewed`, toi da 20, moi nhat dau, khong trung) - theo trinh duyet, khong co bang DB. Home hien dai "Recently viewed" (co nut Clear), trang chi tiet hien dai nho (bo san pham hien tai). Du lieu lay qua `GET /products/by-ids?ids=1,2,3` (`getProductsByIds`): toi da 20 id so, sai -> 400; chi san pham buyer thay duoc (`buyerVisibilityWhere`), gia qua `calculateProductPrices`, tra dung thu tu yeu cau, id an/khong ton tai bi bo.

## 10. Chay tren Kubernetes (repo ngx-platform)

Manifest, ArgoCD va cluster k3d nam o repo rieng `ngx-platform`. Phia app chi can:

- **Image prod**: `backend/Dockerfile` (multi-stage, `npm ci --omit=dev`, user `node`, `CMD node server.js`) dung chung cho API, worker (`node jobs/worker.js`), job migrate (`npx prisma migrate deploy`) va job seed. `prisma` nam trong `dependencies` vi job migrate chay bang image prod. `frontend/Dockerfile` build tinh voi `VITE_API_BASE_URL=/api` roi phuc vu bang nginx-unprivileged cong 8080; target `dev` giu cho docker-compose.
- **Probe**: `GET /healthz` (liveness, khong cham DB) va `GET /readyz` (readiness, `SELECT 1`, loi thi 503). Dat ngoai `/api`, truoc metrics va rate limit. `/api/health` van chi cho admin.
- **`TRUST_PROXY=<so hop>`**: sau ingress dat `1` de `req.ip` lay tu `X-Forwarded-For`; khong thi moi client chung IP proxy va chung han muc rate limit.
- Frontend goi API cung origin (`/api`, `/socket.io`), ingress chia duong.
- **Pipeline** (`.github/workflows/devsecops.yml`): gitleaks (ca lich su git) · semgrep (ERROR) · trivy fs (chan CRITICAL co ban va) · hadolint + trivy config · test (`ci.yml` goi qua `workflow_call`) → build image → trivy image → SBOM CycloneDX. Tren `main`: push `ghcr.io/nguyenxduc/electric-ecommerce-{api,web}:<sha7>`, ky cosign keyless theo digest, attest SBOM. Repo nay khong co quyen ghi vao ngx-platform: ben do tu keo, verify chu ky roi moi bump tag.
- **`GET /metrics`** (prom-client): histogram `http_request_duration_seconds{method,route,status}` + metric mac dinh cua Node; nhan route lay tu khoa da gioi han cua metrics.middleware (<= 201). Ngoai /api, ingress khong dinh tuyen toi.
- **Image runtime**: api khong co npm/yarn (chi `node ...`), web la nginx cua Alpine chay uid 101, moi duong ghi o `/tmp`.

### Without Kubernetes: one Azure VM

`deploy/azure/` runs the same signed images with Docker Compose behind Caddy (HTTPS, same-origin routes).
`deploy.sh` checks the build provenance first; `release.sh` backs up, migrates and restarts. See
`deploy/azure/README.md`.
