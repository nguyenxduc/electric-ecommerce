import "dotenv/config";

// Secret ký JWT. Trước đây mỗi file tự đọc env kèm một chuỗi mặc định
// hardcode, nên khi thiếu biến môi trường hệ thống vẫn chạy bằng secret mà
// bất kỳ ai đọc mã nguồn cũng biết. Tập trung về một chỗ và fail-fast thay vì
// im lặng chạy tiếp với secret công khai.
const WEAK_SECRETS = new Set([
  "your-access-token-secret-key-change-in-production",
  "change-me",
  "secret",
]);

const resolveSecret = () => {
  const secret = (
    process.env.ACCESS_TOKEN_SECRET ||
    process.env.JWT_SECRET ||
    ""
  ).trim();

  if (!secret) {
    throw new Error(
      "ACCESS_TOKEN_SECRET (or JWT_SECRET) is missing from the environment. " +
        "Set a random string of at least 32 characters in backend/.env before starting the server."
    );
  }

  if (WEAK_SECRETS.has(secret)) {
    throw new Error(
      "ACCESS_TOKEN_SECRET is the sample value from the docs. " +
        "Generate your own with: node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\""
    );
  }

  if (secret.length < 32 && process.env.NODE_ENV === "production") {
    throw new Error(
      "ACCESS_TOKEN_SECRET is too short for production (at least 32 characters)."
    );
  }

  if (secret.length < 32) {
    console.warn(
      "[auth] Warning: ACCESS_TOKEN_SECRET is shorter than 32 characters. Use it for local work only."
    );
  }

  return secret;
};

export const ACCESS_TOKEN_SECRET = resolveSecret();

export const ACCESS_TOKEN_TTL = process.env.ACCESS_TOKEN_TTL || "7d";
