
const token = localStorage.getItem("chessToken");

if (!token) {
  window.location.href = "/login.html";
  throw new Error("Login required");
}

// خواندن شناسه کاربر از توکن
function getUserIdFromToken(token) {
  try {
    const payload = token.split(".")[1];
    const normalized = payload
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const decoded = JSON.parse(
      decodeURIComponent(
        atob(normalized)
          .split("")
          .map(c =>
            "%" + c.charCodeAt(0).toString(16).padStart(2, "0")
          )
          .join("")
      )
    );

    return decoded.id || decoded.userId;
  } catch {
    return null;
  }
}

const currentUserId = getUserIdFromToken(token);

const socket = io({
  auth: { token }
});

let currentGameId = new URLSearchParams(location.search).get("game");

function showMessage(message) {
  const element = document.getElementById("status");
  if (element) element.textContent = message;
}

// اتصال بازیکن
socket.on("connect", () => {
  if (!currentUserId) {
    showMessage("شناسه حساب پیدا نشد.");
    return;
  }

  socket.emit("player:online", String(currentUserId));

  if (currentGameId) {
    joinGame(currentGameId);
  }
});

socket.on("connect_error", error => {
  showMessage("خطا در اتصال به سرور: " + error.message);
});

// دریافت درخواست بازی
socket.on("challenge:received", challenge => {
  const accepted = confirm(
    "یک درخواست بازی از آیدی " +
    challenge.challengerId +
    " دریافت کردی. قبول می‌کنی؟"
  );

  if (accepted) {
    acceptChallenge(challenge.id);
  } else {
    rejectChallenge(challenge.id);
  }
});

// قبول درخواست
async function acceptChallenge(challengeId) {
  try {
    const response = await fetch(
      `/api/game/${encodeURIComponent(challengeId)}/accept`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token
        }
      }
    );

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "قبول درخواست ناموفق بود");
    }

    const gameId = data.game.id;

    window.location.href =
      "/board.html?game=" + encodeURIComponent(gameId);

  } catch (error) {
    alert(error.message);
  }
}

// رد درخواست
async function rejectChallenge(challengeId) {
  try {
    await fetch(
      `/api/game/${encodeURIComponent(challengeId)}/reject`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + token
        }
      }
    );
  } catch (error) {
    console.error("Reject error:", error);
  }
}

// درخواست پذیرفته شد
socket.on("challenge:accepted", data => {
  if (!data.gameId) return;

  window.location.href =
    "/board.html?game=" + encodeURIComponent(data.gameId);
});

// ورود به اتاق بازی
function joinGame(gameId) {
  currentGameId = gameId;

  socket.emit("game:join", {
    gameId: gameId
  });
}

// دریافت وضعیت اولیه صفحه
socket.on("game:state", game => {
  if (game.fen && typeof showPosition === "function") {
    showPosition(game.fen);
  }

  updateClocks(game.remaining);

  showMessage(
    game.turn === "white"
      ? "نوبت سفید"
      : "نوبت سیاه"
  );
});

// دریافت حرکت جدید
socket.on("game:moved", data => {
  if (data.fen && typeof showPosition === "function") {
    showPosition(data.fen);
  }

  updateClocks(data.remaining);

  showMessage(
    data.turn === "white"
      ? "نوبت سفید"
      : "نوبت سیاه"
  );
});

// دریافت ساعت
socket.on("clock:update", data => {
  updateClocks(data.remaining);

  showMessage(
    data.turn === "white"
      ? "نوبت سفید"
      : "نوبت سیاه"
  );
});

// نمایش ساعت‌ها
function updateClocks(remaining) {
  if (!remaining) return;

  const white = document.getElementById("whiteClock");
  const black = document.getElementById("blackClock");

  function format(seconds) {
    const value = Math.max(0, Number(seconds) || 0);
    const minutes = Math.floor(value / 60);
    const secs = value % 60;

    return (
      String(minutes).padStart(2, "0") +
      ":" +
      String(secs).padStart(2, "0")
    );
  }

  if (white) white.textContent = format(remaining.white);
  if (black) black.textContent = format(remaining.black);
}

// ارسال حرکت
function sendMove(from, to, promotion = "q") {
  if (!currentGameId) {
    showMessage("بازی انتخاب نشده است.");
    return;
  }

  socket.emit("game:move", {
    gameId: currentGameId,
    from,
    to,
    promotion
  });
}

// خطاهای حرکت
socket.on("game:error", error => {
  showMessage(
    typeof error === "string"
      ? error
      : "حرکت نامعتبر است."
  );
});

// پایان بازی
socket.on("game:finished", result => {
  updateClocks({ white: 0, black: 0 });

  let message = "بازی تمام شد.";

  if (result.result === "draw") {
    message += " نتیجه: مساوی";
  } else {
    message += " برنده: " +
      (result.result === "white" ? "سفید" : "سیاه");
  }

  showMessage(message);
  alert(message);
});

// قطع اتصال
socket.on("disconnect", () => {
  showMessage("اتصال قطع شد؛ در حال اتصال مجدد...");
});
