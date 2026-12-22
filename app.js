const clockEl = document.getElementById("clock");
const dateEl = document.getElementById("date");
const statusEl = document.getElementById("status");
const secondsEl = document.getElementById("show-seconds");
const hour12El = document.getElementById("use-12h");

const SECOND_INTERVAL_MS = 1000;
const MINUTE_INTERVAL_MS = 5000;

function formatTime(date, showSeconds, hour12) {
  const hh24 = date.getHours();
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  let hh = hh24;
  if (hour12) {
    const ampm = hh24 >= 12 ? " PM" : " AM";
    hh = hh24 % 12 || 12;
    return (
      String(hh).padStart(2, "0") +
      ":" +
      mm +
      (showSeconds ? ":" + ss : "") +
      ampm
    );
  }
  return String(hh).padStart(2, "0") + ":" + mm + (showSeconds ? ":" + ss : "");
}

function formatDate(date) {
  return date.toLocaleDateString("vi-VN", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function render() {
  const now = new Date();
  clockEl.textContent = formatTime(now, secondsEl.checked, hour12El.checked);
  dateEl.textContent = formatDate(now);
  statusEl.textContent = "Đang cập nhật...";
}

render();
// Luôn cập nhật từng giây để đồng hồ chạy real-time. Việc hiển thị hay
// ẩn giây được kiểm soát bởi toggle qua showSeconds trong formatTime,
// không cần tạo lại interval khi toggle thay đổi.
setInterval(render, SECOND_INTERVAL_MS);
secondsEl.addEventListener("change", render);
hour12El.addEventListener("change", render);
