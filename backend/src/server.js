import 'dotenv/config'; // FIRST: utils/logger.js reads NODE_ENV the moment it is imported
import dns from 'node:dns';
import logger from './utils/logger.js';
import app from './app.js';
import connectDB from './config/db.js';
import { connectRedis } from './config/redis.js';
import { connectCloudinary } from './config/cloudinary.js';
import { getRazorpay } from './config/razorpay.js';
import { getStripe } from './config/stripe.js';
import { startCronJobs, stopCronJobs } from './jobs/index.js';
import { logMessagingStatus } from './services/messaging.service.js';
import { assertEnv } from './config/validateEnv.js';
import mongoose from 'mongoose';
import { installProcessGuards } from './utils/processGuards.js';

// Render's containers don't have outbound IPv6 routing, but Node 17+ can
// still resolve hostnames (like Gmail's SMTP server) to an IPv6 address
// first, causing ENETUNREACH on every outbound connection attempt. This
// forces IPv4 first for all DNS lookups in this process — a plain
// nodemailer `family: 4` option didn't reliably propagate through the
// 'gmail' service shorthand, so this is the safer, process-wide fix.
dns.setDefaultResultOrder('ipv4first');

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    assertEnv(process.env, logger); // refuse to start on an unsafe production config
    await connectDB();
    await connectRedis(); // optional: never blocks or crashes startup (3 s ping limit)
    connectCloudinary();
    logMessagingStatus();

    if (process.env.RAZORPAY_ENABLED === 'true') {
      getRazorpay();
    }
    if (process.env.STRIPE_ENABLED === 'true') {
      getStripe();
    }

    const server = app.listen(PORT, () => {
      logger.info(`Server running on http://localhost:${PORT}`);
      logger.info(`Client: ${process.env.CLIENT_NAME}`);
      logger.info(`Environment: ${process.env.NODE_ENV}`);
      logger.info(`Health check: http://localhost:${PORT}/health`);
      startCronJobs();
    });

    // Render's proxy drops idle connections at 60 s; keep ours open longer (avoids random 502s)
    server.keepAliveTimeout = 65 * 1000;
    server.headersTimeout = 66 * 1000;

    // SIGTERM (every deploy) -> graceful shutdown; unhandled errors -> logged, never silent
    installProcessGuards({
      logger,
      server,
      closeResources: async () => {
        // Stop the schedulers first so no job starts a database call while we close MongoDB.
        if (process.env.ENABLE_CRON_JOBS === 'true') stopCronJobs();
        await mongoose.connection.close();
      },
    });

  } catch (error) {
    logger.error('Server failed to start:', error);
    process.exit(1);
  }
};

startServer();