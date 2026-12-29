
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const rateLimit = require("express-rate-limit");

const router = express.Router();

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET must be set and at least 32 characters long.");
}

const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "تعداد تلاش‌ها زیاد است. بعداً امتحان کن." }
});

function getUsers(req) {
  return req.app.locals.readJSON("users.json");
}

function saveUsers(req, users) {
  req.app.locals.writeJSON("users.json", users);
}

function createToken(user) {
  return jwt.sign(
    { id: user.id },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
}

function authenticate(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ")
    ? header.slice(7)
    : "";

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = getUsers(req).find(u => u.id === payload.id);

    if (!user) {
      return res.status(401).json({ error: "حساب پیدا نشد." });
    }

    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: "ورود معتبر نیست." });
  }
}

router.post("/register", authLimit, async (req, res) => {
  try {
    const { id, name, password } = req.body;

    if (
      typeof id !== "string" ||
      typeof name !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({ error: "اطلاعات ناقص است." });
    }

    const playerId = id.trim().toLowerCase();
    const playerName = name.trim();

    if (!/^[a-z0-9_]{3,20}$/.test(playerId)) {
      return res.status(400).json({
        error: "آیدی باید ۳ تا ۲۰ حرف انگلیسی، عدد یا _ باشد."
      });
    }

    if (playerName.length < 2 || playerName.length > 30) {
      return res.status(400).json({
        error: "نام باید بین ۲ تا ۳۰ کاراکتر باشد."
      });
    }

    if (password.length < 8 || password.length > 72) {
      return res.status(400).json({
        error: "رمز باید حداقل ۸ و حداکثر ۷۲ کاراکتر باشد."
      });
    }

    const users = getUsers(req);

    if (users.some(u => u.id === playerId)) {
      return res.status(409).json({
        error: "این آیدی قبلاً ثبت شده است."
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    const user = {
      id: playerId,
      name: playerName,
      passwordHash,
      rating: 1200,
      games: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      createdAt: new Date().toISOString()
    };

    users.push(user);
    saveUsers(req, users);

    res.status(201).json({
      message: "ثبت‌نام موفق بود.",
      token: createToken(user),
      user: {
        id: user.id,
        name: user.name,
        rating: user.rating
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "خطای سرور." });
  }
});

router.post("/login", authLimit, async (req, res) => {
  try {
    const { id, password } = req.body;

    if (typeof id !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "اطلاعات ورود ناقص است." });
    }

    const user = getUsers(req).find(
      u => u.id === id.trim().toLowerCase()
    );

    if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({
        error: "آیدی یا رمز عبور اشتباه است."
      });
    }

    res.json({
      message: "ورود موفق بود.",
      token: createToken(user),
      user: {
        id: user.id,
        name: user.name,
        rating: user.rating
      }
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "خطای سرور." });
  }
});

router.get("/me", authenticate, (req, res) => {
  const { id, name, rating, games, wins, losses, draws } = req.user;

  res.json({ id, name, rating, games, wins, losses, draws });
});

module.exports = { router, authenticate };
