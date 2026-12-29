// Shared by the popup and the on-page icons.
// Runs inside the Trello tab, so the request uses your existing login.
// Must stay self-contained: Chrome serializes it before injecting it.
async function fetchCard(cardId) {
  const query = [
    'fields=name,desc,idShort,url,due,labels',
    'list=true',
    'members=true',
    'checklists=all',
    'attachments=true',
    'actions=commentCard',
    'actions_limit=1000',
  ].join('&');
  const response = await fetch(`/1/cards/${cardId}?${query}`);
  if (!response.ok) return { error: `Trello returned ${response.status}` };
  return { card: await response.json() };
}

// Trello answers 400 or 401 for "me" without a login. Other failures are not
// treated as logged out. Also injected into the tab, so it must be self-contained.
async function fetchLogin() {
  const response = await fetch('/1/members/me?fields=id');
  return { loggedIn: response.status !== 400 && response.status !== 401 };
}

// Also injected into the tab, so it must be self-contained too.
async function fetchLists(boardId) {
  const response = await fetch(`/1/boards/${boardId}/lists?fields=name,pos`);
  if (!response.ok) return { error: `Trello returned ${response.status}` };
  return { lists: await response.json() };
}

// Pass a listId to fetch just that list. For a whole board, cards and comments
// are fetched in bulk to stay within Trello's rate limit.
async function fetchBoard(boardId, listId) {
  const request = async (url) => {
    const response = await fetch(`/1${url}`);
    if (!response.ok) throw new Error(`Trello returned ${response.status}`);
    return response.json();
  };
  const get = (path) => request(`/boards/${boardId}${path}`);
  const cardQuery = 'fields=name,desc,idShort,url,due,labels,idList,pos,badges&members=true&checklists=all&attachments=true';

  // Comments are requested only for cards that have some, ten per batch call.
  const fetchList = async () => {
    const [list, listCards] = await Promise.all([
      request(`/lists/${listId}?fields=name&board=true&board_fields=name`),
      request(`/lists/${listId}/cards?${cardQuery}`),
    ]);
    const commented = listCards.filter((card) => card.badges.comments > 0);
    const batches = [];
    for (let i = 0; i < commented.length; i += 10) batches.push(commented.slice(i, i + 10));

    const comments = new Map();
    // Five batches at a time, to go easy on the rate limit.
    for (let i = 0; i < batches.length; i += 5) {
      await Promise.all(batches.slice(i, i + 5).map(async (batch) => {
        const urls = batch.map((card) => encodeURIComponent(`/cards/${card.id}/actions?filter=commentCard&limit=1000`));
        const results = await request(`/batch?urls=${urls.join(',')}`);
        results.forEach((result, index) => {
          if (!result['200']) throw new Error('Trello did not return all comments');
          comments.set(batch[index].id, result['200']);
        });
      }));
    }

    const cards = listCards
      .sort((a, b) => a.pos - b.pos)
      .map((card) => ({ ...card, list, actions: comments.get(card.id) ?? [] }));
    return { board: list.board.name, list: list.name, cards };
  };

  try {
    if (listId) return await fetchList();

    const [board, lists, allCards] = await Promise.all([
      get('?fields=name'),
      get('/lists?fields=name,pos'),
      get(`/cards?${cardQuery}`),
    ]);

    const comments = new Map();
    let before = '';
    while (true) {
      const page = await get(`/actions?filter=commentCard&limit=1000${before}`);
      for (const action of page) {
        const id = action.data.card?.id;
        if (!comments.has(id)) comments.set(id, []);
        comments.get(id).push(action);
      }
      if (page.length < 1000) break;
      before = `&before=${page[page.length - 1].id}`;
    }

    const listById = new Map(lists.map((list) => [list.id, list]));
    const cards = allCards
      .filter((card) => listById.has(card.idList))
      .sort((a, b) => listById.get(a.idList).pos - listById.get(b.idList).pos || a.pos - b.pos)
      .map((card) => ({ ...card, list: listById.get(card.idList), actions: comments.get(card.id) ?? [] }));

    return { board: board.name, cards };
  } catch (error) {
    return { error: error.message };
  }
}

// Trello keeps filtered-out cards on the page and marks them hidden.
// Also injected into the tab by the popup, so it must be self-contained.
function readFilter(listId) {
  const cards = [...document.querySelectorAll('li[data-testid="list-card"]')]
    .filter((card) => !listId || card.dataset.cardDropListId === listId);
  const shown = cards.filter((card) => !card.hidden);
  return {
    total: cards.length,
    ids: shown.map((card) => card.dataset.cardDropCardId),
    active: shown.length < cards.length,
  };
}

const byPosition = (a, b) => a.pos - b.pos;

function toTicket(card) {
  return {
    number: card.idShort,
    title: card.name,
    url: card.url,
    list: card.list?.name ?? null,
    due: card.due,
    labels: card.labels.map((label) => label.name || label.color),
    members: card.members.map((member) => member.fullName),
    description: card.desc,
    checklists: [...card.checklists].sort(byPosition).map((checklist) => ({
      name: checklist.name,
      items: [...checklist.checkItems].sort(byPosition).map((item) => ({
        name: item.name,
        done: item.state === 'complete',
      })),
    })),
    attachments: card.attachments.map(({ name, url }) => ({ name, url })),
    // Trello returns newest first; flip to reading order.
    comments: [...card.actions].reverse().map((action) => ({
      author: action.memberCreator?.fullName ?? 'Unknown',
      date: action.date,
      text: action.data.text,
    })),
  };
}

function toMarkdown(ticket) {
  const sections = [
    `# #${ticket.number} ${ticket.title}`,
    [
      ticket.url,
      ticket.list && `List: ${ticket.list}`,
      ticket.due && `Due: ${ticket.due.slice(0, 10)}`,
      ticket.labels.length && `Labels: ${ticket.labels.join(', ')}`,
      ticket.members.length && `Members: ${ticket.members.join(', ')}`,
    ].filter(Boolean).join('\n'),
    '## Description',
    ticket.description || '-',
  ];

  if (ticket.checklists.length) {
    sections.push('## Checklists');
    for (const checklist of ticket.checklists) {
      const items = checklist.items.map((item) => `- [${item.done ? 'x' : ' '}] ${item.name}`);
      sections.push([`### ${checklist.name}`, ...items].join('\n'));
    }
  }
  if (ticket.attachments.length) {
    sections.push('## Attachments');
    sections.push(ticket.attachments.map((a) => `- [${a.name}](${a.url})`).join('\n'));
  }
  if (ticket.comments.length) {
    sections.push('## Comments');
    for (const comment of ticket.comments) {
      sections.push(`**${comment.author}** (${comment.date.slice(0, 10)}):\n${comment.text}`);
    }
  }
  return sections.join('\n\n');
}

// Pass onlyIds to keep just those cards (the ones a filter leaves visible).
function toBoardExport({ board, list, cards }, onlyIds) {
  const wanted = onlyIds && new Set(onlyIds);
  const tickets = cards.filter((card) => !wanted || wanted.has(card.id)).map(toTicket);
  return { board, list, filtered: Boolean(wanted), count: tickets.length, tickets };
}

const boardToMarkdown = (data) => data.tickets.map(toMarkdown).join('\n\n---\n\n');
