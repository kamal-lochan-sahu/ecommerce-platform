import { v2 as cloudinary } from 'cloudinary';
import logger from '../utils/logger.js';

// cloudinary.config() only stores the keys; nothing is contacted until the first upload,
// so we report "configured" (not "connected") and warn when a key is missing.
const connectCloudinary = () => {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  });
  if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
    logger.warn('Cloudinary keys are incomplete: image uploads will fail.');
    return;
  }
  logger.info('Cloudinary configured');
};

export { connectCloudinary, cloudinary };
