# Trello Ticket Copier

Copy a Trello card, list or board as JSON or Markdown, including the number,
title, description, checklists, attachments and comments.

Works in Chrome, Edge and Brave.

## Install

1. Get the files, using either option:
   - **Download:** on the GitHub page, click **Code → Download ZIP**, then unzip it.
     The folder is named `trello-ticket-copier-main`.
   - **Git:**

     ```sh
     git clone https://github.com/arifurrahaman19/trello-ticket-copier.git
     ```

2. Put the folder somewhere permanent. The browser runs the extension from this
   folder, so don't delete or move it.
3. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
4. Turn on **Developer mode**.
5. Click **Load unpacked** and select the folder that contains `manifest.json`.
6. Refresh any open Trello tabs.

## Use

**On the Trello page**

- **Board:** click the copy icon beside the board title.
- **List:** click the copy icon beside the list title.
- **Card:** open the card and click the copy icon beside the list name,
  at the top left.

Then choose **Copy JSON** or **Copy Markdown**.

**From the toolbar**

Open a board or card, then click the extension icon. On a board, first choose
the whole board or a single list; the copy buttons stay disabled until you do. You may need to pin the extension first, using
the puzzle-piece button in the toolbar.

**Filtered cards**

If a Trello filter is hiding cards, you can copy either only the filtered cards
or all of them.

## Privacy

You need to be logged in to Trello; otherwise the copy buttons are disabled.
The extension uses your own Trello login, so you only get what you can already
see. No API key is needed, and nothing is sent anywhere except to Trello.

Copied text can include member names and comments, so check where you paste it.

## Update

- **Git:** run `git pull` inside the folder.

Then click the reload icon on the extension at `chrome://extensions`, and refresh
Trello.

---

This project is not affiliated with Trello or Atlassian.
