// English editions of the published notes at https://github.com/senkyu777/nova-browser/releases.
// Each translation belongs only to the indicated tag.
export const englishNotes = {
  '1.13.1': `Fixed:
- Typing a space in the address bar or the home page search box no longer autocompletes a website address. “google site” now runs a search. Typing “google” and pressing Enter still opens google.com.
New:
- Tabs can now go to sleep after 30 seconds or 1 minute. For the first 30 minutes, these timers skip tabs you haven’t viewed yet and tabs with video or music, even if playback is paused.`,

  '1.13.0': `New:
- You can make Nova your default browser from Settings or the welcome tour. Confirm your choice in Windows Settings to open links from other apps and .html files in Nova.
- The Optimisation section shows what you can turn off, what you gain and a small example of each effect. Three presets are available.
- The Immediate sleep setting puts a tab to sleep as soon as you switch away. Tabs with video, music or text you’ve typed stay awake.
- Add, rename, edit or remove home page tiles. Once you make a change, Nova leaves your tiles as you set them. You can rebuild the list in Settings.
- On the home page, lyrics fill in as they’re sung. The bars and words pick up colours from the cover art, and a glint sweeps across the logo.
- If Nova can’t find lyrics, it offers to search lyrics.ovh. It asks first because the service receives the song title and artist.
Changed:
- Nova Search was removed. If you used it, Nova switches to your backup search engine or to Google if you haven’t set one.
- The Settings menu now has icons and descriptions for each section. Search history and the device list take up less space.
- Drop-down menus match the theme.
- When music is playing on the home page, press any key or mouse button except the side buttons to bring back the search box.
- Lyrics load faster, including for YouTube music videos.
- The Add password form was removed. Nova still saves passwords when you sign in to a site and keeps your existing passwords.`,

  '1.12.0': `New:
- A first-run tour covers your account, importing from Chrome and Edge, appearance, speed, protection and features with live examples. Skip any step or the whole tour. To replay it, go to Settings → About Nova.
- Nova recommends Faster, Balanced or Better visuals based on your memory, processor and power source. These details stay on your computer.
- Nova now asks for a nickname when you sign up, just like the website.
- Delete the current site’s password from the key menu.
Changed:
- Enter a code from your email to see saved passwords. Until then, Settings shows only the count. The list closes after five minutes or when you leave Settings, lock Windows or sign out.
- Viewing and copying passwords now requires a Nova account and an internet connection. Autofill, saving and deleting still work without a code. All saved passwords are retained.
- Nova no longer keeps the key and decrypted passwords in memory all the time.

If you’re upgrading, the tour won’t start and your settings won’t change.`,

  '1.11.0': `New:
- A translation button appears in the address bar on pages in another language. Your computer translates the text locally. The first translation downloads about 20–30 MB of language files from Mozilla.
- If your provider cuts off a connection, Nova automatically tries another way to open the site. The connection stays direct and you stay signed in. No proxy, extra servers or registration are required.
- Tor builds several circuits and picks the fastest by latency. It tries nearby bridges first. If a node fails to deliver part of a page, Nova switches nodes up to three times.
- Two visualiser styles run from the top down, Top glow and Top bars.
Changed:
- The active tab blends into the toolbar without an outline.
- The side mouse buttons (Mouse4 and Mouse5) no longer navigate back and forward by default. Restore this in Settings → Tabs.
- Reader mode is offered only on pages with an article.
- Pages with many frames load about 24% faster and use slightly less memory. When memory runs low, inactive tabs go to sleep after five minutes.
Fixed:
- The straight line at the bottom of the visualiser is gone.

The built-in workaround was tested with simulated blocking. It hasn’t been tested on Russian providers. It won’t help if a site blocks your country (TikTok requires Tor or a VPN in that case) or if the connection stalls after the first few kilobytes. Short labels may translate inaccurately.`,

  '1.10.0': `New:
- Open the equaliser with the sliders button to the right of the address bar. Enable it for a tab or a site. An indicator shows when it’s on. It has ten bands, a live spectrum, presets, custom settings, bass depth, stereo width, night mode and Smart balance, which adjusts the sound to the music.
- Music fills the new tab page. While the mouse is still, you see cover art, large lyrics and a caption on the right. Move the mouse to bring back search, dim the lyrics and shift the cover to the left.
- The downloads button shows recent files, speed, time remaining and a pause control. The downloads page adds search, file types and thumbnails. Move files to the Recycle Bin or restart cancelled downloads. Nova automatically tries to resume after a connection drops.
Fixed:
- The update screen showed three captions instead of a logo and one caption. You’ll see it once more when upgrading from 1.9.0 because the old version displays that screen.
- The Neon, Retro, Paper and Minimal styles once again give the home page caption their own look.

The equaliser delays audio by a few hundredths of a second. The equaliser and lyrics haven’t been tested with a real Spotify account.`,

  '1.9.0': `New:
- When another tab plays music, the home page caption gives way to the cover, title, artist, animated bars and lyrics. Words light up one at a time when timing data is available. Otherwise the whole line lights up.
- With your permission, Nova sends the title, artist, album and duration to lrclib.net to find lyrics. It skips tabs using Tor, a VPN or a proxy. Turn this off in Settings → Sound.
Changed:
- The tab visualiser now runs only for music. It no longer appears for videos, calls or brief sounds.
Fixed:
- In Glass, the visualiser no longer draws a line under the selected tab.

Lyrics aren’t available for every song. Spotify timing may be off and hasn’t been tested with a real account.`,

  '1.8.1': `Fixed:
- Site icons in address bar suggestions are small again. In 1.8.0 they appeared at full size and filled the list.
Changed:
- Settings opens to Account, now first in the list.

See the 1.8.0 release for everything new in 1.8.`,

  '1.8.0': `New:
- Nova and the website share one optional account with the same sign-in, nickname, photo and device list. Sync encrypts bookmarks, history, settings, custom themes and passwords.
- The address bar suggests frequently visited sites. Typing “s” might suggest spotify.com. When you type an address, links appear above search results. New tabs focus the address bar. Google search suggestions are off by default. Enable them in Settings → General.
- Replace “Nova” on the home page with your own text and choose from nine fonts.
- Three new themes are Graphite, Sakura and Sand.
- Glass removes borders and shadows and blends the tab into the address bar.
- Right-click a tab to set its volume. Nova can remember it for the site.
- Pin tabs.
- In Settings, choose a country where Twitch offers full quality to watch through that country.
- Choose a Tor exit country, test bridges and switch servers.
- Choose Standard or Strict protection. Upgrading preserves your current settings.
- Settings now has nine searchable sections.
- Nova checks for updates on the splash screen.
- Pages extend to the edges of the window without side or bottom borders.
Removed:
- The AI assistant and AI theme selection are gone. Nova deletes saved Gemini and OpenRouter keys from your computer on first launch.
Fixed:
- Pressing a side mouse button while dragging a tab no longer leaves the tab stuck to the pointer.
- Site icons appear more often. If an icon is missing, Nova shows the site’s first letter.
- Tabs stay awake during video playback, calls and downloads, and while they contain text you’ve typed.
- The app icon stays sharp at every Windows scaling level.

Full Twitch quality (1440p) depends on your country and whether you’re signed in. It may require Tor, a VPN or a proxy.`,
};
