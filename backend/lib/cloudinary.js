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

export default cloudinary;
