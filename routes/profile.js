
const express = require("express");
const { authenticate } = require("./auth");

const router = express.Router();

// پروفایل خود بازیکن
router.get("/", authenticate, (req, res) => {
  const user = req.user;

  res.json({
    id: user.id,
    name: user.name,
    rating: user.rating,
    games: user.games,
    wins: user.wins,
    losses: user.losses,
    draws: user.draws,
    winRate: user.games > 0
      ? Math.round((user.wins / user.games) * 100)
      : 0,
    createdAt: user.createdAt
  });
});

// مشاهده پروفایل بازیکن دیگر با آیدی
router.get("/:id", authenticate, (req, res) => {
  const playerId = req.params.id.toLowerCase();

  const users = req.app.locals.readJSON("users.json");

  const user = users.find(u => u.id === playerId);

  if (!user) {
    return res.status(404).json({
      error: "بازیکن پیدا نشد."
    });
  }

  res.json({
    id: user.id,
    name: user.name,
    rating: user.rating,
    games: user.games,
    wins: user.wins,
    losses: user.losses,
    draws: user.draws
  });
});

module.exports = router;
