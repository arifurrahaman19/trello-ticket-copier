const status = document.getElementById('status');
const scope = document.getElementById('scope');
let page; // { tabId, type: 'c' (card) or 'b' (board), id }
const controls = ['scope', 'filtered', 'json', 'markdown'].map((id) => document.getElementById(id));
const context = document.getElementById('context');
const filtered = document.getElementById('filtered');
let filter; // what the Trello filter leaves visible in the chosen scope

function setStatus(state, message) {
  status.dataset.state = state;
  status.textContent = message;
}

// On a board, the copy buttons also wait until something is chosen.
function setDisabled(disabled) {
  const unchosen = page?.type === 'b' && !scope.value;
  for (const control of controls) {
    control.disabled = disabled || (unchosen && control.tagName === 'BUTTON');
  }
}

// The list to copy, or '' for the whole board.
const chosenList = () => (scope.value === 'board' ? '' : scope.value);

async function runInTab(func, args) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: page.tabId }, func, args });
  if (result.error) throw new Error(result.error);
  return result;
}

async function showFilter() {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: page.tabId }, func: readFilter, args: [chosenList()],
  });
  filter = result;
  document.getElementById('filter').hidden = !filter.active;
  document.getElementById('filter-text').textContent = `Only filtered cards (${filter.ids.length} of ${filter.total})`;
}

async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const match = tab.url?.match(/^https:\/\/trello\.com\/([cb])\/(\w+)/);
  if (!match) {
    context.textContent = 'Not on a Trello page';
    setDisabled(true);
    throw new Error('Open a Trello card or board first.');
  }
  page = { tabId: tab.id, type: match[1], id: match[2] };
  setStatus('busy', 'Checking login...');
  const { loggedIn } = await runInTab(fetchLogin, []);
  if (!loggedIn) {
    page = undefined; // keeps the buttons disabled
    context.textContent = 'Not logged in';
    throw new Error('Log in to Trello, then reopen this popup.');
  }
  context.textContent = page.type === 'c' ? 'Card detected' : 'Board detected';

  if (page.type === 'b') {
    setStatus('busy', 'Loading lists...');
    const { lists } = await runInTab(fetchLists, [page.id]);
    const placeholder = new Option('Select a list or board', '', true, true);
    placeholder.disabled = true;
    scope.add(placeholder);
    scope.add(new Option('Whole board', 'board'));
    for (const list of lists) scope.add(new Option(`List: ${list.name}`, list.id));
    document.getElementById('picker').hidden = false;
    scope.addEventListener('change', async () => {
      setStatus('', '');
      await showFilter();
      setDisabled(false);
    });
  }
  setStatus('', '');
  setDisabled(false);
}

async function copy(format) {
  setStatus('busy', 'Copying...');
  setDisabled(true);
  try {
    await ready;
    let data, markdown, copied;
    if (page.type === 'c') {
      const { card } = await runInTab(fetchCard, [page.id]);
      data = toTicket(card);
      markdown = () => toMarkdown(data);
      copied = `#${data.number}`;
    } else {
      await showFilter(); // the filter may have changed since the popup opened
      const onlyIds = filter.active && filtered.checked ? filter.ids : undefined;
      data = toBoardExport(await runInTab(fetchBoard, [page.id, chosenList()]), onlyIds);
      markdown = () => boardToMarkdown(data);
      copied = `${data.count} tickets`;
    }
    await navigator.clipboard.writeText(format === 'json' ? JSON.stringify(data, null, 2) : markdown());
    setStatus('ok', `Copied ${copied}`);
    setDisabled(false);
  } catch (error) {
    setStatus('error', error.message);
    // Off Trello or logged out there is nothing to retry.
    setDisabled(!page);
  }
}

for (const format of ['json', 'markdown']) {
  document.getElementById(format).addEventListener('click', () => copy(format));
}

const ready = init();
ready.catch((error) => {
  setStatus('error', error.message);
  setDisabled(!page);
});
