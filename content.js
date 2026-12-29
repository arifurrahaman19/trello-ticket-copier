// Adds a copy icon beside the board title, each list title and the open card's title.
const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';

let menu;
let busy = false;
let loggedOut; // undefined until the first check finishes

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function toast(message, state) {
  let node = document.querySelector('.ttc-toast');
  if (!node) node = document.body.appendChild(element('div', 'ttc-toast'));
  node.textContent = message;
  node.dataset.state = state;
  clearTimeout(node.timer);
  if (state === 'ok' || state === 'error') node.timer = setTimeout(() => node.remove(), 3000);
  return node;
}

// Chrome refuses clipboard writes while the page is not focused, which happens
// if you switch away during the fetch. Clicking the button focuses it again.
async function writeClipboard(text, message) {
  try {
    await navigator.clipboard.writeText(text);
    toast(message, 'ok');
  } catch {
    const button = element('button', 'ttc-retry', 'Click to copy');
    button.type = 'button';
    button.addEventListener('click', () => writeClipboard(text, message));
    toast('Ready to copy.', 'ready').appendChild(button);
  }
}

// The address shows a card instead of the board while a card is open.
async function currentBoardId() {
  const [, type, id] = location.pathname.match(/^\/([bc])\/(\w+)/) ?? [];
  if (type === 'b') return id;
  const response = await fetch(`/1/cards/${id}?fields=idBoard`);
  if (!response.ok) throw new Error(`Trello returned ${response.status}`);
  return (await response.json()).idBoard;
}

async function copyFromPage(listId, format, onlyIds) {
  if (busy) return;
  busy = true;
  toast('Copying...', 'busy');
  try {
    const result = await fetchBoard(await currentBoardId(), listId);
    if (result.error) throw new Error(result.error);
    const data = toBoardExport(result, onlyIds);
    const text = format === 'json' ? JSON.stringify(data, null, 2) : boardToMarkdown(data);
    await writeClipboard(text, `Copied ${data.count} tickets from ${data.list ?? data.board}`);
  } catch (error) {
    toast(`Copy failed: ${error.message}`, 'error');
  } finally {
    busy = false;
  }
}

async function copyCard(format) {
  if (busy) return;
  busy = true;
  toast('Copying...', 'busy');
  try {
    const cardId = location.pathname.match(/^\/c\/(\w+)/)?.[1];
    if (!cardId) throw new Error('Open a card first.');
    const result = await fetchCard(cardId);
    if (result.error) throw new Error(result.error);
    const data = toTicket(result.card);
    const text = format === 'json' ? JSON.stringify(data, null, 2) : toMarkdown(data);
    await writeClipboard(text, `Copied #${data.number}`);
  } catch (error) {
    toast(`Copy failed: ${error.message}`, 'error');
  } finally {
    busy = false;
  }
}

function closeMenu() {
  menu?.remove();
  menu = undefined;
}

function openMenu(button, listId) {
  closeMenu();
  menu = element('div', 'ttc-menu');
  const isCard = listId === null;
  const filter = isCard ? { active: false } : readFilter(listId);
  const groups = filter.active
    ? [[`Filtered (${filter.ids.length})`, filter.ids], [`All (${filter.total})`, undefined]]
    : [['', undefined]];
  for (const [heading, onlyIds] of groups) {
    if (heading) menu.appendChild(element('div', 'ttc-heading', heading));
    for (const [format, label] of [['json', 'Copy JSON'], ['markdown', 'Copy Markdown']]) {
      const item = menu.appendChild(element('button', 'ttc-item', label));
      item.type = 'button';
      item.disabled = onlyIds?.length === 0;
      item.addEventListener('click', () => {
        closeMenu();
        if (isCard) copyCard(format);
        else copyFromPage(listId, format, onlyIds);
      });
    }
  }
  // Trello closes an open card on any press outside its dialog, so the card's
  // menu has to live inside the dialog.
  (button.closest('[role="dialog"]') ?? document.body).appendChild(menu);
  const rect = button.getBoundingClientRect();
  menu.style.top = `${rect.bottom + 4}px`;
  menu.style.left = `${Math.min(rect.left, window.innerWidth - menu.offsetWidth - 8)}px`;
}

function showLoginState(button) {
  const checking = loggedOut === undefined;
  button.classList.toggle('ttc-loading', checking);
  button.disabled = checking || loggedOut;
  if (checking) button.title = 'Checking Trello login...';
  else button.title = loggedOut ? 'Log in to Trello to copy' : button.getAttribute('aria-label');
}

async function checkLogin() {
  try {
    loggedOut = !(await fetchLogin()).loggedIn;
  } catch {
    loggedOut ??= false; // offline: don't leave the icons loading
  }
  if (loggedOut) closeMenu();
  document.querySelectorAll('.ttc-button').forEach(showLoginState);
}

function copyButton(listId, label) {
  const button = element('button', 'ttc-button');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  showLoginState(button);
  button.innerHTML = ICON;
  // Keep Trello from starting a list drag or opening the title editor.
  for (const type of ['pointerdown', 'mousedown']) {
    button.addEventListener(type, (event) => event.stopPropagation());
  }
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    openMenu(button, listId);
  });
  return button;
}

// Trello redraws the page often, so put back any missing icons.
function addButtons() {
  const title = document.querySelector('[data-testid="board-name-container"]');
  if (title && !title.parentElement.querySelector(':scope > .ttc-board')) {
    const button = copyButton('', 'Copy all tickets on this board');
    button.classList.add('ttc-board');
    title.after(button);
  }
  for (const list of document.querySelectorAll('[data-testid="list"]')) {
    const header = list.querySelector('[data-testid="list-header"]');
    if (!header || header.querySelector('.ttc-button')) continue;
    const collapse = header.querySelector(':scope > [data-testid="list-collapse-button"]');
    header.insertBefore(copyButton(list.dataset.cardDropListId, 'Copy all tickets in this list'), collapse);
  }
  const cardTitle = document.querySelector('[data-testid="card-back-title-input"]');
  if (!cardTitle) return;
  const dialog = cardTitle.closest('[role="dialog"]') ?? document;
  let button = dialog.querySelector('.ttc-card');
  if (!button) {
    button = copyButton(null, 'Copy this ticket info');
    button.classList.add('ttc-card');
    cardTitle.parentElement.classList.add('ttc-card-title');
    cardTitle.after(button);
  }
  // Move it right of the list name in the header. The header can be drawn after
  // the title, so this is checked on every redraw.
  const actions = dialog.querySelector('[data-testid="card-back-actions-button"]');
  const listName = actions?.closest('header')?.querySelector('span > button');
  if (!listName) return;
  if (listName.parentElement.nextElementSibling !== button) {
    button.classList.add('ttc-header');
    listName.parentElement.after(button);
  }
  // Same colours as Trello's own header buttons, so it stays visible on a cover.
  const { backgroundColor, color } = getComputedStyle(actions);
  button.style.setProperty('--ttc-bg', backgroundColor);
  button.style.color = color;
}

let scheduled = false;
new MutationObserver(() => {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    addButtons();
  }, 200);
}).observe(document.body, { childList: true, subtree: true });
addButtons();
checkLogin();
// The session can end or start in another tab.
window.addEventListener('focus', checkLogin);

document.addEventListener('click', (event) => {
  if (menu && !menu.contains(event.target)) closeMenu();
}, true);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeMenu();
});
