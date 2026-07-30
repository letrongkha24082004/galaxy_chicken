// Input Validation Middleware
// Validation schemas và middleware cho tất cả API inputs

const { containsBannedWord } = require('../services/systemSettings');

// Helper functions
const isEmail = (email) => {
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return re.test(email);
};

const isUsername = (username) => {
  const re = /^[a-zA-Z0-9_]{3,50}$/;
  return re.test(username);
};

const isStrongPassword = (password) => {
  return typeof password === 'string' &&
    password.length >= 12 &&
    /[A-Za-z]/.test(password) &&
    /\d/.test(password);
};

// Preserve plain text exactly as submitted. React escapes text at render time;
// HTML encoding here would corrupt URLs, passwords and values such as "A & B".
const sanitizeInput = (obj) => {
  if (typeof obj === 'string') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(sanitizeInput);
  }
  if (obj && typeof obj === 'object') {
    const sanitized = {};
    for (const [key, value] of Object.entries(obj)) {
      if (['__proto__', 'prototype', 'constructor'].includes(key)) continue;
      sanitized[key] = sanitizeInput(value);
    }
    return sanitized;
  }
  return obj;
};

// Validation schemas
const schemas = {
  // Auth
  register: {
    email: { required: true, type: 'email', maxLength: 255 },
    password: { required: true, type: 'password', minLength: 12, maxLength: 128 },
    fullName: { required: true, type: 'string', minLength: 2, maxLength: 100 },
    username: { required: true, type: 'username', minLength: 3, maxLength: 50 }
  },
  login: {
    emailOrUsername: { required: true, type: 'string', maxLength: 255 },
    password: { required: true, type: 'string', maxLength: 100 }
  },
  forgotPassword: {
    email: { required: true, type: 'email' }
  },
  resetPassword: {
    token: { required: true, type: 'string' },
    newPassword: { required: true, type: 'password', minLength: 12, maxLength: 128 }
  },
  
  // User
  updateProfile: {
    fullName: { type: 'string', minLength: 2, maxLength: 100 },
    bio: { type: 'string', maxLength: 500 },
    location: { type: 'string', maxLength: 100 },
    website: { type: 'string', maxLength: 255 },
    workplace: { type: 'string', maxLength: 255 },
    education: { type: 'string', maxLength: 255 },
    phone: { type: 'string', maxLength: 20 },
    gender: { type: 'enum', values: ['male', 'female', 'other'] },
    dateOfBirth: { type: 'date' }
  },
  
  // Post
  createPost: {
    content: { type: 'string', maxLength: 5000 },
    privacy: { type: 'enum', values: ['public', 'friends', 'private', 'only_me'], default: 'public' },
    location: { type: 'string', maxLength: 255 },
    feeling: { type: 'string', maxLength: 50 }
  },
  
  // Comment
  createComment: {
    content: { required: true, type: 'string', minLength: 1, maxLength: 2000 }
  },
  
  // Reaction
  createReaction: {
    type: { required: true, type: 'enum', values: ['like', 'love', 'haha', 'wow', 'sad', 'angry'] }
  },
  
  // Message
  sendMessage: {
    content: { type: 'string', maxLength: 5000 },
    messageType: { type: 'enum', values: ['text', 'image', 'video', 'file', 'voice'], default: 'text' }
  },
  
  // Conversation
  createConversation: {
    userIds: { required: true, type: 'array', minLength: 1 },
    groupName: { type: 'string', maxLength: 100 }
  },
  
  // Story
  createStory: {
    caption: { type: 'string', maxLength: 500 },
    privacy: { type: 'enum', values: ['public', 'friends', 'close_friends'], default: 'friends' }
  },
  
  // Video
  createVideo: {
    caption: { type: 'string', maxLength: 500 },
    musicName: { type: 'string', maxLength: 200 }
  },
  
  // Report
  createReport: {
    reportType: { required: true, type: 'enum', values: ['spam', 'hate_speech', 'violence', 'harassment', 'nudity', 'false_info', 'other'] },
    reason: { type: 'string', maxLength: 500 }
  },
  
  // Search
  search: {
    q: { required: true, type: 'string', minLength: 1, maxLength: 100 },
    type: { type: 'enum', values: ['all', 'users', 'posts', 'hashtags'], default: 'all' }
  },
  
  // Settings
  updateSettings: {
    language: { type: 'enum', values: ['vi', 'en', 'zh', 'ja', 'ko'] },
    theme: { type: 'enum', values: ['light', 'dark'] },
    notifyLikes: { type: 'boolean' },
    notifyComments: { type: 'boolean' },
    notifyFriendRequests: { type: 'boolean' },
    notifyMessages: { type: 'boolean' },
    emailNotifications: { type: 'boolean' },
    showOnlineStatus: { type: 'boolean' },
    allowMessagesFrom: { type: 'enum', values: ['everyone', 'friends', 'none'] }
  }
};

// Validate single field
const validateField = (value, rules, fieldName) => {
  const errors = [];
  
  // Required check
  if (rules.required && (value === undefined || value === null || value === '')) {
    errors.push(`${fieldName} là bắt buộc`);
    return errors;
  }
  
  // Skip validation if not required and empty
  if (!rules.required && (value === undefined || value === null || value === '')) {
    return errors;
  }
  
  // Type checks
  switch (rules.type) {
    case 'email':
      if (!isEmail(value)) {
        errors.push(`${fieldName} không phải email hợp lệ`);
      }
      break;
    case 'username':
      if (!isUsername(value)) {
        errors.push(`${fieldName} chỉ được chứa chữ cái, số và dấu gạch dưới (3-50 ký tự)`);
      }
      break;
    case 'password':
      if (!isStrongPassword(value)) {
        errors.push(`${fieldName} cần ít nhất 12 ký tự, gồm chữ và số`);
      }
      break;
    case 'string':
      if (typeof value !== 'string') {
        errors.push(`${fieldName} phải là chuỗi`);
      }
      break;
    case 'number':
      if (typeof value !== 'number' || isNaN(value)) {
        errors.push(`${fieldName} phải là số`);
      }
      break;
    case 'boolean':
      if (typeof value !== 'boolean') {
        errors.push(`${fieldName} phải là boolean`);
      }
      break;
    case 'array':
      if (!Array.isArray(value)) {
        errors.push(`${fieldName} phải là mảng`);
      }
      break;
    case 'enum':
      if (!rules.values.includes(value)) {
        errors.push(`${fieldName} phải là một trong: ${rules.values.join(', ')}`);
      }
      break;
    case 'date':
      if (isNaN(Date.parse(value))) {
        errors.push(`${fieldName} không phải ngày hợp lệ`);
      }
      break;
  }
  
  // Length checks
  if (rules.minLength && value.length < rules.minLength) {
    errors.push(`${fieldName} phải có ít nhất ${rules.minLength} ký tự`);
  }
  if (rules.maxLength && value.length > rules.maxLength) {
    errors.push(`${fieldName} không được quá ${rules.maxLength} ký tự`);
  }
  
  return errors;
};

// Validation middleware factory
const validate = (schemaName) => {
  return (req, res, next) => {
    const schema = schemas[schemaName];
    if (!schema) {
      return next();
    }
    
    // Clone the input and remove prototype-pollution keys without altering text.
    req.body = sanitizeInput(req.body);
    
    const errors = [];
    
    for (const [fieldName, configuredRules] of Object.entries(schema)) {
      let rules = configuredRules;
      if (fieldName === 'content' && schemaName === 'createPost') {
        rules = {
          ...configuredRules,
          maxLength: req.systemSettings?.maxPostLength || configuredRules.maxLength
        };
      } else if (fieldName === 'content' && schemaName === 'createComment') {
        rules = {
          ...configuredRules,
          maxLength: req.systemSettings?.maxCommentLength || configuredRules.maxLength
        };
      }
      const value = req.body[fieldName];
      const fieldErrors = validateField(value, rules, fieldName);
      errors.push(...fieldErrors);
      
      // Set default value if not provided
      if (rules.default !== undefined && (value === undefined || value === null)) {
        req.body[fieldName] = rules.default;
      }
    }

    if (
      ['createPost', 'createComment', 'createStory', 'createVideo', 'sendMessage'].includes(schemaName) &&
      containsBannedWord(req.body.content, req.systemSettings?.bannedWords || [])
    ) {
      errors.push('content chứa từ khóa không được phép');
    }
    
    if (errors.length > 0) {
      return res.status(422).json({
        success: false,
        message: 'Dữ liệu không hợp lệ',
        errors
      });
    }
    
    next();
  };
};

// Validate pagination params
const validatePagination = (req, res, next) => {
  let { page, limit } = req.query;
  
  page = parseInt(page) || 1;
  limit = parseInt(limit) || 10;
  
  // Giới hạn
  page = Math.max(1, page);
  limit = Math.min(Math.max(1, limit), 50);
  
  req.pagination = { page, limit, offset: (page - 1) * limit };
  next();
};

// Validate ID param
const validateId = (paramName = 'id') => {
  return (req, res, next) => {
    const id = parseInt(req.params[paramName]);
    if (isNaN(id) || id < 1) {
      return res.status(400).json({
        success: false,
        message: 'ID không hợp lệ'
      });
    }
    req.params[paramName] = id;
    next();
  };
};

module.exports = {
  validate,
  validatePagination,
  validateId,
  sanitizeInput,
  schemas
};
