// Banner cố định báo mất kết nối.

export function showBanner(message) {
  const el = document.getElementById('net-banner');
  if (!el) return;
  el.querySelector('.net-banner-text').textContent = message;
  el.hidden = false;
}

export function hideBanner() {
  const el = document.getElementById('net-banner');
  if (el) el.hidden = true;
}
