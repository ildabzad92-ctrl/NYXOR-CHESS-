
const token = localStorage.getItem("chessToken");

if (!token) {
  window.location.href = "/login.html";
}

const socket = io({
  auth: { token }
});

let currentGameId = null;

socket.on("connect", () => {
  console.log("Chess server connected");
});

socket.on("connect_error", (error) => {
  console.error("Connection error:", error.message);
});

socket.on("game:finished", (result) => {
  alert("بازی تمام شد: " + JSON.stringify(result));
});

socket.on("game:updated", (game) => {
  console.log("Game updated:", game);
});

socket.on("challenge:received", (challenge) => {
  const accept = confirm(
    "درخواست بازی از آیدی " +
    challenge.challengerId +
    " دریافت شد. قبول می‌کنی؟"
  );

  if (accept) {
    acceptChallenge(challenge.id);
  } else {
    rejectChallenge(challenge.id);
  }
});

async function acceptChallenge(challengeId) {
  try {
    const response = await fetch(
      `/api/game/${challengeId}/accept`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token
        }
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "خطا در قبول درخواست");
    }

    currentGameId = data.game.id;
    window.location.href =
      "/board.html?game=" + encodeURIComponent(currentGameId);

  } catch (error) {
    alert(error.message);
  }
}

async function rejectChallenge(challengeId) {
  try {
    await fetch(`/api/game/${challengeId}/reject`, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + token
      }
    });
  } catch (error) {
    console.error(error);
  }
}

function joinGame(gameId) {
  currentGameId = gameId;
  socket.emit("game:join", gameId);
}

function sendMove(from, to, promotion = "q") {
  if (!currentGameId) {
    alert("بازی انتخاب نشده است.");
    return;
  }

  socket.emit("game:move", {
    gameId: currentGameId,
    from,
    to,
    promotion
  });
}
