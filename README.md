# Private DNS

My own DNS filter. It blocks ads and trackers on every device I point at it, and shows which servers those devices talk to. It runs on Cloudflare's free plan and comes with an app for the home screen.

## What it does

- Blocks ads, trackers, scam sites and malware in most apps, on Wi-Fi and mobile data. The lists have about 550,000 names.
- Shows every lookup live, says which company is behind it, and blocks or allows it with one tap.
- Blocks whole apps, such as TikTok or YouTube, for a while or on a schedule.
- Finds out what was blocked when something doesn't load, and lets it through.
- Works in Chrome, Edge, Brave and Firefox on a computer too.

It can't remove ads that come from the same servers as the content. That includes ads inside YouTube, Instagram, Facebook and TikTok.

## Also in here: Send

A second app at `/send` on the same address, with the same password. It moves photos, videos, files, links and copied text between an iPhone and a PC, on any Wi-Fi.

- Files sent from the phone save themselves to the PC's downloads, and copied text is ready to paste. If the PC isn't open, things wait there for three days.
- It works the other way too: drop or paste something on the PC and save it on the phone.
- Photos keep their full size. HEIC photos become JPG on the PC.
- One file can be up to 900 MB. A broken connection picks up where it left off.
- An address just for Apple's Shortcuts app adds it to the iPhone's share sheet. Whoever has that address can put things in, but can't see anything.

## Set it up

You need a free Cloudflare account and this repository on your GitHub.

1. In Cloudflare, open **Workers & Pages** and choose **Create application**.
2. Choose **GitHub** (or **Import a repository**, if that's what it shows). Sign in if it asks, then pick `private-dns`.
3. Keep every setting as it is, including the name, and choose **Save and Deploy**. It takes about 2 minutes.
4. Open the address it shows, which ends in `workers.dev`, and set a password right away. Until you do, whoever opens the page first can set it.
5. Follow the steps on the page.

Every push to `main` deploys again with the newest blocklists. To refresh them every week without pushing, open **Settings**, then **Blocklists** in the app.

### Forgot the password?

In Cloudflare, open the `private-dns` Worker, then **Settings**, then **Variables and Secrets**. Add a variable named `RESET` with any value and deploy. Then open the app and set a new password. Rules, devices and the log stay. Use a different value the next time.

## The free plan's limits

100,000 requests a day, counted from midnight UTC. The app shows how many are used. When they run out:

- an iPhone on iOS 26 or newer goes back to normal DNS by itself until the limit resets
- a browser that was set up by hand loads nothing until the limit resets or you switch it off

## Privacy

- Names are kept for 7 days in your own Cloudflare account, or not at all if you turn the log off.
- Files and text in Send stay in the same account and are deleted after three days. A file's address contains a long random key, so nobody can guess it.
- Lookups that aren't blocked go to Google, Cloudflare or Quad9. They see the server, not your phone. With "Find nearby servers" on, Google also gets the first part of your IP address.
- The password never leaves your device. The app sends a key made from it, and the server stores only a hash of that.

## How it's built

| Part | Where |
|---|---|
| Answers lookups (DNS over HTTPS, RFC 8484) | `src/index.js`, `src/dns.js`, `src/upstream.js` |
| Decides what to block | `src/filter.js`, `src/lists.js`, `src/apps.js` |
| Remembers settings, devices and the log (one SQLite Durable Object) | `src/store.js` |
| Send: keeps files and text on their way (a second Durable Object) | `src/box.js`, `src/form.js`, `public/send/` |
| Makes the iPhone profile | `src/profile.js` |
| Downloads and packs the blocklists before every deploy | `tools/build-lists.mjs` |
| The app: plain HTML, CSS and JavaScript, no framework | `public/` |

```sh
npm install
npm run dev     # runs it on this computer
npm test        # unit tests, outage tests and a full run in Cloudflare's own runtime
```

## Credits and licences

The code is under the [GNU GPL v3](LICENSE).

- Blocklists: [HaGeZi's DNS Blocklists](https://github.com/hagezi/dns-blocklists), GPL-3.0. They are downloaded during the build and aren't stored here.
- Most of the app lists in `src/apps.js`: [AdGuard's HostlistsRegistry](https://github.com/AdguardTeam/HostlistsRegistry), GPL-3.0.
- `public/data/companies.txt`: adapted from [DuckDuckGo Tracker Radar](https://github.com/duckduckgo/tracker-radar), CC BY-NC-SA 4.0. That file keeps its own licence.
- `public/send/lib/libheif.js` and `libheif.wasm`: [libheif-js](https://github.com/catdad-experiments/libheif-js), a build of [libheif](https://github.com/strukturag/libheif) and [libde265](https://github.com/strukturag/libde265), LGPL-3.0. They are separate files that can be swapped for another build, and only load when a HEIC photo has to become a JPG.
- `public/send/lib/qr.js`: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) by Kazuhiko Arase, MIT.
- Typefaces: [Barlow](https://github.com/jpt/barlow) by Jeremy Tribby and [Bricolage Grotesque](https://github.com/ateliertriay/bricolage) by Mathieu Triay, SIL Open Font License.
