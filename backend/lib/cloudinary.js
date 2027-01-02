import { v2 as cloudinary } from "cloudinary";
import dotenv from "dotenv";

dotenv.config();

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Uploads multer files and returns their public URLs
export const uploadImages = (files = [], folder) =>
  Promise.all(
    files.map((f) => cloudinary.uploader.upload(f.path, { folder }).then((r) => r.secure_url))
  );

// Private photos (identity documents): no public URL, only links signed here that stop working.
const PRIVATE = { type: "authenticated", resource_type: "image" };
const LINK_SECONDS = 5 * 60;
export const privateImagesReady = () => {
  const { cloud_name, api_key, api_secret } = cloudinary.config();
  return Boolean(cloud_name && api_key && api_secret);
};
// The caller picks the id and saves it first, so that a photo nobody knows of cannot exist
export const uploadPrivateImage = (filePath, public_id) =>
  cloudinary.uploader.upload(filePath, { ...PRIVATE, public_id, format: "jpg", allowed_formats: ["jpg", "png", "webp"] });
export const privateImageUrl = ({ public_id }) =>
  cloudinary.utils.private_download_url(public_id, "jpg", {
    ...PRIVATE,
    expires_at: Math.floor(Date.now() / 1000) + LINK_SECONDS,
  });
// invalidate: also out of the CDN cache
export const deletePrivateImage = ({ public_id }) =>
  cloudinary.uploader.destroy(public_id, { ...PRIVATE, invalidate: true });

export default cloudinary;
