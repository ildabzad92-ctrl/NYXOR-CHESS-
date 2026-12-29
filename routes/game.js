
const express = require("express");
const { randomUUID } = require("crypto");
const jwt = require("jsonwebtoken");
const { Chess } = require("chess.js");

const router = express.Router();

function auth(req, res, next) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ")
      ? header.slice(7)
      : "";

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = String(decoded.id || decoded.userId);

    if (!req.userId || req.userId === "undefined") {
      return res.status(401).json({ error: "حساب کاربری معتبر نیست." });
    }

    next();
  } catch {
    res.status(401).json({ error: "ابتدا وارد حساب شو." });
  }
}

function readGames(req) {
  return req.app.locals.readJSON("games.json");
}

function writeGames(req, games) {
  req.app.locals.writeJSON("games.json", games);
}

function readUsers(req) {
  return req.app.locals.readJSON("users.json");
}

// ارسال درخواست بازی
router.post("/challenge", auth, (req, res) => {
  const { opponentId, color, time } = req.body;

  if (!opponentId || !["white", "black", "random"].includes(color)) {
    return res.status(400).json({
      error: "اطلاعات درخواست معتبر نیست."
    });
  }

  if (![1, 3, 5, 10, 15, 30].includes(Number(time))) {
    return res.status(400).json({
      error: "زمان بازی معتبر نیست."
    });
  }

  const targetId = String(opponentId);

  if (targetId === req.userId) {
    return res.status(400).json({
      error: "نمی‌توانی به خودت درخواست بدهی."
    });
  }

  const users = readUsers(req);
  const opponent = users.find(
    user => String(user.id) === targetId
  );

  if (!opponent) {
    return res.status(404).json({
      error: "حریف پیدا نشد."
    });
  }

  const games = readGames(req);

  const alreadyPending = games.some(game =>
    game.status === "pending" &&
    (
      (String(game.challengerId) === req.userId &&
       String(game.opponentId) === targetId) ||
      (String(game.challengerId) === targetId &&
       String(game.opponentId) === req.userId)
    )
  );

  if (alreadyPending) {
    return res.status(409).json({
      error: "درخواست بازی قبلاً ارسال شده."
    });
  }

  const game = {
    id: randomUUID(),
    challengerId: req.userId,
    opponentId: targetId,
    requestedColor: color,
    time: Number(time),
    status: "pending",
    createdAt: Date.now()
  };

  games.push(game);
  writeGames(req, games);

  const io = req.app.locals.io;

  if (io) {
    io.to("user:" + targetId).emit("challenge:received", {
      id: game.id,
      challengerId: req.userId,
      time: game.time,
      color: game.requestedColor
    });
  }

  res.json({
    message: "درخواست بازی ارسال شد.",
    game
  });
});

// دریافت درخواست‌های ورودی
router.get("/incoming", auth, (req, res) => {
  const games = readGames(req);

  const incoming = games.filter(game =>
    game.status === "pending" &&
    String(game.opponentId) === req.userId
  );

  res.json({ games: incoming });
});

// قبول درخواست و شروع بازی
router.post("/:id/accept", auth, (req, res) => {
  const games = readGames(req);
  const game = games.find(item => item.id === req.params.id);

  if (!game || game.status !== "pending") {
    return res.status(404).json({
      error: "درخواست بازی پیدا نشد."
    });
  }

  if (String(game.opponentId) !== req.userId) {
    return res.status(403).json({
      error: "این درخواست برای تو نیست."
    });
  }

  const users = readUsers(req);

  const challenger = users.find(
    user => String(user.id) === String(game.challengerId)
  );

  if (!challenger) {
    return res.status(404).json({
      error: "بازیکن درخواست‌دهنده پیدا نشد."
    });
  }

  // تعیین رنگ بازیکن درخواست‌دهنده
  const challengerColor = game.requestedColor === "random"
    ? (Math.random() < 0.5 ? "white" : "black")
    : game.requestedColor;

  game.whiteId = challengerColor === "white"
    ? String(game.challengerId)
    : String(game.opponentId);

  game.blackId = challengerColor === "black"
    ? String(game.challengerId)
    : String(game.opponentId);

  // آماده‌سازی بازی
  const initialTime = Number(game.time) * 60;

  game.status = "active";
  game.fen = new Chess().fen();
  game.turn = "white";

  // ساختار مورد نیاز سیستم ساعت
  game.remaining = {
    white: initialTime,
    black: initialTime
  };

  game.moves = [];
  game.startedAt = Date.now();
  game.lastClockUpdate = Date.now();

  // ذخیره بازی
  writeGames(req, games);

  const io = req.app.locals.io;

  if (io) {
    io.to("user:" + game.challengerId).emit("challenge:accepted", {
      gameId: game.id
    });

    io.to("user:" + game.opponentId).emit("challenge:accepted", {
      gameId: game.id
    });
  }

  res.json({
    message: "بازی شروع شد.",
    game
  });
});

// رد درخواست بازی
router.post("/:id/reject", auth, (req, res) => {
  const games = readGames(req);
  const game = games.find(item => item.id === req.params.id);

  if (!game || game.status !== "pending") {
    return res.status(404).json({
      error: "درخواست پیدا نشد."
    });
  }

  if (String(game.opponentId) !== req.userId) {
    return res.status(403).json({
      error: "اجازه رد این درخواست را نداری."
    });
  }

  game.status = "rejected";
  game.rejectedAt = Date.now();

  writeGames(req, games);

  res.json({
    message: "درخواست رد شد."
  });
});

module.exports = router;
