import "dotenv/config";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/db.js";
import { getProductRichContent } from "./productContent.js";
import {
  CATEGORY_IMAGE_URLS,
  SEED_PRODUCT_IMAGES,
} from "./productImages.js";
import {
  PRODUCTS_CATALOG,
  resolveCatalogProduct,
} from "./productsCatalog.js";
import { platformFee } from "../services/finance.service.js";
import { seedPlatformVoucherUses } from "./platformVouchers.js";
import { listProvinces, listWards } from "../services/location.service.js";
import {
  EXTRA_SELLERS,
  EXTRA_SHOPS,
  EXTRA_SHOP_COUPONS,
  buildMarketplaceProducts,
  filterValueFor,
} from "./marketplaceCatalog.js";

const SEED_COMMISSION_RATE = Number(process.env.PLATFORM_COMMISSION_RATE || "0.05");

async function clearDatabase() {
  // Bang moi tham chieu users/coupons: xoa truoc
  await prisma.couponClaim.deleteMany();
  // notifications khong co khoa ngoai toi users: xoa user khong keo theo, phai xoa rieng
  await prisma.notification.deleteMany();
  await prisma.userAddress.deleteMany();
  // Hanh vi va diem cham AI cu tro toi tai khoan, san pham, cuoc chat sap bi xoa: giu lai
  // thi trang admin hien dong "#null" va phieu chuyen doi tinh ca khach khong con ton tai.
  await prisma.userBehavior.deleteMany();
  await prisma.userBehaviorDaily.deleteMany();
  await prisma.aiFeedback.deleteMany();
  await prisma.aiMessage.deleteMany();
  await prisma.aiChat.deleteMany();
  await prisma.message.deleteMany();
  await prisma.chat.deleteMany();
  await prisma.refund.deleteMany();
  await prisma.payout.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.productFilterValue.deleteMany();
  await prisma.filterOption.deleteMany();
  await prisma.filterKey.deleteMany();
  await prisma.productEmbedding.deleteMany();
  await prisma.productColor.deleteMany();
  await prisma.returnRequest.deleteMany();
  await prisma.shipmentEvent.deleteMany();
  await prisma.shipment.deleteMany();
  await prisma.codSettlement.deleteMany();
  await prisma.invoice.deleteMany();
  await prisma.taxWithholding.deleteMany();
  await prisma.fraudFlag.deleteMany();
  await prisma.otpCode.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.orderGroup.deleteMany();
  await prisma.cartItem.deleteMany();
  await prisma.productVariant.deleteMany();
  await prisma.cart.deleteMany();
  await prisma.review.deleteMany();
  await prisma.wishlist.deleteMany();
  await prisma.product.deleteMany();
  await prisma.shopVerification.deleteMany();
  await prisma.shop.deleteMany();
  await prisma.subCategory.deleteMany();
  await prisma.category.deleteMany();
  await prisma.coupon.deleteMany();
  await prisma.loyaltyPointTransaction.deleteMany();
  await prisma.user.deleteMany();
  await prisma.setting.deleteMany();
}

function enrichProduct(product) {
  const img = SEED_PRODUCT_IMAGES[product.name] || product.img;
  const rich = getProductRichContent(product.name, img);
  return {
    ...product,
    description: rich.description,
    specs_detail: rich.specs_detail ?? product.specs_detail,
    img,
  };
}

const REVIEW_COMMENTS = [
  "Excellent product, exactly as described. Fast delivery and careful packaging.",
  "Quality exceeded expectations after a week of use. Will buy again for family.",
  "Fair price for the market. Support team was helpful over chat.",
  "Brand-new sealed unit, great battery life, beautiful camera. Highly recommend!",
  "Sound and display match what I saw in online reviews. Five stars.",
  "Solid for the price, arrived on time. Hope the store keeps deals like this.",
  "Minor nitpick on included accessories, but the main product is great.",
  "Amazing quality, exactly as described. Would buy again.",
  "Great battery, sharp screen, smooth gaming. Very happy.",
  "Best noise canceling I have tried — perfect for flights.",
  "4K video editing is smooth; fans get loud under full load but acceptable.",
  "Console runs games smoothly; SSD loads are impressively fast.",
  "Accurate health tracking, comfortable to wear all day.",
  "Great for notes and drawing; S Pen is responsive. Ideal for online classes.",
  "Sharp photos and stable video — worth it for content creators.",
  "A bit heavy in the bag, but premium build worthy of a flagship.",
  "Color looks better in person; the Titanium finish is stunning.",
  "Clear return policy and helpful support — confident purchase.",
  "Works great for office work and Zoom calls — mic and webcam are fine.",
  "Setup was easy and performance has been flawless so far.",
];

async function seedUsers() {
  // A public deployment must set both: the default is printed in the README.
  const password = await bcrypt.hash(process.env.SEED_PASSWORD || "password123", 10);
  const adminPassword = await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD || "password123", 10);

  const users = [
    {
      name: "Admin User",
      email: "admin@example.com",
      password_digest: adminPassword,
      role: "admin",
      email_verified: true,
    },
    {
      name: "John Doe",
      email: "john@example.com",
      password_digest: password,
      role: "user",
      phone: "0123456789",
      address: "123 Sample Street, HCMC",
      email_verified: true,
    },
    {
      name: "Jane Smith",
      email: "jane@example.com",
      password_digest: password,
      role: "user",
      phone: "0987654321",
      address: "456 Main Avenue, Hanoi",
      email_verified: true,
    },
    {
      name: "Bob Johnson",
      email: "bob@example.com",
      password_digest: password,
      role: "user",
      phone: "0111222333",
      address: "789 Park Road, Da Nang",
      email_verified: true,
    },
    {
      name: "Alice Williams",
      email: "alice@example.com",
      password_digest: password,
      role: "user",
      phone: "0444555666",
      address: "321 Ocean Drive, Nha Trang",
      email_verified: true,
      // Hang Silver, du diem de demo doi diem lay voucher (toi thieu 100 diem)
      loyalty_points: 620,
      segment: "SILVER",
    },
    {
      name: "Charlie Brown",
      email: "charlie@example.com",
      password_digest: password,
      role: "user",
      phone: "0777888999",
      address: "654 Mountain View, Da Lat",
      email_verified: true,
    },
    {
      name: "Diana Prince",
      email: "diana@example.com",
      password_digest: password,
      role: "user",
      phone: "0333444555",
      address: "987 Forest Lane, Can Tho",
      email_verified: true,
    },
    {
      name: "Edward Norton",
      email: "edward@example.com",
      password_digest: password,
      role: "user",
      phone: "0666777888",
      address: "147 River Street, Hue",
      email_verified: true,
    },
    {
      name: "Tech World Seller",
      email: "seller1@example.com",
      password_digest: password,
      role: "seller",
      phone: "0901112223",
      address: "12 Nguyen Hue, HCMC",
      email_verified: true,
    },
    {
      name: "Gadget Hub Seller",
      email: "seller2@example.com",
      password_digest: password,
      role: "seller",
      phone: "0904445556",
      address: "34 Trang Tien, Hanoi",
      email_verified: true,
    },
    {
      name: "Pending Seller",
      email: "seller3@example.com",
      password_digest: password,
      role: "user",
      phone: "0907778889",
      address: "56 Bach Dang, Da Nang",
      email_verified: true,
    },
    // Nguoi ban cua 8 shop catalog lon (seed/marketplaceCatalog.js)
    ...EXTRA_SELLERS.map((s) => ({
      ...s,
      password_digest: password,
      role: "seller",
      email_verified: true,
    })),
  ];

  const createdUsers = [];
  for (let i = 0; i < users.length; i++) {
    // Tai khoan demo coi nhu da dang ky 90 ngay: tai khoan moi < 24h bi cong diem
    // gian lan khi dat COD gia tri cao, du lieu vua seed se bi chan nhu tai khoan ao.
    const created = await prisma.user.create({
      data: { ...users[i], created_at: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000) },
    });
    createdUsers.push(created);
    if (created.loyalty_points > 0) {
      await prisma.loyaltyPointTransaction.create({
        data: {
          user_id: created.id,
          points: created.loyalty_points,
          type: "ADJUST",
          description: "Opening balance (demo data)",
        },
      });
    }
  }

  return {
    admin: createdUsers[0],
    users: createdUsers,
    sellers: createdUsers.filter((u) => u.role === "seller"),
    pendingSeller: createdUsers.find((u) => u.email === "seller3@example.com"),
  };
}

// Dia chi lay hang chuan (co ma tinh/phuong) lay tu danh muc vn-admin-units.json
// qua location.service, khong go tay ten. Thieu trong danh muc -> dung seed ngay.
function pickupFromCatalogue(provinceCode, wardName, street) {
  const province = listProvinces().find((p) => p.code === provinceCode);
  const ward = (listWards(provinceCode) ?? []).find((w) => w.name === wardName);
  if (!province || !ward) {
    throw new Error(
      `Seed: khong tim thay ${wardName} / tinh ${provinceCode} trong danh muc dia gioi`,
    );
  }
  return {
    pickup_province: province.name,
    pickup_ward: ward.name,
    pickup_address: street,
    pickup_province_code: province.code,
    pickup_ward_code: ward.code,
  };
}

async function seedShops({ sellers, pendingSeller }) {
  const [seller1, seller2] = sellers;

  const techWorld = await prisma.shop.create({
    data: {
      owner_id: seller1.id,
      name: "Tech World",
      slug: "tech-world",
      description:
        "Authorized retailer of flagship smartphones, laptops and tablets.",
      status: "active",
      contact_email: seller1.email,
      contact_phone: seller1.phone,
      address: seller1.address,
      // Diem lay hang khop dia chi shop dang hien thi (12 Nguyen Hue, HCMC)
      ...pickupFromCatalogue("79", "Phường Sài Gòn", "12 Nguyễn Huệ"),
      approved_at: new Date(),
    },
  });

  const gadgetHub = await prisma.shop.create({
    data: {
      owner_id: seller2.id,
      name: "Gadget Hub",
      slug: "gadget-hub",
      description:
        "Audio gear, wearables, cameras and gaming accessories at great prices.",
      status: "active",
      contact_email: seller2.email,
      contact_phone: seller2.phone,
      address: seller2.address,
      // Diem lay hang khop dia chi shop dang hien thi (34 Trang Tien, Hanoi)
      ...pickupFromCatalogue("01", "Phường Hoàn Kiếm", "34 Tràng Tiền"),
      // Demo: this shop sets its own shipping policy (cheaper than platform default)
      shipping_fee_override: 4.99,
      free_shipping_threshold_override: 150,
      approved_at: new Date(),
    },
  });

  // A pending application so the admin approval queue has something to review.
  const pendingShop = await prisma.shop.create({
    data: {
      owner_id: pendingSeller.id,
      name: "New Corner Store",
      slug: "new-corner-store",
      description: "Aspiring electronics reseller awaiting approval.",
      status: "pending",
      contact_email: pendingSeller.email,
      contact_phone: pendingSeller.phone,
      address: pendingSeller.address,
    },
  });

  // 8 shop catalog lon, moi shop mot nguoi ban rieng (seller4..seller11)
  const extraShops = {};
  for (const def of EXTRA_SHOPS) {
    const owner = sellers.find((u) => u.email === def.owner);
    const [provinceCode, ward, street] = def.pickup;
    extraShops[def.slug] = await prisma.shop.create({
      data: {
        owner_id: owner.id,
        name: def.name,
        slug: def.slug,
        description: def.description,
        status: "active",
        contact_email: owner.email,
        contact_phone: owner.phone,
        address: owner.address,
        ...pickupFromCatalogue(provinceCode, ward, street),
        ...(def.shipping_fee_override != null && {
          shipping_fee_override: def.shipping_fee_override,
          free_shipping_threshold_override: def.free_shipping_threshold_override,
        }),
        approved_at: new Date(),
      },
    });
  }

  return {
    techWorld,
    gadgetHub,
    pendingShop,
    extraShops,
    shops: [techWorld, gadgetHub, ...Object.values(extraShops)],
  };
}

async function seedCategories() {
  const categories = [
    {
      name: "Smartphones",
      slug: "smartphones",
      image_url: CATEGORY_IMAGE_URLS.smartphones,
      description: "Latest smartphones and mobile devices",
    },
    {
      name: "Laptops",
      slug: "laptops",
      image_url: CATEGORY_IMAGE_URLS.laptops,
      description: "Laptops and ultrabooks for work and gaming",
    },
    {
      name: "Tablets",
      slug: "tablets",
      image_url: CATEGORY_IMAGE_URLS.tablets,
      description: "Tablets and iPads for productivity",
    },
    {
      name: "Headphones",
      slug: "headphones",
      image_url: CATEGORY_IMAGE_URLS.headphones,
      description: "Wireless and wired headphones",
    },
    {
      name: "Smartwatches",
      slug: "smartwatches",
      image_url: CATEGORY_IMAGE_URLS.smartwatches,
      description: "Smartwatches and fitness trackers",
    },
    {
      name: "Cameras",
      slug: "cameras",
      image_url: CATEGORY_IMAGE_URLS.cameras,
      description: "Digital cameras and accessories",
    },
    {
      name: "Gaming",
      slug: "gaming",
      image_url: CATEGORY_IMAGE_URLS.gaming,
      description: "Gaming consoles and accessories",
    },
    {
      name: "Accessories",
      slug: "accessories",
      image_url: CATEGORY_IMAGE_URLS.accessories,
      description: "Phone cases, chargers, and more",
    },
  ];

  const createdCategories = await Promise.all(
    categories.map((cat) => prisma.category.create({ data: cat }))
  );

  return createdCategories;
}

async function seedSubCategories(categories) {
  const subCategories = [
    {
      name: "Android",
      image_url: SEED_PRODUCT_IMAGES["Galaxy S24 Ultra"][0],
      description: "Android smartphones",
      category_id: categories[0].id,
    },
    {
      name: "iOS",
      image_url: SEED_PRODUCT_IMAGES["iPhone 15 Pro Max"][0],
      description: "Apple iPhones",
      category_id: categories[0].id,
    },
    {
      name: "Ultrabook",
      image_url: SEED_PRODUCT_IMAGES["Dell XPS 15"][0],
      description: "Thin and light laptops",
      category_id: categories[1].id,
    },
    {
      name: "Gaming Laptop",
      image_url:
        "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/6572/6572156_sd.jpg",
      description: "High-performance gaming laptops",
      category_id: categories[1].id,
    },
    {
      name: "iPad",
      image_url:
        "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/6447/6447382_sd.jpg",
      description: "Apple iPads",
      category_id: categories[2].id,
    },
    {
      name: "Android Tablet",
      image_url: SEED_PRODUCT_IMAGES["Samsung Galaxy Tab S9"][0],
      description: "Android tablets",
      category_id: categories[2].id,
    },
    {
      name: "Wireless",
      image_url:
        "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/6505/6505727_sd.jpg",
      description: "Wireless headphones",
      category_id: categories[3].id,
    },
    {
      name: "Wired",
      image_url:
        "https://pisces.bbystatic.com/image2/BestBuy_US/images/products/6585/6585614_sd.jpg",
      description: "Wired headphones",
      category_id: categories[3].id,
    },
  ];

  const createdSubCategories = await Promise.all(
    subCategories.map((sub) => prisma.subCategory.create({ data: sub }))
  );

  return createdSubCategories;
}

async function seedFilterKeys() {
  const filterKeys = [
    {
      key: "brand",
      label: "Brand",
      description: "Product brand",
      data_type: "string",
      order: 1,
    },
    {
      key: "ram",
      label: "RAM",
      description: "Memory size",
      data_type: "string",
      order: 2,
    },
    {
      key: "processor",
      label: "Processor",
      description: "CPU model",
      data_type: "string",
      order: 3,
    },
    {
      key: "screen_size",
      label: "Screen Size",
      description: "Display size",
      data_type: "string",
      order: 4,
    },
    {
      key: "gpu_brand",
      label: "GPU Brand",
      description: "Graphics card brand",
      data_type: "string",
      order: 5,
    },
    {
      key: "storage",
      label: "Storage",
      description: "Storage capacity",
      data_type: "string",
      order: 6,
    },
    {
      key: "price_range",
      label: "Price Range",
      description: "Price range filter",
      data_type: "range",
      order: 7,
    },
    {
      key: "discount",
      label: "Discount",
      description: "Discount percentage",
      data_type: "range",
      order: 8,
    },
  ];

  const createdFilterKeys = await Promise.all(
    filterKeys.map((key) => prisma.filterKey.create({ data: key }))
  );

  return createdFilterKeys;
}

async function seedFilterOptions(filterKeys, categories) {
  // Map filter keys by key name for quick lookup
  const filterKeyMap = filterKeys.reduce((map, key) => {
    map[key.key] = key;
    return map;
  }, {});

  const filterOptions = [
    // Brand options
    {
      filter_key_id: filterKeyMap.brand.id,
      value: "Apple",
      display_value: "Apple",
      order: 1,
    },
    {
      filter_key_id: filterKeyMap.brand.id,
      value: "Samsung",
      display_value: "Samsung",
      order: 2,
    },
    {
      filter_key_id: filterKeyMap.brand.id,
      value: "ASUS",
      display_value: "ASUS",
      order: 3,
    },
    {
      filter_key_id: filterKeyMap.brand.id,
      value: "Sony",
      display_value: "Sony",
      order: 4,
    },
    {
      filter_key_id: filterKeyMap.brand.id,
      value: "Canon",
      display_value: "Canon",
      order: 5,
    },
    {
      filter_key_id: filterKeyMap.brand.id,
      value: "Microsoft",
      display_value: "Microsoft",
      order: 6,
    },
    {
      filter_key_id: filterKeyMap.brand.id,
      value: "Dell",
      display_value: "Dell",
      order: 7,
    },

    // RAM options
    {
      filter_key_id: filterKeyMap.ram.id,
      value: "8GB",
      display_value: "8GB",
      order: 1,
    },
    {
      filter_key_id: filterKeyMap.ram.id,
      value: "12GB",
      display_value: "12GB",
      order: 2,
    },
    {
      filter_key_id: filterKeyMap.ram.id,
      value: "16GB",
      display_value: "16GB",
      order: 3,
    },
    {
      filter_key_id: filterKeyMap.ram.id,
      value: "32GB",
      display_value: "32GB",
      order: 4,
    },

    // Processor options
    {
      filter_key_id: filterKeyMap.processor.id,
      value: "A17 Pro",
      display_value: "A17 Pro",
      order: 1,
    },
    {
      filter_key_id: filterKeyMap.processor.id,
      value: "M3 Max",
      display_value: "M3 Max",
      order: 2,
    },
    {
      filter_key_id: filterKeyMap.processor.id,
      value: "M2",
      display_value: "M2",
      order: 3,
    },
    {
      filter_key_id: filterKeyMap.processor.id,
      value: "Snapdragon 8 Gen 3",
      display_value: "Snapdragon 8 Gen 3",
      order: 4,
    },
    {
      filter_key_id: filterKeyMap.processor.id,
      value: "Snapdragon 8 Gen 2",
      display_value: "Snapdragon 8 Gen 2",
      order: 5,
    },
    {
      filter_key_id: filterKeyMap.processor.id,
      value: "Intel i7-13700H",
      display_value: "Intel i7-13700H",
      order: 6,
    },

    // Screen size options
    {
      filter_key_id: filterKeyMap.screen_size.id,
      value: "6.7",
      display_value: "6.7 inch",
      query_value: "6.7",
      order: 1,
    },
    {
      filter_key_id: filterKeyMap.screen_size.id,
      value: "6.8",
      display_value: "6.8 inch",
      query_value: "6.8",
      order: 2,
    },
    {
      filter_key_id: filterKeyMap.screen_size.id,
      value: "11",
      display_value: "11 inch",
      query_value: "11",
      order: 3,
    },
    {
      filter_key_id: filterKeyMap.screen_size.id,
      value: "12.9",
      display_value: "12.9 inch",
      query_value: "12.9",
      order: 4,
    },
    {
      filter_key_id: filterKeyMap.screen_size.id,
      value: "16",
      display_value: "16 inch",
      query_value: "16",
      order: 5,
    },
    {
      filter_key_id: filterKeyMap.screen_size.id,
      value: "16.2",
      display_value: "16.2 inch",
      query_value: "16.2",
      order: 6,
    },

    // GPU Brand options
    {
      filter_key_id: filterKeyMap.gpu_brand.id,
      value: "Apple",
      display_value: "Apple",
      order: 1,
    },
    {
      filter_key_id: filterKeyMap.gpu_brand.id,
      value: "NVIDIA",
      display_value: "NVIDIA",
      order: 2,
    },
    {
      filter_key_id: filterKeyMap.gpu_brand.id,
      value: "AMD",
      display_value: "AMD",
      order: 3,
    },

    // Storage options
    {
      filter_key_id: filterKeyMap.storage.id,
      value: "128GB",
      display_value: "128GB",
      order: 1,
    },
    {
      filter_key_id: filterKeyMap.storage.id,
      value: "256GB",
      display_value: "256GB",
      order: 2,
    },
    {
      filter_key_id: filterKeyMap.storage.id,
      value: "512GB",
      display_value: "512GB SSD",
      query_value: "512GB",
      order: 3,
    },
    {
      filter_key_id: filterKeyMap.storage.id,
      value: "1TB",
      display_value: "1TB SSD",
      query_value: "1TB",
      order: 4,
    },
    {
      filter_key_id: filterKeyMap.storage.id,
      value: "825GB",
      display_value: "825GB SSD",
      query_value: "825GB",
      order: 5,
    },

    // Price range options (category specific)
    {
      filter_key_id: filterKeyMap.price_range.id,
      value: "0-500",
      display_value: "Under ₫12.500.000",
      query_value: "<500",
      category_id: categories[0].id, // Smartphones
      order: 1,
    },
    {
      filter_key_id: filterKeyMap.price_range.id,
      value: "500-1000",
      display_value: "₫12.500.000 - ₫25.000.000",
      query_value: "500-1000",
      category_id: categories[0].id,
      order: 2,
    },
    {
      filter_key_id: filterKeyMap.price_range.id,
      value: "1000-2000",
      display_value: "₫25.000.000 - ₫50.000.000",
      query_value: "1000-2000",
      category_id: categories[1].id, // Laptops
      order: 1,
    },

    // Discount options
    {
      filter_key_id: filterKeyMap.discount.id,
      value: "10",
      display_value: "10% or more",
      query_value: ">=10",
      order: 1,
    },
    {
      filter_key_id: filterKeyMap.discount.id,
      value: "20",
      display_value: "20% or more",
      query_value: ">=20",
      order: 2,
    },
    {
      filter_key_id: filterKeyMap.discount.id,
      value: "30",
      display_value: "30% or more",
      query_value: ">=30",
      order: 3,
    },
  ];

  const createdFilterOptions = await Promise.all(
    filterOptions.map((option) => prisma.filterOption.create({ data: option }))
  );

  return createdFilterOptions;
}

// Bien the SKU cho vai dien thoai (tong quantity = product.quantity).
// Co y khong gan cho Galaxy S24 Ultra: test dung san pham ton kho cao nhat
// cua Tech World va khong gui variant_id.
// attributes la key -> value tu do; trang san pham sinh moi key mot hang lua chon
// (VariantPicker). Tong quantity cac bien the = quantity san pham trong catalog.
const SEED_VARIANTS = {
  // 3 lua chon doc lap: mau (product_colors) + RAM + SSD. Co y bo trong vai to hop
  // (vd 18GB/2TB) de demo thong bao "This combination is not available".
  "MacBook Pro 16": [
    { sku: "MBP16-18-512", name: "18GB / 512GB", attributes: { RAM: "18GB", SSD: "512GB" }, price_delta: -600, quantity: 5 },
    { sku: "MBP16-36-1TB", name: "36GB / 1TB", attributes: { RAM: "36GB", SSD: "1TB" }, price_delta: 0, quantity: 8 },
    { sku: "MBP16-36-2TB", name: "36GB / 2TB", attributes: { RAM: "36GB", SSD: "2TB" }, price_delta: 400, quantity: 4 },
    { sku: "MBP16-48-1TB", name: "48GB / 1TB", attributes: { RAM: "48GB", SSD: "1TB" }, price_delta: 400, quantity: 5 },
    { sku: "MBP16-48-2TB", name: "48GB / 2TB", attributes: { RAM: "48GB", SSD: "2TB" }, price_delta: 800, quantity: 3 },
  ],
  "Google Pixel 8 Pro": [
    { sku: "PIXEL8P-128", name: "128GB", attributes: { storage: "128GB" }, price_delta: 0, quantity: 12 },
    { sku: "PIXEL8P-256", name: "256GB", attributes: { storage: "256GB" }, price_delta: 100, quantity: 12 },
    { sku: "PIXEL8P-512", name: "512GB", attributes: { storage: "512GB" }, price_delta: 250, quantity: 8 },
  ],
  "Xiaomi 14": [
    { sku: "XIAOMI14-256", name: "256GB", attributes: { storage: "256GB" }, price_delta: 0, quantity: 20 },
    { sku: "XIAOMI14-512", name: "512GB", attributes: { storage: "512GB" }, price_delta: 80, quantity: 14 },
    { sku: "XIAOMI14-1TB", name: "1TB", attributes: { storage: "1TB" }, price_delta: 180, quantity: 6 },
  ],
};

async function seedProducts(categories, subCategories, shops) {
  const products = PRODUCTS_CATALOG.map((entry) =>
    resolveCatalogProduct(entry, categories, subCategories)
  );

  // Tech World sells smartphones/laptops/tablets; Gadget Hub sells the rest.
  const techWorldCategoryIds = new Set(
    categories
      .filter((c) => ["smartphones", "laptops", "tablets"].includes(c.slug))
      .map((c) => c.id.toString())
  );

  const createdProducts = [];
  // Flash sale demo: 4 san pham (khong bien the) dang chay, bat dau 1 gio truoc, het sau 6/12/24/48 gio
  // (seed tu toi hom truoc thi sang hom sau trang chu van con flash sale)
  const FLASH_END_HOURS = [6, 12, 24, 48];
  let flashCount = 0;
  for (const [index, product] of products.entries()) {
    const data = enrichProduct(product);
    const flash =
      index % 3 === 1 && !SEED_VARIANTS[data.name] && flashCount < FLASH_END_HOURS.length
        ? {
            flash_discount: Math.round(Number(data.price) * 0.3 * 100) / 100,
            flash_starts_at: new Date(Date.now() - 3600 * 1000),
            flash_ends_at: new Date(Date.now() + FLASH_END_HOURS[flashCount++] * 3600 * 1000),
          }
        : {};
    const shop = techWorldCategoryIds.has(data.category_id.toString())
      ? shops.techWorld
      : shops.gadgetHub;
    const created = await prisma.product.create({
      data: {
        name: data.name,
        price: data.price,
        discount: data.discount,
        ...flash,
        quantity: data.quantity,
        sold: data.sold,
        rating: data.rating,
        img: data.img,
        specs: data.specs,
        specs_detail: data.specs_detail,
        color: data.color,
        description: data.description,
        shop_id: shop.id,
        category_id: data.category_id,
        sub_category_id: data.sub_category_id,
        product_colors: {
          create: parseColorsWithQuantities(data.color, data.quantity),
        },
        ...(SEED_VARIANTS[data.name] && {
          variants: { create: SEED_VARIANTS[data.name] },
        }),
      },
    });
    createdProducts.push(created);
  }

  // Catalog lon: ~250 mau may lay tu seed/data/catalog.json, chia cho 10 shop
  const shopBySlug = {
    "tech-world": shops.techWorld,
    "gadget-hub": shops.gadgetHub,
    ...shops.extraShops,
  };
  for (const data of buildMarketplaceProducts(categories, subCategories)) {
    const { shopSlug, variants, ...fields } = data;
    const created = await prisma.product.create({
      data: {
        ...fields,
        shop_id: shopBySlug[shopSlug].id,
        product_colors: {
          create: parseColorsWithQuantities(fields.color, fields.quantity),
        },
        ...(variants && { variants: { create: variants } }),
      },
    });
    created.isMarketplace = true;
    createdProducts.push(created);
  }

  return createdProducts;
}


// Helper function to parse colors and distribute quantities
function parseColorsWithQuantities(colorJson, totalQuantity) {
  try {
    const colors = JSON.parse(colorJson);
    if (!Array.isArray(colors) || colors.length === 0) {
      return [];
    }

    // Distribute total quantity evenly among colors
    const perColorQuantity = Math.floor(totalQuantity / colors.length);
    const remainder = totalQuantity % colors.length;

    return colors.map((color, index) => ({
      name: color.name || "",
      code: color.code || "",
      quantity: perColorQuantity + (index < remainder ? 1 : 0),
    }));
  } catch (error) {
    console.error("Error parsing colors:", error);
    return [];
  }
}

async function seedProductColors(products) {
  // Product colors are already created in seedProducts function
  // This function is kept for backward compatibility
  return [];
}

async function seedProductFilterValues(products, filterOptions, filterKeys) {
  // Create a map for easy lookup
  const optionMap = {};
  filterOptions.forEach((option) => {
    if (!optionMap[option.filter_key_id]) {
      optionMap[option.filter_key_id] = {};
    }
    optionMap[option.filter_key_id][option.value] = option;
  });

  const keyMap = filterKeys.reduce((map, key) => {
    map[key.key] = key;
    return map;
  }, {});

  const productFilterValues = [];

  for (const product of products) {
    try {
      const specs = Array.isArray(product.specs) ? product.specs : [];

      // Extract brand from specs
      const brandSpec = specs.find(
        (spec) => spec.label?.toLowerCase() === "brand"
      );
      if (
        brandSpec &&
        brandSpec.value &&
        keyMap.brand &&
        optionMap[keyMap.brand.id]?.[brandSpec.value]
      ) {
        productFilterValues.push({
          product_id: product.id,
          filter_key_id: keyMap.brand.id,
          option_id: optionMap[keyMap.brand.id][brandSpec.value].id,
        });
      }

      // Extract RAM from specs
      const ramSpec = specs.find((spec) => spec.label?.toLowerCase() === "ram");
      if (
        ramSpec &&
        ramSpec.value &&
        keyMap.ram &&
        optionMap[keyMap.ram.id]?.[ramSpec.value]
      ) {
        productFilterValues.push({
          product_id: product.id,
          filter_key_id: keyMap.ram.id,
          option_id: optionMap[keyMap.ram.id][ramSpec.value].id,
        });
      }

      // Extract processor from specs
      const processorSpec = specs.find(
        (spec) => spec.label?.toLowerCase() === "processor"
      );
      if (
        processorSpec &&
        processorSpec.value &&
        keyMap.processor &&
        optionMap[keyMap.processor.id]?.[processorSpec.value]
      ) {
        productFilterValues.push({
          product_id: product.id,
          filter_key_id: keyMap.processor.id,
          option_id: optionMap[keyMap.processor.id][processorSpec.value].id,
        });
      }

      // Extract GPU brand from specs
      const gpuSpec = specs.find(
        (spec) => spec.label?.toLowerCase() === "gpu brand"
      );
      if (
        gpuSpec &&
        gpuSpec.value &&
        keyMap.gpu_brand &&
        optionMap[keyMap.gpu_brand.id]?.[gpuSpec.value]
      ) {
        productFilterValues.push({
          product_id: product.id,
          filter_key_id: keyMap.gpu_brand.id,
          option_id: optionMap[keyMap.gpu_brand.id][gpuSpec.value].id,
        });
      }

      // Extract storage from specs
      const storageSpec = specs.find(
        (spec) => spec.label?.toLowerCase() === "storage"
      );
      if (storageSpec && storageSpec.value) {
        // Try to match storage value with options
        const storageValue = String(storageSpec.value)
          .replace(" SSD", "")
          .replace("GB", "")
          .trim();
        if (keyMap.storage && optionMap[keyMap.storage.id]?.[storageValue]) {
          productFilterValues.push({
            product_id: product.id,
            filter_key_id: keyMap.storage.id,
            option_id: optionMap[keyMap.storage.id][storageValue].id,
          });
        }
      }

      // Add discount filter if applicable
      if (product.discount > 0 && keyMap.discount) {
        const discountPercent = Math.round(
          (product.discount / product.price) * 100
        );
        if (discountPercent >= 30 && optionMap[keyMap.discount.id]?.["30"]) {
          productFilterValues.push({
            product_id: product.id,
            filter_key_id: keyMap.discount.id,
            option_id: optionMap[keyMap.discount.id]["30"].id,
          });
        } else if (
          discountPercent >= 20 &&
          optionMap[keyMap.discount.id]?.["20"]
        ) {
          productFilterValues.push({
            product_id: product.id,
            filter_key_id: keyMap.discount.id,
            option_id: optionMap[keyMap.discount.id]["20"].id,
          });
        } else if (
          discountPercent >= 10 &&
          optionMap[keyMap.discount.id]?.["10"]
        ) {
          productFilterValues.push({
            product_id: product.id,
            filter_key_id: keyMap.discount.id,
            option_id: optionMap[keyMap.discount.id]["10"].id,
          });
        }
      }
    } catch (error) {
      console.error(
        `Error creating filter values for product ${product.id}:`,
        error
      );
    }
  }

  // San pham catalog lon co nhieu hang/chip/RAM moi: tao option con thieu roi gan.
  const DYNAMIC_KEYS = {
    brand: "brand",
    ram: "ram",
    processor: "processor",
    storage: "storage",
    "screen size": "screen_size",
    "gpu brand": "gpu_brand",
  };
  const already = new Set(
    productFilterValues.map((v) => `${v.product_id}:${v.filter_key_id}`),
  );
  // Option moi gan theo danh muc (API /filters tra option cua danh muc + option chung)
  const scoped = {};
  for (const product of products.filter((p) => p.isMarketplace)) {
    for (const spec of Array.isArray(product.specs) ? product.specs : []) {
      const key = keyMap[DYNAMIC_KEYS[spec.label?.toLowerCase()]];
      const value = filterValueFor(spec.label, spec.value);
      if (!key || !value || already.has(`${product.id}:${key.id}`)) continue;
      const scopeKey = `${key.id}|${product.category_id}|${value}`;
      let option = optionMap[key.id]?.[value] ?? scoped[scopeKey];
      if (!option) {
        option = await prisma.filterOption.create({
          data: {
            filter_key_id: key.id,
            value,
            display_value: key.key === "screen_size" ? `${value} inch` : value,
            category_id: product.category_id,
            order: 100,
          },
        });
        scoped[scopeKey] = option;
      }
      already.add(`${product.id}:${key.id}`);
      productFilterValues.push({
        product_id: product.id,
        filter_key_id: key.id,
        option_id: option.id,
      });
    }
  }

  if (productFilterValues.length > 0) {
    await prisma.productFilterValue.createMany({
      data: productFilterValues,
      skipDuplicates: true,
    });
  }

  return productFilterValues;
}

async function seedCoupons(shops) {
  const coupons = [
    {
      code: "TECHWORLD10",
      description: "Shop voucher: 10% off all Tech World items",
      discount_type: "percent",
      discount_value: 10,
      min_order: 50,
      usage_limit: 100,
      used_count: 0,
      shop_id: shops.techWorld.id,
      expires_at: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
    },
    {
      code: "GADGET5",
      description: "Shop voucher: ₫125.000 off at Gadget Hub",
      discount_type: "fixed",
      discount_value: 5,
      min_order: 30,
      usage_limit: 100,
      used_count: 0,
      shop_id: shops.gadgetHub.id,
      expires_at: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
    },
    {
      code: "WELCOME10",
      description: "10% off for new users",
      discount_type: "percent",
      discount_value: 10,
      min_order: 100,
      usage_limit: 100,
      per_user_limit: 1,
      used_count: 5,
      expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    },
    {
      code: "FLAT50",
      description: "Flat ₫1.250.000 off",
      discount_type: "fixed",
      discount_value: 50,
      min_order: 300,
      usage_limit: 50,
      per_user_limit: 1,
      used_count: 10,
      expires_at: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
    },
    {
      code: "SUMMER20",
      description: "20% off summer sale",
      discount_type: "percent",
      discount_value: 20,
      min_order: 200,
      usage_limit: 200,
      used_count: 25,
      expires_at: new Date(Date.now() + 45 * 24 * 60 * 60 * 1000),
    },
    {
      code: "NEW100",
      description: "₫2.500.000 off orders over ₫25.000.000",
      discount_type: "fixed",
      discount_value: 100,
      min_order: 1000,
      usage_limit: 30,
      used_count: 3,
      expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
    },
    {
      code: "STUDENT15",
      description: "15% student discount",
      discount_type: "percent",
      discount_value: 15,
      min_order: 150,
      usage_limit: 500,
      used_count: 50,
      expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    },
    {
      code: "VIP25",
      description: "25% off orders from ₫12.500.000",
      discount_type: "percent",
      discount_value: 25,
      min_order: 500,
      usage_limit: 100,
      used_count: 15,
      expires_at: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000),
    },
    {
      code: "FLASH30",
      description: "30% flash sale",
      discount_type: "percent",
      discount_value: 30,
      min_order: 400,
      usage_limit: 50,
      used_count: 20,
      expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
    {
      code: "FREESHIP",
      description: "Free shipping on orders over ₫1.250.000",
      discount_type: "fixed",
      discount_value: 10, // Assuming $10 shipping cost
      min_order: 50,
      usage_limit: 1000,
      used_count: 200,
      expires_at: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    },
  ];

  for (const [slug, c] of Object.entries(EXTRA_SHOP_COUPONS)) {
    const shop = shops.extraShops[slug];
    coupons.push({
      code: c.code,
      description: `Shop voucher: ${c.percent}% off at ${shop.name}`,
      discount_type: "percent",
      discount_value: c.percent,
      min_order: c.min,
      usage_limit: 200,
      used_count: 0,
      shop_id: shop.id,
      expires_at: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000),
    });
  }

  const createdCoupons = await Promise.all(
    coupons.map((coupon) => prisma.coupon.create({ data: coupon }))
  );

  return createdCoupons;
}

const DAY_MS = 24 * 60 * 60 * 1000;
// `n` lam lech gio trong ngay de cac don cung ngay khong trung mot thoi diem
const daysAgo = (days, n = 0) => new Date(Date.now() - days * DAY_MS - (n % 9) * 60 * 60 * 1000);

// Hang hay mua kem theo tung danh muc, de don mau co cap "mua chung" hop ly cho goi y ca nhan hoa
const COMPANION_CATEGORIES = {
  Smartphones: ["Accessories", "Headphones", "Smartwatches"],
  Laptops: ["Accessories", "Headphones", "Gaming"],
  Tablets: ["Accessories", "Headphones"],
  Headphones: ["Smartphones", "Accessories"],
  Smartwatches: ["Smartphones", "Headphones"],
  Accessories: ["Smartphones", "Laptops", "Tablets"],
  Cameras: ["Accessories", "Laptops"],
  Gaming: ["Headphones", "Accessories"],
};

async function seedOrders(users, products, categories) {
  const orders = [];
  const pickRandom = (list) => list[Math.floor(Math.random() * list.length)];
  const categoryName = new Map(categories.map((c) => [c.id.toString(), c.name]));
  // Hang ban chay cua moi danh muc: khach mua tap trung vao day nen cac gio hang co mon trung
  // nhau. Boc deu ca 300 san pham thi hau nhu khong mon nao duoc hai khach cung mua.
  const popular = new Map();
  for (const p of [...products].sort((a, b) => b.sold - a.sold)) {
    const name = categoryName.get(p.category_id?.toString());
    if (!popular.has(name)) popular.set(name, []);
    if (popular.get(name).length < 4) popular.get(name).push(p);
  }
  const popularProducts = [...popular.values()].flat();

  // 15 don dau tren 20 san pham goc nhu truoc (test dua vao: Tech World / Gadget Hub
  // luon co don cho xac nhan). Sau do moi shop catalog lon them 3 don do khach dat,
  // de shop nao mo Seller Center cung co don de demo.
  const base = products.filter((p) => !p.isMarketplace);
  const buyers = users.filter((u) => u.role === "user");
  const plan = Array.from({ length: 15 }, () => ({
    user: users[Math.floor(Math.random() * users.length)],
    product: base[Math.floor(Math.random() * base.length)],
  }));
  const marketShops = [
    ...new Set(products.filter((p) => p.isMarketplace).map((p) => p.shop_id.toString())),
  ];
  for (const shopId of marketShops) {
    const items = products.filter((p) => p.isMarketplace && p.shop_id.toString() === shopId);
    for (let k = 0; k < 3; k++) {
      plan.push({
        user: buyers[(plan.length + k) % buyers.length],
        product: items[Math.floor(Math.random() * items.length)],
      });
    }
  }

  // jane luon co mot don da giao (i % 4 === 3 la "delivered") de demo viet danh gia / tra hang
  const jane = users.find((u) => u.email === "jane@example.com");
  if (jane && plan[3]) plan[3].user = jane;

  // Don cu trong 30 ngay, deu da giao. Thieu phan nay thi moi don deu ghi hom nay: dashboard
  // bao "No data for the previous 7 days" va ty le quay lai, ty le dat don deu bang 0.
  for (let k = 0; k < 60; k++) {
    plan.push({
      user: buyers[k % buyers.length],
      product: pickRandom(popularProducts),
      status: "delivered",
      createdAt: daysAgo(6 + Math.floor(k * 0.4), k),
    });
  }

  for (const [i, planned] of plan.entries()) {
    const { user, product } = planned;
    // Chi dung trang thai co that trong may trang thai cua ung dung.
    // Truoc day seed sinh ca "confirmed" - mot trang thai khong co trong
    // ORDER_STATUS_FLOW, khien don do bi ket vinh vien: seller khong
    // chuyen tiep duoc ma cung khong huy duoc.
    const status = planned.status ?? ["pending", "processing", "shipped", "delivered"][i % 4];
    // Don cho xac nhan phai moi: don MoMo qua 30 phut chua tra tien bi job tu huy
    const createdAt =
      planned.createdAt ??
      daysAgo({ pending: 0, processing: 1, shipped: 2 + (i % 5), delivered: 8 + (i % 6) }[status], status === "pending" ? 0 : i);
    // Two days on the road; starts the return window
    const deliveredAt = status === "delivered" ? new Date(createdAt.getTime() + 2 * 86_400_000) : null;
    const quantity = Math.floor(Math.random() * 3) + 1;
    const unitPrice = Number(product.price) - Number(product.discount || 0);
    const totalPrice = unitPrice * quantity;

    // Parse colors to get a random color
    let selectedColor = null;
    try {
      const colors = JSON.parse(product.color || "[]");
      if (Array.isArray(colors) && colors.length > 0) {
        selectedColor = colors[Math.floor(Math.random() * colors.length)]?.name;
      }
    } catch (error) {
      // Ignore error
    }

    const paymentMethod = [
      "credit_card",
      "debit_card",
      "cash_on_delivery",
      "paypal",
      "momo",
      "bank_transfer",
    ][i % 6];
    const shippingAddress = JSON.stringify({
      street: `${Math.floor(Math.random() * 999) + 1} Sample Street`,
      city: ["HCMC", "Hanoi", "Da Nang", "Nha Trang", "Can Tho", "Da Lat"][
        i % 6
      ],
      district: [
        "District 1",
        "Cau Giay",
        "Hai Chau",
        "Ninh Kieu",
        "District 3",
      ][i % 5],
      country: "VN",
      zip_code: "70000",
    });

    const orderGroup = await prisma.orderGroup.create({
      data: {
        user_id: user.id,
        group_number: `GRP-${Date.now()}-${i}`,
        subtotal_amount: totalPrice,
        total_amount: totalPrice,
        payment_method: paymentMethod,
        shipping_address: shippingAddress,
        receiver_name: user.name || "Customer",
        receiver_phone: user.phone || "0000000000",
        created_at: createdAt,
      },
    });

    const order = await prisma.order.create({
      data: {
        user_id: user.id,
        shop_id: product.shop_id,
        order_group_id: orderGroup.id,
        order_number: `ORD-${Date.now()}-${i}`,
        total_amount: totalPrice,
        platform_fee: platformFee(totalPrice, SEED_COMMISSION_RATE),
        status,
        delivered_at: deliveredAt,
        created_at: createdAt,
        payment_method: paymentMethod,
        shipping_address: shippingAddress,
        receiver_name: user.name || "Customer",
        receiver_phone: user.phone || "0000000000",
        order_items: {
          create: [
            {
              product_id: product.id,
              quantity: quantity,
              unit_price: unitPrice,
              total_price: totalPrice,
              color: selectedColor,
            },
          ],
        },
      },
    });

    orders.push(order);

    // Them mon thu hai TU SHOP KHAC vao cung gio hang nay.
    //
    // Lam viec nay vi thuat toan loc cong tac hoc tu cac cap san pham duoc mua
    // CHUNG mot gio. Neu moi gio chi co dung mot mon thi khong ton tai cap nao,
    // ma tran dong mua rong, va goi y luon roi ve cold-start (ban chay + hang
    // moi) — tinh nang goi y ca nhan hoa coi nhu khong demo duoc.
    const companions = (COMPANION_CATEGORIES[categoryName.get(product.category_id?.toString())] ?? [])
      .flatMap((name) => popular.get(name) ?? [])
      .filter((p) => p.shop_id?.toString() !== product.shop_id?.toString());
    if (companions.length > 0) {
      const companion = pickRandom(companions);
      const companionQty = Math.floor(Math.random() * 2) + 1;
      const companionUnit =
        Number(companion.price) - Number(companion.discount || 0);

      await prisma.order.create({
        data: {
          user_id: user.id,
          shop_id: companion.shop_id,
          order_group_id: orderGroup.id,
          order_number: `ORD-${Date.now()}-${i}-b`,
          total_amount: companionUnit * companionQty,
          platform_fee: platformFee(companionUnit * companionQty, SEED_COMMISSION_RATE),
          status,
          delivered_at: deliveredAt,
          created_at: createdAt,
          payment_method: paymentMethod,
          shipping_address: shippingAddress,
          receiver_name: user.name || "Customer",
          receiver_phone: user.phone || "0000000000",
          order_items: {
            create: [
              {
                product_id: companion.id,
                quantity: companionQty,
                unit_price: companionUnit,
                total_price: companionUnit * companionQty,
              },
            ],
          },
        },
      });
    }
  }

  return orders;
}

async function seedReviews(users, products) {
  const reviews = [];
  const allCustomers = users.filter((u) => u.email !== "admin@example.com");
  const buyersOnly = users.filter((u) => u.role === "user");
  const usedPairs = new Set();
  const ratingPool = [5, 5, 5, 4, 4, 4, 4, 3];

  // Chua san cho jane: khong tu sinh danh gia cua jane cho mon jane da nhan, de
  // demo viet danh gia (va kiem duyet danh gia doc hai) luon co san pham de viet.
  const jane = users.find((u) => u.email === "jane@example.com");
  if (jane) {
    const received = await prisma.orderItem.findMany({
      where: { order: { user_id: jane.id, status: "delivered" } },
      select: { product_id: true },
    });
    for (const it of received) usedPairs.add(`${jane.id}-${it.product_id}`);
  }

  for (const product of products) {
    const customers = product.isMarketplace ? buyersOnly : allCustomers;
    const reviewCount = product.isMarketplace
      ? 2 + (Number(product.id) % 4)
      : 5 + (Number(product.id) % 3);

    for (let i = 0; i < reviewCount; i++) {
      let user = customers[i % customers.length];
      let pairKey = `${user.id}-${product.id}`;
      let attempts = 0;

      while (usedPairs.has(pairKey) && attempts < customers.length) {
        user = customers[(i + attempts) % customers.length];
        pairKey = `${user.id}-${product.id}`;
        attempts += 1;
      }
      if (usedPairs.has(pairKey)) continue;
      usedPairs.add(pairKey);

      const commentIndex =
        (Number(product.id) * 7 + i * 3) % REVIEW_COMMENTS.length;
      const rating = ratingPool[(Number(product.id) + i) % ratingPool.length];

      const review = await prisma.review.create({
        data: {
          user_id: user.id,
          product_id: product.id,
          rating,
          // Kem ten san pham: cung mot cau tren nhieu san pham cua mot shop la dau
          // hieu review gia, job fraud-review-scan se gan co ca bo du lieu demo.
          comment: `${REVIEW_COMMENTS[commentIndex]} (${product.name})`,
          created_at: daysAgo(1 + ((Number(product.id) * 7 + i * 13) % 60), i),
        },
      });
      reviews.push(review);
    }
  }

  return reviews;
}

// Hanh vi 30 ngay qua, da gom theo ngay, cho phieu chuyen doi o trang admin (bang nay chi
// tinh den het hom qua nen khong the doi du lieu that trong ngay demo). Ai dat don thi ngay
// do co xem va them gio, nen ty le khop voi chinh cac don da seed.
// Kem hanh vi tho cua chinh nhung khach do (user_behavior): reco:compute tinh goi y ca nhan tu
// bang nay, de trong thi ai cung chi thay hang ban chay.
async function seedBehavior(users, products) {
  const rows = new Map();
  const add = (visitor_key, product_id, event_type, at) => {
    const day = new Date(at.toISOString().slice(0, 10));
    rows.set([visitor_key, product_id, event_type, +day].join("|"), {
      visitor_key,
      product_id,
      event_type,
      day,
      event_count: 1,
    });
  };

  const items = await prisma.orderItem.findMany({
    select: { product_id: true, order: { select: { user_id: true, created_at: true } } },
  });
  await prisma.userBehavior.createMany({
    data: items.flatMap(({ product_id, order }) =>
      ["view", "add_to_cart"].map((event_type) => ({
        user_id: order.user_id,
        product_id,
        event_type,
        event_time: order.created_at,
      }))
    ),
  });
  for (const { product_id, order } of items) {
    if (order.created_at > daysAgo(1)) continue;
    add(`user:${order.user_id}`, product_id, "view", order.created_at);
    add(`user:${order.user_id}`, product_id, "add_to_cart", order.created_at);
  }

  const pick = (n) => products[(n * 17) % products.length].id;
  // Tai khoan nguoi ban cung di xem va them gio, phan lon khong dat
  for (const [n, u] of users.filter((x) => x.role === "seller").entries()) {
    add(`user:${u.id}`, pick(n), "view", daysAgo(2 + n));
    add(`user:${u.id}`, pick(n), "add_to_cart", daysAgo(2 + n));
  }
  // Khach vang lai: 1/4 quay lai ngay khac, 1/6 them vao gio
  for (let n = 0; n < 160; n++) {
    const key = `sess:seed-${n}`;
    const first = 2 + (n % 27);
    for (let v = 0; v <= n % 3; v++) add(key, pick(n + v), "view", daysAgo(first));
    if (n % 4 === 0) add(key, pick(n + 5), "view", daysAgo(first - 1));
    if (n % 6 === 0) add(key, pick(n), "add_to_cart", daysAgo(first));
  }

  await prisma.userBehaviorDaily.createMany({ data: [...rows.values()] });
  return rows.size;
}

async function seedCarts(users, products) {
  const carts = [];

  for (let i = 0; i < users.length; i++) {
    const user = users[i];
    const product = products[Math.floor(Math.random() * products.length)];

    // Parse colors to get a random color
    let selectedColor = {};
    try {
      const colors = JSON.parse(product.color || "[]");
      if (Array.isArray(colors) && colors.length > 0) {
        const color = colors[Math.floor(Math.random() * colors.length)];
        if (color) {
          selectedColor = { name: color.name || "", code: color.code || "" };
        }
      }
    } catch (error) {
      // Ignore error
    }

    const cart = await prisma.cart.create({
      data: {
        user_id: user.id,
        cart_items: {
          create: [
            {
              product_id: product.id,
              quantity: Math.floor(Math.random() * 3) + 1,
              color: selectedColor,
            },
          ],
        },
      },
    });

    carts.push(cart);
  }

  return carts;
}

async function seedWishlists(users, products) {
  const wishlists = [];

  for (let i = 0; i < 20; i++) {
    const user = users[Math.floor(Math.random() * users.length)];
    const product = products[Math.floor(Math.random() * products.length)];

    try {
      const wishlist = await prisma.wishlist.create({
        data: {
          user_id: user.id,
          product_id: product.id,
        },
      });
      wishlists.push(wishlist);
    } catch (error) {
      // Skip if already exists (unique constraint)
      if (error.code !== "P2002") {
        console.error("Error creating wishlist:", error);
      }
    }
  }

  return wishlists;
}

async function seedSettings() {
  const defaultSettings = [
    {
      key: "bank_id",
      value: process.env.BANK_ID || "tpbank",
      description: "Bank code for transfer QR payments",
      category: "bank",
      data_type: "string",
      is_public: false,
    },
    {
      key: "bank_account_no",
      value: process.env.BANK_ACCOUNT_NO || "1234567890",
      description: "Bank account number",
      category: "bank",
      data_type: "string",
      is_public: false,
    },
    {
      key: "bank_account_name",
      value: process.env.BANK_ACCOUNT_NAME || "Tech Shop",
      description: "Bank account holder name",
      category: "bank",
      data_type: "string",
      is_public: false,
    },
    {
      key: "qr_template",
      value: process.env.QR_TEMPLATE || "compact2",
      description: "Template QR code (compact2, compact, qr_only, print)",
      category: "bank",
      data_type: "string",
      is_public: false,
    },
    {
      key: "shipping_fee",
      value: process.env.SHIPPING_FEE || "9.99",
      description: "Default shipping fee (USD)",
      category: "shipping",
      data_type: "number",
      is_public: true,
    },
    {
      key: "free_shipping_threshold",
      value: process.env.FREE_SHIPPING_THRESHOLD || "199",
      description: "Free shipping threshold (USD)",
      category: "shipping",
      data_type: "number",
      is_public: true,
    },
    {
      key: "platform_commission_rate",
      value: String(SEED_COMMISSION_RATE),
      description: "Platform commission rate charged on seller revenue (0.05 = 5%)",
      category: "payment",
      data_type: "number",
      is_public: false,
    },
    {
      key: "store_name",
      value: process.env.STORE_NAME || "Tech Shop",
      description: "Store display name",
      category: "general",
      data_type: "string",
      is_public: true,
    },
    {
      key: "store_email",
      value: process.env.STORE_EMAIL || "contact@techshop.com",
      description: "Store contact email",
      category: "general",
      data_type: "string",
      is_public: true,
    },
    {
      key: "store_phone",
      value: process.env.STORE_PHONE || "0123456789",
      description: "Store contact phone",
      category: "general",
      data_type: "string",
      is_public: true,
    },
    {
      key: "store_address",
      value: process.env.STORE_ADDRESS || "123 Main Street, Ho Chi Minh City",
      description: "Store address",
      category: "general",
      data_type: "string",
      is_public: true,
    },
    {
      key: "currency",
      value: "USD",
      description: "Store currency",
      category: "general",
      data_type: "string",
      is_public: true,
    },
    {
      key: "enable_momo",
      value: "true",
      description: "Enable MoMo payments",
      category: "payment",
      data_type: "boolean",
      is_public: true,
    },
    {
      key: "momo_partner_code",
      value: process.env.MOMO_PARTNER_CODE || "MOMO",
      description: "MoMo partner code",
      category: "payment",
      data_type: "string",
      is_public: false,
    },
  ];

  const createdSettings = [];
  for (const setting of defaultSettings) {
    try {
      const result = await prisma.setting.upsert({
        where: { key: setting.key },
        update: {
          value: setting.value,
          description: setting.description,
          category: setting.category,
          data_type: setting.data_type,
          is_public: setting.is_public,
          updated_at: new Date(),
        },
        create: setting,
      });
      createdSettings.push(result);
    } catch (error) {
      console.error(`Error seeding setting ${setting.key}:`, error);
    }
  }

  return createdSettings;
}

async function seedChats(users) {
  const chats = [];

  for (let i = 0; i < 5; i++) {
    const user = users[Math.floor(Math.random() * users.length)];

    const chat = await prisma.chat.create({
      data: {
        user_id: user.id,
        status: ["open", "closed", "resolved"][Math.floor(Math.random() * 3)],
        messages: {
          create: [
            {
              sender_id: user.id,
              content: `Hello, I need help with my order #ORD-${Date.now()}`,
              is_read: Math.random() > 0.5,
            },
            {
              sender_id: users[0].id, // Admin user
              content:
                "Hi, I'd be happy to help you with that. Can you provide your order number?",
              is_read: true,
            },
          ],
        },
      },
    });

    chats.push(chat);
  }

  return chats;
}

async function main() {
  console.log("Starting database seeding...");
  console.log("Clearing existing data...");

  await clearDatabase();
  console.log("✓ Database cleared");

  const { admin, users, sellers, pendingSeller } = await seedUsers();
  console.log(
    `✓ Created ${users.length} users (1 admin, ${sellers.length} sellers, ${
      users.length - sellers.length - 1
    } customers)`
  );

  const shops = await seedShops({ sellers, pendingSeller });
  console.log(
    `✓ Created ${shops.shops.length} active shops + 1 pending application`
  );

  const categories = await seedCategories();
  console.log(`✓ Created ${categories.length} categories`);

  const subCategories = await seedSubCategories(categories);
  console.log(`✓ Created ${subCategories.length} subcategories`);

  const filterKeys = await seedFilterKeys();
  console.log(`✓ Created ${filterKeys.length} filter keys`);

  const filterOptions = await seedFilterOptions(filterKeys, categories);
  console.log(`✓ Created ${filterOptions.length} filter options`);

  const products = await seedProducts(categories, subCategories, shops);
  console.log(`✓ Created ${products.length} products`);

  const productColors = await seedProductColors(products);
  console.log(`✓ Created product colors`);

  const productFilterValues = await seedProductFilterValues(
    products,
    filterOptions,
    filterKeys
  );
  console.log(`✓ Created ${productFilterValues.length} product filter values`);

  const coupons = await seedCoupons(shops);
  console.log(
    `✓ Created ${coupons.length} coupons (incl. 2 shop vouchers)`
  );

  const orders = await seedOrders(users, products, categories);
  console.log(`✓ Created ${orders.length} orders`);
  console.log(`✓ Used platform vouchers in ${await seedPlatformVoucherUses()} checkouts`);

  const reviews = await seedReviews(users, products);
  console.log(`✓ Created ${reviews.length} reviews`);

  console.log(`✓ Created ${await seedBehavior(users, products)} daily behavior rows`);

  const carts = await seedCarts(users, products);
  console.log(`✓ Created ${carts.length} carts`);

  const wishlists = await seedWishlists(users, products);
  console.log(`✓ Created ${wishlists.length} wishlists`);

  const chats = await seedChats(users);
  console.log(`✓ Created ${chats.length} chats with messages`);

  const settings = await seedSettings();
  console.log(`✓ Created ${settings.length} settings`);

  console.log("\n" + "=".repeat(50));
  console.log("✅ Seed completed successfully!");
  console.log("=".repeat(50));
  console.log({
    admin: { id: admin.id?.toString?.(), email: admin.email },
    totalUsers: users.length,
    totalShops: shops.shops.length + 1,
    totalCategories: categories.length,
    totalSubCategories: subCategories.length,
    totalProducts: products.length,
    totalFilterKeys: filterKeys.length,
    totalFilterOptions: filterOptions.length,
    totalCoupons: coupons.length,
    totalOrders: orders.length,
    totalReviews: reviews.length,
    totalCarts: carts.length,
    totalWishlists: wishlists.length,
    totalChats: chats.length,
    totalSettings: settings.length,
  });
  console.log("\n🌱 Database is now seeded and ready to use!");

  // clearDatabase() xoa ca product_embeddings, ma embedding phai gan voi id
  // san pham moi nen khong the giu lai. Neu khong sinh lai, chatbot RAG am
  // tham tut xuong chi con tim theo tu khoa - rat de vo tran luc demo.
  console.log(
    "\n[!] product_embeddings da bi xoa theo du lieu cu." +
      "\n    Chay: npm run embed:products (hoac khoi dong lai backend)" +
      "\n    truoc khi demo chatbot AI. Gon hon: npm run seed:full"
  );
}

main()
  .catch((e) => {
    console.error("❌ Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
