import fs from "node:fs";
import multer from "multer";

const storage = multer.diskStorage({});

export const upload = multer({ storage });

// Memory storage for Cloudinary uploads
const memoryStorage = multer.memoryStorage();
export const uploadMemory = multer({
  storage: memoryStorage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB
  },
});

// Review and return photos: up to 5 jpg/png/webp of 2MB; multer errors answer 400, not 500
const imageArray = multer({
  storage: multer.diskStorage({}),
  limits: { fileSize: 2 * 1024 * 1024, files: 5, fields: 10 },
  fileFilter: (_req, file, cb) =>
    /^image\/(jpeg|png|webp)$/.test(file.mimetype)
      ? cb(null, true)
      : cb(new multer.MulterError("LIMIT_UNEXPECTED_FILE", file.fieldname)),
}).array("images", 5);
export const imageUpload = (req, res, next) => {
  // multer does not delete its temp files: do it when the connection closes
  res.on("close", () => {
    for (const f of req.files || []) fs.unlink(f.path, () => {});
  });
  return imageArray(req, res, (err) =>
    err
      ? res.status(400).json({
          message:
            err.code === "LIMIT_FILE_SIZE"
              ? "Each image must be 2MB or smaller"
              : err.code === "LIMIT_FILE_COUNT"
              ? "At most 5 images"
              : "Images must be JPG, PNG or WebP (max 5)",
        })
      : next()
  );
};
