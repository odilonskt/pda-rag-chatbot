// Widget embutível: cole numa página qualquer
//   <script src="http://localhost:3100/widget.js" data-bot="ID_DO_BOT"></script>
// Ele cria um botão flutuante que abre o chat do bot num <iframe>.
(function () {
  var s = document.currentScript;
  var bot = s && s.getAttribute("data-bot");
  if (!bot) return console.error("[widget] falta data-bot no <script>");
  var origem = new URL(s.src).origin;

  var frame = document.createElement("iframe");
  frame.src = origem + "/embed/" + encodeURIComponent(bot);
  frame.title = "Chat";
  frame.style.cssText = "position:fixed;bottom:88px;right:20px;width:360px;height:520px;max-height:80vh;border:0;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.35);display:none;z-index:2147483646";

  var botao = document.createElement("button");
  botao.type = "button";
  botao.setAttribute("aria-label", "Abrir chat");
  botao.textContent = "💬";
  botao.style.cssText = "position:fixed;bottom:20px;right:20px;width:56px;height:56px;border-radius:50%;border:0;background:#10b981;font-size:24px;cursor:pointer;z-index:2147483647";
  botao.onclick = function () {
    var aberto = frame.style.display === "block";
    frame.style.display = aberto ? "none" : "block";
    botao.setAttribute("aria-label", aberto ? "Abrir chat" : "Fechar chat");
  };

  document.body.appendChild(frame);
  document.body.appendChild(botao);
})();
