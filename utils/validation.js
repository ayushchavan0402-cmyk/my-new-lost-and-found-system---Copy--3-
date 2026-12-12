const { validationResult } = require("express-validator");

/**
 * Check express-validator results and return 400 with field errors if invalid.
 */
function validateRequest(req, res, next) {
  const result = validationResult(req);
  if (!result.isEmpty()) {
    const errors = result.array().map((e) => ({
      field: e.path,
      message: e.msg,
    }));
    return res.status(400).json({
      success: false,
      message: errors[0].message,
      errors,
    });
  }
  next();
}

module.exports = { validateRequest };
