# BuyLead Watcher

This extension watches your IndiaMART BuyLeads tab and sends matching leads to Telegram. It only buys leads when you turn on **Auto-buy** (off by default).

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

## Several Chrome profiles on one PC
The setup also installs a small **profile lock helper**. With it, the first profile that sees a lead sends the one Telegram alert and buys it; the others stay quiet. The daily purchase limit counts all profiles together.
1. Give each profile a different **slot**: `0`, `2.5`, `5`, `7.5` (not 10: slot 10 is the same as slot 0).
2. In each profile's settings, check the line under **Auto-buy**: ✅ *Profile lock helper is working*.
   If it shows ❌, run **BuyLeadWatcher-Setup.bat** again (it now also reads the IDs Chrome gave the extension), then click **Reload** in each profile.
3. Status messages ("Watcher OK", warnings) still come from each profile, labelled with its slot.

## Connect Telegram
1. Click the extension icon to open its settings.
2. Paste your bot token from @BotFather.
3. In Telegram, send your bot any message (e.g. "hi").
4. Back in the settings, click **Find my chat ID**, then **Save**, then **Send test alert**.
5. Optional: to send lead alerts to a group, add the bot to the group and paste the group's ID (it starts with `-`) into **Lead alerts chat ID**. Warnings and status messages still go to the first chat.

## Run
- Open the BuyLeads page and click the **Recent** tab. Check that the address bar shows `pref=recent`.
- Keep that tab open. It reloads every 10 s, and every new lead arrives in Telegram, marked **HOT**, **MEDIUM** or **LOW**. LOW means your filters would skip it: no keyword, a skip word, quantity too small, or export with export turned off. Leads older than your age limit (10 minutes by default) are not sent; they only show in the settings page.
- Leads IndiaMART labels **"This might just be a catalog view"** (their ID ends in 99) are ignored: no alert, never bought. They show as grey rows in the settings page.
- The settings page has a **Recent decisions** table that shows every lead and why it alerted or was skipped. Use it to tune keywords and skip words.

## Auto-buy (clicks "Contact Buyer Now" for you)
**Several profiles: turn it on in all of them only when the settings show ✅ *Profile lock helper is working*.** Without the helper, turn it on in one profile only, or several profiles click the same lead.
1. In the settings, tick **Auto-buy is ON**, choose **HOT** and/or **MEDIUM**, and set **Buy at most … leads per day**. Click **Save** and confirm.
2. The extension icon shows **BUY** while it's on.
3. On a matching new lead, it clicks the real button on the page, checks IndiaMART's answer, and tells you in Telegram:
   - **BOUGHT**: the buyer's details and a WhatsApp link.
   - **MISSED**: someone else got it first (IndiaMART's own reason is shown).
   - **NOT BOUGHT**: the bot couldn't complete it (the reason is shown). Nothing was spent.
   - **CLICKED, NOT CONFIRMED**: the button was clicked but the watcher did not see IndiaMART's answer. The lead may well be bought (check your IndiaMART account), so it counts toward the daily limit.
4. The **Purchases** table in the settings lists every attempt.
5. A HOT or MEDIUM alert it doesn't buy says why: **Not auto-buying: …** (auto-buy off in that Chrome profile, paused, daily limit reached, or already buying another lead; it buys at most one lead per page load).

It **turns itself off** (icon shows **!**, Telegram says **AUTO-BUY STOPPED**) when: credits run out, you're logged out, IndiaMART charged a different lead than intended, or 3 attempts fail in a row. Check the BuyLeads tab, then tick it again and Save.
It **pauses** (icon shows **WAIT**) when IndiaMART limits purchases, and starts again by itself when the wait is over.
On the first purchase you also get **IndiaMART's raw reply** in Telegram once: send it to the developer so the BOUGHT message can be tidied.

## Updating
When there's a new version, Telegram says so, and the extension icon shows **NEW**.
1. Double-click **Update BuyLead Watcher** on the Desktop.
2. Open the extension settings and click **Reload**. With several Chrome profiles, click it in each one.

Settings and keywords are kept.

## Fill the tokens with the setup password

In the watcher settings, type the **Setup password**, click **Fill Telegram and WhatsApp settings**, then **Save**.

## Log sheet
Every laptop and profile writes what it does to one Google Sheet: each new lead, alert, buy decision, click, IndiaMART's raw reply, purchase (with the buyer's contact), warning, error, settings change, and a health row every 15 minutes. Nothing is deleted. After 500,000 rows the script starts a new file in the same Drive. Share the sheet only with people who may see buyer contacts.

Set up once:
1. Create a Google Sheet, then **Extensions → Apps Script**. Paste in [logging/Code.gs](logging/Code.gs) and replace `CHANGE-ME` with a long random text.
2. **Deploy → New deployment → Web app**. Execute as **Me**, access **Anyone**. Approve the permissions and copy the link.
3. Add your key to the end of the link: `…/exec?key=YOUR-TEXT`.
4. To have **Fill settings** (setup password) fill the link on every laptop: run `node logging/add-to-setup-password.mjs`, then commit and push `extension/lib.js`. Or paste the link into each profile by hand.
5. In each profile's settings, click **Save** (rows are named after the computer; fill **laptop / profile name** only to override it), then **Send test alert**. A `test` row appears in the sheet.

If you change `Code.gs` later: **Deploy → Manage deployments → Edit → New version** (the link stays the same).

A laptop that is off or asleep can't log; its health rows stop. If the sheet can't be reached, each profile keeps up to 1,000 rows and sends them later; beyond that, the oldest are dropped.

## WhatsApp for bought leads (optional)

Each time auto-buy buys a lead (or clicks and gets no answer), the same report also goes to WhatsApp. It uses the free GREEN-API Developer plan (3 chats) and a spare WhatsApp number.

1. At [console.green-api.com](https://console.green-api.com), create a **Developer** instance and scan its QR code with the spare number.
2. In the watcher settings, fill **API URL**, **Instance ID**, **API token** and **Send to** (your number with country code, or a group ID ending in `@g.us`).
3. Click **Save**, then **Send test alert**.

To find a group ID, fill `whatsapp-demo/.env` and run `node --env-file=whatsapp-demo/.env whatsapp-demo/demo.mjs`. This is an unofficial API, so WhatsApp can block the sending number.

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
