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

function setDisabled(disabled) {
  for (const control of controls) control.disabled = disabled;
}

async function runInTab(func, args) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: page.tabId }, func, args });
  if (result.error) throw new Error(result.error);
  return result;
}

async function showFilter() {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: page.tabId }, func: readFilter, args: [scope.value],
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
  context.textContent = page.type === 'c' ? 'Card detected' : 'Board detected';

  if (page.type === 'b') {
    const { lists } = await runInTab(fetchLists, [page.id]);
    scope.add(new Option('Whole board', ''));
    for (const list of lists) scope.add(new Option(`List: ${list.name}`, list.id));
    document.getElementById('picker').hidden = false;
    await showFilter();
    scope.addEventListener('change', showFilter);
  }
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
      data = toBoardExport(await runInTab(fetchBoard, [page.id, scope.value]), onlyIds);
      markdown = () => boardToMarkdown(data);
      copied = `${data.count} tickets`;
    }
    await navigator.clipboard.writeText(format === 'json' ? JSON.stringify(data, null, 2) : markdown());
    setStatus('ok', `Copied ${copied}`);
    setDisabled(false);
  } catch (error) {
    setStatus('error', error.message);
    // Off Trello there is nothing to retry.
    setDisabled(!page);
  }
}

for (const format of ['json', 'markdown']) {
  document.getElementById(format).addEventListener('click', () => copy(format));
}

const ready = init();
ready.catch((error) => setStatus('error', error.message));
