# LeanLog: voice diet tracker

Tap the mic and say things like:
- "2 roti, dal and chicken curry for lunch"
- "weight 81.4"
- "walked 8,500 steps" / "30 minutes walking"
- "3 glasses of water", "slept 7 hours"
- "how am I doing?" (it reads out what's left today)
- "undo" (removes the last log)

Everything is stored on your phone only (Settings → Export backup to save a copy).

## Put it on your phone
It must be served over HTTPS (needed for the mic and for installing). Any free static host works:
upload this whole folder as-is (Netlify Drop, Cloudflare Pages, GitHub Pages, Vercel).

Then open the link on your phone:
- Android (Chrome): menu ⋮ → "Add to Home screen" / "Install app".
- iPhone (Safari): Share → "Add to Home Screen". If the in-app mic doesn't respond on iPhone,
  tap the text box and use the keyboard's mic button. Same result.

## Files
- foods.js: ~150 Indian foods with calories/protein per serving. Add your own in Settings.
- parser.js: turns a sentence into food, weight, steps, water, sleep and workout entries.
- app.js / styles.css / index.html: the app. sw.js + manifest make it installable and offline.
