
const express = require("express");
const { randomUUID } = require("crypto");
const { authenticate } = require("./auth");

const router = express.Router();

const allowedTimes = [1, 3, 5, 10, 15, 30];

function getGames(req) {
  return req.app.locals.readJSON("games.json");
}

function saveGames(req, games) {
  req.app.locals.writeJSON("games.json", games);
}

// ارسال درخواست بازی
router.post("/challenge", authenticate, (req, res) => {
  const { opponentId, color, time } = req.body;

  if (typeof opponentId !== "string") {
    return res.status(400).json({ error: "آیدی حریف معتبر نیست." });
  }

  const targetId = opponentId.trim().toLowerCase();

  if (targetId === req.user.id) {
    return res.status(400).json({ error: "نمی‌توانی با خودت بازی کنی." });
  }

  if (!["white", "black", "random"].includes(color)) {
    return res.status(400).json({ error: "رنگ انتخابی معتبر نیست." });
  }

  if (!allowedTimes.includes(Number(time))) {
    return res.status(400).json({ error: "زمان بازی معتبر نیست." });
  }

  const users = req.app.locals.readJSON("users.json");

  const opponent = users.find(user => user.id === targetId);

  if (!opponent) {
    return res.status(404).json({ error: "حریف پیدا نشد." });
  }

  const games = getGames(req);

  const pending = games.find(game =>
    game.status === "pending" &&
    (
      game.whiteId === req.user.id ||
      game.blackId === req.user.id
    )
  );

  if (pending) {
    return res.status(409).json({
      error: "یک درخواست بازی در انتظار داری."
    });
  }

  const game = {
    id: randomUUID(),
    challengerId: req.user.id,
    opponentId: targetId,
    requestedColor: color,
    timeMinutes: Number(time),
    status: "pending",
    createdAt: new Date().toISOString()
  };

  games.push(game);
  saveGames(req, games);

  req.app.locals.io.to(`user:${targetId}`).emit(
    "game:challenge",
    {
      gameId: game.id,
      challengerId: req.user.id,
      challengerName: req.user.name,
      color,
      timeMinutes: game.timeMinutes
    }
  );

  res.status(201).json({
    message: "درخواست بازی ارسال شد.",
    gameId: game.id
  });
});

// مشاهده درخواست‌های دریافتی
router.get("/incoming", authenticate, (req, res) => {
  const games = getGames(req);

  const incoming = games.filter(game =>
    game.opponentId === req.user.id &&
    game.status === "pending"
  );

  res.json(incoming);
});

// قبول درخواست بازی
router.post("/:id/accept", authenticate, (req, res) => {
  const games = getGames(req);

  const game = games.find(g =>
    g.id === req.params.id &&
    g.opponentId === req.user.id &&
    g.status === "pending"
  );

  if (!game) {
    return res.status(404).json({
      error: "درخواست بازی پیدا نشد."
    });
  }

  const active = games.some(g =>
    g.status === "active" &&
    (g.whiteId === req.user.id || g.blackId === req.user.id)
  );

  if (active) {
    return res.status(409).json({
      error: "در حال حاضر در یک بازی هستی."
    });
  }

  const challengerActive = games.some(g =>
    g.status === "active" &&
    (
      g.whiteId === game.challengerId ||
      g.blackId === game.challengerId
    )
  );

  if (challengerActive) {
    return res.status(409).json({
      error: "حریف در حال بازی دیگری است."
    });
  }

  let whiteId;
  let blackId;

  if (game.requestedColor === "random") {
    whiteId = Math.random() < 0.5
      ? game.challengerId
      : game.opponentId;

    blackId = whiteId === game.challengerId
      ? game.opponentId
      : game.challengerId;
  } else if (game.requestedColor === "white") {
    whiteId = game.challengerId;
    blackId = game.opponentId;
  } else {
    blackId = game.challengerId;
    whiteId = game.opponentId;
  }

  game.whiteId = whiteId;
  game.blackId = blackId;
  game.status = "active";
  game.startedAt = new Date().toISOString();
  game.turn = "white";
  game.fen = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

  game.remaining = {
    white: game.timeMinutes * 60,
    black: game.timeMinutes * 60
  };

  saveGames(req, games);

  req.app.locals.io.to(`user:${whiteId}`).emit("game:started", game);
  req.app.locals.io.to(`user:${blackId}`).emit("game:started", game);

  res.json({
    message: "بازی شروع شد.",
    game
  });
});

// رد درخواست بازی
router.post("/:id/reject", authenticate, (req, res) => {
  const games = getGames(req);

  const game = games.find(g =>
    g.id === req.params.id &&
    g.opponentId === req.user.id &&
    g.status === "pending"
  );

  if (!game) {
    return res.status(404).json({
      error: "درخواست پیدا نشد."
    });
  }

  game.status = "rejected";
  game.finishedAt = new Date().toISOString();

  saveGames(req, games);

  req.app.locals.io
    .to(`user:${game.challengerId}`)
    .emit("game:rejected", { gameId: game.id });

  res.json({ message: "درخواست رد شد." });
});

module.exports = router;
