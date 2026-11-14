// Process-level safety net (Round 5, Group 9D).

// Graceful shutdown: stop accepting new requests, let running ones finish
// (up to timeoutMs), close resources (MongoDB), then exit.
export const createShutdown = ({ server, closeResources, logger, exit = process.exit, timeoutMs = 10000 }) => {
  let started = false;
  return (reason, code = 0) => {
    if (started) return; // SIGTERM + an error at the same time must not run this twice
    started = true;
    logger.warn(`[shutdown] ${reason}: closing server, letting in-flight requests finish...`);

    const timer = setTimeout(() => {
      logger.error('[shutdown] timed out waiting for requests, forcing exit');
      exit(code || 1);
    }, timeoutMs);
    if (timer.unref) timer.unref();

    server.close(async () => {
      try {
        await closeResources();
      } catch (err) {
        logger.error('[shutdown] error while closing resources:', err);
      }
      clearTimeout(timer);
      logger.info('[shutdown] done');
      exit(code);
    });
    if (server.closeIdleConnections) server.closeIdleConnections();
  };
};

export const installProcessGuards = ({ logger, server, closeResources, proc = process, exit = process.exit, timeoutMs }) => {
  const shutdown = createShutdown({ server, closeResources, logger, exit, timeoutMs });

  // Render sends SIGTERM on every deploy / restart.
  proc.on('SIGTERM', () => shutdown('SIGTERM'));
  proc.on('SIGINT', () => shutdown('SIGINT'));

  // A forgotten promise (for example a background email) failed: log it, keep serving.
  proc.on('unhandledRejection', (reason) => {
    logger.error('[unhandledRejection]', reason instanceof Error ? reason.stack : reason);
  });

  // A plain throw escaped everything: state may be corrupt, so finish up and restart.
  proc.on('uncaughtException', (err) => {
    logger.error('[uncaughtException]', err && err.stack ? err.stack : err);
    shutdown('uncaughtException', 1);
  });

  return shutdown;
};
