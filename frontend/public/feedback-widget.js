/*
 * STAROX feedback widget — paste on any website:
 *   <script src="https://your-app.example.com/feedback-widget.js" data-token="TOKEN" data-api="https://your-api.example.com/api" async></script>
 *
 * Adds a small "Feedback" button. Submissions land in the workspace's
 * Ops → Insights inbox (source: Widget) with the page URL.
 * Optional attributes:
 *   data-api       API base (default: /api on the host that serves this file)
 *   data-label     Button text (default "Feedback")
 *   data-position  "right" (default) or "left"
 *   data-color     Accent colour (default #8b5cf6)
 * Renders inside a shadow root so the host page's CSS can't break it.
 */
(function () {
  if (window.__staroxFeedbackWidget) return;
  window.__staroxFeedbackWidget = true;

  var script = document.currentScript || (function () {
    var all = document.querySelectorAll('script[src*="feedback-widget.js"]');
    return all[all.length - 1];
  })();
  if (!script) return;

  var token = script.getAttribute("data-token");
  if (!token) { console.warn("[STAROX widget] data-token is missing"); return; }
  var origin = (function () { try { return new URL(script.src).origin; } catch (e) { return ""; } })();
  var api = script.getAttribute("data-api") ||
    (/localhost|127\.0\.0\.1/.test(origin) ? "http://localhost:8080/api" : origin + "/api");
  var label = script.getAttribute("data-label") || "Feedback";
  var side = script.getAttribute("data-position") === "left" ? "left" : "right";
  var color = script.getAttribute("data-color") || "#8b5cf6";

  var host = document.createElement("div");
  host.setAttribute("data-starox-feedback", "");
  document.body.appendChild(host);
  var root = host.attachShadow ? host.attachShadow({ mode: "open" }) : host;

  root.innerHTML =
    '<style>' +
    ':host{all:initial}' +
    '.sx{position:fixed;' + side + ':20px;bottom:20px;z-index:2147483000;font:14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#e5e7eb}' +
    '.btn{background:' + color + ';color:#fff;border:0;border-radius:999px;padding:10px 16px;font-weight:600;cursor:pointer;box-shadow:0 6px 20px rgba(0,0,0,.25)}' +
    '.btn:focus-visible{outline:2px solid #fff;outline-offset:2px}' +
    '.panel{display:none;position:absolute;' + side + ':0;bottom:52px;width:300px;max-width:calc(100vw - 40px);background:#111318;border:1px solid #2a2f3a;border-radius:14px;padding:14px;box-shadow:0 12px 40px rgba(0,0,0,.45)}' +
    '.panel.open{display:block}' +
    '.t{font-weight:700;margin:0 0 8px;font-size:14px;color:#fff}' +
    'textarea,input{width:100%;box-sizing:border-box;background:#0b0d11;color:#e5e7eb;border:1px solid #2a2f3a;border-radius:8px;padding:8px 10px;font:inherit;margin:0 0 8px}' +
    'textarea{min-height:90px;resize:vertical}' +
    'textarea:focus,input:focus{outline:none;border-color:' + color + '}' +
    '.row{display:flex;gap:8px;justify-content:flex-end;align-items:center}' +
    '.send{background:' + color + ';color:#fff;border:0;border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer}' +
    '.send[disabled]{opacity:.5;cursor:default}' +
    '.x{background:none;border:0;color:#9ca3af;cursor:pointer;padding:8px}' +
    '.msg{font-size:12px;color:#9ca3af;margin:0 auto 0 0}' +
    '.ok{color:#34d399}.err{color:#f87171}' +
    '.by{font-size:10.5px;color:#6b7280;margin-top:6px;text-align:right}' +
    '</style>' +
    '<div class="sx">' +
    '<div class="panel" role="dialog" aria-label="Send feedback">' +
    '<p class="t">Share feedback</p>' +
    '<textarea maxlength="5000" placeholder="What can we do better?" aria-label="Your feedback"></textarea>' +
    '<input type="email" maxlength="200" placeholder="Email (optional, so we can reply)" aria-label="Your email">' +
    '<div class="row"><span class="msg" aria-live="polite"></span><button class="x" type="button">Close</button><button class="send" type="button">Send</button></div>' +
    '<div class="by">Powered by STAROX</div>' +
    '</div>' +
    '<button class="btn" type="button" aria-haspopup="dialog">' + label.replace(/</g, "&lt;") + '</button>' +
    '</div>';

  var panel = root.querySelector(".panel");
  var btn = root.querySelector(".btn");
  var text = root.querySelector("textarea");
  var email = root.querySelector("input");
  var send = root.querySelector(".send");
  var close = root.querySelector(".x");
  var msg = root.querySelector(".msg");

  function setMsg(t, cls) { msg.textContent = t; msg.className = "msg" + (cls ? " " + cls : ""); }
  function toggle(open) {
    panel.classList.toggle("open", open);
    if (open) { setMsg(""); setTimeout(function () { text.focus(); }, 0); }
  }
  btn.addEventListener("click", function () { toggle(!panel.classList.contains("open")); });
  close.addEventListener("click", function () { toggle(false); });
  root.addEventListener("keydown", function (e) { if (e.key === "Escape") toggle(false); });

  send.addEventListener("click", function () {
    var body = text.value.trim();
    if (!body) { setMsg("Write something first.", "err"); return; }
    send.disabled = true;
    setMsg("Sending…");
    fetch(api + "/public/widget/" + encodeURIComponent(token) + "/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: body,
        email: email.value.trim() || undefined,
        metadata: { page: location.href, referrer: document.referrer || "", userAgent: navigator.userAgent }
      })
    })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) {
        if (res.ok && res.j.success) {
          text.value = ""; email.value = "";
          setMsg("Thanks! Sent.", "ok");
          setTimeout(function () { toggle(false); }, 1500);
        } else {
          setMsg(res.j.error || "Couldn't send. Try again.", "err");
        }
      })
      .catch(function () { setMsg("Couldn't send. Check your connection.", "err"); })
      .then(function () { send.disabled = false; });
  });
})();
