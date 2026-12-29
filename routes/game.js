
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
    req.userId = decoded.id || decoded.userId;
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

router.post("/challenge", auth, (req, res) => {
  const { opponentId, color, time } = req.body;

  if (!opponentId || !["white", "black", "random"].includes(color)) {
    return res.status(400).json({ error: "اطلاعات درخواست معتبر نیست." });
  }

  if (![1, 3, 5, 10, 15, 30].includes(Number(time))) {
    return res.status(400).json({ error: "زمان بازی معتبر نیست." });
  }

  if (String(opponentId) === String(req.userId)) {
    return res.status(400).json({ error: "نمی‌توانی به خودت درخواست بدهی." });
  }

  const users = readUsers(req);
  const opponent = users.find(
    user => String(user.id) === String(opponentId)
  );

  if (!opponent) {
    return res.status(404).json({ error: "حریف پیدا نشد." });
  }

  const games = readGames(req);

  const alreadyPending = games.some(game =>
    game.status === "pending" &&
    (
      (String(game.challengerId) === String(req.userId) &&
       String(game.opponentId) === String(opponentId)) ||
      (String(game.challengerId) === String(opponentId) &&
       String(game.opponentId) === String(req.userId))
    )
  );

  if (alreadyPending) {
    return res.status(409).json({ error: "درخواست بازی قبلاً ارسال شده." });
  }

  const game = {
    id: randomUUID(),
    challengerId: req.userId,
    opponentId: String(opponentId),
    requestedColor: color,
    time: Number(time),
    status: "pending",
    createdAt: Date.now()
  };

  games.push(game);
  writeGames(req, games);

  const io = req.app.locals.io;
  io.to("user:" + opponentId).emit("challenge:received", {
    id: game.id,
    challengerId: req.userId,
    time: game.time,
    color: game.requestedColor
  });

  res.json({ message: "درخواست بازی ارسال شد.", game });
});

router.get("/incoming", auth, (req, res) => {
  const games = readGames(req);

  const incoming = games.filter(game =>
    game.status === "pending" &&
    String(game.opponentId) === String(req.userId)
  );

  res.json({ games: incoming });
});

router.post("/:id/accept", auth, (req, res) => {
  const games = readGames(req);
  const game = games.find(item => item.id === req.params.id);

  if (!game || game.status !== "pending") {
    return res.status(404).json({ error: "درخواست بازی پیدا نشد." });
  }

  if (String(game.opponentId) !== String(req.userId)) {
    return res.status(403).json({ error: "این درخواست برای تو نیست." });
  }

  const challenger = readUsers(req).find(
    user => String(user.id) === String(game.challengerId)
  );

  if (!challenger) {
    return res.status(404).json({ error: "بازیکن درخواست‌دهنده پیدا نشد." });
  }

  const challengerColor = game.requestedColor === "random"
    ? (Math.random() < 0.5 ? "white" : "black")
    : game.requestedColor;

  game.whiteId = challengerColor === "white"
    ? game.challengerId
    : game.opponentId;

  game.blackId = challengerColor === "black"
    ? game.challengerId
    : game.opponentId;

  game.status = "active";
  game.fen = new Chess().fen();
  game.turn = "white";
  game.whiteTime = game.time * 60;
  game.blackTime = game.time * 60;
  game.lastClockUpdate = Date.now();

  writeGames(req, games);

  const io = req.app.locals.io;

  io.to("user:" + game.challengerId).emit("challenge:accepted", {
    gameId: game.id
  });

  io.to("user:" + game.opponentId).emit("challenge:accepted", {
    gameId: game.id
  });

  res.json({ message: "بازی شروع شد.", game });
});

router.post("/:id/reject", auth, (req, res) => {
  const games = readGames(req);
  const game = games.find(item => item.id === req.params.id);

  if (!game || game.status !== "pending") {
    return res.status(404).json({ error: "درخواست پیدا نشد." });
  }

  if (String(game.opponentId) !== String(req.userId)) {
    return res.status(403).json({ error: "اجازه رد این درخواست را نداری." });
  }

  game.status = "rejected";
  game.rejectedAt = Date.now();

  writeGames(req, games);

  res.json({ message: "درخواست رد شد." });
});

module.exports = router;
