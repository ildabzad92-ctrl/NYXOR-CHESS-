
const { Chess } = require("chess.js");

function setupChess(io, app) {
  const readJSON = app.locals.readJSON;
  const writeJSON = app.locals.writeJSON;

  const clocks = new Map();

  function getGames() {
    return readJSON("games.json");
  }

  function saveGames(games) {
    writeJSON("games.json", games);
  }

  function findGame(id) {
    return getGames().find(g => g.id === id);
  }

  function getPlayerColor(game, userId) {
    if (game.whiteId === userId) return "white";
    if (game.blackId === userId) return "black";
    return null;
  }

  function finishGame(game, result, reason) {
    if (game.status !== "active") return;

    game.status = "finished";
    game.result = result;
    game.reason = reason;
    game.finishedAt = new Date().toISOString();

    const games = getGames();
    const index = games.findIndex(g => g.id === game.id);

    if (index !== -1) {
      games[index] = game;
      saveGames(games);
    }

    io.to(`game:${game.id}`).emit("game:finished", {
      result,
      reason
    });

    const timer = clocks.get(game.id);

    if (timer) clearInterval(timer);

    clocks.delete(game.id);
  }

  function startClock(game) {
    if (clocks.has(game.id)) return;

    clocks.set(game.id, setInterval(() => {
      const games = getGames();
      const current = games.find(g => g.id === game.id);

      if (!current || current.status !== "active") {
        clearInterval(clocks.get(game.id));
        clocks.delete(game.id);
        return;
      }

      const color = current.turn;

      current.remaining[color]--;

      if (current.remaining[color] <= 0) {
        current.remaining[color] = 0;

        const winner = color === "white" ? "black" : "white";

        const index = games.findIndex(g => g.id === game.id);
        games[index] = current;
        saveGames(games);

        finishGame(current, winner, "timeout");
        return;
      }

      const index = games.findIndex(g => g.id === game.id);
      games[index] = current;
      saveGames(games);

      io.to(`game:${game.id}`).emit("clock:update", {
        remaining: current.remaining,
        turn: current.turn
      });
    }, 1000));
  }

  io.on("connection", socket => {
    socket.on("player:online", userId => {
      if (typeof userId !== "string") return;

      const token = socket.handshake.auth?.token;
      if (!token) return;

      try {
        const jwt = require("jsonwebtoken");
        const payload = jwt.verify(
          token,
          process.env.JWT_SECRET
        );

        if (payload.id !== userId) return;

        socket.join(`user:${userId}`);
        socket.data.userId = userId;
      } catch {
        return;
      }
    });

    socket.on("game:join", ({ gameId }) => {
      const userId = socket.data.userId;
      if (!userId || typeof gameId !== "string") return;

      const game = findGame(gameId);
      if (!game || game.status !== "active") return;

      if (!getPlayerColor(game, userId)) return;

      socket.join(`game:${gameId}`);

      socket.emit("game:state", {
        fen: game.fen,
        turn: game.turn,
        remaining: game.remaining,
        whiteId: game.whiteId,
        blackId: game.blackId
      });

      startClock(game);
    });

    socket.on("game:move", ({ gameId, from, to, promotion }) => {
      const userId = socket.data.userId;
      if (!userId) return;

      const games = getGames();
      const game = games.find(g =>
        g.id === gameId && g.status === "active"
      );

      if (!game) return;

      const color = getPlayerColor(game, userId);

      if (!color || color !== game.turn) {
        socket.emit("game:error", "نوبت تو نیست.");
        return;
      }

      try {
        const chess = new Chess(game.fen);

        const move = chess.move({
          from,
          to,
          promotion: promotion || "q"
        });

        if (!move) return;

        game.fen = chess.fen();
        game.turn = chess.turn() === "w" ? "white" : "black";

        game.moves = game.moves || [];
        game.moves.push(move.san);

        if (chess.isCheckmate()) {
          finishGame(game, color, "checkmate");
          return;
        }

        if (chess.isDraw()) {
          finishGame(game, "draw", "draw");
          return;
        }

        const index = games.findIndex(g => g.id === game.id);
        games[index] = game;
        saveGames(games);

        io.to(`game:${gameId}`).emit("game:moved", {
          fen: game.fen,
          move: move.san,
          turn: game.turn,
          remaining: game.remaining
        });

      } catch {
        socket.emit("game:error", "حرکت نامعتبر است.");
      }
    });

    socket.on("disconnect", () => {
      console.log("Player disconnected:", socket.id);
    });
  });
}

module.exports = setupChess;
