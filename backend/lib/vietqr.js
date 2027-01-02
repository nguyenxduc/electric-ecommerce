// VietQR (EMVCo, NAPAS 24/7): any Vietnamese banking app scans it and fills in the whole transfer.
import { usdToGatewayVnd } from "./gatewayAmount.js";

const field = (id, value) => `${id}${String(value.length).padStart(2, "0")}${value}`;

// CRC-16/CCITT-FALSE over the payload, its own "6304" header included
const crc16 = (s) => {
  let crc = 0xffff;
  for (const c of Buffer.from(s)) {
    crc ^= c << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 0x8000 ? 0x1021 : 0)) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
};

export const vietqrPayload = ({ bin, accountNo, amountVnd, content }) => {
  const account = field("00", bin) + field("01", accountNo);
  const body =
    field("00", "01") +
    field("01", "12") +
    field("38", field("00", "A000000727") + field("01", account) + field("02", "QRIBFTTA")) +
    field("53", "704") +
    field("54", String(amountVnd)) +
    field("58", "VN") +
    field("62", field("08", content)) +
    "6304";
  return body + crc16(body);
};

/** What the admin transfers for a refund or payout row; null without a bank from the list. */
export const transferDetails = (row, label) => {
  if (!row.bank_bin) return null;
  const amount_vnd = usdToGatewayVnd(row.amount);
  const content = `NGX ${label} ${row.id}`;
  return {
    amount_vnd,
    content,
    qr: vietqrPayload({ bin: row.bank_bin, accountNo: row.bank_account_no, amountVnd: amount_vnd, content }),
  };
};
