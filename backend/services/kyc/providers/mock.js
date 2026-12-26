// Provider gia lap: khong goi ra ngoai. Trang /kyc/mock/:reference o frontend
// cho nguoi dung tu chon ket qua (Dat / Khong dat / Nghi ngo) de demo.
export const createVerification = async ({ reference }) => ({
  verification_url: `/kyc/mock/${encodeURIComponent(reference)}`,
});
