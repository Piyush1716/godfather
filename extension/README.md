# BuyLead Watcher

This extension watches your IndiaMART BuyLeads tab and sends matching leads to Telegram. It **never buys** anything.

## Install (once per Chrome profile)
1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose this `extension` folder.
3. In this profile, **turn off any other auto-refresh extension** on the BuyLeads tab. Two extensions refreshing the same tab doubles the requests to IndiaMART.
4. Go to Chrome **Settings → Performance → "Always keep these sites active"** and add `seller.indiamart.com`. Otherwise Chrome may put the tab to sleep.

## Connect Telegram
1. Click the extension icon to open its settings.
2. Paste your bot token from @BotFather.
3. In Telegram, send your bot any message (e.g. "hi").
4. Back in the settings, click **Find my chat ID**, then **Save**, then **Send test alert**.

## Run
- Open the BuyLeads page and click the **Recent** tab. Check that the address bar shows `pref=recent`.
- Keep that tab open. It reloads every 10 s, and matching leads arrive in Telegram.
- The settings page has a **Recent decisions** table that shows every lead and why it alerted or was skipped. Use it to tune keywords and skip words.

## Telegram warnings you may get
- ⛔ **Rate limit hit**: the watcher pauses automatically until IndiaMART's wait time is over.
- ⚠️ **No lead data**: you were probably logged out, or IndiaMART changed the page.
- ⚠️ **No BuyLeads tab** or **no leads for 10+ minutes**: the tab was closed, or the PC went to sleep.

## Tests
Run `npm test` from the project folder. The tests use `BuyLeads.html`, the page you saved, as real sample data.
