// One rule for sign-up, password change and password reset. Length plus a block list,
// as NIST SP 800-63B recommends, instead of "one capital, one digit, one symbol".
const MIN_LENGTH = 8;
// bcrypt ignores everything after 72 bytes
const MAX_BYTES = 72;

// Words behind most leaked passwords; digits and symbols around them are ignored
const COMMON_WORDS = new Set([
  "password", "passw0rd", "p@ssw0rd", "p@ssword", "pass", "matkhau", "admin", "administrator",
  "qwerty", "qwertyuiop", "qwert", "asdfgh", "asdfghjkl", "zxcvbn", "zxcvbnm", "1q2w3e4r", "1q2w3e4r5t",
  "1qaz2wsx", "abc", "abcd", "abcdef", "abcdefgh", "iloveyou", "anhyeuem", "emyeuanh", "welcome",
  "letmein", "login", "monkey", "dragon", "football", "baseball", "sunshine", "princess", "superman",
  "batman", "master", "shadow", "michael", "trustno", "changeme", "secret", "test", "user", "guest", "vietnam",
]);
const SEQUENCES = ["01234567890123456789", "98765432109876543210", "abcdefghijklmnopqrstuvwxyz"];

/** Why this password is refused, or null when it is fine. */
export const passwordProblem = (password, email = "") => {
  if (typeof password !== "string" || password.length < MIN_LENGTH) {
    return `Password must be at least ${MIN_LENGTH} characters`;
  }
  if (Buffer.byteLength(password) > MAX_BYTES) return `Password must be at most ${MAX_BYTES} bytes`;
  const lower = password.toLowerCase();
  const mailbox = String(email ?? "").split("@")[0].toLowerCase();
  const word = lower.replace(/^[^a-z]+|[^a-z]+$/g, "");
  const easy =
    COMMON_WORDS.has(lower) ||
    COMMON_WORDS.has(word) ||
    new Set(lower).size < 4 ||
    SEQUENCES.some((s) => s.includes(lower)) ||
    (mailbox.length >= 4 && (lower === String(email).toLowerCase() || word === mailbox || lower === mailbox));
  return easy ? "This password is too easy to guess. Please choose another one." : null;
};
