// Centralized Error Handling Middleware

// Custom Error Classes
class AppError extends Error {
  constructor(message, statusCode, errorCode = null) {
    super(message);
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.isOperational = true;
    Error.captureStackTrace(this, this.constructor);
  }
}

class ValidationError extends AppError {
  constructor(message, errors = []) {
    super(message, 422, 'VALIDATION_ERROR');
    this.errors = errors;
  }
}

class AuthenticationError extends AppError {
  constructor(message = 'Không có quyền truy cập') {
    super(message, 401, 'AUTHENTICATION_ERROR');
  }
}

class AuthorizationError extends AppError {
  constructor(message = 'Không có quyền thực hiện hành động này') {
    super(message, 403, 'AUTHORIZATION_ERROR');
  }
}

class NotFoundError extends AppError {
  constructor(resource = 'Tài nguyên') {
    super(`${resource} không tồn tại`, 404, 'NOT_FOUND');
  }
}

class ConflictError extends AppError {
  constructor(message = 'Dữ liệu đã tồn tại') {
    super(message, 409, 'CONFLICT');
  }
}

class RateLimitError extends AppError {
  constructor(retryAfter = 60) {
    super('Quá nhiều yêu cầu, vui lòng thử lại sau', 429, 'RATE_LIMIT');
    this.retryAfter = retryAfter;
  }
}

// Error response formatter
const formatError = (err, includeStack = false) => {
  const response = {
    success: false,
    message: err.message || 'Đã xảy ra lỗi',
    errorCode: err.errorCode || 'INTERNAL_ERROR'
  };

  if (err.errors) {
    response.errors = err.errors;
  }

  if (err.retryAfter) {
    response.retryAfter = err.retryAfter;
  }

  if (includeStack && err.stack) {
    response.stack = err.stack;
  }

  return response;
};

// Main error handler middleware
const errorHandler = (err, req, res, next) => {
  // Log error
  console.error('Error:', {
    message: err.message,
    stack: err.stack,
    url: req.url,
    method: req.method,
    userId: req.userId,
    ip: req.ip,
    timestamp: new Date().toISOString()
  });

  // Default status code
  let statusCode = err.statusCode || 500;
  let message = err.message;

  // Handle specific error types
  if (err.name === 'JsonWebTokenError') {
    statusCode = 401;
    message = 'Token không hợp lệ';
  } else if (err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Token đã hết hạn';
  } else if (err.code === 'LIMIT_FILE_SIZE') {
    statusCode = 400;
    message = 'File quá lớn';
  } else if (err.code === 'LIMIT_UNEXPECTED_FILE') {
    statusCode = 400;
    message = 'File không hợp lệ';
  }

  // SQL Server errors
  if (err.code === 'EREQUEST' || err.code === 'ELOGIN') {
    statusCode = 500;
    message = 'Lỗi cơ sở dữ liệu';
  }

  // Don't expose internal errors in production
  if (statusCode === 500 && process.env.NODE_ENV === 'production') {
    message = 'Đã xảy ra lỗi hệ thống';
  }

  const includeStack = process.env.NODE_ENV !== 'production';
  
  res.status(statusCode).json(formatError({
    ...err,
    message,
    statusCode
  }, includeStack));
};

// Async handler wrapper - tự động catch errors
const asyncHandler = (fn) => {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

// 404 handler
const notFoundHandler = (req, res, next) => {
  next(new NotFoundError('API endpoint'));
};

module.exports = {
  AppError,
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  NotFoundError,
  ConflictError,
  RateLimitError,
  errorHandler,
  asyncHandler,
  notFoundHandler
};
