const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false } });
const PORT = process.env.PORT || 3000;
const ROOM_LIMIT = 50;
const roomMembers = new Map(Array.from({length: 5}, (_, i) => [`${i+1}`, new Set()]));

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => res.json({ ok: true }));

io.on("connection", socket => {
  socket.on("joinRoom", ({ name, room }, reply = () => {}) => {
    name = String(name || "").trim().slice(0, 24);
    room = String(room || "");
    if (!name) return reply({ ok: false, error: "Bir takma ad yazmalısın." });
    if (!roomMembers.has(room)) return reply({ ok: false, error: "Geçersiz oda." });
    if (socket.data.room) return reply({ ok: false, error: "Zaten bir odadasın." });

    const members = roomMembers.get(room);
    if (members.size >= ROOM_LIMIT) return reply({ ok: false, error: "Bu oda dolu. Başka bir oda seç." });

    socket.data.name = name;
    socket.data.room = room;
    members.add(socket.id);
    socket.join(room);

    reply({ ok: true, room, count: members.size, limit: ROOM_LIMIT });
    socket.to(room).emit("notice", `${name} sohbete katıldı.`);
    io.to(room).emit("roomCount", members.size);
  });

  socket.on("chatMessage", raw => {
    const room = socket.data.room;
    if (!room) return;
    const message = String(raw || "").trim().slice(0, 1000);
    if (!message) return;
    io.to(room).emit("chatMessage", {
      name: socket.data.name,
      message,
      time: new Date().toISOString()
    });
  });

  socket.on("disconnect", () => {
    const room = socket.data.room;
    if (!room) return;
    roomMembers.get(room).delete(socket.id);
    socket.to(room).emit("notice", `${socket.data.name} sohbetten ayrıldı.`);
    io.to(room).emit("roomCount", roomMembers.get(room).size);
  });
});

server.listen(PORT, "0.0.0.0", () => console.log(`Anon Chat listening on ${PORT}`));
