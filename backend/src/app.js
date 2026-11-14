import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import errorHandler from './middleware/error.middleware.js';
import { requestLogger } from './middleware/requestLogger.middleware.js';
import { notFoundHandler } from './middleware/notFound.middleware.js';

const app = express();

// Render (aur zyadatar hosting platforms) ek reverse proxy ke peeche chalta
// hai jo X-Forwarded-For header set karta hai. Iske bina express-rate-limit
// sahi se real client IP identify nahi kar pata.
app.set('trust proxy', 1);

// ===== Request log (sirf failed / slow requests; /health skip) + X-Request-Id =====
app.use(requestLogger);

// ===== Security Middleware =====
app.use(helmet());

app.use(cors({
  origin: process.env.NODE_ENV === 'development'
    ? ['http://localhost:5173', 'http://localhost:3000']
    : (process.env.FRONTEND_URL || process.env.CLIENT_URL),
  credentials: true,
  // Browser JS ko invoice ka server wala file name (Content-Disposition) padhne do
  exposedHeaders: ['Content-Disposition'],
}));

// ===== Rate Limiting =====
const limiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: 100,
  message: { success: false, message: 'Too many requests, slow down!' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', limiter);

// ===== Payment Webhooks (Stripe + Razorpay) — JSON se PEHLE (raw body chahiye) =====
import { stripeWebhook, razorpayWebhook } from './controllers/order.controller.js';
import { ensureBody } from './middleware/ensureBody.middleware.js';
import { jsonParser, urlencodedParser } from './middleware/bodyParsers.js';
import { rejectOperatorKeys } from './middleware/rejectOperators.middleware.js';
app.post('/api/orders/payments/stripe/webhook', express.raw({ type: 'application/json' }), stripeWebhook);
app.post('/api/orders/payments/razorpay/webhook', express.raw({ type: 'application/json' }), razorpayWebhook);

// ===== Body Parsers =====
app.use(jsonParser); // limit: bodyParsers.js (1mb, JSON_BODY_LIMIT se badal sakte ho)
app.use(urlencodedParser);
app.use(ensureBody); // Express 5: bina-body request pe req.body undefined hota hai -> handler crash
app.use(rejectOperatorKeys); // NoSQL injection guard: "$" se shuru hone wale field names reject
app.use(cookieParser());

// ===== Logger (dev only) =====
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
}

// ===== Health Check =====
// Public endpoint (used by Render / uptime monitors): says "alive" and nothing else.
// Client name, environment and feature flags are deliberately NOT exposed here.
app.get('/health', (req, res) => {
  res.json({ success: true, message: 'Server is running' });
});

import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/user.routes.js';
import addressRoutes from './routes/address.routes.js';
import categoryRoutes from './routes/category.routes.js';
import productRoutes from './routes/product.routes.js';
import cartRoutes from './routes/cart.routes.js';
import wishlistRoutes from './routes/wishlist.routes.js';
import orderRoutes from './routes/order.routes.js';
import adminRoutes from "./routes/admin.routes.js";
import reviewRoutes from './routes/review.routes.js';
import couponRoutes from './routes/coupon.routes.js';
import bannerRoutes from "./routes/banner.routes.js";
import notificationRoutes from "./routes/notification.routes.js";
import settingsRoutes from "./routes/settings.routes.js";
import seoRoutes from "./routes/seo.routes.js";

app.use("/api/banners", bannerRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/seo", seoRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/admin", adminRoutes);
app.use('/api', reviewRoutes);
app.use('/api', couponRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/addresses', addressRoutes);

// ===== Error Handler (LAST mein hona chahiye) =====
app.use(notFoundHandler); // unknown URL -> JSON 404
app.use(errorHandler);

export default app;