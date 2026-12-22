// What the most common names are for, in plain words. The longest match wins.
// Entries that end in ! can break something useful when they are blocked.
const RAW = `
doubleclick.net|Google ads|Google’s main ad system, used by most sites and apps.
googlesyndication.com|Google ads|Loads the ads themselves.
googleadservices.com|Google ads|Checks whether an ad led to a purchase or an install.
googletagmanager.com|Google Tag Manager|Loads trackers onto websites.
google-analytics.com|Google Analytics|Counts visits and what people do on a site.
app-measurement.com|Google Analytics for apps|Reports what you do inside apps.
crashlytics.com|Crash reports|Tells an app’s maker when the app crashes.
firebaseinstallations.googleapis.com|Firebase|Gives an app its ID for notifications and settings.!
firebaseremoteconfig.googleapis.com|Firebase settings|Lets an app’s maker switch features on and off.!
firebaselogging-pa.googleapis.com|Firebase logging|Sends usage records to Google.
fcm.googleapis.com|Google notifications|Delivers push notifications.!
mtalk.google.com|Google notifications|Delivers push notifications.!
accounts.google.com|Google sign-in|Signs you in with your Google account.!
gstatic.com|Google|Pictures, fonts and scripts for Google services.
googleapis.com|Google services|The building blocks many apps are made with.!
googleusercontent.com|Google|Pictures and files stored with Google.
googlevideo.com|YouTube video|The video itself, ads included, which is why YouTube ads can’t be blocked this way.!
youtubei.googleapis.com|YouTube|Runs the YouTube app.!
ytimg.com|YouTube pictures|Thumbnails.
gvt1.com|Google downloads|App and browser updates.
gvt2.com|Google|Measures how well Google’s network is working.
recaptcha.net|reCAPTCHA|The “I’m not a robot” check.!
applovin.com|AppLovin|Ads inside mobile games.
applvn.com|AppLovin|Ads inside mobile games.
unityads.unity3d.com|Unity Ads|Video ads inside mobile games.
unity3d.com|Unity|The engine many mobile games run on.
supersonicads.com|ironSource|Ads inside mobile games.
ironsrc.com|ironSource|Ads inside mobile games.
vungle.com|Vungle|Video ads inside apps.
liftoff.io|Liftoff|Ads that push you to install apps.
chartboost.com|Chartboost|Ads inside mobile games.
inmobi.com|InMobi|Ads inside apps.
adcolony.com|AdColony|Video ads inside apps.
tapjoy.com|Tapjoy|“Watch this for coins” offers in games.
fyber.com|Digital Turbine|Ads inside apps.
inner-active.mobi|Digital Turbine|Ads inside apps.
rayjump.com|Mintegral|Ads inside apps.
mintegral.com|Mintegral|Ads inside apps.
pangle.io|TikTok ads|Shows ads from TikTok’s owner in other apps.
pangleglobal.com|TikTok ads|Shows ads from TikTok’s owner in other apps.
moloco.com|Moloco|Picks which ad you see in apps.
bidmachine.io|BidMachine|Sells ad space inside apps.
pubmatic.com|PubMatic|Auctions ad space on sites.
rubiconproject.com|Magnite|Auctions ad space on sites.
adnxs.com|Xandr|Microsoft’s ad auctions.
criteo.com|Criteo|Shows you things you already looked at in shops.
taboola.com|Taboola|“You may also like” clickbait boxes.
outbrain.com|Outbrain|“You may also like” clickbait boxes.
amazon-adsystem.com|Amazon ads|Amazon’s ads on other sites.
casalemedia.com|Index Exchange|Auctions ad space on sites.
smaato.net|Smaato|Ads inside apps.
startappservice.com|Start.io|Ads inside apps.
appsflyer.com|AppsFlyer|Tracks which ad made you install an app.
appsflyersdk.com|AppsFlyer|Tracks which ad made you install an app.
adjust.com|Adjust|Tracks which ad made you install an app.
kochava.com|Kochava|Tracks which ad made you install an app.
singular.net|Singular|Tracks which ad made you install an app.
branch.io|Branch|Opens links in the right app, and tracks installs.
app.link|Branch links|Opens links in the right app.!
mixpanel.com|Mixpanel|Records what you tap in an app.
amplitude.com|Amplitude|Records what you tap in an app.
segment.io|Segment|Collects what you do and passes it to other companies.
segment.com|Segment|Collects what you do and passes it to other companies.
clarity.ms|Microsoft Clarity|Records how you move around a website.
hotjar.com|Hotjar|Records how you move around a website.
sentry.io|Sentry|Error reports for app makers.
bugsnag.com|BugSnag|Error reports for app makers.
newrelic.com|New Relic|Measures how fast an app runs.
nr-data.net|New Relic|Measures how fast an app runs.
onesignal.com|OneSignal|Marketing notifications.
braze.com|Braze|Marketing messages and notifications.
clevertap-prod.com|CleverTap|Marketing messages and notifications.
moengage.com|MoEngage|Marketing messages and notifications.
scorecardresearch.com|Comscore|Measures audiences across sites.
quantserve.com|Quantcast|Builds a profile of what you’re into.
launchdarkly.com|LaunchDarkly|Lets an app’s maker switch features on and off.!
iadsdk.apple.com|Apple ads|Ads in the App Store and Apple News.
metrics.apple.com|Apple usage reports|Reports back to Apple.
metrics.icloud.com|Apple usage reports|Reports back to Apple.
xp.apple.com|Apple usage reports|Reports how you use Apple’s apps.
push.apple.com|Notifications|Delivers every notification on your iPhone.!
gateway.icloud.com|iCloud|Syncs your photos, notes and messages.!
icloud.com|iCloud|Syncs your photos, notes and messages.!
itunes.apple.com|App Store|The App Store and Apple Music.!
mzstatic.com|App Store pictures|Icons and artwork.
gsa.apple.com|Apple Account|Signs you in to your Apple Account.!
mesu.apple.com|Apple updates|Checks for iOS updates.
ocsp.apple.com|Apple security check|Makes sure apps and sites are still trusted.!
ocsp2.apple.com|Apple security check|Makes sure apps and sites are still trusted.!
time.apple.com|Clock|Sets your iPhone’s clock.
captive.apple.com|Wi-Fi check|Tells whether this Wi-Fi needs a login page.!
ls.apple.com|Location|Finds where you are, for Maps and weather.!
smoot.apple.com|Siri suggestions|Suggestions in search and Siri.
aaplimg.com|Apple|Where Apple’s services live.
cdn-apple.com|Apple downloads|Updates and assets.
mask.icloud.com|iCloud Private Relay|Would send Safari around this DNS.
mask-h2.icloud.com|iCloud Private Relay|Would send Safari around this DNS.
graph.facebook.com|Facebook|Used for “Log in with Facebook”, and to report what you do in other apps.!
fbcdn.net|Facebook|Pictures and video for Facebook and Instagram.!
connect.facebook.net|Facebook tracking|Tells Facebook which sites you visit.
cdninstagram.com|Instagram|Pictures and video.!
whatsapp.net|WhatsApp|Messages and calls.!
analytics.tiktok.com|TikTok tracking|Tells TikTok which sites you visit.
log.tiktokv.com|TikTok|Reports what you watch and tap.
tiktokv.com|TikTok|Runs the TikTok app.!
tiktokcdn.com|TikTok|Videos.!
hoyoverse.com|HoYoverse|Genshin, Star Rail and Zenless.!
log-upload-os.hoyoverse.com|HoYoverse|Reports from HoYoverse games.
akamaized.net|Akamai|Delivers pictures and video for thousands of apps.!
cloudfront.net|Amazon|Delivers pictures and video for thousands of apps.!
amazonaws.com|Amazon|Servers rented by thousands of apps.!
fastly.net|Fastly|Delivers pictures and pages for thousands of sites.!
dns.google|Another DNS service|Something wants to use its own DNS instead of this one.
cloudflare-dns.com|Another DNS service|Something wants to use its own DNS instead of this one.
resolver.arpa|DNS check|Your device asking whether this DNS supports encryption. It does.
in-addr.arpa|Network check|Your device looking up the name of something on the network.
ip6.arpa|Network check|Your device looking up the name of something on the network.
_dns-sd._udp.local|Network check|Looks for printers, speakers and TVs near you.
use-application-dns.net|Firefox|Firefox asks here before using its own DNS.
`;
const MAP = new Map(RAW.trim().split('\n').map((l) => { const [d, title, text] = l.split('|'); return [d, { title, text: text.replace(/!$/, ''), care: text.endsWith('!') }]; }));

/** { title, text, care } for a name, or null. */
export function about(name) {
  for (let s = name; ;) { if (MAP.has(s)) return MAP.get(s); const i = s.indexOf('.'); if (i < 0) return null; s = s.slice(i + 1); }
}
