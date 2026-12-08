# BuyLead Watcher

This extension watches your IndiaMART BuyLeads tab and sends matching leads to Telegram. It **never buys** anything.

## Install on a new laptop (one time)
1. Open **[BuyLeadWatcher-Setup.bat](https://github.com/Piyush1716/godfather/blob/main/BuyLeadWatcher-Setup.bat)** and click the **download button** (the ↓ arrow at the top right of the code). If Chrome says *"may be dangerous"*, click **Keep**.
2. Open the downloaded file. If Windows shows *"Windows protected your PC"*, click **More info**, then **Run anyway**.
3. A black window downloads the extension. Then, in Chrome:
   1. Open `chrome://extensions` and turn on **Developer mode** (top right).
   2. Click **Load unpacked**. Click in the **Folder** box, press **Ctrl+V** (the path is already copied), and click **Select Folder**.
4. Click the puzzle icon in Chrome's toolbar and pin **BuyLead Watcher**.
5. Go to Chrome **Settings → Performance → "Always keep these sites active"** and add `seller.indiamart.com`. Otherwise Chrome may put the tab to sleep.
6. **Turn off any other auto-refresh extension** on the BuyLeads tab. Two extensions refreshing the same tab doubles the requests to IndiaMART.

Using several Chrome profiles? Do step 3 in each one, and choose the same folder each time.

## Connect Telegram
1. Click the extension icon to open its settings.
2. Paste your bot token from @BotFather.
3. In Telegram, send your bot any message (e.g. "hi").
4. Back in the settings, click **Find my chat ID**, then **Save**, then **Send test alert**.
5. Optional: to send lead alerts to a group, add the bot to the group and paste the group's ID (it starts with `-`) into **Lead alerts chat ID**. Warnings and status messages still go to the first chat.

## Run
- Open the BuyLeads page and click the **Recent** tab. Check that the address bar shows `pref=recent`.
- Keep that tab open. It reloads every 10 s, and every new lead arrives in Telegram, marked **HOT**, **MEDIUM** or **LOW**. LOW means your filters would skip it: no keyword, a skip word, too old, quantity too small, or export with export turned off.
- The settings page has a **Recent decisions** table that shows every lead and why it alerted or was skipped. Use it to tune keywords and skip words.

## Updating
When there's a new version, Telegram says so, and the extension icon shows **NEW**.
1. Double-click **Update BuyLead Watcher** on the Desktop.
2. Open the extension settings and click **Reload**. With several Chrome profiles, click it in each one.

Settings and keywords are kept.

## Telegram warnings you may get
- ⛔ **Rate limit hit**: the watcher pauses automatically until IndiaMART's wait time is over.
- ⚠️ **No lead data**: you were probably logged out, or IndiaMART changed the page.
- ⚠️ **No BuyLeads tab** or **no leads for 10+ minutes**: the tab was closed, or the PC went to sleep.

## For the developer: shipping a fix
1. Raise `"version"` in `extension/manifest.json`, for example 0.3.0 → 0.3.1. Without this, the other laptops aren't told about the update, though the Desktop updater still fetches the latest code.
2. Commit and push to `main`.

The other laptops get the Telegram notice within 6 hours. On this laptop, Chrome loads the `extension` folder directly, so click the reload icon in `chrome://extensions` instead.

## Tests
Run `npm test` from the project folder. The tests use `BuyLeads.html`, the page you saved, as real sample data.
