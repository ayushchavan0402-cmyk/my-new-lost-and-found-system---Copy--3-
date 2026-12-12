const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const User = require("../models/User");

function signToken(user) {
  return jwt.sign(
    {
      id: user._id,
      role: user.role,
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function setAuthCookie(res, token) {
  res.cookie("lf_token", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

const DEFAULT_STUDENT_PASSWORD = "1234";

/**
 * POST /api/auth/register
 * Public registration creates a Student account with PRN, name, and default password 1234.
 */
exports.register = async (req, res, next) => {
  try {
    const {
      name,
      prn,
      email = "",
      phone = "",
      department = "",
      year = "",
    } = req.body;

    const normalizedPrn = String(prn || "").trim().toUpperCase();
    const normalizedEmail = String(email || "").trim().toLowerCase();

    const conflictFilters = [{ prn: normalizedPrn }];
    if (normalizedEmail) {
      conflictFilters.push({ email: normalizedEmail });
    }

    const existingUser = await User.findOne({ $or: conflictFilters });

    if (existingUser) {
      const conflictField =
        normalizedEmail && existingUser.email === normalizedEmail
          ? "email"
          : "PRN";
      return res.status(409).json({
        success: false,
        message: `An account with this ${conflictField} already exists.`,
      });
    }

    const hashedPassword = await bcrypt.hash(DEFAULT_STUDENT_PASSWORD, 10);

    const userPayload = {
      name: String(name || "").trim(),
      prn: normalizedPrn,
      phone: String(phone || "").trim(),
      department: String(department || "").trim(),
      year: String(year || "").trim(),
      password: hashedPassword,
      role: "student",
      mustChangePassword: true,
    };
    if (normalizedEmail) {
      userPayload.email = normalizedEmail;
    }

    const user = await User.create(userPayload);
    const token = signToken(user);
    setAuthCookie(res, token);

    res.status(201).json({
      success: true,
      message: "Registration successful",
      data: {
        token,
        user: user.toJSON(),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/login
 * Authenticate with PRN (primary) or Email (fallback) and password.
 */
exports.login = async (req, res, next) => {
  try {
    const rawIdentifier =
      req.body.prn ?? req.body.identifier ?? req.body.email ?? "";
    const identifier = String(rawIdentifier).trim();
    const password =
      typeof req.body.password === "string"
        ? req.body.password
        : String(req.body.password ?? "");

    if (!identifier || !password) {
      return res.status(400).json({
        success: false,
        message: "PRN number and password are required.",
      });
    }

    const query = identifier.includes("@")
      ? { email: identifier.toLowerCase() }
      : { $or: [{ prn: identifier.toUpperCase() }, { prn: identifier }] };

    const user = await User.findOne(query).select("+password");

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    if (user.isBanned) {
      return res.status(403).json({
        success: false,
        message: "Your account has been suspended by an administrator.",
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials",
      });
    }

    const token = signToken(user);
    setAuthCookie(res, token);

    res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        token,
        user: user.toJSON(),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/change-password
 * Allow authenticated user to replace default or current password.
 */
exports.changePassword = async (req, res, next) => {
  try {
    const currentPassword =
      typeof req.body.currentPassword === "string"
        ? req.body.currentPassword
        : String(req.body.currentPassword ?? "");
    const newPassword =
      typeof req.body.newPassword === "string"
        ? req.body.newPassword
        : String(req.body.newPassword ?? "");

    const user = await User.findById(req.user._id).select("+password");
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found.",
      });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect.",
      });
    }

    if (newPassword === currentPassword) {
      return res.status(400).json({
        success: false,
        message: "New password must be different from your current password.",
      });
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      {
        $set: {
          password: passwordHash,
          mustChangePassword: false,
        },
      },
      { returnDocument: "after" }
    );

    res.status(200).json({
      success: true,
      message: "Password updated successfully.",
      data: {
        user: updatedUser.toJSON(),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/auth/profile
 */
exports.profile = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      message: "Profile fetched",
      data: {
        user: req.user,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/logout
 */
exports.logout = async (_req, res) => {
  res.clearCookie("lf_token", { path: "/" });
  res.status(200).json({
    success: true,
    message: "Logged out successfully",
    data: null,
  });
};
