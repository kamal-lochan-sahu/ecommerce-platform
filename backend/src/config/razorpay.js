import Razorpay from 'razorpay';
import logger from '../utils/logger.js';

let razorpayInstance = null;

export const getRazorpay = () => {
  if (!razorpayInstance && process.env.RAZORPAY_ENABLED === 'true') {
    razorpayInstance = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET,
    });
    logger.info('Razorpay initialized');
  }
  return razorpayInstance;
};
