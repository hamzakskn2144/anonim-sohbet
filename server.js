<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#101114"><title>ANON CHAT</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#101114;color:#f5f5f5;font:16px system-ui,-apple-system,Segoe UI,sans-serif;min-height:100vh;display:grid;place-items:center;padding:16px}
.card{width:min(100%,620px);background:#191a20;border:1px solid #30313a;border-radius:22px;padding:22px;box-shadow:0 18px 60px #0006}
h1{margin:0;font-size:26px;letter-spacing:2px}.sub{color:#a5a6b0;margin:6px 0 22px}
label{display:block;font-weight:650;margin:16px 0 8px}input,button{font:inherit;border-radius:12px}input{width:100%;padding:14px;background:#111218;color:#fff;border:1px solid #393a45;outline:none}input:focus{border-color:#22c55e}
.rooms{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}.room{background:#22232b;border:1px solid #3a3b45;color:#eee;padding:14px;text-align:left;cursor:pointer}.room.active{border:2px solid #22c55e;background:#1b2a21}.room small{display:block;color:#a5a6b0;margin-top:4px}
button.primary{width:100%;margin-top:18px;padding:14px;border:0;background:#16a34a;color:white;font-weight:750;cursor:pointer}.primary:disabled{opacity:.4;cursor:not-allowed}
#chat{display:none}.top{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #34353d;padding-bottom:14px}.count{color:#86efac;font-size:14px}.messages{height:min(52vh,430px);overflow:auto;background:#111218;border-radius:14px;margin:16px 0;padding:14px}.msg{margin:0 0 14px;overflow-wrap:anywhere}.msg b{color:#86efac}.msg b.admin-name{background:linear-gradient(90deg,#ff3b3b,#ff9f1c,#ffe600,#35d05b,#20c5ff,#a855f7,#ff4da6);-webkit-background-clip:text;background-clip:text;color:transparent;font-weight:900;filter:drop-shadow(0 0 5px #ffffff22)}.admin-password{display:none}.admin-password.show{display:block}.msg time{color:#777986;font-size:11px;margin-left:8px}.notice{color:#999ba6;font-size:13px;font-style:italic;margin:10px 0}.send{display:flex;gap:8px}.send input{flex:1;min-width:0}.send button{margin:0;width:auto;padding:0 18px}.error{color:#fca5a5;min-height:22px;margin-top:10px;font-size:14px}
@media(max-width:420px){.card{padding:17px}.rooms{gap:8px}.room{padding:12px}}
</style></head>
<body><main class="card">
<section id="entry">
<h1>ANON CHAT</h1><p class="sub">İsmini yaz, odanı seç, sohbete başla.</p>
<label for="nickname">Takma adın</label><input id="nickname" maxlength="24" placeholder="İstediğin ismi yaz..." autocomplete="off">
<div class="admin-password" id="adminPasswordWrap"><label for="adminPassword">Admin şifresi</label><input id="adminPassword" type="password" placeholder="Admin şifren" autocomplete="current-password"></div>
<label>Sohbet odası</label><div class="rooms" id="rooms"></div>
<button class="primary" id="join">Sohbete Katıl</button><div class="error" id="entryError"></div>
</section>
<section id="chat">
<div class="top"><div><h1 style="font-size:21px">ANON CHAT</h1><span class="sub" id="roomTitle">Oda 1</span></div><span class="count" id="count">0 / 50</span></div>
<div class="messages" id="messages" aria-live="polite"></div>
<form class="send" id="sendForm"><input id="message" maxlength="1000" placeholder="Mesajını yaz..." autocomplete="off"><button class="primary" type="submit">Gönder</button></form>
<button id="leave" style="background:none;border:0;color:#a5a6b0;margin-top:12px;cursor:pointer">Odadan ayrıl</button>
</section></main>
<script src="/socket.io/socket.io.js"></script>
<script>
const socket=io();
let selected="1", joined=false;
const rooms=document.getElementById("rooms");
for(let i=1;i<=5;i++){const b=document.createElement("button");b.className="room"+(i===1?" active":"");b.innerHTML=`Oda ${i}<small>En fazla 50 kişi</small>`;b.type="button";b.onclick=()=>{selected=String(i);document.querySelectorAll(".room").forEach(x=>x.classList.remove("active"));b.classList.add("active")};rooms.appendChild(b)}
const $=id=>document.getElementById(id);
function notice(text){const p=document.createElement("p");p.className="notice";p.textContent=text;$("messages").appendChild(p);$("messages").scrollTop=$("messages").scrollHeight}
function addMessage(data){const p=document.createElement("p");p.className="msg";const b=document.createElement("b");b.textContent=data.name;if(data.isAdmin)b.className="admin-name";const t=document.createElement("time");t.textContent=new Date(data.time).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"});const body=document.createElement("div");body.textContent=data.message;p.append(b,t,body);$("messages").appendChild(p);$("messages").scrollTop=$("messages").scrollHeight}
$("join").onclick=()=>{const name=$("nickname").value.trim();$("entryError").textContent="";socket.emit("joinRoom",{name,room:selected,adminPassword:$("adminPassword").value},result=>{if(!result?.ok){$("entryError").textContent=result?.error||"Bağlantı kurulamadı.";return}joined=true;$("entry").style.display="none";$("chat").style.display="block";$("roomTitle").textContent="Oda "+selected;$("count").textContent=result.count+" / 50";notice("Sohbete hoş geldin, "+name+"!");$("message").focus()})};
$("nickname").addEventListener("input",()=>{const isAdmin=$("nickname").value.trim().toLocaleLowerCase("tr-TR")==="hako(admin)";$("adminPasswordWrap").classList.toggle("show",isAdmin)});
$("sendForm").onsubmit=e=>{e.preventDefault();const value=$("message").value.trim();if(value){socket.emit("chatMessage",value);$("message").value=""}};
$("leave").onclick=()=>{socket.disconnect();location.reload()};
socket.on("chatMessage",addMessage);socket.on("notice",notice);socket.on("roomCount",n=>$("count").textContent=n+" / 50");
socket.on("connect",()=>{});socket.on("disconnect",()=>{if(joined)notice("Bağlantı kesildi. Sayfayı yenileyip tekrar katıl.")});
</script></body></html>
