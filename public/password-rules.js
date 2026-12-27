"use strict";

// The rules for a new password. The server checks them (password.service.js) and the forms show
// them while typing, so both always say the same.
(function () {
  const MIN = 10;

  // What people reach for first, also written as P@ssw0rd or pa$$word
  const COMMON = ["password", "passwd", "passcode", "welcome", "admin", "login", "letmein", "qwerty", "qwert", "asdf", "zxcv",
    "iloveyou", "monkey", "dragon", "football", "cricket", "sunshine", "princess", "master", "secret", "changeme", "default",
    "student", "mentor", "teacher", "college", "university", "amity", "amibridge", "india", "ranchi", "delhi", "mumbai", "krishna", "ganesh"];
  const LEET = { "@": "a", 4: "a", 3: "e", 1: "i", "!": "i", 0: "o", $: "s", 5: "s", 7: "t" };
  const plain = (text) => text.toLowerCase().replace(/[@431!0$57]/g, (c) => LEET[c]);
  const ROWS = ["0123456789", "abcdefghijklmnopqrstuvwxyz", "qwertyuiop", "asdfghjkl", "zxcvbnm"];

  const hasPattern = (password) => {
    const text = password.toLowerCase();
    if (/(.)\1{2}/.test(text) || /(.{2,})\1{2}/.test(text)) return true; // aaa, 121212
    for (let i = 0; i + 4 <= text.length; i++) {
      const four = text.slice(i, i + 4);
      const back = [...four].reverse().join("");
      if (ROWS.some((row) => row.includes(four) || row.includes(back))) return true; // 1234, dcba, qwer
    }
    return false;
  };
  const hasPersonal = (password, { name = "", email = "" }) => {
    const words = [...String(name).split(/\s+/), ...String(email).split("@")[0].split(/[^a-z]+/i)]
      .map((word) => word.toLowerCase()).filter((word) => word.length >= 4);
    return words.some((word) => password.toLowerCase().includes(word) || plain(password).includes(plain(word)));
  };

  const RULES = [
    { text: `At least ${MIN} characters`, ok: (p) => p.length >= MIN },
    { text: "A small and a capital letter", ok: (p) => /\p{Ll}/u.test(p) && /\p{Lu}/u.test(p) },
    { text: "A number", ok: (p) => /\d/.test(p) },
    { text: "A symbol, like ! @ # ?", ok: (p) => /[^\p{L}\d\s]/u.test(p) },
    { text: "No simple pattern, like 1234 or aaa", ok: (p) => p.length > 0 && !hasPattern(p) },
    { text: "No common word, and not your name or email",
      ok: (p, who) => p.length > 0 && !COMMON.some((word) => plain(p).includes(word)) && !hasPersonal(p, who) },
  ];
  const check = (password, who = {}) => RULES.map((rule) => ({ text: rule.text, ok: rule.ok(password, who) }));

  if (typeof module !== "undefined") {
    module.exports = { check };
    return;
  }

  /** The first rule that is not met yet, or null. */
  window.amiPasswordProblem = (password, who) => {
    const missing = check(password, who).find((rule) => !rule.ok);
    return missing ? `Still needed: ${missing.text.charAt(0).toLowerCase()}${missing.text.slice(1)}.` : null;
  };

  /** Shows the rules under a password field and ticks them off while typing. who() gives { name, email }. */
  window.amiPasswordRules = function (id, who = () => ({})) {
    const input = document.getElementById(id);
    const list = document.createElement("ul");
    list.className = "password-rules";
    list.id = `${id}-rules`;
    const items = check("").map(({ text }) => {
      const item = document.createElement("li");
      item.append(Object.assign(document.createElement("span"), { textContent: text }));
      list.append(item);
      return item;
    });
    const show = document.createElement("button");
    show.type = "button";
    show.className = "password-show";
    show.textContent = "Show password";
    show.addEventListener("click", () => {
      const visible = input.type === "password";
      input.type = visible ? "text" : "password";
      show.textContent = visible ? "Hide password" : "Show password";
    });
    const draw = () => check(input.value, who()).forEach(({ ok }, i) => {
      items[i].classList.toggle("ok", ok);
      items[i].setAttribute("aria-label", `${items[i].textContent}: ${ok ? "done" : "still needed"}`);
    });
    input.after(show, list);
    input.setAttribute("aria-describedby", list.id);
    input.addEventListener("input", draw);
    input.form?.addEventListener("input", draw); // the name or email may change
    input.form?.addEventListener("reset", () => setTimeout(draw));
    draw();
  };
})();
