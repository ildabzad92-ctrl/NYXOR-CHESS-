
const { Chess } = require("chess.js");
const jwt = require("jsonwebtoken");

function setupChess(io, app) {
  const readJSON = app.locals.readJSON;
  const writeJSON = app.locals.writeJSON;

  const clocks = new Map();

  function getGames() {
    return readJSON("games.json") || [];
  }

  function saveGames(games) {
    writeJSON("games.json", games);
  }

  function findGame(id) {
    return getGames().find(game => game.id === id);
  }

  function getPlayerColor(game, userId) {
    if (String(game.whiteId) === String(userId)) return "white";
    if (String(game.blackId) === String(userId)) return "black";
    return null;
  }

  function stopClock(gameId) {
    const timer = clocks.get(gameId);

    if (timer) {
      clearInterval(timer);
      clocks.delete(gameId);
    }
  }

  function saveGame(game) {
    const games = getGames();
    const index = games.findIndex(item => item.id === game.id);

    if (index === -1) return false;

    games[index] = game;
    saveGames(games);
    return true;
  }

  function finishGame(game, result, reason) {
    if (!game || game.status !== "active") return;

    game.status = "finished";
    game.result = result;
    game.reason = reason;
    game.finishedAt = new Date().toISOString();

    saveGame(game);

    io.to(`game:${game.id}`).emit("game:finished", {
      result,
      reason,
      remaining: game.remaining
    });

    stopClock(game.id);
  }

  function startClock(game) {
    if (clocks.has(game.id)) return;

    if (!game.remaining) {
      const initialTime = Number(game.time || 5) * 60;

      game.remaining = {
        white: initialTime,
        black: initialTime
      };

      saveGame(game);
    }

    let lastUpdate = Date.now();

    const timer = setInterval(() => {
      const current = findGame(game.id);

      if (!current || current.status !== "active") {
        stopClock(game.id);
        return;
      }

      if (!current.remaining) {
        current.remaining = {
          white: Number(current.time || 5) * 60,
          black: Number(current.time || 5) * 60
        };
      }

      const now = Date.now();
      const elapsed = Math.max(1, Math.floor((now - lastUpdate) / 1000));
      lastUpdate = now;

      const color = current.turn;

      current.remaining[color] = Math.max(
        0,
        Number(current.remaining[color] || 0) - elapsed
      );

      if (current.remaining[color] <= 0) {
        const winner = color === "white" ? "black" : "white";

        finishGame(current, winner, "timeout");
        return;
      }

      saveGame(current);

      io.to(`game:${current.id}`).emit("clock:update", {
        remaining: current.remaining,
        turn: current.turn
      });
    }, 1000);

    clocks.set(game.id, timer);
  }

  io.on("connection", socket => {

    // شناسایی بازیکن و ورود به اتاق شخصی
    socket.on("player:online", userId => {
      if (typeof userId !== "string") return;

      const token = socket.handshake.auth?.token;
      if (!token) return;

      try {
        const payload = jwt.verify(token, process.env.JWT_SECRET);
        const authenticatedId = String(payload.id || payload.userId || "");

        if (!authenticatedId || authenticatedId !== userId) {
          return;
        }

        socket.data.userId = authenticatedId;
        socket.join(`user:${authenticatedId}`);

        socket.emit("player:ready", {
          userId: authenticatedId
        });

      } catch (error) {
        socket.emit("game:error", "احراز هویت ناموفق بود.");
      }
    });

    // ورود بازیکن به اتاق مسابقه
    socket.on("game:join", data => {
      const userId = socket.data.userId;
      const gameId = data?.gameId;

      if (!userId || typeof gameId !== "string") return;

      const game = findGame(gameId);

      if (!game || game.status !== "active") {
        socket.emit("game:error", "بازی پیدا نشد یا تمام شده است.");
        return;
      }

      const color = getPlayerColor(game, userId);

      if (!color) {
        socket.emit("game:error", "اجازه ورود به این بازی را نداری.");
        return;
      }

      socket.join(`game:${gameId}`);

      socket.emit("game:state", {
        gameId: game.id,
        fen: game.fen,
        turn: game.turn,
        remaining: game.remaining,
        whiteId: game.whiteId,
        blackId: game.blackId,
        yourColor: color,
        status: game.status
      });

      startClock(game);
    });

    // دریافت و بررسی حرکت
    socket.on("game:move", data => {
      const userId = socket.data.userId;

      if (!userId) return;

      const gameId = data?.gameId;
      const from = data?.from;
      const to = data?.to;
      const promotion = data?.promotion || "q";

      if (
        typeof gameId !== "string" ||
        typeof from !== "string" ||
        typeof to !== "string"
      ) {
        socket.emit("game:error", "اطلاعات حرکت معتبر نیست.");
        return;
      }

      const games = getGames();
      const game = games.find(item =>
        item.id === gameId && item.status === "active"
      );

      if (!game) {
        socket.emit("game:error", "بازی فعال پیدا نشد.");
        return;
      }

      const color = getPlayerColor(game, userId);

      if (!color) {
        socket.emit("game:error", "تو بازیکن این مسابقه نیستی.");
        return;
      }

      if (color !== game.turn) {
        socket.emit("game:error", "نوبت تو نیست.");
        return;
      }

      try {
        const chess = new Chess(game.fen);

        const move = chess.move({
          from,
          to,
          promotion
        });

        if (!move) {
          socket.emit("game:error", "حرکت نامعتبر است.");
          return;
        }

        game.fen = chess.fen();
        game.turn = chess.turn() === "w" ? "white" : "black";

        game.moves = game.moves || [];

        game.moves.push({
          san: move.san,
          from: move.from,
          to: move.to,
          color: move.color,
          timestamp: Date.now()
        });

        // پایان بازی با مات
        if (chess.isCheckmate()) {
          finishGame(game, color, "checkmate");
          return;
        }

        // پایان بازی با مساوی
        if (chess.isDraw()) {
          finishGame(game, "draw", "draw");
          return;
        }

        // ذخیره وضعیت جدید
        saveGames(game);

        // ارسال حرکت به هر دو بازیکن
        io.to(`game:${gameId}`).emit("game:moved", {
          fen: game.fen,
          move: move.san,
          from: move.from,
          to: move.to,
          turn: game.turn,
          remaining: game.remaining,
          check: chess.isCheck()
        });

      } catch (error) {
        socket.emit("game:error", "حرکت نامعتبر است.");
      }
    });

    socket.on("disconnect", () => {
      console.log("Player disconnected:", socket.id);
    });
  });
}

module.exports = setupChess;
