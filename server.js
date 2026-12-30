const express = require("express");
const http = require("http");
const path = require("path");
const { Server } = require("socket.io");
const { AccessToken } = require("livekit-server-sdk");

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false }, maxHttpBufferSize: 1024 * 1024 });
const PORT = process.env.PORT || 3000;
const TEXT_ROOM_LIMIT = 50;
const VOICE_ROOM_LIMIT = 10;
const roomMembers = new Map(Array.from({length: 5}, (_, i) => [`${i+1}`, new Set()]));
const voiceMembers = new Map(Array.from({length: 5}, (_, i) => [`${i+1}`, new Set()]));
const getRoomCounts = () => Object.fromEntries([...roomMembers].map(([room, members]) => [room, members.size]));
const getVoiceCounts = () => Object.fromEntries([...voiceMembers].map(([room, members]) => [room, members.size]));

const NAME_COLORS = ["#4ea8ff","#ff5c5c","#4ade80","#facc15","#c084fc","#fb923c","#f472b6","#22d3ee","#a3e635","#818cf8","#2dd4bf","#e879f9","#d6a77a","#fda4af","#93c5fd","#f1f5f9"];
// Odada en az kullanılan rengi seçer; 16 kişiye kadar herkesin rengi farklı olur.
function pickColor(members) {
  const used = [...members].map(id => io.sockets.sockets.get(id)?.data.color);
  const count = color => used.filter(c => c === color).length;
  return NAME_COLORS.reduce((best, color) => count(color) < count(best) ? color : best);
}

function roomUsers(room) {
  return [...(roomMembers.get(room) || [])].map(id => {
    const s = io.sockets.sockets.get(id);
    return s ? { id, color: s.data.color, name: s.data.name, isAdmin: s.data.isAdmin === true, muted: s.data.muted === true } : null;
  }).filter(Boolean);
}
function publishUsers(room) { io.to(room).emit("users", roomUsers(room)); }

app.use(express.static(path.join(__dirname, "public")));
app.get("/health", (_req, res) => res.json({ ok: true }));

io.on("connection", socket => {
  socket.emit("roomCounts", getRoomCounts());
  socket.emit("voiceCounts", getVoiceCounts());

  socket.on("joinRoom", ({ name, room, adminPassword } = {}, reply = () => {}) => {
    name = String(name || "").trim().slice(0, 24);
    room = String(room || "");
    if (!name) return reply({ ok: false, error: "Bir takma ad yazmalısın." });
    const isAdminName = name.toLocaleLowerCase("tr-TR") === "hako(admin)";
    const containsAdmin = name.toLocaleLowerCase("tr-TR").includes("admin");
    if (containsAdmin && !isAdminName) return reply({ ok: false, error: "Admin kelimesini içeren takma adlar kullanılamaz." });
    if (isAdminName) {
      const configuredPassword = process.env.ADMIN_PASSWORD;
      if (!configuredPassword) return reply({ ok: false, error: "Admin girişi henüz ayarlanmadı. Render ayarlarını kontrol et." });
      if (String(adminPassword || "") !== configuredPassword) return reply({ ok: false, error: "Admin şifresi yanlış." });
    }
    if (!roomMembers.has(room)) return reply({ ok: false, error: "Geçersiz oda." });
    if (socket.data.room) return reply({ ok: false, error: "Zaten bir odadasın." });
    const members = roomMembers.get(room);
    if (members.size >= TEXT_ROOM_LIMIT) return reply({ ok: false, error: "Bu oda dolu. Başka bir oda seç." });
    socket.data.name = isAdminName ? "Hako(Admin)" : name;
    socket.data.isAdmin = isAdminName;
    socket.data.room = room;
    socket.data.muted = false;
    socket.data.blocked = new Set();
    socket.data.color = pickColor(members);
    members.add(socket.id);
    socket.join(room);
    reply({ ok: true, color: socket.data.color, room, count: members.size, limit: TEXT_ROOM_LIMIT });
    socket.to(room).emit("notice", `${socket.data.name} sohbete katıldı.`);
    io.to(room).emit("roomCount", members.size);
    io.emit("roomCounts", getRoomCounts());
    publishUsers(room);
  });

  socket.on("chatMessage", raw => {
    const room = socket.data.room;
    if (!room || socket.data.muted) return;
    const message = String(raw || "").trim().slice(0, 1000);
    if (!message) return;
    io.to(room).emit("chatMessage", { id: `${Date.now()}-${socket.id}`, senderId: socket.id, color: socket.data.color, name: socket.data.name, isAdmin: socket.data.isAdmin === true, message, time: new Date().toISOString() });
  });

  socket.on("audioMessage", ({ audio, mimeType } = {}) => {
    const room = socket.data.room;
    if (!room || socket.data.muted) return;
    if (!Buffer.isBuffer(audio) || audio.length === 0 || audio.length > 512 * 1024) {
      socket.emit("audioError", "Ses kaydı en fazla 512 KB olabilir."); return;
    }
    const allowedTypes = ["audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg"];
    const safeMimeType = String(mimeType || "").split(";")[0].toLowerCase();
    if (!allowedTypes.includes(safeMimeType)) { socket.emit("audioError", "Bu ses biçimi desteklenmiyor."); return; }
    io.to(room).emit("audioMessage", { color: socket.data.color, name: socket.data.name, isAdmin: socket.data.isAdmin === true, audio, mimeType: safeMimeType, time: new Date().toISOString() });
  });

  socket.on("privateMessage", ({ targetId, message } = {}, reply = () => {}) => {
    const room = socket.data.room;
    const target = io.sockets.sockets.get(String(targetId || ""));
    message = String(message || "").trim().slice(0, 500);
    if (!room || !target || target.data.room !== room || !message) return reply({ ok:false, error:"Kullanıcı bulunamadı veya mesaj boş." });
    if (socket.data.blocked?.has(target.id) || target.data.blocked?.has(socket.id)) return reply({ ok:false, error:"Bu kullanıcıyla özel mesajlaşma engellenmiş." });
    const payload = { fromId: socket.id, from: socket.data.name, toId: target.id, message, time: new Date().toISOString() };
    target.emit("privateMessage", payload);
    socket.emit("privateMessage", payload);
    reply({ ok:true });
  });

  socket.on("blockUser", ({ targetId } = {}, reply = () => {}) => {
    const target = io.sockets.sockets.get(String(targetId || ""));
    if (!socket.data.room || !target || target.data.room !== socket.data.room || target.id === socket.id) return reply({ok:false});
    socket.data.blocked.add(target.id);
    reply({ok:true});
  });

  socket.on("unblockUser", ({ targetId } = {}, reply = () => {}) => {
    socket.data.blocked?.delete(String(targetId || ""));
    reply({ok:true});
  });

  socket.on("react", ({ messageId, emoji } = {}) => {
    const room = socket.data.room;
    const allowed = ["👍","❤️","😂","😮","👏","🔥"];
    if (!room || !messageId || !allowed.includes(emoji)) return;
    io.to(room).emit("reaction", { messageId: String(messageId), emoji });
  });

  socket.on("adminAction", ({ action, targetId } = {}, reply = () => {}) => {
    if (!socket.data.isAdmin) return reply({ok:false,error:"Yalnızca yönetici kullanabilir."});
    const target = io.sockets.sockets.get(String(targetId || ""));
    if (!target || !target.data.room || target.id === socket.id) return reply({ok:false,error:"Kullanıcı bulunamadı."});
    if (action === "mute") target.data.muted = true;
    else if (action === "unmute") target.data.muted = false;
    else if (action === "kick") {
      target.emit("kicked", "Yönetici tarafından odadan çıkarıldın.");
      target.disconnect(true);
      return reply({ok:true});
    } else return reply({ok:false,error:"Geçersiz işlem."});
    target.emit("moderation", { muted: target.data.muted });
    publishUsers(target.data.room);
    reply({ok:true});
  });

  socket.on("voiceJoin", async (_payload, reply = () => {}) => {
    const room = socket.data.room;
    if (!room) return reply({ok:false,error:"Önce yazılı odaya katılmalısın."});
    const apiKey = process.env.LIVEKIT_API_KEY;
    const apiSecret = process.env.LIVEKIT_API_SECRET;
    const livekitUrl = process.env.LIVEKIT_URL;
    if (!apiKey || !apiSecret || !livekitUrl) return reply({ok:false,error:"Canlı ses sunucusu henüz ayarlanmamış. LiveKit bilgileri Render'a eklenmeli."});
    const members = voiceMembers.get(room);
    if (!members.has(socket.id) && members.size >= VOICE_ROOM_LIMIT) return reply({ok:false,error:"Bu sesli oda dolu (10/10)."});
    try {
      members.add(socket.id);
      const token = new AccessToken(apiKey, apiSecret, { identity: socket.id, name: socket.data.name, ttl: "2h" });
      token.addGrant({ roomJoin:true, room:`anon-chat-${room}`, canPublish:true, canSubscribe:true, canPublishData:true });
      const jwt = await token.toJwt();
      io.emit("voiceCounts", getVoiceCounts());
      io.to(room).emit("voiceUsers", { room, users: [...members].map(id => {
        const s=io.sockets.sockets.get(id); return s ? {id,color:s.data.color,name:s.data.name,isAdmin:s.data.isAdmin===true}:null;
      }).filter(Boolean) });
      reply({ok:true,token:jwt,url:livekitUrl,room:`anon-chat-${room}`});
    } catch (e) {
      members.delete(socket.id);
      reply({ok:false,error:"Sesli odaya bağlanma anahtarı oluşturulamadı."});
    }
  });

  socket.on("voiceLeave", () => {
    const room=socket.data.room;
    if (!room) return;
    voiceMembers.get(room).delete(socket.id);
    io.emit("voiceCounts", getVoiceCounts());
    io.to(room).emit("voiceUsers", {room,users:[...voiceMembers.get(room)].map(id=>{const s=io.sockets.sockets.get(id);return s?{id,color:s.data.color,name:s.data.name,isAdmin:s.data.isAdmin===true}:null}).filter(Boolean)});
  });

  socket.on("disconnect", () => {
    const room = socket.data.room;
    if (!room) return;
    roomMembers.get(room).delete(socket.id);
    voiceMembers.get(room).delete(socket.id);
    socket.to(room).emit("notice", `${socket.data.name} sohbetten ayrıldı.`);
    io.to(room).emit("roomCount", roomMembers.get(room).size);
    io.emit("roomCounts", getRoomCounts());
    io.emit("voiceCounts", getVoiceCounts());
    io.to(room).emit("voiceUsers", {room,users:[...voiceMembers.get(room)].map(id=>{const s=io.sockets.sockets.get(id);return s?{id,color:s.data.color,name:s.data.name,isAdmin:s.data.isAdmin===true}:null}).filter(Boolean)});
    publishUsers(room);
  });
});

server.listen(PORT, "0.0.0.0", () => console.log(`Anon Chat listening on ${PORT}`));
