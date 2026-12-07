export function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'className') {
        node.className = value;
      } else if (key === 'text') {
        node.textContent = String(value);
      } else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2).toLowerCase(), value);
      } else if (key in node && key !== 'list' && key !== 'form') {
        node[key] = value;
      } else {
        node.setAttribute(key, value === true ? '' : String(value));
      }
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child === undefined || child === null || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else if (child instanceof Node) {
      node.appendChild(child);
    }
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

export function formatPrice(cents) {
  if (cents === null || cents === undefined) return 'N/A';
  if (cents === 0) return '₦0';
  const whole = Math.floor(cents / 100);
  const remainder = Math.abs(cents % 100);
  const formattedWhole = whole.toLocaleString('en-US');
  return remainder === 0
    ? `₦${formattedWhole}`
    : `₦${formattedWhole}.${String(remainder).padStart(2, '0')}`;
}

export function formatDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatCountdown(targetIso) {
  const diff = Date.parse(targetIso) - Date.now();
  if (Number.isNaN(diff) || diff <= 0) return 'Expired';
  const totalSec = Math.floor(diff / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function renderAlert(container, message, variant = 'error') {
  clear(container);
  if (!message) return;
  container.appendChild(
    el('div', { className: `alert alert-${variant}`, role: 'alert' }, message),
  );
}

export function statusBadge(status) {
  const map = {
    paid: ['Paid', 'badge-success'],
    pending: ['Pending Payment', 'badge-warning'],
    cancelled: ['Cancelled', 'badge-danger'],
  };
  const [label, cls] = map[status] ?? [status, 'badge-neutral'];
  return el('span', { className: `badge ${cls}` }, label);
}

export function renderNav(container, activePath) {
  clear(container);
  container.appendChild(
    el('div', { className: 'nav-inner' }, [
      el('a', { href: '/index.html', className: 'brand' }, 'TixBox'),
      el('nav', { className: 'nav-links', 'aria-label': 'Main navigation' }, [
        el('a', { href: '/index.html', className: activePath === '/index.html' ? 'active' : '' }, 'Events'),
      ]),
    ]),
  );
}
