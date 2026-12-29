
const express = require("express");
const http = require("http");
const path = require("path");
const fs = require("fs");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");

app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public")));

function prepareStorage() {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  for (const file of ["users.json", "games.json"]) {
    const filePath = path.join(DATA_DIR, file);

    if (!fs.existsSync(filePath)) {
      fs.writeFileSync(filePath, "[]", "utf8");
    }
  }
}

prepareStorage();

function readJSON(file) {
  return JSON.parse(
    fs.readFileSync(path.join(DATA_DIR, file), "utf8")
  );
}

function writeJSON(file, data) {
  const filePath = path.join(DATA_DIR, file);
  const tempPath = filePath + ".tmp";

  fs.writeFileSync(
    tempPath,
    JSON.stringify(data, null, 2),
    "utf8"
  );

  fs.renameSync(tempPath, filePath);
}

app.locals.io = io;
app.locals.readJSON = readJSON;
app.locals.writeJSON = writeJSON;
app.locals.dataDir = DATA_DIR;

app.get("/api/status", (req, res) => {
  res.json({
    name: "Chess Online",
    status: "online",
    version: "1.0.0"
  });
});

app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

io.on("connection", (socket) => {
  console.log("Player connected:", socket.id);

  socket.on("disconnect", () => {
    console.log("Player disconnected:", socket.id);
  });
});

app.use((req, res) => {
  res.status(404).json({
    error: "Not found"
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Chess Online running on port ${PORT}`);
});
