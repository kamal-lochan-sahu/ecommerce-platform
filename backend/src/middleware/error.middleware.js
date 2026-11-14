import ApiError from '../utils/ApiError.js';

const errorHandler = (err, req, res, next) => {
  let error = { ...err };
  error.message = err.message;

  // Mongoose bad ObjectId
  if (err.name === 'CastError') {
    error = new ApiError(404, 'Resource not found');
  }

  // Mongoose duplicate key
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue)[0];
    error = new ApiError(400, `${field} already exists`);
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((e) => e.message);
    error = new ApiError(400, messages.join(', '));
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    error = new ApiError(401, 'Invalid token');
  }
  if (err.name === 'TokenExpiredError') {
    error = new ApiError(401, 'Token expired');
  }

  // Body-parser errors (express.json / urlencoded). Without this a too-large body
  // answered 500, and a broken JSON body leaked the parser's internal message.
  if (err.type === 'entity.too.large') {
    error = new ApiError(413, 'Request body is too large');
  }
  if (err.type === 'entity.parse.failed') {
    error = new ApiError(400, 'Request body is not valid JSON');
  }

  // Razorpay SDK errors — shaped like { statusCode, error: { description } },
  // NOT a flat .message string, so without this they showed up as a blank
  // "Internal Server Error" with no clue what actually went wrong.
  if (err.error?.description) {
    error = new ApiError(err.statusCode || 400, `Razorpay: ${err.error.description}`);
  }

  res.status(error.statusCode || 500).json({
    success: false,
    message: error.message || 'Internal Server Error',
    errors: error.errors || [],
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
};

export default errorHandler;