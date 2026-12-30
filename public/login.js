"use strict";
const form = document.getElementById("enter");
const code = document.getElementById("code");
const reveal = document.getElementById("reveal");
const feedback = document.getElementById("message");
if (location.hash === "#screen") {
  document.getElementById("help").textContent = "Введите код гостя, чтобы открыть табло на этом экране.";
  code.inputMode = "numeric";
}
reveal.onclick = () => {
  code.type = code.type === "password" ? "text" : "password";
  reveal.textContent = code.type === "password" ? "Показать" : "Скрыть";
};
form.onsubmit = async event => {
  event.preventDefault();
  const button = form.querySelector("[type=submit]");
  button.disabled = true;
  feedback.textContent = "";
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({code: code.value.trim(), entry: true})
    });
    if (response.status === 429) {
      feedback.textContent = "Слишком много попыток. Подождите минуту.";
    } else if (response.ok && (await response.json()).ok) {
      code.value = "";
      location.reload();
      return;
    } else {
      feedback.textContent = response.status === 403 ? "Проверьте код и попробуйте ещё раз." : "Ошибка входа. Попробуйте позже.";
    }
  } catch {
    feedback.textContent = "Не удалось связаться с сервером.";
  }
  button.disabled = false;
  code.focus();
  code.select();
};
