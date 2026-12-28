const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false }, maxHttpBufferSize: 1024 * 1024 });
const PORT = process.env.PORT || 3000;
const ROOM_LIMIT = 50;
const roomMembers = new Map(Array.from({length: 5}, (_, i) => [`${i+1}`, new Set()]));
const getRoomCounts = () => Object.fromEntries([...roomMembers].map(([room, members]) => [room, members.size]));

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => res.json({ ok: true }));

io.on("connection", socket => {
  socket.emit("roomCounts", getRoomCounts());
  socket.on("joinRoom", ({ name, room, adminPassword }, reply = () => {}) => {
    name = String(name || "").trim().slice(0, 24);
    room = String(room || "");
    if (!name) return reply({ ok: false, error: "Bir takma ad yazmalısın." });

    const isAdminName = name.toLocaleLowerCase("tr-TR") === "hako(admin)";
    const containsAdmin = name.toLocaleLowerCase("tr-TR").includes("admin");
    if (containsAdmin && !isAdminName) {
      return reply({ ok: false, error: "Admin kelimesini içeren takma adlar kullanılamaz." });
    }
    if (isAdminName) {
      const configuredPassword = process.env.ADMIN_PASSWORD;
      if (!configuredPassword) {
        return reply({ ok: false, error: "Admin girişi henüz ayarlanmadı. Site yöneticisi Render ayarlarını kontrol etmeli." });
      }
      if (String(adminPassword || "") !== configuredPassword) {
        return reply({ ok: false, error: "Admin şifresi yanlış." });
      }
    }
    if (!roomMembers.has(room)) return reply({ ok: false, error: "Geçersiz oda." });
    if (socket.data.room) return reply({ ok: false, error: "Zaten bir odadasın." });

    const members = roomMembers.get(room);
    if (members.size >= ROOM_LIMIT) return reply({ ok: false, error: "Bu oda dolu. Başka bir oda seç." });

    socket.data.name = isAdminName ? "Hako(Admin)" : name;
    socket.data.isAdmin = isAdminName;
    socket.data.room = room;
    members.add(socket.id);
    socket.join(room);

    reply({ ok: true, room, count: members.size, limit: ROOM_LIMIT });
    socket.to(room).emit("notice", `${name} sohbete katıldı.`);
    io.to(room).emit("roomCount", members.size);
    io.emit("roomCounts", getRoomCounts());
  });

  socket.on("chatMessage", raw => {
    const room = socket.data.room;
    if (!room) return;
    const message = String(raw || "").trim().slice(0, 1000);
    if (!message) return;
    io.to(room).emit("chatMessage", {
      name: socket.data.name,
      isAdmin: socket.data.isAdmin === true,
      message,
      time: new Date().toISOString()
    });
  });

  socket.on("audioMessage", ({ audio, mimeType } = {}) => {
    const room = socket.data.room;
    if (!room) return;
    if (!Buffer.isBuffer(audio) || audio.length === 0 || audio.length > 512 * 1024) {
      socket.emit("audioError", "Ses kaydı en fazla 512 KB olabilir. Daha kısa bir kayıt yap.");
      return;
    }
    const allowedTypes = ["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg"];
    const safeMimeType = String(mimeType || "").split(";")[0].toLowerCase();
    if (!allowedTypes.includes(safeMimeType)) {
      socket.emit("audioError", "Bu ses biçimi desteklenmiyor. Başka bir tarayıcı dene.");
      return;
    }
    io.to(room).emit("audioMessage", {
      name: socket.data.name,
      isAdmin: socket.data.isAdmin === true,
      audio,
      mimeType: safeMimeType,
      time: new Date().toISOString()
    });
  });

  socket.on("disconnect", () => {
    const room = socket.data.room;
    if (!room) return;
    roomMembers.get(room).delete(socket.id);
    socket.to(room).emit("notice", `${socket.data.name} sohbetten ayrıldı.`);
    io.to(room).emit("roomCount", roomMembers.get(room).size);
    io.emit("roomCounts", getRoomCounts());
  });
});

server.listen(PORT, "0.0.0.0", () => console.log(`Anon Chat listening on ${PORT}`));


